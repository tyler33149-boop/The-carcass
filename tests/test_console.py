import importlib
import time
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient

OWNER = {"X-Token": "owner-secret"}


def text(t):
    return NS(type="text", text=t)


def use(name, args, uid="t1"):
    return NS(type="tool_use", name=name, input=args, id=uid)


def resp(*blocks, stop="end_turn"):
    return NS(content=list(blocks), stop_reason=stop, model="m", usage=NS(input_tokens=1000, output_tokens=100))


class Brain:
    """A stand-in for the AI: plays back replies and records what it was sent."""

    provider = "anthropic"

    def __init__(self, *replies):
        self.replies, self.calls = list(replies), []
        self.beta = NS(messages=self)

    async def create(self, **kw):
        self.calls.append(kw | {"messages": list(kw["messages"])})
        r = self.replies.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


@pytest.fixture
def env(tmp_path, monkeypatch):
    for k, v in {"CARCASS_DATA_DIR": str(tmp_path), "CARCASS_NO_WORKER": "1", "CARCASS_BOOTSTRAP": "0",
                 "CARCASS_OWNER_TOKEN": "owner-secret", "ANTHROPIC_API_KEY": "test-key"}.items():
        monkeypatch.setenv(k, v)
    for k in ("CARCASS_CHECKOUTPAGE_KEY", "CARCASS_VEMBIT_KEY", "CARCASS_DRY_RUN", "CARCASS_PROVIDER", "CARCASS_OFFLINE"):
        monkeypatch.delenv(k, raising=False)
    from carcass import app as app_mod, catalog, config, console, db, mcp_server, runtime, scheduler, station

    for m in (config, db, runtime, scheduler, station, mcp_server, console, app_mod):
        importlib.reload(m)
    with TestClient(app_mod.app) as client:
        owner = db.owner_workspace()
        agent = app_mod.create_agent(owner["id"], catalog.LISTINGS["scout"], "Scout")
        other, other_token = db.create_workspace("Someone else")
        yield NS(c=client, db=db, config=config, console=console, station=station, owner=owner, agent=agent,
                 other=other, other_h={"X-Token": other_token}, mp=monkeypatch)


def ask(env, message, *replies, headers=OWNER):
    brain = Brain(*replies)
    env.mp.setattr(env.station, "client", lambda: brain)
    r = env.c.post("/api/console", json={"text": message}, headers=headers)
    assert r.status_code == 200, r.text
    for _ in range(200):
        d = env.c.get("/api/console", headers=headers).json()
        if not d["thinking"]:
            return d["messages"][-1], brain
        time.sleep(0.01)
    raise AssertionError("no reply")


RATES = {"labour_rate_per_hour": 50, "crew_size": 2, "squares_per_crew_day": 3, "overhead_pct": 10,
         "contingency_pct": 5, "markup_pct": 20, "tax_pct": 15}
ROOF = {"length_ft": 30, "width_ft": 15, "pitch_rise": 4, "style": "gable"}


def test_page_and_manifest_load_and_data_needs_a_sign_in(env):
    page = env.c.get("/console")
    assert page.status_code == 200 and "viewport-fit=cover" in page.text
    assert env.c.get("/console.webmanifest").json()["start_url"] == "/console"
    assert env.c.get("/api/console").status_code == 401
    assert env.c.post("/api/console", json={"text": "hi"}).status_code == 401
    assert env.c.get("/api/console/quotes").status_code == 401


def test_a_message_hands_out_a_job_and_costs_are_logged(env):
    msg, brain = ask(env, "Get Scout to check steel prices",
                     resp(use("give_task", {"agent": "Scout", "prompt": "Check steel roofing prices"}), stop="tool_use"),
                     resp(text("Scout has it.")))
    assert (msg["body"], msg["status"]) == ("Scout has it.", "done")
    t = env.db.row("SELECT * FROM tasks")
    assert t["agent_id"] == env.agent and t["source"] == "console" and t["status"] == "queued"
    assert env.db.spent_today(env.owner["id"]) > 0
    assert brain.calls[1]["messages"][-1]["content"][0]["is_error"] is False


def test_the_conversation_is_remembered_and_can_be_cleared(env):
    ask(env, "first", resp(text("one")))
    _, brain = ask(env, "second", resp(text("two")))
    assert [m["content"] for m in brain.calls[0]["messages"]] == ["first", "one", "second"]
    assert env.c.delete("/api/console", headers=OWNER).status_code == 200
    assert env.c.get("/api/console", headers=OWNER).json()["messages"] == []


def test_the_ai_cannot_decide_approvals_or_reach_unlisted_tools(env):
    names = {t["name"] for t in env.console.tools_for(env.owner)}
    assert not names & {"decide_approval", "open_factory", "post_to_board", "open_position", "start_bot", "request_human_approval"}
    aid = env.db.execute("INSERT INTO approvals (workspace_id, agent_id, kind, summary, details, created_at) VALUES (?,?,?,?,?,?)",
                         (env.owner["id"], env.agent, "spend", "Buy ads", "$50", env.db.now()))
    _, brain = ask(env, "approve it", resp(use("open_factory", {}), use("decide_approval", {"id": aid}, "t2"), stop="tool_use"),
                   resp(text("I can't.")))
    assert all(r["is_error"] for r in brain.calls[1]["messages"][-1]["content"])
    assert env.db.row("SELECT status FROM approvals")["status"] == "pending" and not env.db.rows("SELECT 1 FROM tasks")


def test_one_message_cannot_flood_the_crew(env):
    jobs = [use("give_task", {"agent": "Scout", "prompt": f"job {i}"}, f"t{i}") for i in range(6)]
    ask(env, "do everything", resp(*jobs, stop="tool_use"), resp(text("ok")))
    assert len(env.db.rows("SELECT 1 FROM tasks")) == env.console.MAX_JOBS


def test_daily_cap_and_failures_give_a_plain_message(env):
    msg, _ = ask(env, "hi", RuntimeError("secret detail"))
    assert msg["status"] == "error" and "secret" not in msg["body"]
    env.db.log_money(env.owner["id"], "model_cost", env.config.DAILY_SPEND_CAP_USD, "used up")
    msg, brain = ask(env, "hi", resp(text("never sent")))
    assert msg["status"] == "error" and "budget" in msg["body"] and brain.calls == []


def test_another_ai_services_raw_error_stays_out_of_the_chat(env):
    msg, _ = ask(env, "hi", env.console.LocalModelError('The AI server returned 401: {"error":"token xyz"}'))
    assert msg["status"] == "error" and "xyz" not in msg["body"] and "key" in msg["body"]


def test_a_reply_lost_to_a_restart_is_marked(env):
    env.db.execute("INSERT INTO console_messages (workspace_id, role, body, status, created_at) VALUES (?,'assistant','','thinking',?)",
                   (env.owner["id"], env.db.now()))
    d = env.c.get("/api/console", headers=OWNER).json()
    assert d["thinking"] is False and "cut off" in d["messages"][0]["body"]


def test_quote_flags_missing_prices_then_totals_from_saved_ones(env):
    assert env.c.post("/api/console/quote", json=ROOF, headers=OWNER).json()["quote"] is None   # no rates yet
    assert env.c.put("/api/console/rates", json=RATES, headers=OWNER).status_code == 200
    first = env.c.post("/api/console/quote", json=ROOF, headers=OWNER).json()
    assert not first["quote"]["complete"] and first["quote"]["missing_prices"]
    r = env.c.put("/api/console/prices", json={"prices": {i: "$10.00" for i in first["items"]}}, headers=OWNER)
    assert r.status_code == 200
    done = env.c.post("/api/console/quote", json=ROOF, headers=OWNER).json()["quote"]
    assert done["complete"] and float(done["totals"]["total"]) > float(done["totals"]["price_before_tax"]) > 0
    out, bad = env.console.use_tool("roof_quote", ROOF, env.owner, {"roof_quote"}, [])
    assert not bad and f"{float(done['totals']['total']):,.2f}" in out   # the AI and the screen give the same price


def test_bad_prices_are_refused_and_nothing_is_saved(env):
    for bad in ("abc", "-5", "NaN", "Infinity"):
        assert env.c.put("/api/console/prices", json={"prices": {"Ridge cap": bad}}, headers=OWNER).status_code == 400
    assert env.c.get("/api/console/quotes", headers=OWNER).json()["prices"] == {}


def test_prices_jobs_and_chat_stay_inside_one_business(env):
    from carcass import change_order
    from carcass.tools import ToolContext, run_tool

    env.c.put("/api/console/prices", json={"prices": {"Ridge cap": "42"}}, headers=OWNER)
    env.c.put("/api/console/rates", json=RATES, headers=OWNER)
    change_order.start_job(env.owner["id"], "ROOF-1", "Private customer", "5000")
    ask(env, "private question", resp(text("private answer")))
    assert env.c.get("/api/console/quotes", headers=env.other_h).json() == {"prices": {}, "rates": {}}
    assert env.c.get("/api/console", headers=env.other_h).json()["messages"] == []
    assert change_order.load_job(env.other["id"], "ROOF-1") is None
    out, bad = run_tool(ToolContext({"workspace_id": env.other["id"], "id": 0, "name": "x"}, {"id": 0, "depth": 0}),
                        "invoice_preview", {"job_id": "ROOF-1"})
    assert bad and "Private customer" not in out


def test_files_saved_before_the_move_still_load_for_the_owner_only(env):
    from carcass import quote

    (env.config.DATA_DIR / "price_list.csv").write_text("item,unit_price,per,source,date\nRidge cap,42,,,\n")
    assert quote.load_price_list(env.owner["id"]) and not quote.load_price_list(env.other["id"])


def test_trading_is_read_only_and_owner_only(env):
    assert env.c.get("/api/console/trading", headers=env.other_h).status_code == 403
    assert "trading_report" not in {t["name"] for t in env.console.tools_for(env.other)}
    assert env.c.get("/api/console/trading", headers=OWNER).json()["connected"] is False
    seen = []

    def get(url, headers, timeout):
        seen.append(url)
        body = ({"equity": 120.5, "currency": "USD"} if url.endswith("/account") else {"bots": [
            {"name": "Paper one", "status": "running", "mode": "paper", "paper": {"cash": 1010, "startCash": 1000, "positions": [], "totals": {"trades": 3, "wins": 2}}},
            {"name": "Live one", "status": "running", "mode": "live", "live": {"trades": 5, "wins": 1, "realised": -4.2}}, {"name": "Draft", "status": "stopped"}]})
        return NS(raise_for_status=lambda: None, json=lambda: body)

    env.mp.setattr(env.config, "VEMBIT_KEY", "k")
    env.mp.setattr(env.console.httpx, "get", get)
    d = env.c.get("/api/console/trading", headers=OWNER).json()
    assert [(b["name"], b["realised"]) for b in d["bots"]] == [("Live one", -4.2), ("Paper one", 10), ("Draft", None)]
    assert len(seen) == 2
    src = open(env.console.__file__).read()
    assert "httpx.post" not in src and "httpx.request" not in src


def test_games_load(env):
    assert env.c.get("/play/cave").status_code == 200 and env.c.get("/play/mmo").status_code == 200
    assert env.c.get("/play/..%2fREADME").status_code == 404 and env.c.get("/play/nope").status_code == 404
