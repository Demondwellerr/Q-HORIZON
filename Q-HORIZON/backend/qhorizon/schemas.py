from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, StringConstraints, model_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Angles(Input):
    theta: FiniteFloat
    phi: FiniteFloat


class Amplitudes(Input):
    amplitudes: tuple[tuple[FiniteFloat, FiniteFloat], tuple[FiniteFloat, FiniteFloat]]


State = Literal["zero", "one", "plus", "minus", "plus-i", "minus-i"] | Angles | Amplitudes
Seed = Annotated[int, Field(ge=0, le=2**32-1)]
Shots = Annotated[int, Field(ge=0, le=8192)]
Architecture = Literal["identity", "local", "structured", "random"]
Noise = Literal["none", "depolarizing", "phase_damping", "amplitude_damping"]


class GateRotation(Input):
    gate: Literal["rx", "ry", "rz"]
    angle: FiniteFloat


class StateLab(Input):
    state: State = "zero"
    gates: list[Annotated[str, StringConstraints(max_length=12)] | GateRotation] = Field(default_factory=list, max_length=32)
    shots: Shots = 0
    seed: Seed = 0


class Teleport(Input):
    state: State = "plus-i"
    noise: Noise = "none"
    strength: FiniteFloat = Field(0, ge=0, le=1)
    shots: Shots = 0
    seed: Seed = 0


class Scramble(Input):
    state: State = "plus-i"
    black_hole_qubits: int = Field(2, ge=1, le=4)
    radiation_qubits: int = Field(2, ge=0, le=5)
    depth: int = Field(3, ge=0, le=24)
    architecture: Architecture = "random"
    seed: Seed = 0

    @model_validator(mode="after")
    def radiation_fits(self):
        if self.radiation_qubits > self.black_hole_qubits + 1:
            raise ValueError("Radiation qubits cannot exceed the message and black-hole registers combined")
        return self


class Decode(Scramble):
    noise: Noise = "none"
    strength: FiniteFloat = Field(0, ge=0, le=1)
    shots: Shots = 0


class RecoveryConfig(Input):
    black_hole_qubits: int = Field(2, ge=1, le=4)
    radiation_qubits: int = Field(2, ge=0, le=5)
    depth: int = Field(3, ge=0, le=24)
    architecture: Architecture = "random"
    noise: Noise = "none"
    strength: FiniteFloat = Field(0, ge=0, le=1)


class Classical(Input):
    config: RecoveryConfig | None = None
    seed: Seed = 42
    attempts_per_bit: int = Field(1, ge=1, le=64)


class TextRecovery(Classical):
    text: str = Field(min_length=1, max_length=64)


class ImageRecovery(Classical):
    data: str | None = Field(None, max_length=6_990_508)
    size: Literal[8, 16] = 8
    threshold: int = Field(128, ge=0, le=255)
    sample: str = Field("orbit", max_length=24)


class SweepConfig(RecoveryConfig):
    state: State | None = None
    text: str | None = Field(None, max_length=64)
    size: Literal[8, 16] | None = None
    threshold: int | None = Field(None, ge=0, le=255)
    sample: str | None = Field(None, max_length=24)
    classical_mode: Literal["text", "image"] | None = None
    attempts_per_bit: int | None = Field(None, ge=1, le=64)


class Sweep(Input):
    kind: Literal["noise", "depth", "radiation", "architecture", "input", "classical"]
    values: list[str | FiniteFloat | int | Angles | Amplitudes] | None = Field(None, min_length=1, max_length=12)
    config: SweepConfig | None = None
    seed: Seed = 42
    repetitions: int = Field(3, ge=1, le=8)
    shots: int = Field(128, ge=1, le=4096)


class Credentials(Input):
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    password: str = Field(min_length=12, max_length=128)
