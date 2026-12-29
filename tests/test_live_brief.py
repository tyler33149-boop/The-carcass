"""Briefs and done-checks (live/src/95-brief.js)."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "src" / "95-brief.js"
PAGE = (ROOT / "live" / "carcass-live.html").read_text(encoding="utf-8")
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

GLOBALS = """
const writes = [], calls = []; let reply = [];
globalThis.db = { doc: p => ({ update: async d => { writes.push([p, d]); } }) };
globalThis.S = { canWrite: true, running: {}, tasks: [], agents: [{ id: 'atlas', name: 'Atlas', tier: 'apex' }, { id: 'nova', name: 'Nova', listing: 'w' }] };
globalThis.RUN = { paused: false, active: null }; globalThis.LISTINGS = { w: { tagline: 'writes' } }; globalThis.DEPTS = {};
globalThis.unavailable = a => a.off || ''; globalThis.deptOf = () => 'x'; globalThis.isLead = () => false;
globalThis.flow = n => calls.push('flow' + n); globalThis.runTask = async id => { calls.push('run ' + id); return 'done'; };
globalThis.addTask = async (a, p, s) => { calls.push(['add', a.name, s, p]); return 't' + calls.length; };
globalThis.findFile = async n => ({ name: n, content: 'body of ' + n });
globalThis.sample = async p => { calls.push(['ask', p]); const r = reply.shift(); if (r instanceof Error) throw r; return { text: r }; };
"""


def run(body: str):
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\nconsole.warn = () => {};\n" + GLOBALS
          + "(function () {\n" + SRC.read_text() + "\n})();\nconst B = window.CX.brief;\n(async () => { const out = await (async () => {"
          + body + "})(); process.stdout.write(JSON.stringify(out ?? null)); process.exit(0); })();")
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


GOOD = """JSON.stringify({ goal: 'A gutter guide', steps: ['Write it'], done: ['gutters.md is saved', 'It fits one page'], agent: 'nova', question: null })"""


def test_parse_reads_json_inside_prose_and_refuses_the_unusable():
    out = run(f"return [B.parse('Sure:\\n```json\\n' + {GOOD} + '\\n```', ['Atlas', 'Nova']), B.parse('no json', []), B.parse('{{\"goal\": \"x\"}}', []), B.parse('{{oops}}', []), B.parse('[1]', [])]")
    assert out[0]["agent"] == "Nova" and out[0]["question"] is None and len(out[0]["done"]) == 2
    assert out[1:] == [None, None, None, None]


def test_a_request_goes_to_the_right_agent_with_the_owners_own_words_first():
    out = run(f"reply = [{GOOD}]; await B.submit('Write a gutter guide'); return {{ calls, writes, state: B.state }};")
    add = next(c for c in out["calls"] if c[0] == "add")
    assert add[1] == "Nova" and add[2] == "owner" and add[3].startswith("Write a gutter guide") and "DONE WHEN" in add[3]
    assert out["writes"][0][1]["brief"]["done"] == ["gutters.md is saved", "It fits one page"]
    assert any(str(c).startswith("run ") for c in out["calls"]) and out["state"]["sent"]["agent"] == "Nova"


def test_a_bad_reply_or_no_connection_still_sends_the_request_as_typed():
    for bad in ("'I cannot'", "new Error('offline')"):
        add = next(c for c in run(f"reply = [{bad}]; await B.submit('Do the thing'); return calls;") if c[0] == "add")
        assert add[1] == "Atlas" and add[3] == "Do the thing"


def test_it_asks_once_at_most():
    q = "JSON.stringify({ goal: 'A post', done: ['saved'], agent: 'Nova', question: { text: 'Which shop?', choices: ['A', 'B'] } })"
    out = run(f"reply = [{q}, {q}]; await B.submit('Post it'); const first = B.state.phase, n = calls.filter(c => c[0] === 'add').length; await B.submit('Post it', {{ q: 'Which shop?', a: 'A' }}); return {{ first, n, calls }};")
    assert out["first"] == "ask" and out["n"] == 0
    adds = [c for c in out["calls"] if c[0] == "add"]
    assert len(adds) == 1 and "They answered: A" in adds[0][3]


def test_viewers_empty_text_and_an_empty_crew_queue_nothing():
    out = run("await B.submit('  '); S.canWrite = false; await B.submit('x'); S.canWrite = true; S.agents = []; await B.submit('x'); return { calls, e: B.state.error };")
    assert out["calls"] == [] and "Crew" in out["e"]


def test_the_first_request_hires_the_crew_but_never_before_the_page_has_loaded():
    body = "const crew = S.agents; S.agents = []; S.loaded = %s; globalThis.installCrew = async () => { calls.push(['hire']); S.agents = crew; }; reply = [" + GOOD + "]; await B.submit('Write a gutter guide'); return calls.map(c => c[0]);"
    out = run(body % "true")
    assert out[0] == "hire" and "add" in out
    assert run(body % "false") == []


JOB = "const t = { id: 'j', agentId: 'nova', source: 'owner', prompt: 'P', ask: 'A', brief: { goal: 'g', done: ['one', 'two'] } }, a = S.agents[1];"


def test_the_check_passes_fixes_once_then_tells_the_owner():
    ok = run(JOB + "reply = ['{\"checks\":[{\"met\":true},{\"met\":true}]}']; return [await B.after(a, t, 'r', ['f.md'], 0), writes, calls];")
    assert ok[0] == "ok" and ok[1][0][1]["check"]["state"] == "ok" and "body of f.md" in ok[2][0][1]
    bad = "'{\"checks\":[{\"met\":true},{\"met\":false,\"why\":\"no price\"}]}'"
    fix = run(JOB + f"reply = [{bad}]; return [await B.after(a, t, 'r', [], 0), writes, calls];")
    add = next(c for c in fix[2] if c[0] == "add")
    assert fix[0] == "fixing" and add[2] == "owner:fix" and "two (no price)" in add[3] and "- one" not in add[3].split("THE JOB")[0]
    assert fix[1][-1][1]["fixOf"] == "j"
    short = run(JOB + f"t.fixN = 1; t.fixOf = 'orig'; reply = [{bad}]; return [await B.after(a, t, 'r', [], 0), writes, calls.filter(c => c[0] === 'add').length];")
    assert short[0] == "short" and short[2] == 0 and [w[0] for w in short[1]] == ["tasks/j", "tasks/orig"]


def test_an_unusable_check_is_reported_as_unchecked_never_as_passed():
    for bad in ("'looks good!'", "'{\"checks\":[{\"met\":true}]}'", "'{\"checks\":[{\"met\":\"yes\"},{\"met\":true}]}'", "new Error('x')"):
        assert run(JOB + f"reply = [{bad}]; return B.after(a, t, 'r', [], 0);") == "unchecked"


def test_work_handed_to_the_team_is_checked_when_the_team_finishes():
    out = run(JOB + """S.tasks = [t, { id: 'c', source: 'agent:Nova', createdAt: 50 }]; const first = await B.after(a, t, 'r', [], 10);
      t.check = { state: 'team' }; t.createdAt = Date.now(); reply = ['{"checks":[{"met":true},{"met":true}]}'];
      const second = await B.after(a, { id: 'z', source: 'team:Nova', agentId: 'nova' }, 'r', [], Date.now()); return [first, second, writes.map(w => w[0])];""")
    assert out == ["team", "ok", ["tasks/j", "tasks/j"]]


def test_a_tester_starts_only_after_the_brief_is_met():
    body = JOB + "window.CX.myc = { testCode: (a, j, f) => { calls.push(['test', f]); } }; reply = ['{\"checks\":[{\"met\":true},{\"met\":%s}]}']; await B.after(a, t, 'r', ['page.html'], 0); return calls.filter(c => c[0] === 'test');"
    assert run(body % "true") == [["test", ["page.html"]]]
    assert run(body % "false") == []


def test_jobs_without_a_brief_cost_no_extra_call():
    assert run("return [await B.after(S.agents[1], { id: 'x', source: 'recipe' }, 'r', [], 0), calls.length];") == [None, 0]


def test_the_page_uses_it():
    assert "brief?.after" in PAGE
