"""Refuse impossible confidence values and mark imported guest progress

- ``predicted_confidence`` must be between 0 and 1. PostgreSQL sorts NaN above
  every number, so the rule refuses NaN too. Bad values are emptied first.
- ``source`` is ``guest_import`` for progress that a guest's browser reported.
  Older imports cannot be told apart and stay NULL.

Revision ID: b4d6f8a0c2e3
Revises: a3c5e7f9b1d2
Create Date: 2026-12-29 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "b4d6f8a0c2e3"
down_revision: Union[str, None] = "a3c5e7f9b1d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_RULE = "predicted_confidence >= 0 AND predicted_confidence <= 1"
_CONFIDENCE_TABLES = ("finger_user_lesson_progress", "word_detection_user_lesson_progress")
_SOURCE_TABLES = ("finger_user_lesson_progress", "finger_user_exercise_progress")


def upgrade() -> None:
    for table in _CONFIDENCE_TABLES:
        result = op.get_bind().execute(
            sa.text(f"UPDATE {table} SET predicted_confidence = NULL WHERE NOT ({_RULE})")
        )
        print(f"{table}: emptied {result.rowcount} impossible confidence values")
        op.create_check_constraint(f"ck_{table}_confidence", table, _RULE)
    for table in _SOURCE_TABLES:
        op.add_column(table, sa.Column("source", sa.String(length=20), nullable=True))


def downgrade() -> None:
    for table in _SOURCE_TABLES:
        op.drop_column(table, "source")
    for table in _CONFIDENCE_TABLES:
        op.drop_constraint(f"ck_{table}_confidence", table, type_="check")
