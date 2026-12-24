"""Material takeoffs, done in code so every number can be checked.

Phase 1 covers a ribbed steel roof (gable or shed) over wood strapping. Every quantity comes
with the formula that produced it, so the owner can check the takeoff line by line.
Pricing is not done here: quantities only. Fastener counts are typical figures and must be
checked against the panel maker's fastening schedule for the site's wind and snow loads.
"""

from __future__ import annotations

import csv
import io
import math
from dataclasses import asdict, dataclass

STYLES = ("gable", "shed")


@dataclass
class RoofSpec:
    length_ft: float  # building length along the ridge (gable) or along the high and low walls (shed)
    width_ft: float  # building width the roof spans, wall to wall
    pitch_rise: float  # rise per 12 of run, e.g. 4 for 4/12
    style: str = "gable"
    eave_overhang_in: float = 12.0  # horizontal overhang at each eave
    rake_overhang_in: float = 12.0  # overhang at each gable end
    panel_coverage_in: float = 36.0  # net coverage width of one steel panel
    purlin_spacing_in: float = 24.0  # strapping (purlin) spacing up the slope
    purlin_stock_ft: float = 12.0  # length of strapping boards bought
    purlin_waste_pct: float = 10.0
    trim_piece_ft: float = 10.0  # length of trim pieces bought
    trim_lap_in: float = 6.0  # overlap where two trim pieces meet
    closure_piece_ft: float = 3.0  # length of one foam closure strip
    screws_per_panel_per_purlin: int = 4
    trim_screws_per_ft: float = 1.0
    underlay_roll_sqft: float = 1000.0
    underlay_waste_pct: float = 10.0


@dataclass
class Line:
    item: str
    qty: float
    unit: str
    how: str  # the formula, in plain words


def _check(s: RoofSpec) -> None:
    if s.style not in STYLES:
        raise ValueError(f"style must be one of {STYLES}")
    for name in ("length_ft", "width_ft", "pitch_rise", "panel_coverage_in", "purlin_spacing_in",
                 "purlin_stock_ft", "trim_piece_ft", "closure_piece_ft"):
        if getattr(s, name) <= 0:
            raise ValueError(f"{name} must be more than 0")
    if s.trim_lap_in * 1.0 >= s.trim_piece_ft * 12:
        raise ValueError("trim_lap_in must be shorter than a trim piece")
    if s.pitch_rise > 24:
        raise ValueError("pitch_rise over 24/12 is not a roof this takes off")


def _pieces(run_ft: float, piece_ft: float, lap_in: float) -> int:
    """Trim pieces to cover a run, each joint lapped."""
    if run_ft <= piece_ft:
        return 1
    effective = piece_ft - lap_in / 12
    return 1 + math.ceil((run_ft - piece_ft) / effective)


def _fmt_ft_in(ft: float) -> str:
    total_in = math.ceil(round(ft * 12, 6))
    return f"{total_in // 12}' {total_in % 12}\""


def steel_roof(s: RoofSpec) -> dict:
    """Takeoff for a ribbed steel roof. Returns the geometry, the lines and the assumptions."""
    _check(s)
    slope = math.sqrt(12**2 + s.pitch_rise**2) / 12  # slope length per foot of run
    eave, rake = s.eave_overhang_in / 12, s.rake_overhang_in / 12
    roof_len = s.length_ft + 2 * rake  # along the eave, with both rakes
    sides = 2 if s.style == "gable" else 1
    run = (s.width_ft / 2 + eave) if s.style == "gable" else (s.width_ft + 2 * eave)
    panel_len = math.ceil(round(run * slope * 12, 6)) / 12  # cut to the inch, rounded up
    area = sides * panel_len * roof_len

    panels_per_side = math.ceil(round(roof_len * 12 / s.panel_coverage_in, 6))
    panels = sides * panels_per_side
    rows = math.ceil(round(panel_len * 12 / s.purlin_spacing_in, 6)) + 1
    purlin_lf = sides * rows * roof_len
    purlin_pcs = math.ceil(purlin_lf * (1 + s.purlin_waste_pct / 100) / s.purlin_stock_ft)

    eave_run = sides * roof_len  # every eave edge
    rake_run = 2 * sides * panel_len  # both ends of every slope
    top_run = roof_len  # ridge (gable) or high side (shed)
    eave_pcs = _pieces(roof_len, s.trim_piece_ft, s.trim_lap_in) * sides
    rake_pcs = _pieces(panel_len, s.trim_piece_ft, s.trim_lap_in) * 2 * sides
    top_pcs = _pieces(roof_len, s.trim_piece_ft, s.trim_lap_in)
    closures_each = math.ceil(round(roof_len / s.closure_piece_ft, 6)) * sides

    panel_screws = panels * rows * s.screws_per_panel_per_purlin
    trim_screws = math.ceil((eave_run + rake_run + top_run) * s.trim_screws_per_ft)
    rolls = math.ceil(area * (1 + s.underlay_waste_pct / 100) / s.underlay_roll_sqft)

    top_name = "Ridge cap" if s.style == "gable" else "High-side (peak) flashing"
    top_closure = "Outside foam closures (under ridge cap)" if s.style == "gable" else "Outside foam closures (high side)"
    lines = [
        Line("Steel roof panels", panels, f"pcs @ {_fmt_ft_in(panel_len)}",
             f"{sides} side(s) x ceil({roof_len:.2f} ft roof length x 12 / {s.panel_coverage_in:g}\" coverage)"),
        Line("Strapping / purlins (1x4)", purlin_pcs, f"pcs @ {s.purlin_stock_ft:g} ft",
             f"{rows} rows per slope x {sides} side(s) x {roof_len:.2f} ft = {purlin_lf:.1f} lf, +{s.purlin_waste_pct:g}% waste"),
        Line("Eave trim / drip edge", eave_pcs, f"pcs @ {s.trim_piece_ft:g} ft",
             f"{roof_len:.2f} ft per eave x {sides} eave(s), {s.trim_lap_in:g}\" laps"),
        Line("Gable / rake trim", rake_pcs, f"pcs @ {s.trim_piece_ft:g} ft",
             f"{panel_len:.2f} ft slope x {2 * sides} rake edge(s), {s.trim_lap_in:g}\" laps"),
        Line(top_name, top_pcs, f"pcs @ {s.trim_piece_ft:g} ft",
             f"{roof_len:.2f} ft, {s.trim_lap_in:g}\" laps"),
        Line("Inside foam closures (eave)", closures_each, f"pcs @ {s.closure_piece_ft:g} ft",
             f"ceil({roof_len:.2f} / {s.closure_piece_ft:g}) x {sides} eave(s)"),
        Line(top_closure, closures_each, f"pcs @ {s.closure_piece_ft:g} ft",
             f"ceil({roof_len:.2f} / {s.closure_piece_ft:g}) x {sides} side(s)"),
        Line("Panel screws (#10 x 1-1/2\" w/ washer)", panel_screws, "pcs",
             f"{panels} panels x {rows} purlin rows x {s.screws_per_panel_per_purlin} (typical, check maker's schedule)"),
        Line("Trim / stitch screws", trim_screws, "pcs",
             f"{eave_run + rake_run + top_run:.1f} ft of trim x {s.trim_screws_per_ft:g} per ft"),
        Line("Synthetic underlayment", rolls, f"rolls @ {s.underlay_roll_sqft:g} sq ft",
             f"{area:.1f} sq ft + {s.underlay_waste_pct:g}% waste"),
    ]
    return {
        "spec": asdict(s),
        "geometry": {
            "slope_factor": round(slope, 4),
            "roof_length_ft": round(roof_len, 3),
            "run_per_slope_ft": round(run, 3),
            "panel_length_ft": round(panel_len, 3),
            "panel_length": _fmt_ft_in(panel_len),
            "roof_area_sqft": round(area, 1),
            "roofing_squares": round(area / 100, 2),
            "purlin_rows_per_slope": rows,
        },
        "lines": [asdict(l) for l in lines],
        "notes": [
            "Quantities only, no prices.",
            "Screw counts are typical; check the panel maker's fastening schedule for the site's wind and snow loads.",
            "Check strapping size and spacing against the truss or rafter layout and the snow load for the site.",
            "Prepared for the owner's review before ordering.",
        ],
    }


def to_csv(result: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["item", "qty", "unit", "how"])
    for l in result["lines"]:
        w.writerow([l["item"], l["qty"], l["unit"], l["how"]])
    return buf.getvalue()


def to_text(result: dict) -> str:
    g, sp = result["geometry"], result["spec"]
    head = (f"Steel roof takeoff: {sp['style']}, {sp['length_ft']:g} x {sp['width_ft']:g} ft, "
            f"{sp['pitch_rise']:g}/12 pitch\n"
            f"Panel length {g['panel_length']}, roof area {g['roof_area_sqft']} sq ft "
            f"({g['roofing_squares']} squares), slope factor {g['slope_factor']}\n")
    body = "\n".join(f"- {l['item']}: {l['qty']:g} {l['unit']}  [{l['how']}]" for l in result["lines"])
    return head + body + "\n\n" + "\n".join(f"Note: {n}" for n in result["notes"])
