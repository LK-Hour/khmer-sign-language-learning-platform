"""Published secrets, account takeover and seeding safeguards."""

from __future__ import annotations

import hashlib
import json
import uuid

import pytest
from fastapi import HTTPException

import src.core.config as config
import src.services.facebook_oauth_service as facebook
from seed_data import seed_database
from src.core.config import Settings
from src.models.user import User
from src.models.user_oauth_provider import UserOAuthProvider
from src.services.google_oauth_service import google_oauth_service
from src.services.oauth_user_service import find_or_create_oauth_user
from src.services.user_service import UserService
from src.utils.jwt_utils import create_access_token


def _email() -> str:
    return f"victim_{uuid.uuid4().hex}@example.com"


def _oauth(db, provider="google", email=None, verified=True, provider_id=None) -> User:
    return find_or_create_oauth_user(
        db=db,
        provider=provider,
        provider_id=provider_id or uuid.uuid4().hex,
        email=email,
        first_name="Vic",
        last_name="Tim",
        picture=None,
        email_verified=verified,
    )


def _add_user(db, **fields) -> User:
    user = User(username=f"u-{uuid.uuid4().hex}", display_name="Someone", **fields)
    db.add(user)
    db.commit()
    return user


def _headers(user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token({'sub': str(user.id)})}"}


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


# ── Self-service updates ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "body",
    [
        {"email": "victim@example.com"},
        {"password": "NewPassword123"},
        {"username": "someone-else"},
        {"account_type": "admin"},
        {"is_active": True},
    ],
)
@pytest.mark.parametrize("is_guest", [True, False])
def test_users_cannot_change_protected_fields(client, db, body, is_guest):
    user = _add_user(db, is_guest=is_guest)
    response = client.put(f"/api/users/{user.id}", json=body, headers=_headers(user))
    assert response.status_code == 403
    db.refresh(user)
    assert user.email is None and user.password_hash is None and user.account_type == "student"


@pytest.mark.parametrize(
    "body",
    [
        {"display_name": None},
        {"avatar_url": "http://example.com/a.png"},
        {"avatar_url": "javascript:alert(1)"},
        {"avatar_url": "https://example.com/" + "a" * 2048},
    ],
)
def test_invalid_profile_values_are_rejected(client, db, body):
    user = _add_user(db)
    response = client.put(f"/api/users/{user.id}", json=body, headers=_headers(user))
    assert response.status_code == 422


def test_admin_update_checks_email_and_username(client, db, admin_headers):
    taken = _email()
    _add_user(db, email=taken)
    user = _add_user(db, email=_email(), email_verified=True)
    url = f"/api/users/{user.id}"

    assert client.put(url, json={"email": taken.upper()}, headers=admin_headers).status_code == 409
    reserved = client.put(url, json={"username": "Google_123"}, headers=admin_headers)
    assert reserved.status_code == 400

    new_email = _email()
    assert client.put(url, json={"email": new_email}, headers=admin_headers).status_code == 200
    db.refresh(user)
    assert user.email == new_email and user.email_verified is False


def test_admin_can_reactivate_a_user(client, db, admin_headers):
    user = _add_user(db, is_active=False)
    response = client.put(f"/api/users/{user.id}", json={"is_active": True}, headers=admin_headers)
    assert response.status_code == 200 and response.json()["is_active"] is True


def test_email_lookup_ignores_case(db):
    email = _email()
    user = _add_user(db, email=email.upper())
    assert user.email == email
    assert UserService(db).get_by_email(email.title()).id == user.id


# ── Linking identities by email ─────────────────────────────────────────────


@pytest.mark.parametrize(
    "existing",
    [
        {"email_verified": False},
        {"email_verified": False, "is_guest": True, "password_hash": "x"},
        {"email_verified": True, "password_hash": "x"},
        {"email_verified": True, "account_type": "admin"},
        {"email_verified": True, "is_guest": True},
    ],
)
def test_login_never_joins_an_unproven_or_sensitive_account(db, existing):
    email = _email()
    other = _add_user(db, email=email, **existing)
    user = _oauth(db, email=email)
    assert user.id != other.id
    assert user.email is None and user.email_verified is False
    assert user.account_type == "student"


def test_unverified_provider_email_never_links(db):
    email = _email()
    owner = _oauth(db, email=email)
    assert _oauth(db, provider="facebook", email=email, verified=False).id != owner.id


def test_verified_email_links_another_provider(db):
    email = _email()
    existing = _add_user(db, email=email, email_verified=True, auth_provider="facebook")
    db.add(UserOAuthProvider(user_id=existing.id, provider="facebook", provider_user_id=uuid.uuid4().hex))
    db.commit()
    assert _oauth(db, email=email.upper()).id == existing.id


def test_second_identity_at_the_same_provider_is_a_new_account(db):
    email = _email()
    assert _oauth(db, email=email).id != _oauth(db, email=email).id


def test_returning_user_keeps_the_same_account(db):
    provider_id = uuid.uuid4().hex
    first = _oauth(db, email=_email(), provider_id=provider_id)
    first.account_type = "admin"
    db.commit()
    again = _oauth(db, email=first.email, provider_id=provider_id)
    assert again.id == first.id and again.account_type == "admin"


def test_concurrent_email_claim_still_creates_an_account(db, monkeypatch):
    email = _email()
    _add_user(db, email=email)
    monkeypatch.setattr("src.services.oauth_user_service._find_user_by_email", lambda *_: None)
    assert _oauth(db, email=email).email is None


def test_new_username_does_not_reveal_the_provider_id(db):
    provider_id = uuid.uuid4().hex
    assert provider_id not in _oauth(db, provider_id=provider_id).username


@pytest.mark.parametrize(("claim", "expected"), [(True, True), ("true", True), (False, False), (None, False)])
def test_google_email_verified_claim(claim, expected):
    info = google_oauth_service.extract_user_info({"sub": "1", "email_verified": claim})
    assert info["email_verified"] is expected


# ── Facebook token audience ─────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("app_id", "user_id", "ok"),
    [("our-app", "42", True), ("other-app", "42", False), ("our-app", "43", False)],
)
def test_facebook_token_must_belong_to_this_app_and_user(monkeypatch, app_id, user_id, ok):
    class Reply:
        def __init__(self, body):
            self._body = body

        def raise_for_status(self):
            pass

        def json(self):
            return self._body

    def fake_get(url, **_):
        if url.endswith("/debug_token"):
            return Reply({"data": {"is_valid": True, "app_id": app_id, "user_id": user_id}})
        return Reply({"id": "42", "name": "Vic Tim"})

    monkeypatch.setattr(facebook, "FACEBOOK_APP_ID", "our-app")
    monkeypatch.setattr(facebook, "FACEBOOK_APP_SECRET", "secret")
    monkeypatch.setattr(facebook.requests, "get", fake_get)

    if ok:
        assert facebook.facebook_oauth_service.verify_token("t")["id"] == "42"
    else:
        with pytest.raises(HTTPException) as error:
            facebook.facebook_oauth_service.verify_token("t")
        assert error.value.status_code == 401
