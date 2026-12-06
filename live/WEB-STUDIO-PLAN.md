# Web Studio (v42): built and published

Status, 6 Dec 2026: finished. Built (commit 5723555 plus test fixes), checked in the browser (building, store items, studio
window, demo site graded 100/A), published to the station as Version 47, and documented in README and CONTRACT.

## 1. Module `live/src/78-web.js` + `78-web.css` (`CX.web`; follow `live/src/CONTRACT.md`)
- **Engine.** Agents save `NAME.site.json` with these fields:
  - `kind`: preview, demo or client
  - `name`, `trade`, `city`, `sub`, `phone`, `emergency`, `official`
  - `services[]`, `areas[]`, `hours[]`, `theme`, `extras[]`, `faq[]`, `booking`, `seo{}`

  `CX.web.build(recipe)` renders the Plan A v2 design from `tools/sites/build_sites_v2.py`:
  - a top bar with phone, area and hours, then a sticky header
  - the main banner with a call-back form, then a strip of facts
  - service cards with icons and neutral one-line descriptions
  - service area and hours, a contact section, a footer and a call bar on phones

  Two build rules:
  - Use system fonts and no external links.
  - Write the closing script tag as `"<" + "/script>"`.
- **Themes.** There are 8: harbour, spark, ember, glacier, timber, slate, plum and clinic. The button text colour is picked by contrast.
- **Optional sections.**
  - "How it works", FAQ and booking go on demos and client sites only.
  - Safety steps can go on any site.
- **Grader.** `CX.web.check(recipe)` gives a score out of 100, a grade, and a list of "must fix" and "should fix" items. It checks:
  - The facts are present.
  - Preview wording rules:
    - previews must name the business's official site;
    - previews can't mention reviews, ratings, years in business, guarantees, prices, offers, or being licensed or insured;
    - a real business can't use a 555 placeholder number;
    - demos must use a 555-01xx number.
  - The page's own `lintText` passes.
  - Text contrast is at least 4.5:1.
  - The title and description are the right length.
  - The page is a sensible size.

  The owner's three settings (PROVIDER, CONTACT, FORM_ENDPOINT) are shown but don't count toward the score.
- **Thumbnails.** `CX.web.thumb` draws a canvas mock-up of each site for the cards and the building's screens.
- **In the city.** A glass "Web Studio" building is added as `SYSTEMS.webstudio`:
  - three screens on its front show the newest sites;
  - clicking the building opens the studio;
  - `TOOL_SYSTEM.check_site = "webstudio"`, so agents walk there to check sites.
- **Crew store items (points).** Theme pack, section kit, trade icon set, local SEO kit, colour picker and wireframe pads.
- **Sessions** (source "webstudio", 2 a day, can be switched off). The agent either turns a `plan-a-preview-N.html` into a recipe, or fixes the lowest-scoring recipe.
  - Facts come only from `plan-a-fact-check.md` and `plan-a-prospects.md`.
  - The agent follows `plan-a-preview-wording-check.md`.
- **Weekly design scout.** Saves `web-design-notes.md` and adds facts to the Library.
- **Studio window.**
  - Settings: provider, contact and form endpoint. They are saved in the browser and filled into every download.
  - A card for each site, with its grade.
  - Phone and desktop preview, in a sandboxed frame with no scripts.
  - The check list and an "ask the builder to fix" button.
  - Download as `.html`.

## 2. Edits to `live/carcass-live.html`
- `save_file` returns `... + (window.CX?.web?.onSave?.(n, body) || "")`, so a saved `.site.json` comes back already graded.
- `allTools`, after `lint_file`: `...(window.CX?.web?.agentTools?.(agent, logStep) || [])`. This adds the `check_site` tool.
- `ABILITIES.files.tools` gets `"check_site"`.
- In `32-screens.js` `appFor`, `check_site` opens the browser app.

## 3. Finish
- Add a pytest that checks `78-web.js` follows the contract, plus a node check of `build` and `check`.
- Run `python3 tools/build_live.py`.
- Test in a browser. The v41 test harness was `e2e3/serve3.py` + `arttest.js` in the session scratchpad; recreate it if it's gone.
- Publish v42 to the station artifact, then update the README and CONTRACT and commit.

Existing page functions to reuse:
- `findFile`, `fileBody`, `addFile`, `addTask`, `lintText`
- `STORE` and `window.buyItem`, `perksOf`, `walletOf`, `charge`
- `CX.features.modal`, `downloads.save`

`buildCommons` skips `SYSTEMS` entries it doesn't recognise, so the module has to draw its own building.
