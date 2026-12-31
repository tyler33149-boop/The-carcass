"""The five agents (live/team/30-team.js), the first week (35) and the built page (live/carcass-team.html)."""
import re
import subprocess

import pytest

from tests.team_js import NODE, ROOT, SRC, run

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")
PAGE = (ROOT / "live" / "carcass-team.html").read_text(encoding="utf-8")

CREW = r"""
function store() { const m = new Map(); let n = 0; const doc = p => ({ async get() { const v = m.get(p); return { exists: v !== undefined, data: () => v, id: p.split('/').pop() }; }, async set(d) { m.set(p, Object.freeze({ ...d })); }, async update(d) { if (!m.has(p)) throw new Error('missing'); m.set(p, Object.freeze({ ...m.get(p), ...d })); } });
  return { m, db: { doc, collection: c => ({ async add(d) { const id = 'f' + ++n; m.set(c + '/' + id, Object.freeze({ ...d })); return { id }; } }) } }; }
const PG = '<!doctype html><title>Game</title><button>Play</button>';
const JOB = { id: 'j', who: 'builder', title: 'A game', brief: 'Make a game', words: 'make me a game about frogs that jump on cars', done: ['It plays'], file: 'frogs.html', files: [] };
const okCheck = JSON.stringify({ points: [{ point: 'It plays', ok: 'yes', why: 'it does' }], fixes: [], say: 'Good.' });
// script: one function per call to Claude; each gets (prompt, tools by name) and returns the text, or throws
async function work(job, script, o = {}) {
  const s = store(), files = F.open(s.db), patches = [], prompts = [], state = { ...job }; let i = 0;
  const env = { files, web: {}, wait: 1, signal: undefined, info: () => ({ files: files.list(), remember: ['has two kids'], talk: [] }), trade: null, lab: async () => ({ ms: 5000, why: 'ran', errors: o.errors?.() || [], console: [], asserts: [], probe: { title: 'Game', els: 4, canvases: [], buttons: ['Play'], text: 'Play', frames: 60 } }),
    put: async p => { patches.push(p); Object.assign(state, p); },
    sample: async (prompt, opt) => { prompts.push(prompt); const f = script[Math.min(i++, script.length - 1)], tools = Object.fromEntries((opt.tools || []).map(t => [t.name, t.execute])); const r = await f(tools, prompt); return typeof r === 'string' ? { text: r } : r; }, ...o.env };
  const r = await T.run(state, env); return { r, state, prompts, saved: files.list().map(f => f.name), notes: patches.map(p => p.status).filter(Boolean) };
}
const make = async t => { await t.say_back({ doing: 'You want a frog game.' }); await t.save_file({ name: 'frogs.html', content: PG }); return 'Your frog game is ready. Tap Play.'; };
const fail = code => { throw Object.assign(new Error(code), { code }); };
"""


def go(body):
    return run(body, CREW)


def test_there_are_five_agents_and_none_can_hand_work_on():
    o = go("""const names = {}; for (const who of ['builder', 'researcher', 'trader']) names[who] = T.tools({ who }, { files: {}, made: new Set(), state: {} }).map(t => t.name); return { crew: Object.keys(T.CREW), names };""")
    assert o["crew"] == ["atlas", "builder", "researcher", "checker", "trader"]
    for names in o["names"].values():
        assert not [n for n in names if re.search(r"delegate|hand|assign|spend|post|publish|send|contact|buy", n)]


def test_the_agent_reads_the_owners_exact_words_before_anything_else_about_the_job():
    o = go("return work(JOB, [make, () => okCheck]);")
    p = o["prompts"][0]
    assert p.index("make me a game about frogs that jump on cars") < p.index("WHAT ATLAS AGREED") and "The owner's words win over the brief" in p
    assert "make me a game about frogs that jump on cars" in o["prompts"][1]  # Checker too
    assert o["r"]["status"] == "done" and o["saved"] == ["frogs.html"] and o["state"]["understood"] == "You want a frog game."
    assert o["notes"] == ["working", "checking", "done"] and o["state"]["check"]["state"] == "passed"


def test_nothing_can_be_saved_before_saying_back_what_was_understood():
    o = go("return work(JOB, [async t => { const e = await t.save_file({ name: 'a.html', content: PG }).catch(e => e.message); await make(t); return e; }, () => okCheck]);")
    assert "say_back first" in o["state"]["result"]


def test_a_real_question_stops_the_job_until_it_is_answered():
    o = go("return work(JOB, [async t => { await t.say_back({ doing: 'You want a game.', question: 'For kids or adults?' }); const e = await t.save_file({ name: 'a.html', content: PG }).catch(e => e.message); return e; }]);")
    assert o["r"]["status"] == "asking" and o["state"]["question"] == "For kids or adults?" and o["saved"] == [] and len(o["prompts"]) == 1
    assert "The owner answered: kids" in go("return T.workAsk({ ...JOB, question: 'For kids or adults?', answer: 'kids' }, {});")


def test_talk_without_a_file_is_not_finished_work():
    o = go("return work(JOB, [() => 'Here is my plan for the game. I will build it soon and it will be great.']);")
    assert o["r"]["status"] == "stuck" and len(o["prompts"]) == 3 and "without making anything" in o["state"]["problem"]


def test_a_cut_off_job_carries_on_from_what_was_saved():
    o = go("return work(JOB, [async t => { await make(t); return { text: 'halfway', truncated: true }; }, () => 'Finished it off, ready to play.', () => okCheck]);")
    assert o["r"]["status"] == "done" and "Saved so far: frogs.html" in o["prompts"][1]


def test_every_fix_is_checked_again_before_it_counts():
    bad = "JSON.stringify({ points: [{ point: 'It plays', ok: 'no', why: 'no frogs' }], fixes: ['There are no frogs in it'], say: 'Not yet.' })"
    o = go(f"return work(JOB, [make, () => {bad}, async t => {{ await t.edit_file({{ name: 'frogs.html', find: 'Play</button>', replace: 'Hop</button>' }}); return 'Frogs are in the game now, hopping on cars.'; }}, () => okCheck]);")
    assert len(o["prompts"]) == 4 and "There are no frogs in it" in o["prompts"][2] and "LAST TIME YOU SENT THESE BACK" in o["prompts"][3] and "There are no frogs in it" in o["prompts"][3]
    assert o["state"]["check"]["state"] == "fixed" and o["r"]["status"] == "done" and o["state"]["result"].startswith("Frogs are in")


def test_a_page_that_still_breaks_is_not_called_good():
    o = go("return work(JOB, [make, () => okCheck, () => 'fixed'], { errors: () => [{ t: 'x is not defined' }] });")
    assert o["state"]["check"]["state"] == "short" and o["state"]["check"]["errors"] and o["r"]["status"] == "stuck" and "Not right yet" in o["state"]["problem"]
    assert "still has errors" in go("return T.checkWords({ state: 'short', errors: 2, fixes: [] });")


def test_it_only_says_it_does_what_you_asked_when_every_point_was_confirmed():
    two = "{ ...JOB, done: ['It plays', 'It keeps score'] }"
    o = go(f"return work({two}, [make, () => okCheck]);")
    assert o["state"]["check"]["state"] == "partly" and "couldn't confirm" in go("return T.checkWords({ state: 'partly', ran: true });")
    no = "JSON.stringify({ points: [{ point: 'It plays', ok: 'no', why: 'the button does nothing' }], fixes: [], say: '' })"
    o = go(f"return work(JOB, [make, () => {no}, () => 'The button works now.']);")
    assert "the button does nothing" in o["prompts"][2]


def test_if_checker_cannot_be_reached_it_says_it_was_not_checked():
    o = go("return work(JOB, [make, () => fail('upstream_error')]);")
    assert o["r"]["status"] == "done" and o["state"]["check"]["state"] == "unread" and "Not checked" in go("return T.checkWords({ state: 'unread', ran: true });")


def test_a_usage_limit_keeps_the_job_and_stops_the_team():
    o = go("return work(JOB, [() => fail('rate_limited')]);")
    assert o["r"]["status"] == "waiting" and o["r"]["halt"] and o["state"]["status"] == "waiting" and len(o["prompts"]) == 1
    assert go("return work(JOB, [async t => { await make(t); fail('cancelled'); }]);")["state"]["status"] == "stopped"


def test_jobs_start_in_order_and_only_when_their_day_has_come():
    o = go("return [T.next([{ id: 'b', status: 'waiting', order: 2 }, { id: 'a', status: 'waiting', order: 1 }, { id: 'z', status: 'done', order: 0 }]).id, T.next([{ id: 'c', status: 'waiting', due: NOW + 9e6 }]), T.dropped([{ id: 'x', status: 'working', beatAt: NOW - 9e5 }, { id: 'y', status: 'working', beatAt: NOW }]).map(j => j.id)];")
    assert o == ["a", None, ["x"]]


HEARD = """const words = 'Make me a price list for decks, and how much is cedar right now?\\n\\noh and I hate long emails';
  const ans = x => JSON.stringify({ say: 'On it.', heard: [{ words: 'Make me a price list for decks', means: 'A price list', how: 'job' }], assumed: [], question: null, jobs: [{ who: 'builder', title: 'Deck price list', brief: 'A list', file: 'p.xlsx', done: ['It has prices'] }], sure: true, remember: [], ...x });"""


def test_what_atlas_says_it_heard_must_be_what_the_owner_really_wrote():
    o = go(HEARD + "return [T.parse(ans({}), words), T.parse(ans({ heard: [{ words: 'Build a website', means: 'A site', how: 'job' }] }), words), T.parse(ans({ heard: [] }), words), T.parse('sorry', words)];")
    assert "bad" not in o[0] and o[0]["heard"][0]["exact"] is True
    assert "exact words" in o[1]["bad"] and "heard" in o[2]["bad"] and o[3]["bad"]


def test_only_one_small_clear_job_starts_without_a_yes():
    o = go(HEARD + "const s = x => T.straight(T.parse(ans(x), words)); return [s({}), s({ sure: false }), s({ assumed: ['Cedar'] }), s({ question: { text: 'Which?', choices: [] } }), s({ jobs: [1, 2].map(n => ({ who: 'builder', title: 'Job ' + n })) }), T.parse(ans({ jobs: Array.from({ length: 15 }, (_, i) => i).map(n => ({ who: 'Marketing', title: 'Job ' + n })) }), words).jobs.map(j => j.who)];")
    assert o == [True, False, False, False, False, ["builder"] * 12]


def test_the_owners_earlier_words_stay_in_play_until_something_is_settled():
    o = go("const A = CX.app, t = (who, text, x) => ({ who, text, ...x }); A.talk = [t('you', 'old thing'), t('atlas', 'done', { state: 'started' }), t('you', 'make a game'), t('atlas', 'kids?', { question: { text: 'kids?' } }), t('you', 'kids')]; return A.pending('kids');")
    assert o == "make a game\n\nkids"


def test_bounce_bank_is_offered_with_the_owners_own_words_and_only_while_it_is_missing():
    o = go("""const tasks = [{ status: 'running', source: 'agent:Atlas', prompt: 'Build bounce-bank.html: ONE self-contained file' }, { status: 'queued', source: 'qa:Atlas', prompt: 'QUALITY CHECKS build other.html' }, { status: 'done', source: 'recipe', prompt: 'PLAYBOOK, topic: I want a game with levels and coins.\\nBuild' }];
      return [T.leftover(tasks, [{ name: 'bounce-bank-art-plan.md' }], []), T.leftover(tasks, [{ name: 'bounce-bank.html' }], []), T.leftover(tasks, [], [{ file: 'bounce-bank.html' }]), T.leftover([], [], [])];""")
    assert o[0]["name"] == "Bounce Bank" and o[0]["words"].startswith("I want a game with levels") and o[0]["notes"] == ["bounce-bank-art-plan.md"] and o[1:] == [None, None, None]


def test_the_first_week_asks_even_without_claude_then_plans_seven_finished_things():
    o = go("""const ids = [], talk = []; for (let i = 0; i < 12; i++) { const q = W.next(null, talk); if (!q) break; ids.push(q.topic); talk.push({ topic: q.topic, q: q.text, a: 'my ' + q.topic }); }
      const d = n => ({ who: 'builder', title: 'Thing ' + n, brief: 'b', file: n + '.html', done: ['it opens'] }), P = W.parsePlan(JSON.stringify({ heard: 'x', goal: 'y', days: [1,2,3,4,5,6,7].map(d) })), jobs = W.jobs(P, talk, NOW);
      return { ids, short: W.parsePlan(JSON.stringify({ days: [d(1)] })).bad, days: jobs.map(j => j.day), due: jobs[0].due, next: jobs[1].due > NOW, words: jobs[3].words.includes('my worth') };""")
    assert o == {"ids": ["want", "have", "worth", "never"], "short": "It has 1 days. Give all seven, each with a title and a brief.", "days": [1, 2, 3, 4, 5, 6, 7], "due": 0, "next": True, "words": True}


def test_files_keep_every_version_and_share_the_old_pages_index():
    o = go("""const s = store(), f = F.open(s.db); await f.save('Bounce Bank.html', PG, 'Builder'); await f.save('Bounce Bank.html', PG + '<p>two</p>', 'Builder'); const e = await f.edit('Bounce Bank.html', 'zzz', 'y', 'Builder').catch(e => e.message);
      return { keys: [...s.m.keys()], v: (await f.entry('bounce bank.HTML')).versions, two: (await f.read('Bounce Bank.html')).content.includes('two'), e, art: F.key('bounce-bank-art-plan.md') };""")
    assert o["v"] == 2 and o["two"] and "aren't in" in o["e"] and o["art"] == "bounce-bank-art-plan-md-e0uj0f"
    assert len([k for k in o["keys"] if k.startswith("files/")]) == 2


def test_the_web_tool_only_opens_public_pages():
    o = go("const w = F.web({ callTool: async () => ({ payload: 'x'.repeat(50) }) }); const t = u => w.page(u).then(() => 'ok', () => 'no'); return [await t('https://example.com/a'), await t('http://localhost/'), await t('http://192.168.1.1/'), await t('file:///etc/passwd'), await t('http://169.254.169.254/')];")
    assert o == ["ok", "no", "no", "no", "no"]


def test_the_built_page_matches_its_parts_and_parses(tmp_path):
    out = tmp_path / "page.html"
    subprocess.run(["python3", str(ROOT / "tools" / "build_live.py"), "--page", str(ROOT / "live" / "carcass-team.html"), "--src", str(SRC), "--out", str(out)], check=True, capture_output=True)
    assert out.read_text(encoding="utf-8") == PAGE, "run tools/build_live.py --page live/carcass-team.html --src live/team"
    for i, body in enumerate(re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", PAGE, re.S)):
        f = tmp_path / f"b{i}.mjs"
        f.write_text(body, encoding="utf-8")
        assert subprocess.run([NODE, "--check", str(f)], capture_output=True).returncode == 0, i
    assert re.search(r'</title>\n<meta name="claude:search" content="[^"]{100,600}">', PAGE) and len(PAGE) < 320_000


def test_every_button_has_something_behind_it():
    code = "\n".join(p.read_text(encoding="utf-8") for p in [*SRC.glob("6*.js"), SRC / "52-map.js"])
    names = set(re.findall(r'data-do="(\w+)"', PAGE))
    missing = [n for n in names if not re.search(rf"(?:^|[\s{{,(]){n}: ", code)]
    assert not missing


def test_a_big_job_goes_on_while_it_keeps_saving_and_stops_when_it_does_not():
    o = go("let n = 0; return work(JOB, [...Array.from({ length: 6 }, () => async t => { await make(t); n++; return { text: 'piece ' + n, truncated: true }; }), () => 'Finished it off, ready to play.', () => okCheck]);")
    assert o["r"]["status"] == "done", o
    o = go("let asks = []; const cut = () => ({ text: '', truncated: true }); const w = await work(JOB, [cut, cut, cut, cut, cut]); return { w, left: 1 };")
    assert o["w"]["r"]["status"] == "stuck"


def test_builder_is_told_a_step_is_short_and_to_save_small():
    s = (SRC / "30-team.js").read_text(encoding="utf-8")
    assert "cut off after about five minutes" in s and "too much for one step" in s


def test_a_restarted_job_with_nothing_saved_starts_small():
    o = go("return work({ ...JOB, startedAt: 5 }, [make, () => okCheck]);")
    assert "nothing was saved. It was too much for one step" in o["prompts"][0]
    assert "too much for one step" not in go("return work(JOB, [make, () => okCheck]);")["prompts"][0]
