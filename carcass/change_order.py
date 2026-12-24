"""Change orders: a priced change against a signed quote, and the running contract total.

Rules (each one can be changed by the owner's rates, never guessed):
- Added work is priced like a quote: materials from the owner's price list, labour at the
  owner's rate, then overhead, contingency and markup on the added work.
- Removed work comes off as a credit at direct cost (overhead and markup are not credited back
  unless `credit_markup` is on). Material already bought or cut is never credited: it's flagged.
- HST applies to the net change.
- Extra days come from the added labour hours and the crew size.
- No extra work should start before the customer signs. A change that's already done is flagged.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from decimal import ROUND_UP, Decimal

from . import trades_store
from .quote import Rates, _money

STATUSES = ("draft", "approved", "signed", "void")


@dataclass
class ChangeItem:
    action: str  # "add" or "remove"
    item: str
    qty: Decimal
    unit_price: Decimal | None = None  # None: take it from the price list
    labour_hours: Decimal = Decimal("0")  # person-hours this line adds or saves
    already_bought: bool = False  # for a removal: material already bought or cut

    def __post_init__(self):
        if self.action not in ("add", "remove"):
            raise ValueError("action must be 'add' or 'remove'")
        self.qty = Decimal(str(self.qty))
        self.labour_hours = Decimal(str(self.labour_hours))
        if self.qty < 0 or self.labour_hours < 0:
            raise ValueError("qty and labour_hours can't be negative")
        if self.unit_price is not None:
            self.unit_price = _money(self.unit_price)


def price_change(items: list[ChangeItem], prices: dict[str, Decimal], rates: Rates,
                 admin_fee: Decimal = Decimal("0"), credit_markup: bool = False,
                 work_already_done: bool = False) -> dict:
    lines, missing, warnings = [], [], []
    add_direct = Decimal("0")
    remove_direct = Decimal("0")
    add_hours = Decimal("0")

    for it in items:
        price = it.unit_price if it.unit_price is not None else prices.get(it.item.lower())
        labour = _money(it.labour_hours * rates.labour_rate_per_hour)
        if price is None and it.qty > 0:
            missing.append(it.item)
            lines.append({"action": it.action, "item": it.item, "qty": it.qty, "unit_price": None,
                          "material": None, "labour": labour, "amount": None,
                          "how": "NO PRICE: add it to the price list or give a price"})
            continue
        material = _money(it.qty * (price or Decimal("0")))
        if it.action == "remove" and it.already_bought:
            warnings.append(f"{it.item}: already bought or cut, so the material isn't credited.")
            material = Decimal("0")
        amount = material + labour
        if it.action == "add":
            add_direct += amount
            add_hours += it.labour_hours
        else:
            remove_direct += amount
        lines.append({"action": it.action, "item": it.item, "qty": it.qty, "unit_price": price,
                      "material": material, "labour": labour, "amount": amount if it.action == "add" else -amount,
                      "how": f"{it.qty:g} x ${price or 0} + {it.labour_hours:g} h x ${rates.labour_rate_per_hour}"})

    admin_fee = _money(admin_fee)
    add_base = add_direct + admin_fee
    overhead = _money(add_base * rates.overhead_pct / 100)
    contingency = _money(add_base * rates.contingency_pct / 100)
    markup = _money((add_base + overhead + contingency) * rates.markup_pct / 100)
    adds_total = add_base + overhead + contingency + markup

    if credit_markup:
        r_over = _money(remove_direct * rates.overhead_pct / 100)
        r_cont = _money(remove_direct * rates.contingency_pct / 100)
        r_mark = _money((remove_direct + r_over + r_cont) * rates.markup_pct / 100)
        credit = remove_direct + r_over + r_cont + r_mark
    else:
        credit = remove_direct

    net = adds_total - credit
    tax = _money(net * rates.tax_pct / 100)
    day_hours = rates.hours_per_day * rates.crew_size
    days_added = (add_hours / day_hours).quantize(Decimal("0.1"), rounding=ROUND_UP) if add_hours else Decimal("0")

    if work_already_done:
        warnings.insert(0, "This work is already done without a signed change order. Get it signed today.")

    return {
        "complete": not missing,
        "missing_prices": missing,
        "warnings": warnings,
        "lines": lines,
        "totals": {"added_work": adds_total, "admin_fee": admin_fee, "overhead": overhead,
                   "contingency": contingency, "markup": markup, "credit": credit,
                   "net_before_tax": net, "tax": tax, "net_total": net + tax,
                   "days_added": days_added, "profit_on_change": markup},
    }


# ---------- the job's contract log ----------

def _job_doc(job_id: str) -> str:
    safe = "".join(c for c in job_id if c.isalnum() or c in "-_")
    if not safe:
        raise ValueError("job_id needs letters or numbers")
    return f"job:{safe}"


def load_job(ws_id: int, job_id: str) -> dict | None:
    body = trades_store.load(ws_id, _job_doc(job_id))
    return json.loads(body) if body else None


def _save(ws_id: int, job: dict) -> None:
    trades_store.save(ws_id, _job_doc(job["job_id"]), json.dumps(job, default=str))


def start_job(ws_id: int, job_id: str, customer: str, original_price_before_tax, tax_pct=15) -> dict:
    if load_job(ws_id, job_id):
        raise ValueError(f"job {job_id} already exists")
    job = {"job_id": job_id, "customer": customer,
           "original_price_before_tax": str(_money(original_price_before_tax)),
           "tax_pct": str(tax_pct), "change_orders": []}
    _save(ws_id, job)
    return job


def add_change_order(ws_id: int, job_id: str, description: str, change: dict) -> dict:
    job = load_job(ws_id, job_id)
    if not job:
        raise ValueError(f"no job {job_id}: start it from the signed quote first")
    if not change["complete"]:
        raise ValueError("this change order has items with no price; it can't be logged yet")
    number = len(job["change_orders"]) + 1
    co = {"number": f"CO-{number}", "description": description, "status": "draft",
          "net_before_tax": str(change["totals"]["net_before_tax"]),
          "days_added": str(change["totals"]["days_added"])}
    job["change_orders"].append(co)
    _save(ws_id, job)
    return co


def set_status(ws_id: int, job_id: str, number: str, status: str) -> dict:
    if status not in STATUSES:
        raise ValueError(f"status must be one of {STATUSES}")
    job = load_job(ws_id, job_id)
    for co in (job or {}).get("change_orders", []):
        if co["number"] == number:
            order = {"draft": 0, "approved": 1, "signed": 2}
            if status in order and order[status] < order.get(co["status"], 0):
                raise ValueError(f"{number} is already {co['status']}")
            co["status"] = status
            _save(ws_id, job)
            return co
    raise ValueError(f"no {number} on job {job_id}")


def contract_summary(ws_id: int, job_id: str) -> dict:
    """Current contract = original + signed change orders. Drafts and approvals are listed apart."""
    job = load_job(ws_id, job_id)
    if not job:
        raise ValueError(f"no job {job_id}")
    original = Decimal(job["original_price_before_tax"])
    signed = sum((Decimal(c["net_before_tax"]) for c in job["change_orders"] if c["status"] == "signed"),
                 Decimal("0"))
    pending = sum((Decimal(c["net_before_tax"]) for c in job["change_orders"]
                   if c["status"] in ("draft", "approved")), Decimal("0"))
    current = original + signed
    tax = _money(current * Decimal(job["tax_pct"]) / 100)
    return {"job_id": job_id, "customer": job["customer"], "original": original,
            "signed_changes": signed, "pending_changes": pending, "current_before_tax": current,
            "tax": tax, "current_total": current + tax,
            "days_added_signed": sum((Decimal(c["days_added"]) for c in job["change_orders"]
                                      if c["status"] == "signed"), Decimal("0")),
            "change_orders": job["change_orders"]}


def to_internal_text(change: dict) -> str:
    t = change["totals"]
    out = ["CHANGE ORDER (internal: not for the customer)", ""]
    for l in change["lines"]:
        amt = "NO PRICE" if l["amount"] is None else f"${l['amount']:,}"
        out.append(f"- {l['action'].upper()} {l['item']}: {amt}  ({l['how']})")
    out += ["",
            f"Added work ${t['added_work']:,} (incl. admin fee ${t['admin_fee']:,}, overhead ${t['overhead']:,}, "
            f"contingency ${t['contingency']:,}, markup ${t['markup']:,})",
            f"Credit -${t['credit']:,}",
            f"Net change ${t['net_before_tax']:,} + HST ${t['tax']:,} = ${t['net_total']:,}",
            f"Days added: {t['days_added']:g}  |  Profit on this change: ${t['profit_on_change']:,}"]
    for w in change["warnings"]:
        out.append(f"WARNING: {w}")
    if not change["complete"]:
        out.append("INCOMPLETE. No price for: " + ", ".join(change["missing_prices"]))
    out.append("No extra work starts until the customer signs. The owner approves before it's sent.")
    return "\n".join(out)
