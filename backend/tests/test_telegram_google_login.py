"""Google login: certificate handling, fixed answers and the rate limit."""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import json
import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fastapi import HTTPException
from google.auth import exceptions as google_exceptions

from src.services import google_oauth_service as google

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
