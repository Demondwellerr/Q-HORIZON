import numpy as np
import pytest
from qiskit.quantum_info import DensityMatrix, Operator, Statevector, partial_trace
from qiskit_aer.noise import amplitude_damping_error

from qhorizon.quantum import (
    BELL_PROJECTOR,
    _decoder_circuit,
    decode,
    prepare_state,
    scramble,
    state_lab,
    teleport,
)


def as_complex(values):
    array = np.asarray(values)
    return array[..., 0] + 1j * array[..., 1]


def test_state_lab_phase_rotation_and_exact_tomography():
    result = state_lab("zero", ["h", "sdg"], shots=512, seed=11)
    assert result["bloch"] == pytest.approx({"x": 0, "y": -1, "z": 0})
    assert result["probabilities"] == pytest.approx({"0": 0.5, "1": 0.5})
    assert result["tomography"]["measurements"]["y"]["counts"] == {"0": 0, "1": 512}
    assert sum(result["counts"].values()) == 512
    exact = state_lab({"theta": 1.1, "phi": -0.9})
    assert np.allclose(as_complex(exact["density_matrix"]), as_complex(exact["tomography"]["density_matrix"]))


def test_amplitude_input_normalizes_without_overflow():
    state = prepare_state({"amplitudes": [[1e308, 1e308], [0, -1e308]]})
    assert state.is_valid()
    assert np.allclose(state.data, np.array([1 + 1j, -1j]) / np.sqrt(3))
    with pytest.raises(ValueError, match="zero vector"):
        prepare_state({"amplitudes": [0, 0]})


@pytest.mark.parametrize(
    "state",
    ["zero", "one", "plus", "minus", "plus-i", "minus-i", {"theta": 0.83, "phi": -2.4}],
)
def test_ideal_teleportation_recovers_every_bell_branch(state):
    result = teleport(state, shots=100, seed=23)
    pure = prepare_state(state).data
    expected = np.outer(pure, pure.conj())
    assert result["fidelity"] == pytest.approx(1)
    assert list(result["measurement_probabilities"].values()) == pytest.approx([0.25] * 4)
    assert sum(result["measurement_counts"].values()) == 100
    assert np.allclose(as_complex(result["output_density_matrix"]), expected)
    for branch in result["conditional_density_matrices"].values():
        assert np.allclose(as_complex(branch), expected)


def test_teleportation_noise_damps_phase():
    result = teleport("plus-i", noise="phase_damping", strength=1)
    assert result["fidelity"] == pytest.approx(0.5)
    assert np.allclose(as_complex(result["output_density_matrix"]), np.eye(2) / 2)


@pytest.mark.parametrize("architecture", ["identity", "local"])
def test_identity_and_local_controls_cannot_recover_inaccessible_message(architecture):
    result = decode("minus-i", architecture=architecture, radiation_qubits=2)
    assert result["success_probability"] == pytest.approx(1)
    assert result["fidelity"] == pytest.approx(0.5)
    assert result["entanglement_fidelity"] == pytest.approx(0.25)
    assert np.allclose(as_complex(result["output_density_matrix"]), np.eye(2) / 2)


def test_radiation_accessibility_limits_and_register_permissions():
    empty = decode("plus-i", radiation_qubits=0, seed=27)
    assert empty["success_probability"] == pytest.approx(1)
    assert empty["fidelity"] == pytest.approx(0.5)
    assert empty["registers"]["paired_radiation"] == []
    full = decode("plus-i", radiation_qubits=3, seed=27, shots=250)
    assert full["success_probability"] == pytest.approx(0.25)
    assert full["fidelity"] == pytest.approx(1)
    assert full["entanglement_fidelity"] == pytest.approx(1)
    assert full["outcome_probabilities"] == pytest.approx({"0": 0.125, "1": 0.125, "failure": 0.75})
    assert full["success_count"] + full["failure_count"] == 250

    partial = decode("plus-i", radiation_qubits=2, seed=27)
    assert not set(partial["registers"]["C"]) & {
        index for pair in partial["registers"]["paired_radiation"] for index in pair
    }


@pytest.mark.parametrize("architecture", ["structured", "random"])
def test_reference_overlap_identity_and_reproducible_seed(architecture):
    result = decode("one", radiation_qubits=2, seed=27, architecture=architecture, shots=64)
    assert result["entangled_success_probability"] * result["entanglement_fidelity"] == pytest.approx(0.25)
    assert result["success_probability"] == pytest.approx(result["entangled_success_probability"])
    assert result == decode("one", radiation_qubits=2, seed=27, architecture=architecture, shots=64)
    if architecture == "random":
        other_seed = decode("one", radiation_qubits=2, seed=28, architecture=architecture)
        assert result["success_probability"] != pytest.approx(other_seed["success_probability"])


def test_reference_information_conservation():
    metrics = scramble(seed=35)["diagnostics"]
    assert metrics["mutual_information_ac"] + metrics["mutual_information_adr"] == pytest.approx(2)
    assert metrics["mutual_information_ar"] == pytest.approx(0)
    assert metrics["entropy_r"] == pytest.approx(2)


def test_noisy_decoder_matches_direct_density_matrix():
    strength = 0.39
    circuit, mirror, output, _ = _decoder_circuit(Statevector.from_label("l"), 1, 3, "random", 19)
    pair = [1, mirror[1]]
    channel = amplitude_damping_error(strength).to_quantumchannel()
    noisy = DensityMatrix.from_instruction(circuit)
    for wire in pair:
        noisy = noisy.evolve(channel, qargs=[wire])
    selected = noisy.evolve(Operator(BELL_PROJECTOR), qargs=pair)
    expected_probability = np.trace(selected.data).real
    trace_out = [index for index in range(circuit.num_qubits) if index != output]
    expected_density = partial_trace(selected, trace_out).data / expected_probability

    result = decode(
        "minus-i", black_hole_qubits=1, radiation_qubits=1,
        depth=3, architecture="random", seed=19, noise="amplitude_damping", strength=strength,
    )
    assert result["success_probability"] == pytest.approx(expected_probability)
    assert as_complex(result["output_density_matrix"]) == pytest.approx(expected_density)
