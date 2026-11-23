import hashlib
import hmac
import importlib
from types import SimpleNamespace as NS
from urllib.parse import urlencode

import pytest
from fastapi.testclient import TestClient

FORM = {"content-type": "application/x-www-form-urlencoded"}


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.delenv("CARCASS_OWNER_TOKEN", raising=False)
    monkeypatch.delenv("CARCASS_CHECKOUTPAGE_KEY", raising=False)   # no live sync loop during tests
    monkeypatch.setenv("CARCASS_ALLOW_ANONYMOUS_OWNER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    monkeypatch.setenv("CARCASS_ETRANSFER_EMAIL", "pay@example.com")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    from carcass import app as app_mod, checkoutpage, config, db, orders, runtime, sales_web, scheduler, station

    for m in (config, db, runtime, scheduler, station, orders, sales_web, checkoutpage, app_mod):
        importlib.reload(m)
    with TestClient(app_mod.app) as client:
        yield NS(client=client, db=db, config=config, orders=orders, cp=checkoutpage, station=station)


def make_product(c, sku="starter-kit", price=19.0, data=b"PK\x03\x04 kit bytes"):
    r = c.put(f"/api/sales/products/{sku}", json={"name": "Starter Kit", "price": price, "description": "Agents"})
    assert r.status_code == 200, r.text
    r = c.put(f"/api/sales/products/{sku}/file?name=kit.zip", content=data)
    assert r.status_code == 200 and r.json()["bytes"] == len(data), r.text


def place(c, **fields):
    form = {"sku": "starter-kit", "name": "Jane Buyer", "email": "jane@example.com"} | fields
    return c.post("/buy", content=urlencode(form), headers=FORM, follow_redirects=False)


# ---- e-Transfer orders and the download gate -------------------------------------------

def test_full_etransfer_order_unlocks_after_payment(env):
    c = env.client
    make_product(c)
    shop = c.get("/buy")
    assert shop.status_code == 200 and "Starter Kit" in shop.text and "$19.00 CAD" in shop.text
    r = place(c)
    assert r.status_code == 303 and r.headers["location"].startswith("/order/")
    assert r.headers["referrer-policy"] == "no-referrer"
    status_url = r.headers["location"]
    token = status_url.rsplit("/", 1)[1]
    page = c.get(status_url)
    code = env.orders.list_orders(env.db.owner_workspace()["id"])[0]["code"]
    assert page.status_code == 200 and code in page.text and "pay@example.com" in page.text
    assert "Download" not in page.text and page.headers["cache-control"] == "no-store"
    assert c.post(f"/dl/{token}").status_code == 403                     # gate is shut until paid
    assert any(code in b["body"] for b in c.get("/api/board?channel=sales").json())

    listed = c.get("/api/sales").json()
    assert listed["orders"][0]["status"] == "awaiting_payment" and "token_hash" not in listed["orders"][0]
    assert c.post(f"/api/sales/orders/{code}/paid", json={"note": "seen in bank"}).status_code == 200
    page = c.get(status_url)
    assert "Payment confirmed" in page.text and 'action="/dl/' in page.text
    dl = c.post(f"/dl/{token}")
    assert dl.status_code == 200 and dl.content == b"PK\x03\x04 kit bytes"
    assert "attachment" in dl.headers["content-disposition"] and dl.headers["cache-control"] == "no-store"
    assert c.get(f"/dl/{token}", follow_redirects=False).status_code == 303   # a GET never spends a download
    revenue = [r for r in c.get("/api/ledger").json() if r["kind"] == "revenue"]
    assert revenue and revenue[0]["amount_usd"] == 19.0

    for _ in range(env.config.DOWNLOAD_LIMIT - 1):
        assert c.post(f"/dl/{token}").status_code == 200
    assert c.post(f"/dl/{token}").status_code == 403                     # limit reached
    assert c.post(f"/api/sales/orders/{code}/extend").status_code == 200
    assert c.post(f"/dl/{token}").status_code == 200                     # renewed by the owner

    new = c.post(f"/api/sales/orders/{code}/link").json()["url"]
    assert c.get(status_url).status_code == 404                          # old link stops working
    assert c.get("/order/" + new.rsplit("/", 1)[1]).status_code == 200


def test_honeypot_rate_limit_and_unsold_products(env, monkeypatch):
    c = env.client
    c.put("/api/sales/products/no-file", json={"name": "Draft", "price": 5})
    assert "Nothing is for sale" in c.get("/buy").text                   # no file, not in the shop
    make_product(c)
    assert place(c, sku="no-file").status_code == 400
    assert place(c, website="http://spam").status_code == 200            # bots get a thank-you...
    assert env.orders.list_orders(env.db.owner_workspace()["id"]) == []  # ...and no order
    assert place(c, email="not-an-email").status_code == 400
    monkeypatch.setattr(env.config, "ORDERS_PER_IP_HOUR", 2)
    from carcass import sales_web
    sales_web._order_times.clear()
    assert place(c).status_code == 303 and place(c).status_code == 303
    third = place(c)
    assert third.status_code == 400 and "Too many orders" in third.text


def test_shop_closed_and_owner_only(env, monkeypatch):
    c = env.client
    make_product(c)
    ws, token = env.db.create_workspace("Customer", "c@example.com")
    assert c.get("/api/sales", headers={"x-token": token}).status_code == 403
    assert c.put("/api/sales/products/x1", json={"name": "x", "price": 1}, headers={"x-token": token}).status_code == 403
    bad = c.put("/api/sales/products/starter-kit/file?name=../evil.sh", content=b"x")
    assert bad.status_code == 400
    monkeypatch.setattr(env.config, "MAX_PRODUCT_MB", 0)
    assert c.put("/api/sales/products/starter-kit/file?name=kit2.zip", content=b"xx").status_code == 413
    monkeypatch.setattr(env.config, "ETRANSFER_EMAIL", "")
    assert c.get("/buy").status_code == 503 and place(c).status_code == 503
    assert c.get("/sales").status_code == 200


# ---- CheckoutPage subscriptions and the shut-off ----------------------------------------

PRODUCT = {"id": "prod1", "title": "The carcass", "prices": [
    {"id": "pr_base", "label": "Base ", "amount": 2788},
    {"id": "pr_mid", "label": "Mid-tier", "amount": 4833},
    {"id": "pr_lux", "label": "Lux", "amount": 9967}]}


class FakeCheckoutPage:
    def __init__(self, subs, customers=None):
        self.subs, self.customers, self.calls, self.fail = subs, customers or {}, [], False

    def get(self, path, params=None):
        self.calls.append(path)
        if self.fail:
            raise self.error("CheckoutPage didn't answer: ConnectError")
        if path == "products":
            return {"data": [PRODUCT], "has_more": False}
        if path == "subscriptions":
            return {"data": list(self.subs), "has_more": False}
        if path.startswith("customers/"):
            return self.customers[path.split("/", 1)[1]]
        raise AssertionError(path)


@pytest.fixture
def cp(env, monkeypatch):
    monkeypatch.setattr(env.config, "CHECKOUTPAGE_API_KEY", "test")
    fake = FakeCheckoutPage([], {"cus1": {"id": "cus1", "name": "Sam Sub", "email": "Sam@Example.com"}})
    fake.error = env.cp.CheckoutPageError
    monkeypatch.setattr(env.cp, "_get", fake.get)
    env.cp._last_full["t"] = 0.0
    return fake


def sub(status="active", price="pr_lux", sid="sub1"):
    return {"id": sid, "status": status, "customerId": "cus1", "priceId": price}


def sub_ws(env, sid="sub1"):
    s = env.db.row("SELECT * FROM cp_subscriptions WHERE id = ?", (sid,))
    return s, env.db.get_workspace(s["workspace_id"]) if s and s["workspace_id"] else None


def test_subscription_gives_access_and_failed_payment_cuts_the_cord(env, cp):
    c = env.client
    cp.subs = [sub()]
    r = c.post("/api/subscriptions/sync").json()
    assert r["ok"] and r["subscriptions"] == 1
    s, ws = sub_ws(env)
    assert s["tier"] == "lux" and s["access"] == 1 and s["email"] == "sam@example.com"
    assert ws["plan"] == "lux" and ws["access_cut"] == "" and ws["credits"] == 5000
    assert any("New Lux subscriber" in b["body"] for b in c.get("/api/board?channel=sales").json())

    url = c.post("/api/subscriptions/sub1/key").json()["url"]
    key = url.split("#key=", 1)[1]
    state = c.get("/api/state", headers={"x-token": key})
    assert state.status_code == 200 and state.json()["plan"] == "lux"

    from carcass import app as app_mod, catalog
    agent = {"id": app_mod.create_agent(ws["id"], catalog.LISTINGS[env.config.CREW[0][0]], "Worker")}
    env.db.add_task(agent["id"], "work", source="owner")
    cp.subs = [sub("past_due")]
    c.post("/api/subscriptions/sync")
    s, ws = sub_ws(env)
    assert s["access"] == 0 and "Payment didn't go through" in ws["access_cut"]
    cut = c.get("/api/state", headers={"x-token": key})
    assert cut.status_code == 402 and "paused" in cut.json()["detail"]
    assert c.post("/api/station/messages", json={"messages": []}, headers={"x-token": key}).status_code == 402
    assert env.db.claim_task() is None                                   # the worker skips its queue
    assert any("Access cut for Sam Sub" in b["body"] for b in c.get("/api/board?channel=sales").json())

    cp.subs = [sub("active")]
    c.post("/api/subscriptions/sync")
    s, ws = sub_ws(env)
    assert ws["access_cut"] == "" and ws["credits"] == 5000              # no second grant inside 30 days
    assert c.get("/api/state", headers={"x-token": key}).status_code == 200
    assert env.db.claim_task()["agent_id"] == agent["id"]               # nothing was lost while cut


def test_master_plan_and_person_switches(env, cp):
    c = env.client
    cp.subs = [sub(price="pr_base")]
    c.post("/api/subscriptions/sync")
    _, ws = sub_ws(env)
    assert ws["plan"] == "base" and ws["access_cut"] == ""
    c.post("/api/subscriptions/master", json={"on": False})
    assert "switched off by the owner" in sub_ws(env)[1]["access_cut"]
    assert c.get("/api/subscriptions").json()["master"] is False
    c.post("/api/subscriptions/sync")                                    # CheckoutPage can't override it
    assert sub_ws(env)[1]["access_cut"]
    c.post("/api/subscriptions/master", json={"on": True})
    assert sub_ws(env)[1]["access_cut"] == ""
    c.post("/api/subscriptions/tiers/base", json={"on": False})
    assert "Base plan is switched off" in sub_ws(env)[1]["access_cut"]
    c.post("/api/subscriptions/tiers/base", json={"on": True})
    c.post("/api/subscriptions/sub1/hold", json={"on": True})
    assert "Paused by the owner" in sub_ws(env)[1]["access_cut"]
    c.post("/api/subscriptions/sub1/hold", json={"on": False})
    assert sub_ws(env)[1]["access_cut"] == ""
    assert c.post("/api/subscriptions/tiers/gold", json={"on": False}).status_code == 404
    ws2, tok = env.db.create_workspace("Other", "o@example.com")
    assert c.post("/api/subscriptions/master", json={"on": False}, headers={"x-token": tok}).status_code == 403


def test_trial_credits_then_paid_credits(env, cp):
    cp.subs = [sub("trialing", price="pr_mid")]
    env.cp.sync()
    assert sub_ws(env)[1]["credits"] == 600                              # 25% of 2400, once
    env.cp.sync()
    assert sub_ws(env)[1]["credits"] == 600
    cp.subs = [sub("active", price="pr_mid")]
    env.cp.sync()
    assert sub_ws(env)[1]["credits"] == 3000


def test_deleted_or_unknown_subscriptions_and_api_errors(env, cp):
    cp.subs = [sub(), {"id": "sub2", "status": "active", "customer": {"email": "x@example.com"}, "priceId": "pr_other"}]
    env.cp.sync()
    s2 = env.db.row("SELECT * FROM cp_subscriptions WHERE id = 'sub2'")
    assert s2["access"] == 0 and "doesn't match a Carcass plan" in s2["reason"] and s2["workspace_id"] is None
    cp.fail = True
    r = env.cp.sync()
    assert not r["ok"] and sub_ws(env)[0]["access"] == 1                 # an outage cuts nobody
    assert "didn't answer" in env.client.get("/api/subscriptions").json()["last_error"]
    cp.fail, cp.subs = False, []
    env.cp.sync()
    s, ws = sub_ws(env)
    assert s["status"] == "missing" and "ended" in ws["access_cut"]     # deleted on CheckoutPage


def test_paging_that_ignores_the_cursor_never_marks_everyone_missing(env, cp, monkeypatch):
    cp.subs = [sub()]
    env.cp.sync()
    real = cp.get
    monkeypatch.setattr(env.cp, "_get", lambda p, params=None: real(p, params) | ({"has_more": True}
                        if p == "subscriptions" else {}))
    r = env.cp.sync()
    assert r["ok"] and r["complete"] is False and sub_ws(env)[0]["access"] == 1


def test_webhook_is_only_a_nudge_and_checks_the_signature(env, cp, monkeypatch):
    c = env.client
    cp.subs = [sub("past_due")]
    forged = b'{"type":"subscription.active","data":{"id":"sub1","status":"active"}}'
    assert c.post("/api/checkoutpage/webhook", content=forged).status_code == 200
    s = env.db.row("SELECT * FROM cp_subscriptions WHERE id = 'sub1'")
    assert s["status"] == "past_due" and s["access"] == 0               # the API's word, not the body's
    monkeypatch.setattr(env.config, "CHECKOUTPAGE_WEBHOOK_SECRET", "whsec_test")
    assert c.post("/api/checkoutpage/webhook", content=forged, headers={"x-webhook-signature": "sha256=00"}).status_code == 400
    good = hmac.new(b"whsec_test", forged, hashlib.sha256).hexdigest()
    env.cp._last_full["t"] = 0.0
    before = len(cp.calls)
    assert c.post("/api/checkoutpage/webhook", content=forged, headers={"x-webhook-signature": f"sha256={good}"}).status_code == 200
    assert len(cp.calls) > before
    before = len(cp.calls)
    assert c.post("/api/checkoutpage/webhook", content=forged, headers={"x-webhook-signature": good}).status_code == 200
    assert len(cp.calls) == before                                       # a burst can't hammer the API


def test_plan_caps_the_model(env, cp, monkeypatch):
    assert env.config.plan_model("base", "claude-opus-5-5") == "claude-haiku-5-5"
    assert env.config.plan_model("mid", "claude-opus-5-5") == "claude-sonnet-5-5"
    assert env.config.plan_model("lux", "claude-opus-5-5") == "claude-opus-5-5"
    assert env.config.plan_model("", "claude-opus-5-5") == "claude-opus-5-5"
    assert env.config.plan_brain("mid", "complex") == "default" and env.config.plan_brain("mid", "quick") == "quick"
    cp.subs = [sub(price="pr_base")]
    env.cp.sync()
    key = env.client.post("/api/subscriptions/sub1/key").json()["url"].split("#key=", 1)[1]
    sent = []

    async def create(**kw):
        sent.append(kw)
        return NS(content=[NS(type="text", text="hi")], stop_reason="end_turn", model=kw["model"],
                  usage=NS(input_tokens=10, output_tokens=5, cache_creation_input_tokens=0,
                           cache_read_input_tokens=0, server_tool_use=None))

    monkeypatch.setattr(env.station, "client", lambda: NS(beta=NS(messages=NS(create=create))))
    r = env.client.post("/api/station/messages", headers={"x-token": key},
                        json={"tier": "complex", "messages": [{"role": "user", "content": "x"}]})
    assert r.status_code == 200 and sent[0]["model"] == "claude-haiku-5-5"
