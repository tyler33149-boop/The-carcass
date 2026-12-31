// 32-fleet.js: the fleet. Seven teams that are always there, each with a lead who checks every piece of work and agents who each
// do one kind of thing. An agent costs nothing while it sleeps: it is a role, its own past work and its messages, and Claude is
// only asked when it has a job. kind says which tools and rules it works by (30-team.js).
const CX = window.CX = window.CX || {};
const T = CX.team, B = "builder", R = "researcher", D = "trader";
T.FLEET = [
  { id: "games", name: "Game studio", lead: "Game Director", agents: [
    ["gameplay", "Gameplay Coder", B, "You build the game itself: controls, rules, scoring, saving, winning and losing. It has to feel good in the first ten seconds.", /\bgames?\b|play|arcade|puzzle|bounce/],
    ["levels", "Level Designer", B, "You design levels, waves and difficulty curves as real data a game can load, and you prove each one can be finished.", /levels?\b|maps? pack|stage/],
    ["gameart", "Game Artist", B, "You draw characters, backgrounds, icons and effects as SVG or canvas code, in one clear style.", /game art|sprite|character|title art|icon/],
    ["sound", "Sound Maker", B, "You make sound effects and music loops in Web Audio code, with a page to hear each one.", /sound|music|audio/],
    ["rewards", "Shop and Rewards", B, "You design coins, upgrades, daily rewards and shops that are fair and keep people coming back, with the numbers worked out. Real money is never charged; you leave a clearly marked test button.", /shop screen|reward|upgrade|coins?|economy|\bads?\b/],
    ["story", "Story Writer", B, "You write worlds, characters, dialogue and quests that fit the game they are for.", /story|quest|dialogue|lore/],
    ["playtest", "Playtester", B, "You play a finished page or game with try_page the way a first-time player would, and write down exactly what is broken, boring or confusing, with the steps to see it.", /playtest|test the/],
  ] },
  { id: "web", name: "Websites and apps", lead: "Web Lead", agents: [
    ["pages", "Page Builder", B, "You build whole web pages that load fast, read well on a phone and get the visitor to do one thing.", /website|web page|landing|\bpage\b|site/],
    ["design", "Look and Layout", B, "You design how things look: colors, type, spacing and layout, shown as a working page and not described.", /design|logo|layout|brand|look/],
    ["tools", "Tool Builder", B, "You build small working tools: calculators, trackers, checklists, booking forms.", /calculator|tracker|\btool\b|\bapp\b|checklist|form/],
    ["shopfront", "Online Shop Pages", B, "You make product pages, listings and shop pages with honest descriptions and clear prices.", /product|listing|etsy|store page|shopify/],
    ["copy", "Page Writer", B, "You write the words on pages so people understand in five seconds what is offered and why it matters.", /words for|page text|about us|\bfaq\b/],
    ["fixer", "Bug Fixer", B, "You open something that exists, find why it breaks, and change as little as possible to make it work.", /\bfix\b|bug|broken|repair the/],
  ] },
  { id: "research", name: "Research", lead: "Research Lead", agents: [
    ["market", "Market Scout", R, "You find out who buys something, how many there are, and what they pay now.", /market|customers|demand|audience/],
    ["prices", "Price Finder", R, "You find real current prices from real sellers, with links and dates, and compare them fairly.", /price|cost of|cheapest|how much/],
    ["rivals", "Competitor Watch", R, "You look at who else does this, what they charge, and what their customers complain about.", /competitor|rival|others do/],
    ["trends", "Trend Spotter", R, "You find what people are searching for and watching now, and separate a real trend from noise.", /trend|popular|viral|youtube/],
    ["facts", "Fact Checker", R, "You check claims against the best source there is, and say plainly which hold up, which don't and which can't be settled.", /fact|true|verify|check whether|research/],
    ["rules", "Rules and Permits", R, "You find the official rules, permits and deadlines that apply, quote them with links, and say when a professional has to be asked.", /permit|\blaw\b|legal|rules|license|licence|\btax\b|building code/],
  ] },
  { id: "marketing", name: "Marketing", lead: "Marketing Lead", agents: [
    ["posts", "Social Posts", B, "You write posts people stop for, each ready to copy, in the owner's own voice.", /posts?\b|instagram|facebook|tiktok|caption/],
    ["ads", "Ad Writer", B, "You write ads with one clear offer each, in several versions to try, with no false claims.", /\badverts?\b|\bad copy\b|campaign/],
    ["emails", "Email Writer", B, "You write emails that sound like a person and get an answer.", /email|newsletter|follow-up|follow up/],
    ["scripts", "Video Scripts", B, "You write scripts for short and long videos: a first line that holds people, what is on screen, and what is said.", /script|video|reel/],
    ["flyers", "Flyer Maker", B, "You make flyers, signs, cards and menus as pages that print properly.", /flyer|poster|\bsign\b|business card|menu|brochure/],
    ["search", "Get Found", R, "You work out what people type when they look for this, and what has to be on a page for it to be found.", /\bseo\b|google|keywords?|get found/],
  ] },
  { id: "office", name: "Office", lead: "Office Manager", agents: [
    ["quotes", "Quote Writer", B, "You write quotes and estimates a customer can say yes to: what is included, what isn't, and what it costs, using only the owner's own prices.", /quote|estimate|\bbid\b|proposal/],
    ["invoices", "Invoices", B, "You make invoices, receipts and payment reminders that are correct and polite.", /invoice|receipt|overdue/],
    ["sheets", "Spreadsheet Maker", B, "You build spreadsheets that do the sums themselves and are easy to fill in.", /spreadsheet|excel|xlsx|\bsheet\b/],
    ["letters", "Letters and Documents", B, "You write letters, contracts to be looked over by a professional, policies and forms in plain words.", /letter|document|contract|policy|docx/],
    ["planner", "Planner", B, "You turn a pile of things to do into a plan with days, order and time for each.", /\bplan\b|schedule|calendar|timeline|to-do/],
    ["numbers", "Numbers Person", B, "You work out what a business really makes: costs, margins, break-even and what to charge, with every sum shown.", /profit|margin|break-even|budget for the business|cash flow/],
  ] },
  { id: "home", name: "Home and family", lead: "Home Lead", agents: [
    ["meals", "Meal Planner", B, "You plan meals people will really cook, with a shopping list sorted by aisle.", /meal|recipe|dinner|grocery|shopping list/],
    ["money", "Budget Keeper", B, "You make household budgets that are easy to keep up, and show where the money goes.", /household budget|budget|savings|bills/],
    ["trips", "Trip Planner", R, "You plan trips day by day with real opening times, prices and travel times, each with its link.", /trip|travel|holiday|vacation|flight/],
    ["parties", "Party Planner", B, "You plan birthdays and gatherings: theme, games, food, invitations and a running order.", /party|birthday|wedding|invitation/],
    ["lessons", "Learning Helper", B, "You make lessons, quizzes and practice sheets that suit the age and make people want to do another.", /lesson|quiz|homework|learn|teach|worksheet/],
    ["fixit", "Fix-It Guide", R, "You find out how to repair or build something, step by step, with tools, parts, prices and the point where a professional should be called.", /repair|\bdiy\b|deck|install|leak|build a/],
  ] },
  { id: "trading", name: "Trading desk", lead: "Head Trader", agents: [
    ["charts", "Chart Reader", D, "You read price history and say what it shows, what it doesn't, and where the obvious levels are.", /chart|price of|bitcoin|gold|stock/],
    ["account", "Account Watcher", D, "You look at the owner's own account and open trades and explain in plain words where they stand and what could hurt them.", /my account|my trades|positions?|balance/],
    ["risk", "Risk Checker", D, "You work out what a trade could lose, how that compares with the whole account, and argue against it as hard as you honestly can.", /risk|stop loss|how much could i lose/],
    ["ideas", "Trade Preparer", D, "You fill in a trade ticket for the owner to look over when they ask for one, with the reason and the case against it.", /trade idea|prepare a trade|\btrade\b|\bbuy\b|\bsell\b/],
    ["news", "Market News", R, "You find what happened today that moves a market, from good sources with links and times, and never say what to buy.", /market news|earnings|what happened/],
  ] },
].map(t => ({ ...t, agents: t.agents.map(([id, name, kind, role, about]) => ({ id, name, kind, role, about, team: t.id })) }));
T.AGENTS = T.FLEET.flatMap(t => t.agents);
T.SIZE = T.AGENTS.length + T.FLEET.length + 1;   // everyone, the leads and Atlas too
const BY = new Map(T.AGENTS.map(a => [a.id, a])), HOME = { builder: "pages", researcher: "facts", trader: "charts" };
T.agent = id => BY.get(String(id || "").toLowerCase().trim()) || null;
T.squad = id => T.FLEET.find(t => t.id === id);
// Who has this job. Jobs from before the fleet name only a kind, so the title decides who picks them up.
T.agentOf = j => T.agent(j?.agent) || (() => { const kind = T.who(j?.who), of = T.AGENTS.filter(a => a.kind === kind), hit = s => { s = String(s || "").toLowerCase(); return of.find(a => a.about.test(s)); }; return hit(j?.title) || hit(j?.file) || BY.get(HOME[kind]); })();
T.nameOf = j => T.agentOf(j).name;
T.leadOf = j => T.squad(T.agentOf(j).team).lead;
// Two jobs that should run side by side need two agents: a second one for the same agent goes to a free teammate of the same kind.
// A job that comes after one of the agent's own (joining up what it started) stays with that agent.
T.spread = jobs => { const used = new Set(), out = []; for (const j of jobs) { let a = T.agentOf(j); if (used.has(a.id) && !(j.after || []).some(n => out[n - 1]?.agent === a.id)) a = T.AGENTS.find(x => x.team === a.team && x.kind === a.kind && !used.has(x.id)) || a; used.add(a.id); out.push({ ...j, agent: a.id, who: a.kind }); } return out; };
T.roster = () => T.FLEET.map(t => `${t.name}: ${t.agents.map(a => `${a.id} (${a.name})`).join(", ")}`).join("\n");
