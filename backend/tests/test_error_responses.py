"""Failures must reach the client as readable JSON, never a bare 500."""

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient
from sqlalchemy.exc import DataError, IntegrityError

import src.core.errors as errors
from src.core.errors import (
    CONFLICT_CODE,
    INTERNAL_ERROR_CODE,
    INVALID_DATA_CODE,
    error_detail,
    install_unhandled_error_middleware,
    register_exception_handlers,
)

ORIGIN = "http://localhost:3000"


def _client_raising(exc: Exception) -> TestClient:
    app = FastAPI()
    install_unhandled_error_middleware(app)
    app.add_middleware(CORSMiddleware, allow_origins=[ORIGIN], allow_credentials=True)
    register_exception_handlers(app)

    @app.get("/boom")
    def boom():
        raise exc

    return TestClient(app, raise_server_exceptions=False)


def _pg_error(pgcode: str, primary: str, detail: str | None = None) -> Exception:
    orig = Exception(primary)
    orig.pgcode = pgcode
    orig.diag = SimpleNamespace(message_primary=primary, message_detail=detail)
    return orig


def test_unhandled_error_is_json_with_real_message_and_cors(monkeypatch):
    monkeypatch.setattr(errors, "_expose_raw_errors", lambda: True)

    response = _client_raising(RuntimeError("model exploded")).get(
        "/boom", headers={"Origin": ORIGIN}
    )

    assert response.status_code == 500
    body = response.json()
    assert body["code"] == INTERNAL_ERROR_CODE
    assert "RuntimeError: model exploded" in body["detail"]
    assert body["error_id"]
    # Without this header the browser hides the response entirely.
    assert response.headers["access-control-allow-origin"] == ORIGIN


def test_unhandled_error_hides_internals_by_default(monkeypatch):
    monkeypatch.setattr(errors, "_expose_raw_errors", lambda: False)

    response = _client_raising(RuntimeError("secret path /etc/x")).get("/boom")

    assert response.status_code == 500
    body = response.json()
    assert body["detail"] == "Internal server error"
    assert body["error_id"]


def test_unhandled_error_is_logged_with_traceback(monkeypatch, caplog):
    monkeypatch.setattr(errors, "_expose_raw_errors", lambda: True)

    with caplog.at_level("ERROR", logger="ksl.errors"):
        response = _client_raising(RuntimeError("model exploded")).get("/boom")

    record = next(r for r in caplog.records if "Unhandled error" in r.getMessage())
    assert response.json()["error_id"] in record.getMessage()
    assert record.exc_info is not None


@pytest.mark.parametrize(
    ("pgcode", "expected_status", "expected_code"),
    [
        ("23505", 409, CONFLICT_CODE),
        ("23503", 409, CONFLICT_CODE),
        ("23502", 400, INVALID_DATA_CODE),
        ("23514", 400, INVALID_DATA_CODE),
    ],
)
def test_constraint_violations_carry_the_database_message(pgcode, expected_status, expected_code):
    orig = _pg_error(
        pgcode,
        'duplicate key value violates unique constraint "uq_word"',
        "Key (word_kh)=(x) already exists.",
    )

    response = _client_raising(IntegrityError("INSERT", {}, orig)).get("/boom")

    assert response.status_code == expected_status
    body = response.json()
    assert body["code"] == expected_code
    assert "Key (word_kh)=(x) already exists." in body["detail"]
    # The SQL statement itself must not leak.
    assert "INSERT" not in body["detail"]


def test_data_error_is_a_400():
    orig = _pg_error("22001", "value too long for type character varying(50)")

    response = _client_raising(DataError("INSERT", {}, orig)).get("/boom")

    assert response.status_code == 400
    assert response.json()["code"] == INVALID_DATA_CODE
    assert "value too long" in response.json()["detail"]


def test_error_detail_appends_real_error_only_when_debugging(monkeypatch):
    monkeypatch.setattr(errors, "_expose_raw_errors", lambda: True)
    assert error_detail(ValueError("bad shape"), "Prediction failed") == (
        "Prediction failed: ValueError: bad shape"
    )

    monkeypatch.setattr(errors, "_expose_raw_errors", lambda: False)
    assert error_detail(ValueError("bad shape"), "Prediction failed") == "Prediction failed"
