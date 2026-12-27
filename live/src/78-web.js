// 78-web.js: the Web Studio (v42). The crew builds small-business websites as recipes.
// An agent saves "NAME.site.json" (the facts: name, trade, city, services, areas, hours, a theme) and the engine
// renders it as a full page in the Plan A v2 design (tools/sites/build_sites_v2.py): a top bar with phone, area and
// hours, a sticky header, a banner with a call-back form, a strip of facts, service cards, the service area, a
// contact section, a footer and a call bar on phones. System fonts only, nothing loaded from elsewhere.
// A grader scores every recipe out of 100 against the Plan A wording rules (previews of real businesses never claim
// reviews, years, guarantees, prices or licences) plus contrast, length and size checks. The owner's three settings
// (provider, contact, form endpoint) live in this browser and are filled into every download. Agents never publish.
const CX = window.CX = window.CX || {};
const WB = CX.web = CX.web || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const say = m => { try { toast(m); } catch { console.log(m); } };
const SCRIPT_END = "<" + "/script>";
const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
const jsonIn = v => JSON.stringify(v).replace(/</g, "\\u003c").split(LS).join("\\u2028").split(PS).join("\\u2029");   // safe inside a script tag

/* ---------- icons and neutral one-line descriptions (from tools/sites) ---------- */
const ICONS = {
  drop: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>', flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 1.7 1.2 2.6 2.5 3-.5-3 0-5.5 0-8z"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5 5L13 18a2.1 2.1 0 0 1-3-3l6.5-6.5a4 4 0 0 0-2-2z"/><path d="M8 16l-3 3"/>', bolt: '<path d="M13 2L5 13h6l-1 9 8-11h-6l1-9z"/>',
  alert: '<path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 10v4M12 17.5v.5"/>', home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  building: '<path d="M4 21V5l8-2v18M12 8l8 2v11"/><path d="M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2"/>', hammer: '<path d="M14 5l5 5-2 2-5-5z"/><path d="M12 7L4 15l3 3 8-8"/>',
  gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-5"/>', snow: '<path d="M12 2v20M4.5 6.5l15 11M19.5 6.5l-15 11"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>', bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  cable: '<path d="M4 7h10a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h12"/>', check: '<path d="M5 12l4 4 10-10"/>',
  scissors: '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5L20 19M8.5 15.5L20 5"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5-1-2 0-3 .8-.8 2-.5 3-.5a4 4 0 0 0 4-4C21 6.5 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/>',
  spark: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>', phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.5"/>', leaf: '<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19l7-7"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>', key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  brush: '<path d="M18 3l3 3-9 9-3-3z"/><path d="M9 12c-3 0-5 2-5 5 0 1.5-1 2.5-2 3 4 1 9 0 9-5"/>', car: '<path d="M4 16V12l2-5h12l2 5v4z"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/>',
  tooth: '<path d="M7 3c-2.5 0-4 2-4 4.5 0 3 1.5 4.5 2 8 .3 2.5 1 5.5 2.5 5.5S9 17 12 17s3 4 4.5 4 2.2-3 2.5-5.5c.5-3.5 2-5 2-8C21 5 19.5 3 17 3c-2 0-3 1-5 1S9 3 7 3z"/>',
};
const ICON_RULES = [["emergenc", "alert"], ["burning", "alert"], ["after-hours", "alert"], ["burst", "drop"], ["leak", "drop"], ["drain", "drop"], ["sewer", "drop"],
  ["water heater", "flame"], ["hot water", "flame"], ["furnace", "flame"], ["heating", "flame"], ["heat", "flame"], ["gas", "flame"], ["air condition", "snow"], ["cooling", "snow"], ["a/c", "snow"],
  ["ev charger", "plug"], ["panel", "gauge"], ["upgrade", "gauge"], ["lighting", "bulb"], ["lights", "bulb"], ["data", "cable"], ["network", "cable"],
  ["commercial", "building"], ["tenant", "building"], ["new home", "home"], ["new construction", "home"], ["residential", "home"],
  ["renovation", "hammer"], ["basement", "hammer"], ["carpent", "hammer"], ["roof", "home"], ["maintenance", "check"], ["inspection", "check"], ["fixture", "wrench"],
  ["tap", "wrench"], ["shower", "wrench"], ["repair", "wrench"], ["cut", "scissors"], ["colour", "palette"], ["color", "palette"], ["paint", "brush"], ["treatment", "spark"], ["event", "spark"],
  ["clean", "spark"], ["lawn", "leaf"], ["garden", "leaf"], ["landscap", "leaf"], ["tree", "leaf"], ["lock", "key"], ["key", "key"], ["auto", "car"], ["tire", "car"], ["brake", "car"],
  ["dental", "tooth"], ["teeth", "tooth"], ["massage", "heart"], ["physio", "heart"], ["therapy", "heart"], ["care", "heart"],
  ["electrical", "bolt"], ["plumbing", "wrench"]];
const icon = (name, size = 24) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.check}</svg>`;
const iconFor = service => { const s = String(service).toLowerCase(); const hit = ICON_RULES.find(([k]) => s.includes(k)); return hit ? hit[1] : "check"; };
const DESC = [
  ["burst", "Burst pipes and flooding that need fast attention."], ["emergency electrical", "Urgent electrical problems that can't wait."],
  ["after-hours", "Electrical problems outside regular hours."], ["emergency call", "Call-outs for problems that can't wait."],
  ["emergency services", "Urgent problems that can't wait."], ["emergency", "Urgent problems that can't wait for a regular booking."],
  ["burning", "Outlets or switches that smell hot or burnt."], ["flickering", "Lights that flicker, dim or cut out."],
  ["leak", "Finding and fixing leaks in pipes, fittings and fixtures."], ["drain", "Clearing clogged or slow kitchen, bathroom and floor drains."],
  ["sewer", "Inspection and repair of the line from your home to the street."], ["tankless", "Repair and replacement of tank and tankless water heaters."],
  ["water heater", "Repair and replacement of water heaters."], ["hot water", "Hot water tanks and boilers, installed or replaced."],
  ["radiant", "In-floor and hydronic heating systems."], ["hydronic", "Radiant and hot-water heating systems."], ["furnace", "Furnaces, installed, repaired and serviced."],
  ["gas", "Gas lines and connections for appliances."], ["air condition", "Cooling equipment, installed and serviced."],
  ["heating", "Furnaces, boilers and home heating systems."], ["panel", "Electrical panel replacements and service upgrades."],
  ["upgrade", "Bringing older wiring and service up to current needs."], ["ev charger", "Electric vehicle chargers for homes and workplaces."],
  ["lighting", "Lighting installs, LED upgrades and smart controls."], ["data", "Network, communication and low-voltage wiring."],
  ["tenant", "Electrical work for commercial fit-outs."], ["site lighting", "Parking lot, site and exterior lighting and power."],
  ["commercial service", "Service and upkeep for commercial buildings."], ["commercial", "Work for shops, offices and commercial buildings."],
  ["new home", "Systems for new homes and new buildings."], ["new construction", "Work on new builds, from rough-in to finish."],
  ["renovation", "Updating systems during renovations and basement finishing."], ["basement", "Work for basements and renovations."],
  ["maintenance", "Scheduled checks to catch problems early."], ["inspection", "Scheduled checks to catch problems early."],
  ["fixture", "Taps, toilets, sinks and other fixtures, installed."], ["tap", "Taps, faucets, pumps and disposals, repaired or replaced."],
  ["shower", "Shower and tub repairs and installs."], ["residential electrical", "Wiring, outlets, switches and repairs at home."],
  ["residential", "Work for houses, condos and townhomes."], ["plumbing", "Repairs, replacements and installs across your plumbing."],
  ["electrical", "Wiring, outlets, switches and electrical repairs."], ["cut", "Cuts and styling for every hair type."],
  ["colour", "Colour, highlights and colour corrections."], ["treatment", "Conditioning and repair treatments."], ["event", "Styling for weddings and events."],
  ["roof", "Roof repairs, replacements and inspections."], ["lawn", "Mowing, edging and lawn care."], ["landscap", "Planting, beds and outdoor spaces."],
  ["clean", "Cleaning for homes and workplaces."], ["paint", "Interior and exterior painting."], ["lock", "Locks fitted, changed and repaired."],
];
const descFor = s => { s = String(s).toLowerCase(); const hit = DESC.find(([k]) => s.includes(k)); return hit ? hit[1] : ""; };

/* ---------- colour and contrast ---------- */
const hex6 = (c, d) => { c = String(c || "").trim(); if (/^#[0-9a-f]{6}$/i.test(c)) return c.toUpperCase(); if (/^#[0-9a-f]{3}$/i.test(c)) return ("#" + [...c.slice(1)].map(x => x + x).join("")).toUpperCase(); return d; };
const rgbOf = c => [1, 3, 5].map(i => parseInt(hex6(c, "#000000").slice(i, i + 2), 16));
const toHex = a => "#" + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
const mix = (a, b, t) => { const p = rgbOf(a), q = rgbOf(b); return toHex(p.map((v, i) => v + (q[i] - v) * t)); };   // t = share of b
const lum = c => { const [r, g, b] = rgbOf(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const onColour = c => contrast(c, "#FFFFFF") >= contrast(c, "#111418") ? "#FFFFFF" : "#111418";   // button text picked by contrast
const THEMES = {   // brand (dark: headers, banner), accent (buttons, highlights)
  harbour: { brand: "#0E3B5C", accent: "#F08C2B", note: "navy and orange: plumbing, marine, general trades" },
  spark: { brand: "#1B2A4A", accent: "#FFC21A", note: "deep blue and yellow: electrical" },
  ember: { brand: "#5A1A12", accent: "#FF7A2F", note: "brick and flame: heating, gas, fireplaces" },
  glacier: { brand: "#0B4F6C", accent: "#5CC8E8", note: "teal and ice: cooling, HVAC, pools" },
  timber: { brand: "#3B2A1E", accent: "#D99A3D", note: "walnut and amber: carpentry, renovation, roofing" },
  slate: { brand: "#1D2330", accent: "#3D8BFD", note: "graphite and blue: commercial, IT, anything" },
  plum: { brand: "#3F1D4A", accent: "#E58FB8", note: "plum and rose: salons, beauty, florists" },
  clinic: { brand: "#0F5257", accent: "#49C6A8", note: "pine and mint: health, dental, cleaning" },
};
const BASIC_THEMES = ["harbour", "spark", "slate"];
function themeOf(t) {
  if (t && typeof t === "object") { const b = hex6(t.brand, null), a = hex6(t.accent, null); if (b && a) return { id: "custom", brand: b, accent: a }; }
  const id = THEMES[String(t || "").toLowerCase()] ? String(t).toLowerCase() : "harbour";
  return { id, ...THEMES[id] };
}
function palette(t) {
  const th = themeOf(t), brand2 = mix(th.brand, "#000000", 0.38), onAccent = onColour(th.accent);
  let kicker = th.accent; for (let i = 1; i <= 10 && contrast(kicker, "#F4F6F9") < 4.5; i++) kicker = mix(th.accent, "#000000", i * 0.08);   // small labels: the accent, darkened until readable
  return { ...th, brand2, onAccent, kicker };
}

/* ---------- reading a recipe ---------- */
const str = (v, n = 300) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const arr = (v, n) => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]).slice(0, n);
const digitsOf = p => { let d = String(p || "").replace(/\D/g, ""); if (d.length === 11 && d[0] === "1") d = d.slice(1); return d; };
function phoneOf(v) {   // "(780) 447-4525", "+17804474525", ["+1780...", "(780) ..."] or { number, label }
  if (Array.isArray(v)) v = v[1] || v[0];
  if (v && typeof v === "object") v = v.number || v.phone || v.display;
  const show = str(v, 40); if (!show) return null;
  const d = digitsOf(show); if (d.length < 7) return null;
  const tel = d.length === 10 ? "+1" + d : "+" + String(show).replace(/\D/g, "");
  const pretty = d.length === 10 && !/[a-z]/i.test(show) && !/\(/.test(show) ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : show;
  return { tel, show: pretty, digits: d };
}
const httpsUrl = u => { u = str(u, 300); if (!u) return ""; if (!/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, ""); try { const x = new URL(u); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; } catch { return ""; } };
function parse(recipe) {
  let R = recipe; if (typeof R === "string") { try { R = JSON.parse(R); } catch { R = null; } }
  return R && typeof R === "object" && !Array.isArray(R) ? R : null;
}
function norm(recipe) {
  const R = parse(recipe) || {};
  const kind = ["preview", "demo", "client"].includes(String(R.kind || "").toLowerCase()) ? String(R.kind).toLowerCase() : "preview";
  const services = arr(R.services, 16).map(s => typeof s === "object" && s ? { name: str(s.name || s.title, 80), desc: str(s.desc || s.description, 160), icon: ICONS[s.icon] ? s.icon : "" } : { name: str(s, 80), desc: "", icon: "" }).filter(s => s.name);
  const hours = arr(R.hours, 8).map(h => Array.isArray(h) ? [str(h[0], 40), str(h[1], 60)] : h && typeof h === "object" ? [str(h.days || h.day, 40), str(h.time || h.hours, 60)]
    : (m => m ? [str(m[1], 40), str(m[2], 60)] : [str(h, 40), ""])(String(h).match(/^([^:]{2,40}):\s*(.+)$/))).filter(h => h[0]);
  let em = R.emergency; if (typeof em === "string" || Array.isArray(em)) em = { phone: em };
  const emergency = em && typeof em === "object" && phoneOf(em.phone || em.number) ? { ...phoneOf(em.phone || em.number), label: str(em.label, 50) || "Emergency line" } : null;
  const faq = arr(R.faq, 8).map(f => f && typeof f === "object" ? { q: str(f.q || f.question, 160), a: str(f.a || f.answer, 500) } : null).filter(f => f && f.q && f.a);
  const extras = arr(R.extras, 6).map(x => String(x).toLowerCase().replace(/[^a-z]/g, "")).map(x => x === "howitworks" ? "how" : x).filter(x => ["how", "faq", "booking", "safety"].includes(x));
  const bk = R.booking && typeof R.booking === "object" ? R.booking : R.booking ? { url: R.booking } : null;
  const seo = R.seo && typeof R.seo === "object" ? R.seo : {};
  const aud = String(R.audience || "").toLowerCase();
  return {
    kind, name: str(R.name, 80), trade: str(R.trade, 60), city: str(R.city, 60), sub: str(R.sub || R.tagline, 220), phone: phoneOf(R.phone), emergency,
    official: httpsUrl(R.official), services, areas: arr(R.areas, 14).map(a => str(a, 50)).filter(Boolean), hours, theme: palette(R.theme),
    extras, faq, booking: bk ? { url: httpsUrl(bk.url), label: str(bk.label, 40) || "Book online", note: str(bk.note, 200) } : null,
    seo: { title: str(seo.title, 120), description: str(seo.description, 300), keywords: arr(seo.keywords, 12).map(k => str(k, 40)).filter(Boolean) },
    formTitle: str(R.form_title || R.formTitle, 60) || "Request a quote", audience: ["homes", "businesses", "both"].includes(aud) ? aud : "",
    steps: arr(R.steps, 4).map(s => str(s, 160)).filter(Boolean), raw: R,
  };
}
WB.norm = norm;

/* ---------- the page (Plan A v2, system fonts) ---------- */
const CSS = `
:root{--brand:BRAND;--brand-2:BRAND2;--accent:ACCENT;--on-accent:ONACC;--kicker:KICKER;
  --ink:#121620;--muted:#566070;--line:#E4E8EE;--bg:#FFFFFF;--soft:#F4F6F9;--err:#B00020;
  --display:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--body:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
  --r:14px;--shadow:0 1px 2px rgba(16,24,40,.06),0 12px 32px -18px rgba(16,24,40,.28)}
*{box-sizing:border-box}html{scroll-behavior:smooth}@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}
body{margin:0;font:16px/1.6 var(--body);color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased}
a{color:inherit}img,svg{max-width:100%}
.wrap{max-width:1200px;margin:0 auto;padding-left:max(20px,env(safe-area-inset-left));padding-right:max(20px,env(safe-area-inset-right))}
h1,h2,h3{font-family:var(--display);letter-spacing:-.025em;margin:0;text-wrap:balance}
#unset{margin:0;background:var(--err);color:#fff;font:600 13.5px/1.4 var(--body);padding:7px 20px;text-align:center}
.notice{background:#FFF8E1;border-bottom:1px solid #EBD9A6;color:#3D3315;font-size:13px;line-height:1.5}
.notice .wrap{display:flex;gap:10px;align-items:flex-start;padding-top:9px;padding-bottom:9px}.notice svg{flex:none;margin-top:1px;color:#8A6D00}
.notice strong{color:#241E0A}.notice a{color:#5B4700;font-weight:600}
.util{background:var(--brand-2);color:rgba(255,255,255,.86);font-size:13.5px}
.util .wrap{display:flex;justify-content:space-between;gap:18px;flex-wrap:wrap;padding-top:8px;padding-bottom:8px}
.util span{display:inline-flex;align-items:center;gap:7px}.util svg{color:var(--accent)}.util .l{display:flex;gap:22px;flex-wrap:wrap}
.util a{color:#fff;font-weight:600;text-decoration:none}
.topbar{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.96);backdrop-filter:saturate(1.4) blur(10px);-webkit-backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid var(--line)}
.topbar .wrap{display:flex;align-items:center;justify-content:space-between;gap:20px;min-height:74px}
.wordmark{display:flex;flex-direction:column;text-decoration:none;line-height:1.1;min-width:0}
.wordmark b{font:800 20px var(--display);letter-spacing:-.03em;color:var(--brand);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wordmark small{font:600 11px var(--body);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-top:4px}
nav.links{display:flex;gap:30px;font-weight:600;font-size:15px}nav.links a{text-decoration:none;color:#2B3340}nav.links a:hover{color:var(--brand)}
.tb-cta{display:flex;align-items:center;gap:16px}.tb-phone{display:flex;flex-direction:column;align-items:flex-end;text-decoration:none;line-height:1.15}
.tb-phone small{font-size:11.5px;font-weight:600;color:var(--muted);letter-spacing:.04em;text-transform:uppercase}.tb-phone b{font:800 19px var(--display);color:var(--brand)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;font:700 15.5px/1 var(--body);padding:15px 22px;border-radius:12px;text-decoration:none;border:0;cursor:pointer;white-space:nowrap;transition:transform .15s,box-shadow .15s,background .15s,filter .15s}
.btn:hover{transform:translateY(-1px);filter:brightness(1.04)}.btn-accent{background:var(--accent);color:var(--on-accent);box-shadow:0 10px 24px -12px var(--accent)}
.btn-line{background:transparent;color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.5)}.btn-line:hover{background:rgba(255,255,255,.08)}
.btn-brand{background:var(--brand);color:#fff}.btn-sm{padding:12px 16px;font-size:14.5px}
.hero{position:relative;color:#fff;overflow:hidden;background:linear-gradient(115deg,var(--brand-2) 0%,var(--brand) 60%,var(--brand) 100%)}
.hero .art{position:absolute;right:-60px;bottom:-40px;width:620px;opacity:.95;pointer-events:none}
.hero::before{content:"";position:absolute;inset:0;background:radial-gradient(700px 380px at 10% 0%,rgba(255,255,255,.10),transparent 70%)}
.hero .wrap{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(320px,.8fr);gap:56px;align-items:center;padding-block:76px 92px}
.pill{display:inline-flex;align-items:center;gap:8px;font:700 12.5px var(--body);letter-spacing:.1em;text-transform:uppercase;background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.22);padding:7px 12px;border-radius:999px;margin-bottom:22px}
.pill i{width:8px;height:8px;border-radius:50%;background:var(--accent)}
.hero h1{font-size:clamp(34px,5.2vw,60px);line-height:1.04;font-weight:800}.hero h1 em{font-style:normal;color:var(--accent)}
.hero p.lead{font-size:clamp(17px,1.5vw,19.5px);color:rgba(255,255,255,.9);margin:22px 0 32px;max-width:54ch}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.callback{background:#fff;color:var(--ink);border-radius:20px;padding:28px;box-shadow:0 40px 80px -36px rgba(0,0,0,.6)}
.callback h2{font-size:22px}.callback p{color:var(--muted);margin:6px 0 18px;font-size:14.5px}
.trust{background:#fff;border-bottom:1px solid var(--line)}
.trust ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}
.trust li{display:flex;gap:14px;align-items:center;padding:24px 22px;border-right:1px solid var(--line)}.trust li:last-child{border-right:0}
.trust b{display:block;font:800 16px var(--display);letter-spacing:-.01em}.trust span{color:var(--muted);font-size:14px}
.ico{flex:none;width:44px;height:44px;border-radius:12px;display:grid;place-items:center;background:var(--soft);color:var(--brand)}
section.block{padding-block:96px}section.soft{background:var(--soft)}
.head{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.8fr);gap:40px;align-items:end;margin-bottom:44px}
.kicker{display:inline-flex;align-items:center;gap:10px;font:800 12.5px var(--body);letter-spacing:.12em;text-transform:uppercase;color:var(--kicker);margin-bottom:12px}
.kicker::before{content:"";width:22px;height:2px;background:currentColor}
.head h2,.sec h2{font-size:clamp(28px,3.6vw,44px);line-height:1.08;font-weight:800}.head p{color:var(--muted);margin:0;font-size:17px}
ul.svc{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:18px}
ul.svc li{position:relative;background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:26px 24px 24px;display:flex;flex-direction:column;gap:10px;box-shadow:0 1px 2px rgba(16,24,40,.04);transition:transform .18s,box-shadow .18s;overflow:hidden}
ul.svc li::after{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:var(--accent);transform:scaleX(0);transform-origin:left;transition:transform .25s}
ul.svc li:hover{transform:translateY(-3px);box-shadow:var(--shadow)}ul.svc li:hover::after{transform:scaleX(1)}
ul.svc .ico{width:52px;height:52px;border-radius:14px;margin-bottom:6px}
ul.svc h3{font-size:18px;line-height:1.3;letter-spacing:-.015em}ul.svc p{margin:0;color:var(--muted);font-size:14.5px;line-height:1.55}
ul.svc a{margin-top:auto;padding-top:8px;font-weight:700;font-size:14.5px;color:var(--brand);text-decoration:none}
ol.steps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:18px;counter-reset:s}
ol.steps li{counter-increment:s;background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:24px}ol.steps li::before{content:counter(s);display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:var(--brand);color:#fff;font-weight:800;margin-bottom:12px}
ol.steps b{display:block;font:800 17px var(--display);margin-bottom:4px}ol.steps span{color:var(--muted);font-size:14.5px}
.faq details{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin-bottom:10px}.faq summary{font-weight:700;cursor:pointer}.faq p{margin:10px 0 0;color:var(--muted)}
.safety{background:#FFF4F2;border:1px solid #F3C9C0;border-radius:var(--r);padding:26px 28px}.safety h2{font-size:24px;margin-bottom:10px}.safety ol{margin:0;padding-left:22px}.safety li{margin:6px 0}.safety p{margin:12px 0 0;font-size:14px;color:#5A3A33}
.areaGrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px;align-items:center}
.mapart{background:linear-gradient(160deg,var(--brand),var(--brand-2));border-radius:22px;aspect-ratio:5/4;position:relative;overflow:hidden;box-shadow:var(--shadow)}
.mapart svg{position:absolute;inset:0;width:100%;height:100%}
ul.areas{list-style:none;margin:22px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:10px}
ul.areas li{display:inline-flex;align-items:center;gap:7px;background:#fff;border:1px solid var(--line);border-radius:999px;padding:9px 14px;font-weight:600;font-size:14.5px}ul.areas svg{color:var(--brand)}
dl.hours{margin:26px 0 0;display:grid;background:#fff;border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
dl.hours div{display:flex;justify-content:space-between;gap:16px;padding:14px 18px;border-bottom:1px solid var(--line)}dl.hours div:last-child{border:0}
dt{color:var(--muted)}dd{margin:0;font-weight:700;text-align:right;font-variant-numeric:tabular-nums}
.band{background:linear-gradient(120deg,var(--brand-2),var(--brand));color:#fff;border-radius:24px;padding:54px;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:44px;align-items:start;box-shadow:var(--shadow)}
.band h2{font-size:clamp(28px,3.4vw,42px);line-height:1.08}.band p{color:rgba(255,255,255,.88);margin:14px 0 26px;font-size:17px}.band .kicker{color:#fff}
.phonebig{display:flex;gap:14px;align-items:center;margin-top:8px;text-decoration:none}.phonebig .ico{background:rgba(255,255,255,.12);color:#fff}
.phonebig small{display:block;color:rgba(255,255,255,.75);font-size:13px;font-weight:600}.phonebig b{font:800 28px var(--display);letter-spacing:-.02em}
.formcard{background:#fff;color:var(--ink);border-radius:18px;padding:30px}
form{display:grid;grid-template-columns:1fr 1fr;gap:14px}.full{grid-column:1/-1}.field{display:grid;gap:6px;min-width:0}
label{font-weight:600;font-size:14px}.opt{font-weight:400;color:var(--muted)}
input,select,textarea{font:inherit;font-size:16px;width:100%;padding:13px 14px;border:1.5px solid #CFD5DE;border-radius:11px;background:#fff;color:var(--ink)}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--brand);box-shadow:0 0 0 4px rgba(0,0,0,.08)}
textarea{resize:vertical;min-height:96px}[aria-invalid=true]{border-color:var(--err)!important}
.err{color:var(--err);font-size:13px}.err:empty{display:none}
.consent{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:14px;color:var(--muted)}.consent input{width:18px;height:18px;margin-top:3px;flex:none}
form .btn{width:100%;padding:17px;font-size:16.5px}button[disabled]{opacity:.7;cursor:wait;transform:none}
.status{font-weight:600;color:var(--brand)}.status:empty{display:none}
.hp{position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden}
:focus-visible{outline:3px solid #FFBF47;outline-offset:2px}
footer{background:#0D1117;color:#9AA4B2;font-size:14.5px;line-height:1.65;padding-block:64px 36px}
footer .cols{display:grid;grid-template-columns:minmax(0,1.3fr) repeat(3,minmax(0,1fr));gap:40px}
footer h3{font:800 15px var(--body);color:#fff;letter-spacing:.02em;margin-bottom:14px}footer h2{font-size:22px;color:#fff;margin-bottom:10px}
footer ul{list-style:none;margin:0;padding:0;display:grid;gap:7px}footer a{color:#fff;text-decoration:none}footer a:hover{text-decoration:underline}
footer .legal{border-top:1px solid #222A35;margin-top:44px;padding-top:22px;font-size:13px;display:grid;gap:6px}footer .legal p{margin:0}
.mbar{display:none}
@media (max-width:980px){nav.links{display:none}.hero .wrap,.areaGrid,.band,.head{grid-template-columns:1fr}.hero .wrap{padding-block:54px 60px;gap:36px}
  .hero .art{width:420px;right:-120px;opacity:.35}section.block{padding-block:68px}.band{padding:34px 26px}footer .cols{grid-template-columns:1fr 1fr}}
@media (max-width:640px){form{grid-template-columns:1fr}.util .l span+span{display:none}.tb-phone{display:none}.wordmark b{font-size:17px}.wordmark small{display:none}
  .util .r{display:none}.callback,.formcard{padding:22px}.trust li{border-right:0;border-bottom:1px solid var(--line);padding:16px 4px}
  footer .cols{grid-template-columns:1fr}footer{padding-bottom:110px}
  .mbar{display:grid;grid-template-columns:1fr 1fr;gap:10px;position:fixed;left:0;right:0;bottom:0;z-index:30;padding:10px max(14px,env(safe-area-inset-left)) calc(10px + env(safe-area-inset-bottom));background:rgba(255,255,255,.97);border-top:1px solid var(--line)}
  .mbar.one{grid-template-columns:1fr}.mbar .btn{padding:14px}}
`;
function heroArt(icons) {
  const badges = [[372, 70], [456, 196], [360, 300]].map(([x, y], i) => `<g transform="translate(${x},${y})"><rect width="64" height="64" rx="16" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.35)"/><g transform="translate(18,18) scale(1.15)" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[icons[i]] || ICONS.check}</g></g>`).join("");
  return `<svg class="art" viewBox="0 0 560 460" aria-hidden="true"><g fill="none" stroke="rgba(255,255,255,.30)" stroke-width="2" stroke-linejoin="round"><path d="M40 420V230L190 110l150 120v190z"/><path d="M20 245L190 95l170 150"/><path d="M150 420V320h80v100"/><rect x="80" y="260" width="46" height="40" rx="4"/><rect x="254" y="260" width="46" height="40" rx="4"/><path d="M0 420h560" stroke="rgba(255,255,255,.18)"/><path d="M340 300h40v-70h60" stroke="var(--accent)" stroke-opacity=".7" stroke-dasharray="6 7"/></g>${badges}</svg>`;
}
function mapArt(n) {
  const pins = [[52, 46], [30, 30], [70, 28], [24, 64], [76, 62], [48, 74], [62, 44]].slice(0, Math.max(1, Math.min(7, n)));
  const dots = pins.map(([x, y], i) => `<g transform="translate(${x},${y})"><circle r="${i ? 3.2 : 4.4}" fill="var(--accent)"/><circle r="${i ? 8 : 11}" fill="none" stroke="var(--accent)" stroke-opacity=".45" stroke-width=".8"/></g>`).join("");
  let grid = ""; for (let v = 10; v < 100; v += 10) grid += `<path d="M${v} 0V100"/><path d="M0 ${v}H100"/>`;
  return `<div class="mapart" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><g stroke="rgba(255,255,255,.07)" stroke-width=".3">${grid}</g><path d="M-5 70 C 20 60, 30 80, 55 66 S 90 50, 105 58" stroke="rgba(255,255,255,.18)" stroke-width="2.4" fill="none"/><path d="M30 -5 L 38 40 L 34 105 M -5 38 L 60 34 L 105 30" stroke="rgba(255,255,255,.12)" stroke-width="1.1" fill="none"/>${dots}</svg></div>`;
}
// Safety steps: general, widely published advice for the trade, never a claim about the business.
const SAFETY = [
  [/gas|furnace|heating|boiler|fireplace/i, "If you smell gas", ["Leave the building now and keep everyone out.", "Don't use switches, phones, lighters or anything that could spark inside.", "From outside, call your gas utility's emergency line or 911."]],
  [/electric/i, "If something electrical smells hot or sparks", ["Stay clear and don't touch the outlet, switch or panel.", "If you can do it safely, switch off that circuit at the panel.", "If there is smoke or fire, get out and call 911."]],
  [/plumb|drain|water|pipe/i, "If a pipe bursts or water is leaking", ["Shut off the main water valve (often near the water meter).", "Switch off power to any area where water is near outlets or appliances, if it's safe.", "Move valuables out of the water and open taps to drain the lines."]],
  [/roof/i, "If your roof is leaking in a storm", ["Stay off the roof until the weather clears.", "Catch the water with buckets and move valuables away.", "If a ceiling sags with water, keep clear of it."]],
];
const safetyFor = trade => SAFETY.find(([re]) => re.test(trade || "")) || [null, "Staying safe", ["If anyone is in danger, call 911 first.", "Keep people and pets away from the problem area.", "Don't try a repair that needs special training or tools."]];

// The page's own script, written as a real function so it is copied exactly (no escaping to get wrong).
function siteScript(C) {
  var MSG = { name: "Please enter your name.", phone: "Please enter a phone number with area code (10 digits).", email: "Please check the email address, or leave it empty.", service: "Please choose a service.", consent: "Please tick the box so we can contact you." };
  var ready = C.endpoint && C.endpoint.indexOf("example.invalid") === -1;
  // Static Forms (staticforms.dev) emails the business. Its form key is public by design: it can send to one form, never read.
  var staticKey = /^https:\/\/api\.staticforms\.dev\/submit\?apiKey=([\w-]+)$/.exec(C.endpoint || "");
  function sendStaticForms(data) {
    var body = { apiKey: staticKey[1], subject: C.business + ": " + data.service + " request", honeypot: data.website, Name: data.name, Phone: data.phone, Service: data.service };
    if (data.email) body.email = data.email;
    if (data.message) body.Message = data.message;
    return fetch("https://api.staticforms.dev/submit", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); }).then(function (d) { return { ok: !!d && d.success === true }; });
  }
  // a form service that never answers must not leave the visitor on "Sending...": give up after 20 seconds and say so
  function send(data) {
    if (!ready) return Promise.resolve({ ok: false, notReady: true });
    var timer, late = new Promise(function (done) { timer = setTimeout(function () { done({ ok: false }); }, 20000); });
    return Promise.race([staticKey ? sendStaticForms(data) : sendScript(data), late]).then(function (d) { clearTimeout(timer); return d; }, function (e) { clearTimeout(timer); throw e; });
  }
  function sendScript(data) {
    return fetch(C.endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) }).then(function (r) { return r.json(); });
  }
  function setErr(form, n, msg) { var el = form.elements[n], e = document.getElementById(form.id + "-" + n + "-err"); if (!el || !e) return; if (msg) { el.setAttribute("aria-invalid", "true"); e.textContent = msg; } else { el.removeAttribute("aria-invalid"); e.textContent = ""; } }
  function wire(form) {
    if (!form) return;
    var status = form.querySelector(".status"), btn = form.querySelector("button[type=submit]"), label = btn.textContent;
    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); if (btn.disabled) return;
      var E = form.elements, digits = (E.phone.value || "").replace(/[^0-9]/g, ""), email = E.email ? E.email.value.trim() : "";
      var bad = { name: !E.name.value.trim(), phone: digits.length < 10 || digits.length > 15, consent: !E.consent.checked };
      if (E.email) bad.email = email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      if (E.service) bad.service = !E.service.value;
      var wrong = Object.keys(bad).filter(function (k) { setErr(form, k, bad[k] ? MSG[k] : ""); return bad[k]; });
      if (wrong.length) { status.textContent = wrong.length === 1 ? MSG[wrong[0]] : "Please fix the " + wrong.length + " highlighted fields."; E[wrong[0]].focus(); return; }
      btn.disabled = true; btn.textContent = "Sending..."; status.textContent = "Sending...";
      send({ business: C.business, name: E.name.value.trim(), phone: E.phone.value.trim(), email: email, service: E.service ? E.service.value : "Call back",
        message: E.message ? E.message.value.trim() : "", consent: true, page: location.href, website: E.website ? E.website.value : "" })
        .then(function (d) { if (d && d.ok === true) { status.textContent = C.thanks; form.reset(); } else status.textContent = d && d.notReady ? C.notReady : C.fail; })
        .catch(function () { status.textContent = C.fail; })
        .then(function () { btn.disabled = false; btn.textContent = label; });
    });
  }
  wire(document.getElementById("cb")); wire(document.getElementById("lead"));
  var sel = document.querySelector("#lead select[name=service]");
  Array.prototype.forEach.call(document.querySelectorAll("[data-svc]"), function (a) { a.addEventListener("click", function () { if (sel) sel.value = a.getAttribute("data-svc"); }); });
}

const SETTINGS_KEY = "carcass.webStudio.settings";
// the owner can paste a Static Forms key on its own; everything after this sees one full address
const formEndpoint = v => /^[\w-]{10,}$/.test(v) ? "https://api.staticforms.dev/submit?apiKey=" + v : v;
WB.settings = () => { const s = ls.get(SETTINGS_KEY, {}) || {}; return { provider: str(s.provider, 80), contact: str(s.contact, 120), endpoint: formEndpoint(str(s.endpoint, 400)) }; };
WB.setSettings = s => ls.set(SETTINGS_KEY, { ...WB.settings(), ...s });
const missingSettings = (kind, st) => [...(kind === "preview" && !st.provider ? ["PROVIDER"] : []), ...(kind === "preview" && !st.contact ? ["CONTACT"] : []),
  ...(!/^https:\/\//i.test(st.endpoint || "") || /example\.invalid/.test(st.endpoint) ? ["FORM_ENDPOINT"] : [])];
const titleOf = s => s.kind === "preview" ? (t => t.length > 65 ? `Sample preview: ${s.name}` : t)(`Sample preview: ${s.name} · ${s.city}`) : s.kind === "demo" ? `${s.name} (demo) · ${s.trade} in ${s.city}` : (s.seo.title || `${s.trade} in ${s.city} | ${s.name}`);
function descOf(s) {
  if (s.kind !== "preview") return s.seo.description || s.sub;
  const base = `Sample website preview for ${s.name}, ${String(s.trade).toLowerCase()} in ${s.city}. Not the official site.`, off = s.official ? ` Official site: ${s.official.replace(/^https?:\/\//, "").replace(/\/$/, "")}.` : "";
  return (base + off).length <= 160 ? base + off : base.length <= 160 ? base : base.slice(0, 157) + "...";
}

function build(recipe, opts = {}) {
  const s = recipe && recipe.raw ? recipe : norm(recipe), st = { provider: "", contact: "", endpoint: "", ...(opts.settings || {}) }; st.endpoint = formEndpoint(st.endpoint || "");
  const demo = s.kind === "demo", preview = s.kind === "preview", client = s.kind === "client", T = s.theme, E = H;
  const name = s.name || "Business name", trade = s.trade || "Local services", city = s.city || "your area", plain = name.replace(/\.$/, "");
  const host = s.official ? s.official.replace(/^https?:\/\//, "").replace(/\/$/, "") : "";
  const ph = s.phone, areas = s.areas.length ? s.areas : [city], services = s.services.length ? s.services : [{ name: trade, desc: "", icon: "" }];
  const text = (trade + " " + services.map(x => x.name).join(" ") + " " + s.sub).toLowerCase();
  const homes = s.audience ? s.audience !== "businesses" : /residential|home|house|condo/.test(text) || (demo && !/hair|salon/.test(text));
  const biz = s.audience ? s.audience !== "homes" : /commercial|business|office|tenant|industrial/.test(text);
  const who = homes && biz ? "homes and businesses" : homes ? "homes" : biz ? "businesses" : "";
  const place = E(city.split(",")[0]);
  let headline = who && trade.length <= 22 ? `${E(trade)} for ${who} in <em>${place}</em>` : `${E(trade)} in <em>${place}</em>`;
  if (/hair|salon/.test(trade.toLowerCase())) headline = `Cuts, colour and styling in <em>${E(city)}</em>`;
  const tel = (p, inner, cls = "") => p ? `<a${cls ? ` class="${cls}"` : ""} href="tel:${E(p.tel)}">${inner}</a>` : "";
  const callbtn = (cls, label) => ph ? tel(ph, `${icon("phone", 18)}<span>${E(label)}</span>`, "btn " + cls) : "";
  const missing = missingSettings(s.kind, st);
  const provider = st.provider ? E(st.provider) : "the website provider", contact = st.contact ? `<a href="mailto:${E(st.contact)}">${E(st.contact)}</a>` : "the provider (contact not set)";
  const notice = demo ? `<div class="notice" role="note"><div class="wrap">${icon("info", 17)}<div><strong>Demo site.</strong> ${E(name)} is a fictional business; the phone number is a placeholder.</div></div></div>`
    : preview ? `<div class="notice" role="note"><div class="wrap">${icon("info", 17)}<div><strong>Sample preview, not the official site.</strong> This page was made by ${provider} as an unrequested example, using information published by ${E(plain)}. ${E(name)} has not hired us, endorsed this page or approved it.${host ? ` Official site: <a href="${E(s.official)}">${E(host)}</a>.` : ""} To ask for this page to be taken down, email ${contact}.</div></div></div>` : "";
  const hours1 = s.hours.length ? `${s.hours[0][0]}, ${s.hours[0][1]}`.replace(/, $/, "") : "";
  const utilL = [`<span>${icon("pin", 15)}Serving ${E(areas[0])}</span>`].concat(hours1 ? [`<span>${icon("clock", 15)}${E(hours1)}</span>`] : []);
  const utilR = s.emergency ? `<span>${icon("alert", 15)}${E(s.emergency.label)}: ${tel(s.emergency, E(s.emergency.show))}</span>` : ph ? `<span>${icon("phone", 15)}${tel(ph, E(ph.show))}</span>` : `<span>${icon("phone", 15)}Phone: to confirm</span>`;
  const trust = [];
  if (who) trust.push(["home", homes && biz ? "Residential & commercial" : homes ? "Residential" : "Commercial", "Work for " + who]);
  if (s.emergency) trust.push(["alert", s.emergency.label, s.emergency.show]);
  trust.push(["pin", "Service area", areas.slice(0, 3).join(", ") + (areas.length > 3 ? " and more" : "")]);
  if (hours1) trust.push(["clock", "Hours", hours1]); else if (ph) trust.push(["phone", "Call", ph.show]); else trust.push(["check", "Request online", "Use the form to get in touch"]);
  const trustHtml = trust.slice(0, 4).map(([i, t, d]) => `<li><span class="ico">${icon(i, 22)}</span><div><b>${E(t)}</b><span>${E(d)}</span></div></li>`).join("");
  const svcs = services.map(x => `<li><span class="ico">${icon(x.icon || iconFor(x.name), 24)}</span><h3>${E(x.name)}</h3><p>${E(x.desc || descFor(x.name))}</p><a href="#quote" data-svc="${E(x.name)}">Request this service &rarr;</a></li>`).join("");
  const heroIcons = [...new Set(services.map(x => x.icon || iconFor(x.name)).filter(i => i !== "check").concat(["wrench", "flame", "bolt"]))].slice(0, 3);
  const hours = s.hours.length ? `<dl class="hours">${s.hours.map(([d, h]) => `<div><dt>${E(d)}</dt><dd>${E(h)}</dd></div>`).join("")}</dl>` : "";
  const phonebig = ph ? tel(ph, `<span class="ico">${icon("phone", 22)}</span><span><small>Prefer to talk? Call</small><b>${E(ph.show)}</b></span>`, "phonebig")
    : `<div class="phonebig"><span class="ico">${icon("phone", 22)}</span><span><small>Phone</small><b>To confirm</b></span></div>`;
  const contactList = (ph ? `<li>${tel(ph, E(ph.show))}</li>` : "<li>Phone: to confirm</li>") + (s.emergency ? `<li>${E(s.emergency.label)}: ${tel(s.emergency, E(s.emergency.show))}</li>` : "")
    + s.hours.map(([d, h]) => `<li>${E(d)}${h ? ": " + E(h) : ""}</li>`).join("") + '<li><a href="#quote">Request a quote</a></li>';
  // a client site is one file, so its privacy notice is a section of the page (demos and previews link to the owner's privacy.html)
  const privacyHref = client ? "#privacy" : "privacy.html", staticForms = /^https:\/\/api\.staticforms\.dev\//.test(st.endpoint);
  const privacy = client ? `<section class="block" id="privacy" style="padding-block:48px;scroll-margin-top:64px"><div class="wrap" style="max-width:820px"><h2 style="font-size:24px;margin-bottom:12px">Privacy notice</h2>
<p>When you send a form on this page, ${E(name)} receives your name, phone number and the service you chose, plus your email address and message if you add them. They are used to answer your request.</p>${staticForms ? `
<p>The form is delivered by email through Static Forms (staticforms.dev), which also keeps a copy, for up to one year on its free plan.</p>` : ""}
<p>This page sets no cookies. To ask what is held about you or to have it deleted, ${ph ? `call <span style="white-space:nowrap">${E(ph.show)}</span>` : "use the form above"}.</p></div></section>` : "";
  const legal = demo ? "<p>Demo only: a fictional business and a placeholder phone number, built to show what a site can look like.</p><p><a href=\"privacy.html\">Privacy notice</a></p>"
    : preview ? `<p>Sample preview by ${provider}, ${st.contact ? contact : "contact not set"}. Not affiliated with ${E(plain)}.${host ? ` Official site: <a href="${E(s.official)}">${E(host)}</a>.` : ""}</p><p>Remove this page: ${st.contact ? contact : "contact not set"}. Removal requests are handled within 2 business days. <a href="privacy.html">Privacy notice</a></p>`
    : `<p>&copy; ${new Date().getFullYear()} ${E(name)}. <a href="${privacyHref}">Privacy notice</a></p>`;
  // optional sections: "how it works", FAQ and booking only on demos and client sites; safety steps anywhere
  const ok = x => s.extras.includes(x) && (x === "safety" || !preview);
  const steps = s.steps.length >= 2 ? s.steps : ["Tell us what you need", "We call you back to talk it through", "We book a time that suits you"];
  const how = ok("how") ? `<section class="block" id="how"><div class="wrap"><div class="kicker">How it works</div><h2 style="font-size:clamp(26px,3vw,38px);margin-bottom:28px">Getting help is simple</h2><ol class="steps">${steps.slice(0, 4).map(t => `<li><b>${E(t)}</b></li>`).join("")}</ol></div></section>` : "";
  const faq = ok("faq") && s.faq.length ? `<section class="block soft" id="faq"><div class="wrap faq"><div class="kicker">Questions</div><h2 style="font-size:clamp(26px,3vw,38px);margin-bottom:24px">Common questions</h2>${s.faq.map(f => `<details><summary>${E(f.q)}</summary><p>${E(f.a)}</p></details>`).join("")}</div></section>` : "";
  const [, safeTitle, safeSteps] = safetyFor(trade + " " + services.map(x => x.name).join(" "));
  const safety = ok("safety") ? `<section class="block" id="safety"><div class="wrap"><div class="safety"><h2>${E(safeTitle)}</h2><ol>${safeSteps.map(t => `<li>${E(t)}</li>`).join("")}</ol><p>General safety advice. In an emergency, call 911.</p></div></div></section>` : "";
  const booking = ok("booking") && s.booking ? `<p>${s.booking.url ? `<a class="btn btn-accent" href="${E(s.booking.url)}">${E(s.booking.label)}</a>` : ""}${s.booking.note ? ` <span>${E(s.booking.note)}</span>` : ""}</p>` : "";
  const field = (f, n, lab, extra = "") => `<div class="field"><label for="${f}-${n}">${lab}</label><input id="${f}-${n}" name="${n}" ${extra} aria-describedby="${f}-${n}-err" required><div id="${f}-${n}-err" class="err"></div></div>`;
  const consent = f => `<div class="field full"><label class="consent" for="${f}-consent"><input id="${f}-consent" type="checkbox" name="consent" aria-describedby="${f}-consent-err" required><span>I agree to be contacted about my request. See the <a href="${privacyHref}">privacy notice</a>.</span></label><div id="${f}-consent-err" class="err"></div></div>`;
  const title = titleOf({ ...s, name, trade, city }), desc = descOf({ ...s, name, trade, city });
  const thanks = demo ? "Thanks, your request was sent. We'll contact you about it." : preview ? "Thanks, your request was sent. This is a sample page, so the website provider (not the business) will reply." : "Thanks, your request was sent. We'll be in touch soon.";
  const fail = ph ? "Couldn't send. Please call the number above instead." : "Couldn't send. Please try again later.";
  const cfg = { endpoint: st.endpoint || "https://example.invalid/FORM_ENDPOINT", business: name + (demo ? " (demo)" : preview ? " (sample preview)" : ""), thanks, fail,
    notReady: ph ? "This form isn't connected yet. Please call the number above." : "This form isn't connected yet." };
  const ld = client ? `<script type="application/ld+json">${jsonIn({ "@context": "https://schema.org", "@type": "LocalBusiness", name, description: s.sub || undefined, telephone: ph ? ph.tel : undefined, areaServed: areas, url: s.official || undefined })}${SCRIPT_END}` : "";
  const head = "<" + `!-- ${preview ? "PLAN A SAMPLE PREVIEW" : demo ? "DEMO SITE (fictional business)" : "CLIENT SITE"}: ${H(name).replace(/--/g, "-")} (${H(city).replace(/--/g, "-")}). Built in the Carcass Web Studio from a .site.json recipe (Plan A v2 design). ${preview ? "Facts only from what the business publishes; wording per plan-a-preview-wording-check.md. No logos, photos, reviews, prices or claims. " : ""}Settings: ${missing.length ? "missing " + missing.join(", ") + " (set them in the Web Studio and download again)" : "all set"}. --` + ">";
  return `<!DOCTYPE html>
${head}
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="${client ? "index,follow" : "noindex,nofollow"}"><meta name="theme-color" content="${T.brand}">
<title>${E(title)}</title><meta name="description" content="${E(desc)}">${s.seo.keywords.length && client ? `<meta name="keywords" content="${E(s.seo.keywords.join(", "))}">` : ""}
<style>${CSS.replace("BRAND2", T.brand2).replace("BRAND", T.brand).replace("ACCENT", T.accent).replace("ONACC", T.onAccent).replace("KICKER", T.kicker)}</style>${ld}</head><body>
${missing.length ? `<p id="unset" role="alert">Not ready to share: set ${missing.join(", ")} in the Web Studio settings, then download again.</p>` : ""}
${notice}
<div class="util"><div class="wrap"><div class="l">${utilL.join("")}</div><div class="r">${utilR}</div></div></div>
<header class="topbar"><div class="wrap"><a class="wordmark" href="#top"><b>${E(name)}</b><small>${E(trade)} · ${E(city)}</small></a>
<nav class="links" aria-label="Sections"><a href="#services">Services</a><a href="#area">Service area</a>${faq ? '<a href="#faq">FAQ</a>' : ""}<a href="#quote">Contact</a></nav>
<div class="tb-cta">${ph ? tel(ph, `<small>Call</small><b>${E(ph.show)}</b>`, "tb-phone") : ""}<a class="btn btn-accent btn-sm" href="#quote">Get a quote</a></div></div></header>
<main id="top">
<section class="hero">${heroArt(heroIcons)}<div class="wrap"><div>
<div class="pill"><i></i>${E(trade)} · ${E(city)}</div>
<h1>${headline}</h1>
<p class="lead">${E(s.sub || `${trade} in ${city} and area.`)}</p>
<div class="cta">${ph ? callbtn("btn-accent", "Call " + ph.show) : ""}<a class="btn ${ph ? "btn-line" : "btn-accent"}" href="#quote">${E(s.formTitle)}</a></div></div>
<div class="callback"><h2>Request a call back</h2><p>Leave your name and number and you'll get a call back.</p>
<form id="cb" novalidate>${field("cb", "name", "Name", 'autocomplete="name"')}${field("cb", "phone", 'Phone <span class="opt">(with area code)</span>', 'type="tel" inputmode="tel" autocomplete="tel"')}${consent("cb")}
<div class="full"><button class="btn btn-brand" type="submit">Call me back</button></div><div class="status full" role="status" aria-live="polite"></div></form></div>
</div></section>
<div class="trust"><div class="wrap"><ul>${trustHtml}</ul></div></div>
<section class="block soft" id="services"><div class="wrap"><div class="head"><div><div class="kicker">Services</div><h2>${demo || client ? "What we can help with" : "Services offered by " + E(plain)}</h2></div>
<p>${demo ? "Sample services for a fictional business." : preview ? "Each service below is listed on the business's own website. Pick one to send a request." : "Pick a service to send a request."}</p></div>
<ul class="svc">${svcs}</ul></div></section>
${how}
<section class="block" id="area"><div class="wrap areaGrid">${mapArt(areas.length)}<div class="sec"><div class="kicker">Service area</div><h2>${areas.length === 1 ? "Serving " + E(areas[0]) : demo || client ? "Where we work" : "Where " + E(plain) + " works"}</h2>
<ul class="areas">${areas.map(a => `<li>${icon("pin", 15)}${E(a)}</li>`).join("")}</ul>${hours}</div></div></section>
${safety}${faq}
<section class="block soft" id="quote-wrap"><div class="wrap"><div class="band" id="quote"><div><div class="kicker">Contact</div><h2>${E(s.formTitle)}</h2>
<p>Tell us what you need and the best way to reach you.</p>${booking}${phonebig}</div>
<div class="formcard"><form id="lead" novalidate>${field("lead", "name", "Name", 'autocomplete="name"')}${field("lead", "phone", 'Phone <span class="opt">(with area code)</span>', 'type="tel" inputmode="tel" autocomplete="tel"')}
<div class="field"><label for="lead-email">Email <span class="opt">(optional)</span></label><input id="lead-email" name="email" type="email" autocomplete="email" aria-describedby="lead-email-err"><div id="lead-email-err" class="err"></div></div>
<div class="field"><label for="lead-service">Service</label><select id="lead-service" name="service" aria-describedby="lead-service-err" required><option value="">Choose one</option>${services.map(x => `<option>${E(x.name)}</option>`).join("")}<option>Other</option></select><div id="lead-service-err" class="err"></div></div>
<div class="field full"><label for="lead-message">What do you need? <span class="opt">(optional)</span></label><textarea id="lead-message" name="message" rows="3"></textarea></div>
<div class="hp" aria-hidden="true"><label for="lead-website">Leave this empty</label><input id="lead-website" name="website" tabindex="-1" autocomplete="off"></div>
${consent("lead")}<div class="full"><button class="btn btn-accent" type="submit">Send request</button></div><div class="status full" role="status" aria-live="polite"></div></form></div></div></div></section>
${privacy}</main>
<footer><div class="wrap"><div class="cols"><div><h2>${E(name)}</h2><p>${E(trade)} · ${E(city)}</p>${host && !demo ? `<p>Official site: <a href="${E(s.official)}">${E(host)}</a></p>` : ""}</div>
<div><h3>Services</h3><ul>${services.slice(0, 6).map(x => `<li><a href="#services">${E(x.name)}</a></li>`).join("")}</ul></div><div><h3>Service area</h3><ul>${areas.slice(0, 6).map(a => `<li>${E(a)}</li>`).join("")}</ul></div><div><h3>Contact</h3><ul>${contactList}</ul></div></div>
<div class="legal">${legal}</div></div></footer>
<div class="mbar${ph ? "" : " one"}">${callbtn("btn-brand", "Call now")}<a class="btn btn-accent" href="#quote">Get a quote</a></div>
<script>
// Settings come from the Web Studio (provider, contact, form endpoint). Download the page again after changing them.
(${siteScript.toString()})(${jsonIn(cfg)});
${SCRIPT_END}</body></html>
`;
}
WB.build = build;

/* ---------- the grader ---------- */
const WORDING = [   // previews of real businesses: only what the business publishes, no claims
  [/\b(reviews?|reviewed|ratings?|rated|testimonials?|stars?|five[- ]star|5[- ]star)\b|★/i, "reviews or ratings"],
  [/\b(\d+\+?\s*(years?|yrs)\b|years (of|in) (business|experience)|since (19|20)\d\d|decades?|established in|est\.\s*(19|20)\d\d)/i, "years in business"],
  [/\b(guarantee[ds]?|guaranteeing|warrant(y|ies|eed)|satisfaction|money[- ]back|no[- ]risk)\b/i, "guarantees"],
  [/\$\s?\d|\b\d+\s?% off\b|\b(free (estimates?|quotes?|inspections?|consultations?)|discounts?|coupons?|promo(tion)?s?|cheap(est)?|lowest prices?|best prices?|affordable|prices?|pricing|rates? from|financing|special offers?|limited[- ]time|exclusive offers?|deals?)\b/i, "prices or offers"],
  [/\b(licen[cs]ed|insured|bonded|certified|accredited|registered master|red seal)\b/i, "licensed, insured or certified"],
  [/\b(best|#1|number one|top[- ]rated|leading|trusted|award[- ]winning|most reliable|unbeatable)\b/i, "superlatives"],
];
const textOfRecipe = (R, skip = []) => { const out = []; const walk = (v, k) => { if (k === "theme" || k === "kind" || k === "official" || k === "url" || skip.includes(k)) return; if (typeof v === "string") out.push(v); else if (Array.isArray(v)) v.forEach(x => walk(x)); else if (v && typeof v === "object") Object.entries(v).forEach(([kk, x]) => walk(x, kk)); }; walk(R); return out; };
const visibleText = html => String(html).replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, "\n").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&rarr;/g, "→").replace(/\n\s*\n+/g, "\n");
const is555 = d => d && d.length === 10 && d.slice(3, 6) === "555", isFiction = d => is555(d) && d.slice(6, 8) === "01";
function check(recipe, opts = {}) {
  const R = parse(recipe), must = [], should = [];
  if (!R) return { score: 0, grade: "F", must: ["The recipe isn't valid JSON. Save one JSON object (see the recipe format)."], should: [], settings: [], kind: "?", title: "", description: "", bytes: 0 };
  const s = norm(R), kindGiven = ["preview", "demo", "client"].includes(String(R.kind || "").toLowerCase());
  if (!kindGiven) must.push('Set "kind" to "preview" (a real business that hasn\'t hired us), "demo" (fictional) or "client" (a paying client).');
  if (!s.name) must.push('Add "name": the business name.');
  if (!s.trade) must.push('Add "trade" (for example "Plumbing").');
  if (!s.city) must.push('Add "city" (for example "Calgary, AB").');
  if (!s.services.length) must.push('Add "services": at least one, as the business lists them.');
  else if (s.services.length < 3) should.push("List 3 or more services if the business offers them; the page looks thin with fewer.");
  else if (s.services.length > 12) should.push("Keep to 12 services or fewer; group similar ones.");
  if (!s.areas.length) must.push('Add "areas": the places served.');
  if (!s.sub) should.push('Add "sub": one plain sentence under the headline (what they do and where).');
  if (!s.hours.length) should.push('Add "hours" if they are published, e.g. [["Mon–Fri", "8 am – 5 pm"]].');
  if (s.kind === "preview") {
    if (!s.official) must.push('Previews must name the business\'s official site: add "official" (https://...).');
    if (s.extras.some(x => x !== "safety")) must.push("How it works, FAQ and booking are for demos and client sites only. On a preview they would put words in the business's mouth: remove them from extras.");
  }
  if (s.kind !== "preview" && s.extras.includes("faq") && !s.faq.length) should.push('extras has "faq" but there are no questions: add faq [{"q": "...", "a": "..."}].');
  if (s.kind !== "preview" && s.extras.includes("booking") && !(s.booking && (s.booking.url || s.booking.note))) should.push('extras has "booking" but no booking {url or note}.');
  if (s.booking && s.booking.url && !/^https:/.test(s.booking.url)) should.push("The booking link should start with https://.");
  // phones: real businesses never use a 555 placeholder; demos always do (555-01xx is reserved for fiction)
  for (const [p, label] of [[s.phone, "phone"], [s.emergency, "emergency phone"]]) {
    if (!p) continue;
    if (s.kind === "demo" && !isFiction(p.digits)) must.push(`Demos use a fictional number: make the ${label} a 555-01xx number, e.g. (555) 555-0100.`);
    if (s.kind !== "demo" && is555(p.digits)) must.push(`The ${label} is a 555 placeholder. A real business needs its real number from the fact check.`);
    if (p.digits.length !== 10) should.push(`The ${label} should be 10 digits with area code.`);
  }
  if (!s.phone) (s.kind === "preview" ? should : must).push(s.kind === "preview" ? 'No phone: the page shows "Phone: to confirm". Add the published number if the fact check has it.' : 'Add "phone".');
  // wording
  if (s.kind !== "client") {
    const words = textOfRecipe(R, ["name"]).join("\n");   // the business's own name is a published fact
    for (const [re, what] of WORDING) { const m = words.match(re); if (m) (s.kind === "preview" ? must : should).push(`${s.kind === "preview" ? "Previews" : "Demos"} can't mention ${what}: "${m[0]}". Use only neutral facts the business publishes.`); }
  }
  const html = build(s, { settings: opts.settings || {} });
  if (typeof lintText === "function") {
    const flags = [...lintText(textOfRecipe(R).join("\n")), ...lintText(visibleText(html))];
    for (const f of [...new Set(flags)].slice(0, 6)) must.push("Text check: " + f.replace(/^line \d+: /, ""));
  }
  // contrast: white on the brand colour, button text on the accent, the small headings
  const T = s.theme, cw = contrast(T.brand, "#FFFFFF"), ca = contrast(T.accent, T.onAccent), ck = contrast(T.kicker, "#F4F6F9");
  if (cw < 4.5) must.push(`White text on the brand colour ${T.brand} has contrast ${cw.toFixed(1)}:1; it needs 4.5:1. Pick a darker brand colour or a theme.`);
  if (ca < 4.5) must.push(`Button text on the accent ${T.accent} has contrast ${ca.toFixed(1)}:1; it needs 4.5:1. Pick another accent or a theme.`);
  const cb = contrast(T.accent, T.brand); if (cb < 3) should.push(`The highlighted headline word (${T.accent} on ${T.brand}) is hard to read (${cb.toFixed(1)}:1); it needs 3:1 for large text.`);
  if (ck < 3) should.push(`The small section labels (${T.kicker}) are hard to read (${ck.toFixed(1)}:1). Pick a stronger accent.`);
  if (R.theme && typeof R.theme === "string" && !THEMES[String(R.theme).toLowerCase()]) should.push(`Unknown theme "${R.theme}". Use one of: ${Object.keys(THEMES).join(", ")}.`);
  // title, description, size
  const title = titleOf(s), description = descOf(s), bytes = typeof Blob !== "undefined" ? new Blob([html]).size : html.length;
  if (s.kind !== "preview" && (title.length < 30 || title.length > 65)) should.push(`The page title is ${title.length} characters; 30-65 shows best in search results${s.kind === "client" ? ' (set seo.title)' : ""}.`);
  if (s.kind !== "preview" && (description.length < 70 || description.length > 160)) should.push(`The description is ${description.length} characters; aim for 70-160 (${s.kind === "client" ? "set seo.description" : "lengthen or shorten sub"}).`);
  if (bytes > 150000) should.push(`The page is ${Math.round(bytes / 1024)} KB; keep it under about 150 KB so it loads fast on phones.`);
  if (/<(?:link)\b|@(?:import)|\bsrc=(?:")https?:/i.test(html)) must.push("The page loads something from another site. Use only what the Web Studio builds.");
  const settings = missingSettings(s.kind, opts.settings || WB.settings());
  const score = Math.max(0, 100 - must.length * 12 - should.length * 4);
  let grade = score >= 90 ? "A" : score >= 80 ? "B" : score >= 70 ? "C" : score >= 60 ? "D" : "F";
  if (must.length && grade < "C") grade = "C";
  return { score, grade, must, should, settings, kind: s.kind, title, description, bytes };
}
WB.check = check;
WB.contrast = contrast;
WB.themes = () => Object.fromEntries(Object.entries(THEMES).map(([k, v]) => [k, { ...v, onAccent: onColour(v.accent) }]));
function report(name, r) {
  const L = [`${name}: ${r.score}/100 (${r.grade}).`];
  if (r.must.length) L.push(`Must fix (${r.must.length}):`, ...r.must.map(x => "- " + x));
  if (r.should.length) L.push(`Should fix (${r.should.length}):`, ...r.should.map(x => "- " + x));
  if (!r.must.length && !r.should.length) L.push("Nothing to fix. The page meets the Plan A rules.");
  L.push("Owner settings (not scored, not yours to set): PROVIDER, CONTACT and FORM_ENDPOINT are filled in by the owner in the Web Studio.");
  return L.join("\n");
}
WB.report = report;

/* ---------- hooks the page calls ---------- */
const isSite = n => /\.site\.json$/i.test(String(n || ""));
WB.onSave = function onSave(name, body) {
  if (!isSite(name)) return "";
  try {
    if (!parse(body)) return "\nWeb Studio: this .site.json isn't valid JSON, so it can't be built. Save one JSON object.";
    WB._dirty = true;
    return "\nWeb Studio check, " + report(name, check(body));
  } catch (e) { return ""; }
};
WB.agentTools = function agentTools(agent, logStep = () => {}) {
  return [{ name: "check_site", description: "Grade a .site.json website recipe in the Web Studio: builds the page and returns a score out of 100, a grade, and the must-fix and should-fix items (Plan A wording rules, phone numbers, contrast, title and description length, size). Fix every must-fix item and save the recipe again.",
    inputSchema: { type: "object", properties: { name: { type: "string", description: "the recipe file, e.g. plan-a-preview-3.site.json" } }, required: ["name"] },
    execute: async ({ name }) => {
      if (!isSite(name)) throw new Error("check_site grades .site.json recipes (e.g. plan-a-preview-3.site.json). For other files use lint_file.");
      const f = await findFile(name, true), r = check(f.content);
      logStep(`checked site ${f.name}: ${r.score}/100 (${r.grade})`);
      return report(f.name, r);
    } }];
};

/* ---------- sites on file ---------- */
WB.list = () => { try { const seen = new Map(); for (const f of S.files || []) if (isSite(f.name)) { const k = f.name.toLowerCase(), o = seen.get(k); if (!o || (f.createdAt || 0) > (o.createdAt || 0)) seen.set(k, f); } return [...seen.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); } catch { return []; } };
const BODY = new Map();
async function recipeOf(f) {
  const k = f.id + ":" + (f.createdAt || 0); if (BODY.has(k)) return BODY.get(k);
  let body = null; try { body = await fileBody(f); } catch {}
  const text = typeof body === "string" ? body : (body?.content || ""), out = { text, recipe: parse(text), result: check(text) };
  BODY.set(k, out); if (BODY.size > 80) BODY.delete(BODY.keys().next().value); return out;
}
WB.recipeOf = recipeOf;

/* ---------- thumbnails: a canvas mock-up of the page ---------- */
function thumb(recipe, W = 480) {
  const s = norm(recipe), T = s.theme, Hh = Math.round(W * 0.625), c = document.createElement("canvas"); c.width = W; c.height = Hh;
  const g = c.getContext("2d"), k = W / 480, F = (wt, px) => `${wt} ${Math.round(px * k)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const rr = (x, y, w, h, r, fill) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fillStyle = fill; g.fill(); };
  const fit = (t, w) => { t = String(t); while (t.length > 1 && g.measureText(t).width > w) t = t.slice(0, -2) + "…"; return t; };
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, W, Hh); g.textBaseline = "middle";
  let y = 0;
  if (s.kind !== "client") { g.fillStyle = "#FFF8E1"; g.fillRect(0, 0, W, 12 * k); g.fillStyle = "#3D3315"; g.font = F("600", 6.5); g.fillText(fit(s.kind === "demo" ? "Demo site: a fictional business" : "Sample preview, not the official site", W - 20 * k), 10 * k, 6 * k); y = 12 * k; }
  g.fillStyle = T.brand2; g.fillRect(0, y, W, 11 * k); g.fillStyle = "rgba(255,255,255,.85)"; g.font = F("500", 6); g.fillText(fit("Serving " + (s.areas[0] || s.city || ""), W / 2), 10 * k, y + 5.5 * k);
  if (s.phone) { g.textAlign = "right"; g.fillText(s.phone.show, W - 10 * k, y + 5.5 * k); g.textAlign = "left"; } y += 11 * k;
  g.fillStyle = "#FFFFFF"; g.fillRect(0, y, W, 26 * k); g.fillStyle = T.brand; g.font = F("800", 10); g.fillText(fit(s.name || "Business name", W * 0.5), 10 * k, y + 11 * k);
  g.fillStyle = "#566070"; g.font = F("600", 5); g.fillText(fit((s.trade + " · " + s.city).toUpperCase(), W * 0.5), 10 * k, y + 19 * k);
  rr(W - 62 * k, y + 6 * k, 52 * k, 14 * k, 4 * k, T.accent); g.fillStyle = T.onAccent; g.font = F("700", 6); g.textAlign = "center"; g.fillText("Get a quote", W - 36 * k, y + 13 * k); g.textAlign = "left";
  y += 26 * k; g.fillStyle = "#E4E8EE"; g.fillRect(0, y - 1, W, 1);
  const heroH = 108 * k, gr = g.createLinearGradient(0, y, W, y + heroH); gr.addColorStop(0, T.brand2); gr.addColorStop(0.6, T.brand); gr.addColorStop(1, T.brand); g.fillStyle = gr; g.fillRect(0, y, W, heroH);
  g.strokeStyle = "rgba(255,255,255,.22)"; g.lineWidth = 1.2 * k; g.beginPath(); const hx = W * 0.47, hy = y + heroH; g.moveTo(hx, hy); g.lineTo(hx, hy - 40 * k); g.lineTo(hx + 30 * k, hy - 64 * k); g.lineTo(hx + 60 * k, hy - 40 * k); g.lineTo(hx + 60 * k, hy); g.stroke();
  rr(14 * k, y + 14 * k, 72 * k, 10 * k, 5 * k, "rgba(255,255,255,.14)"); g.fillStyle = "#FFFFFF"; g.font = F("700", 4.8); g.fillText(fit((s.trade + " · " + s.city).toUpperCase(), 64 * k), 20 * k, y + 19 * k);
  g.font = F("800", 15); const words = `${s.trade || "Local services"} in ${String(s.city || "your area").split(",")[0]}`.split(" "), lines = []; let line = "";
  for (const w of words) { if (line && g.measureText(line + " " + w).width > W * 0.52) { lines.push(line); line = w; } else line = line ? line + " " + w : w; } lines.push(line);
  lines.slice(0, 3).forEach((t, i) => { g.fillStyle = i === lines.length - 1 ? T.accent : "#FFFFFF"; g.fillText(t, 14 * k, y + 38 * k + i * 17 * k); });
  const by = y + 38 * k + Math.min(3, lines.length) * 17 * k + 4 * k; rr(14 * k, by, 58 * k, 14 * k, 4 * k, T.accent); g.fillStyle = T.onAccent; g.font = F("700", 6); g.fillText("Call now", 24 * k, by + 7 * k);
  g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 1; g.strokeRect(78 * k, by, 58 * k, 14 * k); g.fillStyle = "#FFFFFF"; g.fillText(fit(s.formTitle, 50 * k), 84 * k, by + 7 * k);
  const cx = W * 0.64, cw = W * 0.32; rr(cx, y + 12 * k, cw, heroH - 24 * k, 7 * k, "#FFFFFF"); g.fillStyle = "#121620"; g.font = F("800", 7.5); g.fillText("Request a call back", cx + 9 * k, y + 24 * k);
  for (let i = 0; i < 2; i++) { g.strokeStyle = "#CFD5DE"; g.lineWidth = 1; g.strokeRect(cx + 9 * k, y + (34 + i * 18) * k, cw - 18 * k, 12 * k); }
  rr(cx + 9 * k, y + 72 * k, cw - 18 * k, 13 * k, 4 * k, T.brand); g.fillStyle = "#FFFFFF"; g.font = F("700", 6); g.textAlign = "center"; g.fillText("Call me back", cx + cw / 2, y + 78.5 * k); g.textAlign = "left";
  y += heroH; g.fillStyle = "#F4F6F9"; g.fillRect(0, y, W, Hh - y);
  g.fillStyle = T.kicker; g.font = F("800", 5); g.fillText("SERVICES", 14 * k, y + 10 * k);
  const n = Math.max(1, Math.min(4, s.services.length || 3)), gap = 8 * k, cwid = (W - 28 * k - gap * (n - 1)) / n;
  for (let i = 0; i < n; i++) { const x = 14 * k + i * (cwid + gap), yy = y + 17 * k; rr(x, yy, cwid, Hh - yy - 8 * k, 6 * k, "#FFFFFF"); rr(x + 7 * k, yy + 7 * k, 14 * k, 14 * k, 4 * k, mix(T.brand, "#FFFFFF", 0.88));
    g.fillStyle = T.accent; g.fillRect(x, yy, cwid, 2 * k); g.fillStyle = "#121620"; g.font = F("700", 6.2); g.fillText(fit(s.services[i]?.name || "Service", cwid - 14 * k), x + 7 * k, yy + 30 * k);
    g.fillStyle = "#9AA4B2"; g.fillRect(x + 7 * k, yy + 37 * k, cwid * 0.7, 2.4 * k); g.fillRect(x + 7 * k, yy + 42 * k, cwid * 0.5, 2.4 * k); }
  return c;
}
const THUMBS = new Map();
WB.thumb = async function (f, W = 480) {
  const r = await recipeOf(f), k = f.id + ":" + (f.createdAt || 0) + ":" + W; if (THUMBS.has(k)) return THUMBS.get(k);
  const canvas = thumb(r.text, W), out = { canvas, url: canvas.toDataURL("image/png"), ...r }; THUMBS.set(k, out); if (THUMBS.size > 60) THUMBS.delete(THUMBS.keys().next().value); return out;
};
WB.drawThumb = thumb;

/* ---------- crew store items (points only) ---------- */
const KIT = {
  themepack: { name: "Theme pack", price: 12, desc: "all 8 site themes at the Web Studio (harbour, spark, slate come free)" },
  sectionkit: { name: "Section kit", price: 14, desc: "How it works, FAQ, booking and safety sections for demo and client sites" },
  tradeicons: { name: "Trade icon set", price: 8, desc: "pick an icon for each service on a site" },
  localseo: { name: "Local SEO kit", price: 16, desc: "page titles, descriptions and keywords for client sites" },
  colourpicker: { name: "Colour picker", price: 10, desc: "custom brand and accent colours on demo and client sites (contrast still checked)" },
  wireframes: { name: "Wireframe pads", price: 6, desc: "sketch the page before building: plan sections and order first" },
};
function addKit() {
  try {
    for (const [k, v] of Object.entries(KIT)) if (!STORE[k]) STORE[k] = { name: v.name, price: v.price, desc: v.desc, gear: true };
    if (window.buyItem && !window.buyItem._web) {
      const base = window.buyItem;
      const wrapped = async function (agent, args, log = () => {}) {
        const k = String(args?.item || "").toLowerCase().trim().replace(/[^a-z]/g, "");
        if (!KIT[k]) return base(agent, args, log);
        const me = S.agents.find(x => x.id === agent.id) || agent, perks = { ...perksOf(me) }, it = STORE[k];
        if (perks[k] && k !== "wireframes") throw new Error(`You already have the ${it.name}.`);
        if (walletOf(me) < it.price) throw new Error(`${it.name} costs ${it.price} CR; you have ${walletOf(me)} CR.`);
        await charge(me, it.price, `bought ${it.name}`, "store", "Store");
        perks[k] = { at: Date.now(), n: (perks[k]?.n || 0) + 1 }; await db.doc("agents/" + me.id).update({ perks }); me.perks = perks;
        log(`bought ${it.name}`); return `Bought ${it.name} for ${it.price} CR. Use it at the Web Studio.`;
      };
      Object.assign(wrapped, base); wrapped._web = true; window.buyItem = wrapped;
    }
  } catch (e) { console.warn("web studio kit", e); }
}

/* ---------- the studio in the city ---------- */
const WEB_AT = [[-36, 64], [44, -70], [-46, -68], [62, 70], [-62, 70], [34, 64], [-62, -70]];
function placeStudio() {
  try {
    if (typeof SYSTEMS === "undefined" || SYSTEMS.webstudio) return;
    let obs = []; try { obs = cityObstacles(); } catch {}
    const free = ([x, z]) => !obs.some(o => { try { return overlaps({ x, z, w: 14, d: 12 }, o, 2); } catch { return false; } }) &&
      !Object.values(SYSTEMS).some(s => Math.hypot(s.at[0] - x, s.at[1] - z) < 16) && !Object.values(ZONES).some(zn => Math.hypot(zn[0] - x, zn[1] - z) < 22);
    let wat = null; try { wat = CX.world && CX.world.webAt ? CX.world.webAt() : null; } catch (e) { wat = null; }
    const at = wat || WEB_AT.find(free) || WEB_AT[0];
    SYSTEMS.webstudio = { name: "Web Studio", at: [...at], col: "#38bdf8" };
    if (typeof SYS_SIZE !== "undefined") SYS_SIZE.webstudio = [14, 12];
    if (typeof TOOL_SYSTEM !== "undefined") TOOL_SYSTEM.check_site = "webstudio";
  } catch (e) { console.warn("web studio place", e); }
}
let ST = null;
function buildStudio(h) {
  const s = SYSTEMS.webstudio; if (!s) return null;
  const [x, z] = s.at, grp = new THREE.Group(); grp.position.set(x, 0, z); grp.rotation.y = Math.atan2(-x, -z); grp.name = "cx-webstudio";   // the screens (local +z) face the middle of town
  const std = (c, r = 0.7, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fd4ec, roughness: 0.08, metalness: 0.5, transparent: true, opacity: 0.5 }), frame = std(0x22303d, 0.45, 0.6), slab = std(0xe6e9ee, 0.85), dark = std(0x10161d, 0.5, 0.3), deck = std(0x8a6a4a, 0.8);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const add = (m, px, py, pz, sx, sy, sz) => { const me = new THREE.Mesh(box, m); me.position.set(px, py, pz); me.scale.set(sx, sy, sz); me.castShadow = me.receiveShadow = !window.CX?.lite; grp.add(me); return me; };
  add(slab, 0, 0.25, 0, 14.4, 0.5, 12.4);                     // plinth
  add(glass, 0, 4.4, -0.6, 12.6, 7.6, 9.6);                   // two glass storeys
  for (const yy of [0.6, 4.3, 8.2]) add(slab, 0, yy, -0.6, 13, 0.28, 10);   // floor edges and roof
  for (let i = -3; i <= 3; i++) { add(frame, i * 2.1, 4.4, 4.22, 0.12, 7.6, 0.12); add(frame, i * 2.1, 4.4, -5.42, 0.12, 7.6, 0.12); }   // mullions front and back
  for (let i = -2; i <= 2; i++) { add(frame, 6.32, 4.4, -0.6 + i * 2.2, 0.12, 7.6, 0.12); add(frame, -6.32, 4.4, -0.6 + i * 2.2, 0.12, 7.6, 0.12); }
  add(dark, 3.6, 8.75, -2.2, 2.4, 0.9, 1.6); add(dark, -3.2, 8.7, -3, 1.6, 0.7, 1.2);   // rooftop units
  add(deck, 0, 0.6, 5.3, 13.6, 0.2, 2.2);                     // the front deck under the screens
  const screens = [], sgeo = new THREE.PlaneGeometry(3.4, 2.13);
  for (let i = 0; i < 3; i++) {
    const sx = (i - 1) * 4.1;
    add(dark, sx, 3.05, 5.75, 3.7, 2.4, 0.16);                 // bezel
    add(frame, sx, 1.3, 5.75, 0.16, 1.6, 0.16);                // post
    const m = new THREE.MeshBasicMaterial({ color: 0x1d2735, toneMapped: false }), pic = new THREE.Mesh(sgeo, m);
    pic.position.set(sx, 3.05, 5.84); pic.userData.noRealize = true; grp.add(pic); screens.push(pic);
  }
  h.scene.add(grp);
  const lab = h.label("Web Studio", "sites by the crew", s.col, 1); lab.position.set(x, 11, z); h.scene.add(lab);
  // clicking the building opens the studio (the page's own picker only knows people)
  try {
    const el = h.renderer.domElement, ray = new THREE.Raycaster(), ptr = new THREE.Vector2(); let down = null;
    el.addEventListener("pointerdown", e => { down = [e.clientX, e.clientY]; });
    el.addEventListener("pointerup", e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return; down = null;
      const r = el.getBoundingClientRect(); ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ptr, h.camera);
      const mine = ray.intersectObject(grp, true)[0]; if (!mine) return;
      const other = ray.intersectObjects((h.pick || []).filter(o => o !== grp), true)[0]; if (other && other.distance < mine.distance) return;
      WB.open();
    });
  } catch (e) { console.warn("web studio click", e); }
  return { grp, screens, lab, key: "" };
}
async function studioTick() {
  if (typeof HQ === "undefined" || !HQ?.ok || !HQ.scene || WB._busy) return;
  WB._busy = true;
  try {
    if (!ST) ST = buildStudio(HQ); if (!ST) return;
    const list = WB.list().slice(0, 3), key = list.map(f => f.id + (f.createdAt || 0)).join("|"); if (key === ST.key) return; ST.key = key;
    for (let i = 0; i < 3; i++) {
      const f = list[i], pic = ST.screens[i];
      if (!f) { if (pic.material.map) { pic.material.map.dispose(); pic.material.map = null; } pic.material.color.set(0x1d2735); pic.material.needsUpdate = true; continue; }   // a dark screen waits
      const { canvas } = await WB.thumb(f, 480), tex = new THREE.CanvasTexture(canvas); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
      const old = pic.material.map; pic.material.map = tex; pic.material.color.set(0xffffff); pic.material.needsUpdate = true; if (old) old.dispose();
    }
  } catch (e) { if (!WB._w) { WB._w = true; console.warn("web studio", e); } } finally { WB._busy = false; }
}

/* ---------- studio sessions: build or fix a site ---------- */
const KEY = "carcass.webStudio", DAYKEY = KEY + ".day";
WB.on = () => ls.get(KEY, {}).on !== false;
WB.cap = () => Number(ls.get(KEY, {}).cap ?? 2);
WB.set = patch => ls.set(KEY, { on: WB.on(), cap: WB.cap(), ...patch });
const today = () => new Date().toDateString(), used = () => { const v = ls.get(DAYKEY, {}); return v.d === today() ? v.n || 0 : 0; }, bump = () => ls.set(DAYKEY, { d: today(), n: used() + 1 });
const SPEC = `WEBSITE RECIPE (save_file one JSON object named like "plan-a-preview-3.site.json"; the Web Studio builds the page from it):
{"kind":"preview"|"demo"|"client", "name":"…", "trade":"Plumbing", "city":"Calgary, AB",
 "sub":"one plain sentence: what they do and where", "phone":"(403) 555-0100",
 "emergency":{"phone":"…","label":"24/7 emergency line"}   (only if published),
 "official":"https://their-site.ca"   (previews: required),
 "services":["as the business lists them", …]   (3-12; the studio adds a neutral one-line description and an icon),
 "areas":["Calgary","Airdrie", …], "hours":[["Mon–Fri","8 am – 5 pm"],["Sat","9 am – 1 pm"]],
 "theme":"THEMES", "audience":"homes"|"businesses"|"both", "form_title":"Request a quote"EXTRAS}
kind: "preview" = an unrequested sample for a real business (Plan A); "demo" = a fictional business with a 555-01xx number; "client" = a business that hired the owner.
Previews: ONLY facts from the fact check, word for word where possible. Never reviews, ratings, years in business, guarantees, prices, offers, "licensed" or "insured", or superlatives. Never a 555 number for a real business.`;
function perks(a) { try { return perksOf(a) || {}; } catch { return a.perks || {}; } }
function specFor(a) {
  const p = perks(a), themes = p.themepack ? Object.keys(THEMES) : BASIC_THEMES;
  let extras = "";
  if (p.sectionkit) extras += `,\n "extras":["how","faq","booking","safety"]   (demos and client sites; previews may use only "safety"), "steps":["…","…","…"], "faq":[{"q":"…","a":"…"}], "booking":{"url":"https://…","label":"Book online"}`;
  else extras += `,\n "extras":["safety"]   (optional: general safety steps for the trade; buy the Section kit for FAQ, how it works and booking)`;
  if (p.localseo) extras += `,\n "seo":{"title":"30-65 characters","description":"70-160 characters","keywords":["…"]}   (client sites)`;
  if (p.tradeicons) extras += `\n services may be objects: {"name":"…","icon":"${Object.keys(ICONS).filter(k => !["phone", "clock", "pin", "info"].includes(k)).join("|")}"}`;
  return SPEC.replace("THEMES", themes.join("|") + (p.colourpicker ? ' or {"brand":"#dark","accent":"#bright"} (demo and client sites)' : "")).replace("EXTRAS", extras);
}
const RULES = `Read plan-a-preview-wording-check.md (read_file) and follow it. Facts come ONLY from plan-a-fact-check.md and plan-a-prospects.md (read_file both). If a fact isn't there, leave it out: never guess a phone, hours or areas.`;
function sessionPrompt(a, job) {
  const p = perks(a), steps = [];
  if (job.type === "convert") steps.push(`1. read_file ${job.source} (the crew's preview page), plan-a-fact-check.md, plan-a-prospects.md and plan-a-preview-wording-check.md.`,
    `2. ${p.wireframes ? "Sketch the page on your wireframe pad first: which facts go in the banner, the strip, the services and the footer. Then w" : "W"}rite ${job.target} as a recipe (kind "preview") with the facts for that business.`);
  else if (job.type === "fix") steps.push(`1. read_file ${job.target}. Its last check: ${job.score}/100 (${job.grade}).${job.items.length ? " To fix:\n" + job.items.map(x => "   - " + x).join("\n") : ""}`,
    `2. read_file plan-a-fact-check.md and plan-a-preview-wording-check.md if it is a preview, then fix every must-fix item, and the should-fix items you can, using only checked facts.`);
  else steps.push(`1. Make a DEMO site for a fictional ${job.trade} business (kind "demo", an invented name that isn't a real company, phone (555) 555-01xx). It shows owners what their site could look like.`,
    `2. Write it as ${job.target}. Pick a theme that suits the trade. Keep the wording plain and neutral: no reviews, years, guarantees or prices even on a demo.`);
  steps.push(`3. save_file the recipe (one valid JSON object). The save result includes the studio's grade.`, `4. check_site ${job.target}. If anything is under "Must fix", fix it, save again and check again (at most twice).`,
    `5. report_to_owner in two lines starting "Site:": the business, the grade, and anything the owner must check (missing facts, a fact you couldn't confirm).`);
  return `WEB STUDIO SESSION (a work session at the Web Studio; at most 10 tool calls).
You walk to the Web Studio and sit at a screen. ${job.type === "demo" ? "Build a demo site." : RULES}
${specFor(a)}
${steps.join("\n")}
Never publish, post, email or contact the business: the owner reviews every site and decides what happens next.`;
}
async function pickJob() {
  const files = (() => { try { return S.files || []; } catch { return []; } })(), names = new Set(files.map(f => String(f.name).toLowerCase()));
  const previews = files.filter(f => /^plan-a-preview-\d+\.html$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const fresh = previews.find(f => !names.has(f.name.toLowerCase().replace(/\.html$/, ".site.json")));
  if (fresh) return { type: "convert", source: fresh.name, target: fresh.name.replace(/\.html$/i, ".site.json") };
  const graded = []; for (const f of WB.list().slice(0, 30)) { try { const r = await recipeOf(f); graded.push({ f, r: r.result }); } catch {} }
  graded.sort((x, y) => x.r.score - y.r.score);
  const low = graded.find(x => x.r.score < 90);
  if (low) return { type: "fix", target: low.f.name, score: low.r.score, grade: low.r.grade, items: [...low.r.must, ...low.r.should].slice(0, 8), by: low.f.agent };
  const trades = ["plumbing", "electrical", "heating and cooling", "roofing", "landscaping", "house cleaning", "hair salon", "locksmith", "painting", "auto repair"];
  const have = files.filter(f => /^demo-.*\.site\.json$/i.test(f.name)).map(f => f.name.toLowerCase()), t = trades.find(x => !have.some(n => n.includes(x.split(" ")[0])));
  return t ? { type: "demo", trade: t, target: `demo-${t.split(" ")[0]}.site.json` } : null;
}
async function session(force, job) {
  let st; try { st = S; } catch { return null; } if (!st?.canWrite) return null;
  if (!force && (!WB.on() || used() >= WB.cap() || document.visibilityState !== "visible")) return null;
  const T = st.tasks || [];
  if (!force && T.some(t => t.source === "webstudio" && ["queued", "running"].includes(t.status))) return null;
  job = job || await pickJob(); if (!job) return null;
  const busy = new Set(T.filter(t => ["queued", "running"].includes(t.status)).map(t => t.agentId));
  const pool = (st.agents || []).filter(a => a.tier !== "apex" && !a.retired && (force || !busy.has(a.id)));
  if (!pool.length) return null;
  const webby = a => Object.keys(a.perks || {}).filter(k => KIT[k]).length + (/(web|design|front|ux|ui|landing|developer|copy|writer)/i.test((a.listing || "") + (a.department || "")) ? 2 : 0);
  let a = job.by ? pool.find(x => x.name === job.by) : null;
  if (!a) { pool.sort((p, q) => webby(q) - webby(p) || Math.random() - 0.5); a = pool[Math.floor(Math.random() * Math.min(4, pool.length))]; }
  await addTask(a, sessionPrompt(a, job), "webstudio"); if (!force) bump();
  try { HQ.visit(a.id, "check_site"); } catch {}
  return { agent: a.name, job };
}
WB.session = session;
WB.pickJob = pickJob;
WB.askFix = async function askFix(f) {
  const r = (await recipeOf(f)).result;
  return session(true, { type: "fix", target: f.name, score: r.score, grade: r.grade, items: [...r.must, ...r.should].slice(0, 8), by: f.agent });
};

/* ---------- weekly design scout ---------- */
const SCOUT_PROMPT = `WEB DESIGN SCOUT (a research job; at most 10 tool calls; cite sources with dates).
The crew builds small-business websites at the Web Studio (trades and local services: a call-back form, service cards, service area, a call bar on phones). Find out what works now.
1. web_search current guidance on small-business and trade website design: what makes visitors call or send a form, mobile layout, page speed, accessibility (WCAG contrast and forms), and local search (Google's own Search Central and Business Profile help pages first). Read 3-5 sources.
2. Save web-design-notes.md: 10 practical rules for the studio's pages (each with why and its source), 5 things to avoid (dark patterns, fake urgency, fake reviews, stock claims), and 3 ideas for new sections or themes.
3. save_knowledge 3-5 short facts for the Library (topic starting "Web design:"), each with its source and date.
4. report_to_owner in three lines: the 3 changes that would most improve the crew's sites. Nothing is published: the owner decides.`;
const SKEY = "carcass.webScout";
WB.scout = async function scout(force) {
  let st; try { st = S; } catch { return null; } if (!st?.canWrite) return null;
  if (!force && Date.now() - ls.get(SKEY, 0) < 7 * 864e5) return null;
  if ((st.tasks || []).some(t => t.source === "webscout" && ["queued", "running"].includes(t.status))) return null;
  const pick = st.agents.find(a => /(designer|ux|front)/.test(a.listing || "") && !a.retired) || st.agents.find(a => /(researcher|scout|market-analyst)/.test(a.listing || "") && !a.retired) || st.agents.find(a => a.tier !== "apex" && !a.retired);
  if (!pick) return null; await addTask(pick, SCOUT_PROMPT, "webscout"); ls.set(SKEY, Date.now());
  try { HQ.visit(pick.id, "web_search"); } catch {}
  return { agent: pick.name };
};

/* ---------- the studio window ---------- */
WB.download = async function download(f) {
  const r = await recipeOf(f); if (!r.recipe) { say(`${f.name} isn't valid JSON yet. Ask the builder to fix it.`); return; }
  const html = build(r.recipe, { settings: WB.settings() }), name = f.name.replace(/\.site\.json$/i, "") + ".html", miss = missingSettings(norm(r.recipe).kind, WB.settings());
  try { await downloads.save({ filename: name, data: html, mimeType: "text/html" }); say(`Saved ${name}.${miss.length ? ` It says "Not ready to share" until you set ${miss.join(", ")} in Web Studio settings.` : ""}`); }
  catch (e) { say("Couldn't save the page: " + (e?.message || e)); }
};
const gradeCls = g => "wb-g wb-g" + String(g || "F").toLowerCase();
const KIND = { preview: "Preview", demo: "Demo", client: "Client" };
async function cards() {
  const list = WB.list().slice(0, 24);
  const out = await Promise.all(list.map(async f => { try { const t = await WB.thumb(f, 480), r = t.result, s = norm(t.text);
    return `<button class="wb-card" data-wbopen="${H(f.id)}" type="button"><img src="${t.url}" alt=""><span class="${gradeCls(r.grade)}" title="${r.score}/100">${H(r.grade)}</span>
      <b>${H(s.name || f.name)}</b><small>${H(KIND[s.kind] || s.kind)} · ${H(s.trade || "")}${s.city ? " · " + H(s.city) : ""}</small><small class="muted">${H(f.agent || "")} · ${r.score}/100${r.must.length ? ` · ${r.must.length} must fix` : ""}</small></button>`; } catch { return ""; } }));
  return out.join("");
}
function settingsHtml() {
  const st = WB.settings();
  return `<details class="wb-set"${st.provider && st.contact && st.endpoint ? "" : " open"}><summary>Your settings (filled into every download)</summary>
    <div class="wb-setgrid"><label>Provider (your business or trading name)<input id="wbProv" value="${H(st.provider)}" maxlength="80" autocomplete="organization"></label>
    <label>Contact email for takedown and privacy requests<input id="wbCont" value="${H(st.contact)}" maxlength="120" type="email" autocomplete="email"></label>
    <label>Form endpoint (a Static Forms key, or your Web app URL ending in /exec)<input id="wbEnd" value="${H(st.endpoint)}" maxlength="400" type="text" placeholder="your Static Forms key"></label></div>
    <p class="muted small">Kept in this browser only. They don't change a site's score; a download without them shows "Not ready to share" at the top.</p><button class="act tiny" id="wbSave" type="button">Save settings</button></details>`;
}
async function home(body) {
  body.innerHTML = `<div class="wb-ctl"><span>${used()}/${WB.cap()} sessions today</span><label class="small inline"><input type="checkbox" id="wbOn" ${WB.on() ? "checked" : ""}> Studio sessions</label>
    <label class="small">A day <select id="wbCap">${[0, 1, 2, 3, 4].map(n => `<option ${n === WB.cap() ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <button class="act tiny" id="wbGo" type="button">Send someone to build</button><button class="ghost tiny" id="wbScout" type="button">Research web design</button></div>
    ${settingsHtml()}<div class="wb-grid" id="wbGrid"><p class="muted">Loading sites…</p></div>
    <p class="muted small">Kit (crew points): ${Object.values(KIT).map(v => `${H(v.name)} ${v.price} CR`).join(" · ")}</p>`;
  const html = await cards(); const g = body.querySelector("#wbGrid");
  if (g) g.innerHTML = html || `<p class="muted">No sites yet. Agents save <code>NAME.site.json</code> recipes here; send someone to build one.</p>`;
}
async function detail(body, f) {
  const r = await recipeOf(f), s = norm(r.text), res = r.result, html = r.recipe ? build(r.recipe, { settings: WB.settings() }) : "";
  const li = (xs, cls) => xs.map(x => `<li class="${cls}">${H(x)}</li>`).join("");
  body.innerHTML = `<div class="wb-ctl"><button class="ghost tiny" id="wbBack" type="button">← All sites</button><b>${H(s.name || f.name)}</b><span class="${gradeCls(res.grade)}">${H(res.grade)}</span><span>${res.score}/100</span>
    <span class="wb-seg" role="group" aria-label="Preview size"><button class="tiny act" data-wbsize="phone" type="button">Phone</button><button class="tiny ghost" data-wbsize="desk" type="button">Desktop</button></span>
    <button class="ghost tiny" id="wbFix" type="button">Ask the builder to fix</button><button class="act tiny" id="wbDl" type="button">Download .html</button></div>
    <div class="wb-detail"><div class="wb-frame phone" id="wbFrame">${html ? "" : '<p class="muted">This recipe isn\'t valid JSON, so there is nothing to show yet.</p>'}</div>
    <div class="wb-checks"><p class="small muted">${H(f.name)} · ${H(KIND[s.kind] || s.kind)} · by ${H(f.agent || "?")}</p>
    ${res.must.length ? `<h4>Must fix</h4><ul>${li(res.must, "wb-must")}</ul>` : ""}${res.should.length ? `<h4>Should fix</h4><ul>${li(res.should, "wb-should")}</ul>` : ""}
    ${!res.must.length && !res.should.length ? '<p class="wb-ok">Nothing to fix. The page meets the Plan A rules.</p>' : ""}
    <h4>Your settings</h4><p class="small">${res.settings.length ? `Not set: ${H(res.settings.join(", "))}. Set them on the studio's first page; they aren't part of the score.` : "All set; downloads are ready to share once you've reviewed them."}</p>
    <p class="small muted">Preview runs without scripts, so its forms don't send. Title: ${H(res.title)}</p></div></div>`;
  if (html) { const fr = document.createElement("iframe"); fr.setAttribute("sandbox", ""); fr.setAttribute("title", "Site preview"); fr.setAttribute("referrerpolicy", "no-referrer"); fr.srcdoc = html; body.querySelector("#wbFrame").appendChild(fr); }
}
WB.open = async function open(fileId) {
  if (!CX.features?.modal) return;
  const body = CX.features.modal("Web Studio", "", { wide: true, cls: "wb-modal" });
  let current = null;
  const show = async id => { const f = id && WB.list().find(x => x.id === id); current = f || null; if (f) await detail(body, f); else await home(body); };
  body.addEventListener("change", e => { if (e.target.id === "wbOn") WB.set({ on: e.target.checked }); if (e.target.id === "wbCap") WB.set({ cap: Number(e.target.value) }); });
  body.addEventListener("click", async e => {
    const t = e.target;
    const op = t.closest("[data-wbopen]"); if (op) { await show(op.dataset.wbopen); return; }
    if (t.closest("#wbBack")) { await show(null); return; }
    const sz = t.closest("[data-wbsize]"); if (sz) { const fr = body.querySelector("#wbFrame"); if (fr) fr.className = "wb-frame " + sz.dataset.wbsize; body.querySelectorAll("[data-wbsize]").forEach(b => b.className = "tiny " + (b === sz ? "act" : "ghost")); return; }
    if (t.closest("#wbSave")) { WB.setSettings({ provider: body.querySelector("#wbProv").value, contact: body.querySelector("#wbCont").value, endpoint: body.querySelector("#wbEnd").value.trim() });
      const st = WB.settings(); say(st.endpoint && !/^https:\/\//i.test(st.endpoint) ? "Saved. The form endpoint should be a Static Forms key or start with https://." : "Settings saved. Every download uses them."); return; }
    if (t.closest("#wbDl") && current) { t.disabled = true; await WB.download(current); t.disabled = false; return; }
    if (t.closest("#wbFix") && current) { t.disabled = true; const r = await WB.askFix(current).catch(() => null); say(r ? `${r.agent} is heading to the Web Studio to fix ${current.name}.` : "Everyone is busy right now."); return; }
    if (t.closest("#wbGo")) { const r = await session(true).catch(() => null); say(r ? `${r.agent} is heading to the Web Studio (${r.job.type === "convert" ? "turning " + r.job.source + " into a recipe" : r.job.type === "fix" ? "fixing " + r.job.target : "building a demo"}).` : "Nothing to build right now, or everyone is busy."); return; }
    if (t.closest("#wbScout")) { const r = await WB.scout(true).catch(() => null); say(r ? `${r.agent} is researching web design.` : "A design scout is already on it."); }
  });
  await show(fileId || null);
};

/* ---------- start ---------- */
WB.init = function init() {
  if (WB._inited) return; WB._inited = true;
  placeStudio(); addKit();
  setInterval(() => { studioTick(); }, 4000);
  setInterval(() => { if (Math.random() < 0.25) session(false).catch(e => console.warn("web studio", e)); }, 9 * 60e3);
  setTimeout(() => { WB.scout(false).catch(() => {}); setInterval(() => WB.scout(false).catch(() => {}), 6 * 3600e3); }, 150e3);   // once a week
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => WB.init()); else setTimeout(() => WB.init(), 0);
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Web Studio: see the crew's websites", sub: "grades, phone and desktop previews, download .html", run: () => WB.open() }),
  () => ({ kind: "Action", label: "Web Studio: send someone to build a site", sub: "turn a Plan A preview into a recipe, or fix the weakest one", run: async () => { const r = await session(true); say(r ? `${r.agent} is heading to the Web Studio.` : "Nothing to build right now, or everyone is busy."); } }),
  () => ({ kind: "Action", label: "Web design: research what works now", sub: "a scout saves web-design-notes.md for the builders", run: async () => { const r = await WB.scout(true); say(r ? `${r.agent} is researching web design.` : "A design scout is already on it."); } }),
]);
