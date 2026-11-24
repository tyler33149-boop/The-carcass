# MMORPG Prototype Plan: Browser 3D Vertical Slice (Claude artifact)

Status: PLANNED. Nothing built yet. Owner decisions used: 3D; browser prototype as a Claude artifact; the artifact can be left and picked up in a later session.
Owner note on developers: the owner will hire a developer for the build and a security check later. This prototype is single-player with no server, so it has almost no security surface. Multiplayer and accounts need the security review.
Prepared by Product Smith, 2026-11-24. Market context: see mmorpg-market-scan.md (Market Analyst).

## 1. Quick start (read this first)

1. Open a new Claude chat (or a new artifact) and paste the **Coder prompt** in section 6.
2. Ask for one single-file HTML artifact (HTML, CSS and JavaScript in one file, Three.js for 3D).
3. Play the slice: walk, mine three ore nodes, open the chest, craft at the anvil, save, reload, check the state came back.
4. When you stop, copy the whole artifact code and the **Status block** (section 3) into the next session with the **Resume prompt** (section 7). That is how work carries on between sessions.

## 2. Goal and scope

Goal of this stage: prove the core loop feels right in 3D: walk into a cave, gather, carry, craft, keep your progress.

In scope (Milestone 1 only):
- One cave chunk, generated from a fixed seed (same seed gives the same layout every time).
- 3 ore nodes. Press E (or click) to mine. Each gives 1 ore. Ore nodes respawn after 30 seconds (value to tune).
- 1 chest. Press E to open. It holds a fixed loot table (the 90/5/5 common/rare/mythic split from the brief can be shown as data, but only common items need to drop in this stage).
- 1 anvil. Press E to open a craft panel. Recipe: 2 ore = 1 ingot (value to tune).
- Inventory list on screen (ore, ingots, loot). Inventory limit 20 slots (value to tune).
- Save and load: a Save button writes the state to localStorage if the artifact allows it; a copy-to-text export and paste-to-import box is the fallback. Mark which one works in the artifact notes (needs checking in the artifact sandbox).
- Simple HUD: controls help, current inventory, status line.

Out of scope (later milestones, not now):
- Combat, enemies, extraction, full-loot frontier zones.
- Multiplayer, accounts, trading, land deeds, markets.
- Skill levels and classes (the brief lists skills that level through use; that is Milestone 2).
- Mobile touch controls (later; keep the UI simple enough to add them).
- Art assets. Use simple coloured boxes and cylinders only.

## 3. Status block (keep this current; copy it with the artifact code)

```
PROJECT: MMORPG prototype (browser, 3D, Claude artifact)
MILESTONE: M0 not started | M1 not started | M2 not started
LAST SESSION: (date)
LAST ARTIFACT VERSION: (number or name)
WORKING: (list)
BROKEN: (list)
SAVE METHOD THAT WORKS IN THE ARTIFACT: localStorage / copy-paste fallback / not tested
OPEN QUESTIONS FOR OWNER: (list)
NEXT STEP: (one line)
```

## 4. Milestone checklist

Milestone 0: Shell
- [ ] Single HTML artifact loads and shows a 3D scene (Three.js).
- [ ] Ground plane, simple light, camera follows the player.
- [ ] WASD or arrow keys move the player; camera is a fixed follow camera from behind and above, with drag-to-rotate as well (owner decision, 2026-11-24).
- [ ] HUD text panel shows controls.

Milestone 1: Vertical slice (the target of this stage)
- [ ] Cave walls and floor generated from a fixed seed (same layout on reload).
- [ ] Three ore nodes placed in the cave; E mines one ore; node cannot be mined again until it respawns.
- [ ] Inventory updates on screen when ore is mined.
- [ ] One chest; E opens it and adds a common loot item.
- [ ] One anvil; E opens a craft panel; 2 ore make 1 ingot; craft fails with a message if ore is short.
- [ ] Inventory limit enforced (20 slots).
- [ ] Save writes the full state (player position, inventory, node timers, chest opened flag). Load restores it.
- [ ] Save and load tested: save, reload the page, state is back. Result recorded in the Status block.
- [ ] Owner playtest: the loop is clear without reading code. Notes recorded.

Milestone 2: Next stage (only after M1 playtest)
- [ ] Use-based skill that levels from mining and crafting.
- [ ] Simple extraction zone with a risk timer. Failure loses the carried loot (full loot), except items flagged with a special keep-on-failure ability (data flag `keepLootOnFail`; "charmed" items are one example). Keep such items rare; the flag protects only the flagged item's carrier. Design rule set by Atlas (2026-11-24) from owner decision; revisit at playtest.
- [ ] Balance pass on rates and loot.

Later (not planned in detail): multiplayer server, accounts, trading, deeds, security review by the hired developer.

## 5. Design rules for the coder

- One file. No external assets. Three.js from a CDN is the only external script, and the artifact must load it (needs checking in the artifact sandbox; if it fails, say so and stop).
- Keep game constants at the top of the script (ore respawn time, recipe, inventory size, seed, cave size) so the owner can tune them.
- Put the game state in one object. Save and load only that object.
- Comment each milestone block in the code so a later session can find it.
- No fake features: if something is not built, leave it out and say so in the Status block.
- Keep the code under about 800 lines for this stage so it stays easy to paste and resume.

## 6. Coder prompt (Milestone 1, paste-ready)

```
Build a single-file browser game as a Claude artifact (HTML, CSS and JavaScript in one file, Three.js for 3D).

Setting: a small cave in a post-apocalyptic medieval world. Keep it simple: coloured boxes and cylinders, no external assets.

Build Milestone 0 and Milestone 1 from this checklist:
- Player is a box that moves with WASD or arrow keys. Camera follows from behind and above (fixed follow), and the player can drag the mouse to rotate the camera (owner decision, 2026-11-24). HUD shows the controls.
- Cave: walls and floor generated from a fixed seed number at the top of the script. The same seed always gives the same layout.
- Three ore nodes placed inside the cave. Press E near a node to mine it: +1 ore to inventory. A mined node is hidden and respawns after 30 seconds. Make the respawn time a constant.
- One chest. Press E near it to open it once: it adds one common item (for example "Rusty Nail"). After opening it stays open. The loot table holds the full 90/5/5 common/rare/mythic split as data (owner decision, 2026-11-24); in this stage only the common rows are rolled.
- One anvil. Press E near it to open a craft panel. Recipe: 2 ore = 1 ingot. If there is not enough ore, show a message and do nothing.
- Inventory: show ore, ingots and loot with counts on screen. Limit total slots to 20 (constant). If full, show a message and do not add the item.
- Save button: write the full game state (player position, inventory, node respawn timers, chest opened flag) to localStorage if it works. If localStorage fails, show a text box with the state as JSON so the player can copy it, and a box to paste JSON back in to load it.
- Load on start if a save exists.
- Put the constants at the top: SEED, ORE_RESPAWN_SECONDS, INGOT_RECIPE_ORE, INVENTORY_SLOTS, CAVE_SIZE.
- Put a comment block at the top of the code with the milestone status (what works, what is broken, which save method works), so the next session can pick it up.

Output: the complete artifact code in one block, then a 5-line summary: what works, what does not, which save method was used, and the next step.
Do not add features outside Milestone 0 and 1.
```

## 7. Resume prompt (use when a session stops)

```
Continue this browser game from the artifact code and status block below.
Do not start over. Read the status block at the top of the code and the NEXT STEP line. Finish that step, keep the rest of the code, and update the status block and the milestone checklist.
Keep it one single file. Output the complete updated code in one block, then a 5-line summary.

STATUS BLOCK AND CODE:
[paste the status block and the full artifact code here]
```

## 8. Playtest and sign-off (owner)

For Milestone 1 sign-off, the owner runs the test in the Claude artifact on their usual browser (confirmed by owner, 2026-11-24), and checks:
1. Can you walk, mine, carry and craft without reading the code?
2. Does a reload keep your progress?
3. Does the cave feel like a cave (walls, space, the ore spots are findable)?
4. Anything confusing? Write it in the Status block under OPEN QUESTIONS.

Only after sign-off, plan Milestone 2.

## 9. Risks and notes

- The artifact sandbox may block some storage or CDN calls. Test early (Milestone 0) and record the result; do not assume.
- Long sessions can run out of room. Keep each session to one milestone and always finish with the status block.
- Browser prototype is not the final product. If the game moves to Godot 4 later, the design rules and the milestone checklist still apply.
- Anything that touches real money, accounts, or other players must go through the owner's approval and the hired developer's security review.

## 10. Checklist (before calling the stage done)

- [ ] Milestone 0 checked off.
- [ ] Milestone 1 checked off, with save and load tested.
- [ ] Status block filled in with the final state.
- [ ] Artifact code saved by the owner (copy kept outside the chat).
- [ ] Owner playtest notes recorded.
- [ ] Milestone 2 planned (separate file) only after sign-off.



## 11. Open questions for the owner (max 5)

1. ANSWERED by owner (2026-11-24): the starting values are fine (ore respawn 30 seconds, 2 ore per ingot, 20 inventory slots). Use them as written.
2. ANSWERED by owner (2026-11-24): Full. The chest loot table carries the full 90/5/5 common/rare/mythic split as data. In Milestone 1 only common items actually drop; rare and mythic rows are stored but not rolled yet.
3. ANSWERED by owner (2026-11-24): drag-to-rotate and the fixed follow camera from behind and above (both).
4. ANSWERED by owner (2026-11-24): failure loses the carried loot (full loot) by default. Exception: any item flagged with a special keep-on-failure ability (data flag `keepLootOnFail`; charmed items are one example) keeps its item on failure. Design rule set by Atlas (2026-11-24); revisit at playtest.
5. ANSWERED by owner (2026-11-24): Yes. The owner runs the playtest and the save test in the Claude artifact on their usual browser, so the save test reflects their real setup. All five questions are now answered.
