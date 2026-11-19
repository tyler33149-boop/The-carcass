"""Thin OpenRouter client with cost tracking."""

from __future__ import annotations

import base64
import json
import re
import time
from dataclasses import dataclass
from pathlib import Path

import httpx

from .config import Settings


class BudgetExceeded(RuntimeError):
    pass


@dataclass
class Reply:
    text: str
    cost: float
    model: str


class LLM:
    def __init__(self, settings: Settings, spend_today: float = 0.0):
        self.s = settings
        self.spent = spend_today
        self.client = httpx.Client(
            base_url=settings.base_url,
            timeout=300,
            headers={
                "Authorization": f"Bearer {settings.api_key}",
                "X-Title": "carcass",
            },
        )

    def chat(self, model: str, system: str, user: str | list, max_tokens: int = 8000) -> Reply:
        if self.spent >= self.s.daily_budget_usd:
            raise BudgetExceeded(f"daily budget ${self.s.daily_budget_usd:.2f} reached")
        body = {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "max_tokens": max_tokens,
            "usage": {"include": True},
        }
        data = self._complete(body)
        text = data["choices"][0]["message"].get("content") or ""
        cost = float((data.get("usage") or {}).get("cost") or 0.0)
        self.spent += cost
        return Reply(text=text, cost=cost, model=data.get("model", model))

    def _complete(self, body: dict) -> dict:
        last_err: Exception | None = None
        for attempt in range(4):
            try:
                r = self.client.post("/chat/completions", json=body)
                if r.status_code in (429, 500, 502, 503, 504):
                    raise httpx.HTTPStatusError(r.text[:300], request=r.request, response=r)
                r.raise_for_status()
                data = r.json()
                if "error" in data:
                    raise RuntimeError(data["error"])
                return data
            except (httpx.HTTPError, RuntimeError, ValueError) as e:
                last_err = e
                time.sleep(2 ** attempt * 3)
        raise RuntimeError(f"OpenRouter call failed for {body['model']}: {last_err}")

    def chat_json(self, model: str, system: str, user: str | list, max_tokens: int = 4000) -> tuple[dict, float]:
        reply = self.chat(model, system + "\nRespond with a single JSON object only.", user, max_tokens)
        return parse_json(reply.text), reply.cost

    def list_models(self) -> set[str]:
        r = self.client.get("/models")
        r.raise_for_status()
        return {m["id"] for m in r.json()["data"]}


def parse_json(text: str) -> dict:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError(f"no JSON in model reply: {text[:200]}")
    return json.loads(m.group(0))


AUDIO_FORMATS = {".mp3": "mp3", ".wav": "wav", ".m4a": "m4a", ".ogg": "ogg", ".flac": "flac", ".aac": "aac", ".webm": "webm"}


def audio_part(path: Path) -> dict:
    fmt = AUDIO_FORMATS[path.suffix.lower()]
    data = base64.b64encode(path.read_bytes()).decode()
    return {"type": "input_audio", "input_audio": {"data": data, "format": fmt}}
