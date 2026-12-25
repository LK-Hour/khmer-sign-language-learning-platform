"""The one rule for guest ids, shared by the REST header and the WebSockets."""

from __future__ import annotations

import re

GUEST_ID_HEADER = "X-KSL-Guest-Id"

# The browser makes "guest_<uuid>" or "guest_<time>_<random>". No whitespace or
# newlines, so an id can never forge a log line.
_GUEST_ID = re.compile(r"guest_[A-Za-z0-9_-]{1,64}")


def is_valid_guest_id(guest_id: str | None) -> bool:
    return bool(guest_id) and _GUEST_ID.fullmatch(guest_id) is not None
