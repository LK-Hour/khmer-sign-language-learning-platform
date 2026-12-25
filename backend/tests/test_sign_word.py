"""Per-sign word models: NumPy runtime, export, service, REST endpoint and WebSocket message."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi import FastAPI, WebSocketDisconnect
from fastapi.testclient import TestClient

BASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE_DIR))

from src.api.deps import get_optional_user  # noqa: E402
from src.api.routes.word_detection import word_predict  # noqa: E402
from src.api.routes.word_detection.word_predict_ws import handle_websocket  # noqa: E402
from src.core.config import settings  # noqa: E402
from src.ml.sign_word import SignRejected, SignWordPredictor  # noqa: E402
from src.ml.sign_word.export import FORMAT_VERSION, META_KEY  # noqa: E402
from src.ml.sign_word.features import build_sequence  # noqa: E402
from src.services.word_detection import word_sign_prediction_service as sign_service  # noqa: E402

needs_torch = pytest.mark.skipif(importlib.util.find_spec("torch") is None, reason="torch not installed")
GUEST = {"X-KSL-Guest-Id": "guest_test"}
LABELS = ["ក", "ខ", "គ", "ឃ"]
LSTM_CONFIG = {"input_size": 351, "hidden_size": 8, "num_layers": 2, "bidirectional": False,
               "lstm_dropout": 0.0, "classifier_dropout": 0.0}
DEEP_CONFIG = {**LSTM_CONFIG, "num_layers": 3, "projection_size": 16, "head_size": 12}


def _frames(n: int = 40, seed: int = 0) -> np.ndarray:
    return np.random.default_rng(seed).uniform(0.2, 0.8, (n, 258)).astype(np.float32)


def _random_weights(architecture: str, config: dict, rng: np.random.Generator) -> dict[str, np.ndarray]:
    h, n = config["hidden_size"], len(LABELS)
    first_in = config["projection_size"] if architecture == "deep_lstm" else config["input_size"]
    w: dict[str, np.ndarray] = {}
    for k in range(config["num_layers"]):
        size_in = first_in if k == 0 else h
        w |= {f"lstm.weight_ih_l{k}": rng.normal(0, 0.3, (4 * h, size_in)),
              f"lstm.weight_hh_l{k}": rng.normal(0, 0.3, (4 * h, h)),
              f"lstm.bias_ih_l{k}": rng.normal(0, 0.1, 4 * h), f"lstm.bias_hh_l{k}": rng.normal(0, 0.1, 4 * h)}
    if architecture == "deep_lstm":
        p, head = config["projection_size"], config["head_size"]
        w |= {"input_layer.0.weight": rng.normal(0, 0.1, (p, config["input_size"])), "input_layer.0.bias": np.zeros(p),
              "input_layer.1.weight": np.ones(p), "input_layer.1.bias": np.zeros(p),
              "attention.weight": rng.normal(0, 0.3, (1, h)), "attention.bias": np.zeros(1),
              "head.0.weight": rng.normal(0, 0.3, (head, 2 * h)), "head.0.bias": np.zeros(head)}
        w |= {"classifier.weight": rng.normal(0, 0.3, (n, head)), "classifier.bias": np.zeros(n)}
    else:
        w |= {"classifier.weight": rng.normal(0, 0.3, (n, h)), "classifier.bias": np.zeros(n)}
    return {k: v.astype(np.float32) for k, v in w.items()}


def _write_model(path: Path, architecture: str = "lstm", seed: int = 0, labels: list[str] = LABELS) -> Path:
    config = DEEP_CONFIG if architecture == "deep_lstm" else LSTM_CONFIG
    assert len(labels) == len(LABELS), "weights are sized for len(LABELS) classes"
    meta = {"format_version": FORMAT_VERSION, "architecture": architecture, "config": config, "labels": labels}
    np.savez(path, **_random_weights(architecture, config, np.random.default_rng(seed)),
             **{META_KEY: np.array(json.dumps(meta, ensure_ascii=False))})
    return path


# ---------------------------------------------------------------- features
def test_build_sequence_shape_and_normalization():
    frames = _frames()
    seq = build_sequence(frames)
    assert seq.shape == (40, 351) and seq.dtype == np.float32
    frame = seq[0].reshape(117, 3)
    np.testing.assert_allclose(frame[11] + frame[12], 0, atol=1e-6)  # shoulders centred
    assert np.isclose(np.linalg.norm(frame[11] - frame[12]), 1, atol=1e-5)  # unit shoulder width
    tips = frame[75 + np.array([4, 8, 12, 16, 20])]
    assert np.isclose(np.linalg.norm(tips, axis=1).max(), 1, atol=1e-5)  # local hand: longest tip = 1


def test_missing_parts_are_zero():
    frames = _frames()
    frames[:, 132:195] = 0  # no left hand
    frames[0, 11 * 4:13 * 4] = 0  # no shoulders in frame 0
    frame0 = build_sequence(frames)[0].reshape(117, 3)
    assert not frame0[:75].any()  # global block needs both shoulders
    assert not frame0[75:96].any()  # missing left hand -> zero local block


# ---------------------------------------------------------------- runtime
@pytest.mark.parametrize("architecture", ["lstm", "deep_lstm"])
def test_predictor_returns_sorted_top_k(tmp_path, architecture):
    predictor = SignWordPredictor(_write_model(tmp_path / "m.npz", architecture))
    out = predictor.predict(_frames())
    probabilities = np.array(out.result.probabilities)
    assert np.isclose(probabilities.sum(), 1, atol=1e-5)
    assert out.result.predicted_label == LABELS[int(probabilities.argmax())]
    assert [label for label, _ in out.top][0] == out.result.predicted_label
    assert [c for _, c in out.top] == sorted((c for _, c in out.top), reverse=True)
    assert predictor.labels == LABELS and out.frames_used == 40


def test_predictor_safety_checks(tmp_path):
    predictor = SignWordPredictor(_write_model(tmp_path / "m.npz"))
    with pytest.raises(SignRejected) as short:
        predictor.predict(_frames(9))
    assert short.value.reason == "too_short"
    no_hands = _frames()
    no_hands[:30, 132:] = 0  # 75% of frames without hands
    with pytest.raises(SignRejected) as missing:
        predictor.predict(no_hands)
    assert missing.value.reason == "no_hands"
    assert predictor.predict(_frames(300)).frames_used == 180  # long signs are cut, like the scripts
    with pytest.raises(ValueError):
        predictor.predict(np.zeros((40, 100), np.float32))


def test_predictor_rejects_wrong_files(tmp_path):
    bad = tmp_path / "bad.npz"
    np.savez(bad, x=np.zeros(3))
    with pytest.raises(ValueError):
        SignWordPredictor(bad).load()
    with pytest.raises(FileNotFoundError):
        SignWordPredictor(tmp_path / "missing.npz").load()


@needs_torch
@pytest.mark.parametrize("config", [LSTM_CONFIG, DEEP_CONFIG], ids=["lstm", "deep_lstm"])
def test_export_matches_pytorch(tmp_path, config):
    import torch

    from src.ml.sign_word.export import export_checkpoint
    from src.ml.sign_word.torch_network import build_network

    torch.manual_seed(0)
    network = build_network(config, len(LABELS)).eval()
    checkpoint = tmp_path / "model.pth"
    torch.save({"model_state_dict": network.state_dict(), "architecture_config": config,
                "class_id_to_name": dict(enumerate(LABELS)), "optimizer_state_dict": {}}, checkpoint)
    export_checkpoint(checkpoint, tmp_path / "model.npz")
    predictor = SignWordPredictor(tmp_path / "model.npz")
    predictor.load()
    for length in (1, 7, 60):
        sequence = np.random.default_rng(length).normal(0, 1, (length, 351)).astype(np.float32)
        with torch.inference_mode():
            expected = network(torch.from_numpy(sequence[None]), torch.tensor([length]))[0].numpy()
        np.testing.assert_allclose(predictor._network(sequence), expected, atol=1e-5)


@pytest.mark.parametrize("path,count", [
    (settings.word_sign_education_model_path, 63), (settings.word_sign_healthcare_model_path, 50),
])
def test_exported_production_models(path, count):
    if not path.is_file():
        pytest.skip(f"{path.name} not exported (scripts/export_sign_word_model.py)")
    assert len(SignWordPredictor(path).labels) == count


# ---------------------------------------------------------------- service + API
@pytest.fixture
def models(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "word_sign_education_model_path", _write_model(tmp_path / "edu.npz", "deep_lstm"))
    monkeypatch.setattr(settings, "word_sign_healthcare_model_path", tmp_path / "missing.npz")
    sign_service._predictor.cache_clear()
    yield
    sign_service._predictor.cache_clear()


@pytest.fixture
def client(models):
    app = FastAPI()
    app.include_router(word_predict.router, prefix="/api/word_detection/practice")
    app.websocket("/ws")(handle_websocket)
    app.dependency_overrides[get_optional_user] = lambda: None
    return TestClient(app)


def test_service_label_match_and_availability(models):
    service = sign_service.WordSignPredictionService()
    out = service.predict(_frames(), domain="education", target_label="ក")
    assert out.label_match is not None
    assert out.label_match.label_matches == (out.prediction.result.predicted_label == "ក")
    assert service.unavailable_reason("healthcare") is not None
    with pytest.raises(FileNotFoundError):
        service.predict(_frames(), domain="healthcare")


def test_target_label_routes_to_the_model_that_knows_it(tmp_path, monkeypatch):
    healthcare_labels = ["ភ្នែក", "ពោះ", "ក្បាល", "ស្មា"]
    monkeypatch.setattr(settings, "word_sign_education_model_path", _write_model(tmp_path / "edu.npz", "deep_lstm"))
    monkeypatch.setattr(settings, "word_sign_healthcare_model_path",
                        _write_model(tmp_path / "hc.npz", labels=healthcare_labels))
    sign_service._predictor.cache_clear()
    try:
        service = sign_service.WordSignPredictionService()
        # A healthcare lesson sends the default education domain with a healthcare target.
        out = service.predict(_frames(), domain="education", target_label="ភ្នែក")
        assert out.domain == "healthcare" and out.prediction.result.predicted_label in healthcare_labels
        # Targets the requested model knows, unknown targets and no target keep the requested domain.
        assert service.predict(_frames(), domain="education", target_label="ក").domain == "education"
        assert service.predict(_frames(), domain="education", target_label="?").domain == "education"
        assert service.predict(_frames(), domain="healthcare").domain == "healthcare"
    finally:
        sign_service._predictor.cache_clear()


def test_rest_predict_sign(client):
    url = "/api/word_detection/practice/predict/sign"
    assert client.post(url, json={"frames": _frames().tolist()}).status_code == 401
    body = client.post(url, headers=GUEST, json={"frames": _frames().tolist(), "target_label": "ខ"}).json()
    assert body["domain"] == "education" and body["label"] in LABELS and len(body["top"]) == 3
    assert body["target_label"] == "ខ" and isinstance(body["label_matches"], bool)
    rejected = client.post(url, headers=GUEST, json={"frames": _frames(5).tolist()}).json()
    assert rejected["rejected"] == "too_short" and rejected["label"] is None
    assert client.post(url, headers=GUEST, json={"frames": [[0.1] * 10] * 20}).status_code == 400
    assert client.post(url, headers=GUEST, json={"frames": _frames(241).tolist()}).status_code == 422
    assert client.post(url, headers=GUEST,
                       json={"frames": _frames().tolist(), "domain": "healthcare"}).status_code == 503


def test_rest_sign_status(client):
    url = "/api/word_detection/practice/predict/sign/status"
    edu = client.get(url, headers=GUEST).json()
    assert edu["available"] and edu["labels"] == LABELS
    assert client.get(url, params={"domain": "healthcare"}, headers=GUEST).json()["available"] is False


def test_websocket_predict_sign(client):
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "predict_sign", "frames": _frames().tolist(), "requestId": 1})
        assert ws.receive_json()["type"] == "error"  # auth first
        ws.send_json({"type": "auth", "guestId": "guest_ws"})
        assert ws.receive_json() == {"type": "auth_ok"}
        ws.send_json({"type": "predict_sign", "frames": _frames().tolist(), "domain": "education",
                      "targetLabel": "ក", "requestId": 7, "attemptId": 2})
        reply = ws.receive_json()
        assert reply["type"] == "sign_prediction" and reply["requestId"] == 7 and reply["attemptId"] == 2
        assert reply["result"]["label"] in LABELS and reply["result"]["target_label"] == "ក"
        ws.send_json({"type": "predict_sign", "frames": _frames(4).tolist(), "requestId": 8})
        assert ws.receive_json()["result"]["rejected"] == "too_short"
        ws.send_json({"type": "predict_sign", "frames": [[0.1] * 5] * 20, "requestId": 9})
        error = ws.receive_json()
        assert error["type"] == "error" and error["requestId"] == 9
        ws.send_json({"type": "predict_sign", "frames": _frames().tolist(), "domain": "healthcare", "requestId": 10})
        assert ws.receive_json()["type"] == "error"  # model missing -> per-message error, socket stays open


def test_websocket_legacy_window_messages_are_retired(client):
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "guestId": "guest_ws"})
        assert ws.receive_json() == {"type": "auth_ok"}
        for legacy in ("predict", "predict_label_match"):
            ws.send_json({"type": legacy, "features": [0.0] * 7740, "requestId": 1})
            error = ws.receive_json()
            assert error["type"] == "error" and "Unknown message type" in error["message"]


def test_legacy_rest_routes_are_gone(client):
    for path in ("/predict/features", "/predict/new-model"):
        assert client.post(f"/api/word_detection/practice{path}", headers=GUEST, json={}).status_code in (404, 405)
    assert client.get("/api/word_detection/practice/predict/status", headers=GUEST).status_code == 404


def test_websocket_closes_when_no_sign_model(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "word_sign_education_model_path", tmp_path / "a.npz")
    monkeypatch.setattr(settings, "word_sign_healthcare_model_path", tmp_path / "b.npz")
    app = FastAPI()
    app.websocket("/ws")(handle_websocket)
    with TestClient(app).websocket_connect("/ws") as ws:
        assert "Sign model not found" in ws.receive_json()["message"]
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


def test_tensorflow_is_not_a_runtime_dependency():
    import importlib.util
    import subprocess

    # A fresh interpreter: other tests (the original-script mode) may load mediapipe -> TF.
    code = ("import sys, src.main; "
            "print([m for m in ('tensorflow', 'keras', 'torch') if m in sys.modules])")
    out = subprocess.run([sys.executable, "-c", code], cwd=BASE_DIR, capture_output=True, text=True, check=True)
    assert out.stdout.strip().splitlines()[-1] == "[]"
    packages = [line.split("#")[0].strip().lower() for line in (BASE_DIR / "requirements.txt").read_text().splitlines()]
    assert not [p for p in packages if p.startswith(("tensorflow", "keras", "torch"))]
    assert importlib.util.find_spec("src.ml.word_predictor") is None
