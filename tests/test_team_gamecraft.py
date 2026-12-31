"""What the Game studio knows (live/team/33-gamecraft.js): who is told what, and that the starter code they are given really runs."""
import pytest

from tests.team_js import NODE, run
from tests.test_team import CREW

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")
HELP = r"""
const G = CX.gamecraft, ask = (agent, x = {}, o = {}) => T.workAsk({ ...JOB, agent, ...x }, o);
const listen = {}, page = { addEventListener: (t, f) => (listen[t] ||= []).push(f), hidden: false }, cx = new Proxy({}, { get: (o, k) => k in o ? o[k] : () => {}, set: (o, k, v) => (o[k] = v, true) });
const cv = { style: {}, width: 1, height: 1, addEventListener: (t, f) => (listen['c:' + t] ||= []).push(f), getBoundingClientRect: () => ({ left: 10, top: 20, width: 240, height: 360 }), setPointerCapture() { throw new Error('no such pointer'); } };
"""


def go(body):
    return run(body, CREW + HELP)


def test_every_agent_in_the_game_studio_has_its_own_sheet_and_nobody_else_gets_one():
    o = go("""const g = T.AGENTS.filter(a => a.team === 'games').map(a => a.id), all = g.map(id => ask(id));
      return { missing: g.filter(id => !G.KNOW[id]), extra: Object.keys(G.KNOW).filter(id => !g.includes(id)), own: g.map((id, i) => all[i].includes(G.KNOW[id]) && all[i].includes(G.ALL) && g.filter(x => all[i].includes(G.KNOW[x])).length), size: Math.max(...g.map(id => (G.ALL + G.KNOW[id]).length)),
        others: T.AGENTS.filter(a => a.team !== 'games' && ask(a.id, { who: a.kind, title: 'A flyer', brief: 'A flyer' }).includes('GAME STUDIO KNOWS')).map(a => a.id), hole: /\\[object|: undefined|^undefined$/m.test(all.join('') + G.LEAD + G.PLAN) };""")
    assert o["missing"] == o["extra"] == o["others"] == [] and o["own"] == [1] * 7 and o["size"] < 7000 and not o["hole"]


def test_the_bug_fixer_learns_about_games_only_when_a_game_is_broken():
    o = go("return [ask('fixer', { title: 'Fix the ball game', brief: '' }), ask('fixer', { title: 'Fix the page', brief: '' }, { look: { name: 'x.html', text: '<canvas id=c>' } }), ask('fixer', { title: 'Fix my quote form', brief: '' })].map(x => x.includes('GAME STUDIO KNOWS'));")
    assert o == [True, True, False]


def test_the_director_plays_whole_games_and_atlas_plans_them():
    o = go("""const c = x => T.checkAsk({ ...JOB, agent: 'gameplay', ...x }, '', '').includes(G.LEAD), a = (words, look) => T.atlasAsk({ words, look }).includes(G.PLAN);
      return [c({}), c({ part: true }), c({ agent: 'levels', file: 'levels.js' }), c({ agent: 'pages' }), a('finish my game'), a('make a platformer'), a('plan a birthday game day'), a('board game night invite'), a('make a football game'), a('a flyer for my deck business'), a('finish it', { name: 'b.html', text: '<canvas>' })];""")
    assert o == [True, False, False, False, True, True, False, False, True, False, True]


def test_the_loop_keeps_the_same_speed_on_every_phone_and_survives_a_long_sleep():
    o = go("""const play = (hz, secs, jump) => { let t = 0, draws = 0, next, paused = 0; const raf = f => { next = f; };
        new Function('requestAnimationFrame', 'document', 'update', 'draw', 'pause', G.CODE.loop)(raf, page, d => { t += d; }, () => draws++, () => paused++);
        let now = 5000; next(now); t = 0; for (let i = 0; i < hz * secs; i++) next(now += 1000 / hz); const ran = t; if (jump) { t = 0; next(now += 600000); } return [+ran.toFixed(2), +t.toFixed(2)]; };
      return [play(30, 2), play(60, 2), play(120, 2), play(60, 1, true)[1]];""")
    assert all(abs(x[0] - 2) < 0.02 for x in o[:3]) and o[3] <= 0.11


def test_touch_lands_where_the_finger_is_and_a_blurry_or_tiny_screen_is_handled():
    o = go("""const got = []; new Function('cv', 'cx', 'W', 'H', 'window', 'addEventListener', 'press', 'move', 'release', 'cancel', G.CODE.screen)(cv, cx, 480, 720, { devicePixelRatio: 3 }, () => {}, (...a) => got.push(a), (...a) => got.push(a), (...a) => got.push(a), () => got.push('cancel'));
      listen['c:pointerdown'][0]({ clientX: 130, clientY: 200, pointerId: 1 }); listen['c:pointerup'][0]({ clientX: 250, clientY: 380 }); listen['c:pointercancel'][0]({}); return [got, cv.width, cv.height, cv.style.touchAction];""")
    assert o == [[[240, 360], [480, 720], "cancel"], 480, 720, "none"]


def test_a_saved_game_survives_new_fields_broken_text_and_no_storage():
    o = go("""const S = store => new Function('localStorage', G.CODE.save + '; S.coins += 1; save(); return S;')(store), box = v => ({ v, getItem() { return this.v; }, setItem(k, v) { this.v = v; } }), b = box('{"level":7,"coins":4}');
      const a = S(b); return [a.level, a.coins, a.mute, JSON.parse(b.v).coins, S(box('{oops')).level, S(box(null)).level, S({ getItem() { throw 1; }, setItem() { throw 1; } }).coins];""")
    assert o == [7, 5, False, 5, 1, 1, 1]


def test_sparks_end_and_never_pile_up():
    o = go("return new Function('cx', G.CODE.juice + `; for (let i = 0; i < 50; i++) burst(1, 1, 'red'); const most = bits.length; shake = 10; hold = .05; drawBits(cx); for (let i = 0; i < 120; i++) juice(1 / 120); return [most, bits.length, shake < .01, hold, cx.globalAlpha];`)(cx);")
    assert o == [200, 0, True, 0, 1]


def test_levels_are_the_same_for_everyone_and_come_in_waves():
    o = go("return new Function(G.CODE.levels + '\\n; const five = s => { const r = rng(s); return [r(), r(), r(), r(), r()]; }, all = Array.from({ length: 5000 }, (_, i) => hard(i + 1)); return [five(340), five(340), five(341), all.every(x => x >= 0 && x <= 1), all[0], all[19] > all[20], all[199] > all[99], all[99] > all[9]];')();")
    assert o[0] == o[1] != o[2] and o[3:] == [True, 0, True, True, True]


def test_sound_waits_for_a_finger_and_wakes_again_after_a_call():
    o = go("""const on = {}, made = []; let ctx; const param = () => ({ value: 0, setValueAtTime(v) { if (!(v > 0)) throw new Error('bad ' + v); }, exponentialRampToValueAtTime(v) { if (!(v > 0)) throw new Error('bad ' + v); } }), node = () => ({ gain: param(), frequency: param(), connect: x => x, start(s) { made.push(s); }, stop() {} });
      class AC { constructor() { ctx = this; this.state = 'suspended'; this.currentTime = 1; this.woke = 0; } createGain() { return node(); } createOscillator() { return node(); } createDynamicsCompressor() { return node(); } resume() { this.woke++; this.state = 'running'; return Promise.resolve(); } }
      const tone = new Function('window', 'addEventListener', G.CODE.sound + '; return tone;')({ AudioContext: AC }, (t, f) => { on[t] = f; }); tone(); const before = made.length, none = !ctx; on.pointerup(); tone({ f: 300, to: 0 }); const after = made.length; ctx.state = 'interrupted'; tone(); const asleep = made.length; on.touchend(); tone();
      const quiet = new Function('window', 'addEventListener', G.CODE.sound + '; wake(); tone(); return true;')({}, () => {}); return [none, before, after, asleep, made.length, ctx.woke, quiet];""")
    assert o == [True, 0, 1, 1, 2, 2, True]


def test_the_shop_sum_shows_the_waits_and_always_ends():
    o = go("return new Function(G.CODE.shop + `; const p = pace([{ name: 'Magnet', base: 25, max: 4 }, { name: 'Aim', base: 40, max: 3 }], r => 12 + r, 60); return [p.buys[0], p.own, p.left >= 0, pace([{ name: 'x', base: 5, max: 0 }], () => 100, 5).buys];`)();")
    assert o[0][0] <= 3 and o[1] == [4, 3] and o[2] is True and o[3] == []
