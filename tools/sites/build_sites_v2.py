"""Plan A sites, v2: modelled on the homepages of the big trade brands.

Studied (2026-12-04): Roto-Rooter, Mr. Rooter, Service Experts, Reliance Home Comfort, Horizon Services,
Paragon Mechanical, Mister Sparky, Benjamin Franklin Plumbing. Their shared pattern, used here:
utility bar (phone, area, hours) / big hero with two calls to action and a "we'll call you back"
form in the hero / trust strip / service cards that say what each service is / service area /
a booking band before the footer / a full multi-column footer.

What they have that previews of real businesses must NOT have (Loom's wording check): reviews and
star ratings, years in business, guarantees, prices or offers, logos, photos of staff or vans.
Previews use only the facts the crew collected; the one-line service descriptions are neutral
definitions of the type of work, not claims about the business. Demos (fictional) follow the same rules.

    python3 tools/sites/build_sites_v2.py OUT_DIR
"""
import html
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build_sites import FONTS, ICONS, SITES, icon, icon_for  # noqa: E402

E = html.escape

DESC = [  # keyword -> neutral description of the type of work (first match wins)
    ("burst", "Burst pipes and flooding that need fast attention."), ("emergency electrical", "Urgent electrical problems that can't wait."),
    ("after-hours", "Electrical problems outside regular hours."), ("emergency call", "Call-outs for problems that can't wait."),
    ("emergency services", "Urgent electrical problems that can't wait."), ("emergency", "Urgent problems that can't wait for a regular booking."),
    ("burning", "Outlets or switches that smell hot or burnt."), ("flickering", "Lights that flicker, dim or cut out."),
    ("leak", "Finding and fixing leaks in pipes, fittings and fixtures."), ("drain", "Clearing clogged or slow kitchen, bathroom and floor drains."),
    ("sewer", "Inspection and repair of the line from your home to the street."), ("tankless", "Repair and replacement of tank and tankless water heaters."),
    ("water heater", "Repair and replacement of water heaters."), ("hot water", "Hot water tanks and boilers, installed or replaced."),
    ("radiant", "In-floor and hydronic heating systems."), ("hydronic", "Radiant and hot-water heating systems."),
    ("gas", "Gas lines and connections for appliances."), ("air condition", "Cooling equipment, installed and serviced."),
    ("heating", "Furnaces, boilers and home heating systems."), ("panel", "Electrical panel replacements and service upgrades."),
    ("upgrade", "Bringing older wiring and service up to current needs."), ("ev charger", "Electric vehicle chargers for homes and workplaces."),
    ("lighting", "Lighting installs, LED upgrades and smart controls."), ("data", "Network, communication and low-voltage wiring."),
    ("tenant", "Electrical work for commercial fit-outs."), ("site lighting", "Parking lot, site and exterior lighting and power."),
    ("commercial service", "Service and upkeep for commercial buildings."), ("commercial", "Work for shops, offices and commercial buildings."),
    ("new home", "Systems for new homes and new buildings."), ("new construction", "Wiring for new builds, from rough-in to finish."),
    ("renovation", "Updating systems during renovations and basement finishing."), ("basement", "Wiring for basements and renovations."),
    ("maintenance", "Scheduled checks to catch problems early."), ("inspection", "Scheduled checks to catch problems early."),
    ("fixture", "Taps, toilets, sinks and other fixtures, installed."), ("tap", "Taps, faucets, pumps and disposals, repaired or replaced."),
    ("shower", "Shower and tub repairs and installs."), ("residential electrical", "Wiring, outlets, switches and repairs at home."),
    ("residential", "Work for houses, condos and townhomes."), ("plumbing", "Repairs, replacements and installs across your plumbing."),
    ("electrical", "Wiring, outlets, switches and electrical repairs."), ("cut", "Cuts and styling for every hair type."),
    ("colour", "Colour, highlights and colour corrections."), ("treatment", "Conditioning and repair treatments."), ("event", "Styling for weddings and events."),
]


def desc_for(service):
    s = service.lower()
    return next((d for k, d in DESC if k in s), "")


CSS = """
:root{--brand:%(brand)s;--brand-2:color-mix(in srgb,var(--brand) 62%%,#000);--accent:%(accent)s;--on-accent:%(onacc)s;
  --ink:#121620;--muted:#566070;--line:#E4E8EE;--bg:#FFFFFF;--soft:#F4F6F9;--err:#B00020;
  --display:"Manrope",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--body:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  --r:14px;--shadow:0 1px 2px rgba(16,24,40,.06),0 12px 32px -18px rgba(16,24,40,.28)}
*{box-sizing:border-box}html{scroll-behavior:smooth}@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}
body{margin:0;font:16px/1.6 var(--body);color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased}
a{color:inherit}img,svg{max-width:100%%}
.wrap{max-width:1200px;margin:0 auto;padding-left:max(20px,env(safe-area-inset-left));padding-right:max(20px,env(safe-area-inset-right))}
h1,h2,h3{font-family:var(--display);letter-spacing:-.025em;margin:0;text-wrap:balance}
#unset{margin:0;background:var(--err);color:#fff;font:600 13.5px/1.4 var(--body);padding:7px 20px;text-align:center}#unset:empty{display:none}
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
.btn-white{background:#fff;color:var(--brand)}.btn-line{background:transparent;color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.5)}.btn-line:hover{background:rgba(255,255,255,.08)}
.btn-brand{background:var(--brand);color:#fff}.btn-sm{padding:12px 16px;font-size:14.5px}
.hero{position:relative;color:#fff;overflow:hidden;background:linear-gradient(115deg,var(--brand-2) 0%%,var(--brand) 55%%,color-mix(in srgb,var(--brand) 85%%,var(--accent)) 140%%)}
.hero .art{position:absolute;right:-60px;bottom:-40px;width:620px;opacity:.95;pointer-events:none}
.hero::before{content:"";position:absolute;inset:0;background:radial-gradient(700px 380px at 10%% 0%%,rgba(255,255,255,.10),transparent 70%%)}
.hero .wrap{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(340px,.8fr);gap:56px;align-items:center;padding-block:76px 92px}
.pill{display:inline-flex;align-items:center;gap:8px;font:700 12.5px var(--body);letter-spacing:.1em;text-transform:uppercase;background:rgba(255,255,255,.12);box-shadow:inset 0 0 0 1px rgba(255,255,255,.22);padding:7px 12px;border-radius:999px;margin-bottom:22px}
.pill i{width:8px;height:8px;border-radius:50%%;background:var(--accent);box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 30%%,transparent)}
.hero h1{font-size:clamp(36px,5.4vw,62px);line-height:1.02;font-weight:800}.hero h1 em{font-style:normal;color:var(--accent)}
.hero p.lead{font-size:clamp(17px,1.5vw,19.5px);color:rgba(255,255,255,.88);margin:22px 0 32px;max-width:54ch}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.callback{background:#fff;color:var(--ink);border-radius:20px;padding:28px;box-shadow:0 40px 80px -36px rgba(0,0,0,.6)}
.callback h2{font-size:22px}.callback p{color:var(--muted);margin:6px 0 18px;font-size:14.5px}
.trust{background:#fff;border-bottom:1px solid var(--line)}
.trust ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}
.trust li{display:flex;gap:14px;align-items:center;padding:24px 22px;border-right:1px solid var(--line)}.trust li:last-child{border-right:0}
.trust .ico{width:46px;height:46px}.trust b{display:block;font:800 16px var(--display);letter-spacing:-.01em}.trust span{color:var(--muted);font-size:14px}
.ico{flex:none;width:44px;height:44px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb,var(--brand) 9%%,#fff);color:var(--brand)}
section.block{padding-block:96px}section.soft{background:var(--soft)}
.head{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.8fr);gap:40px;align-items:end;margin-bottom:44px}
.kicker{display:inline-flex;align-items:center;gap:10px;font:800 12.5px var(--body);letter-spacing:.12em;text-transform:uppercase;color:color-mix(in srgb,var(--accent) 72%%,#000);margin-bottom:12px}
.kicker::before{content:"";width:22px;height:2px;background:currentColor}
.head h2,.sec h2{font-size:clamp(30px,3.6vw,44px);line-height:1.08;font-weight:800}.head p{color:var(--muted);margin:0;font-size:17px}
ul.svc{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:18px}
ul.svc li{position:relative;background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:26px 24px 24px;display:flex;flex-direction:column;gap:10px;box-shadow:0 1px 2px rgba(16,24,40,.04);transition:transform .18s,box-shadow .18s,border-color .18s;overflow:hidden}
ul.svc li::after{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:var(--accent);transform:scaleX(0);transform-origin:left;transition:transform .25s}
ul.svc li:hover{transform:translateY(-3px);box-shadow:var(--shadow);border-color:transparent}ul.svc li:hover::after{transform:scaleX(1)}
ul.svc .ico{width:52px;height:52px;border-radius:14px;background:linear-gradient(135deg,color-mix(in srgb,var(--brand) 12%%,#fff),color-mix(in srgb,var(--accent) 16%%,#fff));margin-bottom:6px}
ul.svc h3{font-size:18px;line-height:1.3;letter-spacing:-.015em}ul.svc p{margin:0;color:var(--muted);font-size:14.5px;line-height:1.55}
ul.svc a{margin-top:auto;padding-top:8px;font-weight:700;font-size:14.5px;color:var(--brand);text-decoration:none;display:inline-flex;gap:6px;align-items:center}
.areaGrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px;align-items:center}
.mapart{background:linear-gradient(160deg,var(--brand),var(--brand-2));border-radius:22px;aspect-ratio:5/4;position:relative;overflow:hidden;box-shadow:var(--shadow)}
.mapart svg{position:absolute;inset:0;width:100%%;height:100%%}
ul.areas{list-style:none;margin:22px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:10px}
ul.areas li{display:inline-flex;align-items:center;gap:7px;background:#fff;border:1px solid var(--line);border-radius:999px;padding:9px 14px;font-weight:600;font-size:14.5px}ul.areas svg{color:var(--accent)}
dl.hours{margin:26px 0 0;display:grid;gap:0;background:#fff;border:1px solid var(--line);border-radius:var(--r);overflow:hidden}
dl.hours div{display:flex;justify-content:space-between;gap:16px;padding:14px 18px;border-bottom:1px solid var(--line)}dl.hours div:last-child{border:0}
dt{color:var(--muted)}dd{margin:0;font-weight:700;text-align:right;font-variant-numeric:tabular-nums}
.band{background:linear-gradient(120deg,var(--brand-2),var(--brand));color:#fff;border-radius:24px;padding:54px;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:44px;align-items:start;box-shadow:var(--shadow);position:relative;overflow:hidden}
.band::after{content:"";position:absolute;right:-120px;top:-120px;width:360px;height:360px;border-radius:50%%;background:radial-gradient(circle,color-mix(in srgb,var(--accent) 35%%,transparent),transparent 70%%)}
.band>*{position:relative;z-index:1}.band h2{font-size:clamp(30px,3.4vw,42px);line-height:1.08}.band p{color:rgba(255,255,255,.85);margin:14px 0 26px;font-size:17px}
.band .phonebig{display:flex;gap:14px;align-items:center;margin-top:8px;text-decoration:none}.band .phonebig .ico{background:rgba(255,255,255,.12);color:var(--accent)}
.band .phonebig small{display:block;color:rgba(255,255,255,.7);font-size:13px;font-weight:600}.band .phonebig b{font:800 28px var(--display);letter-spacing:-.02em}
.formcard{background:#fff;color:var(--ink);border-radius:18px;padding:30px}
form{display:grid;grid-template-columns:1fr 1fr;gap:14px}.full{grid-column:1/-1}.field{display:grid;gap:6px;min-width:0}
label{font-weight:600;font-size:14px}.opt{font-weight:400;color:var(--muted)}
input,select,textarea{font:inherit;font-size:16px;width:100%%;padding:13px 14px;border:1.5px solid #CFD5DE;border-radius:11px;background:#fff;color:var(--ink);transition:border-color .15s,box-shadow .15s}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--brand);box-shadow:0 0 0 4px color-mix(in srgb,var(--brand) 16%%,transparent)}
textarea{resize:vertical;min-height:96px}[aria-invalid=true]{border-color:var(--err)!important}
.err{color:var(--err);font-size:13px}.err:empty{display:none}
.consent{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:14px;color:var(--muted)}.consent input{width:18px;height:18px;margin-top:3px;flex:none;accent-color:var(--brand)}
form .btn{width:100%%;padding:17px;font-size:16.5px}button[disabled]{opacity:.7;cursor:wait;transform:none}
#status,#cbStatus{font-weight:600;color:var(--brand)}#status:empty,#cbStatus:empty{display:none}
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
  .mbar{display:grid;grid-template-columns:1fr 1fr;gap:10px;position:fixed;left:0;right:0;bottom:0;z-index:30;padding:10px max(14px,env(safe-area-inset-left)) calc(10px + env(safe-area-inset-bottom));background:rgba(255,255,255,.97);border-top:1px solid var(--line);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
  .mbar.one{grid-template-columns:1fr}.mbar .btn{padding:14px}}
"""

# Hero art: a line drawing of a house with the trade's three main icons floating beside it. No photos.
def hero_art(icons):
    badges = "".join(f'<g transform="translate({x},{y})"><rect width="64" height="64" rx="16" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.35)"/>'
                     f'<g transform="translate(18,18) scale(1.15)" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{ICONS[ic]}</g></g>'
                     for (x, y), ic in zip([(372, 70), (456, 196), (360, 300)], icons))
    return f'''<svg class="art" viewBox="0 0 560 460" aria-hidden="true"><g fill="none" stroke="rgba(255,255,255,.30)" stroke-width="2" stroke-linejoin="round">
<path d="M40 420V230L190 110l150 120v190z"/><path d="M20 245L190 95l170 150"/><path d="M150 420V320h80v100"/><rect x="80" y="260" width="46" height="40" rx="4"/><rect x="254" y="260" width="46" height="40" rx="4"/>
<path d="M0 420h560" stroke="rgba(255,255,255,.18)"/><path d="M340 300h40v-70h60" stroke="var(--accent)" stroke-opacity=".7" stroke-dasharray="6 7"/></g>{badges}</svg>'''


def map_art(n):
    pins = [(52, 46), (30, 30), (70, 28), (24, 64), (76, 62), (48, 74), (62, 44)][:max(1, min(7, n))]
    dots = "".join(f'<g transform="translate({x},{y})"><circle r="{3.2 if i else 4.4}" fill="var(--accent)"/><circle r="{8 if i else 11}" fill="none" stroke="var(--accent)" stroke-opacity=".45" stroke-width=".8"/></g>' for i, (x, y) in enumerate(pins))
    grid = "".join(f'<path d="M{x} 0V100" />' for x in range(10, 100, 10)) + "".join(f'<path d="M0 {y}H100" />' for y in range(10, 100, 10))
    return f'''<div class="mapart" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><g stroke="rgba(255,255,255,.07)" stroke-width=".3">{grid}</g>
<path d="M-5 70 C 20 60, 30 80, 55 66 S 90 50, 105 58" stroke="rgba(255,255,255,.18)" stroke-width="2.4" fill="none"/>
<path d="M30 -5 L 38 40 L 34 105 M -5 38 L 60 34 L 105 30" stroke="rgba(255,255,255,.12)" stroke-width="1.1" fill="none"/>{dots}</svg></div>'''


def page(s):
    demo = s.get("demo", False)
    brand, accent, onacc = s["palette"]
    name, ph = s["name"], s.get("phone")
    plain = name.rstrip(".")
    host = (s.get("official") or "").split("//")[-1].rstrip("/")
    trade, city = s["trade"], s["city"]
    tl = trade.lower()
    homes = any(t in ("Residential",) for t in s.get("tags", [])) or (demo and "hair" not in tl)
    biz = any(t in ("Commercial",) for t in s.get("tags", []))
    who = "homes and businesses" if homes and biz else "homes" if homes else ""
    place = E(city.split(",")[0])
    headline = f'{E(trade)} for {who} in <em>{place}</em>' if who and len(trade) <= 22 else f'{E(trade)} in <em>{place}</em>'
    if "hair" in tl:
        headline = f'Cuts, colour and styling in <em>{E(city)}</em>'
    callbtn = lambda cls, label: f'<a class="btn {cls}" href="tel:{ph[0]}">{icon("phone", 18)}<span>{label}</span></a>' if ph else ""
    notice = (f'<div class="notice" role="note"><div class="wrap">{icon("info", 17)}<div><strong>Demo site.</strong> {E(name)} is a fictional business; the phone number is a placeholder.</div></div></div>'
              if demo else
              f'<div class="notice" role="note" id="banner"><div class="wrap">{icon("info", 17)}<div><strong>Sample preview, not the official site.</strong> '
              f'This page was made by <span class="provider">the website provider</span> as an unrequested example, using information published by {E(plain)}. '
              f'{E(name)} has not hired us, endorsed this page or approved it. Official site: <a href="{E(s["official"])}">{E(host)}</a>. '
              f'To ask for this page to be taken down, email <span class="contact">the provider (contact not set)</span>.</div></div></div>')
    hours1 = f'{s["hours"][0][0]}, {s["hours"][0][1]}' if s.get("hours") else ""
    util_l = [f'<span>{icon("pin", 15)}Serving {E(s["areas"][0])}</span>'] + ([f'<span>{icon("clock", 15)}{E(hours1)}</span>'] if hours1 else [])
    util_r = (f'<span>{icon("alert", 15)}{E(s["emergency"][2])}: <a href="tel:{s["emergency"][0]}">{s["emergency"][1]}</a></span>' if s.get("emergency")
              else f'<span>{icon("phone", 15)}<a href="tel:{ph[0]}">{ph[1]}</a></span>' if ph else f'<span>{icon("phone", 15)}Phone: to confirm</span>')
    # trust strip: facts only
    trust = []
    if homes or biz:
        trust.append(("home", "Residential & commercial" if homes and biz else "Residential" if homes else "Commercial", "Work for " + who))
    if s.get("emergency"):
        trust.append(("alert", s["emergency"][2], s["emergency"][1]))
    elif any("24" in t for t in s.get("tags", [])):
        trust.append(("alert", "24-hour emergency service", "As listed by the business"))
    trust.append(("pin", "Service area", ", ".join(s["areas"][:3]) + (" and more" if len(s["areas"]) > 3 else "")))
    if hours1:
        trust.append(("clock", "Hours", hours1))
    elif ph:
        trust.append(("phone", "Call", ph[1]))
    else:
        trust.append(("check", "Request online", "Use the form to get in touch"))
    trust_html = "".join(f'<li><span class="ico">{icon(i, 22)}</span><div><b>{E(t)}</b><span>{E(d)}</span></div></li>' for i, t, d in trust[:4])
    svcs = "".join(f'<li><span class="ico">{icon(icon_for(x), 24)}</span><h3>{E(x)}</h3><p>{E(desc_for(x))}</p><a href="#quote" data-svc="{E(x)}">Request this service {icon("check", 0)[:0]}&rarr;</a></li>' for x in s["services"])
    hero_icons = []
    for x in s["services"]:
        ic = icon_for(x)
        if ic not in hero_icons and ic != "check":
            hero_icons.append(ic)
    hero_icons = (hero_icons + ["wrench", "flame", "drop", "bolt"])[:3]
    hours = ("<dl class='hours'>" + "".join(f"<div><dt>{E(d)}</dt><dd>{E(h)}</dd></div>" for d, h in s["hours"]) + "</dl>") if s.get("hours") else ""
    areas = "".join(f'<li>{icon("pin", 15)}{E(a)}</li>' for a in s["areas"])
    phonebig = (f'<a class="phonebig" href="tel:{ph[0]}"><span class="ico">{icon("phone", 22)}</span><span><small>Prefer to talk? Call</small><b>{ph[1]}</b></span></a>' if ph else
                f'<div class="phonebig"><span class="ico">{icon("phone", 22)}</span><span><small>Phone</small><b>To confirm</b></span></div>')
    svc_links = "".join(f"<li><a href='#services'>{E(x)}</a></li>" for x in s["services"][:6])
    area_links = "".join(f"<li>{E(a)}</li>" for a in s["areas"][:6])
    contact_list = (f'<li><a href="tel:{ph[0]}">{ph[1]}</a></li>' if ph else "<li>Phone: to confirm</li>") + \
                   (f'<li>{E(s["emergency"][2])}: <a href="tel:{s["emergency"][0]}">{s["emergency"][1]}</a></li>' if s.get("emergency") else "") + \
                   ("".join(f"<li>{E(d)}: {E(h)}</li>" for d, h in s["hours"]) if s.get("hours") else "") + '<li><a href="#quote">Request a quote</a></li>'
    legal = ('<p>Demo only: a fictional business and a placeholder phone number, built to show what a site can look like.</p>'
             '<p><a id="privacyFooter" href="privacy.html">Privacy notice</a></p>') if demo else (
             f'<p>Sample preview by <span class="provider">the website provider</span>, <span class="contact">contact not set</span>. Not affiliated with {E(plain)}. Official site: <a href="{E(s["official"])}">{E(host)}</a>.</p>'
             f'<p>Remove this page: <span class="contact">contact not set</span>. Removal requests are handled within 2 business days. <a id="privacyFooter" href="privacy.html">Privacy notice</a></p>')
    mbar = f'<div class="mbar{"" if ph else " one"}">{callbtn("btn-brand", "Call now")}<a class="btn btn-accent" href="#quote">Get a quote</a></div>'
    title = f'{name} (demo) · {trade} in {city}' if demo else f'Sample preview: {name} · {city}'
    settings = ('const PROVIDER = "";                                           // the owner\'s business or trading name (same as privacy.html)\n'
                'const CONTACT = "";                                            // email for takedown and privacy requests (same as privacy.html)\n') if not demo else ""
    thanks = ("Thanks, your request was sent. We'll contact you about it." if demo else
              "Thanks, your request was sent. This is a sample page, so the website provider (not the business) will reply.")
    fail = "Couldn't send. Please call us instead." if demo else ("Couldn't send. Please call the number above instead." if ph else "Couldn't send. Please try again later.")
    form_fields = lambda p: f"""<div class="field"><label for="{p}name">Name</label><input id="{p}name" name="name" autocomplete="name" aria-describedby="{p}name-err" required><div id="{p}name-err" class="err"></div></div>
<div class="field"><label for="{p}phone">Phone <span class="opt">(with area code)</span></label><input id="{p}phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" aria-describedby="{p}phone-err" required><div id="{p}phone-err" class="err"></div></div>"""
    return f"""<!DOCTYPE html>
<!--
 {"DEMO SITE (fictional business)" if demo else "PLAN A SAMPLE PREVIEW"}: {name} ({city}). Template v2 (tools/sites/build_sites_v2.py), modelled on the big trade brands' homepages.
 Facts unchanged from the crew's page{"" if demo else ", which used only what " + s["official"] + " publishes"}. Service one-liners are neutral descriptions of the type of work.
 {"" if demo else "Notice, footer, noindex and takedown wording: Loom's plan-a-preview-wording-check.md. No logos, photos, reviews, prices or claims."}
 BEFORE SHARING: set {"FORM_ENDPOINT" if demo else "PROVIDER, CONTACT and FORM_ENDPOINT"} in SETTINGS at the bottom. A red line at the top says "Not ready to share" until you do.
-->
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="{brand}">
<title>{E(title)}</title>{FONTS}
<style>{CSS % dict(brand=brand, accent=accent, onacc=onacc)}</style></head><body>
<p id="unset" role="alert"></p>
{notice}
<div class="util"><div class="wrap"><div class="l">{"".join(util_l)}</div><div class="r">{util_r}</div></div></div>
<header class="topbar"><div class="wrap"><a class="wordmark" href="#top"><b>{E(name)}</b><small>{E(trade)} · {E(city)}</small></a>
<nav class="links" aria-label="Sections"><a href="#services">Services</a><a href="#area">Service area</a><a href="#quote">Contact</a></nav>
<div class="tb-cta">{f'<a class="tb-phone" href="tel:{ph[0]}"><small>Call</small><b>{ph[1]}</b></a>' if ph else ""}<a class="btn btn-accent btn-sm" href="#quote">Get a quote</a></div></div></header>
<main id="top">
<section class="hero"><div class="wrap"><div>
<div class="pill"><i></i>{E(trade)} · {E(city)}</div>
<h1>{headline}</h1>
<p class="lead">{E(s["sub"])}</p>
<div class="cta">{callbtn("btn-accent", "Call " + ph[1]) if ph else ""}<a class="btn {"btn-line" if ph else "btn-accent"}" href="#quote">{E(s["form_title"])}</a></div></div>
<div class="callback"><h2>Request a call back</h2><p>Leave your name and number and you'll get a call back.</p>
<form id="cbForm" novalidate>{form_fields("cb-")}<div class="field full"><label class="consent" for="cb-consent"><input id="cb-consent" type="checkbox" name="consent" required><span>I agree to be contacted about my request. <a href="privacy.html" class="privacyAny">Privacy notice</a>.</span></label><div id="cb-consent-err" class="err"></div></div>
<div class="full"><button class="btn btn-brand" type="submit">Call me back</button></div><div id="cbStatus" class="full" role="status" aria-live="polite"></div></form></div>
</div></section>
<div class="trust"><div class="wrap"><ul>{trust_html}</ul></div></div>
<section class="block soft" id="services"><div class="wrap"><div class="head"><div><div class="kicker">Services</div><h2>{"What we can help with" if demo else "Services offered by " + E(plain)}</h2></div>
<p>{"Sample services for a fictional business." if demo else "Each service below is listed on the business's own website. Pick one to send a request."}</p></div>
<ul class="svc">{svcs}</ul><ul id="services" hidden>{"".join(f"<li>{E(x)}</li>" for x in s["services"])}</ul></div></section>
<section class="block" id="area"><div class="wrap areaGrid">{map_art(len(s["areas"]))}<div class="sec"><div class="kicker">Service area</div><h2>{"Serving " + E(s["areas"][0]) if len(s["areas"]) == 1 else "Where " + E(plain) + " works"}</h2>
<ul class="areas">{areas}</ul>{hours}</div></div></section>
<section class="block soft" id="quote-wrap"><div class="wrap"><div class="band" id="quote"><div><div class="kicker" style="color:var(--accent)">Contact</div><h2>{E(s["form_title"])}</h2>
<p>Tell us what you need and the best way to reach you.</p>{phonebig}</div>
<div class="formcard"><form id="leadForm" novalidate>{form_fields("f-").replace('id="f-name"', 'id="f-name"')}
<div class="field"><label for="f-email">Email <span class="opt">(optional)</span></label><input id="f-email" name="email" type="email" autocomplete="email" aria-describedby="email-err"><div id="email-err" class="err"></div></div>
<div class="field"><label for="f-service">Service</label><select id="f-service" name="service" aria-describedby="service-err" required><option value="">Choose one</option></select><div id="service-err" class="err"></div></div>
<div class="field full"><label for="f-message">What do you need? <span class="opt">(optional)</span></label><textarea id="f-message" name="message" rows="3"></textarea></div>
<div class="hp" aria-hidden="true"><label for="f-website">Leave this empty</label><input id="f-website" name="website" tabindex="-1" autocomplete="off"></div>
<div class="field full"><label class="consent" for="f-consent"><input id="f-consent" type="checkbox" name="consent" aria-describedby="consent-err" required><span>I agree to be contacted about my request. See the <a id="privacyLink" href="privacy.html">privacy notice</a>.</span></label><div id="consent-err" class="err"></div></div>
<div class="full"><button class="btn btn-accent" type="submit">Send request</button></div>
<div id="status" class="full" role="status" aria-live="polite"></div></form></div></div></div></section>
</main>
<footer><div class="wrap"><div class="cols"><div><h2>{E(name)}</h2><p>{E(trade)} · {E(city)}</p>{f'<p>Official site: <a href="{E(s["official"])}">{E(host)}</a></p>' if not demo else ""}</div>
<div><h3>Services</h3><ul>{svc_links}</ul></div><div><h3>Service area</h3><ul>{area_links}</ul></div><div><h3>Contact</h3><ul>{contact_list}</ul></div></div>
<div class="legal">{legal}</div></div></footer>
{mbar}
<script>
// ===== SETTINGS: edit only these =====
{settings}const FORM_ENDPOINT = "https://example.invalid/FORM_ENDPOINT"; // paste the Web app URL (ends in /exec) from plan-a-lead-form.js
const PRIVACY_URL = "privacy.html";
const BUSINESS = {json.dumps(s["business"])};
const THANKS = {json.dumps(thanks)};
const FAIL = {json.dumps(fail)};
// =====================================
(function () {{
  const DEMO = {str(demo).lower()};
  if (!DEMO) {{
    document.querySelectorAll(".provider").forEach(n => {{ if (PROVIDER) n.textContent = PROVIDER; }});
    document.querySelectorAll(".contact").forEach(n => {{ if (!CONTACT) return; const a = document.createElement("a"); a.href = "mailto:" + CONTACT; a.textContent = CONTACT; n.textContent = ""; n.appendChild(a); }});
  }}
  const missing = [];
  if (!DEMO && !PROVIDER) missing.push("PROVIDER"); if (!DEMO && !CONTACT) missing.push("CONTACT");
  if (FORM_ENDPOINT.indexOf("example.invalid") !== -1) missing.push("FORM_ENDPOINT");
  if (missing.length) document.getElementById("unset").textContent = "Not ready to share: set " + missing.join(", ") + " in the page settings.";
  document.querySelectorAll("#privacyLink,#privacyFooter,.privacyAny").forEach(a => a.href = PRIVACY_URL);
  const MSG = {{ name: "Please enter your name.", phone: "Please enter a phone number with area code (10 digits).",
    email: "Please check the email address, or leave it empty.", service: "Please choose a service.", consent: "Please tick the box so we can contact you." }};
  const SERVER_FIELD = {{ name_required: "name", phone_invalid: "phone", email_invalid: "email", consent_required: "consent" }};
  async function send(data) {{
    const r = await fetch(FORM_ENDPOINT, {{ method: "POST", headers: {{ "Content-Type": "text/plain;charset=utf-8" }}, body: JSON.stringify(data) }});
    return r.json();
  }}
  // the main quote form (the crew's form, same fields and checks)
  const f = document.getElementById("leadForm"), s = document.getElementById("status");
  const btn = f.querySelector("button[type=submit]"), el = n => f.elements[n];
  let sending = false;
  const sel = el("service");
  Array.prototype.map.call(document.querySelectorAll("#services li"), li => li.textContent.trim()).filter(Boolean)
    .concat(["Other"]).forEach(t => {{ const o = document.createElement("option"); o.textContent = t; sel.appendChild(o); }});
  document.querySelectorAll("[data-svc]").forEach(a => a.addEventListener("click", () => {{ sel.value = a.dataset.svc; }}));
  const errId = n => (n === "name" || n === "phone" ? "f-" + n : n) + "-err";
  function setErr(n, msg) {{ const e = document.getElementById(errId(n)); if (msg) {{ el(n).setAttribute("aria-invalid", "true"); e.textContent = msg; }} else {{ el(n).removeAttribute("aria-invalid"); e.textContent = ""; }} }}
  function validate() {{
    const digits = el("phone").value.replace(/\\D/g, ""), email = el("email").value.trim();
    const bad = {{ name: !el("name").value.trim(), phone: digits.length < 10 || digits.length > 15,
      email: email !== "" && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email), service: !el("service").value, consent: !el("consent").checked }};
    const wrong = []; Object.keys(bad).forEach(n => {{ setErr(n, bad[n] ? MSG[n] : ""); if (bad[n]) wrong.push(n); }}); return wrong;
  }}
  function showWrong(wrong) {{ s.textContent = wrong.length === 1 ? MSG[wrong[0]] : "Please fix the " + wrong.length + " highlighted fields."; el(wrong[0]).focus(); }}
  function setSending(on) {{ sending = on; btn.disabled = on; btn.textContent = on ? "Sending..." : "Send request"; }}
  f.addEventListener("submit", async function (e) {{
    e.preventDefault(); if (sending) return;
    const wrong = validate(); if (wrong.length) {{ showWrong(wrong); return; }}
    setSending(true); s.textContent = "Sending...";
    try {{
      const d = await send({{ business: BUSINESS, name: el("name").value.trim(), phone: el("phone").value.trim(), email: el("email").value.trim(),
        service: el("service").value, message: el("message").value.trim(), consent: true, page: location.href, website: el("website").value }});
      if (d && d.ok === true) {{ s.textContent = THANKS; f.reset(); }}
      else if (d && SERVER_FIELD[d.error]) {{ const n = SERVER_FIELD[d.error]; setErr(n, MSG[n]); showWrong([n]); }}
      else {{ s.textContent = FAIL; }}
    }} catch (err) {{ s.textContent = FAIL; }} finally {{ setSending(false); }}
  }});
  // the call-back form in the hero: same sheet, service "Call back"
  const cb = document.getElementById("cbForm"), cs = document.getElementById("cbStatus"), cbb = cb.querySelector("button[type=submit]");
  cb.addEventListener("submit", async function (e) {{
    e.preventDefault(); if (cbb.disabled) return;
    const nm = cb.elements.name.value.trim(), pn = cb.elements.phone.value.trim(), digits = pn.replace(/\\D/g, ""), ok = cb.elements.consent.checked;
    document.getElementById("cb-name-err").textContent = nm ? "" : MSG.name; document.getElementById("cb-phone-err").textContent = digits.length >= 10 && digits.length <= 15 ? "" : MSG.phone;
    document.getElementById("cb-consent-err").textContent = ok ? "" : MSG.consent;
    if (!nm || digits.length < 10 || digits.length > 15 || !ok) {{ cs.textContent = "Please fix the highlighted fields."; return; }}
    cbb.disabled = true; cbb.textContent = "Sending..."; cs.textContent = "Sending...";
    try {{ const d = await send({{ business: BUSINESS, name: nm, phone: pn, email: "", service: "Call back", message: "", consent: true, page: location.href, website: "" }});
      cs.textContent = d && d.ok === true ? THANKS : FAIL; if (d && d.ok === true) cb.reset(); }}
    catch (err) {{ cs.textContent = FAIL; }} finally {{ cbb.disabled = false; cbb.textContent = "Call me back"; }}
  }});
}})();
</script></body></html>
"""


if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "dist/sites"); out.mkdir(parents=True, exist_ok=True)
    for s in SITES:
        (out / ("plan-a-" + s["file"] + ".html")).write_text(page(s), "utf-8")
    print("wrote", len(SITES), "pages to", out)
