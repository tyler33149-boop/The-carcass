"""A second model backend: any OpenAI-compatible server running on your own machine.

Carcass talks to Claude by default. Point it at a local model server instead and the whole
ecosystem runs with no internet at all: same agents, same board, same tools, no API bill.

    CARCASS_OFFLINE=1
    CARCASS_LOCAL_BASE_URL=http://127.0.0.1:11434/v1
    CARCASS_LOCAL_MODEL=<whatever your server has pulled>

The runtime expects the shape the Anthropic SDK returns, so this module translates: it sends an
OpenAI chat-completions request and hands back content blocks, a stop_reason and usage. Nothing
else in the app needs to know which model answered.
"""

import json
from types import SimpleNamespace as NS
from urllib.parse import urlparse

import httpx

from . import config


class LocalModelError(RuntimeError):
    """The local model server is missing, unreachable, or answered with something unusable."""


def _get(block, key, default=None):
    if isinstance(block, dict):
        return block.get(key, default)
    return getattr(block, key, default)


def _system_text(system) -> str:
    if isinstance(system, str):
        return system
    return "\n\n".join(_get(b, "text", "") for b in system or [])


def _to_openai(messages) -> list[dict]:
    """Anthropic-shaped history (content blocks) -> OpenAI chat messages."""
    out: list[dict] = []
    for m in messages:
        content = m["content"]
        if isinstance(content, str):
            out.append({"role": m["role"], "content": content})
            continue
        if m["role"] == "assistant":
            text, calls = [], []
            for b in content:
                kind = _get(b, "type")
                if kind == "text":
                    text.append(_get(b, "text", ""))
                elif kind == "tool_use":
                    calls.append({
                        "id": _get(b, "id"),
                        "type": "function",
                        "function": {"name": _get(b, "name"),
                                     "arguments": json.dumps(_get(b, "input") or {})},
                    })
            msg = {"role": "assistant", "content": "".join(text)}
            if calls:
                msg["tool_calls"] = calls
            out.append(msg)
            continue
        for b in content:
            kind = _get(b, "type")
            if kind == "tool_result":
                body = _get(b, "content", "")
                out.append({"role": "tool", "tool_call_id": _get(b, "tool_use_id"),
                            "content": body if isinstance(body, str) else json.dumps(body)})
            elif kind == "text":
                out.append({"role": "user", "content": _get(b, "text", "")})
    return out


def _to_openai_tools(tools) -> list[dict]:
    out = []
    for t in tools or []:
        if t.get("input_schema") is None:
            continue  # Anthropic server tools (web search/fetch) have no local equivalent
        out.append({"type": "function", "function": {
            "name": t["name"],
            "description": t.get("description", ""),
            "parameters": t["input_schema"],
        }})
    return out


class LocalMessages:
    def __init__(self, client: "LocalClient"):
        self._client = client

    async def create(self, *, model=None, max_tokens=4096, system=None, tools=None,
                     messages=None, **_ignored):
        payload = {
            "model": model or self._client.model,
            "max_tokens": max_tokens,
            "messages": ([{"role": "system", "content": _system_text(system)}] if system else [])
                        + _to_openai(messages or []),
        }
        fn_tools = _to_openai_tools(tools)
        if fn_tools:
            payload["tools"] = fn_tools

        data = await self._client.post("/chat/completions", payload)
        try:
            choice = data["choices"][0]
        except (KeyError, IndexError):
            raise LocalModelError(f"Unusable reply from the local model: {str(data)[:300]}")

        message = choice.get("message") or {}
        blocks = []
        if message.get("content"):
            blocks.append(NS(type="text", text=message["content"]))
        for i, call in enumerate(message.get("tool_calls") or []):
            fn = call.get("function") or {}
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {}
            blocks.append(NS(type="tool_use", id=call.get("id") or f"call_{i}",
                             name=fn.get("name"), input=args if isinstance(args, dict) else {}))

        usage = data.get("usage") or {}
        return NS(
            content=blocks,
            stop_reason="tool_use" if any(b.type == "tool_use" for b in blocks) else "end_turn",
            usage=NS(input_tokens=usage.get("prompt_tokens", 0) or 0,
                     output_tokens=usage.get("completion_tokens", 0) or 0,
                     cache_creation_input_tokens=0,
                     cache_read_input_tokens=0,
                     server_tool_use=None),
            model=data.get("model", payload["model"]),
        )


class LocalClient:
    """Stand-in for anthropic.AsyncAnthropic: the runtime only needs .beta.messages.create."""

    provider = "local"

    def __init__(self, base_url=None, model=None, api_key=None, timeout=None, transport=None):
        self.base_url = (base_url or config.LOCAL_BASE_URL).rstrip("/")
        self.model = model or config.LOCAL_MODEL
        self.api_key = api_key if api_key is not None else config.LOCAL_API_KEY
        self.timeout = timeout or config.LOCAL_TIMEOUT
        self._transport = transport
        self.beta = NS(messages=LocalMessages(self))

    async def post(self, path: str, payload: dict) -> dict:
        url = self.base_url + path
        host = urlparse(url).hostname or ""
        if config.OFFLINE and host not in ("127.0.0.1", "localhost", "::1"):
            raise LocalModelError(
                f"CARCASS_OFFLINE=1, but the model endpoint is {host}. Offline mode only talks to "
                "this machine: point CARCASS_LOCAL_BASE_URL at 127.0.0.1."
            )
        headers = {"authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        try:
            async with httpx.AsyncClient(timeout=self.timeout, transport=self._transport) as http:
                reply = await http.post(url, json=payload, headers=headers)
        except httpx.HTTPError as e:
            raise LocalModelError(
                f"No AI server answered at {url} ({e}). Check CARCASS_AI_BASE_URL; for a model on "
                "this machine, start one (for example `ollama serve`) and set CARCASS_AI_MODEL."
            )
        if reply.status_code >= 400:
            raise LocalModelError(f"The AI server returned {reply.status_code}: {reply.text[:300]}")
        return reply.json()
