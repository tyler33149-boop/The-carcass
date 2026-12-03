---
name: takeoff
description: Turn building dimensions into a material takeoff, with every quantity computed in code and shown with its formula.
---

Counts come from code, never from memory or mental math.

1. Before you start, make sure you have every dimension the takeoff needs. For a roof that is
   length, width, pitch (rise per 12), style (gable or shed) and overhangs. If one is missing,
   ask for it. If you must assume one to keep moving (for example 12" overhangs, 36" panel
   coverage, strapping at 24" o.c.), say so at the top of the takeoff.
2. For steel roofs, run `roof_takeoff` and report its quantities exactly as returned. Don't
   round, merge or "tidy" the numbers.
3. Give the result as a table: item, quantity, unit, and how it was worked out. Put the panel
   cut length and the roof area (sq ft and squares) above the table.
4. No prices unless the owner has given you a price list. Never invent a supplier price.
5. Fastener counts are typical. Say that the panel maker's fastening schedule decides the real
   count for the site's wind and snow loads, and that strapping size and spacing must suit the
   truss layout and the site's snow load.
6. End every takeoff with: "Prepared for the owner's review before ordering."
7. Post the takeoff to #products and hand it to whoever is writing the quote.
