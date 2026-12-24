"""SQLite storage. Every user owns a workspace; agents, board, approvals and money live inside it."""

import hashlib
import json
import os
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
    k TEXT PRIMARY KEY,
    v TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT,
    token_hash TEXT NOT NULL UNIQUE,
    credits INTEGER NOT NULL,
    is_owner INTEGER NOT NULL DEFAULT 0,
    last_claimed_at TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    name TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    tier TEXT NOT NULL,
    role TEXT NOT NULL,
    model TEXT NOT NULL,
    effort TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT 1,
    skills TEXT NOT NULL DEFAULT '[]',
    web INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'idle',
    created_at TEXT NOT NULL,
    UNIQUE (workspace_id, name)
);
CREATE TABLE IF NOT EXISTS profiles (
    workspace_id INTEGER PRIMARY KEY REFERENCES workspaces(id),
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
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
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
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
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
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
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    agent_id INTEGER,
    task_id INTEGER,
    kind TEXT NOT NULL,
    amount_usd REAL NOT NULL,
    credits INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    agent_id INTEGER NOT NULL REFERENCES agents(id),
    prompt TEXT NOT NULL,
    every_hours INTEGER NOT NULL,
    next_run_at TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS station_docs (
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    collection TEXT NOT NULL,
    doc_id TEXT NOT NULL,
    data TEXT,
    seq INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, collection, doc_id)
);
CREATE INDEX IF NOT EXISTS station_docs_seq ON station_docs(seq);
CREATE INDEX IF NOT EXISTS station_docs_ws_seq ON station_docs(workspace_id, seq);
CREATE TABLE IF NOT EXISTS payments (
    stripe_session_id TEXT PRIMARY KEY,
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id),
    credits INTEGER NOT NULL,
    amount_usd REAL NOT NULL,
    created_at TEXT NOT NULL
);
"""

_lock = threading.RLock()
_conn: sqlite3.Connection | None = None


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def hours_from_now(h: float) -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=h)).isoformat(timespec="seconds")


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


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
        _conn.execute("PRAGMA journal_mode=WAL")
        _conn.execute("PRAGMA busy_timeout=5000")  # wait for a busy writer instead of failing
        _conn.executescript(SCHEMA)
        _migrate(_conn)
        from . import checkoutpage, console, learning_db, mcp_server, orders, rbac, shop_floor, trades_store  # tables live with their code
        for module in (checkoutpage, console, learning_db, mcp_server, orders, rbac, shop_floor, trades_store):
            _conn.executescript(module.SCHEMA)
        _conn.execute("CREATE TABLE IF NOT EXISTS shares (token_hash TEXT PRIMARY KEY, workspace_id INTEGER NOT NULL, "
                      "task_id INTEGER NOT NULL, created_by TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)")
        _conn.commit()
    ensure_owner()
    load_saved_keys()


def _migrate(c: sqlite3.Connection) -> None:
    """Bring a database created by an older version up to the current schema."""
    cols = {r["name"] for r in c.execute("PRAGMA table_info(workspaces)")}
    if "email" not in cols:
        c.execute("ALTER TABLE workspaces ADD COLUMN email TEXT")
    if "last_claimed_at" not in cols:
        c.execute("ALTER TABLE workspaces ADD COLUMN last_claimed_at TEXT")
    if "plan" not in cols:  # subscription plan (checkoutpage.py): caps the models the workspace may use
        c.execute("ALTER TABLE workspaces ADD COLUMN plan TEXT NOT NULL DEFAULT ''")
    if "access_cut" not in cols:  # why a subscriber's access is cut; '' means it works
        c.execute("ALTER TABLE workspaces ADD COLUMN access_cut TEXT NOT NULL DEFAULT ''")
    agent_cols = {r["name"] for r in c.execute("PRAGMA table_info(agents)")}
    if "standing_order" not in agent_cols:
        c.execute("ALTER TABLE agents ADD COLUMN standing_order TEXT NOT NULL DEFAULT ''")
    if "department" not in agent_cols:
        c.execute("ALTER TABLE agents ADD COLUMN department TEXT NOT NULL DEFAULT ''")
    if "parent_id" not in agent_cols:
        c.execute("ALTER TABLE agents ADD COLUMN parent_id INTEGER")
    task_cols = {r["name"] for r in c.execute("PRAGMA table_info(tasks)")}
    if "requested_by" not in task_cols:  # the seat (employee) who asked for the task, if any
        c.execute("ALTER TABLE tasks ADD COLUMN requested_by TEXT")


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


# ---- workspaces ----------------------------------------------------------

class QueueFull(Exception):
    """The workspace already holds as many queued or running tasks as it is allowed."""


def ensure_owner() -> None:
    """Workspace 1 belongs to the owner. Its token is CARCASS_OWNER_TOKEN.

    Fail closed: an instance with no owner token and no explicit local-only opt-in refuses to
    start, instead of quietly handing owner powers to anyone who opens the site.
    """
    token = config.OWNER_TOKEN
    if not token and config.SETUP_MODE:
        _ensure_claimable_owner()
        return
    if not token:
        if not config.ALLOW_ANONYMOUS_OWNER:
            raise RuntimeError(
                "CARCASS_OWNER_TOKEN is not set. Set it to a long random secret, or set "
                "CARCASS_ALLOW_ANONYMOUS_OWNER=1 if this instance is only reachable by you."
            )
        token = "local-dev"
    with tx() as c:
        existing = c.execute("SELECT id FROM workspaces WHERE is_owner = 1").fetchone()
        if existing:
            c.execute("UPDATE workspaces SET token_hash = ? WHERE id = ?", (hash_token(token), existing["id"]))
        else:
            c.execute(
                "INSERT INTO workspaces (name, token_hash, credits, is_owner, created_at) VALUES (?,?,?,1,?)",
                ("owner", hash_token(token), config.STARTING_CREDITS, now()),
            )
        if config.OWNER_TOKEN:   # remembered, so a later start without the env var keeps this password
            c.execute("INSERT OR REPLACE INTO settings (k, v) VALUES ('owner_token_hash', ?)", (hash_token(token),))
            c.execute("DELETE FROM settings WHERE k = 'setup_pending'")


def _ensure_claimable_owner() -> None:
    """Setup mode. A brand-new database gets an owner nobody can sign in to yet, which the first
    visitor claims at /setup. A database that already has an owner keeps it: never claimable again."""
    with tx() as c:
        existing = c.execute("SELECT id FROM workspaces WHERE is_owner = 1").fetchone()
        if existing:
            return
        c.execute("INSERT INTO workspaces (name, token_hash, credits, is_owner, created_at) VALUES (?,?,?,1,?)",
                  ("owner", hash_token("unclaimed-" + secrets.token_urlsafe(32)), config.STARTING_CREDITS, now()))
        c.execute("INSERT OR REPLACE INTO settings (k, v) VALUES ('setup_pending', '1')")


def get_setting(k: str, default: str = "") -> str:
    r = row("SELECT v FROM settings WHERE k = ?", (k,))
    return r["v"] if r else default


def set_setting(k: str, v: str | None) -> None:
    if v is None:
        execute("DELETE FROM settings WHERE k = ?", (k,))
    else:
        execute("INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)", (k, v))


def setup_pending() -> bool:
    return get_setting("setup_pending") == "1"


def claim_owner(token: str) -> bool:
    """Set the owner's password once. False if the instance was already claimed."""
    with tx() as c:
        if not c.execute("SELECT 1 FROM settings WHERE k = 'setup_pending' AND v = '1'").fetchone():
            return False
        c.execute("UPDATE workspaces SET token_hash = ? WHERE is_owner = 1", (hash_token(token),))
        c.execute("INSERT OR REPLACE INTO settings (k, v) VALUES ('owner_token_hash', ?)", (hash_token(token),))
        c.execute("DELETE FROM settings WHERE k = 'setup_pending'")
    return True


def load_saved_keys() -> None:
    """An AI key pasted at /setup lives in the database (and its backup). The env var wins."""
    k = get_setting("anthropic_api_key")
    if k and not os.environ.get("ANTHROPIC_API_KEY"):
        os.environ["ANTHROPIC_API_KEY"] = k


def owner_workspace() -> dict:
    return row("SELECT * FROM workspaces WHERE is_owner = 1")


def workspace_for_token(token: str) -> dict | None:
    return row("SELECT * FROM workspaces WHERE token_hash = ?", (hash_token(token),))


def get_workspace(ws_id: int) -> dict | None:
    return row("SELECT * FROM workspaces WHERE id = ?", (ws_id,))


def create_workspace(name: str, email: str | None = None) -> tuple[dict, str]:
    token = "crc_" + secrets.token_urlsafe(24)
    ws_id = execute(
        "INSERT INTO workspaces (name, email, token_hash, credits, created_at) VALUES (?,?,?,?,?)",
        (name, email, hash_token(token), config.SIGNUP_CREDITS, now()),
    )
    return get_workspace(ws_id), token


def reissue_token(ws_id: int) -> str | None:
    """New access token for a customer who lost theirs. The old token stops working."""
    ws = get_workspace(ws_id)
    if not ws:
        return None
    if ws["is_owner"]:
        raise ValueError("The owner's token comes from CARCASS_OWNER_TOKEN, not from here.")
    token = "crc_" + secrets.token_urlsafe(24)
    execute("UPDATE workspaces SET token_hash = ? WHERE id = ?", (hash_token(token), ws_id))
    return token


def credits(ws_id: int) -> int:
    return row("SELECT credits FROM workspaces WHERE id = ?", (ws_id,))["credits"]


def spend_credits(ws_id: int, amount: int) -> bool:
    """Take credits if the balance covers them. Returns False (and takes nothing) otherwise."""
    with tx() as c:
        cur = c.execute("SELECT credits FROM workspaces WHERE id = ?", (ws_id,)).fetchone()["credits"]
        if cur < amount:
            return False
        c.execute("UPDATE workspaces SET credits = credits - ? WHERE id = ?", (amount, ws_id))
        return True


def charge_usage(ws_id: int, amount: int) -> None:
    """Model usage is charged after the fact and may take the balance below zero."""
    execute("UPDATE workspaces SET credits = credits - ? WHERE id = ?", (amount, ws_id))


def add_credits(ws_id: int, amount: int) -> None:
    execute("UPDATE workspaces SET credits = credits + ? WHERE id = ?", (amount, ws_id))


# ---- agents -------------------------------------------------------------

def agent_out(a: dict | None) -> dict | None:
    if a:
        a["skills"] = json.loads(a["skills"])
        a["web"] = bool(a["web"])
    return a


def get_agent(agent_id: int, ws_id: int | None = None) -> dict | None:
    if ws_id is None:
        return agent_out(row("SELECT * FROM agents WHERE id = ?", (agent_id,)))
    return agent_out(row("SELECT * FROM agents WHERE id = ? AND workspace_id = ?", (agent_id, ws_id)))


def get_agent_by_name(ws_id: int, name: str) -> dict | None:
    return agent_out(row(
        "SELECT * FROM agents WHERE workspace_id = ? AND lower(name) = lower(?)", (ws_id, name)
    ))


def list_agents(ws_id: int) -> list[dict]:
    return [agent_out(a) for a in rows("SELECT * FROM agents WHERE workspace_id = ? ORDER BY id", (ws_id,))]


def get_profile(ws_id: int) -> dict:
    """The workspace's business profile, with defaults filled in for anything never set."""
    r = row("SELECT data FROM profiles WHERE workspace_id = ?", (ws_id,))
    saved = json.loads(r["data"]) if r else {}
    return {k: saved.get(k, default) for k, (_, default) in config.PROFILE_FIELDS.items()}


def set_profile(ws_id: int, data: dict) -> dict:
    current = get_profile(ws_id)
    current.update({k: str(v)[:2000] for k, v in data.items() if k in config.PROFILE_FIELDS})
    execute(
        """INSERT INTO profiles (workspace_id, data, updated_at) VALUES (?,?,?)
           ON CONFLICT(workspace_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at""",
        (ws_id, json.dumps(current), now()),
    )
    return current


def set_agent_status(agent_id: int, status: str) -> None:
    execute("UPDATE agents SET status = ? WHERE id = ?", (status, agent_id))


# ---- tasks --------------------------------------------------------------

def queue_size(ws_id: int) -> int:
    return row(
        "SELECT COUNT(*) n FROM tasks WHERE workspace_id = ? AND status IN ('queued','running')",
        (ws_id,),
    )["n"]


def add_task(agent_id: int, prompt: str, source: str, depth: int = 0, requested_by: str | None = None) -> int:
    ws_id = row("SELECT workspace_id FROM agents WHERE id = ?", (agent_id,))["workspace_id"]
    if queue_size(ws_id) >= config.QUEUE_LIMIT:
        raise QueueFull(
            f"This station already has {config.QUEUE_LIMIT} tasks queued or running. "
            "Wait for some to finish."
        )
    return execute(
        "INSERT INTO tasks (workspace_id, agent_id, prompt, source, depth, requested_by, created_at) VALUES (?,?,?,?,?,?,?)",
        (ws_id, agent_id, prompt, source, depth, requested_by, now()),
    )


def claim_task(min_credits: int = 1) -> dict | None:
    """Atomically take the next runnable task (higher-weight agents first) and mark it running.

    Skips paused agents, workspaces out of credits (the owner's never runs dry), workspaces
    whose subscription access is cut, and workspaces that hit today's spend cap.
    """
    today = datetime.now(timezone.utc).date().isoformat()
    with tx() as c:
        # Fair share first: pick the workspace that has waited longest since its last run, so a
        # busy station cannot starve everyone else. Then take that station's best task.
        w = c.execute(
            """SELECT w.id FROM workspaces w
               WHERE EXISTS (
                   SELECT 1 FROM tasks t JOIN agents a ON a.id = t.agent_id
                   WHERE t.workspace_id = w.id AND t.status = 'queued' AND a.status != 'paused')
                 AND (w.is_owner = 1 OR w.credits >= ?)
                 AND (w.is_owner = 1 OR w.access_cut = '')
                 AND (SELECT COALESCE(SUM(amount_usd), 0) FROM ledger l
                      WHERE l.workspace_id = w.id AND l.kind = 'model_cost' AND l.created_at >= ?) < ?
               ORDER BY (w.last_claimed_at IS NULL) DESC, w.last_claimed_at ASC, w.id ASC
               LIMIT 1""",
            (min_credits, today, config.DAILY_SPEND_CAP_USD),
        ).fetchone()
        if not w:
            return None
        t = c.execute(
            """SELECT t.* FROM tasks t JOIN agents a ON a.id = t.agent_id
               WHERE t.workspace_id = ? AND t.status = 'queued' AND a.status != 'paused'
               ORDER BY a.weight DESC, t.id ASC LIMIT 1""",
            (w["id"],),
        ).fetchone()
        if not t:
            return None
        c.execute("UPDATE tasks SET status = 'running' WHERE id = ?", (t["id"],))
        c.execute("UPDATE workspaces SET last_claimed_at = ? WHERE id = ?", (now(), w["id"]))
        return dict(t) | {"status": "running"}


def finish_task(task_id: int, status: str, result: str, cost: float) -> None:
    execute(
        "UPDATE tasks SET status = ?, result = ?, cost_usd = ?, finished_at = ? WHERE id = ?",
        (status, result, cost, now(), task_id),
    )


def requeue_stuck() -> None:
    """Tasks left 'running' by a crash or restart go back in the queue."""
    execute("UPDATE tasks SET status = 'queued' WHERE status = 'running'")
    execute("UPDATE agents SET status = 'idle' WHERE status = 'working'")


# ---- schedules ----------------------------------------------------------

def add_schedule(agent_id: int, prompt: str, every_hours: int) -> int:
    ws_id = row("SELECT workspace_id FROM agents WHERE id = ?", (agent_id,))["workspace_id"]
    return execute(
        """INSERT INTO schedules (workspace_id, agent_id, prompt, every_hours, next_run_at, created_at)
           VALUES (?,?,?,?,?,?)""",
        (ws_id, agent_id, prompt, every_hours, now(), now()),
    )


def enqueue_due_schedules() -> int:
    """Turn every schedule whose time has come into a task. Returns how many were queued."""
    due = rows(
        """SELECT s.* FROM schedules s JOIN agents a ON a.id = s.agent_id
           WHERE s.enabled = 1 AND a.status != 'paused' AND s.next_run_at <= ?""",
        (now(),),
    )
    for s in due:
        # Don't pile up runs if the last scheduled one hasn't finished.
        busy = row(
            "SELECT 1 FROM tasks WHERE agent_id = ? AND source = ? AND status IN ('queued','running')",
            (s["agent_id"], f"schedule:{s['id']}"),
        )
        execute("UPDATE schedules SET next_run_at = ? WHERE id = ?", (hours_from_now(s["every_hours"]), s["id"]))
        if not busy:
            try:
                add_task(s["agent_id"], s["prompt"], source=f"schedule:{s['id']}")
            except QueueFull:
                pass  # this station is backed up; it gets the next slot instead
    return len(due)


# ---- board, memory, ledger ---------------------------------------------

def post(ws_id: int, author: str, body: str, channel: str = "general") -> int:
    return execute(
        "INSERT INTO board (workspace_id, author, channel, body, created_at) VALUES (?,?,?,?,?)",
        (ws_id, author, channel, body, now()),
    )


def board(ws_id: int, limit: int = 50, channel: str | None = None) -> list[dict]:
    if channel:
        return rows(
            "SELECT * FROM board WHERE workspace_id = ? AND channel = ? ORDER BY id DESC LIMIT ?",
            (ws_id, channel, limit),
        )
    return rows("SELECT * FROM board WHERE workspace_id = ? ORDER BY id DESC LIMIT ?", (ws_id, limit))


def remember(agent_id: int, note: str) -> None:
    execute("INSERT INTO memory (agent_id, note, created_at) VALUES (?,?,?)", (agent_id, note, now()))


def memories(agent_id: int, limit: int = 20) -> list[str]:
    found = rows("SELECT note FROM memory WHERE agent_id = ? ORDER BY id DESC LIMIT ?", (agent_id, limit))
    return [m["note"] for m in reversed(found)]


def log_money(ws_id: int, kind: str, amount: float, note: str, agent_id=None, task_id=None, credits: int = 0) -> None:
    execute(
        """INSERT INTO ledger (workspace_id, agent_id, task_id, kind, amount_usd, credits, note, created_at)
           VALUES (?,?,?,?,?,?,?,?)""",
        (ws_id, agent_id, task_id, kind, amount, credits, note, now()),
    )


def spent_today(ws_id: int | None = None) -> float:
    today = datetime.now(timezone.utc).date().isoformat()
    sql = "SELECT COALESCE(SUM(amount_usd), 0) AS s FROM ledger WHERE kind = 'model_cost' AND created_at >= ?"
    params: tuple = (today,)
    if ws_id is not None:
        sql += " AND workspace_id = ?"
        params += (ws_id,)
    return float(row(sql, params)["s"])
