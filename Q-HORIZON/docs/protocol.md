# Quantum model and observables

Q-HORIZON models a finite-qubit information channel inspired by the black-hole information paradox. It assumes perfect access to early radiation and a known scrambling circuit. The model has no gravitational dynamics. The black-hole visualization illustrates its setting.

## Registers and scrambling

| Register | Role |
| --- | --- |
| A | One-qubit message |
| B | Old black hole with one to five qubits |
| R | Early radiation, initially Bell-paired qubit by qubit with B |
| C | Outputs of the scrambler that remain inaccessible |
| D | Accessible emitted outputs |
| A′ | Decoder ancilla, initially Bell-paired with output T |
| C′ and D′ | Decoder outputs corresponding to C and D |
| T | Recovered message |
| Q | Optional untouched reference, initially Bell-paired with A |

The inputs to U are A followed by B. For n = 1 + |B| qubits and r configured radiation qubits, the first n − r outputs belong to C and the last r belong to D. The project numbers wires from zero. Qiskit displays basis indices in little-endian wire order, with the highest wire index on the left.

The identity circuit provides a control. The local architecture applies one-qubit rotations. The structured architecture interleaves local RY/RZ gates with alternating nearest-neighbor CNOT layers. The random architecture uses independent Haar one- and two-qubit unitaries on the same brickwork layout, seeded through NumPy and Qiskit. Depth counts architecture layers. The random circuit samples local gates and does not generally have the same distribution as a Haar draw on all of A and B.

The scrambling lab computes von Neumann entropy in bits. For channel diagnostics, it prepares A entangled with Q and computes I(Q:X) = S(Q) + S(X) − S(QX) for X ∈ {C, D, R, DR}, alongside entropies for the configured pure input. A small I(Q:C) indicates little reference correlation in the remaining black hole. Early radiation alone has I(Q:R) = 0. The two complementary reductions give I(Q:C) + I(Q:DR) = 2 bits.

## Yoshida–Kitaev probabilistic decoder

The decoder implements the qubit protocol in Section 4 of Yoshida and Kitaev, with notation adjusted to call the early radiation R.

1. Prepare the input on A and generate Bell pairs between B and R.
2. Evolve A and B by U, exposing D while leaving C inaccessible.
3. The decoder prepares a Bell pair between A′ and T. It acts on A′ and R with the elementwise complex conjugate U*, in the same gate order and computational basis.
4. Measure each corresponding pair of wires in D and D′ in the Bell basis using CNOT, Hadamard and computational-basis readout. Accept the outcome 00 for every pair. This is equivalent to the normalized Bell projector P onto Φ⁺ across D and D′.
5. Trace out every wire except T from the selected branch. With the reference present, keep QT and measure its Bell-state overlap.

Write the state immediately before projection as Ψ. The success probability is p = ⟨Ψ|P|Ψ⟩. For p > 0, the conditional output is ρ_T = Tr_non-T(P |Ψ⟩⟨Ψ| P) / p. For message |ψ⟩, the conditional fidelity is ⟨ψ|ρ_T|ψ⟩. The entangled-input run separately reports p_e and entanglement fidelity F_e = ⟨Φ⁺|ρ_QT|Φ⁺⟩. If selection has zero support, the conditional metrics are undefined.

Analytical checks for ideal circuits include the following.

- With zero emitted qubits, the selection event is vacuous with p = 1. The untouched output is maximally mixed, giving conditional pure-state fidelity 1/2 and entanglement fidelity 1/4.
- Identity and local controls without the message output in D yield the same values. The early-radiation pairs pass selection while the receiver learns nothing about A.
- With all outputs accessible, p = 1/4 and the conditional state is the input. The all-output Bell projector is invariant under U ⊗ U*, leaving the usual single-qubit Bell transfer.
- For an ideal Bell reference, p_e F_e = 1/4 for any U in this model. Contracting the reference and T onto Φ⁺ prepares a virtual A–A′ Bell pair with amplitude 1/2. A–A′ together with B–R is invariant under U ⊗ U*, so every subsequent D–D′ Bell projection passes in that component.

## Noise, ordinary teleportation and finite sampling

Decoder noise acts independently on each selected wire in D and its counterpart in D′ immediately before Bell measurement. The available channels are one-qubit depolarization, phase damping and amplitude damping using Qiskit Aer error definitions. For a channel N with Kraus operators Eᵢ, the exact simulation computes the effective Bell effect M = Σᵢⱼ (Eᵢ ⊗ Eⱼ)† P (Eᵢ ⊗ Eⱼ). Acting with √M on each measured pair and tracing out those wires gives the same conditional state on the untouched output as applying the full channel followed by Bell post-selection. This method avoids constructing the full noisy density matrix. The scrambler itself is ideal.

The separate teleportation lab projects the two sender wires onto each of the four Bell outcomes and applies the appropriate X and Z corrections to the receiver. All four branches count toward its output. Its optional noise acts on the receiver’s half of the Bell resource before the Bell measurement.

Sampled counts come from seeded categorical draws with probabilities computed from the circuits. Exact fidelities and probabilities are independent of the optional shot count. State tomography estimates Pauli expectations from independent X, Y and Z measurements. It projects a sampled Bloch vector outside the physical ball onto the surface before conversion to a density matrix.

For the classical demonstrations, the decoder outcome distribution includes accepted zero, accepted one and rejected shots. A rejected attempt carries no recovered bit. The classical pipeline records unresolved bits when it has no accepted attempt for a bit.

## References

- Patrick Hayden and John Preskill, *Black holes as mirrors: quantum information in random subsystems* (2007). [arXiv](https://arxiv.org/abs/0708.4025)
- Beni Yoshida and Alexei Kitaev, *Efficient decoding for the Hayden–Preskill protocol* (2017). [arXiv](https://arxiv.org/abs/1710.03363)
- K. A. Landsman et al., *Verified quantum information scrambling* (2019). [Nature](https://doi.org/10.1038/s41586-019-0951-6)
- IBM Quantum, *Qiskit Statevector API*. [Documentation](https://quantum.cloud.ibm.com/docs/en/api/qiskit/qiskit.quantum_info.Statevector)
