"""Signing key and seeding safeguards."""

from __future__ import annotations

import hashlib
import json
import uuid

import pytest

import src.core.config as config
from seed_data import seed_database
from src.core.config import Settings
from src.models.user import User


def _add_user(db, **fields) -> User:
    user = User(username=f"u-{uuid.uuid4().hex}", display_name="Someone", **fields)
    db.add(user)
    db.commit()
    return user


# ── Signing key and seeding ─────────────────────────────────────────────────


@pytest.mark.parametrize("environment", ["development", "production"])
def test_published_signing_key_is_refused(monkeypatch, environment):
    key = "a-key-that-was-once-committed-to-the-repository"
    digest = hashlib.sha256(key.encode()).hexdigest()
    monkeypatch.setattr(config, "_PUBLISHED_JWT_KEY_DIGESTS", frozenset({digest}))
    settings = Settings(
        _env_file=None,
        environment=environment,
        jwt_secret_key=key,
        cookie_secure=True,
        allowed_origins="https://example.com",
    )
    with pytest.raises(RuntimeError, match="published example value"):
        settings.validate_runtime_security()

    settings.jwt_secret_key = "x" * 48
    settings.validate_runtime_security()


def test_tracked_fixture_holds_no_accounts():
    payload = json.loads(seed_database.DEFAULT_EXPORT_PATH.read_text())
    assert not any(payload.values())


def test_seeding_accounts_is_refused_in_production(monkeypatch):
    monkeypatch.setattr(seed_database.settings, "environment", "production")
    with pytest.raises(SystemExit):
        seed_database.refuse_accounts_in_production({"users": [{"id": 1}]})
    seed_database.refuse_accounts_in_production({"users": []})


def test_reseeding_keeps_password_and_role(db):
    user = _add_user(db, password_hash="original", account_type="admin")
    row = {
        "id": user.id,
        "username": user.username,
        "display_name": "Renamed",
        "password_hash": "from-fixture",
        "account_type": "student",
        "auth_provider": "email",
    }
    seed_database.upsert_rows(db, User.__table__, [row])
    db.refresh(user)
    assert (user.display_name, user.password_hash, user.account_type) == (
        "Renamed", "original", "admin",
    )
