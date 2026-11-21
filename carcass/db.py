"""SQLite storage for the ecosystem: agents, tasks, the shared board, approvals, money."""

import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS wallet (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    credits INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS agents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL,
    tier TEXT NOT NULL,
    role TEXT NOT NULL,
    model TEXT NOT NULL,
    effort TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT 1,
    skills TEXT NOT NULL DEFAULT '[]',
    web INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'idle',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id INTEGER NOT NULL REFERENCES agents(id),
    prompt TEXT NOT NULL,
    source TEXT NOT NULL,
    depth INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'queued',
    result TEXT,
    cost_usd REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    finished_at TEXT
);
CREATE TABLE IF NOT EXISTS board (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'general',
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id INTEGER NOT NULL REFERENCES agents(id),
    note TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS approvals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id INTEGER NOT NULL REFERENCES agents(id),
    task_id INTEGER,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL,
    details TEXT NOT NULL,
    est_cost_usd REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    human_note TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT
);
CREATE TABLE IF NOT EXISTS ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id INTEGER,
    task_id INTEGER,
    kind TEXT NOT NULL,
    amount_usd REAL NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""

_lock = threading.RLock()
_conn: sqlite3.Connection | None = None


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def init(path: Path | None = None) -> None:
    """Open (or create) the database. Call once at startup; tests pass a temp path."""
    global _conn
    path = path or config.DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    with _lock:
        if _conn is not None:
            _conn.close()
        _conn = sqlite3.connect(path, check_same_thread=False)
        _conn.row_factory = sqlite3.Row
        _conn.executescript(SCHEMA)
        _conn.execute(
            "INSERT OR IGNORE INTO wallet (id, credits) VALUES (1, ?)",
            (config.STARTING_CREDITS,),
        )
        _conn.commit()


@contextmanager
def tx():
    if _conn is None:
        init()
    with _lock:
        try:
            yield _conn
            _conn.commit()
        except Exception:
            _conn.rollback()
            raise


def rows(sql: str, params: tuple = ()) -> list[dict]:
    with tx() as c:
        return [dict(r) for r in c.execute(sql, params).fetchall()]


def row(sql: str, params: tuple = ()) -> dict | None:
    found = rows(sql, params)
    return found[0] if found else None


def execute(sql: str, params: tuple = ()) -> int:
    with tx() as c:
        return c.execute(sql, params).lastrowid


# ---- agents -------------------------------------------------------------

def agent_out(a: dict | None) -> dict | None:
    if a:
        a["skills"] = json.loads(a["skills"])
        a["web"] = bool(a["web"])
    return a


def get_agent(agent_id: int) -> dict | None:
    return agent_out(row("SELECT * FROM agents WHERE id = ?", (agent_id,)))


def get_agent_by_name(name: str) -> dict | None:
    return agent_out(row("SELECT * FROM agents WHERE lower(name) = lower(?)", (name,)))


def list_agents() -> list[dict]:
    return [agent_out(a) for a in rows("SELECT * FROM agents ORDER BY id")]


def set_agent_status(agent_id: int, status: str) -> None:
    execute("UPDATE agents SET status = ? WHERE id = ?", (status, agent_id))


# ---- tasks --------------------------------------------------------------

def add_task(agent_id: int, prompt: str, source: str, depth: int = 0) -> int:
    return execute(
        "INSERT INTO tasks (agent_id, prompt, source, depth, created_at) VALUES (?,?,?,?,?)",
        (agent_id, prompt, source, depth, now()),
    )


def claim_task() -> dict | None:
    """Atomically take the next queued task (higher-weight agents first) and mark it running."""
    with tx() as c:
        t = c.execute(
            """SELECT t.* FROM tasks t JOIN agents a ON a.id = t.agent_id
               WHERE t.status = 'queued' AND a.status != 'paused'
               ORDER BY a.weight DESC, t.id ASC LIMIT 1"""
        ).fetchone()
        if not t:
            return None
        c.execute("UPDATE tasks SET status = 'running' WHERE id = ?", (t["id"],))
        return dict(t) | {"status": "running"}


def finish_task(task_id: int, status: str, result: str, cost: float) -> None:
    execute(
        "UPDATE tasks SET status = ?, result = ?, cost_usd = ?, finished_at = ? WHERE id = ?",
        (status, result, cost, now(), task_id),
    )


# ---- board, memory, ledger ---------------------------------------------

def post(author: str, body: str, channel: str = "general") -> int:
    return execute(
        "INSERT INTO board (author, channel, body, created_at) VALUES (?,?,?,?)",
        (author, channel, body, now()),
    )


def board(limit: int = 50, channel: str | None = None) -> list[dict]:
    if channel:
        return rows(
            "SELECT * FROM board WHERE channel = ? ORDER BY id DESC LIMIT ?", (channel, limit)
        )
    return rows("SELECT * FROM board ORDER BY id DESC LIMIT ?", (limit,))


def remember(agent_id: int, note: str) -> None:
    execute(
        "INSERT INTO memory (agent_id, note, created_at) VALUES (?,?,?)", (agent_id, note, now())
    )


def memories(agent_id: int, limit: int = 20) -> list[str]:
    found = rows(
        "SELECT note FROM memory WHERE agent_id = ? ORDER BY id DESC LIMIT ?", (agent_id, limit)
    )
    return [m["note"] for m in reversed(found)]


def log_money(kind: str, amount: float, note: str, agent_id=None, task_id=None) -> None:
    execute(
        "INSERT INTO ledger (agent_id, task_id, kind, amount_usd, note, created_at) VALUES (?,?,?,?,?,?)",
        (agent_id, task_id, kind, amount, note, now()),
    )


def spent_today() -> float:
    today = datetime.now(timezone.utc).date().isoformat()
    r = row(
        "SELECT COALESCE(SUM(amount_usd), 0) AS s FROM ledger WHERE kind = 'model_cost' AND created_at >= ?",
        (today,),
    )
    return float(r["s"])


# ---- wallet -------------------------------------------------------------

def credits() -> int:
    return row("SELECT credits FROM wallet WHERE id = 1")["credits"]


def spend_credits(amount: int) -> bool:
    with tx() as c:
        cur = c.execute("SELECT credits FROM wallet WHERE id = 1").fetchone()["credits"]
        if cur < amount:
            return False
        c.execute("UPDATE wallet SET credits = ? WHERE id = 1", (cur - amount,))
        return True


def add_credits(amount: int) -> None:
    execute("UPDATE wallet SET credits = credits + ? WHERE id = 1", (amount,))
