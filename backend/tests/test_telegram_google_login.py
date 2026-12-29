"""Phase 5: Telegram logins tied to one browser, and Google certificate handling."""

from __future__ import annotations

import hashlib
import hmac
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import json
import jwt
import pytest
import redis as redis_lib
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi import HTTPException
from google.auth import exceptions as google_exceptions

from src.api.routes import oauth
from src.core.redis import get_redis
from src.main import app
from src.models.refresh_token import RefreshToken
from src.services import google_oauth_service as google
from src.services import telegram_oauth_service as telegram

BOT_TOKEN = "123456:test-bot-token"
STATE_COOKIE = "telegram_login_state"
STATE_PATH = "/api/auth/login/telegram"


@pytest.fixture(autouse=True)
def bot(monkeypatch):
    monkeypatch.setattr(telegram, "TELEGRAM_BOT_TOKEN", BOT_TOKEN)


def _signed(*, age=0, token=BOT_TOKEN, **extra):
    """What Telegram adds to the return address."""
    data = {"id": str(uuid.uuid4().int % 10**12), "first_name": "Dara",
            "auth_date": str(int(time.time() - age)), **extra}
    text = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    key = hashlib.sha256(token.encode()).digest()
    return {**data, "hash": hmac.new(key, text.encode(), hashlib.sha256).hexdigest()}


def _use_state(client, state):
    client.cookies.clear()
    if state is not None:
        client.cookies.set(STATE_COOKIE, state, domain="testserver.local", path=STATE_PATH)


def _start(client):
    response = client.post(f"{STATE_PATH}/start")
    assert response.status_code == 200
    state = response.json()["state"]
    _use_state(client, state)
    return state


def _callback(client, data, state):
    params = {**data} if state is None else {**data, "state": state}
    response = client.get(STATE_PATH, params=params, follow_redirects=False)
    assert response.status_code == 302
    query = parse_qs(urlsplit(response.headers["location"]).query)
    return response, {key: values[0] for key, values in query.items()}


def _refused(client, db, data, state, code):
    before = db.query(RefreshToken).count()
    response, query = _callback(client, data, state)
    assert query == {"error": code}
    assert "refresh_token" not in response.headers.get("set-cookie", "")
    assert db.query(RefreshToken).count() == before


# --------------------------------------------------------------- 5.1 Telegram
def test_start_sets_a_private_short_lived_cookie(client):
    client.cookies.clear()
    response = client.post(f"{STATE_PATH}/start")
    cookie = response.headers["set-cookie"]
    assert cookie.startswith(f"{STATE_COOKIE}={response.json()['state']};")
    assert "HttpOnly" in cookie and "Max-Age=3600" in cookie and f"Path={STATE_PATH}" in cookie
    assert response.headers["cache-control"] == "no-store"


def test_a_second_login_tab_keeps_the_first_working(client):
    first = _start(client)
    assert client.post(f"{STATE_PATH}/start").json()["state"] == first


@pytest.mark.parametrize("bad", ["", "short", "x" * 44, "é" * 43, "a" * 42 + ";"])
def test_start_replaces_a_state_it_did_not_make(client, bad):
    client.cookies.clear()
    headers = {"cookie": f"{STATE_COOKIE}={bad}".encode()}
    state = client.post(f"{STATE_PATH}/start", headers=headers).json()["state"]
    assert state != bad and len(state) == 43


def test_the_browser_that_started_can_log_in_once(client, db):
    state = _start(client)
    response, query = _callback(client, _signed(), state)
    assert query["provider"] == "telegram" and "refresh_token=" in response.headers["set-cookie"]
    _use_state(client, state)

    body = {"code": query["exchange_code"]}
    login = client.post(f"{STATE_PATH}/exchange", json=body)
    assert login.status_code == 200 and login.json()["user"]["first_name"] == "Dara"
    assert f'{STATE_COOKIE}="";' in login.headers["set-cookie"]
    _use_state(client, state)
    assert client.post(f"{STATE_PATH}/exchange", json=body).status_code == 400


@pytest.mark.parametrize("cookie,param", [
    (None, None),               # the plain link from the finding
    (None, "a" * 43),           # an attacker's own state, in a victim's browser
    ("b" * 43, "a" * 43),       # the victim has a login page open as well
    ("b" * 43, None),
    ("", ""),
])
def test_a_link_from_someone_else_logs_nobody_in(client, db, cookie, param):
    _use_state(client, cookie)
    _refused(client, db, _signed(), param, "telegram_expired")


def test_a_login_works_only_once(client, db):
    state, data = _start(client), _signed()
    assert "exchange_code" in _callback(client, data, state)[1]
    _use_state(client, state)
    _refused(client, db, data, state, "telegram_expired")


@pytest.mark.parametrize("age,code", [
    (6 * 60, "telegram_expired"),
    (23 * 3600, "telegram_expired"),
    (-5 * 60, "telegram_failed"),
])
def test_old_and_future_logins_are_refused(client, db, age, code):
    _refused(client, db, _signed(age=age), _start(client), code)


@pytest.mark.parametrize("age", [4 * 60, -10])
def test_recent_logins_and_small_clock_differences_are_fine(client, age):
    assert "exchange_code" in _callback(client, _signed(age=age), _start(client))[1]


@pytest.mark.parametrize("change", [
    {"first_name": "Mallory"}, {"hash": "é"}, {"hash": ""}, {"auth_date": "soon"}, {"extra": "1"},
])
def test_changed_data_is_refused(client, db, change):
    _refused(client, db, {**_signed(), **change}, _start(client), "telegram_failed")


@pytest.mark.parametrize("auth_date", ["soon", "", "9" * 5000])
def test_signed_but_malformed_date_is_refused(client, db, auth_date):
    _refused(client, db, _signed(auth_date=auth_date), _start(client), "telegram_failed")


@pytest.mark.parametrize("thief", [None, "c" * 43])
def test_a_stolen_exchange_code_is_useless(client, thief):
    state = _start(client)
    code = _callback(client, _signed(), state)[1]["exchange_code"]
    _use_state(client, thief)
    assert client.post(f"{STATE_PATH}/exchange", json={"code": code}).status_code == 400


def test_an_exchange_code_is_read_and_deleted_in_one_step():
    rc = next(get_redis()) if hasattr(get_redis(), "__next__") else get_redis()
    code = oauth._store_telegram_exchange_code(rc, access_token="t", user={}, state="s")
    barrier, results = threading.Barrier(12), []

    def take():
        barrier.wait()
        results.append(oauth._consume_telegram_exchange_code(rc, code))

    threads = [threading.Thread(target=take) for _ in range(12)]
    [thread.start() for thread in threads]
    [thread.join() for thread in threads]
    assert sum(result is not None for result in results) == 1


# ------------------------------------------------------------ 5.2 error codes
def test_internal_errors_reach_the_url_only_as_codes(client, monkeypatch):
    def fail(**_):
        raise RuntimeError("secret /srv/app/path")
    monkeypatch.setattr(oauth, "find_or_create_oauth_user", fail)
    assert _callback(client, _signed(), _start(client))[1] == {"error": "telegram_failed"}


def test_redis_outage_has_its_own_code(client):
    class Down:
        def set(self, *_, **__):
            raise redis_lib.ConnectionError("down")
    state = _start(client)
    app.dependency_overrides[get_redis] = lambda: Down()
    try:
        assert _callback(client, _signed(), state)[1] == {"error": "service_unavailable"}
    finally:
        app.dependency_overrides.pop(get_redis, None)


def test_id_token_login_does_not_explain_itself(client):
    response = client.post(STATE_PATH, json={"code": "not-a-token"})
    assert response.status_code == 401
    assert response.json()["detail"] == "Telegram login failed"


# ----------------------------------------------------------------- 5.4 Google
CLIENT_ID = "test-client.apps.googleusercontent.com"


@pytest.fixture(scope="module")
def google_key():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "test")])
    now = datetime.now(timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name)
            .public_key(key.public_key()).serial_number(1)
            .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=1))
            .sign(key, hashes.SHA256()))
    return key, cert.public_bytes(serialization.Encoding.PEM).decode()


@pytest.fixture
def certs(monkeypatch, google_key):
    """Google's certificate server, with a call counter."""
    server = SimpleNamespace(calls=[], fail=False, max_age=3600)

    def download(url, method="GET", **options):
        server.calls.append(options)
        if server.fail:
            raise google_exceptions.TransportError("timed out: secret-proxy.internal")
        return SimpleNamespace(status=200, data=json.dumps({"k1": google_key[1]}).encode(),
                               headers={"cache-control": f"public, max-age={server.max_age}"})

    request = google.CachedCertsRequest()
    request._download = download
    server.request = request
    monkeypatch.setattr(google, "_certs_request", request)
    monkeypatch.setattr(google, "GOOGLE_CLIENT_ID", CLIENT_ID)
    return server


def _google_token(google_key, **claims):
    now = int(time.time())
    return jwt.encode({"iss": "https://accounts.google.com", "aud": CLIENT_ID, "sub": "42",
                       "iat": now - 5, "exp": now + 600, **claims},
                      google_key[0], algorithm="RS256", headers={"kid": "k1"})


def _error(token):
    with pytest.raises(HTTPException) as caught:
        google.google_oauth_service.verify_token(token)
    return caught.value.status_code, caught.value.detail


def test_google_certificates_are_downloaded_once(certs, google_key):
    for _ in range(3):
        assert google.google_oauth_service.verify_token(_google_token(google_key))["sub"] == "42"
    for _ in range(20):
        assert _error("junk") == (401, "Google login failed")
    assert certs.calls == [{"timeout": 5}]


@pytest.mark.parametrize("claims", [
    {"aud": "another-app"}, {"iss": "https://evil.example"}, {"exp": 1},
])
def test_wrong_google_tokens_get_one_fixed_answer(certs, google_key, claims):
    assert _error(_google_token(google_key, **claims)) == (401, "Google login failed")


def test_certificates_are_downloaded_again_after_they_expire(certs, google_key, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(google.time, "monotonic", lambda: clock[0])
    token = _google_token(google_key)
    google.google_oauth_service.verify_token(token)
    clock[0] += 3599
    google.google_oauth_service.verify_token(token)
    assert len(certs.calls) == 1
    clock[0] += 2
    google.google_oauth_service.verify_token(token)
    assert len(certs.calls) == 2


@pytest.mark.parametrize("header,seconds", [
    ("max-age=0", 60), ("max-age=999999999", 21600), ("no-cache", 60), (None, 60)])
def test_certificate_lifetime_stays_in_bounds(header, seconds):
    response = SimpleNamespace(headers={"cache-control": header} if header else {})
    assert google.CachedCertsRequest._max_age(response) == seconds


def test_a_google_outage_does_not_queue_every_login(certs, google_key, monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(google.time, "monotonic", lambda: clock[0])
    certs.fail = True
    token = _google_token(google_key)
    for _ in range(10):
        assert _error(token) == (503, "Google login is unavailable right now")
    assert len(certs.calls) == 1
    certs.fail = False
    clock[0] += 6
    assert google.google_oauth_service.verify_token(token)["sub"] == "42"


def test_google_login_is_rate_limited_but_fits_a_class(client, certs):
    codes = [client.post("/api/auth/login/google", json={"code": "junk"}).status_code
             for _ in range(62)]
    assert codes == [401] * 60 + [429] * 2
