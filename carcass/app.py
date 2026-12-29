"""HTTP API and web UI for the Carcass ecosystem."""

import asyncio
import json
import os
import re
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from pydantic import BaseModel, Field

from . import backup, catalog, checkoutpage, config, console, db, icons, mcp_server, ops_web, payments, practice, sales_web, scheduler, seats_web, setup_web, shop_web, station

STATIC = Path(__file__).parent / "static"


@asynccontextmanager
async def lifespan(app: FastAPI):
    await asyncio.to_thread(backup.restore)
    db.init()
    bootstrap_crew()
    backfill_standing_orders()
    backfill_org()
    tasks = []
    if os.environ.get("CARCASS_NO_WORKER") != "1":
        tasks = scheduler.start(int(os.environ.get("CARCASS_WORKERS", "2")))
    if backup.enabled():
        tasks.append(asyncio.create_task(backup.loop()))
    if checkoutpage.enabled():  # the subscription shut-off runs even when the worker is off
        tasks.append(asyncio.create_task(checkoutpage.loop()))
    yield
    for t in tasks:
        t.cancel()
    await asyncio.to_thread(backup.snapshot)  # last save before the host wipes the disk


app = FastAPI(title="Carcass", lifespan=lifespan)
app.include_router(station.router)
app.include_router(setup_web.router)  # first-visit setup (password + AI key) when no owner token is set
app.include_router(sales_web.router)
app.include_router(mcp_server.router)  # any AI can connect over MCP at /mcp
app.include_router(seats_web.router)  # employee seats, the audit log and read-only share links
app.include_router(ops_web.router)  # engineering files, skill versions, spend controls, lessons
app.include_router(shop_web.router)  # the shop floor: zones, work orders, picking (/shop)
app.include_router(console.router)  # the phone console: talk to the crew from an iPhone (/console)
app.include_router(practice.router)  # Crash Test for customers (/practice), closed until there's a price key


def default_parent(ws_id: int, listing: catalog.Listing, department: str) -> int | None:
    """Workers report to their department's lead; leads report to the apex agent."""
    if listing.tier == "apex":
        return None
    agents = db.list_agents(ws_id)
    if listing.worker:
        lead = next((a for a in agents if a["department"] == department and not
                     catalog.LISTINGS.get(a["listing_id"], listing).worker and a["tier"] != "apex"), None)
        if lead:
            return lead["id"]
    apex = next((a for a in agents if a["tier"] == "apex"), None)
    return apex["id"] if apex else None


def create_agent(ws_id: int, listing: catalog.Listing, name: str,
                 department: str | None = None, parent_id: int | None = None) -> int:
    department = department or listing.department
    if parent_id is None:
        parent_id = default_parent(ws_id, listing, department)
    aid = db.execute(
        """INSERT INTO agents (workspace_id, name, listing_id, tier, role, model, effort, weight, skills, web,
                               standing_order, department, parent_id, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (ws_id, name, listing.id, listing.tier, listing.role, listing.model, listing.effort,
         listing.weight, json.dumps(list(listing.skills)), int(listing.web), listing.standing_order,
         department, parent_id, db.now()),
    )
    dept = config.DEPARTMENTS.get(department, (department,))[0]
    db.post(ws_id, "system", f"{name} ({listing.name}) joined {dept}.")
    return aid


def bootstrap_crew() -> None:
    """First start only: the owner gets a full crew so there's nothing to set up."""
    owner = db.owner_workspace()
    if not config.BOOTSTRAP_CREW or db.list_agents(owner["id"]):
        return
    hire_crew(owner["id"])
    db.post(owner["id"], "system", "Your crew is ready. Press Open the factory to put everyone to work.")


def hire_crew(ws_id: int, department: str | None = None) -> list[str]:
    """Create any missing members of the starter org chart (optionally one department only)."""
    hired = []
    for listing_id, name, dept, boss in config.CREW:
        if department and dept != department:
            continue
        if db.get_agent_by_name(ws_id, name):
            continue
        parent = db.get_agent_by_name(ws_id, boss) if boss else None
        create_agent(ws_id, catalog.LISTINGS[listing_id], name, dept, parent["id"] if parent else None)
        hired.append(name)
    return hired


def backfill_org() -> None:
    """Agents made before departments existed get a department and a boss."""
    for a in db.rows("SELECT * FROM agents WHERE department = ''"):
        listing = catalog.LISTINGS.get(a["listing_id"])
        if listing:
            db.execute("UPDATE agents SET department = ? WHERE id = ?", (listing.department, a["id"]))
    for a in db.rows("SELECT * FROM agents WHERE parent_id IS NULL AND tier != 'apex'"):
        listing = catalog.LISTINGS.get(a["listing_id"])
        if listing:
            parent = default_parent(a["workspace_id"], listing, a["department"])
            if parent and parent != a["id"]:
                db.execute("UPDATE agents SET parent_id = ? WHERE id = ?", (parent, a["id"]))


def backfill_standing_orders() -> None:
    """Agents created before standing orders existed get their listing's default job."""
    for a in db.rows("SELECT id, listing_id FROM agents WHERE standing_order = ''"):
        listing = catalog.LISTINGS.get(a["listing_id"])
        if listing and listing.standing_order:
            db.execute("UPDATE agents SET standing_order = ? WHERE id = ?", (listing.standing_order, a["id"]))


def signed_in(x_token: str) -> dict:
    """The workspace this token belongs to, whatever its plan covers.

    A tokenless call is the owner only when the app was started with no owner token AND the
    local-only opt-in is on. Otherwise a token is always required, so a missing env var on a
    public host locks everyone out instead of letting everyone in.
    """
    if not x_token:
        if config.ALLOW_ANONYMOUS_OWNER and not config.OWNER_TOKEN:
            return db.owner_workspace()
        raise HTTPException(401, "Sign in with your token.")
    ws = db.workspace_for_token(x_token)
    if not ws:
        raise HTTPException(401, "Sign in with your token.")
    return ws


def workspace(x_token: str = Header(default="")) -> dict:
    """Every call acts inside one workspace, picked by its token, while its plan is paid up."""
    ws = signed_in(x_token)
    if ws.get("access_cut") and not ws["is_owner"]:   # the subscription shut-off (checkoutpage.py)
        if ws["access_cut"] == checkoutpage.PRACTICE_ONLY:
            raise HTTPException(403, ws["access_cut"])
        raise HTTPException(402, f"Your Carcass plan is paused. {ws['access_cut']} Once the payment goes "
                            "through on CheckoutPage, access comes back by itself within "
                            f"{int(config.CHECKOUTPAGE_SYNC_MINUTES)} minutes.")
    return ws


def owner_only(ws: dict = Depends(workspace)) -> dict:
    if not ws["is_owner"]:
        raise HTTPException(403, "Only the owner can do that.")
    return ws


WS = Depends(workspace)
OWNER = Depends(owner_only)


@app.get("/")
def index():
    return RedirectResponse("/station")   # the station is the app: its home is the front door


@app.get("/dashboard")
def dashboard():
    return FileResponse(STATIC / "index.html")   # the older dashboard


@app.get("/health")
def health():
    return {"ok": True}


# ---- home-screen app (install to phone) ----------------------------------

@app.get("/manifest.webmanifest")
def manifest():
    return JSONResponse({
        "name": "Carcass",
        "short_name": "Carcass",
        "description": "Your AI agent factory.",
        "start_url": "/?source=homescreen",
        "scope": "/",
        "display": "standalone",
        "orientation": "portrait",
        "background_color": "#0d0f12",
        "theme_color": "#0d0f12",
        "icons": [
            {"src": "/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable"},
            {"src": "/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"},
        ],
    }, media_type="application/manifest+json")


@app.get("/icon-{size}.png")
def icon(size: int):
    if size not in (180, 192, 512):
        raise HTTPException(404)
    return Response(icons.factory_icon_png(size), media_type="image/png",
                    headers={"Cache-Control": "public, max-age=86400"})


@app.get("/apple-touch-icon.png")
def apple_icon():
    return icon(180)


@app.get("/sw.js")
def service_worker():
    # Minimal worker so phones offer "Install". Always goes to the network: the factory is live data.
    js = "self.addEventListener('fetch', () => {});"
    return Response(js, media_type="text/javascript", headers={"Cache-Control": "no-cache"})


# ---- accounts ------------------------------------------------------------

@app.get("/api/public")
def public_info():
    return {
        "open_signup": config.OPEN_SIGNUP,
        "auth_required": bool(config.OWNER_TOKEN),
        "signup_needs_code": bool(config.SIGNUP_CODE),
        "signup_credits": config.SIGNUP_CREDITS,
    }


class Signup(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    email: str = Field(min_length=3, max_length=120)
    code: str = Field(default="", max_length=80)


# Free credits are real money out of the owner's API budget, so sign-ups are rate limited.
# In-process on purpose: one instance, one counter, no extra service to run.
_signup_times: dict[str, list[float]] = {}
_signup_day = {"day": "", "count": 0}
_signup_lock = threading.Lock()


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _reserve_signup(request: Request) -> None:
    """Charge one sign-up against the per-IP and per-day budgets, or raise 429."""
    ip = _client_ip(request)
    stamp = time.time()
    day = datetime.now(timezone.utc).date().isoformat()
    with _signup_lock:
        if _signup_day["day"] != day:
            _signup_day.update(day=day, count=0)
        if _signup_day["count"] >= config.SIGNUPS_PER_DAY:
            raise HTTPException(429, "All free stations for today are taken. Try again tomorrow.")
        recent = [t for t in _signup_times.get(ip, []) if stamp - t < 3600]
        _signup_times[ip] = recent
        if len(recent) >= config.SIGNUPS_PER_IP_HOUR:
            raise HTTPException(429, "Too many stations created from here. Try again in an hour.")
        recent.append(stamp)
        _signup_day["count"] += 1


@app.post("/api/signup")
def signup(body: Signup, request: Request):
    if not config.OPEN_SIGNUP:
        raise HTTPException(403, "Sign-ups are closed.")
    if config.SIGNUP_CODE and body.code.strip() != config.SIGNUP_CODE:
        raise HTTPException(403, "That invite code isn't right.")
    email = body.email.strip()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}", email):
        raise HTTPException(422, "That doesn't look like an email address.")
    _reserve_signup(request)
    ws, token = db.create_workspace(body.name.strip(), email.lower())
    db.post(ws["id"], "system", f"Welcome, {ws['name']}. You have {ws['credits']} free credits. "
            "Add agents from the Market to get started.")
    return {"token": token, "workspace": {"id": ws["id"], "name": ws["name"], "credits": ws["credits"]}}


@app.get("/api/state")
def state(ws: dict = WS):
    one = lambda sql, *p: db.row(sql, (ws["id"], *p))  # noqa: E731
    return {
        "workspace": ws["name"],
        "is_owner": bool(ws["is_owner"]),
        "plan": ws.get("plan", ""),
        "credits": db.credits(ws["id"]),
        "spent_today": round(db.spent_today(ws["id"]), 4),
        "daily_cap": config.DAILY_SPEND_CAP_USD,
        "revenue_total": round(one("SELECT COALESCE(SUM(amount_usd),0) s FROM ledger WHERE workspace_id=? AND kind='revenue'")["s"], 2),
        "cost_total": round(one("SELECT COALESCE(SUM(amount_usd),0) s FROM ledger WHERE workspace_id=? AND kind='model_cost'")["s"], 4),
        "pending_approvals": one("SELECT COUNT(*) n FROM approvals WHERE workspace_id=? AND status='pending'")["n"],
        "queued_tasks": one("SELECT COUNT(*) n FROM tasks WHERE workspace_id=? AND status IN ('queued','running')")["n"],
        "dry_run": config.DRY_RUN,
        "offline": config.OFFLINE,
        "provider": config.PROVIDER_NAME,
        "model": config.LOCAL_MODEL if config.PROVIDER != "anthropic" else config.DEFAULT_MODEL,
        "payments": payments.enabled(),
        "packs": {k: {"usd": c / 100, "credits": n} for k, (c, n) in config.CREDIT_PACKS.items()},
        "markup": config.MARKUP,
    }


# ---- marketplace ---------------------------------------------------------

@app.get("/api/market")
def market(ws: dict = WS):
    owned = {a["listing_id"] for a in db.list_agents(ws["id"])}
    return {
        "listings": [
            {**l.__dict__, "skills": list(l.skills), "owned": l.id in owned}
            for l in catalog.LISTINGS.values()
        ],
        "skills": catalog.list_skills(),
    }


class Install(BaseModel):
    name: str | None = Field(default=None, max_length=40)


@app.post("/api/market/{listing_id}/install")
def install(listing_id: str, body: Install, ws: dict = WS):
    listing = catalog.LISTINGS.get(listing_id)
    if not listing:
        raise HTTPException(404, "No such listing.")
    name = (body.name or listing.name).strip()
    if db.get_agent_by_name(ws["id"], name):
        raise HTTPException(409, f"An agent named {name!r} already exists. Pick another name.")
    if listing.price and not db.spend_credits(ws["id"], listing.price):
        raise HTTPException(402, f"Not enough credits ({listing.price} needed, {db.credits(ws['id'])} available).")
    aid = create_agent(ws["id"], listing, name)
    if listing.price:
        db.log_money(ws["id"], "agent_purchase", listing.price * config.CREDIT_USD,
                     f"Bought {listing.name}", aid, credits=-listing.price)
        owner = db.owner_workspace()
        if owner["id"] != ws["id"]:
            db.log_money(owner["id"], "revenue", listing.price * config.CREDIT_USD,
                         f"{ws['name']} bought {listing.name} (credits)")
    return db.get_agent(aid)


class Checkout(BaseModel):
    pack: str


@app.post("/api/checkout")
def checkout(body: Checkout, ws: dict = WS):
    if not payments.enabled():
        raise HTTPException(503, "Card payments aren't switched on yet.")
    if body.pack not in config.CREDIT_PACKS:
        raise HTTPException(404, "No such pack.")
    return {"url": payments.create_checkout(ws["id"], body.pack)}


@app.post("/api/stripe/webhook")
async def stripe_webhook(request: Request, stripe_signature: str = Header(default="")):
    if not payments.enabled():
        raise HTTPException(503, "Payments disabled.")
    payload = await request.body()
    try:
        event = payments.verify_event(payload, stripe_signature)
    except Exception:
        raise HTTPException(400, "Bad signature.")
    if event["type"] in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
        payments.apply_paid_session(event["data"]["object"])
    return {"received": True}


# ---- subscriptions on CheckoutPage, and the shut-off switches --------------------

@app.post("/api/checkoutpage/webhook")
async def checkoutpage_webhook(request: Request, background: BackgroundTasks,
                               x_webhook_signature: str = Header(default="")):
    """A delivery only starts a fresh read from the CheckoutPage API; its body is never trusted."""
    if not checkoutpage.enabled():
        raise HTTPException(503, "CheckoutPage isn't connected.")
    body = await request.body()
    if len(body) > 1_000_000 or not checkoutpage.verify_signature(body, x_webhook_signature):
        raise HTTPException(400, "Bad signature.")
    background.add_task(checkoutpage.sync_soon)
    return {"received": True}


@app.get("/api/subscriptions")
def subscriptions(ws: dict = OWNER):
    return checkoutpage.summary()


@app.post("/api/subscriptions/sync")
def subscriptions_sync(ws: dict = OWNER):
    return checkoutpage.sync()


class Switch(BaseModel):
    on: bool


@app.post("/api/subscriptions/master")
def subscriptions_master(body: Switch, ws: dict = OWNER):
    """The master shut-off: off cuts every subscriber at once, on gives back what is paid for."""
    return checkoutpage.set_master(body.on)


@app.post("/api/subscriptions/tiers/{tier}")
def subscriptions_tier(tier: str, body: Switch, ws: dict = OWNER):
    try:
        return checkoutpage.set_tier(tier, body.on)
    except KeyError:
        raise HTTPException(404, "No such plan.")


@app.post("/api/subscriptions/{sub_id}/hold")
def subscriptions_hold(sub_id: str, body: Switch, ws: dict = OWNER):
    """on = pause this one subscriber whatever CheckoutPage says; off = follow CheckoutPage again."""
    try:
        return checkoutpage.set_hold(sub_id, body.on)
    except KeyError:
        raise HTTPException(404, "No such subscription.")


@app.post("/api/subscriptions/{sub_id}/key")
def subscriptions_key(sub_id: str, request: Request, ws: dict = OWNER):
    try:
        token = checkoutpage.issue_key(sub_id)
    except KeyError:
        raise HTTPException(404, "That subscriber has no workspace yet.")
    tier = db.row("SELECT tier FROM cp_subscriptions WHERE id = ?", (sub_id,))["tier"]
    return {"url": f"{sales_web.public_base(request)}/{'practice' if tier == config.PRACTICE else ''}#key={token}"}


@app.get("/sales")
@app.get("/orders")
@app.get("/connect")
def sales_page():
    return FileResponse(STATIC / "sales.html", headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


class TopUp(BaseModel):
    amount: int = Field(gt=0, le=1_000_000)
    workspace_id: int | None = None


@app.post("/api/credits")
def top_up(body: TopUp, ws: dict = OWNER):
    """Owner-only: grant credits for free (to yourself, or to another workspace)."""
    target = body.workspace_id or ws["id"]
    if not db.get_workspace(target):
        raise HTTPException(404, "No such workspace.")
    db.add_credits(target, body.amount)
    db.log_money(target, "credit_grant", 0, "Granted by owner", credits=body.amount)
    return {"credits": db.credits(target)}


class NewSkill(BaseModel):
    name: str
    description: str = Field(max_length=300)
    body: str = Field(max_length=20_000)


@app.post("/api/skills")
def add_skill(body: NewSkill, ws: dict = OWNER):
    """Skills are shared by every workspace, so only the owner can publish them."""
    try:
        catalog.save_custom_skill(body.name, body.description, body.body)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True, "skills": catalog.list_skills()}


@app.post("/api/admin/workspaces/{ws_id}/token")
def admin_reissue_token(ws_id: int, ws: dict = OWNER):
    """Recovery path: a customer who lost their token gets a new one (the old stops working)."""
    try:
        token = db.reissue_token(ws_id)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if not token:
        raise HTTPException(404, "No such workspace.")
    db.post(ws_id, "system", "Your access token was reset by the owner. The old one no longer works.")
    return {"token": token}


@app.get("/api/admin/workspaces")
def admin_workspaces(ws: dict = OWNER):
    return db.rows(
        """SELECT w.id, w.name, w.credits, w.is_owner, w.created_at,
                  (SELECT COUNT(*) FROM agents a WHERE a.workspace_id = w.id) AS agents,
                  (SELECT COALESCE(SUM(amount_usd),0) FROM payments p WHERE p.workspace_id = w.id) AS paid_usd
           FROM workspaces w ORDER BY w.id"""
    )


# ---- agents & tasks ------------------------------------------------------

def _agent(agent_id: int, ws: dict) -> dict:
    a = db.get_agent(agent_id, ws["id"])
    if not a:
        raise HTTPException(404, "No such agent.")
    return a


@app.get("/api/agents")
def agents(ws: dict = WS):
    return db.list_agents(ws["id"])


class AgentPatch(BaseModel):
    standing_order: str | None = Field(default=None, max_length=5000)
    status: str | None = Field(default=None, pattern="^(idle|paused)$")
    weight: int | None = Field(default=None, ge=1, le=10)
    effort: str | None = Field(default=None, pattern="^(low|medium|high|xhigh|max)$")
    add_skill: str | None = None
    remove_skill: str | None = None


@app.patch("/api/agents/{agent_id}")
def patch_agent(agent_id: int, body: AgentPatch, ws: dict = WS):
    a = _agent(agent_id, ws)
    skills = a["skills"]
    if body.add_skill:
        if not catalog.load_skill(body.add_skill):
            raise HTTPException(404, "No such skill.")
        skills = sorted(set(skills) | {body.add_skill})
    if body.remove_skill:
        skills = [s for s in skills if s != body.remove_skill]
    db.execute(
        "UPDATE agents SET status=?, weight=?, effort=?, skills=?, standing_order=? WHERE id=?",
        (body.status or a["status"], body.weight or a["weight"], body.effort or a["effort"],
         json.dumps(skills), a["standing_order"] if body.standing_order is None else body.standing_order.strip(),
         agent_id),
    )
    return db.get_agent(agent_id)


# ---- business profile -----------------------------------------------------

@app.get("/api/profile")
def get_profile(ws: dict = WS):
    return {
        "values": db.get_profile(ws["id"]),
        "fields": [{"key": k, "label": label} for k, (label, _) in config.PROFILE_FIELDS.items()],
    }


@app.put("/api/profile")
def put_profile(body: dict[str, str], ws: dict = WS):
    return {"values": db.set_profile(ws["id"], body)}


# ---- departments and the city view ----------------------------------------

@app.post("/api/departments/{department}/hire")
def hire_department(department: str, ws: dict = WS):
    """Fill a department with its starter lead and workers (all free listings or already owned)."""
    if department not in config.DEPARTMENTS:
        raise HTTPException(404, "No such department.")
    if not any(c[2] == department for c in config.CREW):
        raise HTTPException(400, "This department has no starter team; add agents from the Market.")
    hired = hire_crew(ws["id"], department)
    return {"hired": hired}


@app.get("/api/city")
def city(since: int = 0, ws: dict = WS):
    """Everything the skyline needs: buildings (departments), floors (agents), light trails
    (hand-offs between agents in the last hour), and events to celebrate since `since`."""
    agents = db.list_agents(ws["id"])
    by_id = {a["id"]: a for a in agents}
    by_name = {a["name"]: a for a in agents}
    open_tasks = {t["agent_id"]: t["status"] for t in db.rows(
        "SELECT agent_id, status FROM tasks WHERE workspace_id = ? AND status IN ('queued','running')", (ws["id"],))}
    done = {r["agent_id"]: r["n"] for r in db.rows(
        "SELECT agent_id, COUNT(*) n FROM tasks WHERE workspace_id = ? AND status = 'done' GROUP BY agent_id", (ws["id"],))}
    pending = {r["agent_id"]: r["n"] for r in db.rows(
        "SELECT agent_id, COUNT(*) n FROM approvals WHERE workspace_id = ? AND status = 'pending' GROUP BY agent_id",
        (ws["id"],))}

    def floor(a):
        return {
            "id": a["id"], "name": a["name"], "tier": a["tier"],
            # A lead reports to nobody, or to someone outside its own department.
            "lead": a["parent_id"] is None or by_id.get(a["parent_id"], {}).get("department") != a["department"],
            "parent_id": a["parent_id"],
            "state": "working" if open_tasks.get(a["id"]) == "running" else
                     "waiting" if open_tasks.get(a["id"]) == "queued" else
                     "paused" if a["status"] == "paused" else "idle",
            "done": done.get(a["id"], 0),
            "standing_order": a["standing_order"],
        }

    buildings = []
    for dept_id, (dept_name, colour) in config.DEPARTMENTS.items():
        members = [a for a in agents if a["department"] == dept_id]
        if not members and not any(c[2] == dept_id for c in config.CREW):
            continue  # e.g. Sales only appears once someone works there
        floors = sorted((floor(a) for a in members), key=lambda f: (f["tier"] != "apex", not f["lead"], f["id"]))
        tasks_done = sum(f["done"] for f in floors)
        buildings.append({
            "id": dept_id, "name": dept_name, "colour": colour, "floors": floors,
            "tasks_done": tasks_done, "level": 1 + int((tasks_done) ** 0.5),
            "approvals": sum(pending.get(f["id"], 0) for f in floors),
            "can_hire": any(c[2] == dept_id and c[1] not in by_name for c in config.CREW),
        })

    trails = []
    for t in db.rows(
        """SELECT agent_id, source, status, created_at FROM tasks WHERE workspace_id = ?
           AND source LIKE 'agent:%' AND created_at >= ? ORDER BY id DESC LIMIT 40""",
        (ws["id"], db.hours_from_now(-1)),
    ):
        src = by_name.get(t["source"][6:])
        dst = by_id.get(t["agent_id"])
        if src and dst:
            trails.append({"from": src["department"], "to": dst["department"],
                           "from_agent": src["name"], "to_agent": dst["name"], "status": t["status"]})

    events = [{"id": r["id"], "kind": "sale", "amount": r["amount_usd"], "note": r["note"], "at": r["created_at"]}
              for r in db.rows("SELECT id, amount_usd, note, created_at FROM ledger WHERE workspace_id = ? "
                               "AND kind IN ('revenue','credit_purchase') AND id > ? ORDER BY id LIMIT 20",
                               (ws["id"], since))]
    last_id = db.row("SELECT COALESCE(MAX(id), 0) m FROM ledger WHERE workspace_id = ?", (ws["id"],))["m"]
    revenue = db.row("SELECT COALESCE(SUM(amount_usd),0) s FROM ledger WHERE workspace_id = ? AND kind = 'revenue'",
                     (ws["id"],))["s"]
    total_done = sum(b["tasks_done"] for b in buildings)
    return {
        "buildings": buildings, "trails": trails, "events": events, "last_event_id": last_id,
        "revenue": round(revenue, 2), "tasks_done": total_done, "city_level": 1 + int(total_done ** 0.5),
    }


# ---- the factory door: one tap puts every agent to work ---------------------

FACTORY_SOURCE = "factory"


@app.get("/api/factory")
def factory_status(ws: dict = WS):
    agents = db.list_agents(ws["id"])
    open_tasks = db.rows(
        "SELECT agent_id, status FROM tasks WHERE workspace_id = ? AND status IN ('queued','running')",
        (ws["id"],),
    )
    busy = {t["agent_id"]: t["status"] for t in open_tasks}
    last = {r["agent_id"]: r for r in db.rows(
        """SELECT t.agent_id, t.status, t.result, t.finished_at FROM tasks t
           WHERE t.workspace_id = ? AND t.id IN (
             SELECT MAX(id) FROM tasks WHERE workspace_id = ? AND status NOT IN ('queued','running') GROUP BY agent_id)""",
        (ws["id"], ws["id"]),
    )}
    daily = db.row(
        "SELECT COUNT(*) n FROM schedules WHERE workspace_id = ? AND enabled = 1 AND prompt LIKE '[factory]%'",
        (ws["id"],),
    )["n"]
    return {
        "running": bool(busy),
        "daily": daily > 0,
        "machines": [{
            "id": a["id"], "name": a["name"], "tier": a["tier"], "status": a["status"],
            "state": "working" if busy.get(a["id"]) == "running" else
                     "waiting" if busy.get(a["id"]) == "queued" else
                     "paused" if a["status"] == "paused" else "idle",
            "standing_order": a["standing_order"],
            "last_result": (last.get(a["id"]) or {}).get("result", "")[:400],
            "last_finished": (last.get(a["id"]) or {}).get("finished_at"),
        } for a in agents],
    }


def _factory_daily_on(ws_id: int) -> None:
    """Run every standing order once a day, on its own (first run 24 hours from now)."""
    have = {r["agent_id"] for r in db.rows(
        "SELECT agent_id FROM schedules WHERE workspace_id = ? AND prompt LIKE '[factory]%'", (ws_id,))}
    for a in db.list_agents(ws_id):
        if a["id"] not in have and a["standing_order"].strip():
            sid = db.add_schedule(a["id"], "[factory] " + a["standing_order"], 24)
            db.execute("UPDATE schedules SET next_run_at = ? WHERE id = ?", (db.hours_from_now(24), sid))


class FactoryOpen(BaseModel):
    daily: bool = False  # also switch on the daily run


@app.post("/api/factory/open")
def factory_open(body: FactoryOpen, ws: dict = WS):
    """Queue every active agent's standing order (apex first). Agents already busy are skipped."""
    agents = sorted(db.list_agents(ws["id"]), key=lambda a: -a["weight"])
    busy = {r["agent_id"] for r in db.rows(
        "SELECT agent_id FROM tasks WHERE workspace_id = ? AND status IN ('queued','running')", (ws["id"],))}
    started, skipped = [], []
    for a in agents:
        if a["status"] == "paused" or not a["standing_order"].strip() or a["id"] in busy:
            skipped.append(a["name"])
            continue
        try:
            db.add_task(a["id"], a["standing_order"], source=FACTORY_SOURCE)
            started.append(a["name"])
        except db.QueueFull:
            skipped.append(a["name"])
    if body.daily:
        _factory_daily_on(ws["id"])
    if started:
        db.post(ws["id"], "owner", "Factory opened: " + ", ".join(started) + " started their standing orders.", "status")
    return {"started": started, "skipped": skipped}


@app.post("/api/factory/daily-on")
def factory_daily_on(ws: dict = WS):
    _factory_daily_on(ws["id"])
    return {"ok": True}


@app.post("/api/factory/daily-off")
def factory_daily_off(ws: dict = WS):
    db.execute("DELETE FROM schedules WHERE workspace_id = ? AND prompt LIKE '[factory]%'", (ws["id"],))
    return {"ok": True}


class NewTask(BaseModel):
    prompt: str = Field(min_length=1, max_length=20_000)


@app.post("/api/agents/{agent_id}/tasks")
def new_task(agent_id: int, body: NewTask, ws: dict = WS):
    _agent(agent_id, ws)
    try:
        return {"task_id": db.add_task(agent_id, body.prompt, source="owner")}
    except db.QueueFull as e:
        raise HTTPException(429, str(e))


@app.get("/api/tasks")
def tasks(limit: int = 30, ws: dict = WS):
    return db.rows(
        """SELECT t.*, a.name AS agent FROM tasks t JOIN agents a ON a.id = t.agent_id
           WHERE t.workspace_id = ? ORDER BY t.id DESC LIMIT ?""",
        (ws["id"], min(limit, 200)),
    )


@app.get("/api/tasks/{task_id}")
def task(task_id: int, ws: dict = WS):
    t = db.row("SELECT * FROM tasks WHERE id = ? AND workspace_id = ?", (task_id, ws["id"]))
    if not t:
        raise HTTPException(404, "No such task.")
    return t


# ---- schedules -----------------------------------------------------------

class NewSchedule(BaseModel):
    prompt: str = Field(min_length=1, max_length=5000)
    every_hours: int = Field(ge=config.MIN_SCHEDULE_HOURS, le=24 * 30)


@app.get("/api/schedules")
def schedules(ws: dict = WS):
    return db.rows(
        """SELECT s.*, a.name AS agent FROM schedules s JOIN agents a ON a.id = s.agent_id
           WHERE s.workspace_id = ? ORDER BY s.id""",
        (ws["id"],),
    )


@app.post("/api/agents/{agent_id}/schedules")
def add_schedule(agent_id: int, body: NewSchedule, ws: dict = WS):
    _agent(agent_id, ws)
    return {"schedule_id": db.add_schedule(agent_id, body.prompt, body.every_hours)}


class SchedulePatch(BaseModel):
    enabled: bool


@app.patch("/api/schedules/{schedule_id}")
def patch_schedule(schedule_id: int, body: SchedulePatch, ws: dict = WS):
    if not db.row("SELECT 1 FROM schedules WHERE id = ? AND workspace_id = ?", (schedule_id, ws["id"])):
        raise HTTPException(404, "No such schedule.")
    db.execute("UPDATE schedules SET enabled = ? WHERE id = ?", (int(body.enabled), schedule_id))
    return {"ok": True}


@app.delete("/api/schedules/{schedule_id}")
def delete_schedule(schedule_id: int, ws: dict = WS):
    db.execute("DELETE FROM schedules WHERE id = ? AND workspace_id = ?", (schedule_id, ws["id"]))
    return {"ok": True}


# ---- board ---------------------------------------------------------------

@app.get("/api/board")
def board(limit: int = 60, channel: str | None = None, ws: dict = WS):
    return db.board(ws["id"], min(limit, 200), channel)


class Post(BaseModel):
    body: str = Field(min_length=1, max_length=5000)
    channel: str = Field(default="general", max_length=40)


@app.post("/api/board")
def owner_post(body: Post, ws: dict = WS):
    db.post(ws["id"], "owner", body.body, body.channel)
    return {"ok": True}


# ---- approvals (the human's gate) -----------------------------------------

@app.get("/api/approvals")
def approvals(status: str = "pending", ws: dict = WS):
    return db.rows(
        """SELECT p.*, a.name AS agent FROM approvals p JOIN agents a ON a.id = p.agent_id
           WHERE p.workspace_id = ? AND p.status = ? ORDER BY p.id DESC""",
        (ws["id"], status),
    )


class Decision(BaseModel):
    decision: str = Field(pattern="^(approved|denied)$")
    note: str = Field(default="", max_length=2000)


@app.post("/api/approvals/{approval_id}")
def decide(approval_id: int, body: Decision, ws: dict = WS):
    p = db.row("SELECT * FROM approvals WHERE id = ? AND workspace_id = ?", (approval_id, ws["id"]))
    if not p:
        raise HTTPException(404, "No such approval.")
    if p["status"] != "pending":
        raise HTTPException(409, "Already decided.")
    skill_msg = ops_web.on_approval_decided(p, body.decision)  # a "skill" approval upgrades or discards the skill
    db.execute(
        "UPDATE approvals SET status=?, human_note=?, decided_at=? WHERE id=?",
        (body.decision, body.note, db.now(), approval_id),
    )
    if skill_msg is not None:  # the evolution worker asked, not an agent: there's no follow-up task to queue
        db.post(ws["id"], "owner", f"{body.decision} #{approval_id}: {skill_msg}", "approvals")
        return {"ok": True, "message": skill_msg}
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
    try:
        db.add_task(p["agent_id"], follow, source="owner:approval")
    except db.QueueFull:
        db.post(ws["id"], "system", f"Decision #{approval_id} recorded, but that station's queue is "
                "full, so the agent was not told yet.", "approvals")
    db.post(ws["id"], "owner", f"{body.decision} #{approval_id}: {p['summary']}", "approvals")
    return {"ok": True}


# ---- money ---------------------------------------------------------------

@app.get("/api/ledger")
def ledger(limit: int = 100, ws: dict = WS):
    return db.rows("SELECT * FROM ledger WHERE workspace_id = ? ORDER BY id DESC LIMIT ?", (ws["id"], min(limit, 500)))


class Revenue(BaseModel):
    amount_usd: float = Field(gt=0, le=1_000_000)
    note: str = Field(max_length=300)


@app.post("/api/revenue")
def revenue(body: Revenue, ws: dict = WS):
    db.log_money(ws["id"], "revenue", body.amount_usd, body.note)
    db.post(ws["id"], "owner", f"Revenue logged: ${body.amount_usd:.2f} ({body.note})", "results")
    return {"ok": True}
