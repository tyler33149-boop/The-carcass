"""The first week (live/src/99-week.js): the setup conversation, the seven-day plan and the day-by-day line."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "src" / "99-week.js"
PAGE = (ROOT / "live" / "carcass-live.html").read_text(encoding="utf-8")
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

SETUP = """
const NOW = new Date(2026, 0, 5, 15).getTime(), DAY = 864e5;
const all = ['want', 'have', 'worth', 'never', 'spend', 'hear'].map(topic => ({ topic, q: topic + '?', a: 'my ' + topic }));
const day = n => ({ title: 'Day ' + n, gets: 'thing ' + n, yours: '', jobs: [{ agent: 'forge', job: 'Make it', file: n + '.html', done: ['it opens'] }, { agent: 'Nobody', job: 'Check it', file: 'b' + n + '.md', done: ['it is there'] }] });
const PLAN = { heard: 'You want X', goal: 'X is ready', mission: 'Make X', days: [1,2,3,4,5,6,7].map(day), asks: [], assumed: [] };
const doc = { status: 'on', startedAt: NOW, talk: all, plan: W.parsePlan(JSON.stringify(PLAN), ['Forge']), released: {} };
const job = (id, status, x) => ({ id, status, agent: 'Forge', createdAt: 1, ...x });
"""


def run(body: str):
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\n(function () {\n" + SRC.read_text(encoding="utf-8")
          + "\n})();\nconst W = window.CX.week;" + SETUP + "const out = (() => {" + body + "})(); process.stdout.write(JSON.stringify(out ?? null));")
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def test_claude_picks_the_next_question_from_what_was_said():
    out = run("""const r = W.parse('Sure: {"question":{"topic":"have","text":"What happens in your game?","choices":["Jumping"]},"known":{"want":"a game"}}');
      return W.nextQ(r, all.slice(0, 1));""")
    assert out == {"topic": "have", "text": "What happens in your game?", "choices": ["Jumping"]}


def test_without_claude_the_page_asks_its_own_questions_and_still_finishes():
    out = run("const ids = []; let talk = []; for (let i = 0; i < 12; i++) { const q = W.nextQ(null, talk); if (!q) break; ids.push(q.topic); talk.push({ topic: q.topic, q: q.text, a: 'x' }); } return ids;")
    assert out == ["want", "have", "worth", "never", "spend", "hear"]


def test_limits_are_always_asked_even_when_claude_thinks_it_knows():
    out = run("""const r = { question: null, known: { want: 'a', have: 'b', worth: 'c', never: 'guess', spend: 'guess', hear: 'guess' } }; const long = Array.from({ length: 7 }, (_, i) => ({ topic: 'have', q: 'q' + i, a: 'x' }));
      const more = { question: { topic: 'have', text: 'And another?', choices: [] }, known: r.known };
      return [W.nextQ(r, all.slice(0, 1)).topic, W.nextQ(r, all), W.nextQ(more, long).topic, W.nextQ({ question: { topic: 'spend', text: 'Really nothing?', choices: [] }, known: r.known }, all)];""")
    assert out == ["never", None, "never", None]


def test_a_plan_must_be_seven_days_that_each_make_something():
    out = run("""const p = f => { const x = JSON.parse(JSON.stringify(PLAN)); f(x); return !!W.parsePlan(JSON.stringify(x), ['Forge']); };
      return [p(() => {}), p(x => x.days.pop()), p(x => { x.days[3].jobs = []; }), p(x => { x.goal = ''; }), W.parsePlan('no json', []), doc.plan.days[0].jobs.map(j => j.agent)];""")
    assert out == [True, False, False, False, None, ["Forge", ""]]


def test_a_day_starts_on_its_date_once_the_day_before_is_finished():
    out = run("""const d = { ...doc, released: { 1: ['a', 'b'] } }, done = [job('a', 'done'), job('b', 'done')], busy = [job('a', 'done'), job('b', 'running')], fix = [...done, job('f', 'queued', { fixOf: 'b', createdAt: 5 })];
      return [W.due(doc, [], NOW), W.due(d, done, NOW), W.due(d, done, NOW + DAY), W.due(d, busy, NOW + DAY), W.due(d, fix, NOW + DAY), W.due({ ...d, ahead: 1 }, done, NOW),
        W.due({ ...d, paused: true }, done, NOW + DAY), W.due({ ...d, status: 'ended' }, done, NOW + DAY), W.due(d, done, NOW + 5 * DAY), W.due(doc, [], NOW + 10 * 3600e3)];""")
    assert out == [1, 0, 2, 0, 0, 2, 0, 0, 2, 1]


def test_the_day_is_told_from_the_record_and_nothing_else():
    out = run("""const d = { ...doc, released: { 1: ['a', 'b'] } };
      const T = [job('a', 'done', { files: ['1.html'], check: { state: 'fixing' } }), job('a2', 'done', { fixOf: 'a', createdAt: 9, files: ['1.html'], check: { state: 'ok' } }), job('b', 'done', { files: ['b1.md'], check: { state: 'short', missing: ['prices'] } })];
      return [W.dayState(d, 1, T), W.dayState(d, 2, T), W.summary(d, 1, T, 1), W.summary(d, 2, T, 0), W.job('a', T).state, W.dayState(d, 1, [job('a', 'done'), job('b', 'error')])];""")
    assert out == ["short", "later", "1 of 2 jobs finished. You have 1.html and b1.md. b1.md is missing something. 1 thing needs your answer.", "", "done", "short"]


def test_every_job_carries_the_owners_words_and_the_rules_still_ask():
    text = run("return W.jobText(doc, 2, doc.plan.days[1].jobs[0], ['1.html']);")
    assert "my have" in text and "Save it as 2.html" in text and "1.html" in text and "- it opens" in text and "owner's words win" in text
    note = run("return [W.noteFor(doc), W.noteFor(null), W.noteFor({ ...doc, status: 'ended' })];")
    assert "my never" in note[0] and "Every purchase still needs their yes" in note[0] and note[1:] == ["", ""]


def test_what_the_owner_picks_reaches_the_next_day_and_a_skipped_part_holds_nothing():
    out = run("""doc.plan.days[0].yours = 'Pick one idea'; doc.plan.days[1].yours = 'Take a photo'; const j = doc.plan.days[1].jobs[0];
      return [W.jobText({ ...doc, parts: { 1: 'the lemon bread' } }, 2, j, []), W.jobText(doc, 2, j, []), W.jobText(doc, 1, j, []), W.due({ ...doc, released: { 1: ['a'] } }, [job('a', 'done')], NOW + DAY)];""")
    assert "the lemon bread" in out[0] and "Take a photo" not in out[0] and "take the best choice yourself" in out[1] and "OWNER'S PART" not in out[2] and out[3] == 2


def test_the_week_ends_in_a_review_that_falls_back_to_the_record():
    out = run("""const rel = {}; for (let i = 1; i < 8; i++) rel[i] = ['d' + i]; const d = { ...doc, released: rel }, T = Object.values(rel).flat().map(id => job(id, 'done', { files: [id + '.html'] }));
      T[6].status = 'error'; T[6].files = [];
      const r = W.plainReview(W.facts(d, T)); return [W.finished(d, T), W.finished(doc, T), r.got.length, r.short, W.parseReview('{"worth":"partly","say":"You have a game.","got":["a"],"short":[],"next":"More levels"}').worth, W.parseReview('{"worth":"great","say":"x"}')];""")
    assert out == [True, False, 6, ["7.html"], "partly", None]


def test_nothing_the_owner_or_claude_wrote_becomes_markup():
    out = run("""const bad = '<img src=x onerror=1>', p = JSON.parse(JSON.stringify(doc.plan)); p.heard = p.goal = bad; p.days[0].title = p.days[0].gets = p.days[0].yours = bad; p.days[0].jobs[0].file = bad; p.asks = [bad];
      const talk = all.map(x => ({ ...x, a: bad })), d = { ...doc, plan: p, talk, released: { 1: ['a'] } };
      return [W.view({ phase: 'ask', talk, question: { text: bad, choices: [bad] } }, null, [], NOW, 0), W.view({ phase: 'confirm', talk, plan: p }, null, [], NOW, 0), W.view({ phase: 'idle' }, d, [job('a', 'done', { agent: bad })], NOW, 0), W.view({ phase: 'idle' }, { ...d, status: 'review', review: { say: bad, got: [bad], short: [bad], next: bad } }, [], NOW, 0)].map(h => h.includes('<img'));""")
    assert out == [False] * 4


def test_the_timer_does_not_write_over_a_tap_made_at_the_same_moment():
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\n(function () {\n" + SRC.read_text(encoding="utf-8") + "\n})();\nconst W = window.CX.week;" + SETUP + """
      const store = { 'settings/week': { ...doc, paused: false, parts: {} } };
      globalThis.db = { doc: p => ({ get: async () => { const d = store[p]; await null; return { exists: !!d, data: () => d }; }, set: async d => { store[p] = d; }, update: async d => { store[p] = { ...store[p], ...d }; } }) };
      globalThis.S = { loaded: true, tasks: [], agents: [{ id: 'f', name: 'Forge' }] }; globalThis.unavailable = () => ''; globalThis.RUN = { active: true }; window.CX.first = { mine: () => true };
      (async () => { const t = W.tick(); for (let i = 0; i < 6; i++) await null; await globalThis.db.doc('settings/week').update({ paused: true, parts: { 1: 'blue' } });   // another device, mid-tick
        await t; const d = store['settings/week']; process.stdout.write(JSON.stringify([d.paused, d.parts, (d.released[1] || []).length])); })();""")
    assert json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout) == [True, {"1": "blue"}, 2]


def test_the_page_uses_it():
    assert 'id="tdWeek"' in PAGE and "CX?.week?.note?.()" in PAGE and "CX?.week?.paint?.(" in PAGE
