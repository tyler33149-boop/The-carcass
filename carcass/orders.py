"""Manual sales by Interac e-Transfer, with a download gate.

1. A buyer picks a product, gives a name and email, and gets the amount, the e-Transfer address
   and a short order code to put in the e-Transfer message, plus a private status link.
2. The owner sees the order, checks the bank for the e-Transfer with that code, and marks it paid.
3. The status page then shows a download button. Each order allows DOWNLOAD_LIMIT downloads for
   DOWNLOAD_DAYS days, so a passed-around link stops working.

Status links are random 32-byte tokens and only their hashes are stored. Product files live in
DATA_DIR/products and, when the R2 backup is configured, also in the bucket under products/,
because some hosts (Cloudflare Containers) wipe the disk on every restart.
"""

import hashlib
import re
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path

from . import backup, config, db

SCHEMA = """
CREATE TABLE IF NOT EXISTS sale_products (
    workspace_id INTEGER NOT NULL,
    sku TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'CAD',
    file_name TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, sku)
);
CREATE TABLE IF NOT EXISTS sale_orders (
    code TEXT PRIMARY KEY,
    workspace_id INTEGER NOT NULL,
    sku TEXT NOT NULL,
    product_name TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL,
    buyer_name TEXT NOT NULL,
    buyer_email TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'awaiting_payment',
    downloads INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    paid_at TEXT,
    expires_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sale_orders_ws ON sale_orders (workspace_id, created_at);
"""

SKU = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$")
FILE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,100}\.(zip|pdf|md|txt|epub|csv|json|docx|xlsx|pptx|mp4|mp3)$")
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # no 0/O or 1/I to misread in a bank app


class OrderError(ValueError):
    pass


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _clean(text, limit: int) -> str:
    return " ".join(str(text or "").split())[:limit]


# ---- products ------------------------------------------------------------------

def upsert_product(ws_id: int, sku: str, name: str, price_cents: int, description: str = "",
                   currency: str = "CAD", active: bool = True) -> dict:
    if not SKU.match(sku or ""):
        raise OrderError("Product codes use lowercase letters, digits and dashes, e.g. starter-kit.")
    if not 50 <= int(price_cents) <= 1_000_000:
        raise OrderError("Price must be between 0.50 and 10,000.")
    currency = (currency or "CAD").upper()
    if currency not in ("CAD", "USD"):
        raise OrderError("Interac e-Transfer is in CAD; USD is allowed for display only.")
    db.execute("""INSERT INTO sale_products (workspace_id, sku, name, description, price_cents, currency, active, updated_at)
                  VALUES (?,?,?,?,?,?,?,?)
                  ON CONFLICT (workspace_id, sku) DO UPDATE SET name=excluded.name, description=excluded.description,
                  price_cents=excluded.price_cents, currency=excluded.currency, active=excluded.active,
                  updated_at=excluded.updated_at""",
               (ws_id, sku, _clean(name, 80) or sku, _clean(description, 600), int(price_cents), currency,
                1 if active else 0, db.now()))
    return product(ws_id, sku)


def product(ws_id: int, sku: str) -> dict | None:
    return db.row("SELECT * FROM sale_products WHERE workspace_id = ? AND sku = ?", (ws_id, sku))


def products(ws_id: int, active_only: bool = False) -> list[dict]:
    sql = "SELECT * FROM sale_products WHERE workspace_id = ?" + (" AND active = 1" if active_only else "")
    return db.rows(sql + " ORDER BY price_cents", (ws_id,))


def _file_path(ws_id: int, sku: str, file_name: str) -> Path:
    return config.DATA_DIR / "products" / str(int(ws_id)) / sku / file_name


def _bucket_key(ws_id: int, sku: str, file_name: str) -> str:
    return f"products/{int(ws_id)}/{sku}/{file_name}"


async def save_file(ws_id: int, sku: str, file_name: str, chunks, max_bytes: int) -> int:
    """Stream an upload to disk (and to R2 when configured). Returns the size in bytes."""
    p = product(ws_id, sku)
    if not p:
        raise OrderError("Create the product first.")
    if not FILE_NAME.match(file_name or ""):
        raise OrderError("Use a plain file name ending in .zip, .pdf, .md, .epub or another common type.")
    path = _file_path(ws_id, sku, file_name)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp, size = path.with_suffix(path.suffix + ".part"), 0
    with open(tmp, "wb") as out:
        async for chunk in chunks:
            size += len(chunk)
            if size > max_bytes:
                out.close()
                tmp.unlink(missing_ok=True)
                raise OrderError(f"Files can be at most {max_bytes // (1024 * 1024)} MB.")
            out.write(chunk)
    if size == 0:
        tmp.unlink(missing_ok=True)
        raise OrderError("The file is empty.")
    tmp.replace(path)
    if backup.enabled():
        backup.client().upload_file(str(path), config.BACKUP_BUCKET, _bucket_key(ws_id, sku, file_name))
    old = p.get("file_name")
    db.execute("UPDATE sale_products SET file_name = ?, updated_at = ? WHERE workspace_id = ? AND sku = ?",
               (file_name, db.now(), ws_id, sku))
    if old and old != file_name:
        _file_path(ws_id, sku, old).unlink(missing_ok=True)
    return size


def product_file(ws_id: int, sku: str) -> Path | None:
    """The product's file on disk, fetched back from R2 if this machine's disk was wiped."""
    p = product(ws_id, sku)
    if not p or not p.get("file_name"):
        return None
    path = _file_path(ws_id, sku, p["file_name"])
    if not path.exists() and backup.enabled():
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            backup.client().download_file(config.BACKUP_BUCKET, _bucket_key(ws_id, sku, p["file_name"]), str(path))
        except Exception:
            return None
    return path if path.exists() else None


# ---- orders ------------------------------------------------------------------

def _new_code() -> str:
    while True:
        code = "CK-" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if not db.row("SELECT 1 FROM sale_orders WHERE code = ?", (code,)):
            return code


def create_order(ws_id: int, sku: str, buyer_name: str, buyer_email: str) -> tuple[dict, str]:
    """Returns (order, status_token). The token is shown once; only its hash is kept."""
    p = product(ws_id, sku)
    if not p or not p["active"]:
        raise OrderError("That product isn't for sale.")
    name, email = _clean(buyer_name, 80), (buyer_email or "").strip().lower()
    if len(name) < 2:
        raise OrderError("Give your name as it appears on your e-Transfer.")
    if not EMAIL.match(email):
        raise OrderError("Give a valid email address.")
    token, code = secrets.token_urlsafe(32), _new_code()
    db.execute("""INSERT INTO sale_orders (code, workspace_id, sku, product_name, amount_cents, currency, buyer_name,
                  buyer_email, token_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)""",
               (code, ws_id, sku, p["name"], p["price_cents"], p["currency"], name, email, _hash(token), db.now()))
    return order(code), token


def order(code: str) -> dict | None:
    return db.row("SELECT * FROM sale_orders WHERE code = ?", (code,))


def order_for_token(token: str) -> dict | None:
    if not token or len(token) > 100:
        return None
    return db.row("SELECT * FROM sale_orders WHERE token_hash = ?", (_hash(token),))


def list_orders(ws_id: int, status: str | None = None, limit: int = 200) -> list[dict]:
    sql, params = "SELECT * FROM sale_orders WHERE workspace_id = ?", [ws_id]
    if status:
        sql += " AND status = ?"
        params.append(status)
    rows = db.rows(sql + " ORDER BY created_at DESC LIMIT ?", (*params, min(limit, 1000)))
    return [{k: v for k, v in r.items() if k != "token_hash"} for r in rows]


def mark_paid(ws_id: int, code: str, note: str = "") -> dict:
    o = order(code)
    if not o or o["workspace_id"] != ws_id:
        raise OrderError("No such order.")
    if o["status"] == "paid":
        return o
    if o["status"] == "cancelled":
        raise OrderError("That order was cancelled. Ask the buyer to place a new one.")
    now = datetime.now(timezone.utc)
    expires = (now + timedelta(days=config.DOWNLOAD_DAYS)).isoformat(timespec="seconds")
    db.execute("UPDATE sale_orders SET status = 'paid', paid_at = ?, expires_at = ?, note = ? WHERE code = ?",
               (now.isoformat(timespec="seconds"), expires, _clean(note, 300), code))
    db.log_money(ws_id, "revenue", o["amount_cents"] / 100, f"e-Transfer {code}: {o['product_name']}")
    return order(code)


def cancel(ws_id: int, code: str, note: str = "") -> dict:
    o = order(code)
    if not o or o["workspace_id"] != ws_id:
        raise OrderError("No such order.")
    if o["status"] == "paid":
        raise OrderError("That order is already paid. Refund the e-Transfer yourself, then cancel it.")
    db.execute("UPDATE sale_orders SET status = 'cancelled', note = ? WHERE code = ?", (_clean(note, 300), code))
    return order(code)


def reissue_link(ws_id: int, code: str) -> str:
    """A fresh status link for a buyer who lost theirs. The old link stops working."""
    o = order(code)
    if not o or o["workspace_id"] != ws_id:
        raise OrderError("No such order.")
    token = secrets.token_urlsafe(32)
    db.execute("UPDATE sale_orders SET token_hash = ? WHERE code = ?", (_hash(token), code))
    return token


def extend(ws_id: int, code: str) -> dict:
    """Give a paid buyer a fresh download allowance (lost file, expired link)."""
    o = order(code)
    if not o or o["workspace_id"] != ws_id or o["status"] != "paid":
        raise OrderError("Only paid orders can be extended.")
    expires = (datetime.now(timezone.utc) + timedelta(days=config.DOWNLOAD_DAYS)).isoformat(timespec="seconds")
    db.execute("UPDATE sale_orders SET downloads = 0, expires_at = ? WHERE code = ?", (expires, code))
    return order(code)


def download_state(o: dict) -> tuple[bool, str]:
    """(allowed, reason) for this order's download right now."""
    if o["status"] != "paid":
        return False, "Waiting for your e-Transfer to be confirmed."
    if o["expires_at"] and datetime.fromisoformat(o["expires_at"]) < datetime.now(timezone.utc):
        return False, "This download link has expired. Reply to your receipt and the seller can renew it."
    if o["downloads"] >= config.DOWNLOAD_LIMIT:
        return False, f"This order has used all {config.DOWNLOAD_LIMIT} downloads. Contact the seller to renew it."
    return True, ""


def claim_download(token: str) -> tuple[dict, Path]:
    """Count one download and return the file. Raises OrderError when the gate is closed."""
    o = order_for_token(token)
    if not o:
        raise OrderError("This link isn't valid.")
    allowed, why = download_state(o)
    if not allowed:
        raise OrderError(why)
    path = product_file(o["workspace_id"], o["sku"])
    if not path:
        raise OrderError("The file isn't available right now. The seller has been told.")
    with db.tx() as c:   # count atomically so two clicks can't go over the limit
        n = c.execute("UPDATE sale_orders SET downloads = downloads + 1 WHERE code = ? AND downloads < ?",
                      (o["code"], config.DOWNLOAD_LIMIT)).rowcount
    if not n:
        raise OrderError(f"This order has used all {config.DOWNLOAD_LIMIT} downloads.")
    return order(o["code"]), path
