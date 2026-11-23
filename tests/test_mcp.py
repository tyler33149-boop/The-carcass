import importlib
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.delenv("CARCASS_OWNER_TOKEN", raising=False)
    monkeypatch.delenv("CARCASS_CHECKOUTPAGE_KEY", raising=False)
    monkeypatch.setenv("CARCASS_ALLOW_ANONYMOUS_OWNER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    from carcass import app as app_mod, catalog, config, db, mcp_server, runtime, scheduler, station

    for m in (config, db, runtime, scheduler, station, mcp_server, app_mod):
        importlib.reload(m)
    with TestClient(app_mod.app) as client:
        owner = db.owner_workspace()
        agent_id = app_mod.create_agent(owner["id"], catalog.LISTINGS[config.CREW[0][0]], "Atlas")
        yield NS(client=client, db=db, config=config, app=app_mod, owner=owner, agent_id=agent_id)


def rpc(c, method, params=None, key=None, mid=1, url="/mcp"):
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    msg = {"jsonrpc": "2.0", "id": mid, "method": method} | ({"params": params} if params is not None else {})
    return c.post(url, json=msg, headers=headers)


def tool(c, name, args=None, key=None):
    r = rpc(c, "tools/call", {"name": name, "arguments": args or {}}, key)
    assert r.status_code == 200, r.text
    return r.json()["result"]


def make_key(c, scope="operate", name="ChatGPT"):
    r = c.post("/api/ai-keys", json={"name": name, "scope": scope})
    assert r.status_code == 200, r.text
    return r.json()


def test_handshake_tools_and_a_task_round_trip(env):
    c = env.client
    k = make_key(c)
    assert k["key"].startswith("cak_") and k["mcp_url"].endswith("/mcp") and "?key=cak_" in k["mcp_url_with_key"]
    init = rpc(c, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {},
                                 "clientInfo": {"name": "test", "version": "1"}}, k["key"]).json()["result"]
    assert init["protocolVersion"] == "2025-06-18" and init["serverInfo"]["name"] == "carcass"
    assert "tools" in init["capabilities"] and "operate" in init["instructions"]
    note = c.post("/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"},
                  headers={"Authorization": f"Bearer {k['key']}"})
    assert note.status_code == 202 and note.content == b""
    names = {t["name"] for t in rpc(c, "tools/list", {}, k["key"]).json()["result"]["tools"]}
    assert {"carcass_overview", "give_task", "list_approvals", "open_factory"} <= names
    assert not names & {"decide_approval", "mark_paid", "set_master"}      # those stay human-only

    over = tool(c, "carcass_overview", key=k["key"])
    assert not over["isError"] and over["structuredContent"]["agents"] == 1
    given = tool(c, "give_task", {"agent": "atlas", "prompt": "Find three new niches."}, k["key"])
    tid = given["structuredContent"]["task_id"]
    t = env.db.row("SELECT * FROM tasks WHERE id = ?", (tid,))
    assert t["status"] == "queued" and t["source"] == "ai:ChatGPT" and t["agent_id"] == env.agent_id
    env.db.finish_task(tid, "done", "Niches: A, B, C", 0.01)
    got = tool(c, "get_task", {"task_id": tid}, k["key"])
    assert "Niches: A, B, C" in got["content"][0]["text"]
    listed = tool(c, "list_tasks", {"status": "done"}, k["key"])
    assert '"id": %d' % tid in listed["content"][0]["text"]
    missing = tool(c, "give_task", {"agent": "Nobody", "prompt": "x"}, k["key"])
    assert missing["isError"] and "Atlas" in missing["content"][0]["text"]
    board = tool(c, "read_board", {"limit": 5}, k["key"])
    assert "task #" in board["content"][0]["text"]
    assert tool(c, "sales_overview", key=k["key"])["structuredContent"]["master_switch_on"] is True


def test_read_only_keys_url_keys_and_revoking(env):
    c = env.client
    k = make_key(c, "read", "Gemini")
    names = {t["name"] for t in rpc(c, "tools/list", {}, k["key"]).json()["result"]["tools"]}
    assert "give_task" not in names and "carcass_overview" in names
    refused = tool(c, "post_to_board", {"body": "hi"}, k["key"])
    assert refused["isError"] and "read-only" in refused["content"][0]["text"]
    by_url = c.post("/mcp?key=" + k["key"], json={"jsonrpc": "2.0", "id": 1, "method": "ping"})
    assert by_url.status_code == 200 and by_url.json()["result"] == {}
    key_id = c.get("/api/ai-keys").json()["keys"][0]["id"]
    assert c.get("/api/ai-keys").json()["keys"][0]["last_used_at"]
    assert c.delete(f"/api/ai-keys/{key_id}").status_code == 200
    gone = rpc(c, "ping", {}, k["key"])
    assert gone.status_code == 401 and gone.headers["www-authenticate"] == "Bearer"
    assert c.delete("/api/ai-keys/9999").status_code == 404


def test_auth_origin_and_protocol_errors(env, monkeypatch):
    c = env.client
    monkeypatch.setattr(env.config, "ALLOW_ANONYMOUS_OWNER", False)
    monkeypatch.setattr(env.config, "OWNER_TOKEN", "owner-secret")
    env.db.execute("UPDATE workspaces SET token_hash = ? WHERE is_owner = 1", (env.db.hash_token("owner-secret"),))
    assert rpc(c, "ping").status_code == 401
    assert c.post("/mcp?key=owner-secret", json={"jsonrpc": "2.0", "id": 1, "method": "ping"}).status_code == 401
    assert rpc(c, "ping", key="cak_wrong").status_code == 401
    ws, cust_token = env.db.create_workspace("Customer", "c@example.com")
    assert rpc(c, "ping", key=cust_token).status_code == 200            # workspace tokens work in the header
    env.db.execute("UPDATE workspaces SET access_cut = 'Payment failed.' WHERE id = ?", (ws["id"],))
    assert rpc(c, "ping", key=cust_token).status_code == 402            # the shut-off applies to AIs too
    owner_key = "owner-secret"
    other = c.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "ping"},
                   headers={"Authorization": f"Bearer {owner_key}", "Origin": "https://evil.example"})
    assert other.status_code == 403
    bad = c.post("/mcp", content=b"{not json", headers={"Authorization": f"Bearer {owner_key}"})
    assert bad.status_code == 400 and bad.json()["error"]["code"] == -32700
    assert rpc(c, "nope/what", key=owner_key).json()["error"]["code"] == -32601
    assert rpc(c, "tools/call", {"name": "rm_rf"}, owner_key).json()["error"]["code"] == -32602
    batch = c.post("/mcp", json=[{"jsonrpc": "2.0", "id": 1, "method": "ping"},
                                 {"jsonrpc": "2.0", "method": "notifications/initialized"},
                                 {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}],
                   headers={"Authorization": f"Bearer {owner_key}"}).json()
    assert [m["id"] for m in batch] == [1, 2]
    assert c.get("/mcp").status_code == 405
    assert rpc(c, "initialize", {"protocolVersion": "1999-01-01"}, owner_key).json()["result"]["protocolVersion"] == "2025-06-18"


def test_sign_in_errors_are_json_rpc_so_clients_show_the_reason(env, monkeypatch):
    # The MCP SDKs only surface a non-2xx answer's reason when its body is a JSON-RPC error;
    # FastAPI's {"detail": ...} reached the user as "Server returned an error response".
    c = env.client
    k = make_key(c)
    key_id = c.get("/api/ai-keys").json()["keys"][0]["id"]
    c.delete(f"/api/ai-keys/{key_id}")
    gone = rpc(c, "initialize", {"protocolVersion": "2025-06-18"}, k["key"])
    assert gone.status_code == 401 and gone.headers["www-authenticate"] == "Bearer"
    assert gone.json()["jsonrpc"] == "2.0" and "revoked" in gone.json()["error"]["message"]
    ws, token = env.db.create_workspace("Customer", "c@example.com")
    cust_key = c.post("/api/ai-keys", json={"name": "Theirs"}, headers={"x-token": token}).json()["key"]
    env.db.execute("UPDATE workspaces SET access_cut = 'Payment failed.' WHERE id = ?", (ws["id"],))
    paused = rpc(c, "ping", key=cust_key)
    assert paused.status_code == 402 and "Payment failed." in paused.json()["error"]["message"]
    monkeypatch.setattr(env.config, "ALLOW_ANONYMOUS_OWNER", False)
    no_token = rpc(c, "ping")
    assert no_token.status_code == 401 and no_token.headers["www-authenticate"] == "Bearer"
    assert no_token.json()["error"]["message"] == "Sign in with your token."


def test_customer_keys_stay_in_their_workspace(env):
    c = env.client
    ws, token = env.db.create_workspace("Customer", "c@example.com")
    k = c.post("/api/ai-keys", json={"name": "Their AI", "scope": "operate"}, headers={"x-token": token}).json()
    over = tool(c, "carcass_overview", key=k["key"])["structuredContent"]
    assert over["workspace"] == "Customer" and over["agents"] == 0
    assert tool(c, "give_task", {"agent": str(env.agent_id), "prompt": "x"}, k["key"])["isError"]   # owner's agent
    assert tool(c, "sales_overview", key=k["key"])["isError"]
    assert c.get("/api/ai-keys").json()["keys"] == []                   # the owner doesn't see their keys


def test_any_openai_compatible_ai_as_the_brain(monkeypatch):
    monkeypatch.setenv("CARCASS_PROVIDER", "openai")
    monkeypatch.setenv("CARCASS_AI_BASE_URL", "https://api.openai.com/v1")
    monkeypatch.setenv("CARCASS_AI_MODEL", "gpt-5-mini")
    monkeypatch.setenv("CARCASS_AI_API_KEY", "sk-test")
    monkeypatch.setenv("CARCASS_AI_PRICE", "0.25, 2.00")
    from carcass import config, local_llm, runtime

    importlib.reload(config)
    try:
        assert config.PROVIDER == "local" and config.PROVIDER_NAME == "openai"
        cl = local_llm.LocalClient()
        assert cl.base_url == "https://api.openai.com/v1" and cl.model == "gpt-5-mini" and cl.api_key == "sk-test"
        usage = NS(input_tokens=1_000_000, output_tokens=1_000_000)
        assert runtime.usage_cost("gpt-5-mini", usage, free=True) == pytest.approx(2.25)   # counts toward caps
        monkeypatch.delenv("CARCASS_AI_PRICE")
        importlib.reload(config)
        assert runtime.usage_cost("gpt-5-mini", usage, free=True) == 0.0                   # own machine: free
    finally:
        for name in ("CARCASS_PROVIDER", "CARCASS_AI_BASE_URL", "CARCASS_AI_MODEL", "CARCASS_AI_API_KEY"):
            monkeypatch.delenv(name, raising=False)
        importlib.reload(config)
