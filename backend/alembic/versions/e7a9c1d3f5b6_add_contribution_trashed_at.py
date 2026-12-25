"""Add trashed_at to word_detection_contributions

Rejected contributions now go to a trash: ``trashed_at`` records when they
were rejected, and a background job hard-deletes them (row, contribution media
and video file) once they have sat in the trash past the retention window.
Admins can restore a trashed contribution back to ``pending``.

Contributions that were already rejected before this migration are stamped
with the migration time, so they get the full retention window instead of
being purged on the first run.

Revision ID: e7a9c1d3f5b6
Revises: d4e6f8a0b2c3
Create Date: 2026-11-26 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "e7a9c1d3f5b6"
down_revision: Union[str, None] = "d4e6f8a0b2c3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABLE = "word_detection_contributions"
_INDEX = "ix_word_detection_contributions_trashed_at"


def _columns() -> set[str]:
    insp = sa.inspect(op.get_bind())
    return {c["name"] for c in insp.get_columns(_TABLE)}


def upgrade() -> None:
    if "trashed_at" not in _columns():
        op.add_column(_TABLE, sa.Column("trashed_at", sa.DateTime(), nullable=True))
        op.create_index(_INDEX, _TABLE, ["trashed_at"])
    op.execute(
        f"UPDATE {_TABLE} SET trashed_at = now() "
        "WHERE status = 'rejected' AND trashed_at IS NULL"
    )


def downgrade() -> None:
    if "trashed_at" in _columns():
        op.drop_index(_INDEX, table_name=_TABLE)
        op.drop_column(_TABLE, "trashed_at")
