"""A score from 0 to 100. NaN and infinity are refused: one stored NaN turns
every average that includes it into NaN."""

from typing import Annotated

from pydantic import Field

Percent = Annotated[float, Field(ge=0, le=100, allow_inf_nan=False)]
