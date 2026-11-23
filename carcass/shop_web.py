"""Shop floor page and API (the logic lives in shop_floor.py).

Any signed-in workspace (X-Token header), and only its own floor:
  GET    /shop                                    the shop floor page
  GET    /api/shop                                zones, work orders, stock and recent check-ins
  PUT    /api/shop/zones/{zone_id}                add or move a zone
  DELETE /api/shop/zones/{zone_id}                remove a zone with nothing in it
  PUT    /api/shop/work-orders/{job_id}           add or change a work order
  POST   /api/shop/work-orders/{job_id}/checkin   log a stage, progress or move
  POST   /api/shop/work-orders/{job_id}/bom       reserve bins from a BOM CSV (raw text body, 256 KB)
  GET    /api/shop/work-orders/{job_id}/locate    the job's station, pick list and pick route
  POST   /api/shop/work-orders/{job_id}/picked    tick (or untick) picked parts
  PUT    /api/shop/inventory/{part_sku}           add or change a bin of stock

Owner only:
  POST   /api/shop/demo                           load the CAB-711 example floor
"""

import csv
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, StringConstraints

from . import shop_floor

router = APIRouter()

PAGE = Path(__file__).parent / "static" / "shop.html"
BOM_LIMIT = 256 * 1024
GRID = shop_floor.GRID_MAX


def ws_dep(x_token: str = Header(default="")) -> dict:
    from .app import workspace  # imported here because app.py includes this router

    return workspace(x_token)


def owner_dep(x_token: str = Header(default="")) -> dict:
    from .app import owner_only, workspace

    return owner_only(workspace(x_token))


WS = Depends(ws_dep)
OWNER = Depends(owner_dep)


@contextmanager
def plain_errors():
    """The module says what's wrong with ValueError (bad input) and KeyError (not found)."""
    try:
        yield
    except KeyError as err:
        raise HTTPException(404, str(err.args[0]) if err.args else "Not found.")
    except ValueError as err:
        raise HTTPException(400, str(err))


def _key(value: str, what: str) -> str:
    if not shop_floor.ID.match(value or ""):
        raise HTTPException(400, f"{what} uses letters, digits, . - and _ (up to 48).")
    return value


def _job(ws: dict, job_id: str) -> dict:
    w = shop_floor.work_order(ws["id"], _key(job_id, "Job id"))
    if not w:
        raise HTTPException(404, f"No work order {job_id} on this floor.")
    return w


# ---- page and state ---------------------------------------------------------------

@router.get("/shop")
def shop_page():
    return FileResponse(PAGE, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@router.get("/api/shop")
def shop_state(ws: dict = WS):
    return shop_floor.floor_state(ws["id"]) | {
        "zone_types": list(shop_floor.ZONE_TYPES), "grid_max": GRID, "can_load_demo": bool(ws["is_owner"])}


@router.post("/api/shop/demo")
def load_demo(ws: dict = OWNER):
    with plain_errors():
        return shop_floor.seed_demo(ws["id"], by=ws["name"])


# ---- zones ------------------------------------------------------------------------

class ZoneIn(BaseModel):
    zone_name: str = Field(default="", max_length=60)
    zone_type: str = Field(default="other", max_length=20)
    grid_x: int = Field(ge=0, le=GRID)
    grid_y: int = Field(ge=0, le=GRID)
    width_cells: int = Field(default=1, ge=1, le=GRID)
    height_cells: int = Field(default=1, ge=1, le=GRID)
    assigned_lead: str | None = Field(default=None, max_length=60)
    detail: str = Field(default="", max_length=400)


@router.put("/api/shop/zones/{zone_id}")
def put_zone(zone_id: str, body: ZoneIn, ws: dict = WS):
    with plain_errors():
        return shop_floor.upsert_zone(ws["id"], zone_id, body.zone_name, body.zone_type, body.grid_x, body.grid_y,
                                      body.width_cells, body.height_cells, body.assigned_lead, body.detail)


@router.delete("/api/shop/zones/{zone_id}")
def delete_zone(zone_id: str, ws: dict = WS):
    if not shop_floor.zone(ws["id"], _key(zone_id, "Zone id")):
        raise HTTPException(404, f"No zone {zone_id} on this floor.")
    with plain_errors():
        shop_floor.delete_zone(ws["id"], zone_id)
    return {"ok": True}


# ---- work orders --------------------------------------------------------------------

class WorkOrderIn(BaseModel):
    cabinet_name: str = Field(default="", max_length=120)
    zone_id: str = Field(min_length=1, max_length=48)
    stage: str = Field(default="Mechanical", max_length=120)
    completion_pct: int = Field(default=0, ge=0, le=100)


@router.put("/api/shop/work-orders/{job_id}")
def put_work_order(job_id: str, body: WorkOrderIn, ws: dict = WS):
    with plain_errors():
        return shop_floor.upsert_work_order(ws["id"], job_id, body.cabinet_name, body.zone_id, body.stage,
                                            body.completion_pct)


class CheckIn(BaseModel):
    stage: str | None = Field(default=None, max_length=120)
    completion_pct: int | None = Field(default=None, ge=0, le=100)
    zone_id: str | None = Field(default=None, max_length=48)
    by: str = Field(default="", max_length=80)


@router.post("/api/shop/work-orders/{job_id}/checkin")
def check_in(job_id: str, body: CheckIn | None = None, ws: dict = WS):
    _job(ws, job_id)
    body = body or CheckIn()
    with plain_errors():
        return shop_floor.check_in(ws["id"], job_id, body.by or ws["name"], body.stage or None,
                                   body.completion_pct, body.zone_id or None)


@router.post("/api/shop/work-orders/{job_id}/bom")
async def reserve_bom(job_id: str, request: Request, ws: dict = WS):
    """The body is the BOM CSV itself, with sku (or part_sku / part_number) and qty (or quantity) columns."""
    _job(ws, job_id)
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > BOM_LIMIT:
        raise HTTPException(413, "A BOM can be at most 256 KB.")
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > BOM_LIMIT:
            raise HTTPException(413, "A BOM can be at most 256 KB.")
    text = raw.decode("utf-8-sig", "replace")    # -sig: spreadsheet exports often start with a byte-order mark
    try:
        bom = shop_floor.parse_bom_csv(text)
    except csv.Error as err:
        raise HTTPException(400, f"That CSV couldn't be read: {err}.")
    if not bom:
        raise HTTPException(400, "The BOM had no sku and qty lines. Start it with a header row such as: sku,qty")
    with plain_errors():
        return shop_floor.reserve_from_bom(ws["id"], job_id, bom)


@router.get("/api/shop/work-orders/{job_id}/locate")
def locate(job_id: str, ws: dict = WS):
    r = shop_floor.locate_job_and_pick_list(ws["id"], _key(job_id, "Job id"))
    if "error" in r:
        raise HTTPException(404, r["error"])
    return r


Sku = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=48)]


class Picked(BaseModel):
    skus: list[Sku] = Field(min_length=1, max_length=500)
    picked: bool = True     # false unticks a part picked by mistake


@router.post("/api/shop/work-orders/{job_id}/picked")
def picked(job_id: str, body: Picked, ws: dict = WS):
    _job(ws, job_id)
    if body.picked:
        n = shop_floor.mark_picked_for_job(ws["id"], job_id, body.skus)
    else:
        wanted = set(body.skus)
        n = sum(shop_floor.set_picked(ws["id"], p["sku"], p["zone_id"], p["bin"], False)
                for p in shop_floor.locate_job_and_pick_list(ws["id"], job_id).get("reserved_parts", [])
                if p["sku"] in wanted)
    return {"changed": n, "pick": locate(job_id, ws)}


# ---- inventory ----------------------------------------------------------------------

class InventoryIn(BaseModel):
    part_name: str = Field(default="", max_length=120)
    zone_id: str = Field(min_length=1, max_length=48)
    bin_code: str = Field(default="MAIN", max_length=48)
    qty_on_hand: int = Field(default=0, ge=0, le=1_000_000)
    reserved_for_job: str | None = Field(default=None, max_length=48)


@router.put("/api/shop/inventory/{part_sku}")
def put_inventory(part_sku: str, body: InventoryIn, ws: dict = WS):
    job = (body.reserved_for_job or "").strip() or None
    if job and not shop_floor.work_order(ws["id"], job):
        raise HTTPException(400, f"No work order {job} on this floor to reserve it for.")
    with plain_errors():
        shop_floor.upsert_inventory(ws["id"], part_sku, body.part_name, body.zone_id, body.bin_code or "MAIN",
                                    body.qty_on_hand, job, by=ws["name"])
    bins = [i for i in shop_floor.floor_state(ws["id"])["inventory"] if i["part_sku"] == part_sku]
    return {"ok": True, "bins": bins}
