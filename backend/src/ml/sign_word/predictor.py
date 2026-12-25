"""Classify one recorded sign with an exported KSL-HC model (.npz), NumPy only.

Input: browser raw frames (N, 258), normalized to (T, 351) by ``features``.
Safety checks from the realtime scripts: fewer than ``min_frames`` frames or
hands missing in more than ``max_missing`` of them -> :class:`SignRejected`;
signs longer than ``max_frames`` are cut there.
"""

from __future__ import annotations

import json
import logging
import threading
from dataclasses import dataclass
from pathlib import Path
from time import perf_counter
from typing import Any

import numpy as np

from src.ml.word_result import WordPredictionResult

from .export import FORMAT_VERSION, META_KEY
from .features import RAW_FEATURES_PER_FRAME, build_sequence, hands_present, raw_to_keypoints
from .network import SignWordNetwork, softmax
from .spelling import correct_spelling

logger = logging.getLogger(__name__)

DEFAULT_MIN_FRAMES = 10
DEFAULT_MAX_FRAMES = 180
DEFAULT_MAX_MISSING = 0.60
TOP_K = 3


class SignRejected(ValueError):
    """The sign fails the safety checks; ``reason`` is a stable machine code."""

    def __init__(self, reason: str, message: str) -> None:
        super().__init__(message)
        self.reason = reason


@dataclass(frozen=True)
class SignWordPrediction:
    result: WordPredictionResult
    top: list[tuple[str, float]]  # (label, confidence %) best first
    frames_used: int
    inference_ms: float


class SignWordPredictor:
    def __init__(
        self,
        model_path: Path,
        *,
        min_frames: int = DEFAULT_MIN_FRAMES,
        max_frames: int = DEFAULT_MAX_FRAMES,
        max_missing: float = DEFAULT_MAX_MISSING,
    ) -> None:
        self.path = Path(model_path)
        self.min_frames = min_frames
        self.max_frames = max_frames
        self.max_missing = max_missing
        self._network: SignWordNetwork | None = None
        self._meta: dict[str, Any] = {}
        self._lock = threading.Lock()

    def load(self) -> None:
        if self._network is not None:
            return
        with self._lock:
            if self._network is not None:
                return
            if not self.path.is_file():
                raise FileNotFoundError(f"Sign word model not found: {self.path.name}")
            with np.load(self.path, allow_pickle=False) as data:
                if META_KEY not in data:
                    raise ValueError(f"{self.path.name} is not an exported sign word model")
                meta = json.loads(str(data[META_KEY]))
                weights = {k: data[k] for k in data.files if k != META_KEY}
            if meta.get("format_version") != FORMAT_VERSION:
                raise ValueError(f"{self.path.name}: unsupported format {meta.get('format_version')}")
            network = SignWordNetwork(meta["architecture"], meta["config"], weights)
            if network.num_classes != len(meta["labels"]):
                raise ValueError(f"{self.path.name}: {network.num_classes} outputs but {len(meta['labels'])} labels")
            # Report corrected spellings; the raw training labels stay in meta["model_labels"].
            meta["model_labels"] = list(meta["labels"])
            meta["labels"] = [correct_spelling(label) for label in meta["labels"]]
            self._meta, self._network = meta, network
            logger.info("Loaded %s (%s, %d classes)", self.path.name, network.architecture, network.num_classes)

    @property
    def labels(self) -> list[str]:
        self.load()
        return list(self._meta["labels"])

    def metadata(self) -> dict[str, Any]:
        self.load()
        assert self._network is not None
        return {
            "architecture": self._network.architecture,
            "label_count": self._network.num_classes,
            "parameters": self._network.parameter_count,
            "source": self._meta.get("source"),
        }

    def prepare(self, frames: np.ndarray) -> np.ndarray:
        frames = np.asarray(frames, dtype=np.float32)
        if frames.ndim != 2 or frames.shape[1] != RAW_FEATURES_PER_FRAME:
            raise ValueError(f"Each frame needs {RAW_FEATURES_PER_FRAME} values")
        frames = frames[: self.max_frames]
        if len(frames) < self.min_frames:
            raise SignRejected("too_short", f"Sign too short ({len(frames)} frames, need {self.min_frames})")
        if np.mean(~hands_present(raw_to_keypoints(frames))) > self.max_missing:
            raise SignRejected("no_hands", "No hands found in that sign")
        return build_sequence(frames)

    def predict(self, frames: np.ndarray) -> SignWordPrediction:
        sequence = self.prepare(frames)
        self.load()
        assert self._network is not None
        started = perf_counter()
        probabilities = softmax(self._network(sequence))
        inference_ms = (perf_counter() - started) * 1000
        labels = self._meta["labels"]
        order = np.argsort(probabilities)[::-1]
        best = int(order[0])
        return SignWordPrediction(
            result=WordPredictionResult(
                predicted_class_index=best,
                predicted_label=labels[best],
                confidence=float(probabilities[best]) * 100.0,
                probabilities=[float(p) for p in probabilities],
            ),
            top=[(labels[int(i)], float(probabilities[i]) * 100.0) for i in order[:TOP_K]],
            frames_used=len(sequence),
            inference_ms=inference_ms,
        )
