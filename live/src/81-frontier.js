/* 81-frontier (v51): an evolving world beyond the city.
   - A world clock: world days, four seasons of 7 days, a year of 28, daily weather and (most days) a world event.
   - The Frontier: a 9 x 9 map of regions around the city, hidden in fog. Expeditions (a small AI run, like a wander)
     chart one region each: a made-up place with a real subject behind it (geology, stars, tides, history, ...). The
     agent learns ONE real thing, saves it to the Knowledge Core, makes a map or drawing and reports a "Discovery:".
   - Every find (expeditions, wanders, curious breaks) adds to one of seven fields of knowledge. The world grows through
     eras as the finds add up, and each field unlocks wonders that get built in the 3D city by themselves.
   - Every run sees the world in its WHERE YOU ARE line (season, weather, today's event, the era, the frontier).
   State: settings/world (shared). Expeditions a day: owner's choice (default 3). Points only, never money.
   Exports CX.frontier. Uses page globals (S, db, addTask, post, freePlots, cityObstacles, overlaps, BUILD_KINDS ...)
   only when called, and never throws into the page. */
(function () {
  "use strict";
  const CX = window.CX = window.CX || {};
  const F = CX.frontier = CX.frontier || {};
  const N = 9, MID = 4, DAY = 864e5;
  const H = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clip = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const say = m => { try { toast(m); } catch { console.log(m); } };
  const pg = () => { try { return { S, db, can: !!(S && S.canWrite && db) }; } catch { return { S: null, db: null, can: false }; } };
  const nowMs = () => { try { return typeof now === "function" ? now() : Date.now(); } catch { return Date.now(); } };
  const hash = (...p) => { let h = 2166136261; const s = p.join("|"); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };
  const pick = (arr, r) => arr[Math.floor(r * arr.length) % arr.length];

  /* ---------- the world's content ---------- */
  const FIELDS = {
    nature: { name: "Nature", col: "#4caf50" }, earth: { name: "Earth", col: "#b07a4a" }, sky: { name: "Sky", col: "#7c8cf8" },
    sea: { name: "Sea", col: "#38bdf8" }, history: { name: "History", col: "#d6b25e" }, craft: { name: "Craft", col: "#f97316" }, people: { name: "People", col: "#e879a6" },
  };
  const BIOMES = {
    forest: { name: "forest", field: "nature", col: "#2f7d4a", words: ["Wood", "Grove", "Thicket", "Weald"], study: "how forests work: fungal networks, tree rings, the animals that live in them" },
    meadow: { name: "meadow", field: "nature", col: "#8bc34a", words: ["Meadow", "Downs", "Plains", "Fields"], study: "grasslands, pollinators and wildflowers, and why prairies burn and come back" },
    marsh: { name: "marsh", field: "nature", col: "#5f8a6b", words: ["Fen", "Mire", "Bog", "Marsh"], study: "wetlands: peat, carnivorous plants, migrating birds and how marshes clean water" },
    mountain: { name: "mountains", field: "earth", col: "#8d8f99", words: ["Peaks", "Crag", "Ridge", "Spires"], study: "how mountains form, plate tectonics, glaciers and the minerals found in rock" },
    canyon: { name: "canyon", field: "earth", col: "#c26a3d", words: ["Gorge", "Canyon", "Rift", "Gulch"], study: "erosion, rock layers as a record of time, and fossils" },
    volcano: { name: "volcanic land", field: "earth", col: "#7a2e2e", words: ["Caldera", "Ashlands", "Cinders", "Firemount"], study: "volcanoes, lava types, geysers and the new land they make" },
    caves: { name: "caves", field: "earth", col: "#4b4453", words: ["Hollows", "Caverns", "Deeps", "Grottos"], study: "caves: stalactites, cave life that never sees light, and old cave paintings" },
    coast: { name: "coast", field: "sea", col: "#e2c98f", words: ["Shore", "Cove", "Strand", "Bay"], study: "tides and the moon, tide pools, shells and how coastlines change" },
    reef: { name: "reef", field: "sea", col: "#2bb3b1", words: ["Shoals", "Reef", "Lagoon", "Atoll"], study: "coral reefs, bioluminescence, deep-sea life and ocean currents" },
    tundra: { name: "tundra", field: "sky", col: "#cfe3ec", words: ["Barrens", "Icefield", "Steppe", "Frostlands"], study: "polar skies: auroras, the midnight sun, permafrost and how animals survive the cold" },
    highland: { name: "high plateau", field: "sky", col: "#a5b4fc", words: ["Heights", "Mesa", "Plateau", "Tableland"], study: "the night sky: stars, planets, comets, and how people navigated by them" },
    ruins: { name: "ruins", field: "history", col: "#a89f8a", words: ["Ruins", "Remnant", "Old Town", "Stones"], study: "real ancient sites and lost cities, how archaeologists date things, old writing systems" },
    desert: { name: "desert", field: "history", col: "#e0b872", words: ["Dunes", "Flats", "Wastes", "Sands"], study: "deserts and the trade routes that crossed them, oases, and how caravans found their way" },
    valley: { name: "river valley", field: "people", col: "#6fae7f", words: ["Vale", "Dale", "Hollow", "Crossing"], study: "how towns grew by rivers: farming, markets, festivals, and old crafts and songs" },
    mesa: { name: "windy mesa", field: "craft", col: "#d08a5c", words: ["Windmills", "Kilns", "Forges", "Looms"], study: "how a classic invention works: windmills, kilns, looms, clocks, bridges or printing" },
  };
  const ADJ = ["Amber", "Whispering", "Silver", "Hollow", "Ember", "Misty", "Glass", "Copper", "Quiet", "Wild", "Sunken", "Bright", "Old", "Lantern", "Iron",
    "Moss", "Echo", "Salt", "Cloud", "Thorn", "Velvet", "Crooked", "Golden", "Ashen", "Starlit", "Drifting", "Painted", "Sleeping"];
  const MYSTERY = ["a ring of stones that hums at dusk", "tracks nobody can name", "a light that moves at night", "a path that isn't on any map",
    "a smell of rain on a dry day", "bones bigger than any known animal", "carvings that look like a calendar", "a spring that is warm in winter",
    "birds that all fly the same way", "a stone door with no handle", "music carried on the wind", "a tree older than the city"];
  const LANDMARKS = ["a sunken observatory", "a stair carved for giants", "a library cut into a cliff", "a lighthouse far from any sea", "a garden under glass",
    "an abandoned mapmaker's camp", "a clockwork bridge", "a frozen waterfall", "a field of glass flowers", "an arch made of a whale's bones", "a door in a hill",
    "a tower full of bells", "a crater lake", "a forest of stone pillars", "a cave of crystals", "a shipwreck on dry land"];
  const SEASONS = ["spring", "summer", "autumn", "winter"];
  const WEATHER = { spring: ["clear", "showers", "windy", "misty", "clear"], summer: ["clear", "hot", "thunderstorms", "clear", "hazy"],
    autumn: ["windy", "rain", "misty", "clear", "fog"], winter: ["snow", "clear and cold", "frost", "snow", "grey"] };
  const EVENTS = [
    { id: "comet", field: "sky", text: "A comet is visible after dark. Anyone who looks up can see it." },
    { id: "meteors", field: "sky", text: "A meteor shower tonight." },
    { id: "aurora", field: "sky", text: "An aurora lights the northern sky." },
    { id: "eclipse", field: "sky", text: "A partial eclipse at midday: the light goes strange for an hour." },
    { id: "market", field: "people", text: "A travelling market has set up by the city gate, with strangers selling odd things from far away." },
    { id: "festival", field: "people", text: "A festival in the plaza: music, food and lanterns." },
    { id: "scholar", field: "craft", text: "A travelling scholar is visiting the Library and loves a good question." },
    { id: "inventor", field: "craft", text: "Someone left a half-built machine in the Workshop. Nobody knows what it does." },
    { id: "birds", field: "nature", text: "Huge flocks of birds are migrating over the city." },
    { id: "bloom", field: "nature", text: "Seeds blew in from the frontier: something new is flowering in the park." },
    { id: "tremor", field: "earth", text: "A small earth tremor in the night; a crack opened somewhere out on the frontier.", rumor: true },
    { id: "tide", field: "sea", text: "A very low tide: the shore shows things it usually hides." },
    { id: "map", field: "history", text: "A storm washed up part of an old map. It marks a place nobody has charted.", rumor: true },
    { id: "fog", field: "history", text: "A thick fog came in. When it lifts, the far edge of the map looks different.", rumor: true },
  ];
  const ERAS = [[0, "Camp"], [6, "Settlement"], [15, "Village"], [30, "Town"], [50, "City"], [80, "Metropolis"], [120, "Frontier Age"], [170, "Golden Age"], [240, "Age of Wonders"]];
  const WONDERS = [
    { id: "seedvault", field: "nature", need: 4, name: "Seed Vault", kind: "greenhouse", gift: "the Seed Vault keeps a seed from every region charted" },
    { id: "botanic", field: "nature", need: 10, name: "Botanical Garden", kind: "park", gift: "the Botanical Garden grows plants from the frontier" },
    { id: "wildarchive", field: "nature", need: 20, name: "Living Archive", kind: "greenhouse", gift: "the Living Archive tracks every species the crew has met" },
    { id: "rockhall", field: "earth", need: 4, name: "Hall of Stones", kind: "museum", gift: "the Hall of Stones shows rocks and fossils from the frontier" },
    { id: "deepdrill", field: "earth", need: 10, name: "Deep Survey Tower", kind: "lighthouse", gift: "the Deep Survey Tower maps what lies under the ground" },
    { id: "starmap", field: "sky", need: 4, name: "Star Map", kind: "observatory", gift: "the Star Map names the stars the crew has seen" },
    { id: "telescope", field: "sky", need: 10, name: "Great Telescope", kind: "observatory", gift: "the Great Telescope watches comets and planets" },
    { id: "tideclock", field: "sea", need: 4, name: "Tide Clock", kind: "lighthouse", gift: "the Tide Clock tells the tides on the frontier coast" },
    { id: "aquarium", field: "sea", need: 10, name: "Sea Hall", kind: "museum", gift: "the Sea Hall holds the reef and deep-sea finds" },
    { id: "maproom", field: "history", need: 4, name: "Map Room", kind: "museum", gift: "the Map Room keeps every map the crew has drawn" },
    { id: "records", field: "history", need: 10, name: "Hall of Records", kind: "museum", gift: "the Hall of Records tells the city's own history" },
    { id: "inventors", field: "craft", need: 4, name: "Inventors' Workshop", kind: "studio", gift: "the Inventors' Workshop rebuilds old inventions" },
    { id: "guildhall", field: "craft", need: 10, name: "Guild Hall", kind: "studio", gift: "the Guild Hall teaches the crafts found out on the frontier" },
    { id: "storycircle", field: "people", need: 4, name: "Story Circle", kind: "amphitheater", gift: "the Story Circle is where the crew tells what it found" },
    { id: "fairground", field: "people", need: 10, name: "Festival Grounds", kind: "park", gift: "the Festival Grounds hold the city's festivals" },
    { id: "worldmap", field: "all", need: 40, name: "Atlas of the World", kind: "observatory", gift: "the Atlas of the World shows everything charted so far" },
  ];
  F.FIELDS = FIELDS; F.BIOMES = BIOMES; F.EVENTS = EVENTS; F.ERAS = ERAS; F.WONDERS = WONDERS; F.N = N;

  /* ---------- state ---------- */
  const DOC = "settings/world";
  let ST = null, loading = null;
  const fresh = () => ({ seed: Math.random().toString(36).slice(2, 10), founded: nowMs(), on: true, cap: 3, charted: { [MID + "," + MID]: { by: "the founders", at: nowMs(), city: true } },
    out: {}, rumors: {}, fields: {}, seen: [], wonders: {}, log: [], era: 0 });
  async function load(force) {
    const { db } = pg(); if (!db) return ST;
    if (ST && !force) return ST;
    if (loading) return loading;
    loading = (async () => {
      try { const s = await db.doc(DOC).get(); ST = s.exists ? { ...fresh(), ...s.data() } : null;
        if (!ST) { ST = fresh(); if (pg().can) await db.doc(DOC).set(ST); } } catch (e) { console.warn("frontier load", e); ST = ST || fresh(); }
      loading = null; return ST;
    })();
    return loading;
  }
  async function save(patch) { const { db, can } = pg(); Object.assign(ST, patch); if (can) await db.doc(DOC).set(ST); }
  F.state = () => ST;
  F.load = load;

  /* ---------- the world clock ---------- */
  F.day = (st = ST, t = Date.now()) => Math.max(1, Math.floor((t - (st?.founded || t)) / DAY) + 1);
  F.season = (d = F.day()) => SEASONS[Math.floor((d - 1) / 7) % 4];
  F.year = (d = F.day()) => Math.floor((d - 1) / 28) + 1;
  F.weather = (d = F.day()) => pick(WEATHER[F.season(d)], hash(ST?.seed, "w", d));
  F.event = (d = F.day()) => (hash(ST?.seed, "e", d) < 0.6 ? pick(EVENTS, hash(ST?.seed, "ev", d)) : null);

  /* ---------- the map ---------- */
  const id = (x, y) => x + "," + y;
  const xy = k => k.split(",").map(Number);
  const BKEYS = Object.keys(BIOMES);
  F.cell = function cell(k) {
    const [x, y] = xy(k), s = ST?.seed || "", r = hash(s, "b", k);
    if (x === MID && y === MID) return { id: k, x, y, city: true, name: "the city", biome: "city", field: null, col: "#f5c84c", dist: 0 };
    const b = BKEYS[Math.floor(r * BKEYS.length)], B = BIOMES[b];
    const name = `${pick(ADJ, hash(s, "a", k))} ${pick(B.words, hash(s, "n", k))}`;
    const dist = Math.max(Math.abs(x - MID), Math.abs(y - MID));
    const dir = (y < MID ? "north" : y > MID ? "south" : "") + (x < MID ? (y === MID ? "west" : "-west") : x > MID ? (y === MID ? "east" : "-east") : "");
    const landmark = hash(s, "l", k) < 0.2 ? pick(LANDMARKS, hash(s, "lm", k)) : null;
    return { id: k, x, y, name, biome: b, field: B.field, col: B.col, dist, dir, landmark, mystery: pick(MYSTERY, hash(s, "m", k)), study: B.study };
  };
  const all = () => { const out = []; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) out.push(id(x, y)); return out; };
  const near = k => { const [x, y] = xy(k), out = []; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = x + dx, b = y + dy; if (a >= 0 && b >= 0 && a < N && b < N) out.push(id(a, b)); } return out; };
  F.frontier = function frontier() {   // regions an expedition can reach: next to a charted one, or rumored
    if (!ST) return []; const C = ST.charted || {}, out = new Set();
    for (const k of Object.keys(C)) for (const n of near(k)) if (!C[n]) out.add(n);
    for (const k of Object.keys(ST.rumors || {})) if (!C[k]) out.add(k);
    return [...out];
  };
  F.points = () => Object.values(ST?.fields || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  F.era = (p = F.points()) => { let i = 0; ERAS.forEach(([n], j) => { if (p >= n) i = j; }); return i; };

  /* ---------- what every run sees ---------- */
  F.context = function context() {
    if (!ST || ST.on === false) return "";
    const d = F.day(), ev = F.event(d), era = ERAS[F.era()][1], C = Object.keys(ST.charted || {}).length;
    const fr = F.frontier().slice(0, 3).map(k => F.cell(k).name);
    const w = Object.keys(ST.wonders || {}).map(k => WONDERS.find(x => x.id === k)?.name).filter(Boolean).slice(-3);
    return ` THE WORLD: day ${d}, ${F.season(d)} of year ${F.year(d)}, ${F.weather(d)}.${ev ? " Today: " + ev.text : ""} The city is in its ${era} era; ${C - 1} of ${N * N - 1} frontier regions charted${fr.length ? ` (unexplored next: ${fr.join(", ")})` : ""}.${w.length ? " Wonders built: " + w.join(", ") + "." : ""}`;
  };
  function hookWhere() {
    const L = CX.life; if (!L || !L.where || L.where._frontier) return;
    const base = L.where, wrapped = function (agent) { const w = base.call(L, agent); try { return w ? w + F.context() : w; } catch { return w; } };
    wrapped._frontier = true; L.where = wrapped;
  }

  /* ---------- expeditions ---------- */
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  F.usedToday = () => { try { return (S.tasks || []).filter(t => t.source === "expedition" && (t.createdAt || 0) >= today()).length; } catch { return 0; } };
  F.prompt = function prompt(c, a) {
    const d = F.day(), ev = F.event(d), bn = BIOMES[c.biome].name;
    return `FREE TIME: AN EXPEDITION TO THE FRONTIER (not a work task; keep it small: at most 8 tool calls).
The land beyond the city is uncharted. You set out for ${c.name}, ${/^[aeiou]/i.test(bn) ? "an" : "a"} ${bn} ${c.dist} day${c.dist === 1 ? "" : "s"}' walk to the ${c.dir || "edge"} of the city. It's ${F.season(d)}, ${F.weather(d)}.${ev ? " " + ev.text : ""}
Scouts mention ${c.mystery}.${c.landmark ? ` Somewhere there is ${c.landmark}.` : ""}
The place is imagined, but what you learn there is REAL: this region stands for ${c.study}.
1. Check your memory and ask_knowledge: has anyone written about ${c.name} or this subject? Build on it, don't repeat it.
2. Find out ONE real, surprising thing about that subject (web research if you have it, otherwise what you know well). Note where it comes from.
3. save_knowledge that one fact (topic starting "Frontier: ${c.name}"), with its source.
4. Make ONE thing from the trip, named after ${c.name}: a map or drawing (save_file, .svg, viewBox 0 0 512 512, flat shapes), a field note, a specimen sketch or a very short story.
5. save_memory one line: what you found and what you'd look for next time.
6. report_to_owner in two lines starting "Discovery:": what you found in ${c.name}, and the real fact behind it.
This trip is make-believe travel: contact nobody, buy nothing, post nothing outside the station.`;
  };
  F.expedition = async function expedition(force, opts = {}) {
    const { S: st, can } = pg(); if (!st || !can) return null;
    await load(); if (!ST) return null;
    if (!force && (ST.on === false || F.usedToday() >= (ST.cap ?? 3) || document.visibilityState !== "visible" || window.CX?.cloud?.workFirst?.())) return null;   // v60: work first
    const T = st.tasks || [];
    if (!force && T.some(t => t.source === "expedition" && ["queued", "running"].includes(t.status))) return null;
    const out = new Set(Object.keys(ST.out || {}));
    const reach = F.frontier().filter(k => !out.has(k));
    let target = opts.cell && reach.includes(opts.cell) ? opts.cell : null;
    if (!target) {
      if (!reach.length) return null;
      const rum = reach.filter(k => ST.rumors?.[k]);
      const pool = rum.length && Math.random() < 0.5 ? rum : reach.sort((p, q) => F.cell(p).dist - F.cell(q).dist).slice(0, 6);
      target = pool[Math.floor(Math.random() * pool.length)];
    }
    const busy = new Set(T.filter(t => t.status === "queued" || t.status === "running").map(t => t.agentId));
    const unavail = a => { try { return typeof unavailable === "function" && unavailable(a); } catch { return false; } };
    let a = opts.agentId ? (st.agents || []).find(x => x.id === opts.agentId) : null;
    if (!a) {
      const pool = (st.agents || []).filter(x => !x.retired && x.tier !== "apex" && !busy.has(x.id) && !unavail(x));
      if (!pool.length) return null;
      const trips = x => Object.values(ST.charted || {}).filter(c => c.byId === x.id).length + Object.values(ST.out || {}).filter(o => o.agentId === x.id).length;
      pool.sort((p, q) => trips(p) - trips(q) || Math.random() - 0.5); a = pool[0];
    }
    const c = F.cell(target), taskId = await addTask(a, F.prompt(c, a), "expedition");
    ST.out = { ...(ST.out || {}), [target]: { task: taskId || null, agent: a.name, agentId: a.id, at: nowMs() } };
    await save({}); try { HQ.visit(a.id, "web_automation"); } catch {}
    return { agent: a.name, region: c.name, cell: target };
  };

  /* ---------- the world grows: finds, eras, wonders ---------- */
  const KEYWORDS = { nature: /\b(tree|forest|plant|flower|bird|animal|insect|bee|fung|seed|leaf|garden|species|wild)/i, earth: /\b(rock|stone|mineral|fossil|volcan|mountain|cave|crystal|geolog|earthquake|soil)/i,
    sky: /\b(star|planet|moon|comet|sky|aurora|constellation|telescope|orbit|sun|eclipse|meteor|astronom)/i, sea: /\b(sea|ocean|tide|coral|reef|wave|fish|whale|shore|river|lake|water)/i,
    history: /\b(history|ancient|ruin|old|museum|archae|century|empire|map|legend|myth)/i, craft: /\b(invent|machine|build|engine|clock|craft|design|bridge|robot|print)/i,
    people: /\b(people|festival|music|song|story|poem|culture|market|food|art|dance|friend|team)/i };
  const classify = text => { let best = "people", n = 0; for (const [k, re] of Object.entries(KEYWORDS)) { const m = (String(text).match(new RegExp(re.source, "gi")) || []).length; if (m > n) { n = m; best = k; } } return best; };
  F.classify = classify;
  function addPts(f, n) { ST.fields = { ...(ST.fields || {}) }; ST.fields[f] = (Number(ST.fields[f]) || 0) + n; }
  function chron(text) { ST.log = [{ at: nowMs(), text: clip(text, 240) }, ...(ST.log || [])].slice(0, 60); }
  async function announce(text) { try { const atlas = (S.agents || []).find(a => a.tier === "apex"); await post(atlas?.name || "owner", text, "city"); } catch {} }
  async function buildWonder(w) {
    try {
      if (S.ops?.cityOff) return null; if ((S.cityplan || []).filter(p => p.type === "build").length >= 80) return null;
      const k = BUILD_KINDS[w.kind]; if (!k) return null;
      const width = Math.min(k.w, 12), depth = Math.min(k.d, 12), obs = cityObstacles();
      for (const s of freePlots(8)) {
        const [x, z] = (s.match(/-?\d+(\.\d+)?/g) || []).map(Number); if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
        if (obs.some(o => overlaps({ x, z, w: width, d: depth }, o))) continue;
        const r = await db.collection("cityplan").add({ type: "build", kind: w.kind, name: w.name, x, z, w: width, d: depth, h: k.h, rot: 0, by: "the frontier", byId: "frontier",
          purpose: clip("A wonder: " + w.gift, 140), figure: "", createdAt: nowMs() });
        return { id: r.id, x, z };
      }
    } catch (e) { console.warn("frontier wonder", e); }
    return null;
  }
  F.tick = async function tick() {
    const { S: st, db, can } = pg(); if (!st || !can || !st.loaded) return;
    await load(true); if (!ST) return;   // fresh, so two open tabs don't count the same find twice
    const T = st.tasks || [], before = { pts: F.points(), era: ST.era || 0, wonders: Object.keys(ST.wonders || {}).length, charted: Object.keys(ST.charted || {}).length };
    const news = []; let changed = false;
    // a rumor from today's event marks a far region on the map
    const d = F.day(), ev = F.event(d);
    if (ev?.rumor && !Object.values(ST.rumors || {}).includes(d)) {
      const hidden = all().filter(k => !ST.charted?.[k] && !ST.rumors?.[k] && !F.frontier().includes(k));
      if (hidden.length) { const k = pick(hidden, hash(ST.seed, "r", d)); ST.rumors = { ...(ST.rumors || {}), [k]: d }; chron(`${ev.text.split(".")[0]}. There are rumors of ${F.cell(k).name}.`); changed = true; }
    }
    // expeditions that came back
    for (const [k, o] of Object.entries(ST.out || {})) {
      let t = T.find(x => x.id === o.task);
      if (!t && o.task && nowMs() - o.at > 30 * 60e3) { try { const s = await db.doc("tasks/" + o.task).get(); t = s.exists ? { id: o.task, ...s.data() } : { status: "gone" }; } catch {} }
      if (!t && !o.task && nowMs() - o.at > 3 * 3600e3) t = { status: "gone" };
      if (!t || ["queued", "running"].includes(t.status)) continue;
      const out = { ...ST.out }; delete out[k]; ST.out = out; changed = true;
      if (t.status !== "done") { chron(`${o.agent} turned back before reaching ${F.cell(k).name}.`); continue; }
      const c = F.cell(k), find = clip(String(t.result || "").replace(/^Discovery:\s*/i, ""), 400);
      ST.charted = { ...(ST.charted || {}), [k]: { by: o.agent, byId: o.agentId, at: t.finishedAt || nowMs(), task: o.task, find, landmark: c.landmark || null } };
      addPts(c.field, c.landmark ? 3 : 2); ST.seen = [...(ST.seen || []), o.task].slice(-500);
      chron(`${o.agent} charted ${c.name}${c.landmark ? ` and found ${c.landmark}` : ""}.`);
      if (c.landmark) news.push(`${o.agent} charted ${c.name} on the frontier and found ${c.landmark}.`);
    }
    // wanders and curious breaks count as finds too
    const seen = new Set(ST.seen || []);
    for (const t of T) if (["wander", "curiosity"].includes(t.source) && t.status === "done" && !seen.has(t.id)) {
      seen.add(t.id); const f = classify(t.result || t.prompt || ""); addPts(f, 1); changed = true;
      chron(`${t.agent} found something (${FIELDS[f].name.toLowerCase()}): ${clip(String(t.result || "").replace(/^Discovery:\s*/i, "").split("\n")[0], 120)}`);
    }
    ST.seen = [...seen].slice(-500);
    // eras
    const era = F.era();
    if (era > before.era) { ST.era = era; changed = true; chron(`The city entered the ${ERAS[era][1]} era.`); news.push(`The world grew: the city has entered the ${ERAS[era][1]} era (${F.points()} finds).`); }
    // wonders
    for (const w of WONDERS) {
      if (ST.wonders?.[w.id]) continue;
      const have = w.field === "all" ? F.points() : Number(ST.fields?.[w.field]) || 0;
      if (have < w.need) continue;
      ST.wonders = { ...(ST.wonders || {}), [w.id]: { at: nowMs() } }; changed = true;
      const b = await buildWonder(w); if (b) ST.wonders[w.id].build = b.id;
      chron(`A wonder rose in the city: the ${w.name}.`); news.push(`A new wonder: the ${w.name}${b ? `, built at (${b.x}, ${b.z})` : ""}. ${w.gift[0].toUpperCase() + w.gift.slice(1)}.`);
    }
    if (changed) await save({});
    for (const n of news.slice(0, 3)) await announce(n);
    if (changed) { lastHtml = ""; F.render(); }
  };

  /* ---------- the Frontier page ---------- */
  let lastHtml = "", sel = null;
  const svgMap = () => {
    const C = ST.charted || {}, fr = new Set(F.frontier()), out = ST.out || {}, S0 = 40, pad = 2;
    let g = "";
    for (const k of all()) {
      const c = F.cell(k), X = c.x * S0 + pad, Y = c.y * S0 + pad, ch = C[k], isF = fr.has(k), rum = ST.rumors?.[k] && !ch, o = out[k];
      const fill = ch ? c.col : isF ? "rgba(148,163,184,.18)" : "rgba(15,23,42,.55)";
      g += `<g class="fx-cell${ch ? " ch" : ""}${isF ? " fr" : ""}${sel === k ? " sel" : ""}" data-fx="${k}"><rect x="${X}" y="${Y}" width="${S0 - 4}" height="${S0 - 4}" rx="6" fill="${fill}" ${isF && !ch ? 'stroke="#94a3b8" stroke-dasharray="4 3"' : ""}/>`;
      if (c.city) g += `<text x="${X + 18}" y="${Y + 25}" text-anchor="middle" font-size="18">★</text>`;
      else if (ch?.landmark) g += `<text x="${X + 18}" y="${Y + 24}" text-anchor="middle" font-size="14" fill="#fff">◆</text>`;
      else if (o) g += `<circle class="fx-away" cx="${X + 18}" cy="${Y + 18}" r="7" fill="#f5c84c"/>`;
      else if (rum || isF) g += `<text x="${X + 18}" y="${Y + 24}" text-anchor="middle" font-size="14" fill="${rum ? "#f5c84c" : "#94a3b8"}">?</text>`;
      g += `<title>${H(ch || isF || rum ? c.name : "Unknown")}</title></g>`;
    }
    return `<svg class="fx-map" viewBox="0 0 ${N * S0} ${N * S0}" role="img" aria-label="Map of the frontier">${g}</svg>`;
  };
  const detail = () => {
    if (!sel) return `<p class="muted small">Tap a region on the map. Dashed squares are the frontier: the next places anyone can reach.</p>`;
    const c = F.cell(sel), ch = ST.charted?.[sel], o = ST.out?.[sel], isF = F.frontier().includes(sel);
    if (c.city) return `<h4>The city</h4><p>Where it all starts. ${Object.keys(ST.charted || {}).length - 1} regions charted around it.</p>`;
    if (!ch && !isF) return `<h4>Unknown</h4><p class="muted">Fog. Chart the regions next to it first${ST.rumors?.[sel] ? "" : ", or wait for a rumor"}.</p>`;
    const fld = FIELDS[c.field];
    if (ch) return `<h4>${H(c.name)}</h4><p class="small"><span class="fx-tag" style="background:${c.col}">${H(BIOMES[c.biome].name)}</span> <span class="fx-tag" style="background:${fld.col}">${fld.name}</span>${ch.landmark ? ` <span class="fx-tag lm">◆ ${H(ch.landmark)}</span>` : ""}</p>
      <p>Charted by <b>${H(ch.by)}</b>${ch.at ? `, ${H(new Date(ch.at).toLocaleDateString())}` : ""}.</p>${ch.find ? `<blockquote>${H(ch.find)}</blockquote>` : ""}`;
    return `<h4>${H(c.name)} <small class="muted">uncharted</small></h4><p class="small"><span class="fx-tag" style="background:${c.col}">${H(BIOMES[c.biome].name)}</span> <span class="fx-tag" style="background:${fld.col}">${fld.name}</span>${ST.rumors?.[sel] ? ` <span class="fx-tag lm">rumored</span>` : ""}</p>
      <p>Scouts mention ${H(c.mystery)}. Behind it: ${H(c.study)}.</p>
      ${o ? `<p><b>${H(o.agent)}</b> is on the way.</p>` : `<button class="act tiny" data-fxgo="${H(sel)}">Send an expedition here</button>`}`;
  };
  F.render = function render() {
    const root = document.getElementById("frontier"); if (!root || root.hidden) return;
    const { S: st } = pg(); if (!st || !st.agents) { root.innerHTML = `<p class="muted">Loading the world…</p>`; return; }
    if (!ST) { root.innerHTML = `<p class="muted">Loading the world…</p>`; load().then(() => { lastHtml = ""; F.render(); }); return; }
    const d = F.day(), ev = F.event(d), pts = F.points(), e = F.era(pts), next = ERAS[e + 1], C = Object.keys(ST.charted || {}).length - 1;
    const pct = next ? Math.round(100 * (pts - ERAS[e][0]) / (next[0] - ERAS[e][0])) : 100;
    const explorers = new Map(); for (const c of Object.values(ST.charted || {})) if (c.byId) explorers.set(c.by, (explorers.get(c.by) || 0) + 1);
    const title = n => n >= 12 ? "Pathfinder of legend" : n >= 6 ? "Cartographer" : n >= 3 ? "Pathfinder" : "Scout";
    const html = `<div class="fx">
  <div class="fx-head"><div><h2>The Frontier</h2><p>The world beyond the city grows as the crew explores it. Expeditions are a small AI run each, like a wander; everything they find is points and knowledge, never money.</p></div>
    <div class="fx-ctl"><label class="small inline"><input type="checkbox" id="fxOn" ${ST.on !== false ? "checked" : ""}> Expeditions</label>
    <label class="small">A day <select id="fxCap">${[0, 1, 2, 3, 4, 6, 8].map(n => `<option ${n === (ST.cap ?? 3) ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <button class="act tiny" id="fxGo">Send an expedition</button></div></div>
  <div class="fx-pulse"><div><b>Day ${d}</b><span>${F.season(d)}, year ${F.year(d)}</span></div><div><b>${H(F.weather(d))}</b><span>Weather</span></div>
    <div><b>${ERAS[e][1]}</b><span>Era${next ? ` · ${next[0] - pts} finds to ${next[1]}` : ""}</span><i class="fx-bar"><u style="width:${pct}%"></u></i></div>
    <div><b>${C}/${N * N - 1}</b><span>Regions charted</span></div><div><b>${F.usedToday()}/${ST.cap ?? 3}</b><span>Expeditions today</span></div></div>
  ${ev ? `<div class="fx-event"><b>Today in the world:</b> ${H(ev.text)}</div>` : ""}
  <div class="fx-grid"><div class="fx-card">${svgMap()}<p class="fx-key small"><span>★ city</span><span>◆ landmark</span><span>? frontier</span><span style="color:#f5c84c">? rumor</span><span>● expedition out</span></p></div>
    <div class="fx-card fx-detail">${detail()}</div></div>
  <div class="fx-grid"><div class="fx-card"><h3>Fields of knowledge</h3><ul class="fx-fields">${Object.entries(FIELDS).map(([k, f]) => { const n = Number(ST.fields?.[k]) || 0, nx = WONDERS.find(w => w.field === k && !ST.wonders?.[w.id]);
      return `<li><b style="color:${f.col}">${f.name}</b><span>${n}</span><i class="fx-bar"><u style="width:${nx ? Math.min(100, Math.round(100 * n / nx.need)) : 100}%;background:${f.col}"></u></i><small>${nx ? `next wonder at ${nx.need}` : "all wonders built"}</small></li>`; }).join("")}</ul></div>
    <div class="fx-card"><h3>Wonders</h3><ul class="fx-won">${WONDERS.map(w => ST.wonders?.[w.id] ? `<li class="on"><b>${H(w.name)}</b><small>${H(w.gift)}</small></li>`
      : `<li><b>???</b><small>${w.field === "all" ? "any" : FIELDS[w.field].name} finds: ${w.need}</small></li>`).join("")}</ul></div></div>
  <div class="fx-grid"><div class="fx-card"><h3>Explorers</h3>${explorers.size ? `<table class="dx-tbl"><thead><tr><th>Agent</th><th>Charted</th><th>Title</th></tr></thead><tbody>${[...explorers.entries()].sort((a, b) => b[1] - a[1]).map(([n, k]) => `<tr><td>${H(n)}</td><td>${k}</td><td>${title(k)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted small">Nobody has charted a region yet.</p>`}</div>
    <div class="fx-card"><h3>Chronicle</h3>${(ST.log || []).length ? `<ul class="fx-log">${ST.log.slice(0, 14).map(l => `<li><small>${H(new Date(l.at).toLocaleDateString())}</small> ${H(l.text)}</li>`).join("")}</ul>` : `<p class="muted small">The story starts with the first expedition.</p>`}</div></div>
</div>`;
    if (html !== lastHtml) { lastHtml = html; root.innerHTML = html; }
  };
  function wire() {
    document.addEventListener("click", async e => {
      if (!e.target.closest("#frontier")) return;
      const c = e.target.closest("[data-fx]"); if (c) { sel = c.dataset.fx; lastHtml = ""; F.render(); return; }
      const go = e.target.closest("[data-fxgo]"), any = e.target.closest("#fxGo");
      if (go || any) {
        const r = await F.expedition(true, go ? { cell: go.dataset.fxgo } : {}).catch(err => { say("Couldn't send anyone: " + (err?.message || err)); return null; });
        say(r ? `${r.agent} set out for ${r.region}.` : "Everyone is busy, or there's nowhere left to reach."); lastHtml = ""; F.render();
      }
    });
    document.addEventListener("change", async e => {
      if (e.target.id === "fxOn") { await save({ on: e.target.checked }); say(`Expeditions are ${e.target.checked ? "on" : "off"}.`); lastHtml = ""; F.render(); }
      if (e.target.id === "fxCap") { await save({ cap: Number(e.target.value) }); say(`Up to ${e.target.value} expeditions a day.`); lastHtml = ""; F.render(); }
    });
  }
  F.init = function init() {
    if (F._inited) return; F._inited = true;
    wire(); hookWhere(); setTimeout(hookWhere, 3000);
    const boot = setInterval(() => { const { S: st, db } = pg(); if (st?.loaded && db) { clearInterval(boot); load().then(() => F.tick()).catch(e => console.warn("frontier", e)); } }, 2000);
    setInterval(() => F.tick().catch(e => console.warn("frontier tick", e)), 45000);
    setInterval(() => { if (Math.random() < 0.3) F.expedition(false).catch(e => console.warn("expedition", e)); }, 10 * 60e3);
    setInterval(() => F.render(), 5000);
    document.getElementById("nav")?.addEventListener("click", e => { if (e.target.closest('button[data-tab="frontier"]')) setTimeout(() => { lastHtml = ""; F.render(); }, 0); });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => F.init()); else setTimeout(() => F.init(), 0);
  (CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
    () => ({ kind: "Action", label: "Frontier: the map of the world beyond the city", run: () => document.querySelector('#nav button[data-tab="frontier"]')?.click() }),
    () => ({ kind: "Action", label: "Send an expedition to the frontier", sub: "chart a new region", run: async () => { const r = await F.expedition(true); say(r ? `${r.agent} set out for ${r.region}.` : "Everyone is busy right now."); } }),
  ]);
})();
