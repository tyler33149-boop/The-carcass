import hashlib
import importlib
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.delenv("CARCASS_OWNER_TOKEN", raising=False)
    monkeypatch.delenv("CARCASS_CHECKOUTPAGE_KEY", raising=False)   # no live sync loop during tests
    monkeypatch.delenv("CARCASS_PUBLIC_URL", raising=False)
    monkeypatch.delenv("RENDER_EXTERNAL_URL", raising=False)
    monkeypatch.setenv("CARCASS_ALLOW_ANONYMOUS_OWNER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    from carcass import (app as app_mod, catalog, checkoutpage, config, db, orders, rbac, runtime, sales_web,
                         scheduler, seats_web, station)

    for m in (config, db, runtime, scheduler, station, orders, sales_web, checkoutpage, rbac, seats_web, app_mod):
        importlib.reload(m)
    if not any(getattr(r, "path", "") == "/api/seat/me" for r in app_mod.app.routes):
        app_mod.app.include_router(seats_web.router)   # until app.py includes it
    monkeypatch.setattr(config, "PER_RUN_CAP_USD", 1.0)   # each seat task holds $1 of the allowance
    with TestClient(app_mod.app) as client:
        owner = db.owner_workspace()["id"]
        yield NS(client=client, app=app_mod, catalog=catalog, config=config, db=db, rbac=rbac, owner=owner)


def hire(env, listing, name, department, ws_id=None):
    return env.app.create_agent(ws_id or env.owner, env.catalog.LISTINGS[listing], name, department)


def add_seat(env, email, role="operator", department="research", name="Rae Search", **extra):
    body = {"email": email, "full_name": name, "department": department, "role": role} | extra
    r = env.client.post("/api/seats", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["token"], out
    return out["seat"]["user_id"], {"x-seat-token": out["token"]}


def customer(env):
    ws, token = env.db.create_workspace("Customer", "c@example.com")
    return ws, {"x-token": token}


def result_post(env, agent_name, task_id, text):
    """What the scheduler posts when a task finishes."""
    env.db.post(env.owner, agent_name, f"Task #{task_id} done ($0.010).\n{text}", "results")


# ---- seats: provisioning, tokens, switching off ------------------------------------------

def test_token_shown_once_reissue_and_deactivate(env):
    c = env.client
    r = c.post("/api/seats", json={"email": "Rae@Example.com", "full_name": "Rae  Search", "department": "research"})
    assert r.status_code == 200, r.text
    first = r.json()
    uid, token = first["seat"]["user_id"], first["token"]
    assert token and "token_hash" not in first["seat"] and first["seat"]["email"] == "rae@example.com"
    listed = c.get("/api/seats")
    assert listed.status_code == 200 and token not in listed.text and "token_hash" not in listed.text
    assert listed.json()[0]["user_id"] == uid and listed.json()[0]["spent_today"] == 0

    again = c.post("/api/seats", json={"email": "rae@example.com", "full_name": "Rae Search",
                                       "department": "sales", "role": "department_lead"}).json()
    assert again["token"] is None and again["seat"]["department"] == "sales"   # updated, token not shown again
    me = c.get("/api/seat/me", headers={"x-seat-token": token})
    assert me.status_code == 200 and me.json()["role"] == "department_lead"
    assert "view_dept_boards" in me.json()["permissions"] and "token_hash" not in me.json()

    new = c.post(f"/api/seats/{uid}/token").json()["token"]
    assert c.get("/api/seat/me", headers={"x-seat-token": token}).status_code == 401    # old token dead
    assert c.get("/api/seat/me", headers={"x-seat-token": new}).status_code == 200

    assert c.delete(f"/api/seats/{uid}").status_code == 200
    assert c.get("/api/seat/me", headers={"x-seat-token": new}).status_code == 401      # switched off
    assert c.post("/api/seat/tasks", json={"agent_id": 1, "prompt": "x"},
                  headers={"x-seat-token": new}).status_code == 401
    assert c.get("/api/seats").json()[0]["is_active"] == 0

    back = c.post("/api/seats", json={"email": "rae@example.com", "full_name": "Rae Search", "department": "sales"})
    back_token = back.json()["token"]
    assert back_token and back_token != new                                             # new token on return
    assert c.get("/api/seat/me", headers={"x-seat-token": new}).status_code == 401      # leaked token stays dead
    assert c.get("/api/seat/me", headers={"x-seat-token": back_token}).status_code == 200

    assert c.post("/api/seats/u_nobody/token").status_code == 404
    assert c.delete("/api/seats/u_nobody").status_code == 404
    for bad in ({"role": "boss"}, {"department": "nowhere"}, {"email": "not-an-email"}):
        body = {"email": "x@example.com", "full_name": "X", "department": "research"} | bad
        r = c.post("/api/seats", json=body)
        assert r.status_code == 400 and r.json()["detail"]
    assert c.get("/api/seat/me").status_code == 401
    assert c.get("/api/seat/me", headers={"x-seat-token": "garbage"}).status_code == 401


def test_non_owner_cant_manage_seats(env):
    c = env.client
    uid, seat_h = add_seat(env, "rae@example.com", role="admin", department="all")
    _, h = customer(env)
    assert c.get("/api/seats", headers=h).status_code == 403
    assert c.post("/api/seats", json={"email": "x@example.com", "full_name": "X", "department": "research"},
                  headers=h).status_code == 403
    assert c.post(f"/api/seats/{uid}/token", headers=h).status_code == 403
    assert c.delete(f"/api/seats/{uid}", headers=h).status_code == 403
    assert c.get("/api/audit", headers=h).status_code == 403
    as_ws = {"x-token": seat_h["x-seat-token"]}       # a seat token is not a workspace token
    assert c.get("/api/seats", headers=as_ws).status_code == 401
    assert c.get("/api/seat/me", headers=seat_h).status_code == 200


def test_paused_workspace_pauses_its_seats(env):
    ws, _ = customer(env)
    _, token = env.rbac.provision_user(ws["id"], "e@example.com", "Em", "research")
    assert env.client.get("/api/seat/me", headers={"x-seat-token": token}).status_code == 200
    env.db.execute("UPDATE workspaces SET access_cut = 'Card declined.' WHERE id = ?", (ws["id"],))
    assert env.client.get("/api/seat/me", headers={"x-seat-token": token}).status_code == 402


# ---- seats giving agents tasks ------------------------------------------------------------

def test_operator_runs_in_own_department_only(env, monkeypatch):
    c = env.client
    scout = hire(env, "scout", "Scout", "research")
    hunter = hire(env, "lead-hunter", "Hunter", "sales")
    uid, op = add_seat(env, "rae@example.com", allowance_usd=2.0)

    r = c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "Find three niches"}, headers=op)
    assert r.status_code == 200, r.text
    t = env.db.row("SELECT * FROM tasks WHERE id = ?", (r.json()["task_id"],))
    assert t["source"] == "seat:Rae Search" and t["requested_by"] == uid and t["status"] == "queued"

    r = c.post("/api/seat/tasks", json={"agent_id": hunter, "prompt": "x"}, headers=op)
    assert r.status_code == 403 and "can't act in sales" in r.json()["detail"]

    assert c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "again"}, headers=op).status_code == 200
    r = c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "one more"}, headers=op)
    assert r.status_code == 403 and "allowance" in r.json()["detail"]                   # $2 used up

    _, aud = add_seat(env, "audit@example.com", role="auditor", department="all", name="Al Audit")
    r = c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "x"}, headers=aud)
    assert r.status_code == 403 and "auditor" in r.json()["detail"]

    _, admin = add_seat(env, "boss@example.com", role="admin", department="all", name="Bo Boss")
    assert c.post("/api/seat/tasks", json={"agent_id": hunter, "prompt": "x"}, headers=admin).status_code == 200

    env.db.execute("UPDATE agents SET department = '' WHERE id = ?", (scout,))         # nobody's agent
    uid2, op2 = add_seat(env, "op2@example.com", name="Op Two")
    assert c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "x"}, headers=op2).status_code == 403
    assert c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "x"}, headers=admin).status_code == 200

    other_ws, _ = customer(env)
    theirs = hire(env, "scout", "Scout", "research", other_ws["id"])
    assert c.post("/api/seat/tasks", json={"agent_id": theirs, "prompt": "x"}, headers=admin).status_code == 404

    monkeypatch.setattr(env.config, "QUEUE_LIMIT", env.db.queue_size(env.owner))
    env.db.execute("UPDATE agents SET department = 'research' WHERE id = ?", (scout,))
    r = c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "x"}, headers=op2)
    assert r.status_code == 429 and env.rbac.spent_today(uid2) == 0                    # a full queue charges nothing


def test_board_visibility_per_role(env):
    c = env.client
    scout = hire(env, "scout", "Scout", "research")
    hire(env, "lead-hunter", "Hunter", "sales")
    _, op = add_seat(env, "op@example.com", name="Op Research")
    _, lead = add_seat(env, "lead@example.com", role="department_lead", name="Lee Lead")
    _, sales_op = add_seat(env, "sales@example.com", department="sales", name="Sal Sales")
    _, admin = add_seat(env, "admin@example.com", role="admin", department="all", name="Ad Min")
    _, aud = add_seat(env, "aud@example.com", role="auditor", department="all", name="Au Ditor")

    mine = c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "mine"}, headers=op).json()["task_id"]
    owners = env.db.add_task(scout, "owner's job", source="owner")
    result_post(env, "Scout", mine, "MY RESULT")
    result_post(env, "Scout", owners, "OWNER RESULT")
    env.db.post(env.owner, "Hunter", f"Task #{mine} done (fake).\nHUNTER CLAIM", "results")   # wrong author
    env.db.post(env.owner, "Scout", "RESEARCH NOTE", "general")
    env.db.post(env.owner, "Hunter", "SALES SECRET", "general")
    env.db.post(env.owner, "owner", "FOR RESEARCH", "research")
    env.db.post(env.owner, "owner", "OWNER ONLY", "general")

    def seen(headers, **params):
        r = c.get("/api/seat/board", params=params, headers=headers)
        assert r.status_code == 200, r.text
        return r.json()["scope"], " ".join(p["body"] for p in r.json()["posts"])

    everything = ("MY RESULT", "OWNER RESULT", "RESEARCH NOTE", "SALES SECRET", "FOR RESEARCH", "OWNER ONLY")
    for h in (admin, aud):
        scope, text = seen(h)
        assert scope == "all" and all(s in text for s in everything)

    scope, text = seen(lead)
    assert scope == "department"
    assert all(s in text for s in ("MY RESULT", "OWNER RESULT", "RESEARCH NOTE", "FOR RESEARCH"))
    assert not any(s in text for s in ("SALES SECRET", "OWNER ONLY", "HUNTER CLAIM"))
    assert seen(lead, channel="research") == ("department", "FOR RESEARCH")

    scope, text = seen(op)
    assert scope == "own" and "MY RESULT" in text
    assert not any(s in text for s in everything if s != "MY RESULT") and "HUNTER CLAIM" not in text
    assert seen(op, channel="general") == ("own", "")

    scope, text = seen(sales_op)
    assert scope == "own" and text == ""


# ---- the audit log ----------------------------------------------------------------------

def test_audit_log_records_actions(env):
    c = env.client
    scout = hire(env, "scout", "Scout", "research")
    uid, op = add_seat(env, "rae@example.com")
    task_id = c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "go"}, headers=op).json()["task_id"]
    c.post(f"/api/seats/{uid}/token")
    c.delete(f"/api/seats/{uid}")
    c.post(f"/api/tasks/{task_id}/share")

    log = c.get("/api/audit").json()
    actions = [(e["user_id"], e["action"]) for e in reversed(log)]
    assert actions == [("owner", "provision_seat"), (uid, "run_agents"), ("owner", "reissue_seat_token"),
                       ("owner", "deactivate_seat"), ("owner", "share_task")]
    run = next(e for e in log if e["action"] == "run_agents")
    assert run["department"] == "research" and run["target_resource"] == f"agent:{scout}" and run["cost_usd"] == 1.0
    assert "rae@example.com" not in str(log)
    assert len(c.get("/api/audit?limit=2").json()) == 2
    assert len(c.get("/api/audit?limit=-5").json()) == 1                  # a negative limit is not "no limit"
    with pytest.raises(Exception, match="append-only"):
        env.db.execute("DELETE FROM rbac_audit_log")


# ---- share links ---------------------------------------------------------------------------

def test_share_link_is_escaped_private_and_revocable(env):
    c = env.client
    scout = hire(env, "scout", "Scout", "research")
    _, op = add_seat(env, "rae@example.com", name="Rae Search")
    task_id = c.post("/api/seat/tasks", json={"agent_id": scout, "prompt": "Find <b>leads</b>"},
                     headers=op).json()["task_id"]
    env.db.finish_task(task_id, "done", "<script>alert(1)</script> & a <img src=x onerror=alert(2)>", 0.01)
    other = env.db.add_task(scout, "OTHER PROMPT", source="owner")
    env.db.finish_task(other, "done", "OTHER SECRET", 0.01)

    r = c.post(f"/api/tasks/{task_id}/share")
    assert r.status_code == 200, r.text
    url = r.json()["url"]
    assert url.startswith("http://testserver/s/")
    token = url.rsplit("/s/", 1)[1]
    stored = env.db.rows("SELECT * FROM shares")
    assert stored[0]["token_hash"] == hashlib.sha256(token.encode()).hexdigest() and token not in str(stored)

    page = c.get(f"/s/{token}")
    assert page.status_code == 200
    assert "<script>" not in page.text and "<img" not in page.text and "<b>leads" not in page.text
    assert "&lt;script&gt;alert(1)&lt;/script&gt; &amp; a &lt;img" in page.text and "&lt;b&gt;leads" in page.text
    assert "Scout" in page.text
    for hidden in ("OTHER SECRET", "OTHER PROMPT", "rae@example.com", "Rae Search", "local-dev", "seat:"):
        assert hidden not in page.text
    h = page.headers
    assert h["cache-control"] == "no-store" and h["referrer-policy"] == "no-referrer"
    assert "noindex" in h["x-robots-tag"] and h["x-frame-options"] == "DENY"
    assert "default-src 'none'" in h["content-security-policy"] and "script" not in h["content-security-policy"]

    listed = c.get("/api/shares")
    assert listed.json() == [{"task_id": task_id, "created_at": listed.json()[0]["created_at"], "revoked": False}]
    assert token not in listed.text and "hash" not in listed.text

    assert c.post("/api/shares/revoke", json={}).status_code == 400
    assert c.post("/api/shares/revoke", json={"url_or_token": url}).json() == {"ok": True, "revoked": 1}
    gone = c.get(f"/s/{token}")
    assert gone.status_code == 404 and "Scout" not in gone.text and gone.headers["cache-control"] == "no-store"
    assert c.get("/api/shares").json()[0]["revoked"] is True
    assert c.get("/s/not-a-real-token").status_code == 404
    assert c.get("/s/" + "x" * 300).status_code == 404

    by_token = c.post(f"/api/tasks/{other}/share").json()["url"].rsplit("/", 1)[1]
    second = c.post(f"/api/tasks/{other}/share").json()["url"]
    assert c.post("/api/shares/revoke", json={"url_or_token": by_token}).status_code == 200
    assert c.get(second).status_code == 200
    assert c.post("/api/shares/revoke", json={"task_id": other}).json() == {"ok": True, "revoked": 1}
    assert c.get(second).status_code == 404
    assert c.post("/api/shares/revoke", json={"task_id": other}).status_code == 404
    assert c.post("/api/tasks/99999/share").status_code == 404


def test_other_workspace_cant_share_or_revoke(env):
    c = env.client
    scout = hire(env, "scout", "Scout", "research")
    task_id = env.db.add_task(scout, "owner's work", source="owner")
    url = c.post(f"/api/tasks/{task_id}/share").json()["url"]
    ws, h = customer(env)

    assert c.post(f"/api/tasks/{task_id}/share", headers=h).status_code == 404
    assert c.post("/api/shares/revoke", json={"url_or_token": url}, headers=h).status_code == 404
    assert c.post("/api/shares/revoke", json={"task_id": task_id}, headers=h).status_code == 404
    assert c.get("/api/shares", headers=h).json() == []
    assert c.get(url).status_code == 200                                   # still live

    theirs = env.db.add_task(hire(env, "scout", "Scout", "research", ws["id"]), "their work", source="owner")
    their_url = c.post(f"/api/tasks/{theirs}/share", headers=h).json()["url"]
    assert c.get(their_url).status_code == 200
    assert c.post("/api/shares/revoke", json={"url_or_token": their_url}).status_code == 404   # not the owner's
    env.db.execute("UPDATE workspaces SET access_cut = 'Card declined.' WHERE id = ?", (ws["id"],))
    assert c.get(their_url).status_code == 404                             # a paused workspace shares nothing
    assert c.post(f"/api/tasks/{theirs}/share", headers=h).status_code == 402
