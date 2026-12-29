"""Application settings."""

from __future__ import annotations

import hashlib
import logging
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

# SHA-256 of signing keys that were published in this public repository. They
# stay in the git history, so anyone can forge tokens signed with them.
_PUBLISHED_JWT_KEY_DIGESTS = frozenset(
    {"5bcbca9459d5e334c7e8b348a9b6369b8a07e65d3b7794795871dc8ad41586f0"}
)

_BACKEND_ROOT = Path(__file__).resolve().parents[2]
_REPO_ROOT = _BACKEND_ROOT.parent
_DEFAULT_ML_MODEL = (
    _BACKEND_ROOT / "ml" / "models" / "finger_spelling" / "best_mlp_model.keras"
)
_DEFAULT_ML_CLASS_MAPPING = (
    _BACKEND_ROOT / "ml" / "models" / "finger_spelling" / "class_mapping.json"
)
# Per-sign models (NumPy runtime, src/ml/sign_word), exported by scripts/export_sign_word_model.py.
_SIGN_WORD_MODEL_DIR = _BACKEND_ROOT / "ml" / "models" / "word_detection" / "sign"
# Recordings of real people: never inside a folder that main.py serves.
_DEFAULT_WORD_CONTRIBUTIONS_DIR = (
    _BACKEND_ROOT / "private_uploads" / "word_detection_contributions"
)
_DEFAULT_MEDIA_UPLOAD_DIR = _REPO_ROOT / "data_set" / "media_uploads"
_DEFAULT_SENTENCE_ML_MODEL = (
    _BACKEND_ROOT / "ml" / "models" / "sentence_spelling" / "model.weights.h5"
)
_DEFAULT_SENTENCE_CLASS_MAPPING = (
    _BACKEND_ROOT / "ml" / "models" / "sentence_spelling" / "class_mapping.json"
)


class Settings(BaseSettings):
    app_title: str = "Khmer Sign Language Platform"
    environment: str = Field(default="development", validation_alias="APP_ENV")
    # Put raw exception text in error responses (never in production).
    debug_errors: bool = Field(default=False, validation_alias="DEBUG_ERRORS")
    frontend_url: str = "http://localhost:3000"
    allowed_origins: str | list[str] = Field(default="")
    # Host names this API answers to, without port ("*.example.com" also works).
    allowed_hosts: str | list[str] = Field(default="", validation_alias="ALLOWED_HOSTS")
    database_url: str = "postgresql://admin:admin@localhost:5432/khmer_sign_db"
    database_timezone: str = "Asia/Phnom_Penh"
    redis_url: str = Field(default="redis://localhost:6379/0", validation_alias="REDIS_URL")
    jwt_secret_key: str = Field(default="")
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = Field(default=7, validation_alias="REFRESH_TOKEN_EXPIRE_DAYS")
    cookie_domain: str | None = Field(default=None, validation_alias="COOKIE_DOMAIN")
    cookie_secure: bool = Field(default=False, validation_alias="COOKIE_SECURE")
    cookie_samesite: str = Field(default="none", validation_alias="COOKIE_SAMESITE")
    csrf_header_value: str = Field(default="KSL-Client", validation_alias="CSRF_HEADER_VALUE")

    ml_enabled: bool = Field(default=True, validation_alias="ML_ENABLED")
    ml_model_path: Path = Field(
        default=_DEFAULT_ML_MODEL,
        validation_alias="ML_MODEL_PATH",
    )
    ml_class_mapping_path: Path = Field(
        default=_DEFAULT_ML_CLASS_MAPPING,
        validation_alias="ML_CLASS_MAPPING_PATH",
    )
    # Per-sign word models: lessons/practice use education, translation either domain.
    word_sign_enabled: bool = Field(default=True, validation_alias="WORD_SIGN_ENABLED")
    word_sign_education_model_path: Path = Field(
        default=_SIGN_WORD_MODEL_DIR / "education_deep_lstm.npz",
        validation_alias="WORD_SIGN_EDUCATION_MODEL_PATH",
    )
    word_sign_healthcare_model_path: Path = Field(
        default=_SIGN_WORD_MODEL_DIR / "healthcare_lstm.npz",
        validation_alias="WORD_SIGN_HEALTHCARE_MODEL_PATH",
    )
    # Open prediction WebSockets, per server process. A whole classroom can share
    # one public IP, so the per-IP cap is generous.
    ws_max_connections_per_ip: int = Field(
        default=60, ge=1, validation_alias="WS_MAX_CONNECTIONS_PER_IP"
    )
    ws_max_connections: int = Field(default=200, ge=1, validation_alias="WS_MAX_CONNECTIONS")
    word_detection_contributions_dir: Path = Field(
        default=_DEFAULT_WORD_CONTRIBUTIONS_DIR,
        validation_alias="WORD_DETECTION_CONTRIBUTIONS_DIR",
    )
    contribution_max_pending_per_person: int = Field(
        default=20, ge=1, validation_alias="CONTRIBUTION_MAX_PENDING_PER_PERSON"
    )
    contribution_max_storage_mb: int = Field(
        default=5 * 1024, ge=1, validation_alias="CONTRIBUTION_MAX_STORAGE_MB"
    )
    contribution_pending_retention_days: int = Field(
        default=90, ge=1, validation_alias="CONTRIBUTION_PENDING_RETENTION_DAYS"
    )
    contribution_trash_retention_days: int = Field(
        default=30, ge=1, validation_alias="CONTRIBUTION_TRASH_RETENTION_DAYS"
    )
    contribution_trash_purge_enabled: bool = Field(
        default=True, validation_alias="CONTRIBUTION_TRASH_PURGE_ENABLED"
    )
    contribution_trash_purge_interval_seconds: int = Field(
        default=3600, ge=60, validation_alias="CONTRIBUTION_TRASH_PURGE_INTERVAL_SECONDS"
    )
    media_upload_dir: Path = Field(
        default=_DEFAULT_MEDIA_UPLOAD_DIR,
        validation_alias="MEDIA_UPLOAD_DIR",
    )
    sentence_ml_enabled: bool = Field(default=True, validation_alias="SENTENCE_ML_ENABLED")
    sentence_ml_model_path: Path = Field(
        default=_DEFAULT_SENTENCE_ML_MODEL,
        validation_alias="SENTENCE_ML_MODEL_PATH",
    )
    sentence_ml_class_mapping_path: Path = Field(
        default=_DEFAULT_SENTENCE_CLASS_MAPPING,
        validation_alias="SENTENCE_ML_CLASS_MAPPING_PATH",
    )

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    @field_validator("allowed_origins", "allowed_hosts", mode="before")
    @classmethod
    def parse_comma_separated(cls, value: object) -> list[str]:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        if isinstance(value, list):
            return value
        return []

    @field_validator(
        "ml_model_path",
        "ml_class_mapping_path",
        "word_sign_education_model_path",
        "word_sign_healthcare_model_path",
        "word_detection_contributions_dir",
        "media_upload_dir",
        "sentence_ml_model_path",
        "sentence_ml_class_mapping_path",
        mode="before",
    )
    @classmethod
    def resolve_ml_paths(cls, value: object) -> Path:
        path = Path(str(value)) if value is not None else Path()
        if not path.is_absolute():
            return (_BACKEND_ROOT / path).resolve()
        return path.resolve()

    @property
    def trusted_hosts(self) -> list[str]:
        """Local names always work: the container's health check uses one."""
        return ["localhost", "127.0.0.1", *self.allowed_hosts]

    def validate_runtime_security(self) -> None:
        """Validate security-critical settings at startup."""
        is_prod = self.environment.lower() in {"production", "prod"}

        key_digest = hashlib.sha256(self.jwt_secret_key.strip().encode()).hexdigest()
        if key_digest in _PUBLISHED_JWT_KEY_DIGESTS:
            raise RuntimeError(
                "JWT_SECRET_KEY is a published example value. Generate a new one with: "
                'python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )

        if is_prod:
            if len(self.jwt_secret_key) < 32:
                raise RuntimeError(
                    "JWT_SECRET_KEY must be at least 32 characters in production."
                )
            if self.cookie_samesite.lower() == "none" and not self.cookie_secure:
                raise RuntimeError(
                    "COOKIE_SECURE must be True when COOKIE_SAMESITE is 'none'. "
                    "Browsers reject SameSite=None cookies without the Secure flag."
                )
            if not self.allowed_origins:
                raise RuntimeError(
                    "ALLOWED_ORIGINS must be set in production."
                )
            if not self.allowed_hosts:
                raise RuntimeError(
                    "ALLOWED_HOSTS must be set in production, e.g. api.example.com."
                )
        elif not self.jwt_secret_key:
            # Outside production a missing/empty signing key would otherwise be
            # accepted, and HS256 tokens signed with an empty key are trivially
            # forgeable (anyone could mint admin JWTs). Fall back to a random
            # ephemeral key so tokens cannot be forged; it is regenerated on
            # every restart, which is acceptable for non-production use.
            self.jwt_secret_key = secrets.token_urlsafe(48)
            logger.warning(
                "JWT_SECRET_KEY is not set; generated a random ephemeral key. "
                "Set JWT_SECRET_KEY in the environment for stable tokens."
            )


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.validate_runtime_security()
    return settings


settings = get_settings()
