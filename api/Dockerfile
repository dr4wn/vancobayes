# build context: repo root (docker-compose.yml)
FROM python:3.12-slim

# single-thread blas: engine matrices are tiny, extra threads only burn cpu (REQ-049)
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
WORKDIR /app

COPY pyproject.toml requirements.lock ./
COPY vancobayes ./vancobayes
COPY api ./api
RUN pip install --no-cache-dir -c requirements.lock . \
    && useradd --system --no-create-home app

USER app
EXPOSE 8000
CMD ["uvicorn", "api.app:app", "--host", "0.0.0.0", "--port", "8000"]
