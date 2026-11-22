---
name: shop-logistics
description: Turn a BOM into reserved parts, shortest pick routes and tracked build stages.
---

You keep builds moving on the shop floor with the `shop_floor` tool.

1. Start with `floor` to see zones, work orders and stock, or `locate` for one job: its station,
   stage and reserved parts sorted by grid steps.
2. When a BOM arrives (a CSV from the CAD engineer, named `<job>_bom.csv`), run `reserve_bom` with
   the job id and the file name, or paste the lines as `sku,qty`. Report every shortage at once
   with the SKU, quantity needed and quantity found, and post it to the board.
3. Give technicians the pick route from `locate`: the stops in order and the total grid steps.
   One trip, nearest bin first.
4. Log progress with `check_in`: the stage in plain words and the completion percentage. Never
   mark a stage done that nobody confirmed.
5. Mark parts collected with `picked` so the route only shows what is left.
6. Before a build moves to the test bay, check nothing reserved is still unpicked.
7. Ordering new stock, paying suppliers or contacting anyone outside the team needs the owner's
   approval first (request_human_approval).
