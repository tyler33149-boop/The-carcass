# MMORPG game files (from the Carcass crew)

## Play it
- **mmorpg-prototype-m1.html** — the crew's playable build (Milestones 0 + 1), by Quartz (Gameplay Code) with Comet's loot data and Echo II's review fixes.
  Open it in Chrome, Firefox or Edge (it needs internet once, to load Three.js r128 from cdnjs), or paste the whole file into a Claude HTML artifact,
  or press **Run** on it in Carcass's Downloads tab.
- Controls: WASD / arrows to move, drag to turn the camera, **E** to mine ore / open the chest / use the anvil, **R** to respawn, **Esc** to close a panel.
- The loop: mine 3 ore nodes (they come back after 30 s), smelt 2 ore into 1 ingot at the anvil, open the one-time chest. Saves to the browser; Save / Load also exports and imports a JSON save.

## The design behind it
- **mmorpg-prototype-plan.md** — what Milestones 0, 1 and 2 contain, and the build prompt.
- **mmorpg-loot-table.md** — items, rarities (90/5/5) and the keep-on-failure rule, as data the code loads.
- **mmorpg-m1-test-cases.md** — Echo II's playtest checklist. Go through it while you play.
- **mmorpg-vision-brief.md** — the original idea: a post-apocalyptic "New Age Renaissance" survival sandbox.

## Also included
- **../renaissance-cave.html** — the earlier single-player prototype built outside the crew (cave chunk, ore, chest, anvil, saves). Same idea, different build; keep whichever plays better as the base.

## To take it further
- Hand either HTML file to a developer or an AI coding tool with the plan and loot table, and ask for Milestone 2 (combat and extraction).
- To ship it as a real PC or phone game, the next step is moving it to an engine such as Godot 4 (free) or packaging the web build.
