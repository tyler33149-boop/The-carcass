from decimal import Decimal

import pytest

from carcass import change_order as co, db
from carcass.quote import Rates

# TEST PRICES ONLY: made up to check the arithmetic.
PRICES = {"ridge cap": Decimal("30"), "gable / rake trim": Decimal("25")}


def _rates():
    return Rates(labour_rate_per_hour=50, crew_size=2, overhead_pct=10, contingency_pct=5, markup_pct=20)


def _items():
    return [
        co.ChangeItem("add", "OSB sheathing (rot repair)", 6, unit_price=40, labour_hours=4),
        co.ChangeItem("remove", "Ridge cap", 4, labour_hours=1),
        co.ChangeItem("remove", "Gable / rake trim", 2, already_bought=True),
    ]


def test_change_order_matches_hand_math():
    c = co.price_change(_items(), PRICES, _rates())
    t = c["totals"]
    assert c["complete"]
    assert t["added_work"] == Decimal("607.20")  # 440 direct + 44 + 22 + 101.20 markup
    assert t["credit"] == Decimal("170.00")  # ridge cap at cost, no markup credited
    assert t["net_before_tax"] == Decimal("437.20")
    assert t["tax"] == Decimal("65.58")
    assert t["net_total"] == Decimal("502.78")
    assert t["days_added"] == Decimal("0.3")  # 4 h / (2 people x 8 h), rounded up
    assert any("already bought" in w for w in c["warnings"])


def test_credit_markup_option():
    c = co.price_change(_items(), PRICES, _rates(), credit_markup=True)
    assert c["totals"]["credit"] == Decimal("234.60")
    assert c["totals"]["net_before_tax"] == Decimal("372.60")


def test_missing_price_and_work_already_done_are_flagged():
    c = co.price_change([co.ChangeItem("add", "Snow guards", 10)], {}, _rates(), work_already_done=True)
    assert not c["complete"] and c["missing_prices"] == ["Snow guards"]
    assert "already done" in c["warnings"][0]
    assert "INCOMPLETE" in co.to_internal_text(c)


def test_contract_total_counts_signed_changes_only(tmp_path, monkeypatch):
    monkeypatch.setattr(db.config, "ALLOW_ANONYMOUS_OWNER", True)
    db.init(tmp_path / "t.db")
    co.start_job(1, "ROOF-1", "Test customer", "5891.22")
    c = co.price_change(_items(), PRICES, _rates())
    first = co.add_change_order(1, "ROOF-1", "Rot repair, drop ridge cap", c)
    assert first["number"] == "CO-1"
    s = co.contract_summary(1, "ROOF-1")
    assert s["current_before_tax"] == Decimal("5891.22") and s["pending_changes"] == Decimal("437.20")
    co.set_status(1, "ROOF-1", "CO-1", "signed")
    s = co.contract_summary(1, "ROOF-1")
    assert s["current_before_tax"] == Decimal("6328.42")
    assert s["current_total"] == Decimal("7277.68")
    with pytest.raises(ValueError):
        co.set_status(1, "ROOF-1", "CO-1", "draft")
    with pytest.raises(ValueError):
        co.start_job(1, "ROOF-1", "again", 1)


def test_bad_items_are_refused():
    with pytest.raises(ValueError):
        co.ChangeItem("swap", "x", 1)
    with pytest.raises(ValueError):
        co.ChangeItem("add", "x", -1)
