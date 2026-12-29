"""Guest login."""

from __future__ import annotations
from src.models.user import User


# --------------------------------------------------------- 6.2 guest login
def test_guest_login_is_gone(client, db):
    before = db.query(User).count()
    assert client.post("/api/auth/login/guest").status_code in (404, 405)
    assert db.query(User).count() == before
