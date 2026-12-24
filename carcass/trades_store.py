"""Where the contractor tools keep a business's price list, rates and jobs.

One row per document, always inside one workspace, so a customer's agents can never read another
business's prices or contracts. It lives in the database because that is what the backup saves: on
Cloudflare the rest of the disk is wiped on every restart.
"""

import json

from . import config, db

SCHEMA = """
CREATE TABLE IF NOT EXISTS trades_docs (
    workspace_id INTEGER NOT NULL,
    doc TEXT NOT NULL,
    body TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, doc)
);
"""


def _legacy(ws_id: int, doc: str) -> str | None:
    """Files saved before this table existed belonged to the owner."""
    path = config.DATA_DIR / ("price_list.csv" if doc == "prices" else f"jobs/{doc[4:]}.json" if doc.startswith("job:") else "-")
    if path.is_file() and ws_id == db.owner_workspace()["id"]:
        return path.read_text("utf-8")
    return None


def load(ws_id: int, doc: str) -> str | None:
    r = db.row("SELECT body FROM trades_docs WHERE workspace_id = ? AND doc = ?", (ws_id, doc))
    return r["body"] if r else _legacy(ws_id, doc)


def save(ws_id: int, doc: str, body: str) -> None:
    db.execute("""INSERT INTO trades_docs (workspace_id, doc, body, updated_at) VALUES (?,?,?,?)
                  ON CONFLICT(workspace_id, doc) DO UPDATE SET body=excluded.body, updated_at=excluded.updated_at""",
               (ws_id, doc, body, db.now()))


def load_rates(ws_id: int) -> dict:
    return json.loads(load(ws_id, "rates") or "{}")


def save_rates(ws_id: int, rates: dict) -> None:
    save(ws_id, "rates", json.dumps(rates))
