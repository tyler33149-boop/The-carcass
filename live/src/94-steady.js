// 94-steady.js: steady runs (v61). A job that is waiting keeps its place while the page is closed, a job that is cut off
// continues from what it had done, and a dropped connection is tried again after 1, 3 and 8 minutes.
// While a job runs it saves a heartbeat (beatAt), its last steps (trail) and the end of its text (partial) on its own
// record. A running job whose heartbeat stopped has lost its page: sweep() puts it back in line, on this or any other
// open page. The job's prompt is never changed, so the duplicate checks still recognise it.
const CX = window.CX = window.CX || {};
const K = CX.steady = CX.steady || {};
const MIN = 60e3, HOUR = 3600e3;
K.BEAT = 30e3; K.LOST = 4 * MIN; K.LOST_OLD = 15 * MIN; K.MAX_CUTS = 4; K.MAX_ALL = 12;
const WAITS = [1 * MIN, 3 * MIN, 8 * MIN];
// Work that is only worth doing near the time it was asked for.
const TIMELY = /^(trends|curiosity|wander|expedition|autopilot|avenues|schedule|studio)/;

// Why a job that waited `hrs` hours shouldn't run any more, or null.
K.staleWhy = function staleWhy(t, hrs) {
  if (TIMELY.test(String((t && t.source) || ""))) return hrs >= 24 ? `it was only useful at the time, ${Math.round(hrs)} hours ago` : null;
  return hrs >= 14 * 24 ? `it waited ${Math.round(hrs / 24)} days` : null;
};
// How long to wait before trying again after a dropped connection, or null when it has had its three tries.
K.retryIn = t => { const n = Number(t && t.retries) || (t && t.retried ? 1 : 0); return n < WAITS.length ? WAITS[n] : null; };
// left: what this browser wrote down when its page closed or was put away: { at, ids, hard }. A closed page isn't coming back, so
// its jobs carry on at once. One that was only put away may still be working: its next heartbeat says so.
K.orphan = function orphan(t, now, left) {
  if (!t || t.status !== "running") return false;
  const began = t.startedAt || t.createdAt || 0, beat = (t.beatAt || 0) >= began ? t.beatAt : 0;   // an older run's heartbeat doesn't count
  for (const l of left || []) if ((l.ids || []).includes(t.id) && Math.max(began, beat) <= l.at + 1500 && now - l.at > (l.hard ? 0 : 75e3)) return true;
  return beat ? now - beat > K.LOST : now - began > K.LOST_OLD;
};
K.requeue = function requeue(t, why, now) {
  const o = t || {}, saves = Number(o.saves) || 0, grew = saves > (Number(o.cutSaves) || 0);   // it saved something since the last cut: that is progress, so the count starts again
  const n = grew ? 1 : (Number(o.resumeN) || 0) + 1, cuts = (Number(o.cuts) || Number(o.resumeN) || 0) + 1;
  if (n >= K.MAX_CUTS || cuts >= K.MAX_ALL) return { status: "error", resumeN: n, cuts, finishedAt: now, result: `[This job was cut off ${cuts} times, so it stopped. What it saved is kept. Try it again as smaller jobs.]` };
  return { status: "queued", resumeN: n, cuts, cutSaves: saves, note: `interrupted (${why}), will continue where it stopped` };
};
K.addStep = function addStep(trail, step) {
  const s = String(step || "").replace(/\s+/g, " ").trim().slice(0, 160), list = [...(trail || [])];
  return !s || list[list.length - 1] === s ? list : [...list, s].slice(-20);
};
K.resumeNote = function resumeNote(t) {
  if (!t || !(t.resumeN || t.retries || (t.paused && (t.trail || []).length))) return "";
  const steps = (t.trail || []).map(s => `- ${s}`).join("\n");
  return `YOU ALREADY STARTED THIS JOB and were cut off. Don't start over.\n${steps ? `Steps you finished:\n${steps}\n` : ""}${t.partial ? `The end of what you had written:\n${t.partial}\n` : ""}Open any file you saved, check it, then do only what is left.\n\n`;
};

// A long build is saved rough first, so a cut-off run costs minutes. owed = the files the job was told to save (CX.first.owed)
const MADE = /\.(html?|js|py|gd|tscn)$/i, BUILD = /\b(build|make|create|code|program|develop)\b[^.\n]{0,80}\b(game|app|web ?site|web ?page|landing page|calculator|prototype|tool)\b/i;
K.draftNote = function draftNote(t, owed) {
  if (!t || t.fixOf || t.chain || /^(qa|qa-fix|chain|lead|owner:answer|relay|autopilot|curiosity|wander|expedition)/.test(String(t.source || ""))) return "";
  const file = (owed || []).find(n => MADE.test(n)), p = String(t.prompt || ""); if (!file && !BUILD.test(p)) return "";
  return `SAVE A ROUGH VERSION FIRST. A run can be cut off at any time, and only saved files survive.
1. Your first save is a small version of ${file || "it"} that already works, under about 250 lines. Make it before any research or notes this job doesn't need.
2. Then improve it in steps with edit_file, one part at a time. Every saved version must work.
Never write the whole thing in one go.\n\n`;
};

/* ---------- glue ---------- */
const LEFT = "carcass.left.v1", ME = Math.random().toString(36).slice(2, 10);
const leftAll = () => { try { return JSON.parse(localStorage.getItem(LEFT)) || {}; } catch { return {}; } };
K.leave = function leave(hard) {   // closing, or put away. hard = null: back again
  try { const all = leftAll(), ids = Object.keys(runs), day = Date.now() - 24 * HOUR; for (const k of Object.keys(all)) if (!(all[k].at > day)) delete all[k];
    if (hard === null || !ids.length) delete all[ME]; else if (!(all[ME] && all[ME].hard)) all[ME] = { at: Date.now(), ids, hard: !!hard };   // a closing page is also hidden right after
    localStorage.setItem(LEFT, JSON.stringify(all)); } catch {}
};
const runs = {};   // taskId -> { trail, text, sent, at }
K.begin = function begin(t) { runs[t.id] = { trail: [...(t.trail || [])], text: "", sent: "", at: 0, saves: Number(t.saves) || 0 }; K.beat(t.id, true); };
K.step = function step(id, s) { const r = runs[id]; if (!r) return; r.trail = K.addStep(r.trail, s); if (/^(saved|edited|delivered)/i.test(s) && !/^saved a memory/i.test(s)) r.saves++; if (/^(saved|edited|delivered)/i.test(s)) K.beat(id, true); };
K.text = (id, s) => { if (runs[id]) runs[id].text = String(s || ""); };
K.end = id => { delete runs[id]; };
K.beat = function beat(id, force) {
  const r = runs[id]; if (!r) return; const now = Date.now();
  if (!force && now - r.at < K.BEAT) return;
  r.at = now;
  try { db.doc("tasks/" + id).update({ beatAt: now, trail: r.trail, saves: r.saves, partial: r.text.slice(-1200) }).catch(() => {}); } catch {}
};
K.sweep = async function sweep() {
  let st = null, base = null; try { st = S; base = db; } catch { return 0; }
  if (!st || !base || !st.loaded || st.canWrite === false) return 0;
  let n = 0; const now = Date.now(), all = leftAll(), left = Object.keys(all).filter(k => k !== ME).map(k => all[k]);
  for (const t of st.tasks || []) {
    if (runs[t.id] || !K.orphan(t, now, left)) continue;
    try { if (CX.cloud && CX.cloud.cloudHeld && CX.cloud.cloudHeld(t, now)) continue; } catch {}   // the cloud shift is working on it
    try {
      const fresh = await base.doc("tasks/" + t.id).get(); const cur = fresh.exists ? { id: t.id, ...fresh.data() } : null;
      if (!K.orphan(cur, now, left)) continue;   // another page took it, or it finished
      await base.doc("tasks/" + t.id).update(K.requeue(cur, "the page closed", now)); n++;
    } catch {}
  }
  if (n) try { if (AUTO.on && sample && !RUN.active) flow(0); } catch {}
  return n;
};
K.start = function start() {
  if (K._timer) return;
  K.sweep(); setInterval(() => { for (const id of Object.keys(runs)) K.beat(id); }, 10e3); K._timer = setInterval(() => K.sweep(), 15e3);
  addEventListener("pagehide", e => K.leave(!e.persisted)); addEventListener("pageshow", () => K.leave(null));
  document.addEventListener("visibilitychange", () => K.leave(document.visibilityState === "hidden" ? false : null));
};
