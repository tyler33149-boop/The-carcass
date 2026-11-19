"""All settings come from environment variables (or a .env file)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()


def _env(name: str, default: str) -> str:
    return os.environ.get(name, "").strip() or default


@dataclass
class Settings:
    api_key: str = field(default_factory=lambda: os.environ.get("OPENROUTER_API_KEY", ""))
    base_url: str = field(default_factory=lambda: _env("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"))

    # Model "weights" (tiers). Cheap models do routing, mid models do the bulk
    # work, the heavy model does QA and anything the mid tier fails.
    light_model: str = field(default_factory=lambda: _env("MODEL_LIGHT", "google/gemini-2.5-flash-lite"))
    mid_model: str = field(default_factory=lambda: _env("MODEL_MID", "google/gemini-2.5-flash"))
    heavy_model: str = field(default_factory=lambda: _env("MODEL_HEAVY", "anthropic/claude-sonnet-4.5"))
    # Must accept audio input (Gemini models on OpenRouter do).
    audio_model: str = field(default_factory=lambda: _env("MODEL_AUDIO", "google/gemini-2.5-flash"))

    data_dir: Path = field(default_factory=lambda: Path(_env("CARCASS_DATA", "data")))
    daily_budget_usd: float = field(default_factory=lambda: float(_env("DAILY_BUDGET_USD", "5")))
    max_job_cost_usd: float = field(default_factory=lambda: float(_env("MAX_JOB_COST_USD", "0.75")))
    qa_pass_score: int = field(default_factory=lambda: int(_env("QA_PASS_SCORE", "8")))
    max_revisions: int = field(default_factory=lambda: int(_env("MAX_REVISIONS", "2")))
    poll_seconds: int = field(default_factory=lambda: int(_env("POLL_SECONDS", "60")))

    # Manager -> you. ntfy.sh is a free push-notification app (iOS/Android):
    # pick a long random topic name and subscribe to it in the app.
    ntfy_topic: str = field(default_factory=lambda: os.environ.get("NTFY_TOPIC", ""))
    ntfy_server: str = field(default_factory=lambda: _env("NTFY_SERVER", "https://ntfy.sh"))

    @property
    def inbox(self) -> Path:
        return self.data_dir / "inbox"

    @property
    def outbox(self) -> Path:
        return self.data_dir / "outbox"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "carcass.db"

    def ensure_dirs(self) -> None:
        for p in (self.inbox, self.outbox, self.data_dir / "done"):
            p.mkdir(parents=True, exist_ok=True)
