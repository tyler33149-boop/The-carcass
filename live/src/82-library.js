/* 82-library (v52): the Library desk. The Library teaches the crew how to do things and lends them tools.
   Through the skills tool (new actions, so no extra tool takes a slot in a run):
   - howto: "how do I ..." answered from the skill library, the Knowledge Core and the tools that do the job.
   - tools: what's in this run, what was left out (one call can carry only so many tools), and which abilities are off.
   - borrow / return: a library card keeps up to 6 left-out tools at the front of the agent's next runs.
     A tool behind an ability that's off can't be borrowed: the desk says to ask the owner with request_ability.
   - request (tool, why) (v53): ask for a tool the agent doesn't have. It goes to Wrench, the toolsmith, who finds the
     best way and proposes it in the owner's Approvals (propose_tool); nothing is switched on or connected without the
     owner. With no Wrench on the crew it goes straight to Approvals. Recent asks: agents/<id>.libraryRequests.
   - note(): one line in a run's prompt when tools were left out, so the agent knows why and where to get them.
   State: agents/<id>.libraryCard = { tools: [...], at }. Exports CX.library. Uses page globals (S, db, LIB_SKILLS,
   ABILITIES, TOOL_ABILITY, abilityOn, kbSearch, kbLine, post) only when called, and never throws into the page. */
(function () {
  "use strict";
  const CX = window.CX = window.CX || {};
  const LIB = CX.library = CX.library || {};
  const CARD = 6;
  const clip = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const nowMs = () => { try { return typeof now === "function" ? now() : Date.now(); } catch { return Date.now(); } };
  const words = s => String(s || "").toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  const STOP = new Set(["how", "the", "and", "for", "with", "can", "what", "does", "that", "this", "you", "your", "make", "get", "use", "from", "into", "one", "who", "why"]);
  LIB.CARD = CARD;

  // plain words people use for a job -> the tools that do it
  const TOOL_WORDS = {
    save_memory: "remember memory note notes recall later next time", read_memory: "remember memory notes recall",
    save_knowledge: "knowledge fact facts lesson share teach everyone core", ask_knowledge: "knowledge fact find ask question known",
    save_file: "file save write document draft drawing svg postcard", read_file: "file read open", edit_file: "edit change fix file",
    lint_file: "check lint proof file", list_files: "files list find", web_search: "web search research online google look",
    web_fetch: "web page read site url fetch", make_chart: "chart graph plot", make_sheet: "spreadsheet sheet excel table",
    make_doc: "word document docx report", make_deck: "slides deck powerpoint presentation pitch", calculate: "math maths calculate price margin",
    make_landing_page: "landing page website site html", run_code: "code test game script javascript python program",
    city_planner: "build city building statue road explore", delegate_task: "delegate hand team teammate help",
    team_status: "team queue busy", post_to_board: "board post share announce", read_board: "board read news",
    market: "store buy credits shop hire", deep_research: "deep research report", web_automation: "browser click form automate",
    make_captions: "captions subtitles srt video script", make_voiceover: "voice voiceover audio narration",
    drive_search: "drive google drive", drive_read: "drive read", save_to_drive: "drive save", video_keywords: "youtube keywords video",
    video_trending: "youtube trending video", portfolio_status: "portfolio paper trading", paper_trade: "paper trade stock",
  };
  const skills = () => { try { return LIB_SKILLS; } catch { return {}; } };
  const abilities = () => { try { return ABILITIES; } catch { return {}; } };
  const abilityFor = t => { try { return TOOL_ABILITY[t] || null; } catch { return null; } };
  const isOn = (a, k) => { try { return abilityOn(a, k); } catch { return true; } };
  LIB.cardOf = a => (Array.isArray(a?.libraryCard?.tools) ? a.libraryCard.tools.filter(x => typeof x === "string") : []);

  function score(qs, text) { const set = new Set(words(text)); return qs.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0); }
  LIB.toolsFor = function toolsFor(q) {
    const qs = words(q).filter(w => !STOP.has(w)); if (!qs.length) return [];
    return Object.entries(TOOL_WORDS).map(([t, s]) => [t, score(qs, s + " " + t.replace(/_/g, " "))]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]);
  };
  LIB.skillsFor = function skillsFor(q, n = 2) {
    const qs = words(q).filter(w => !STOP.has(w)); if (!qs.length) return [];
    return Object.entries(skills()).map(([k, v]) => [k, v, score(qs, `${k.replace(/-/g, " ")} ${k.replace(/-/g, " ")} ${v.n} ${v.n} ${v.c} ${v.d}`) * 3 + score(qs, v.t || "") * 0.2])
      .filter(x => x[2] >= 1).sort((a, b) => b[2] - a[2]).slice(0, n);
  };

  function where(t, ctx, agent) {   // where a tool stands for this agent right now
    if ((ctx.inRun || []).includes(t)) return "in your bag this run";
    if ((ctx.offered || []).includes(t)) return LIB.cardOf(agent).includes(t) ? "on your library card (it comes first next run)" : "yours, but left out of this run: borrow it with skills action borrow";
    const ab = abilityFor(t); if (ab && !isOn(agent, ab)) return `needs the ${abilities()[ab]?.label || ab} ability, which is off: ask the owner with request_ability (ability "${ab}")`;
    return "not available to you right now: ask for it with skills action request (tool, why)";
  }

  LIB.howto = function howto(agent, q, ctx = {}) {
    const out = [], sk = LIB.skillsFor(q), tl = LIB.toolsFor(q);
    if (sk.length) out.push("FROM THE SKILL LIBRARY:\n" + sk.map(([k, v]) => `- ${v.n} [${k}]: ${v.d}\n${clip(v.t || "", 900)}`).join("\n"));
    try { const hits = kbSearch(q, 3); if (hits.length) out.push("WHAT THE CREW HAS LEARNED:\n" + hits.map(kbLine).join("\n")); } catch {}
    if (tl.length) out.push("TOOLS FOR IT:\n" + tl.map(t => `- ${t}: ${where(t, ctx, agent)}`).join("\n"));
    if (!out.length) return `The Library has nothing on "${clip(q, 80)}" yet. Try other words, skills action list, or work it out and save the method for everyone with save_knowledge (topic starting "How to"). If the job needs a tool the crew doesn't have, ask for it with skills action request (tool, why).`;
    return `THE LIBRARY ON "${clip(q, 80)}":\n\n${out.join("\n\n")}\n\nIf you work out a better way, save it with save_knowledge (topic starting "How to") so the next person finds it here.`;
  };

  LIB.tools = function tools(agent, ctx = {}) {
    const inRun = ctx.inRun || [], left = (ctx.offered || []).filter(t => !inRun.includes(t)), card = LIB.cardOf(agent);
    const off = Object.entries(abilities()).filter(([k]) => !isOn(agent, k)).map(([k, v]) => `${k} (${v.label}: ${v.tools.join(", ")})`);
    return [`IN YOUR BAG THIS RUN (${inRun.length}): ${inRun.join(", ") || "none"}.`,
      left.length ? `LEFT OUT OF THIS RUN (one call can carry only so many tools): ${left.join(", ")}. Borrow up to ${CARD} with skills action borrow and they come first in your next runs.` : "Nothing was left out this run.",
      `YOUR LIBRARY CARD (${card.length}/${CARD}): ${card.join(", ") || "empty"}.${card.length >= CARD ? " Return one with skills action return before borrowing another." : ""}`,
      off.length ? `ABILITIES THAT ARE OFF FOR YOU: ${off.join("; ")}. If a job needs one, ask the owner with request_ability.` : "Every ability is on for you.",
      "MISSING A TOOL THE CREW DOESN'T HAVE? skills action request (tool, why): Wrench finds the best option and the owner approves it."].join("\n");
  };

  async function saveCard(agent, list) {
    const card = { tools: list, at: nowMs() };
    await db.doc("agents/" + agent.id).update({ libraryCard: card });
    agent.libraryCard = card; try { const m = S.agents.find(a => a.id === agent.id); if (m && m !== agent) m.libraryCard = card; } catch {}
  }
  LIB.borrow = async function borrow(agent, tool, ctx = {}) {
    const t = String(tool || "").trim().toLowerCase();
    if (!t) throw new Error("Say which tool: skills action tools lists them.");
    const card = LIB.cardOf(agent);
    if (card.includes(t)) return `${t} is already on your library card. It comes first in your next runs.`;
    if (!(ctx.offered || []).includes(t)) {
      const ab = abilityFor(t);
      if (ab && !isOn(agent, ab)) throw new Error(`${t} needs the ${abilities()[ab]?.label || ab} ability, which is off for you. Ask the owner with request_ability (ability "${ab}") and say what it's for.`);
      throw new Error(`The Library has no tool called ${t} for you. skills action tools lists what you can borrow.`);
    }
    if (card.length >= CARD) throw new Error(`Your card is full (${card.join(", ")}). Return one with skills action return first.`);
    await saveCard(agent, [...card, t]);
    try { await post(agent.name, `Borrowed ${t} from the Library for my next runs.`, "general"); } catch {}
    return `Borrowed ${t}. From your next run it comes first in your bag${(ctx.inRun || []).includes(t) ? " (you also have it now)" : ""}. Card: ${[...card, t].join(", ")}.`;
  };
  LIB.giveBack = async function giveBack(agent, tool) {
    const t = String(tool || "").trim().toLowerCase(), card = LIB.cardOf(agent);
    if (!card.includes(t)) throw new Error(`${t || "That"} isn't on your card. Your card: ${card.join(", ") || "empty"}.`);
    await saveCard(agent, card.filter(x => x !== t));
    return `Returned ${t}. Card: ${card.filter(x => x !== t).join(", ") || "empty"}.`;
  };

  // Asking for a tool the agent doesn't have. Pure part: what kind of ask it is, or why it isn't needed.
  const REQ_DAYS = 7, REQ_KEEP = 8;
  LIB.reqKind = function reqKind(agent, tool, why, ctx = {}, nowAt = nowMs()) {
    const t = String(tool || "").trim(), key = t.toLowerCase();
    if (t.length < 2) return { error: "Say which tool you need (a built-in tool name, or the app, connector or service)." };
    if (String(why || "").trim().length < 8) return { error: "Say what the tool is for: the job, and what you can't do without it." };
    if ((ctx.inRun || []).includes(key)) return { have: `You already have ${key} in this run. Use it.` };
    if ((ctx.offered || []).includes(key)) return { have: `${key} is already yours; it was left out of this run. Borrow it with skills action borrow so it comes first next run.` };
    const dup = (Array.isArray(agent?.libraryRequests) ? agent.libraryRequests : []).find(r => r && String(r.tool).toLowerCase() === key && nowAt - (r.at || 0) < REQ_DAYS * 86400e3);
    if (dup) return { have: `You already asked for ${t} (${new Date(dup.at).toISOString().slice(0, 10)}). It's with ${dup.to || "the owner"}; keep going with what you have.` };
    const ab = abilityFor(key);
    if (ab && !isOn(agent, ab)) return { tool: t, ability: ab, detail: `Built-in tool ${key}, behind the ${abilities()[ab]?.label || ab} ability, which is off for ${agent?.name || "this agent"}.` };
    if (ab) return { have: `${key} needs the ${abilities()[ab]?.label || ab} ability and it's on for you. Borrow it with skills action borrow.` };
    return { tool: t, ability: "other", detail: `New tool wanted: ${t}.` };
  };
  LIB.request = async function request(agent, tool, why, ctx = {}) {
    const k = LIB.reqKind(agent, tool, why, ctx);
    if (k.error) throw new Error(k.error);
    if (k.have) return k.have;
    const w = String(why).trim().slice(0, 400), detail = `${k.detail} What for: ${w}`;
    let to = "", src = "tooling:" + agent.name;
    const queued = (() => { try { return S.tasks.find(x => x.source === src && x.status === "queued"); } catch { return null; } })();
    if (queued) {   // Wrench already has a queued ask from this agent: add this one to it rather than lose it
      await db.doc("tasks/" + queued.id).update({ prompt: String(queued.prompt).slice(0, 16000) + `\n\nALSO FROM THE LIBRARY (${agent.name}): ${clip(detail, 500)}` });
      to = queued.agent || "Wrench";
    } else {
      let ws = null; try { ws = await toWrench(agent, w, k.detail + " (asked at the Library desk)"); } catch {}
      if (ws) to = ws.name;
      else {          // no toolsmith on the crew: straight to the owner's Approvals, as request_ability does
        const pend = (() => { try { return S.approvals.some(p => p.kind === "ability" && p.agentId === agent.id && p.ability === k.ability && p.status === "pending" && (k.ability !== "other" || String(p.details || "").includes(k.tool))); } catch { return false; } })();
        if (!pend) await db.collection("approvals").add({ agentId: agent.id, agent: agent.name, by: agent.name, kind: "ability", ability: k.ability,
          summary: k.ability === "other" ? `New tool wanted: ${clip(k.tool, 140)}` : `Switch on ${abilities()[k.ability]?.label || k.ability} for ${agent.name}`,
          details: `${w}\n\n${k.detail}\n\n(asked at the Library desk)`.slice(0, 2000), status: "pending", note: "", createdAt: nowMs() });
        to = "the owner's Approvals";
      }
    }
    const list = [...(Array.isArray(agent.libraryRequests) ? agent.libraryRequests : []), { tool: k.tool, why: clip(w, 200), at: nowMs(), to }].slice(-REQ_KEEP);
    await db.doc("agents/" + agent.id).update({ libraryRequests: list }).catch(() => {});
    agent.libraryRequests = list;
    try { await post(agent.name, `Asked the Library for a tool: ${clip(k.tool, 80)} (${clip(w, 120)}). It's with ${to}.`, "general"); } catch {}
    return `Asked for ${k.tool}. It's with ${to}${to === "the owner's Approvals" ? "" : ", who finds the best way to get it and asks the owner before anything is switched on or connected"}. Nothing is paid or signed up by the crew. Keep going with what you have now.`;
  };

  // the skills tool's new actions land here
  LIB.act = async function act(agent, a = {}, ctx = {}) {
    const log = ctx.logStep || (() => {});
    if (a.action === "howto") { const q = String(a.question || a.filter || "").trim(); if (!q) throw new Error("Ask a question: what do you want to know how to do?"); log(`asked the Library how to ${clip(q, 40)}`); return LIB.howto(agent, q, ctx); }
    if (a.action === "tools") { log("checked their tools at the Library"); return LIB.tools(agent, ctx); }
    if (a.action === "borrow") { const r = await LIB.borrow(agent, a.tool || a.id, ctx); log(`borrowed ${a.tool || a.id} from the Library`); return r; }
    if (a.action === "return") { const r = await LIB.giveBack(agent, a.tool || a.id); log(`returned ${a.tool || a.id} to the Library`); return r; }
    if (a.action === "request") { const r = await LIB.request(agent, a.tool || a.id, a.why || a.question, ctx); log(`asked the Library for ${clip(a.tool || a.id, 30)}`); return r; }
    throw new Error("Actions: list, read, howto, tools, borrow, return, request.");
  };

  // one line in a run's prompt when tools were left out
  LIB.note = function note(agent, offered = [], inRun = []) {
    const left = offered.filter(t => !inRun.includes(t)); if (!left.length) return "";
    return `\nLEFT OUT OF THIS RUN (one call can carry only ${inRun.length} tools): ${left.slice(0, 14).join(", ")}${left.length > 14 ? "…" : ""}. They aren't broken or off. If you need one, finish what you can, then borrow it at the Library (skills action borrow) so it comes first next run; skills action howto answers "how do I...".\n`;
  };
  // tools a run must keep: what its task names, then the agent's library card, then the Library desk itself
  LIB.must = function must(agent, offered = [], prompt = "") {
    const names = offered.map(t => t.name || t), p = String(prompt || "");
    const named = names.filter(n => new RegExp("\\b" + n + "\\b").test(p)).slice(0, 10);
    return [...new Set([...named, ...LIB.cardOf(agent).filter(t => names.includes(t)), ...(names.includes("skills") ? ["skills"] : [])])];
  };
})();
