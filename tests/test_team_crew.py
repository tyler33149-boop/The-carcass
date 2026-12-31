"""Something big is made by many agents at once and joined up, and nothing known to be broken is called finished (live/team/20, 30, 32, 60)."""
import pytest

from tests.team_js import NODE, run
from tests.test_team import CREW
from tests.test_team_many import TEAM

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

PLAN = r"""
const WORDS = 'help finish my game Bounce Bank', AG = ['gameplay', 'levels', 'gameart', 'sound', 'rewards'];
const parts = (n = 5) => AG.slice(0, n).map((agent, i) => ({ agent, title: 'Part ' + agent, brief: 'b', file: i ? agent + '.js' : 'bounce-bank.html', done: ['it works'], after: [] }));
const last = n => ({ agent: 'gameplay', title: 'Bounce Bank, finished', brief: 'join', file: 'bounce-bank.html', done: ['It plays'], after: Array.from({ length: n }, (_, i) => i + 1) });
const plan = (jobs, x = {}) => JSON.stringify({ say: 'On it.', heard: [{ words: WORDS, means: 'finish it', how: 'job' }], assumed: [], question: null, jobs, size: 'big', fit: 'levels.js sets window.Levels', project: 'Bounce Bank', sure: true, remember: [], ...x });
const NO = JSON.stringify({ points: [{ point: 'It plays', ok: 'no', why: 'the shop is missing' }], fixes: ['There is no shop'], say: '' });
"""


def go(body):
    return run(body, CREW + TEAM + PLAN)


def test_a_big_thing_is_never_left_to_one_agent():
    o = go("const p = j => T.parse(j, WORDS); return [p(plan([parts(1)[0]])).bad, p(plan(parts(5))).bad, p(plan([...parts(5), last(5)], { fit: '' })).bad, p(plan([...parts(5), last(5)])), p(plan([parts(1)[0]], { size: 'small' })).bad, T.straight(p(plan([...parts(5), last(5)])))];")
    assert "Split it into 4 to 9 parts" in o[0] and "Nothing joins the parts" in o[1] and '"fit" is empty' in o[2]
    jobs = o[3]["jobs"]
    assert "bad" not in o[3] and [bool(j.get("part")) for j in jobs] == [True] * 5 + [False] and jobs[5]["joins"] and {j["fit"] for j in jobs} == {"levels.js sets window.Levels"}
    assert o[4] is None and o[5] is False  # the owner says yes to a crew first


def test_the_whole_crew_works_at_the_same_moment_and_the_join_waits_for_all_of_them():
    o = go("""const t = line([], async (j, env, s) => { if (j.part) { for (let i = 0; i < 400 && s.most < 5; i++) await K.sleep(5); await K.sleep(20); if (j.agent === 'sound') return { status: 'stuck' }; } else out.info = env.info(); }, { team: { atOnce: 12 } }), out = {};
      const r = T.parse(plan([...parts(5), last(5)]), WORDS); await t.A.make(r.jobs, { words: WORDS, project: r.project }, 'm1'); await t.A.go();
      const js = t.all(); return { most: t.seen.most, last: js.find(j => j.id === t.seen.order[5]).title, agents: js.map(j => j.agent), waits: js[5].afterIds.length, before: out.info.before.map(j => j.agent), missing: out.info.missing };""")
    assert o["most"] == 5 and o["last"] == "Bounce Bank, finished" and o["waits"] == 5
    assert o["agents"] == ["gameplay", "levels", "gameart", "sound", "rewards", "gameplay"]
    assert o["before"] == ["gameplay", "levels", "gameart", "rewards"] and o["missing"] == ["Part sound"]


def test_each_part_has_the_shared_plan_and_the_one_who_joins_gets_what_came_through():
    o = go("""const a = T.workAsk({ ...JOB, agent: 'sound', part: true, fit: 'PLAN-X' }, {}), b = T.workAsk({ ...JOB, agent: 'gameplay', joins: true, fit: 'PLAN-X' }, { before: [{ title: 'S', agent: 'sound', files: ['sound.js'], check: { left: ['no win sound'] } }], missing: ['Shop'] });
      return [a, b, T.checkAsk({ ...JOB, part: true, fit: 'PLAN-X' }, 'x', '')];""")
    assert all("PLAN-X" in x for x in o) and "You make one part" in o[0] and "You do the whole job yourself" not in o[0] and "Judge only this part" in o[2]
    assert "sound.js by Sound Maker (still wrong with it: no win sound)" in o[1] and "make a small version of each yourself: Shop" in o[1]


def test_parts_are_put_inside_the_page_that_names_them():
    o = go(r"""const s = store(), f = F.open(s.db); await f.save('levels.js', 'window.Levels = [1, 2, 3]; const s = "</scr" + "ipt>"; // </script>', 'L'); await f.save('look.css', 'body { color: red; margin: 0 }', 'L');
      const r = await F.join('<head><link rel="stylesheet" href="look.css"></head><script defer src="./levels.js"></script><script src="gone.js"></script><script src="https://x.test/a.js"></script><script>play()</script>', f.read); return r;""")
    h = o["html"]
    assert o["lost"] == ["gone.js"] and "<style>body { color: red" in h and "<script>window.Levels = [1, 2, 3];" in h and "defer" not in h
    assert h.count("</script>") == 3 and "gone.js" not in h and 'src="https://x.test/a.js"' in h  # the part can't close its own script early


# What really happened to the owner's game: the error went away because a blank stand-in took the missing shop's place.
HIDDEN = r"""'<!doctype html><div id="end"></div><script>const a=1,$=id=>document.getElementById(id)||document.createElement("div");$("end").hidden=true;$("shopB").onclick=()=>{};$("muteB").onclick=()=>{};</script>'"""


def test_a_button_that_was_never_made_is_found_even_when_the_error_is_hidden():
    o = go(f"""const s = store(), f = F.open(s.db); await f.save('g.html', {HIDDEN}, 'B'); const t = await F.tryOut(f, 'g.html', async () => ({{ ms: 5000, errors: [], console: [], asserts: [], probe: {{ title: '', els: 4, canvases: [], buttons: [], text: '', frames: 9 }} }}));
      return [F.noId({HIDDEN}), t, F.noId('<b id="a"></b><script>document.getElementById("a");x.id="b";document.getElementById("b")</script>'), F.noId('<script>h=`<i id="r${{n}}">`;document.getElementById("r1")</script>')];""")
    assert o[0] == ["shopB", "muteB"] and o[1]["problems"] == 1 and "Hiding the error isn't a fix" in o[1]["report"] and o[2] == [] and o[3] == []


def test_a_part_may_name_files_its_teammates_are_still_making_but_the_finished_thing_may_not():
    o = go("const s = store(), f = F.open(s.db); await f.save('g.html', '<!doctype html><script src=\"levels.js\"></script>', 'B'); const lab = async () => ({ ms: 1, errors: [], console: [], asserts: [], probe: { title: '', els: 1, canvases: [], buttons: [], text: '', frames: 1 } }); return [(await F.tryOut(f, 'g.html', lab, '', 5, true)).problems, (await F.tryOut(f, 'g.html', lab)).problems];")
    assert o == [0, 1]


def test_fixing_goes_on_while_it_helps_and_stops_when_it_does_not():
    o = go("return work(JOB, [make, () => NO, () => 'I had another go at the shop and it should be there now.', () => NO, () => 'And again I had a go at the shop, a different way.', () => NO]);")
    assert len(o["prompts"]) == 6 and "rebuild that piece a different way" in o["prompts"][4] and "rebuild that piece" not in o["prompts"][2]
    assert o["r"]["status"] == "stuck" and o["state"]["check"]["left"] == ["There is no shop"] and "Not right yet after 2 rounds of fixing: There is no shop" in o["state"]["problem"] and o["state"]["files"] == ["frogs.html"]


def test_a_part_gets_one_round_and_hands_on_what_is_still_wrong():
    o = go("return work({ ...JOB, part: true }, [make, () => NO, () => 'I tried to put the shop in there.', () => NO]);")
    assert o["r"]["status"] == "done" and o["state"]["check"]["left"] == ["There is no shop"] and len(o["prompts"]) == 4


def test_trying_again_starts_with_what_was_still_wrong_and_the_page_as_it_is():
    o = go("const s = store(), files = F.open(s.db); await files.save('frogs.html', PG, 'B'); return work({ ...JOB, files: ['frogs.html'], check: { left: ['There is no shop'] } }, [() => 'The shop is in the game now, open it.', () => okCheck], { env: { files } });")
    assert "do these first:\n- There is no shop" in o["prompts"][0] and "WHAT IS IN frogs.html NOW" in o["prompts"][0] and "<button>Play</button>" in o["prompts"][0]


def test_the_lead_uses_the_page_and_reads_what_its_maker_admits():
    o = go("const seen = {}; const w = await work(JOB, [async t => { await make(t); return 'It fails after one shot and I have not fixed it, sorry.'; }, async t => { seen.tools = Object.keys(t).sort(); seen.ran = await t.try_page({ name: 'frogs.html', steps: 'click()' }); return okCheck; }]); return { ...seen, p: w.prompts[1], log: w.state.log.map(l => [l.who, l.text]) };")
    assert o["tools"] == ["read_file", "try_page"] and "I have not fixed it" in o["p"] and "RAN frogs.html" in o["ran"] and ["checker", "Trying out frogs.html"] in o["log"]


def test_a_step_left_hanging_by_a_sleeping_phone_is_let_go_and_the_job_carries_on():
    o = go("return work(JOB, [() => new Promise(() => {}), make, () => okCheck], { env: { limit: 30 } });")
    assert o["r"]["status"] == "done" and len(o["prompts"]) == 3
    o = go("const c = new AbortController(); setTimeout(() => c.abort(), 20); return work(JOB, [() => new Promise(() => {})], { env: { signal: c.signal } });")
    assert o["r"]["status"] == "stopped"


BACK = "globalThis.document.hidden = false; const N = Date.now(), t = line(jobs(2).map((j, i) => ({ ...j, status: i ? 'waiting' : 'working', beatAt: N - ago })), () => {}, { team }); t.A.ready = true; if (lease) t.m.set('settings/teamRun', { tab: 'other', until: N + lease }); await t.A.back(); clearTimeout(t.A.backT); return t.seen.order;"


@pytest.mark.parametrize("ago, team, lease, want", [(60_000, "{}", 0, ["j0", "j1"]), (3_600_000, "{}", 0, []), (60_000, "{ paused: true }", 0, []), (60_000, "{}", 60_000, [])])
def test_coming_back_carries_on_by_itself_unless_it_is_old_paused_or_open_elsewhere(ago, team, lease, want):
    assert go(f"const ago = {ago}, team = {team}, lease = {lease}; " + BACK) == want


def test_atlas_plans_from_the_page_that_is_already_there():
    o = go("const f = [{ name: 'bounce-bank.html', size: 14000 }, { name: 'bounce-bank-plan.md', size: 5 }]; return [T.about('Help finish Bounce Bank', f)?.name, T.about('make a card shop', f), T.atlasAsk({ words: 'x', look: { name: 'bounce-bank.html', text: 'CODE-HERE' } })];")
    assert o[0] == "bounce-bank.html" and o[1] is None and "CODE-HERE" in o[2]
