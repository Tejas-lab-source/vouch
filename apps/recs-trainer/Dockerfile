# syntax=docker/dockerfile:1
# The nightly recommendation trainer (Phase 17, R5, ADR 0061): a Render cron job.
ARG PYTHON_IMAGE=python:3.12-slim
FROM ${PYTHON_IMAGE}
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install --require-virtualenv=false -r requirements.txt \
    && useradd --system --uid 10001 trainer
COPY src ./src
ENV PYTHONPATH=/app/src
USER trainer
CMD ["python", "-m", "recs_trainer", "train"]
