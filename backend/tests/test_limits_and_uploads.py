"""Phase 6: rate limits, host names, contributed videos and practice text."""

from __future__ import annotations

import importlib.util
import os
import threading
import uuid
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import pytest
import redis as redis_lib
from fastapi import HTTPException
from sqlalchemy import func, text, update

from src.api import rate_limits
from src.api.router import router as api_router
from src.core import rate_limit
from src.core.config import Settings, settings
from src.core.rate_limit import RateLimiter, client_ip
from src.core.redis import get_redis, get_redis_client
from src.main import app
from src.models.sentence_spelling import SentenceSpellingPracticeAttempt
from src.models.user import User
from src.models.word_detection import WordDetectionContribution as Contribution
from src.services.sentence_spelling import sentence_practice_service
from src.services.word_detection import contribution_storage as storage
from src.services.word_detection.contribution_trash_service import purge_expired_trash
from src.utils.jwt_utils import create_access_token
from src.utils.password import hash_password
from tests.test_word_detection_contributions_api import _create_word_lesson

UPLOAD = "/api/word_detection/contributions"
ADMIN = "/api/admin/contributions"
LOGIN = "/api/auth/login/email"
WEBM = b"\x1a\x45\xdf\xa3" + b"webm-data" * 20
MP4 = b"\x00\x00\x00\x18ftypmp42" + b"mp4-data" * 20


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


def _no_limits(monkeypatch):
    monkeypatch.setattr(RateLimiter, "hit", lambda *_: None)


def _upload(client, word, lesson=None, *, body=WEBM, guest="guest_a", name="a.webm",
            type_="video/webm", headers=None):
    data = {"word": word.word_kh, **({"lesson_id": str(lesson.id)} if lesson else {})}
    return client.post(UPLOAD, data=data, files={"video": (name, BytesIO(body), type_)},
                       headers=headers or {"X-KSL-Guest-Id": guest})


def _files(folder: Path):
    return [p for p in folder.rglob("*") if p.is_file()]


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


@pytest.mark.parametrize("body,name,type_,ext", [
    (WEBM, "a.webm", "video/webm", ".webm"),
    (WEBM, "a.html", "video/mp4", ".webm"),     # the content decides, not the claim
    (MP4, "a.webm", "video/webm;codecs=vp9", ".mp4"),
    (b"\x00\x00\x00\x14ftypqt  " + b"x" * 30, "a.mov", "video/quicktime", ".mov"),
])
def test_file_type_comes_from_the_content(client, db, videos, body, name, type_, ext):
    lesson, word = _create_word_lesson(db)
    response = _upload(client, word, lesson, body=body, name=name, type_=type_)
    assert response.status_code == 200, response.text
    [file] = _files(videos)
    assert file.suffix == ext and file.read_bytes() == body
    assert len(file.stem.rsplit("-", 1)[1]) == 32  # a full random id


@pytest.mark.parametrize("body", [
    b"", b"\x1a", b"<html><script>alert(1)</script>", b"MZ" + b"\0" * 50, b"\0" * 64])
def test_files_that_only_claim_to_be_videos_are_refused(client, db, videos, body):
    _, word = _create_word_lesson(db)
    assert _upload(client, word, body=body).status_code == 415
    assert _files(videos) == []


@pytest.mark.parametrize("signed_in", [False, True])
def test_pending_videos_are_limited(client, db, videos, person, monkeypatch, signed_in):
    _no_limits(monkeypatch)
    monkeypatch.setattr(settings, "contribution_max_pending_per_person", 2)
    _, word = _create_word_lesson(db)
    who = _auth(person) if signed_in else {"X-KSL-Guest-Id": "guest_a"}

    def send():
        return _upload(client, word, headers=who).status_code
    assert [send(), send()] == [200, 200]
    # A reviewed video makes room for the next one.
    db.query(Contribution).filter_by(word_id=word.id).first().status = "approved"
    db.commit()
    assert _upload(client, word, guest="guest_b").status_code == 200
    assert [send(), send()] == [200, 429]
    assert len(_files(videos)) == 4


def test_total_storage_is_limited(client, db, videos, monkeypatch):
    monkeypatch.setattr(settings, "contribution_max_storage_mb", 1)
    _, word = _create_word_lesson(db)
    assert _upload(client, word).status_code == 200
    (videos / "big").write_bytes(b"0" * (1024 * 1024 - 300))
    response = _upload(client, word)
    assert response.status_code == 507
    assert len(_files(videos)) == 2


def test_hidden_words_and_lessons_look_missing(client, db):
    lesson, word = _create_word_lesson(db)
    missing_lesson = client.post(UPLOAD, data={"word": word.word_kh, "lesson_id": "999999999"},
                                 files={"video": ("a.webm", BytesIO(WEBM), "video/webm")},
                                 headers={"X-KSL-Guest-Id": "guest_a"})
    assert missing_lesson.status_code == 404
    chapter = lesson.chapter
    for thing in (lesson, chapter, chapter.unit):
        old = thing.publish_status
        thing.publish_status = "draft"
        db.flush()
        hidden = _upload(client, word, lesson)
        assert (hidden.status_code, hidden.json()) == (404, missing_lesson.json())
        thing.publish_status = old
        db.flush()
    assert _upload(client, word, lesson).status_code == 200

    word.is_active = False
    db.flush()
    hidden = _upload(client, word, lesson)
    word.word_kh, name = "missing-word", word.word_kh
    db.flush()
    word_kh = SimpleNamespace(word_kh=name)
    missing = _upload(client, word_kh, lesson)
    assert (hidden.status_code, hidden.json()) == (missing.status_code, missing.json()) == (
        404, {"detail": "Word not found"})


def test_unreviewed_videos_are_deleted_after_90_days(client, db, videos, monkeypatch):
    _no_limits(monkeypatch)
    _, word = _create_word_lesson(db)
    ids = {name: uuid.UUID(_upload(client, word, guest=f"guest_{name}").json()["id"])
           for name in ("old", "new", "restored", "approved")}

    def age(name, **values):
        db.execute(update(Contribution).where(Contribution.id == ids[name]).values(**values))
    long_ago = func.now() - timedelta(days=91)
    age("old", created_at=long_ago, updated_at=long_ago)
    age("new", created_at=long_ago + timedelta(days=2), updated_at=long_ago + timedelta(days=2))
    age("restored", created_at=long_ago, updated_at=func.now())
    age("approved", created_at=long_ago, updated_at=long_ago, status="approved")
    db.flush()
    purge_expired_trash(db)
    db.expire_all()
    left = {name for name, id_ in ids.items() if db.get(Contribution, id_)}
    assert left == {"new", "restored", "approved"}
    assert len(_files(videos)) == 3


# --------------------------------------------------- 6.3 the review screen
def test_review_list_has_pages_counts_and_search(client, db, admin_headers, person, monkeypatch):
    _no_limits(monkeypatch)
    lesson, word = _create_word_lesson(db)
    other_lesson, other_word = _create_word_lesson(db)
    for i in range(25):
        db.add(Contribution(guest_id=f"guest_spam{i}", word_id=word.id, filename="x.webm",
                            word_detection_lesson_id=lesson.id if i % 2 else None,
                            status="pending" if i < 23 else "rejected",
                            consent_version="1", consent_given=False))
    db.add(Contribution(user_id=person.id, word_id=word.id, word_detection_lesson_id=lesson.id,
                        filename="x.webm", status="approved", consent_version="1",
                        consent_given=False))
    db.add(Contribution(guest_id="guest_other", word_id=other_word.id, filename="x.webm",
                        word_detection_lesson_id=other_lesson.id, status="pending",
                        consent_version="1", consent_given=False))
    db.flush()

    def page(**params):
        response = client.get(ADMIN, params={"lesson_id": lesson.id, **params},
                              headers=admin_headers)
        assert response.status_code == 200, response.text
        return response.json()

    seen = []
    for skip in (0, 10, 20):
        result = page(status="pending", skip=skip, limit=10)
        assert result["total"] == 23
        assert result["counts"] == {"all": 26, "pending": 23, "approved": 1, "rejected": 2}
        seen += [item["id"] for item in result["items"]]
    assert len(seen) == len(set(seen)) == 23  # every one can be reached, once
    assert page(status="all", limit=1)["total"] == 26

    mine = page(status="all", search="sok 100%")
    assert [i["contributor_name"] for i in mine["items"]] == ["Sok 100%"]
    assert mine["counts"]["pending"] == 0
    assert page(status="all", search="%")["total"] == 1  # not a wildcard
    assert page(status="pending", search="SPAM3")["total"] == 1
    assert page(search="\x00")["total"] == 23
    assert client.get(f"{ADMIN}?status=odd", headers=admin_headers).status_code == 422


# ------------------------------------------------------ 6.4 private videos
def _link(client, admin_headers, id_):
    return client.get(f"{ADMIN}/{id_}", headers=admin_headers).json()["video_url"]


def test_admin_link_plays_the_video_without_a_header(client, db, admin_headers):
    _, word = _create_word_lesson(db)
    link = _link(client, admin_headers, _upload(client, word).json()["id"])
    response = client.get(link)
    assert response.status_code == 200 and response.content == WEBM
    assert response.headers["content-type"] == "video/webm"
    assert response.headers["cache-control"] == "private, no-store"
    assert response.headers["x-content-type-options"] == "nosniff"
    part = client.get(link, headers={"Range": "bytes=0-3"})  # seeking
    assert part.status_code == 206 and part.content == WEBM[:4]


def test_links_expire_and_cannot_be_changed(client, db, admin_headers, monkeypatch):
    _, word = _create_word_lesson(db)
    first, second = (_upload(client, word).json()["id"] for _ in range(2))
    link = _link(client, admin_headers, first)
    path, query = link.split("?")
    expires = int(query.split("&")[0].split("=")[1])
    signature = query.split("signature=")[1]
    for bad in (link.replace(first, second), link.replace(str(expires), str(expires + 1)),
                f"{path}?expires={expires}&signature=", f"{path}?expires={expires}&signature=%C3%A9"):
        assert client.get(bad).status_code == 403
    assert client.get(path).status_code == 422
    assert client.get(path, headers=admin_headers).status_code == 422
    assert client.get(link, headers={"Authorization": f"Bearer {signature}"}).status_code == 200
    monkeypatch.setattr(storage.time, "time", lambda: expires - 1)
    assert client.get(link).status_code == 200
    monkeypatch.setattr(storage.time, "time", lambda: expires)
    assert client.get(link).status_code == 403


def test_link_to_a_deleted_video_is_404(client, db, admin_headers, videos):
    _, word = _create_word_lesson(db)
    link = _link(client, admin_headers, _upload(client, word).json()["id"])
    [file] = _files(videos)
    file.unlink()
    assert client.get(link).status_code == 404
    assert client.get(storage.signed_video_url(uuid.uuid4())).status_code == 404


def test_old_records_are_found_in_the_new_folder(videos):
    for url in ("/data_set/word_detection_contributions/w/a.webm",
                "word_detection_contributions/w/a.webm"):
        row = SimpleNamespace(contribution_media=SimpleNamespace(file_url=url), filename="a.webm",
                              word=None)
        assert storage.contribution_video_path(row) == (videos / "w" / "a.webm").resolve()


def test_only_public_folders_are_served(client):
    mounts = {r.path for r in app.routes if type(r).__name__ == "Mount"}
    assert mounts <= {"/data_set/media_uploads", "/data_set/finger_spelling_practice", "/dataset"}
    for path in ("/data_set/dataset.zip", "/data_set/word_detection_contributions/x/y.webm",
                 "/data_set/media_uploads/../word_detection_contributions/x",
                 "/data_set/media_uploads/%2e%2e/dataset.zip"):
        assert client.get(path).status_code == 404
    default = Settings(_env_file=None, jwt_secret_key="k" * 48).word_detection_contributions_dir
    if "WORD_DETECTION_CONTRIBUTIONS_DIR" not in os.environ:
        assert "private_uploads" in default.parts and "data_set" not in default.parts


def test_copy_script_deletes_only_identical_copies(tmp_path):
    path = Path(__file__).parents[1] / "scripts" / "move_contribution_videos.py"
    spec = importlib.util.spec_from_file_location("move_videos", path)
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    old, new = tmp_path / "old", tmp_path / "new"
    (old / "ក").mkdir(parents=True)
    (old / "ក" / "a.webm").write_bytes(b"a")
    (old / "ក" / "b.webm").write_bytes(b"b")
    assert script.move(old, new, delete_originals=False)
    assert len(_files(old)) == len(_files(new)) == 2
    (new / "ក" / "b.webm").write_bytes(b"changed")
    assert not script.move(old, new, delete_originals=True)
    assert [p.name for p in _files(old)] == ["b.webm"]
    assert len(_files(new)) == 2
    assert not script.move(old, old, delete_originals=True)
    assert len(_files(old)) == 1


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
