"""A big request made by many agents at once (live/src/97-crew.js, and the lines that run them in live/carcass-live.html)."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "src"
PAGE = (ROOT / "live" / "carcass-live.html").read_text()
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def node(js: str):
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True, timeout=50).stdout)


def run(body: str, *more: str):
    mods = "".join("(function () {\n" + (SRC / f).read_text() + "\n})();\n" for f in ("97-gamecraft.js", "97-crew.js", *more))
    return node("globalThis.window = {}; console.warn = () => {};\n" + mods + "const CX = window.CX, C = CX.crew;\n(async () => { const out = await (async () => {" + body
                + "})(); process.stdout.write(JSON.stringify(out ?? null)); process.exit(0); })();")


PLAN = """const P = (o = {}) => JSON.stringify({ fit: 'one window name each', final: 'game.html', parts: [
  { agent: 'nova', title: 'Levels', do: 'levels', file: 'Levels.js' }, { agent: 'Forge', title: 'Core', do: 'core', file: 'game-core.html' }, { agent: 'Echo', title: 'Sound', do: 'sound', file: 'sound.js' }], ...o }), N = ['Nova', 'Forge', 'Echo', 'Atlas'];\n"""


def test_a_plan_puts_the_core_first_and_gives_every_part_its_own_agent_and_file():
    p = run(PLAN + "return C.parse('Here:\\n' + P(), N);")
    assert [x["file"] for x in p["parts"]] == ["game-core.html", "levels.js", "sound.js"] and p["parts"][1]["agent"] == "Nova"


def test_a_plan_that_cannot_work_is_refused_with_the_reason():
    out = run(PLAN + """const two = JSON.parse(P()).parts;
      return [C.parse('no', N), C.parse(P({ parts: two.slice(0, 2) }), N), C.parse(P({ parts: two.map(x => ({ ...x, agent: 'Nova' })) }), N), C.parse(P({ parts: two.map(x => ({ ...x, file: 'a.js' })) }), N),
        C.parse(P({ final: 'sound.js' }), N), C.parse(P({ fit: '' }), N), C.parse(P({ parts: two.filter(x => x.file !== 'game-core.html').concat({ agent: 'Atlas', title: 'Shop', file: 'shop.js' }) }), N), C.parse(P({ parts: two.map(x => ({ ...x, agent: 'Nobody' })) }), N)].map(r => r.bad);""")
    assert all(out) and "at the same time" not in out[0] and "2 parts" in out[1] and "two parts" in out[2]


def test_every_agent_reads_the_owners_own_words_and_the_shared_plan():
    out = run(PLAN + """const p = C.parse(P(), N), b = { goal: 'A ball game', done: ['It has a Play button'] }, w = 'A ball game my KIDS can play';
      return [C.partText(w, b, p, p.parts[0]), C.partText(w, b, p, p.parts[1]), C.joinText(w, b, p), C.planAsk(w, b, [{ name: 'Nova', what: 'levels' }], null, 'It was too small')];""")
    assert all("A ball game my KIDS can play" in t for t in out) and all("one window name each" in t for t in out[:3])
    assert "You have the core" in out[0] and "only sets its name on window" in out[1]
    assert "join_parts" in out[2] and "It has a Play button" in out[2] and "It was too small" in out[3]


def test_the_joining_job_waits_for_every_part_and_a_moment_more():
    out = run("""const t = (id, kind, status, more) => ({ id, status, crew: { id: 'c', kind }, ...more }), j = t('j', 'join', 'queued'), at = 1e6;
      return [C.waiting(j, [j, t('a', 'part', 'done', { finishedAt: 1 }), t('b', 'part', 'running')], at), C.waiting(j, [j, t('a', 'part', 'done', { finishedAt: at - 1000 })], at),
        C.waiting(j, [j, t('a', 'part', 'done', { finishedAt: 1 }), t('b', 'part', 'error', { finishedAt: 1 })], at), C.waiting({ ...j, fixN: 1 }, [t('b', 'part', 'running')], at), C.waiting(t('b', 'part', 'queued'), [j], at),
        C.waiting(j, [j, { id: 'x', status: 'running', crew: { id: 'other', kind: 'part' } }], at)];""")
    assert out == [True, True, False, False, False, False]


def test_a_failed_part_goes_to_somebody_else_once_and_stuck_work_moves():
    out = run("""const free = [{ id: 'a' }, { id: 'b' }], p = { agentId: 'a', crew: { kind: 'part' } };
      return [C.second(p, 'error', free).id, C.second({ ...p, crew: { kind: 'part', again: 1 } }, 'error', free), C.second(p, 'done', free), C.second({ ...p, crew: { kind: 'join' } }, 'error', free),
        C.moves([{ id: 1, agentId: 'x', status: 'queued', crew: {} }, { id: 2, agentId: 'a', status: 'queued', crew: {} }, { id: 3, agentId: 'x', status: 'queued' }], id => id !== 'x', free).map(m => [m.task.id, m.to.id])];""")
    assert out == ["b", None, None, None, [[1, "a"]]]


def test_parts_are_put_inside_the_page_by_code():
    out = run("""const html = '<link rel="stylesheet" href="./a.css"><script defer src="a.js"></' + 'script><script src="gone.js"></' + 'script><script src="https://x.y/z.js"></' + 'script>';
      const r = await C.join(html, async n => { if (n === 'gone.js') throw 1; return n === 'a.js' ? 'let s = "</scr' + 'ipt>$&"' : 'b{}'; }); return [C.partsOf(html), r.lost, r.html];""")
    assert out[0] == ["a.css", "a.js", "gone.js"] and out[1] == ["gone.js"]
    assert "<style>\nb{}" in out[2] and "<\\/script>$&" in out[2] and "gone.js" not in out[2] and "https://x.y/z.js" in out[2] and "defer" not in out[2]


def test_a_part_nobody_made_keeps_the_result_from_being_called_ready():
    out = run("""const t = (file, status, createdAt) => ({ id: file + createdAt, agent: 'Echo', status, createdAt, crew: { id: 'c', kind: 'part', title: file, file } }), j = { id: 'j', crew: { id: 'c', kind: 'join' } };
      const all = [t('a.js', 'error', 1), t('a.js', 'done', 2), t('b.js', 'error', 1), t('b.js', 'error', 2), t('c.js', 'error', 1)]; return C.unmade(j, all, ['c.js']);""")
    assert len(out) == 1 and "b.js" in out[0]


def test_the_card_never_says_ready_before_the_check_passed():
    out = run("""const part = { id: 'p', agent: 'Nova', agentId: 'n', status: 'done', createdAt: 1, finishedAt: 5, crew: { id: 'c', of: 1, kind: 'part', n: 1, title: 'A', file: 'a.js' } };
      const end = (status, check) => C.headline(C.board([part, { id: 'j', agent: 'Forge', agentId: 'f', status, check, createdAt: 2, finishedAt: 6, crew: { id: 'c', of: 1, kind: 'join', title: 'Join', file: 'g.html' } }], {}, 10));
      return [end('done', null), end('done', { state: 'fixing' }), end('done', { state: 'short', missing: ['x'] }), end('done', { state: 'unchecked' }), end('error'), end('done', { state: 'ok' }), C.board([], {}, 10)];""")
    assert out[5] == "It's ready" and "It's ready" not in out[:5] and out[6] is None


def flow_run(setup: str, steps: int = 900):
    flow = PAGE[PAGE.index("function flow(budget = 12)"):]
    flow = flow[:flow.index("\n}\n") + 3]
    return node("""globalThis.window = { CX: { first: { next: (t, h) => t.find(x => h.ready(x)) || null, holding: () => false } } };
      const LANES = 12, RUN = { budget: 0, active: null, lanes: new Set(), taken: new Set(), lanesMax: LANES, paused: '' }, AUTO = {}, controllers = {}, peak = { now: 0, top: 0 }, ran = [];
      const S = { tasks: [], running: {}, agents: [] }; let factoryRunning, clock = 0, cap = 12; const waits = [], events = [];
      const sleep = ms => new Promise(r => waits.push([clock + ms, r])), now = () => clock, render = () => {}, laneCap = () => cap, prioOf = () => 0, held = () => false, clip = s => s;
      const ready = t => t.status === 'queued' && !S.running[t.agentId] && (t.notBefore || 0) <= clock, crewOn = () => S.tasks.some(t => t.crew && ['queued', 'running'].includes(t.status)), paidFor = () => RUN.budget > 0, canRun = () => !RUN.paused && (paidFor() || crewOn());
      const spend = t => t.crew ? 'c' : (RUN.budget--, 'b'), refund = w => { if (w === 'b') RUN.budget++; }, nudgeAtlas = async () => false, staleReason = () => null, commandHold = () => null, mixNow = () => 0, mixIsCmdId = 0, repeatCheck = () => null, maybeAskForRuns = async () => {};
      const db = { doc: p => ({ update: async o => { Object.assign(S.tasks.find(t => 'tasks/' + t.id === p), o); } }) };
      const job = (id, more) => S.tasks.push({ id, status: 'queued', agentId: 'w' + id, ...more });
      let work = async t => { await sleep(5000); t.status = 'done'; };
      const runTask = async id => { const t = S.tasks.find(x => x.id === id); t.status = 'running'; S.running[t.agentId] = true; peak.now++; peak.top = Math.max(peak.top, peak.now); try { return await work(t); } finally { peak.now--; delete S.running[t.agentId]; ran.push(id); } };
      """ + flow + setup + """
      setImmediate(async function go() { for (let i = 0; i < """ + str(steps) + """ && waits.length; i++) { waits.sort((a, b) => a[0] - b[0]); const [at, r] = waits.shift(); clock = Math.max(clock, at); while (events.length && events[0][0] <= clock) events.shift()[1](); r(); await new Promise(setImmediate); }
        process.stdout.write(JSON.stringify({ top: peak.top, ran, left: S.tasks.filter(t => t.status !== 'done').map(t => [t.id, t.status]), lanes: RUN.lanes.size, active: !!RUN.active, clock })); process.exit(0); });""")


def test_nine_parts_run_side_by_side_on_no_allowance():
    r = flow_run("for (let i = 0; i < 9; i++) job('p' + i, { crew: { id: 'c' } }); flow(0);")
    assert r["top"] == 9 and r["left"] == [] and r["lanes"] == 0 and not r["active"]


def test_lines_that_stopped_start_again_with_the_next_job():
    r = flow_run("job('a'); flow(1); events.push([3000, () => { for (let i = 0; i < 6; i++) job('b' + i); flow(6); }]);")
    assert r["top"] >= 6 and r["left"] == []   # it used to be one at a time for the rest of the day


def test_one_job_that_breaks_never_takes_its_line_down():
    r = flow_run("let n = 0; work = async t => { await sleep(1000); if (t.id === 'bad') { n++; throw new Error('boom'); } t.status = 'done'; }; job('bad', { crew: { id: 'c' } }); for (let i = 0; i < 4; i++) job('p' + i, { crew: { id: 'c' } }); flow(0);")
    assert r["ran"].count("bad") == 3 and r["left"] == [["bad", "error"]] and r["lanes"] == 0


def test_too_many_at_once_is_a_short_wait_not_a_stop():
    assert 'status === "busy"' in PAGE and 'e.reason !== "usage_limit"' in PAGE
    busy = PAGE[PAGE.index('if (status === "busy")'):][:900]
    assert "RUN.lanesMax = Math.max(2" in busy and "notBefore" in busy and "pauseRunner" not in busy


def test_a_closed_page_lets_go_of_its_jobs_at_once_and_a_sleeping_one_is_waited_for():
    out = run("""const K = CX.steady, t = { id: 'a', status: 'running', startedAt: 1e6, beatAt: 1e6 + 20e3 }, at = 1e6 + 30e3;
      return [K.orphan(t, at + 1, [{ at, ids: ['a'], hard: true }]), K.orphan(t, at + 1, [{ at, ids: ['b'], hard: true }]), K.orphan(t, at + 1000, [{ at, ids: ['a'], hard: false }]), K.orphan(t, at + 80e3, [{ at, ids: ['a'], hard: false }]),
        K.orphan({ ...t, beatAt: at + 30e3 }, at + 80e3, [{ at, ids: ['a'], hard: false }]), K.orphan(t, at + 1)];""", "94-steady.js")
    assert out == [True, False, False, True, False, False]


def test_the_crew_can_never_approve_or_spend():
    src = (SRC / "97-crew.js").read_text()
    for never in ('"approvals/', 'collection("approvals")', "autoApprove", "collection(\"sales\")"):
        assert never not in src
    assert "request_human_approval" in src


def test_the_page_has_the_crew_and_room_for_twelve():
    assert "/* 97-crew.js */" in PAGE and "/* 97-gamecraft.js */" in PAGE and "/* 87-ask.js */" in PAGE and "const LANES = 12" in PAGE
    assert "window.CX?.crew?.tools?.(agent, t, made, logStep)" in PAGE


def test_game_know_how_reaches_game_jobs_only():
    out = run("""const b = { goal: 'x' }; return [CX.gamecraft.forPart('sound', 'Make me a jumping game', b).length, CX.gamecraft.forPart('', 'Price sheet for gutters', b), CX.gamecraft.forJoin('Make me a jumping game', b).includes('PLAY')];""")
    assert out[0] > 500 and out[1] == "" and out[2]
