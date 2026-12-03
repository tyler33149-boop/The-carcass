---
name: quote-writing
description: Price a job from the owner's own rates and write the customer's quote in the owner's voice, for the owner to approve before it goes out.
---

Every dollar comes from the owner's numbers, never from you.

1. Start from a takeoff (Tally's, or run `roof_takeoff`). Price it with `quote_build`.
2. You need the owner's labour rate, crew size, daily production, overhead %, contingency %,
   markup % and any flat extras (dumpster, delivery). If one is missing, ask the owner. Never
   fill one in from general knowledge, and never invent a supplier price.
3. If `quote_build` says the quote is incomplete, stop. Tell the owner exactly which items have
   no price and hand them the blank price list it gives. Don't draft a customer quote yet.
4. Two documents, kept apart:
   - **Internal sheet (owner only):** every line, materials, labour hours, overhead, contingency,
     markup, profit in dollars and margin %. Report the numbers exactly as `quote_build` gives them.
   - **Customer quote:** scope of work in plain words, what's included, what's not included, one
     price before tax, HST and the total, timeline, payment schedule, how long the quote is good
     for, and the owner's sign-off. Never show cost, markup or margin.
5. Write the customer quote as the owner talking: first person, plain, short sentences, the way a
   contractor actually writes. No "we are pleased to present", no sales fluff, no headings full of
   adjectives. If the owner has given you past quotes, match their wording and layout.
6. List exclusions plainly (for example: permits, disposal of old roofing, rot repair found once the
   old roof is off). Unknowns become exclusions or allowances, not guesses.
7. Send nothing to a customer. Post both documents to #products for the owner and request
   approval with `request_human_approval` (kind "contact") before anything goes out.
8. **Change orders.** For any change to a signed job, run `change_order`. Added work is priced like the
   quote; removed work is credited at cost. Write the customer's one-page CO in the owner's voice:
   CO number, what changed and why, the price of the change (or the credit), HST, the new contract
   total, days added, and signature lines. Say plainly that the work starts once it's signed. If the
   owner says the work is already done, tell them to get it signed today. Never mark a CO approved
   or signed yourself.
9. **Timeline.** Build the quote's timeline with `job_schedule`, from the owner's production rates
   (days = quantity / what the crew does in a day). Give the customer the start week and the number
   of working days, not promises to the hour, and say weather can move it.
