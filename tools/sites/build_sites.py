"""Plan A sites, rebuilt on a professional template.

One template, nine pages: two demos for fictional businesses and seven sample previews for real
local trades. Facts are exactly what the crew collected from each business's own website (see
the crew's plan-a-preview-N.html notes); nothing is added. The preview rules from Loom's
plan-a-preview-wording-check.md stay: the "Sample preview, not the official site" notice, no
logos or photos, no reviews or claims, noindex, a takedown contact and the 2-business-day rule.
The form logic and SETTINGS block are the crew's (Lyra's template, Juno's lead form).

    python3 tools/sites/build_sites.py OUT_DIR
"""
import html
import json
import sys
from pathlib import Path

E = html.escape

SITES = [
    dict(file="demo-plumber", demo=True, name="Example Plumbing Co.", trade="Plumbing", city="Calgary",
         sub="Plumbing repairs and installs in Calgary and area.", phone=("+15555550100", "(555) 555-0100"),
         tags=["Calgary and area"], services=["Leaks and burst pipes", "Drain clearing", "Water heater repair and replacement", "Fixture installs"],
         areas=["Calgary and area"], form_title="Request a quote", business="Example Plumbing Co. (demo)",
         palette=("#0E3B5C", "#F08C2B", "#1B1208")),
    dict(file="demo-salon", demo=True, name="Example Hair Studio", trade="Hair studio", city="Edmonton",
         sub="Cuts, colour and styling in Edmonton.", phone=("+15555550101", "(555) 555-0101"),
         tags=["Edmonton"], services=["Cuts and styling", "Colour and highlights", "Treatments", "Event styling"],
         areas=["Edmonton"], form_title="Book or ask a question", business="Example Hair Studio (demo)",
         palette=("#3E1F3A", "#E2A991", "#2A1418")),
    dict(file="preview-1", name="Family First Plumbing and Heating", trade="Plumbing and heating", city="Edmonton, AB",
         sub="Serving Edmonton, AB and area.", phone=("+15877835107", "(587) 783-5107"), official="https://familyfirstplumbingandheating.com",
         tags=["Edmonton and area"], services=["Plumbing", "Heating"], areas=["Edmonton, AB and area"],
         form_title="Request a quote or booking", business="Family First Plumbing and Heating (sample preview)",
         palette=("#12355B", "#E07A1F", "#1B1208")),
    dict(file="preview-2", name="ALMY Plumbing Inc.", trade="Plumbing", city="Calgary, AB",
         sub="Serving Calgary, AB and area. Residential and commercial plumbing.", phone=("+14032573436", "(403) 257-3436"),
         emergency=("+14038883191", "(403) 888-3191", "24/7 emergency line"), official="http://almyplumbing.com",
         tags=["Residential", "Commercial", "24/7 emergency line"],
         services=["Emergency plumbing", "Water heaters (tank and tankless)", "Leak detection", "Drain cleaning", "Taps, faucets, pumps and disposals",
                   "Shower and tub repair or installation", "Gas line installation", "Hydronic (radiant) heating", "New home plumbing",
                   "Commercial plumbing", "Maintenance programs"],
         areas=["Calgary, AB and area"], form_title="Request an estimate", business="ALMY Plumbing Inc. (sample preview)",
         palette=("#0F3D6E", "#F2A33A", "#1B1208")),
    dict(file="preview-3", name="Calgary Pro Plumbing and Renovation Inc.", trade="Plumbing and renovation", city="Calgary, AB",
         sub="Serving Calgary, AB and area. 24-hour emergency service.", phone=("+14034706575", "(403) 470-6575"),
         official="https://calgaryproplumbing.com", tags=["24-hour emergency service", "Calgary and area"],
         services=["24-hour emergency plumbing", "Preventative maintenance and inspections", "Leak repairs", "Water heaters", "Sewer lines", "Renovation"],
         hours=[("Monday to Saturday", "9 AM to 5 PM"), ("Sunday", "9 AM to 2 PM"), ("Emergency service", "24 hours")],
         areas=["Calgary, AB and area"], form_title="Request a job estimate", business="Calgary Pro Plumbing and Renovation Inc. (sample preview)",
         palette=("#1E2A33", "#D64533", "#FFFFFF")),
    dict(file="preview-4", name="Craig's Plumbing & Heating", trade="Plumbing and heating", city="Edmonton, AB",
         sub="Serving Edmonton, AB and area. Residential and commercial.", phone=("+17802203185", "(780) 220-3185"),
         official="https://craigsplumbingheating.com", tags=["Residential", "Commercial", "Mon–Fri 7:00am–5:00pm"],
         services=["Plumbing", "Heating", "Hot water tank and boiler installation or replacement", "Radiant in-floor heating", "Renovations",
                   "Gas installation", "Custom fixtures", "New home and commercial building plumbing"],
         hours=[("Monday to Friday", "7:00 am to 5:00 pm")], areas=["Edmonton, AB and area"],
         form_title="Request a quote or booking", business="Craig's Plumbing & Heating (preview)", palette=("#1F4D3A", "#E3A23B", "#1B1208")),
    dict(file="preview-5", name="Highcliffe Mechanical", trade="Plumbing, heating and gas-fitting", city="Calgary, AB",
         sub="Serving Calgary, AB and area. Residential and commercial.", phone=("+14034544427", "(403) 454-4427"),
         official="https://highcliffemechanical.com", tags=["Residential", "Commercial", "24-hour emergency service"],
         services=["Plumbing", "Heating", "Gas-fitting", "Air conditioning", "Emergency call-out"],
         hours=[("Monday to Friday", "8:00 am to 4:30 pm"), ("Emergency service", "24 hours (after-hour fees apply)")],
         areas=["Calgary, AB and area"], form_title="Request a quote or booking", business="Highcliffe Mechanical (preview)",
         palette=("#134E5E", "#EE7B30", "#1B1208")),
    # Phone left off on purpose: Ledger's decision (2026-12-04) until it's confirmed on Forero's own site.
    dict(file="preview-6", name="Forero Electric", trade="Electrical", city="Calgary SW, AB",
         sub="Serving Calgary SW, AB. Residential and commercial electrical. Evening appointments available for quotes and small service calls.",
         phone=None, official="https://foreroelectric.ca", tags=["Residential", "Commercial", "Evening appointments"],
         services=["Residential electrical", "Commercial electrical", "New construction", "Renovations", "Electrical upgrades",
                   "Energy-efficient lighting (LED, smart switches, smart ceiling fans)", "Data, communication and low-voltage lines",
                   "After-hours electrical emergencies"],
         areas=["Calgary SW, AB"], form_title="Request a quote or booking", business="Forero Electric (sample preview)",
         palette=("#161B33", "#F5C518", "#161B33")),
    dict(file="preview-7", name="Chown Electrical", trade="Electrical", city="Edmonton, AB",
         sub="Residential and commercial electrical services in Edmonton and surrounding communities.", phone=("+17804474525", "(780) 447-4525"),
         official="https://chownelectrical.ca", tags=["Residential", "Commercial", "Edmonton region"],
         services=["Emergency services", "Flickering or dim lights", "Burning smell from outlets or switches", "Electrical panel upgrades",
                   "EV charger install", "Basement and renovation electrical", "Commercial service and maintenance", "Tenant improvement",
                   "Site lighting and exterior power"],
         areas=["Edmonton", "Stony Plain", "Sherwood Park", "St Albert", "Leduc", "Spruce Grove", "Surrounding communities"],
         form_title="Request a quote or booking", business="Chown Electrical (sample preview)", palette=("#1D2330", "#3D8BFD", "#FFFFFF")),
]

# Simple line icons (24px, stroke = currentColor), picked by keywords in the service name.
ICONS = {
    "drop": '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
    "flame": '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 1.7 1.2 2.6 2.5 3-.5-3 0-5.5 0-8z"/>',
    "wrench": '<path d="M14.5 6.5a4 4 0 0 0 5 5L13 18a2.1 2.1 0 0 1-3-3l6.5-6.5a4 4 0 0 0-2-2z"/><path d="M8 16l-3 3"/>',
    "bolt": '<path d="M13 2L5 13h6l-1 9 8-11h-6l1-9z"/>',
    "alert": '<path d="M12 3l9.5 17h-19L12 3z"/><path d="M12 10v4M12 17.5v.5"/>',
    "home": '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    "building": '<path d="M4 21V5l8-2v18M12 8l8 2v11"/><path d="M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2"/>',
    "hammer": '<path d="M14 5l5 5-2 2-5-5z"/><path d="M12 7L4 15l3 3 8-8"/>',
    "gauge": '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-5"/>',
    "snow": '<path d="M12 2v20M4.5 6.5l15 11M19.5 6.5l-15 11"/>',
    "plug": '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
    "bulb": '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    "cable": '<path d="M4 7h10a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h12"/>',
    "check": '<path d="M5 12l4 4 10-10"/>',
    "scissors": '<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5L20 19M8.5 15.5L20 5"/>',
    "palette": '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5-1-2 0-3 .8-.8 2-.5 3-.5a4 4 0 0 0 4-4C21 6.5 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/>',
    "spark": '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
    "phone": '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
    "clock": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    "pin": '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.5"/>',
}
RULES = [("emergenc", "alert"), ("burning", "alert"), ("after-hours", "alert"), ("burst", "drop"), ("leak", "drop"), ("drain", "drop"), ("sewer", "drop"),
         ("water heater", "flame"), ("hot water", "flame"), ("heating", "flame"), ("heat", "flame"), ("gas", "flame"), ("air condition", "snow"),
         ("ev charger", "plug"), ("panel", "gauge"), ("upgrade", "gauge"), ("lighting", "bulb"), ("lights", "bulb"), ("data", "cable"),
         ("commercial", "building"), ("tenant", "building"), ("new home", "home"), ("new construction", "home"), ("residential", "home"),
         ("renovation", "hammer"), ("basement", "hammer"), ("maintenance", "check"), ("inspection", "check"), ("fixture", "wrench"),
         ("tap", "wrench"), ("shower", "wrench"), ("cut", "scissors"), ("colour", "palette"), ("treatment", "spark"), ("event", "spark"),
         ("electrical", "bolt"), ("plumbing", "wrench")]


def icon(name, size=24):
    return f'<svg viewBox="0 0 24 24" width="{size}" height="{size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICONS[name]}</svg>'


def icon_for(service):
    s = service.lower()
    return next((ic for k, ic in RULES if k in s), "check")


CSS = """
:root{--brand:%(brand)s;--accent:%(accent)s;--on-accent:%(onacc)s;--ink:#15191F;--muted:#5A6472;--line:#E3E7ED;--bg:#F6F7F9;--card:#FFFFFF;--err:#B00020;
  --display:"Manrope",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--body:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth}@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
body{margin:0;font:16px/1.6 var(--body);color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased}
a{color:inherit}.wrap{max-width:1140px;margin:0 auto;padding-left:max(20px,env(safe-area-inset-left));padding-right:max(20px,env(safe-area-inset-right))}
h1,h2,h3{font-family:var(--display);letter-spacing:-.02em;margin:0;text-wrap:balance}
#unset{margin:0;background:var(--err);color:#fff;font:600 14px/1.4 var(--body);padding:8px 20px;text-align:center}#unset:empty{display:none}
.notice{background:#FFF8E1;border-bottom:1px solid #EBD9A6;color:#3D3315;font-size:13.5px;line-height:1.5}
.notice .wrap{display:flex;gap:10px;align-items:flex-start;padding-top:10px;padding-bottom:10px}.notice svg{flex:none;margin-top:1px;color:#8A6D00}
.notice strong{color:#241E0A}.notice a{color:#5B4700;font-weight:600}
.topbar{position:sticky;top:0;z-index:20;background:rgba(255,255,255,.94);backdrop-filter:saturate(1.4) blur(10px);-webkit-backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid var(--line)}
.topbar .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:66px}
.brandname{font:800 18px/1.15 var(--display);letter-spacing:-.02em;text-decoration:none;color:var(--brand);max-width:60%%}
.brandname small{display:block;font:600 11.5px var(--body);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-top:2px}
nav.links{display:flex;gap:26px;font-weight:500;font-size:15px}nav.links a{text-decoration:none;color:var(--muted)}nav.links a:hover{color:var(--ink)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;font:700 15.5px/1 var(--body);padding:14px 20px;border-radius:10px;text-decoration:none;border:0;cursor:pointer;white-space:nowrap;transition:transform .15s,box-shadow .15s,background .15s}
.btn:hover{transform:translateY(-1px)}.btn-accent{background:var(--accent);color:var(--on-accent);box-shadow:0 6px 18px -8px var(--accent)}
.btn-ghost{background:rgba(255,255,255,.1);color:#fff;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.45)}.btn-ghost:hover{background:rgba(255,255,255,.18)}
.btn-brand{background:var(--brand);color:#fff}.btn-sm{padding:11px 15px;font-size:14.5px}
.hero{position:relative;color:#fff;background:radial-gradient(1200px 500px at 85%% -10%%,rgba(255,255,255,.12),transparent 60%%),linear-gradient(160deg,var(--brand),color-mix(in srgb,var(--brand) 70%%,#000));overflow:hidden}
.hero::after{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:44px 44px;mask-image:linear-gradient(to bottom,#000,transparent 85%%);-webkit-mask-image:linear-gradient(to bottom,#000,transparent 85%%);pointer-events:none}
.hero .wrap{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:48px;align-items:center;padding-block:72px 80px}
.eyebrow{display:inline-flex;align-items:center;gap:8px;font:600 13px var(--body);letter-spacing:.09em;text-transform:uppercase;color:rgba(255,255,255,.8);margin-bottom:18px}
.eyebrow::before{content:"";width:26px;height:2px;background:var(--accent);border-radius:2px}
.hero h1{font-size:clamp(34px,5.2vw,56px);line-height:1.04;font-weight:800}
.hero p.lead{font-size:clamp(17px,1.6vw,19px);color:rgba(255,255,255,.86);margin:20px 0 30px;max-width:56ch}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:30px;padding:0;list-style:none}
.chips li{display:inline-flex;align-items:center;gap:7px;font-size:14px;font-weight:500;padding:7px 12px;border-radius:999px;background:rgba(255,255,255,.1);box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}
.chips svg{color:var(--accent)}
.contactcard{background:#fff;color:var(--ink);border-radius:18px;padding:26px;box-shadow:0 30px 60px -30px rgba(0,0,0,.55);display:grid;gap:18px}
.contactcard h2{font-size:19px}.row{display:flex;gap:14px;align-items:flex-start}
.ico{flex:none;width:42px;height:42px;border-radius:11px;display:grid;place-items:center;background:color-mix(in srgb,var(--brand) 9%%,#fff);color:var(--brand)}
.row b{display:block;font-size:13px;color:var(--muted);font-weight:600;letter-spacing:.02em}.row span,.row a{font-size:16px;font-weight:600;text-decoration:none}
.row a.big{font:800 22px var(--display);color:var(--brand);letter-spacing:-.01em}
section.block{padding-block:84px}section.alt{background:#fff;border-block:1px solid var(--line)}
.head{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap;margin-bottom:36px}
.kicker{font:700 13px var(--body);letter-spacing:.1em;text-transform:uppercase;color:color-mix(in srgb,var(--accent) 75%%,#000);margin-bottom:10px}
.head h2,.formhead h2{font-size:clamp(28px,3.4vw,40px);line-height:1.1;font-weight:800}.head p{color:var(--muted);max-width:46ch;margin:0}
ul.grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px}
ul.grid li{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px;display:flex;flex-direction:column;gap:14px;font:600 16.5px/1.35 var(--body);transition:border-color .15s,box-shadow .15s,transform .15s}
ul.grid li:hover{border-color:color-mix(in srgb,var(--brand) 35%%,var(--line));box-shadow:0 14px 30px -20px rgba(16,24,40,.35);transform:translateY(-2px)}
ul.grid li .ico{background:color-mix(in srgb,var(--accent) 14%%,#fff);color:color-mix(in srgb,var(--accent) 70%%,#000)}
.split{display:grid;grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);gap:40px;align-items:start}
.info{display:grid;gap:16px}.panel{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:24px}
.panel h3{font-size:17px;margin-bottom:14px;display:flex;align-items:center;gap:10px}.panel h3 svg{color:var(--brand)}
dl.hours{margin:0;display:grid;gap:10px}dl.hours div{display:flex;justify-content:space-between;gap:16px;border-bottom:1px dashed var(--line);padding-bottom:10px}
dl.hours div:last-child{border:0;padding:0}dt{color:var(--muted)}dd{margin:0;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}
ul.areas{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}ul.areas li{background:var(--bg);border:1px solid var(--line);border-radius:999px;padding:6px 12px;font-size:14px;font-weight:500}
.formcard{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:32px;box-shadow:0 24px 50px -36px rgba(16,24,40,.45)}
.formhead{margin-bottom:22px}.formhead p{color:var(--muted);margin:8px 0 0}
form{display:grid;grid-template-columns:1fr 1fr;gap:16px 16px}.full{grid-column:1/-1}.field{display:grid;gap:6px;min-width:0}
label{font-weight:600;font-size:14.5px}.opt{font-weight:400;color:var(--muted)}
input,select,textarea{font:inherit;font-size:16px;width:100%%;padding:12px 14px;border:1.5px solid #CDD3DC;border-radius:10px;background:#fff;color:var(--ink);transition:border-color .15s,box-shadow .15s}
input:focus,select:focus,textarea:focus{outline:none;border-color:var(--brand);box-shadow:0 0 0 4px color-mix(in srgb,var(--brand) 16%%,transparent)}
textarea{resize:vertical;min-height:110px}[aria-invalid=true]{border-color:var(--err)!important}
.err{color:var(--err);font-size:13.5px;min-height:0}.err:empty{display:none}
.consent{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:14.5px;color:var(--muted)}.consent input{width:18px;height:18px;margin-top:3px;flex:none;accent-color:var(--brand)}
form .btn{width:100%%;padding:16px;font-size:16.5px}button[disabled]{opacity:.7;cursor:wait;transform:none}
#status{min-height:1.3em;font-weight:600;color:var(--brand)}#status:empty{display:none}
.hp{position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden}
:focus-visible{outline:3px solid #FFBF47;outline-offset:2px}
footer{background:#0F1318;color:#AEB6C2;font-size:14px;line-height:1.6;padding-block:48px}
footer .wrap{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:40px}
footer h2{font-size:18px;color:#fff;margin-bottom:8px}footer a{color:#fff}footer p{margin:0 0 8px}
.mbar{display:none}
@media (max-width:900px){nav.links{display:none}.hero .wrap,.split,footer .wrap{grid-template-columns:1fr}.hero .wrap{padding-block:52px 56px;gap:34px}
  section.block{padding-block:60px}}
@media (max-width:620px){form{grid-template-columns:1fr}.brandname{font-size:16.5px;max-width:70%%}.brandname small{display:none}footer{padding-bottom:110px}.topbar .btn-label{display:none}.formcard{padding:22px}
  .mbar{display:grid;grid-template-columns:1fr 1fr;gap:10px;position:fixed;left:0;right:0;bottom:0;z-index:30;padding:10px max(14px,env(safe-area-inset-left)) calc(10px + env(safe-area-inset-bottom));background:rgba(255,255,255,.96);border-top:1px solid var(--line);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
  .mbar.one{grid-template-columns:1fr}.mbar .btn{padding:14px}}
"""

FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Manrope:wght@700;800&display=swap">'


def page(s):
    demo = s.get("demo", False)
    brand, accent, onacc = s["palette"]
    name, ph = s["name"], s.get("phone")
    host = (s.get("official") or "").split("//")[-1].rstrip("/")
    call_btn = (lambda cls, label: f'<a class="btn {cls}" href="tel:{ph[0]}">{icon("phone", 18)}<span class="btn-label">{label}</span></a>') if ph else None
    notice = (f'<div class="notice" role="note"><div class="wrap">{icon("info", 18)}<div><strong>Demo site.</strong> {E(name)} is a fictional business; the phone number is a placeholder.</div></div></div>'
              if demo else
              f'<div class="notice" role="note" id="banner"><div class="wrap">{icon("info", 18)}<div><strong>Sample preview, not the official site.</strong> '
              f'This page was made by <span class="provider">the website provider</span> as an unrequested example, using information published by {E(name.rstrip("."))}. '
              f'{E(name)} has not hired us, endorsed this page or approved it. Official site: <a href="{E(s["official"])}">{E(host)}</a>. '
              f'To ask for this page to be taken down, email <span class="contact">the provider (contact not set)</span>.</div></div></div>')
    chips = "".join(f'<li>{icon("check", 15)}{E(t)}</li>' for t in s.get("tags", []))
    cta = (call_btn("btn-accent", f"Call {ph[1]}") if ph else "") + f'<a class="btn {"btn-ghost" if ph else "btn-accent"}" href="#quote">{E(s["form_title"])}</a>'
    rows = []
    if ph:
        rows.append(f'<div class="row"><div class="ico">{icon("phone", 20)}</div><div><b>Call</b><a class="big" href="tel:{ph[0]}">{ph[1]}</a></div></div>')
    else:
        rows.append(f'<div class="row"><div class="ico">{icon("phone", 20)}</div><div><b>Phone</b><span>To confirm</span></div></div>')
    if s.get("emergency"):
        e = s["emergency"]; rows.append(f'<div class="row"><div class="ico">{icon("alert", 20)}</div><div><b>{E(e[2])}</b><a href="tel:{e[0]}">{e[1]}</a></div></div>')
    if s.get("hours"):
        rows.append(f'<div class="row"><div class="ico">{icon("clock", 20)}</div><div><b>Hours</b><span>{E(s["hours"][0][0])}, {E(s["hours"][0][1])}</span></div></div>')
    rows.append(f'<div class="row"><div class="ico">{icon("pin", 20)}</div><div><b>Service area</b><span>{E(", ".join(s["areas"]) if len(s["areas"]) < 3 else s["areas"][0] + " and " + str(len(s["areas"]) - 1) + " more")}</span></div></div>')
    services = "".join(f'<li><span class="ico">{icon(icon_for(x), 22)}</span>{E(x)}</li>' for x in s["services"])
    hours = ("<div class='panel'><h3>" + icon("clock", 20) + "Hours</h3><dl class='hours'>" + "".join(f"<div><dt>{E(d)}</dt><dd>{E(h)}</dd></div>" for d, h in s["hours"]) + "</dl></div>") if s.get("hours") else ""
    areas = "<div class='panel'><h3>" + icon("pin", 20) + "Service area</h3><ul class='areas'>" + "".join(f"<li>{E(a)}</li>" for a in s["areas"]) + "</ul></div>"
    contact_panel = ("<div class='panel'><h3>" + icon("phone", 20) + "Prefer to talk?</h3>" +
                     (f'<p style="margin:0 0 14px;color:var(--muted)">Call {E(name)} directly.</p>{call_btn("btn-brand", "Call " + ph[1])}' if ph else
                      '<p style="margin:0;color:var(--muted)">Phone: to confirm. Use the form for now.</p>') + "</div>")
    mbar = f'<div class="mbar{"" if ph else " one"}">{call_btn("btn-brand", "Call") if ph else ""}<a class="btn btn-accent" href="#quote">Request a quote</a></div>'
    if demo:
        footer = (f'<footer><div class="wrap"><div><h2>{E(name)}</h2><p>{E(s["trade"])} · {E(s["city"])}</p></div>'
                  f'<div><p>Demo only: a fictional business and a placeholder phone number, built to show what a site can look like.</p>'
                  f'<p><a id="privacyFooter" href="privacy.html">Privacy notice</a> <span id="privacyNote"></span></p></div></div></footer>')
    else:
        footer = (f'<footer><div class="wrap"><div><h2>{E(name)}</h2><p>{E(s["trade"])} · {E(s["city"])}</p><p>Official site: <a href="{E(s["official"])}">{E(host)}</a></p></div>'
                  f'<div><p>Sample preview by <span class="provider">the website provider</span>, <span class="contact">contact not set</span>. Not affiliated with {E(name.rstrip("."))}.</p>'
                  f'<p>Remove this page: <span class="contact">contact not set</span>. Removal requests are handled within 2 business days.</p>'
                  f'<p><a id="privacyFooter" href="privacy.html">Privacy notice</a></p></div></div></footer>')
    title = f'{name} (demo) · {s["city"]}' if demo else f'Sample preview: {name} · {s["city"]}'
    settings = ('const PROVIDER = "";                                           // the owner\'s business or trading name (same as privacy.html)\n'
                'const CONTACT = "";                                            // email for takedown and privacy requests (same as privacy.html)\n') if not demo else ""
    thanks = ("Thanks, your request was sent. We'll contact you about it." if demo else
              "Thanks, your request was sent. This is a sample page, so the website provider (not the business) will reply.")
    fail = "Couldn't send. Please call us instead." if demo else ("Couldn't send. Please call the number above instead." if ph else "Couldn't send. Please try again later.")
    return f"""<!DOCTYPE html>
<!--
 {"DEMO SITE (fictional business)" if demo else "PLAN A SAMPLE PREVIEW"}: {name} ({s["city"]}).
 Rebuilt on the professional template (tools/sites/build_sites.py). Facts unchanged from the crew's page{"" if demo else ", which used only what " + s["official"] + " publishes"}.
 {"" if demo else "Banner, footer, noindex and takedown wording: Loom's plan-a-preview-wording-check.md. No logos, photos, reviews or claims."}
 BEFORE SHARING: set {"FORM_ENDPOINT" if demo else "PROVIDER, CONTACT and FORM_ENDPOINT"} in SETTINGS at the bottom. A red line at the top says "Not ready to share" until you do.
-->
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="{brand}">
<title>{E(title)}</title>{FONTS}
<style>{CSS % dict(brand=brand, accent=accent, onacc=onacc)}</style></head><body>
<p id="unset" role="alert"></p>
{notice}
<header class="topbar"><div class="wrap"><a class="brandname" href="#top">{E(name)}<small>{E(s["trade"])} · {E(s["city"])}</small></a>
<nav class="links" aria-label="Sections"><a href="#services">Services</a><a href="#area">{"Hours &amp; area" if s.get("hours") else "Service area"}</a><a href="#quote">Contact</a></nav>
{call_btn("btn-accent btn-sm", ph[1]) if ph else '<a class="btn btn-accent btn-sm" href="#quote">Request a quote</a>'}</div></header>
<main id="top">
<section class="hero"><div class="wrap"><div>
<div class="eyebrow">{E(s["trade"])} · {E(s["city"])}</div>
<h1>{E(name)}</h1>
<p class="lead">{E(s["sub"])}</p>
<div class="cta">{cta}</div>
<ul class="chips">{chips}</ul></div>
<aside class="contactcard" aria-label="Contact details"><h2>Get in touch</h2>{"".join(rows)}<a class="btn btn-brand" href="#quote">{E(s["form_title"])}</a></aside>
</div></section>
<section class="block" id="services"><div class="wrap"><div class="head"><div><div class="kicker">Services</div><h2>What {E(name)} does</h2></div>
<p>{"Listed as published on the business's own website." if not demo else "Sample services for a fictional business."}</p></div>
<ul class="grid" id="services-list">{services}</ul><ul id="services" hidden>{"".join(f"<li>{E(x)}</li>" for x in s["services"])}</ul></div></section>
<section class="block alt" id="area"><div class="wrap split"><div class="info" id="quote-info">{hours}{areas}{contact_panel}</div>
<div class="formcard" id="quote"><div class="formhead"><div class="kicker">Contact</div><h2>{E(s["form_title"])}</h2><p>Tell us what you need and how to reach you.</p></div>
<form id="leadForm" novalidate>
<div class="field"><label for="f-name">Name</label><input id="f-name" name="name" autocomplete="name" aria-describedby="name-err" required><div id="name-err" class="err"></div></div>
<div class="field"><label for="f-phone">Phone <span class="opt">(with area code)</span></label><input id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" pattern="[0-9()+.\\- ]{{10,20}}" aria-describedby="phone-err" required><div id="phone-err" class="err"></div></div>
<div class="field"><label for="f-email">Email <span class="opt">(optional)</span></label><input id="f-email" name="email" type="email" autocomplete="email" aria-describedby="email-err"><div id="email-err" class="err"></div></div>
<div class="field"><label for="f-service">Service</label><select id="f-service" name="service" aria-describedby="service-err" required><option value="">Choose one</option></select><div id="service-err" class="err"></div></div>
<div class="field full"><label for="f-message">What do you need? <span class="opt">(optional)</span></label><textarea id="f-message" name="message" rows="4"></textarea></div>
<div class="hp" aria-hidden="true"><label for="f-website">Leave this empty</label><input id="f-website" name="website" tabindex="-1" autocomplete="off"></div>
<div class="field full"><label class="consent" for="f-consent"><input id="f-consent" type="checkbox" name="consent" aria-describedby="consent-err" required><span>I agree to be contacted about my request. See the <a id="privacyLink" href="privacy.html">privacy notice</a>.</span></label><div id="consent-err" class="err"></div></div>
<div class="full"><button class="btn btn-accent" type="submit">Send request</button></div>
<div id="status" class="full" role="status" aria-live="polite"></div>
</form></div></div></section>
</main>
{footer}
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
  const f = document.getElementById("leadForm"), s = document.getElementById("status");
  const btn = f.querySelector("button[type=submit]"), el = n => f.elements[n];
  const MSG = {{ name: "Please enter your name.", phone: "Please enter a phone number with area code (10 digits).",
    email: "Please check the email address, or leave it empty.", service: "Please choose a service.", consent: "Please tick the box so we can contact you." }};
  const SERVER_FIELD = {{ name_required: "name", phone_invalid: "phone", email_invalid: "email", consent_required: "consent" }};
  let sending = false;
  const sel = el("service");
  Array.prototype.map.call(document.querySelectorAll("#services li"), li => li.textContent.trim()).filter(Boolean)
    .concat(["Other"]).forEach(t => {{ const o = document.createElement("option"); o.textContent = t; sel.appendChild(o); }});
  document.getElementById("privacyLink").href = PRIVACY_URL; document.getElementById("privacyFooter").href = PRIVACY_URL;
  function setErr(n, msg) {{ const e = document.getElementById(n + "-err"); if (msg) {{ el(n).setAttribute("aria-invalid", "true"); e.textContent = msg; }} else {{ el(n).removeAttribute("aria-invalid"); e.textContent = ""; }} }}
  function validate() {{
    const digits = el("phone").value.replace(/\\D/g, ""), email = el("email").value.trim();
    const bad = {{ name: !el("name").value.trim(), phone: digits.length < 10 || digits.length > 15,
      email: email !== "" && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email), service: !el("service").value, consent: !el("consent").checked }};
    const wrong = []; Object.keys(bad).forEach(n => {{ setErr(n, bad[n] ? MSG[n] : ""); if (bad[n]) wrong.push(n); }}); return wrong;
  }}
  function showWrong(wrong) {{ s.textContent = wrong.length === 1 ? MSG[wrong[0]] : "Please fix the " + wrong.length + " highlighted fields."; el(wrong[0]).focus(); }}
  function payload() {{ return {{ business: BUSINESS, name: el("name").value.trim(), phone: el("phone").value.trim(), email: el("email").value.trim(),
    service: el("service").value, message: el("message").value.trim(), consent: true, page: location.href, website: el("website").value }}; }}
  function setSending(on) {{ sending = on; btn.disabled = on; btn.textContent = on ? "Sending..." : "Send request"; }}
  f.addEventListener("submit", async function (e) {{
    e.preventDefault(); if (sending) return;
    const wrong = validate(); if (wrong.length) {{ showWrong(wrong); return; }}
    setSending(true); s.textContent = "Sending...";
    try {{
      const r = await fetch(FORM_ENDPOINT, {{ method: "POST", headers: {{ "Content-Type": "text/plain;charset=utf-8" }}, body: JSON.stringify(payload()) }});
      const d = await r.json();
      if (d && d.ok === true) {{ s.textContent = THANKS; f.reset(); }}
      else if (d && SERVER_FIELD[d.error]) {{ const n = SERVER_FIELD[d.error]; setErr(n, MSG[n]); showWrong([n]); }}
      else {{ s.textContent = FAIL; }}
    }} catch (err) {{ s.textContent = FAIL; }} finally {{ setSending(false); }}
  }});
}})();
</script></body></html>
"""


if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "dist/sites"); out.mkdir(parents=True, exist_ok=True)
    for s in SITES:
        name = ("plan-a-" + s["file"]) + ".html"
        (out / name).write_text(page(s), "utf-8")
        print("wrote", out / name)
