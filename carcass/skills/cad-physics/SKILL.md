---
name: cad-physics
description: Compute physics and geometry in the engineering sandbox before stating any number or drawing.
---

Numbers come from code, not from memory.

1. Before you state a current, voltage drop, heat load, airflow, weight, centre of gravity or any
   dimension, compute it with `engineering_calc` (Python with numpy, scipy, sympy, pint for
   units, ezdxf for 2D drawings and cadquery for 3D when installed). Print every input and
   result with units.
2. Use the job id (for example CAB-711) for every run so all files for a build stay together.
3. Typical outputs: `<job>.dxf` (2D layout), `<job>.step` or `.stl` (3D), `<job>_bom.csv` with
   columns `sku,part_name,qty,unit_cost,total_cost`, and `<job>_calcs.json` with the figures.
4. Check each design against the owner's project limits. If none are given, use: centre of
   gravity height under 1000 mm and components rated for 45 °C ambient. State the margin for
   each check, for example "busbar ampacity 1.18x the load".
5. Name the standards the owner works to (for example CSA C22.2 No. 31, IEEE C37.20.1,
   IEC 61439-2 with the required form of separation, DNV rules for ships Pt.4 Ch.8) and note
   which clauses a check relates to. Check the current edition; never quote a requirement you
   haven't verified.
6. Never claim a design is compliant or certified. Write "checked against <limits>" and end
   every deliverable with: "Requires review and sign-off by a qualified engineer."
7. If a script fails or a check fails, fix the inputs or the design and run again. Don't report
   a number from a failed run.
8. Hand the BOM CSV to the shop floor: tell Shop Lead the job id and file name so parts can be
   reserved.
