"""Track sessions: why a refresh token ended, and when its session started

``refresh_tokens``
- ``session_id``: the same for every token of one login, so logout can end the
  whole session and not only the token the browser happens to send.
- ``session_started_at``: copied on every refresh, so a session has a total limit.
- ``persistent``: whether the cookie outlives the browser ("remember me").
- ``revoked_at`` / ``revoked_reason``: only a token that was just *rotated* may be
  used again for a few seconds. Old rows keep NULL, which never qualifies.

``users.tokens_valid_after``: access tokens issued earlier are refused.

Revision ID: a3c5e7f9b1d2
Revises: f2a4c6e8b0d1
Create Date: 2026-12-25 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "a3c5e7f9b1d2"
down_revision: Union[str, None] = "f2a4c6e8b0d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_INDEX = "ix_refresh_tokens_session_id"


def upgrade() -> None:
    op.add_column(
        "refresh_tokens",
        sa.Column(
            "session_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
    )
    op.add_column(
        "refresh_tokens",
        sa.Column(
            "session_started_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    # The real start of older sessions is unknown; the token's own age is the best guess.
    op.execute("UPDATE refresh_tokens SET session_started_at = created_at")
    op.add_column(
        "refresh_tokens",
        sa.Column("persistent", sa.Boolean(), nullable=False, server_default=sa.true()),
    )
    op.add_column(
        "refresh_tokens", sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column(
        "refresh_tokens", sa.Column("revoked_reason", sa.String(length=20), nullable=True)
    )
    op.create_index(_INDEX, "refresh_tokens", ["session_id"])
    op.add_column(
        "users", sa.Column("tokens_valid_after", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("users", "tokens_valid_after")
    op.drop_index(_INDEX, table_name="refresh_tokens")
    for column in ("revoked_reason", "revoked_at", "persistent", "session_started_at", "session_id"):
        op.drop_column("refresh_tokens", column)
