"""Seats: employee logins with roles, departments and daily spend allowances (Module C, adapted).

A seat belongs to a workspace (normally the owner's). Its token works wherever a workspace token
does, but only for what its role allows:

    admin            manage seats, decide approvals, run agents anywhere, see everything
    department_lead  run agents and approve skill upgrades in its own department
    operator         run agents in its own department and see its own work
    auditor          read everything, change nothing

Every authorised action is written to rbac_audit_log. Triggers make that log append-only, so
the database itself refuses to edit or delete an entry.
"""

import re
import secrets
from datetime import datetime, timezone

from . import config, db

ROLES = {
    "admin": {"manage_users", "edit_caps", "approve_skill_evolution", "decide_approvals", "run_agents",
              "use_shop_floor", "view_all_boards", "export_docs"},
    "department_lead": {"approve_skill_evolution", "run_agents", "use_shop_floor", "view_dept_boards", "export_docs"},
    "operator": {"run_agents", "use_shop_floor", "view_own_boards", "export_docs"},
    "auditor": {"view_all_boards", "export_docs"},
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS enterprise_users (
    user_id TEXT PRIMARY KEY,
    workspace_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    department TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'operator',
    daily_token_allowance_usd REAL NOT NULL DEFAULT 5.00,
    token_hash TEXT UNIQUE,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    UNIQUE (workspace_id, email)
);
CREATE TABLE IF NOT EXISTS rbac_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    department TEXT NOT NULL,
    action TEXT NOT NULL,
    target_resource TEXT,
    cost_usd REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rbac_audit_user ON rbac_audit_log (user_id, created_at);
CREATE TRIGGER IF NOT EXISTS rbac_audit_no_update BEFORE UPDATE ON rbac_audit_log
BEGIN SELECT RAISE(ABORT, 'rbac_audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS rbac_audit_no_delete BEFORE DELETE ON rbac_audit_log
BEGIN SELECT RAISE(ABORT, 'rbac_audit_log is append-only'); END;
"""

EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$")


class AllowanceExceeded(RuntimeError):
    """The seat's daily spend allowance would be exceeded."""


def _check_department(role: str, department: str) -> str:
    department = (department or "").strip().lower()
    if role in ("admin", "auditor") and department in ("", "all"):
        return "all"
    if department not in config.DEPARTMENTS:
        raise ValueError(f"Department must be one of: {', '.join(config.DEPARTMENTS)}.")
    return department


def provision_user(ws_id: int, email: str, full_name: str, department: str, role: str = "operator",
                   allowance_usd: float = 5.00, user_id: str | None = None) -> tuple[dict, str | None]:
    """Create or update a seat. Returns (seat, token); the token is only returned for a new seat."""
    if role not in ROLES:
        raise ValueError(f"Role must be one of: {', '.join(ROLES)}.")
    email = (email or "").strip().lower()
    if not EMAIL.match(email):
        raise ValueError("Give a valid email address.")
    full_name = " ".join((full_name or "").split())[:80]
    if not full_name:
        raise ValueError("Give the person's name.")
    department = _check_department(role, department)
    allowance = max(0.0, min(float(allowance_usd), 10_000.0))
    existing = db.row("SELECT * FROM enterprise_users WHERE workspace_id = ? AND (user_id = ? OR email = ?)",
                      (ws_id, user_id or "", email))
    if existing:
        db.execute("UPDATE enterprise_users SET full_name=?, department=?, role=?, daily_token_allowance_usd=?, "
                   "is_active=1 WHERE user_id=?", (full_name, department, role, allowance, existing["user_id"]))
        return get_user(existing["user_id"]), None
    token = secrets.token_urlsafe(24)
    uid = user_id or "u_" + secrets.token_hex(6)
    db.execute("INSERT INTO enterprise_users (user_id, workspace_id, email, full_name, department, role, "
               "daily_token_allowance_usd, token_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
               (uid, ws_id, email, full_name, department, role, allowance, db.hash_token(token), db.now()))
    return get_user(uid), token


def get_user(user_id: str) -> dict | None:
    return db.row("SELECT * FROM enterprise_users WHERE user_id = ?", (user_id,))


def public(seat: dict) -> dict:
    return {k: seat[k] for k in ("user_id", "email", "full_name", "department", "role",
                                 "daily_token_allowance_usd", "is_active", "created_at")}


def list_seats(ws_id: int) -> list[dict]:
    return [public(s) | {"spent_today": round(spent_today(s["user_id"]), 4)}
            for s in db.rows("SELECT * FROM enterprise_users WHERE workspace_id = ? ORDER BY created_at", (ws_id,))]


def reissue_token(ws_id: int, user_id: str) -> str | None:
    if not db.row("SELECT 1 FROM enterprise_users WHERE user_id = ? AND workspace_id = ?", (user_id, ws_id)):
        return None
    token = secrets.token_urlsafe(24)
    db.execute("UPDATE enterprise_users SET token_hash = ?, is_active = 1 WHERE user_id = ?",
               (db.hash_token(token), user_id))
    return token


def deactivate(ws_id: int, user_id: str) -> bool:
    found = db.row("SELECT 1 FROM enterprise_users WHERE user_id = ? AND workspace_id = ?", (user_id, ws_id))
    if found:
        db.execute("UPDATE enterprise_users SET is_active = 0 WHERE user_id = ?", (user_id,))
    return bool(found)


def user_for_token(token: str) -> dict | None:
    return db.row("SELECT * FROM enterprise_users WHERE token_hash = ? AND is_active = 1", (db.hash_token(token),))


def can(seat: dict | None, permission: str) -> bool:
    return bool(seat) and permission in ROLES.get(seat["role"], set())


def sees_department(seat: dict, department: str) -> bool:
    return seat["role"] in ("admin", "auditor") or seat["department"] == (department or "").lower()


def spent_today(user_id: str) -> float:
    today = datetime.now(timezone.utc).date().isoformat()
    r = db.row("SELECT COALESCE(SUM(cost_usd), 0) s FROM rbac_audit_log WHERE user_id = ? AND created_at >= ?",
               (user_id, today))
    return float(r["s"])


def _log(seat: dict, action: str, target: str | None, cost: float) -> None:
    db.execute("INSERT INTO rbac_audit_log (workspace_id, user_id, department, action, target_resource, cost_usd, "
               "created_at) VALUES (?,?,?,?,?,?,?)",
               (seat["workspace_id"], seat["user_id"], seat["department"], action, target, cost, db.now()))


def authorize_action(seat: dict, permission: str, target_department: str | None = None,
                     estimated_cost_usd: float = 0.0, target_resource: str | None = None) -> dict:
    """Check role, department and allowance, then write the audit entry. Raises on refusal."""
    fresh = get_user(seat["user_id"])
    if not fresh or not fresh["is_active"]:
        raise PermissionError("This seat is inactive.")
    if permission not in ROLES.get(fresh["role"], set()):
        raise PermissionError(f"The {fresh['role']} role can't do that ({permission}).")
    if target_department and not sees_department(fresh, target_department):
        raise PermissionError(f"{fresh['department'].title()} seats can't act in {target_department}.")
    if estimated_cost_usd > 0 and spent_today(fresh["user_id"]) + estimated_cost_usd > fresh["daily_token_allowance_usd"]:
        raise AllowanceExceeded(f"Today's allowance for this seat (${fresh['daily_token_allowance_usd']:.2f}) is used up.")
    _log(fresh, permission, target_resource or target_department, float(estimated_cost_usd))
    return fresh


def log_cost_adjustment(user_id: str, amount: float, target: str) -> None:
    """After a run, correct the estimate charged up front to what the run really cost."""
    seat = get_user(user_id)
    if seat and abs(amount) > 1e-9:
        _log(seat, "run_cost_adjustment", target, float(amount))


def audit_log(ws_id: int, limit: int = 200) -> list[dict]:
    return db.rows("SELECT * FROM rbac_audit_log WHERE workspace_id = ? ORDER BY id DESC LIMIT ?",
                   (ws_id, min(limit, 1000)))
