"""KSL-HC per-frame normalization: browser raw frames (N, 258) -> model input (N, 351).

NumPy port of ``normalize_keypoints`` from the trainers' PyTorch
realtime scripts, with the same zero handling
and float64 intermediates. Needs NumPy only, so it can be tested without torch.

Per frame (75 landmarks: pose 33 | left hand 21 | right hand 21, x/y/z only):

* **global** (75 x 3): every point minus the shoulder midpoint, divided by the
  shoulder width. Missing points are set to the shoulder midpoint (-> 0). No
  shoulders -> the whole block is zero.
* **local left / right** (21 x 3 each): hand points minus the wrist, divided by
  the longest wrist-to-fingertip distance. Missing points are set to the wrist.
  No wrist or no fingertip -> zero.

117 x 3 = 351 values per frame. Unlike the Keras models there is no 30-frame
window and no velocity: the whole sign goes to the RNN as one variable-length
sequence.
"""

from __future__ import annotations

import numpy as np

RAW_FEATURES_PER_FRAME = 258
KEYPOINTS = 75
FEATURES_PER_FRAME = 351

EPSILON = 1e-6
_FINGERTIPS = [4, 8, 12, 16, 20]
_L_SHOULDER, _R_SHOULDER = 11, 12


def raw_to_keypoints(frames: np.ndarray) -> np.ndarray:
    """Browser frames (N, 258) -> (N, 75, 3); pose visibility is dropped."""
    frames = np.asarray(frames, dtype=np.float32)
    if frames.ndim != 2 or frames.shape[1] != RAW_FEATURES_PER_FRAME:
        raise ValueError(f"Expected raw frames of shape (N, {RAW_FEATURES_PER_FRAME}), got {frames.shape}")
    pose = frames[:, :132].reshape(-1, 33, 4)[:, :, :3]
    left = frames[:, 132:195].reshape(-1, 21, 3)
    right = frames[:, 195:].reshape(-1, 21, 3)
    return np.concatenate([pose, left, right], axis=1)


def valid_landmark_mask(points: np.ndarray) -> np.ndarray:
    return np.isfinite(points).all(axis=-1) & np.any(points != 0, axis=-1)


def normalize_global(raw: np.ndarray) -> np.ndarray:
    output = np.zeros((KEYPOINTS, 3), dtype=np.float32)
    valid = valid_landmark_mask(raw)
    if not (valid[_L_SHOULDER] and valid[_R_SHOULDER]):
        return output
    left = raw[_L_SHOULDER].astype(np.float64)
    right = raw[_R_SHOULDER].astype(np.float64)
    center = (left + right) / 2.0
    with np.errstate(invalid="ignore", over="ignore"):
        width = np.linalg.norm(left - right)
    if not np.isfinite(width) or width <= EPSILON:
        return output
    source = np.where(valid[:, None], raw.astype(np.float64), center[None, :])
    return ((source - center[None, :]) / width).astype(np.float32)


def normalize_local_hand(hand: np.ndarray) -> np.ndarray:
    output = np.zeros((21, 3), dtype=np.float32)
    valid = valid_landmark_mask(hand)
    valid_tips = valid[_FINGERTIPS]
    if not valid[0] or not np.any(valid_tips):
        return output
    wrist = hand[0].astype(np.float64)
    tips = hand[_FINGERTIPS].astype(np.float64)
    with np.errstate(invalid="ignore", over="ignore"):
        distances = np.linalg.norm(tips - wrist[None, :], axis=1)
    scale = np.max(np.where(valid_tips, distances, 0.0))
    if not np.isfinite(scale) or scale <= EPSILON:
        return output
    source = np.where(valid[:, None], hand.astype(np.float64), wrist[None, :])
    return ((source - wrist[None, :]) / scale).astype(np.float32)


def normalize_keypoints(raw: np.ndarray) -> np.ndarray:
    """One frame (75, 3) -> (117, 3): global pose + hands, local left, local right."""
    if raw.shape != (KEYPOINTS, 3):
        raise ValueError(f"Expected ({KEYPOINTS}, 3) raw keypoints, got {raw.shape}")
    return np.concatenate(
        (normalize_global(raw), normalize_local_hand(raw[33:54]), normalize_local_hand(raw[54:75])),
        axis=0,
    )


def hands_present(keypoints: np.ndarray) -> np.ndarray:
    """(N, 75, 3) -> (N,) True where at least one hand was detected."""
    return valid_landmark_mask(keypoints[:, 33:54]).any(axis=1) | valid_landmark_mask(keypoints[:, 54:75]).any(axis=1)


def build_sequence(frames: np.ndarray) -> np.ndarray:
    """Browser frames (N, 258) -> model input (N, 351), float32."""
    keypoints = raw_to_keypoints(frames)
    sequence = np.stack([normalize_keypoints(frame) for frame in keypoints]).reshape(len(keypoints), FEATURES_PER_FRAME)
    if not np.isfinite(sequence).all():
        raise ValueError("Normalized sequence contains NaN or infinity")
    return sequence.astype(np.float32)
