"""Export the per-sign PyTorch word models to the NumPy runtime format.

Needs torch (``pip install -r requirements-torch.txt``); production does not.

    python scripts/export_sign_word_model.py                 # both default models
    python scripts/export_sign_word_model.py IN.pth OUT.npz  # one checkpoint
"""

from __future__ import annotations

import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from src.core.config import settings  # noqa: E402
from src.ml.sign_word.export import export_checkpoint  # noqa: E402

# Trainer checkpoints: kept locally, not in git.
CHECKPOINTS = BACKEND / "ml" / "local" / "test_model"
DEFAULTS = [
    (CHECKPOINTS / "education_real_time" / "lstm_deep.pth", settings.word_sign_education_model_path),
    (CHECKPOINTS / "Healthcare_real-time_LSTM" / "best_model.pth",
     settings.word_sign_healthcare_model_path),
]


def main() -> None:
    jobs = [(Path(sys.argv[1]), Path(sys.argv[2]))] if len(sys.argv) == 3 else DEFAULTS
    for source, target in jobs:
        meta = export_checkpoint(source, target)
        print(f"{source.name} -> {target} ({meta['architecture']}, {len(meta['labels'])} words, "
              f"{target.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
