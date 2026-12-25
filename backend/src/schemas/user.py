from pydantic import AfterValidator, BaseModel, EmailStr, Field, field_validator
from typing import Annotated, Optional
from uuid import UUID
from datetime import datetime


def _require_https(value: str) -> str:
    if not value.lower().startswith("https://"):
        raise ValueError("must be an https:// URL")
    return value


AvatarUrl = Annotated[str, Field(max_length=2048), AfterValidator(_require_https)]


class UserBase(BaseModel):
    username: str = Field(min_length=3, max_length=100)
    email: Optional[EmailStr] = None
    display_name: str = Field(min_length=1, max_length=200)
    avatar_url: Optional[str] = None


class UserCreate(UserBase):
    avatar_url: Optional[AvatarUrl] = None
    password: Optional[str] = Field(default=None, min_length=8, max_length=256)
    account_type: str = "student"
    auth_provider: str = "email"
    is_guest: bool = False


# The only fields people may change on their own account. Email and password
# need proof of ownership (a confirmation link, the current password) first.
SELF_EDITABLE_FIELDS = frozenset({"display_name", "avatar_url"})


class UserUpdate(BaseModel):
    """Admins may send every field; others only ``SELF_EDITABLE_FIELDS``."""

    username: Optional[str] = Field(default=None, min_length=3, max_length=100)
    email: Optional[EmailStr] = None
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    avatar_url: Optional[AvatarUrl] = None
    password: Optional[str] = Field(default=None, min_length=8, max_length=256)
    account_type: Optional[str] = None
    is_active: Optional[bool] = None

    @field_validator("username", "display_name", "password", "account_type", "is_active")
    @classmethod
    def _reject_null(cls, value: object) -> object:
        # Runs only for fields present in the request; omit a field to keep it.
        if value is None:
            raise ValueError("must not be null")
        return value


class UserResponse(UserBase):
    id: UUID
    account_type: str
    auth_provider: str
    is_guest: bool
    is_active: bool
    last_login_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
