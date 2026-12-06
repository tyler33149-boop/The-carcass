"""Run the live Carcass station page on your own server, outside claude.ai.

The station page (live/carcass-live.html) is written for the claude.ai artifact runtime:
window.claude.use("db" | "sample" | "mcp" | "downloads" | "user"). This module serves the page
with static/station-runtime.js, a stand-in for that runtime, plus the endpoints it calls:

- a document store (the page's shared database), one per workspace, in SQLite
- a model proxy: the browser runs each agent's tool loop; this server holds the Anthropic key,
  picks the model for the requested tier and applies the same daily caps and credits as the
  rest of Carcass
- web search (Claude's web search tool) and page reading, standing in for the TinyFish connector

Inside claude.ai the real runtime exists and the stand-in does nothing.
"""

import asyncio
import ipaddress
import json
import os
import re
import socket
import zlib
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import anthropic
import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse

from . import config, db, runtime

router = APIRouter()

# CARCASS_LIVE_PAGE points the station at a built test copy of the page (tools/build_live.py --out ...)
LIVE_PAGE = Path(os.environ.get("CARCASS_LIVE_PAGE") or Path(__file__).resolve().parent.parent / "live" / "carcass-live.html")
RUNTIME_JS = Path(__file__).parent / "static" / "station-runtime.js"

TIER_MODELS = {
    "quick": os.environ.get("CARCASS_STATION_QUICK", "claude-haiku-5-5"),
    "default": os.environ.get("CARCASS_STATION_DEFAULT", "claude-sonnet-5-5"),
    "complex": os.environ.get("CARCASS_STATION_COMPLEX", "claude-opus-5-5"),
}
SEARCH_MODEL = os.environ.get("CARCASS_STATION_SEARCH_MODEL", "claude-sonnet-5-5")
MAX_DOC_BYTES = 256 * 1024          # same per-document limit as claude.ai, so pages behave the same
MAX_DOCS = int(os.environ.get("CARCASS_STATION_MAX_DOCS", "20000"))
MAX_BODY_BYTES = 24 * 1024 * 1024   # room for a few pictures resent each tool round
MAX_FETCH_BYTES = 3 * 1024 * 1024
NAME = re.compile(r"^[A-Za-z0-9_\-]{1,128}$")


def err(status: int, code: str, message: str, **extra) -> HTTPException:
    return HTTPException(status, detail={"code": code, "message": message, **extra})


def ws_dep(x_token: str = Header(default="")) -> dict:
    from .app import workspace  # imported here because app.py includes this router

    return workspace(x_token)


WS = Depends(ws_dep)


def sampling_ready() -> bool:
    if config.DRY_RUN:
        return False
    return config.PROVIDER == "local" or bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))


def web_ready() -> bool:
    return sampling_ready() and config.PROVIDER == "anthropic" and not config.OFFLINE


_CLIENT = None


def client():
    global _CLIENT
    if _CLIENT is None:
        from .scheduler import make_client

        _CLIENT = make_client()
    return _CLIENT


# ---- the page --------------------------------------------------------------

SHELL_HEAD = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
              '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
              '<meta name="theme-color" content="#0a0c10"><title>Carcass</title>'
              '<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/apple-touch-icon.png">'
              '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">'
              '<style>[hidden]{display:none!important}body{margin:0}</style>'
              '<script src="/station/runtime.js"></script></head><body>\n')


@router.get("/station", response_class=HTMLResponse)
def station_page():
    if db.setup_pending():
        return RedirectResponse("/setup")
    if not LIVE_PAGE.exists():
        raise HTTPException(404, "The station page (live/carcass-live.html) isn't on this server.")
    page = LIVE_PAGE.read_text("utf-8")
    return HTMLResponse(SHELL_HEAD + page + "\n</body></html>", headers={"Cache-Control": "no-cache"})


@router.get("/station/runtime.js")
def station_runtime():
    return FileResponse(RUNTIME_JS, media_type="text/javascript", headers={"Cache-Control": "no-cache"})


@router.get("/api/station/info")
def info(ws: dict = WS):
    return {
        "workspace": ws["name"], "workspaceId": ws["id"], "owner": bool(ws["is_owner"]), "canWrite": True,
        "sample": sampling_ready(), "web": web_ready(), "fetch": not config.OFFLINE,
        "images": sampling_ready() and config.PROVIDER == "anthropic",   # pictures go to Claude only
        "maxRounds": config.MAX_TOOL_TURNS_PER_RUN,
    }


# ---- document store ----------------------------------------------------------

def _names(*parts: str) -> None:
    for p in parts:
        if not NAME.match(p or ""):
            raise err(400, "invalid_argument", "Collection and document ids use letters, digits, - and _ (up to 128).")


def _depth(v, d=0) -> int:
    if isinstance(v, dict):
        return max([_depth(x, d + 1) for x in v.values()] or [d + 1])
    if isinstance(v, list):
        return max([_depth(x, d + 1) for x in v] or [d + 1])
    return d


def _encode(data) -> str:
    if not isinstance(data, dict):
        raise err(400, "invalid_argument", "A document must be an object.")
    body = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
    if len(body.encode()) > MAX_DOC_BYTES:
        raise err(400, "invalid_argument", "A document can be at most 256 KiB.")
    if _depth(data) > 32:
        raise err(400, "invalid_argument", "A document can be at most 32 levels deep.")
    return body


def _merge(old: dict, patch: dict) -> dict:
    out = dict(old)
    for k, v in patch.items():
        out[k] = _merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def _next_seq(c) -> int:
    return (c.execute("SELECT COALESCE(MAX(seq), 0) FROM station_docs").fetchone()[0] or 0) + 1


def _current(c, ws_id: int, col: str, doc_id: str):
    r = c.execute("SELECT data FROM station_docs WHERE workspace_id=? AND collection=? AND doc_id=?",
                  (ws_id, col, doc_id)).fetchone()
    return None if not r or r[0] is None else json.loads(r[0])


def _store(c, ws_id: int, col: str, doc_id: str, body: str | None) -> int:
    seq = _next_seq(c)
    c.execute("""INSERT INTO station_docs (workspace_id, collection, doc_id, data, seq, updated_at)
                 VALUES (?,?,?,?,?,?)
                 ON CONFLICT(workspace_id, collection, doc_id)
                 DO UPDATE SET data=excluded.data, seq=excluded.seq, updated_at=excluded.updated_at""",
              (ws_id, col, doc_id, body, seq, db.now()))
    return seq


async def _json(request: Request):
    raw = await request.body()
    if len(raw) > MAX_BODY_BYTES:
        raise err(413, "invalid_argument", "That request is too large.")
    try:
        return json.loads(raw or b"{}")
    except ValueError:
        raise err(400, "invalid_argument", "The request body isn't valid JSON.")


@router.get("/api/station/changes")
def changes(since: int = 0, ws: dict = WS):
    found = db.rows("""SELECT collection, doc_id, data, seq FROM station_docs
                       WHERE workspace_id=? AND seq>? ORDER BY seq LIMIT 2000""", (ws["id"], since))
    out, size, last, more = [], 0, since, len(found) == 2000
    for r in found:
        last = r["seq"]
        if since == 0 and r["data"] is None:
            continue  # first load: deleted documents don't matter
        out.append({"c": r["collection"], "id": r["doc_id"], "data": json.loads(r["data"]) if r["data"] else None})
        size += len(r["data"] or "")
        if size > 4_000_000:
            more = True
            break
    return {"seq": last, "changes": out, "more": more}


@router.get("/api/station/docs/{col}/{doc_id}")
def get_doc(col: str, doc_id: str, ws: dict = WS):
    _names(col, doc_id)
    with db.tx() as c:
        return {"data": _current(c, ws["id"], col, doc_id)}


@router.put("/api/station/docs/{col}/{doc_id}")
async def set_doc(col: str, doc_id: str, request: Request, ws: dict = WS):
    _names(col, doc_id)
    data = (await _json(request)).get("data")
    body = _encode(data)
    with db.tx() as c:
        if _current(c, ws["id"], col, doc_id) is None:
            n = c.execute("SELECT COUNT(*) FROM station_docs WHERE workspace_id=? AND data IS NOT NULL",
                          (ws["id"],)).fetchone()[0]
            if n >= MAX_DOCS:
                raise err(400, "quota_exceeded", f"This station holds the maximum of {MAX_DOCS} documents. Delete some first.")
        seq = _store(c, ws["id"], col, doc_id, body)
    return {"seq": seq}


@router.patch("/api/station/docs/{col}/{doc_id}")
async def update_doc(col: str, doc_id: str, request: Request, ws: dict = WS):
    _names(col, doc_id)
    patch = (await _json(request)).get("data")
    if not isinstance(patch, dict):
        raise err(400, "invalid_argument", "An update must be an object.")
    with db.tx() as c:
        old = _current(c, ws["id"], col, doc_id)
        if old is None:
            raise err(400, "invalid_argument", "update needs an existing document; use set to create one.")
        merged = _merge(old, patch)
        seq = _store(c, ws["id"], col, doc_id, _encode(merged))
    return {"seq": seq, "data": merged}


@router.delete("/api/station/docs/{col}/{doc_id}")
def delete_doc(col: str, doc_id: str, ws: dict = WS):
    _names(col, doc_id)
    with db.tx() as c:
        if _current(c, ws["id"], col, doc_id) is None:
            return {"seq": 0}
        return {"seq": _store(c, ws["id"], col, doc_id, None)}


# ---- model proxy --------------------------------------------------------------

def _budget(ws: dict) -> None:
    why = None
    if db.spent_today() >= config.PLATFORM_DAILY_CAP_USD:
        why = "The server's daily AI budget is used up."
    elif db.spent_today(ws["id"]) >= config.DAILY_SPEND_CAP_USD:
        why = "Today's AI budget for this workspace is used up."
    elif not ws["is_owner"] and db.credits(ws["id"]) <= 0:
        why = "This workspace is out of credits."
    if why:
        raise err(429, "rate_limited", why, reason="usage_limit")


def _charge(ws: dict, cost: float, note: str) -> None:
    owed = 0 if ws["is_owner"] else config.usage_credits(cost)
    if owed:
        db.charge_usage(ws["id"], owed)
    db.log_money(ws["id"], "model_cost", cost, note, credits=-owed)


def _plain(v):
    """SDK objects (or the local model's namespaces) -> JSON-ready dicts, as the API sent them."""
    if hasattr(v, "to_dict"):
        return v.to_dict(mode="json")
    if isinstance(v, list):
        return [_plain(x) for x in v]
    if isinstance(v, dict):
        return {k: _plain(x) for k, x in v.items()}
    if hasattr(v, "__dict__"):
        return {k: _plain(x) for k, x in vars(v).items() if x is not None}
    return v


IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp", "image/gif")
MAX_IMAGES = 20


def _clean_block(b):
    """A user turn's block: text, a tool result, or a base64 picture (files the owner gave the crew)."""
    if not isinstance(b, dict):
        raise err(400, "invalid_argument", "Unknown content block.")
    if b.get("type") == "image":
        src = b.get("source") or {}
        if src.get("type") != "base64" or src.get("media_type") not in IMAGE_TYPES or not isinstance(src.get("data"), str):
            raise err(400, "invalid_argument", "Pictures must be base64 JPEG, PNG, WebP or GIF.")
        if len(src["data"]) > 7_000_000:
            raise err(400, "invalid_argument", "A picture is too large.")
        return {"type": "image", "source": {"type": "base64", "media_type": src["media_type"], "data": src["data"]}}
    return b


def _clean_messages(messages) -> list:
    if not isinstance(messages, list) or not messages:
        raise err(400, "invalid_argument", "messages must be a non-empty list.")
    out = []
    for m in messages:
        if not isinstance(m, dict) or m.get("role") not in ("user", "assistant"):
            raise err(400, "invalid_argument", "Each message needs role user or assistant.")
        content = m.get("content")
        if isinstance(content, list) and m["role"] == "assistant":
            # After a refusal fallback, thinking from before the last fallback marker is not sent back.
            marks = [i for i, b in enumerate(content) if isinstance(b, dict) and b.get("type") == "fallback"]
            if marks:
                content = [b for i, b in enumerate(content)
                           if i >= marks[-1] or not (isinstance(b, dict) and b.get("type") in ("thinking", "redacted_thinking"))]
        if isinstance(content, list) and m["role"] == "user":
            content = [_clean_block(b) for b in content]
        out.append({"role": m["role"], "content": content})
    images = sum(1 for m in out if isinstance(m["content"], list) for b in m["content"] if isinstance(b, dict) and b.get("type") == "image")
    if images > MAX_IMAGES:
        raise err(400, "invalid_argument", f"At most {MAX_IMAGES} pictures per call.")
    if out[0]["role"] != "user":
        raise err(400, "invalid_argument", "The conversation must start with a user message.")
    return out


def _clean_tools(tools) -> list:
    out = []
    for t in (tools or [])[:128]:
        if not isinstance(t, dict) or not NAME.match(str(t.get("name", ""))):
            raise err(400, "invalid_argument", "Each tool needs a name of letters, digits, - and _.")
        schema = t.get("input_schema") if isinstance(t.get("input_schema"), dict) else {"type": "object", "properties": {}}
        out.append({"name": t["name"], "description": str(t.get("description", ""))[:4096], "input_schema": schema})
    return out  # only plain page tools: no server tools can be smuggled in


def _api_error(e: Exception) -> HTTPException:
    from .local_llm import LocalModelError

    if isinstance(e, LocalModelError):   # a model on this machine: say exactly what went wrong
        return err(502, "upstream_error", f"The local model failed: {str(e)[:400]}")
    if isinstance(e, anthropic.RateLimitError):
        return err(429, "rate_limited", "The AI provider is rate limiting this server. Try again shortly.")
    if isinstance(e, anthropic.BadRequestError) and "too long" in str(e).lower():
        return err(413, "prompt_too_large", "The job was too big for one run.")
    if isinstance(e, (anthropic.AuthenticationError, anthropic.PermissionDeniedError)):
        return err(502, "upstream_error", "The server's Anthropic API key was rejected.")
    if isinstance(e, anthropic.APIStatusError):
        return err(502, "upstream_error", f"The AI provider answered {e.status_code}.")
    return err(502, "upstream_error", "Couldn't reach the AI provider.")


@router.post("/api/station/messages")
async def messages(request: Request, ws: dict = WS):
    if not sampling_ready():
        raise err(503, "sampling_disabled", "This server has no Anthropic API key (set ANTHROPIC_API_KEY).")
    body = await _json(request)
    tier = body.get("tier") if body.get("tier") in TIER_MODELS else "default"
    tier = config.plan_brain(ws.get("plan", ""), tier)   # a subscription plan caps the brain
    effort = body.get("effort") if body.get("effort") in ("low", "medium", "high") else None
    msgs, tools = _clean_messages(body.get("messages")), _clean_tools(body.get("tools"))
    _budget(ws)
    cl = client()
    local = getattr(cl, "provider", "anthropic") != "anthropic"
    model = config.LOCAL_MODEL if local else TIER_MODELS[tier]
    kwargs: dict = {"model": model, "max_tokens": 16000, "messages": msgs}
    if tools:
        kwargs["tools"] = tools
        if body.get("final"):
            kwargs["tool_choice"] = {"type": "none"}  # last round: the answer, no more tools
    if not local:
        if effort:
            kwargs["output_config"] = {"effort": effort}
        if "haiku" not in model:  # Haiku has no server-side refusal fallback
            kwargs.update(betas=["server-side-fallback-2026-07-01"], fallbacks="default")
    try:
        resp = await cl.beta.messages.create(**kwargs)
    except Exception as e:  # noqa: BLE001 - every provider failure maps to a page error code
        raise _api_error(e)
    _charge(ws, runtime.usage_cost(model, resp.usage, free=local), f"Station {tier} call")
    d = _plain(resp)
    return {"content": d.get("content") or [], "stop_reason": d.get("stop_reason"), "model": d.get("model")}


# ---- web: search and page reading -------------------------------------------------

def _g(o, k, default=None):
    return o.get(k, default) if isinstance(o, dict) else getattr(o, k, default)


@router.post("/api/station/web/search")
async def web_search(request: Request, ws: dict = WS):
    if not web_ready():
        raise err(503, "server_not_connected", "Web search needs an Anthropic API key and is off in offline mode.")
    body = await _json(request)
    q = str(body.get("query") or "").strip()[:400]
    if not q:
        raise err(400, "tool_error", "Give a search query.")
    _budget(ws)
    tool = {"type": "web_search_20260209", "name": "web_search", "max_uses": 1, "allowed_callers": ["direct"]}
    domains = [d.strip() for d in str(body.get("include_domains") or "").split(",") if d.strip()]
    if domains:
        tool["allowed_domains"] = domains[:64]
    try:
        resp = await client().beta.messages.create(
            model=SEARCH_MODEL, max_tokens=2000, tools=[tool], output_config={"effort": "low"},
            messages=[{"role": "user", "content": f"Search the web once for: {q}\n\nThen list the useful results, one "
                       "per line, exactly as: URL | one sentence on what that page says about the search. No other text."}])
    except Exception as e:  # noqa: BLE001
        raise _api_error(e)
    _charge(ws, runtime.usage_cost(SEARCH_MODEL, resp.usage), "Station web search")
    results, notes = [], {}
    for block in resp.content:
        if _g(block, "type") == "web_search_tool_result" and isinstance(_g(block, "content"), list):
            results += [{"title": _g(r, "title") or "", "url": _g(r, "url") or "", "page_age": _g(r, "page_age")}
                        for r in _g(block, "content")]
        if _g(block, "type") == "text":
            for line in (_g(block, "text") or "").splitlines():
                if "|" in line:
                    u, s = line.split("|", 1)
                    notes[u.strip().strip("<>")] = s.strip()
    for r in results:
        r["snippet"] = notes.get(r["url"], "")
    return {"results": [r for r in results if r["url"]][:10]}


class Blocked(Exception):
    pass


def public_host(host: str, port: int) -> None:
    """Refuse hosts that resolve to private, loopback, link-local or other non-public addresses."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror:
        raise Blocked(f"Couldn't find {host}.")
    for *_, addr in infos:
        ip = ipaddress.ip_address(addr[0].split("%")[0])
        if ip.version == 6 and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        if not ip.is_global or ip.is_multicast:
            raise Blocked("That address is on a private network.")


class _Text(HTMLParser):
    SKIP = {"script", "style", "noscript", "template", "svg", "iframe", "canvas", "head", "object"}
    BLOCK = {"p", "div", "section", "article", "main", "header", "footer", "aside", "nav", "tr", "table",
             "ul", "ol", "blockquote", "pre", "form", "figure", "figcaption", "dl", "dt", "dd", "br", "hr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.skip, self.title, self.in_title = [], 0, "", False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self.in_title = True
        elif tag == "body":
            self.skip = 0  # a page that never closes <head>
        elif tag in self.SKIP:
            self.skip += 1
        elif not self.skip:
            if re.fullmatch(r"h[1-6]", tag):
                self.out.append("\n\n" + "#" * int(tag[1]) + " ")
            elif tag == "li":
                self.out.append("\n- ")
            elif tag in self.BLOCK:
                self.out.append("\n")

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        elif tag in self.SKIP:
            self.skip = max(0, self.skip - 1)
        elif not self.skip and (tag in self.BLOCK or re.fullmatch(r"h[1-6]", tag)):
            self.out.append("\n")

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        elif not self.skip:
            self.out.append(data)


def html_to_text(html: str) -> tuple[str, str]:
    p = _Text()
    p.feed(html)
    text = re.sub(r"[ \t\r\f\v]+", " ", "".join(p.out))
    text = "\n".join(line.strip() for line in text.splitlines())
    return p.title.strip(), re.sub(r"\n{3,}", "\n\n", text).strip()


async def fetch_page(url: str) -> dict:
    current = url
    async with httpx.AsyncClient(timeout=20, follow_redirects=False, trust_env=False,
                                 headers={"User-Agent": "Mozilla/5.0 (compatible; CarcassStation/1.0)",
                                          "Accept": "text/html,text/plain,application/json;q=0.9,*/*;q=0.5",
                                          "Accept-Encoding": "gzip, deflate"}) as http:
        for _ in range(6):
            parts = urlsplit(current)
            if parts.scheme not in ("http", "https") or not parts.hostname:
                raise Blocked("Only http and https links can be read.")
            if parts.username or parts.password:
                raise Blocked("Links with a username or password can't be read.")
            await asyncio.to_thread(public_host, parts.hostname, parts.port or (443 if parts.scheme == "https" else 80))
            async with http.stream("GET", current) as resp:
                if resp.status_code in (301, 302, 303, 307, 308) and resp.headers.get("location"):
                    current = urljoin(current, resp.headers["location"])
                    continue
                if resp.status_code >= 400:
                    raise Blocked(f"The site answered {resp.status_code}.")
                raw = bytearray()
                async for chunk in resp.aiter_raw():
                    raw += chunk
                    if len(raw) > MAX_FETCH_BYTES:
                        break
                enc = resp.headers.get("content-encoding", "").lower()
                data = bytes(raw)
                if enc in ("gzip", "deflate"):
                    try:
                        data = zlib.decompressobj(zlib.MAX_WBITS | 32).decompress(data, 8 * MAX_FETCH_BYTES)
                    except zlib.error:
                        raise Blocked("The page couldn't be decompressed.")
                ctype = resp.headers.get("content-type", "").lower()
                m = re.search(r"charset=([\w\-]+)", ctype)
                text = data.decode(m.group(1) if m else "utf-8", errors="replace")
                if "html" in ctype or (not ctype and "<html" in text[:2000].lower()):
                    title, text = html_to_text(text)
                elif ctype.startswith("text/") or "json" in ctype or "xml" in ctype:
                    title = ""
                else:
                    raise Blocked(f"That file type ({ctype.split(';')[0] or 'unknown'}) can't be read as text.")
                return {"url": url, "final_url": current, "title": title, "text": text[:400_000]}
    raise Blocked("Too many redirects.")


@router.post("/api/station/web/fetch")
async def web_fetch(request: Request, ws: dict = WS):
    if config.OFFLINE:
        raise err(503, "server_not_connected", "Page reading is off in offline mode.")
    body = await _json(request)
    urls = [str(u) for u in (body.get("urls") or [])][:5]
    if not urls:
        raise err(400, "tool_error", "Give at least one url.")
    results, errors = [], []
    for u in urls:
        try:
            results.append(await fetch_page(u))
        except Blocked as e:
            errors.append({"url": u, "message": str(e)})
        except (httpx.HTTPError, LookupError, ValueError) as e:
            errors.append({"url": u, "message": f"Couldn't load the page ({type(e).__name__})."})
    return {"results": results, "errors": errors}
