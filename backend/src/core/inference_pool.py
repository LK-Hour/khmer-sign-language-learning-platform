"""Small, bounded thread pools for model predictions.

Predictions are CPU work. Running them in the shared thread pool lets a burst
occupy every thread that ordinary requests need, and an unbounded queue keeps
all waiting inputs in memory. Here at most ``workers`` run and ``queue_size``
wait; anything beyond that is refused at once with :class:`InferenceBusy`.
"""

from __future__ import annotations

import asyncio
import threading
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from typing import Any, TypeVar

T = TypeVar("T")

BUSY_DETAIL = "The server is busy. Please try again."


class InferenceBusy(Exception):
    """Every worker is running and the waiting line is full."""


class InferencePool:
    def __init__(self, workers: int = 2, queue_size: int = 32) -> None:
        self._executor = ThreadPoolExecutor(workers, thread_name_prefix="inference")
        self._slots = threading.BoundedSemaphore(workers + queue_size)

    def _submit(self, fn: Callable[..., T], *args: Any, **kwargs: Any) -> Future[T]:
        if not self._slots.acquire(blocking=False):
            raise InferenceBusy(BUSY_DETAIL)
        try:
            future = self._executor.submit(fn, *args, **kwargs)
        except BaseException:
            self._slots.release()
            raise
        future.add_done_callback(lambda _: self._slots.release())
        return future

    async def run(self, fn: Callable[..., T], *args: Any, **kwargs: Any) -> T:
        """For ``async`` code: the event loop stays free while waiting."""
        return await asyncio.wrap_future(self._submit(fn, *args, **kwargs))

    def run_blocking(self, fn: Callable[..., T], *args: Any, **kwargs: Any) -> T:
        """For plain ``def`` routes, which already run in a worker thread."""
        return self._submit(fn, *args, **kwargs).result()


# Word signs: about 100 ms of CPU and a large input each, so the line is short.
sign_inference_pool = InferencePool(workers=2, queue_size=32)

# Finger and sentence frames: about 0.1 ms and 126 numbers each. A separate lane
# keeps them from waiting behind signs. Each socket has at most one prediction
# in progress, so this line is longer than WS_MAX_CONNECTIONS (200) and a whole
# class streaming at once is never told "busy".
hand_inference_pool = InferencePool(workers=1, queue_size=256)
