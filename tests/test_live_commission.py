"""Crew commission on real sales (live/carcass-live.html): Tyler set it to 4% of each sale, paid as credits."""
import pathlib
import re

PAGE = pathlib.Path(__file__).resolve().parent.parent / "live" / "carcass-live.html"


def test_commission_is_four_percent():
    page = PAGE.read_text()
    assert re.search(r"\bCOMMISSION = 0\.04\b", page)
    assert "COMMISSION = 0.10" not in page


def test_every_way_to_log_a_sale_pays_the_crew():
    page = PAGE.read_text()
    adds = [m.start() for m in re.finditer(r'db\.collection\("sales"\)\.add\(', page)]
    assert len(adds) == 2   # Money tab (lgAdd) and the City's "Log a sale" (saleLog)
    for at in adds:
        assert "payCommission(amount)" in page[at:at + 600]
