"""Subscriptions sold on CheckoutPage (Base, Mid-tier, Lux, and Crash Test's own plan), with a master shut-off.

Each paying subscriber gets a Carcass workspace on their plan. Access follows the subscription:
- active or trialing: the workspace works, up to its plan's highest model, with monthly credits
- anything else (payment failed, past due, cancelled, ended, missing): the cord is cut. The
  workspace refuses every call with a "payment didn't go through" message and the worker skips
  its queued tasks. Nothing is deleted, so it all comes back once the subscription is paid again.

The owner also has three switches: a master switch for every subscriber, one per plan, and a
hold on any one person. All three cut access whatever CheckoutPage says.

Crash Test's plan (config.PRACTICE) covers the practice app and nothing else. practice.py checks the
subscription itself; everywhere else a workspace with only that plan counts as cut off.

CheckoutPage is read, never trusted: the webhook endpoint only starts a fresh read of the
subscriptions from the API with the owner's key, so a forged webhook can't open access. A timed
read every CHECKOUTPAGE_SYNC_MINUTES catches anything a webhook missed. When the webhook signing
secret is set, deliveries without a valid signature are also refused.

Field names are read defensively (camelCase or snake_case, nested or flat), because CheckoutPage
doesn't publish a fixed subscription schema to this server.
"""

import asyncio
import hashlib
import hmac
import logging
import threading
import time
from datetime import datetime, timedelta, timezone

import httpx

from . import config, db
from .learning_db import meta_get, meta_set

log = logging.getLogger("carcass.checkoutpage")

SCHEMA = """
CREATE TABLE IF NOT EXISTS cp_subscriptions (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL DEFAULT '',
    price_id TEXT NOT NULL DEFAULT '',
    tier TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    workspace_id INTEGER,
    hold INTEGER NOT NULL DEFAULT 0,
    access INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT '',
    bad_since TEXT,
    trial_grant_at TEXT,
    paid_grant_at TEXT,
    first_seen_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cp_subs_ws ON cp_subscriptions (workspace_id);
CREATE INDEX IF NOT EXISTS idx_cp_subs_email ON cp_subscriptions (email);
"""

MASTER_KEY = "subs.master"
TIER_OFF_KEY = "subs.tier_off."
LAST_SYNC_KEY = "subs.last_sync"
LAST_ERROR_KEY = "subs.last_error"
GRANT_EVERY = timedelta(days=30)
PRACTICE_ONLY = "This plan is for the practice app at /practice, not the agents."


class CheckoutPageError(RuntimeError):
    pass


def enabled() -> bool:
    return bool(config.CHECKOUTPAGE_API_KEY)


# ---- API ------------------------------------------------------------------------

def _get(path: str, params: dict | None = None) -> dict:
    """GET from the CheckoutPage API. Tests replace this function."""
    try:
        r = httpx.get(f"{config.CHECKOUTPAGE_API}/{path.lstrip('/')}", params=params or {}, timeout=20,
                      headers={"Authorization": f"Bearer {config.CHECKOUTPAGE_API_KEY}", "Accept": "application/json"})
    except httpx.HTTPError as e:
        raise CheckoutPageError(f"CheckoutPage didn't answer: {e.__class__.__name__}") from e
    if r.status_code == 401:
        raise CheckoutPageError("CheckoutPage refused the API key (401). Check CARCASS_CHECKOUTPAGE_KEY.")
    if r.status_code >= 400:
        raise CheckoutPageError(f"CheckoutPage answered HTTP {r.status_code} for {path}.")
    try:
        return r.json()
    except ValueError as e:
        raise CheckoutPageError(f"CheckoutPage sent something that isn't JSON for {path}.") from e


def _list(path: str, max_pages: int = 50) -> tuple[list[dict], bool]:
    """Every item of a list endpoint, and whether the listing is known to be complete."""
    items, seen, after = [], set(), None
    for _ in range(max_pages):
        params = {"limit": 100} | ({"starting_after": after} if after else {})
        page = _get(path, params)
        data = page.get("data") if isinstance(page, dict) else None
        if not isinstance(data, list):
            raise CheckoutPageError(f"CheckoutPage's {path} list had no data.")
        fresh = [d for d in data if isinstance(d, dict) and d.get("id") not in seen]
        if data and not fresh:
            return items, False   # the API ignored the page cursor; don't treat this as everything
        items += fresh
        seen.update(d.get("id") for d in fresh)
        if not page.get("has_more"):
            return items, True
        after = fresh[-1].get("id")
    return items, False


def _pick(obj, *paths, default=None):
    """The first present value among dotted paths, e.g. "customer.email" or "items.0.price.id"."""
    for path in paths:
        cur = obj
        for part in path.split("."):
            if isinstance(cur, list) and part.isdigit() and int(part) < len(cur):
                cur = cur[int(part)]
            elif isinstance(cur, dict) and part in cur:
                cur = cur[part]
            else:
                cur = None
                break
        if cur not in (None, ""):
            return cur
    return default


# ---- plans ------------------------------------------------------------------------

def tier_for(price_id: str, label: str = "", amount=None) -> str:
    if price_id and price_id in config.SUB_PRICE_TIERS:
        return config.SUB_PRICE_TIERS[price_id]
    wanted = " ".join(str(label or "").lower().split())
    for key, t in config.SUB_TIERS.items():
        if wanted and (wanted in t["labels"] or wanted == t["name"].lower()):
            return key
    try:
        cents = int(amount)
    except (TypeError, ValueError):
        return ""
    return next((key for key, t in config.SUB_TIERS.items() if t["amount"] == cents), "")


def price_index() -> dict[str, dict]:
    """price id -> {label, amount} for every price on every CheckoutPage product."""
    products, _ = _list("products")
    out = {}
    for p in products:
        for pr in p.get("prices") or []:
            if isinstance(pr, dict) and pr.get("id"):
                out[pr["id"]] = {"label": pr.get("label", ""), "amount": pr.get("amount")}
    return out


def master_on() -> bool:
    return meta_get(MASTER_KEY, "on") != "off"


def tier_on(tier: str) -> bool:
    return meta_get(TIER_OFF_KEY + tier, "") != "1"


# ---- reading subscriptions ------------------------------------------------------------

def _customer(customer_id: str, cache: dict) -> dict:
    if not customer_id:
        return {}
    if customer_id not in cache:
        known = db.row("SELECT email, name FROM cp_subscriptions WHERE customer_id = ? AND email != '' LIMIT 1",
                       (customer_id,))
        try:
            cache[customer_id] = known or _get(f"customers/{customer_id}")
        except CheckoutPageError:
            cache[customer_id] = {}
    c = cache[customer_id]
    return c.get("data", c) if isinstance(c.get("data"), dict) else c


def upsert(sub: dict, prices: dict, customers: dict) -> str | None:
    """Store one subscription as CheckoutPage reports it. Returns its id."""
    sid = str(sub.get("id") or "")
    if not sid:
        return None
    cust = sub.get("customer") if isinstance(sub.get("customer"), dict) else {}
    customer_id = str(_pick(sub, "customerId", "customer_id", "customer.id", default="") or "")
    if isinstance(sub.get("customer"), str):
        customer_id = sub["customer"]
    email = _pick(sub, "customer.email", "email", "customerEmail", "customer_email", "billingDetails.email", default="")
    name = _pick(sub, "customer.name", "name", "customerName", "customer_name", default="")
    if not email and customer_id:
        c = _customer(customer_id, customers)
        email, name = c.get("email", ""), name or c.get("name", "")
    price_id = str(_pick(sub, "priceId", "price_id", "price.id", "items.0.priceId", "items.0.price.id",
                         "items.data.0.price.id", "plan.id", default="") or "")
    known = prices.get(price_id, {})
    label = _pick(sub, "price.label", "priceLabel", "items.0.price.label", default="") or known.get("label", "")
    amount = _pick(sub, "price.amount", "amount", "items.0.price.amount", default=None)
    amount = known.get("amount") if amount is None else amount
    tier = tier_for(price_id, label, amount)
    status = str(sub.get("status") or "unknown").lower()
    now = db.now()
    old = db.row("SELECT * FROM cp_subscriptions WHERE id = ?", (sid,))
    bad_since = None if status in config.SUB_OK_STATUSES else ((old or {}).get("bad_since") or now)
    if old:
        db.execute("""UPDATE cp_subscriptions SET customer_id=?, email=?, name=?, price_id=?, tier=?, status=?,
                      bad_since=?, updated_at=? WHERE id=?""",
                   (customer_id, (email or old["email"]).strip().lower(), " ".join(str(name or old["name"]).split())[:80],
                    price_id, tier, status, bad_since, now, sid))
    else:
        db.execute("""INSERT INTO cp_subscriptions (id, customer_id, email, name, price_id, tier, status, bad_since,
                      first_seen_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                   (sid, customer_id, str(email).strip().lower(), " ".join(str(name).split())[:80], price_id, tier,
                    status, bad_since, now, now))
    return sid


def _cut_reason(s: dict) -> str:
    """Why this subscription has no access right now ('' means it has access)."""
    if not master_on():
        return "All subscriptions are switched off by the owner."
    if s["tier"] not in config.SUB_TIERS:
        return "Its CheckoutPage price doesn't match a Carcass plan."
    if not tier_on(s["tier"]):
        return f"The {config.SUB_TIERS[s['tier']]['name']} plan is switched off."
    if s["hold"]:
        return "Paused by the owner."
    if s["status"] in config.SUB_OK_STATUSES:
        return ""
    if config.SUB_GRACE_HOURS > 0 and s["bad_since"]:
        if datetime.fromisoformat(s["bad_since"]) + timedelta(hours=config.SUB_GRACE_HOURS) > datetime.now(timezone.utc):
            return ""
    if s["status"] in ("canceled", "cancelled", "completed", "ended", "missing"):
        return "The subscription has ended."
    return f"Payment didn't go through (CheckoutPage status: {s['status']})."


def _workspace_for(s: dict) -> int | None:
    """The subscriber's workspace, made on first access. One workspace per email."""
    if s["workspace_id"]:
        return s["workspace_id"]
    if not s["email"]:
        return None
    same = db.row("SELECT workspace_id FROM cp_subscriptions WHERE email = ? AND workspace_id IS NOT NULL LIMIT 1",
                  (s["email"],))
    if same:
        ws_id = same["workspace_id"]
    else:
        ws, _token = db.create_workspace(s["name"] or s["email"].split("@")[0], s["email"])
        ws_id = ws["id"]
        # The plan grants credits, not sign-up. And a practice plan is shut to the agents from the first moment.
        db.execute("UPDATE workspaces SET credits = 0, access_cut = ? WHERE id = ?",
                   (PRACTICE_ONLY if s["tier"] == config.PRACTICE else "", ws_id))
        tier = config.SUB_TIERS[s["tier"]]["name"]
        db.post(db.owner_workspace()["id"], "system",
                f"New {tier} subscriber: {s['name'] or s['email']}. Their workspace is ready. Open the Sales page "
                "(/sales) and press Issue sign-in key to get the link to send them.", "sales")
        if s["tier"] != config.PRACTICE:
            db.post(ws_id, "system", f"Welcome to Carcass {tier}. Add agents from the Market to get started.")
    db.execute("UPDATE cp_subscriptions SET workspace_id = ? WHERE id = ?", (ws_id, s["id"]))
    return ws_id


def _grant(s: dict, ws_id: int) -> None:
    """Monthly credits while paid, and a share once during a trial."""
    tier = config.SUB_TIERS[s["tier"]]
    if not tier["credits"]:
        return
    now = datetime.now(timezone.utc)
    if s["status"] == "active":
        last = s["paid_grant_at"]
        if last and datetime.fromisoformat(last) + GRANT_EVERY > now:
            return
        credits, col, note = tier["credits"], "paid_grant_at", f"{tier['name']} plan: monthly credits"
    elif s["status"] == "trialing" and not s["trial_grant_at"] and not s["paid_grant_at"]:
        credits, col, note = int(tier["credits"] * config.SUB_TRIAL_SHARE), "trial_grant_at", f"{tier['name']} trial credits"
    else:
        return
    db.execute(f"UPDATE cp_subscriptions SET {col} = ? WHERE id = ?", (now.isoformat(timespec="seconds"), s["id"]))
    if credits > 0:
        db.add_credits(ws_id, credits)
        db.log_money(ws_id, "credit_grant", 0, note, credits=credits)


def _tell(changed: dict, s: dict, cut: str) -> None:
    """Tell the owner that this subscriber lost access, or has it back."""
    who, what = s["name"] or s["email"], "Access to Crash Test" if s["tier"] == config.PRACTICE else "Access"
    changed["cut" if cut else "opened"].append(who)
    db.post(db.owner_workspace()["id"], "system",
            f"{what} cut for {who}: {cut}" if cut else f"{what} restored for {who}.", "sales")


def apply_access() -> dict:
    """Work out every subscriber's access and set each workspace's plan and cut-off to match."""
    changed = {"opened": [], "cut": []}
    practised = {r["workspace_id"]: r["had"] for r in db.rows(   # who had Crash Test before this check: 1 yes, 0 not any more
        "SELECT workspace_id, MAX(access) AS had FROM cp_subscriptions WHERE tier = ? AND workspace_id IS NOT NULL "
        "GROUP BY workspace_id", (config.PRACTICE,))}
    for s in db.rows("SELECT * FROM cp_subscriptions ORDER BY first_seen_at"):
        reason = _cut_reason(s)
        if not reason and not s["workspace_id"]:
            if not _workspace_for(s):
                reason = "CheckoutPage didn't give an email for this subscriber."
            s = db.row("SELECT * FROM cp_subscriptions WHERE id = ?", (s["id"],))
        db.execute("UPDATE cp_subscriptions SET access = ?, reason = ? WHERE id = ?", (0 if reason else 1, reason, s["id"]))
        if not reason and s["workspace_id"]:
            _grant(s, s["workspace_id"])
    for w in db.rows("SELECT DISTINCT workspace_id FROM cp_subscriptions WHERE workspace_id IS NOT NULL"):
        ws_id = w["workspace_id"]
        ws = db.get_workspace(ws_id)
        if not ws or ws["is_owner"]:
            continue
        subs = db.rows("SELECT * FROM cp_subscriptions WHERE workspace_id = ?", (ws_id,))
        practice = sorted((s for s in subs if s["tier"] == config.PRACTICE), key=lambda s: s["access"])
        if practice and practised.get(ws_id, practice[-1]["access"]) != practice[-1]["access"]:
            _tell(changed, practice[-1], practice[-1]["reason"])
        agents = [s for s in subs if s["tier"] != config.PRACTICE]
        live = [s for s in agents if s["access"]]
        best = max(live or agents or subs, key=lambda s: config.BRAIN_RANK.get(config.SUB_TIERS.get(s["tier"], {}).get("ceiling"), -1))
        cut = "" if live else (best["reason"] or "No active subscription.") if agents else PRACTICE_ONLY
        was = ws["access_cut"]
        if cut != was or best["tier"] != ws["plan"]:
            db.execute("UPDATE workspaces SET access_cut = ?, plan = ? WHERE id = ?", (cut, best["tier"], ws_id))
            if PRACTICE_ONLY in (cut, was):
                continue   # a first plan of the other kind is neither a pause nor a return
            if cut and not was:
                _tell(changed, best, cut)
            elif not cut and was:
                _tell(changed, best, "")
                db.post(ws_id, "system", "Your subscription is active again. Welcome back.")
    return changed


# ---- syncing ----------------------------------------------------------------------

_sync_lock = threading.Lock()
_last_full = {"t": 0.0}


def sync() -> dict:
    """Read every subscription from CheckoutPage, then apply access. Safe to call any time."""
    if not enabled():
        return {"ok": False, "error": "Set CARCASS_CHECKOUTPAGE_KEY to connect CheckoutPage."}
    with _sync_lock:
        _last_full["t"] = time.monotonic()
        try:
            prices = price_index()
            subs, complete = _list("subscriptions")
            customers: dict = {}
            seen = {sid for sid in (upsert(s, prices, customers) for s in subs) if sid}
            if complete:   # gone from a full listing: deleted on CheckoutPage, so no access
                for s in db.rows("SELECT id FROM cp_subscriptions WHERE status != 'missing'"):
                    if s["id"] not in seen:
                        db.execute("UPDATE cp_subscriptions SET status = 'missing', bad_since = COALESCE(bad_since, ?), "
                                   "updated_at = ? WHERE id = ?", (db.now(), db.now(), s["id"]))
        except CheckoutPageError as e:
            meta_set(LAST_ERROR_KEY, f"{db.now()} {e}")
            log.warning("CheckoutPage sync failed: %s", e)
            changed = apply_access()   # switches still apply when CheckoutPage is unreachable
            return {"ok": False, "error": str(e), **changed}
        meta_set(LAST_SYNC_KEY, db.now())
        meta_set(LAST_ERROR_KEY, "")
        return {"ok": True, "subscriptions": len(seen), "complete": complete, **apply_access()}


def sync_soon(min_gap: float = 10.0) -> bool:
    """Webhook path: sync unless one ran in the last few seconds (a flood can't hammer the API)."""
    if time.monotonic() - _last_full["t"] < min_gap or _sync_lock.locked():
        return False
    sync()
    return True


def verify_signature(body: bytes, header: str) -> bool:
    """HMAC-SHA256 of the raw body with the webhook signing secret, hex, with or without "sha256="."""
    secret = config.CHECKOUTPAGE_WEBHOOK_SECRET
    if not secret:
        return True
    sent = (header or "").strip()
    sent = sent.split("=", 1)[1] if sent.lower().startswith("sha256=") else sent
    good = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return bool(sent) and hmac.compare_digest(sent.lower(), good)


async def loop() -> None:
    while True:
        try:
            await asyncio.to_thread(sync)
        except Exception:   # the shut-off loop must keep running whatever one pass does
            log.exception("CheckoutPage sync crashed")
        await asyncio.sleep(max(60.0, config.CHECKOUTPAGE_SYNC_MINUTES * 60))


# ---- owner switches -------------------------------------------------------------------

def set_master(on: bool) -> dict:
    meta_set(MASTER_KEY, "on" if on else "off")
    db.post(db.owner_workspace()["id"], "owner",
            "Master switch ON: subscribers have access again." if on else
            "Master switch OFF: every subscriber's access is cut.", "sales")
    return apply_access()


def set_tier(tier: str, on: bool) -> dict:
    if tier not in config.SUB_TIERS:
        raise KeyError(tier)
    meta_set(TIER_OFF_KEY + tier, "" if on else "1")
    return apply_access()


def set_hold(sub_id: str, hold: bool) -> dict:
    if not db.row("SELECT 1 FROM cp_subscriptions WHERE id = ?", (sub_id,)):
        raise KeyError(sub_id)
    db.execute("UPDATE cp_subscriptions SET hold = ? WHERE id = ?", (1 if hold else 0, sub_id))
    return apply_access()


def issue_key(sub_id: str) -> str:
    """A new sign-in key for a subscriber's workspace. Their old key stops working."""
    s = db.row("SELECT * FROM cp_subscriptions WHERE id = ?", (sub_id,))
    if not s or not s["workspace_id"]:
        raise KeyError(sub_id)
    return db.reissue_token(s["workspace_id"])


def summary() -> dict:
    subs = db.rows("""SELECT s.id, s.email, s.name, s.tier, s.status, s.hold, s.access, s.reason, s.workspace_id,
                             s.first_seen_at, s.updated_at, w.credits FROM cp_subscriptions s
                      LEFT JOIN workspaces w ON w.id = s.workspace_id ORDER BY s.first_seen_at DESC""")
    return {
        "enabled": enabled(),
        "master": master_on(),
        "grace_hours": config.SUB_GRACE_HOURS,
        "sync_minutes": config.CHECKOUTPAGE_SYNC_MINUTES,
        "webhook_signed": bool(config.CHECKOUTPAGE_WEBHOOK_SECRET),
        "last_sync": meta_get(LAST_SYNC_KEY, ""),
        "last_error": meta_get(LAST_ERROR_KEY, ""),
        "tiers": [{"id": k, "name": t["name"], "ceiling": t["ceiling"],
                   "model": "" if k == config.PRACTICE else config.BRAIN_MODELS[t["ceiling"]],
                   "credits": t["credits"], "on": tier_on(k),
                   "subscribers": sum(1 for s in subs if s["tier"] == k and s["access"])}
                  for k, t in config.SUB_TIERS.items()],
        "subscribers": subs,
    }
