from decimal import Decimal

import pytest

from carcass import quote, takeoff
from carcass.takeoff import RoofSpec

# TEST PRICES ONLY: made up to check the arithmetic. Not real supplier prices.
TEST_PRICE_LIST = """item,unit_price,per,source,date
Steel roof panels,60,per piece,test,
Strapping / purlins (1x4),5,per piece,test,
Eave trim / drip edge,25,per piece,test,
Gable / rake trim,25,per piece,test,
Ridge cap,30,per piece,test,
Inside foam closures (eave),3,per piece,test,
Outside foam closures (under ridge cap),3,per piece,test,
"Panel screws (#10 x 1-1/2"" w/ washer)",0.20,each,test,
Trim / stitch screws,0.20,each,test,
Synthetic underlayment,150,per roll,test,
"""


def _roof():
    return takeoff.steel_roof(RoofSpec(length_ft=30, width_ft=15, pitch_rise=4))


def _rates():
    return quote.Rates(labour_rate_per_hour=50, crew_size=2, overhead_pct=10, contingency_pct=5,
                       markup_pct=20, extras={"Dumpster": 400})


def test_roof_quote_matches_hand_math():
    roof = _roof()
    q = quote.build_quote(roof, quote.read_price_list(TEST_PRICE_LIST), _rates(),
                          quote.roof_labour(roof, squares_per_crew_day=3))
    t = q["totals"]
    assert q["complete"] and q["missing_prices"] == []
    assert t["materials"] == Decimal("2334.00")
    assert t["labour_hours"] == Decimal("30.7")  # 5.76 sq / 3 a day = 1.92 days x 2 x 8 h
    assert t["labour"] == Decimal("1535.00")
    assert t["direct_cost"] == Decimal("4269.00")
    assert t["overhead"] == Decimal("426.90")
    assert t["contingency"] == Decimal("213.45")
    assert t["markup"] == Decimal("981.87")
    assert t["price_before_tax"] == Decimal("5891.22")
    assert t["tax"] == Decimal("883.68")
    assert t["total"] == Decimal("6774.90")
    assert t["margin_pct"] == Decimal("16.7")


def test_missing_price_marks_quote_incomplete_and_never_guesses():
    roof = _roof()
    prices = quote.read_price_list(TEST_PRICE_LIST)
    del prices["ridge cap"]
    q = quote.build_quote(roof, prices, _rates(), [])
    assert not q["complete"]
    assert q["missing_prices"] == ["Ridge cap"]
    ridge = next(l for l in q["lines"] if l["item"] == "Ridge cap")
    assert ridge["amount"] is None
    assert "QUOTE INCOMPLETE" in quote.to_internal_text(q)


def test_price_list_reads_dollar_signs_and_skips_blanks():
    p = quote.read_price_list("item,unit_price,per,source,date\nA,\"$1,234.5\",each,,\nB,,each,,\n")
    assert p == {"a": Decimal("1234.50")}


def test_template_lists_every_takeoff_item_with_blank_prices():
    roof = _roof()
    rows = quote.price_list_template(roof).strip().splitlines()
    assert rows[0] == "item,unit_price,per,source,date"
    assert len(rows) == 1 + len(roof["lines"])


def test_bad_rates_are_refused():
    with pytest.raises(ValueError):
        quote.Rates(labour_rate_per_hour=-1, crew_size=2)
    with pytest.raises(ValueError):
        quote.Rates(labour_rate_per_hour=50, crew_size=0)
    with pytest.raises(ValueError):
        quote.build_quote(_roof(), {}, _rates(), [quote.LabourTask("x", Decimal(1), "sq", Decimal(0))])
