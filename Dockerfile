# Build from the repository root (the directory containing this Dockerfile).
# Render must use "." as the Docker build context so backend/ is available to COPY.
FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1 \
    BATCHNOTES_BACKEND_DIR=/app

WORKDIR /app

# Install Python dependencies separately to make Docker layer caching effective.
COPY backend/requirements.txt /app/requirements.txt
RUN python -m pip install --upgrade pip && \
    python -m pip install --no-cache-dir -r /app/requirements.txt && \
    python -m pip check

# Copy only the FastAPI application; frontend assets are built/deployed separately.
COPY backend/app/ /app/app/

# Create runtime directories and the unprivileged application user.
RUN mkdir -p /app/data /app/uploads && \
    useradd --system --uid 10001 --create-home --home-dir /home/batchnotes batchnotes

# Fail the image build early if imports or application initialization are broken.
# Importing app.main initializes SQLite, so do the ownership change AFTER this step.
RUN python -c "from app.main import app; print('BatchNotes FastAPI import OK:', app.title)" && \
    chown -R batchnotes:batchnotes /app

USER batchnotes

EXPOSE 8000

# Render injects PORT. Bind on all interfaces and use exec so Uvicorn receives signals.
CMD ["sh", "-c", "exec python -m uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
