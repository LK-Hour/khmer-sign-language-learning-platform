# syntax=docker/dockerfile:1.7

FROM python:3.11-slim AS base

FROM base AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# No compiler toolchain: every pinned dependency resolves to a manylinux
# wheel, and psycopg2-binary bundles its own libpq. Adding build-essential
# back costs ~200 MB in this stage and a slow apt run on every cache miss.

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:${PATH}"

COPY backend/requirements.txt ./
# --no-compile skips .pyc generation; modules are byte-compiled lazily on first
# import instead.
RUN pip install --upgrade pip && \
    pip install --no-compile -r requirements.txt

# No ML framework is installed: every model runs on NumPy (finger/sentence
# spelling via h5py, word detection from .npz exports). pip + wheel (13 MB of
# installer tooling) have no runtime role. setuptools/pkg_resources stay:
# passlib/pwd.py imports pkg_resources at module level.
RUN rm -rf /opt/venv/lib/python*/site-packages/pip \
           /opt/venv/lib/python*/site-packages/wheel

FROM base AS runner

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:${PATH}" \
    APP_ENV=production

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    && rm -rf /var/lib/apt/lists/* && \
    addgroup --system app && adduser --system --ingroup app app

COPY --from=builder /opt/venv /opt/venv
COPY backend/alembic ./alembic
COPY backend/alembic.ini ./alembic.ini
COPY backend/src ./src
COPY backend/seed_data ./seed_data
COPY backend/scripts/create_admin.py ./scripts/create_admin.py

# Copy only the checkpoints the settings actually point at. The legacy
# finger-spelling MLP (v3 + its label encoder) and the older duplicate weights
# under backend/ml/models are superseded; .dockerignore keeps them out of the
# build context entirely.
COPY backend/ml/models/finger_spelling ./ml/models/finger_spelling
COPY backend/ml/models/sentence_spelling ./ml/models/sentence_spelling
# Word detection: only the NumPy exports (sign/*.npz); the retired Keras
# BiLSTM/GRU weights next to them are not needed.
COPY backend/ml/models/word_detection/sign ./ml/models/word_detection/sign

# Runtime write targets also default under /data_set, which the app user
# cannot create. Bind-mount or volume-mount /app/data in production so
# uploads do not accumulate in the container's writable layer.
ENV WORD_DETECTION_CONTRIBUTIONS_DIR=/app/data/word_detection_contributions \
    MEDIA_UPLOAD_DIR=/app/data/media_uploads
RUN mkdir -p /app/data/word_detection_contributions /app/data/media_uploads && \
    chown -R app:app /app/data

USER app

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/').read()"

# Set ALLOWED_HOSTS to the API's domain (required in production). Behind a proxy,
# also set FORWARDED_ALLOW_IPS to the proxy's address, or all visitors share one
# rate limit. Never "*": then anyone could fake their address.
# WebSocket flags: the largest real message (a 240-frame sign) is about 460 KB.
# Compression is off because a tiny compressed message can expand hugely.
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000", \
     "--ws-max-size", "1048576", "--ws-max-queue", "4", "--ws-per-message-deflate", "false"]
