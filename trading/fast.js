/*
 * The fast lane: bots that ride the runs and buy the dips on 5- and 15-minute candles. See trading/README.md.
 *
 * The factory tunes its other strategies every night. These it never tunes: each is one fixed rule in Vembit's own
 * wording (rules.js), picked on prices up to November 2025 and then checked on the year after. `year` is how that
 * year went after costs, with a fifth of the balance in each trade at 3x. Only a rule that made money in it (`held`)
 * may get a bot on Vembit. The others are followed with pretend money, to see if that changes.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  if (inNode) require("./rules.js");

  const KINDS = {
    "run-rider": { name: "Run rider", role: "trend", blurb: "Buys when price breaks out upwards, then holds on for a few hours." },
    "dip-buyer": { name: "Dip buyer", role: "revert", blurb: "Buys a sharp drop while the longer trend is still up." },
  };
  // The desk runs them by name but doesn't list them with the strategies it tunes.
  for (const id of Object.keys(KINDS)) Object.defineProperty(Desk.AGENTS, id, { enumerable: false, configurable: true, value: Object.assign({}, Desk.AGENTS["custom-rules"], KINDS[id]) });

  // Vembit's settings for a written rule. maxBars is the time limit in candles, slAtr the stop in ATRs.
  const SETTINGS = { long: "", short: "", exitLong: "", exitShort: "", opposite: false, slAtr: 0, tpAtr: 0, tpR: 0, maxBars: 0, exitHour: -1, atrPeriod: 14 };
  const COIN_RUN = { long: "close > bb_upper(100,3.5) and adx(14) > 25", slAtr: 4, maxBars: 24 };
  const COIN_DIP = { long: "close < bb_lower(70,2.25) and close > ema(200)", slAtr: 4, maxBars: 24 };
  const year = (returnPct, trades, maxDrawdownPct) => ({ returnPct, trades, maxDrawdownPct });
  // In the order they get a free place on Vembit.
  const RECIPES = [
    { id: "run-rider", symbol: "XAUUSD", timeframe: "5m", held: true, year: year(9.9, 534, 7), params: { long: "close > bb_upper(20,2.5)", slAtr: 3, maxBars: 96 } },
    { id: "run-rider", symbol: "NAS100", timeframe: "5m", held: true, year: year(7.8, 576, 8.7), params: { long: "close > bb_upper(50,1.5)", slAtr: 6, maxBars: 96 } },
    { id: "run-rider", symbol: "XAUUSD", timeframe: "15m", held: true, year: year(2.5, 63, 4.8), params: { long: "close > bb_upper(150,2.5) and adx(14) > 25", slAtr: 4, maxBars: 32 } },
    { id: "run-rider", symbol: "BTCUSD", timeframe: "15m", year: year(-6.7, 54, 7.5), params: COIN_RUN },
    { id: "run-rider", symbol: "ETHUSD", timeframe: "15m", year: year(-7.6, 72, 10.8), params: COIN_RUN },
    { id: "run-rider", symbol: "SOLUSD", timeframe: "15m", year: year(-14.8, 59, 18.2), params: COIN_RUN },
    { id: "dip-buyer", symbol: "BTCUSD", timeframe: "15m", year: year(-2.9, 22, 4.9), params: COIN_DIP },
    { id: "dip-buyer", symbol: "ETHUSD", timeframe: "15m", year: year(-4.4, 20, 7.3), params: COIN_DIP },
    { id: "dip-buyer", symbol: "SOLUSD", timeframe: "15m", year: year(1.7, 17, 2.9), params: COIN_DIP }, // too few trades to count as proof
  ].map((r) => Object.assign(r, { templateId: r.id, params: Object.assign({}, SETTINGS, r.params) }));

  // Which fast rule this is: one of the factory's own ideas, or a bot on Vembit running the same rule. Otherwise null.
  const of = (b) => RECIPES.find((r) => r.symbol === (b.slug || b.symbol) && r.timeframe === b.timeframe &&
    (b.templateId === r.id || (b.templateId === "custom-rules" && !!b.params && b.params.long === r.params.long && (b.params.short || "") === r.params.short))) || null;
  // How Vembit wants it: every fast rule is one of its custom rules.
  const forVembit = (c) => { const r = of(c); return r ? { templateId: "custom-rules", params: r.params } : { templateId: c.templateId, params: c.params }; };

  const Fast = { RECIPES, KINDS, of, forVembit };
  if (inNode) module.exports = Fast;
  else root.Fast = Fast;
})(typeof self !== "undefined" ? self : this);
