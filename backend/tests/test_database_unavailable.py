"""Database outages must surface as a 503 with a stable code, not a bare 500."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

import src.main as main_module
from src.core.errors import DATABASE_UNAVAILABLE_CODE, register_exception_handlers


def _client_raising(exc: Exception) -> TestClient:
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/boom")
    def boom():
        raise exc

    return TestClient(app, raise_server_exceptions=False)


@pytest.mark.parametrize(
    "exc",
    [
        OperationalError("SELECT 1", {}, Exception("connection refused")),
        InterfaceError("SELECT 1", {}, Exception("connection closed")),
        PoolTimeoutError("QueuePool limit reached"),
    ],
)
def test_connectivity_errors_return_503(exc):
    response = _client_raising(exc).get("/boom")

    assert response.status_code == 503
    assert response.json()["code"] == DATABASE_UNAVAILABLE_CODE
    assert response.headers["Retry-After"]


def test_data_errors_are_not_reported_as_outage():
    exc = IntegrityError("INSERT", {}, Exception("duplicate key"))

    response = _client_raising(exc).get("/boom")

    assert response.status_code == 409
    assert response.json()["code"] != DATABASE_UNAVAILABLE_CODE


def test_health_reports_ok_when_database_is_up(monkeypatch):
    monkeypatch.setattr(main_module, "check_database", lambda: True)

    response = TestClient(main_module.app).get("/api/health")

    assert response.status_code == 200
    assert response.json()["database"] == "ok"


def test_health_reports_503_when_database_is_down(monkeypatch):
    monkeypatch.setattr(main_module, "check_database", lambda: False)

    response = TestClient(main_module.app).get("/api/health")

    assert response.status_code == 503
    assert response.json()["database"] == "unavailable"
