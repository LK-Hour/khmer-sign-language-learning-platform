"""Application logging setup.

Without this the root logger has no handler: ``logger.info`` calls are dropped
and warnings/errors reach the terminal as bare text with no timestamp, level or
logger name. Uvicorn's own loggers do not propagate, so access logs are not
duplicated.
"""

from __future__ import annotations

import logging
import os

LOG_FORMAT = "%(asctime)s %(levelname)-8s [%(name)s] %(message)s"


def configure_logging() -> None:
    """Attach a formatted stderr handler to the root logger (idempotent)."""
    level_name = os.getenv("LOG_LEVEL", "INFO").upper()
    level = getattr(logging, level_name, logging.INFO)
    root = logging.getLogger()
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter(LOG_FORMAT))
        root.addHandler(handler)
    root.setLevel(level)
