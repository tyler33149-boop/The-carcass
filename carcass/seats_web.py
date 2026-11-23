"""Web layer for employee seats, the audit log and read-only share links (the logic lives in rbac.py).

Owner only (X-Token header):
  GET    /api/seats                   every seat, with today's spend
  POST   /api/seats                   add (or update) a seat; a new seat's token is shown this once
  POST   /api/seats/{user_id}/token   a new token for a seat; the old one stops working
  DELETE /api/seats/{user_id}         switch a seat off
  GET    /api/audit?limit=            the append-only audit log, newest first

A seat (X-Seat-Token header):
  GET  /api/seat/me                   who the seat is and what its role allows
  POST /api/seat/tasks                give an agent a task, within the seat's role, department and allowance
  GET  /api/seat/board?channel=       the board posts this seat may read

Share links (X-Token header; any workspace, for its own tasks):
  POST /api/tasks/{task_id}/share     a read-only link to one task
  GET  /api/shares                    this workspace's links (never their tokens)
  POST /api/shares/revoke             turn a link off by its URL or token, or every link to a task

Public, no sign-in:
  GET  /s/{token}                     the shared task: agent, prompt and result, read-only
"""

import html
import secrets
from urllib.parse import unquote

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

from . import config, db, rbac, runtime, sales_web

router = APIRouter()


def owner_dep(x_token: str = Header(default="")) -> dict:
    from .app import owner_only, workspace  # imported here because app.py includes this router

    return owner_only(workspace(x_token))


def workspace_dep(x_token: str = Header(default="")) -> dict:
    from .app import workspace

    return workspace(x_token)


def seat_dep(x_seat_token: str = Header(default="")) -> dict:
    """The signed-in seat. Switched-off seats and unknown tokens get 401."""
    seat = rbac.user_for_token(x_seat_token) if x_seat_token else None
    ws = db.get_workspace(seat["workspace_id"]) if seat else None
    if not seat or not ws:
        raise HTTPException(401, "Sign in with your seat token.")
    if ws.get("access_cut") and not ws["is_owner"]:   # the subscription shut-off pauses its seats too
        raise HTTPException(402, "This workspace's Carcass plan is paused, so its seats are paused too.")
    return seat


OWNER = Depends(owner_dep)
WS = Depends(workspace_dep)
SEAT = Depends(seat_dep)


def _audit(ws_id: int, who: str, action: str, target: str) -> None:
    """Owner and workspace actions go in the same append-only log as seat actions."""
    rbac._log({"workspace_id": ws_id, "user_id": who, "department": "all"}, action, target, 0.0)


# ---- owner: seats and the audit log -----------------------------------------------

class SeatIn(BaseModel):
    email: str = Field(min_length=3, max_length=300)
    full_name: str = Field(min_length=1, max_length=200)
    department: str = Field(default="", max_length=40)
    role: str = Field(default="operator", max_length=40)
    allowance_usd: float = Field(default=5.0, ge=0, le=10_000)


@router.get("/api/seats")
def seats(ws: dict = OWNER):
    return rbac.list_seats(ws["id"])


@router.post("/api/seats")
def add_seat(body: SeatIn, ws: dict = OWNER):
    email = body.email.strip().lower()
    before = db.row("SELECT is_active FROM enterprise_users WHERE workspace_id = ? AND email = ?", (ws["id"], email))
    try:
        # Held under the database lock: a switched-off seat brought back gets a new token before
        # anyone can use it, so a token that leaked before it was switched off stays dead.
        with db.tx():
            seat, token = rbac.provision_user(ws["id"], email, body.full_name, body.department, body.role,
                                              body.allowance_usd)
            if before and not before["is_active"]:
                token = rbac.reissue_token(ws["id"], seat["user_id"])
    except ValueError as e:
        raise HTTPException(400, str(e))
    _audit(ws["id"], "owner", "provision_seat", f"seat:{seat['user_id']}")
    if token:
        note = "Give this token to the person now. It is shown only this once."
    else:
        note = "This person already had a seat, so it was updated. Their token is unchanged."
    return {"seat": rbac.public(rbac.get_user(seat["user_id"])), "token": token, "note": note}


@router.post("/api/seats/{user_id}/token")
def reissue_seat_token(user_id: str, ws: dict = OWNER):
    token = rbac.reissue_token(ws["id"], user_id)
    if not token:
        raise HTTPException(404, "No such seat.")
    _audit(ws["id"], "owner", "reissue_seat_token", f"seat:{user_id}")
    return {"token": token, "note": "The old token no longer works. This one is shown only this once."}


@router.delete("/api/seats/{user_id}")
def deactivate_seat(user_id: str, ws: dict = OWNER):
    if not rbac.deactivate(ws["id"], user_id):
        raise HTTPException(404, "No such seat.")
    _audit(ws["id"], "owner", "deactivate_seat", f"seat:{user_id}")
    return {"ok": True}


@router.get("/api/audit")
def audit(limit: int = 200, ws: dict = OWNER):
    return rbac.audit_log(ws["id"], max(1, min(limit, 1000)))


# ---- a seat's own endpoints -----------------------------------------------------------

@router.get("/api/seat/me")
def seat_me(seat: dict = SEAT):
    return rbac.public(seat) | {"permissions": sorted(rbac.ROLES.get(seat["role"], ())),
                                "spent_today": round(rbac.spent_today(seat["user_id"]), 4)}


class SeatTask(BaseModel):
    agent_id: int
    prompt: str = Field(min_length=1, max_length=20_000)


@router.post("/api/seat/tasks")
def seat_task(body: SeatTask, seat: dict = SEAT):
    ws_id = seat["workspace_id"]
    agent = db.get_agent(body.agent_id, ws_id)
    if not agent:
        raise HTTPException(404, "No such agent.")
    if db.queue_size(ws_id) >= config.QUEUE_LIMIT:   # checked first, so a full queue charges nothing
        raise HTTPException(429, f"This station already has {config.QUEUE_LIMIT} tasks queued or running. "
                            "Wait for some to finish.")
    # The run's ceiling is held against the allowance now; the post-mortem settles the real cost.
    estimate, target = runtime.run_estimate(agent), f"agent:{agent['id']}"
    try:
        # An agent with no department belongs to nobody, so only seats that see every department may use it.
        rbac.authorize_action(seat, "run_agents", agent.get("department") or "unassigned", estimate, target)
    except (PermissionError, rbac.AllowanceExceeded) as e:
        raise HTTPException(403, str(e))
    try:
        task_id = db.add_task(agent["id"], body.prompt, source=f"seat:{seat['full_name']}"[:60],
                              requested_by=seat["user_id"])
    except db.QueueFull as e:
        rbac.log_cost_adjustment(seat["user_id"], -estimate, target)   # nothing was queued: give the hold back
        raise HTTPException(429, str(e))
    return {"task_id": task_id, "estimate_usd": estimate}


# A post is a seat's own work when it is the result the scheduler posts for a task the seat asked
# for: "Task #<id> <status> ...", written by that task's agent.
OWN_WORK = ("(b.body LIKE 'Task #%' AND (CAST(substr(b.body, 7, instr(substr(b.body, 7), ' ') - 1) AS INTEGER), "
            "b.author) IN (SELECT t.id, a.name FROM tasks t JOIN agents a ON a.id = t.agent_id "
            "WHERE t.workspace_id = ? AND t.requested_by = ?))")
DEPARTMENT = ("(b.channel = ? OR b.author IN (SELECT name FROM agents WHERE workspace_id = ? AND department = ?))")


@router.get("/api/seat/board")
def seat_board(limit: int = 60, channel: str | None = None, seat: dict = SEAT):
    ws_id, limit = seat["workspace_id"], max(1, min(limit, 200))
    channel = (channel or "").strip()[:40] or None
    if rbac.can(seat, "view_all_boards"):
        return {"scope": "all", "posts": db.board(ws_id, limit, channel)}
    own_params = (ws_id, seat["user_id"])
    if rbac.can(seat, "view_dept_boards"):
        scope, where = "department", f"({DEPARTMENT} OR {OWN_WORK})"
        params = (seat["department"], ws_id, seat["department"]) + own_params
    elif rbac.can(seat, "view_own_boards"):
        scope, where, params = "own", OWN_WORK, own_params
    else:
        raise HTTPException(403, "This seat can't read the board.")
    sql = f"SELECT b.* FROM board b WHERE b.workspace_id = ? AND {where}"
    params = (ws_id,) + params
    if channel:
        sql, params = sql + " AND b.channel = ?", params + (channel,)
    return {"scope": scope, "posts": db.rows(sql + " ORDER BY b.id DESC LIMIT ?", params + (limit,))}


# ---- share links -------------------------------------------------------------------------

@router.post("/api/tasks/{task_id}/share")
def share_task(task_id: int, request: Request, ws: dict = WS):
    if not db.row("SELECT 1 FROM tasks WHERE id = ? AND workspace_id = ?", (task_id, ws["id"])):
        raise HTTPException(404, "No such task.")
    token = secrets.token_urlsafe(32)
    who = "owner" if ws["is_owner"] else "workspace"
    db.execute("INSERT INTO shares (token_hash, workspace_id, task_id, created_by, revoked, created_at) "
               "VALUES (?,?,?,?,0,?)", (db.hash_token(token), ws["id"], task_id, who, db.now()))
    _audit(ws["id"], who, "share_task", f"task:{task_id}")
    return {"url": f"{sales_web.public_base(request)}/s/{token}",
            "note": "Anyone with this link can read this task's prompt and result. Revoke it when you're done."}


@router.get("/api/shares")
def shares(ws: dict = WS):
    found = db.rows("SELECT task_id, created_at, revoked FROM shares WHERE workspace_id = ? ORDER BY rowid DESC",
                    (ws["id"],))
    return [s | {"revoked": bool(s["revoked"])} for s in found]


class Revoke(BaseModel):
    url_or_token: str = Field(default="", max_length=2000)
    task_id: int | None = None   # or turn off every link to this task (the list never shows tokens)


def token_from(url_or_token: str) -> str:
    value = url_or_token.strip()
    if "/s/" in value:
        value = value.rsplit("/s/", 1)[1]
    return unquote(value.split("#", 1)[0].split("?", 1)[0].strip("/"))


@router.post("/api/shares/revoke")
def revoke_share(body: Revoke, ws: dict = WS):
    who = "owner" if ws["is_owner"] else "workspace"
    if body.url_or_token.strip():
        token_hash = db.hash_token(token_from(body.url_or_token))
        found = db.row("SELECT task_id FROM shares WHERE token_hash = ? AND workspace_id = ?", (token_hash, ws["id"]))
        if not found:
            raise HTTPException(404, "No such share link.")
        db.execute("UPDATE shares SET revoked = 1 WHERE token_hash = ?", (token_hash,))
        _audit(ws["id"], who, "revoke_share", f"task:{found['task_id']}")
        return {"ok": True, "revoked": 1}
    if body.task_id is not None:
        n = db.row("SELECT COUNT(*) n FROM shares WHERE workspace_id = ? AND task_id = ? AND revoked = 0",
                   (ws["id"], body.task_id))["n"]
        if not n:
            raise HTTPException(404, "That task has no live share links.")
        db.execute("UPDATE shares SET revoked = 1 WHERE workspace_id = ? AND task_id = ?", (ws["id"], body.task_id))
        _audit(ws["id"], who, "revoke_share", f"task:{body.task_id}")
        return {"ok": True, "revoked": n}
    raise HTTPException(400, "Give the share link (or its token) to turn off.")


# ---- the public read-only page -------------------------------------------------------------

SHARE_HEADERS = sales_web.PRIVATE | {
    # Nothing on this page runs, loads or submits: no scripts, images, frames or forms.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; "
                               "form-action 'none'; frame-ancestors 'none'",
}
SHARE_CSS = "pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:0}"
MAX_SHOWN = 200_000   # characters of prompt or result on the page


def share_page(title: str, body: str, status: int = 200) -> HTMLResponse:
    doc = (f'<!doctype html><html lang="en"><head><meta charset="utf-8">'
           f'<meta name="viewport" content="width=device-width,initial-scale=1">'
           f'<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">'
           f'<title>{html.escape(title)} · {html.escape(config.SHOP_NAME)}</title>'
           f'<style>{sales_web.CSS}{SHARE_CSS}</style></head><body><main>{body}</main></body></html>')
    return HTMLResponse(doc, status_code=status, headers=SHARE_HEADERS)


def not_found() -> HTMLResponse:
    return share_page("Link not found", '<h1>Link not found</h1><div class="card"><p>This link isn\'t valid, '
                      "or it was turned off.</p></div>", 404)


@router.get("/s/{token}", response_class=HTMLResponse)
def shared_task(token: str):
    if not token or len(token) > 128:
        return not_found()
    share = db.row("SELECT workspace_id, task_id FROM shares WHERE token_hash = ? AND revoked = 0",
                   (db.hash_token(token),))
    ws = db.get_workspace(share["workspace_id"]) if share else None
    if not share or not ws or (ws.get("access_cut") and not ws["is_owner"]):
        return not_found()
    t = db.row("SELECT agent_id, prompt, status, result, finished_at FROM tasks WHERE id = ? AND workspace_id = ?",
               (share["task_id"], share["workspace_id"]))
    if not t:
        return not_found()
    agent = db.get_agent(t["agent_id"], share["workspace_id"])
    e = html.escape
    name = agent["name"] if agent else "An agent"
    when = f" · {e((t['finished_at'] or '')[:10])}" if t["finished_at"] else ""
    result = t["result"] if t["result"] else "Not finished yet."
    body = (f'<h1>{e(name)}</h1><p class="muted">Shared task · {e(t["status"])}{when}</p>'
            f'<div class="card"><h2>Asked</h2><pre>{e(t["prompt"][:MAX_SHOWN])}</pre></div>'
            f'<div class="card"><h2>Result</h2><pre>{e(result[:MAX_SHOWN])}</pre></div>'
            '<p class="muted">A read-only link. Whoever shared it can turn it off at any time.</p>')
    return share_page("Shared task", body)
