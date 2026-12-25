"""Correct spellings for word-model labels that were misspelled at training time.

The exported models (and the dataset video file names) keep the spelling they
were trained with. :class:`SignWordPredictor` reports the corrected spelling, so
lessons, practice targets and translation all use proper Khmer while the model
weights stay untouched.
"""

from __future__ import annotations

# model label -> correct spelling
LABEL_SPELLING_FIXES: dict[str, str] = {
    # education
    "ប្រដាប់លុបក្ដាខៀន": "ប្រដាប់លុបក្ដារខៀន",
    "អ្នកវិទ្យាសាស្រ្ត": "អ្នកវិទ្យាសាស្ត្រ",  # subscript order ស្ត្រ
    # healthcare
    "ក្កក": "ក្អក",
    "ខួរឆ្អឺងខ្នង": "ខួរឆ្អឹងខ្នង",
    "គិលាននុបដ្ដាការ": "គិលានុបដ្ឋាក",
    "ចាក់ថ្មាំ": "ចាក់ថ្នាំ",
    "ថ្មាំដុសធ្មេញ": "ថ្នាំដុសធ្មេញ",
    "ឆ្នឺងដៃ": "ឆ្អឹងដៃ",
    "បង់រ៉ំរបួស": "បង់រុំរបួស",
    "មន្ទីពេទ្យ": "មន្ទីរពេទ្យ",
    "វេជ្ចបណ្ឌិត": "វេជ្ជបណ្ឌិត",
    "គ្រុនក្តៅ": "គ្រុនក្ដៅ",  # ្ត -> ្ដ, as in ក្ដៅខ្លួន
    "ផ្តាសាយ": "ផ្ដាសាយ",  # ្ត -> ្ដ, as in គ្រុនផ្ដាសាយ
}


def correct_spelling(label: str) -> str:
    return LABEL_SPELLING_FIXES.get(label, label)
