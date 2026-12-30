"""Several agents at once (live/team/30, 60) and the map that shows them (live/team/52-map.js)."""
import pytest

from tests.team_js import NODE, SRC, run
from tests.test_team import CREW

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

TEAM = r"""
// the page's own line of work, with T.run swapped for a job the test controls
function line(jobs, how, o = {}) {
  const m = new Map(jobs.map(j => ['jobs/' + j.id, j])), A = CX.app, seen = { most: 0, now: 0, order: [], asks: {} };
  const doc = p => ({ async get() { return { exists: m.has(p), data: () => m.get(p) }; }, async set(d) { m.set(p, d); if (p === 'settings/team') A.team = d; }, async update(d) { m.set(p, { ...m.get(p), ...d }); A.jobs = all(); } });
  const all = () => [...m].filter(([k]) => k.startsWith('jobs/')).map(([k, v]) => ({ id: k.slice(5), ...v }));
  Object.assign(A, { db: { doc, collection: () => ({ async get() { return { docs: all().map(j => ({ id: j.id, data: () => j })) }; } }) }, sample: async () => ({ text: '' }), files: F.open({ doc, collection: () => ({ add: async () => ({ id: 'f' + Math.random() }) }) }), team: { atOnce: 6, ...o.team }, jobs: all(), leaseWait: 0, gap: 0, restFor: 5, draw() {}, toast() {}, looping: false });
  document.querySelectorAll = () => [];
  T.run = async (j, env) => { seen.now++; seen.most = Math.max(seen.most, seen.now); seen.order.push(j.id); seen.asks[j.id] = (seen.asks[j.id] || 0) + 1; await env.put?.({}); await A.db.doc('jobs/' + j.id).update({ status: 'working' }); let r = {}; try { r = await how(j, env, seen, A) || {}; } finally { seen.now--; } await A.db.doc('jobs/' + j.id).update({ status: r.status || 'done' }); return { status: 'done', ...r }; };
  return { A, m, seen, all };
}
const jobs = (n, x = {}) => Array.from({ length: n }, (_, i) => ({ id: 'j' + i, who: 'builder', title: 'Job ' + i, status: 'waiting', order: i, file: `f${i}.html`, files: [], ...x }));
"""


def go(body):
    return run(body, CREW + TEAM)


@pytest.mark.parametrize("many", [3, 6, 12])
def test_as_many_work_at_once_as_the_owner_chose_and_never_more(many):
    o = go(f"const t = line(jobs(14), async (j, e, s) => {{ for (let i = 0; i < 400 && s.most < {many}; i++) await K.sleep(5); await K.sleep(40); }}, {{ team: {{ atOnce: {many} }} }}); await t.A.go(); return {{ most: t.seen.most, done: t.all().filter(j => j.status === 'done').length, once: Object.values(t.seen.asks) }};")
    assert o == {"most": many, "done": 14, "once": [1] * 14}


def test_a_job_that_needs_another_waits_for_it_and_two_never_share_a_file():
    o = go("const js = [{ ...jobs(1)[0], id: 'a' }, { ...jobs(1)[0], id: 'b', order: 1, file: 'b.html', afterId: 'a' }, { ...jobs(1)[0], id: 'c', order: 2, file: 'F0.html' }], st = {}, t = line(js, async j => { st[j.id] = [t.all().find(x => x.id === 'a').status]; await K.sleep(10); }); await t.A.go(); return st;")
    assert o == {"a": ["working"], "b": ["done"], "c": ["done"]}


def test_a_worker_cannot_save_over_another_running_jobs_file():
    o = go("const t = line(jobs(2), async (j, env) => { await K.sleep(5); j.id === 'j1' ? out.push(await env.files.save('f0.html', PG, 'B').catch(e => e.message), (await env.files.save('mine.html', PG, 'B')).name) : await K.sleep(20); }), out = []; await t.A.go(); return out;")
    assert "Another agent is working on f0.html" in o[0] and o[1] == "mine.html"


def test_when_claude_is_busy_fewer_work_at_once_and_nothing_is_lost():
    o = go("let n = 0; const t = line(jobs(8), async () => { await K.sleep(5); if (n++ < 3) return { status: 'waiting', halt: 'Claude is busy.', busy: true }; }); await t.A.go(); return { left: t.all().filter(j => j.status !== 'done').length, paused: !!t.A.team.paused };")
    assert o == {"left": 0, "paused": False}
    o = go("const t = line(jobs(3), async () => ({ status: 'waiting', halt: 'Claude is busy.', busy: true })); await t.A.go(); return [t.A.team.paused, t.A.team.why, t.seen.order.length < 12];")
    assert o == [True, "Claude is busy.", True]


def test_a_usage_limit_stops_new_jobs_and_a_broken_one_does_not_stop_the_rest_half_way():
    o = go("const t = line(jobs(9), async j => { await K.sleep(5); if (j.id === 'j0') return { status: 'waiting', halt: 'You have reached your Claude usage limit.' }; }, { team: { atOnce: 3 } }); await t.A.go(); return { why: t.A.team.why, done: t.all().filter(j => j.status === 'done').length, started: t.seen.order.length };")
    assert o["why"].endswith("usage limit.") and o["started"] <= 4 and o["done"] == o["started"] - 1


def test_a_new_job_joins_in_while_others_are_running():
    o = go("const t = line(jobs(1), async (j, env, s, A) => { if (j.id === 'j0') { t.m.set('jobs/new', { ...jobs(1)[0], id: 'new', file: 'n.html' }); A.go(); await K.sleep(40); } }); await t.A.go(); return [t.seen.most, t.seen.order];")
    assert o == [2, ["j0", "new"]]


def test_a_note_to_a_working_agent_arrives_at_its_next_step_marked_so_no_web_page_can_fake_it():
    o = go("""const box = [{ at: 5, text: 'make the frogs blue' }]; let code = '', got = '';
      const r = await work(JOB, [async (t, p) => { code = /OWNER NOTE (\\w{6})/.exec(p)[1]; got = await t.list_files({}); return make(t); }, () => okCheck], { env: { inbox: () => box.splice(0) } });
      return { code, got, check: r.prompts[1].includes('make the frogs blue'), log: r.state.log.find(l => l.who === 'you') };""")
    assert f"OWNER NOTE {o['code']}, word for word: make the frogs blue" in o["got"] and o["check"] and o["log"] == {"at": 5, "who": "you", "to": "builder", "text": "make the frogs blue"}


def test_a_note_that_comes_after_the_last_step_is_still_done():
    o = go("const box = []; return work(JOB, [async t => { const r = await make(t); box.push({ at: 7, text: 'add a red car' }); return r; }, () => 'The red car is in.', () => okCheck], { env: { inbox: () => box.splice(0) } });")
    assert "add a red car" in o["prompts"][1] and "You are Checker" in o["prompts"][2] and o["r"]["status"] == "done"


def test_the_log_says_who_passed_what_to_whom():
    bad = "JSON.stringify({ points: [{ point: 'It plays', ok: 'no', why: 'no frogs' }], fixes: ['There are no frogs in it'], say: '' })"
    o = go(f"return (await work(JOB, [make, () => {bad}, () => 'Frogs are in.'])).state.log.filter(l => l.to).map(l => [l.who, l.to]);")
    assert o == [["atlas", "builder"], ["builder", "you"], ["builder", "checker"], ["checker", "builder"], ["checker", "atlas"]]


def test_the_plan_can_say_which_job_builds_on_which_but_only_an_earlier_one():
    o = go("const p = T.parse(JSON.stringify({ say: 'x', heard: [{ words: 'a shop', means: 'm', how: 'job' }], project: 'Card shop', jobs: [{ title: 'A', after: 2 }, { title: 'B', after: 1 }, { title: 'C', after: 'x' }] }), 'a shop'); return [p.project, p.jobs.map(j => j.after)];")
    assert o == ["Card shop", [0, 1, 0]]


MAP = """const N = Date.now(), J = (id, status, x) => ({ id, who: 'builder', title: 'T ' + id, status, from: 'g1', team: 'Card shop', beatAt: N, createdAt: N, files: [], ...x });
const S = x => CX.map.state({ now: N, ...x });"""


def test_the_map_counts_only_what_is_real():
    o = go(MAP + "const s = S({ jobs: [J('a', 'working'), J('b', 'checking'), J('c', 'waiting'), J('d', 'done', { files: ['d.html'] }), J('e', 'working', { beatAt: N - 9e6 }), J('f', 'asking', { from: 'g2' })], files: [{ name: 'd.html' }, { name: 'old.md' }] }); return { c: s.counts, w: s.words, teams: s.teams.map(t => [t.name, t.wins.map(w => w.mood + w.label)]), before: s.before.map(f => f.name), checker: s.checker.mood };")
    assert o["c"] == {"working": 1, "checking": 1, "waiting": 2, "ask": 1, "stuck": 0, "done": 1, "files": 2}
    assert o["w"] == "2 agents working, 2 waiting, 1 needs your answer, 1 finished" and o["before"] == ["old.md"] and o["checker"] == "work"
    assert ["workBuilder 1", "checkBuilder 2", "waitBuilder 3", "doneBuilder 4", "waitBuilder 5"] in [t[1] for t in o["teams"]]
    assert go(MAP + "const s = S({}); return [s.words, s.active, s.teams.length, s.atlas.mood];") == ["Nobody is working", 0, 0, "idle"]


@pytest.mark.parametrize("vw", [375, 720, 1280])
@pytest.mark.parametrize("n", [0, 1, 7, 40])
def test_windows_never_overlap_and_stay_inside_their_box(vw, n):
    o = go(MAP + f"""const s = S({{ jobs: Array.from({{ length: {n} }}, (_, i) => J('j' + i, 'done', {{ from: 'g' + i % 5 }})), files: Array.from({{ length: 23 }}, (_, i) => ({{ name: i + '.md' }})) }}), L = CX.map.layout(s, {vw}), b = Object.entries(L.box), bad = [], hit = (p, q) => p.x < q.x + q.w - .5 && q.x < p.x + p.w - .5 && p.y < q.y + q.h - .5 && q.y < p.y + p.h - .5;
      for (let i = 0; i < b.length; i++) for (let k = i + 1; k < b.length; k++) if (hit(b[i][1], b[k][1])) bad.push([b[i][0], b[k][0]]);
      for (let i = 0; i < L.frames.length; i++) for (let k = i + 1; k < L.frames.length; k++) if (hit(L.frames[i], L.frames[k])) bad.push(i, k);
      for (const [k, x] of b) if (x.x < -1 && k !== 'checker' || x.y < 0 || x.y + x.h > L.h + 1) bad.push(k); return bad;""")
    assert o == []


def test_a_message_flies_once_only_if_it_was_just_sent():
    o = go(MAP + "const s = S({ jobs: [J('a', 'checking', { log: [{ at: N - 9e5, who: 'atlas', to: 'builder', text: 'old' }, { at: N, who: 'builder', to: 'checker', text: 'Finished.' }, { at: N, who: 'builder', to: '', text: 'note' }] })] }), seen = new Set(), M = CX.map; return [M.news(s, [], seen, N).map(m => [m.from, m.to, m.text]), M.news(s, [], seen, N)];")
    assert o == [[["job:a", "checker", "Finished."]], []]


def test_glow_belongs_to_work_and_stops_for_people_who_ask_for_less_motion():
    css = (SRC / "13-map.css").read_text(encoding="utf-8")
    cut = css.index("@media(prefers-reduced-motion:no-preference)")
    assert "animation:" not in css[:cut] and ".win.work:not(.open),.win.check:not(.open){animation:glow" in css
