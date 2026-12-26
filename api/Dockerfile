# build context: repo root (docker-compose.yml)
FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a

ARG VANCOBAYES_GIT_SHA=unknown
# single-thread blas: engine matrices are tiny, extra threads only burn cpu (REQ-049)
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 \
    VANCOBAYES_DB=/data/vancobayes.db VANCOBAYES_GIT_SHA=${VANCOBAYES_GIT_SHA}
WORKDIR /app

COPY pyproject.toml requirements.lock ./
COPY vancobayes ./vancobayes
COPY api ./api
# /data owned by app: named volume inherits it on first mount (sqlite db, wal files)
RUN pip install --no-cache-dir -c requirements.lock . \
    && useradd --system --no-create-home app \
    && mkdir -p /data && chown app:app /data && chmod 700 /data

USER app
VOLUME /data
EXPOSE 8000
# --no-proxy-headers: request.client is the real tcp peer; api reads nginx's X-Real-IP itself, only from
# VANCOBAYES_TRUSTED_PROXIES (forwarded headers are never trusted wholesale)
CMD ["uvicorn", "api.app:app", "--host", "0.0.0.0", "--port", "8000", "--no-proxy-headers"]
