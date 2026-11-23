import asyncio
import importlib
from types import SimpleNamespace as NS

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

SKILL = "copywriting"
JOB = "CAB-711"


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.delenv("CARCASS_OWNER_TOKEN", raising=False)
    monkeypatch.delenv("CARCASS_CHECKOUTPAGE_KEY", raising=False)   # no live sync loop during tests
    for name in ("CARCASS_AUTO_EVOLVE", "CARCASS_DAILY_AD_CAP_USD", "CARCASS_DAILY_API_CAP_USD",
                 "CARCASS_PLATFORM_CAP_USD"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CARCASS_ALLOW_ANONYMOUS_OWNER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    from carcass import app as app_mod
    from carcass import catalog, config, db, eng_sandbox, evolution_worker, learning_db, ops_web, runtime, scheduler

    for m in (config, db, catalog, runtime, scheduler, ops_web, app_mod):
        importlib.reload(m)
    if not any(getattr(r, "path", "") == "/api/spend/today" for r in app_mod.app.routes):
        app_mod.app.include_router(ops_web.router)   # until app.py includes it itself
    with TestClient(app_mod.app) as client:
        yield NS(client=client, app=app_mod, db=db, config=config, catalog=catalog, ops=ops_web,
                 sandbox=eng_sandbox, evolution=evolution_worker, learning=learning_db, tmp=tmp_path)


def customer(env, name="Customer"):
    ws, token = env.db.create_workspace(name, f"{name.lower()}@example.com")
    return ws, {"x-token": token}


def raw_get(app, path: str) -> tuple[int, bytes]:
    """GET a path exactly as written: httpx tidies away '../' before a request leaves the client."""
    sent = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET", "scheme": "http",
             "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "",
             "headers": [(b"host", b"testserver")], "client": ("127.0.0.1", 1), "server": ("testserver", 80)}
    asyncio.run(app(scope, receive, send))
    return sent[0]["status"], b"".join(m.get("body", b"") for m in sent[1:])


# ---- engineering artifacts --------------------------------------------------------------

def make_job(env, ws_id=None, job=JOB):
    folder = env.sandbox.job_dir(ws_id or env.db.owner_workspace()["id"], job)
    folder.mkdir(parents=True)
    (folder / "bom.csv").write_text("part,qty\nbolt,4\n")
    (folder / "drawing.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")
    (folder / "run_1.py").write_text("print('the script itself is not an artifact')")
    (folder.parent / "secret.txt").write_text("TOP SECRET")             # same workspace, outside the job
    (env.tmp / "outside.txt").write_text("TOP SECRET")                  # outside every workspace
    (folder / "link.txt").symlink_to(env.tmp / "outside.txt")           # a planted symlink out of the job
    return folder


def test_artifacts_list_and_download(env):
    c = env.client
    make_job(env)
    assert c.get(f"/api/artifacts/{JOB}").json() == ["bom.csv", "drawing.svg"]
    dl = c.get(f"/api/artifacts/{JOB}/bom.csv")
    assert dl.status_code == 200 and dl.content == b"part,qty\nbolt,4\n"
    assert dl.headers["content-disposition"].startswith("attachment") and "bom.csv" in dl.headers["content-disposition"]
    assert dl.headers["cache-control"] == "no-store" and dl.headers["content-type"] == "application/octet-stream"
    svg = c.get(f"/api/artifacts/{JOB}/drawing.svg")                    # never rendered as a page
    assert svg.status_code == 200 and svg.headers["content-type"] == "application/octet-stream"
    assert svg.headers["x-content-type-options"] == "nosniff" and "sandbox" in svg.headers["content-security-policy"]
    assert c.get(f"/api/artifacts/{JOB}/run_1.py").status_code == 404
    assert c.get(f"/api/artifacts/{JOB}/missing.csv").status_code == 404
    assert c.get("/api/artifacts/CAB-999").json() == []
    for bad in ("bad%20id", "-dash", "CAB-711%0A", "a" * 65, "CAB.711"):
        assert c.get(f"/api/artifacts/{bad}").status_code == 400, bad
        assert c.get(f"/api/artifacts/{bad}/bom.csv").status_code == 400, bad
    assert c.get(f"/api/artifacts/{JOB}", headers={"x-token": "wrong"}).status_code == 401


def test_artifact_path_traversal_is_refused(env):
    c, owner = env.client, env.db.owner_workspace()
    make_job(env)
    attempts = [
        f"/api/artifacts/{JOB}/..%2Fsecret.txt",
        f"/api/artifacts/{JOB}/%2e%2e%2Fsecret.txt",
        f"/api/artifacts/{JOB}/%2e%2e%2F%2e%2e%2Foutside.txt",
        f"/api/artifacts/{JOB}/%2e%2e",
        f"/api/artifacts/{JOB}/%252e%252e%252fsecret.txt",                # double-encoded
        f"/api/artifacts/{JOB}/..%5Csecret.txt",                          # backslash
        f"/api/artifacts/{JOB}/%2Fetc%2Fpasswd",                          # absolute
        f"/api/artifacts/{JOB}/%2F{str(env.tmp / 'outside.txt').lstrip('/').replace('/', '%2F')}",
        f"/api/artifacts/{JOB}/link.txt",                                 # symlink out of the job
        f"/api/artifacts/..%2F{owner['id']}%2F{JOB}/bom.csv",
        "/api/artifacts/%2e%2e/secret.txt",
    ]
    for path in attempts:
        r = c.get(path)
        assert r.status_code in (400, 404) and b"TOP SECRET" not in r.content, path
    raw = [f"/api/artifacts/{JOB}/../secret.txt", f"/api/artifacts/{JOB}/..", "/api/artifacts/../secret.txt",
           f"/api/artifacts/{JOB}//etc/passwd", f"/api/artifacts/{JOB}/../../outside.txt"]
    for path in raw:
        status, body = raw_get(env.app.app, path)
        assert status in (400, 404) and b"TOP SECRET" not in body, path
    # the handler itself refuses even if a router ever let such a name through
    for name in ("../secret.txt", "..", "../../outside.txt", str(env.tmp / "outside.txt"), "/etc/passwd", "link.txt"):
        with pytest.raises(HTTPException) as err:
            env.ops.download_artifact(JOB, name, ws=owner)
        assert err.value.status_code == 404, name
    with pytest.raises(HTTPException) as err:
        env.ops.list_job_artifacts("../1", ws=owner)
    assert err.value.status_code == 400


def test_another_workspace_cannot_read_the_artifacts(env):
    c, owner = env.client, env.db.owner_workspace()
    make_job(env)
    ws2, h2 = customer(env)
    assert c.get(f"/api/artifacts/{JOB}", headers=h2).json() == []
    assert c.get(f"/api/artifacts/{JOB}/bom.csv", headers=h2).status_code == 404
    assert c.get(f"/api/artifacts/..%2F{owner['id']}%2F{JOB}/bom.csv", headers=h2).status_code == 404
    status, body = raw_get(env.app.app, f"/api/artifacts/../{owner['id']}/{JOB}/bom.csv")
    assert status == 404 and b"bolt" not in body
    mine = env.sandbox.job_dir(ws2["id"], JOB)                          # same job id, its own folder
    mine.mkdir(parents=True)
    (mine / "theirs.json").write_text('{"ok": true}')
    assert c.get(f"/api/artifacts/{JOB}", headers=h2).json() == ["theirs.json"]
    assert c.get(f"/api/artifacts/{JOB}/theirs.json", headers=h2).json() == {"ok": True}
    assert c.get(f"/api/artifacts/{JOB}/theirs.json").status_code == 404   # and the owner can't see theirs


# ---- skill versions -------------------------------------------------------------------

def skill_text(marker: str) -> str:
    return f"---\nname: {SKILL}\ndescription: Writes copy that sells.\n---\n\n# Copywriting\n\n" + f"{marker} " * 80


def hire_apex(env):
    """Skill approvals are filed under one of the owner's agents, so there has to be one."""
    owner = env.db.owner_workspace()
    return env.app.create_agent(owner["id"], env.catalog.LISTINGS[env.config.CREW[0][0]], "Atlas")


def add_baseline(env) -> int:
    return env.db.execute("INSERT INTO skill_versions (skill_name, version_tag, content, status, is_active, created_at) "
                          "VALUES (?, 'baseline', ?, 'baseline', 1, ?)",
                          (SKILL, env.catalog.load_skill(SKILL), env.db.now()))


def status_of(env, vid):
    return env.db.row("SELECT status, is_active FROM skill_versions WHERE id = ?", (vid,))


def test_skill_versions_list_get_and_activate(env):
    c = env.client
    hire_apex(env)
    shipped = env.catalog.load_skill(SKILL)
    base_id = add_baseline(env)
    prop = env.evolution.propose(SKILL, skill_text("NEW"), [{"lesson": "Lead with the price."}])
    vid, aid = prop["version_id"], prop["approval_id"]
    assert aid and not prop["activated"]

    listed = c.get(f"/api/skills/versions?skill={SKILL}").json()
    assert listed["active"] == {SKILL: base_id}
    rows = {v["id"]: v for v in listed["versions"]}
    assert list(rows) == [vid, base_id] and all("content" not in v for v in listed["versions"])
    assert rows[vid]["status"] == "proposed" and rows[vid]["approval_id"] == aid and rows[vid]["is_active"] is False
    assert rows[vid]["preview"] == skill_text("NEW")[:200] and rows[vid]["chars"] == len(skill_text("NEW"))
    assert rows[base_id]["is_active"] is True
    assert c.get("/api/skills/versions?skill=web-research").json() == {"versions": [], "active": {}}
    assert len(c.get("/api/skills/versions").json()["versions"]) == 2
    with_text = c.get(f"/api/skills/versions?skill={SKILL}&full=true").json()["versions"]
    assert with_text[0]["content"] == skill_text("NEW")
    one = c.get(f"/api/skills/versions/{vid}").json()
    assert one["content"] == skill_text("NEW") and one["approval_id"] == aid and one["is_active"] is False

    r = c.post(f"/api/skills/versions/{vid}/activate")                  # the Approvals screen decides this one
    assert r.status_code == 409 and f"#{aid}" in r.json()["detail"]
    assert env.catalog.load_skill(SKILL) == shipped

    approval = env.db.row("SELECT * FROM approvals WHERE id = ?", (aid,))
    assert env.ops.on_approval_decided(approval, "approved") == f"Skill '{SKILL}' upgraded."
    assert env.catalog.load_skill(SKILL).strip() == skill_text("NEW").strip()
    assert c.get(f"/api/skills/versions?skill={SKILL}").json()["active"] == {SKILL: vid}

    r = c.post(f"/api/skills/versions/{base_id}/activate")              # manual rollback
    assert r.status_code == 200 and r.json()["version"]["id"] == base_id and r.json()["version"]["is_active"] is True
    assert env.catalog.load_skill(SKILL) == shipped
    assert status_of(env, vid) == {"status": "retired", "is_active": 0}
    assert status_of(env, base_id) == {"status": "baseline", "is_active": 1}
    assert any("switched to version baseline" in b["body"] for b in c.get("/api/board?channel=status").json())

    assert c.post(f"/api/skills/versions/{vid}/activate").status_code == 200   # promote it again
    assert env.catalog.load_skill(SKILL).strip() == skill_text("NEW").strip()
    assert status_of(env, vid) == {"status": "active", "is_active": 1}
    assert c.get(f"/api/skills/versions?skill={SKILL}").json()["active"] == {SKILL: vid}

    assert c.get("/api/skills/versions/9999").status_code == 404
    assert c.post("/api/skills/versions/9999/activate").status_code == 404
    _, h2 = customer(env)
    assert c.get("/api/skills/versions", headers=h2).status_code == 403
    assert c.get(f"/api/skills/versions/{vid}", headers=h2).status_code == 403
    assert c.post(f"/api/skills/versions/{base_id}/activate", headers=h2).status_code == 403
    assert status_of(env, vid)["is_active"] == 1


def test_a_proposal_whose_approval_was_already_decided_can_be_activated_by_hand(env):
    hire_apex(env)
    prop = env.evolution.propose(SKILL, skill_text("LATE"), [{"lesson": "Keep it short."}])
    env.db.execute("UPDATE approvals SET status = 'approved' WHERE id = ?", (prop["approval_id"],))
    assert env.client.post(f"/api/skills/versions/{prop['version_id']}/activate").status_code == 200
    assert env.catalog.load_skill(SKILL).strip() == skill_text("LATE").strip()


def test_on_approval_decided_for_skill_and_other_kinds(env):
    agent_id = hire_apex(env)
    shipped = env.catalog.load_skill(SKILL)
    prop = env.evolution.propose(SKILL, skill_text("NOPE"), [{"lesson": "Shout in capitals."}])
    approval = env.db.row("SELECT * FROM approvals WHERE id = ?", (prop["approval_id"],))
    assert approval["kind"] == "skill"
    assert env.ops.on_approval_decided(approval, "denied") == f"Skill '{SKILL}' upgrade discarded."
    assert status_of(env, prop["version_id"]) == {"status": "rejected", "is_active": 0}
    assert env.catalog.load_skill(SKILL) == shipped
    assert not (env.config.EVOLVED_SKILLS_DIR / SKILL / "SKILL.md").exists()
    assert env.ops.on_approval_decided(approval, "approved") == "That skill upgrade is no longer pending."
    assert env.catalog.load_skill(SKILL) == shipped

    owner = env.db.owner_workspace()
    other_id = env.db.execute(
        "INSERT INTO approvals (workspace_id, agent_id, task_id, kind, summary, details, est_cost_usd, created_at) "
        "VALUES (?,?,?,?,?,?,?,?)", (owner["id"], agent_id, None, "publish", "Post the launch", "", 0.0, env.db.now()))
    publish = env.db.row("SELECT * FROM approvals WHERE id = ?", (other_id,))
    assert env.ops.on_approval_decided(publish, "approved") is None
    assert env.ops.on_approval_decided({"id": prop["approval_id"], "kind": "spend"}, "approved") is None
    assert status_of(env, prop["version_id"])["status"] == "rejected"


# ---- spend controls -------------------------------------------------------------------

def ledger_kinds(env, kind):
    return [r for r in env.client.get("/api/ledger").json() if r["kind"] == kind]


def test_ad_spend_needs_profit_and_respects_the_daily_cap(env, monkeypatch):
    c = env.client
    r = c.post("/api/ad-spend", json={"amount_usd": 30, "note": "Search ads"})
    assert r.status_code == 402 and "net profit" in r.json()["detail"]
    assert ledger_kinds(env, "ad_spend") == []
    assert c.post("/api/revenue", json={"amount_usd": 100, "note": "First sale"}).status_code == 200
    r = c.post("/api/ad-spend", json={"amount_usd": 30, "note": "Search ads"})
    assert r.status_code == 200 and r.json()["today"]["ad_spent_today_usd"] == 30
    assert r.json()["today"]["net_profit_usd"] == 70
    assert [(s["amount_usd"], s["note"]) for s in ledger_kinds(env, "ad_spend")] == [(30, "Search ads")]
    assert any("Ad spend logged: $30.00" in b["body"] for b in c.get("/api/board?channel=results").json())
    r = c.post("/api/ad-spend", json={"amount_usd": 71})                 # more than the $70 profit left
    assert r.status_code == 402 and "net profit ($70.00)" in r.json()["detail"]

    monkeypatch.setattr(env.config, "DAILY_AD_CAP_USD", 50.0)
    r = c.post("/api/ad-spend", json={"amount_usd": 25})
    assert r.status_code == 402 and "Daily ad cap reached" in r.json()["detail"]
    assert c.post("/api/ad-spend", json={"amount_usd": 20}).status_code == 200   # exactly at the cap
    assert c.post("/api/ad-spend", json={"amount_usd": 0.01}).status_code == 402
    assert sum(s["amount_usd"] for s in ledger_kinds(env, "ad_spend")) == 50
    assert ledger_kinds(env, "ad_spend")[0]["note"] == "Ad spend"         # a blank note gets a name

    for bad in ({"amount_usd": 0}, {"amount_usd": -5}, {"amount_usd": 10_001}, {"note": "x"},
                {"amount_usd": 1, "note": "x" * 301}, {"amount_usd": 1, "skill_name": "../evil"}):
        assert c.post("/api/ad-spend", json=bad).status_code == 422, bad
    _, h2 = customer(env)
    assert c.post("/api/ad-spend", json={"amount_usd": 1}, headers=h2).status_code == 403


def test_ad_spend_is_charged_to_the_live_skill_version(env):
    c = env.client
    vid = add_baseline(env)
    env.db.log_money(env.db.owner_workspace()["id"], "revenue", 500, "sales")
    assert c.post("/api/ad-spend", json={"amount_usd": 12.5, "skill_name": SKILL}).status_code == 200
    assert env.db.row("SELECT total_profit FROM skill_versions WHERE id = ?", (vid,))["total_profit"] == -12.5


def test_spend_today_numbers(env, monkeypatch):
    c, owner = env.client, env.db.owner_workspace()
    ws2, h2 = customer(env)
    env.db.log_money(owner["id"], "revenue", 200, "sale")
    env.db.log_money(owner["id"], "model_cost", 1.25, "run")
    env.db.log_money(ws2["id"], "model_cost", 0.75, "run")
    env.db.execute("INSERT INTO ledger (workspace_id, kind, amount_usd, credits, note, created_at) "
                   "VALUES (?, 'ad_spend', 10, 0, 'yesterday', '2020-01-01T12:00:00+00:00')", (owner["id"],))
    assert c.post("/api/ad-spend", json={"amount_usd": 40}).status_code == 200
    cap = min(env.config.DAILY_API_CAP_USD, env.config.PLATFORM_DAILY_CAP_USD)
    assert c.get("/api/spend/today").json() == {
        "api_cap_usd": cap, "api_spent_today_usd": 2.0, "api_cap_reached": False,
        "ad_cap_usd": env.config.DAILY_AD_CAP_USD, "ad_spent_today_usd": 40.0,
        "ad_left_today_usd": env.config.DAILY_AD_CAP_USD - 40, "net_profit_usd": 148.75,   # 200 - 1.25 - 40 - 10
    }
    theirs = c.get("/api/spend/today", headers=h2).json()
    assert theirs["api_spent_today_usd"] == 2.0 and theirs["ad_spent_today_usd"] == 0
    assert theirs["net_profit_usd"] == -0.75
    monkeypatch.setattr(env.config, "DAILY_API_CAP_USD", 2.0)
    assert c.get("/api/spend/today").json()["api_cap_reached"] is True
    assert c.get("/api/spend/today", headers={"x-token": "wrong"}).status_code == 401


# ---- lessons ----------------------------------------------------------------------------

def test_lessons_are_per_workspace_and_reading_them_is_free(env):
    c, owner = env.client, env.db.owner_workspace()
    ws2, h2 = customer(env)
    learn = env.learning.record_lesson
    assert learn(owner["id"], SKILL, "Put the price in the first line of the email", impact_score=3)
    assert learn(owner["id"], SKILL, "Short subject lines get more replies")
    assert learn(owner["id"], "web-research", "Check the date on every source you quote")
    assert learn(ws2["id"], SKILL, "Our customers answer faster on Tuesdays")

    got = c.get(f"/api/lessons?skill={SKILL}").json()
    assert [l["lesson"] for l in got] == ["Put the price in the first line of the email",
                                          "Short subject lines get more replies"]
    assert got[0]["impact_score"] == 3 and set(got[0]) == {"id", "lesson", "impact_score", "profit_delta"}
    assert c.get(f"/api/lessons?skill={SKILL}&limit=1").json() == got[:1]
    assert [l["lesson"] for l in c.get(f"/api/lessons?skill={SKILL}", headers=h2).json()] == [
        "Our customers answer faster on Tuesdays"]
    assert env.db.row("SELECT SUM(uses_count) n FROM agent_lessons")["n"] == 0
    assert c.get("/api/lessons?skill=market-analysis").json() == []
    for bad in ("", "?skill=", f"?skill={SKILL}&limit=0", f"?skill={SKILL}&limit=101", "?skill=..%2Fetc"):
        assert c.get(f"/api/lessons{bad}").status_code == 422, bad
    assert c.get(f"/api/lessons?skill={SKILL}", headers={"x-token": "wrong"}).status_code == 401


def test_approving_a_skill_upgrade_on_the_approvals_page_applies_it_and_keeps_a_baseline(env):
    c = env.client
    hire_apex(env)
    shipped = env.catalog.load_skill(SKILL)
    prop = env.evolution.propose(SKILL, skill_text("BETTER"), [{"lesson": "Lead with the price."}])
    tasks_before = env.db.row("SELECT COUNT(*) n FROM tasks")["n"]
    r = c.post(f"/api/approvals/{prop['approval_id']}", json={"decision": "approved"})
    assert r.status_code == 200 and r.json()["message"] == f"Skill '{SKILL}' upgraded."
    assert "BETTER" in env.catalog.load_skill(SKILL)
    assert env.db.row("SELECT COUNT(*) n FROM tasks")["n"] == tasks_before        # no stray "carry it out" task
    base = env.db.row("SELECT * FROM skill_versions WHERE skill_name = ? AND status = 'baseline'", (SKILL,))
    assert base and base["content"] == shipped                                    # something to roll back to
    assert c.post(f"/api/approvals/{prop['approval_id']}", json={"decision": "approved"}).status_code == 409
