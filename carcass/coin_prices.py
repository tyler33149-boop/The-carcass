"""Daily and live prices for the twelve coins in Crash Test (practice.py), read once for every customer.

They come from CoinGecko, whose paid plans allow a product that charges. Its terms shape this file (read 29 December
2026): prices are read again at least every 24 hours, and nothing outlives the plan, so they stay in this process's
memory and never reach the disk or the database. To use another source, replace `_read_days` and `_read_live`; nothing
else knows where the prices come from.
"""

import logging
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import httpx

from . import config

log = logging.getLogger("carcass.coin_prices")

COINS = {"BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana", "XRP": "ripple", "DOGE": "dogecoin", "ADA": "cardano",
         "LINK": "chainlink", "LTC": "litecoin", "AVAX": "avalanche-2", "BNB": "binancecoin", "SUI": "sui", "NEAR": "near"}

DAY = 86_400
READY = 40 * 60      # yesterday's candle is there about 35 minutes after midnight, UTC
KEEP = DAY           # the oldest copy that may be used
LOOK_AGAIN = 600     # while the newest day is still missing
LIVE_FOR = 30        # one read of the live prices serves everyone this long
WAIT = 30            # after a failed read, how long before the source is asked again
PAUSE = 1.0          # before the one retry of a call that failed
FIRST = datetime(2018, 2, 9, 12, tzinfo=timezone.utc).timestamp()   # noon on the first day CoinGecko has
WINDOW = 179 * DAY   # it answers at most 180 days at a time
HOLE = 8 * DAY * 1000


class PriceError(RuntimeError):
    """Why there are no prices, in words for the owner."""


_locks = {coin: threading.Lock() for coin in [*COINS, "live"]}
_copies: dict[str, tuple[float, object]] = {}    # coin (or "live") -> when it was read, and what came
_failed: dict[str, tuple[float, str]] = {}


def forget() -> None:
    """Drop every price held here."""
    _copies.clear()
    _failed.clear()


def _now() -> float:
    return time.time()


def _shared(name: str, read, fresh, keep: float):
    """One copy for everyone: whoever finds it old reads it again, the others wait for that same read."""
    hit = _copies.get(name)
    if hit and fresh(hit, _now()):
        return hit[1]
    with _locks[name]:
        now, hit = _now(), _copies.get(name)
        if hit and fresh(hit, now):
            return hit[1]
        at, why = _failed.get(name, (0.0, ""))
        if not 0 <= now - at < WAIT:
            try:
                got = read(now)
                _copies[name] = (now, got)
                _failed.pop(name, None)
                return got
            except PriceError as e:
                why = str(e)
                _failed[name] = (now, why)
                log.warning("No %s prices: %s", name, why)
        if hit and now - hit[0] < keep:
            return hit[1]
        _copies.pop(name, None)
        raise PriceError(why)


def _days_fresh(hit, now: float) -> bool:
    read_at, bars = hit
    newest = ((now - READY) // DAY - 1) * DAY * 1000      # the last finished day that should be in by now
    age = now - read_at
    return 0 <= age < (KEEP if bars[-1][0] >= newest else LOOK_AGAIN)


def days(coin: str) -> list[tuple]:
    """Every finished day since February 2018, oldest first: (opening time in ms, open, high, low, close)."""
    return _shared(coin, lambda now: _read_days(COINS[coin], now), _days_fresh, KEEP)


def live() -> dict[str, tuple[float, int]]:
    """Each coin's latest price in US dollars, and when it was set in ms."""
    return _shared("live", lambda now: _read_live(), lambda hit, now: 0 <= now - hit[0] < LIVE_FOR, 0)


# ---- CoinGecko -----------------------------------------------------------------------------------

def _get(path: str, params: dict):
    """One call, tried twice. The key goes in a header, never in the address, so it can't end up in a log."""
    why = ""
    for go in (1, 2):
        if go == 2:
            time.sleep(PAUSE)
        try:
            r = httpx.get(f"{config.COINGECKO_API}/{path}", params=params, timeout=8,
                          headers={"x-cg-pro-api-key": config.COINGECKO_KEY, "Accept": "application/json"})
        except httpx.HTTPError as e:
            why = f"CoinGecko didn't answer ({e.__class__.__name__})."
            continue
        if r.status_code == 200:
            try:
                return r.json()
            except ValueError as e:
                raise PriceError("CoinGecko sent something that isn't JSON.") from e
        if r.status_code in (401, 403):
            raise PriceError(f"CoinGecko refused the key (HTTP {r.status_code}). Check CARCASS_COINGECKO_KEY, and that "
                             "its plan is Analyst or higher: the smaller one has no daily history back to 2018.")
        why = f"CoinGecko answered HTTP {r.status_code}."
        if r.status_code != 429 and r.status_code < 500:
            break
    raise PriceError(why)


def _read_days(coin_id: str, now: float) -> list[tuple]:
    # The windows meet at noon, and candles are stamped at midnight, so no day falls on an edge.
    edges = [FIRST]
    while edges[-1] < now:
        edges.append(min(now, edges[-1] + WINDOW))
    at = [datetime.fromtimestamp(e, timezone.utc).strftime("%Y-%m-%dT%H:%M") for e in edges]
    with ThreadPoolExecutor(6) as pool:   # one page that fails stops those that haven't started
        pages = list(pool.map(lambda w: _get(f"coins/{coin_id}/ohlc/range", {
            "vs_currency": "usd", "from": w[0], "to": w[1], "interval": "daily"}), zip(at, at[1:])))
    bars = _bars([row for page in pages if isinstance(page, list) for row in page], now)
    if not bars:
        raise PriceError(f"CoinGecko sent no daily prices for {coin_id}.")
    for t, later in zip([b[0] for b in bars], [b[0] for b in bars[1:]] + [now * 1000]):
        if later - t > HOLE:   # a page that came back empty would look like a jump in the price
            day = datetime.fromtimestamp(t / 1000, timezone.utc).date()
            raise PriceError(f"CoinGecko left a hole in {coin_id}'s daily prices after {day}.")
    return bars


def _bars(rows: list, now: float) -> list[tuple]:
    """Finished days only. CoinGecko stamps a candle with the midnight it closed; here a day goes by when it opened."""
    out = {}
    for row in rows:
        if not isinstance(row, list) or len(row) < 5 or not all(isinstance(x, (int, float)) and math.isfinite(x) for x in row[:5]):
            continue
        shut, o, h, l, c = row[:5]
        if shut % (DAY * 1000) or shut > now * 1000 or min(o, h, l, c) <= 0:
            continue
        t = int(shut) - DAY * 1000
        out[t] = (t, o, max(o, h, c), min(o, l, c), c)
    return [out[t] for t in sorted(out)]


def _read_live() -> dict[str, tuple[float, int]]:
    got = _get("simple/price", {"ids": ",".join(COINS.values()), "vs_currencies": "usd", "include_last_updated_at": "true"})
    out = {}
    for coin, coin_id in COINS.items():
        x = got.get(coin_id) if isinstance(got, dict) else None
        price = x.get("usd") if isinstance(x, dict) else None
        if isinstance(price, (int, float)) and math.isfinite(price) and price > 0:
            at = x.get("last_updated_at")
            out[coin] = (price, int((at if isinstance(at, (int, float)) else _now()) * 1000))
    if not out:
        raise PriceError("CoinGecko sent no live prices.")
    return out
