"""Phase 6: rate limits, host names and practice text."""

from __future__ import annotations
import threading
import uuid
from io import BytesIO
from types import SimpleNamespace

import pytest
import redis as redis_lib
from fastapi import HTTPException
from sqlalchemy import text

from src.api import rate_limits
from src.api.router import router as api_router
from src.core import rate_limit
from src.core.config import Settings, settings
from src.core.rate_limit import RateLimiter, client_ip
from src.core.redis import get_redis, get_redis_client
from src.main import app
from src.models.sentence_spelling import SentenceSpellingPracticeAttempt
from src.models.user import User
from src.services.sentence_spelling import sentence_practice_service
from src.utils.jwt_utils import create_access_token
from src.utils.password import hash_password
from tests.test_word_detection_contributions_api import _create_word_lesson

UPLOAD = "/api/word_detection/contributions"
LOGIN = "/api/auth/login/email"
WEBM = b"\x1a\x45\xdf\xa3" + b"webm-data" * 20


@pytest.fixture(autouse=True)
def videos(tmp_path, monkeypatch):
    folder = tmp_path / "videos"
    monkeypatch.setattr(settings, "word_detection_contributions_dir", folder)
    return folder


@pytest.fixture
def person(db):
    name = f"limits_{uuid.uuid4().hex}"
    user = User(username=name, email=f"{name}@example.com", display_name="Sok 100%",
                password_hash=hash_password("SecurePass123!"), account_type="student",
                auth_provider="email", is_guest=False)
    db.add(user)
    db.flush()
    return user


def _auth(user):
    return {"Authorization": f"Bearer {create_access_token({'sub': str(user.id)})}"}


def _upload(client, word, lesson=None, *, body=WEBM, guest="guest_a", name="a.webm",
            type_="video/webm", headers=None):
    data = {"word": word.word_kh, **({"lesson_id": str(lesson.id)} if lesson else {})}
    return client.post(UPLOAD, data=data, files={"video": (name, BytesIO(body), type_)},
                       headers=headers or {"X-KSL-Guest-Id": guest})


# --------------------------------------------------------- 6.1 the limiter
def _request(host):
    return SimpleNamespace(client=SimpleNamespace(host=host) if host else None)


@pytest.mark.parametrize("host,expected", [
    ("10.0.0.7", "10.0.0.7"), ("testclient", "testclient"), (None, "unknown"),
    ("2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"), ("::ffff:10.0.0.7", "10.0.0.7"),
])
def test_client_address(host, expected):
    assert client_ip(_request(host)) == expected


def test_limiter_counts_exactly_and_always_expires():
    limiter, rc, refused = RateLimiter(f"t-{uuid.uuid4().hex}", 20, 60), get_redis_client(), []

    def go():
        for _ in range(5):
            try:
                limiter.hit(rc, "x")
            except HTTPException as exc:
                refused.append(exc)
    threads = [threading.Thread(target=go) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(refused) == 20
    assert refused[0].status_code == 429 and 1 <= int(refused[0].headers["Retry-After"]) <= 60
    assert 0 < rc.ttl(limiter._key("x")) <= 60


def test_the_host_header_cannot_buy_new_attempts(client):
    body = {"email": "nobody@example.com", "password": "x"}
    codes = []
    for i in range(12):
        # F39: this used to change the path the counter was named after.
        response = client.post(LOGIN, json=body, headers={"Host": f"testserver:{8000 + i}"})
        codes.append(response.status_code)
    assert codes == [401] * 10 + [429] * 2


@pytest.mark.parametrize("host", ["evil.example", "testserver.evil.example", "x/api?y=", ""])
def test_unknown_host_names_are_refused(client, host):
    assert client.get("/", headers={"Host": host}).status_code == 400


def test_known_host_names_work(client):
    for host in ("testserver", "localhost:8000", "127.0.0.1"):
        assert client.get("/", headers={"Host": host}).status_code == 200


def test_production_needs_host_names():
    base = dict(environment="production", jwt_secret_key="k" * 48, cookie_secure=True,
                allowed_origins="https://a.example", _env_file=None)
    with pytest.raises(RuntimeError, match="ALLOWED_HOSTS"):
        Settings(**base, allowed_hosts="").validate_runtime_security()
    ready = Settings(**base, allowed_hosts="api.a.example, *.b.example")
    ready.validate_runtime_security()
    assert ready.trusted_hosts == ["localhost", "127.0.0.1", "api.a.example", "*.b.example"]


def test_wrong_passwords_are_counted_per_account(client, person, monkeypatch):
    monkeypatch.setattr(rate_limits.email_login_limiter, "max_requests", 10**6)
    address = ["10.1.0.1"]
    monkeypatch.setattr(rate_limits, "client_ip", lambda _: address[0])

    def login(password="wrong", email=person.email):
        return client.post(LOGIN, json={"email": email, "password": password}).status_code

    assert [login() for _ in range(9)] == [401] * 9
    assert login("SecurePass123!") == 200  # a success clears the count
    assert [login() for _ in range(10)] == [401] * 10
    assert login("SecurePass123!") == 429
    assert login(email=person.email.upper()) == 429
    assert login(email=f"other-{person.email}") == 401
    address[0] = "10.1.0.2"  # the owner at home is not locked out by a stranger
    assert login("SecurePass123!") == 200

    codes = []
    for i in range(11):
        address[0] = f"10.2.0.{i}"
        codes += [login() for _ in range(10)]
    assert codes == [401] * 100 + [429] * 10  # guessing from many addresses ends too


class _RedisDown:
    def __getattr__(self, _):
        def fail(*_, **__):
            raise redis_lib.ConnectionError("down")
        return fail


def test_without_redis_login_stays_limited_and_the_rest_works(client, monkeypatch, caplog):
    monkeypatch.setattr(rate_limits.email_login_limiter, "_local", rate_limit._LocalCounters())
    app.dependency_overrides[get_redis] = _RedisDown
    try:
        email = f"{uuid.uuid4().hex}@example.com"
        codes = [client.post(LOGIN, json={"email": email, "password": "x"}).status_code
                 for _ in range(12)]
        assert codes == [401] * 10 + [429] * 2
        assert client.get("/api/word_detection/units").status_code == 200
    finally:
        app.dependency_overrides.pop(get_redis, None)
    assert "not enforced through Redis" in caplog.text


def test_local_counters_stay_small_and_expire(monkeypatch):
    now = [0.0]
    monkeypatch.setattr(rate_limit.time, "monotonic", lambda: now[0])
    counters = rate_limit._LocalCounters()
    counters.MAX_KEYS = 5
    for i in range(50):
        assert counters.hit(str(i), 60)[0] == 1
    assert len(counters._counts) == 5
    assert counters.hit("49", 60)[0] == 2
    now[0] = 61
    assert counters.hit("49", 60)[0] == 1


def test_refresh_is_limited_per_token(client):
    def refresh(cookie):
        client.cookies.clear()
        client.cookies.set("refresh_token", cookie, domain="testserver.local", path="/api/auth")
        return client.post("/api/auth/refresh",
                           headers={"X-Requested-With": "KSL-Client"}).status_code
    assert [refresh("one") for _ in range(11)] == [401] * 10 + [429]
    assert refresh("two") == 401


def _api_routes(router=api_router, prefix=""):
    """(path, route) for every HTTP route, however deep its router is included."""
    for route in router.routes:
        if hasattr(route, "original_router"):
            yield from _api_routes(route.original_router, prefix + route.include_context.prefix)
        elif hasattr(route, "methods"):
            yield prefix + route.path, route


def _limits(path, method):
    route = next(r for p, r in _api_routes() if p == path and method in r.methods)
    calls, todo = [], list(route.dependant.dependencies)
    while todo:
        dependant = todo.pop()
        calls.append(dependant.call)
        todo += dependant.dependencies
    return {c.name for c in calls if isinstance(c, RateLimiter)}


@pytest.mark.parametrize("method,path,names", [
    ("POST", "/api/auth/login/email", {"login-email"}),
    ("POST", "/api/auth/login/google", {"login-oauth"}),
    ("POST", "/api/auth/login/facebook", {"login-oauth"}),
    ("POST", "/api/auth/login/telegram", {"login-oauth"}),
    ("POST", "/api/auth/login/telegram/exchange", {"login-oauth"}),
    ("POST", "/api/auth/refresh", {"refresh-ip", "refresh-token"}),
    ("POST", "/api/auth/import-guest-progress", {"progress-import"}),
    ("POST", "/api/feedback", {"feedback"}),
    ("POST", UPLOAD, {"contribute-ip", "contribute-person"}),
    ("POST", "/api/finger_spelling/practice/predict/features", {"predict-ip", "predict-person"}),
    ("POST", "/api/sentence_spelling/predict/features", {"predict-ip", "predict-person"}),
    ("POST", "/api/word_detection/practice/predict/sign", {"predict-ip", "predict-person"}),
    ("POST", "/api/finger_spelling/units/{unit_id}/exercise/guest/grade", {"guest-grading"}),
    ("POST", "/api/sentence_spelling/practice/attempts", {"practice-attempt"}),
    ("GET", "/api/finger_spelling/tree", {"public-read"}),
    ("GET", "/api/word_detection/tree", {"public-read"}),
    ("GET", "/api/finger_spelling/letters/media", {"public-read"}),
])
def test_the_limits_are_on_their_routes(method, path, names):
    assert _limits(path, method) == names


def test_dictionary_and_letters_are_limited():
    paths = [p for p, r in _api_routes()
             if "GET" in r.methods and "public-read" in _limits(p, "GET")]
    assert any("dictionary" in p for p in paths) and any("letters/{letter_kh}" in p for p in paths)


# --------------------------------------------------------- 6.2 guest login
def test_guest_login_is_gone(client, db):
    before = db.query(User).count()
    assert client.post("/api/auth/login/guest").status_code in (404, 405)
    assert db.query(User).count() == before


# ------------------------------------------------------------- 6.3 uploads
def test_uploads_are_limited_per_person(client, db):
    _, word = _create_word_lesson(db)
    codes = [_upload(client, word).status_code for _ in range(11)]
    assert codes == [200] * 10 + [429]
    assert _upload(client, word, guest="guest_b").status_code == 200


# ------------------------------------------------------- 6.5 practice text
ATTEMPTS = "/api/sentence_spelling/practice/attempts"


def _attempt(**changes):
    return {"source": "custom", "practiced_text": "សួស្តី", "character_count": 6,
            "accuracy_percent": 90, **changes}


@pytest.mark.parametrize("changes", [
    {"practiced_text": "x" * 501}, {"practiced_text": "a\x00b"}, {"accuracy_percent": 100.1},
    {"accuracy_percent": -1}, {"accuracy_percent": "NaN"}, {"source": "other"},
    {"character_count": -1}, {"character_count": 10**30},
])
def test_bad_practice_text_is_refused(client, person, changes):
    assert client.post(ATTEMPTS, json=_attempt(**changes), headers=_auth(person)).status_code == 422


def test_only_the_newest_attempts_are_kept(client, db, person, monkeypatch):
    monkeypatch.setattr(sentence_practice_service, "MAX_ATTEMPTS_PER_USER", 3)
    someone = User(username=f"o_{uuid.uuid4().hex}", display_name="O", account_type="student",
                   auth_provider="email", is_guest=False)
    db.add(someone)
    db.flush()
    db.add(SentenceSpellingPracticeAttempt(user_id=someone.id, **_attempt()))
    db.flush()
    for i in range(6):
        body = _attempt(practiced_text="x" * 500 if i == 5 else f"text {i}")
        assert client.post(ATTEMPTS, json=body, headers=_auth(person)).status_code == 200
        # All of one test runs in one transaction, where now() never moves.
        db.execute(text("UPDATE sentence_spelling_practice_attempts "
                        "SET completed_at = completed_at - interval '1 minute' "
                        "WHERE user_id = :u"), {"u": person.id})
    rows = db.query(SentenceSpellingPracticeAttempt).filter_by(user_id=person.id)
    assert {r.practiced_text for r in rows} == {"text 3", "text 4", "x" * 500}
    assert db.query(SentenceSpellingPracticeAttempt).filter_by(user_id=someone.id).count() == 1
