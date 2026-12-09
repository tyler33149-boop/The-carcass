"""The Foreman (live/src/90-boss.js): a boss bot above Atlas that scores output, not activity, gives strikes
(warn, bench, fire), hires a replacement when a department would be left empty, closes duplicate jobs, caps work in
progress, and lets the owner undo any of it."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
BOSS = ROOT / "live" / "src" / "90-boss.js"
PAGE = ROOT / "live" / "carcass-live.html"
NODE = shutil.which("node")
NOW = 1_800_000_000_000
H = 3_600_000
needs_node = pytest.mark.skipif(NODE is None, reason="needs node")


def run(expr: str, prelude: str = ""):
    js = ("globalThis.window = globalThis; globalThis.document = { readyState: 'complete', addEventListener() {} };\n" + prelude
          + "\n(function () {\n" + BOSS.read_text() + "\n})();" + f"\nconst B = window.CX.boss, NOW = {NOW}, H = {H};\n"
          + "Promise.resolve((async () => {\n" + expr + "\n})()).then(v => { process.stdout.write(JSON.stringify(v)); process.exit(0); });")
    r = subprocess.run([NODE, "-e", js], capture_output=True, text=True, timeout=20)
    assert r.returncode == 0, r.stderr[-1500:]
    return json.loads(r.stdout)


# a done job by `who` that finished `h` hours before NOW; files: names saved during it
JOB = """const job = (id, who, h, prompt, files) => ({ t: { id, agentId: who.toLowerCase(), agent: who, status: 'done', prompt: prompt || ('job ' + id), source: 'agent:Atlas',
  startedAt: NOW - h * H - 60e3, finishedAt: NOW - h * H }, f: (files || []).map(n => ({ name: n, agent: who, createdAt: NOW - h * H - 1000 })) });
const pack = js => ({ tasks: js.map(j => j.t), files: js.flatMap(j => j.f) });"""


@needs_node
def test_only_shipped_work_counts_as_output():
    out = run(JOB + """
      const a = job('a', 'Muse', 1, 'write posts', ['posts.md']), b = job('b', 'Muse', 2), c = job('c', 'Vega', 1);
      const d = { ...pack([a, b, c]), approvals: [{ agentId: 'vega', kind: 'repeat', createdAt: NOW - H - 5000 }, { agentId: 'vega', kind: 'issue', createdAt: NOW - 2 * H }],
                  qa: [{ id: 'q1', status: 'passed', taskId: 'x' }] };
      const qaJob = { id: 'x', agentId: 'orion', agent: 'Orion', status: 'done', source: 'qa:Muse', qaId: 'q1', startedAt: NOW - 3 * H, finishedAt: NOW - 3 * H + 60e3 };
      return [B.outputsOf(a.t, d), B.outputsOf(b.t, d), B.outputsOf(c.t, d), B.outputsOf(qaJob, d)];""")
    assert out[0] == ["file posts.md"]
    assert out[1] == []                 # busy, but nothing saved
    assert out[2] == []                 # the page's own repeat hold isn't Vega's output
    assert out[3] == ["verdict"]        # a tester's verdict counts


@needs_node
def test_three_empty_runs_earn_a_warning_and_shipping_clears_it():
    out = run(JOB + """
      const agents = [{ id: 'muse', name: 'Muse', department: 'marketing' }, { id: 'vega', name: 'Vega', department: 'research', foreman: { strikes: 1, lastStrikeAt: NOW - 5 * H } },
                      { id: 'nova', name: 'Nova', department: 'marketing' }];
      const d = { now: NOW, agents, ...pack([job('1', 'Muse', 1), job('2', 'Muse', 2), job('3', 'Muse', 3), job('4', 'Vega', 1, 'a', ['a.md']), job('5', 'Vega', 2, 'b', ['b.md']), job('6', 'Nova', 1)]) };
      const rows = B.score(d); return { rows: rows.map(r => [r.name, r.ran, r.shipped, r.state]), acts: B.verdicts(rows, d) };""")
    assert out["rows"][0] == ["Vega", 2, 2, "warned"]       # ranked by what it shipped
    acts = {a["name"]: a for a in out["acts"]}
    assert acts["Muse"]["type"] == "warn" and acts["Muse"]["strikes"] == 1 and "3 jobs in a row" in acts["Muse"]["why"]
    assert acts["Vega"]["type"] == "clear"
    assert "Nova" not in acts                                # one empty run is no strike


@needs_node
def test_strike_two_benches_strike_three_fires_and_hires_when_the_department_is_empty():
    out = run(JOB + """
      const crew = n => Array.from({ length: n }, (_, i) => ({ id: 'w' + i, name: 'W' + i, department: 'research' }));
      const agents = [{ id: 'muse', name: 'Muse', department: 'marketing', listing: 'copywriter', boss: 'Lyra', foreman: { strikes: 2, lastStrikeAt: NOW - 9 * H, benchEnds: NOW - 5 * H, state: 'warned' } },
                      { id: 'vega', name: 'Vega', department: 'research', foreman: { strikes: 1, lastStrikeAt: NOW - 7 * H } }, ...crew(6)];
      const js = ['1', '2', '3'].map((k, i) => job('m' + k, 'Muse', i + 1)).concat(['1', '2', '3'].map((k, i) => job('v' + k, 'Vega', i + 1)));
      const d = { now: NOW, agents, ...pack(js), events: [] };
      return B.verdicts(B.score(d), d);""")
    acts = {a["name"]: a for a in out}
    assert acts["Vega"]["type"] == "bench" and acts["Vega"]["strikes"] == 2
    assert acts["Muse"]["type"] == "fire" and acts["Muse"]["strikes"] == 3
    assert acts["Muse"]["hire"] == {"dept": "marketing", "listing": "copywriter", "boss": "Lyra", "replaces": "Muse"}


@needs_node
def test_limits_atlas_is_only_warned_no_firing_twice_an_hour_and_never_empty_the_crew():
    out = run(JOB + """
      const empty = who => [1, 2, 3].map(h => job(who + h, who, h));
      const agents = [{ id: 'atlas', name: 'Atlas', tier: 'apex', foreman: { strikes: 2, lastStrikeAt: NOW - 7 * H } },
                      { id: 'muse', name: 'Muse', foreman: { strikes: 2, lastStrikeAt: NOW - 7 * H } }, { id: 'nova', name: 'Nova', foreman: { strikes: 2, lastStrikeAt: NOW - 7 * H } },
                      { id: 'a1', name: 'A1' }, { id: 'a2', name: 'A2' }, { id: 'a3', name: 'A3' }];
      const d = { now: NOW, agents, ...pack([...empty('Atlas'), ...empty('Muse'), ...empty('Nova')]), events: [{ type: 'fire', at: NOW - 10 * 60e3 }] };
      const first = B.verdicts(B.score(d), d);
      const d2 = { ...d, events: [], noFire: true }, d3 = { ...d2, agents: agents.slice(0, 5) };
      return [first.map(a => [a.name, a.type]), B.verdicts(B.score(d2), d2).map(a => [a.name, a.type]), B.verdicts(B.score(d3), d3).map(a => [a.name, a.type])];""")
    assert out[0] == [["Atlas", "warn"], ["Muse", "warn"], ["Nova", "warn"]]   # someone was fired 10 minutes ago: no second firing yet
    assert out[1] == [["Atlas", "warn"], ["Muse", "bench"], ["Nova", "bench"]]  # firing switched off: benched instead (2 of 6 may be out)
    assert out[2] == [["Atlas", "warn"], ["Muse", "bench"], ["Nova", "warn"]]   # with 5 agents only one may be out at a time


@needs_node
def test_a_loop_of_the_same_job_is_a_strike_at_once():
    out = run(JOB + """
      const agents = [{ id: 'forge', name: 'Forge', department: 'product' }];
      const js = [1, 2, 3].map(h => job('f' + h, 'Forge', h * 0.2, 'Brief from Atlas: Design the gear pack'));
      js[1].t.prompt = 'Design the gear   pack';
      const d = { now: NOW, agents, ...pack(js), events: [] }, rows = B.score(d);
      return [rows[0].looping, B.verdicts(rows, d)[0].why];""")
    assert out == [True, "ran the same job 3 times and shipped nothing"]


@needs_node
def test_duplicates_keep_one_copy_and_never_touch_the_owners_jobs():
    out = run("""const q = (id, who, prompt, at, extra) => ({ id, agentId: who, agent: who, prompt, status: 'queued', createdAt: at, source: 'agent:Atlas', ...(extra || {}) });
      const tasks = [q('a', 'muse', 'Write posts', 1), q('b', 'muse', 'Brief from Lyra: write   posts', 2), q('c', 'muse', 'Write posts', 3, { source: 'owner' }),
        q('d', 'forge', 'Make pack', 1), q('e', 'forge', 'Make pack', 2, { status: 'running' }), q('f', 'forge', 'Make pack', 3),
        q('g', 'vega', 'Research', 1), q('h', 'vega', 'Research', 2), q('i', 'nova', 'Unique', 1)];
      return [B.dupes(tasks).map(x => x.id + '>' + x.keep), B.dupes(tasks, new Set(['h'])).filter(x => x.id === 'g' || x.id === 'h').map(x => x.id)];""")
    assert out[0] == ["b>a", "d>e", "f>e", "h>g"]   # c is the owner's own; a running copy wins
    assert out[1] == ["g"]                          # a playbook-owned copy is the one kept


@needs_node
def test_the_door_stops_twins_and_full_desks():
    out = run("""const tasks = [{ id: 't1', agentId: 'muse', status: 'queued', prompt: 'Write posts', source: 'agent:Lyra' },
        ...Array.from({ length: 6 }, (_, i) => ({ id: 'w' + i, agentId: 'forge', status: 'queued', prompt: 'job ' + i, source: 'agent:Atlas' }))];
      return [B.twinOf(tasks, 'muse', 'Brief from Atlas: Write posts', 'agent:Atlas')?.id, B.twinOf(tasks, 'muse', 'Write posts', 'owner'),
              B.twinOf(tasks, 'muse', 'Finish your last job\\nJob: Write posts', 'agent:Muse'), B.twinOf(tasks, 'nova', 'Write posts', 'agent:Atlas'),
              B.wipFull(tasks, 'forge', 'agent:Atlas'), B.wipFull(tasks, 'forge', 'recipe'), B.wipFull(tasks, 'muse', 'agent:Atlas')];""")
    assert out == ["t1", None, None, None, True, False, False]


@needs_node
def test_prompt_note_order_and_who_is_away():
    out = run("""S = { foremanCfg: { on: true } };
      return [B.note({ ran: 4, shipped: 1, strikes: 2 }), B.orderWanted([{ ran: 4, shipped: 0 }, { ran: 3, shipped: 0 }], { now: NOW, tasks: [], events: [] }),
        B.orderWanted([{ ran: 9, shipped: 1 }], { now: NOW, tasks: [], events: [] }), B.orderWanted([{ ran: 9, shipped: 0 }], { now: NOW, tasks: [], events: [{ type: 'order', at: NOW - H }] }),
        B.away({ foreman: { state: 'benched', until: NOW + H, why: 'x' } }, NOW).startsWith('benched by the Foreman'), B.away({ foreman: { state: 'benched', until: NOW - 1 } }, NOW),
        B.away({ foreman: { state: 'fired', why: 'no output' } }, NOW)];""", prelude="globalThis.S = null;")
    assert "ranks above Atlas" in out[0] and "4 runs, 1 shipped" in out[0] and "Strikes: 2 of 3" in out[0]
    assert out[1] == {"ran": 7, "shipped": 0}
    assert out[2] is None and out[3] is None
    assert out[4] is True and out[5] == "" and out[6] == "fired by the Foreman (no output)"


FAKE = r"""
const freeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
globalThis.store = { agents: {}, tasks: {}, foreman: {}, settings: {} }; let seq = 0;
const rows = c => Object.entries(store[c] || (store[c] = {})).map(([id, v]) => ({ id, data: () => freeze(JSON.parse(JSON.stringify(v))) }));
const ref = (c, id) => ({ id, async set(v) { (store[c] ||= {})[id] = JSON.parse(JSON.stringify(v)); sync(); }, async update(p) { store[c][id] = { ...store[c][id], ...JSON.parse(JSON.stringify(p)) }; sync(); },
  async get() { const v = (store[c] || {})[id]; return { exists: !!v, data: () => freeze(JSON.parse(JSON.stringify(v))) }; } });
globalThis.db = { collection(c) { const q = { where(f, op, v) { const all = rows(c); return { limit() { return { async get() { return { docs: all.filter(d => d.data()[f] === v) }; } }; } }; },
    doc(id) { return ref(c, id || 'n' + (++seq)); }, async add(v) { const id = 'e' + (++seq); (store[c] ||= {})[id] = JSON.parse(JSON.stringify(v)); sync(); return { id }; } }; return q; },
  doc(p) { const [c, id] = p.split('/'); return ref(c, id); } };
globalThis.sync = () => { S.agents = Object.entries(store.agents).map(([id, v]) => ({ id, ...v })).filter(a => !a.retired); S.tasks = Object.entries(store.tasks).map(([id, v]) => ({ id, ...v }));
  S.foreman = Object.entries(store.foreman).map(([id, v]) => ({ id, ...v })); };
globalThis.S = { canWrite: true, loaded: true, files: [], approvals: [], myc: [] };
globalThis.deptOf = a => a.department; globalThis.isLead = () => false; globalThis.posts = []; globalThis.post = async (a, b) => { posts.push(b); }; globalThis.toast = () => {};
globalThis.freeName = () => 'Juno'; globalThis.slugId = n => n.toLowerCase(); globalThis.LISTINGS = { copywriter: { tier: 'worker' } };
"""


@needs_node
def test_a_firing_moves_jobs_hires_a_replacement_and_the_owner_can_undo_it():
    out = run("""
      const t0 = Date.now();
      store.agents.muse = { name: 'Muse', department: 'marketing', listing: 'copywriter', boss: 'Lyra', foreman: { strikes: 2, lastStrikeAt: t0 - 9 * H, benchEnds: t0 - 5 * H, state: 'warned' } };
      for (const k of ['a1', 'a2']) store.agents[k] = { name: k, department: 'research' };
      for (const i of [1, 2, 3]) store.tasks['d' + i] = { agentId: 'muse', agent: 'Muse', status: 'done', prompt: 'job ' + i, startedAt: t0 - i * 60e3 - 30e3, finishedAt: t0 - i * 60e3 };
      store.tasks.q1 = { agentId: 'muse', agent: 'Muse', status: 'queued', prompt: 'next', createdAt: t0, source: 'agent:Lyra' };
      store.tasks.q2 = { agentId: 'muse', agent: 'Muse', status: 'queued', prompt: 'next', createdAt: t0 + 1, source: 'agent:Lyra' };
      sync();
      const rep = await B.tick();
      const fired = store.agents.muse.foreman.state, hired = store.agents.juno, q1 = store.tasks.q1.agent, q2 = store.tasks.q2.status;
      const ev = S.foreman.find(e => e.type === 'fire');
      await B.undo(ev.id);
      return { rep: rep.actions.map(a => a.type), closed: rep.closed, fired, hired: hired && hired.hiredBy, q1, q2, after: store.agents.muse.foreman.state,
               q1back: store.tasks.q1.agent, juno: store.agents.juno.retired, undone: store.foreman[ev.id].undone, posts };""", prelude=FAKE)
    assert out["closed"] == 1 and out["q2"] == "skipped"          # the twin of q1 was closed first
    assert out["rep"] == ["fire"] and out["fired"] == "fired"
    assert out["hired"] == "Foreman" and out["q1"] == "Juno"       # marketing was left empty: a fresh hire takes the jobs
    assert out["after"] == "ok" and out["q1back"] == "Muse" and out["juno"] is True and out["undone"] is True
    assert any("Muse is fired" in p for p in out["posts"]) and any("Undid the Foreman" in p for p in out["posts"])


def test_the_page_wires_the_foreman_in():
    page = PAGE.read_text()
    assert "window.CX?.boss?.away?.(a)" in page            # benched or fired agents are unavailable
    assert "B.twinOf?.(S.tasks, agent.id, prompt, source)" in page   # duplicates stop at the door
    assert 'sub(db.collection("foreman")' in page           # the log syncs to every device
    assert "window.CX?.boss?.promptNote?.(agent)" in page   # every agent is told how it's scored
    assert 'id="lvBoss"' in page and "90-boss.js" in page
