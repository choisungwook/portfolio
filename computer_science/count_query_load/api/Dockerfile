FROM python:3.12-slim

WORKDIR /app
RUN pip install --no-cache-dir uv==0.13.15
COPY pyproject.toml .
RUN uv pip install --system --no-cache -r pyproject.toml
COPY app.py stats.py ./

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-access-log"]
