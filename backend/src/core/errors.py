"""Central error translation: every failure leaves the API as readable JSON.

- Database connectivity failures become a 503 with a stable code, so the
  frontend can tell "database down" apart from an ordinary bug.
- Constraint and data errors become a 409/400 carrying the database's own
  explanation instead of a bare 500.
- Anything else unhandled becomes a JSON 500 produced *inside* the CORS layer.
  Starlette's default 500 is plain text emitted outside CORS, which the
  browser reports as a network error with no message at all.
"""

from __future__ import annotations

import logging
import uuid

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError, IntegrityError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

logger = logging.getLogger("ksl.errors")

# Raised when the database cannot be reached, the connection drops mid-request,
# or the pool has no connection to hand out. Constraint/data errors are not
# included on purpose: those are caller problems, not an outage.
DATABASE_UNAVAILABLE_ERRORS = (OperationalError, InterfaceError, PoolTimeoutError)

DATABASE_UNAVAILABLE_CODE = "database_unavailable"
DATABASE_UNAVAILABLE_DETAIL = "The database is currently unavailable. Please try again shortly."
RETRY_AFTER_SECONDS = "5"

INTERNAL_ERROR_CODE = "internal_error"
INTERNAL_ERROR_DETAIL = "Internal server error"
CONFLICT_CODE = "conflict"
INVALID_DATA_CODE = "invalid_data"

# PostgreSQL SQLSTATE -> (HTTP status, code, fallback message).
_INTEGRITY_ERRORS = {
    "23505": (status.HTTP_409_CONFLICT, CONFLICT_CODE, "A record with the same value already exists."),
    "23503": (
        status.HTTP_409_CONFLICT,
        CONFLICT_CODE,
        "This record is referenced by, or refers to, another record.",
    ),
    "23502": (status.HTTP_400_BAD_REQUEST, INVALID_DATA_CODE, "A required value is missing."),
    "23514": (status.HTTP_400_BAD_REQUEST, INVALID_DATA_CODE, "A value violates a database rule."),
}


def _expose_raw_errors() -> bool:
    """Only with an explicit DEBUG_ERRORS=true, and never in production."""
    # Imported lazily: settings validation must not run just because this
    # module was imported (e.g. by a test building its own app).
    from src.core.config import settings

    is_production = settings.environment.lower() in {"production", "prod"}
    return settings.debug_errors and not is_production


def describe_exception(exc: BaseException) -> str:
    """``ValueError: bad input``-the exception as a single readable line."""
    message = str(exc).strip()
    return f"{type(exc).__name__}: {message}" if message else type(exc).__name__


def error_detail(exc: BaseException, fallback: str) -> str:
    """Client-facing message for an *unexpected* failure.

    By default only ``fallback`` is returned: raw exception text can contain
    SQL, file paths or secrets. With ``DEBUG_ERRORS=true`` outside production
    the real error is appended so it can be read straight from the response.
    """
    if _expose_raw_errors():
        return f"{fallback}: {describe_exception(exc)}"
    return fallback


def _database_message(exc: Exception) -> tuple[str | None, str | None]:
    """Return (SQLSTATE, human-readable message) from a DBAPI error."""
    orig = getattr(exc, "orig", None)
    pgcode = getattr(orig, "pgcode", None)
    diag = getattr(orig, "diag", None)
    primary = getattr(diag, "message_primary", None)
    detail = getattr(diag, "message_detail", None)
    message = " ".join(part for part in (primary, detail) if part) or None
    if message is None and orig is not None:
        # Non-PostgreSQL drivers (e.g. SQLite in tests): first line only.
        message = str(orig).strip().splitlines()[0] if str(orig).strip() else None
    return pgcode, message


async def _database_unavailable_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.error("Database unavailable on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"detail": DATABASE_UNAVAILABLE_DETAIL, "code": DATABASE_UNAVAILABLE_CODE},
        headers={"Retry-After": RETRY_AFTER_SECONDS},
    )


async def _integrity_error_handler(request: Request, exc: Exception) -> JSONResponse:
    pgcode, message = _database_message(exc)
    status_code, code, fallback = _INTEGRITY_ERRORS.get(
        pgcode or "",
        (status.HTTP_409_CONFLICT, CONFLICT_CODE, "The change conflicts with existing data."),
    )
    logger.warning(
        "Constraint violation on %s %s: %s", request.method, request.url.path, message or exc
    )
    return JSONResponse(status_code=status_code, content={"detail": message or fallback, "code": code})


async def _data_error_handler(request: Request, exc: Exception) -> JSONResponse:
    _, message = _database_message(exc)
    logger.warning("Invalid data on %s %s: %s", request.method, request.url.path, message or exc)
    return JSONResponse(
        status_code=status.HTTP_400_BAD_REQUEST,
        content={
            "detail": message or "A value is not valid for its database column.",
            "code": INVALID_DATA_CODE,
        },
    )


MAX_VALIDATION_ERRORS = 5


async def _validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """FastAPI's 422 without the rejected input, and with a bounded size.

    The default reply repeats every bad value, so a small request could produce
    a huge response, and passwords or tokens could end up in it.
    """
    assert isinstance(exc, RequestValidationError)
    detail = [
        {
            "type": error["type"],
            # A location can contain a key chosen by the caller.
            "loc": [part if isinstance(part, int) else str(part)[:100] for part in error["loc"][:10]],
            "msg": str(error["msg"])[:300],
        }
        for error in exc.errors()[:MAX_VALIDATION_ERRORS]
    ]
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, content={"detail": detail}
    )


def unhandled_error_response(request: Request, exc: Exception) -> JSONResponse:
    """Log an unexpected exception with its traceback and build the JSON 500."""
    error_id = uuid.uuid4().hex[:12]
    logger.error(
        "Unhandled error [%s] on %s %s",
        error_id,
        request.method,
        request.url.path,
        exc_info=exc,
    )
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "detail": error_detail(exc, INTERNAL_ERROR_DETAIL),
            "code": INTERNAL_ERROR_CODE,
            # Quote this id to find the full traceback in the server log.
            "error_id": error_id,
        },
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Register handlers inside the CORS layer so the browser can read them."""
    for exc_type in DATABASE_UNAVAILABLE_ERRORS:
        app.add_exception_handler(exc_type, _database_unavailable_handler)
    app.add_exception_handler(IntegrityError, _integrity_error_handler)
    app.add_exception_handler(DataError, _data_error_handler)
    app.add_exception_handler(RequestValidationError, _validation_error_handler)


def install_unhandled_error_middleware(app: FastAPI) -> None:
    """Catch everything the handlers above did not.

    Must be called *before* ``CORSMiddleware`` is added: middleware added later
    wraps middleware added earlier, and the 500 needs the CORS headers.
    """

    @app.middleware("http")
    async def unhandled_error_middleware(request: Request, call_next):
        try:
            return await call_next(request)
        except Exception as exc:  # noqa: BLE001-last line of defence
            return unhandled_error_response(request, exc)
