"""Copy contributed videos out of the public data_set folder.

    python scripts/move_contribution_videos.py                     # copy and check
    python scripts/move_contribution_videos.py --delete-originals  # then remove the old ones

Run it from backend/. Nothing is deleted without the option, and with it only
files whose copy has exactly the same content. The database needs no change.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.core.config import settings  # noqa: E402

OLD_DIR = Path(__file__).resolve().parents[2] / "data_set" / "word_detection_contributions"


def digest(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def move(source_dir: Path, target_dir: Path, *, delete_originals: bool) -> bool:
    """Returns False if any file could not be copied safely."""
    if source_dir.resolve() == target_dir.resolve():
        print("Old and new folder are the same. Nothing to do.")
        return False

    copied = already = deleted = 0
    problems: list[str] = []
    for source in sorted(p for p in source_dir.rglob("*") if p.is_file()):
        target = target_dir / source.relative_to(source_dir)
        if target.exists():
            already += 1
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            partial = target.with_name(target.name + ".partial")
            shutil.copy2(source, partial)
            os.replace(partial, target)
            copied += 1
        if digest(source) != digest(target):
            problems.append(f"{target}: differs from the original")
        elif delete_originals:
            source.unlink()
            deleted += 1

    print(f"From {source_dir}\n  to {target_dir}")
    print(f"Copied {copied}, already there {already}, originals deleted {deleted}")
    for problem in problems:
        print(f"PROBLEM {problem}")
    return not problems


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--delete-originals", action="store_true")
    options = parser.parse_args()
    ok = move(
        OLD_DIR,
        settings.word_detection_contributions_dir,
        delete_originals=options.delete_originals,
    )
    raise SystemExit(0 if ok else 1)
