"""Plan A sites, v3: the v2 design plus the features small trades are only now starting to get.

1. AI phone receptionist (demos, and client sites once they sign): a voice agent that answers when
   the team is busy, takes the job details and gives safety steps first. Runs on ElevenLabs Agents;
   the site shows a "Talk to our AI receptionist" button (RECEPTIONIST_URL). A real phone number is
   connected in the client's own ElevenLabs + Twilio accounts.
2. Instant answers assistant: a chat bubble that answers hours, area, services, prices and booking
   questions from the facts on the page, spots emergencies, and hands off to the quote form. It runs
   in the page (no AI cost, nothing sent anywhere); set ASSISTANT_ENDPOINT to upgrade it to an AI model
   later. On previews it is labelled as a sample and uses only the published facts.
3. "Is it an emergency?" checker: one tap per situation gives the standard safety step first, then the
   fastest way to reach the business.
4. Online booking: a "Book online" button appears when BOOKING_URL is set (Cal.com, Calendly, Jobber...).
5. Search and AI-search ready (demos and client sites): schema.org LocalBusiness data, so Google and AI
   assistants can read the business's services, area and phone. Previews stay noindex and carry none.

    python3 tools/sites/build_sites_v3.py OUT_DIR
"""
import html
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build_sites import SITES, icon  # noqa: E402
from build_sites_v2 import page as page_v2  # noqa: E402

E = html.escape
RECEPTIONIST = {"demo-plumber": "https://elevenlabs.io/app/talk-to?agent_id=agent_3401m91ggvzdfq092ppet7wg9xg9"}

GAS = "Leave the building now. Don't use light switches or phones inside. From outside, call 911 or your gas utility's emergency line."
WATER_ELEC = "Stay away from the water. If anyone is at risk, call 911."
TRIAGE = {
    "plumbing": [
        ("I smell gas", GAS, True),
        ("Water near outlets or the electrical panel", WATER_ELEC + " Don't touch the panel.", True),
        ("Burst pipe or flooding", "If it's safe, shut off the main water valve and keep away from anything electrical. Then call.", True),
        ("No heat", "If someone vulnerable is at home or it's very cold out, call now rather than sending a form.", True),
        ("Something else", "Not an emergency? Send a request and the team will get back to you.", False),
    ],
    "electrical": [
        ("Sparks, smoke or a burning smell", "If you see smoke or fire, leave and call 911. If it's safe, switch off that circuit's breaker and stop using the outlet. Then call.", True),
        ("Water near outlets or the panel", WATER_ELEC + " Don't touch the panel.", True),
        ("A power line is down outside", "Stay at least 10 metres away. Call 911 and your power utility.", True),
        ("Power is out in part of the home", "Check whether the neighbours are out too (that's the utility). If not, call.", True),
        ("Something else", "Not an emergency? Send a request and the team will get back to you.", False),
    ],
}

CSS = """
.ai-pill{display:inline-flex;align-items:center;gap:8px;font:700 13px var(--body);padding:9px 13px;border-radius:999px;background:color-mix(in srgb,var(--accent) 16%,#fff);color:color-mix(in srgb,var(--accent) 60%,#000);text-decoration:none}
.ai-pill i{width:8px;height:8px;border-radius:50%;background:#16A34A;box-shadow:0 0 0 4px rgba(22,163,74,.2);animation:pulse 2s infinite}
@keyframes pulse{50%{box-shadow:0 0 0 7px rgba(22,163,74,.08)}}@media (prefers-reduced-motion:reduce){.ai-pill i{animation:none}}
.recep{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:48px;align-items:center}
.recep .card{background:linear-gradient(150deg,var(--brand),var(--brand-2));color:#fff;border-radius:22px;padding:30px;box-shadow:var(--shadow);display:grid;gap:16px}
.wave{display:flex;gap:5px;align-items:center;height:54px}.wave span{flex:1;background:var(--accent);border-radius:4px;opacity:.85;animation:wv 1.2s ease-in-out infinite}
.wave span:nth-child(odd){animation-delay:.2s}.wave span:nth-child(3n){animation-delay:.45s}@keyframes wv{0%,100%{height:18%}50%{height:100%}}
@media (prefers-reduced-motion:reduce){.wave span{animation:none;height:60%}}
.recep ul{list-style:none;margin:18px 0 26px;padding:0;display:grid;gap:12px}.recep li{display:flex;gap:12px;align-items:flex-start}.recep li svg{color:var(--accent);flex:none;margin-top:3px}
.triage{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:8px}
.triage button{font:600 15px var(--body);text-align:left;padding:16px 18px;border-radius:14px;border:1.5px solid var(--line);background:#fff;cursor:pointer;display:flex;gap:10px;align-items:center;color:var(--ink)}
.triage button:hover,.triage button[aria-pressed=true]{border-color:var(--brand);box-shadow:0 0 0 4px color-mix(in srgb,var(--brand) 12%,transparent)}
.triage button svg{color:#C2410C;flex:none}
#triageOut{margin-top:18px;border-radius:16px;padding:22px 24px;background:#FFF4ED;border:1px solid #FBD5BF;display:grid;gap:14px}#triageOut[hidden]{display:none}
#triageOut.calm{background:color-mix(in srgb,var(--brand) 6%,#fff);border-color:var(--line)}#triageOut p{margin:0;font-size:16.5px;font-weight:600}
.chatfab{position:fixed;right:max(20px,env(safe-area-inset-right));bottom:calc(22px + env(safe-area-inset-bottom));z-index:40;display:flex;align-items:center;gap:10px;background:var(--brand);color:#fff;border:0;border-radius:999px;padding:14px 18px;font:700 15px var(--body);box-shadow:0 18px 40px -16px rgba(0,0,0,.55);cursor:pointer}
.chatfab svg{color:var(--accent)}
.chat{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:calc(86px + env(safe-area-inset-bottom));z-index:41;width:min(380px,calc(100vw - 32px));max-height:min(560px,calc(100vh - 120px));display:flex;flex-direction:column;background:#fff;border-radius:20px;box-shadow:0 40px 80px -30px rgba(0,0,0,.5),0 0 0 1px var(--line);overflow:hidden}
.chat[hidden]{display:none}.chat header{background:var(--brand);color:#fff;padding:16px 18px;display:flex;justify-content:space-between;align-items:center;gap:10px}
.chat header b{display:block;font:800 16px var(--display)}.chat header small{opacity:.8;font-size:12.5px}.chat header button{background:none;border:0;color:#fff;font-size:22px;cursor:pointer;line-height:1}
.chat .log{padding:16px;overflow:auto;display:flex;flex-direction:column;gap:10px;flex:1;background:var(--soft)}
.msg{max-width:86%;padding:10px 13px;border-radius:14px;font-size:14.5px;line-height:1.5}.msg.bot{background:#fff;border:1px solid var(--line);align-self:flex-start;border-bottom-left-radius:4px}
.msg.me{background:var(--brand);color:#fff;align-self:flex-end;border-bottom-right-radius:4px}.msg a{font-weight:700}
.chat .chips2{display:flex;flex-wrap:wrap;gap:6px;padding:10px 14px;border-top:1px solid var(--line)}.chat .chips2 button{font:600 13px var(--body);padding:7px 11px;border-radius:999px;border:1px solid var(--line);background:#fff;cursor:pointer}
.chat form{display:flex;gap:8px;padding:12px 14px;border-top:1px solid var(--line);grid-template-columns:none}.chat form input{flex:1;padding:11px 12px}.chat form button{padding:11px 14px;border-radius:11px;border:0;background:var(--accent);color:var(--on-accent);font-weight:800;cursor:pointer}
@media (max-width:980px){.recep{grid-template-columns:1fr}}
@media (max-width:640px){.chatfab{bottom:calc(84px + env(safe-area-inset-bottom));padding:13px 15px}.chatfab span{display:none}.chat{bottom:calc(150px + env(safe-area-inset-bottom))}}
"""


def kind(s):
    t = s["trade"].lower()
    return "electrical" if "electric" in t else "plumbing" if any(k in t for k in ("plumb", "heat", "mechan", "gas")) else None


def safety(k):   # [regex, safety step] pairs for the assistant, most specific first; gas applies to every trade
    rules = [["gas|carbon monoxide|co alarm", GAS], ["water.{0,30}(outlet|panel|electric)|(outlet|panel|electric).{0,30}water", WATER_ELEC]]
    if k == "electrical":
        rules += [["power line|line down|wire down", TRIAGE["electrical"][2][1]], ["spark|smoke|burning|fire|hot outlet|shock", TRIAGE["electrical"][0][1]],
                  ["power.{0,15}out|no power|outage", TRIAGE["electrical"][3][1]]]
    if k == "plumbing":
        rules += [["burst|flood|water everywhere|leak.{0,20}(ceiling|bad)", TRIAGE["plumbing"][2][1]], ["no heat|furnace.{0,20}(out|dead|off)|freezing", TRIAGE["plumbing"][3][1]]]
    rules += [["fire|smoke", "If you see smoke or fire, leave and call 911."], ["emergency|urgent", "If anyone is in danger, call 911 first."]]
    return rules


def jsonld(s):
    d = {"@context": "https://schema.org", "@type": "Electrician" if kind(s) == "electrical" else "Plumber" if kind(s) else "HairSalon",
         "name": s["name"], "areaServed": s["areas"], "makesOffer": [{"@type": "Offer", "itemOffered": {"@type": "Service", "name": x}} for x in s["services"]]}
    if s.get("phone"):
        d["telephone"] = s["phone"][0]
    return f'<script type="application/ld+json">{json.dumps(d)}</script>'


def page(s):
    h = page_v2(s)
    demo, ph, k = s.get("demo", False), s.get("phone"), kind(s)
    recep = RECEPTIONIST.get(s["file"]) if demo else None
    plain = s["name"].rstrip(".")
    # 1. receptionist: a pill in the header and its own section
    if recep:
        h = h.replace('<div class="tb-cta">', f'<div class="tb-cta"><a class="ai-pill" href="{recep}" target="_blank" rel="noopener"><i></i>AI receptionist · talk now</a>', 1)
    recep_sec = (f'''<section class="block" id="receptionist"><div class="wrap recep"><div><div class="kicker">Never miss a call</div><h2 style="font-size:clamp(30px,3.6vw,44px);line-height:1.08">An AI receptionist answers when the team can't</h2>
<p style="color:var(--muted);font-size:17px;margin:14px 0 0">On a job, after hours or on the other line, calls still get answered. Talk to it now: it's live.</p>
<ul><li>{icon("check", 18)}<span>Takes your name, number, area and the problem, then reads it back</span></li><li>{icon("check", 18)}<span>Gives safety steps first for gas leaks and flooding</span></li>
<li>{icon("check", 18)}<span>Never guesses prices or arrival times; a person confirms those</span></li></ul>
<a class="btn btn-accent" href="{recep}" target="_blank" rel="noopener">{icon("phone", 18)}Talk to the AI receptionist</a></div>
<div class="card" aria-hidden="true"><b style="font:800 18px var(--display)">"Hi, I'm an AI assistant. Thanks for calling {E(s["name"])}…"</b><div class="wave">{"<span></span>" * 22}</div>
<span style="opacity:.8;font-size:14px">Demo voice agent for a fictional business</span></div></div></section>''' if recep else "")
    # 3. emergency checker
    tri = TRIAGE.get(k)
    tri_sec = ""
    if tri:
        btns = "".join(f'<button type="button" data-t="{i}" aria-pressed="false">{icon("alert" if urgent else "check", 18)}{E(label)}</button>' for i, (label, _, urgent) in enumerate(tri))
        tri_sec = f'''<section class="block" id="emergency"><div class="wrap"><div class="head"><div><div class="kicker">Is it an emergency?</div><h2>Tap what's happening</h2></div>
<p>Safety first, then the fastest way to reach {"the team" if demo else E(plain)}.</p></div><div class="triage" role="group" aria-label="What's happening">{btns}</div>
<div id="triageOut" hidden role="status" aria-live="polite"><p id="triageText"></p><div class="cta" id="triageCta"></div></div></div></section>'''
    h = h.replace('<section class="block soft" id="services">', recep_sec + tri_sec + '<section class="block soft" id="services">', 1)
    # 2. assistant bubble
    who = "Assistant" if demo else "Sample assistant"
    sub = "Instant answers, day or night" if demo else "Answers only from this page's facts"
    chat = f'''<button class="chatfab" id="chatOpen" aria-expanded="false" aria-controls="chatBox">{icon("spark", 20)}<span>Ask a question</span></button>
<div class="chat" id="chatBox" hidden role="dialog" aria-label="{who}"><header><div><b>{who}</b><small>{sub}</small></div><button type="button" id="chatClose" aria-label="Close">×</button></header>
<div class="log" id="chatLog" aria-live="polite"></div><div class="chips2" id="chatChips"></div>
<form id="chatForm"><label for="chatIn" class="hp">Your question</label><input id="chatIn" autocomplete="off" placeholder="Ask about hours, area, services…" maxlength="300"><button type="submit">Send</button></form></div>'''
    h = h.replace("</footer>", "</footer>" + chat, 1)
    # 5. structured data for demos (client sites get the same once live)
    if demo:
        h = h.replace("</head>", jsonld(s) + "</head>", 1)
    h = h.replace("</style>", CSS + "</style>", 1)
    # settings + feature script
    h = h.replace("const PRIVACY_URL = ", 'const BOOKING_URL = "";                                         // optional: your online booking link (Cal.com, Calendly, Jobber...)\n'
                  f'const RECEPTIONIST_URL = {json.dumps(recep or "")};   // optional: the AI receptionist talk link\n'
                  'const ASSISTANT_ENDPOINT = "";                                  // optional: an AI endpoint to upgrade the assistant (leave empty: answers from this page)\n'
                  "const PRIVACY_URL = ", 1)
    facts = {"name": s["name"], "trade": s["trade"], "areas": s["areas"], "services": s["services"], "hours": s.get("hours") or [],
             "phone": ph[1] if ph else "", "tel": ph[0] if ph else "", "emergency": list(s["emergency"]) if s.get("emergency") else [], "demo": demo,
             "triage": [[label, text, urgent] for label, text, urgent in (tri or [])], "safety": safety(k)}
    feat = FEATURE_JS.replace("__FACTS__", json.dumps(facts))
    h = h.replace("</script></body>", "</script>\n<script>" + feat + "</script></body>", 1)
    return h.replace("Template v2 (tools/sites/build_sites_v2.py)", "Template v3 (tools/sites/build_sites_v3.py: AI receptionist, assistant, emergency checker, booking, structured data)")


FEATURE_JS = r"""
(function () {
  const F = __FACTS__, $ = id => document.getElementById(id);
  const callHtml = () => F.tel ? `<a class="btn btn-accent" href="tel:${F.tel}">Call ${F.phone}</a>` : "";
  const emHtml = () => F.emergency.length ? `<a class="btn btn-brand" href="tel:${F.emergency[0]}">${F.emergency[2]}: ${F.emergency[1]}</a>` : "";
  // 4. booking button, only when a booking link is set
  if (BOOKING_URL) document.querySelectorAll(".cta, .tb-cta").forEach(c => { const a = document.createElement("a"); a.className = "btn btn-line"; a.href = BOOKING_URL; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Book online"; if (c.classList.contains("tb-cta")) a.className = "btn btn-brand btn-sm"; c.appendChild(a); });
  // 3. emergency checker
  document.querySelectorAll(".triage button").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".triage button").forEach(x => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
    const [, text, urgent] = F.triage[+b.dataset.t], out = $("triageOut");
    out.hidden = false; out.className = urgent ? "" : "calm"; $("triageText").textContent = text;
    $("triageCta").innerHTML = urgent ? (emHtml() + callHtml() || `<a class="btn btn-accent" href="#quote">Send an urgent request</a>`) : `<a class="btn btn-accent" href="#quote">Send a request</a>`;
  }));
  // 2. assistant: answers from the facts on this page
  const log = $("chatLog"), box = $("chatBox"), fab = $("chatOpen");
  const say = (html, who) => { const d = document.createElement("div"); d.className = "msg " + (who || "bot"); if (who === "me") d.textContent = html; else d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; };
  const list = a => a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0] || "";
  const reach = () => F.tel ? `Call <a href="tel:${F.tel}">${F.phone}</a> or <a href="#quote">send a request</a>.` : `<a href="#quote">Send a request</a> and you'll get a reply.`;
  function answer(q) {
    const t = q.toLowerCase(), hit = F.safety.find(([re]) => new RegExp(re, "i").test(t));
    if (hit) return `<b>Safety first:</b> ${hit[1]}<br>` + (F.emergency.length ? `Emergency line: <a href="tel:${F.emergency[0]}">${F.emergency[1]}</a>. ` : "") + reach();
    if (/hour|open|close|weekend|sunday|saturday|today|tonight|time/.test(t))
      return F.hours.length ? F.hours.map(([d, h]) => `${d}: <b>${h}</b>`).join("<br>") : `Hours aren't listed here yet. ${reach()}`;
    if (/area|where|serve|come to|city|town|location|near/.test(t)) return `Service area: <b>${list(F.areas)}</b>. ${reach()}`;
    if (/\b(price|prices|cost|costs|how much|quote|estimate|fee|fees|charge|rate|rates)\b/.test(t)) return `Prices depend on the job, so ${F.demo ? "the team" : "the business"} confirms them with you. <a href="#quote">Request a quote</a> and include a few details.`;
    if (/book|appointment|schedule|available|availability|come out|visit/.test(t)) return (BOOKING_URL ? `<a href="${BOOKING_URL}" target="_blank" rel="noopener">Book online</a>, or ` : "") + reach();
    if (/phone|call|number|talk|person|human|someone/.test(t)) return (RECEPTIONIST_URL ? `Talk to the <a href="${RECEPTIONIST_URL}" target="_blank" rel="noopener">AI receptionist</a> any time, or ` : "") + reach();
    const svc = F.services.filter(x => x.toLowerCase().split(/[^a-z]+/).some(w => w.length > 3 && t.includes(w)));
    if (svc.length) return `Yes, that's listed: <b>${list(svc)}</b>. <a href="#quote">Request it here</a>.`;
    if (/service|do you|offer|help with|fix|install|repair/.test(t)) return `Services listed: ${list(F.services)}. <a href="#quote">Request one</a>.`;
    return `I can only answer from the facts on this page, so I'll pass that on. ${reach()}`;
  }
  async function ask(q) {
    say(q, "me");
    if (ASSISTANT_ENDPOINT) { try { const r = await fetch(ASSISTANT_ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ q, facts: F }) }); const d = await r.json(); if (d && d.answer) { say(String(d.answer).replace(/[<>]/g, "")); return; } } catch (e) {} }
    say(answer(q));
  }
  const open = on => { box.hidden = !on; fab.setAttribute("aria-expanded", on); if (on && !log.childElementCount) { say(`Hi! ${F.demo ? "" : "This is a sample assistant. "}Ask about hours, service area, services, prices or booking.`); } if (on) $("chatIn").focus(); };
  fab.addEventListener("click", () => open(box.hidden)); $("chatClose").addEventListener("click", () => open(false));
  ["What are your hours?", "Do you cover my area?", "How much does it cost?", "It's an emergency"].forEach(q => { const b = document.createElement("button"); b.type = "button"; b.textContent = q; b.onclick = () => ask(q); $("chatChips").appendChild(b); });
  $("chatForm").addEventListener("submit", e => { e.preventDefault(); const v = $("chatIn").value.trim(); if (v) { ask(v); $("chatIn").value = ""; } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !box.hidden) open(false); });
})();
"""

if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "dist/sites"); out.mkdir(parents=True, exist_ok=True)
    for s in SITES:
        (out / ("plan-a-" + s["file"] + ".html")).write_text(page(s), "utf-8")
    print("wrote", len(SITES), "pages to", out)
