/*
 * Carcass Trading Desk engine.
 *
 * One plain-JavaScript file that runs in a phone browser (the Trading Desk page) and in Node
 * (the tests). No dependencies.
 *
 * What it does:
 *   - indicators (EMA, SMA, RSI, ATR, Bollinger, MACD, Supertrend, ADX, Donchian)
 *   - strategy agents that mirror Vembit's bot templates (same ids and parameter keys), so a winner
 *     here can be saved as a Vembit bot with the same settings
 *   - desk modes taken from the bot communities: solo (Vembit), council vote (ensemble) and
 *     regime switch (trend agents in trends, reversion agents in ranges)
 *   - a risk manager (Freqtrade / Hummingbot style protections): size, leverage, stop, take profit,
 *     cross or isolated liquidation, daily loss limit, max trades a day, drawdown kill switch,
 *     cooldown after a losing streak, Vembit's $1 minimum
 *   - a bar-by-bar backtester with fees and slippage, a walk-forward optimizer and a leverage lab
 *
 * It never places an order. Going live happens on Vembit, where the owner starts the bot himself.
 */
(function (root) {
  "use strict";

  // ---------------------------------------------------------------- indicators
  const NaNs = (n) => new Array(n).fill(NaN);

  function sma(a, n) {
    const out = NaNs(a.length);
    let s = 0;
    for (let i = 0; i < a.length; i++) {
      s += a[i];
      if (i >= n) s -= a[i - n];
      if (i >= n - 1) out[i] = s / n;
    }
    return out;
  }

  function ema(a, n) {
    const out = NaNs(a.length);
    const k = 2 / (n + 1);
    let prev = NaN, s = 0;
    for (let i = 0; i < a.length; i++) {
      if (i < n - 1) { s += a[i]; continue; }
      if (i === n - 1) { s += a[i]; prev = s / n; out[i] = prev; continue; }
      prev = a[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  // EMA over a series that starts with NaNs.
  function emaFrom(a, n) {
    const first = a.findIndex((x) => !Number.isNaN(x));
    if (first < 0) return NaNs(a.length);
    const tail = ema(a.slice(first), n);
    return NaNs(first).concat(tail);
  }

  function stdev(a, n) {
    const out = NaNs(a.length);
    const m = sma(a, n);
    for (let i = n - 1; i < a.length; i++) {
      let v = 0;
      for (let j = i - n + 1; j <= i; j++) v += (a[j] - m[i]) ** 2;
      out[i] = Math.sqrt(v / n);
    }
    return out;
  }

  // Wilder smoothing
  function wilder(a, n) {
    const out = NaNs(a.length);
    let s = 0, prev = NaN, count = 0;
    for (let i = 0; i < a.length; i++) {
      if (Number.isNaN(a[i])) continue;
      if (count < n) { s += a[i]; count++; if (count === n) { prev = s / n; out[i] = prev; } continue; }
      prev = (prev * (n - 1) + a[i]) / n;
      out[i] = prev;
    }
    return out;
  }

  function rsi(c, n) {
    const up = NaNs(c.length), dn = NaNs(c.length);
    for (let i = 1; i < c.length; i++) {
      const d = c[i] - c[i - 1];
      up[i] = Math.max(d, 0);
      dn[i] = Math.max(-d, 0);
    }
    const au = wilder(up, n), ad = wilder(dn, n);
    return au.map((u, i) => (Number.isNaN(u) ? NaN : ad[i] === 0 ? 100 : 100 - 100 / (1 + u / ad[i])));
  }

  function trueRange(h, l, c) {
    return h.map((x, i) => (i === 0 ? x - l[i] : Math.max(x - l[i], Math.abs(x - c[i - 1]), Math.abs(l[i] - c[i - 1]))));
  }

  function atr(h, l, c, n) { return wilder(trueRange(h, l, c), n); }

  function macd(c, fast, slow, sig) {
    const f = ema(c, fast), s = ema(c, slow);
    const line = f.map((x, i) => x - s[i]);
    const signal = emaFrom(line, sig);
    return { line, signal };
  }

  function supertrend(h, l, c, n, mult) {
    const a = atr(h, l, c, n);
    const dir = new Array(c.length).fill(0);
    let upper = NaN, lower = NaN;
    for (let i = 0; i < c.length; i++) {
      if (Number.isNaN(a[i])) continue;
      const mid = (h[i] + l[i]) / 2;
      const bu = mid + mult * a[i], bl = mid - mult * a[i];
      const pc = c[i - 1];
      upper = Number.isNaN(upper) || bu < upper || pc > upper ? bu : upper;
      lower = Number.isNaN(lower) || bl > lower || pc < lower ? bl : lower;
      const pd = dir[i - 1] || 1;
      dir[i] = pd === 1 ? (c[i] < lower ? -1 : 1) : (c[i] > upper ? 1 : -1);
    }
    return dir;
  }

  function adx(h, l, c, n) {
    const pdm = NaNs(c.length), mdm = NaNs(c.length);
    for (let i = 1; i < c.length; i++) {
      const u = h[i] - h[i - 1], d = l[i - 1] - l[i];
      pdm[i] = u > d && u > 0 ? u : 0;
      mdm[i] = d > u && d > 0 ? d : 0;
    }
    const tr = trueRange(h, l, c); tr[0] = NaN;
    const str = wilder(tr, n), sp = wilder(pdm, n), sm = wilder(mdm, n);
    const dx = str.map((t, i) => {
      if (Number.isNaN(t) || t === 0) return NaN;
      const pdi = (100 * sp[i]) / t, mdi = (100 * sm[i]) / t;
      return pdi + mdi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / (pdi + mdi);
    });
    return wilder(dx, n);
  }

  // ADX plus the +DI / -DI lines
  function dmi(h, l, c, n) {
    const pdm = NaNs(c.length), mdm = NaNs(c.length);
    for (let i = 1; i < c.length; i++) {
      const u = h[i] - h[i - 1], d = l[i - 1] - l[i];
      pdm[i] = u > d && u > 0 ? u : 0;
      mdm[i] = d > u && d > 0 ? d : 0;
    }
    const tr = trueRange(h, l, c); tr[0] = NaN;
    const str = wilder(tr, n), sp = wilder(pdm, n), sm = wilder(mdm, n);
    const pdi = str.map((t, i) => (t > 0 ? (100 * sp[i]) / t : NaN));
    const mdi = str.map((t, i) => (t > 0 ? (100 * sm[i]) / t : NaN));
    return { pdi, mdi, adx: adx(h, l, c, n) };
  }

  // Parabolic SAR: +1 when the dots are under price (long), -1 when over
  function psar(h, l, step, max) {
    const dir = new Array(h.length).fill(0);
    if (h.length < 2) return dir;
    let up = h[1] >= h[0], af = step, ep = up ? h[1] : l[1], sar = up ? l[0] : h[0];
    dir[1] = up ? 1 : -1;
    for (let i = 2; i < h.length; i++) {
      sar = sar + af * (ep - sar);
      if (up) {
        sar = Math.min(sar, l[i - 1], l[i - 2]);
        if (l[i] < sar) { up = false; sar = ep; ep = l[i]; af = step; }
        else if (h[i] > ep) { ep = h[i]; af = Math.min(max, af + step); }
      } else {
        sar = Math.max(sar, h[i - 1], h[i - 2]);
        if (h[i] > sar) { up = true; sar = ep; ep = h[i]; af = step; }
        else if (l[i] < ep) { ep = l[i]; af = Math.min(max, af + step); }
      }
      dir[i] = up ? 1 : -1;
    }
    return dir;
  }

  // highest high / lowest low of the n bars BEFORE bar i
  function donchian(h, l, n) {
    const hi = NaNs(h.length), lo = NaNs(h.length);
    for (let i = n; i < h.length; i++) {
      let a = -Infinity, b = Infinity;
      for (let j = i - n; j < i; j++) { if (h[j] > a) a = h[j]; if (l[j] < b) b = l[j]; }
      hi[i] = a; lo[i] = b;
    }
    return { hi, lo };
  }

  const ind = { sma, ema, stdev, rsi, atr, macd, supertrend, adx, dmi, psar, donchian };

  // ---------------------------------------------------------------- strategy agents
  // Each agent: prepare(bars, params) -> ctx, decide(i, pos, ctx) -> 1 long, -1 short, 0 flat,
  // null keep. Decisions are made on the close of bar i and filled at the open of bar i + 1.
  const cols = (bars) => ({
    o: bars.map((b) => b.o), h: bars.map((b) => b.h), l: bars.map((b) => b.l), c: bars.map((b) => b.c),
  });
  const ok = (...xs) => xs.every((x) => Number.isFinite(x));

  // ---- shared trade keeping for the Bot Lab agents
  function labPrep(bars, p, o) {
    const { o: op, h, l, c } = cols(bars);
    const v = bars.map((b) => +b.v || 0), hasVol = v.some((x) => x > 0);
    return { o: op, h, l, c, v, hasVol, vAvg: hasVol ? sma(v, 20) : null, a: atr(h, l, c, 14),
      dc: o.look ? donchian(h, l, o.look) : null, p, plan: new Array(c.length).fill(null), trail: new Array(c.length).fill(NaN),
      st: { side: 0 } };
  }
  // volume at least k times its 20-bar average (skipped when the market gives no volume)
  function labVol(x, i, k) { return !x.hasVol || !(k > 0) || (ok(x.vAvg[i - 1]) && x.v[i] >= k * x.vAvg[i - 1]); }
  function labEnter(x, i, side, sl, rr, hold, trail) {
    const e = x.c[i], risk = side * (e - sl);
    if (!(risk > 0) || risk < 0.05 * x.a[i]) return null;
    const tp = rr > 0 ? e + side * rr * risk : null;
    x.st = { side, e, sl, tp, risk, n: 0, hold: hold || 0, trail: trail || 0, best: e, from: i };
    x.plan[i] = { sl, tp };
    return side;
  }
  function labExit(x) { x.st = { side: 0 }; }
  // undefined = no open trade (look for an entry), 0 = closed on this bar, null = still holding
  function labManage(i, x) {
    const st = x.st;
    if (!st.side || i <= st.from) return st.side ? null : undefined;
    const s = st.side, hi = x.h[i], lo = x.l[i], a = x.a[i];
    if (s === 1 ? lo <= st.sl : hi >= st.sl) { labExit(x); return 0; }
    if (st.tp !== null && (s === 1 ? hi >= st.tp : lo <= st.tp)) { labExit(x); return 0; }
    st.n++;
    if (st.hold > 0 && st.n >= st.hold) { labExit(x); return 0; }
    st.best = s === 1 ? Math.max(st.best, hi) : Math.min(st.best, lo);
    let ns = st.sl;
    if (s * (st.best - st.e) >= st.risk) ns = s === 1 ? Math.max(ns, st.e) : Math.min(ns, st.e); // free trade after 1R
    if (st.trail > 0 && ok(a) && s * (st.best - st.e) >= st.risk) { const t = st.best - s * st.trail * a; ns = s === 1 ? Math.max(ns, t) : Math.min(ns, t); }
    if (ns !== st.sl) { st.sl = ns; x.trail[i] = ns; }
    return null;
  }

  const AGENTS = {
    "trend-ema": {
      name: "EMA Trend Cross", role: "trend", defaults: { fast: 9, slow: 21, trend: 0 },
      grid: { fast: [5, 9, 13], slow: [21, 34, 55] },
      prepare(bars, p) {
        const { c } = cols(bars);
        return { f: ema(c, p.fast), s: ema(c, p.slow), t: p.trend > 0 ? ema(c, p.trend) : null, c };
      },
      decide(i, pos, x) {
        if (i < 1 || !ok(x.f[i], x.s[i], x.f[i - 1], x.s[i - 1])) return null;
        const up = x.f[i - 1] <= x.s[i - 1] && x.f[i] > x.s[i];
        const dn = x.f[i - 1] >= x.s[i - 1] && x.f[i] < x.s[i];
        if (x.t && ok(x.t[i])) {
          if (up && x.c[i] > x.t[i]) return 1;
          if (dn && x.c[i] < x.t[i]) return -1;
          if (up || dn) return 0;
          return null;
        }
        return up ? 1 : dn ? -1 : null;
      },
    },
    "zscore-revert": {
      name: "Z-Score Reversion", role: "revert", defaults: { period: 50, entryZ: 2, exitZ: 0, stopZ: 3.5 },
      grid: { period: [20, 50, 100], entryZ: [1.5, 2, 2.5] },
      prepare(bars, p) {
        const { c } = cols(bars);
        const m = sma(c, p.period), sd = stdev(c, p.period);
        return { z: c.map((v, i) => (sd[i] > 0 ? (v - m[i]) / sd[i] : NaN)), p };
      },
      decide(i, pos, x) {
        const z = x.z[i], p = x.p;
        if (!ok(z)) return null;
        if (pos === 1 && (z >= -p.exitZ || (p.stopZ > 0 && z < -p.stopZ))) return 0;
        if (pos === -1 && (z <= p.exitZ || (p.stopZ > 0 && z > p.stopZ))) return 0;
        if (pos === 0) {
          if (z < -p.entryZ && !(p.stopZ > 0 && z < -p.stopZ)) return 1;
          if (z > p.entryZ && !(p.stopZ > 0 && z > p.stopZ)) return -1;
        }
        return null;
      },
    },
    supertrend: {
      name: "Supertrend Flip", role: "trend", defaults: { period: 10, mult: 3 },
      grid: { period: [7, 10, 14], mult: [2, 3, 4] },
      prepare(bars, p) { const { h, l, c } = cols(bars); return { d: supertrend(h, l, c, p.period, p.mult) }; },
      decide(i, pos, x) { return x.d[i] === 0 ? null : x.d[i]; },
    },
    "rsi-reversal": {
      name: "RSI Reversal", role: "revert", defaults: { period: 14, oversold: 30, overbought: 70, confirm: false },
      grid: { period: [7, 14, 21], oversold: [25, 30] },
      prepare(bars, p) { const { c } = cols(bars); return { r: rsi(c, p.period), p }; },
      decide(i, pos, x) {
        const r = x.r[i], q = x.r[i - 1], p = x.p;
        if (!ok(r)) return null;
        if (pos === 1 && r >= 50) return 0;
        if (pos === -1 && r <= 50) return 0;
        if (pos === 0) {
          if (p.confirm) {
            if (ok(q) && q < p.oversold && r >= p.oversold) return 1;
            if (ok(q) && q > p.overbought && r <= p.overbought) return -1;
          } else {
            if (r < p.oversold) return 1;
            if (r > p.overbought) return -1;
          }
        }
        return null;
      },
    },
    "bollinger-revert": {
      name: "Bollinger Mean Reversion", role: "revert", defaults: { period: 20, mult: 2 },
      grid: { period: [14, 20, 30], mult: [2, 2.5] },
      prepare(bars, p) {
        const { c } = cols(bars);
        const m = sma(c, p.period), sd = stdev(c, p.period);
        return { c, m, up: m.map((v, i) => v + p.mult * sd[i]), lo: m.map((v, i) => v - p.mult * sd[i]) };
      },
      decide(i, pos, x) {
        if (!ok(x.m[i])) return null;
        if (pos === 1 && x.c[i] >= x.m[i]) return 0;
        if (pos === -1 && x.c[i] <= x.m[i]) return 0;
        if (pos === 0) { if (x.c[i] < x.lo[i]) return 1; if (x.c[i] > x.up[i]) return -1; }
        return null;
      },
    },
    breakout: {
      name: "Channel Breakout", role: "trend", defaults: { entry: 20, exit: 10 },
      grid: { entry: [10, 20, 30, 55], exit: [5, 10] },
      prepare(bars, p) {
        const { h, l, c } = cols(bars);
        return { c, en: donchian(h, l, p.entry), ex: donchian(h, l, p.exit) };
      },
      decide(i, pos, x) {
        const c = x.c[i];
        if (!ok(x.en.hi[i], x.ex.lo[i])) return null;
        if (c > x.en.hi[i]) return 1;
        if (c < x.en.lo[i]) return -1;
        if (pos === 1 && c < x.ex.lo[i]) return 0;
        if (pos === -1 && c > x.ex.hi[i]) return 0;
        return null;
      },
    },
    "macd-momentum": {
      name: "MACD Momentum", role: "trend", defaults: { fast: 12, slow: 26, signal: 9, zeroFilter: false },
      grid: { fast: [8, 12], slow: [21, 26, 34], signal: [9] },
      prepare(bars, p) { const { c } = cols(bars); return { m: macd(c, p.fast, p.slow, p.signal), p }; },
      decide(i, pos, x) {
        const L = x.m.line, S = x.m.signal;
        if (i < 1 || !ok(L[i], S[i], L[i - 1], S[i - 1])) return null;
        const up = L[i - 1] <= S[i - 1] && L[i] > S[i], dn = L[i - 1] >= S[i - 1] && L[i] < S[i];
        if (x.p.zeroFilter) {
          if (up) return L[i] > 0 ? 1 : 0;
          if (dn) return L[i] < 0 ? -1 : 0;
          return null;
        }
        return up ? 1 : dn ? -1 : null;
      },
    },
    "atr-breakout": {
      name: "ATR Volatility Breakout", role: "trend", defaults: { period: 14, mult: 1.5, trail: 3, hold: 0 },
      grid: { period: [14], mult: [1, 1.5, 2], trail: [2, 3] },
      prepare(bars, p) { const { o, h, l, c } = cols(bars); return { o, c, a: atr(h, l, c, p.period), p, st: { best: NaN, n: 0 } }; },
      decide(i, pos, x) {
        const a = x.a[i - 1], p = x.p, c = x.c[i], st = x.st;
        if (!ok(a)) return null;
        const move = c - x.o[i];
        if (move > p.mult * a && pos !== 1) { st.best = c; st.n = 0; return 1; }
        if (move < -p.mult * a && pos !== -1) { st.best = c; st.n = 0; return -1; }
        if (pos !== 0) {
          st.n++;
          st.best = Number.isNaN(st.best) ? c : pos === 1 ? Math.max(st.best, c) : Math.min(st.best, c);
          if (p.hold > 0 && st.n >= p.hold) return 0;
          if (p.trail > 0 && (pos === 1 ? c < st.best - p.trail * a : c > st.best + p.trail * a)) return 0;
        }
        return null;
      },
    },
    "triple-ema": {
      name: "Triple EMA Alignment", role: "trend", defaults: { fast: 8, mid: 21, slow: 55 },
      grid: { fast: [5, 8, 13], mid: [21, 34], slow: [55, 89] },
      prepare(bars, p) { const { c } = cols(bars); return { f: ema(c, p.fast), m: ema(c, p.mid), s: ema(c, p.slow) }; },
      decide(i, pos, x) {
        if (i < 1 || !ok(x.f[i], x.m[i], x.s[i], x.f[i - 1], x.m[i - 1])) return null;
        const upStack = x.f[i] > x.m[i] && x.m[i] > x.s[i], dnStack = x.f[i] < x.m[i] && x.m[i] < x.s[i];
        if (pos === 1 && x.f[i] < x.m[i]) return dnStack ? -1 : 0;
        if (pos === -1 && x.f[i] > x.m[i]) return upStack ? 1 : 0;
        if (pos === 0) { if (upStack) return 1; if (dnStack) return -1; }
        return null;
      },
    },
    "psar-trend": {
      name: "Parabolic SAR", role: "trend", defaults: { afStep: 0.02, afMax: 0.2, trend: 0 },
      grid: { afStep: [0.01, 0.02, 0.03], afMax: [0.1, 0.2] },
      prepare(bars, p) { const { h, l, c } = cols(bars); return { d: psar(h, l, p.afStep, p.afMax), t: p.trend > 0 ? ema(c, p.trend) : null, c }; },
      decide(i, pos, x) {
        const d = x.d[i];
        if (!d) return null;
        if (x.t) { if (!ok(x.t[i])) return null; if ((d === 1 && x.c[i] < x.t[i]) || (d === -1 && x.c[i] > x.t[i])) return 0; }
        return d;
      },
    },
    "adx-trend": {
      name: "ADX Trend Filter", role: "trend", defaults: { fast: 20, slow: 50, adxPeriod: 14, adxMin: 25 },
      grid: { fast: [10, 20], slow: [50, 100], adxMin: [20, 25, 30] },
      prepare(bars, p) { const { h, l, c } = cols(bars); return { f: ema(c, p.fast), s: ema(c, p.slow), d: dmi(h, l, c, p.adxPeriod), p }; },
      decide(i, pos, x) {
        const f = x.f[i], s = x.s[i], a = x.d.adx[i], pd = x.d.pdi[i], md = x.d.mdi[i];
        if (!ok(f, s, a, pd, md)) return null;
        if (pos === 1 && f < s) return 0;
        if (pos === -1 && f > s) return 0;
        if (pos === 0 && a > x.p.adxMin) { if (f > s && pd > md) return 1; if (f < s && md > pd) return -1; }
        return null;
      },
    },
    "keltner-breakout": {
      name: "Keltner Channel Breakout", role: "trend", defaults: { period: 20, mult: 2, atrPeriod: 10 },
      grid: { period: [10, 20, 30], mult: [1.5, 2, 2.5] },
      prepare(bars, p) { const { h, l, c } = cols(bars); return { c, m: ema(c, p.period), a: atr(h, l, c, p.atrPeriod), p }; },
      decide(i, pos, x) {
        const m = x.m[i], a = x.a[i], c = x.c[i];
        if (!ok(m, a)) return null;
        if (c > m + x.p.mult * a) return 1;
        if (c < m - x.p.mult * a) return -1;
        if (pos === 1 && c < m) return 0;
        if (pos === -1 && c > m) return 0;
        return null;
      },
    },
    // ---- Bot Lab: sweep and trend builds (desk only). Each one plans its own stop and target when
    // it enters (ctx.plan[i]) and can raise its stop as the trade works (ctx.trail[i]); the
    // backtester fills those levels inside the bar, so a stop is a stop and not a close-and-hope.
    "sweep-reclaim": {
      name: "Liquidation Sweep Reclaim", role: "revert", vembit: false, lab: true,
      blurb: "Waits for a wick to run the stops under a recent low (or over a high), then buys the reclaim. Stop under the wick, target 2.5 times the risk.",
      defaults: { look: 48, depth: 0.15, wick: 0.5, vol: 1.3, rr: 2.5, hold: 48 },
      grid: { look: [24, 48, 96], rr: [2, 3] },
      prepare(bars, p) { return labPrep(bars, p, { look: p.look }); },
      decide(i, pos, x) {
        const out = labManage(i, x); if (out !== undefined) return out;
        const p = x.p, a = x.a[i], lo = x.dc.lo[i], hi = x.dc.hi[i];
        if (!ok(a, lo, hi) || !(a > 0)) return null;
        const h = x.h[i], l = x.l[i], o = x.o[i], c = x.c[i], rng = h - l || 1e-9;
        if (!labVol(x, i, p.vol)) return null;
        if (l < lo - p.depth * a && c > lo && (Math.min(o, c) - l) / rng >= p.wick) return labEnter(x, i, 1, l - 0.1 * a, p.rr, p.hold);
        if (h > hi + p.depth * a && c < hi && (h - Math.max(o, c)) / rng >= p.wick) return labEnter(x, i, -1, h + 0.1 * a, p.rr, p.hold);
        return null;
      },
    },
    "trend-flush": {
      name: "Uptrend Flush Buyer", role: "trend", vembit: false, lab: true,
      blurb: "Only in a trend (50 over 200 average). Buys when a flush sweeps the last day's low and closes back above it, then trails 3 ATRs to ride the move.",
      defaults: { look: 24, depth: 0.1, trail: 3, fast: 50, slow: 200, hold: 0 },
      grid: { look: [12, 24, 48], trail: [2.5, 3.5] },
      prepare(bars, p) { const x = labPrep(bars, p, { look: p.look }); x.ef = ema(x.c, p.fast); x.es = ema(x.c, p.slow); return x; },
      decide(i, pos, x) {
        const out = labManage(i, x); if (out !== undefined) return out;
        const p = x.p, a = x.a[i], lo = x.dc.lo[i], hi = x.dc.hi[i], f = x.ef[i], s = x.es[i];
        if (!ok(a, lo, hi, f, s) || !(a > 0)) return null;
        const h = x.h[i], l = x.l[i], c = x.c[i];
        if (f > s && c > s && l < lo - p.depth * a && c > lo) return labEnter(x, i, 1, l - 0.1 * a, 0, p.hold, p.trail);
        if (f < s && c < s && h > hi + p.depth * a && c < hi) return labEnter(x, i, -1, h + 0.1 * a, 0, p.hold, p.trail);
        return null;
      },
    },
    "squeeze-launch": {
      name: "Squeeze Launcher", role: "trend", vembit: false, lab: true,
      blurb: "Waits until the Bollinger bands are the tightest in 100 bars, then jumps on the first close outside them with volume behind it. Trails 3 ATRs.",
      defaults: { period: 20, mult: 2, lookback: 100, window: 12, vol: 1.2, trail: 3 },
      grid: { lookback: [50, 100], window: [6, 12, 24] },
      prepare(bars, p) {
        const x = labPrep(bars, p, {});
        const m = sma(x.c, p.period), sd = stdev(x.c, p.period);
        x.mid = m; x.up = m.map((v, k) => v + p.mult * sd[k]); x.dn = m.map((v, k) => v - p.mult * sd[k]);
        const w = m.map((v, k) => (v > 0 ? (4 * p.mult * sd[k]) / v : NaN));
        x.armed = new Array(w.length).fill(-1);
        let lastSq = -1e9;
        for (let k = p.lookback; k < w.length; k++) {
          let min = Infinity; for (let j = k - p.lookback + 1; j <= k; j++) if (w[j] < min) min = w[j];
          if (w[k] <= min) lastSq = k;
          x.armed[k] = k - lastSq <= p.window ? lastSq : -1;
        }
        return x;
      },
      decide(i, pos, x) {
        const st = x.st;
        if (st.side === 1 && ok(x.mid[i]) && x.c[i] < x.mid[i]) { labExit(x); return 0; }
        if (st.side === -1 && ok(x.mid[i]) && x.c[i] > x.mid[i]) { labExit(x); return 0; }
        const out = labManage(i, x); if (out !== undefined) return out;
        const p = x.p, a = x.a[i], c = x.c[i];
        if (!ok(a, x.up[i], x.dn[i]) || x.armed[i] < 0 || !labVol(x, i, p.vol)) return null;
        if (c > x.up[i]) return labEnter(x, i, 1, c - 2 * a, 0, 0, p.trail);
        if (c < x.dn[i]) return labEnter(x, i, -1, c + 2 * a, 0, 0, p.trail);
        return null;
      },
    },
    "trend-rider": {
      name: "Breakout Trend Rider", role: "trend", vembit: false, lab: true,
      blurb: "Buys a close above the 55-bar high only when the trend is up, ADX says it is strong and volatility is waking up. No target: a 3.5 ATR trailing stop lets the big run pay.",
      defaults: { entry: 55, adxMin: 20, stop: 2.5, trail: 3.5, fast: 50, slow: 200 },
      grid: { entry: [30, 55, 100], trail: [3, 4] },
      prepare(bars, p) {
        const x = labPrep(bars, p, { look: p.entry });
        x.ef = ema(x.c, p.fast); x.es = ema(x.c, p.slow); x.ax = adx(x.h, x.l, x.c, 14); x.aSlow = sma(x.a.map((v) => (Number.isNaN(v) ? 0 : v)), 100);
        return x;
      },
      decide(i, pos, x) {
        const out = labManage(i, x); if (out !== undefined) return out;
        const p = x.p, a = x.a[i], c = x.c[i];
        if (!ok(a, x.dc.hi[i], x.dc.lo[i], x.ef[i], x.es[i], x.ax[i], x.aSlow[i])) return null;
        const waking = a > x.aSlow[i];
        if (c > x.dc.hi[i] && x.ef[i] > x.es[i] && x.ax[i] > p.adxMin && waking) return labEnter(x, i, 1, c - p.stop * a, 0, 0, p.trail);
        if (c < x.dc.lo[i] && x.ef[i] < x.es[i] && x.ax[i] > p.adxMin && waking) return labEnter(x, i, -1, c + p.stop * a, 0, 0, p.trail);
        return null;
      },
    },
    "cascade-revert": {
      name: "Liquidation Cascade Fade", role: "revert", vembit: false, lab: true,
      blurb: "Looks for a forced-selling candle: 2.5 times the normal range, double the volume, after a drop, closing near its high. Buys the bounce with a stop under the low and a 2R target.",
      defaults: { big: 2.5, vol: 2, close: 0.6, rr: 2, hold: 24 },
      grid: { big: [2, 2.5, 3], rr: [1.5, 2.5] },
      prepare(bars, p) { return labPrep(bars, p, {}); },
      decide(i, pos, x) {
        const out = labManage(i, x); if (out !== undefined) return out;
        const p = x.p, a = x.a[i - 1];
        if (i < 7 || !ok(a) || !(a > 0)) return null;
        const h = x.h[i], l = x.l[i], c = x.c[i], rng = h - l;
        if (rng < p.big * a || !labVol(x, i, p.vol)) return null;
        const at = (c - l) / (rng || 1e-9);
        if (x.c[i - 1] < x.c[i - 6] && at >= p.close) return labEnter(x, i, 1, l - 0.1 * a, p.rr, p.hold);
        if (x.c[i - 1] > x.c[i - 6] && at <= 1 - p.close) return labEnter(x, i, -1, h + 0.1 * a, p.rr, p.hold);
        return null;
      },
    },
    // A small self-learning agent in the spirit of FreqAI and Qlib: logistic regression on price
    // features, trained online only on bars that have already closed, so it never sees the future.
    // Desk-only: Vembit has no template for it.
    "ml-learner": {
      name: "Learner (machine learning)", role: "learner", vembit: false, defaults: { lr: 0.05, edge: 0.04, warmup: 200 },
      grid: { lr: [0.02, 0.05, 0.1], edge: [0.02, 0.04, 0.08] },
      prepare(bars, p) {
        const { h, l, c } = cols(bars);
        const r = rsi(c, 14), m = sma(c, 50), sd = stdev(c, 50), ax = adx(h, l, c, 14), a = atr(h, l, c, 14);
        const feat = c.map((v, i) => {
          if (i < 50 || !ok(r[i], sd[i], ax[i], a[i]) || sd[i] === 0) return null;
          const ret = (k) => Math.log(v / c[i - k]);
          return [1, ret(1) * 50, ret(5) * 20, ret(20) * 10, (v - m[i]) / sd[i] / 3, r[i] / 100 - 0.5, ax[i] / 100, (a[i] / v) * 50];
        });
        const w = new Array(8).fill(0);
        const sig = (z) => 1 / (1 + Math.exp(-z));
        const prob = new Array(c.length).fill(NaN);
        for (let i = 0; i < c.length; i++) {
          // learn from the bar that just finished: did price go up after the previous bar's features?
          const fPrev = feat[i - 1];
          if (fPrev) {
            const y = c[i] > c[i - 1] ? 1 : 0;
            const e = y - sig(fPrev.reduce((s2, x2, k) => s2 + x2 * w[k], 0));
            for (let k = 0; k < w.length; k++) w[k] += p.lr * (e * fPrev[k] - 1e-4 * w[k]);
          }
          if (feat[i] && i >= p.warmup) prob[i] = sig(feat[i].reduce((s2, x2, k) => s2 + x2 * w[k], 0));
        }
        return { prob, p };
      },
      decide(i, pos, x) {
        const q = x.prob[i];
        if (!ok(q)) return null;
        if (q > 0.5 + x.p.edge) return 1;
        if (q < 0.5 - x.p.edge) return -1;
        return 0;
      },
    },
  };

  // ---------------------------------------------------------------- desk modes
  const MODES = {
    solo: { name: "Solo agent", help: "One agent trades on its own, like a Vembit bot." },
    council: { name: "Council vote", help: "Every agent votes. The desk trades only when enough agree." },
    regime: { name: "Regime switch", help: "ADX picks the trend agent in strong trends and the reversion agent in ranges." },
  };

  function prepareMembers(bars, members) {
    return members.map((m) => {
      const a = AGENTS[m.id];
      if (!a) throw new Error("Unknown agent " + m.id);
      const params = Object.assign({}, a.defaults, m.params || {});
      return { id: m.id, agent: a, params, ctx: a.prepare(bars, params), pos: 0 };
    });
  }

  // Runs every member's own virtual book and returns the desk's target for each bar.
  function deskTargets(bars, cfg) {
    const members = prepareMembers(bars, cfg.members);
    const mode = cfg.mode || "solo";
    const quorum = cfg.quorum || Math.max(2, Math.ceil(members.length / 2));
    const { h, l, c } = cols(bars);
    const ax = mode === "regime" ? adx(h, l, c, 14) : null;
    const adxLine = cfg.adxLine || 25;
    const targets = new Array(bars.length).fill(null);
    const votes = [];
    let deskPos = 0;
    // a solo agent may plan its own stop / target at entry and raise its stop as it goes
    const own = mode === "solo" && members[0].ctx && members[0].ctx.plan ? members[0].ctx : null;
    for (let i = 0; i < bars.length; i++) {
      for (const m of members) {
        const d = m.agent.decide(i, m.pos, m.ctx);
        if (d !== null && d !== undefined) m.pos = d;
      }
      let t = null;
      if (mode === "solo") t = members[0].pos;
      else if (mode === "council") {
        const longs = members.filter((m) => m.pos === 1).length;
        const shorts = members.filter((m) => m.pos === -1).length;
        if (longs >= quorum && longs > shorts) t = 1;
        else if (shorts >= quorum && shorts > longs) t = -1;
        else if (deskPos === 1 && longs === 0) t = 0;
        else if (deskPos === -1 && shorts === 0) t = 0;
      } else if (mode === "regime") {
        const trend = members.find((m) => m.agent.role === "trend") || members[0];
        const rev = members.find((m) => m.agent.role === "revert") || members[members.length - 1];
        if (ok(ax[i])) t = ax[i] >= adxLine ? trend.pos : rev.pos;
      }
      if (t !== null && t !== deskPos) deskPos = t;
      targets[i] = t;
      if (i === bars.length - 1) for (const m of members) votes.push({ id: m.id, name: m.agent.name, role: m.agent.role, pos: m.pos });
    }
    return { targets, votes, adx: ax ? ax[ax.length - 1] : null, plans: own ? own.plan : null, trails: own ? own.trail : null };
  }

  // ---------------------------------------------------------------- risk + backtest
  const DEFAULT_RISK = {
    startCash: 1000, pct: 10, leverage: 3, slPct: 3, tpPct: 0, side: "both",
    feeRate: 0.0002, slippageBps: 1, stopSlippageBps: 0, margin: "cross", maintenance: 0.005,
    dailyLossLimitUsd: 50, maxTradesPerDay: 20, maxDrawdownPct: 0, lossStreak: 0, cooldownBars: 0,
    minMargin: 1, vembitRules: true,
    // Bot Lab extras, all off by default so older results don't move:
    sizing: "margin", riskPct: 1, maxMarginPct: 50, // "risk": size each trade so a stop-out costs riskPct of the account
    trendFilter: 0,      // EMA length: no longs below it, no shorts above it (a slower-timeframe trend check)
    fundingPct8h: 0,     // perpetual-swap funding charged to the open position every 8 hours, in %
    reentryBars: 0,      // cooldown: bars to wait after any exit before a new entry
  };

  const dayOf = (t) => Math.floor(t / 86400000);

  // Price at which the position is liquidated.
  function liquidationPrice(side, entry, notional, equity, margin, r) {
    const qty = notional / entry;
    // cross: the whole account backs the trade; isolated: only its margin.
    const cushion = (r.margin === "isolated" ? margin : equity) - notional * r.maintenance;
    if (cushion <= 0) return entry;
    const move = cushion / qty;
    return side === 1 ? entry - move : entry + move;
  }

  function backtest(bars, cfg) {
    const r = Object.assign({}, DEFAULT_RISK, cfg.risk || {});
    // Vembit only runs a bot whose stop fires before 90% of the margin is gone. Test what Vembit
    // would really run: an out-of-range stop is replaced by the widest stop Vembit accepts.
    let stopForced = false;
    if (r.vembitRules) {
      const v = vembitCheck(r);
      if (!(r.slPct > 0) || r.slPct >= v.maxStop) { r.slPct = Math.round(v.maxStop * 0.95 * 1000) / 1000; stopForced = true; }
      else if (r.slPct < v.minStop) { r.slPct = v.minStop; stopForced = true; }
    }
    const { targets, plans, trails } = deskTargets(bars, cfg);
    let cash = r.startCash, peak = cash, maxDD = 0;
    let pos = null; // {side, entry, qty, notional, margin, sl, tp, liq, i}
    const trades = [], curve = [];
    let fees = 0, liquidated = false, killed = false, bars_in = 0;
    let day = -1, dayPnl = 0, dayTrades = 0, streak = 0, coolUntil = -1;
    const slip = r.slippageBps / 10000, stopSlip = (r.slippageBps + (r.stopSlippageBps || 0)) / 10000;
    const tEma = r.trendFilter > 1 ? ema(bars.map((x) => x.c), r.trendFilter) : null;
    let funding = 0, lastExit = -1e9;

    const close = (i, price, why) => {
      const gross = pos.side * (price - pos.entry) * pos.qty;
      const fee = Math.abs(price * pos.qty) * r.feeRate;
      fees += fee;
      let pnl = gross - fee - pos.openFee;
      if (why === "liquidated") pnl = Math.max(pnl, -(r.margin === "isolated" ? pos.margin : cash));
      cash += gross - fee;
      if (why === "liquidated" && r.margin !== "isolated") cash = 0;
      if (why === "liquidated" && r.margin === "isolated") cash = Math.max(0, cash);
      pnl -= pos.funding || 0;
      trades.push({ side: pos.side, entryT: bars[pos.i].t, exitT: bars[i].t, entry: pos.entry, exit: price, pnl, why, lev: r.leverage, bars: i - pos.i + 1, margin: pos.margin });
      lastExit = i;
      dayPnl += pnl;
      streak = pnl < 0 ? streak + 1 : 0;
      if (r.lossStreak > 0 && streak >= r.lossStreak) { coolUntil = i + r.cooldownBars; streak = 0; }
      pos = null;
    };

    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const d = dayOf(b.t);
      if (d !== day) { day = d; dayPnl = 0; dayTrades = 0; }

      // 1) act on yesterday-close decision at this bar's open
      const want = i > 0 ? targets[i - 1] : null;
      if (want !== null && !liquidated && !killed && b.t >= (cfg.from || 0)) { // cfg.from: earlier bars only warm the indicators up
        const side = r.side === "long" && want === -1 ? 0 : r.side === "short" && want === 1 ? 0 : want;
        if (pos && pos.side !== side) close(i, b.o * (1 - pos.side * slip), "signal");
        const paused = (r.dailyLossLimitUsd > 0 && dayPnl <= -r.dailyLossLimitUsd) ||
          (r.maxTradesPerDay > 0 && dayTrades >= r.maxTradesPerDay) || i <= coolUntil || (r.reentryBars > 0 && i - lastExit <= r.reentryBars);
        const against = tEma && Number.isFinite(tEma[i - 1]) && (side === 1 ? bars[i - 1].c < tEma[i - 1] : bars[i - 1].c > tEma[i - 1]);
        if (!pos && side !== 0 && !paused && !against) {
          const entry = b.o * (1 + side * slip);
          let sl = r.slPct > 0 ? entry * (1 - side * r.slPct / 100) : null;
          let tp = r.tpPct > 0 ? entry * (1 + side * r.tpPct / 100) : null;
          const plan = plans && plans[i - 1];
          if (plan && plan.sl > 0 && side * (entry - plan.sl) > 0) sl = plan.sl;
          if (plan && plan.tp > 0 && side * (plan.tp - entry) > 0) tp = plan.tp;
          let margin = cash * (r.pct / 100);
          // risk sizing: the stop distance sets the size, so every stop-out costs about riskPct
          if (r.sizing === "risk" && sl !== null) {
            const stopFrac = Math.abs(entry - sl) / entry + 2 * r.feeRate + stopSlip;
            margin = Math.min(cash * (r.maxMarginPct / 100), (cash * (r.riskPct / 100)) / stopFrac / r.leverage);
          }
          if (margin >= r.minMargin) {
            const notional = margin * r.leverage;
            const qty = notional / entry;
            const openFee = notional * r.feeRate;
            fees += openFee; cash -= openFee;
            pos = { side, entry, qty, notional, margin, openFee, i, sl, tp, funding: 0 };
            pos.liq = liquidationPrice(side, entry, notional, cash, margin, r);
            dayTrades++;
          }
        }
      }

      // funding on a perpetual swap, every 8 hours the position is held through
      if (pos && r.fundingPct8h > 0 && pos.i < i && Math.floor(b.t / 288e5) !== Math.floor(bars[i - 1].t / 288e5)) {
        const f = Math.abs(pos.qty * b.o) * (r.fundingPct8h / 100);
        cash -= f; funding += f; pos.funding += f;
      }
      // the agent raised its stop on the last close
      if (pos && trails && pos.i < i) {
        const t = trails[i - 1];
        if (Number.isFinite(t) && (pos.sl === null || pos.side * (t - pos.sl) > 0)) pos.sl = t;
      }
      // 2) intrabar exits, worst case first: liquidation, stop, then take profit
      if (pos) {
        bars_in++;
        const adverse = pos.side === 1 ? b.l : b.h, favour = pos.side === 1 ? b.h : b.l;
        const hit = (lvl, px) => lvl !== null && (pos.side === 1 ? px <= lvl : px >= lvl);
        const hitF = (lvl, px) => lvl !== null && (pos.side === 1 ? px >= lvl : px <= lvl);
        const stopFirst = pos.sl !== null && (pos.side === 1 ? pos.sl > pos.liq : pos.sl < pos.liq);
        // a stop that the bar opened through fills at the open, and every stop pays extra slippage
        const stopFill = () => { const at = pos.side === 1 ? Math.min(pos.sl, b.o) : Math.max(pos.sl, b.o); return at * (1 - pos.side * stopSlip); };
        if (stopFirst && hit(pos.sl, adverse)) close(i, stopFill(), "stop");
        else if (hit(pos.liq, adverse)) { close(i, pos.liq, "liquidated"); liquidated = r.margin !== "isolated"; }
        else if (hit(pos.sl, adverse)) close(i, stopFill(), "stop");
        else if (hitF(pos.tp, favour)) close(i, pos.tp, "target");
      }

      // 3) mark to market
      const eq = pos ? cash + pos.side * (b.c - pos.entry) * pos.qty : cash;
      curve.push({ t: b.t, eq });
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? (peak - eq) / peak * 100 : 0;
      if (dd > maxDD) maxDD = dd;
      if (r.maxDrawdownPct > 0 && dd >= r.maxDrawdownPct && !killed) {
        killed = true;
        if (pos) close(i, b.c, "kill switch");
      }
      if (cash <= 0 && !pos) liquidated = liquidated || cash <= 0;
    }
    if (pos) close(bars.length - 1, bars[bars.length - 1].c, "end");
    const st = stats(r.startCash, cash, trades, curve, maxDD, fees, bars, bars_in, liquidated, killed);
    st.slPctUsed = r.slPct; st.stopForced = stopForced; st.funding = Math.round(funding * 100) / 100;
    // buy and hold over the bars that were scored
    const first = bars.find((x) => x.t >= (cfg.from || 0)) || bars[0];
    st.buyHoldPct = Math.round((bars[bars.length - 1].c / first.o - 1) * 10000) / 100;
    return { stats: st, trades, curve };
  }

  // TradingView-style report extras: Sortino, expectancy, average win and loss, how much of the
  // profit the single best trade made, the longest losing run and the average hold
  function extra(trades, rets, mean, bars, gw) {
    const r2 = (x) => Math.round(x * 100) / 100;
    const down = rets.filter((x) => x < 0), dsd = Math.sqrt(down.reduce((s, x) => s + x * x, 0) / (rets.length || 1));
    const w = trades.filter((t) => t.pnl > 0), l = trades.filter((t) => t.pnl <= 0);
    let run = 0, worstRun = 0; for (const t of trades) { run = t.pnl <= 0 ? run + 1 : 0; worstRun = Math.max(worstRun, run); }
    const best = trades.reduce((m, t) => Math.max(m, t.pnl), 0), worst = trades.reduce((m, t) => Math.min(m, t.pnl), 0);
    return {
      sortino: dsd > 0 ? r2((mean / dsd) * Math.sqrt(barsPerYear(bars))) : 0,
      expectancy: trades.length ? r2(trades.reduce((s, t) => s + t.pnl, 0) / trades.length) : 0,
      avgWin: w.length ? r2(w.reduce((s, t) => s + t.pnl, 0) / w.length) : 0,
      avgLoss: l.length ? r2(l.reduce((s, t) => s + t.pnl, 0) / l.length) : 0,
      bestTrade: r2(best), worstTrade: r2(worst), bestShare: gw > 0 ? r2((best / gw) * 100) : 0,
      lossRun: worstRun, avgBars: trades.length ? r2(trades.reduce((s, t) => s + (t.bars || 0), 0) / trades.length) : 0,
    };
  }

  function barsPerYear(bars) {
    if (bars.length < 2) return 8760;
    const step = (bars[bars.length - 1].t - bars[0].t) / (bars.length - 1);
    return (365 * 86400000) / step;
  }

  function stats(start, end, trades, curve, maxDD, fees, bars, barsIn, liquidated, killed) {
    const wins = trades.filter((t) => t.pnl > 0), losses = trades.filter((t) => t.pnl <= 0);
    const gw = wins.reduce((s, t) => s + t.pnl, 0), gl = -losses.reduce((s, t) => s + t.pnl, 0);
    const rets = [];
    for (let i = 1; i < curve.length; i++) if (curve[i - 1].eq > 0) rets.push(curve[i].eq / curve[i - 1].eq - 1);
    const mean = rets.reduce((s, x) => s + x, 0) / (rets.length || 1);
    const sd = Math.sqrt(rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length || 1));
    const r2 = (x) => Math.round(x * 100) / 100;
    return {
      startCash: start, endEquity: r2(end), pnl: r2(end - start), returnPct: r2(((end - start) / start) * 100),
      trades: trades.length, wins: wins.length, losses: losses.length,
      winRate: trades.length ? r2((wins.length / trades.length) * 100) : 0,
      profitFactor: gl > 0 ? r2(gw / gl) : gw > 0 ? 99 : 0,
      maxDrawdownPct: r2(maxDD), fees: r2(fees),
      sharpe: sd > 0 ? r2((mean / sd) * Math.sqrt(barsPerYear(bars))) : 0,
      exposurePct: bars.length ? r2((barsIn / bars.length) * 100) : 0,
      liquidations: trades.filter((t) => t.why === "liquidated").length,
      liquidated, killed, ...extra(trades, rets, mean, bars, gw),
    };
  }

  // ---------------------------------------------------------------- optimizer (walk-forward)
  function combos(grid) {
    const keys = Object.keys(grid);
    let out = [{}];
    for (const k of keys) out = out.flatMap((o) => grid[k].map((v) => Object.assign({}, o, { [k]: v })));
    return out;
  }

  const score = (s) => (s.trades < 5 || s.liquidated ? -Infinity : s.returnPct / (1 + s.maxDrawdownPct));

  // Tunes one agent on the first part of the data and reports how the pick did on the rest,
  // so a lucky fit shows up as a bad out-of-sample number.
  function pickBest(bars, agentId, risk) {
    const a = AGENTS[agentId];
    let best = null;
    for (const p of combos(a.grid)) {
      const params = Object.assign({}, a.defaults, p);
      if (params.fast !== undefined && params.slow !== undefined && params.fast >= params.slow) continue;
      if (params.mid !== undefined && !(params.fast < params.mid && params.mid < params.slow)) continue;
      const s = backtest(bars, { mode: "solo", members: [{ id: agentId, params }], risk }).stats;
      if (!best || score(s) > score(best.train)) best = { params, train: s };
    }
    return best;
  }

  function optimize(bars, agentId, risk, split = 0.7) {
    const cut = Math.floor(bars.length * split);
    const best = pickBest(bars.slice(0, cut), agentId, risk);
    if (!best) return null;
    best.test = backtest(bars.slice(cut), { mode: "solo", members: [{ id: agentId, params: best.params }], risk }).stats;
    return best;
  }

  // How far price can move against a fresh trade before it is liquidated, in percent.
  function liqMovePct(risk) {
    const r = Object.assign({}, DEFAULT_RISK, risk || {});
    const share = r.margin === "isolated" ? r.leverage : (r.pct / 100) * r.leverage; // position size / what backs it
    return Math.max(0, (100 / share) * (1 - r.maintenance * share));
  }

  // ---------------------------------------------------------------- leverage lab
  function leverageLab(bars, cfg, levels = [1, 3, 10, 50, 100, 500, 1000]) {
    return levels.map((lev) => {
      const risk = Object.assign({}, cfg.risk || {}, { leverage: lev });
      const s = backtest(bars, Object.assign({}, cfg, { risk })).stats;
      return { leverage: lev, liqMovePct: Math.round(liqMovePct(risk) * 1000) / 1000, ...s };
    });
  }

  // ---------------------------------------------------------------- arena
  // Every agent is tuned on the first part of the prices, then they all race on the part none of
  // them has seen. A council of the top three and a regime desk race too. Ranked by the race only.
  function arena(bars, risk, opts = {}) {
    const split = opts.split || 0.6, points = opts.points || 60;
    const cut = Math.floor(bars.length * split);
    const race = bars.slice(cut);
    const entrants = [];
    for (const id of Object.keys(AGENTS)) {
      const tuned = pickBest(bars.slice(0, cut), id, risk);
      const params = tuned ? tuned.params : AGENTS[id].defaults;
      entrants.push({ key: id, name: AGENTS[id].name, role: AGENTS[id].role, vembit: AGENTS[id].vembit !== false,
        cfg: { mode: "solo", members: [{ id, params }], risk } });
    }
    const runAll = (list, warm) => list.map((e) => {
      // give indicators the tuning stretch to warm up, but only score the race bars
      const all = bars.slice(Math.max(0, cut - warm));
      const res = backtest(all, e.cfg);
      const startT = race[0].t;
      const curve = res.curve.filter((pt) => pt.t >= startT);
      const base = curve.length ? curve[0].eq : risk.startCash || DEFAULT_RISK.startCash;
      const trades = res.trades.filter((t) => t.entryT >= startT);
      const scale = (DEFAULT_RISK.startCash) / (base || 1);
      const eq = curve.map((pt) => pt.eq * scale);
      const step = Math.max(1, Math.floor(eq.length / points));
      const path = eq.filter((_, k) => k % step === 0 || k === eq.length - 1);
      let peak = -Infinity, dd = 0;
      for (const v of eq) { peak = Math.max(peak, v); dd = Math.max(dd, peak > 0 ? (peak - v) / peak * 100 : 0); }
      const end = eq.length ? eq[eq.length - 1] : DEFAULT_RISK.startCash;
      return Object.assign({}, e, {
        end, returnPct: (end / DEFAULT_RISK.startCash - 1) * 100, maxDrawdownPct: dd, trades: trades.length,
        wins: trades.filter((t) => t.pnl > 0).length, liquidated: res.stats.liquidated || end <= 0.01, path,
      });
    });
    const warm = 300;
    let results = runAll(entrants, warm);
    const top3 = results.filter((r) => r.vembit || r.role !== "learner").sort((a, b) => b.returnPct - a.returnPct).slice(0, 3);
    const extra = [
      { key: "council-top3", name: "Council of the top 3", role: "council", vembit: false,
        cfg: { mode: "council", members: top3.map((r) => r.cfg.members[0]), quorum: 2, risk } },
      { key: "regime", name: "Regime desk", role: "council", vembit: false,
        cfg: { mode: "regime", members: [entrants.find((e) => e.key === "supertrend").cfg.members[0], entrants.find((e) => e.key === "zscore-revert").cfg.members[0]], risk } },
    ];
    results = results.concat(runAll(extra, warm));
    const rankScore = (r) => (r.liquidated ? -1e9 : r.trades < 3 ? -1e6 + r.returnPct : r.returnPct - 0.5 * r.maxDrawdownPct);
    results.sort((a, b) => rankScore(b) - rankScore(a));
    results.forEach((r, k) => { r.rank = k + 1; });
    return { results, raceFrom: race[0].t, raceTo: race[race.length - 1].t, raceBars: race.length };
  }

  // ---------------------------------------------------------------- live read + risk verdict
  function readNow(bars, cfg) {
    const r = Object.assign({}, DEFAULT_RISK, cfg.risk || {});
    const { targets, votes, adx: ax } = deskTargets(bars, cfg);
    let target = 0;
    for (let i = targets.length - 1; i >= 0; i--) if (targets[i] !== null) { target = targets[i]; break; }
    const last = bars[bars.length - 1];
    const { h, l, c } = cols(bars);
    const a = atr(h, l, c, 14);
    const atrPct = (a[a.length - 1] / last.c) * 100;
    const notionalShare = (r.pct / 100) * r.leverage; // position size as a share of the account
    const liqMove = liqMovePct(r);
    const warnings = [];
    if (liqMove <= atrPct) warnings.push(`Liquidation sits ${liqMove.toFixed(2)}% away, inside one normal bar (${atrPct.toFixed(2)}%).`);
    if (r.slPct > 0 && r.slPct >= liqMove) warnings.push(`The ${r.slPct}% stop is past the liquidation point, so it can never fire.`);
    if (r.margin !== "isolated" && notionalShare > 20) warnings.push(`Cross margin: one bad trade can empty the whole account, and every bot shares it.`);
    const v = vembitCheck(r);
    for (const w of v.problems) warnings.push(w);
    if (r.leverage >= 100) warnings.push(`At ${r.leverage}x a ${(100 / r.leverage).toFixed(2)}% move against the trade wipes its margin.`);
    return { target, votes, adx: ax, price: last.c, t: last.t, atrPct, liqMovePct: liqMove, warnings };
  }

  // ---------------------------------------------------------------- Vembit hand-off
  // Vembit's own bot rules (from its simulator's answers, Dec 2026): the stop has to fire before 90%
  // of the margin is gone, and it has to be at least 4x the 0.04% round-trip cost. Past about 562x
  // no stop fits both, so Vembit refuses the bot.
  function vembitCheck(risk) {
    const r = Object.assign({}, DEFAULT_RISK, risk || {});
    const maxStop = 90 / r.leverage, minStop = 4 * 2 * r.feeRate * 100;
    const problems = [];
    if (maxStop <= minStop) problems.push(`Vembit won't run a bot at ${r.leverage}x: no stop loss is both under ${maxStop.toFixed(2)}% and above the ${minStop.toFixed(2)}% that trading costs need. The most it allows is about ${Math.floor(90 / minStop)}x.`);
    else if (!(r.slPct > 0) || r.slPct >= maxStop) problems.push(`Vembit needs a stop loss under ${maxStop.toFixed(2)}% at ${r.leverage}x.`);
    else if (r.slPct < minStop) problems.push(`Vembit needs a stop loss of at least ${minStop.toFixed(2)}% to cover trading costs.`);
    return { ok: problems.length === 0, maxStop, minStop, maxLeverage: Math.floor(90 / minStop), problems };
  }

  // Settings for a stopped Vembit draft. Only solo agents map onto a Vembit template.
  function toVembitDraft(cfg, symbol, timeframe) {
    if ((cfg.mode || "solo") !== "solo") throw new Error("Only a solo agent can run as a Vembit bot.");
    const m = cfg.members[0], a = AGENTS[m.id], r = Object.assign({}, DEFAULT_RISK, cfg.risk || {});
    if (a.vembit === false) throw new Error(`${a.name} runs on the desk only. Vembit has no bot template for it.`);
    return {
      name: `Desk · ${a.name} · ${symbol} ${timeframe}`.slice(0, 60),
      templateId: m.id, symbol, timeframe,
      params: Object.assign({}, a.defaults, m.params || {}),
      risk: {
        mode: "percent", amount: r.pct, leverage: r.leverage, slPct: r.slPct, tpPct: r.tpPct,
        maxOpen: 1, side: r.side, dailyLossLimitUsd: r.dailyLossLimitUsd, maxTradesPerDay: r.maxTradesPerDay,
      },
    };
  }

  const Desk = { ind, AGENTS, MODES, DEFAULT_RISK, deskTargets, backtest, optimize, leverageLab, arena, readNow, toVembitDraft, liquidationPrice, liqMovePct, vembitCheck };
  if (typeof module !== "undefined" && module.exports) module.exports = Desk;
  else root.Desk = Desk;
})(typeof self !== "undefined" ? self : this);
