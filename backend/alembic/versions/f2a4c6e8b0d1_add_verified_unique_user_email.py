"""Add users.email_verified and make emails unique (case-insensitive)

Emails are lower-cased, then a unique index on ``lower(email)`` is created.
Duplicate emails stop the migration: which account owns the address is a
decision for a person, so nothing is merged or deleted automatically.

Existing emails count as verified only when the account has a Google link with
the same address and no password (a password next to a Google link can mean the
account was claimed by someone else before its owner first signed in).

Revision ID: f2a4c6e8b0d1
Revises: e7a9c1d3f5b6
Create Date: 2026-12-25 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "f2a4c6e8b0d1"
down_revision: Union[str, None] = "e7a9c1d3f5b6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_INDEX = "uq_users_email_lower"


def upgrade() -> None:
    bind = op.get_bind()

    duplicates = bind.execute(
        sa.text(
            "SELECT string_agg(id::text, ', ' ORDER BY created_at) FROM users "
            "WHERE NULLIF(trim(email), '') IS NOT NULL "
            "GROUP BY lower(trim(email)) HAVING count(*) > 1"
        )
    ).scalars().all()
    if duplicates:
        groups = "\n".join(f"  - {ids}" for ids in duplicates)
        raise RuntimeError(
            "Several accounts share an email address. Clear the email on the accounts "
            f"that do not own it, then run the migration again. User ids per address:\n{groups}"
        )

    op.add_column(
        "users",
        sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.execute(
        "UPDATE users SET email = NULLIF(lower(trim(email)), '') "
        "WHERE email IS DISTINCT FROM NULLIF(lower(trim(email)), '')"
    )
    op.execute(
        "UPDATE users SET email_verified = true "
        "WHERE password_hash IS NULL AND EXISTS ("
        "SELECT 1 FROM user_oauth_providers p WHERE p.user_id = users.id "
        "AND p.provider = 'google' AND lower(p.provider_email) = users.email)"
    )
    op.create_index(_INDEX, "users", [sa.text("lower(email)")], unique=True)


def downgrade() -> None:
    op.drop_index(_INDEX, table_name="users")
    op.drop_column("users", "email_verified")
