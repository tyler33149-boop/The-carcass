FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.11.32 /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY carcass ./carcass
COPY live ./live
COPY game ./game
COPY practice ./practice
ENV CARCASS_DATA_DIR=/data
VOLUME /data
EXPOSE 8787
CMD ["uv", "run", "--no-dev", "uvicorn", "carcass.app:app", "--host", "0.0.0.0", "--port", "8787"]
