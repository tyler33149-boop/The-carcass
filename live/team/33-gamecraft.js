// 33-gamecraft.js: what the Game studio knows about making games. Each agent gets the shared rules and the sheet for its own job, the
// Game Director gets a play-through list, and Atlas gets what a shared plan for a game has to hold. The starter code is run for real in
// the tests, so nobody copies something broken. Numbers here are places to start; playing it decides.
const CX = window.CX = window.CX || {};
const T = CX.team, G = CX.gamecraft = {};
G.CODE = {
  loop: String.raw`const STEP = 1 / 120; let last = 0, acc = 0, paused = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, now - last) / 1000); last = now; if (paused) return;
  for (acc += dt; acc >= STEP; acc -= STEP) update(STEP);
  draw();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
requestAnimationFrame(frame);`,
  screen: String.raw`function fit() {   // sharp on every screen; the game always thinks it is W by H
  const r = cv.getBoundingClientRect(), k = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.max(1, Math.round(r.width * k)); cv.height = Math.max(1, Math.round(r.height * k));
  cx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
}
addEventListener("resize", fit); fit();
const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
cv.style.touchAction = "none";
cv.addEventListener("pointerdown", e => { try { cv.setPointerCapture(e.pointerId); } catch {} press(...at(e)); });
cv.addEventListener("pointermove", e => move(...at(e)));
cv.addEventListener("pointerup", e => release(...at(e)));
cv.addEventListener("pointercancel", () => cancel());`,
  save: String.raw`const KEY = "my-game", fresh = () => ({ v: 1, level: 1, coins: 0, best: {}, mute: false });
let S = fresh(); try { S = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };`,
  handle: String.raw`window.__play = {   // lets the Playtester and the Game Director reach any moment through the real rules
  state: () => ({ screen, level: S.level, score, coins: S.coins }),
  start: n => start(n),
  step: seconds => { for (let i = 0; i < seconds / STEP; i++) update(STEP); draw(); },
};`,
  juice: String.raw`let shake = 0, hold = 0; const bits = [];
function burst(x, y, color, n = 12) {
  for (let i = 0; i < n && bits.length < 200; i++) { const a = Math.random() * 6.283, s = 60 + Math.random() * 200; bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5, color }); }
}
function juice(dt) {   // call once per update; while hold is above 0 the game itself stands still
  hold = Math.max(0, hold - dt); shake *= Math.exp(-10 * dt);
  for (let i = bits.length; i--;) { const b = bits[i]; b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 500 * dt; if ((b.life -= dt) <= 0) bits.splice(i, 1); }
}
function drawBits(cx) { for (const b of bits) { cx.globalAlpha = Math.max(0, b.life * 2); cx.fillStyle = b.color; cx.fillRect(b.x - 3, b.y - 3, 6, 6); } cx.globalAlpha = 1; }`,
  levels: String.raw`const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hard = n => Math.max(0, Math.min(1, 0.95 * (1 - Math.exp(-n / 120)) + (n % 10 === 0 ? 0.05 : (n % 10) * 0.005 - 0.03)));   // 0 easy to 1 hard, a peak every tenth, then a rest`,
  sound: String.raw`let ac = null, out = null, muted = false;
function wake() {
  if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; ac = new A(); out = ac.createGain(); out.gain.value = 0.6; out.connect(ac.createDynamicsCompressor()).connect(ac.destination); }
  if (ac.state !== "running") ac.resume().catch(() => {});
}
for (const t of ["pointerup", "touchend", "keydown"]) addEventListener(t, wake, { passive: true });
function tone({ f = 440, to = f, t = 0.12, type = "triangle", v = 0.25, at = 0 } = {}) {
  if (!ac || muted || ac.state !== "running") return;
  const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(f, s); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), s + t);
  g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(v, s + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, s + t);
  o.connect(g).connect(out); o.start(s); o.stop(s + t + 0.02);
}`,
  shop: String.raw`const cost = (base, owned) => Math.round(base * 1.35 ** owned);
function pace(items, perRound, rounds) {   // buys the cheapest thing whenever it can; the gaps between buys are what the player feels
  const own = items.map(() => 0), buys = []; let coins = 0;
  for (let r = 1; r <= rounds; r++) {
    coins += perRound(r, own);
    for (;;) { const i = items.map((x, i) => [cost(x.base, own[i]), i]).filter(([c, i]) => own[i] < items[i].max && c <= coins).sort((a, b) => a[0] - b[0])[0]?.[1]; if (i === undefined) break; coins -= cost(items[i].base, own[i]++); buys.push([r, items[i].name]); }
  }
  return { buys, own, left: coins };
}`,
  play: String.raw`const cv = document.querySelector("canvas"), wait = ms => new Promise(r => setTimeout(r, ms));
const touch = (type, x, y) => { const r = cv.getBoundingClientRect(); cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "touch", isPrimary: true, clientX: r.left + r.width * x, clientY: r.top + r.height * y })); };
const drag = async (x1, y1, x2, y2) => { touch("pointerdown", x1, y1); for (let i = 1; i <= 8; i++) { touch("pointermove", x1 + (x2 - x1) * i / 8, y1 + (y2 - y1) * i / 8); await wait(16); } touch("pointerup", x2, y2); };   // 0 to 1 across the canvas`,
};
const C = G.CODE, code = (say, ...k) => `${say}\n${k.map(x => C[x]).join("\n")}`;

G.ALL = `WHAT THE GAME STUDIO KNOWS. The owner's words and the shared plan win over all of this. Use what suits this game: a quiz needs no physics.
- One thing to do, over and over, that feels good by itself. Get that right before adding anything. If it's dull with plain squares, art won't save it.
- Playing within five seconds of opening, on level 1, with no wall of text. Teach by doing: one short hint where the finger goes, gone after the first right move.
- Every touch is answered at once, in the same frame, by something seen. Sound comes on top: many phones are on silent.
- When someone loses, they can see why and it was their doing. Trying again takes one tap and under a second.
- Colors never carry meaning alone. Text is at least 16 px. Buttons are at least 44 px and clear of the notch and the bottom bar.
- Keep what already works in the owner's game, saved progress included. Better, not different.`;

G.KNOW = {
  gameplay: `HOW YOU BUILD A GAME THAT FEELS GOOD
- Keep three things apart: the rules (update), the picture (draw) and the screens (start, playing, paused, won, lost, shop). One variable says which screen is on, and one function changes it. Every screen has a way in and a way out.
- Move by time, never by frame: phones run at 30, 60 or 120. Fixed small steps also stop fast things from going through walls.
- Make the way you control it forgiving: hit areas bigger than the picture, a tap that comes a tenth of a second early or late still counts, the finger never covers what matters.
- A win or a loss is decided in one place. After every shot or move, ask: can they still win? If not, say so, and never leave them stuck. A round that ends on the first mistake with no way back feels broken.
- Important hits get two or three of these, small ones get one: a 40 to 80 ms stop, a flash, a little shake, a burst, a stretch. Turn shake and flashes off for prefers-reduced-motion.
- Pause when the page is hidden. Save after every round, never in the middle of a frame. Don't make new objects by the hundred each frame.
${code("Start from this. It has been tried. Write your own update, draw, pause, press, move, release, cancel and start:", "loop", "screen", "save", "juice")}
${code("Always include this handle, tied to the game's real functions:", "handle")}`,
  levels: `HOW YOU MAKE LEVELS PEOPLE KEEP PLAYING
- Levels 1 to 3 can't really be lost and each teaches one thing. Bring in one new idea about every five to ten levels: first alone and safe, then with a twist, then mixed with the old ones.
- Hard goes up like waves, not a ramp: a few that climb, one peak, then an easy one with a reward. After the climb levels off, change the ideas and the mix, not just the numbers.
- For hundreds or thousands of levels, make them from the level number with a fixed random seed, so level 340 is the same for everyone and nothing has to be stored. Hand-make the first ten.
- Prove every level can be won. Best: build it backwards from a winning move and keep that move as the answer. Otherwise write a solver that plays by the game's own rules. Run levels 1 to 300 and a few far ones with run_code, count any that fail, and fix them. Never say "all can be won" about ones you didn't run.
- Making one must be quick: well under a tenth of a second on a phone. Give the search a limit and an easier level to fall back on, never an endless loop.
${code("Start from this:", "levels")}`,
  gameart: `HOW YOU MAKE IT LOOK LIKE ONE GAME
- Choose first and write it at the top of your file: 5 or 6 colors, one outline width, one light direction, one corner roundness. Everything follows it.
- What matters most stands out most: player, then dangers, then rewards, then the background. The background is duller, darker or softer. Squint: can you still find the player?
- Tell things apart by shape: rewards round, dangers spiky, buttons raised. It has to read at 24 px on a phone.
- Nothing stands dead still: a slow breath, a blink, a coin that turns. Move it by the time you're given, not by counting frames.
- Each drawing is one function that takes the canvas, a place, a size and the time, and puts the canvas back as it was (save, then restore). Draw costly things once to a spare canvas and copy them; shadowBlur on many things makes phones crawl.
- Only your own art. Never copy a known character, logo or another game's look. Make one page or view that shows every piece side by side, and look at it.`,
  sound: `HOW YOU MAKE SOUND THAT WORKS ON A PHONE
- A phone plays nothing until the player has lifted a finger or pressed a key once. Touching down isn't enough on an iPhone. After a call or a locked screen it has to be woken again, so wake it on every touch.
- Each action has its own sound. Good things go up in pitch, bad things go down, and a run of good things climbs a step each time. Change the pitch of repeats by a few percent so they don't grate.
- Most sounds last 50 to 200 ms, winning up to one second. Start and end each one softly or it clicks. Loud is for rare things only.
- Music sits well under the effects, loops with no gap and is timed by the audio clock, never by setInterval alone. Have a mute button that is remembered. Go quiet when the page is hidden.
- You can't hear it. Say so, and check what you can: every name plays without an error, before the first touch too.
${code("Start from this:", "sound")}`,
  rewards: `HOW YOU MAKE REWARDS PEOPLE LIKE
- First work out what a round pays, for a weak player and a good one. Then set prices. The first thing to buy comes within about three rounds; after that each wait gets a little longer, and no wait doubles.
- Every upgrade is felt on the very next round and says in numbers what it does: "Magnet: pulls coins from 40 to 60". Mix things that help with things that are only fun to have.
- Losing still pays a little. Coming back pays, missing a day costs nothing.
- Play it through with numbers before you say it's balanced: use run_code, show the table, and look for the wall where nothing can be bought, and for coins with nothing left to spend them on.
- Fair always: no fake countdowns, no hidden odds, no begging, no paying to get past a level made too hard on purpose. Real money is never charged. A test ad says it is a test, can be closed, and pays once.
- Never let coins go below zero, a purchase count twice on a double tap, or a saved game lose what was bought.
${code("Start from this, and change the numbers until the waits feel right:", "shop")}`,
  story: `HOW YOU WRITE FOR A GAME
- People came to play. One or two short lines at a time, always skippable, never in the middle of the action. Say it in the world where you can, not in a box.
- Who are you, what do you want, what's in the way: all of it within the first minute, in under 30 words.
- Give each character one want and one way of talking, so you could tell who is speaking with the names covered.
- Tie the story to what the player does. Every few levels something changes that they can see.
- Hand it over as data the game can load: an id, who speaks, the words, and when it plays. Keep a line under about 90 characters so it fits a phone. It has to suit the age it is for.`,
  playtest: `HOW YOU PLAY-TEST
- Play it five ways: first time and knowing nothing; losing on purpose; winning; tapping fast and everywhere, buttons twice; leaving halfway and coming back.
- Use real touches on the game itself. If window.__play is there, use state() to see where you are, start(n) to reach a level and step(seconds) to move time along. Also play at least one round to its end by touch alone.
- Check each screen has a way in and a way out, that the score, coins and level are right after a win and after a loss, and that progress is still there after saving.
- Write down what you did, what you expected and what happened, worst first: can't go on, wrong, confusing, dull. Say what is good as well. If you couldn't try something, say so. You can't feel fun or hear sound, so never claim either.
${code("Use this inside the steps of try_page (they may use await):", "play")}`,
};

G.LEAD = `HOW YOU PLAY A GAME BEFORE YOU PASS IT. Real touches in try_page, and window.__play if it's there (state, start, step).
1. Open it: can you play within five seconds, and is it clear what to do?
2. Do the main thing once. Does it answer at once?
3. Lose on purpose. Do you see why, and does one tap start again?
4. Win. Does the next level come, and are the score and coins right?
5. Go to every screen and back: shop, mute, pause, levels, whatever the owner asked for. Buy something. Does it change the next round?
6. Try levels 1, 2, 10 and a far one. Can each be won?
7. Is every part the owner asked for really used in the game, not just loaded?
Broken, missing, stuck or unfair is a fix. Something the owner never asked for is not. What you couldn't try is "unsure".
${C.play}`;

G.PLAN = `
A GOOD PLAN FOR A GAME also says in "fit": the one thing the player does over and over; the size the game thinks in (such as 480 by 720); every screen and who makes it; what one level looks like as data; how each part is called, such as GameLevels.get(n), GameArt.ball(cx, x, y, size, time), GameSound.play(name) with the full list of names, GameShop.items and GameShop.buy(id, save); the names in the saved game; and that the core sets window.__play with state(), start(n) and step(seconds) for testing. The last job's "done" covers a win, a loss, trying again and every screen the owner named.
`;

const GAME = /\b(video ?)?games?\b|\barcade\b|\bplatformer\b|\brpg\b/i, PARTY = /\b(party|birthday|wedding|drinking|lawn|yard) games?\b|\bgames? (night|day)\b/i;
G.isGame = (words, look) => /<canvas\b/i.test(look?.text || "") || (GAME.test(words || "") && !PARTY.test(words || ""));
// What this job's agent is told: everyone in the Game studio, and the Bug Fixer when what's broken is a game.
G.forJob = (job, look) => { const a = T.agentOf(job); if (a.team === "games") return `\n${G.ALL}\n\n${G.KNOW[a.id]}\n`; return a.id === "fixer" && G.isGame(`${job.title} ${job.brief || ""}`, look) ? `\n${G.ALL}\n` : ""; };
G.forLead = job => T.agentOf(job).team === "games" && /\.html?$/i.test(job.file || "") && !job.part ? `\n${G.LEAD}\n` : "";
