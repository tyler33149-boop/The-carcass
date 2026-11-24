# Game idea: Post-apocalyptic "New Age Renaissance" sandbox MMORPG (side project brief)

Status: idea stage. This is separate from the AI Agent Starter Kit and the Carcass hub work. Nothing has been built, bought or published.

## Vision (from the owner's notes)
- Cross-platform PC and mobile sandbox MMORPG.
- Setting: medieval world rebuilding after an apocalypse, a "New Age Renaissance" using reclaimed Old-World knowledge, blacksmithing and early inventions.
- Mix: extraction and survival tension (Arena Breakout, DayZ) with use-based progression and lifeskilling (RuneScape, Skyrim, WoW).
- Caves generate on discovery and stay permanent unless destroyed.
- Loot rarity target: 90% common, 5% rare, 5% mythic.

## Core design ideas (carried over from the chat, not tested)
1. Seed plus delta world: chunks generated from a master seed plus coordinates. Only player changes are saved.
2. Classless skills that level through use.
3. Safe colonized hubs and full-loot frontier zones; loot is physically carried back.
4. Item sinks (durability, loss) so crafters always have customers.
5. Server-authoritative rolls and trades; touch-first UI.

## Honest scale check
A persistent multiplayer MMO is a very large build. Start with a single-player vertical slice (one cave chunk, 3 ore nodes, 1 chest, 1 anvil, saved to a local JSON file). Treat multiplayer, land deeds and markets as later milestones.

## Suggested next steps
1. Owner picks: browser prototype (Claude artifact, Three.js or 2D canvas) or Godot 4.
2. Run Milestone 1 in an AI coder (the prompt in the owner's chat is ready to paste).
3. Playtest. Only then plan Milestone 2 (combat, extraction, deeds).

## Open questions for the owner
- 2D top-down or 3D? Browser first or Godot?
- Is this a hobby project or a second business line? If a business, Market Analyst can size the market first.
- Should the team spend time on it while the kit launch and hub plan are still open?
