/*
 * Reads Vembit's "Custom Rules" wording and runs it here, so the rule that gets tested is word for word the rule
 * the bot runs. Example: close > bb_upper(150,2.5) and adx(14) > 25
 *
 * Loading this file adds one strategy to the desk, "custom-rules", with Vembit's own settings: long, short,
 * exitLong, exitShort, opposite, slAtr, tpAtr, tpR, maxBars, atrPeriod. The desk can run it by name but doesn't
 * list it, because it does nothing until it's given a rule.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  const I = Desk.ind, MAX = 6; // conditions in one rule, Vembit's limit

  const memo = (x, key, make) => (x.memo[key] !== undefined ? x.memo[key] : (x.memo[key] = make()));
  const band = (x, n, k) => {
    const mid = memo(x, "sma" + n, () => I.sma(x.c, n)), sd = memo(x, "sd" + n, () => I.stdev(x.c, n));
    return mid.map((m, i) => m + k * sd[i]);
  };
  const macd = (x, a) => memo(x, "macd" + a, () => I.macd(x.c, ...a));
  // Every word a rule may use, and how many numbers go in its brackets.
  const WORDS = {
    close: [0, (x) => x.c], open: [0, (x) => x.o], high: [0, (x) => x.h], low: [0, (x) => x.l],
    hour: [0, (x) => x.t.map((t) => new Date(t).getUTCHours())], weekday: [0, (x) => x.t.map((t) => new Date(t).getUTCDay() || 7)],
    ema: [1, (x, a) => I.ema(x.c, a[0])], sma: [1, (x, a) => I.sma(x.c, a[0])], rsi: [1, (x, a) => I.rsi(x.c, a[0])], atr: [1, (x, a) => I.atr(x.h, x.l, x.c, a[0])],
    adx: [1, (x, a) => I.adx(x.h, x.l, x.c, a[0])],
    bb_upper: [2, (x, a) => band(x, a[0], a[1])], bb_mid: [2, (x, a) => band(x, a[0], 0)], bb_lower: [2, (x, a) => band(x, a[0], -a[1])],
    donchian_high: [1, (x, a) => I.donchian(x.h, x.l, a[0]).hi], donchian_low: [1, (x, a) => I.donchian(x.h, x.l, a[0]).lo],
    macd: [3, (x, a) => macd(x, a).line], macd_signal: [3, (x, a) => macd(x, a).signal], macd_hist: [3, (x, a) => { const m = macd(x, a); return m.line.map((v, i) => v - m.signal[i]); }],
  };
  const COMPARE = {
    ">=": (a, b, i) => a[i] >= b[i], "<=": (a, b, i) => a[i] <= b[i], ">": (a, b, i) => a[i] > b[i], "<": (a, b, i) => a[i] < b[i],
    crosses_above: (a, b, i) => i > 0 && a[i] > b[i] && a[i - 1] <= b[i - 1], crosses_below: (a, b, i) => i > 0 && a[i] < b[i] && a[i - 1] >= b[i - 1],
  };

  function readValue(text) {
    if (/^-?\d+(\.\d+)?$/.test(text)) return { number: +text };
    const m = /^([a-z_]+)(?:\(([^()]*)\))?(?:\[(\d+)\])?$/.exec(text);
    if (!m || !WORDS[m[1]]) throw new Error(`"${text}" isn't a value the desk can read`);
    const args = m[2] === undefined ? [] : m[2].split(",").map(Number);
    if (args.length !== WORDS[m[1]][0] || args.some((a) => !Number.isFinite(a))) throw new Error(`"${m[1]}" needs ${WORDS[m[1]][0] || "no"} numbers in its brackets`);
    return { word: m[1], args, back: +(m[3] || 0) };
  }

  // The rule as groups of conditions: every condition in one group must hold, and any one group is enough.
  function parse(text) {
    const rule = String(text || "").trim();
    if (!rule) return [];
    if (/(^|\s)\(/.test(rule)) throw new Error("Vembit doesn't take brackets around conditions");
    const groups = rule.split(/\s+or\b/).map((g) => g.split(/\s+and\b/).map((part) => {
      const cond = part.trim();
      if (!cond) throw new Error(`a condition is empty in "${rule}"`);
      const m = /^(.+?)\s*(>=|<=|>|<|\bcrosses_above\b|\bcrosses_below\b)\s*(.+)$/.exec(cond);
      if (!m) throw new Error(`"${cond}" doesn't compare two values`);
      return { left: readValue(m[1].trim()), op: m[2], right: readValue(m[3].trim()) };
    }));
    if (groups.flat().length > MAX) throw new Error(`a rule can have ${MAX} conditions at most`);
    return groups;
  }

  const columns = (bars) => ({ t: bars.map((b) => b.t), o: bars.map((b) => b.o), h: bars.map((b) => b.h), l: bars.map((b) => b.l), c: bars.map((b) => b.c), memo: {} });
  function series(v, x) {
    if (v.number !== undefined) return new Array(x.t.length).fill(v.number);
    const all = memo(x, v.word + "|" + v.args, () => WORDS[v.word][1](x, v.args));
    return v.back ? all.map((_, i) => (i >= v.back ? all[i - v.back] : NaN)) : all;
  }
  const value = (text, bars) => series(readValue(text), columns(bars));

  // Whether the rule is true at each candle's close. A value still warming up is never above or below anything.
  function run(text, x) {
    const groups = parse(text).map((g) => g.map((c) => { const a = series(c.left, x), b = series(c.right, x), is = COMPARE[c.op]; return (i) => is(a, b, i); }));
    return Uint8Array.from(x.t, (_, i) => (groups.some((g) => g.every((holds) => holds(i))) ? 1 : 0));
  }
  const signals = (text, bars) => run(text, columns(bars));

  Object.defineProperty(Desk.AGENTS, "custom-rules", { enumerable: false, configurable: true, value: {
    name: "Written rule", role: "trend",
    // cap: the bot's own stop loss %, which an ATR stop never goes past
    defaults: { long: "", short: "", exitLong: "", exitShort: "", opposite: false, slAtr: 0, tpAtr: 0, tpR: 0, maxBars: 0, atrPeriod: 14, cap: 5 }, grid: {},
    prepare(bars, p) {
      const x = columns(bars);
      return Object.assign(x, { p, a: I.atr(x.h, x.l, x.c, p.atrPeriod), buy: run(p.long, x), sell: run(p.short, x), outBuy: run(p.exitLong, x), outSell: run(p.exitShort, x),
        plan: new Array(bars.length).fill(null), trail: null, trade: null });
    },
    decide(i, pos, x) {
      const p = x.p, t = x.trade, both = x.buy[i] && x.sell[i];
      // gets in at the next candle's open; the stop and target are measured from that price
      const enter = (side) => {
        const from = i + 1 < x.o.length ? x.o[i + 1] : x.c[i], cap = (from * p.cap) / 100, a = x.a[i];
        if ((p.slAtr > 0 || p.tpAtr > 0) && !Number.isFinite(a)) return null;
        const stop = p.slAtr > 0 ? Math.min(p.slAtr * a, cap) : cap, target = p.tpAtr > 0 ? p.tpAtr * a : p.tpR > 0 ? p.tpR * stop : 0;
        x.plan[i] = { sl: from - side * stop, tp: target ? from + side * target : null };
        x.trade = { side, at: i, sl: x.plan[i].sl, tp: x.plan[i].tp };
        return side;
      };
      const wanted = both ? 0 : x.buy[i] ? 1 : x.sell[i] ? -1 : 0;
      if (!t) return wanted ? enter(wanted) : null;
      const worst = t.side > 0 ? x.l[i] : x.h[i], best = t.side > 0 ? x.h[i] : x.l[i];
      // stopped or paid inside this candle: with no trade open at its close, the rule may get in again at once
      if (t.side * (worst - t.sl) <= 0 || (t.tp !== null && t.side * (best - t.tp) >= 0)) { x.trade = null; return wanted ? enter(wanted) : 0; }
      if (p.opposite && wanted === -t.side) return enter(wanted);
      if ((t.side > 0 ? x.outBuy : x.outSell)[i] || (p.maxBars > 0 && i - t.at >= p.maxBars)) { x.trade = null; return 0; }
      return null;
    },
  } });

  const Rules = { parse, signals, value };
  if (inNode) module.exports = Rules;
  else root.Rules = Rules;
})(typeof self !== "undefined" ? self : this);
