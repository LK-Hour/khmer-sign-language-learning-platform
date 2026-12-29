"""Phase 4: revocation, session limits, password changes and login answers."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest

from src.core import ws_guard
from src.core.config import settings
from src.models.refresh_token import RefreshToken
from src.models.user import User
from src.utils import password as password_module
from src.utils import refresh_tokens as sessions
from src.utils.jwt_utils import create_access_token
from src.utils.password import hash_password, verify_password

CSRF = {"X-Requested-With": "KSL-Client"}
PASSWORD = "SecurePass123!"
ME = "/api/auth/login/me"


@pytest.fixture
def make_user(db):
    def make(account_type="student", *, password=PASSWORD):
        name = f"session_{uuid.uuid4().hex}"
        user = User(username=name, email=f"{name}@example.com", display_name="Session User",
                    password_hash=hash_password(password) if password else None,
                    account_type=account_type, auth_provider="email", is_guest=False)
        db.add(user)
        db.flush()
        return user
    return make


def _login(client, user, *, remember_me=False, password=PASSWORD):
    client.cookies.clear()
    response = client.post("/api/auth/login/email", json={
        "email": user.email, "password": password, "remember_me": remember_me})
    assert response.status_code == 200
    return response


def _refresh(client, cookie=None):
    if cookie is not None:
        client.cookies.clear()
        client.cookies.set("refresh_token", cookie, domain="testserver.local", path="/api/auth")
    return client.post("/api/auth/refresh", headers=CSRF)


def _live(db, user):
    db.expire_all()
    return (db.query(RefreshToken)
            .filter(RefreshToken.user_id == user.id, RefreshToken.revoked.is_(False)).all())


def _record(db, cookie):
    db.expire_all()
    return sessions.get_refresh_token_record(db, cookie)


def _bearer(response):
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


# ------------------------------------------------------------- 4.1 revocation
def test_token_is_dead_right_after_logout(client, db, make_user):
    user = make_user()
    cookie = _login(client, user).cookies["refresh_token"]
    assert client.post("/api/auth/logout", headers=CSRF).status_code == 200
    assert _record(db, cookie).revoked_reason == "logout"
    assert _refresh(client, cookie).status_code == 401


def test_a_logged_out_token_cannot_reach_or_end_a_newer_session(client, db, make_user):
    """The attack in F26: poll with an old token until its owner signs in again."""
    user = make_user()
    old = _login(client, user).cookies["refresh_token"]
    client.post("/api/auth/logout", headers=CSRF)
    new = _login(client, user).cookies["refresh_token"]
    for _ in range(3):
        assert _refresh(client, old).status_code == 401
    assert _refresh(client, new).status_code == 200  # the owner is not disturbed


def test_logout_ends_every_token_of_the_session(client, db, make_user):
    user = make_user()
    first = _login(client, user).cookies["refresh_token"]
    second = _refresh(client, first).cookies["refresh_token"]
    # The browser logs out with the older cookie: its successor must end as well.
    client.cookies.clear()
    client.cookies.set("refresh_token", first, domain="testserver.local", path="/api/auth")
    client.post("/api/auth/logout", headers=CSRF)
    assert _refresh(client, second).status_code == 401
    assert _refresh(client, first).status_code == 401  # inside the grace period, yet dead


def test_logout_leaves_other_devices_signed_in(client, db, make_user):
    user = make_user()
    phone = _login(client, user).cookies["refresh_token"]
    _login(client, user)
    client.post("/api/auth/logout", headers=CSRF)
    assert _refresh(client, phone).status_code == 200


def test_two_tabs_refreshing_together_both_keep_working(client, db, make_user):
    user = make_user()
    shared = _login(client, user).cookies["refresh_token"]
    tab_a = _refresh(client, shared)
    tab_b = _refresh(client, shared)
    assert tab_a.status_code == tab_b.status_code == 200
    # Whichever cookie the browser stored last has to work later on.
    for tab in (tab_a, tab_b):
        assert _refresh(client, tab.cookies["refresh_token"]).status_code == 200
    assert len({t.session_id for t in _live(db, user)}) == 1


def test_reuse_after_the_grace_period_ends_all_sessions(client, db, make_user):
    user = make_user()
    other = _login(client, user)
    stolen = _login(client, user).cookies["refresh_token"]
    _refresh(client, stolen)
    _record(db, stolen).revoked_at = datetime.now(timezone.utc) - timedelta(seconds=31)
    db.flush()
    response = _refresh(client, stolen)
    assert response.status_code == 401 and "reuse" in response.json()["detail"]
    assert _live(db, user) == []
    assert client.get(ME, headers=_bearer(other)).status_code == 401
    # Using it again cannot end the session the owner starts next.
    fresh = _login(client, user).cookies["refresh_token"]
    assert _refresh(client, stolen).status_code == 401
    assert _refresh(client, fresh).status_code == 200


def test_an_expired_token_gets_no_grace(client, db, make_user):
    user = make_user()
    old = _login(client, user).cookies["refresh_token"]
    new = _refresh(client, old).cookies["refresh_token"]
    _record(db, old).expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.flush()
    assert _refresh(client, old).json()["detail"] == "Expired refresh token"
    assert _refresh(client, new).status_code == 200


def test_tokens_revoked_before_this_change_stay_revoked(client, db, make_user):
    user = make_user()
    cookie = _login(client, user).cookies["refresh_token"]
    record = _record(db, cookie)
    record.revoked, record.revoked_reason, record.revoked_at = True, None, None
    db.flush()
    assert _refresh(client, cookie).status_code == 401


# ------------------------------------------------- 4.2 password or role change
@pytest.mark.parametrize("change", [
    {"password": "AnotherPass456!"}, {"account_type": "admin"}, {"is_active": False},
])
def test_account_change_signs_the_user_out_everywhere(client, db, make_user, admin_headers, change):
    user = make_user()
    login = _login(client, user)
    cookie, bearer = login.cookies["refresh_token"], _bearer(login)
    assert client.get(ME, headers=bearer).status_code == 200
    response = client.put(f"/api/users/{user.id}", json=change, headers=admin_headers)
    assert response.status_code == 200
    assert client.get(ME, headers=bearer).status_code == 401
    assert _refresh(client, cookie).status_code == 401
    assert _live(db, user) == []
    if "password" in change:  # and a login right after the change works at once
        again = _login(client, user, password=change["password"])
        assert client.get(ME, headers=_bearer(again)).status_code == 200
        assert _refresh(client).status_code == 200


def test_deleting_an_account_ends_its_sessions(client, db, make_user, admin_headers):
    user = make_user()
    cookie = _login(client, user).cookies["refresh_token"]
    assert client.delete(f"/api/users/{user.id}", headers=admin_headers).status_code == 200
    assert _refresh(client, cookie).status_code == 401


@pytest.mark.parametrize("change", [{"display_name": "New Name"}, {"account_type": "student"}])
def test_harmless_updates_keep_the_session(client, db, make_user, admin_headers, change):
    user = make_user()
    login = _login(client, user)
    client.put(f"/api/users/{user.id}", json=change, headers=admin_headers)
    assert client.get(ME, headers=_bearer(login)).status_code == 200


def test_logout_all_ends_access_tokens_too(client, db, make_user):
    user = make_user()
    bearer = _bearer(_login(client, user))
    assert client.post("/api/auth/logout-all", headers=CSRF | bearer).status_code == 200
    assert client.get(ME, headers=bearer).status_code == 401


def test_tokens_without_an_issue_time_are_refused_once_a_limit_exists(client, db, make_user):
    user = make_user()
    legacy = jwt.encode(
        {"sub": str(user.id), "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
        settings.jwt_secret_key, algorithm=settings.jwt_algorithm)
    headers = {"Authorization": f"Bearer {legacy}"}
    assert client.get(ME, headers=headers).status_code == 200
    user.tokens_valid_after = datetime.now(timezone.utc)
    db.flush()
    assert client.get(ME, headers=headers).status_code == 401


def test_websocket_login_follows_the_same_rule(db, make_user, monkeypatch):
    user = make_user()
    token = create_access_token({"sub": str(user.id)})
    monkeypatch.setattr(ws_guard, "SessionLocal", lambda: db)
    monkeypatch.setattr(db, "close", lambda: None)
    assert ws_guard._active_user_id(token) == str(user.id)
    sessions.end_all_sessions(db, user, reason=sessions.REVOKED_ACCOUNT_CHANGED)
    assert ws_guard._active_user_id(token) is None


# ----------------------------------------------------------- 4.3 session limits
def _cookie_attributes(response):
    return {part.strip().split("=")[0].lower(): part.strip()
            for part in response.headers["set-cookie"].split(";")[1:]}


@pytest.mark.parametrize("account_type,remember_me,days", [
    ("admin", True, 3), ("admin", False, 3), ("student", True, 30), ("student", False, 7),
])
def test_login_lifetimes(client, db, make_user, account_type, remember_me, days):
    response = _login(client, make_user(account_type), remember_me=remember_me)
    record = _record(db, response.cookies["refresh_token"])
    lifetime = record.expires_at - datetime.now(timezone.utc)
    assert timedelta(days=days, minutes=-1) < lifetime <= timedelta(days=days)
    for current in (response, _refresh(client)):  # a refresh keeps the kind of cookie
        attributes = _cookie_attributes(current)
        assert ("max-age" in attributes) is remember_me
        assert "expires" not in attributes or remember_me


@pytest.mark.parametrize("account_type,days", [("admin", 3), ("student", 7)])
@pytest.mark.parametrize("provider", ["google", "facebook", "telegram", "telegram-widget"])
def test_provider_logins_have_the_same_limits(client, db, monkeypatch, make_user,
                                              provider, account_type, days):
    from src.api.routes import oauth

    user = make_user(account_type, password=None)
    info = dict(provider_id="1", email=None, email_verified=False,
                first_name="A", last_name=None, picture=None)
    monkeypatch.setattr(oauth, "find_or_create_oauth_user", lambda **_: user)
    service = getattr(oauth, f"{provider.split('-')[0]}_oauth_service")
    for name in ("verify_token", "verify_id_token", "verify_widget_auth"):
        monkeypatch.setattr(service, name, lambda *_: {}, raising=False)
    monkeypatch.setattr(service, "extract_user_info", lambda *_: info)
    if provider == "telegram-widget":
        state = "s" * 43
        client.cookies.set("telegram_login_state", state,
                           domain="testserver.local", path="/api/auth/login/telegram")
        response = client.get(f"/api/auth/login/telegram?hash={uuid.uuid4().hex}&state={state}",
                              follow_redirects=False)
        assert response.status_code == 302 and "exchange_code" in response.headers["location"]
    else:
        response = client.post(f"/api/auth/login/{provider}", json={"code": "x"})
        assert response.status_code == 200
    assert _cookie_attributes(response)["max-age"] == f"Max-Age={days * 86400}"
    assert _live(db, user)[0].lifetime_days == days


@pytest.mark.parametrize("account_type,limit", [("admin", 3), ("student", 90)])
def test_refreshing_does_not_extend_a_session_forever(client, db, make_user, account_type, limit):
    user = make_user(account_type)
    cookie = _login(client, user, remember_me=True).cookies["refresh_token"]
    started = datetime.now(timezone.utc) - timedelta(days=limit) + timedelta(hours=1)
    _record(db, cookie).session_started_at = started
    db.flush()

    response = _refresh(client, cookie)
    assert response.status_code == 200
    cookie = response.cookies["refresh_token"]
    record = _record(db, cookie)
    assert record.session_started_at == started
    assert record.expires_at == started + timedelta(days=limit)  # one hour, not a new period
    assert int(_cookie_attributes(response)["max-age"].split("=")[1]) <= 3600

    record.session_started_at = started - timedelta(hours=1)
    db.flush()
    assert _refresh(client, cookie).json()["detail"] == "Expired refresh token"


def test_admin_limits_apply_to_a_session_from_before_the_change(client, db, make_user):
    """An old 30-day session of an account that is an admin now."""
    user = make_user()
    cookie = _login(client, user, remember_me=True).cookies["refresh_token"]
    user.account_type = "admin"
    db.flush()
    record = _record(db, _refresh(client, cookie).cookies["refresh_token"])
    assert record.lifetime_days == 3


# ------------------------------------------------------------ 4.4 login answers
def test_every_failed_login_looks_the_same(client, db, make_user, monkeypatch):
    with_password, without_password, inactive = make_user(), make_user(password=None), make_user()
    inactive.is_active = False
    db.flush()
    checks = []
    original = password_module.pwd_context.verify
    monkeypatch.setattr(password_module.pwd_context.__class__, "verify",
                        lambda self, *a, **k: checks.append(a) or original(*a, **k))
    emails = [with_password.email, without_password.email, inactive.email,
              f"{uuid.uuid4().hex}@example.com"]
    answers = set()
    for password in ("wrong", "nul\x00byte", "é" * 256):
        for email in emails:
            response = client.post("/api/auth/login/email",
                                   json={"email": email, "password": password})
            answers.add((response.status_code, response.text))
            from src.core.redis import get_redis_client
            for key in get_redis_client().scan_iter(match="ksl:rate:*"):
                get_redis_client().delete(key)
    assert answers == {(401, '{"detail":"Invalid credentials"}')}
    assert len(checks) == 12  # the slow hash runs for every one of them


def test_the_stand_in_hash_never_signs_anyone_in(client, make_user, monkeypatch):
    user = make_user(password=None)
    monkeypatch.setattr(password_module, "_DUMMY_HASH", hash_password("known"))
    response = client.post("/api/auth/login/email",
                           json={"email": user.email, "password": "known"})
    assert response.status_code == 401


def test_password_length_limit(client):
    body = {"email": "a@example.com", "password": "x" * 257}
    assert client.post("/api/auth/login/email", json=body).status_code == 422


def test_unusable_passwords_and_hashes_are_just_wrong():
    assert verify_password("a\x00b", hash_password("ab")) is False
    assert verify_password("x" * 5000, hash_password("ab")) is False
    assert verify_password("ab", "not-a-hash") is False
