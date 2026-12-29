"""Crash Test for customers: the practice app at /practice.

It's the owner's private page (`practice/`, which runs on claude.ai) with the private parts taken out. Customers get Test and
Practice, on pretend money: no orders, no AI, no votes on what to buy next, nothing that touches the owner's accounts.
`build` cuts whatever stands between the `own:start` and `own:end` notes in practice/index.html, adds only the scripts listed
here, and refuses the page if anything private is left in it.

Closed until CARCASS_COINGECKO_KEY is set, because customers need licensed prices (coin_prices.py). Then it lets in the owner,
and subscribers whose Crash Test plan is paid up (checkoutpage.py). That plan never opens the agents.
"""

import logging
import re
from pathlib import Path

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse

from . import coin_prices, config, db, station

log = logging.getLogger("carcass.practice")
router = APIRouter()

APP = Path(__file__).resolve().parent.parent / "practice"
PAGE = APP / "index.html"
SCRIPTS = {   # in the order the page loads them; nothing else in practice/ is ever sent to a customer
    "runtime.js": Path(__file__).parent / "static" / "practice-runtime.js",
    "engine.js": APP / "engine.js",
    "prices.js": APP / "prices.js",
    "app.js": APP / "app.js",
}
NEEDED = ('id="t-test"', 'id="t-practice"', 'id="view-test"', 'id="view-practice"', "</body>")
PRIVATE = re.compile(r'own:(?:start|end)|vembit|claude|real.money|id="(?:t|view)-(?!test"|practice")', re.I)
NO_STORE = {"Cache-Control": "no-store"}
HEADERS = NO_STORE | {
    "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data:; "
                               "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; "
                               "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}
SHUT = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Crash Test</title>'
        '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{{margin:0;min-height:100vh;display:grid;'
        'place-items:center;padding:16px;background:#07070d;color:#eef0ff;font:17px/1.5 system-ui,sans-serif;text-align:center}}'
        '</style></head><body><p>{}</p></body></html>')
NOT_OPEN = "Crash Test isn't open yet."


def build(page: str) -> str:
    """The customers' page, made from the private one. ValueError if a private part would get through."""
    if re.sub(r"(?s).*?<!-- own:start -->.*?<!-- own:end -->", "", page).count("<!-- own:") or \
            page.count("<!-- own:start -->") != page.count("<!-- own:end -->"):
        raise ValueError("an own:start or own:end note is missing its partner")
    page = re.sub(r"(?s)<!-- own:start -->.*?<!-- own:end -->", "", page)
    page = re.sub(r"(?s)<!-- customers: (.*?) -->", lambda m: m[1], page)     # wording only customers see
    page = re.sub(r"(?s)<!--.*?-->|/\*.*?\*/", "", page)                      # the other notes, in the page and its styles
    page = re.sub(r"(?is)<script\b.*?</script>\s*", "", page)
    page = re.sub(r'<meta name="claude:[^>]*>\s*', "", page)                  # only claude.ai reads this one
    left = PRIVATE.search(page)
    if left:
        raise ValueError(f"a private part is still in the page: {left[0]!r}")
    gone = [x for x in NEEDED if x not in page]
    if gone:
        raise ValueError(f"the page has lost {gone}")
    return page.replace("</body>", "".join(f'<script src="/practice/{f}"></script>\n' for f in SCRIPTS) + "</body>")


@router.get("/practice", response_class=HTMLResponse)
def practice_page():
    if not config.COINGECKO_KEY:
        return HTMLResponse(SHUT.format(NOT_OPEN), 404, headers=HEADERS)
    try:
        return HTMLResponse(build(PAGE.read_text("utf-8")), headers=HEADERS)
    except (OSError, ValueError) as e:
        log.error("The customers' page stays shut: %s", e)
        return HTMLResponse(SHUT.format("Crash Test is closed for a moment. Please try again later."), 503, headers=HEADERS)


@router.get("/practice/{name}")
def practice_script(name: str):
    if not config.COINGECKO_KEY or name not in SCRIPTS:
        raise HTTPException(404, "Not found.")
    return FileResponse(SCRIPTS[name], media_type="text/javascript",
                        headers={"Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"})


# ---- who gets in -----------------------------------------------------------------------------------

def customer(x_token: str = Header(default="")) -> dict:
    """The owner, or a subscriber whose Crash Test plan is paid up right now."""
    if not config.COINGECKO_KEY:
        raise HTTPException(404, NOT_OPEN)
    from .app import signed_in  # imported here because app.py includes this router

    ws = signed_in(x_token)
    if ws["is_owner"]:
        return ws
    subs = db.rows("SELECT access, reason FROM cp_subscriptions WHERE workspace_id = ? AND tier = ? ORDER BY first_seen_at",
                   (ws["id"], config.PRACTICE))
    if any(s["access"] for s in subs):
        return ws
    if subs:
        raise HTTPException(402, f"{subs[-1]['reason']} Once the plan is active again, access comes back by itself within "
                                 f"{int(config.CHECKOUTPAGE_SYNC_MINUTES)} minutes.")
    raise HTTPException(403, "Your plan doesn't include Crash Test.")


CUSTOMER = Depends(customer)


@router.get("/api/practice/me")
def me(ws: dict = CUSTOMER):
    return JSONResponse({"name": ws["name"], "owner": bool(ws["is_owner"])}, headers=NO_STORE)


# ---- prices, answered in the shape the page asks for on claude.ai ------------------------------------

def _coin(symbol: str) -> str:
    return symbol.upper().removesuffix("USD")


def _prices(ws: dict, read, *args):
    try:
        return read(*args)
    except coin_prices.PriceError as e:
        raise HTTPException(503, str(e) if ws["is_owner"] else "Prices aren't coming through right now. Try again in a minute.")


@router.get("/api/practice/candles")
def candles(symbol: str, interval: str = "1d", limit: int = 100, end: int | None = None, ws: dict = CUSTOMER):
    """The last `limit` finished days before `end`, oldest first."""
    coin = _coin(symbol)
    if coin not in coin_prices.COINS or interval != "1d":
        raise HTTPException(400, "Crash Test has daily prices for its twelve coins only.")
    bars = _prices(ws, coin_prices.days, coin)
    if end is not None:
        bars = [b for b in bars if b[0] < end]
    return JSONResponse({"candles": [dict(zip("tohlc", b)) for b in bars[-max(1, min(limit, 5000)):]]}, headers=NO_STORE)


@router.get("/api/practice/ticker")
def ticker(symbols: str, ws: dict = CUSTOMER):
    now = _prices(ws, coin_prices.live)
    wanted = [c for c in map(_coin, symbols.split(",")) if c in now]
    return JSONResponse({"tickers": [{"symbol": f"{c}USD", "price": now[c][0], "at": now[c][1]} for c in wanted]}, headers=NO_STORE)


# ---- a customer's own work: their settings, the sealed years they've opened, their practice runs ------

@router.get("/api/practice/saved")
def saved(ws: dict = CUSTOMER):
    return JSONResponse(station.get_doc("crash", "state", ws), headers=NO_STORE)


@router.put("/api/practice/saved")
async def save(request: Request, ws: dict = CUSTOMER):
    return await station.set_doc("crash", "state", request, ws)
