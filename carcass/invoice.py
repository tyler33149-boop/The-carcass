"""Invoices from a job's signed contract: deposit, progress and final draws, payments and balance.

The contract comes from the job log in change_order.py (original quote plus signed change orders).
Each draw is a percent of the contract as it stands when the invoice is made, so a signed change
order is picked up by the next invoice, and the final invoice always brings the balance to zero.
Nothing here sends anything: invoices go to the owner, who sends them.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from . import change_order
from .quote import _money


def set_payment_schedule(ws_id: int, job_id: str, draws: list[tuple[str, float]]) -> list[dict]:
    """draws: [("Deposit", 30), ("Roof dried in", 40), ("Final", 30)]. Must add up to 100."""
    if not draws:
        raise ValueError("the payment schedule needs at least one draw")
    total = sum(Decimal(str(p)) for _, p in draws)
    if total != 100:
        raise ValueError(f"draws add up to {total}%, not 100%")
    job = change_order.load_job(ws_id, job_id)
    if not job:
        raise ValueError(f"no job {job_id}")
    if job.get("invoices"):
        raise ValueError("invoices already went out on this job; the schedule can't change now")
    job["payment_schedule"] = [{"name": n, "pct": str(Decimal(str(p)))} for n, p in draws]
    job.setdefault("invoices", [])
    job.setdefault("payments", [])
    change_order._save(ws_id, job)
    return job["payment_schedule"]


def _totals(ws_id: int, job_id: str) -> tuple[dict, Decimal, Decimal, Decimal]:
    job = change_order.load_job(ws_id, job_id)
    if not job or not job.get("payment_schedule"):
        raise ValueError(f"job {job_id} has no payment schedule yet")
    summary = change_order.contract_summary(ws_id, job_id)
    invoiced = sum((Decimal(i["total"]) for i in job["invoices"]), Decimal("0"))
    paid = sum((Decimal(p["amount"]) for p in job["payments"]), Decimal("0"))
    return job, summary["current_total"], invoiced, paid


def make_invoice(ws_id: int, job_id: str, today: date | None = None, save: bool = True) -> dict:
    """Invoice the next draw. The last draw bills whatever is left of the contract.
    save=False previews it without issuing it."""
    job, contract_total, invoiced, _ = _totals(ws_id, job_id)
    n = len(job["invoices"])
    sched = job["payment_schedule"]
    if n >= len(sched):
        raise ValueError("every draw has been invoiced. A new signed change order needs its own invoice.")
    draw = sched[n]
    tax_rate = Decimal(job["tax_pct"]) / 100
    if n == len(sched) - 1:
        total = contract_total - invoiced
    else:
        total = _money(contract_total * Decimal(draw["pct"]) / 100)
    before_tax = _money(total / (1 + tax_rate))
    inv = {"number": f"{job_id}-INV-{n + 1}", "draw": draw["name"], "pct": draw["pct"],
           "date": (today or date.today()).isoformat(), "before_tax": str(before_tax),
           "tax": str(total - before_tax), "total": str(total),
           "contract_total_at_invoice": str(contract_total)}
    if save:
        job["invoices"].append(inv)
        change_order._save(ws_id, job)
    return inv


def record_payment(ws_id: int, job_id: str, amount, method: str, today: date | None = None) -> dict:
    amount = _money(amount)
    if amount <= 0:
        raise ValueError("a payment must be more than 0")
    job = change_order.load_job(ws_id, job_id)
    if not job:
        raise ValueError(f"no job {job_id}")
    pay = {"date": (today or date.today()).isoformat(), "amount": str(amount), "method": method}
    job.setdefault("payments", []).append(pay)
    change_order._save(ws_id, job)
    return pay


def statement(ws_id: int, job_id: str) -> dict:
    job, contract_total, invoiced, paid = _totals(ws_id, job_id)
    return {"job_id": job_id, "customer": job["customer"], "contract_total": contract_total,
            "invoiced": invoiced, "paid": paid, "owing_now": invoiced - paid,
            "left_to_invoice": contract_total - invoiced, "invoices": job["invoices"],
            "payments": job["payments"]}


def to_text(inv: dict, st: dict) -> str:
    return "\n".join([
        f"Invoice {inv['number']}  ({inv['date']})",
        f"For: {st['customer']}, job {st['job_id']}",
        f"{inv['draw']} ({inv['pct']}% of the contract)",
        f"Amount ${Decimal(inv['before_tax']):,}  +  HST ${Decimal(inv['tax']):,}  =  ${Decimal(inv['total']):,}",
        "",
        f"Contract total ${st['contract_total']:,} | invoiced so far ${st['invoiced']:,} | paid ${st['paid']:,}",
        f"Owing now ${st['owing_now']:,}",
        "",
        "Draft for the owner. The owner adds business details and sends it.",
    ])
