#!/usr/bin/env python3
"""The cloud shift: the crew keeps working while the Carcass Live page is closed.

The live page runs the crew in the owner's browser, so the crew used to stop whenever the page was closed (it sat idle
for 9 days in December 2026). The cloud shift is a scheduled Claude session that wakes every few hours, reads the
page's database through the claude-artifacts tools, does a handful of the crew's real jobs as the agent each job
belongs to, and writes the results back in exactly the shape the page writes them. CLOUDSHIFT.md is the runbook the
session follows; this script does the parts that must be exact, so the session never hand-builds a database document.

  python3 tools/cloudshift.py plan    --db DIR [--max 6] [--now MS]   # may it run, and which jobs (JSON)
  python3 tools/cloudshift.py claim   --db DIR --plan plan.json --out DIR   # mark the picked jobs running (writes)
  python3 tools/cloudshift.py paths   outcome.json                     # documents whose version 'build' needs
  python3 tools/cloudshift.py build   outcome.json --out DIR           # one job's results -> db_write_files list
  python3 tools/cloudshift.py gate    kit.json --files DIR             # the Closer's ready-to-sell gate, in code
  python3 tools/cloudshift.py finish  --db DIR --runlog run.json --out DIR  # the run's summary for the Today screen
  python3 tools/cloudshift.py idx     NAME                              # a file name's fileindex document id

--db DIR holds the collections the session dumped with db_list/db_query (as_file): tasks.jsonl, agents.jsonl,
settings.jsonl and, when needed, fileindex.jsonl. Each line is one document: {"id", "data", "version", ...}.
Every write list this script prints is the `files` argument of mcp__claude-artifacts__db_write_files.

Rules it keeps (the same as the page): owner jobs first; quality checks and playbook steps next; free time never runs
in the cloud; no agent that is paused, benched, fired, offline or at its daily limit; nothing runs while the page is
open (the page heartbeat in settings/presence is fresher than PRESENCE_MS); and never two cloud shifts at once.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import re
import shutil
import subprocess
import sys
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
SLUG = "cb79d395-37b2-45cf-ad86-2257752bb051"   # the Carcass Live artifact
PRESENCE_MS = 12 * 60_000        # the page beats every 2 minutes; older than this and the page is closed
RUN_LEASE_MS = 90 * 60_000       # one cloud shift holds the floor this long at most
DEFAULT_MAX = 6                  # jobs per shift
PER_AGENT = 2                    # jobs per agent per shift
STALE_HOURS = 24 * 4             # a queued job older than this (and not the owner's) is dropped, not run
FREE_TIME = re.compile(r"^(curiosity|wander|studio|expedition|library|wiki|gallery|webstudio|free)", re.I)
FREE_PROMPT = re.compile(r"^(FREE TIME|WIKI DAY)", re.I)
RANKS = [   # lower runs first
    (re.compile(r"^owner"), 0),
    (re.compile(r"^(qa|qa-fix)"), 1),
    (re.compile(r"^(recipe|chain|team:|lead:|stuck:|myc:)"), 2),
    (re.compile(r"^closer"), 3),
    (re.compile(r"^(agent:|deptkit|factory|autopilot|relay)"), 4),
]


# ---------- small helpers ----------
def now_ms() -> int:
    return int(time.time() * 1000)


def hash_of(s: str) -> int:
    """The page's hashOf: [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7). [...s] walks code points and
    charCodeAt(0) of one above U+FFFF is its high surrogate."""
    h = 7
    for ch in str(s):
        cp = ord(ch)
        unit = 0xD800 + ((cp - 0x10000) >> 10) if cp > 0xFFFF else cp
        h = (h * 31 + unit) & 0xFFFFFFFF
    return h


def base36(n: int) -> str:
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    while True:
        n, r = divmod(n, 36)
        out = digits[r] + out
        if not n:
            return out


def idx_id(name: str) -> str:
    """The page's idxId(name): the fileindex document id for a file name."""
    n = str(name or "").strip().lower()
    head = re.sub(r"[^a-z0-9_-]+", "-", n)
    head = re.sub(r"^-+", "", head)[:100] or "f"
    return head + "-" + base36(hash_of(n))


def load(db: pathlib.Path, name: str) -> list[dict]:
    p = db / f"{name}.jsonl"
    if not p.exists():
        return []
    rows = []
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            r = json.loads(line)
            rows.append({"id": r["id"], "version": r.get("version"), "data": r.get("data") or {}})
    return rows


def settings_of(db: pathlib.Path) -> dict:
    return {r["id"]: r for r in load(db, "settings")}


def ver(st: dict, sid: str) -> int | None:   # an existing settings document's version (writes to it need one)
    return (st.get(sid) or {}).get("version")


def clip(s, n: int) -> str:
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s if len(s) <= n else s[: n - 1] + "…"


def core(prompt: str) -> str:   # the job without retry notes and brief prefixes, for spotting twins
    p = re.sub(r"^\[[^\]]{0,300}\]\n", "", str(prompt or ""))
    p = re.sub(r"^Finish your last job[^\n]*\nJob: ", "", p, flags=re.I)
    p = re.sub(r"^Brief from [^\n:]{1,60}:\s*", "", p, flags=re.I)
    return re.sub(r"\s+", " ", p.lower())[:160]


def rank(task: dict) -> int:
    src = str(task.get("source") or "")
    for rx, r in RANKS:
        if rx.search(src):
            return r
    return 5


def day_start(ms: int) -> int:
    return ms - ms % 86_400_000


# ---------- may an agent work ----------
def away(agent: dict, tasks: list[dict], now: int) -> str:
    """Why this agent can't take a job now ('' = it can). Mirrors the page's unavailable(), minus working hours."""
    if not agent:
        return "gone"
    if agent.get("retired"):
        return "retired"
    if agent.get("status") in ("paused", "offline"):
        return "paused by the owner" if agent["status"] == "paused" else "offline"
    fm = agent.get("foreman") or {}
    if fm.get("fired") or fm.get("status") == "fired":
        return "fired by the Foreman"
    if (fm.get("benchedUntil") or 0) > now:
        return "benched by the Foreman"
    cap = ((agent.get("custom") or {}).get("ops") or {}).get("cap") or 0
    if cap:
        today = sum(1 for t in tasks if t.get("agentId") == agent.get("_id") and t.get("status") in ("done", "error", "timeout")
                    and (t.get("finishedAt") or 0) >= day_start(now))
        if today >= cap:
            return f"at its limit of {cap} jobs today"
    return ""


# ---------- plan ----------
def plan(db: pathlib.Path, max_jobs: int = DEFAULT_MAX, now: int | None = None) -> dict:
    now = now or now_ms()
    st = settings_of(db)
    cfg = (st.get("cloudshift") or {}).get("data") or {}
    if cfg.get("on") is False:
        return {"go": False, "why": "The owner switched the cloud shift off (Today > Cloud shift).", "jobs": [], "skip": []}
    pres = (st.get("presence") or {}).get("data") or {}
    if now - int(pres.get("at") or 0) < PRESENCE_MS:
        return {"go": False, "why": "The page is open, so the crew is already running there.", "jobs": [], "skip": []}
    if int(cfg.get("runningUntil") or 0) > now:
        return {"go": False, "why": "Another cloud shift is still running.", "jobs": [], "skip": []}
    ops = (st.get("ops") or {}).get("data") or {}
    standby = ops.get("directive") == "standby"
    max_jobs = int(cfg.get("maxJobs") or max_jobs)

    agents = {}
    for r in load(db, "agents"):
        a = dict(r["data"])
        a["_id"] = r["id"]
        agents[r["id"]] = a
    rows = load(db, "tasks")
    tasks = [dict(r["data"], id=r["id"], _version=r["version"]) for r in rows]
    queued = sorted((t for t in tasks if t.get("status") == "queued"), key=lambda t: (rank(t), t.get("createdAt") or 0))

    jobs, skip, per, seen = [], [], {}, set()
    for t in queued:
        src, prompt = str(t.get("source") or ""), str(t.get("prompt") or "")
        own = src.startswith("owner")
        age_h = (now - int(t.get("createdAt") or now)) / 3_600_000
        why = ""
        if FREE_TIME.search(src) or FREE_PROMPT.search(prompt):
            why = "free time waits for the page; the cloud shift only does production work"
        elif not own and age_h > STALE_HOURS:
            why = f"it was queued {round(age_h)} hours ago"
        elif t.get("cont") and any(x.get("agentId") == t.get("agentId") and x.get("status") == "done"
                                   and (x.get("finishedAt") or 0) > (t.get("createdAt") or 0) for x in tasks):
            why = "it asked to finish an older job, and this agent has finished newer work since"
        else:
            key = (t.get("agentId"), core(prompt))
            if key in seen:
                why = "the same job is already in this shift"
            seen.add(key)
        if why:
            skip.append({"task_id": t["id"], "version": t["_version"], "agent": t.get("agent"), "why": why})
            continue
        a = agents.get(t.get("agentId"))
        if standby and not own:
            continue
        if (t.get("notBefore") or 0) > now or away(a, tasks, now) or per.get(t.get("agentId"), 0) >= PER_AGENT:
            continue   # it waits; not skipped
        if len(jobs) >= max_jobs:
            continue
        per[t["agentId"]] = per.get(t["agentId"], 0) + 1
        custom = (a or {}).get("custom") or {}
        jobs.append({"task_id": t["id"], "version": t["_version"], "agent_id": t["agentId"], "agent": t.get("agent"),
                     "listing": (a or {}).get("listing"), "dept": (a or {}).get("department"), "boss": (a or {}).get("boss"),
                     "support": (a or {}).get("support"), "persona": clip(custom.get("persona") or custom.get("role") or "", 400),
                     "instructions": clip(custom.get("instructions") or "", 1200), "source": src, "prompt": prompt})

    add = []
    if not standby and len(jobs) < max_jobs:   # a thin queue: the Closer finishes the product nearest to sale
        closer = next((a for a in agents.values() if a.get("support") == "closer"), None)
        last = int(((st.get("closer") or {}).get("data") or {}).get("last") or 0)
        busy = closer and any(t.get("agentId") == closer["_id"] and t.get("status") in ("queued", "running") for t in tasks)
        if closer and not busy and not away(closer, tasks, now) and now - last >= 6 * 3_600_000:
            add.append({"agent_id": closer["_id"], "agent": closer.get("name"), "source": "closer",
                        "prompt": "CLOUD SHIFT: run your standing order (closer order) on the product nearest to sale. "
                                  "Read the Outbox and existing sale kits first; never redo a kit whose files haven't changed."})
    return {"go": bool(jobs or add), "why": "" if (jobs or add) else "Nothing the cloud can do right now: the queue is empty or every job waits for an agent.",
            "jobs": jobs, "skip": skip, "add": add, "now": now}


# ---------- writes ----------
class Writes:
    """Collects documents as files and the db_write_files list that sends them."""

    def __init__(self, out: pathlib.Path):
        self.out = out
        out.mkdir(parents=True, exist_ok=True)
        self.files: list[dict] = []

    def put(self, op: str, path: str, data: dict, version: int | None = None) -> None:
        fp = self.out / (re.sub(r"[^A-Za-z0-9_.-]+", "_", path) + ".json")
        fp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        entry = {"op": op, "path": path, "file_path": str(fp.resolve())}
        if version is not None:
            entry["ifVersion"] = int(version)
        self.files.append(entry)

    def dump(self) -> str:
        if len(self.files) > 50:
            sys.exit("more than 50 writes in one job; split the outcome")
        return json.dumps(self.files, indent=1)


def new_id(prefix: str, now: int, i: int) -> str:
    return f"{prefix}{base36(now)}{base36(i)}"


def claim(db: pathlib.Path, plan_doc: dict, out: pathlib.Path) -> str:
    now = int(plan_doc.get("now") or now_ms())
    w = Writes(out)
    st = settings_of(db)
    w.put("merge", "settings/cloudshift", {"runningUntil": now + RUN_LEASE_MS, "startedAt": now, "updatedAt": now}, ver(st, "cloudshift"))
    for j in plan_doc.get("jobs", []):
        w.put("update", "tasks/" + j["task_id"], {"status": "running", "startedAt": now, "by": "cloud", "cloudUntil": now + RUN_LEASE_MS}, j["version"])
    for i, s in enumerate(plan_doc.get("skip", [])):
        w.put("update", "tasks/" + s["task_id"], {"status": "skipped", "result": f"[Skipped: {s['why']}.]", "finishedAt": now, "skippedBy": "the cloud shift"}, s["version"])
    for i, a in enumerate(plan_doc.get("add", [])):
        tid = new_id("cs", now, i)
        w.put("set", "tasks/" + tid, {"agentId": a["agent_id"], "agent": a["agent"], "prompt": a["prompt"][:20000], "source": a["source"], "depth": 0,
                                      "status": "running", "result": "", "createdAt": now, "startedAt": now, "by": "cloud", "cloudUntil": now + RUN_LEASE_MS})
        a["task_id"] = tid
        if a["source"] == "closer":
            w.put("merge", "settings/closer", {"last": now}, ver(st, "closer"))
    return w.dump()


def outcome_paths(o: dict) -> list[str]:
    paths = ["tasks/" + o["task"]["id"]]
    paths += ["fileindex/" + idx_id(f["name"]) for f in o.get("files", [])]
    return paths


def build(o: dict, out: pathlib.Path) -> str:
    """One job's results as documents the page reads: file versions + index entries, the task's end, a report,
    a board post, approval requests and hand-offs."""
    now = int(o.get("now") or now_ms())
    t, agent, agent_id = o["task"], o["task"]["agent"], o["task"]["agent_id"]
    have = o.get("versions") or {}
    w = Writes(out)
    made = []
    for i, f in enumerate(o.get("files", [])):
        name = str(f["name"]).strip()
        content = pathlib.Path(f["path"]).read_text(encoding="utf-8") if f.get("path") else str(f.get("content") or "")
        if not name or not content.strip():
            sys.exit(f"file {name!r} is empty")
        at = now + i
        fid = new_id("cf", now, i)
        w.put("set", "files/" + fid, {"name": name, "content": content[:200000], "agent": agent, "createdAt": at, "by": "cloud"})
        key = "fileindex/" + idx_id(name)
        cur = (have.get(key) or {})
        cur_data = cur.get("data") or {}
        entry = {"name": name, "fileId": fid, "agent": agent, "createdAt": at, "size": len(content), "format": "",
                 "versions": int(cur_data.get("versions") or 0) + 1}
        if cur_data.get("delivered"):
            entry.update({k: cur_data.get(k) for k in ("delivered", "deliveredAt", "deliveredBy", "deliveryNote")})
        if f.get("deliver"):   # a sale kit or a finished deliverable goes in the owner's Outbox
            entry.update({"delivered": True, "deliveredAt": at, "deliveredBy": agent, "deliveryNote": clip(f["deliver"], 240)})
        w.put("set", key, entry, cur.get("version"))
        made.append(name)
    status = o.get("status") or "done"
    result = str(o.get("result") or "").strip() or ("Saved: " + ", ".join(made) if made else "Done.")
    tv = (have.get("tasks/" + t["id"]) or {}).get("version") or t.get("version")
    w.put("update", "tasks/" + t["id"], {"status": status, "result": (result + "\n\n[Done on the cloud shift.]")[:50000], "finishedAt": now + 50,
                                         "by": "cloud", "cloudUntil": {"__delete__": True}}, tv)
    r = o.get("report") or {}
    w.put("set", "reports/" + new_id("cr", now, 0), {
        "agentId": agent_id, "agent": agent, "taskId": t["id"], "job": clip(t.get("prompt"), 200),
        "summary": str(r.get("summary") or result)[:1500], "done": [str(x) for x in r.get("done", []) or made][:20],
        "issues": [str(x) for x in r.get("issues", [])][:20], "concerns": [str(x) for x in r.get("concerns", [])][:20],
        "questions": [{"q": str(q), "answer": "", "routedTo": "owner", "at": now} for q in r.get("questions", [])][:5],
        "status": "new", "auto": False, "outcome": status, "next": str(r.get("next_step") or "")[:400],
        "blocked": bool(r.get("blocked_on_owner")), "createdAt": now + 60, "cloud": True})
    board = str(o.get("board") or f"Task {status} on the cloud shift.\n{clip(result, 2800)}")
    w.put("set", "board/" + new_id("cb", now, 0), {"author": agent, "body": board[:8000], "channel": "results", "createdAt": now + 70})
    for i, a in enumerate(o.get("approvals", [])):
        kind = a.get("kind") if a.get("kind") in ("account", "spend", "publish", "contact", "legal", "other") else "other"
        w.put("set", "approvals/" + new_id("ca", now, i), {"agentId": agent_id, "agent": agent, "kind": kind, "summary": str(a.get("summary", ""))[:300],
                                                           "details": str(a.get("details", ""))[:4000], "status": "pending", "note": "", "createdAt": now + 80 + i})
    for i, h in enumerate(o.get("handoffs", [])):
        w.put("set", "tasks/" + new_id("ch", now, i), {"agentId": h["agent_id"], "agent": h["agent"], "prompt": f"Brief from {agent}: {h['prompt']}"[:20000],
                                                       "source": h.get("source") or f"agent:{agent}", "depth": int(t.get("depth") or 0) + 1,
                                                       "status": "queued", "result": "", "createdAt": now + 90 + i})
    return w.dump()


def finish(db: pathlib.Path, runlog: dict, out: pathlib.Path) -> str:
    """The shift's summary for the Today screen (settings/cloudshift) and a bell alert, and the floor released."""
    now = int(runlog.get("now") or now_ms())
    st = settings_of(db)
    cur = ((st.get("cloudshift") or {}).get("data") or {})
    jobs = runlog.get("jobs", [])
    entry = {"at": now, "jobs": [{"agent": j.get("agent"), "what": clip(j.get("what"), 160), "status": j.get("status", "done"),
                                  "files": list(j.get("files", []))[:8]} for j in jobs][:12],
             "needsYou": [clip(x, 200) for x in runlog.get("needs_you", [])][:8], "note": clip(runlog.get("note"), 300)}
    runs = ([entry] + list(cur.get("runs") or []))[:14]
    w = Writes(out)
    w.put("merge", "settings/cloudshift", {"runningUntil": 0, "lastRun": now, "runs": runs, "updatedAt": now,
                                           "total": int(cur.get("total") or 0) + len(jobs)}, ver(st, "cloudshift"))
    if jobs:
        made = sum(len(j.get("files", [])) for j in jobs)
        w.put("set", "alerts/" + new_id("cx", now, 0), {"level": "info", "title": f"Cloud shift: {len(jobs)} job{'s' if len(jobs) != 1 else ''} done",
                                                        "body": clip(f"{made} file{'s' if made != 1 else ''} saved while the page was closed. "
                                                                     + "; ".join(f"{j.get('agent')}: {clip(j.get('what'), 60)}" for j in jobs[:4]), 600),
                                                        "key": f"cloudshift-{now}", "read": False, "dismissed": False, "createdAt": now})
    return w.dump()


# ---------- the Closer's gate, run in node from the page's own module ----------
def gate(kit: dict, have: dict) -> list[str]:
    node = shutil.which("node")
    if not node:
        sys.exit("node is needed for the gate")
    js = ("globalThis.window = globalThis; globalThis.document = { readyState: 'loading', addEventListener() {} };"
          "globalThis.setTimeout = () => 0; globalThis.setInterval = () => 0;\n(function () {\n"
          + (ROOT / "live" / "src" / "92-closer.js").read_text(encoding="utf-8")
          + f"\n}})();\nprocess.stdout.write(JSON.stringify(CX.closer.gate({json.dumps(kit)}, {json.dumps(have)})));")
    r = subprocess.run([node, "-e", js], capture_output=True, text=True, timeout=30)
    if r.returncode:
        sys.exit(r.stderr[-1500:])
    return json.loads(r.stdout)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("plan"); p.add_argument("--db", required=True); p.add_argument("--max", type=int, default=DEFAULT_MAX); p.add_argument("--now", type=int)
    c = sub.add_parser("claim"); c.add_argument("--db", required=True); c.add_argument("--plan", required=True); c.add_argument("--out", required=True)
    pa = sub.add_parser("paths"); pa.add_argument("outcome")
    b = sub.add_parser("build"); b.add_argument("outcome"); b.add_argument("--out", required=True)
    g = sub.add_parser("gate"); g.add_argument("kit"); g.add_argument("--files", required=True, help="a folder holding the kit's files by name")
    f = sub.add_parser("finish"); f.add_argument("--db", required=True); f.add_argument("--runlog", required=True); f.add_argument("--out", required=True)
    i = sub.add_parser("idx"); i.add_argument("name")
    a = ap.parse_args()
    if a.cmd == "plan":
        print(json.dumps(plan(pathlib.Path(a.db), a.max, a.now), indent=1, ensure_ascii=False))
    elif a.cmd == "claim":
        doc = json.loads(pathlib.Path(a.plan).read_text(encoding="utf-8"))
        print(claim(pathlib.Path(a.db), doc, pathlib.Path(a.out)))
        pathlib.Path(a.plan).write_text(json.dumps(doc, indent=1, ensure_ascii=False), encoding="utf-8")   # added jobs now carry their task ids
    elif a.cmd == "paths":
        print(json.dumps(outcome_paths(json.loads(pathlib.Path(a.outcome).read_text(encoding="utf-8")))))
    elif a.cmd == "build":
        print(build(json.loads(pathlib.Path(a.outcome).read_text(encoding="utf-8")), pathlib.Path(a.out)))
    elif a.cmd == "gate":
        kit = json.loads(pathlib.Path(a.kit).read_text(encoding="utf-8"))
        folder = pathlib.Path(a.files)
        have = {n: (folder / n).read_text(encoding="utf-8", errors="replace") for n in kit.get("files", []) if (folder / n).is_file()}
        print(json.dumps(gate(kit, have), indent=1))
    elif a.cmd == "finish":
        print(finish(pathlib.Path(a.db), json.loads(pathlib.Path(a.runlog).read_text(encoding="utf-8")), pathlib.Path(a.out)))
    elif a.cmd == "idx":
        print(idx_id(a.name))


if __name__ == "__main__":
    main()
