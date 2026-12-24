import pytest

from carcass import takeoff
from carcass.takeoff import RoofSpec


def _qty(result, start):
    return next(l["qty"] for l in result["lines"] if l["item"].startswith(start))


def test_gable_30x15_4in12_matches_hand_count():
    r = takeoff.steel_roof(RoofSpec(length_ft=30, width_ft=15, pitch_rise=4))
    g = r["geometry"]
    assert g["slope_factor"] == pytest.approx(1.0541, abs=1e-4)
    assert g["panel_length"] == "9' 0\""  # 8.5 ft run x 1.0541 = 107.5" -> cut at 108"
    assert g["roof_length_ft"] == 32  # 30 ft + 12" rake each end
    assert g["roof_area_sqft"] == 576
    assert _qty(r, "Steel roof panels") == 22  # 11 a side at 36" coverage
    assert _qty(r, "Strapping") == 36  # 6 rows x 2 x 32 ft = 384 lf + 10%, 12 ft boards
    assert _qty(r, "Eave trim") == 8
    assert _qty(r, "Gable / rake trim") == 4
    assert _qty(r, "Ridge cap") == 4
    assert _qty(r, "Inside foam") == 22
    assert _qty(r, "Panel screws") == 528
    assert _qty(r, "Synthetic underlayment") == 1


def test_shed_roof_is_one_long_slope():
    r = takeoff.steel_roof(RoofSpec(length_ft=30, width_ft=15, pitch_rise=4, style="shed"))
    g = r["geometry"]
    assert g["run_per_slope_ft"] == 17  # 15 ft + 12" overhang both walls
    assert g["panel_length"] == "18' 0\""  # 17 ft x 1.0541 = 215.04" -> cut at 216"
    assert _qty(r, "Steel roof panels") == 11
    assert _qty(r, "High-side") == 4
    assert _qty(r, "Gable / rake trim") == 4  # 2 rakes, each 18 ft = 2 pieces


def test_bad_input_is_refused():
    with pytest.raises(ValueError):
        takeoff.steel_roof(RoofSpec(length_ft=30, width_ft=15, pitch_rise=4, style="hip"))
    with pytest.raises(ValueError):
        takeoff.steel_roof(RoofSpec(length_ft=0, width_ft=15, pitch_rise=4))


def test_csv_and_text_outputs():
    r = takeoff.steel_roof(RoofSpec(length_ft=30, width_ft=15, pitch_rise=4))
    csv_text = takeoff.to_csv(r)
    assert csv_text.splitlines()[0] == "item,qty,unit,how"
    assert len(csv_text.strip().splitlines()) == 1 + len(r["lines"])
    assert "4/12 pitch" in takeoff.to_text(r)
