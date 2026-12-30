// 98-first.js: the owner's work goes first (v62).
// Every job is marked with whether it traces back to something the owner asked for: their own request, their answer, a
// playbook or schedule they started, and everything handed on, tested or fixed because of one. The runner takes the
// owner's answers first, then that work, and starts the app's own ideas (department backlogs, scouts, the Closer) only
// when none of it is running or ready. It also knows which files a job was told to save, so a run that stops without
// them is not called finished.
//
// Everything here is a plain function of its arguments; tests/test_live_first.py runs it in node.
const CX = window.CX = window.CX || {};
const F = CX.first = CX.first || {};
const src = t => String((t && t.source) || "");
const DIRECT = /^(owner|recipe|schedule)/;                      // a question a lead settles (chain, lead:) follows the job it was asked in, so it has no mark of its own
const PASSED = /^(?:agent|team|qa|qa-fix|myc):(.+)$/;           // handed over by a named agent

// The job a named agent was on when they handed this one over: running at that moment, or else their latest before it.
function giver(name, at, tasks) {
  const own = (tasks || []).filter(t => t && t.agent === name && (t.startedAt || 0) > 0 && t.startedAt <= at).sort((a, b) => b.startedAt - a.startedAt);
  return own.find(t => !t.finishedAt || t.finishedAt >= at) || own[0] || null;
}
F.mine = function mine(t, tasks, hop = 0) {
  if (!t) return false;
  if (typeof t.forOwner === "boolean") return t.forOwner;
  if (DIRECT.test(src(t))) return true;
  const m = PASSED.exec(src(t)); if (!m || hop > 6) return false;
  const p = giver(m[1], t.createdAt || 0, (tasks || []).filter(x => x !== t));
  return p ? F.mine(p, tasks, hop + 1) : false;
};
// the mark for a new job. parent = the job it comes from, when the caller knows it
F.from = (source, parent, tasks, at) => DIRECT.test(String(source || "")) || (parent ? F.mine(parent, tasks) : F.mine({ source, createdAt: at }, tasks));

F.rank = (t, tasks) => /^owner:(answer|approval)/.test(src(t)) ? 0 : F.mine(t, tasks) ? 1 : 2;
F.order = function order(list, tasks, prio) {
  const r = new Map((list || []).map(t => [t, F.rank(t, tasks)]));
  return [...(list || [])].sort((a, b) => r.get(a) - r.get(b) || (prio ? prio(a) - prio(b) : 0) || (a.createdAt || 0) - (b.createdAt || 0));
};
// The next job to start, or null when what is left should wait. how: { ready(t), prio(t), running: { agentId: true } }
F.next = function next(tasks, how) {
  const top = F.order((tasks || []).filter(how.ready), tasks, how.prio)[0]; if (!top) return null;
  if (F.rank(top, tasks) < 2) return top;
  return F.holding(tasks, how.running, how.now) ? null : top;
};
// The owner's work is running, here or on a page that closed. A closed page's job holds the app's ideas back until
// CX.steady puts it back in line (4 to 15 minutes); after 30 minutes without a sign of life it holds nothing.
F.holding = (tasks, running, now) => (tasks || []).some(t => t && t.status === "running" && ((running || {})[t.agentId] || (now || Date.now()) - Math.max(t.beatAt || 0, t.startedAt || 0) < 30 * 60e3) && F.mine(t, tasks));
// Time for the app's own ideas? Owner work stuck in line for over half a day (someone is paused) no longer blocks them.
F.spare = (tasks, now) => !(tasks || []).some(t => t && (t.status === "queued" || t.status === "running") && now - (t.createdAt || 0) < 12 * 3600e3 && F.mine(t, tasks));
const FITS = { trends: /\b(art|prints?|etsy|posters?|wall|crafts?|shopify|wallpapers?)\b/i, webscout: /\b(web|web ?sites?|sites?|landing|pages?)\b/i };
F.fits = (kind, mission) => !String(mission || "").trim() || !FITS[kind] || FITS[kind].test(mission);

/* ---------- the files a job was told to save ---------- */
const NAMED = /\b(?:save(?:_file)?|deliverable)\b:?[^.\n]{0,60}?\b([\w-]+\.(?:md|html?|js|json|csv|svg|txt|py|gd|tscn))\b/gi;
const BUILT = /\b(?:build|make(?! sure)|create|code|develop)\b[^.\n]{0,40}?\b([\w-]+\.(?:html?|js|py|gd|tscn))\b/gi;   // "Build bounce-bank.html: ..."
F.owed = prompt => [...new Set([NAMED, BUILT].flatMap(re => [...String(prompt || "").matchAll(re)]).map(m => m[1].toLowerCase()))].slice(0, 6);
const entries = idx => Object.values(idx || {}).filter(e => e && e.name);
F.unsaved = function unsaved(t, made, idx) {   // told to save, but not saved since the run began
  const have = new Set([...(made || [])].map(n => String(n).toLowerCase()));
  for (const e of entries(idx)) if ((e.createdAt || 0) >= (t.startedAt || t.createdAt || 0)) have.add(e.name.toLowerCase());
  return F.owed(t.prompt).filter(n => !have.has(n));
};
// Something the owner asked for has to be built (a page, a game, a program) and isn't saved yet: documents can wait for their check.
const CODE = /\.(html?|js|py|gd|tscn)$/i;
F.building = (tasks, idx, now) => { const have = new Set(entries(idx).map(e => e.name.toLowerCase()));
  return (tasks || []).some(t => t && (t.status === "queued" || t.status === "running") && (now || Date.now()) - (t.createdAt || 0) < 12 * 3600e3 && F.mine(t, tasks) && F.owed(t.prompt).some(n => CODE.test(n) && !have.has(n))); };
F.waitNote = function waitNote(t, idx) {   // a teammate saved this job's file while it waited in line
  if (!t || t.cont || t.fixOf || /^(owner:fix|qa)/.test(src(t))) return "";
  const own = F.owed(t.prompt), hit = entries(idx).filter(e => own.includes(e.name.toLowerCase()) && e.agent && e.agent !== t.agent && (e.createdAt || 0) > (t.createdAt || 0));
  return hit.length ? `WHILE THIS JOB WAITED, ${hit.map(e => `${e.agent} saved ${e.name}`).join(" and ")}. Open it first. If it already does what this job asks, say so in your report and stop. If not, build on it: don't start over.\n\n` : "";
};
