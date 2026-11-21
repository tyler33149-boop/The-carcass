"""HTTP API and web UI for the Carcass ecosystem."""

import json
import os
import secrets
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import catalog, config, db, scheduler

STATIC = Path(__file__).parent / "static"
OWNER_TOKEN = os.environ.get("CARCASS_OWNER_TOKEN", "")


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init()
    workers = []
    if os.environ.get("CARCASS_NO_WORKER") != "1":
        workers = scheduler.start(int(os.environ.get("CARCASS_WORKERS", "2")))
    yield
    for w in workers:
        w.cancel()


app = FastAPI(title="Carcass", lifespan=lifespan)


def owner(x_owner_token: str = Header(default="")) -> None:
    """Your jurisdiction: when CARCASS_OWNER_TOKEN is set, every API call must carry it."""
    if OWNER_TOKEN and not secrets.compare_digest(x_owner_token, OWNER_TOKEN):
        raise HTTPException(401, "Owner token required.")


api = Depends(owner)


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")


# ---- overview -----------------------------------------------------------

@app.get("/api/state", dependencies=[api])
def state():
    revenue = db.row("SELECT COALESCE(SUM(amount_usd),0) s FROM ledger WHERE kind='revenue'")["s"]
    costs = db.row("SELECT COALESCE(SUM(amount_usd),0) s FROM ledger WHERE kind='model_cost'")["s"]
    return {
        "credits": db.credits(),
        "spent_today": round(db.spent_today(), 4),
        "daily_cap": config.DAILY_SPEND_CAP_USD,
        "revenue_total": round(revenue, 2),
        "cost_total": round(costs, 4),
        "pending_approvals": db.row("SELECT COUNT(*) n FROM approvals WHERE status='pending'")["n"],
        "queued_tasks": db.row("SELECT COUNT(*) n FROM tasks WHERE status IN ('queued','running')")["n"],
        "dry_run": config.DRY_RUN,
    }


# ---- marketplace ---------------------------------------------------------

@app.get("/api/market", dependencies=[api])
def market():
    owned = {a["listing_id"] for a in db.list_agents()}
    return {
        "listings": [
            {**l.__dict__, "skills": list(l.skills), "owned": l.id in owned}
            for l in catalog.LISTINGS.values()
        ],
        "skills": catalog.list_skills(),
    }


class Install(BaseModel):
    name: str | None = Field(default=None, max_length=40)


@app.post("/api/market/{listing_id}/install", dependencies=[api])
def install(listing_id: str, body: Install):
    listing = catalog.LISTINGS.get(listing_id)
    if not listing:
        raise HTTPException(404, "No such listing.")
    name = (body.name or listing.name).strip()
    if db.get_agent_by_name(name):
        raise HTTPException(409, f"An agent named {name!r} already exists. Pick another name.")
    if listing.price and not db.spend_credits(listing.price):
        raise HTTPException(402, f"Not enough credits ({listing.price} needed, {db.credits()} available).")
    aid = db.execute(
        """INSERT INTO agents (name, listing_id, tier, role, model, effort, weight, skills, web, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)""",
        (name, listing.id, listing.tier, listing.role, listing.model, listing.effort,
         listing.weight, json.dumps(list(listing.skills)), int(listing.web), db.now()),
    )
    db.post("system", f"{name} ({listing.name}, {listing.tier}) joined the ecosystem.", "general")
    return db.get_agent(aid)


class TopUp(BaseModel):
    amount: int = Field(gt=0, le=100_000)


@app.post("/api/credits", dependencies=[api])
def top_up(body: TopUp):
    # Owner-only manual top-up. Hook a payment processor in here to sell credits to others.
    db.add_credits(body.amount)
    return {"credits": db.credits()}


class NewSkill(BaseModel):
    name: str
    description: str = Field(max_length=300)
    body: str = Field(max_length=20_000)


@app.post("/api/skills", dependencies=[api])
def add_skill(body: NewSkill):
    try:
        catalog.save_custom_skill(body.name, body.description, body.body)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "skills": catalog.list_skills()}


# ---- agents & tasks ------------------------------------------------------

@app.get("/api/agents", dependencies=[api])
def agents():
    return db.list_agents()


class AgentPatch(BaseModel):
    status: str | None = Field(default=None, pattern="^(idle|paused)$")
    weight: int | None = Field(default=None, ge=1, le=10)
    effort: str | None = Field(default=None, pattern="^(low|medium|high|xhigh|max)$")
    add_skill: str | None = None
    remove_skill: str | None = None


@app.patch("/api/agents/{agent_id}", dependencies=[api])
def patch_agent(agent_id: int, body: AgentPatch):
    a = db.get_agent(agent_id)
    if not a:
        raise HTTPException(404, "No such agent.")
    skills = a["skills"]
    if body.add_skill:
        if not catalog.load_skill(body.add_skill):
            raise HTTPException(404, "No such skill.")
        skills = sorted(set(skills) | {body.add_skill})
    if body.remove_skill:
        skills = [s for s in skills if s != body.remove_skill]
    db.execute(
        "UPDATE agents SET status=?, weight=?, effort=?, skills=? WHERE id=?",
        (body.status or a["status"], body.weight or a["weight"], body.effort or a["effort"],
         json.dumps(skills), agent_id),
    )
    return db.get_agent(agent_id)


class NewTask(BaseModel):
    prompt: str = Field(min_length=1, max_length=20_000)


@app.post("/api/agents/{agent_id}/tasks", dependencies=[api])
def new_task(agent_id: int, body: NewTask):
    if not db.get_agent(agent_id):
        raise HTTPException(404, "No such agent.")
    tid = db.add_task(agent_id, body.prompt, source="owner")
    return {"task_id": tid}


@app.get("/api/tasks", dependencies=[api])
def tasks(limit: int = 30):
    return db.rows(
        """SELECT t.*, a.name AS agent FROM tasks t JOIN agents a ON a.id = t.agent_id
           ORDER BY t.id DESC LIMIT ?""",
        (min(limit, 200),),
    )


# ---- board ---------------------------------------------------------------

@app.get("/api/board", dependencies=[api])
def board(limit: int = 60, channel: str | None = None):
    return db.board(min(limit, 200), channel)


class Post(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    channel: str = "general"


@app.post("/api/board", dependencies=[api])
def owner_post(body: Post):
    db.post("owner", body.body, body.channel)
    return {"ok": True}


# ---- approvals (the owner's gate) -----------------------------------------

@app.get("/api/approvals", dependencies=[api])
def approvals(status: str = "pending"):
    return db.rows(
        """SELECT p.*, a.name AS agent FROM approvals p JOIN agents a ON a.id = p.agent_id
           WHERE p.status = ? ORDER BY p.id DESC""",
        (status,),
    )


class Decision(BaseModel):
    decision: str = Field(pattern="^(approved|denied)$")
    note: str = Field(default="", max_length=2000)


@app.post("/api/approvals/{approval_id}", dependencies=[api])
def decide(approval_id: int, body: Decision):
    p = db.row("SELECT * FROM approvals WHERE id = ?", (approval_id,))
    if not p:
        raise HTTPException(404, "No such approval.")
    if p["status"] != "pending":
        raise HTTPException(409, "Already decided.")
    db.execute(
        "UPDATE approvals SET status=?, human_note=?, decided_at=? WHERE id=?",
        (body.decision, body.note, db.now(), approval_id),
    )
    note = f"\nOwner's note: {body.note}" if body.note else ""
    follow = (
        f"The owner {body.decision.upper()} your request #{approval_id} ({p['kind']}): "
        f"{p['summary']}.{note}\n"
        + (
            "The owner will carry out any real-world step themselves unless the note says "
            "otherwise. Prepare everything they need and continue the plan."
            if body.decision == "approved"
            else "Do not do it. Adjust the plan and continue."
        )
    )
    db.add_task(p["agent_id"], follow, source="owner:approval")
    db.post("owner", f"{body.decision} #{approval_id}: {p['summary']}", "approvals")
    return {"ok": True}


# ---- money ---------------------------------------------------------------

@app.get("/api/ledger", dependencies=[api])
def ledger(limit: int = 100):
    return db.rows("SELECT * FROM ledger ORDER BY id DESC LIMIT ?", (min(limit, 500),))


class Revenue(BaseModel):
    amount_usd: float = Field(gt=0)
    note: str = Field(max_length=300)


@app.post("/api/revenue", dependencies=[api])
def revenue(body: Revenue):
    db.log_money("revenue", body.amount_usd, body.note)
    db.post("owner", f"Revenue logged: ${body.amount_usd:.2f} ({body.note})", "results")
    return {"ok": True}
