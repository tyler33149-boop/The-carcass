"""Listening to the owner, briefs and done-checks (live/src/95-brief.js)."""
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
globalThis.setOps = async p => { calls.push(['ops', p]); };
globalThis.addTask = async (a, p, s, d, from, more) => { calls.push(['add', a.name, s, p, more || null]); return 't' + calls.length; };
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


def reply(**over):
    base = {"heard": "You want a game.", "size": "small", "question": None, "goal": "A game", "steps": ["Build it"], "done": ["game.html is saved"], "assumed": [], "agent": "Nova", "mission": "", "drop": []}
    return json.dumps(json.dumps({**base, **over}))


ASK1 = reply(size="big", question={"text": "Who is it for?", "choices": ["Kids", "Everyone"]})
ASK2 = reply(size="big", question={"text": "How does it earn money?", "choices": []})
BIG = reply(size="big", heard="You want a coin game with thousands of levels.", mission="Make a coin game people play every day.", drop=[1, 9])


def test_it_keeps_listening_until_it_understands_then_plays_it_back_and_waits():
    out = run(f"""reply = [{ASK1}, {ASK2}, {BIG}]; await B.submit('A coin game'); const one = B.state;
      await B.submit('A coin game', {{ q: 'Who is it for?', a: 'Kids' }}); const two = B.state;
      await B.submit('A coin game', {{ q: 'How does it earn money?', a: 'Ads' }}); return {{ one, two, three: B.state, calls }};""")
    assert out["one"]["phase"] == "ask" and out["one"]["question"]["choices"] == ["Kids", "Everyone"]
    assert out["two"]["question"]["text"] == "How does it earn money?" and out["two"]["talk"] == [{"q": "Who is it for?", "a": "Kids"}]
    asks = [c[1] for c in out["calls"] if c[0] == "ask"]
    assert "The owner answered: Kids" in asks[2] and "The owner answered: Ads" in asks[2]      # nothing they said is forgotten
    assert out["three"]["phase"] == "confirm" and not [c for c in out["calls"] if c[0] in ("add", "ops")]   # nothing starts before their yes


CONFIRM = f"S.tasks = [{{ id: 'old', agent: 'Atlas', status: 'queued', source: 'deptkit', prompt: 'gear pack' }}]; window.CX.first = {{}}; reply = [{BIG}]; await B.submit('A coin game');"


def test_yes_sets_the_mission_from_their_words_clears_what_it_replaced_and_starts():
    out = run(CONFIRM + "await B.confirm(); return { calls, writes, state: B.state };")
    assert ["ops", {"mission": "Make a coin game people play every day."}] in out["calls"]
    assert ["tasks/old", "stopped"] in [[w[0], w[1].get("status")] for w in out["writes"]]
    add = next(c for c in out["calls"] if c[0] == "add")
    assert add[3].startswith("A coin game") and "WHAT THE OWNER WANTS: You want a coin game" in add[3]
    kept = run(CONFIRM + "await B.confirm(false); return writes;")
    assert "tasks/old" not in [w[0] for w in kept]


def test_a_correction_is_heard_and_played_back_again():
    out = run(CONFIRM + f"""reply = [{reply(size="big", heard="You want it for adults.")}]; await B.submit('A coin game', {{ q: 'Is this right?', a: 'No, for adults', fix: true }}); return {{ s: B.state, calls }};""")
    assert out["s"]["phase"] == "confirm" and out["s"]["draft"]["heard"] == "You want it for adults."
    assert "No, for adults" in out["calls"][-1][1] and not [c for c in out["calls"] if c[0] == "add"]


def test_it_stops_asking_after_five_questions():
    out = run(f"""reply = Array(7).fill({ASK1}); await B.submit('A coin game');
      for (let i = 0; i < 5; i++) await B.submit('A coin game', {{ q: 'q' + i, a: 'a' + i }}); return {{ p: B.state.phase, last: calls.filter(c => c[0] === 'ask').at(-1)[1] }};""")
    assert out["p"] == "confirm" and "You have asked enough" in out["last"]


def test_answers_are_kept_when_the_ai_drops_out_mid_conversation():
    out = run(f"reply = [{ASK1}, new Error('offline')]; await B.submit('A coin game'); await B.submit('A coin game', {{ q: 'Who is it for?', a: 'Kids' }}); return calls;")
    add = next(c for c in out if c[0] == "add")
    assert add[1] == "Atlas" and "They answered: Kids" in add[3]


def test_a_starter_asks_what_they_have_in_mind_and_waits_for_the_crew():
    out = run(f"""let hired = false; B.open({{ text: 'Make a game', question: 'What game?', choices: ['Suggest some'], wait: sleepy() }});
      function sleepy() {{ return new Promise(r => setTimeout(() => {{ hired = true; r(); }}, 30)); }}
      const first = B.state, before = calls.length; reply = [{ASK2}]; await B.submit('Make a game', {{ q: 'What game?', a: 'Coins' }}); return {{ first, before, hired, s: B.state.phase }};""")
    assert out["first"]["phase"] == "ask" and out["first"]["question"]["text"] == "What game?" and out["before"] == 0
    assert out["hired"] and out["s"] == "ask"


def test_a_conversation_survives_a_reload():
    out = run(f"""const store = {{}}; globalThis.localStorage = {{ getItem: k => store[k] ?? null, setItem: (k, v) => {{ store[k] = v; }}, removeItem: k => {{ delete store[k]; }} }};
      reply = [{ASK1}]; await B.submit('A coin game'); B.state = {{ phase: 'idle', text: '', talk: [] }}; const back = B.restore(), s = B.state; B.reset(); return {{ back, s, left: Object.keys(store).length }};""")
    assert out["back"] and out["s"]["question"]["text"] == "Who is it for?" and out["s"]["text"] == "A coin game" and out["left"] == 0


HANDED = "window.CX.first = { mine: () => true }; const a = S.agents[1], t = { id: 'j', agentId: 'nova', source: 'agent:Atlas', depth: 1, prompt: 'Brief: save x.md with prices' };"


def test_work_handed_to_a_teammate_is_checked_and_sent_back_once():
    bad = """'{"done": false, "missing": ["no prices"]}'"""
    out = run(HANDED + f"reply = [{bad}, {bad}]; const one = await B.handed(a, t, 'r', ['x.md'], 0), two = await B.handed(a, {{ ...t, id: 'k', fixOf: 'j', fixN: 1 }}, 'r', [], 0); return {{ one, two, calls, writes }};")
    adds = [c for c in out["calls"] if c[0] == "add"]
    assert out["one"] == "fixing" and len(adds) == 1 and adds[0][2] == "agent:Atlas" and "no prices" in adds[0][3]   # same source, so the lead still gets it
    assert out["two"] == "short" and out["writes"][-1][1]["check"]["missing"] == ["no prices"]
    assert run(HANDED + """reply = ['{"done": true, "missing": []}']; return B.handed(a, t, 'r', [], 0);""") == "ok"


def test_the_apps_own_handoffs_cost_no_check():
    assert run(HANDED + "window.CX.first.mine = () => false; return [await B.handed(a, t, 'r', [], 0), calls.length];") == [None, 0]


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
    assert add[4]["fixOf"] == "j" and add[4]["fixN"] == 1   # saved with the job in one go, so no line can take it half written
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


def test_an_answer_that_could_mean_two_things_gets_one_question():
    out = run("""globalThis.S = { ops: {} }; const q = { q: 'Which game?', choices: ['Bounce Bank', 'Sky Farm'] };
      reply.push('{"clear":false,"question":"Two games at once, or one?","choices":["Both games","One game, two teams"]}', '{"clear":true}', new Error('down'));
      const a = await B.unclear(q, 'Split the team in two'), n = calls.length;
      return [a, await B.unclear(q, 'bounce bank'), await B.unclear({ ...q, more: {} }, 'x'), await B.unclear(q, 'You decide'), calls.length === n, await B.unclear(q, 'the farm one'), await B.unclear(q, 'whatever is best')];""")
    assert out[0] == {"q": "Two games at once, or one?", "choices": ["Both games", "One game, two teams"]}
    assert out[1:] == [None, None, None, True, None, None]


def test_order_is_a_leads_call_but_money_is_not():
    a = PAGE.index("const OWNER_ONLY = "); b = PAGE.index("\n", PAGE.index("const ownerOnly = "))
    js = PAGE[a:b] + """
      process.stdout.write(JSON.stringify(['Mission first or backlog first for Bounce Bank?', 'Do you want the levels or the shop first?', 'Would you prefer blue or green?', 'Should we publish first or test first?', 'Which bank account gets the money?', 'Which costs come first in the budget?'].map(ownerOnly)));"""
    assert json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout) == [False, False, True, True, True, True]
