"""Web pages and owner API for manual e-Transfer sales (the logic lives in orders.py).

Public, no sign-in:
  GET  /buy             products and an order form
  POST /buy             place an order; redirects to the buyer's private status page
  GET  /order/{token}   amount, e-Transfer address and order code; the download button once paid
  POST /dl/{token}      the download itself (POST, so email link scanners can't use up downloads)

Owner only (X-Token header), used by the /sales page:
  GET  /api/sales                      settings, products and orders
  PUT  /api/sales/products/{sku}       add or change a product
  PUT  /api/sales/products/{sku}/file  upload the product file (raw body, ?name=file.zip)
  POST /api/sales/orders/{code}/paid | cancel | link | extend
"""

import html
import os
import threading
import time
from datetime import datetime, timezone
from urllib.parse import parse_qs, quote

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from pydantic import BaseModel, Field

from . import config, db, orders

router = APIRouter()

PRIVATE = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",      # status links must not leak to other sites
    "X-Robots-Tag": "noindex, nofollow",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; "
                               "base-uri 'none'; frame-ancestors 'none'",
}


def owner_dep(x_token: str = Header(default="")) -> dict:
    from .app import owner_only, workspace  # imported here because app.py includes this router

    return owner_only(workspace(x_token))


OWNER = Depends(owner_dep)


def public_base(request: Request) -> str:
    if os.environ.get("CARCASS_PUBLIC_URL") or os.environ.get("RENDER_EXTERNAL_URL"):
        return config.PUBLIC_URL
    return str(request.base_url).rstrip("/")


def money(cents: int, currency: str = "CAD") -> str:
    return f"${cents / 100:,.2f} {currency}"


def _ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# Orders cost nothing to place, so the limits are only there to stop someone filling the list.
_order_times: dict[str, list[float]] = {}
_order_day = {"day": "", "count": 0}
_order_lock = threading.Lock()


def _reserve_order(request: Request) -> None:
    ip, stamp = _ip(request), time.time()
    day = datetime.now(timezone.utc).date().isoformat()
    with _order_lock:
        if _order_day["day"] != day:
            _order_day.update(day=day, count=0)
        if _order_day["count"] >= config.ORDERS_PER_DAY:
            raise orders.OrderError("The shop has taken all the orders it can for today. Try again tomorrow.")
        recent = [t for t in _order_times.get(ip, []) if stamp - t < 3600]
        if len(recent) >= config.ORDERS_PER_IP_HOUR:
            raise orders.OrderError("Too many orders from here in the last hour. Try again later.")
        _order_times[ip] = recent + [stamp]
        _order_day["count"] += 1


# ---- page shell -------------------------------------------------------------------

CSS = """
:root{--bg:#0d0f12;--card:#161a20;--line:#262c35;--text:#e8ebef;--muted:#9aa4b2;--accent:#f0b429;--ok:#3fb950;--bad:#f85149}
@media (prefers-color-scheme: light){:root{--bg:#f6f7f9;--card:#fff;--line:#dde1e6;--text:#14181d;--muted:#5b6573;--accent:#b7791f;--ok:#1a7f37;--bad:#cf222e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 16px 48px}h1{font-size:1.5rem;margin:0 0 4px}h2{font-size:1.1rem;margin:0 0 8px}
.muted{color:var(--muted)}.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin:16px 0}
label{display:block;margin:12px 0 4px;font-weight:600}input,select{width:100%;padding:10px 12px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--text);font:inherit}
button{margin-top:16px;padding:12px 18px;border:0;border-radius:8px;background:var(--accent);color:#14181d;font:inherit;font-weight:700;cursor:pointer;width:100%}
.price{font-weight:700}.code{font:700 1.4rem ui-monospace,monospace;letter-spacing:.08em;color:var(--accent)}
.row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--line)}.row:last-child{border:0}
.ok{color:var(--ok)}.bad{color:var(--bad)}.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
ol{padding-left:20px}li{margin:6px 0}
"""


def page(title: str, body: str, status: int = 200, refresh: int = 0) -> HTMLResponse:
    meta = f'<meta http-equiv="refresh" content="{refresh}">' if refresh else ""
    shop = html.escape(config.SHOP_NAME)
    doc = (f'<!doctype html><html lang="en"><head><meta charset="utf-8">'
           f'<meta name="viewport" content="width=device-width,initial-scale=1">{meta}'
           f'<meta name="robots" content="noindex"><title>{html.escape(title)} · {shop}</title>'
           f'<style>{CSS}</style></head><body><main>{body}</main></body></html>')
    return HTMLResponse(doc, status_code=status, headers=PRIVATE)


def notice(title: str, message: str, status: int) -> HTMLResponse:
    return page(title, f'<h1>{html.escape(title)}</h1><div class="card"><p>{html.escape(message)}</p></div>', status)


def shop_ws() -> dict:
    """The public shop sells the owner's products."""
    return db.owner_workspace()


# ---- public pages ---------------------------------------------------------------

def buy_page(error: str = "", sku: str = "", name: str = "", email: str = "", status: int = 200) -> HTMLResponse:
    e = html.escape
    if not config.ETRANSFER_EMAIL:
        return notice("Shop closed", "This shop isn't taking orders yet.", 503)
    items = orders.products(shop_ws()["id"], active_only=True)
    items = [p for p in items if p.get("file_name")]   # nothing is sold before its file is uploaded
    if not items:
        return notice("Shop", "Nothing is for sale right now. Check back soon.", 200)
    cards = "".join(
        f'<div class="row"><div><strong>{e(p["name"])}</strong><div class="muted">{e(p["description"])}</div></div>'
        f'<div class="price">{e(money(p["price_cents"], p["currency"]))}</div></div>' for p in items)
    options = "".join(f'<option value="{e(p["sku"])}"{" selected" if p["sku"] == sku else ""}>'
                      f'{e(p["name"])} ({e(money(p["price_cents"], p["currency"]))})</option>' for p in items)
    err = f'<p class="bad" role="alert">{e(error)}</p>' if error else ""
    body = f"""
<h1>{e(config.SHOP_NAME)}</h1>
<p class="muted">Pay by Interac e-Transfer. Your download unlocks as soon as the payment is confirmed.</p>
<div class="card">{cards}</div>
<form class="card" method="post" action="/buy">
  <h2>Order</h2>{err}
  <label for="sku">Product</label><select id="sku" name="sku">{options}</select>
  <label for="name">Your name (as it appears on your e-Transfer)</label>
  <input id="name" name="name" required minlength="2" maxlength="80" autocomplete="name" value="{e(name)}">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" required maxlength="200" autocomplete="email" value="{e(email)}">
  <div class="hp" aria-hidden="true"><label for="website">Leave this empty</label>
  <input id="website" name="website" tabindex="-1" autocomplete="off"></div>
  <button type="submit">Place order</button>
  <p class="muted">Next you'll see the amount, where to send it and a code for the message.</p>
</form>"""
    return page("Buy", body, status)


@router.get("/buy", response_class=HTMLResponse)
def buy_form(sku: str = ""):
    return buy_page(sku=sku[:41])


@router.post("/buy")
async def buy_submit(request: Request):
    raw = await request.body()
    if len(raw) > 8192:
        return notice("Order", "That form was too large.", 413)
    form = {k: v[0] for k, v in parse_qs(raw.decode("utf-8", "replace"), max_num_fields=10).items()}
    sku, name, email = form.get("sku", "")[:41], form.get("name", ""), form.get("email", "")
    if form.get("website"):   # filled in by bots only
        return notice("Order", "Thanks. Your order was received.", 200)
    if not config.ETRANSFER_EMAIL:
        return notice("Shop closed", "This shop isn't taking orders yet.", 503)
    ws = shop_ws()
    p = orders.product(ws["id"], sku)
    if not p or not p["active"] or not p.get("file_name"):
        return buy_page("Pick a product from the list.", sku, name, email, 400)
    try:
        _reserve_order(request)
        o, token = orders.create_order(ws["id"], sku, name, email)
    except orders.OrderError as err:
        return buy_page(str(err), sku, name, email, 400)
    db.post(ws["id"], "system",
            f"New e-Transfer order {o['code']}: {o['product_name']}, {money(o['amount_cents'], o['currency'])}, "
            f"from {o['buyer_name']}. When an e-Transfer with {o['code']} in the message arrives, "
            "mark it paid on the Sales page (/sales) and their download unlocks.", "sales")
    return RedirectResponse(f"/order/{quote(token)}", status_code=303, headers=PRIVATE)


@router.get("/order/{token}", response_class=HTMLResponse)
def order_status(token: str):
    o = orders.order_for_token(token)
    if not o:
        return notice("Order not found", "This link isn't valid. If you lost your link, contact the seller.", 404)
    e = html.escape
    head = (f'<h1>Order {e(o["code"])}</h1><p class="muted">{e(o["product_name"])} · '
            f'{e(money(o["amount_cents"], o["currency"]))}</p>')
    if o["status"] == "cancelled":
        return page("Order", head + '<div class="card"><p class="bad">This order was cancelled.</p></div>')
    if o["status"] != "paid":
        body = head + f"""
<div class="card">
  <h2>Pay by Interac e-Transfer</h2>
  <ol>
    <li>Send <strong>{e(money(o["amount_cents"], o["currency"]))}</strong> to <strong>{e(config.ETRANSFER_EMAIL)}</strong>.</li>
    <li>In the e-Transfer message, put this code:<div class="code">{e(o["code"])}</div></li>
    <li>Send it from the name you gave: <strong>{e(o["buyer_name"])}</strong>.</li>
  </ol>
</div>
<div class="card"><p><strong>Bookmark this page.</strong> It's your private link, and your download
appears here once the payment is confirmed. This page checks again every minute.</p>
<p class="muted">Status: waiting for your e-Transfer.</p></div>"""
        return page("Order", body, refresh=60)
    allowed, why = orders.download_state(o)
    left = max(0, config.DOWNLOAD_LIMIT - o["downloads"])
    until = (o["expires_at"] or "")[:10]
    if allowed:
        action = (f'<form method="post" action="/dl/{e(quote(token))}"><button type="submit">Download</button></form>'
                  f'<p class="muted">{left} of {config.DOWNLOAD_LIMIT} downloads left, until {e(until)}.</p>')
    else:
        action = f'<p class="bad">{e(why)}</p>'
    body = head + f'<div class="card"><p class="ok"><strong>Payment confirmed. Thank you!</strong></p>{action}</div>'
    return page("Order", body)


@router.get("/dl/{token}")
def download_get(token: str):
    return RedirectResponse(f"/order/{quote(token)}", status_code=303, headers=PRIVATE)


@router.post("/dl/{token}")
def download(token: str):
    try:
        o, path = orders.claim_download(token)
    except orders.OrderError as err:
        if "file isn't available" in str(err):
            o = orders.order_for_token(token)
            if o:
                db.post(o["workspace_id"], "system", f"Order {o['code']} tried to download, but the product file "
                        "is missing. Upload it again on the Sales page.", "sales")
        return notice("Download", str(err), 403)
    headers = dict(PRIVATE)
    headers.pop("Content-Security-Policy", None)
    return FileResponse(path, filename=path.name, media_type="application/octet-stream", headers=headers)


# ---- owner API --------------------------------------------------------------------

@router.get("/api/sales")
def sales_state(request: Request, ws: dict = OWNER):
    return {
        "settings": {
            "etransfer_email": config.ETRANSFER_EMAIL, "shop_name": config.SHOP_NAME,
            "download_limit": config.DOWNLOAD_LIMIT, "download_days": config.DOWNLOAD_DAYS,
            "max_product_mb": config.MAX_PRODUCT_MB, "buy_url": public_base(request) + "/buy",
        },
        "products": orders.products(ws["id"]),
        "orders": orders.list_orders(ws["id"]),
    }


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    price: float = Field(ge=0.5, le=10_000)
    description: str = Field(default="", max_length=600)
    currency: str = Field(default="CAD", pattern="^(CAD|USD)$")
    active: bool = True


@router.put("/api/sales/products/{sku}")
def put_product(sku: str, body: ProductIn, ws: dict = OWNER):
    try:
        return orders.upsert_product(ws["id"], sku, body.name, round(body.price * 100), body.description,
                                     body.currency, body.active)
    except orders.OrderError as err:
        raise HTTPException(400, str(err))


@router.put("/api/sales/products/{sku}/file")
async def put_product_file(sku: str, name: str, request: Request, ws: dict = OWNER):
    limit = config.MAX_PRODUCT_MB * 1024 * 1024
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise HTTPException(413, f"Files can be at most {config.MAX_PRODUCT_MB} MB.")
    try:
        size = await orders.save_file(ws["id"], sku, name, request.stream(), limit)
    except orders.OrderError as err:
        raise HTTPException(400, str(err))
    return {"ok": True, "bytes": size, "product": orders.product(ws["id"], sku)}


class OrderNote(BaseModel):
    note: str = Field(default="", max_length=300)


@router.post("/api/sales/orders/{code}/{action}")
def order_action(code: str, action: str, request: Request, body: OrderNote | None = None, ws: dict = OWNER):
    note = body.note if body else ""
    try:
        if action == "paid":
            o = orders.mark_paid(ws["id"], code, note)
            db.post(ws["id"], "owner", f"Order {code} marked paid; the buyer's download is unlocked.", "sales")
            return o
        if action == "cancel":
            return orders.cancel(ws["id"], code, note)
        if action == "extend":
            return orders.extend(ws["id"], code)
        if action == "link":
            token = orders.reissue_link(ws["id"], code)
            return {"url": f"{public_base(request)}/order/{quote(token)}"}
    except orders.OrderError as err:
        raise HTTPException(400, str(err))
    raise HTTPException(404, "No such action.")
