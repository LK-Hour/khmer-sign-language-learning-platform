#!/usr/bin/env python3
"""
Seed the Khmer Sign Language word detection curriculum.

Run from the backend directory:
    python seed_data/seed_word_detection.py             # sync curriculum + videos
    python seed_data/seed_word_detection.py --dry-run   # summary only, no DB writes

Structure: Unit (domain) -> Chapter (theme) -> Lesson (word), two units:
  1. Education  -- 63 words, recognised by the education model
  2. Healthcare -- 50 words, recognised by the healthcare model
word_kh is the model label with its spelling corrected (src/ml/sign_word/spelling.py);
the predictor reports the same corrected labels, so lesson targets still match.

Videos come from dataset/word_detection_education/ and dataset/word_detection_healthcare/
(flat folders, one clip per word, the word at the start of the file name). Browsers
play only H.264, so other clips are transcoded once into dataset/.web_videos/.

The sync is not a wipe. Words keep their ids (matched on word_kh), and lessons for
words that stay keep theirs, so lesson progress and contributions survive. Word
exercises, chapter practices and their progress are deleted: they point at old
videos and chapters (regenerate them with generate_word_detection_exercise_dataset.py).
Words no longer in the curriculum are removed; the sync aborts if a contribution
still points at one.
"""

from __future__ import annotations

import re
import argparse
import shutil
import subprocess
import sys
from collections.abc import Iterable
from pathlib import Path


def _configure_stdio_utf8() -> None:
    for stream in (sys.stdout, sys.stderr):
        reconf = getattr(stream, "reconfigure", None)
        if callable(reconf):
            try:
                reconf(encoding="utf-8", errors="replace")
            except (OSError, ValueError, AttributeError):
                pass


_backend_dir = Path(__file__).resolve().parents[1]
_project_root = _backend_dir.parent
sys.path.insert(0, str(_backend_dir))

from dotenv import load_dotenv

load_dotenv(_backend_dir / ".env")

from sqlalchemy import text  # noqa: E402
from sqlalchemy.dialects.postgresql import insert as pg_insert  # noqa: E402

from src.db.session import Base, SessionLocal  # noqa: E402
from src.ml.sign_word.spelling import LABEL_SPELLING_FIXES, correct_spelling  # noqa: E402

import src.models  # noqa: F401, E402
import importlib, pkgutil  # noqa: E401, E402

for _mod in pkgutil.iter_modules(src.models.__path__, src.models.__name__ + "."):
    importlib.import_module(_mod.name)

from seed_data.seed_fingert_spelling import delete_unreferenced_medias  # noqa: E402


def _clean(text: str) -> str:
    """Drop zero-width characters some file names carry (e.g. U+200B)."""
    return re.sub("[\u200b-\u200d\ufeff]", "", text)


def label_for(file_name: str, known_labels: Iterable[str]) -> str:
    """The word a clip shows: the text before the first ``_`` when that is a known
    word (``ក_ក_041`` -> ``ក``, not a longer word); else the longest known word the
    name starts with (``តុ-11``); else the text before the first ``_`` or ``-``."""
    stem = _clean(Path(file_name).stem)
    known = set(known_labels)
    head = stem.split("_", 1)[0]
    if head in known:
        return head
    for label in sorted(known, key=len, reverse=True):
        if stem.startswith(label):
            return label
    return re.split(r"[_\-]", stem, maxsplit=1)[0]


# ── Curriculum definition ──────────────────────────────────────────────────
# Each chapter: (name_en, name_kh, [(word_kh, word_en), ...]); chapters are numbered in order.
CURRICULUM = [
    {
        "id": 1,
        "name_en": "Education",
        "name_kh": "អប់រំ",
        "description_en": "Words for school, classroom and learning",
        "description_kh": "ពាក្យសម្រាប់សាលារៀន ថ្នាក់រៀន និងការសិក្សា",
        "dataset": "word_detection_education",
        "chapters": [
            ("Greetings and people", "ការស្វាគមន៍ និងមនុស្ស", [
                ("ជម្រាបសួរ", "Hello"),
                ("ជម្រាបលា", "Goodbye"),
                ("អរគុណ", "Thank you"),
                ("ឈ្មោះ", "Name"),
                ("មិត្តភក្តិ", "Friend"),
                ("សិស្ស", "Student"),
            ]),
            ("School staff", "បុគ្គលិកសាលា", [
                ("គ្រូបង្រៀន", "Teacher"),
                ("លោកគ្រូ", "Male teacher"),
                ("អ្នកគ្រូ", "Female teacher"),
                ("លោកនាយក", "Director (male)"),
                ("នាយិកា", "Director (female)"),
                ("នាយករង", "Deputy director"),
                ("អ្នកវិទ្យាសាស្ត្រ", "Scientist"),
            ]),
            ("Places and time", "ទីកន្លែង និងពេលវេលា", [
                ("សាលារៀន", "School"),
                ("បន្ទប់រៀន", "Classroom"),
                ("បន្ទប់ទឹក", "Bathroom"),
                ("ថ្ងៃ", "Day"),
                ("ម៉ោង", "Hour"),
                ("នាឡិកា", "Clock"),
            ]),
            ("In the classroom", "ក្នុងថ្នាក់រៀន", [
                ("តុ", "Desk"),
                ("កៅអី", "Chair"),
                ("ក្ដារខៀន", "Blackboard"),
                ("ដីស", "Chalk"),
                ("ប្រដាប់លុបក្ដារខៀន", "Board eraser"),
                ("កុំព្យូទ័រ", "Computer"),
            ]),
            ("School supplies", "សម្ភារៈសិក្សា", [
                ("សៀវភៅ", "Book"),
                ("ក្រដាស", "Paper"),
                ("កាតាប", "Schoolbag"),
                ("កាតាបស្ពាយក្រោយ", "Backpack"),
                ("បន្ទាត់", "Ruler"),
                ("ខ្មៅដៃ", "Pencil"),
                ("ជ័រលុប", "Eraser"),
                ("ទឹកលុប", "Correction fluid"),
            ]),
            ("Pens and markers", "ប៊ិក និងហ្វឺត", [
                ("ប៊ិក", "Pen"),
                ("ប៊ិកក្រហម", "Red pen"),
                ("ប៊ិកខៀវ", "Blue pen"),
                ("ហ្វឺតក្រហម", "Red marker"),
                ("ហ្វឺតខៀវ", "Blue marker"),
                ("ហ្វឺតខ្មៅ", "Black marker"),
            ]),
            ("Learning", "ការរៀន", [
                ("រៀន", "Learn"),
                ("បង្រៀន", "Teach"),
                ("អាន", "Read"),
                ("សរសេរ", "Write"),
                ("ពន្យល់", "Explain"),
            ]),
            ("Class work", "កិច្ចការក្នុងថ្នាក់", [
                ("ពិភាក្សា", "Discuss"),
                ("បង្ហាញ", "Show"),
                ("គណនា", "Calculate"),
                ("គុណ", "Multiply"),
                ("ការងារ", "Work"),
                ("កិច្ចការផ្ទះ", "Homework"),
            ]),
            ("Thinking", "ការគិត", [
                ("គិត", "Think"),
                ("ចាំ", "Remember"),
                ("ភ្លេច", "Forget"),
                ("យល់", "Understand"),
                ("មិនយល់", "Don't understand"),
                ("ចំណេះដឹង", "Knowledge"),
                ("ឆ្លាត", "Smart"),
                ("រហ័ស", "Fast"),
            ]),
            ("Right and wrong", "ត្រូវ និងខុស", [
                ("ត្រូវ", "Correct"),
                ("ខុស", "Wrong"),
                ("ឆ្វេង", "Left"),
                ("ស្ដាំ", "Right"),
                ("ភាសា", "Language"),
            ]),
        ],
    },
    {
        "id": 2,
        "name_en": "Healthcare",
        "name_kh": "សុខាភិបាល",
        "description_en": "Words for the body, illness and treatment",
        "description_kh": "ពាក្យសម្រាប់រាងកាយ ជំងឺ និងការព្យាបាល",
        "dataset": "word_detection_healthcare",
        "chapters": [
            ("Head and face", "ក្បាល និងមុខ", [
                ("ក្បាល", "Head"),
                ("ខួរក្បាល", "Brain"),
                ("ភ្នែក", "Eye"),
                ("គ្រាប់ភ្នែក", "Eyeball"),
                ("ច្រមុះ", "Nose"),
                ("ក", "Neck"),
            ]),
            ("The body", "រាងកាយ", [
                ("ស្មា", "Shoulder"),
                ("ទ្រូង", "Chest"),
                ("ពោះ", "Belly"),
                ("ឆ្អឹងជំនី", "Rib"),
                ("ខួរឆ្អឹងខ្នង", "Spinal cord"),
                ("កែងដៃ", "Elbow"),
                ("កដៃ", "Wrist"),
                ("ឆ្អឹងដៃ", "Arm bone"),
            ]),
            ("Health workers", "បុគ្គលិកសុខាភិបាល", [
                ("សុខភាព", "Health"),
                ("គ្រូពេទ្យ", "Doctor"),
                ("វេជ្ជបណ្ឌិត", "Physician"),
                ("គិលានុបដ្ឋាក", "Nurse"),
                ("ពេទ្យធ្មេញ", "Dentist"),
                ("មន្ទីរពេទ្យ", "Hospital"),
            ]),
            ("Feeling sick", "ការឈឺ", [
                ("ឈឺ", "Sick"),
                ("ជំងឺ", "Disease"),
                ("ឈឺក្បាល", "Headache"),
                ("ឈឺភ្នែក", "Eye pain"),
                ("ឈឺធ្មេញ", "Toothache"),
                ("ចុកពោះ", "Stomachache"),
                ("ក្ដៅខ្លួន", "Fever"),
                ("ក្អក", "Cough"),
            ]),
            ("Illnesses", "ជំងឺ", [
                ("ផ្ដាសាយ", "Cold"),
                ("គ្រុនផ្ដាសាយ", "Flu"),
                ("គ្រុនក្ដៅ", "High fever"),
                ("គ្រុនចាញ់", "Malaria"),
                ("គ្រុនឈាម", "Dengue fever"),
                ("ជំងឺអេដស៍", "AIDS"),
                ("ឆ្កួត", "Mental illness"),
                ("ថ្នាំញៀន", "Drugs"),
            ]),
            ("Treatment", "ការព្យាបាល", [
                ("ថ្នាំ", "Medicine"),
                ("ចាក់ថ្នាំ", "Injection"),
                ("ដកធ្មេញ", "Tooth extraction"),
                ("របួស", "Wound"),
                ("បង់រុំរបួស", "Bandage"),
                ("ជាសះស្បើយ", "Recover"),
            ]),
            ("Everyday health", "សុខភាពប្រចាំថ្ងៃ", [
                ("អនាម័យ", "Hygiene"),
                ("ថ្នាំដុសធ្មេញ", "Toothpaste"),
                ("បែកញើស", "Sweat"),
                ("អាហារ", "Food"),
                ("ពុល", "Poisoning"),
            ]),
            ("Mother and baby", "ម្ដាយ និងទារក", [
                ("ផ្ទៃពោះ", "Pregnancy"),
                ("សម្រាលកូន", "Give birth"),
                ("ទារក", "Baby"),
            ]),
        ],
    },
]

DATASET_ROOT = _project_root / "dataset"
WEB_VIDEO_DIR = DATASET_ROOT / ".web_videos"
VIDEO_SUFFIXES = {".mp4", ".mov", ".webm", ".avi", ".mkv"}

# Earlier word media. Their rows are deleted once nothing points at them.
LEGACY_WORD_MEDIA_PREFIXES = ("data_set/word_detection/", "data_set/word_detection_practice/")


# ── Media discovery ──────────────────────────────────────────────────────────

def _curriculum_words() -> list[tuple[int, str, str]]:
    """(unit_id, word_kh, word_en) in curriculum order."""
    return [(u["id"], kh, en) for u in CURRICULUM for _, _, words in u["chapters"] for kh, en in words]


def _discover_word_media() -> dict[str, list[Path]]:
    """word_kh -> source clips, read from each unit's dataset folder."""
    media: dict[str, list[Path]] = {}
    for unit in CURRICULUM:
        folder = DATASET_ROOT / unit["dataset"]
        if not folder.is_dir():
            print(f"⚠️  Data directory not found: {folder}")
            continue
        # File names keep the model's original spelling.
        known = [kh for _, _, words in unit["chapters"] for kh, _ in words] + list(LABEL_SPELLING_FIXES)
        for path in sorted(p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in VIDEO_SUFFIXES):
            media.setdefault(correct_spelling(label_for(path.name, known)), []).append(path)
    return media


def _is_browser_playable(path: Path) -> bool:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=codec_name,pix_fmt", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout.strip()
    return out.split(",")[:2] == ["h264", "yuv420p"]


def _web_video(source: Path) -> Path:
    """The source clip if browsers can play it, else a cached H.264 copy (≤720p, no audio)."""
    if _is_browser_playable(source):
        return source
    target = WEB_VIDEO_DIR / source.parent.name / (source.stem + ".mp4")
    if target.is_file() and target.stat().st_mtime >= source.stat().st_mtime:
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    partial = target.with_name(target.stem + ".partial.mp4")
    subprocess.run(
        ["ffmpeg", "-y", "-v", "error", "-i", str(source),
         "-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
         "-pix_fmt", "yuv420p", "-an", "-movflags", "+faststart", str(partial)],
        check=True,
    )
    partial.replace(target)
    return target


def _file_url(path: Path) -> str:
    return path.relative_to(_project_root).as_posix()


# ── Seed builder ─────────────────────────────────────────────────────────────

def _build_seed_data() -> dict[str, list[dict]]:
    """Units and chapters with explicit ids; lessons in order with their chapter and word."""
    units, chapters, lessons = [], [], []
    chapter_id = 1
    for order, unit in enumerate(CURRICULUM, start=1):
        units.append({
            "id": unit["id"], "name_en": unit["name_en"], "name_kh": unit["name_kh"],
            "description_en": unit["description_en"], "description_kh": unit["description_kh"],
            "order_index": order, "is_active": True,
        })
        for ch_order, (name_en, name_kh, words) in enumerate(unit["chapters"], start=1):
            chapters.append({
                "id": chapter_id, "unit_id": unit["id"],
                "name_en": f"Level {ch_order}", "name_kh": f"កម្រិត{ch_order}",
                "description_en": name_en, "description_kh": name_kh,
                "order_index": ch_order, "level": ch_order, "is_active": True,
            })
            for lesson_order, (word_kh, word_en) in enumerate(words, start=1):
                lessons.append({
                    "chapter_id": chapter_id, "order_index": lesson_order,
                    "word_kh": word_kh, "word_en": word_en,
                })
            chapter_id += 1
    return {"units": units, "chapters": chapters, "lessons": lessons}


def _validate(media: dict[str, list[Path]]) -> None:
    words = [kh for _, kh, _ in _curriculum_words()]
    duplicates = sorted({w for w in words if words.count(w) > 1})
    missing = sorted(set(words) - set(media))
    orphan = sorted(set(media) - set(words))
    if duplicates:
        print(f"❌ Words listed twice: {duplicates}")
    if missing:
        print("❌ Curriculum words with no video:")
        for w in missing:
            print(f"     {w!r}")
    if orphan:
        print("❌ Videos for words not in the curriculum:")
        for w in orphan:
            print(f"     {w!r}  ({', '.join(p.name for p in media[w])})")
    if duplicates or missing or orphan:
        raise SystemExit("Aborting: curriculum and dataset videos are out of sync.")


def _print_summary(data: dict[str, list[dict]], media: dict[str, list[Path]]) -> None:
    print("\nWord Detection Curriculum Summary:")
    print(f"  units: {len(data['units'])}, chapters: {len(data['chapters'])}, lessons/words: {len(data['lessons'])}")
    print(f"  videos: {sum(len(v) for v in media.values())} for {len(media)} words")
    by_chapter: dict[int, list[str]] = {}
    for lesson in data["lessons"]:
        by_chapter.setdefault(lesson["chapter_id"], []).append(lesson["word_kh"])
    unit_names = {u["id"]: u["name_en"] for u in data["units"]}
    current = None
    for ch in data["chapters"]:
        if ch["unit_id"] != current:
            current = ch["unit_id"]
            print(f"\n  Unit {current}: {unit_names[current]}")
        words = by_chapter.get(ch["id"], [])
        print(f"    {ch['name_en']:<9} {ch['description_en']:<22} {len(words)} lessons - {', '.join(words)}")


# ── Database sync ────────────────────────────────────────────────────────────

def _upsert(db, table, rows: list[dict]) -> None:
    if not rows:
        return
    stmt = pg_insert(table).values(rows)
    pk_cols = [col.name for col in table.primary_key.columns]
    update_cols = {col.name: getattr(stmt.excluded, col.name) for col in table.columns if col.name not in pk_cols}
    db.execute(stmt.on_conflict_do_update(index_elements=pk_cols, set_=update_cols))


def _ids(db, sql: str, **params) -> list[int]:
    return list(db.execute(text(sql), params).scalars())


def _sync(db, data: dict[str, list[dict]], videos: dict[str, list[Path]]) -> dict[str, int]:
    tables = Base.metadata.tables
    stats: dict[str, int] = {}
    wanted = {lesson["word_kh"] for lesson in data["lessons"]}

    # 1. Content tied to old videos and chapters.
    old_media = _ids(db, "SELECT media_id FROM word_detection_exercises WHERE media_id IS NOT NULL "
                         "UNION SELECT media_id FROM word_detection_exercise_options WHERE media_id IS NOT NULL "
                         "UNION SELECT media_id FROM word_detection_practice_medias "
                         "UNION SELECT media_id FROM word_detection_word_medias")
    for table in ("word_detection_exercise_progress", "word_detection_exercise_options",
                  "word_detection_exercises", "word_detection_user_practice_progress",
                  "word_detection_practice_medias", "word_detection_practices",
                  "word_detection_word_medias"):
        stats[table] = db.execute(text(f"DELETE FROM {table}")).rowcount

    # 2. Words that leave the curriculum must not carry contributions.
    blocked = db.execute(text(
        "SELECT w.word_kh, count(*) FROM word_detection_contributions c "
        "JOIN word_detection_words w ON w.id = c.word_id WHERE NOT (w.word_kh = ANY(:keep)) GROUP BY 1"
    ), {"keep": sorted(wanted)}).all()
    if blocked:
        raise SystemExit(f"Aborting: contributions point at words being removed: {blocked}")

    # 3. Move existing rows out of the way of the unique (parent, order_index) indexes.
    db.execute(text("UPDATE word_detection_lessons SET order_index = -id"))
    db.execute(text("UPDATE word_detection_chapters SET order_index = -id"))
    db.execute(text("UPDATE word_detection_units SET order_index = -id, name_kh = name_kh || ' #' || id"))

    # 4. Rename words stored with a model misspelling, so they keep their id, lesson and progress.
    stats["words_respelled"] = 0
    for old, new in LABEL_SPELLING_FIXES.items():
        stats["words_respelled"] += db.execute(text(
            "UPDATE word_detection_words SET word_kh = :new WHERE word_kh = :old "
            "AND NOT EXISTS (SELECT 1 FROM word_detection_words WHERE word_kh = :new)"
        ), {"old": old, "new": new}).rowcount

    # 5. Units and chapters (explicit ids), words (matched on word_kh).
    _upsert(db, tables["word_detection_units"], data["units"])
    _upsert(db, tables["word_detection_chapters"], data["chapters"])
    words = tables["word_detection_words"]
    for lesson in data["lessons"]:
        stmt = pg_insert(words).values(word_kh=lesson["word_kh"], word_en=lesson["word_en"], is_active=True)
        db.execute(stmt.on_conflict_do_update(
            constraint="uq_word_detection_words_word_kh",
            set_={"word_en": stmt.excluded.word_en, "is_active": True},
        ))
    word_ids = dict(db.execute(text("SELECT word_kh, id FROM word_detection_words")).all())

    # 6. Lessons: reuse the lesson already teaching a word, else create one.
    lesson_by_word = dict(db.execute(text(
        "SELECT DISTINCT ON (w.word_kh) w.word_kh, lw.lesson_id FROM word_detection_lesson_words lw "
        "JOIN word_detection_words w ON w.id = lw.word_id ORDER BY w.word_kh, lw.lesson_id"
    )).all())
    kept_lessons: list[int] = []
    stats["lessons_reused"] = stats["lessons_created"] = 0
    for lesson in data["lessons"]:
        values = {"chapter_id": lesson["chapter_id"], "order_index": lesson["order_index"],
                  "name_en": lesson["word_en"], "name_kh": lesson["word_kh"]}
        lesson_id = lesson_by_word.get(lesson["word_kh"])
        if lesson_id is not None:
            db.execute(text(
                "UPDATE word_detection_lessons SET chapter_id = :chapter_id, order_index = :order_index, "
                "name_en = :name_en, name_kh = :name_kh, is_active = true WHERE id = :id"
            ), {**values, "id": lesson_id})
            stats["lessons_reused"] += 1
        else:
            lesson_id = db.execute(text(
                "INSERT INTO word_detection_lessons (chapter_id, order_index, name_en, name_kh, is_active) "
                "VALUES (:chapter_id, :order_index, :name_en, :name_kh, true) RETURNING id"
            ), values).scalar_one()
            stats["lessons_created"] += 1
        kept_lessons.append(lesson_id)
        word_id = word_ids[lesson["word_kh"]]
        db.execute(text("DELETE FROM word_detection_lesson_words WHERE lesson_id = :l AND word_id <> :w"),
                   {"l": lesson_id, "w": word_id})
        db.execute(text(
            "INSERT INTO word_detection_lesson_words (lesson_id, word_id, order_index) VALUES (:l, :w, 0) "
            "ON CONFLICT (lesson_id, word_id) DO NOTHING"
        ), {"l": lesson_id, "w": word_id})

    # 7. Drop lessons, chapters, units and words that are no longer in the curriculum.
    stale_lessons = _ids(db, "SELECT id FROM word_detection_lessons WHERE NOT (id = ANY(:keep))", keep=kept_lessons)
    if stale_lessons:
        blocked = _ids(db, "SELECT id FROM word_detection_contributions WHERE word_detection_lesson_id = ANY(:ids)",
                       ids=stale_lessons)
        if blocked:
            raise SystemExit(f"Aborting: contributions {blocked} point at lessons being removed")
        stats["lesson_progress_removed"] = db.execute(text(
            "DELETE FROM word_detection_user_lesson_progress WHERE word_detection_lesson_id = ANY(:ids)"
        ), {"ids": stale_lessons}).rowcount
        db.execute(text("DELETE FROM word_detection_lesson_words WHERE lesson_id = ANY(:ids)"), {"ids": stale_lessons})
        db.execute(text("DELETE FROM word_detection_lessons WHERE id = ANY(:ids)"), {"ids": stale_lessons})
    stats["lessons_removed"] = len(stale_lessons)
    stats["chapters_removed"] = db.execute(text("DELETE FROM word_detection_chapters WHERE NOT (id = ANY(:ids))"),
                                           {"ids": [c["id"] for c in data["chapters"]]}).rowcount
    stats["units_removed"] = db.execute(text("DELETE FROM word_detection_units WHERE NOT (id = ANY(:ids))"),
                                        {"ids": [u["id"] for u in data["units"]]}).rowcount
    db.execute(text("DELETE FROM word_detection_lesson_words lw USING word_detection_words w "
                    "WHERE w.id = lw.word_id AND NOT (w.word_kh = ANY(:keep))"), {"keep": sorted(wanted)})
    stats["words_removed"] = db.execute(text("DELETE FROM word_detection_words WHERE NOT (word_kh = ANY(:keep))"),
                                        {"keep": sorted(wanted)}).rowcount

    # 8. Videos: one media row per clip, linked to its word; old video rows go if unused.
    medias = tables["medias"]
    existing = dict(db.execute(text("SELECT file_url, id FROM medias WHERE media_type = 'video'")).all())
    stats["videos_linked"] = 0
    for word_kh, paths in videos.items():
        for path in paths:
            url = _file_url(path)
            media_id = existing.get(url)
            if media_id is None:
                media_id = db.execute(
                    pg_insert(medias).values(media_type="video", file_url=url).returning(medias.c.id)
                ).scalar_one()
                existing[url] = media_id
            db.execute(text("INSERT INTO word_detection_word_medias (word_id, media_id) VALUES (:w, :m)"),
                       {"w": word_ids[word_kh], "m": media_id})
            stats["videos_linked"] += 1
    legacy = _ids(db, "SELECT id FROM medias WHERE " +
                  " OR ".join(f"file_url LIKE :p{i}" for i in range(len(LEGACY_WORD_MEDIA_PREFIXES))),
                  **{f"p{i}": p + "%" for i, p in enumerate(LEGACY_WORD_MEDIA_PREFIXES)})
    stats["old_media_deleted"] = delete_unreferenced_medias(db, old_media + legacy)
    return stats


def seed_word_detection(dry_run: bool = False) -> None:
    print("📁 Discovering word detection videos...")
    media = _discover_word_media()
    _validate(media)
    data = _build_seed_data()
    _print_summary(data, media)
    if dry_run:
        print("\nDry run complete-no changes written.")
        return

    if not (shutil.which("ffmpeg") and shutil.which("ffprobe")):
        raise SystemExit("ffmpeg and ffprobe are required to make browser-playable videos.")
    print("\n🎞️  Checking video codecs (non-H.264 clips are transcoded once)...")
    videos = {word: [_web_video(p) for p in paths] for word, paths in media.items()}
    converted = sum(1 for paths in videos.values() for p in paths if WEB_VIDEO_DIR in p.parents)
    print(f"  ✓ {converted} clips served from {WEB_VIDEO_DIR.relative_to(_project_root)}/")

    with SessionLocal.begin() as db:
        stats = _sync(db, data, videos)

    print("\n✅ Done:")
    for key, value in stats.items():
        print(f"  {key}: {value}")

    from seed_data.reset_sequences import reset_all_sequences
    print("\n🔄 Resetting sequences...")
    reset_all_sequences()
    print("✅ Sequences synced.")


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Sync the Khmer word detection curriculum with dataset/.")
    parser.add_argument("--dry-run", action="store_true", help="Print the summary without writing to the database.")
    return parser


def main() -> None:
    _configure_stdio_utf8()
    args = _build_parser().parse_args()
    seed_word_detection(dry_run=args.dry_run)


if __name__ == "__main__":
    main()
