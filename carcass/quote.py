"""GC quotes priced in code, from a takeoff and the owner's own rates.

Nothing is guessed: every material is priced from the owner's price list, and a line with no
price is flagged, which marks the whole quote incomplete. Money is kept in Decimal and rounded
to the cent at each line.

Order of the totals (each one printed on the internal sheet):
  direct cost   = materials + labour + extras
  overhead      = direct cost x overhead %
  contingency   = direct cost x contingency %
  markup        = (direct cost + overhead + contingency) x markup %
  price         = direct cost + overhead + contingency + markup   (before tax)
  HST           = price x tax %
  total         = price + HST
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from . import config

CENT = Decimal("0.01")
PRICE_LIST_COLUMNS = ["item", "unit_price", "per", "source", "date"]


def _money(x) -> Decimal:
    return Decimal(str(x)).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass
class Rates:
    labour_rate_per_hour: Decimal
    crew_size: int
    hours_per_day: Decimal = Decimal("8")
    overhead_pct: Decimal = Decimal("0")
    contingency_pct: Decimal = Decimal("0")
    markup_pct: Decimal = Decimal("0")
    tax_pct: Decimal = Decimal("15")  # PEI HST
    extras: dict[str, Decimal] = field(default_factory=dict)  # e.g. {"Dumpster": 450}

    def __post_init__(self):
        for name in ("labour_rate_per_hour", "hours_per_day", "overhead_pct", "contingency_pct",
                     "markup_pct", "tax_pct"):
            v = Decimal(str(getattr(self, name)))
            if v < 0:
                raise ValueError(f"{name} can't be negative")
            setattr(self, name, v)
        if int(self.crew_size) < 1:
            raise ValueError("crew_size must be at least 1")
        self.extras = {k: _money(v) for k, v in self.extras.items()}


@dataclass
class LabourTask:
    task: str
    quantity: Decimal  # e.g. roofing squares
    unit: str  # e.g. "squares"
    per_crew_day: Decimal  # how many units the crew does in a day


# ---------- price list ----------

def price_list_path() -> Path:
    return config.DATA_DIR / "price_list.csv"


def read_price_list(text: str) -> dict[str, Decimal]:
    """CSV with columns item, unit_price, per, source, date. Blank prices are skipped."""
    prices: dict[str, Decimal] = {}
    for row in csv.DictReader(io.StringIO(text)):
        item, price = (row.get("item") or "").strip(), (row.get("unit_price") or "").strip()
        if item and price:
            prices[item.lower()] = _money(price.replace("$", "").replace(",", ""))
    return prices


def load_price_list() -> dict[str, Decimal]:
    p = price_list_path()
    return read_price_list(p.read_text()) if p.exists() else {}


def price_list_template(takeoff_result: dict) -> str:
    """A blank price list for the items in a takeoff, for the owner to fill in."""
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(PRICE_LIST_COLUMNS)
    for line in takeoff_result["lines"]:
        w.writerow([line["item"], "", "per piece", "", ""])
    return buf.getvalue()


# ---------- the quote ----------

def build_quote(takeoff_result: dict, prices: dict[str, Decimal], rates: Rates,
                labour: list[LabourTask]) -> dict:
    lines, missing = [], []
    materials = Decimal("0")
    for t in takeoff_result["lines"]:
        unit_price = prices.get(t["item"].lower())
        if unit_price is None:
            missing.append(t["item"])
            lines.append({"kind": "material", "item": t["item"], "qty": t["qty"], "unit": t["unit"],
                          "unit_price": None, "amount": None, "how": "NO PRICE: add it to the price list"})
            continue
        amount = _money(Decimal(str(t["qty"])) * unit_price)
        materials += amount
        lines.append({"kind": "material", "item": t["item"], "qty": t["qty"], "unit": t["unit"],
                      "unit_price": unit_price, "amount": amount,
                      "how": f"{t['qty']:g} x ${unit_price}"})

    labour_cost, labour_hours = Decimal("0"), Decimal("0")
    for task in labour:
        per_day = Decimal(str(task.per_crew_day))
        if per_day <= 0:
            raise ValueError(f"per_crew_day for {task.task} must be more than 0")
        days = Decimal(str(task.quantity)) / per_day
        hours = (days * rates.hours_per_day * rates.crew_size).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
        amount = _money(hours * rates.labour_rate_per_hour)
        labour_hours += hours
        labour_cost += amount
        lines.append({"kind": "labour", "item": task.task, "qty": float(hours), "unit": "person-hours",
                      "unit_price": rates.labour_rate_per_hour, "amount": amount,
                      "how": f"{task.quantity:g} {task.unit} / {per_day:g} a crew-day = {days:.2f} days "
                             f"x {rates.crew_size} people x {rates.hours_per_day:g} h"})

    extras = Decimal("0")
    for name, amount in rates.extras.items():
        extras += amount
        lines.append({"kind": "extra", "item": name, "qty": 1, "unit": "lump sum",
                      "unit_price": amount, "amount": amount, "how": "flat cost"})

    direct = materials + labour_cost + extras
    overhead = _money(direct * rates.overhead_pct / 100)
    contingency = _money(direct * rates.contingency_pct / 100)
    markup = _money((direct + overhead + contingency) * rates.markup_pct / 100)
    price = direct + overhead + contingency + markup
    tax = _money(price * rates.tax_pct / 100)
    total = price + tax
    profit = markup  # overhead pays the business; markup is what's left over

    return {
        "complete": not missing,
        "missing_prices": missing,
        "lines": lines,
        "totals": {
            "materials": materials, "labour": labour_cost, "labour_hours": labour_hours,
            "extras": extras, "direct_cost": direct, "overhead": overhead,
            "contingency": contingency, "markup": markup, "price_before_tax": price,
            "tax": tax, "total": total, "profit": profit,
            "margin_pct": (profit / price * 100).quantize(Decimal("0.1")) if price else Decimal("0"),
        },
        "rates": {"labour_rate_per_hour": rates.labour_rate_per_hour, "crew_size": rates.crew_size,
                  "overhead_pct": rates.overhead_pct, "contingency_pct": rates.contingency_pct,
                  "markup_pct": rates.markup_pct, "tax_pct": rates.tax_pct},
    }


def roof_labour(takeoff_result: dict, squares_per_crew_day) -> list[LabourTask]:
    """Labour for a steel roof: the roofing squares at the crew's daily rate."""
    squares = Decimal(str(takeoff_result["geometry"]["roofing_squares"]))
    return [LabourTask("Install steel roof (strapping, underlay, panels, trim)", squares, "squares",
                       Decimal(str(squares_per_crew_day)))]


def to_internal_text(q: dict) -> str:
    """The owner's internal sheet: every line, every total, and anything still missing."""
    t = q["totals"]
    out = ["INTERNAL: not for the customer", ""]
    for l in q["lines"]:
        amt = f"${l['amount']:,}" if l["amount"] is not None else "NO PRICE"
        out.append(f"- [{l['kind']}] {l['item']}: {l['qty']:g} {l['unit']} = {amt}  ({l['how']})")
    out += ["",
            f"Materials ${t['materials']:,} | Labour ${t['labour']:,} ({t['labour_hours']:g} h) | Extras ${t['extras']:,}",
            f"Direct cost ${t['direct_cost']:,}",
            f"+ Overhead ${t['overhead']:,} + Contingency ${t['contingency']:,} + Markup ${t['markup']:,}",
            f"Price before tax ${t['price_before_tax']:,}",
            f"HST ${t['tax']:,}  |  TOTAL ${t['total']:,}",
            f"Profit (markup) ${t['profit']:,}, {t['margin_pct']}% of the price"]
    if not q["complete"]:
        out += ["", "QUOTE INCOMPLETE. No price for: " + ", ".join(q["missing_prices"]),
                "Add them to the price list before this goes anywhere."]
    out += ["", "Prepared for the owner's review. Nothing is sent to a customer without the owner's approval."]
    return "\n".join(out)


def to_csv(q: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["kind", "item", "qty", "unit", "unit_price", "amount", "how"])
    for l in q["lines"]:
        w.writerow([l["kind"], l["item"], l["qty"], l["unit"],
                    "" if l["unit_price"] is None else l["unit_price"],
                    "" if l["amount"] is None else l["amount"], l["how"]])
    for k, v in q["totals"].items():
        w.writerow(["total", k, "", "", "", v, ""])
    return buf.getvalue()
