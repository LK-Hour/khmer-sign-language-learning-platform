#!/usr/bin/env python3
"""End-to-end checks for finger-spelling prediction pipeline."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

BASE = "http://localhost:8000"
FE = "http://localhost:3000"


# A guest is only an id that the browser makes up; there is no guest login.
GUEST_HEADERS = {"X-KSL-Guest-Id": "guest_smoke-test"}


def check(name: str, fn) -> None:
    fn()
    print(f"PASS {name}")


def main() -> int:
    failures: list[tuple[str, str]] = []

    def run(name: str, fn) -> None:
        try:
            check(name, fn)
        except Exception as exc:  # noqa: BLE001
            failures.append((name, str(exc)))
            print(f"FAIL {name}: {exc}")

    def test_lesson_detail() -> None:
        with urllib.request.urlopen(f"{BASE}/api/finger_spelling/lessons/1", timeout=15) as resp:
            data = json.loads(resp.read().decode())
        assert data.get("imageUrl"), "lesson missing imageUrl"
        print("  lesson 1 has imageUrl")

    def test_predict() -> None:
        features = [0.1] * 63 + [0.2] * 63
        body = json.dumps({"features": features, "handedness": "Right"}).encode()
        req = urllib.request.Request(
            f"{BASE}/api/finger_spelling/practice/predict/features",
            data=body,
            method="POST",
            headers={
                **GUEST_HEADERS,
                "Content-Type": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.loads(resp.read().decode())
        assert "match_confidence" in data
        assert "predicted_class_index" in data
        print(
            f"  class={data['predicted_class_index']} "
            f"confidence={data['match_confidence']:.2f}%"
        )

    def test_bad_features() -> None:
        body = json.dumps({"features": [0.0] * 10}).encode()
        req = urllib.request.Request(
            f"{BASE}/api/finger_spelling/practice/predict/features",
            data=body,
            method="POST",
            headers={
                **GUEST_HEADERS,
                "Content-Type": "application/json",
            },
        )
        try:
            urllib.request.urlopen(req, timeout=15)
            raise AssertionError("expected HTTP 422 for short feature vector")
        except urllib.error.HTTPError as exc:
            assert exc.code == 422, f"expected 422, got {exc.code}"

    def test_frontend() -> None:
        fe_base = os.environ.get("FE_BASE", "http://127.0.0.1:3002")
        for path in ("/en/finger-spelling/lessons/1", "/models/hand_landmarker.task"):
            with urllib.request.urlopen(f"{fe_base}{path}", timeout=90) as resp:
                assert resp.status == 200
                chunk = resp.read(8192)
            print(f"  {path} -> 200 ({len(chunk)}+ bytes)")

    print("=== Prediction pipeline integration test ===")

    run("backend lesson detail", test_lesson_detail)
    run("backend predict/features (126 keypoints)", test_predict)
    run("backend predict rejects invalid payload", test_bad_features)
    run("frontend lesson page + MediaPipe model asset", test_frontend)

    print("---")
    if failures:
        print(f"FAILED {len(failures)} check(s)")
        for name, err in failures:
            print(f"  - {name}: {err}")
        return 1

    print("ALL CHECKS PASSED (100%)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
