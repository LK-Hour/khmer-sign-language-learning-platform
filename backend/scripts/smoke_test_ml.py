"""Quick local smoke test for finger-spelling API + ML predict."""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request

BASE = "http://localhost:8000"


# A guest is only an id that the browser makes up; there is no guest login.
GUEST_HEADERS = {"X-KSL-Guest-Id": "guest_smoke-test"}


def main() -> int:
    print("=== Backend smoke test ===")

    with urllib.request.urlopen(f"{BASE}/api/finger_spelling/units") as resp:
        units = json.loads(resp.read().decode())
    print(f"OK units: {len(units)}")

    req = urllib.request.Request(
        f"{BASE}/api/finger_spelling/practice/predict/status",
        headers={**GUEST_HEADERS},
    )
    with urllib.request.urlopen(req) as resp:
        status = json.loads(resp.read().decode())
    print(f"OK predict/status: {status}")

    body = json.dumps({"features": [0.0] * 126}).encode()
    req = urllib.request.Request(
        f"{BASE}/api/finger_spelling/practice/predict/features",
        data=body,
        method="POST",
        headers={
            **GUEST_HEADERS,
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(req) as resp:
        prediction = json.loads(resp.read().decode())
    print(
        "OK predict/features:",
        f"class={prediction['predicted_class_index']}",
        f"confidence={prediction['match_confidence']:.2f}%",
    )

    print("=== All tests passed ===")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except urllib.error.URLError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        raise SystemExit(1)
