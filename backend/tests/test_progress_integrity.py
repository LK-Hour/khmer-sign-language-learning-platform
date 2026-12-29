"""Phase 7: scores, guest progress import, and word lesson locks."""

import uuid
from datetime import datetime, timedelta

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import IntegrityError

from src.api.rate_limits import progress_import_limiter
from src.core.rate_limit import RateLimiter
from src.models.finger_spelling import (
    GUEST_IMPORT,
    FingerChapter,
    FingerLesson,
    FingerUnit,
    FingerUserExerciseProgress as Exercise,
    FingerUserLessonProgress as Lesson,
    FingerUserPracticeProgress as Practice,
)
from src.models.user import User
from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionLesson,
    WordDetectionUnit,
    WordDetectionUserLessonProgress as WordLesson,
)
from src.services.admin.analytics_service import AnalyticsService
from src.services.word_detection import WordDetectionLockingService
from src.utils.jwt_utils import create_access_token

IMPORT = "/api/auth/import-guest-progress"


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    monkeypatch.setattr(RateLimiter, "hit", lambda *_: None)
    WordDetectionLockingService.clear_cache()


@pytest.fixture
def user(db):
    name = f"progress_{uuid.uuid4().hex}"
    row = User(username=name, email=f"{name}@example.com", display_name="Sok",
               account_type="student", auth_provider="email", is_guest=False)
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def auth(user):
    return {"Authorization": f"Bearer {create_access_token({'sub': str(user.id)})}"}


def _track(db, unit_cls, chapter_cls, lesson_cls, count, order=-1000):
    """A unit in front of everything else, so its first lesson is the unlocked one."""
    n = uuid.uuid4().hex[:8]
    live = {"publish_status": "published", "is_active": True}
    unit = unit_cls(name_en=n, name_kh=n, order_index=order, **live)
    db.add(unit)
    db.flush()
    chapter = chapter_cls(unit_id=unit.id, name_en=n, name_kh=n, order_index=1, **live)
    db.add(chapter)
    db.flush()
    lessons = [lesson_cls(chapter_id=chapter.id, name_en=f"{n}{i}", name_kh=f"{n}{i}",
                          order_index=i, **live) for i in range(count)]
    db.add_all(lessons)
    db.commit()
    return unit, chapter, lessons


@pytest.fixture
def finger(db):
    return _track(db, FingerUnit, FingerChapter, FingerLesson, 3)


@pytest.fixture
def words(db):
    return _track(db, WordDetectionUnit, WordDetectionChapter, WordDetectionLesson, 3)


# ------------------------------------------------------------ 7.1 accuracy
@pytest.mark.parametrize("value", ["NaN", "Infinity", "-Infinity", "1e200", "100.1", "-1"])
@pytest.mark.parametrize("path,field", [
    ("/api/finger_spelling/practice/lessons/{lesson}/attempt", "accuracy"),
    ("/api/word_detection/progress/lessons/{word}/practice", "accuracy"),
    ("/api/finger_spelling/chapters/{chapter}/practice/result", "avgScore"),
    ("/api/word_detection/chapters/{wordchapter}/practice/result", "avgScore"),
])
def test_impossible_scores_are_refused(client, db, auth, finger, words, path, field, value):
    url = path.format(lesson=finger[2][0].id, word=words[2][0].id,
                      chapter=finger[1].id, wordchapter=words[1].id)

    def send(number):
        body = f'{{"{field}": {number}, "isComplete": true, "label_matched": true}}'
        return client.post(url, content=body,
                           headers={**auth, "Content-Type": "application/json"}).status_code
    assert send(value) == 422
    assert send(100) == 200


@pytest.mark.parametrize("bad", [float("nan"), float("inf"), 1.5, -0.1])
def test_the_database_refuses_impossible_confidence(db, user, finger, words, bad):
    for row in (Lesson(user_id=user.id, finger_lesson_id=finger[2][0].id, predicted_confidence=bad),
                WordLesson(user_id=user.id, word_detection_lesson_id=words[2][0].id,
                           predicted_confidence=bad)):
        with pytest.raises(IntegrityError), db.begin_nested():
            db.add(row)
            db.flush()


# -------------------------------------------------------------- 7.2 import
def _payload(finger, **lesson):
    unit, chapter, lessons = finger
    return {
        "lessons": [{"lesson_id": lessons[0].id, "is_completed": True, "attempt_count": 2,
                     "completed_at": "2026-06-01T10:00:00Z", **lesson}],
        "practice_summaries": [{"lesson_id": lessons[0].id, "attempt_count": 1}],
        "last_accessed_lesson_id": lessons[1].id,
        "chapter_practices": [{"chapter_id": chapter.id, "avg_score": 80}],
        "unit_exercises": [{"unit_id": unit.id, "score": 7, "max_score": 10,
                            "question_ids": list(range(10))}],
    }


def _state(db, user):
    db.expire_all()
    return {
        "lessons": {(r.finger_lesson_id, r.is_completed, r.attempts, r.source, r.completed_at,
                     r.last_practiced_at) for r in db.query(Lesson).filter_by(user_id=user.id)},
        "practices": {(r.is_complete, r.attempts, r.avg_score, r.completed_at)
                      for r in db.query(Practice).filter_by(user_id=user.id)},
        "exercises": sorted((r.score, r.max_score, r.source, r.completed_at)
                            for r in db.query(Exercise).filter_by(user_id=user.id)),
    }


def test_repeating_an_import_changes_nothing(client, db, user, auth, finger):
    first = client.post(IMPORT, json=_payload(finger), headers=auth)
    assert first.status_code == 200, first.text
    state = _state(db, user)
    assert len(state["lessons"]) == 2 and len(state["practices"]) == len(state["exercises"]) == 1
    row = db.query(Lesson).filter_by(user_id=user.id, finger_lesson_id=finger[2][0].id).one()
    assert (row.is_completed, row.attempts, row.source) == (True, 3, GUEST_IMPORT)
    assert client.post(IMPORT, json=_payload(finger), headers=auth).json() == first.json()
    assert _state(db, user) == state


def test_odd_values_are_moved_into_range(client, db, user, auth, finger):
    unit, chapter, lessons = finger
    before = datetime.now()
    response = client.post(IMPORT, headers=auth, json={
        "lessons": [
            {"lesson_id": lessons[0].id, "is_completed": True, "attempt_count": 10**30,
             "completed_at": "2099-01-01T00:00:00Z"},
            {"lesson_id": lessons[1].id, "is_completed": True, "attempt_count": -5,
             "completed_at": "0001-01-01T00:00:00+14:00"},
        ],
        "chapter_practices": [{"chapter_id": chapter.id, "avg_score": 1e9}],
        "unit_exercises": [{"unit_id": unit.id, "score": 10**9, "max_score": 10**9}],
    })
    assert response.status_code == 200, response.text
    rows = {r.finger_lesson_id: r for r in db.query(Lesson).filter_by(user_id=user.id)}
    late, early = rows[lessons[0].id], rows[lessons[1].id]
    assert late.attempts == 1000 and before <= late.completed_at <= datetime.now()
    assert early.attempts == 0 and early.completed_at.year == 2020
    assert db.query(Practice).filter_by(user_id=user.id).one().avg_score == 100
    exercise = db.query(Exercise).filter_by(user_id=user.id).one()
    assert (exercise.score, exercise.max_score) == (25, 25)


@pytest.mark.parametrize("body", [
    {"lessons": [{"lesson_id": 1}] * 501},
    {"practice_summaries": [{"lesson_id": 1}] * 501},
    {"chapter_practices": [{"chapter_id": 1}] * 201},
    {"unit_exercises": [{"unit_id": 1, "score": 1, "max_score": 1}] * 51},
    {"lessons": [{"lesson_id": 2**63}]},
])
def test_long_lists_are_refused(client, auth, body):
    assert client.post(IMPORT, json=body, headers=auth).status_code == 422


def test_copies_make_one_row_and_no_extra_queries(client, db, user, auth, finger):
    unit, chapter, lessons = finger
    queries = []

    def count(*_):
        queries.append(1)

    def send(n):
        queries.clear()
        response = client.post(IMPORT, headers=auth, json={
            "lessons": [{"lesson_id": lessons[0].id, "attempt_count": 1}] * n,
            "chapter_practices": [{"chapter_id": chapter.id, "avg_score": 50}] * n,
            "unit_exercises": [{"unit_id": unit.id, "score": 1, "max_score": 2}] * n,
        })
        assert response.status_code == 200
        return len(queries)
    bind = db.get_bind()
    event.listen(bind, "before_cursor_execute", count)
    try:
        send(1)
        one, many = send(1), send(50)
    finally:
        event.remove(bind, "before_cursor_execute", count)
    assert one == many
    state = _state(db, user)
    assert [len(state[k]) for k in ("lessons", "practices", "exercises")] == [1, 1, 1]


def test_an_import_never_changes_real_progress(client, db, user, auth, finger):
    unit, chapter, lessons = finger
    assert client.post(f"/api/finger_spelling/practice/lessons/{lessons[0].id}/attempt",
                       json={"accuracy": 60, "label_matched": True}, headers=auth).status_code == 200
    assert client.post(f"/api/finger_spelling/chapters/{chapter.id}/practice/result",
                       json={"avgScore": 40, "isComplete": True}, headers=auth).status_code == 200
    db.add(Exercise(user_id=user.id, unit_id=unit.id, score=5, max_score=10))
    db.commit()
    before = _state(db, user)
    body = _payload(finger, attempt_count=900)
    assert client.post(IMPORT, json=body, headers=auth).status_code == 200
    after = _state(db, user)
    assert before["lessons"] <= after["lessons"]
    assert before["practices"] == after["practices"]
    assert set(before["exercises"]) <= set(after["exercises"])


def test_an_imported_lesson_unlocks_the_next_and_counts_once_practised(
    client, db, user, auth, finger
):
    first, second, _ = finger[2]
    url = "/api/finger_spelling/practice/lessons/{}/attempt"
    assert client.post(url.format(second.id), json={}, headers=auth).status_code == 403
    client.post(IMPORT, json=_payload(finger), headers=auth)
    # The lock answer from before the import must not be remembered.
    progress = client.get(f"/api/finger_spelling/progress/lessons/{second.id}", headers=auth).json()
    assert progress["isLocked"] is False
    assert client.post(url.format(first.id), json={"accuracy": 90}, headers=auth).status_code == 200
    db.expire_all()
    row = db.query(Lesson).filter_by(user_id=user.id, finger_lesson_id=first.id).one()
    assert (row.source, row.attempts, row.is_completed) == (None, 1, True)
    assert datetime.now() - row.completed_at < timedelta(minutes=1)


def test_imported_progress_stays_out_of_the_statistics(client, db, user, auth, admin_headers, finger):
    def numbers():
        get = lambda path: client.get(f"/api/admin/analytics{path}", headers=admin_headers).json()
        dashboard, overview = get(""), get("/overview")
        return [dashboard[k] for k in ("completed_lessons", "quiz_attempts", "avg_quiz_score",
                                       "ai_recognition_accuracy", "track_progress",
                                       "most_practiced", "learning_progress_donut")] + [
            overview["total_lessons_completed"], get("/track-completion"),
            get("/leaderboard?limit=50"), get("/lesson-difficulty")]
    # The first call also makes the admin's login visible; compare from there.
    before = numbers()
    assert client.post(IMPORT, json=_payload(finger, attempt_count=1000),
                       headers=auth).status_code == 200
    assert numbers() == before
    client.post(f"/api/finger_spelling/practice/lessons/{finger[2][0].id}/attempt",
                json={"accuracy": 90, "label_matched": True}, headers=auth)
    board = client.get("/api/admin/analytics/leaderboard?limit=50", headers=admin_headers).json()
    assert [e["total_completed"] for e in board if e["user_id"] == str(user.id)] == [1]


def test_statistics_ignore_impossible_confidence(db, user, words):
    db.execute(text(
        "ALTER TABLE word_detection_user_lesson_progress "
        "DROP CONSTRAINT ck_word_detection_user_lesson_progress_confidence"))
    for lesson, value in zip(words[2], (0.8, float("nan"), 1e9)):
        db.add(WordLesson(user_id=user.id, word_detection_lesson_id=lesson.id,
                          predicted_confidence=value))
    db.flush()
    service = AnalyticsService(db)
    assert 0 <= service._ai_recognition_accuracy().value <= 100
    assert all(0 <= e.value <= 100 for e in service._most_difficult())


# --------------------------------------------------------------- 7.3 locks
def _practice(client, auth, lesson, **body):
    return client.post(f"/api/word_detection/progress/lessons/{lesson.id}/practice",
                       json=body, headers=auth).status_code


def test_locked_word_lessons_cannot_be_completed(client, db, user, auth, words):
    first, second, third = words[2]
    assert _practice(client, auth, second) == 403
    assert _practice(client, auth, third) == 403
    assert db.query(WordLesson).filter_by(user_id=user.id).count() == 0
    # Next, then a skip after the last retry, then the lesson after it.
    assert _practice(client, auth, first, accuracy=95, label_matched=True) == 200
    assert _practice(client, auth, second, accuracy=0, label_matched=False) == 200
    assert _practice(client, auth, third, accuracy=90, label_matched=True) == 200
    assert _practice(client, auth, first, accuracy=99, label_matched=True) == 200


def test_a_finished_word_lesson_can_be_repeated_after_a_new_one_is_added(client, db, auth, words):
    first, second, _ = words[2]
    _practice(client, auth, first)
    _practice(client, auth, second)
    n = uuid.uuid4().hex
    db.add(WordDetectionLesson(chapter_id=words[1].id, name_en=n, name_kh=n, order_index=-1,
                               publish_status="published", is_active=True))
    db.commit()
    assert _practice(client, auth, second) == 200


def test_admins_are_not_locked(client, admin_headers, words):
    assert _practice(client, admin_headers, words[2][2]) == 200


@pytest.mark.parametrize("level", [0, 1])
@pytest.mark.parametrize("change", [{"publish_status": "draft"}, {"is_active": False}])
def test_lessons_of_hidden_chapters_and_units_are_missing(client, db, auth, words, level, change):
    for name, value in change.items():
        setattr(words[level], name, value)
    db.commit()
    lesson = words[2][0]
    assert _practice(client, auth, lesson) == 404
    assert client.get(f"/api/word_detection/progress/lessons/{lesson.id}",
                      headers=auth).status_code == 404


def test_the_import_limit_is_still_there():
    assert progress_import_limiter.max_requests == 5
