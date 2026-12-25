"""Phase 2 limits: body size, prediction input, quiz grading and WebSocket guards."""

from __future__ import annotations

import json
import threading
import time
import uuid

import pytest
from fastapi import FastAPI, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from src.core import inference_pool as pool_module
from src.core import ws_guard
from src.core.body_limit import DEFAULT_LIMIT, KB, MB
from src.core.config import settings
from src.core.errors import register_exception_handlers
from src.core.inference_pool import InferenceBusy, InferencePool
from src.main import app as main_app
from src.models.finger_spelling import (
    FingerChapter,
    FingerExercise,
    FingerExerciseOption,
    FingerExerciseType,
    FingerLesson,
    FingerUnit,
)
from src.utils.guest_id import is_valid_guest_id
from src.utils.jwt_utils import create_access_token

GUEST = {"X-KSL-Guest-Id": f"guest_{uuid.uuid4()}"}
FINGER_REST = "/api/finger_spelling/practice/predict/features"
SENTENCE_REST = "/api/sentence_spelling/predict/features"
WORD_REST = "/api/word_detection/practice/predict/sign"
FINGER_WS = "/api/finger_spelling/ws/predict"
SENTENCE_WS = "/api/sentence_spelling/ws/predict"
WORD_WS = "/api/word_detection/ws/predict"
ORIGIN = {"Origin": "http://localhost:3000"}


# ------------------------------------------------------------------ body size
def _chunks(total: int, size: int = 64 * KB):
    for _ in range(total // size + 1):
        yield b"x" * size


def _assert_413(response):
    assert response.status_code == 413
    assert response.json() == {"detail": "Request body too large", "code": "body_too_large"}


def test_declared_body_over_the_default_is_refused_and_readable_by_the_browser(client):
    response = client.post(
        "/api/auth/login/email", content=b"x" * (DEFAULT_LIMIT + 1), headers=ORIGIN
    )
    _assert_413(response)
    assert response.headers["access-control-allow-origin"] == ORIGIN["Origin"]


@pytest.mark.parametrize("path,content_type", [
    ("/api/auth/login/email", "application/json"),
    ("/api/auth/login/email", "multipart/form-data; boundary=a"),
    ("/api/admin/media", "multipart/form-data; boundary=a"),
])
def test_chunked_body_without_a_length_is_stopped(client, path, content_type):
    headers = ORIGIN | {"Content-Type": content_type}
    response = client.post(path, content=_chunks(5 * MB), headers=headers)
    _assert_413(response)
    assert response.headers["access-control-allow-origin"] == ORIGIN["Origin"]


def test_an_endless_body_is_not_read_past_the_limit():
    """Drive the middleware directly: the test client reads generators eagerly."""
    import asyncio

    from src.core.body_limit import BodyLimitMiddleware

    reads, sent = 0, []

    async def receive():
        nonlocal reads
        reads += 1
        return {"type": "http.request", "body": b"x" * 100, "more_body": True}

    async def send(message):
        sent.append(message)

    async def greedy(_scope, receive, send):
        while (await receive())["type"] != "http.disconnect":
            pass
        assert (await receive())["type"] == "http.disconnect"  # stays disconnected
        await send({"type": "http.response.start", "status": 500, "headers": []})
        await send({"type": "http.response.body", "body": b"the app's own error"})

    scope = {"type": "http", "method": "POST", "path": "/", "headers": []}
    asyncio.run(BodyLimitMiddleware(greedy, default_limit=1000)(scope, receive, send))
    assert reads == 11
    assert [m.get("status") for m in sent] == [413, None]


def test_understated_content_length_is_still_counted(client):
    response = client.post(
        "/api/auth/login/email", content=_chunks(1 * MB), headers={"Content-Length": "10"}
    )
    _assert_413(response)


@pytest.mark.parametrize("length", ["-1", "abc", "9" * 5000])
def test_malformed_content_length_is_refused(client, length):
    response = client.post(
        "/api/auth/login/email", content=b"{}", headers={"Content-Length": length}
    )
    _assert_413(response)


def test_body_exactly_at_the_limit_reaches_the_route(client):
    body = b'{"email": "' + b"x" * (DEFAULT_LIMIT - 13) + b'"}'
    assert len(body) == DEFAULT_LIMIT
    assert client.post("/api/auth/login/email", content=body).status_code == 422


def test_media_upload_needs_a_signed_token_for_the_large_limit(client):
    files = {"file": ("a.mp4", b"x" * (1 * MB), "video/mp4")}
    _assert_413(client.post("/api/admin/media", files=files))
    _assert_413(client.post("/api/admin/media", files=files, headers={"Authorization": "Bearer no"}))
    token = create_access_token({"sub": str(uuid.uuid4())})
    response = client.post(
        "/api/admin/media", files=files, headers={"Authorization": f"Bearer {token}"}
    )
    assert response.status_code == 401  # read in full, then refused by the login check


def test_contribution_upload_limit(client):
    def post(size):
        return client.post(
            "/api/word_detection/contributions",
            files={"video": ("a.webm", b"x" * size, "video/webm")},
            data={"word": f"missing-{uuid.uuid4()}"},
            headers=GUEST,
        )

    assert post(9 * MB).status_code == 404  # accepted size, unknown word
    _assert_413(post(12 * MB))


# ----------------------------------------------------------- prediction input
@pytest.mark.parametrize("url", [FINGER_REST, SENTENCE_REST])
def test_hand_feature_counts(client, url):
    def status_for(count):
        return client.post(url, json={"features": [0.1] * count}, headers=GUEST).status_code

    assert [status_for(n) for n in (126, 127)] == [200, 200]
    assert [status_for(n) for n in (0, 125, 128, 5000)] == [422] * 4


@pytest.mark.parametrize("bad", ["NaN", "Infinity", "-Infinity", "1e999", "1e300"])
def test_non_finite_and_huge_values_are_refused(client, bad):
    values = ", ".join([bad] + ["0.1"] * 125)
    body = f'{{"features": [{values}]}}'
    assert client.post(FINGER_REST, content=body, headers=GUEST).status_code == 422
    frame = "[" + ", ".join([bad] + ["0.1"] * 257) + "]"
    body = f'{{"frames": [{", ".join([frame] * 12)}]}}'
    assert client.post(WORD_REST, content=body, headers=GUEST).status_code == 422


def test_sign_frames_must_have_258_values(client):
    for width in (0, 257, 259):
        body = {"frames": [[0.1] * width] * 20}
        assert client.post(WORD_REST, json=body, headers=GUEST).status_code == 422


def test_long_labels_are_refused(client):
    body = {"features": [0.1] * 126, "target_label": "x" * 101}
    assert client.post(FINGER_REST, json=body, headers=GUEST).status_code == 422


def test_validation_reply_is_short_and_never_repeats_the_input(client):
    secret = "do-not-echo-me"
    response = client.post(FINGER_REST, json={"features": [secret] * 126}, headers=GUEST)
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert 1 <= len(detail) <= 5
    assert all(set(error) == {"type", "loc", "msg"} for error in detail)
    assert secret not in response.text and len(response.content) < 2 * KB


@pytest.mark.parametrize("guest_id,valid", [
    ("guest_ssr", True),
    (f"guest_{uuid.uuid4()}", True),
    ("guest_1766650000000_k3j9x2ab", True),
    ("guest_", False),
    ("guest_" + "a" * 65, False),
    ("guest_a\nINFO forged log line", False),
    ("guest_a\n", False),
    ("admin", False),
    ("", False),
    (None, False),
])
def test_guest_id_rule(guest_id, valid):
    assert is_valid_guest_id(guest_id) is valid


def test_rest_routes_use_the_guest_id_rule(client):
    for url in (FINGER_REST, SENTENCE_REST):
        body = {"features": [0.1] * 126}
        bad = {"X-KSL-Guest-Id": "guest_" + "a" * 65}
        assert client.post(url, json=body, headers=bad).status_code == 401


# --------------------------------------------------------------- quiz grading
@pytest.fixture
def quiz(db):
    unit = FingerUnit(name_en="Limits", name_kh="Limits", order_index=999)
    chapter = FingerChapter(unit=unit, name_en="Limits", name_kh="Limits")
    lesson = FingerLesson(chapter=chapter, name_en="Limits", name_kh="Limits")
    db.add(lesson)
    db.flush()
    exercises = []
    for index in range(26):
        exercise = FingerExercise(
            unit_id=unit.id,
            lesson_id=lesson.id,
            exercise_type=(
                FingerExerciseType.MATCHING if index == 0 else FingerExerciseType.MULTIPLE_CHOICE
            ),
            question_en=f"Q{index}",
            question_kh=f"Q{index}",
            order_index=index,
        )
        exercise.options = [
            FingerExerciseOption(option_text_en=str(n), option_text_kh=str(n),
                                 is_correct=index == 0 or n == 0, order_index=n)
            for n in range(4)
        ]
        db.add(exercise)
        exercises.append(exercise)
    db.flush()
    return unit, exercises


def _answers(exercises):
    result = []
    for exercise in exercises:
        ids = [option.id for option in exercise.options]
        if exercise.exercise_type == FingerExerciseType.MATCHING:
            result.append({"exercise_id": exercise.id, "matching_pairs": {str(i): i for i in ids}})
        else:
            right = next(option.id for option in exercise.options if option.is_correct)
            result.append({"exercise_id": exercise.id, "selected_option_ids": [right]})
    return result


def _grade(client, unit, question_ids, answers):
    return client.post(
        f"/api/finger_spelling/units/{unit.id}/exercise/guest/grade",
        json={"attempt_id": str(uuid.uuid4()), "question_ids": question_ids, "answers": answers},
    )


def test_a_full_25_question_quiz_is_graded(client, quiz):
    unit, exercises = quiz
    chosen = exercises[:25]
    response = _grade(client, unit, [e.id for e in chosen], _answers(chosen))
    assert response.status_code == 200
    body = response.json()
    assert body["score"] == body["max_score"] == 25
    pairs = body["per_question_results"][0]["matching_pairs"]
    assert pairs == {str(o.id): o.id for o in chosen[0].options}


def test_repeated_or_excess_quiz_input_is_refused(client, quiz):
    unit, exercises = quiz
    first, ids = exercises[1], [e.id for e in exercises]
    answer = _answers([first])[0]
    many = list(range(1, 22))
    assert _grade(client, unit, [first.id, first.id], [answer]).status_code == 422
    assert _grade(client, unit, ids, []).status_code == 422  # 26 questions
    assert _grade(client, unit, [first.id], [answer, answer]).status_code == 422
    assert _grade(client, unit, [first.id], [answer | {"selected_option_ids": many}]).status_code == 422
    pairs = {str(n): n for n in many}
    assert _grade(client, unit, [first.id], [answer | {"matching_pairs": pairs}]).status_code == 422


def test_signed_in_submit_has_the_same_limits(client, quiz, auth_headers):
    unit, exercises = quiz
    url = f"/api/finger_spelling/units/{unit.id}/exercise/submit"
    body = {"attempt_id": str(uuid.uuid4()), "question_ids": [exercises[0].id] * 2, "answers": []}
    assert client.post(url, json=body, headers=auth_headers).status_code == 422


def test_grading_service_refuses_repeats_on_its_own(db, quiz):
    from fastapi import HTTPException

    from src.services.finger_spelling.finger_exercise_attempt_service import (
        FingerExerciseAttemptService,
    )

    unit, exercises = quiz
    with pytest.raises(HTTPException) as refused:
        FingerExerciseAttemptService(db).grade_guest_exercise(
            unit.id, uuid.uuid4(), [exercises[0].id] * 2, []
        )
    assert refused.value.status_code == 422


# ------------------------------------------------------------- inference pool
def test_inference_pool_refuses_work_beyond_its_queue():
    pool = InferencePool(workers=1, queue_size=1)
    release = threading.Event()
    running = pool._submit(release.wait, 10)
    waiting = pool._submit(lambda: "done")
    with pytest.raises(InferenceBusy):
        pool.run_blocking(lambda: None)
    release.set()
    assert running.result(5) and waiting.result(5) == "done"
    # Slots come back, also after a failure.
    for _ in range(5):
        with pytest.raises(ZeroDivisionError):
            pool.run_blocking(lambda: 1 / 0)
    assert pool.run_blocking(lambda: 7) == 7


def _always_busy(monkeypatch):
    def refuse(*_args, **_kwargs):
        raise InferenceBusy(pool_module.BUSY_DETAIL)

    monkeypatch.setattr(pool_module.sign_inference_pool, "_submit", refuse)


def test_a_full_house_of_hand_sockets_is_never_busy():
    pool = pool_module.hand_inference_pool
    gate = threading.Event()
    waiting = [pool._submit(gate.wait, 10) for _ in range(settings.ws_max_connections)]
    gate.set()
    assert all(future.result(5) for future in waiting)


def test_busy_replies(client, monkeypatch):
    _always_busy(monkeypatch)
    frames = [[0.1] * 258] * 20
    response = client.post(WORD_REST, json={"frames": frames}, headers=GUEST)
    assert response.status_code == 503 and response.headers["retry-after"] == "2"
    with _login(client, WORD_WS) as ws:
        for request_id in range(5):  # busy is not the client's fault: never closes
            ws.send_json({"type": "predict_sign", "frames": frames,
                          "requestId": request_id, "attemptId": 3})
            reply = ws.receive_json()
            assert reply["type"] == "error" and reply["message"] == pool_module.BUSY_DETAIL
            assert reply["requestId"] == request_id and reply["attemptId"] == 3


# ----------------------------------------------------------------- WebSockets
ALL_SOCKETS = pytest.mark.parametrize("url", [FINGER_WS, SENTENCE_WS, WORD_WS])


class _login:
    """Open a socket and sign in as a guest."""

    def __init__(self, client, url):
        self._session = client.websocket_connect(url)

    def __enter__(self):
        ws = self._session.__enter__()
        ws.send_json({"type": "auth", "guestId": "guest_ws"})
        assert ws.receive_json() == {"type": "auth_ok"}
        return ws

    def __exit__(self, *exc):
        return self._session.__exit__(*exc)


def _assert_closed(ws, code):
    with pytest.raises(WebSocketDisconnect) as closed:
        ws.receive_json()
    assert closed.value.code == code


@pytest.mark.parametrize("url", [FINGER_WS, SENTENCE_WS])
def test_hand_socket_predicts(client, url):
    with _login(client, url) as ws:
        ws.send_json({"type": "predict", "features": [0.1] * 126, "handedness": "Right"})
        reply = ws.receive_json()
        assert reply["type"] == "prediction" and reply["handedness"] == "Right"
        assert reply["targetLabel"] is None and reply["labelMatches"] is None
        ws.send_json({"type": "predict_label_match", "features": [0.1] * 126, "targetLabel": "ក"})
        reply = ws.receive_json()
        assert reply["targetLabel"] == "ក" and isinstance(reply["labelMatches"], bool)


@ALL_SOCKETS
def test_three_invalid_messages_close_the_socket(client, url):
    with _login(client, url) as ws:
        for raw in ("[1, 2]", "[" * 3000, '{"type": "nope-secret"}'):
            ws.send_text(raw)
            reply = ws.receive_json()
            assert reply["type"] == "error" and "secret" not in reply["message"]
            assert len(reply["message"]) < 100
        _assert_closed(ws, 1008)


def test_a_valid_message_resets_the_invalid_count(client):
    with _login(client, FINGER_WS) as ws:
        for _ in range(3):
            for _ in range(2):
                ws.send_text("not json")
                assert ws.receive_json()["message"] == "Invalid JSON"
            ws.send_json({"type": "predict", "features": [0.1] * 126})
            assert ws.receive_json()["type"] == "prediction"


@pytest.mark.parametrize("message", [
    {"features": [0.1] * 125},
    {"features": ["secret"] * 126},
    {"features": [0.1] * 126, "targetLabel": "secret" * 30},
])
def test_invalid_predict_messages_get_a_fixed_reply(client, message):
    with _login(client, FINGER_WS) as ws:
        ws.send_json({"type": "predict"} | message)
        assert ws.receive_json()["message"] == "Invalid predict message"


def test_nan_is_not_json(client):
    with _login(client, FINGER_WS) as ws:
        ws.send_text('{"type": "predict", "features": [' + ", ".join(["NaN"] * 126) + "]}")
        assert ws.receive_json()["message"] == "Invalid JSON"


def test_binary_messages_are_refused(client):
    with _login(client, FINGER_WS) as ws:
        ws.send_bytes(b"\x00")
        assert ws.receive_json()["message"] == "Expected a text message"


def test_word_errors_echo_only_plain_request_ids(client):
    with _login(client, WORD_WS) as ws:
        ws.send_json({"type": "predict_sign", "frames": [], "requestId": 5, "attemptId": {"a": 1}})
        reply = ws.receive_json()
        assert reply["requestId"] == 5 and reply["attemptId"] is None


@ALL_SOCKETS
def test_large_message_before_login_closes(client, url):
    with client.websocket_connect(url) as ws:
        ws.send_text("x" * (4 * KB + 1))
        _assert_closed(ws, 1009)


@pytest.mark.parametrize("url,limit", [
    (FINGER_WS, 16 * KB), (SENTENCE_WS, 16 * KB), (WORD_WS, 1 * MB),
])
def test_large_message_after_login_closes(client, url, limit):
    with _login(client, url) as ws:
        ws.send_text("x" * (limit + 1))
        _assert_closed(ws, 1009)


def test_the_largest_real_sign_fits(client):
    frames = [[-1.2345] * 258] * 240  # the longest number the browser sends, 240 frames
    raw = json.dumps({"type": "predict_sign", "frames": frames, "requestId": 1})
    assert len(raw) < ws_guard.SIGN_MESSAGE_LIMIT
    with _login(client, WORD_WS) as ws:
        ws.send_text(raw)
        assert ws.receive_json()["type"] == "sign_prediction"


def test_only_one_login_per_socket(client):
    with _login(client, FINGER_WS) as ws:
        ws.send_json({"type": "auth", "guestId": "guest_other"})
        assert ws.receive_json()["message"] == "Already authenticated"


@pytest.mark.parametrize("auth", [
    {"guestId": "guest_a\nforged"}, {"guestId": "someone"}, {"token": "wrong"}, {},
])
def test_bad_logins_are_refused_and_counted(client, auth):
    with client.websocket_connect(FINGER_WS) as ws:
        for _ in range(3):
            ws.send_json({"type": "auth"} | auth)
            assert ws.receive_json()["message"] == "Authentication required"
        _assert_closed(ws, 1008)


def test_database_outage_during_login_is_not_counted_as_misuse(client, monkeypatch):
    from sqlalchemy.exc import OperationalError

    def down(_token):
        raise OperationalError("select", {}, Exception("down"))

    monkeypatch.setattr(ws_guard, "_active_user_id", down)
    with client.websocket_connect(FINGER_WS) as ws:
        for _ in range(4):
            ws.send_json({"type": "auth", "token": "any"})
            assert "database" in ws.receive_json()["message"].lower()


def test_login_deadline(client, monkeypatch):
    monkeypatch.setattr(ws_guard, "LOGIN_TIMEOUT_SECONDS", 0.2)
    with client.websocket_connect(FINGER_WS) as ws:
        ws.send_json({"type": "predict", "features": [0.1] * 126})
        assert ws.receive_json()["message"] == "Send auth message first"
        _assert_closed(ws, ws_guard.WS_CLOSE_LOGIN_TIMEOUT)


def test_idle_sockets_close_with_a_code_the_clients_retry(client, monkeypatch):
    monkeypatch.setattr(ws_guard, "IDLE_TIMEOUT_SECONDS", 0.2)
    with _login(client, WORD_WS) as ws:
        _assert_closed(ws, ws_guard.WS_CLOSE_IDLE)
    assert ws_guard.WS_CLOSE_IDLE not in (1008, 1011)
    assert ws_guard.WS_CLOSE_LOGIN_TIMEOUT not in (1008, 1011)


@pytest.mark.parametrize("setting", ["ws_max_connections_per_ip", "ws_max_connections"])
def test_connection_caps_and_release(client, monkeypatch, setting):
    monkeypatch.setattr(settings, setting, 2)
    with _login(client, FINGER_WS), _login(client, WORD_WS):
        with pytest.raises(WebSocketDisconnect) as refused:  # shared across the tracks
            with client.websocket_connect(SENTENCE_WS):
                pass
        assert refused.value.code == 1013
    deadline = time.monotonic() + 5
    while ws_guard.connections._per_ip and time.monotonic() < deadline:
        time.sleep(0.01)
    assert not ws_guard.connections._per_ip
    with _login(client, SENTENCE_WS):
        pass


def test_the_event_loop_stays_free_during_a_prediction(client, monkeypatch):
    """A slow prediction on one socket must not delay another socket's login."""
    from src.api.routes.finger_spelling import finger_hand_predict_ws as finger

    started, release = threading.Event(), threading.Event()
    service = finger.get_hand_prediction_service()
    original = type(service).predict_from_features

    def slow(self, *args, **kwargs):
        started.set()
        release.wait(10)
        return original(self, *args, **kwargs)

    monkeypatch.setattr(type(service), "predict_from_features", slow)
    try:
        with _login(client, FINGER_WS) as ws:
            ws.send_json({"type": "predict", "features": [0.1] * 126})
            assert started.wait(5)
            with _login(client, SENTENCE_WS):
                assert not release.is_set()
            release.set()
            assert ws.receive_json()["type"] == "prediction"
    finally:
        release.set()


def test_cors_app_without_database_still_formats_validation_errors():
    app = FastAPI()
    app.add_middleware(CORSMiddleware, allow_origins=["*"])
    register_exception_handlers(app)

    @app.get("/n/{value}")
    def read(value: int) -> int:
        return value

    detail = TestClient(app).get("/n/abc").json()["detail"]
    assert detail[0]["loc"] == ["path", "value"] and "input" not in detail[0]


def test_body_limit_sits_between_cors_and_the_error_handler():
    names = [m.cls.__name__ for m in main_app.user_middleware]
    assert names.index("CORSMiddleware") < names.index("BodyLimitMiddleware")
    assert names[-1] == "BaseHTTPMiddleware"
