"""Shop floor digital twin: a coordinate grid of bays, racks, terminals and test bays (Module E, extended).

Every row belongs to a workspace, so each customer's floor is separate. On top of the handoff's
job lookup and pick list (sorted by Manhattan grid steps from the job's station) this adds:
- zones that can't overlap, work orders with check-in history, and inventory bins
- reserve_from_bom: reserve bins for a BOM (from the cad-physics CSV), nearest first, and report
  shortages
- a pick route: visit the reserved bins nearest-first from the station, with the grid path to
  highlight on screen
- the CAB-711 demo floor from the shop floor preview
"""

import csv
import io
import re

from . import db

SCHEMA = """
CREATE TABLE IF NOT EXISTS shop_grid_zones (
    workspace_id INTEGER NOT NULL,
    zone_id TEXT NOT NULL,
    zone_name TEXT NOT NULL,
    zone_type TEXT NOT NULL,
    grid_x INTEGER NOT NULL,
    grid_y INTEGER NOT NULL,
    width_cells INTEGER NOT NULL DEFAULT 1,
    height_cells INTEGER NOT NULL DEFAULT 1,
    assigned_lead TEXT,
    detail TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (workspace_id, zone_id)
);
CREATE TABLE IF NOT EXISTS shop_work_orders (
    workspace_id INTEGER NOT NULL,
    job_id TEXT NOT NULL,
    cabinet_name TEXT NOT NULL,
    current_zone_id TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'Mechanical',
    completion_pct INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, job_id)
);
CREATE TABLE IF NOT EXISTS shop_inventory (
    workspace_id INTEGER NOT NULL,
    part_sku TEXT NOT NULL,
    part_name TEXT NOT NULL,
    zone_id TEXT NOT NULL,
    bin_code TEXT NOT NULL DEFAULT 'MAIN',
    qty_on_hand INTEGER NOT NULL DEFAULT 0,
    reserved_for_job TEXT,
    picked INTEGER NOT NULL DEFAULT 0,
    last_checked_in_by TEXT,
    last_seen_at TEXT NOT NULL,
    PRIMARY KEY (workspace_id, part_sku, zone_id, bin_code)
);
CREATE TABLE IF NOT EXISTS shop_checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL,
    job_id TEXT NOT NULL,
    zone_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    completion_pct INTEGER NOT NULL,
    by_who TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""

ZONE_TYPES = ("station", "rack", "terminal", "qa", "dock", "office", "other")
ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,47}$")
GRID_MAX = 200


def _id(value: str, what: str) -> str:
    value = (value or "").strip()
    if not ID.match(value):
        raise ValueError(f"{what} uses letters, digits, . - and _ (up to 48).")
    return value


def _text(value, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _cells(z: dict) -> set[tuple[int, int]]:
    return {(x, y) for x in range(z["grid_x"], z["grid_x"] + z["width_cells"])
            for y in range(z["grid_y"], z["grid_y"] + z["height_cells"])}


def zones(ws_id: int) -> list[dict]:
    return db.rows("SELECT * FROM shop_grid_zones WHERE workspace_id = ? ORDER BY grid_y, grid_x", (ws_id,))


def zone(ws_id: int, zone_id: str) -> dict | None:
    return db.row("SELECT * FROM shop_grid_zones WHERE workspace_id = ? AND zone_id = ?", (ws_id, zone_id))


def upsert_zone(ws_id: int, zone_id: str, zone_name: str, zone_type: str, grid_x: int, grid_y: int,
                width_cells: int = 1, height_cells: int = 1, assigned_lead: str | None = None,
                detail: str = "") -> dict:
    zid = _id(zone_id, "Zone id")
    if zone_type not in ZONE_TYPES:
        raise ValueError(f"Zone type must be one of: {', '.join(ZONE_TYPES)}.")
    z = {"grid_x": int(grid_x), "grid_y": int(grid_y), "width_cells": int(width_cells), "height_cells": int(height_cells)}
    if min(z.values()) < 0 or z["width_cells"] < 1 or z["height_cells"] < 1 or \
            z["grid_x"] + z["width_cells"] > GRID_MAX or z["grid_y"] + z["height_cells"] > GRID_MAX:
        raise ValueError(f"Zones must fit inside a {GRID_MAX} x {GRID_MAX} grid.")
    mine = _cells(z)
    for other in zones(ws_id):
        if other["zone_id"] != zid and mine & _cells(other):
            raise ValueError(f"That overlaps {other['zone_name']} at ({other['grid_x']},{other['grid_y']}).")
    name = _text(zone_name, 60) or zid
    db.execute("""INSERT INTO shop_grid_zones (workspace_id, zone_id, zone_name, zone_type, grid_x, grid_y, width_cells,
                  height_cells, assigned_lead, detail) VALUES (?,?,?,?,?,?,?,?,?,?)
                  ON CONFLICT (workspace_id, zone_id) DO UPDATE SET zone_name=excluded.zone_name,
                  zone_type=excluded.zone_type, grid_x=excluded.grid_x, grid_y=excluded.grid_y,
                  width_cells=excluded.width_cells, height_cells=excluded.height_cells,
                  assigned_lead=excluded.assigned_lead, detail=excluded.detail""",
               (ws_id, zid, name, zone_type, z["grid_x"], z["grid_y"], z["width_cells"], z["height_cells"],
                _text(assigned_lead, 60) or None, _text(detail, 400)))
    return zone(ws_id, zid)


def delete_zone(ws_id: int, zone_id: str) -> None:
    used = db.row("""SELECT (SELECT COUNT(*) FROM shop_work_orders WHERE workspace_id = ? AND current_zone_id = ?)
                     + (SELECT COUNT(*) FROM shop_inventory WHERE workspace_id = ? AND zone_id = ?) n""",
                  (ws_id, zone_id, ws_id, zone_id))["n"]
    if used:
        raise ValueError("Move the work orders and parts in that zone first.")
    db.execute("DELETE FROM shop_grid_zones WHERE workspace_id = ? AND zone_id = ?", (ws_id, zone_id))


def upsert_work_order(ws_id: int, job_id: str, cabinet_name: str, zone_id: str, stage: str = "Mechanical",
                      completion_pct: int = 0) -> dict:
    jid = _id(job_id, "Job id")
    if not zone(ws_id, zone_id):
        raise ValueError(f"No zone {zone_id!r} on this floor.")
    db.execute("""INSERT INTO shop_work_orders (workspace_id, job_id, cabinet_name, current_zone_id, stage,
                  completion_pct, updated_at) VALUES (?,?,?,?,?,?,?)
                  ON CONFLICT (workspace_id, job_id) DO UPDATE SET cabinet_name=excluded.cabinet_name,
                  current_zone_id=excluded.current_zone_id, stage=excluded.stage,
                  completion_pct=excluded.completion_pct, updated_at=excluded.updated_at""",
               (ws_id, jid, _text(cabinet_name, 120) or jid, zone_id, _text(stage, 120) or "Mechanical",
                max(0, min(int(completion_pct), 100)), db.now()))
    return work_order(ws_id, jid)


def work_order(ws_id: int, job_id: str) -> dict | None:
    return db.row("SELECT * FROM shop_work_orders WHERE workspace_id = ? AND job_id = ?", (ws_id, job_id))


def check_in(ws_id: int, job_id: str, by: str, stage: str | None = None, completion_pct: int | None = None,
             zone_id: str | None = None) -> dict:
    w = work_order(ws_id, job_id)
    if not w:
        raise ValueError(f"No work order {job_id!r}.")
    if zone_id and not zone(ws_id, zone_id):
        raise ValueError(f"No zone {zone_id!r} on this floor.")
    new = {"stage": _text(stage, 120) or w["stage"],
           "completion_pct": w["completion_pct"] if completion_pct is None else max(0, min(int(completion_pct), 100)),
           "zone": zone_id or w["current_zone_id"]}
    with db.tx() as c:
        c.execute("UPDATE shop_work_orders SET stage=?, completion_pct=?, current_zone_id=?, updated_at=? "
                  "WHERE workspace_id=? AND job_id=?", (new["stage"], new["completion_pct"], new["zone"], db.now(), ws_id, job_id))
        c.execute("INSERT INTO shop_checkins (workspace_id, job_id, zone_id, stage, completion_pct, by_who, created_at) "
                  "VALUES (?,?,?,?,?,?,?)", (ws_id, job_id, new["zone"], new["stage"], new["completion_pct"],
                                             _text(by, 80) or "unknown", db.now()))
    return work_order(ws_id, job_id)


def upsert_inventory(ws_id: int, part_sku: str, part_name: str, zone_id: str, bin_code: str = "MAIN",
                     qty_on_hand: int = 0, reserved_for_job: str | None = None, by: str = "") -> None:
    sku = _id(part_sku, "SKU")
    if not zone(ws_id, zone_id):
        raise ValueError(f"No zone {zone_id!r} on this floor.")
    db.execute("""INSERT INTO shop_inventory (workspace_id, part_sku, part_name, zone_id, bin_code, qty_on_hand,
                  reserved_for_job, last_checked_in_by, last_seen_at) VALUES (?,?,?,?,?,?,?,?,?)
                  ON CONFLICT (workspace_id, part_sku, zone_id, bin_code) DO UPDATE SET part_name=excluded.part_name,
                  qty_on_hand=excluded.qty_on_hand, reserved_for_job=excluded.reserved_for_job,
                  last_checked_in_by=excluded.last_checked_in_by, last_seen_at=excluded.last_seen_at""",
               (ws_id, sku, _text(part_name, 120) or sku, zone_id, _id(bin_code or "MAIN", "Bin code"),
                max(0, int(qty_on_hand)), reserved_for_job or None, _text(by, 80) or None, db.now()))


def set_picked(ws_id: int, part_sku: str, zone_id: str, bin_code: str, picked: bool) -> bool:
    found = db.row("SELECT 1 FROM shop_inventory WHERE workspace_id=? AND part_sku=? AND zone_id=? AND bin_code=?",
                   (ws_id, part_sku, zone_id, bin_code))
    if found:
        db.execute("UPDATE shop_inventory SET picked=? WHERE workspace_id=? AND part_sku=? AND zone_id=? AND bin_code=?",
                   (1 if picked else 0, ws_id, part_sku, zone_id, bin_code))
    return bool(found)


def mark_picked_for_job(ws_id: int, job_id: str, skus: list[str]) -> int:
    n = 0
    for sku in skus:
        with db.tx() as c:
            n += c.execute("UPDATE shop_inventory SET picked = 1 WHERE workspace_id = ? AND reserved_for_job = ? "
                           "AND part_sku = ?", (ws_id, job_id, sku)).rowcount
    return n


def _station(ws_id: int, job_id: str) -> dict | None:
    return db.row("""SELECT w.*, z.zone_name, z.grid_x, z.grid_y FROM shop_work_orders w
                     JOIN shop_grid_zones z ON z.workspace_id = w.workspace_id AND z.zone_id = w.current_zone_id
                     WHERE w.workspace_id = ? AND w.job_id = ?""", (ws_id, job_id))


def parse_bom_csv(text: str) -> list[tuple[str, int]]:
    """Read sku and quantity columns (sku / part_sku / part_number and qty / quantity) from a BOM CSV."""
    reader = csv.DictReader(io.StringIO((text or "").lstrip("\ufeff")))   # Excel "CSV UTF-8" starts with a byte-order mark
    out: dict[str, int] = {}
    for r in reader:
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in r.items()}
        sku = row.get("sku") or row.get("part_sku") or row.get("part_number") or row.get("part")
        qty = row.get("qty") or row.get("quantity") or "1"
        if not sku:
            continue
        try:
            out[sku] = out.get(sku, 0) + max(1, int(float(qty)))
        except ValueError:
            out[sku] = out.get(sku, 0) + 1
    return list(out.items())


def reserve_from_bom(ws_id: int, job_id: str, bom: list[tuple[str, int]]) -> dict:
    """Reserve whole bins for each BOM line, nearest to the job's station first."""
    stn = _station(ws_id, job_id)
    if not stn:
        raise ValueError(f"No work order {job_id!r} on this floor.")
    reserved, shortages = [], []
    with db.tx() as c:
        for sku, needed in bom:
            bins = c.execute("""SELECT i.*, z.grid_x, z.grid_y, z.zone_name FROM shop_inventory i
                                JOIN shop_grid_zones z ON z.workspace_id = i.workspace_id AND z.zone_id = i.zone_id
                                WHERE i.workspace_id = ? AND i.part_sku = ? AND i.qty_on_hand > 0
                                  AND (i.reserved_for_job IS NULL OR i.reserved_for_job = ?)""",
                             (ws_id, sku, job_id)).fetchall()
            bins = sorted(bins, key=lambda b: abs(b["grid_x"] - stn["grid_x"]) + abs(b["grid_y"] - stn["grid_y"]))
            got = 0
            for b in bins:
                if got >= needed:
                    break
                c.execute("UPDATE shop_inventory SET reserved_for_job = ? WHERE workspace_id = ? AND part_sku = ? "
                          "AND zone_id = ? AND bin_code = ?", (job_id, ws_id, sku, b["zone_id"], b["bin_code"]))
                got += b["qty_on_hand"]
                reserved.append({"sku": sku, "zone": b["zone_name"], "bin": b["bin_code"], "qty": b["qty_on_hand"]})
            if got < needed:
                shortages.append({"sku": sku, "needed": needed, "available": got})
    return {"job_id": job_id, "reserved": reserved, "shortages": shortages}


def _path(a: tuple[int, int], b: tuple[int, int]) -> list[list[int]]:
    """Grid cells walked from a to b: along x first, then y (as on the preview)."""
    (x, y), cells = a, []
    while x != b[0]:
        x += 1 if b[0] > x else -1
        cells.append([x, y])
    while y != b[1]:
        y += 1 if b[1] > y else -1
        cells.append([x, y])
    return cells


def locate_job_and_pick_list(ws_id: int, job_id: str) -> dict:
    job = _station(ws_id, job_id)
    if not job:
        return {"error": f"Job {job_id} not found on shop floor."}
    parts = db.rows("""SELECT i.part_sku, i.part_name, i.qty_on_hand, i.bin_code, i.picked,
                              z.zone_id, z.zone_name, z.grid_x, z.grid_y
                       FROM shop_inventory i JOIN shop_grid_zones z ON z.workspace_id = i.workspace_id AND z.zone_id = i.zone_id
                       WHERE i.workspace_id = ? AND i.reserved_for_job = ? AND i.qty_on_hand > 0""", (ws_id, job_id))
    home = (job["grid_x"], job["grid_y"])
    picks = sorted(({"sku": p["part_sku"], "part": p["part_name"], "qty": p["qty_on_hand"], "bin": p["bin_code"],
                     "zone_id": p["zone_id"], "picked": bool(p["picked"]), "grid": [p["grid_x"], p["grid_y"]],
                     "location": f"{p['zone_name']} [Grid ({p['grid_x']},{p['grid_y']}) | Bin {p['bin_code']}]",
                     "grid_steps_away": abs(p["grid_x"] - home[0]) + abs(p["grid_y"] - home[1])} for p in parts),
                   key=lambda x: (x["grid_steps_away"], x["sku"]))
    # Route: from the station, always walk to the nearest bin not yet visited, then back.
    todo = [p for p in picks if not p["picked"]]
    at, order, path, steps = home, [], [], 0
    while todo:
        nxt = min(todo, key=lambda p: abs(p["grid"][0] - at[0]) + abs(p["grid"][1] - at[1]))
        todo.remove(nxt)
        leg = _path(at, tuple(nxt["grid"]))
        path += leg
        steps += len(leg)
        at = tuple(nxt["grid"])
        order.append(nxt["sku"] + "@" + nxt["zone_id"])
    back = _path(at, home) if order else []
    return {
        "job_id": job["job_id"], "cabinet": job["cabinet_name"], "zone_id": job["current_zone_id"],
        "station": f"{job['zone_name']} [Grid ({job['grid_x']},{job['grid_y']})]",
        "stage": job["stage"], "completion_pct": job["completion_pct"],
        "reserved_parts": picks,
        "route": {"stops": order, "steps": steps + len(back), "path": path + back},
    }


def floor_state(ws_id: int) -> dict:
    zs = zones(ws_id)
    cols = max([10] + [z["grid_x"] + z["width_cells"] for z in zs])
    rows_ = max([6] + [z["grid_y"] + z["height_cells"] for z in zs])
    return {
        "grid": {"cols": cols, "rows": rows_},
        "zones": zs,
        "work_orders": db.rows("SELECT * FROM shop_work_orders WHERE workspace_id = ? ORDER BY job_id", (ws_id,)),
        "inventory": db.rows("SELECT * FROM shop_inventory WHERE workspace_id = ? ORDER BY zone_id, part_sku", (ws_id,)),
        "checkins": db.rows("SELECT * FROM shop_checkins WHERE workspace_id = ? ORDER BY id DESC LIMIT 20", (ws_id,)),
    }


DEMO_ZONES = [
    ("RECV", "Receiving Bay", "dock", 0, 0, "Inbound freight check-in and barcode scan."),
    ("TERM_1", "Terminal 1", "terminal", 1, 0, "Receiving and inventory check-in station."),
    ("RACK_A1", "Rack A1", "rack", 1, 2, "Copper busbars and standoff insulators."),
    ("RACK_B4", "Rack B4", "rack", 2, 3, "Switchgear: breakers and protection relays."),
    ("RACK_C1", "Rack C1", "rack", 3, 5, "Braking resistors and cooling fans."),
    ("STN_1", "Station 1", "station", 5, 1, "CAB-708 complete, awaiting QA."),
    ("STN_2", "Station 2", "station", 6, 1, "CAB-709 enclosure frame welding."),
    ("TERM_2", "Terminal 2", "terminal", 5, 3, "Assembly bay tablet terminal for live check-ins."),
    ("STN_3", "Station 3", "station", 6, 3, "Active build: CAB-711."),
    ("STN_4", "Station 4", "station", 7, 3, "Open bay."),
    ("QA_BAY", "FAT Test Bay", "qa", 9, 3, "Factory acceptance testing: insulation resistance and witness tests."),
]
DEMO_PARTS = [
    ("VCB-690-1600A", "690V 1600A draw-out vacuum circuit breaker", "RACK_B4", "SHELF_2", 1),
    ("RES-BANK-3800W", "Finned braking resistor bank", "RACK_C1", "FLOOR_A", 1),
    ("FAN-IP55-650", "650 CFM roof exhaust fan", "RACK_C1", "BIN_04", 2),
    ("BUS-CU-80X10", "80x10 mm copper busbar kit", "RACK_A1", "RACK_02", 1),
]


def seed_demo(ws_id: int, by: str = "demo") -> dict:
    """Load the CAB-711 example floor (from the shop floor preview). Existing zones are kept."""
    for zid, name, ztype, x, y, detail in DEMO_ZONES:
        if not zone(ws_id, zid):
            upsert_zone(ws_id, zid, name, ztype, x, y, detail=detail)
    upsert_work_order(ws_id, "CAB-708", "480V microgrid panel", "STN_1", "Ready for QA", 100)
    upsert_work_order(ws_id, "CAB-709", "316L enclosure frame", "STN_2", "Mechanical", 30)
    upsert_work_order(ws_id, "CAB-711", "690V / 1,500 kW multi-tier switchgear", "STN_3",
                      "Electrical: busbar and breaker install", 65)
    for sku, name, zid, bin_code, qty in DEMO_PARTS:
        upsert_inventory(ws_id, sku, name, zid, bin_code, qty, reserved_for_job="CAB-711", by=by)
    set_picked(ws_id, "BUS-CU-80X10", "RACK_A1", "RACK_02", True)
    return floor_state(ws_id)
