"""The cloud shift helper (tools/cloudshift.py): it picks the crew's jobs while the page is closed and writes results in
exactly the shape the live page writes them."""
import json
import pathlib
import shutil
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import cloudshift as cs  # noqa: E402

NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="needs node")
NOW = 1_800_000_000_000
H = 3_600_000


def write_db(tmp: pathlib.Path, tasks=(), agents=(), settings=()):
    db = tmp / "db"
    db.mkdir(exist_ok=True)
    for name, rows in (("tasks", tasks), ("agents", agents), ("settings", settings)):
        (db / f"{name}.jsonl").write_text("".join(json.dumps({"notice": "data", "id": r[0], "data": r[1], "version": r[2] if len(r) > 2 else 1}) + "\n" for r in rows))
    return db


AGENTS = [("atlas", {"name": "Atlas", "tier": "apex", "department": "command"}),
          ("vega", {"name": "Vega", "department": "research", "listing": "research-analyst"}),
          ("muse", {"name": "Muse", "department": "marketing"}),
          ("closer", {"name": "Closer", "support": "closer", "department": "command"}),
          ("benched", {"name": "Bench", "foreman": {"benchedUntil": NOW + H}}),
          ("paused", {"name": "Pause", "status": "paused"})]


def task(tid, agent, source, prompt="Do the work.", age_h=1, status="queued", **kw):
    return (tid, {"agentId": agent, "agent": agent.title(), "source": source, "prompt": prompt, "status": status, "createdAt": NOW - age_h * H, **kw}, 3)


@needs_node
def test_idx_matches_the_page():
    js = ("const hashOf = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);"
          "const idxId = name => { const n = String(name || '').trim().toLowerCase(); return (n.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+/, '').slice(0, 100) || 'f') + '-' + hashOf(n).toString(36); };"
          "process.stdout.write(JSON.stringify(process.argv.slice(1).map(idxId)));")
    names = ["frontier-starter-gear.sale.json", "Decisions Log.md", "café ünï.md", "a🎨b.md", "  x  ", "-lead.md", "z" * 140]
    r = subprocess.run([NODE, "-e", js, *names], capture_output=True, text=True, timeout=20)
    assert json.loads(r.stdout) == [cs.idx_id(n) for n in names]


def test_nothing_runs_while_the_page_is_open(tmp_path):
    db = write_db(tmp_path, [task("t1", "vega", "owner")], AGENTS, [("presence", {"at": NOW - 5 * 60_000})])
    p = cs.plan(db, now=NOW)
    assert p["go"] is False and "open" in p["why"] and p["jobs"] == []


def test_the_owner_can_switch_it_off(tmp_path):
    db = write_db(tmp_path, [task("t1", "vega", "owner")], AGENTS, [("cloudshift", {"on": False})])
    assert cs.plan(db, now=NOW)["go"] is False


def test_never_two_shifts_at_once(tmp_path):
    db = write_db(tmp_path, [task("t1", "vega", "owner")], AGENTS, [("cloudshift", {"runningUntil": NOW + 60_000})])
    assert "Another" in cs.plan(db, now=NOW)["why"]


def test_order_owner_then_checks_then_playbooks_and_free_time_never(tmp_path):
    tasks = [task("free", "muse", "wander", "FREE TIME: A WANDER", age_h=9),
             task("wiki", "muse", "wiki", "WIKI DAY: tend the wiki", age_h=8),
             task("rec", "vega", "recipe", "PLAYBOOK step 2", age_h=7),
             task("qa", "muse", "qa:Vega", "QUALITY CHECKS round 1", age_h=6),
             task("own", "vega", "owner", "Owner: make the price sheet", age_h=1)]
    p = cs.plan(write_db(tmp_path, tasks, AGENTS), now=NOW)
    assert [j["task_id"] for j in p["jobs"]] == ["own", "qa", "rec"]
    assert {s["task_id"] for s in p["skip"]} == {"free", "wiki"}
    assert all("free time" in s["why"] for s in p["skip"])


def test_benched_paused_and_waiting_jobs_wait(tmp_path):
    tasks = [task("b", "benched", "recipe"), task("p", "paused", "recipe"), task("later", "vega", "recipe", notBefore=NOW + H)]
    p = cs.plan(write_db(tmp_path, tasks, AGENTS), now=NOW)
    assert p["jobs"] == [] and p["skip"] == []


def test_stale_twins_and_superseded_follow_ups_are_dropped(tmp_path):
    tasks = [task("old", "vega", "agent:Atlas", age_h=24 * 5),
             task("own-old", "vega", "owner", "The owner's old ask", age_h=24 * 5),
             task("a", "muse", "recipe", "Brief from Atlas: write the listing", age_h=3),
             task("b", "muse", "recipe", "write the listing", age_h=2),
             task("cont", "vega", "recipe", "Finish your last job: it stopped.\nJob: x", age_h=5, cont=True),
             task("newer", "vega", "recipe", "y", status="done", age_h=4, finishedAt=NOW - 3 * H)]
    p = cs.plan(write_db(tmp_path, tasks, AGENTS), now=NOW)
    skipped = {s["task_id"]: s["why"] for s in p["skip"]}
    assert "hours ago" in skipped["old"] and "same job" in skipped["b"] and "newer work" in skipped["cont"]
    assert {j["task_id"] for j in p["jobs"]} == {"own-old", "a"}   # the owner's own ask never goes stale


def test_caps_per_shift_and_per_agent(tmp_path):
    tasks = [task(f"v{i}", "vega", "recipe", f"step {i}", age_h=10 - i) for i in range(4)] + [task(f"m{i}", "muse", "recipe", f"m {i}", age_h=5 - i) for i in range(4)]
    p = cs.plan(write_db(tmp_path, tasks, AGENTS, [("cloudshift", {"maxJobs": 3})]), now=NOW)
    assert len(p["jobs"]) == 3
    assert max(sum(1 for j in p["jobs"] if j["agent_id"] == a) for a in ("vega", "muse")) <= cs.PER_AGENT


def test_a_thin_queue_gets_the_closer(tmp_path):
    p = cs.plan(write_db(tmp_path, [], AGENTS, [("closer", {"last": NOW - 7 * H})]), now=NOW)
    assert p["go"] and p["add"][0]["agent_id"] == "closer"
    p2 = cs.plan(write_db(tmp_path, [], AGENTS, [("closer", {"last": NOW - H})]), now=NOW)
    assert p2["go"] is False and p2["add"] == []


def test_claim_marks_jobs_running_with_versions(tmp_path):
    db = write_db(tmp_path, [task("own", "vega", "owner"), task("free", "muse", "wander", "FREE TIME")], AGENTS,
                  [("cloudshift", {"on": True}, 7), ("closer", {"last": 0}, 2)])
    p = cs.plan(db, now=NOW)
    writes = json.loads(cs.claim(db, p, tmp_path / "w"))
    by = {w["path"]: w for w in writes}
    assert by["settings/cloudshift"]["ifVersion"] == 7 and by["settings/closer"]["ifVersion"] == 2
    own = json.loads(pathlib.Path(by["tasks/own"]["file_path"]).read_text())
    assert own["status"] == "running" and own["by"] == "cloud" and own["cloudUntil"] > NOW and by["tasks/own"]["ifVersion"] == 3
    assert json.loads(pathlib.Path(by["tasks/free"]["file_path"]).read_text())["status"] == "skipped"
    added = [w for w in writes if w["path"].startswith("tasks/cs")]
    assert len(added) == 1 and "ifVersion" not in added[0] and p["add"][0]["task_id"] == added[0]["path"].split("/")[1]


def test_build_writes_the_page_shapes(tmp_path):
    f = tmp_path / "plan.md"
    f.write_text("# Plan\nReal content.")
    idx = "fileindex/" + cs.idx_id("plan.md")
    o = {"now": NOW, "task": {"id": "t1", "agent_id": "vega", "agent": "Vega", "prompt": "Write the plan", "depth": 1},
         "result": "Wrote the plan.", "files": [{"name": "plan.md", "path": str(f)}],
         "report": {"summary": "Plan saved", "done": ["plan.md"], "questions": ["Which store?"]},
         "approvals": [{"kind": "publish", "summary": "List it", "details": "On itch.io at $6"}],
         "handoffs": [{"agent_id": "muse", "agent": "Muse", "prompt": "Write the listing"}],
         "versions": {"tasks/t1": {"version": 9}, idx: {"version": 4, "data": {"versions": 2, "delivered": True, "deliveredAt": 5, "deliveredBy": "Closer", "deliveryNote": "n"}}}}
    assert cs.outcome_paths(o) == ["tasks/t1", idx]
    writes = json.loads(cs.build(o, tmp_path / "w"))
    by = {w["path"].split("/")[0]: w for w in writes}
    doc = lambda k: json.loads(pathlib.Path(by[k]["file_path"]).read_text())
    assert doc("files")["content"].startswith("# Plan") and doc("files")["agent"] == "Vega"
    ix = doc("fileindex")
    assert by["fileindex"]["ifVersion"] == 4 and ix["versions"] == 3 and ix["fileId"] == by["files"]["path"].split("/")[1] and ix["delivered"] is True
    task_writes = [w for w in writes if w["path"].startswith("tasks/")]
    end = json.loads(pathlib.Path(next(w for w in task_writes if w["path"] == "tasks/t1")["file_path"]).read_text())
    assert end["status"] == "done" and end["cloudUntil"] == {"__delete__": True} and next(w for w in task_writes if w["path"] == "tasks/t1")["ifVersion"] == 9
    hand = json.loads(pathlib.Path(next(w for w in task_writes if w["path"] != "tasks/t1")["file_path"]).read_text())
    assert hand["status"] == "queued" and hand["prompt"].startswith("Brief from Vega:") and hand["depth"] == 2 and hand["source"] == "agent:Vega"
    assert doc("reports")["questions"][0]["routedTo"] == "owner" and doc("reports")["agentId"] == "vega"
    assert doc("approvals")["status"] == "pending" and doc("approvals")["kind"] == "publish"
    assert doc("board")["channel"] == "results"


def test_build_refuses_an_empty_file(tmp_path):
    o = {"task": {"id": "t", "agent_id": "v", "agent": "V"}, "files": [{"name": "x.md", "content": "  "}]}
    with pytest.raises(SystemExit):
        cs.build(o, tmp_path / "w")


def test_a_sale_kit_lands_in_the_outbox(tmp_path):
    o = {"now": NOW, "task": {"id": "t", "agent_id": "closer", "agent": "Closer"},
         "files": [{"name": "gear.sale.json", "content": "{}", "deliver": "Sale kit: Gear for itch.io"}]}
    writes = json.loads(cs.build(o, tmp_path / "w"))
    ix = json.loads(pathlib.Path(next(w for w in writes if w["path"].startswith("fileindex/"))["file_path"]).read_text())
    assert ix["delivered"] and ix["deliveredBy"] == "Closer" and ix["deliveryNote"].startswith("Sale kit")


def test_finish_records_the_shift_and_releases_the_floor(tmp_path):
    db = write_db(tmp_path, settings=[("cloudshift", {"runs": [{"at": 1}], "total": 4}, 11)])
    run = {"now": NOW, "jobs": [{"agent": "Vega", "what": "Wrote the plan", "files": ["plan.md"]}], "needs_you": ["Upload the gear pack"]}
    writes = json.loads(cs.finish(db, run, tmp_path / "w"))
    by = {w["path"].split("/")[0]: w for w in writes}
    s = json.loads(pathlib.Path(by["settings"]["file_path"]).read_text())
    assert by["settings"]["ifVersion"] == 11 and s["runningUntil"] == 0 and s["total"] == 5 and len(s["runs"]) == 2 and s["runs"][0]["needsYou"] == ["Upload the gear pack"]
    assert json.loads(pathlib.Path(by["alerts"]["file_path"]).read_text())["title"].startswith("Cloud shift: 1 job")


@needs_node
def test_the_gate_is_the_closers_own(tmp_path):
    kit = {"product": "x"}
    probs = cs.gate(kit, {})
    assert any("store" in p for p in probs) and any("price" in p for p in probs)


def test_the_cli_runs(tmp_path):
    db = write_db(tmp_path, [task("own", "vega", "owner")], AGENTS)
    r = subprocess.run([sys.executable, str(ROOT / "tools" / "cloudshift.py"), "plan", "--db", str(db), "--now", str(NOW)], capture_output=True, text=True)
    assert r.returncode == 0 and json.loads(r.stdout)["jobs"][0]["task_id"] == "own"
