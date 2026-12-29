"""Phase 8: one request must stay cheap, whatever the caller sends."""

import uuid

import pytest
from sqlalchemy import event

from src.core.rate_limit import RateLimiter
from src.core.redis import get_redis_client
from src.models.finger_spelling import (
    FingerChapter,
    FingerLesson,
    FingerUnit,
    FingerUserLessonProgress,
)
from src.models.user import User
from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionLesson,
    WordDetectionUnit,
    WordDetectionUserLessonProgress,
    WordDetectionWord,
)
from src.services.finger_spelling import FingerLockingService
from src.services.word_detection import WordDetectionLockingService
from src.utils.jwt_utils import create_access_token

LETTERS = "/api/finger_spelling/letters/media"
TRACKS = {
    "finger_spelling": (FingerUnit, FingerChapter, FingerLesson, FingerUserLessonProgress,
                        "finger_lesson_id", FingerLockingService),
    "word_detection": (WordDetectionUnit, WordDetectionChapter, WordDetectionLesson,
                       WordDetectionUserLessonProgress, "word_detection_lesson_id",
                       WordDetectionLockingService),
}


@pytest.fixture(autouse=True)
def _no_rate_limit(monkeypatch):
    monkeypatch.setattr(RateLimiter, "hit", lambda *_: None)


@pytest.fixture
def queries(db):
    """Counts the queries of one call: ``queries(fn) -> (result, count)``."""
    def run(fn):
        db.commit()
        seen = []

        def note(_conn, _cursor, statement, *_):
            if statement.lstrip().upper().startswith("SELECT"):
                seen.append(statement)
        connection = db.connection()
        event.listen(connection, "before_cursor_execute", note)
        try:
            return fn(), len(seen)
        finally:
            event.remove(connection, "before_cursor_execute", note)
    return run


def _person(db, account_type="student"):
    name = f"cheap_{uuid.uuid4().hex}"
    user = User(username=name, email=f"{name}@example.com", display_name="Sok",
                account_type=account_type, auth_provider="email", is_guest=False)
    db.add(user)
    db.flush()
    return user, {"Authorization": f"Bearer {create_access_token({'sub': str(user.id)})}"}


def _add_chapters(db, track, sizes, *, unit=None, order=-1000, unit_status="published",
                  chapter_status="published"):
    unit_cls, chapter_cls, lesson_cls, *_ = TRACKS[track]
    n = uuid.uuid4().hex[:8]
    if unit is None:
        unit = unit_cls(name_en=n, name_kh=n, order_index=order, publish_status=unit_status)
        db.add(unit)
        db.flush()
    made = []
    for c, size in enumerate(sizes):
        chapter = chapter_cls(unit_id=unit.id, name_en=f"{n}{c}", name_kh=f"{n}{c}",
                              order_index=c, publish_status=chapter_status)
        db.add(chapter)
        db.flush()
        lessons = [lesson_cls(chapter_id=chapter.id, name_en=f"{n}{c}.{i}", name_kh=f"{n}{c}.{i}",
                              order_index=i) for i in range(size)]
        db.add_all(lessons)
        db.flush()
        made.append((chapter.id, [lesson.id for lesson in lessons]))
    return unit.id, made


def _finish(db, track, user, lesson_ids):
    model, column = TRACKS[track][3:5]
    db.add_all([model(user_id=user.id, **{column: i}, is_completed=True) for i in lesson_ids])
    db.flush()


# ------------------------------------------------------------ 8.2 lesson locks
@pytest.mark.parametrize("track", TRACKS)
@pytest.mark.parametrize("page", ["tree", "units"])
def test_curriculum_pages_need_few_queries(client, db, queries, track, page):
    user, auth = _person(db)
    unit_id, made = _add_chapters(db, track, [4, 4])
    url = f"/api/{track}/{page}"
    client.get(url)  # the shared structure is cached now

    response, before = queries(lambda: client.get(url, headers=auth))
    assert response.status_code == 200
    assert before <= 6

    # More progress must not mean more queries.
    _finish(db, track, user, [i for _, lessons in made for i in lessons])
    response, after = queries(lambda: client.get(url, headers=auth))
    assert after == before
    assert next(u for u in response.json() if u["id"] == unit_id)["completedLessonCount"] == 8


@pytest.mark.parametrize("track", TRACKS)
def test_chapter_progress_does_not_query_per_lesson(client, db, queries, track):
    _, auth = _person(db)
    _, made = _add_chapters(db, track, [1, 12])
    counts = [queries(lambda c=c: client.get(f"/api/{track}/progress/chapters/{c}", headers=auth))[1]
              for c, _ in made]
    assert counts[0] == counts[1]


@pytest.mark.parametrize("track", TRACKS)
def test_lock_rules(db, track):
    service = TRACKS[track][5]
    user, _ = _person(db)
    other, _ = _person(db)
    unit, [(c1, (a, b)), (c2, (c, d)), (empty, _)] = _add_chapters(db, track, [2, 2, 0])
    hidden_unit, [(hidden_chapter, (h,))] = _add_chapters(
        db, track, [1], order=-2000, unit_status="draft")

    def locks(who):
        s = service(db)
        return [s.is_lesson_locked(i, who) for i in (a, b, c, d)]

    # The draft unit comes first but does not take the free first place.
    assert locks(None) == locks(user.id) == [False, True, True, True]
    _finish(db, track, user, [a, b])
    assert locks(user.id) == [False, False, False, True]
    assert locks(other.id) == locks(None) == [False, True, True, True]

    s = service(db)
    assert not s.is_chapter_locked(c1, None) and s.is_chapter_locked(c2, None)
    assert not s.is_chapter_locked(c2, user.id)
    assert not s.is_chapter_locked(empty, None)
    assert not s.is_unit_locked(unit, None)
    assert s.is_lesson_locked(h, user.id) and s.is_chapter_locked(hidden_chapter, user.id)
    assert s.is_unit_locked(hidden_unit, user.id)
    assert s.is_lesson_locked(2**40, user.id)
    assert not any(s.is_lesson_locked(i, user.id, is_admin=True) for i in (a, d, h))
    assert s.is_chapter_completed(user.id, c1) and not s.is_chapter_completed(user.id, c2)
    assert not s.is_chapter_completed(user.id, empty)
    assert not s.is_unit_completed(user.id, unit)


# ------------------------------------------------------------ 8.1 dictionary
def test_a_new_search_text_costs_no_query_and_no_new_key(client, db, queries):
    _, first = queries(lambda: client.get("/api/dictionary"))
    assert first <= 6
    keys = {*get_redis_client().scan_iter("ksl:cache:*")}

    def attack():
        for i in range(20):
            url = f"/api/dictionary?search={uuid.uuid4().hex}&page={i + 1}&page_size={i + 1}"
            assert client.get(url).json()["total"] == 0
            client.get(f"/api/dictionary/{10**20 + i}")
    assert queries(attack)[1] == 0
    assert {*get_redis_client().scan_iter("ksl:cache:*")} == keys


@pytest.mark.parametrize("query,status", [
    ("search=" + "a" * 100, 200), ("search=" + "a" * 101, 422),
    ("page=1000", 200), ("page=1001", 422), ("page_size=501", 422),
])
def test_dictionary_limits(client, query, status):
    assert client.get(f"/api/dictionary?{query}").status_code == status


def test_an_admin_edit_shows_in_the_dictionary_at_once(client, db):
    _, admin = _person(db, "admin")
    name = f"zz{uuid.uuid4().hex}"

    def total(text):
        return client.get(f"/api/dictionary?search={text}").json()["total"]
    assert total(name) == 0
    made = client.post("/api/admin/dictionary/words", headers=admin,
                       json={"word_kh": name, "word_en": name.upper()})
    assert made.status_code == 201
    assert total(name) == 1
    client.put(f"/api/admin/dictionary/words/{made.json()['id']}", headers=admin,
               json={"word_kh": name, "is_active": False})
    assert total(name) == 0
    assert db.query(WordDetectionWord).filter_by(word_kh=name).one().is_active is False


def test_list_and_detail_agree(client):
    items = client.get("/api/dictionary?page_size=500").json()["items"]
    for item in items[:: max(1, len(items) // 10)]:
        assert client.get(f"/api/dictionary/{item['id']}").json() == item


# ------------------------------------------------------------ 8.3 letter images
def test_letter_images_use_the_same_queries_for_any_number(client, db, queries):
    counts = [queries(lambda n=n: client.get(LETTERS, params={"chars": [f"x{i}" for i in range(n)]}))
              for n in (2, 100)]
    assert [r.status_code for r, _ in counts] == [200, 200]
    assert len(counts[1][0].json()["items"]) == 100
    assert counts[0][1] == counts[1][1] <= 2


@pytest.mark.parametrize("chars,status", [
    (["ក"] * 101, 422), (["ក" * 10], 200), (["ក" * 11], 422), (["a\x00"], 422), ([], 422),
])
def test_letter_image_limits(client, chars, status):
    assert client.get(LETTERS, params={"chars": chars}).status_code == status
