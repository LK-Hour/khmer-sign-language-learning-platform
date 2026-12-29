import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
import logging
import os
import time
from dotenv import load_dotenv

# Load environment variables FIRST before importing routers
load_dotenv()

from .core.logging_config import configure_logging

configure_logging()

from .api.router import router as api_router
from .core.body_limit import BodyLimitMiddleware
from .core.config import settings
from .core.errors import install_unhandled_error_middleware, register_exception_handlers
from .db.session import check_database
from .services.word_detection.contribution_trash_service import run_trash_purge_loop

logger = logging.getLogger("ksl.timing")

# Disable interactive API docs (Swagger UI, ReDoc, OpenAPI schema) in production
# to avoid exposing the full API surface to unauthenticated visitors.
_is_prod = settings.environment.lower() in {"production", "prod"}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Background job: hard-delete rejected contributions that have been in
    # the trash longer than the retention window.
    purge_task = (
        asyncio.create_task(run_trash_purge_loop())
        if settings.contribution_trash_purge_enabled
        else None
    )
    yield
    if purge_task is not None:
        purge_task.cancel()
        with suppress(asyncio.CancelledError):
            await purge_task


app = FastAPI(
    title=settings.app_title,
    lifespan=lifespan,
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
)


@app.middleware("http")
async def timing_middleware(request: Request, call_next):
    """Log response time for API requests (skip static files)."""
    path = request.url.path
    if path.startswith("/api/"):
        start = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - start) * 1000
        # Only log slow requests (>100ms) to reduce noise
        if elapsed_ms > 100:
            logger.warning("SLOW %s %s-%.0fms", request.method, path, elapsed_ms)
        else:
            logger.info("%s %s-%.0fms", request.method, path, elapsed_ms)
        response.headers["X-Response-Time"] = f"{elapsed_ms:.0f}ms"
        return response
    return await call_next(request)

# Turn unexpected exceptions into a JSON 500. Installed before CORS so the
# response still carries CORS headers and the browser can read the message.
install_unhandled_error_middleware(app)

# Refuse oversized bodies before anything reads them. Outside the middleware
# above so it wraps every reader, and inside CORS so the browser sees the 413.
app.add_middleware(BodyLimitMiddleware)

# Configure CORS-must be added before mounting static files so that
# cross-origin requests to /data_set/... (video/image assets) also receive
# the appropriate Access-Control-Allow-Origin headers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # Let the admin UI read download metadata (contribution ZIP export).
    expose_headers=["Content-Disposition", "X-Export-Video-Count", "X-Export-Missing-Count"],
)

# Outermost: refuse requests for a host name that is not ours.
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=settings.trusted_hosts, www_redirect=False
)

register_exception_handlers(app)

# Include routes
app.include_router(api_router)

# Media that anyone may see. Only these folders of data_set are public: the rest
# is training data. User recordings are private (see contribution_storage.py).
_BACKEND_DIR = os.path.dirname(os.path.dirname(__file__))
_REPO_ROOT_DIR = os.path.dirname(_BACKEND_DIR)
settings.media_upload_dir.mkdir(parents=True, exist_ok=True)
app.mount(
    "/data_set/media_uploads",
    StaticFiles(directory=settings.media_upload_dir),
    name="media_uploads",
)
_PRACTICE_IMAGES_DIR = os.path.join(_REPO_ROOT_DIR, "data_set", "finger_spelling_practice")
if os.path.isdir(_PRACTICE_IMAGES_DIR):
    app.mount(
        "/data_set/finger_spelling_practice",
        StaticFiles(directory=_PRACTICE_IMAGES_DIR),
        name="practice_images",
    )
# Curated lesson media (finger spelling images, word videos) seeded from dataset/.
_CURATED_DATASET_DIR = os.path.join(_REPO_ROOT_DIR, "dataset")
if os.path.isdir(_CURATED_DATASET_DIR):
    app.mount("/dataset", StaticFiles(directory=_CURATED_DATASET_DIR), name="dataset")


@app.get("/")
def read_root():
    return {"status": "Backend is running", "environment": settings.environment}


@app.get("/api/health")
def health_check():
    """Liveness plus database reachability; 503 when the database is down."""
    if not check_database():
        return JSONResponse(
            status_code=503,
            content={"status": "degraded", "database": "unavailable"},
        )
    return {"status": "ok", "database": "ok"}
