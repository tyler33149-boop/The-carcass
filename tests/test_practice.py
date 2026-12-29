"""Crash Test for customers at /practice: the page, its prices, its sign-in and its plan (practice.py, coin_prices.py)."""
import importlib
import json
import math
import os
import re
import shutil
import socket
import subprocess
import threading
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace as NS
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
OWNER = {"x-token": "owner-test-token"}
KEY = "cg-secret-for-tests"
DAY = 86_400_000
FIRST = 1518134400000     # 9 February 2018, the first day CoinGecko has
IDS = {"bitcoin": "BTC", "ethereum": "ETH", "solana": "SOL", "ripple": "XRP", "dogecoin": "DOGE", "cardano": "ADA",
       "chainlink": "LINK", "litecoin": "LTC", "avalanche-2": "AVAX", "binancecoin": "BNB", "sui": "SUI", "near": "NEAR"}
FROM = {"solana": 1586563200000, "sui": 1683072000000}   # coins that came later


# ---- a stand-in for CoinGecko, answering the way its own docs say (read 29 December 2026) -------------------

def close(coin: str, t: int) -> float:
    d = (t - FIRST) / DAY
    return round((40000 if coin == "bitcoin" else 100) * math.exp(0.0004 * d + 1.4 * math.sin(d / 120)), 4)


class Source:
    def __init__(self):
        self.calls, self.fail, self.hole, self.skew = [], 0, None, 0
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):
                url = urlsplit(self.path)
                q = {k: v[0] for k, v in parse_qs(url.query).items()}
                outer.calls.append(NS(path=url.path, q=q, raw=self.path, headers=dict(self.headers)))
                status, body = outer.answer(url.path, q, self.headers.get("x-cg-pro-api-key"))
                data = json.dumps(body).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.http.server_address[1]}/api/v3"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def now(self) -> int:
        return int((time.time() + self.skew) * 1000)

    def answer(self, path, q, key):
        if key != KEY:
            return 401, {"status": {"error_code": 10002, "error_message": "API Key Missing"}}
        if self.fail:
            return self.fail, {"status": {"error_message": "no"}}
        if path == "/api/v3/simple/price":
            assert q["vs_currencies"] == "usd"
            return 200, {i: {"usd": close(i, self.now()) * 1.02, "last_updated_at": self.now() // 1000 - 20}
                         for i in q["ids"].split(",") if i in IDS}
        m = re.fullmatch(r"/api/v3/coins/([a-z0-9-]+)/ohlc/range", path)
        if not m or m[1] not in IDS:
            return 404, {"error": "coin not found"}
        a, b = (int(datetime.fromisoformat(q[k]).replace(tzinfo=timezone.utc).timestamp() * 1000) for k in ("from", "to"))
        if q["vs_currency"] != "usd" or q["interval"] != "daily" or b - a > 180 * DAY:
            return 400, {"error": "daily: up to 180 days per request"}
        rows, stamp = [], -(-a // DAY) * DAY           # each candle carries the time it closed: midnight, UTC
        while stamp <= b:
            t = stamp - DAY
            ready = stamp + 35 * 60_000 <= self.now()  # the last finished day arrives about 35 minutes after midnight
            if t >= FROM.get(m[1], FIRST) and ready and not (self.hole and self.hole[0] <= t < self.hole[1]):
                o, c = close(m[1], t - DAY), close(m[1], t)
                rows.append([stamp, o, max(o, c) * 1.01, min(o, c) * 0.99, c])
            stamp += DAY
        return 200, rows

    def reads(self, coin="bitcoin"):
        return sum(1 for c in self.calls if f"/{coin}/" in c.path)


@pytest.fixture
def source():
    s = Source()
    yield s
    s.http.shutdown()


def boot(tmp_path, monkeypatch, source, key=KEY):
    for k, v in {"CARCASS_DATA_DIR": str(tmp_path), "CARCASS_NO_WORKER": "1", "CARCASS_BOOTSTRAP": "0",
                 "CARCASS_OWNER_TOKEN": OWNER["x-token"], "CARCASS_COINGECKO_KEY": key, "CARCASS_COINGECKO_API": source.url,
                 "ANTHROPIC_API_KEY": "test-key"}.items():
        monkeypatch.setenv(k, v)
    for k in ("CARCASS_CHECKOUTPAGE_KEY", "CARCASS_ALLOW_ANONYMOUS_OWNER"):
        monkeypatch.delenv(k, raising=False)
    from carcass import app, checkoutpage, coin_prices, config, db, mcp_server, practice, runtime, scheduler, station

    for m in (config, db, runtime, scheduler, station, coin_prices, practice, checkoutpage, app):
        importlib.reload(m)
    monkeypatch.setattr(coin_prices, "PAUSE", 0)     # no second's wait before the one retry
    return NS(app=app, db=db, config=config, cp=checkoutpage, prices=coin_prices, practice=practice, mcp=mcp_server, source=source)


@pytest.fixture
def env(tmp_path, monkeypatch, source):
    e = boot(tmp_path, monkeypatch, source)
    with TestClient(e.app.app) as e.client:
        yield e


@pytest.fixture
def closed(tmp_path, monkeypatch, source):
    e = boot(tmp_path, monkeypatch, source, key="")
    with TestClient(e.app.app) as e.client:
        yield e


# ---- subscribers, the way CheckoutPage reports them ----------------------------------------------------------

PRICES = [{"id": "pr_base", "label": "Base", "amount": 2788}, {"id": "pr_lux", "label": "Lux", "amount": 9967},
          {"id": "pr_crash", "label": "Crash Test", "amount": 1900}]


class Checkout:
    def __init__(self, env, monkeypatch):
        self.env, self.subs = env, {}
        monkeypatch.setattr(env.config, "CHECKOUTPAGE_API_KEY", "test")
        monkeypatch.setattr(env.cp, "_get", self.get)

    def get(self, path, params=None):
        return {"data": [{"id": "prod", "prices": PRICES}] if path == "products" else list(self.subs.values()), "has_more": False}

    def put(self, sid, email="sam@example.com", price="pr_crash", status="active", **extra):
        self.subs[sid] = {"id": sid, "status": status, "priceId": price, "customer": {"email": email, "name": email.split("@")[0]}} | extra
        assert self.env.client.post("/api/subscriptions/sync", headers=OWNER).json()["ok"]
        return self.env.db.row("SELECT * FROM cp_subscriptions WHERE id = ?", (sid,))

    def key(self, sid):
        url = self.env.client.post(f"/api/subscriptions/{sid}/key", headers=OWNER).json()["url"]
        return url, {"x-token": url.split("#key=", 1)[1]}


@pytest.fixture
def cp(env, monkeypatch):
    return Checkout(env, monkeypatch)


def board(env):
    return [b["body"] for b in env.client.get("/api/board?channel=sales", headers=OWNER).json()]


# ---- closed until there are licensed prices ------------------------------------------------------------------

def test_closed_until_a_price_key_is_set(closed):
    c = closed.client
    r = c.get("/practice")
    assert r.status_code == 404 and "isn't open yet" in r.text and "<script" not in r.text
    assert c.get("/practice/app.js").status_code == 404
    for path in ("me", "candles?symbol=BTCUSD", "ticker?symbols=BTCUSD", "saved"):
        assert c.get(f"/api/practice/{path}", headers=OWNER).status_code == 404, path
    assert list(closed.config.SUB_TIERS) == ["base", "mid", "lux"]
    assert closed.cp.tier_for("", "Crash Test", 1900) == ""
    assert closed.source.calls == []


# ---- the page ------------------------------------------------------------------------------------------------

class Seen(HTMLParser):
    """What a reader could see: the words, and every attribute that shows as words."""

    def __init__(self, html):
        super().__init__()
        self.words, self.scripts, self.ids, self.skip = [], [], [], 0
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.skip += tag in ("style", "script")
        self.ids += [a["id"]] if a.get("id") else []
        self.scripts += [a.get("src", "inline")] if tag == "script" else []
        self.words += [a[k] for k in ("aria-label", "title", "placeholder", "content", "alt") if a.get(k)]

    def handle_endtag(self, tag):
        self.skip -= tag in ("style", "script")

    def handle_data(self, data):
        self.words += [] if self.skip else [data]


PRIVATE = re.compile(r"vembit|claude|real.money|connector|brain|neuron|1000x", re.I)


def test_the_page_is_only_test_and_practice(env):
    r = env.client.get("/practice")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store" and r.headers["referrer-policy"] == "no-referrer"
    csp = r.headers["content-security-policy"]
    assert "script-src 'self';" in csp and "connect-src 'self';" in csp and "frame-ancestors 'none'" in csp
    seen = Seen(r.text)
    assert {"view-test", "view-practice", "t-test", "t-practice", "form", "out", "runs", "signOut"} <= set(seen.ids)
    assert not [i for i in seen.ids if re.match(r"(view|t)-(brain|trade|vembit)|heavy|br[A-Z]|tr[A-Z]|tk[A-Z]|rl[A-Z]|vb[A-Z]", i)]
    words = " ".join(" ".join(seen.words).split())
    assert not PRIVATE.search(words), PRIVATE.search(words)
    assert "<!--" not in r.text and "/*" not in r.text       # notes to self stay out of the customers' page
    assert seen.scripts == [f"/practice/{f}" for f in ("runtime.js", "engine.js", "prices.js", "app.js")]
    # What CoinGecko's terms and plain fairness ask for.
    assert "Data provided by" in words and "owered by" in words
    assert r.text.count('href="https://www.coingecko.com/en/api"') == 2
    for say in ("pretend money", "doesn't tell you what to buy", "the past promises nothing", "late or wrong", "Crypto is risky"):
        assert say in words, say


def test_only_the_listed_files_are_served(env):
    c = env.client
    for f in ("runtime.js", "engine.js", "prices.js", "app.js"):
        r = c.get(f"/practice/{f}")
        assert r.status_code == 200 and "javascript" in r.headers["content-type"], f
    others = {p.name for p in (ROOT / "practice").glob("*.js")} - {"engine.js", "prices.js", "app.js"}
    assert {"real.js", "vembit.js", "trade.js", "brain.js"} <= others
    for f in sorted(others) + ["index.html", "README.md", "test/world.cjs", "..%2fapp.py", "%2e%2e/carcass/app.py"]:
        assert c.get(f"/practice/{f}").status_code == 404, f


def test_a_private_part_left_in_keeps_the_page_shut(env, monkeypatch, tmp_path):
    page, build = (ROOT / "practice" / "index.html").read_text(encoding="utf-8"), env.practice.build
    more = page.replace("</body>", '<script src="new-tab.js"></script><script>steal()</script></body>')
    assert more != page and build(more) == build(page)                      # a new private script never comes along
    for bad in (page.replace("<!-- own:end -->", "", 1), page.replace("<!-- own:start -->", "", 1),
                page.replace("<h2>Practice</h2>", "<h2>Practice on Vembit</h2>"), page.replace('id="view-practice"', 'id="x"')):
        assert bad != page
        with pytest.raises(ValueError):
            build(bad)
    broken = tmp_path / "index.html"
    broken.write_text(page.replace("<!-- own:end -->", "", 1), encoding="utf-8")
    monkeypatch.setattr(env.practice, "PAGE", broken)
    r = env.client.get("/practice")
    assert r.status_code == 503 and "view-" not in r.text and "Vembit" not in r.text


# ---- who gets in ---------------------------------------------------------------------------------------------

def test_sign_in_and_plans(env, cp):
    c = env.client
    assert c.get("/api/practice/me").status_code == 401
    assert c.get("/api/practice/me", headers={"x-token": "nope"}).status_code == 401
    me = c.get("/api/practice/me", headers=OWNER)
    assert me.status_code == 200 and me.json()["owner"] is True and me.headers["cache-control"] == "no-store"
    _, stranger = env.db.create_workspace("Free sign-up", "free@example.com")
    r = c.get("/api/practice/me", headers={"x-token": stranger})
    assert r.status_code == 403 and "doesn't include Crash Test" in r.json()["detail"]

    s = cp.put("sub1")
    assert s["tier"] == "practice" and s["access"] == 1
    url, sam = cp.key("sub1")
    assert "/practice#key=" in url
    assert c.get("/api/practice/me", headers=sam).json() == {"name": "sam", "owner": False}

    cp.put("sub1", status="past_due")
    for path in ("me", "candles?symbol=BTCUSD", "ticker?symbols=BTCUSD", "saved"):
        r = c.get(f"/api/practice/{path}", headers=sam)
        assert r.status_code == 402 and r.json()["detail"].startswith("Payment didn't go through"), path   # the page's box says "paused" itself
    assert c.put("/api/practice/saved", headers=sam, json={"data": {}}).status_code == 402
    assert env.source.calls == []                                            # and no price was read for any of them
    cp.put("sub1")
    assert c.get("/api/practice/me", headers=sam).status_code == 200


def test_the_owners_switches_cut_it_too(env, cp):
    c = env.client
    cp.put("sub1")
    _, sam = cp.key("sub1")
    for path, say in (("/api/subscriptions/master", "switched off by the owner"), ("/api/subscriptions/tiers/practice", "Crash Test plan is switched off"),
                      ("/api/subscriptions/sub1/hold", "Paused by the owner")):
        flip = path.endswith("hold")                                         # a hold cuts when it's on, the switches when they're off
        assert c.post(path, json={"on": flip}, headers=OWNER).status_code == 200
        r = c.get("/api/practice/me", headers=sam)
        assert r.status_code == 402 and say in r.json()["detail"], path
        c.post(path, json={"on": not flip}, headers=OWNER)
        assert c.get("/api/practice/me", headers=sam).status_code == 200


def test_a_practice_plan_never_opens_the_agents(env, cp, monkeypatch):
    c = env.client
    cp.put("sub1")
    _, sam = cp.key("sub1")
    ws = env.db.row("SELECT * FROM workspaces WHERE email = 'sam@example.com'")
    assert ws["plan"] == "practice" and ws["credits"] == 0
    ai = env.mcp.create_key(ws["id"], "old key", "operate")

    def shut():
        r = c.get("/api/state", headers=sam)
        assert r.status_code == 403 and "/practice" in r.json()["detail"]
        assert c.post("/api/station/messages", json={"messages": []}, headers=sam).status_code == 403
        assert c.get("/api/station/docs/crash/state", headers=sam).status_code == 403
        call = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}
        assert c.post("/mcp", json=call, headers=sam).status_code == 403
        assert c.post("/mcp", json=call, headers={"authorization": f"Bearer {ai}"}).status_code in (402, 403)

    shut()
    # Not even with credits left over from an older plan: the worker leaves its queue alone.
    from carcass import catalog
    agent = env.app.create_agent(ws["id"], catalog.LISTINGS[env.config.CREW[0][0]], "Worker")
    env.db.add_credits(ws["id"], 500)
    env.db.add_task(agent, "work", source="owner")
    assert env.db.claim_task() is None
    # And taking the price key away later closes the app without opening anything else.
    monkeypatch.setattr(env.config, "COINGECKO_KEY", "")
    monkeypatch.delitem(env.config.SUB_TIERS, "practice")
    assert c.get("/api/practice/me", headers=sam).status_code == 404
    assert env.cp.apply_access() is not None                                 # the timed check copes with a plan that's gone
    assert c.get("/api/state", headers=sam).status_code in (402, 403)
    assert env.db.claim_task() is None


def test_a_new_practice_workspace_is_shut_to_the_agents_from_its_first_moment(env, cp, monkeypatch):
    """Even when the check that would have shut it crashes halfway."""
    def crash(*a):
        raise RuntimeError("crashed halfway")
    monkeypatch.setattr(env.cp, "_grant", crash)
    with pytest.raises(RuntimeError):
        cp.put("sub1")
    ws = env.db.row("SELECT * FROM workspaces WHERE email = 'sam@example.com'")
    token = env.db.reissue_token(ws["id"])
    assert env.client.get("/api/state", headers={"x-token": token}).status_code == 403


def test_someone_with_both_plans_keeps_each_one_apart(env, cp):
    c = env.client
    cp.put("sub1", price="pr_lux")
    _, sam = cp.key("sub1")
    assert c.get("/api/practice/me", headers=sam).status_code == 403         # Lux alone doesn't include it
    cp.put("sub2", price="pr_crash")
    ws = env.db.row("SELECT * FROM workspaces WHERE email = 'sam@example.com'")
    assert ws["plan"] == "lux" and ws["access_cut"] == "" and ws["credits"] == 5000
    assert c.get("/api/state", headers=sam).json()["plan"] == "lux"
    assert c.get("/api/practice/me", headers=sam).status_code == 200

    cp.put("sub2", price="pr_crash", status="canceled")
    r = c.get("/api/practice/me", headers=sam)
    assert r.status_code == 402 and "ended" in r.json()["detail"]
    assert c.get("/api/state", headers=sam).status_code == 200

    cp.put("sub2", price="pr_crash")
    cp.put("sub1", price="pr_lux", status="past_due")
    assert c.get("/api/practice/me", headers=sam).status_code == 200
    r = c.get("/api/state", headers=sam)
    assert r.status_code == 402 and "Payment didn't go through" in r.json()["detail"]     # why the agents stopped, not "wrong plan"
    assert any("Access cut for sam" in b for b in board(env))
    cp.put("sub1", price="pr_lux")
    assert c.get("/api/state", headers=sam).status_code == 200
    assert any("Access restored for sam" in b for b in board(env))


def test_moving_up_to_an_agents_plan_on_the_same_subscription(env, cp):
    cp.put("sub1")
    _, sam = cp.key("sub1")
    cp.put("sub1", price="pr_lux")
    ws = env.db.row("SELECT * FROM workspaces WHERE email = 'sam@example.com'")
    assert ws["plan"] == "lux" and ws["credits"] == 5000                     # the month's credits now, not in 30 days
    assert env.client.get("/api/state", headers=sam).status_code == 200
    assert env.client.get("/api/practice/me", headers=sam).status_code == 403
    cp.put("sub1")                                                           # and back down again
    assert env.client.get("/api/state", headers=sam).status_code == 403
    assert env.client.get("/api/practice/me", headers=sam).status_code == 200


def test_what_the_owner_and_the_subscriber_are_told(env, cp):
    c = env.client
    before = c.get("/api/subscriptions", headers=OWNER).json()["tiers"]
    assert [(t["id"], t["name"], t["model"]) for t in before][-1] == ("practice", "Crash Test", "")
    assert [t["model"] for t in before[:3]] == ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"]
    cp.put("sub1")
    ws = env.db.row("SELECT * FROM workspaces WHERE email = 'sam@example.com'")
    assert any("New Crash Test subscriber: sam" in b for b in board(env))
    assert not any("Access cut" in b for b in board(env))                    # a practice plan isn't a paused one
    assert not env.db.rows("SELECT 1 FROM board WHERE workspace_id = ? AND body LIKE '%Market%'", (ws["id"],))
    cp.put("sub2", email="lee@example.com", price="pr_base")
    assert "/practice" not in cp.key("sub2")[0]
    assert "model" in (ROOT / "carcass/static/sales.html").read_text(encoding="utf-8")


def test_the_owner_hears_once_when_a_customer_stops_or_comes_back(env, cp):
    news = lambda: [b for b in board(env) if "Crash Test" in b and "sam" in b and "New" not in b]
    stopped, back = "Access to Crash Test cut for sam: Payment didn't go through (CheckoutPage status: past_due).", "Access to Crash Test restored for sam."
    cp.put("sub1")
    assert news() == []
    cp.put("sub1", status="past_due"), cp.put("sub1", status="past_due")
    assert news() == [stopped]
    cp.put("sub1"), cp.put("sub1")
    assert sorted(news()) == sorted([stopped, back])
    cp.put("sub1", status="canceled")
    n = len(news())
    cp.put("sub9")                                                           # subscribing again is a new subscription on CheckoutPage
    assert len(news()) == n + 1 and news().count(back) == 2
    cp.put("sub8"), cp.put("sub9", status="canceled")                        # bought twice by mistake, and one stopped: nothing is lost
    assert len(news()) == n + 1
    assert env.client.get("/api/practice/me", headers=cp.key("sub8")[1]).status_code == 200


def test_other_monthly_prices_are_never_taken_for_this_plan(env, cp):
    """$19 a month is a common price: only the plan's name, or its price id, may match."""
    assert env.cp.tier_for("pr_x", "Newsletter", 1900) == ""
    assert env.cp.tier_for("pr_x", " crash  TEST ", 2500) == "practice"
    assert env.cp.tier_for("pr_x", "Base", 0) == "base" and env.cp.tier_for("pr_x", "", 9967) == "lux"


# ---- prices --------------------------------------------------------------------------------------------------

def candles(env, query="symbol=BTCUSD&interval=1d&limit=4000", headers=OWNER):
    r = env.client.get(f"/api/practice/candles?{query}", headers=headers)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store", r.text
    return r.json()["candles"]


def test_daily_prices_come_whole_and_in_the_page_s_own_shape(env):
    got = candles(env)
    today = env.source.now() // DAY * DAY
    ready = env.source.now() - today >= 40 * 60_000
    assert got[0]["t"] == FIRST and got[-1]["t"] == today - (1 if ready else 2) * DAY
    assert [b["t"] for b in got] == list(range(FIRST, got[-1]["t"] + DAY, DAY))        # every day, once, oldest first
    assert set(got[0]) == set("tohlc") and got[500]["c"] == close("bitcoin", got[500]["t"])
    assert all(b["l"] <= min(b["o"], b["c"]) and b["h"] >= max(b["o"], b["c"]) for b in got)
    # Paged back the way the page does it: `limit` days ending just before `end`.
    page = candles(env, f"symbol=BTCUSD&interval=1d&limit=500&end={got[1000]['t']}")
    assert page == got[500:1000]
    assert candles(env, f"symbol=BTCUSD&end={FIRST}") == []
    assert candles(env, "symbol=SUIUSD&limit=4000")[0]["t"] == FROM["sui"]               # a coin that came later
    for bad in ("symbol=PEPEUSD", "symbol=BTCUSD&interval=1h", "symbol=../../x"):
        assert env.client.get(f"/api/practice/candles?{bad}", headers=OWNER).status_code == 400, bad


def test_one_read_serves_everyone_and_stays_off_the_disk(env, cp):
    cp.put("sub1"), cp.put("sub2", email="lee@example.com")
    people = [cp.key("sub1")[1], cp.key("sub2")[1], OWNER]
    changes = env.db._conn.total_changes
    out = []
    ts = [threading.Thread(target=lambda h=h: out.append(len(candles(env, headers=h)))) for h in people * 3]
    [t.start() for t in ts], [t.join() for t in ts]
    n = env.source.reads()
    assert len(out) == 9 and len(set(out)) == 1 and n <= 20                 # nine asked at once, the history was read once
    candles(env, headers=people[0])
    assert env.source.reads() == n
    assert env.db._conn.total_changes == changes


def test_history_is_read_again_every_day_and_old_copies_run_out(env, monkeypatch):
    clock = NS(skew=0.0)
    monkeypatch.setattr(env.prices, "_now", lambda: time.time() + clock.skew)

    def later(seconds):
        clock.skew = env.source.skew = clock.skew + seconds

    # Start at noon UTC, well clear of the half hour after midnight when yesterday isn't in yet.
    later((12 * 3600 - time.time() % 86400) % 86400)
    first, n = candles(env), env.source.reads()
    later(6 * 3600)
    assert candles(env) == first and env.source.reads() == n                 # the same day: nothing to read
    later(6 * 3600 + 300)
    assert candles(env) == first and env.source.reads() == n                 # just past midnight: yesterday isn't in yet
    later(3600)
    second = candles(env)
    assert env.source.reads() >= 2 * n - 1 and second[-1]["t"] == first[-1]["t"] + DAY   # the whole history again, a day longer
    n = env.source.reads()
    env.source.fail = 500
    later(23.5 * 3600)                                                       # tomorrow's read fails, with a copy under 24 hours old
    assert candles(env) == second
    later(1800 + 60)
    r = env.client.get("/api/practice/candles?symbol=BTCUSD", headers=OWNER)
    assert r.status_code == 503                                              # past 24 hours it may not be used
    env.source.fail = 0
    later(60)
    assert candles(env)[-1]["t"] == second[-1]["t"] + DAY


def test_when_the_price_service_is_down(env, cp, caplog):
    cp.put("sub1")
    _, sam = cp.key("sub1")
    env.source.fail = 500
    r = env.client.get("/api/practice/candles?symbol=BTCUSD", headers=sam)
    assert r.status_code == 503 and "Try again" in r.json()["detail"] and "CoinGecko" not in r.json()["detail"]
    n = len(env.source.calls)
    for path in ("candles?symbol=BTCUSD", "candles?symbol=BTCUSD", "ticker?symbols=BTCUSD", "ticker?symbols=BTCUSD"):
        assert env.client.get(f"/api/practice/{path}", headers=sam).status_code == 503
    assert len(env.source.calls) - n <= 2                                    # one try for live prices; the history isn't hammered
    env.source.fail = 0
    env.source.answer = lambda *a: (401, {"status": {"error_message": f"bad key {KEY}"}})
    env.prices.forget()
    r = env.client.get("/api/practice/candles?symbol=ETHUSD", headers=OWNER)
    assert r.status_code == 503 and "CARCASS_COINGECKO_KEY" in r.json()["detail"]        # the owner is told what to fix
    for text in (r.text, caplog.text):
        assert KEY not in text


def test_a_hole_in_the_history_is_refused(env):
    env.source.hole = (FIRST + 1000 * DAY, FIRST + 1100 * DAY)
    r = env.client.get("/api/practice/candles?symbol=BTCUSD", headers=OWNER)
    assert r.status_code == 503 and "hole" in r.json()["detail"]
    env.source.hole = (env.source.now() - 90 * DAY, env.source.now())        # the newest months missing
    env.prices.forget()
    assert env.client.get("/api/practice/candles?symbol=BTCUSD", headers=OWNER).status_code == 503
    env.source.hole = (FIRST + 1000 * DAY, FIRST + 1002 * DAY)               # two days missing somewhere isn't the end of the world
    env.prices.forget()
    assert len(candles(env)) > 3000


def test_live_prices_are_one_call_for_everyone(env, monkeypatch):
    clock = NS(skew=0.0)
    monkeypatch.setattr(env.prices, "_now", lambda: time.time() + clock.skew)
    ask = lambda s: env.client.get(f"/api/practice/ticker?symbols={s}", headers=OWNER).json()["tickers"]
    a = ask("BTCUSD,ETHUSD,PEPEUSD")
    assert [x["symbol"] for x in a] == ["BTCUSD", "ETHUSD"] and a[0]["price"] > 0
    assert abs(a[0]["at"] - time.time() * 1000) < 60_000                     # milliseconds, like the page expects
    ask("SOLUSD"), ask("BTCUSD")
    assert len(env.source.calls) == 1 and set(env.source.calls[0].q["ids"].split(",")) == set(IDS)
    clock.skew = 31
    ask("BTCUSD")
    assert len(env.source.calls) == 2


def test_the_price_key_travels_only_in_its_header(env):
    candles(env), env.client.get("/api/practice/ticker?symbols=BTCUSD", headers=OWNER)
    assert env.source.calls and all(KEY not in c.raw and c.headers["x-cg-pro-api-key"] == KEY for c in env.source.calls)
    for path in ("/practice", "/practice/runtime.js", "/api/practice/me", "/api/practice/ticker?symbols=BTCUSD"):
        r = env.client.get(path, headers=OWNER)
        assert KEY not in r.text and KEY not in str(r.headers), path


# ---- what each customer keeps --------------------------------------------------------------------------------

def test_each_customer_keeps_their_own_work(env, cp):
    c = env.client
    cp.put("sub1"), cp.put("sub2", email="lee@example.com")
    sam, lee = cp.key("sub1")[1], cp.key("sub2")[1]
    assert c.get("/api/practice/saved", headers=sam).json() == {"data": None}
    mine = {"v": 1, "design": {"coin": "ETH"}, "runs": [{"id": "a", "at": 5}]}
    assert c.put("/api/practice/saved", headers=sam, json={"data": mine}).status_code == 200
    assert c.get("/api/practice/saved", headers=sam).json() == {"data": mine}
    assert c.get("/api/practice/saved", headers=lee).json() == {"data": None}
    assert c.put("/api/practice/saved", headers=sam, json={"data": {"x": "y" * 300_000}}).status_code == 400
    assert c.put("/api/practice/saved", headers=sam, json={"data": [1]}).status_code == 400
    cp.put("sub1", status="canceled"), cp.put("sub1")                        # a pause loses nothing
    assert c.get("/api/practice/saved", headers=sam).json() == {"data": mine}


# ---- the whole thing in a phone-sized browser ----------------------------------------------------------------

def test_the_page_works_on_a_phone(env, cp):
    """practice/test/site.cjs drives the served page: sign-in, a test, practice, a paused plan, signing out."""
    node = shutil.which("node")
    probe = "const p=require('playwright');process.exit(require('fs').existsSync(p.chromium.executablePath())?0:3)"
    if not node or subprocess.run([node, "-e", probe], capture_output=True).returncode:
        pytest.skip("needs node with Playwright and its browser")
    import uvicorn

    cp.put("sub1"), cp.put("sub2", email="lee@example.com")
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    server = uvicorn.Server(uvicorn.Config(env.app.app, lifespan="off", log_level="error"))
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
    thread.start()
    try:
        r = subprocess.run([node, str(ROOT / "practice/test/site.cjs")], capture_output=True, text=True, timeout=180, env=os.environ | {
            "BASE": f"http://127.0.0.1:{sock.getsockname()[1]}", "OWNER": OWNER["x-token"], "SUB": "sub1",
            "CUSTOMER": cp.key("sub1")[1]["x-token"], "SECOND": cp.key("sub2")[1]["x-token"]})
    finally:
        server.should_exit = True
        thread.join(10)
    assert r.returncode == 0, (r.stdout + r.stderr)[-3000:]
