"""Finite-qubit state preparation, teleportation, scrambling and recovery."""

from collections.abc import Mapping, Sequence
from functools import lru_cache
from math import isfinite
from numbers import Integral, Real

import numpy as np
from qiskit import ClassicalRegister, QuantumCircuit, QuantumRegister
from qiskit.quantum_info import (
    DensityMatrix,
    Kraus,
    Operator,
    Pauli,
    Statevector,
    entropy,
    partial_trace,
    random_unitary,
)
from qiskit_aer.noise import amplitude_damping_error, depolarizing_error, phase_damping_error

StateInput = str | Mapping[str, object]
ARCHITECTURES = ("identity", "local", "structured", "random")
NOISE_MODELS = ("none", "depolarizing", "phase_damping", "amplitude_damping")
BASIS_STATES = {
    "zero": [1, 0],
    "one": [0, 1],
    "plus": [1, 1],
    "minus": [1, -1],
    "plus-i": [1, 1j],
    "minus-i": [1, -1j],
}
GATES = {
    "id": "id", "h": "h", "x": "x", "y": "y", "z": "z",
    "s": "s", "sdg": "sdg", "t": "t", "tdg": "tdg",
}
ROTATIONS = {"rx": "rx", "ry": "ry", "rz": "rz"}
BELL = np.array([1, 0, 0, 1]) / np.sqrt(2)
BELL_PROJECTOR = np.outer(BELL, BELL)
PAULIS = {axis: Pauli(axis.upper()) for axis in ("x", "y", "z")}
EPSILON = 1e-14


def _real(value, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, Real):
        raise ValueError(f"{name} must be a finite number")
    try:
        converted = float(value)
    except OverflowError as error:
        raise ValueError(f"{name} must be a finite number") from error
    if not isfinite(converted):
        raise ValueError(f"{name} must be a finite number")
    return converted


def _integer(value: int, low: int, high: int, name: str) -> None:
    if isinstance(value, bool) or not isinstance(value, Integral) or not low <= value <= high:
        raise ValueError(f"{name} must be an integer from {low} to {high}")


def _sample_parameters(shots: int, seed: int) -> None:
    _integer(shots, 0, 1_000_000, "shots")
    _integer(seed, 0, 2**32 - 1, "seed")


def _amplitude(value) -> complex:
    if isinstance(value, (list, tuple)) and len(value) == 2:
        return complex(_real(value[0], "real amplitude"), _real(value[1], "imaginary amplitude"))
    return complex(_real(value, "amplitude"))


def prepare_state(state: StateInput = "zero") -> Statevector:
    """Construct a normalized pure qubit from a name, polar angles or amplitudes."""
    if isinstance(state, str) and state in BASIS_STATES:
        amplitudes = np.asarray(BASIS_STATES[state], dtype=complex)
    elif isinstance(state, Mapping) and set(state) == {"theta", "phi"}:
        theta = _real(state["theta"], "theta")
        phi = _real(state["phi"], "phi")
        amplitudes = np.asarray([np.cos(theta / 2), np.exp(1j * phi) * np.sin(theta / 2)])
    elif isinstance(state, Mapping) and set(state) == {"amplitudes"}:
        values = state["amplitudes"]
        if not isinstance(values, (list, tuple)) or len(values) != 2:
            raise ValueError("amplitudes must contain two complex numbers as [real, imaginary] pairs")
        amplitudes = np.asarray([_amplitude(value) for value in values])
    else:
        raise ValueError("state must be a standard name, theta and phi, or two complex amplitudes")

    scale = max(np.max(np.abs(amplitudes.real)), np.max(np.abs(amplitudes.imag)))
    if scale == 0:
        raise ValueError("the zero vector cannot represent a quantum state")
    scaled = amplitudes.real / scale + 1j * (amplitudes.imag / scale)
    return Statevector(scaled / np.linalg.norm(scaled))


def _serialize_complex(value: np.ndarray) -> list:
    return np.stack((value.real, value.imag), axis=-1).tolist()


def _unit_interval(value) -> float:
    return float(np.clip(np.real(value), 0, 1))


def _one_qubit_probabilities(state: Statevector | DensityMatrix) -> dict[str, float]:
    return dict(zip(("0", "1"), map(_unit_interval, state.probabilities()), strict=True))


def _sample(probabilities: dict[str, float], shots: int, rng: np.random.Generator) -> dict | None:
    if shots == 0:
        return None
    weights = np.array(list(probabilities.values()))
    draws = rng.multinomial(shots, weights / weights.sum())
    return dict(zip(probabilities, map(int, draws), strict=True))


def _bloch(state: Statevector | DensityMatrix) -> dict[str, float]:
    return {axis: float(np.clip(state.expectation_value(pauli).real, -1, 1)) for axis, pauli in PAULIS.items()}


def _fidelity(state: Statevector, density: np.ndarray) -> float:
    return _unit_interval(np.vdot(state.data, density @ state.data))


def _diagram(circuit: QuantumCircuit) -> str:
    return str(circuit.draw(output="text", fold=90, idle_wires=True))


def _apply_gate(circuit: QuantumCircuit, gate: str | Mapping[str, object]) -> None:
    if isinstance(gate, str) and gate.lower() in GATES:
        getattr(circuit, GATES[gate.lower()])(0)
        return
    if isinstance(gate, Mapping) and set(gate) == {"gate", "angle"}:
        name = gate["gate"]
        if isinstance(name, str) and name.lower() in ROTATIONS:
            getattr(circuit, ROTATIONS[name.lower()])(_real(gate["angle"], "angle"), 0)
            return
    raise ValueError("unsupported gate or missing rotation angle")


def state_lab(state: StateInput = "zero", gates: Sequence = (), shots: int = 0, seed: int = 0) -> dict:
    _sample_parameters(shots, seed)
    if isinstance(gates, (str, bytes)) or len(gates) > 100:
        raise ValueError("provide at most 100 single-qubit gates")
    circuit = QuantumCircuit(1)
    circuit.prepare_state(prepare_state(state), 0, label="Input")
    for gate in gates:
        _apply_gate(circuit, gate)
    result = Statevector.from_instruction(circuit)
    density = DensityMatrix(result)
    bloch = _bloch(density)
    probabilities = _one_qubit_probabilities(density)
    rng = np.random.default_rng(seed)
    counts = _sample(probabilities, shots, rng)

    measurements = {}
    estimates = {}
    for axis, expectation in bloch.items():
        p_zero = _unit_interval((1 + expectation) / 2)
        axis_probabilities = {"0": p_zero, "1": 1 - p_zero}
        axis_counts = _sample(axis_probabilities, shots, rng)
        estimates[axis] = 2 * axis_counts["0"] / shots - 1 if axis_counts is not None else expectation
        measurements[axis] = {**axis_probabilities, "counts": axis_counts}
    length = np.linalg.norm(list(estimates.values()))
    physical = {axis: float(estimate / max(1, length)) for axis, estimate in estimates.items()}
    tomography = np.eye(2, dtype=complex)
    for axis, estimate in physical.items():
        tomography += estimate * PAULIS[axis].to_matrix()
    return {
        "statevector": _serialize_complex(result.data),
        "density_matrix": _serialize_complex(density.data),
        "probabilities": probabilities,
        "bloch": bloch,
        "counts": counts,
        "shots": shots,
        "tomography": {
            "method": "sampled Pauli tomography" if shots else "exact Pauli tomography",
            "bloch": physical,
            "density_matrix": _serialize_complex(tomography / 2),
            "measurements": measurements,
            "projected_to_bloch_ball": bool(length > 1 + EPSILON),
        },
        "circuit": _diagram(circuit),
    }


def _noise_error(noise: str, strength: float):
    if noise not in NOISE_MODELS:
        raise ValueError(f"noise must be one of {', '.join(NOISE_MODELS)}")
    strength = _real(strength, "strength")
    if not 0 <= strength <= 1:
        raise ValueError("noise strength must be between 0 and 1")
    if noise == "none" or strength == 0:
        return None
    if noise == "depolarizing":
        return depolarizing_error(strength, 1)
    if noise == "phase_damping":
        return phase_damping_error(strength)
    return amplitude_damping_error(strength)


def _bell_pair(circuit: QuantumCircuit, first: int, second: int) -> None:
    circuit.h(first)
    circuit.cx(first, second)


def _bell_basis(circuit: QuantumCircuit, first: int, second: int) -> None:
    circuit.cx(first, second)
    circuit.h(first)


def teleport(
    state: StateInput = "plus-i", noise: str = "none", strength: float = 0.0,
    shots: int = 0, seed: int = 0, *, include_circuit: bool = True,
) -> dict:
    """Teleport a qubit with Bell measurement and feed-forward corrections."""
    _sample_parameters(shots, seed)
    target = prepare_state(state)
    error = _noise_error(noise, strength)
    circuit = QuantumCircuit(QuantumRegister(3, "q"))
    circuit.prepare_state(target, 0, label="Input")
    _bell_pair(circuit, 1, 2)
    resource = DensityMatrix.from_instruction(circuit)
    if error is not None:
        resource = resource.evolve(error.to_quantumchannel(), qargs=[2])
        circuit.append(error.to_instruction(), [2])

    bell = QuantumCircuit(3)
    _bell_basis(bell, 0, 1)
    measured = resource.evolve(bell).data
    output = np.zeros((2, 2), dtype=complex)
    outcome_probabilities = {}
    branch_densities = {}
    for outcome in range(4):
        label = f"{outcome:02b}"
        indices = [outcome, outcome + 4]
        block = measured[np.ix_(indices, indices)]
        correction = QuantumCircuit(1)
        if outcome & 2:
            correction.x(0)
        if outcome & 1:
            correction.z(0)
        operator = Operator(correction).data
        corrected = operator @ block @ operator.conj().T
        p_outcome = _unit_interval(np.trace(block))
        outcome_probabilities[label] = p_outcome
        branch_densities[label] = _serialize_complex(corrected / p_outcome) if p_outcome > EPSILON else None
        output += corrected

    if include_circuit:
        circuit.compose(bell, inplace=True)
        readout = ClassicalRegister(2, "bell")
        circuit.add_register(readout)
        circuit.measure([0, 1], readout)
        with circuit.if_test((readout[1], 1)):
            circuit.x(2)
        with circuit.if_test((readout[0], 1)):
            circuit.z(2)

    return {
        "fidelity": _fidelity(target, output),
        "output_density_matrix": _serialize_complex(output),
        "probabilities": _one_qubit_probabilities(DensityMatrix(output)),
        "measurement_probabilities": outcome_probabilities,
        "measurement_counts": _sample(outcome_probabilities, shots, np.random.default_rng(seed)),
        "conditional_density_matrices": branch_densities,
        "shots": shots,
        "circuit": _diagram(circuit) if include_circuit else None,
    }


def _validate_scrambling(
    black_hole_qubits: int, radiation_qubits: int, depth: int, architecture: str, seed: int,
) -> None:
    _integer(black_hole_qubits, 1, 5, "black_hole_qubits")
    _integer(radiation_qubits, 0, black_hole_qubits + 1, "radiation_qubits")
    _integer(depth, 0, 24, "depth")
    _sample_parameters(0, seed)
    if architecture not in ARCHITECTURES:
        raise ValueError(f"architecture must be one of {', '.join(ARCHITECTURES)}")


@lru_cache(maxsize=96)
def _scrambling_unitary(width: int, depth: int, architecture: str, seed: int) -> QuantumCircuit:
    circuit = QuantumCircuit(width, name="U")
    if architecture == "identity":
        return circuit
    rng = np.random.default_rng(seed)
    for layer in range(depth):
        for qubit in range(width):
            if architecture == "random":
                circuit.unitary(random_unitary(2, seed=rng), [qubit], label="Haar(2)")
            else:
                circuit.ry((layer + 1) * np.pi / (5 + qubit), qubit)
                circuit.rz((qubit + 1) * np.pi / (7 + layer), qubit)
        if architecture == "local":
            continue
        offset = layer % 2 if width > 2 else 0
        for qubit in range(offset, width - 1, 2):
            if architecture == "random":
                circuit.unitary(random_unitary(4, seed=rng), [qubit, qubit + 1], label="Haar(4)")
            else:
                control, target = (qubit, qubit + 1) if layer % 2 == 0 else (qubit + 1, qubit)
                circuit.cx(control, target)
    return circuit


@lru_cache(maxsize=96)
def _conjugate_unitary(width: int, depth: int, architecture: str, seed: int) -> QuantumCircuit:
    circuit = QuantumCircuit(width, name="U*")
    original = _scrambling_unitary(width, depth, architecture, seed)
    for item in original.data:
        qubits = [original.find_bit(qubit).index for qubit in item.qubits]
        circuit.unitary(Operator(item.operation).conjugate(), qubits, label=f"{item.operation.label or item.operation.name}*")
    return circuit


def _radiation(width: int, radiation_qubits: int) -> list[int]:
    return list(range(width - radiation_qubits, width))


def _reduced(state: Statevector | DensityMatrix, keep: Sequence[int]) -> DensityMatrix:
    return partial_trace(state, [qubit for qubit in range(state.num_qubits) if qubit not in keep])


def _entropy(state: Statevector, keep: Sequence[int]) -> float:
    # A pure bipartition has the same nonzero spectrum on either side.
    if len(keep) > state.num_qubits // 2:
        keep = [qubit for qubit in range(state.num_qubits) if qubit not in keep]
    return max(0.0, float(entropy(_reduced(state, keep), base=2))) if keep else 0.0


def _sender_circuit(black_hole_qubits: int, extra_registers: tuple) -> QuantumCircuit:
    circuit = QuantumCircuit(
        QuantumRegister(1, "a"), QuantumRegister(black_hole_qubits, "b"),
        QuantumRegister(black_hole_qubits, "early"), *extra_registers,
    )
    width = black_hole_qubits + 1
    for index in range(black_hole_qubits):
        _bell_pair(circuit, index + 1, width + index)
    return circuit


def scramble(
    state: StateInput = "plus-i", black_hole_qubits: int = 2, radiation_qubits: int = 2,
    depth: int = 3, architecture: str = "random", seed: int = 0,
) -> dict:
    """Evolve an old-black-hole model and measure its reduced states."""
    _validate_scrambling(black_hole_qubits, radiation_qubits, depth, architecture, seed)
    target = prepare_state(state)
    width = black_hole_qubits + 1
    early = list(range(width, 2 * width - 1))
    radiation = _radiation(width, radiation_qubits)
    remaining = list(range(width - radiation_qubits))
    reference = 2 * width - 1
    unitary = _scrambling_unitary(width, depth, architecture, seed)

    channel = _sender_circuit(black_hole_qubits, (QuantumRegister(1, "ref"),))
    _bell_pair(channel, 0, reference)
    channel.compose(unitary, range(width), inplace=True)
    entangled = Statevector.from_instruction(channel)
    ref_entropy = _entropy(entangled, [reference])

    def mutual_information(registers: Sequence[int], subsystem_entropy: float) -> float:
        return max(0.0, ref_entropy + subsystem_entropy - _entropy(entangled, [reference, *registers]))

    entropy_c = _entropy(entangled, remaining)
    entropy_d = _entropy(entangled, radiation)
    entropy_r = _entropy(entangled, early)
    entropy_dr = _entropy(entangled, [*radiation, *early])

    prepared = _sender_circuit(black_hole_qubits, ())
    prepared.prepare_state(target, 0, label="Input")
    prepared.compose(unitary, range(width), inplace=True)
    prepared_result = Statevector.from_instruction(prepared)
    return {
        "diagnostics": {
            "entropy_c": entropy_c, "entropy_d": entropy_d, "entropy_r": entropy_r,
            "mutual_information_ac": mutual_information(remaining, entropy_c),
            "mutual_information_ad": mutual_information(radiation, entropy_d),
            "mutual_information_ar": mutual_information(early, entropy_r),
            "mutual_information_adr": mutual_information([*radiation, *early], entropy_dr),
        },
        "prepared_state_diagnostics": {
            "entropy_c": _entropy(prepared_result, remaining),
            "entropy_d": _entropy(prepared_result, radiation),
        },
        "registers": {
            "A": [0], "B": list(range(1, width)), "R": early, "C": remaining,
            "D": radiation, "reference": [reference],
        },
        "circuit": _diagram(prepared),
        "reference_circuit": _diagram(channel),
    }


def _decoder_circuit(
    target: Statevector | None, black_hole_qubits: int, depth: int,
    architecture: str, seed: int,
) -> tuple[QuantumCircuit, list[int], int, int | None]:
    width = black_hole_qubits + 1
    registers = (QuantumRegister(1, "aux"), QuantumRegister(1, "output"))
    if target is None:
        registers = (*registers, QuantumRegister(1, "ref"))
    circuit = _sender_circuit(black_hole_qubits, registers)
    aux, output = 2 * width - 1, 2 * width
    reference = output + 1 if target is None else None
    mirror = [aux, *range(width, aux)]
    if reference is not None:
        _bell_pair(circuit, 0, reference)
    else:
        circuit.prepare_state(target, 0, label="Input")
    _bell_pair(circuit, aux, output)
    circuit.compose(_scrambling_unitary(width, depth, architecture, seed), range(width), inplace=True)
    circuit.compose(_conjugate_unitary(width, depth, architecture, seed), mirror, inplace=True)
    return circuit, mirror, output, reference


@lru_cache(maxsize=32)
def _bell_effect_root(noise: str, strength: float) -> Operator:
    error = _noise_error(noise, strength)
    if error is None:
        return Operator(BELL_PROJECTOR)
    kraus = Kraus(error.to_quantumchannel()).data
    effect = np.zeros_like(BELL_PROJECTOR, dtype=complex)
    for first in kraus:
        for second in kraus:
            operator = np.kron(second, first)
            effect += operator.conj().T @ BELL_PROJECTOR @ operator
    values, vectors = np.linalg.eigh(effect)
    return Operator((vectors * np.sqrt(np.clip(values, 0, None))) @ vectors.conj().T)


def _postselect(
    circuit: QuantumCircuit, pairs: list[tuple[int, int]], keep: Sequence[int], noise: str, strength: float,
) -> tuple[float, np.ndarray | None]:
    state = Statevector.from_instruction(circuit)
    if pairs:
        effect_root = _bell_effect_root(noise, strength)
        for first, second in pairs:
            state = state.evolve(effect_root, qargs=[first, second])
    norm_squared = float(np.vdot(state.data, state.data).real)
    if norm_squared <= EPSILON:
        return 0.0, None
    normalized = Statevector(state.data / np.sqrt(norm_squared))
    return _unit_interval(norm_squared), _reduced(normalized, keep).data


@lru_cache(maxsize=96)
def _entangled_decoder(
    black_hole_qubits: int, radiation_qubits: int, depth: int, architecture: str,
    seed: int, noise: str, strength: float,
) -> tuple[float, float | None]:
    circuit, mirror, output, reference = _decoder_circuit(None, black_hole_qubits, depth, architecture, seed)
    radiation = _radiation(black_hole_qubits + 1, radiation_qubits)
    pairs = [(index, mirror[index]) for index in radiation]
    probability, density = _postselect(circuit, pairs, [output, reference], noise, strength)
    fidelity = _unit_interval(np.vdot(BELL, density @ BELL)) if density is not None else None
    return probability, fidelity


def decode(
    state: StateInput = "plus-i", black_hole_qubits: int = 2, radiation_qubits: int = 2,
    depth: int = 3, architecture: str = "random", seed: int = 0, noise: str = "none",
    strength: float = 0.0, shots: int = 0, *, include_circuit: bool = True,
) -> dict:
    """Run Yoshida–Kitaev Bell post-selection using early and emitted radiation."""
    _sample_parameters(shots, seed)
    _validate_scrambling(black_hole_qubits, radiation_qubits, depth, architecture, seed)
    target = prepare_state(state)
    error = _noise_error(noise, strength)
    circuit, mirror, output, _ = _decoder_circuit(target, black_hole_qubits, depth, architecture, seed)
    radiation = _radiation(black_hole_qubits + 1, radiation_qubits)
    pairs = [(index, mirror[index]) for index in radiation]
    probability, density = _postselect(circuit, pairs, [output], noise, strength)
    entangled_probability, entanglement_fidelity = _entangled_decoder(
        black_hole_qubits, radiation_qubits, depth, architecture, seed, noise, strength,
    )

    probabilities = _one_qubit_probabilities(DensityMatrix(density)) if density is not None else None
    joint = {label: probability * probabilities[label] if probabilities is not None else 0.0 for label in ("0", "1")}
    joint["failure"] = 1 - probability
    counts = _sample(joint, shots, np.random.default_rng(seed))

    if include_circuit and pairs:
        readout = ClassicalRegister(2 * len(pairs), "bell")
        circuit.add_register(readout)
        for pair_index, (first, second) in enumerate(pairs):
            if error is not None:
                for qubit in (first, second):
                    circuit.append(error.to_instruction(), [qubit])
            _bell_basis(circuit, first, second)
            circuit.measure([first, second], [readout[2 * pair_index], readout[2 * pair_index + 1]])
    return {
        "fidelity": _fidelity(target, density) if density is not None else None,
        "success_probability": probability,
        "entanglement_fidelity": entanglement_fidelity,
        "entangled_success_probability": entangled_probability,
        "output_density_matrix": _serialize_complex(density) if density is not None else None,
        "probabilities": probabilities,
        "outcome_probabilities": joint,
        "success_count": counts["0"] + counts["1"] if counts is not None else None,
        "failure_count": counts["failure"] if counts is not None else None,
        "counts": counts,
        "shots": shots,
        "registers": {
            "C": list(range(black_hole_qubits + 1 - radiation_qubits)), "D": radiation,
            "early": list(range(black_hole_qubits + 1, 2 * black_hole_qubits + 1)),
            "paired_radiation": [list(pair) for pair in pairs], "output": [output],
        },
        "circuit": _diagram(circuit) if include_circuit else None,
    }
