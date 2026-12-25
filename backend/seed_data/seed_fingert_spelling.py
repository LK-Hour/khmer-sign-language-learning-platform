#!/usr/bin/env python3
"""
Seed the Khmer Sign Language finger spelling curriculum.

Run from the backend directory:
    python seed_data/seed_fingert_spelling.py            # upsert curriculum + sync images
    python seed_data/seed_fingert_spelling.py --dry-run  # summary only
    python seed_data/seed_fingert_spelling.py --wipe     # clear curriculum tables first

Structure rules (1 lesson = 1 letter, 5 lessons per chapter):
  - Remainder <  4  → merge into last chapter
  - Remainder >= 4  → create a new smaller chapter

Media linking:
- Images are loaded from dataset/finger_spelling/refreshed_dataset/
  (consonants, vowels, diatrices, independent_vowels, numbers) and served at /dataset/.
- Re-seeding replaces each letter's images without wiping anything: exercises that
  showed an old image are re-pointed to the new one, and unused old rows are deleted.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from collections import defaultdict


def _configure_stdio_utf8() -> None:
    """Avoid UnicodeEncodeError when printing Khmer on Windows consoles."""
    for stream in (sys.stdout, sys.stderr):
        reconf = getattr(stream, "reconfigure", None)
        if callable(reconf):
            try:
                reconf(encoding="utf-8", errors="replace")
            except (OSError, ValueError, AttributeError):
                pass


BASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE_DIR))

from dotenv import load_dotenv

load_dotenv(BASE_DIR / ".env")

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert as pg_insert

from src.db.session import Base, SessionLocal  # noqa: E402

# Import models so metadata is populated
import src.models  # noqa: F401, E402
import importlib, pkgutil

for _mod in pkgutil.iter_modules(src.models.__path__, src.models.__name__ + "."):
    importlib.import_module(_mod.name)

# ── Letter lists ─────────────────────────────────────────────────────────────
# Each entry: (letter_kh, letter_en)
# letter_en uses GD romanization per https://en.wikipedia.org/wiki/Khmer_script

NUMBERS = [
    ("០", "0"),
    ("១", "1"),
    ("២", "2"),
    ("៣", "3"),
    ("៤", "4"),
    ("៥", "5"),
    ("៦", "6"),
    ("៧", "7"),
    ("៨", "8"),
    ("៩", "9"),
]

# 23 dependent vowels in standard Khmer teaching order:
#   18 base vowels first, then 6 compound forms at the end.
#   GD values use the a-series column from Wikipedia dependent-vowel table.
DEPENDENT_VOWELS = [
    ("ា",  "a"),
    ("ិ",  "e"),
    ("ី",  "ei"),
    ("ឹ",  "oe"),     
    ("ឺ",  "eu"),
    ("ុ",  "o"),
    ("ូ",  "ou"),
    ("ួ",  "uo"),
    ("ើ",  "aeu"),
    ("ឿ",  "oea"),
    ("ៀ",  "ie"),
    ("េ",  "e"),
    ("ែ",  "ae"),
    ("ៃ",  "ai"),
    ("ោ",  "ao"),
    ("ៅ",  "au"),
    ("ុំ", "om"),
    ("ំ",  "am"),
    ("ាំ", "am"),
    ("ះ",  "ah"),
    ("ុះ", "oh"),
    ("េះ", "eh"),
    ("ោះ", "aoh"),
]

# 33 main consonants in traditional Khmer alphabet order (GD full names)
MAIN_CONSONANTS = [
    ("ក", "ka"),
    ("ខ", "kha"),
    ("គ", "ko"),
    ("ឃ", "kho"),
    ("ង", "ngo"),
    ("ច", "cha"),
    ("ឆ", "chha"),
    ("ជ", "cho"),
    ("ឈ", "chho"),
    ("ញ", "nho"),
    ("ដ", "da"),
    ("ឋ", "tha"),
    ("ឌ", "do"),
    ("ឍ", "tho"),
    ("ណ", "na"),
    ("ត", "ta"),
    ("ថ", "tha"),
    ("ទ", "to"),
    ("ធ", "tho"),
    ("ន", "no"),
    ("ប", "ba"),
    ("ផ", "pha"),
    ("ព", "po"),
    ("ភ", "pho"),
    ("ម", "mo"),
    ("យ", "yo"),
    ("រ", "ro"),
    ("ល", "lo"),
    ("វ", "vo"),
    ("ស", "sa"),
    ("ហ", "ha"),
    ("ឡ", "la"),
    ("អ", "'a"),
]

# 32 sub-consonants (coeng / cheung âksâr)-ឡ has no subscript form
SUB_CONSONANTS = [
    ("្ក", "sub ka"),
    ("្ខ", "sub kha"),
    ("្គ", "sub ko"),
    ("្ឃ", "sub kho"),
    ("្ង", "sub ngo"),
    ("្ច", "sub cha"),
    ("្ឆ", "sub chha"),
    ("្ជ", "sub cho"),
    ("្ឈ", "sub chho"),
    ("្ញ", "sub nho"),
    ("្ដ", "sub da"),
    ("្ឋ", "sub tha"),
    ("្ឌ", "sub do"),
    ("្ឍ", "sub tho"),
    ("្ណ", "sub na"),
    ("្ត", "sub ta"),
    ("្ថ", "sub tha"),
    ("្ទ", "sub to"),
    ("្ធ", "sub tho"),
    ("្ន", "sub no"),
    ("្ប", "sub ba"),
    ("្ផ", "sub pha"),
    ("្ព", "sub po"),
    ("្ភ", "sub pho"),
    ("្ម", "sub mo"),
    ("្យ", "sub yo"),
    ("្រ", "sub ro"),
    ("្ល", "sub lo"),
    ("្វ", "sub vo"),
    ("្ស", "sub sa"),
    ("្ហ", "sub ha"),
    ("្អ", "sub 'a"),
]

# 15 diacritics, punctuation, and special signs (វណ្ណយុត្តិ)
# Khmer names romanized per Wikipedia diacritics / punctuation tables
DIACRITICS = [
    ("់", "bânták"), 
    ("៉", "musĕkâtônd"),
    ("៊", "treisăpt"),
    ("៌", "rôbat"),
    ("៍", "tôndôkhéad"),
    ("៎", "kakâbat"),
    ("៏", "âsda"),
    ("័", "sâmyoŭk sânhnhéa"),
    ("។", "khând"),
    ("។ល។", "lăk"),
    ("៖", "châmnŏch pir kus"),
    ("ៗ", "lékh toŭ"),
    ("៚", "koŭmutr"),
    ("!", "exclamation mark"),
    ("?", "question mark"),
]

# 15 independent vowels (ស្រៈពេញតួ)
# letter_en uses GD romanization per https://en.wikipedia.org/wiki/Khmer_script#Independent_vowels
# U+17A3 ឣ and U+17A4 ឤ are deprecated code points (dataset folders "អ" / "អា")
INDEPENDENT_VOWELS = [
    ("ឣ", "a"),       # dataset folder: "អ" (not in Wikipedia table; inherent-a form)
    ("ឤ", "aa"),      # dataset folder: "អា"
    ("ឥ", "e"),
    ("ឦ", "ei"),
    ("ឧ", "o"),
    ("ឩ", "ou"),
    ("ឪ", "ov"),      # U+17AA-distinct from ឳ (combination of ឧ+វ)
    ("ឫ", "rue"),
    ("ឬ", "rueu"),
    ("ឭ", "lue"),
    ("ឮ", "lueu"),
    ("ឯ", "ae"),
    ("ឰ", "ai"),
    ("ឱ", "ao"),
    ("ឳ", "au"),
]

# ── Unit definitions ──────────────────────────────────────────────────────────

UNITS_META = [
    {
        "id": 1,
        "name_en": "Dependent Vowels",
        "name_kh": "ស្រៈ",
        "description_en": "Learn the 24 Khmer dependent vowel signs",
        "description_kh": "រៀនស្រៈខ្មែរ ២៤",
        "order_index": 1,
        "letters": DEPENDENT_VOWELS,
        "chapter_name_en": "Dependent Vowels",
        "chapter_name_kh": "ស្រៈ",
    },
    {
        "id": 2,
        "name_en": "Main Consonants",
        "name_kh": "ព្យញ្ជនៈ",
        "description_en": "Learn the 33 main Khmer consonants",
        "description_kh": "រៀនព្យញ្ជនៈខ្មែរ ៣៣",
        "order_index": 2,
        "letters": MAIN_CONSONANTS,
        "chapter_name_en": "Main Consonants",
        "chapter_name_kh": "ព្យញ្ជនៈ",
    },
    {
        "id": 3,
        "name_en": "Numbers",
        "name_kh": "លេខ",
        "description_en": "Learn Khmer sign language for numbers 0–9",
        "description_kh": "រៀនភាសាសញ្ញាខ្មែរសម្រាប់លេខ ០–៩",
        "order_index": 3,
        "letters": NUMBERS,
        "chapter_name_en": "Numbers",
        "chapter_name_kh": "លេខ",
    },
    {
        "id": 4,
        "name_en": "Sub Consonants",
        "name_kh": "ជើង",
        "description_en": "Learn the 32 Khmer sub-consonant​forms",
        "description_kh": "រៀនព្យញ្ជនៈខ្មែរ ជើងប្រកបទាំង ៣២",
        "order_index": 4,
        "letters": SUB_CONSONANTS,
        "chapter_name_en": "Sub Consonants",
        "chapter_name_kh": "ជើង",
    },
    {
        "id": 5,
        "name_en": "Diacritics",
        "name_kh": "វណ្ណយុត្តិ",
        "description_en": "Learn Khmer diacritics, punctuation, and special signs",
        "description_kh": "រៀនវណ្ណយុត្តិ និងសញ្ញាពិសេស",
        "order_index": 5,
        "letters": DIACRITICS,
        "chapter_name_en": "Diacritics",
        "chapter_name_kh": "វណ្ណយុត្តិ",
    },
    {
        "id": 6,
        "name_en": "Independent Vowels",
        "name_kh": "ស្រៈពេញតួ",
        "description_en": "Learn the 15 Khmer independent vowels",
        "description_kh": "រៀនស្រៈពេញតួខ្មែរទាំង ១៥",
        "description_en": "Learn the 15 Khmer independent vowels",
        "description_kh": "រៀនស្រៈពេញតួខ្មែរទាំង ១៥",
        "order_index": 6,
        "letters": INDEPENDENT_VOWELS,
        "chapter_name_en": "Independent Vowels",
        "chapter_name_kh": "ស្រៈពេញតួ",
    },
]

# ── Khmer numerals for chapter numbering ──────────────────────────────────────

_KH_DIGITS = ["០", "១", "២", "៣", "៤", "៥", "៦", "៧", "៨", "៩"]


def _to_khmer_numeral(n: int) -> str:
    return "".join(_KH_DIGITS[int(d)] for d in str(n))


# ── Chapter grouping ──────────────────────────────────────────────────────────

CHAPTER_SIZE = 5


def group_into_chapters(letters: list, size: int = CHAPTER_SIZE) -> list[list]:
    """
    Split a letter list into chapters using the curriculum rule:
      - use 5 lessons per chapter by default
      - if the final remainder is small, try to rebalance the last two chapters
      - if the combined tail would be 7 or 8 items, split it into two balanced chapters

    Examples:
      - 8 tail items  -> 4 + 4
      - 7 tail items  -> 4 + 3
      - 6 tail items  -> keep as one 6-item chapter
    """
    total = len(letters)
    remainder = total % size
    full_chapters = total // size

    groups = [letters[i * size : (i + 1) * size] for i in range(full_chapters)]

    if remainder == 0:
        return groups

    tail = letters[full_chapters * size :]

    if remainder < 4 and groups:
        combined_tail = groups.pop() + tail

        if len(combined_tail) > 6:
            split_point = (len(combined_tail) + 1) // 2
            groups.append(combined_tail[:split_point])
            groups.append(combined_tail[split_point:])
        else:
            groups.append(combined_tail)
        return groups

    groups.append(tail)
    return groups


# ── Media discovery ───────────────────────────────────────────────────────────
#
# Images come from dataset/finger_spelling/refreshed_dataset/ (one PNG per sign):
#     consonants/{letter}/Main/*.png       -> letter
#     consonants/{letter}/Sub/*.png        -> ្ + letter (sub-consonant)
#     vowels/{letter}/*.png
#     diatrices/{sign}/*.png               (folder name as spelled in the dataset)
#     independent_vowels/{folder}/*.png
#     numbers/{digit}/*.png
# Folder names equal letter_kh except for the maps below.

INDEPENDENT_VOWELS_FOLDER_MAP = {
    "អ": "ឣ",      # dataset folder "អ"  -> letter ឣ (U+17A3)
    "អា": "ឤ",     # dataset folder "អា" -> letter ឤ (U+17A4)
}
DIACRITICS_FOLDER_MAP = {
    "question": "?",
}

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DATASET_DIR = PROJECT_ROOT / "dataset" / "finger_spelling" / "refreshed_dataset"
CONSONANTS_DIR = DATASET_DIR / "consonants"
VOWELS_DIR = DATASET_DIR / "vowels"
DIACRITICS_DIR = DATASET_DIR / "diatrices"
INDEPENDENT_VOWELS_DIR = DATASET_DIR / "independent_vowels"
NUMBERS_DIR = DATASET_DIR / "numbers"

# Earlier image sets. Their rows are replaced on re-seed and deleted once nothing points at them.
LEGACY_LETTER_MEDIA_PREFIXES = (
    "data_set/finger_spelling_no_bg/",
    "data_set/Fingerspelling data for development/",
)


def _pngs(folder: Path) -> list[Path]:
    return sorted(p for p in folder.glob("*.png") if p.is_file())


def _subfolders(folder: Path) -> list[Path]:
    return sorted(p for p in folder.iterdir() if p.is_dir()) if folder.is_dir() else []


def _discover_media_files() -> dict[str, list[Path]]:
    """Map letter_kh -> image paths found in the dataset."""
    media_by_letter: dict[str, list[Path]] = defaultdict(list)
    if not DATASET_DIR.is_dir():
        print(f"⚠️  Data directory not found: {DATASET_DIR}")
        return media_by_letter

    for folder in _subfolders(CONSONANTS_DIR):
        media_by_letter[folder.name].extend(_pngs(folder / "Main"))
        if (folder / "Sub").is_dir():
            media_by_letter["្" + folder.name].extend(_pngs(folder / "Sub"))
    for folder in _subfolders(VOWELS_DIR):
        media_by_letter[folder.name].extend(_pngs(folder))
    for folder in _subfolders(DIACRITICS_DIR):
        media_by_letter[DIACRITICS_FOLDER_MAP.get(folder.name, folder.name)].extend(_pngs(folder))
    for folder in _subfolders(INDEPENDENT_VOWELS_DIR):
        media_by_letter[INDEPENDENT_VOWELS_FOLDER_MAP.get(folder.name, folder.name)].extend(_pngs(folder))
    for folder in _subfolders(NUMBERS_DIR):
        media_by_letter[folder.name].extend(_pngs(folder))

    return {k: v for k, v in media_by_letter.items() if v}


def _file_url(path: Path) -> str:
    """Path relative to the project root, as served at /dataset/... by the backend."""
    try:
        return path.relative_to(PROJECT_ROOT).as_posix()
    except ValueError:
        return path.as_posix()


# ── Database helpers ──────────────────────────────────────────────────────────

# Every column that points at medias.id; a media row is only deleted when none of them use it.
MEDIA_REFERENCES = (
    ("finger_letter_medias", "media_id"),
    ("finger_practice_medias", "media_id"),
    ("finger_exercises", "media_id"),
    ("finger_exercise_options", "media_id"),
    ("word_detection_word_medias", "media_id"),
    ("word_detection_practice_medias", "media_id"),
    ("word_detection_exercises", "media_id"),
    ("word_detection_exercise_options", "media_id"),
)


def delete_unreferenced_medias(db, media_ids) -> int:
    """Delete the given media rows that nothing references any more."""
    ids = sorted(set(media_ids))
    if not ids:
        return 0
    referenced = " OR ".join(
        f"EXISTS (SELECT 1 FROM {table} r WHERE r.{column} = m.id)" for table, column in MEDIA_REFERENCES
    )
    result = db.execute(
        text(f"DELETE FROM medias m WHERE m.id = ANY(:ids) AND NOT ({referenced})"), {"ids": ids}
    )
    return result.rowcount


def _upsert(db, table, rows: list[dict]) -> None:
    if not rows:
        return
    stmt = pg_insert(table).values(rows)
    pk_cols = [col.name for col in table.primary_key.columns]
    update_cols = {
        col.name: getattr(stmt.excluded, col.name)
        for col in table.columns
        if col.name not in set(pk_cols)
    }
    stmt = stmt.on_conflict_do_update(index_elements=pk_cols, set_=update_cols)
    db.execute(stmt)


def _wipe_curriculum(db, wipe_media: bool = False) -> None:
    """
    Truncate curriculum tables (CASCADE also clears user progress and exercises).

    With wipe_media, the letter images are removed too. The shared medias table is
    never truncated: word detection and practice media live there as well.
    """
    letter_media_ids: list[int] = []
    if wipe_media:
        letter_media_ids = list(db.execute(text("SELECT media_id FROM finger_letter_medias")).scalars())
    db.execute(
        text(
            "TRUNCATE TABLE "
            "finger_letter_medias, finger_lesson_letters, finger_lessons, finger_chapters, "
            "finger_units, finger_letters "
            "RESTART IDENTITY CASCADE"
        )
    )
    if wipe_media:
        removed = delete_unreferenced_medias(db, letter_media_ids)
        print(f"Wiped curriculum tables and {removed} letter images.")
    else:
        print("Wiped curriculum tables (media rows kept).")


def _sync_letter_media(db, media_by_letter: dict[str, list[Path]]) -> dict[str, int]:
    """
    Make each letter's images exactly the dataset's, without touching other media.

    New files get new media rows. Exercises and options that showed a replaced image
    are re-pointed to the letter's new first image, then the replaced rows are deleted
    if nothing else uses them. Running it again changes nothing.
    """
    letter_ids = dict(db.execute(text("SELECT letter_kh, id FROM finger_letters")).all())
    links = db.execute(
        text(
            "SELECT flm.id, flm.letter_id, m.id, m.file_url FROM finger_letter_medias flm "
            "JOIN medias m ON m.id = flm.media_id ORDER BY flm.id"
        )
    ).all()
    linked: dict[int, dict[str, int]] = defaultdict(dict)  # letter_id -> file_url -> media_id
    for _link_id, letter_id, media_id, file_url in links:
        linked[letter_id][file_url] = media_id

    stats = {"added": 0, "kept": 0, "unlinked": 0, "remapped": 0, "deleted": 0, "unknown_letters": 0}
    replacement: dict[int, int] = {}  # old media_id -> new media_id
    stale_links: list[tuple[int, int]] = []  # (letter_id, media_id)
    medias = Base.metadata.tables["medias"]

    for letter_kh, paths in sorted(media_by_letter.items()):
        letter_id = letter_ids.get(letter_kh)
        if letter_id is None:
            print(f"⚠️  Letter {letter_kh!r} not in finger_letters (skipping {len(paths)} images)")
            stats["unknown_letters"] += 1
            continue
        current = linked.get(letter_id, {})
        wanted = [_file_url(p) for p in paths]
        wanted_ids: list[int] = []
        for url in wanted:
            if url in current:
                wanted_ids.append(current[url])
                stats["kept"] += 1
                continue
            media_id = db.execute(
                pg_insert(medias).values(media_type="image", file_url=url).returning(medias.c.id)
            ).scalar_one()
            db.execute(
                text("INSERT INTO finger_letter_medias (letter_id, media_id) VALUES (:l, :m)"),
                {"l": letter_id, "m": media_id},
            )
            wanted_ids.append(media_id)
            stats["added"] += 1
        for url, media_id in current.items():
            if url not in wanted:
                stale_links.append((letter_id, media_id))
                replacement[media_id] = wanted_ids[0]

    for old_id, new_id in replacement.items():
        for table in ("finger_exercises", "finger_exercise_options"):
            stats["remapped"] += db.execute(
                text(f"UPDATE {table} SET media_id = :new WHERE media_id = :old"), {"new": new_id, "old": old_id}
            ).rowcount
    for letter_id, media_id in stale_links:
        stats["unlinked"] += db.execute(
            text("DELETE FROM finger_letter_medias WHERE letter_id = :l AND media_id = :m"),
            {"l": letter_id, "m": media_id},
        ).rowcount

    # Old image rows: the ones just unlinked, plus any leftovers from earlier image sets.
    legacy = db.execute(
        text("SELECT id FROM medias WHERE media_type = 'image' AND (" +
             " OR ".join(f"file_url LIKE :p{i}" for i in range(len(LEGACY_LETTER_MEDIA_PREFIXES))) + ")"),
        {f"p{i}": prefix + "%" for i, prefix in enumerate(LEGACY_LETTER_MEDIA_PREFIXES)},
    ).scalars()
    stats["deleted"] = delete_unreferenced_medias(db, [m for _, m in stale_links] + list(legacy))
    return stats


# ── Seed builder ──────────────────────────────────────────────────────────────

def _build_curriculum() -> dict[str, list[dict]]:
    """Walk UNITS_META and produce flat row lists for every curriculum table."""
    all_letters: list[dict] = []
    all_units: list[dict] = []
    all_chapters: list[dict] = []
    all_lessons: list[dict] = []
    all_lesson_letters: list[dict] = []

    letter_id = 1
    chapter_id = 1
    lesson_id = 1
    lesson_letter_id = 1

    for unit_meta in UNITS_META:
        all_units.append(
            {
                "id": unit_meta["id"],
                "name_en": unit_meta["name_en"],
                "name_kh": unit_meta["name_kh"],
                "description_en": unit_meta["description_en"],
                "description_kh": unit_meta["description_kh"],
                "order_index": unit_meta["order_index"],
                "is_active": True,
            }
        )

        for ch_idx, group in enumerate(group_into_chapters(unit_meta["letters"])):
            ch_num = ch_idx + 1
            first_kh = group[0][0]
            last_kh = group[-1][0]
            all_chapters.append(
                {
                    "id": chapter_id,
                    "unit_id": unit_meta["id"],
                    "name_en": f"{unit_meta['chapter_name_en']} {ch_num}",
                    "name_kh": f"{unit_meta['chapter_name_kh']} ទី {_to_khmer_numeral(ch_num)}",
                    "description_en": f"{unit_meta['chapter_name_en'].rstrip('s')} {first_kh} - {last_kh}",
                    "description_kh": f"{unit_meta['chapter_name_kh']} {first_kh} - {last_kh}",
                    "order_index": ch_num,
                    "is_active": True,
                }
            )

            for ltr_idx, (letter_kh, letter_en) in enumerate(group):
                all_letters.append(
                    {
                        "id": letter_id,
                        "letter_en": letter_en,
                        "letter_kh": letter_kh,
                        "description_en": None,
                        "description_kh": None,
                        "is_active": True,
                    }
                )
                all_lessons.append(
                    {
                        "id": lesson_id,
                        "chapter_id": chapter_id,
                        "name_en": letter_en,
                        "name_kh": letter_kh,
                        "description_en": None,
                        "description_kh": None,
                        "order_index": ltr_idx + 1,
                        "is_active": True,
                    }
                )
                all_lesson_letters.append(
                    {"id": lesson_letter_id, "lesson_id": lesson_id, "letter_id": letter_id, "order_index": 1}
                )
                letter_id += 1
                lesson_id += 1
                lesson_letter_id += 1

            chapter_id += 1

    return {
        "finger_letters": all_letters,
        "finger_units": all_units,
        "finger_chapters": all_chapters,
        "finger_lessons": all_lessons,
        "finger_lesson_letters": all_lesson_letters,
    }


def _print_summary(data: dict[str, list[dict]], media_by_letter: dict[str, list[Path]]) -> None:
    print("\nCurriculum summary:")
    for table_name, rows in data.items():
        print(f"  {table_name}: {len(rows)} rows")

    print("\nChapter breakdown:")
    unit_map = {u["id"]: u["name_en"] for u in data["finger_units"]}
    lesson_count: dict[int, int] = defaultdict(int)
    for lesson in data["finger_lessons"]:
        lesson_count[lesson["chapter_id"]] += 1
    current_unit_id = None
    for ch in data["finger_chapters"]:
        if ch["unit_id"] != current_unit_id:
            current_unit_id = ch["unit_id"]
            print(f"\n  Unit {current_unit_id}: {unit_map[current_unit_id]}")
        print(f"    Chapter {ch['order_index']:>2}: {ch['name_en']:<30}  {lesson_count[ch['id']]} lessons  ({ch['description_en']})")

    letters = {row["letter_kh"] for row in data["finger_letters"]}
    print(f"\nMedia ({DATASET_DIR.relative_to(PROJECT_ROOT)}):")
    print(f"  {sum(len(v) for v in media_by_letter.values())} images for {len(media_by_letter)} letters")
    missing = sorted(letters - set(media_by_letter))
    unknown = sorted(set(media_by_letter) - letters)
    if missing:
        print(f"  ⚠️  Letters without images: {' '.join(missing)}")
    if unknown:
        print(f"  ⚠️  Folders that match no letter: {' '.join(map(repr, unknown))}")


def seed_curriculum(wipe: bool = False, wipe_media: bool = False) -> None:
    data = _build_curriculum()
    media_by_letter = _discover_media_files()
    _print_summary(data, media_by_letter)
    if not media_by_letter:
        raise SystemExit(f"Aborting: no images found under {DATASET_DIR}")

    tables = Base.metadata.tables

    with SessionLocal.begin() as db:
        if wipe:
            _wipe_curriculum(db, wipe_media=wipe_media)

        # Upsert in foreign-key dependency order.
        _upsert(db, tables["finger_letters"], data["finger_letters"])
        _upsert(db, tables["finger_units"], data["finger_units"])
        _upsert(db, tables["finger_chapters"], data["finger_chapters"])
        _upsert(db, tables["finger_lessons"], data["finger_lessons"])
        _upsert(db, tables["finger_lesson_letters"], data["finger_lesson_letters"])
        stats = _sync_letter_media(db, media_by_letter)

    print(
        f"\n✓ Seeded {len(data['finger_units'])} units, "
        f"{len(data['finger_chapters'])} chapters, "
        f"{len(data['finger_lessons'])} lessons, "
        f"{len(data['finger_letters'])} letters."
    )
    print(
        f"✓ Letter images: {stats['added']} added, {stats['kept']} unchanged, "
        f"{stats['unlinked']} old links removed, {stats['remapped']} exercise/option images re-pointed, "
        f"{stats['deleted']} old media rows deleted."
    )

    # Reset sequences after inserting with explicit IDs
    from seed_data.reset_sequences import reset_all_sequences
    print("\n🔄 Resetting sequences...")
    reset_all_sequences()
    print("✅ Sequences synced.")


# ── CLI ───────────────────────────────────────────────────────────────────────

def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Seed the Khmer finger spelling curriculum into the database."
    )
    parser.add_argument(
        "--wipe",
        action="store_true",
        help=(
            "Truncate curriculum tables before seeding. "
            "WARNING: this also removes all user progress data (CASCADE)."
        ),
    )
    parser.add_argument(
        "--wipe-media",
        action="store_true",
        help="With --wipe, also delete the letter images' media rows (other media is kept).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print the curriculum summary without writing to the database.",
    )
    return parser


def main() -> None:
    _configure_stdio_utf8()
    args = _build_parser().parse_args()

    if args.dry_run:
        _print_summary(_build_curriculum(), _discover_media_files())
        print("\nDry run complete-no changes written.")
        return

    seed_curriculum(wipe=args.wipe, wipe_media=args.wipe_media)


if __name__ == "__main__":
    main()
