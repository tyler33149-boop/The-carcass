import asyncio
import importlib
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.delenv("CARCASS_OWNER_TOKEN", raising=False)
    monkeypatch.setenv("CARCASS_ALLOW_ANONYMOUS_OWNER", "1")
    monkeypatch.setenv("CARCASS_OPEN_SIGNUP", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    from carcass import app as app_mod, catalog, config, db, payments, runtime, scheduler, tools

    for m in (config, db, catalog, tools, runtime, scheduler, payments, app_mod):
        importlib.reload(m)
    with TestClient(app_mod.app) as client:
        yield NS(client=client, db=db, runtime=runtime, scheduler=scheduler, app=app_mod,
                 config=config, payments=payments)


def usage(i=1000, o=500):
    return NS(input_tokens=i, output_tokens=o, cache_creation_input_tokens=0,
              cache_read_input_tokens=0, server_tool_use=NS(web_search_requests=1))


def tool_use(id_, name, inp):
    return NS(type="tool_use", id=id_, name=name, input=inp)


class FakeClient:
    """Plays back scripted model responses and records each request."""

    def __init__(self, responses):
        self.responses = list(responses)
        self.requests = []
        self.beta = NS(messages=NS(create=self._create))

    async def _create(self, **kw):
        self.requests.append(kw)
        return self.responses.pop(0)


def install(env, listing, name=None):
    r = env.client.post(f"/api/market/{listing}/install", json={"name": name})
    assert r.status_code == 200, r.text
    return r.json()


def test_marketplace_free_and_paid(env):
    scout = install(env, "scout")
    assert scout["tier"] == "free" and scout["web"] is True
    # Apex costs 2500; drain the owner's wallet below that first.
    ws = env.db.owner_workspace()
    env.db.execute("UPDATE workspaces SET credits = 1000 WHERE id = ?", (ws["id"],))
    r = env.client.post("/api/market/business-architect/install", json={})
    assert r.status_code == 402
    env.client.post("/api/credits", json={"amount": 2000})
    boss = install(env, "business-architect", "Atlas")
    assert boss["name"] == "Atlas" and boss["weight"] == 5
    assert env.client.get("/api/state").json()["credits"] == 500
    # Duplicate names are refused.
    assert env.client.post("/api/market/scout/install", json={}).status_code == 409


def test_agent_run_delegates_and_asks_for_approval(env):
    boss = install(env, "business-architect")
    install(env, "scribe")
    tid = env.client.post(f"/api/agents/{boss['id']}/tasks", json={"prompt": "Start a business"}).json()["task_id"]

    fake = FakeClient([
        NS(stop_reason="tool_use", usage=usage(), content=[
            NS(type="text", text="Planning."),
            tool_use("t1", "delegate_task", {"agent_name": "Scribe", "brief": "Write a sales page"}),
            tool_use("t2", "request_human_approval", {
                "kind": "account", "summary": "Open a Payhip account",
                "details": "Owner signs up at payhip.com", "est_cost_usd": 0}),
            tool_use("t3", "save_memory", {"note": "Offer: AI agent starter kit, $19"}),
        ]),
        NS(stop_reason="end_turn", usage=usage(), content=[NS(type="text", text="Plan ready.\nNext: wait for approval")]),
    ])
    assert asyncio.run(env.scheduler.work_once(fake)) is True

    task = env.db.row("SELECT * FROM tasks WHERE id = ?", (tid,))
    assert task["status"] == "done" and "Plan ready" in task["result"]
    assert task["cost_usd"] > 0

    # Request shape: web tools present, fallbacks on, skill text in the cached system prompt.
    req = fake.requests[0]
    names = {t["name"] for t in req["tools"]}
    assert {"web_search", "web_fetch", "delegate_task", "request_human_approval"} <= names
    assert req["fallbacks"] == "default"
    assert "business-building" in req["system"][0]["text"]
    # The second request carries all three tool results in one user message.
    results = fake.requests[1]["messages"][-1]["content"]
    assert [r["tool_use_id"] for r in results] == ["t1", "t2", "t3"]

    scribe_task = env.db.row("SELECT * FROM tasks WHERE source = 'agent:Business Architect'")
    assert scribe_task and scribe_task["depth"] == 1 and scribe_task["status"] == "queued"
    pending = env.client.get("/api/approvals").json()
    assert len(pending) == 1 and pending[0]["kind"] == "account"
    assert env.db.memories(boss["id"]) == ["Offer: AI agent starter kit, $19"]

    # Owner approves -> a follow-up task lands back with the agent.
    env.client.post(f"/api/approvals/{pending[0]['id']}", json={"decision": "approved", "note": "Done, link is x"})
    follow = env.db.row("SELECT * FROM tasks WHERE source = 'owner:approval'")
    assert follow["agent_id"] == boss["id"] and "APPROVED" in follow["prompt"]
    assert env.client.post(f"/api/approvals/{pending[0]['id']}", json={"decision": "denied"}).status_code == 409


def test_delegation_depth_limit(env):
    a, b = install(env, "scout"), install(env, "scribe")
    from carcass.tools import ToolContext, run_tool

    deep_task = {"id": 99, "depth": env.config.MAX_DELEGATION_DEPTH}
    out, err = run_tool(ToolContext(env.db.get_agent(a["id"]), deep_task), "delegate_task",
                        {"agent_name": "Scribe", "brief": "x"})
    assert err and "too deep" in out
    out, err = run_tool(ToolContext(env.db.get_agent(a["id"]), {"id": 1, "depth": 0}), "delegate_task",
                        {"agent_name": "Scout", "brief": "x"})
    assert err and "yourself" in out


def test_no_web_agent_and_daily_cap(env):
    clerk = install(env, "clerk")
    assert clerk["web"] is False
    tools = env.runtime.build_tools(env.db.get_agent(clerk["id"]))
    assert not any(t.get("name") in ("web_search", "web_fetch") for t in tools)

    env.client.post(f"/api/agents/{clerk['id']}/tasks", json={"prompt": "brief me"})
    env.db.log_money(env.db.owner_workspace()["id"], "model_cost", env.config.DAILY_SPEND_CAP_USD, "test")
    assert asyncio.run(env.scheduler.work_once(FakeClient([]))) is False  # cap blocks new runs


def test_refusal_and_paused_agents(env):
    s = install(env, "scout")
    env.client.patch(f"/api/agents/{s['id']}", json={"status": "paused"})
    env.client.post(f"/api/agents/{s['id']}/tasks", json={"prompt": "x"})
    assert asyncio.run(env.scheduler.work_once(FakeClient([]))) is False
    env.client.patch(f"/api/agents/{s['id']}", json={"status": "idle"})
    fake = FakeClient([NS(stop_reason="refusal", usage=usage(), content=[])])
    assert asyncio.run(env.scheduler.work_once(fake)) is True
    assert env.db.row("SELECT status FROM tasks")["status"] == "refused"


def test_custom_skill_and_owner_token(env, monkeypatch):
    r = env.client.post("/api/skills", json={"name": "tiktok-hooks", "description": "Hooks", "body": "Be punchy."})
    assert r.status_code == 200
    s = install(env, "scribe")
    a = env.client.patch(f"/api/agents/{s['id']}", json={"add_skill": "tiktok-hooks"}).json()
    assert "tiktok-hooks" in a["skills"]
    assert env.client.post("/api/skills", json={"name": "Bad Name", "description": "", "body": ""}).status_code == 400

    monkeypatch.setattr(env.config, "OWNER_TOKEN", "s3cret")
    env.db.ensure_owner()
    assert env.client.get("/api/state").status_code == 401
    assert env.client.get("/api/state", headers={"x-token": "wrong"}).status_code == 401
    me = env.client.get("/api/state", headers={"x-token": "s3cret"}).json()
    assert me["is_owner"] is True


def signup(env, name="Customer", email=None):
    r = env.client.post("/api/signup", json={"name": name, "email": email or f"{name.lower()}@example.com"})
    assert r.status_code == 200, r.text
    return {"x-token": r.json()["token"]}


def test_workspaces_are_isolated_and_owner_powers(env):
    install(env, "scout")
    h = signup(env)
    st = env.client.get("/api/state", headers=h).json()
    assert st["is_owner"] is False and st["credits"] == env.config.SIGNUP_CREDITS
    assert env.client.get("/api/agents", headers=h).json() == []          # can't see owner's agents
    owner_agent = env.db.list_agents(env.db.owner_workspace()["id"])[0]
    assert env.client.post(f"/api/agents/{owner_agent['id']}/tasks", json={"prompt": "x"}, headers=h).status_code == 404
    # Same agent name is fine in another workspace.
    r = env.client.post("/api/market/scout/install", json={}, headers=h)
    assert r.status_code == 200
    # Owner-only actions.
    assert env.client.post("/api/credits", json={"amount": 999}, headers=h).status_code == 403
    assert env.client.post("/api/skills", json={"name": "x-y", "description": "", "body": ""}, headers=h).status_code == 403
    assert env.client.get("/api/admin/workspaces", headers=h).status_code == 403
    assert len(env.client.get("/api/admin/workspaces").json()) == 2
    # Buying a paid agent shows up as owner revenue.
    env.client.post("/api/credits", json={"amount": 400, "workspace_id": 2})
    assert env.client.post("/api/market/lead-hunter/install", json={}, headers=h).status_code == 200
    assert env.client.get("/api/state").json()["revenue_total"] == 4.0


def test_usage_charges_credits_with_markup_and_stops_when_empty(env):
    h = signup(env)
    scout = env.client.post("/api/market/scout/install", json={}, headers=h).json()
    env.client.post(f"/api/agents/{scout['id']}/tasks", json={"prompt": "research"}, headers=h)
    fake = FakeClient([
        NS(stop_reason="tool_use", usage=usage(10_000, 5_000), content=[tool_use("a", "save_memory", {"note": "x"})]),
        NS(stop_reason="end_turn", usage=usage(), content=[NS(type="text", text="done")]),
    ])
    before = env.client.get("/api/state", headers=h).json()["credits"]
    asyncio.run(env.scheduler.work_once(fake))
    task = env.db.row("SELECT * FROM tasks WHERE workspace_id = 2")
    charged = before - env.client.get("/api/state", headers=h).json()["credits"]
    assert charged == sum(env.config.usage_credits(r["amount_usd"]) for r in
                          env.db.rows("SELECT amount_usd FROM ledger WHERE workspace_id=2 AND kind='model_cost'"))
    assert charged >= task["cost_usd"] * 100 * env.config.MARKUP - 2
    # Out of credits: no new runs for this workspace; the owner's own runs are never charged.
    env.db.execute("UPDATE workspaces SET credits = 0 WHERE id = 2")
    env.client.post(f"/api/agents/{scout['id']}/tasks", json={"prompt": "again"}, headers=h)
    assert asyncio.run(env.scheduler.work_once(FakeClient([]))) is False


def test_schedules_queue_tasks_without_piling_up(env):
    s = install(env, "clerk")
    sid = env.client.post(f"/api/agents/{s['id']}/schedules", json={"prompt": "Daily brief", "every_hours": 24}).json()["schedule_id"]
    assert env.db.enqueue_due_schedules() == 1
    assert env.db.row("SELECT COUNT(*) n FROM tasks WHERE source = ?", (f"schedule:{sid}",))["n"] == 1
    assert env.db.enqueue_due_schedules() == 0                       # next run is 24h away
    env.db.execute("UPDATE schedules SET next_run_at = '2000-01-01' WHERE id = ?", (sid,))
    env.db.enqueue_due_schedules()                                    # previous run still queued
    assert env.db.row("SELECT COUNT(*) n FROM tasks WHERE source = ?", (f"schedule:{sid}",))["n"] == 1
    assert env.client.post(f"/api/agents/{s['id']}/schedules", json={"prompt": "x", "every_hours": 0}).status_code == 422


def test_stripe_payment_credits_once(env, monkeypatch):
    h = signup(env)
    monkeypatch.setattr(env.config, "STRIPE_SECRET_KEY", "sk_test_x")
    monkeypatch.setattr(env.config, "STRIPE_WEBHOOK_SECRET", "whsec_x")
    session = {"id": "cs_1", "payment_status": "paid",
               "metadata": {"workspace_id": "2", "pack": "builder", "credits": "999999"}}
    monkeypatch.setattr(env.payments, "verify_event",
                        lambda payload, sig: {"type": "checkout.session.completed", "data": {"object": session}})
    before = env.client.get("/api/state", headers=h).json()["credits"]
    for _ in range(2):  # Stripe may deliver the same event twice
        assert env.client.post("/api/stripe/webhook", content=b"{}", headers={"stripe-signature": "t"}).status_code == 200
    after = env.client.get("/api/state", headers=h).json()["credits"]
    assert after - before == env.config.CREDIT_PACKS["builder"][1]   # price table wins over metadata
    assert env.client.get("/api/state").json()["revenue_total"] == 20.0

    monkeypatch.setattr(env.payments, "verify_event", lambda *a: (_ for _ in ()).throw(ValueError("bad sig")))
    assert env.client.post("/api/stripe/webhook", content=b"{}", headers={"stripe-signature": "t"}).status_code == 400


def test_first_start_bootstraps_owner_crew(tmp_path, monkeypatch):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "1")
    monkeypatch.setenv("CARCASS_ALLOW_ANONYMOUS_OWNER", "1")
    monkeypatch.delenv("CARCASS_OWNER_TOKEN", raising=False)
    from carcass import app as app_mod, catalog, config, db, payments, runtime, scheduler, tools

    for m in (config, db, catalog, tools, runtime, scheduler, payments, app_mod):
        importlib.reload(m)
    for _ in range(2):  # restarting must not duplicate the crew
        with TestClient(app_mod.app) as client:
            names = [a["name"] for a in client.get("/api/agents").json()]
    assert names == ["Atlas", "Clerk", "Market Analyst", "Scout", "Vega", "Product Smith",
                     "Forge", "Gauge", "Scribe", "Spark", "Echo"]


def test_backup_round_trip(env, monkeypatch, tmp_path):
    """Snapshot goes to the bucket; a fresh machine with no database restores it."""
    from carcass import backup

    bucket = {}

    class FakeS3:
        def upload_file(self, path, b, key):
            bucket[(b, key)] = open(path, "rb").read()

        def download_file(self, b, key, path):
            if (b, key) not in bucket:
                raise FileNotFoundError(key)
            open(path, "wb").write(bucket[(b, key)])

    importlib.reload(backup)
    monkeypatch.setattr(env.config, "BACKUP_BUCKET", "carcass-backups")
    monkeypatch.setattr(env.config, "BACKUP_ENDPOINT", "https://acct.r2.cloudflarestorage.com")
    monkeypatch.setattr(env.config, "BACKUP_ACCESS_KEY", "k")
    monkeypatch.setattr(env.config, "BACKUP_SECRET_KEY", "s")
    monkeypatch.setattr(backup, "client", lambda: FakeS3())

    install(env, "scout", "Survivor")
    assert backup.snapshot() is True and bucket

    # New machine: empty disk, same bucket.
    fresh = tmp_path / "fresh" / "carcass.db"
    monkeypatch.setattr(env.config, "DB_PATH", fresh)
    assert backup.restore() is True
    env.db.init(fresh)
    assert [a["name"] for a in env.db.list_agents(env.db.owner_workspace()["id"])] == ["Survivor"]
    assert backup.restore() is False  # never overwrites an existing database


def test_backup_off_without_settings(env):
    from carcass import backup

    importlib.reload(backup)
    assert backup.enabled() is False and backup.snapshot() is False and backup.restore() is False


# ---- the three launch blockers, as tests ---------------------------------

def _fresh_app(monkeypatch, tmp_path, **env):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    for k, v in env.items():
        if v is None:
            monkeypatch.delenv(k, raising=False)
        else:
            monkeypatch.setenv(k, v)
    from carcass import app as app_mod, catalog, config, db, payments, runtime, scheduler, tools

    for m in (config, db, catalog, tools, runtime, scheduler, payments, app_mod):
        importlib.reload(m)
    return NS(client=TestClient(app_mod.app), db=db, config=config, app=app_mod)


def test_public_instance_without_owner_token_refuses_to_start(tmp_path, monkeypatch):
    """A missing CARCASS_OWNER_TOKEN must lock everyone out, never let everyone in."""
    e = _fresh_app(monkeypatch, tmp_path, CARCASS_OWNER_TOKEN=None, CARCASS_ALLOW_ANONYMOUS_OWNER=None)
    with pytest.raises(RuntimeError, match="CARCASS_OWNER_TOKEN"):
        with e.client:
            pass


def test_anonymous_owner_needs_the_local_opt_in(tmp_path, monkeypatch):
    e = _fresh_app(monkeypatch, tmp_path, CARCASS_OWNER_TOKEN="s3cret", CARCASS_ALLOW_ANONYMOUS_OWNER=None)
    with e.client as client:
        assert client.get("/api/state").status_code == 401
        assert client.get("/api/state", headers={"x-token": "s3cret"}).json()["is_owner"] is True


def test_signup_needs_email_and_is_rate_limited(env):
    assert env.client.post("/api/signup", json={"name": "NoEmail"}).status_code == 422
    assert env.client.post("/api/signup", json={"name": "Bad", "email": "nope"}).status_code == 422
    for i in range(env.config.SIGNUPS_PER_IP_HOUR):
        signup(env, name=f"Customer{i}")
    r = env.client.post("/api/signup", json={"name": "One too many", "email": "more@example.com"})
    assert r.status_code == 429
    # The email is kept so a lost token can be recovered.
    assert env.db.row("SELECT email FROM workspaces WHERE id = 2")["email"] == "customer0@example.com"


def test_signup_code_gate(env, monkeypatch):
    monkeypatch.setattr(env.config, "SIGNUP_CODE", "let-me-in")
    assert env.client.post("/api/signup", json={"name": "A", "email": "a@example.com"}).status_code == 403
    assert env.client.post("/api/signup", json={"name": "A", "email": "a@example.com",
                                               "code": "wrong"}).status_code == 403
    assert env.client.post("/api/signup", json={"name": "A", "email": "a@example.com",
                                               "code": "let-me-in"}).status_code == 200


def test_queue_limit_returns_429_instead_of_unbounded_growth(env, monkeypatch):
    monkeypatch.setattr(env.config, "QUEUE_LIMIT", 3)
    scout = install(env, "scout")
    for _ in range(3):
        assert env.client.post(f"/api/agents/{scout['id']}/tasks", json={"prompt": "x"}).status_code == 200
    assert env.client.post(f"/api/agents/{scout['id']}/tasks", json={"prompt": "x"}).status_code == 429


def test_busy_workspace_cannot_starve_a_quiet_one(env, monkeypatch):
    """The scheduler serves the workspace that has waited longest, not the biggest backlog."""
    monkeypatch.setattr(env.config, "QUEUE_LIMIT", 10)
    monkeypatch.setattr(env.config, "DAILY_SPEND_CAP_USD", 100.0)
    atlas = install(env, "business-architect", "Atlas")          # weight 5, owner workspace
    h = signup(env)
    env.client.post("/api/credits", json={"amount": 5000, "workspace_id": 2})
    scout = env.client.post("/api/market/scout/install", json={}, headers=h).json()  # weight 1
    for _ in range(10):                                          # flood from the quiet station
        env.client.post(f"/api/agents/{scout['id']}/tasks", json={"prompt": "mine"}, headers=h)
    env.client.post(f"/api/agents/{atlas['id']}/tasks", json={"prompt": "owner work"})

    claimed = []
    for _ in range(4):
        t = env.db.claim_task()
        claimed.append(t["workspace_id"])
        env.db.finish_task(t["id"], "done", "x", 0.0)
    # The single owner task is not stuck behind the ten queued customer tasks.
    assert claimed[0] == 1
    assert claimed[1:].count(2) >= 2


def test_owner_can_reissue_a_lost_customer_token(env):
    h = signup(env)
    assert env.client.get("/api/state", headers=h).status_code == 200
    r = env.client.post("/api/admin/workspaces/2/token")
    assert r.status_code == 200
    new = {"x-token": r.json()["token"]}
    assert env.client.get("/api/state", headers=h).status_code == 401      # old token is dead
    assert env.client.get("/api/state", headers=new).json()["workspace"] == "Customer"
    assert env.client.post("/api/admin/workspaces/1/token").status_code == 400  # owner token is env-driven


def test_web_budget_is_enforced_and_haiku_skips_server_fallback(env):
    """Both tool versions are real, but their defaults would quietly break two of our rails."""
    s = install(env, "scout")
    web = {t["name"]: t for t in env.runtime.build_tools(env.db.get_agent(s["id"]))
           if t.get("name") in ("web_search", "web_fetch")}
    # Without this, searches route through code execution and ignore max_uses.
    assert web["web_search"]["allowed_callers"] == ["direct"]
    assert web["web_fetch"]["allowed_callers"] == ["direct"]
    assert web["web_search"]["max_uses"] == env.config.MAX_WEB_USES_PER_RUN

    # Haiku 5.5 has no server-side fallback, so the request must not ask for one.
    env.db.execute("UPDATE agents SET model = 'claude-haiku-5-5' WHERE id = ?", (s["id"],))
    env.client.post(f"/api/agents/{s['id']}/tasks", json={"prompt": "brief"})
    fake = FakeClient([NS(stop_reason="end_turn", usage=usage(), content=[NS(type="text", text="ok")])])
    assert asyncio.run(env.scheduler.work_once(fake)) is True
    assert "fallbacks" not in fake.requests[0] and "betas" not in fake.requests[0]
    assert fake.requests[0]["output_config"]["effort"] == "low"


# ---- offline: a local model instead of Claude ----------------------------

def test_local_backend_speaks_openai_and_needs_no_network():
    import json as _json

    import httpx

    from carcass.local_llm import LocalClient

    seen = {}

    def handler(request):
        seen["body"] = _json.loads(request.content)
        return httpx.Response(200, json={
            "model": "llama3.1:8b",
            "choices": [{"message": {"content": "", "tool_calls": [{
                "id": "c1", "type": "function",
                "function": {"name": "save_memory", "arguments": "{\"note\": \"x\"}"}}]}}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5},
        })

    client = LocalClient(transport=httpx.MockTransport(handler))
    reply = asyncio.run(client.beta.messages.create(
        model="llama3.1:8b", max_tokens=100,
        system=[{"type": "text", "text": "be brief", "cache_control": {"type": "ephemeral"}}],
        tools=[{"name": "save_memory", "description": "d",
                "input_schema": {"type": "object", "properties": {"note": {"type": "string"}}}},
               {"type": "web_search_20260209", "name": "web_search", "max_uses": 8}],
        messages=[{"role": "user", "content": "hi"}]))
    # Anthropic-shaped reply, so the runtime does not care which model answered.
    assert reply.stop_reason == "tool_use"
    assert reply.content[0].name == "save_memory" and reply.content[0].input == {"note": "x"}
    assert reply.usage.input_tokens == 10 and reply.usage.output_tokens == 5
    # OpenAI-shaped request: system folded into a message, server tools dropped.
    body = seen["body"]
    assert body["messages"][0] == {"role": "system", "content": "be brief"}
    assert [t["function"]["name"] for t in body["tools"]] == ["save_memory"]


def test_offline_refuses_a_model_endpoint_that_is_not_this_machine(env, monkeypatch):
    import httpx

    from carcass.local_llm import LocalClient, LocalModelError

    monkeypatch.setattr(env.config, "OFFLINE", True)
    client = LocalClient(base_url="https://api.example.com/v1", transport=httpx.MockTransport(
        lambda r: httpx.Response(200, json={})))
    with pytest.raises(LocalModelError, match="Offline mode only talks to this machine"):
        asyncio.run(client.beta.messages.create(model="m", messages=[{"role": "user", "content": "x"}]))


def test_offline_drops_web_tools_and_costs_nothing(env, monkeypatch):
    monkeypatch.setattr(env.config, "OFFLINE", True)
    monkeypatch.setattr(env.config, "PROVIDER", "local")
    s = install(env, "scout")  # the listing ships with web=True
    names = {t["name"] for t in env.runtime.build_tools(env.db.get_agent(s["id"]))}
    assert "web_search" not in names and "web_fetch" not in names
    assert "delegate_task" in names  # ecosystem tools still work offline
    assert env.runtime.usage_cost("llama3.1:8b", usage(), free=True) == 0.0


def test_a_whole_run_completes_on_a_local_model(env, monkeypatch):
    import json as _json

    import httpx

    from carcass.local_llm import LocalClient

    monkeypatch.setattr(env.config, "OFFLINE", True)
    monkeypatch.setattr(env.config, "PROVIDER", "local")
    monkeypatch.setattr(env.config, "LOCAL_MODEL", "llama3.1:8b")
    s = install(env, "clerk")
    env.client.post(f"/api/agents/{s['id']}/tasks", json={"prompt": "brief me"})

    seen = {"n": 0}

    def handler(request):
        seen["n"] += 1
        seen["model"] = _json.loads(request.content)["model"]
        if seen["n"] == 1:
            message = {"content": "", "tool_calls": [{"id": "c1", "type": "function", "function": {
                "name": "post_to_board",
                "arguments": _json.dumps({"channel": "results", "body": "done"})}}]}
        else:
            message = {"content": "All good.\nNext: nothing"}
        return httpx.Response(200, json={"model": "llama3.1:8b",
                                         "choices": [{"message": message}],
                                         "usage": {"prompt_tokens": 5, "completion_tokens": 2}})

    client = LocalClient(transport=httpx.MockTransport(handler))
    assert asyncio.run(env.scheduler.work_once(client)) is True
    task = env.db.row("SELECT * FROM tasks")
    assert task["status"] == "done" and "All good" in task["result"]
    assert task["cost_usd"] == 0.0                      # local runs are free, and logged as free
    assert seen["model"] == "llama3.1:8b"               # the local model, not claude-opus-5-5
    assert env.db.row("SELECT COUNT(*) n FROM board WHERE body = 'done'")["n"] == 1


# ---- factory floor, standing orders, business profile, home-screen app ------

def test_agents_come_with_standing_orders_and_profile_reaches_prompt(env):
    a = install(env, "scribe")
    assert a["standing_order"].startswith("Write 3 short-video scripts")
    prof = env.client.get("/api/profile").json()
    assert prof["values"]["business_name"] and {f["key"] for f in prof["fields"]} >= {"product", "price", "payment_link"}
    env.client.put("/api/profile", json={"price": "$29", "payment_link": "https://payhip.com/b/xyz", "bogus": "x"})
    vals = env.client.get("/api/profile").json()["values"]
    assert vals["price"] == "$29" and "bogus" not in vals
    turn = env.runtime.build_user_turn(env.db.get_agent(a["id"]), {"id": 1, "source": "owner", "prompt": "go"})
    assert "Price: $29" in turn and "payhip.com/b/xyz" in turn
    # Standing order is editable.
    r = env.client.patch(f"/api/agents/{a['id']}", json={"standing_order": "Write one tweet."}).json()
    assert r["standing_order"] == "Write one tweet."


def test_open_the_factory_starts_everyone_once(env):
    env.client.post("/api/credits", json={"amount": 5000})
    for l in ("scout", "scribe", "business-architect"):
        install(env, l)
    clerk = install(env, "clerk")
    env.client.patch(f"/api/agents/{clerk['id']}", json={"status": "paused"})
    r = env.client.post("/api/factory/open", json={}).json()
    assert r["started"][0] == "Business Architect" and set(r["started"]) == {"Business Architect", "Scout", "Scribe"}
    assert "Clerk" in r["skipped"]
    assert env.db.row("SELECT COUNT(*) n FROM tasks WHERE source = 'factory'")["n"] == 3
    f = env.client.get("/api/factory").json()
    assert f["running"] is True and {m["state"] for m in f["machines"]} == {"waiting", "paused"}
    # Pressing again while they work doesn't double up.
    assert env.client.post("/api/factory/open", json={}).json()["started"] == []
    # Daily switch.
    env.client.post("/api/factory/daily-on")
    assert env.client.get("/api/factory").json()["daily"] is True
    n = env.db.row("SELECT COUNT(*) n FROM schedules WHERE prompt LIKE '[factory]%'")["n"]
    env.client.post("/api/factory/daily-on")  # idempotent
    assert env.db.row("SELECT COUNT(*) n FROM schedules WHERE prompt LIKE '[factory]%'")["n"] == n == 4
    assert env.db.enqueue_due_schedules() == 0  # first daily run is tomorrow, not now
    env.client.post("/api/factory/daily-off")
    assert env.client.get("/api/factory").json()["daily"] is False


def test_old_agents_get_standing_orders_backfilled(env):
    a = install(env, "scout")
    env.db.execute("UPDATE agents SET standing_order = '' WHERE id = ?", (a["id"],))
    env.app.backfill_standing_orders()
    assert env.db.get_agent(a["id"])["standing_order"].startswith("Scan the market")


def test_home_screen_app_files(env):
    m = env.client.get("/manifest.webmanifest")
    assert m.status_code == 200 and m.json()["display"] == "standalone"
    for path in ("/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"):
        r = env.client.get(path)
        assert r.status_code == 200 and r.content.startswith(b"\x89PNG")
    assert env.client.get("/icon-77.png").status_code == 404
    assert env.client.get("/sw.js").status_code == 200
    html = env.client.get("/").text
    assert 'rel="manifest"' in html and "apple-touch-icon" in html


# ---- departments, leads and workers, the city -------------------------------

def _crew(env):
    env.app.hire_crew(env.db.owner_workspace()["id"])
    return {a["name"]: a for a in env.client.get("/api/agents").json()}


def test_org_chart_leads_and_workers(env):
    a = _crew(env)
    assert a["Atlas"]["parent_id"] is None and a["Atlas"]["department"] == "command"
    assert a["Scribe"]["parent_id"] == a["Atlas"]["id"] and a["Scribe"]["department"] == "marketing"
    assert a["Spark"]["parent_id"] == a["Scribe"]["id"] and a["Echo"]["parent_id"] == a["Scribe"]["id"]
    assert a["Forge"]["department"] == "product" and a["Forge"]["parent_id"] == a["Product Smith"]["id"]
    assert a["Spark"]["standing_order"] == ""  # workers wait for briefs; factory skips them
    started = env.client.post("/api/factory/open", json={}).json()["started"]
    assert "Spark" not in started and started[0] == "Atlas"
    # The prompt tells a lead who it leads, and a worker who it reports to.
    lead_turn = env.runtime.build_user_turn(env.db.get_agent(a["Scribe"]["id"]), {"id": 1, "source": "owner", "prompt": "x"})
    assert "Department: Marketing" in lead_turn and "You lead: Spark" in lead_turn and "Echo" in lead_turn
    worker_turn = env.runtime.build_user_turn(env.db.get_agent(a["Echo"]["id"]), {"id": 1, "source": "owner", "prompt": "x"})
    assert "You report to Scribe" in worker_turn


def test_hire_department_and_backfill_legacy_agents(env):
    install(env, "business-architect", "Atlas")
    old = install(env, "scribe")
    env.db.execute("UPDATE agents SET department = '', parent_id = NULL WHERE id = ?", (old["id"],))
    env.app.backfill_org()
    fixed = env.db.get_agent(old["id"])
    assert fixed["department"] == "marketing"
    r = env.client.post("/api/departments/marketing/hire").json()
    assert set(r["hired"]) == {"Spark", "Echo"}  # Scribe already existed, so only workers are added
    assert env.db.get_agent_by_name(env.db.owner_workspace()["id"], "Spark")["parent_id"] == old["id"]
    assert env.client.post("/api/departments/marketing/hire").json()["hired"] == []
    assert env.client.post("/api/departments/nope/hire").status_code == 404


def test_workers_hand_back_to_their_lead_once(env):
    a = _crew(env)
    scribe = env.db.get_agent(a["Scribe"]["id"])
    from carcass.tools import ToolContext, run_tool
    ctx = ToolContext(scribe, {"id": 1, "depth": 0})
    run_tool(ctx, "delegate_task", {"agent_name": "Spark", "brief": "Write hooks"})
    run_tool(ctx, "delegate_task", {"agent_name": "Echo", "brief": "Check hooks"})
    env.db.execute("UPDATE agents SET status = 'paused' WHERE workspace_id = 1 AND name NOT IN ('Spark','Echo')")

    def done(text):  # a fake model that finishes the brief in one reply
        return FakeClient([NS(stop_reason="end_turn", usage=usage(), content=[NS(type="text", text=text)])])

    asyncio.run(env.scheduler.work_once(done("10 hooks")))
    assert env.db.row("SELECT COUNT(*) n FROM tasks WHERE source = 'team:Scribe'")["n"] == 0  # Echo still working
    asyncio.run(env.scheduler.work_once(done("hooks checked")))
    back = env.db.rows("SELECT * FROM tasks WHERE source = 'team:Scribe'")
    assert len(back) == 1 and back[0]["agent_id"] == a["Scribe"]["id"]
    assert "Spark" in back[0]["prompt"] and "10 hooks" in back[0]["prompt"] and "hooks checked" in back[0]["prompt"]


def test_city_feed(env):
    a = _crew(env)
    c = env.client.get("/api/city").json()
    names = [b["id"] for b in c["buildings"]]
    assert names == ["command", "research", "product", "marketing"]  # Sales hidden until staffed
    mk = next(b for b in c["buildings"] if b["id"] == "marketing")
    assert [f["name"] for f in mk["floors"]] == ["Scribe", "Spark", "Echo"] and mk["floors"][0]["lead"] is True
    # A hand-off from Atlas to Scribe draws a trail between buildings.
    from carcass.tools import ToolContext, run_tool
    run_tool(ToolContext(env.db.get_agent(a["Atlas"]["id"]), {"id": 1, "depth": 0}),
             "delegate_task", {"agent_name": "Scribe", "brief": "go"})
    c = env.client.get("/api/city").json()
    assert {"from": "command", "to": "marketing"}.items() <= c["trails"][0].items()
    # A sale lights up the sky: it appears once as an event after the last seen id.
    last = c["last_event_id"]
    env.client.post("/api/revenue", json={"amount_usd": 19, "note": "first kit sold"})
    c2 = env.client.get(f"/api/city?since={last}").json()
    assert [e["amount"] for e in c2["events"]] == [19] and c2["revenue"] == 19
    assert env.client.get(f"/api/city?since={c2['last_event_id']}").json()["events"] == []
