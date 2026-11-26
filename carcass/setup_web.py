"""First-visit setup: pick the owner's password and paste the AI key in the browser.

Only on an instance started with CARCASS_SETUP=1 and no CARCASS_OWNER_TOKEN (the Cloudflare
Worker does this when no owner secret is set), and only until the first visitor claims it.
After that /setup is closed for good; setting CARCASS_OWNER_TOKEN later replaces the password.
"""

import asyncio
import os

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from . import backup, db
from .station import WS

router = APIRouter()

PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Set up Carcass</title>
<style>
:root { color-scheme: dark; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0b0e13; color: #eef1f4;
  font: 16px/1.5 system-ui, -apple-system, Segoe UI, sans-serif; padding: 16px; box-sizing: border-box; }
form { width: min(440px, 100%); display: grid; gap: 14px; background: #14181d; border: 1px solid #252c35;
  border-radius: 14px; padding: 22px; }
h1 { margin: 0; font-size: 22px; } p { margin: 0; color: #97a1ad; font-size: 14px; }
label { display: grid; gap: 6px; font-size: 14px; }
input { font: inherit; font-size: 16px; padding: 11px 12px; border-radius: 9px; border: 1px solid #2f3747;
  background: #0c0f15; color: inherit; }
button { font: 600 16px system-ui, sans-serif; padding: 12px; border: 0; border-radius: 9px; background: #f0a14a;
  color: #111; cursor: pointer; } button:disabled { opacity: .6; }
#msg { min-height: 1.2em; font-size: 14px; color: #ff8a7a; } small { color: #97a1ad; }
</style></head><body>
<form id="f">
  <h1>Set up your Carcass</h1>
  <p>One time only. The first person to finish this owns the station, so do it now.</p>
  <label>Owner password <small>(10+ characters; this is how you sign in)</small>
    <input id="pw" type="password" autocomplete="new-password" minlength="10" required></label>
  <label>Type it again <input id="pw2" type="password" autocomplete="new-password" minlength="10" required></label>
  <label>Anthropic API key <small>(from console.anthropic.com; starts with sk-ant-. You can add it later.)</small>
    <input id="key" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-..."></label>
  <div id="msg" role="status"></div>
  <button id="go">Finish setup</button>
</form>
<script>
const f = document.getElementById("f"), msg = document.getElementById("msg"), go = document.getElementById("go");
f.addEventListener("submit", async e => {
  e.preventDefault(); msg.textContent = "";
  const pw = document.getElementById("pw").value, pw2 = document.getElementById("pw2").value, key = document.getElementById("key").value.trim();
  if (pw.length < 10) { msg.textContent = "Use at least 10 characters."; return; }
  if (pw !== pw2) { msg.textContent = "The two passwords don't match."; return; }
  go.disabled = true; go.textContent = "Setting up…";
  try {
    const r = await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw, anthropic_key: key }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.detail || "Setup failed.");
    try { localStorage.setItem("carcass.station.token", pw); } catch {}
    location.replace("/station");
  } catch (err) { msg.textContent = err.message; go.disabled = false; go.textContent = "Finish setup"; }
});
</script></body></html>"""


def _check_key(key: str) -> str:
    key = (key or "").strip()
    if key and (len(key) < 20 or len(key) > 300 or any(ch.isspace() for ch in key)):
        raise HTTPException(400, "That doesn't look like an API key. Copy it again from console.anthropic.com.")
    return key


def _save_key(key: str) -> None:
    db.set_setting("anthropic_api_key", key)
    os.environ["ANTHROPIC_API_KEY"] = key


@router.get("/setup")
def setup_page():
    if not db.setup_pending():
        return RedirectResponse("/station")
    return HTMLResponse(PAGE, headers={"Cache-Control": "no-store"})


@router.post("/api/setup")
async def setup(request: Request):
    body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    password = str(body.get("password") or "")
    if len(password) < 10 or len(password) > 200:
        raise HTTPException(400, "Use a password of 10 to 200 characters.")
    key = _check_key(str(body.get("anthropic_key") or ""))
    if not db.claim_owner(password):
        raise HTTPException(409, "This station is already set up. Sign in instead.")
    if key:
        _save_key(key)
    db.post(db.owner_workspace()["id"], "system", "Station set up. Welcome to your new home.")
    asyncio.get_running_loop().run_in_executor(None, backup.snapshot)   # keep the new password safe at once
    return {"ok": True, "ai": bool(key)}


@router.post("/api/setup/key")
async def change_key(request: Request, ws: dict = WS):
    """The owner adds or replaces the Anthropic key later (from Search: "AI key")."""
    if not ws["is_owner"]:
        raise HTTPException(403, "Only the owner can change the AI key.")
    body = await request.json()
    key = _check_key(str(body.get("anthropic_key") or ""))
    if not key:
        raise HTTPException(400, "Paste the key.")
    _save_key(key)
    asyncio.get_running_loop().run_in_executor(None, backup.snapshot)
    return {"ok": True}
