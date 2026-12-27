/*
 * The factory's fixed rules, in two lanes. See trading/README.md.
 *   fast: ride the runs and buy the dips on 5- and 15-minute candles.
 *   slow: go with a coin's big moves, up or down, on 4-hour candles, and hold on for days.
 *
 * None of them is ever tuned: each is one rule in Vembit's own wording (rules.js), picked on prices up to November
 * 2025 and then checked on the year after. `year` is how that year went after costs, at the size its lane trades.
 * Only a rule that made money in it (`held`) may get a bot on Vembit. The others are followed with pretend money, to
 * see if that changes.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  if (inNode) require("./rules.js");

  const KINDS = {
    "run-rider": { lane: "fast", name: "Run rider", role: "trend", blurb: "Buys when price breaks out upwards, then holds on for a few hours." },
    "dip-buyer": { lane: "fast", name: "Dip buyer", role: "revert", blurb: "Buys a sharp drop while the longer trend is still up." },
    "slow-trend": { lane: "slow", name: "Slow trend", role: "trend", blurb: "Goes with a big move, up or down, and holds on for days." },
  };
  // The desk runs them by name but doesn't list them with the strategies it tunes.
  for (const id of Object.keys(KINDS)) Object.defineProperty(Desk.AGENTS, id, { enumerable: false, configurable: true, value: Object.assign({}, Desk.AGENTS["custom-rules"], KINDS[id]) });

  // Vembit's settings for a written rule. maxBars is the time limit in candles, slAtr the stop in ATRs.
  const SETTINGS = { long: "", short: "", exitLong: "", exitShort: "", opposite: false, slAtr: 0, tpAtr: 0, tpR: 0, maxBars: 0, exitHour: -1, atrPeriod: 14 };
  const COIN_RUN = { long: "close > bb_upper(100,3.5) and adx(14) > 25", slAtr: 4, maxBars: 24 };
  const COIN_DIP = { long: "close < bb_lower(70,2.25) and close > ema(200)", slAtr: 4, maxBars: 24 };
  // Two of three averages have to agree on the direction: 10, 30 and 60 days of 4-hour candles. Any speeds near these did about as well.
  const agree = (is) => [[60, 180], [60, 360], [180, 360]].map((pair) => pair.map((n) => `close ${is} sma(${n})`).join(" and ")).join(" or ");
  const SLOW = { long: agree(">"), short: agree("<"), opposite: true };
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
    // years: every year before that one, in %; 2025 ends in November. drop: the worst fall over all of them.
    { id: "slow-trend", symbol: "BTCUSD", timeframe: "4h", held: true, year: year(22.9, 74, 10.2), drop: 44, params: SLOW,
      years: [[2018, 10], [2019, 49.4], [2020, 84.6], [2021, 25.8], [2022, 10.5], [2023, 27.8], [2024, 24.1], [2025, 4.4]] },
    { id: "slow-trend", symbol: "ETHUSD", timeframe: "4h", held: true, year: year(24.1, 77, 12.3), drop: 41, params: SLOW,
      years: [[2018, 51.8], [2019, 47.9], [2020, 86.6], [2021, 64.5], [2022, 9.4], [2023, 9.8], [2024, 28.9], [2025, 49.4]] },
    { id: "slow-trend", symbol: "SOLUSD", timeframe: "4h", held: true, year: year(6.6, 114, 26.7), drop: 42, params: SLOW,
      years: [[2020, -36.8], [2021, 816.6], [2022, 35.3], [2023, 164.1], [2024, 5.7], [2025, 29.7]] }, // from August 2020
  ].map((r) => Object.assign(r, { templateId: r.id, lane: KINDS[r.id].lane, params: Object.assign({}, SETTINGS, r.params) }));

  // Which fixed rule this is: one of the factory's own ideas, or a bot on Vembit running the same rule. Otherwise null.
  const of = (b) => RECIPES.find((r) => r.symbol === (b.slug || b.symbol) && r.timeframe === b.timeframe &&
    (b.templateId === r.id || (b.templateId === "custom-rules" && !!b.params && b.params.long === r.params.long && (b.params.short || "") === r.params.short))) || null;
  // How Vembit wants it: every fixed rule is one of its custom rules.
  const forVembit = (c) => { const r = of(c); return r ? { templateId: "custom-rules", params: r.params } : { templateId: c.templateId, params: c.params }; };

  const Fast = { RECIPES, KINDS, of, forVembit };
  if (inNode) module.exports = Fast;
  else root.Fast = Fast;
})(typeof self !== "undefined" ? self : this);
