from datetime import date
from decimal import Decimal

import pytest

from carcass import change_order as co, db
from carcass import invoice


@pytest.fixture
def job(tmp_path, monkeypatch):
    monkeypatch.setattr(db.config, "ALLOW_ANONYMOUS_OWNER", True)
    db.init(tmp_path / "t.db")
    co.start_job(1, "ROOF-1", "Test customer", "5891.22")  # total with HST 6774.90
    return "ROOF-1"


def test_draws_pick_up_signed_change_orders_and_final_clears_balance(job):
    invoice.set_payment_schedule(1, job, [("Deposit", 30), ("Dried in", 40), ("Final", 30)])
    i1 = invoice.make_invoice(1, job, date(2026, 12, 3))
    assert Decimal(i1["total"]) == Decimal("2032.47")  # 30% of 6774.90
    assert Decimal(i1["before_tax"]) + Decimal(i1["tax"]) == Decimal(i1["total"])
    invoice.record_payment(1, job, "2032.47", "e-Transfer")

    # a signed change order of 437.20 + HST arrives before the second draw
    c = co.price_change([co.ChangeItem("add", "x", 1, unit_price="437.20")],
                        {}, co.Rates(labour_rate_per_hour=0, crew_size=1))
    co.add_change_order(1, job, "extra", c)
    co.set_status(1, job, "CO-1", "signed")
    i2 = invoice.make_invoice(1, job)
    contract = co.contract_summary(1, job)["current_total"]
    assert contract == Decimal("7277.68")
    assert Decimal(i2["total"]) == Decimal("2911.07")  # 40% of 7277.68
    i3 = invoice.make_invoice(1, job)
    st = invoice.statement(1, job)
    assert st["invoiced"] == contract and st["left_to_invoice"] == 0
    assert Decimal(i3["total"]) == contract - Decimal("2032.47") - Decimal("2911.07")
    assert st["owing_now"] == contract - Decimal("2032.47")
    with pytest.raises(ValueError):
        invoice.make_invoice(1, job)


def test_schedule_must_add_to_100_and_lock_after_first_invoice(job):
    with pytest.raises(ValueError):
        invoice.set_payment_schedule(1, job, [("Deposit", 30), ("Final", 60)])
    invoice.set_payment_schedule(1, job, [("Deposit", 50), ("Final", 50)])
    invoice.make_invoice(1, job)
    with pytest.raises(ValueError):
        invoice.set_payment_schedule(1, job, [("All", 100)])


def test_bad_payments_refused(job):
    with pytest.raises(ValueError):
        invoice.record_payment(1, job, 0, "cash")


def test_preview_issues_nothing(job):
    invoice.set_payment_schedule(1, job, [("Deposit", 30), ("Final", 70)])
    p = invoice.make_invoice(1, job, save=False)
    assert p["number"] == "ROOF-1-INV-1"
    assert invoice.statement(1, job)["invoiced"] == 0
