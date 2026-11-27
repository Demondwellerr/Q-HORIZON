"""Post-selected classical recovery and reproducible simulation studies."""

from __future__ import annotations

import base64
import csv
import io
import json
import platform
import statistics
import time
from collections.abc import Callable
from importlib.metadata import version

import numpy as np
from PIL import Image, ImageDraw, ImageOps, UnidentifiedImageError

from .quantum import decode

Progress = Callable[[float], None]

DECODER_DEFAULTS = {
    "black_hole_qubits": 2,
    "radiation_qubits": 2,
    "depth": 3,
    "architecture": "random",
    "noise": "none",
    "strength": 0.0,
}
NOISE_MODELS = ("depolarizing", "phase_damping", "amplitude_damping")
SAMPLES = ("orbit", "constellation")
MAX_TEXT_BYTES = 48
MAX_IMAGE_BYTES = 5 * 1024**2
MAX_IMAGE_PIXELS = 4096**2
BIT_BATCH_SIZE = 32


def _versions() -> dict:
    return {
        "python": platform.python_version(),
        "qiskit": version("qiskit"),
        "qiskit-aer": version("qiskit-aer"),
        "numpy": version("numpy"),
        "scipy": version("scipy"),
        "pillow": version("pillow"),
    }


def _decoder_config(config: dict | None) -> dict:
    params = DECODER_DEFAULTS.copy()
    params.update((key, config[key]) for key in params if config and key in config)
    if config and "strength" in config and "noise" not in config:
        params["noise"] = "depolarizing"
    return params


def _integer(value: object, name: str, low: int, high: int) -> int:
    if type(value) is not int or not low <= value <= high:
        raise ValueError(f"{name} must be an integer from {low} to {high}")
    return value


def _recover_bits(
    bits: list[int], params: dict, seed: int, attempts_per_bit: int, progress: Progress | None
) -> dict:
    _integer(seed, "Seed", 0, 2**32 - 1)
    _integer(attempts_per_bit, "Attempts per bit", 1, 256)
    rng = np.random.default_rng(seed)
    outcomes = {}
    for bit in sorted(set(bits)):
        simulation = decode(state=("zero", "one")[bit], seed=seed, shots=0, include_circuit=False, **params)
        probabilities = simulation["outcome_probabilities"]
        vector = np.array([probabilities[key] for key in ("0", "1", "failure")])
        vector = np.clip(vector, 0.0, 1.0)
        outcomes[bit] = vector / vector.sum()

    recovered: list[int | None] = []
    attempts_per_position: list[int] = []
    for start in range(0, len(bits), BIT_BATCH_SIZE):
        batch = bits[start : start + BIT_BATCH_SIZE]
        cumulative = np.cumsum([outcomes[bit][:2] for bit in batch], axis=1)
        samples = rng.random((len(batch), attempts_per_bit))
        accepted = samples < cumulative[:, 1, None]
        for index, attempts in enumerate(accepted):
            if attempts.any():
                first = int(attempts.argmax())
                recovered.append(int(samples[index, first] >= cumulative[index, 0]))
                attempts_per_position.append(first + 1)
            else:
                recovered.append(None)
                attempts_per_position.append(attempts_per_bit)
        if progress:
            progress(min(len(recovered) / len(bits), 1.0))

    correct = sum(actual == target for target, actual in zip(bits, recovered, strict=True))
    successes = sum(bit is not None for bit in recovered)
    failures = sum(attempts_per_position) - successes
    errors = successes - correct
    erasures = len(bits) - successes
    weights = {bit: bits.count(bit) for bit in outcomes}
    expected_successes = sum(count * (1 - outcomes[bit][2]) for bit, count in weights.items())
    expected_correct = sum(count * outcomes[bit][bit] for bit, count in weights.items())
    return {
        "bits": bits,
        "recovered_bits": recovered,
        "original_binary": "".join(map(str, bits)),
        "recovered_binary": "".join("?" if bit is None else str(bit) for bit in recovered),
        "success_count": successes,
        "failure_count": failures,
        "attempt_count": successes + failures,
        "attempts_used_by_bit": attempts_per_position,
        "recovered_bit_count": successes,
        "correct_bit_count": correct,
        "bit_error_count": errors,
        "bit_error_rate": errors / successes if successes else None,
        "erasure_count": erasures,
        "erasure_rate": erasures / len(bits),
        "correct_bit_fraction": correct / len(bits),
        "sampled_success_probability": successes / (successes + failures),
        "success_probability": float(expected_successes / len(bits)),
        "fidelity": float(expected_correct / expected_successes) if expected_successes else None,
        "outcome_probabilities": {
            str(bit): dict(zip(("0", "1", "failure"), vector.tolist(), strict=True))
            for bit, vector in outcomes.items()
        },
    }


def _decode_text(bits: list[int | None]) -> tuple[str, list[int | None]]:
    data: list[int | None] = []
    for start in range(0, len(bits), 8):
        byte_bits = bits[start : start + 8]
        if None in byte_bits:
            data.append(None)
        else:
            data.append(int("".join(map(str, byte_bits)), 2))

    fragments = []
    known = bytearray()
    for byte in data:
        if byte is None:
            if known:
                fragments.append(known.decode("utf-8", errors="replace"))
                known.clear()
            fragments.append("\uFFFD")
        else:
            known.append(byte)
    fragments.append(known.decode("utf-8", errors="replace"))
    return "".join(fragments), data


def recover_text(
    text: str,
    config: dict | None = None,
    *,
    seed: int = 42,
    attempts_per_bit: int = 1,
    progress: Progress | None = None,
) -> dict:
    """Encode UTF-8 bytes in the computational basis and measure accepted decodes."""
    start = time.perf_counter()
    if not isinstance(text, str):
        raise ValueError("Text must be a string")
    try:
        source = text.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ValueError("Text must be valid UTF-8") from exc
    if not 1 <= len(source) <= MAX_TEXT_BYTES:
        raise ValueError(f"Text must contain between 1 and {MAX_TEXT_BYTES} UTF-8 bytes")
    bits = np.unpackbits(np.frombuffer(source, dtype=np.uint8)).tolist()
    params = _decoder_config(config)
    result = _recover_bits(bits, params, seed, attempts_per_bit, progress)
    decoded, measured_bytes = _decode_text(result["recovered_bits"])

    correct_characters = 0
    offset = 0
    for char in text:
        encoded_char = list(char.encode("utf-8"))
        end = offset + len(encoded_char)
        correct_characters += measured_bytes[offset:end] == encoded_char
        offset = end
    return {
        **result,
        "mode": "text",
        "original_text": text,
        "recovered_text": decoded,
        "original_utf8": list(source),
        "recovered_bytes": measured_bytes,
        "encoded_qubits": [f"|{bit}⟩" for bit in bits],
        "character_accuracy": correct_characters / len(text),
        "correct_character_count": correct_characters,
        "character_count": len(text),
        "config": {**params, "attempts_per_bit": attempts_per_bit},
        "seed": seed,
        "execution_seconds": time.perf_counter() - start,
    }


def _sample_image(name: str) -> Image.Image:
    if name not in SAMPLES:
        raise ValueError(f"Sample must be one of {', '.join(SAMPLES)}")
    image = Image.new("RGB", (128, 128), "#101729")
    draw = ImageDraw.Draw(image)
    if name == "orbit":
        draw.ellipse((7, 41, 121, 89), outline="#f6c378", width=13)
        draw.ellipse((32, 30, 96, 96), fill="#ebe5d9")
        draw.ellipse((44, 42, 84, 84), fill="#0c1322")
        draw.arc((7, 41, 121, 89), 0, 180, fill="#ffd396", width=13)
    else:
        positions = [(20, 85), (39, 42), (62, 58), (80, 22), (106, 44), (102, 94)]
        draw.line(positions, fill="#d1def5", width=10)
        for x, y in positions:
            draw.ellipse((x - 10, y - 10, x + 10, y + 10), fill="#ffffff")
    return image


def _read_image(data: bytes) -> Image.Image:
    if len(data) > MAX_IMAGE_BYTES:
        raise ValueError("Upload a PNG or JPEG with a file size of 5 MiB or less")
    try:
        with Image.open(io.BytesIO(data), formats=("PNG", "JPEG")) as image:
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise ValueError("Upload an image with at most 16,777,216 pixels")
            oriented = ImageOps.exif_transpose(image)
            # Flatten transparency against black to match the preview and pixel encoding.
            rgba = oriented.convert("RGBA")
            background = Image.new("RGBA", rgba.size, (0, 0, 0, 255))
            background.alpha_composite(rgba)
            return background.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Upload a valid PNG or JPEG image") from exc


def _png_data(image: Image.Image, maximum: int = 768) -> str:
    preview = image.copy()
    preview.thumbnail((maximum, maximum))
    buffer = io.BytesIO()
    preview.save(buffer, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


def recover_image(
    data: bytes | None = None,
    config: dict | None = None,
    *,
    size: int = 8,
    threshold: int = 128,
    sample: str = "orbit",
    seed: int = 42,
    attempts_per_bit: int = 1,
    progress: Progress | None = None,
) -> dict:
    """Recover the thresholded pixel representation and display erasures in orange."""
    start = time.perf_counter()
    if type(size) is not int or size not in (8, 16):
        raise ValueError("Image size must be 8 or 16 pixels per side")
    _integer(threshold, "Threshold", 0, 255)
    original = _sample_image(sample) if data is None else _read_image(data)
    grayscale = original.convert("L").resize((size, size), Image.Resampling.LANCZOS)
    pixels = np.asarray(grayscale)
    encoded = (pixels >= threshold).astype(np.uint8)
    params = _decoder_config(config)
    result = _recover_bits(encoded.ravel().tolist(), params, seed, attempts_per_bit, progress)

    palette = {0: (0, 0, 0), 1: (255, 255, 255), None: (255, 138, 50)}
    recovered_array = np.array([palette[bit] for bit in result["recovered_bits"]], dtype=np.uint8)
    recovered_image = Image.fromarray(recovered_array.reshape(size, size, 3))
    return {
        **result,
        "mode": "image",
        "original_image": _png_data(original),
        "grayscale_image": _png_data(grayscale),
        "encoded_image": _png_data(Image.fromarray(encoded * 255)),
        "recovered_image": _png_data(recovered_image),
        "pixel_accuracy": result["correct_bit_fraction"],
        "conditional_pixel_accuracy": (
            1 - result["bit_error_rate"] if result["bit_error_rate"] is not None else None
        ),
        "mean_squared_error": result["bit_error_rate"],
        "mse_units": "0–1 monochrome intensity, recovered pixels only",
        "erasure_color": "#FF8A32",
        "config": {
            **params,
            "size": size,
            "threshold": threshold,
            "sample": sample if data is None else None,
            "attempts_per_bit": attempts_per_bit,
        },
        "seed": seed,
        "execution_seconds": time.perf_counter() - start,
    }


def _study_cases(kind: str, values: list | None, params: dict) -> list[tuple[str, object, dict]]:
    default_values = {
        "noise": [0, 0.02, 0.05, 0.1, 0.2, 0.4],
        "depth": [0, 1, 2, 4, 8],
        "radiation": list(range(params["black_hole_qubits"] + 2)),
        "architecture": ["identity", "local", "structured", "random"],
        "input": ["zero", "one", "plus", "plus-i", {"theta": 1.17, "phi": 0.83}],
        "classical": [0, 0.05, 0.1, 0.2],
    }
    keys = {"depth": "depth", "radiation": "radiation_qubits", "architecture": "architecture", "input": "state"}
    if kind not in default_values:
        raise ValueError(f"Study must be one of {', '.join(default_values)}")
    if values is None:
        values = default_values[kind]
    if not isinstance(values, list) or not 1 <= len(values) <= 16:
        raise ValueError("A sweep requires between 1 and 16 parameter values")

    if kind in ("noise", "classical"):
        if any(type(value) not in (float, int) or not 0 <= value <= 1 for value in values):
            raise ValueError("Noise strength must be between 0 and 1")
        models = NOISE_MODELS if kind == "noise" else (params["noise"],)
        return [(model, value, {"strength": value, "noise": model}) for model in models for value in values]
    return [(kind, value, {keys[kind]: value}) for value in values]


def _classical_study(
    config: dict, params: dict, seed: int, shots: int
) -> tuple[dict, dict]:
    mode = config.get("classical_mode", config.get("mode", "text"))
    kwargs = {
        "config": params,
        "seed": seed,
        "attempts_per_bit": config.get("attempts_per_bit", min(shots, 32)),
    }
    if mode == "text":
        result = recover_text(config.get("text", "Q"), **kwargs)
        accuracy = result["character_accuracy"]
        data = {
            "original_text": result["original_text"],
            "recovered_text": result["recovered_text"],
        }
    elif mode == "image":
        result = recover_image(
            sample=config.get("sample", "orbit"),
            size=config.get("size", 8),
            threshold=config.get("threshold", 128),
            **kwargs,
        )
        accuracy = result["pixel_accuracy"]
        data = {"size": result["config"]["size"]}
    else:
        raise ValueError("Classical study mode must be text or image")
    fields = (
        "fidelity", "success_probability", "sampled_success_probability", "bit_error_rate",
        "erasure_rate", "success_count", "failure_count", "attempt_count", "bits",
        "recovered_bits", "attempts_used_by_bit", "outcome_probabilities", "execution_seconds",
    )
    run = {**data, **{field: result[field] for field in fields}, "accuracy": accuracy}
    return run, result["config"]


def _point_statistics(rows: list[dict], metric_names: list[str]) -> tuple[dict, dict]:
    means = {}
    standard_deviations = {}
    for name in metric_names:
        numbers = [row[name] for row in rows if row[name] is not None]
        means[name] = statistics.fmean(numbers) if numbers else None
        standard_deviations[name] = statistics.stdev(numbers) if len(numbers) > 1 else None
    return means, standard_deviations


def run_sweep(
    kind: str,
    values: list | None = None,
    config: dict | None = None,
    *,
    seed: int = 42,
    repetitions: int = 3,
    shots: int = 128,
    progress: Progress | None = None,
) -> dict:
    """Sweep a controlled parameter with matched seeded circuits across points."""
    start = time.perf_counter()
    _integer(seed, "Seed", 0, 2**32 - 1)
    _integer(repetitions, "Repetitions", 1, 16)
    _integer(shots, "Shots", 1, 8192)
    requested = config or {}
    params = _decoder_config(config)
    if kind == "classical" and params["noise"] == "none":
        params["noise"] = "depolarizing"
    params["black_hole_qubits"] = _integer(params["black_hole_qubits"], "Black-hole qubits", 1, 5)
    cases = _study_cases(kind, values, params)
    # Reuse the same circuit seed at each parameter point within a repetition.
    seeds = np.random.SeedSequence(seed).generate_state(repetitions).tolist()
    metrics = ["fidelity", "success_probability", "sampled_success_probability"]
    if kind == "classical":
        metrics.extend(("bit_error_rate", "erasure_rate", "accuracy"))
    else:
        metrics.extend(("entanglement_fidelity", "entangled_success_probability"))
    points = []
    completed = 0
    config = {**params, "state": requested.get("state", "plus-i")}

    for series, value, overrides in cases:
        run_config = {**config, **overrides}
        runs = []
        for index, run_seed in enumerate(seeds):
            run_start = time.perf_counter()
            if kind == "classical":
                row, effective_config = _classical_study(requested, run_config, run_seed, shots)
                row["config"] = effective_config
            else:
                result = decode(**run_config, seed=run_seed, shots=shots, include_circuit=False)
                row = {
                    "config": run_config,
                    "fidelity": result["fidelity"],
                    "success_probability": result["success_probability"],
                    "entanglement_fidelity": result["entanglement_fidelity"],
                    "entangled_success_probability": result["entangled_success_probability"],
                    "sampled_success_probability": result["success_count"] / shots,
                    "success_count": result["success_count"],
                    "failure_count": result["failure_count"],
                    "attempt_count": shots,
                    "counts": result["counts"],
                    "outcome_probabilities": result["outcome_probabilities"],
                    "execution_seconds": time.perf_counter() - run_start,
                }
            runs.append({**row, "repetition": index + 1, "seed": run_seed})
            completed += 1
            if progress:
                progress(completed / (len(cases) * repetitions))
        means, standard_deviations = _point_statistics(runs, metrics)
        points.append({
            "series": series,
            "value": value,
            "mean": means,
            "stddev": standard_deviations,
            "success_count": sum(row["success_count"] for row in runs),
            "failure_count": sum(row["failure_count"] for row in runs),
            "raw_results": runs,
        })

    return {
        "kind": kind,
        "config": {**requested, **config},
        "seed": seed,
        "repetitions": repetitions,
        "shots": None if kind == "classical" else shots,
        "attempts_per_bit": points[0]["raw_results"][0]["config"]["attempts_per_bit"]
        if kind == "classical" else None,
        "points": points,
        "success_count": sum(point["success_count"] for point in points),
        "failure_count": sum(point["failure_count"] for point in points),
        "execution_seconds": time.perf_counter() - start,
        "simulator": "Exact Qiskit state evolution with seeded sampling of Bell projection outcomes",
        "versions": _versions(),
        "uncertainty": "Sample standard deviation across repetitions. One repetition gives no error bar.",
        "measurement": (
            "Accuracy counts erasures as incorrect. Bit error rate uses recovered bits only."
            if kind == "classical"
            else "Fidelity and success probability are exact for each circuit. Counts are sampled from the joint outcome distribution."
        ),
    }


def experiment_csv(result: dict) -> str:
    """Export one row per repetition with its parameter, raw metrics and point statistics."""
    stream = io.StringIO(newline="")
    metrics = list(result["points"][0]["mean"])
    fields = [
        "study", "series", "value", "experiment_seed", "repetition", "seed", "shots", "attempt_count",
        "success_count", "failure_count", "execution_seconds", "config", "versions", "raw_result",
        *metrics,
        *(f"mean_{metric}" for metric in metrics),
        *(f"stddev_{metric}" for metric in metrics),
    ]
    writer = csv.DictWriter(stream, fieldnames=fields)
    writer.writeheader()
    for point in result["points"]:
        for row in point["raw_results"]:
            writer.writerow({
                "study": result["kind"],
                "series": point["series"],
                "value": json.dumps(point["value"], ensure_ascii=False),
                "experiment_seed": result["seed"],
                "repetition": row["repetition"],
                "seed": row["seed"],
                "shots": result["shots"],
                "attempt_count": row["attempt_count"],
                "success_count": row["success_count"],
                "failure_count": row["failure_count"],
                "execution_seconds": row["execution_seconds"],
                "config": json.dumps(row["config"], ensure_ascii=False),
                "versions": json.dumps(result["versions"]),
                "raw_result": json.dumps(row, ensure_ascii=False),
                **{metric: row[metric] for metric in metrics},
                **{f"mean_{metric}": point["mean"][metric] for metric in metrics},
                **{f"stddev_{metric}": point["stddev"][metric] for metric in metrics},
            })
    return stream.getvalue()
