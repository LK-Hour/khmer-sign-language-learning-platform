"""NumPy forward pass for the KSL-HC PyTorch word models (no torch at runtime).

Mirrors ``torch_network`` for one sign at a time (batch 1, the
true length only), so packing is unnecessary:

* ``lstm``      -- healthcare ``best_model.pth``: N-layer LSTM, last hidden -> linear.
* ``deep_lstm`` -- education ``lstm_deep.pth``: Linear -> LayerNorm -> ReLU ->
  N-layer LSTM -> [last hidden ; attention-pooled outputs] -> Linear -> ReLU -> linear.

Dropout is a no-op at inference. PyTorch LSTM gate order is (input, forget, cell, output).
Weights are the checkpoint's ``state_dict`` names, as exported by ``export.py``.
"""

from __future__ import annotations

from collections.abc import Mapping

import numpy as np

LAYER_NORM_EPS = 1e-5


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 0.5 * (np.tanh(0.5 * x) + 1.0)  # numerically stable logistic


def _lstm_layer(x: np.ndarray, w_ih: np.ndarray, w_hh: np.ndarray, bias: np.ndarray) -> np.ndarray:
    """(T, in) -> (T, H) outputs of one unidirectional LSTM layer."""
    hidden = w_hh.shape[1]
    gates_x = x @ w_ih.T + bias  # input projection for every step at once
    w_hh_t = w_hh.T
    h = np.zeros(hidden, dtype=x.dtype)
    c = np.zeros(hidden, dtype=x.dtype)
    out = np.empty((len(x), hidden), dtype=x.dtype)
    for t in range(len(x)):
        g = gates_x[t] + h @ w_hh_t
        i = _sigmoid(g[:hidden])
        f = _sigmoid(g[hidden:2 * hidden])
        cell = np.tanh(g[2 * hidden:3 * hidden])
        o = _sigmoid(g[3 * hidden:])
        c = f * c + i * cell
        h = o * np.tanh(c)
        out[t] = h
    return out


class SignWordNetwork:
    """Logits for one (T, 351) sign."""

    def __init__(self, architecture: str, config: Mapping[str, object], weights: Mapping[str, np.ndarray]) -> None:
        if architecture not in {"lstm", "deep_lstm"}:
            raise ValueError(f"Unsupported sign-word architecture: {architecture}")
        if config.get("bidirectional"):
            raise ValueError("Bidirectional checkpoints are not supported by the NumPy runtime")
        self.architecture = architecture
        self.num_layers = int(config["num_layers"])  # type: ignore[arg-type]
        w = {k: np.asarray(v, dtype=np.float32) for k, v in weights.items()}
        self._lstm = [
            (w[f"lstm.weight_ih_l{k}"], w[f"lstm.weight_hh_l{k}"], w[f"lstm.bias_ih_l{k}"] + w[f"lstm.bias_hh_l{k}"])
            for k in range(self.num_layers)
        ]
        self._w = w
        self.input_size = int(self._lstm[0][0].shape[1] if architecture == "lstm" else w["input_layer.0.weight"].shape[1])
        self.num_classes = int(w["classifier.weight"].shape[0])
        self.parameter_count = int(sum(v.size for v in w.values()))

    def __call__(self, sequence: np.ndarray) -> np.ndarray:
        x = np.asarray(sequence, dtype=np.float32)
        if x.ndim != 2 or x.shape[1] != self.input_size or len(x) == 0:
            raise ValueError(f"Expected a (T, {self.input_size}) sequence, got {x.shape}")
        w = self._w
        if self.architecture == "deep_lstm":
            x = x @ w["input_layer.0.weight"].T + w["input_layer.0.bias"]
            mean = x.mean(axis=1, keepdims=True)
            var = x.var(axis=1, keepdims=True)
            x = (x - mean) / np.sqrt(var + LAYER_NORM_EPS) * w["input_layer.1.weight"] + w["input_layer.1.bias"]
            x = np.maximum(x, 0.0)
        for w_ih, w_hh, bias in self._lstm:
            x = _lstm_layer(x, w_ih, w_hh, bias)
        last = x[-1]
        if self.architecture == "deep_lstm":
            scores = (x @ w["attention.weight"].T).ravel() + w["attention.bias"]
            scores = np.exp(scores - scores.max())
            attended = (scores / scores.sum()) @ x
            last = np.maximum(np.concatenate([last, attended]) @ w["head.0.weight"].T + w["head.0.bias"], 0.0)
        return last @ w["classifier.weight"].T + w["classifier.bias"]


def softmax(logits: np.ndarray) -> np.ndarray:
    z = np.exp(logits - logits.max())
    return z / z.sum()
