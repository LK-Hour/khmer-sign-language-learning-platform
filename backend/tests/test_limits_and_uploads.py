"""Guest login and practice text."""

from __future__ import annotations
import uuid

import pytest
from sqlalchemy import text
from src.models.sentence_spelling import SentenceSpellingPracticeAttempt
from src.models.user import User
from src.services.sentence_spelling import sentence_practice_service
from src.utils.jwt_utils import create_access_token
from src.utils.password import hash_password


@pytest.fixture
def person(db):
    name = f"limits_{uuid.uuid4().hex}"
    user = User(username=name, email=f"{name}@example.com", display_name="Sok 100%",
                password_hash=hash_password("SecurePass123!"), account_type="student",
                auth_provider="email", is_guest=False)
    db.add(user)
    db.flush()
    return user


def _auth(user):
    return {"Authorization": f"Bearer {create_access_token({'sub': str(user.id)})}"}


# --------------------------------------------------------- 6.2 guest login
def test_guest_login_is_gone(client, db):
    before = db.query(User).count()
    assert client.post("/api/auth/login/guest").status_code in (404, 405)
    assert db.query(User).count() == before


# ------------------------------------------------------- 6.5 practice text
ATTEMPTS = "/api/sentence_spelling/practice/attempts"


def _attempt(**changes):
    return {"source": "custom", "practiced_text": "សួស្តី", "character_count": 6,
            "accuracy_percent": 90, **changes}


@pytest.mark.parametrize("changes", [
    {"practiced_text": "x" * 501}, {"practiced_text": "a\x00b"}, {"accuracy_percent": 100.1},
    {"accuracy_percent": -1}, {"accuracy_percent": "NaN"}, {"source": "other"},
    {"character_count": -1}, {"character_count": 10**30},
])
def test_bad_practice_text_is_refused(client, person, changes):
    assert client.post(ATTEMPTS, json=_attempt(**changes), headers=_auth(person)).status_code == 422


def test_only_the_newest_attempts_are_kept(client, db, person, monkeypatch):
    monkeypatch.setattr(sentence_practice_service, "MAX_ATTEMPTS_PER_USER", 3)
    someone = User(username=f"o_{uuid.uuid4().hex}", display_name="O", account_type="student",
                   auth_provider="email", is_guest=False)
    db.add(someone)
    db.flush()
    db.add(SentenceSpellingPracticeAttempt(user_id=someone.id, **_attempt()))
    db.flush()
    for i in range(6):
        body = _attempt(practiced_text="x" * 500 if i == 5 else f"text {i}")
        assert client.post(ATTEMPTS, json=body, headers=_auth(person)).status_code == 200
        # All of one test runs in one transaction, where now() never moves.
        db.execute(text("UPDATE sentence_spelling_practice_attempts "
                        "SET completed_at = completed_at - interval '1 minute' "
                        "WHERE user_id = :u"), {"u": person.id})
    rows = db.query(SentenceSpellingPracticeAttempt).filter_by(user_id=person.id)
    assert {r.practiced_text for r in rows} == {"text 3", "text 4", "x" * 500}
    assert db.query(SentenceSpellingPracticeAttempt).filter_by(user_id=someone.id).count() == 1
