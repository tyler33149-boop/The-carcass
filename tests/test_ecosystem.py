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
    from carcass import app as app_mod, catalog, config, db, runtime, scheduler, tools

    for m in (config, db, catalog, tools, runtime, scheduler, app_mod):
        importlib.reload(m)
    with TestClient(app_mod.app) as client:
        yield NS(client=client, db=db, runtime=runtime, scheduler=scheduler, app=app_mod, config=config)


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
    # Apex costs 250, wallet starts at 100.
    r = env.client.post("/api/market/business-architect/install", json={})
    assert r.status_code == 402
    env.client.post("/api/credits", json={"amount": 200})
    boss = install(env, "business-architect", "Atlas")
    assert boss["name"] == "Atlas" and boss["weight"] == 5
    assert env.client.get("/api/state").json()["credits"] == 50
    # Duplicate names are refused.
    assert env.client.post("/api/market/scout/install", json={}).status_code == 409


def test_agent_run_delegates_and_asks_for_approval(env):
    env.client.post("/api/credits", json={"amount": 200})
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
    env.db.log_money("model_cost", env.config.DAILY_SPEND_CAP_USD, "test")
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

    monkeypatch.setattr(env.app, "OWNER_TOKEN", "s3cret")
    assert env.client.get("/api/state").status_code == 401
    assert env.client.get("/api/state", headers={"x-owner-token": "s3cret"}).status_code == 200
