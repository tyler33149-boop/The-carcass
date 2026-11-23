import importlib
import socket
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.delenv("CARCASS_OWNER_TOKEN", raising=False)
    monkeypatch.setenv("CARCASS_ALLOW_ANONYMOUS_OWNER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    from carcass import app as app_mod, config, db, runtime, scheduler, station

    for m in (config, db, runtime, scheduler, station, app_mod):
        importlib.reload(m)
    with TestClient(app_mod.app) as client:
        yield NS(client=client, db=db, station=station, config=config)


class FakeClient:
    def __init__(self, responses):
        self.responses, self.requests = list(responses), []
        self.beta = NS(messages=NS(create=self._create))

    async def _create(self, **kw):
        self.requests.append(kw)
        return self.responses.pop(0)


def reply(content, stop="end_turn"):
    return NS(content=content, stop_reason=stop, model="m",
              usage=NS(input_tokens=1000, output_tokens=200, cache_creation_input_tokens=0, cache_read_input_tokens=0,
                       server_tool_use=None))


def test_page_and_runtime_are_served(env):
    page = env.client.get("/station")
    assert page.status_code == 200
    assert '<script src="/station/runtime.js"></script>' in page.text and "Carcass Live" in page.text
    js = env.client.get("/station/runtime.js")
    assert js.status_code == 200 and "window.claude" in js.text


def test_document_store_round_trip(env):
    c = env.client
    assert c.put("/api/station/docs/agents/a1", json={"data": {"name": "Atlas", "custom": {"brain": "quick", "x": 1}}}).status_code == 200
    r = c.patch("/api/station/docs/agents/a1", json={"data": {"custom": {"brain": "complex"}, "tags": [1]}}).json()
    assert r["data"] == {"name": "Atlas", "custom": {"brain": "complex", "x": 1}, "tags": [1]}  # nested merge
    bad = c.patch("/api/station/docs/agents/nope", json={"data": {"a": 1}})
    assert bad.status_code == 400 and bad.json()["detail"]["code"] == "invalid_argument"  # update needs a document
    c.put("/api/station/docs/board/b1", json={"data": {"body": "hi"}})
    c.delete("/api/station/docs/board/b1")
    first = c.get("/api/station/changes?since=0").json()
    assert [(x["c"], x["id"]) for x in first["changes"]] == [("agents", "a1")]  # deletions skipped on first load
    c.put("/api/station/docs/board/b2", json={"data": {"body": "later"}})
    later = c.get(f"/api/station/changes?since={first['seq']}").json()
    assert later["changes"] == [{"c": "board", "id": "b2", "data": {"body": "later"}}]
    assert c.put("/api/station/docs/bad%20name/x", json={"data": {}}).status_code == 400
    big = c.put("/api/station/docs/files/f", json={"data": {"t": "x" * 300_000}})
    assert big.json()["detail"]["code"] == "invalid_argument"


def test_store_needs_a_token_when_one_is_set(env, monkeypatch):
    monkeypatch.setattr(env.config, "OWNER_TOKEN", "secret")
    assert env.client.get("/api/station/info").status_code == 401


def test_model_proxy_maps_tiers_and_records_cost(env, monkeypatch):
    fake = FakeClient([reply([NS(type="text", text="Done.")]), reply([NS(type="text", text="ok")])])
    monkeypatch.setattr(env.station, "client", lambda: fake)
    body = {"tier": "quick", "effort": "low", "final": True, "messages": [{"role": "user", "content": "hi"}],
            "tools": [{"name": "save_file", "description": "Save", "input_schema": {"type": "object"}, "type": "web_search_20260209"}]}
    r = env.client.post("/api/station/messages", json=body).json()
    assert r["content"] == [{"type": "text", "text": "Done."}] and r["stop_reason"] == "end_turn"
    req = fake.requests[0]
    assert req["model"] == "claude-haiku-5-5" and req["output_config"] == {"effort": "low"}
    assert req["tool_choice"] == {"type": "none"} and "fallbacks" not in req  # Haiku: no fallback
    assert req["tools"] == [{"name": "save_file", "description": "Save", "input_schema": {"type": "object"}}]
    env.client.post("/api/station/messages", json={"tier": "complex", "messages": [{"role": "user", "content": "x"}]})
    assert fake.requests[1]["model"] == "claude-opus-5-5" and fake.requests[1]["fallbacks"] == "default"
    assert env.db.spent_today() > 0


def test_model_proxy_stops_at_the_daily_cap(env, monkeypatch):
    monkeypatch.setattr(env.config, "DAILY_SPEND_CAP_USD", 0.0)
    monkeypatch.setattr(env.station, "client", lambda: FakeClient([]))
    r = env.client.post("/api/station/messages", json={"messages": [{"role": "user", "content": "x"}]})
    assert r.status_code == 429 and r.json()["detail"]["reason"] == "usage_limit"


def test_thinking_before_a_fallback_marker_is_dropped(env):
    msgs = env.station._clean_messages([{"role": "user", "content": "x"}, {"role": "assistant", "content": [
        {"type": "thinking", "thinking": "", "signature": "a"}, {"type": "fallback"},
        {"type": "thinking", "thinking": "", "signature": "b"}, {"type": "text", "text": "hi"}]}])
    assert [b.get("signature") or b["type"] for b in msgs[1]["content"]] == ["fallback", "b", "text"]


def test_private_addresses_are_refused(env, monkeypatch):
    for ip in ("127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.1.1", "::1"):
        fam = socket.AF_INET6 if ":" in ip else socket.AF_INET
        monkeypatch.setattr(socket, "getaddrinfo", lambda *a, ip=ip, fam=fam, **k: [(fam, 1, 6, "", (ip, 80))])
        with pytest.raises(env.station.Blocked):
            env.station.public_host("example.com", 80)
    r = env.client.post("/api/station/web/fetch", json={"urls": ["http://example.com/"]}).json()
    assert r["results"] == [] and "private" in r["errors"][0]["message"]


def test_html_to_text(env):
    title, text = env.station.html_to_text(
        "<html><head><title>Pricing</title><style>x{}</style></head><body><h1>Plans</h1><script>bad()</script>"
        "<ul><li>Free: 5% fee</li><li>Plus: $29</li></ul><p>Thanks</p></body></html>")
    assert title == "Pricing" and "bad()" not in text
    assert "# Plans" in text and "- Free: 5% fee" in text and "Thanks" in text


def test_web_search_parses_results(env, monkeypatch):
    res = NS(type="web_search_tool_result", content=[NS(title="Payhip Pricing", url="https://payhip.com/pricing", page_age=None)])
    fake = FakeClient([reply([res, NS(type="text", text="https://payhip.com/pricing | Free plan, 5% fee")])])
    monkeypatch.setattr(env.station, "client", lambda: fake)
    r = env.client.post("/api/station/web/search", json={"query": "payhip fees", "include_domains": "payhip.com"}).json()
    assert r["results"] == [{"title": "Payhip Pricing", "url": "https://payhip.com/pricing", "page_age": None,
                             "snippet": "Free plan, 5% fee"}]
    assert fake.requests[0]["tools"][0]["allowed_domains"] == ["payhip.com"]


def test_model_proxy_accepts_pictures_for_file_intake(env, monkeypatch):
    fake = FakeClient([reply([NS(type="text", text="A red mug on a desk.")])])
    monkeypatch.setattr(env.station, "client", lambda: fake)
    assert env.client.get("/api/station/info").json()["images"] is True
    pic = {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": "QUJD"}}
    body = {"messages": [{"role": "user", "content": [pic, {"type": "text", "text": "Describe it."}]}]}
    r = env.client.post("/api/station/messages", json=body)
    assert r.status_code == 200 and fake.requests[0]["messages"][0]["content"][0]["type"] == "image"
    bad = {"messages": [{"role": "user", "content": [{"type": "image", "source": {"type": "url", "url": "https://x"}}]}]}
    assert env.client.post("/api/station/messages", json=bad).status_code == 400   # no fetching pictures from links
    many = {"messages": [{"role": "user", "content": [pic] * 21 + [{"type": "text", "text": "x"}]}]}
    assert env.client.post("/api/station/messages", json=many).status_code == 400
