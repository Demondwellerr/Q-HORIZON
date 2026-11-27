import base64
import csv
import io

import pytest
from PIL import Image

from qhorizon.research import experiment_csv, recover_image, recover_text, run_sweep

FULL_IDENTITY = {
    "black_hole_qubits": 1,
    "radiation_qubits": 2,
    "architecture": "identity",
    "depth": 0,
}


def test_text_preserves_utf8_through_full_radiation():
    result = recover_text("Qλ🌌", FULL_IDENTITY, seed=3, attempts_per_bit=128)

    assert result["recovered_text"] == "Qλ🌌"
    assert result["original_binary"] == result["recovered_binary"]
    assert result["character_accuracy"] == 1
    assert result["bit_error_rate"] == 0
    assert result["erasure_count"] == 0
    assert result["failure_count"] > 0
    assert result["attempt_count"] == sum(result["attempts_used_by_bit"])


def test_erased_bits_are_preserved_and_never_substituted():
    result = recover_text("Q", FULL_IDENTITY, seed=42, attempts_per_bit=1)

    assert result["erasure_count"] > 0
    assert result["erasure_count"] == result["recovered_binary"].count("?")
    assert result["recovered_text"] == "�"
    assert result["recovered_bytes"] == [None]
    assert result["character_accuracy"] == 0
    assert result["failure_count"] == result["erasure_count"]


def test_png_upload_and_erasure_color():
    source = Image.new("RGB", (16, 16), "white")
    source.paste("black", (0, 0, 8, 16))
    png = io.BytesIO()
    source.save(png, format="PNG")
    result = recover_image(
        png.getvalue(), FULL_IDENTITY, size=8, threshold=128, seed=3
    )

    assert result["bits"] == [0, 0, 0, 0, 1, 1, 1, 1] * 8
    assert result["mean_squared_error"] == 0
    assert 0 < result["pixel_accuracy"] < 1
    payload = base64.b64decode(result["recovered_image"].split(",", 1)[1])
    with Image.open(io.BytesIO(payload)) as reconstructed:
        assert reconstructed.size == (8, 8)
        assert sum(pixel == (255, 138, 50) for pixel in reconstructed.get_flattened_data()) == result["erasure_count"]

    with pytest.raises(ValueError, match="valid PNG or JPEG"):
        recover_image(b"invalid", FULL_IDENTITY)


@pytest.mark.parametrize("sample", ["orbit", "constellation"])
def test_sample_images_retain_foreground_at_default_threshold(sample):
    result = recover_image(config=FULL_IDENTITY, sample=sample)

    assert set(result["bits"]) == {0, 1}


@pytest.mark.parametrize(
    ("kind", "values"),
    [
        ("noise", [0, 0.1]),
        ("depth", [0, 2]),
        ("radiation", [0, 2]),
        ("architecture", ["identity", "random"]),
        ("input", ["plus-i", {"theta": 1.17, "phi": 0.83}]),
        ("classical", [0, 0.1]),
    ],
)
def test_research_studies_export_traceable_runs(kind, values):
    progress = []
    result = run_sweep(
        kind, values, FULL_IDENTITY, seed=4, repetitions=2, shots=16, progress=progress.append
    )

    assert len(result["points"]) == (6 if kind == "noise" else 2)
    assert progress[-1] == 1
    assert progress == sorted(progress)
    assert result["success_count"] == sum(point["success_count"] for point in result["points"])
    assert result["failure_count"] == sum(point["failure_count"] for point in result["points"])
    assert result["versions"]["qiskit"]
    for point in result["points"]:
        assert 0 <= point["mean"]["success_probability"] <= 1
        assert point["stddev"]["success_probability"] is not None
        assert len(point["raw_results"]) == 2
        assert [run["seed"] for run in point["raw_results"]] == [
            run["seed"] for run in result["points"][0]["raw_results"]
        ]
        for row in point["raw_results"]:
            assert row["success_count"] + row["failure_count"] == row["attempt_count"]

    rows = list(csv.DictReader(io.StringIO(experiment_csv(result))))
    assert len(rows) == 2 * len(result["points"])
    assert all(row["study"] == kind and row["raw_result"] for row in rows)
