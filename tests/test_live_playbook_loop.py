"""The playbook repeat loop (9 Dec 2026): the station's database hands back deep-frozen data, and recipeTick wrote a
step's job id onto that frozen object, which did nothing in sloppy mode. Every 8-second tick queued the same step
again. These tests run live/src/70-features.js in node against a fake database that freezes what it returns, the way
both runtimes do (carcass/static/station-runtime.js)."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
FEAT = ROOT / "live" / "src" / "70-features.js"
NODE = shutil.which("node")
needs_node = pytest.mark.skipif(NODE is None, reason="needs node")

HARNESS = r"""
globalThis.window = globalThis; globalThis.document = { readyState: 'loading', addEventListener() {}, querySelector() { return null; } };
globalThis.localStorage = { getItem() { return null; }, setItem() {} };
const freeze = o => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
const store = { playbooks: {}, tasks: {} }; let seq = 0;
const docRef = (c, id) => ({ id, async set(v) { store[c][id] = JSON.parse(JSON.stringify(v)); }, async update(p) { store[c][id] = { ...store[c][id], ...JSON.parse(JSON.stringify(p)) }; syncTasks(); },
  async get() { const v = store[c][id]; return { exists: !!v, data: () => freeze(JSON.parse(JSON.stringify(v))) }; } });
globalThis.db = {
  collection(c) { const q = { orderBy() { return q; }, limit() { return q; }, where() { return q; },
      async get() { return { docs: Object.entries(store[c]).map(([id, v]) => ({ id, data: () => freeze(JSON.parse(JSON.stringify(v))) })) }; },
      doc(id) { return docRef(c, id || 'n' + (++seq)); } }; return q; },
  doc(path) { const [c, id] = path.split('/'); return docRef(c, id); } };
const syncTasks = () => { S.tasks = Object.entries(store.tasks).map(([id, v]) => ({ id, ...v })); };
globalThis.S = { canWrite: true, agents: [{ id: 'vega', name: 'Vega', department: 'research' }, { id: 'muse', name: 'Muse', department: 'marketing' }], tasks: [], files: [] };
globalThis.deptOf = a => a.department; globalThis.isLead = () => true; globalThis.DEPTS = { research: ['Research'], marketing: ['Marketing'] };
globalThis.toast = () => {}; globalThis.posts = []; globalThis.post = async (a, b) => { posts.push(b); };
globalThis.added = 0;
globalThis.addTask = async (agent, prompt, source) => { const id = 't' + (++seq); added++; store.tasks[id] = { agentId: agent.id, agent: agent.name, prompt, source, status: 'queued', createdAt: Date.now() + seq }; syncTasks(); return id; };
"""


def run(body: str):
    js = HARNESS + "(function () {\n" + FEAT.read_text() + "\n})();\nconst F = window.CX.features;\n(async () => {\n" + body + "\n})().then(v => process.stdout.write(JSON.stringify(v)));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


RUN = """store.playbooks.r1 = { recipe: 'content', name: 'Content week', status: 'running', current: 1, createdAt: 1, steps: [
  { dept: 'research', text: 'Research {topic}. Save it as {file}.', file: 'cw-1.md', taskId: 'old', status: 'done' },
  { dept: 'marketing', text: 'Write posts. Save it as {file}.', file: 'cw-2.md', taskId: null, status: 'waiting' },
  { dept: 'marketing', text: 'Write scripts. Save it as {file}.', file: 'cw-3.md', taskId: null, status: 'waiting' } ] };"""


@needs_node
def test_a_step_from_the_frozen_database_is_queued_once_not_every_tick():
    out = run(RUN + """
      for (let i = 0; i < 6; i++) { F.runsAt = 0; await F.recipeTick(); }
      return { added, step: store.playbooks.r1.steps[1].taskId, status: store.playbooks.r1.steps[1].status };""")
    assert out["added"] == 1                      # was 6: one new copy per tick
    assert out["step"] and out["status"] == "queued"   # the job id is saved on the step


@needs_node
def test_copies_the_loop_already_made_are_adopted_and_the_rest_closed():
    out = run(RUN + """
      for (let i = 0; i < 5; i++) await addTask(S.agents[1], 'x', 'recipe');   // stand-ins so the ids differ
      const pr = F.stepPrompt(store.playbooks.r1, 1); for (const id of Object.keys(store.tasks)) store.tasks[id].prompt = pr;
      syncTasks(); added = 0;
      for (let i = 0; i < 3; i++) { F.runsAt = 0; await F.recipeTick(); }
      const ts = Object.values(store.tasks);
      return { added, queued: ts.filter(t => t.status === 'queued').length, skipped: ts.filter(t => t.status === 'skipped').length,
               owner: store.playbooks.r1.steps[1].taskId, posts };""")
    assert out["added"] == 0                  # no new copy: the oldest waiting one is adopted
    assert out["queued"] == 1 and out["skipped"] == 4
    assert out["owner"] == "t1"
    assert any("Closed 4 duplicate" in p for p in out["posts"])


@needs_node
def test_a_step_whose_file_is_already_saved_moves_on_without_a_new_job():
    out = run(RUN + """
      S.files = [{ name: 'cw-2.md' }, { name: 'cw-3.md' }];
      for (let i = 0; i < 3; i++) { F.runsAt = 0; await F.recipeTick(); }
      return { added, run: store.playbooks.r1.status, cur: store.playbooks.r1.current };""")
    assert out == {"added": 0, "run": "done", "cur": 3}


@needs_node
def test_step_plan_and_extras_are_pure():
    out = run("""const p = 'PLAYBOOK "A" (step 2 of 3).';
      const tasks = [{ id: 'a', source: 'recipe', status: 'skipped', prompt: p }, { id: 'b', source: 'recipe', status: 'queued', prompt: p, createdAt: 5 },
                     { id: 'c', source: 'recipe', status: 'queued', prompt: p, createdAt: 2 }, { id: 'd', source: 'owner', status: 'queued', prompt: p }];
      const runs = [{ name: 'A', status: 'running', current: 1, steps: [{ file: 'a-1.md', taskId: 'z' }, { file: 'a-2.md', taskId: null }] },
                    { name: 'B', status: 'stopped', current: 0, steps: [{ file: 'b-1.md' }] }];
      const qt = [{ id: 'q1', source: 'recipe', status: 'queued', prompt: 'Save "a-1.md"', createdAt: 1 }, { id: 'q2', source: 'recipe', status: 'queued', prompt: 'Save "a-2.md"', createdAt: 3 },
                  { id: 'q3', source: 'recipe', status: 'queued', prompt: 'Save "a-2.md"', createdAt: 2 }, { id: 'q4', source: 'recipe', status: 'queued', prompt: 'Save "b-1.md"', createdAt: 1 }];
      return [F.stepPlan(p, tasks, false), F.stepPlan(p, tasks, true), F.stepPlan('other', tasks, false), F.stepExtras(runs, qt).map(x => x.id).sort()];""")
    assert out[0] == {"act": "adopt", "id": "c"}
    assert out[1] == {"act": "advance"}
    assert out[2] == {"act": "queue"}
    assert out[3] == ["q1", "q2"]   # step 1 is done; q3 is the oldest copy of step 2 and stays; a stopped run is left alone


@needs_node
def test_a_run_with_a_frozen_already_list_still_queues_step_one_once():
    out = run("""store.playbooks.r2 = { recipe: 'line-gear', name: 'Make a game gear pack', line: 'gear', status: 'running', current: 0, createdAt: 2,
      already: ['sale kit gear.sale.json (Sale kit: Gear)'], steps: [
      { dept: 'research', text: 'Research {topic}. Save it as {file}.', file: 'g-1.md', taskId: null, status: 'waiting' },
      { dept: 'marketing', text: 'Write it. Save it as {file}.', file: 'g-2.md', taskId: null, status: 'waiting' } ] };
      for (let i = 0; i < 5; i++) { F.runsAt = 0; await F.recipeTick(); }
      const p0 = F.stepPrompt(store.playbooks.r2, 0), p1 = F.stepPrompt(store.playbooks.r2, 1);
      return { added, p0, p1 };""")
    assert out["added"] == 1
    assert "ALREADY MADE (don't redo any of it): sale kit gear.sale.json" in out["p0"] and "ALREADY MADE" not in out["p1"]
