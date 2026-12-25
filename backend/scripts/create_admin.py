"""Create an admin account, asking for the email and password.

    cd backend && python scripts/create_admin.py

In Docker: docker run --rm -it --env-file backend/.env khmer-sign-backend \\
    python scripts/create_admin.py
"""

from __future__ import annotations

import getpass
import sys
import uuid
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BASE_DIR))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(BASE_DIR / ".env")

import src.models  # noqa: E402,F401
from pydantic import EmailStr, TypeAdapter, ValidationError  # noqa: E402
from src.db.session import SessionLocal  # noqa: E402
from src.services.user_service import UserService  # noqa: E402

MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_BYTES = 72  # bcrypt ignores everything after this


def main() -> None:
    try:
        email = TypeAdapter(EmailStr).validate_python(input("Admin email: ").strip())
    except ValidationError:
        raise SystemExit("That is not a valid email address.") from None
    display_name = input("Display name [Admin]: ").strip() or "Admin"

    password = getpass.getpass(f"Password (at least {MIN_PASSWORD_LENGTH} characters): ")
    if len(password) < MIN_PASSWORD_LENGTH or len(password.encode()) > MAX_PASSWORD_BYTES:
        raise SystemExit(
            f"The password must have at least {MIN_PASSWORD_LENGTH} characters "
            f"and at most {MAX_PASSWORD_BYTES} bytes."
        )
    if getpass.getpass("Repeat password: ") != password:
        raise SystemExit("The passwords do not match.")

    with SessionLocal() as db:
        service = UserService(db)
        if service.get_by_email(email) is not None:
            raise SystemExit("An account with this email already exists. Nothing was changed.")
        service.create(
            username=f"admin-{uuid.uuid4().hex[:12]}",
            display_name=display_name,
            email=email,
            password=password,
            account_type="admin",
        )
    print("Admin account created.")


if __name__ == "__main__":
    main()
