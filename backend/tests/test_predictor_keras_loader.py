"""Loader/forward-pass tests for the Keras 3 finger-spelling MLP (NumPy inference)."""

from __future__ import annotations

import io
import json
import sys
import zipfile
from pathlib import Path

import h5py
import numpy as np
import pytest

BASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE_DIR))

from src.ml.predictor import KhmerHandPredictor  # noqa: E402

DENSE_LAYERS = ("dense", "dense_1", "dense_2")
BN_LAYERS = ("batch_normalization", "batch_normalization_1", "batch_normalization_2")
OUTPUT_LAYER = "dense_3"
SIZES = (126, 8, 6, 4, 5)  # input -> three hidden blocks -> classes
LABELS = ["!", "No_Action", "ក", "ខ", "១"]

REAL_MODEL = BASE_DIR / "ml" / "models" / "finger_spelling" / "best_mlp_model.keras"
REAL_MAPPING = BASE_DIR / "ml" / "models" / "finger_spelling" / "class_mapping.json"
SENTENCE_MODEL = BASE_DIR / "ml" / "models" / "sentence_spelling" / "model.weights.h5"
SENTENCE_MAPPING = BASE_DIR / "ml" / "models" / "sentence_spelling" / "class_mapping.json"


def _write_weights(rng: np.random.Generator) -> tuple[bytes, list[dict[str, np.ndarray]], dict]:
    """Build a Keras 3 ``model.weights.h5`` with random weights; return it plus the arrays."""
    blocks: list[dict[str, np.ndarray]] = []
    buffer = io.BytesIO()
    with h5py.File(buffer, "w") as file:
        for index, (dense, bn) in enumerate(zip(DENSE_LAYERS, BN_LAYERS)):
            n_in, n_out = SIZES[index], SIZES[index + 1]
            block = {
                "kernel": rng.normal(0, 0.5, (n_in, n_out)).astype(np.float32),
                "bias": rng.normal(0, 0.1, n_out).astype(np.float32),
                "gamma": rng.uniform(0.5, 1.5, n_out).astype(np.float32),
                "beta": rng.normal(0, 0.1, n_out).astype(np.float32),
                "mean": rng.normal(0, 0.2, n_out).astype(np.float32),
                "var": rng.uniform(0.5, 2.0, n_out).astype(np.float32),
            }
            blocks.append(block)
            file[f"layers/{dense}/vars/0"] = block["kernel"]
            file[f"layers/{dense}/vars/1"] = block["bias"]
            file[f"layers/{bn}/vars/0"] = block["gamma"]
            file[f"layers/{bn}/vars/1"] = block["beta"]
            file[f"layers/{bn}/vars/2"] = block["mean"]
            file[f"layers/{bn}/vars/3"] = block["var"]
        output = {
            "kernel": rng.normal(0, 0.5, (SIZES[-2], SIZES[-1])).astype(np.float32),
            "bias": rng.normal(0, 0.1, SIZES[-1]).astype(np.float32),
        }
        file[f"layers/{OUTPUT_LAYER}/vars/0"] = output["kernel"]
        file[f"layers/{OUTPUT_LAYER}/vars/1"] = output["bias"]
    return buffer.getvalue(), blocks, output


def _reference_probabilities(x: np.ndarray, blocks: list[dict], output: dict) -> np.ndarray:
    """Independent Dense -> BatchNorm -> ReLU forward pass (Keras 3 order)."""
    for block in blocks:
        x = x @ block["kernel"] + block["bias"]
        x = (x - block["mean"]) / np.sqrt(block["var"] + 1e-3) * block["gamma"] + block["beta"]
        x = np.maximum(x, 0.0)
    logits = x @ output["kernel"] + output["bias"]
    exp = np.exp(logits - logits.max())
    return exp / exp.sum()


@pytest.fixture
def synthetic_model(tmp_path: Path):
    rng = np.random.default_rng(7)
    weights, blocks, output = _write_weights(rng)

    keras_path = tmp_path / "model.keras"
    with zipfile.ZipFile(keras_path, "w") as archive:
        archive.writestr("model.weights.h5", weights)
        archive.writestr("config.json", "{}")
    bare_path = tmp_path / "model.weights.h5"
    bare_path.write_bytes(weights)

    mapping_path = tmp_path / "class_mapping.json"
    mapping_path.write_text(
        json.dumps({"index_to_label": {str(i): label for i, label in enumerate(LABELS)}}),
        encoding="utf-8",
    )
    return keras_path, bare_path, mapping_path, blocks, output


@pytest.mark.parametrize("which", ["keras", "bare"])
def test_forward_pass_matches_reference_for_keras_archive_and_bare_weights(
    synthetic_model, which
):
    keras_path, bare_path, mapping_path, blocks, output = synthetic_model
    model_path = keras_path if which == "keras" else bare_path
    predictor = KhmerHandPredictor(model_path, mapping_path)
    features = np.random.default_rng(3).normal(0, 0.6, SIZES[0]).astype(np.float32)

    result = predictor.predict(features)

    expected = _reference_probabilities(features, blocks, output)
    np.testing.assert_allclose(result.probabilities, expected, rtol=1e-5, atol=1e-6)
    assert result.predicted_class_index == int(np.argmax(expected))
    assert result.predicted_label == LABELS[int(np.argmax(expected))].replace("_", " ")
    assert predictor.output_dim == len(LABELS)
    assert predictor.label_count == len(LABELS)


def test_predict_rejects_wrong_feature_length(synthetic_model):
    keras_path, _, mapping_path, _, _ = synthetic_model
    predictor = KhmerHandPredictor(keras_path, mapping_path)

    with pytest.raises(ValueError, match="Expected 126 features"):
        predictor.predict(np.zeros(127, dtype=np.float32))


def test_category_none_reports_no_action_at_its_real_index(synthetic_model):
    keras_path, _, mapping_path, _, _ = synthetic_model
    predictor = KhmerHandPredictor(keras_path, mapping_path)

    result = predictor.predict(np.zeros(SIZES[0], dtype=np.float32), category="none")

    assert result.predicted_label == "No Action"
    assert result.predicted_class_index == LABELS.index("No_Action")
    assert result.confidence == 0.0


def test_missing_model_file_raises(tmp_path: Path):
    predictor = KhmerHandPredictor(tmp_path / "absent.keras", tmp_path / "absent.json")

    with pytest.raises(FileNotFoundError):
        predictor.predict(np.zeros(SIZES[0], dtype=np.float32))


@pytest.mark.skipif(
    not (REAL_MODEL.is_file() and SENTENCE_MODEL.is_file()),
    reason="model binaries are gitignored and not present in this checkout",
)
def test_shipped_model_matches_sentence_predictor_on_identical_weights():
    """The finger-spelling .keras and the sentence-spelling weights are the same
    export, so two independently written loaders must agree bit for bit."""
    from src.ml.sentence_predictor import SentenceHandPredictor

    finger = KhmerHandPredictor(REAL_MODEL, REAL_MAPPING)
    sentence = SentenceHandPredictor(SENTENCE_MODEL, SENTENCE_MAPPING)
    rng = np.random.default_rng(0)

    for _ in range(10):
        features = rng.normal(0, 0.6, 126).astype(np.float32)
        np.testing.assert_array_equal(
            finger.predict(features).probabilities,
            sentence.predict(features).probabilities,
        )
    assert finger.output_dim == finger.label_count == 128
