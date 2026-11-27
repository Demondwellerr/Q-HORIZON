FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

RUN useradd --create-home --uid 10001 qhorizon
COPY --chown=qhorizon:qhorizon . .
USER qhorizon

EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn qhorizon.api:app --host 0.0.0.0 --port 8000"]
