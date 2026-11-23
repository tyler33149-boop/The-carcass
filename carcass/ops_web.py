"""Web layer for engineering artifacts, skill versions and spend controls.

The logic lives in eng_sandbox.py, evolution_worker.py and learning_db.py; this file only checks
who is asking and turns errors into plain-English HTTP answers.

Any signed-in workspace (X-Token header), always inside that workspace:
  GET  /api/artifacts/{job_id}             the result files of one engineering job
  GET  /api/artifacts/{job_id}/{filename}  download one of them
  GET  /api/spend/today                    today's API and ad spend against the caps, and net profit
  GET  /api/lessons?skill=&limit=          the strongest field lessons this workspace has learned

Owner only:
  GET  /api/skills/versions?skill=&full=   every version of the skills (a preview, not the text)
  GET  /api/skills/versions/{id}           one version with its full text
  POST /api/skills/versions/{id}/activate  switch a skill to that version (manual rollback or promote)
  POST /api/ad-spend                       record ad spend; refused unless the business is in profit

app.decide() calls on_approval_decided() so that deciding a "skill" approval actually upgrades
(or discards) the skill.
"""

from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import catalog, config, db, eng_sandbox, evolution_worker, learning_db

router = APIRouter()

PREVIEW_CHARS = 200
SKILL_PATTERN = catalog.SKILL_NAME.pattern
DOWNLOAD_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",  # an SVG opened on its own runs no script
}
VERSION_SUMMARY = ("id, skill_name, version_tag, status, is_active, runs_count, ok_count, total_profit, "
                   f"approval_id, created_at, length(content) AS chars, substr(content, 1, {PREVIEW_CHARS}) AS preview")


def ws_dep(x_token: str = Header(default="")) -> dict:
    from .app import workspace  # imported here because app.py includes this router

    return workspace(x_token)


def owner_dep(x_token: str = Header(default="")) -> dict:
    from .app import owner_only, workspace  # imported here because app.py includes this router

    return owner_only(workspace(x_token))


WS = Depends(ws_dep)
OWNER = Depends(owner_dep)


# ---- engineering artifacts --------------------------------------------------------

def _job_folder(ws_id: int, job_id: str) -> Path:
    # fullmatch, not match: the pattern's "$" would also accept a trailing newline.
    if not eng_sandbox.JOB_ID.fullmatch(job_id or ""):
        raise HTTPException(400, "Job ids use letters, digits, - and _ (up to 64), e.g. CAB-711.")
    return eng_sandbox.job_dir(ws_id, job_id)


@router.get("/api/artifacts/{job_id}")
def list_job_artifacts(job_id: str, ws: dict = WS) -> list[str]:
    return eng_sandbox.list_artifacts(_job_folder(ws["id"], job_id))


@router.get("/api/artifacts/{job_id}/{filename}")
def download_artifact(job_id: str, filename: str, ws: dict = WS):
    _job_folder(ws["id"], job_id)
    path = eng_sandbox.artifact_path(ws["id"], job_id, filename)  # None for anything outside the job folder
    if path is None:
        raise HTTPException(404, "No such file in that job.")
    return FileResponse(path, filename=path.name, media_type="application/octet-stream", headers=DOWNLOAD_HEADERS)


# ---- skill versions (self-improving skills) -----------------------------------------

def _active_ids(skill: str = "") -> dict[str, int]:
    """Skill name -> live version id (the newest active row, as learning_db.active_version picks it)."""
    sql = "SELECT skill_name, MAX(id) AS id FROM skill_versions WHERE is_active = 1"
    params: tuple = ()
    if skill:
        sql, params = sql + " AND skill_name = ?", (skill,)
    return {r["skill_name"]: r["id"] for r in db.rows(sql + " GROUP BY skill_name", params)}


def _version(version_id: int, columns: str = "*") -> dict:
    v = db.row(f"SELECT {columns} FROM skill_versions WHERE id = ?", (version_id,))
    if not v:
        raise HTTPException(404, "No such skill version.")
    v["is_active"] = bool(v["is_active"])
    return v


@router.get("/api/skills/versions")
def skill_versions(skill: str = Query(default="", max_length=60), full: bool = False,
                   limit: int = Query(default=200, ge=1, le=1000), ws: dict = OWNER):
    columns = VERSION_SUMMARY + (", content" if full else "")
    sql, params = f"SELECT {columns} FROM skill_versions", ()
    if skill:
        sql, params = sql + " WHERE skill_name = ?", (skill,)
    versions = db.rows(sql + " ORDER BY skill_name, id DESC LIMIT ?", params + (limit,))
    for v in versions:
        v["is_active"] = bool(v["is_active"])
    return {"versions": versions, "active": _active_ids(skill)}


@router.get("/api/skills/versions/{version_id}")
def skill_version(version_id: int, ws: dict = OWNER):
    return _version(version_id)


@router.post("/api/skills/versions/{version_id}/activate")
def activate_skill_version(version_id: int, ws: dict = OWNER):
    v = _version(version_id)
    if v["status"] == "proposed" and v["approval_id"] and db.row(
            "SELECT 1 FROM approvals WHERE id = ? AND status = 'pending'", (v["approval_id"],)):
        raise HTTPException(409, f"This upgrade is waiting on approval #{v['approval_id']}. "
                            "Approve or deny it on the Approvals screen.")
    try:
        evolution_worker.activate(version_id)
    except ValueError as err:
        raise HTTPException(404, str(err))
    db.post(ws["id"], "owner", f"Skill '{v['skill_name']}' switched to version {v['version_tag']} by hand.", "status")
    return {"ok": True, "version": _version(version_id, VERSION_SUMMARY)}


def on_approval_decided(approval: dict, decision: str) -> str | None:
    """Called by app.decide() once the owner decides. A "skill" approval upgrades or discards
    that skill and the result is returned as a message; any other kind returns None."""
    if approval.get("kind") != "skill":
        return None
    return evolution_worker.apply_decision(approval, decision)


# ---- spend controls --------------------------------------------------------------

def _ad_spent_today(ws_id: int) -> float:
    today = datetime.now(timezone.utc).date().isoformat()
    r = db.row("SELECT COALESCE(SUM(ad_spend_usd), 0) s FROM daily_spend_ledger "
               "WHERE spend_date = ? AND workspace_id = ?", (today, ws_id))
    return float(r["s"])


@router.get("/api/spend/today")
def spend_today(ws: dict = WS):
    api_cap, api_spent = learning_db.api_cap(), learning_db.api_spent_today()
    ad_spent = _ad_spent_today(ws["id"])
    return {
        "api_cap_usd": round(api_cap, 2),
        "api_spent_today_usd": round(api_spent, 4),     # every workspace together: the cap is platform-wide
        "api_cap_reached": api_spent >= api_cap,
        "ad_cap_usd": round(config.DAILY_AD_CAP_USD, 2),
        "ad_spent_today_usd": round(ad_spent, 2),       # this workspace only
        "ad_left_today_usd": round(max(0.0, config.DAILY_AD_CAP_USD - ad_spent), 2),
        "net_profit_usd": round(learning_db.net_profit(ws["id"]), 2),
    }


class AdSpend(BaseModel):
    amount_usd: float = Field(gt=0, le=10_000)
    note: str = Field(default="", max_length=300)
    skill_name: str | None = Field(default=None, pattern=SKILL_PATTERN)


@router.post("/api/ad-spend")
def ad_spend(body: AdSpend, ws: dict = OWNER):
    note = body.note.strip() or "Ad spend"
    try:
        learning_db.check_and_record_spend(ws["id"], ad_cost=body.amount_usd, require_profit_buffer=True,
                                           note=note, skill_name=body.skill_name)
    except learning_db.SpendBlocked as err:
        raise HTTPException(402, str(err))
    except ValueError as err:
        raise HTTPException(400, str(err))
    db.post(ws["id"], "owner", f"Ad spend logged: ${body.amount_usd:.2f} ({note})", "results")
    return {"ok": True, "today": spend_today(ws)}


# ---- lessons ----------------------------------------------------------------------

@router.get("/api/lessons")
def lessons(skill: str = Query(pattern=SKILL_PATTERN), limit: int = Query(default=10, ge=1, le=100),
            ws: dict = WS):
    # count_use=False: looking at lessons is not an agent using them.
    return learning_db.top_lessons([ws["id"]], skill, limit=limit, count_use=False)
