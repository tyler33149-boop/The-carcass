"""Runs the small new page's modules (live/team/) in node, with a stand-in page and a pretend Vembit. No real order is ever placed."""
import json
import pathlib
import shutil
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "team"
NODE = shutil.which("node")

FAKE = r"""
const CX = window.CX, K = CX.core, TR = CX.trade, T = CX.team, W = CX.week, F = CX.files;
const M = { symbol: 'BTCUSD', name: 'Bitcoin', kind: 'crypto', open: true, maxLeverage: 1000, minMargin: 5, maxMargin: 100000 };
const ACC = { equity: 1000, free: 1000, halted: false }, NOW = Date.now();
const good = { symbol: 'BTCUSD', side: 'buy', margin: 100, leverage: 5, stop: 48500, target: 54000 };
const at = x => ({ market: M, price: 50000, account: ACC, positions: [], limits: {}, lostToday: 0, ...x });
// a pretend Vembit behind the same callTool the page uses. how: what happens to open_position
function vembit(how = 'ok', o = {}) {
  const s = { calls: [], pos: [], hist: [], price: 50000, ...o };
  const err = (code, message) => Object.assign(new Error(message || code), { code, retryable: code === 'server_unavailable' });
  const land = i => s.pos.push({ id: 'p' + (s.pos.length + 1), symbol: i.symbol, side: i.side, margin: i.margin, leverage: i.leverage, entry: s.price, sl: i.sl, tp: i.tp, openTime: Date.now() });
  s.mcp = { async callTool(server, tool, i) { s.calls.push([tool, i]); if (server !== 'Vembit') throw err('server_not_found');
    if (s.down) throw err('server_unavailable');
    const R = payload => ({ payload });
    if (tool === 'check_connection') return R({ connected: true, access: 'full trading access', available: 1000, currency: 'USD' });
    if (tool === 'get_account') return R({ cash: 1000, equity: 1000, available: 1000, unrealisedPnl: 0, currency: 'USD' });
    if (tool === 'list_markets') return R({ markets: [{ symbol: 'BTCUSD', name: 'Bitcoin', class: 'crypto', open: true, maxLeverage: 1000, minMargin: 5, maxMargin: 100000 }] });
    if (tool === 'get_ticker') return R(JSON.stringify({ tickers: [{ symbol: 'BTCUSD', price: s.price }] }));
    if (tool === 'list_positions') { if (s.blind) throw err('upstream_error'); return R({ positions: s.pos }); }
    if (tool === 'list_pending_orders') return R({ orders: [] });
    if (tool === 'get_history') { if (s.blind) throw err('upstream_error'); return R({ trades: s.hist }); }
    if (tool === 'open_position') { if (how === 'ok') { land(i); return R({ ok: true }); } if (how === 'no') throw err('tool_error', 'Not enough margin'); if (how === 'lost') { land(i); throw err('server_unavailable'); }
      if (how === 'gone') { s.hist.push({ id: 'h1', symbol: i.symbol, side: i.side, margin: i.margin, leverage: i.leverage, entry: s.price, exit: s.price, pnl: -1, openTime: Date.now(), closeTime: Date.now() }); throw err('upstream_error'); } throw err('server_unavailable'); }
  } };
  s.opens = () => s.calls.filter(c => c[0] === 'open_position'); s.plug = CX.plugs.vembit(s.mcp); return s;
}
const place = async (v, x = {}) => { const saved = []; const r = await TR.place({ plug: v.plug, ticket: good, seen: 50000, limits: { lossPct: 5 }, save: async p => { saved.push(p); }, wait: 1, ...x }); return { r, saved, opens: v.opens() }; };
"""


def run(body: str, extra: str = ""):
    mods = "\n".join("(function () {\n" + p.read_text(encoding="utf-8") + "\n})();" for p in sorted(SRC.glob("*.js")))
    js = ("globalThis.window = globalThis; globalThis.document = { querySelector() { return null; }, addEventListener() {} };\n" + mods + FAKE + extra
          + "\n(async () => {" + body + "})().then(o => process.stdout.write(JSON.stringify(o ?? null))).catch(e => { console.error(e); process.exit(1); });")
    p = subprocess.run([NODE, "-"], input=js, capture_output=True, text=True, timeout=60)
    assert p.returncode == 0, p.stderr[-2000:]
    return json.loads(p.stdout)
