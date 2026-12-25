"""Bounded input types for the prediction endpoints (REST and WebSocket)."""

from __future__ import annotations

from typing import Annotated

from pydantic import Field

# Real coordinates stay within a few units. The range only stops values that
# would overflow float32 and turn the model's answer into NaN.
Coordinate = Annotated[float, Field(ge=-1e6, le=1e6, allow_inf_nan=False)]

HAND_FEATURES = 126  # 21 landmarks x 3 values x 2 hands
SIGN_FRAME_VALUES = 258

# 126 values, or 127 with a leading handedness flag (see parse_feature_payload).
HandFeatures = Annotated[
    list[Coordinate], Field(min_length=HAND_FEATURES, max_length=HAND_FEATURES + 1)
]
SignFrame = Annotated[
    list[Coordinate], Field(min_length=SIGN_FRAME_VALUES, max_length=SIGN_FRAME_VALUES)
]
ShortText = Annotated[str, Field(max_length=100)]
