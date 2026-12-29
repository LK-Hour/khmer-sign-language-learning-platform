"""Phase 7: scores and word lesson locks."""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from src.core.rate_limit import RateLimiter
from src.models.finger_spelling import (
    FingerChapter,
    FingerLesson,
    FingerUnit,
    FingerUserLessonProgress as Lesson,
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
