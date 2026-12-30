// 35-week.js: the first week. A few questions, one plan, one yes. Each day has one thing to finish, started by one tap.
const CX = window.CX = window.CX || {};
const K = CX.core, T = CX.team, W = CX.week = {}, { str, text, list } = K, DAY = 864e5;
W.MAXQ = 6;
W.TOPICS = [
  { id: "want", q: "What do you want more of right now?", choices: ["Money", "Time", "Customers", "Something finished"] },
  { id: "have", q: "What do you already have to work with? A skill, a business, an idea, or nothing yet are all fine.", choices: [] },
  { id: "worth", q: "Picture the end of the week. What would you have in your hands that made it worth it?", choices: [] },
  { id: "never", q: "Is there anything you don't want us to do or touch?", choices: ["Nothing I can think of"] },
];
const said = talk => (talk || []).filter(x => x && x.q && x.a);
W.words = talk => said(talk).map(x => `${x.q}\n${x.a}`).join("\n\n").slice(0, 6000);
W.ask = (talk, left) => `You are Atlas. You are getting to know the new owner of a small team so you can plan a first week they'll be more than happy with. They could be anyone: a gamer with an idea, a tradesperson behind on quotes, a parent at home with an hour a day. Assume nothing they didn't say.

SO FAR
${said(talk).map(x => `You asked: ${x.q}\nThey said: ${x.a}`).join("\n") || "(nothing yet)"}

FIND OUT
- want: what they want more of, and the one thing behind it
- have: skills, business, idea, tools, and how much time they have
- worth: what they'd have to be holding at the end of the week
- never: what's off limits

One question at a time, built on what they just said, in everyday words, one or two short sentences. Go deeper where it decides what gets made: for a game, what the player does; for a trade, which jobs and what customers ask. Don't ask what they told you. If they're not sure, offer two or three real ideas as choices.
${left > 0 ? `You may ask ${left} more. Set question to null as soon as you know enough.` : "You've asked enough. Set question to null."}

Reply with JSON only: {"question": null or {"topic": "want, have, worth or never", "text": "...", "choices": ["up to 4 short answers, or none"]}}`;
W.parse = reply => { const o = K.json(reply); if (!o) return null; const q = K.obj(o.question); return { question: q && str(q.text) ? { topic: W.TOPICS.some(t => t.id === q.topic) ? q.topic : "have", text: str(q.text, 320), choices: list(q.choices, 4, 90) } : null }; };
// The next question, or null when it's time to plan. r is null when Claude couldn't be reached: the page asks its own.
W.next = (r, talk) => {
  const t = said(talk), asked = new Set(t.map(x => x.topic)), own = x => x && { topic: x.id, text: x.q, choices: x.choices }, never = W.TOPICS[3];
  if (!t.length) return own(W.TOPICS[0]);
  if (r?.question && t.length < W.MAXQ - (asked.has("never") ? 0 : 1) && !t.some(x => x.q === r.question.text)) return r.question;
  if (!r) return own(W.TOPICS.find(x => !asked.has(x.id))) || null;
  return asked.has("never") ? null : own(never);
};
W.planAsk = (talk, files, fix) => `You are Atlas. Plan the first seven days for this owner. They read it once and say yes. Every day ends with one finished thing they can open and use.

WHAT THE OWNER SAID, word for word:
${W.words(talk)}

THE TEAM: builder (makes games, pages, documents, spreadsheets, posts), researcher (finds facts with sources), trader (reads markets and explains; only if they asked about trading). They can't spend, publish, post or contact anyone; the owner does that, so give them everything ready to use.
FILES ALREADY HERE: ${files.slice(0, 40).map(f => f.name).join(", ") || "none"}

- One job a day, seven jobs. Each one is a whole useful thing, not a step, a plan about a plan or a report on progress.
- Day 1 must be something they can open and enjoy today. The thing they said would make the week worth it is ready by day 5. Days 6 and 7 make it better or put it to use.
- Later days build on files from earlier days: name them in the brief.
- Use only what they said. Put anything you decided for them in "assumed".
${fix ? `\nYOUR LAST PLAN COULDN'T BE USED: ${fix}\n` : ""}
Reply with JSON only:
{"heard": "what they want, in their own terms, 1 or 2 sentences", "goal": "what they'll have at the end of the week", "assumed": ["..."],
 "days": [{"who": "builder, researcher or trader", "title": "what they get, up to 8 words", "brief": "...", "file": "name.html", "done": ["2 to 4 things they could check themselves"], "you": "what the owner does that day, or empty"}]}`;
W.parsePlan = reply => {
  const o = K.json(reply); if (!o) return { bad: "It wasn't JSON." };
  const days = (Array.isArray(o.days) ? o.days : []).filter(d => K.obj(d) && str(d.title)).slice(0, 7).map(d => ({ who: T.who(d.who), title: str(d.title, 90), brief: text(d.brief, 2500) || str(d.title, 90), file: str(d.file, 80), done: list(d.done, 4, 240), you: str(d.you, 240) }));
  if (days.length < 7) return { bad: `It has ${days.length} days. Give all seven, each with a title and a brief.` };
  if (days.some(d => !d.done.length)) return { bad: "Every day needs a done list." };
  return { heard: str(o.heard, 500), goal: str(o.goal, 400), assumed: list(o.assumed, 5, 300), days };
};
W.jobs = (plan, talk, now = Date.now()) => plan.days.map((d, i) => ({ who: d.who, title: d.title, brief: d.brief, file: d.file, done: d.done, you: d.you, assumed: plan.assumed, words: W.words(talk), team: "Your first week", from: "week-" + now, day: i + 1, due: i ? K.dayStart(now + i * DAY) : 0, order: now + i }));
W.reviewText = jobs => { const w = jobs.filter(j => j.day), d = w.filter(j => j.status === "done"); return w.length && w.every(j => !T.OPEN.includes(j.status) && j.status !== "asking") ? `Your first week is over: ${d.length} of ${w.length} things finished. Tell me what was worth it and what wasn't, and I'll plan the next one around that.` : ""; };
