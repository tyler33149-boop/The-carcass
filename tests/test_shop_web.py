import importlib
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient

CSV = {"content-type": "text/csv"}


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("CARCASS_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CARCASS_NO_WORKER", "1")
    monkeypatch.delenv("CARCASS_OWNER_TOKEN", raising=False)
    monkeypatch.delenv("CARCASS_CHECKOUTPAGE_KEY", raising=False)   # no live sync loop during tests
    monkeypatch.setenv("CARCASS_ALLOW_ANONYMOUS_OWNER", "1")
    monkeypatch.setenv("CARCASS_BOOTSTRAP", "0")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    from carcass import app as app_mod
    from carcass import (
        checkoutpage,
        config,
        db,
        orders,
        runtime,
        sales_web,
        scheduler,
        shop_floor,
        shop_web,
        station,
    )

    for m in (config, db, runtime, scheduler, station, orders, sales_web, checkoutpage, shop_floor, shop_web, app_mod):
        importlib.reload(m)
    if not any(getattr(r, "path", "") == "/api/shop" for r in app_mod.app.routes):
        app_mod.app.include_router(shop_web.router)       # until app.py includes it
    with TestClient(app_mod.app) as client:
        yield NS(client=client, db=db, shop=shop_floor)


def demo(c):
    r = c.post("/api/shop/demo")
    assert r.status_code == 200, r.text
    return r.json()


def other(env):
    _, token = env.db.create_workspace("Customer", "c@example.com")
    return {"x-token": token}


def test_demo_seed_and_floor_state(env):
    c = env.client
    empty = c.get("/api/shop").json()
    assert empty["zones"] == [] and empty["grid"] == {"cols": 10, "rows": 6} and empty["can_load_demo"] is True
    assert "rack" in empty["zone_types"] and empty["grid_max"] == 200
    seeded = demo(c)
    assert len(seeded["zones"]) == 11 and len(seeded["work_orders"]) == 3 and len(seeded["inventory"]) == 4
    st = c.get("/api/shop").json()
    assert st["grid"] == {"cols": 10, "rows": 6}
    cab = next(w for w in st["work_orders"] if w["job_id"] == "CAB-711")
    assert cab["current_zone_id"] == "STN_3" and cab["completion_pct"] == 65
    assert {i["reserved_for_job"] for i in st["inventory"]} == {"CAB-711"}
    assert demo(c)["zones"] == seeded["zones"]                           # loading it twice adds nothing


def test_zone_upsert_and_delete_validation(env):
    c = env.client
    z = c.put("/api/shop/zones/RACK_Z9", json={"zone_name": "Rack Z9", "zone_type": "rack", "grid_x": 12, "grid_y": 2,
                                               "width_cells": 2, "height_cells": 3, "detail": "Cable drums"})
    assert z.status_code == 200 and z.json()["zone_name"] == "Rack Z9" and z.json()["width_cells"] == 2
    assert c.get("/api/shop").json()["grid"] == {"cols": 14, "rows": 6}  # the map grows to fit
    clash = c.put("/api/shop/zones/RACK_Z8", json={"zone_name": "Z8", "zone_type": "rack", "grid_x": 13, "grid_y": 4})
    assert clash.status_code == 400 and "overlaps Rack Z9" in clash.json()["detail"]
    moved = c.put("/api/shop/zones/RACK_Z9", json={"zone_name": "Rack Z9", "zone_type": "rack", "grid_x": 13, "grid_y": 2})
    assert moved.status_code == 200 and moved.json()["grid_x"] == 13      # a zone never overlaps itself
    bad_type = c.put("/api/shop/zones/X1", json={"zone_type": "spaceship", "grid_x": 0, "grid_y": 0})
    assert bad_type.status_code == 400 and "Zone type must be one of" in bad_type.json()["detail"]
    bad_id = c.put("/api/shop/zones/bad%20id!", json={"zone_type": "rack", "grid_x": 0, "grid_y": 0})
    assert bad_id.status_code == 400 and "Zone id uses letters" in bad_id.json()["detail"]
    outside = c.put("/api/shop/zones/X2", json={"zone_type": "rack", "grid_x": 199, "grid_y": 0, "width_cells": 3})
    assert outside.status_code == 400 and "200 x 200" in outside.json()["detail"]
    assert c.put("/api/shop/zones/X3", json={"zone_type": "rack", "grid_x": 0, "grid_y": 0,
                                             "zone_name": "n" * 61}).status_code == 422
    assert c.put("/api/shop/zones/X4", json={"zone_type": "rack", "grid_x": -1, "grid_y": 0}).status_code == 422

    demo(c)
    busy = c.delete("/api/shop/zones/STN_3")
    assert busy.status_code == 400 and "Move the work orders" in busy.json()["detail"]
    assert c.delete("/api/shop/zones/NOPE").status_code == 404
    assert c.delete("/api/shop/zones/RACK_Z9").json() == {"ok": True}
    assert "RACK_Z9" not in {z["zone_id"] for z in c.get("/api/shop").json()["zones"]}


def test_work_orders_and_check_in(env):
    c = env.client
    demo(c)
    w = c.put("/api/shop/work-orders/CAB-720", json={"cabinet_name": "Transformer skid", "zone_id": "STN_4"})
    assert w.status_code == 200 and w.json()["stage"] == "Mechanical" and w.json()["completion_pct"] == 0
    nowhere = c.put("/api/shop/work-orders/CAB-721", json={"cabinet_name": "x", "zone_id": "NOPE"})
    assert nowhere.status_code == 400 and "No zone 'NOPE'" in nowhere.json()["detail"]
    assert c.put("/api/shop/work-orders/CAB-722", json={"zone_id": "STN_4", "completion_pct": 101}).status_code == 422

    r = c.post("/api/shop/work-orders/CAB-711/checkin",
               json={"stage": "Resistor and fan wiring", "completion_pct": 85, "by": "Terminal 2"})
    assert r.status_code == 200 and r.json()["stage"] == "Resistor and fan wiring" and r.json()["completion_pct"] == 85
    r = c.post("/api/shop/work-orders/CAB-711/checkin", json={"zone_id": "QA_BAY"})
    assert r.json()["current_zone_id"] == "QA_BAY" and r.json()["completion_pct"] == 85   # unchanged fields stay
    log = c.get("/api/shop").json()["checkins"]
    assert [x["by_who"] for x in log[:2]] == ["owner", "Terminal 2"] and log[0]["zone_id"] == "QA_BAY"
    assert c.post("/api/shop/work-orders/CAB-711/checkin").status_code == 200              # a bare check-in logs
    bad_zone = c.post("/api/shop/work-orders/CAB-711/checkin", json={"zone_id": "NOPE"})
    assert bad_zone.status_code == 400 and "No zone" in bad_zone.json()["detail"]
    missing = c.post("/api/shop/work-orders/CAB-999/checkin", json={"stage": "x"})
    assert missing.status_code == 404 and "No work order CAB-999" in missing.json()["detail"]


def test_bom_reserves_nearest_bins_and_reports_shortages(env):
    c = env.client
    demo(c)
    for zone, bin_code, qty in (("RACK_C1", "BIN_07", 3), ("RACK_B4", "BIN_09", 2)):
        r = c.put("/api/shop/inventory/RELAY-24V", json={"part_name": "24V relay", "zone_id": zone,
                                                          "bin_code": bin_code, "qty_on_hand": qty})
        assert r.status_code == 200 and r.json()["ok"], r.text
    assert len(r.json()["bins"]) == 2
    bom = "﻿SKU,Qty\nRELAY-24V,4\nNOPE-1,2\n,3\n"              # spreadsheet export with a byte-order mark
    r = c.post("/api/shop/work-orders/CAB-709/bom", content=bom.encode(), headers=CSV)
    assert r.status_code == 200, r.text
    out = r.json()
    # CAB-709 is at Station 2 (6,1): Rack B4 (2,3) is 6 steps away, Rack C1 (3,5) is 7.
    assert [(x["zone"], x["bin"], x["qty"]) for x in out["reserved"]] == [("Rack B4", "BIN_09", 2), ("Rack C1", "BIN_07", 3)]
    assert out["shortages"] == [{"sku": "NOPE-1", "needed": 2, "available": 0}]
    held = {(i["zone_id"], i["bin_code"]): i["reserved_for_job"] for i in c.get("/api/shop").json()["inventory"]}
    assert held[("RACK_B4", "BIN_09")] == "CAB-709" and held[("RACK_C1", "BIN_07")] == "CAB-709"

    empty = c.post("/api/shop/work-orders/CAB-709/bom", content=b"name,colour\nx,red\n", headers=CSV)
    assert empty.status_code == 400 and "no sku and qty lines" in empty.json()["detail"]
    big = c.post("/api/shop/work-orders/CAB-709/bom", content=b"sku,qty\n" + b"A,1\n" * 70_000, headers=CSV)
    assert big.status_code == 413
    assert c.post("/api/shop/work-orders/CAB-999/bom", content=b"sku,qty\nA,1\n", headers=CSV).status_code == 404

    nojob = c.put("/api/shop/inventory/RELAY-24V", json={"zone_id": "RACK_C1", "bin_code": "BIN_07",
                                                         "reserved_for_job": "CAB-999"})
    assert nojob.status_code == 400 and "No work order CAB-999" in nojob.json()["detail"]
    nozone = c.put("/api/shop/inventory/RELAY-24V", json={"zone_id": "NOPE"})
    assert nozone.status_code == 400 and "No zone" in nozone.json()["detail"]
    assert c.put("/api/shop/inventory/bad%20sku", json={"zone_id": "RACK_C1"}).status_code == 400
    assert c.put("/api/shop/inventory/X1", json={"zone_id": "RACK_C1", "qty_on_hand": -1}).status_code == 422


def test_locate_route_and_picked(env):
    c = env.client
    demo(c)
    r = c.get("/api/shop/work-orders/CAB-711/locate")
    assert r.status_code == 200, r.text
    loc = r.json()
    assert loc["station"] == "Station 3 [Grid (6,3)]" and loc["zone_id"] == "STN_3"
    assert [(p["sku"], p["grid_steps_away"]) for p in loc["reserved_parts"]] == [
        ("VCB-690-1600A", 4), ("FAN-IP55-650", 5), ("RES-BANK-3800W", 5), ("BUS-CU-80X10", 6)]
    route = loc["route"]
    assert route["stops"] == ["VCB-690-1600A@RACK_B4", "FAN-IP55-650@RACK_C1", "RES-BANK-3800W@RACK_C1"]
    assert route["steps"] == 12 and len(route["path"]) == 12            # out via B4 and C1, then back
    assert route["path"][3] == [2, 3] and route["path"][6] == [3, 5] and route["path"][-1] == [6, 3]

    r = c.post("/api/shop/work-orders/CAB-711/picked", json={"skus": ["VCB-690-1600A"]})
    assert r.status_code == 200 and r.json()["changed"] == 1
    pick = r.json()["pick"]
    assert next(p for p in pick["reserved_parts"] if p["sku"] == "VCB-690-1600A")["picked"] is True
    assert pick["route"]["stops"] == ["FAN-IP55-650@RACK_C1", "RES-BANK-3800W@RACK_C1"]
    undo = c.post("/api/shop/work-orders/CAB-711/picked", json={"skus": ["VCB-690-1600A"], "picked": False})
    assert undo.json()["changed"] == 1 and len(undo.json()["pick"]["route"]["stops"]) == 3
    assert c.post("/api/shop/work-orders/CAB-711/picked", json={"skus": ["NOT-RESERVED"]}).json()["changed"] == 0
    assert c.post("/api/shop/work-orders/CAB-711/picked", json={"skus": []}).status_code == 422
    assert c.post("/api/shop/work-orders/CAB-711/picked", json={"skus": ["x" * 49]}).status_code == 422
    assert c.post("/api/shop/work-orders/CAB-999/picked", json={"skus": ["A"]}).status_code == 404
    gone = c.get("/api/shop/work-orders/CAB-999/locate")
    assert gone.status_code == 404 and "not found" in gone.json()["detail"]


def test_another_workspace_cannot_see_or_change_this_floor(env):
    c = env.client
    demo(c)
    h = other(env)
    theirs = c.get("/api/shop", headers=h).json()
    assert theirs["zones"] == [] and theirs["work_orders"] == [] and theirs["inventory"] == []
    assert theirs["can_load_demo"] is False
    assert c.get("/api/shop/work-orders/CAB-711/locate", headers=h).status_code == 404
    assert c.post("/api/shop/work-orders/CAB-711/checkin", json={"stage": "Hacked"}, headers=h).status_code == 404
    assert c.post("/api/shop/work-orders/CAB-711/picked", json={"skus": ["VCB-690-1600A"]}, headers=h).status_code == 404
    assert c.post("/api/shop/work-orders/CAB-711/bom", content=b"sku,qty\nVCB-690-1600A,1\n",
                  headers=h | CSV).status_code == 404
    assert c.delete("/api/shop/zones/STN_4", headers=h).status_code == 404
    assert c.put("/api/shop/work-orders/CAB-711", json={"zone_id": "STN_3"}, headers=h).status_code == 400
    assert c.put("/api/shop/inventory/VCB-690-1600A", json={"zone_id": "RACK_B4"}, headers=h).status_code == 400
    # The same ids on their own floor are theirs alone.
    mine = c.put("/api/shop/zones/STN_3", json={"zone_name": "Their bay", "zone_type": "station", "grid_x": 0,
                                                "grid_y": 0}, headers=h)
    assert mine.status_code == 200
    owner = c.get("/api/shop").json()
    stn = next(z for z in owner["zones"] if z["zone_id"] == "STN_3")
    assert stn["zone_name"] == "Station 3" and stn["grid_x"] == 6
    cab = next(w for w in owner["work_orders"] if w["job_id"] == "CAB-711")
    assert cab["stage"].startswith("Electrical") and cab["completion_pct"] == 65
    assert not any(i["picked"] for i in owner["inventory"] if i["part_sku"] == "VCB-690-1600A")
    assert c.get("/api/shop", headers={"x-token": "crc_wrong"}).status_code == 401


def test_only_the_owner_loads_the_demo(env):
    c = env.client
    h = other(env)
    r = c.post("/api/shop/demo", headers=h)
    assert r.status_code == 403 and "Only the owner" in r.json()["detail"]
    assert c.get("/api/shop", headers=h).json()["zones"] == []


def test_demo_refuses_cleanly_when_it_would_overlap(env):
    c = env.client
    c.put("/api/shop/zones/MY_BENCH", json={"zone_name": "My bench", "zone_type": "station", "grid_x": 0, "grid_y": 0})
    r = c.post("/api/shop/demo")
    assert r.status_code == 400 and "overlaps My bench" in r.json()["detail"]


def test_shop_page_is_served(env):
    r = env.client.get("/shop")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    assert r.headers["cache-control"] == "no-store"
    page = r.text
    assert "carcass_token" in page and "/api/shop" in page and "Load demo floor" in page
    assert 'src="http' not in page and 'href="http' not in page and "@import" not in page   # self-contained


def test_bom_from_excel_with_a_byte_order_mark_is_read():
    from carcass import shop_floor
    assert shop_floor.parse_bom_csv("﻿sku,qty\nBOLT-6,4\n") == [("BOLT-6", 4)]
