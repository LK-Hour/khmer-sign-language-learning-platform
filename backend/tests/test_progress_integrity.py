"""Phase 7: word lesson locks."""

import uuid

import pytest

from src.core.rate_limit import RateLimiter
from src.models.user import User
from src.models.word_detection import (
    WordDetectionChapter,
    WordDetectionLesson,
    WordDetectionUnit,
    WordDetectionUserLessonProgress as WordLesson,
)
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
def words(db):
    return _track(db, WordDetectionUnit, WordDetectionChapter, WordDetectionLesson, 3)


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
