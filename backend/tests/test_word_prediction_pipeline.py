"""Lesson-learning context regression test without a database connection."""
from types import SimpleNamespace


def test_learning_context_uses_one_session_and_selects_next_live_sibling(monkeypatch):
    from unittest.mock import Mock
    from src.api.routes.word_detection import word_detection_curriculum as curriculum
    from src.schemas.word_detection import WdLessonDetailResponse, WdChapterResponse, WdUnitResponse

    lesson = WdLessonDetailResponse(id=2, chapterId=4, word="hello", videoUrl="", orderIndex=2, isLocked=False, progressStatus="COMPLETED")
    chapter = WdChapterResponse(id=4, unitId=6, title="Chapter", titleKh="", orderIndex=1, level=0, lessonCount=3, completedLessonCount=2)
    unit = WdUnitResponse(id=6, title="Unit", titleKh="", orderIndex=1, chapterCount=1, completedLessonCount=2, totalLessonCount=3)
    lesson_reader, chapter_reader, unit_reader = Mock(return_value=lesson), Mock(return_value=chapter), Mock(return_value=unit)
    monkeypatch.setattr(curriculum, "get_lesson", lesson_reader)
    monkeypatch.setattr(curriculum, "get_chapter", chapter_reader)
    monkeypatch.setattr(curriculum, "get_unit", unit_reader)
    monkeypatch.setattr(curriculum, "WordDetectionCurriculumService", lambda db: SimpleNamespace(list_lessons_for_chapter=lambda chapter_id: [SimpleNamespace(id=3, order_index=3), SimpleNamespace(id=2, order_index=2), SimpleNamespace(id=1, order_index=1)]))
    db, user = object(), object()
    result = curriculum.get_lesson_learning(2, db, user)
    assert result.nextLessonId == 3 and result.lesson.progressStatus == "COMPLETED"
    lesson_reader.assert_called_once_with(2, db, user)
    chapter_reader.assert_called_once_with(4, db, user)
    unit_reader.assert_called_once_with(6, db, user)
    assert curriculum.get_lesson_learning(3, db, user).nextLessonId is None
