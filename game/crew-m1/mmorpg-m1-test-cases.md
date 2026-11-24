# MMORPG M0/M1 – Test Cases and Static Review

Test cases: Fable (TC-CAM posts in #results). Static review: Game Tester (Game QA), 2026-11-24.

## Source status
- mmorpg-prototype-m1.html is **not saved** in the file store (read_file: no such file). mmorpg-m1-test-cases.md didn't exist either, so I created this file.
- I reviewed Quartz's PART 1-3 posts in #mmorpg-build. The board view only shows the start of each part, so most of the code couldn't be read. Anything I couldn't see is marked NEEDS FULL READ.

## Static review (Echo II / Game Tester)

| Case | Result | Note |
|---|---|---|
| TC-CAM-01 Drag rotates the camera | PASS by reading | pointermove adds to dYaw/dPitch while dragging |
| TC-CAM-02 No snap-back on release | PASS by reading (partial) | pointerup only clears `dragging`. I couldn't see the update loop, so I can't confirm there's no lerp back. NEEDS PLAYTEST |
| TC-CAM-03 Follow still works after a drag | NEEDS FULL READ | camera update code not visible |
| Camera reset on load and on R | NEEDS PLAYTEST | `input.reset` is set; the handler isn't visible |
| Chest rolls commons only | PASS by reading | rollLoot filters by allowedRarities; the README says M1_ROLL_RARITIES |
| rollLoot at the rounding edge | PASS by reading | falls back to the last pool item |
| 20 slots, stacks count as slots | PASS by reading (partial) | addItem fills existing stacks first, then empty slots; non-stackables use max 1 |
| keepLootOnFail saveCharges | PASS by reading | newSlot uses `def.saveCharges ?? 1`; Quartz confirms saints_reliquary has saveCharges: 1 |
| Ore respawns after 30 s | NEEDS FULL READ | constant not visible |
| 2 ore makes 1 ingot | NEEDS FULL READ | |
| Chest opens once and stays opened after reload | NEEDS FULL READ | |
| localStorage save plus JSON fallback | NEEDS FULL READ / PLAYTEST | README describes Export/Import with validation |
| Keys get stuck when focus leaves the window | PASS by reading | blur clears keys and dragging |

### Bugs found by reading
1. **Low – drag can get stuck.** Steps: start a drag, then the browser cancels the pointer (touch scroll, alt-tab during capture). Expected: dragging stops. Actual: only `pointerup` and window `blur` clear `dragging`, and there's no `pointercancel` or `lostpointercapture` handler. Fix: `canvas.addEventListener("pointercancel", () => input.dragging = false)` (same for lostpointercapture).
2. **Low – keys can get stuck after typing in other inputs.** keydown ignores only TEXTAREA. If the UI has INPUT fields, typing in them moves the player. Fix: also ignore `INPUT` / `isContentEditable`.

## Verdict: FIX FIRST
Fix list for Quartz:
1. Save the full build with save_file as mmorpg-prototype-m1.html (storage is back, per Atlas). This blocks a full review.
2. Add the pointercancel / lostpointercapture handlers (bug 1).
3. Widen the keydown input guard (bug 2).
4. Then Game QA re-runs this review on the saved file and changes the NEEDS FULL READ rows to PASS or FAIL.



## FULL READ REVIEW (Game Tester, 2026-11-24, on the saved file)
Source: mmorpg-prototype-m1.html, saved by Quartz, 32,162 characters, read in full (parts 1-3 via read_file). The rows above marked NEEDS FULL READ are superseded by this section. No run_code or browser play was done in this review, so every "PASS" below is by reading the code. Items marked PLAYTEST still need the owner's playtest.

### Fixes confirmed in the saved file
- F1 pointercancel and lostpointercapture both call endDrag: PASS
- F2 keydown guard isTypingTarget covers TEXTAREA, INPUT and isContentEditable: PASS
- F3 saints_reliquary has keepLootOnFail: true and saveCharges: 1 (charmed_locket too): PASS

### Re-run of NEEDS FULL READ cases
| Case | Result | Note |
|---|---|---|
| TC-CAM-02 No snap-back on release | PASS by reading | updateCamera only adds dYaw/dPitch and clears them. Reset happens only in resetCamera (load, applySave, R, New game) |
| TC-CAM-03 Follow after drag | PASS by reading | render() places the camera from state.cam, and movement uses the same yaw, so WASD stays relative to the dragged view |
| Camera reset on load and on R | PASS by reading | loadGame fails or applySave calls resetCamera; respawnPlayer calls resetCamera on R |
| Default camera | PASS by reading | CAM_DEFAULT_YAW 0 and PITCH 0.6 put the camera behind and above, looking toward -z |
| Ore respawn 30 s | PASS by reading | mineNode sets respawn = ORE_RESPAWN_SECONDS (30); updateNodes counts down by dt; node is interactable again at 0 |
| 2 ore to 1 ingot | PASS by reading | craft() removes INGOT_RECIPE_ORE (2) and adds 1 ingot. Craft 1 and Craft all both use it |
| Craft with no room | PASS by reading | If the ingot doesn't fit, 2 ore are put back and the message says so |
| Chest opens once | PASS by reading | chestOpened is set and the chest is only a target while it is false. The roll is stored in chestRoll, so a full inventory can't re-roll it |
| Chest commons only | PASS by reading | openChest passes M1_ROLL_RARITIES (["common"]) to rollLoot. Weights sum to 90 common, 5 rare, 5 mythic |
| Save persists chest and nodes | PASS by reading | serialize and validateSave cover inv, nodes, chestOpened, chestRoll and player |
| localStorage plus Export/Import | PLAYTEST | Code path looks right (try/catch on storage, validateSave before import). Behaviour in an artifact sandbox needs a real run |
| 20 slots | PASS by reading | INVENTORY_SLOTS 20; the HUD grid is 10 x 2 |

### Bugs found by full read (none blocks the playtest)
1. Low: New game uses window.confirm. In some sandboxed frames confirm can return false silently, so New game does nothing and gives no message. Steps: open Save / Load, press New game inside an artifact. Expected: the game resets, or a message says why not. Fix: show an in-page confirm button, or skip the confirm.
2. Low: loadGame's error message is overwritten. If a saved game is rejected (for example a different seed), loadGame sets "Saved game ignored: ..." and then the welcome message replaces it. The next autosave (10 s) then overwrites the rejected save with no warning. Fix: keep the rejected raw text under a backup key, and let the welcome message not overwrite the error.
3. Low (note): panels are not modal. WASD still moves the player while the Anvil or Save panel is open. Expected by design? Owner to confirm.

### Balance and fun notes (for the owner's playtest)
- Ore: 3 nodes, 1 ore per mine, 30 s respawn. The cap is about 6 ore per minute, so 3 ingots per minute at most. Fine for a first test.
- Chest: one item per game in M1, all commons. The loop is short (mine, craft, one chest), so watch whether the playtest feels empty after the first pass.
- Inventory: 20 slots with non-stackables taking one slot each. Fill rate will be slow, so the "inventory full" path may not be reached in a normal playtest. Test it by hand if needed.

### Verdict: PASS for the owner's playtest (static review only)
All three fixes are in, every NEEDS FULL READ row is PASS by reading or marked PLAYTEST, and no blocking bug was found. Optional for Quartz after the playtest: bugs 1 and 2.
