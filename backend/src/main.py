from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
import logging
import os
import time
from dotenv import load_dotenv

# Load environment variables FIRST before importing routers
load_dotenv()

from .core.logging_config import configure_logging

configure_logging()

from .api.router import router as api_router
from .core.config import settings
from .core.errors import install_unhandled_error_middleware, register_exception_handlers
from .db.session import check_database

logger = logging.getLogger("ksl.timing")

# Disable interactive API docs (Swagger UI, ReDoc, OpenAPI schema) in production
# to avoid exposing the full API surface to unauthenticated visitors.
_is_prod = settings.environment.lower() in {"production", "prod"}
app = FastAPI(
    title=settings.app_title,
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

# Configure CORS-must be added before mounting static files so that
# cross-origin requests to /data_set/... (video/image assets) also receive
# the appropriate Access-Control-Allow-Origin headers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

# Include routes
app.include_router(api_router)

# Serve local dataset files for browser previews (e.g., /data_set/...png)
_BACKEND_DIR = os.path.dirname(os.path.dirname(__file__))
_REPO_ROOT_DIR = os.path.dirname(_BACKEND_DIR)
_DATASET_DIR = os.path.join(_REPO_ROOT_DIR, "data_set")
if os.path.isdir(_DATASET_DIR):
    app.mount("/data_set", StaticFiles(directory=_DATASET_DIR), name="data_set")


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
