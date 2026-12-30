// 42-trade-tools.js: what Trader can do. Everything here reads, except prepare_trade, which writes a ticket for the owner to
// look over. There is no tool here that places, closes, changes or cancels anything, and there must never be one.
const CX = window.CX = window.CX || {};
const K = CX.core, TR = CX.trade, { str, text } = K;
const P = (props, required = Object.keys(props)) => ({ type: "object", properties: props, required }), S = d => ({ type: "string", description: d }), N = d => ({ type: "number", description: d });
// plug: the platform. box: {limits(), addTicket(t)}. onTicket(id) tells the job which ticket it made.
CX.traderTools = (plug, box, job, onTicket) => ({ tools: first => {
  const ask = async fn => { if (!plug) throw new Error("No trading platform is connected."); try { return JSON.stringify(await fn()); } catch (e) { throw new Error(e?.say || e?.message || "Your platform didn't answer."); } };
  return [
    { name: "find_market", description: "Search the markets this platform offers. Only these can be traded.", inputSchema: P({ search: S("a name or symbol, such as gold or BTC; empty for all") }), execute: a => ask(async () => { if (plug.search) return (await plug.search(str(a.search, 40))).slice(0, 60); const q = str(a.search, 40).toLowerCase(), m = await plug.markets(); return m.filter(x => !q || `${x.symbol} ${x.name} ${x.kind}`.toLowerCase().includes(q)).slice(0, 60); }) },
    { name: "read_market", description: "The live price and recent movement of one market, in numbers.", inputSchema: P({ symbol: S("exact symbol from find_market"), interval: { type: "string", enum: ["15m", "1h", "4h", "1d"] } }), execute: a => ask(async () => { const [q, c] = await Promise.all([plug.quote(str(a.symbol, 24)), plug.candles(str(a.symbol, 24), a.interval || "1h", 200)]); return { now: q, candles: TR.read(c) }; }) },
    { name: "my_account", description: "The owner's balance, open trades, waiting orders and own limits.", inputSchema: P({}), execute: () => ask(async () => { const [account, open, waiting, limits] = await Promise.all([plug.account(), plug.positions(), plug.orders().catch(() => "couldn't be read"), box.limits()]); return { account, open, waiting, ownLimits: limits }; }) },
    { name: "my_past_trades", description: "The owner's last closed trades.", inputSchema: P({ how_many: N("up to 100") }, []), execute: a => ask(() => plug.closed(Math.min(100, Math.max(1, Number(a.how_many) || 30)))) },
    ...(plug?.looks ? [] : [{ name: "prepare_trade", description: "Fill in a ticket for the owner to look over. This does not place anything. It is checked against their account and limits first.", inputSchema: P({ symbol: S("exact symbol"), side: { type: "string", enum: plug?.drafts ? ["buy"] : ["buy", "sell"] }, ...(plug?.lots ? { lots: N(plug.unit ? "how many whole shares" : "size in lots") } : { margin: N("dollars they put up"), leverage: N("whole number") }), stop: N("price where it closes if wrong"), target: N("price where it closes if right"), why: S("the reason, in plain words"), against: S("the case against it, in plain words") }, ["symbol", "side", ...(plug?.lots ? ["lots"] : ["margin", "leverage"]), "stop", "why", "against"]),
      execute: a => ask(async () => { first(); if (text(a.against).length < 15) throw new Error("Give the case against it too.");
        const t = TR.ticket(a), [markets, q0, account, positions, closed, limits] = await Promise.all([plug.markets(), plug.quote(t.symbol), plug.account(), plug.positions(), plug.closed(100), box.limits()]);
        const market = TR.market(markets, t.symbol), q = { price: TR.at(q0, t.side) }; if (market) t.symbol = market.symbol;
        const c = TR.check(t, { market, price: q.price, account, positions, limits, lostToday: TR.lostToday(closed, positions) });
        if (!c.ok) return { prepared: false, problems: c.problems };
        const id = await box.addTicket({ ...t, why: text(a.why, 900), against: text(a.against, 900), at: q.price, jobId: job.id, by: "Trader", plat: plug.id }); onTicket(id);
        return { prepared: true, note: "The ticket is waiting for the owner. Nothing has been placed.", inWords: TR.words(c), warnings: c.warnings }; }) }]),
  ];
} });
