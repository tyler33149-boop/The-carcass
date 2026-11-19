"""SQLite job ledger shared by every division."""

from __future__ import annotations

import json
import sqlite3
from datetime import date, datetime
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,           -- file name in inbox
    kind TEXT,                      -- transcription | pdf | text
    task TEXT,                      -- what the client asked for
    client TEXT,
    price_usd REAL DEFAULT 0,
    status TEXT NOT NULL,           -- new, triaged, working, qa, review, approved, rejected, failed
    plan TEXT,
    output_path TEXT,
    qa_score INTEGER,
    qa_notes TEXT,
    revisions INTEGER DEFAULT 0,
    cost_usd REAL DEFAULT 0,
    error TEXT,
    created_at TEXT,
    updated_at TEXT
);
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER,
    division TEXT,
    message TEXT,
    cost_usd REAL DEFAULT 0,
    at TEXT
);
"""


def now() -> str:
    return datetime.now().isoformat(timespec="seconds")


class Store:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)

    def add_job(self, source: str, meta: dict) -> int:
        cur = self.db.execute(
            "INSERT INTO jobs (source, task, client, price_usd, kind, status, created_at, updated_at)"
            " VALUES (?,?,?,?,?, 'new', ?, ?)",
            (source, meta.get("task"), meta.get("client"), float(meta.get("price_usd") or 0),
             meta.get("kind"), now(), now()),
        )
        self.db.commit()
        return cur.lastrowid

    def has_source(self, source: str) -> bool:
        return self.db.execute("SELECT 1 FROM jobs WHERE source=?", (source,)).fetchone() is not None

    def update(self, job_id: int, **fields) -> None:
        fields["updated_at"] = now()
        cols = ", ".join(f"{k}=?" for k in fields)
        self.db.execute(f"UPDATE jobs SET {cols} WHERE id=?", (*fields.values(), job_id))
        self.db.commit()

    def add_cost(self, job_id: int, cost: float) -> None:
        self.db.execute("UPDATE jobs SET cost_usd = cost_usd + ? WHERE id=?", (cost, job_id))
        self.db.commit()

    def log(self, job_id: int | None, division: str, message: str, cost: float = 0.0) -> None:
        self.db.execute(
            "INSERT INTO events (job_id, division, message, cost_usd, at) VALUES (?,?,?,?,?)",
            (job_id, division, message, cost, now()),
        )
        self.db.commit()
        print(f"[{division}] job {job_id}: {message}", flush=True)

    def get(self, job_id: int) -> sqlite3.Row | None:
        return self.db.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()

    def by_status(self, *statuses: str) -> list[sqlite3.Row]:
        q = ",".join("?" * len(statuses))
        return self.db.execute(f"SELECT * FROM jobs WHERE status IN ({q}) ORDER BY id", statuses).fetchall()

    def all(self) -> list[sqlite3.Row]:
        return self.db.execute("SELECT * FROM jobs ORDER BY id").fetchall()

    def spend_today(self) -> float:
        row = self.db.execute(
            "SELECT COALESCE(SUM(cost_usd),0) FROM events WHERE at >= ?", (date.today().isoformat(),)
        ).fetchone()
        return float(row[0])

    def events_since(self, since: str) -> list[sqlite3.Row]:
        return self.db.execute("SELECT * FROM events WHERE at >= ? ORDER BY id", (since,)).fetchall()


def load_meta(sidecar: Path) -> dict:
    if sidecar.exists():
        return json.loads(sidecar.read_text())
    return {}
