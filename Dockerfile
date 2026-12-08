FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY backend/requirements.txt ./requirements.txt
RUN python -m pip install --upgrade pip && \
    pip install -r requirements.txt

COPY backend/app ./app

RUN mkdir -p /app/data /app/uploads && \
    useradd --create-home --uid 10001 appuser && \
    chown -R appuser:appuser /app

ENV BATCHNOTES_BACKEND_DIR=/app
EXPOSE 8000

USER appuser

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
