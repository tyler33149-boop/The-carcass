# MMORPG Prototype: Loot and Item Data Table (Milestone 1, ready to paste)

Prepared by Comet (Game Economy), 2026-11-24, for the MMORPG prototype plan (mmorpg-prototype-plan.md, sections 2, 4, 6, 11).
Setting: post-apocalyptic Renaissance/medieval. Loot split from the vision brief: 90/5/5 common/rare/mythic.
Owner decisions used: the chest table holds the full 90/5/5 split as data, but only common rows roll in Milestone 1. A failed extraction (Milestone 2) loses carried loot unless an item has `keepLootOnFail: true` ("charmed" items are one example). These items stay rare.
No real-money pricing anywhere in this file. All names and flavour text are original.

---

## 1. LOOT_TABLE (paste near the top of the script, next to the other constants)

```js
// ===== LOOT TABLE (Milestone 1: only rarity "common" is rolled) =====
// Weights per tier add up to: common 90, rare 5, mythic 5 (total 100).
// So an item's chance in a full-table roll = weight / 100.
// keepLootOnFail: Milestone 2 extraction rule. true on 1 rare and 1 mythic only.
const LOOT_TABLE = [
  // ---- COMMON (sum 90) ----
  { id: "rusty_nail",      name: "Rusty Nail",          rarity: "common", weight: 15,  stackable: true,  maxStack: 50, keepLootOnFail: false, flavour: "Pulled from a roof that no longer has a house under it." },
  { id: "tallow_stub",     name: "Tallow Candle Stub",  rarity: "common", weight: 13,  stackable: true,  maxStack: 20, keepLootOnFail: false, flavour: "Smells of mutton and old prayers. Burns for an hour, maybe." },
  { id: "frayed_rope",     name: "Frayed Rope",         rarity: "common", weight: 12,  stackable: true,  maxStack: 10, keepLootOnFail: false, flavour: "Hemp from the last harvest before the sky turned grey." },
  { id: "cracked_flask",   name: "Cracked Flask",       rarity: "common", weight: 10,  stackable: true,  maxStack: 10, keepLootOnFail: false, flavour: "An alchemist's glassware, now good for holding rainwater and regret." },
  { id: "copper_bit",      name: "Clipped Copper Bit",  rarity: "common", weight: 9,   stackable: true,  maxStack: 99, keepLootOnFail: false, flavour: "Coin of a guild that fell. Still spends at the right fire." },
  { id: "bone_button",     name: "Bone Button",         rarity: "common", weight: 8,   stackable: true,  maxStack: 50, keepLootOnFail: false, flavour: "Carved by a tailor who kept working long after the city stopped." },
  { id: "soot_chalk",      name: "Soot Chalk",          rarity: "common", weight: 7,   stackable: true,  maxStack: 20, keepLootOnFail: false, flavour: "Miners mark safe tunnels with it. Mostly safe." },
  { id: "dented_tin_cup",  name: "Dented Tin Cup",      rarity: "common", weight: 6,   stackable: false, maxStack: 1,  keepLootOnFail: false, flavour: "Someone scratched a tally of days on the side. It stops at 212." },
  { id: "torn_map_scrap",  name: "Torn Map Scrap",      rarity: "common", weight: 5,   stackable: false, maxStack: 1,  keepLootOnFail: false, flavour: "Half a cartographer's guess at where the old roads went." },
  { id: "ashen_herb",      name: "Ashen Herb Bundle",   rarity: "common", weight: 5,   stackable: true,  maxStack: 20, keepLootOnFail: false, flavour: "Grows only where the fires passed. Bitter, but it dulls pain." },

  // ---- RARE (sum 5) ---- stored, not rolled in Milestone 1
  { id: "guild_seal",      name: "Fallen Guild Seal",   rarity: "rare",   weight: 1.5, stackable: false, maxStack: 1,  keepLootOnFail: false, flavour: "Wax-stamp of the Ironwrights. Doors still open for it, some of them." },
  { id: "clockwork_gear",  name: "Clockwork Escapement",rarity: "rare",   weight: 1.5, stackable: true,  maxStack: 5,  keepLootOnFail: false, flavour: "The heart of a tower clock. It still ticks when nobody is listening." },
  { id: "lens_of_dusk",    name: "Lens of Dusk",        rarity: "rare",   weight: 1,   stackable: false, maxStack: 1,  keepLootOnFail: false, flavour: "Ground by a scholar who wanted to see the old stars through the haze." },
  { id: "charmed_locket",  name: "Charmed Locket",      rarity: "rare",   weight: 1,   stackable: false, maxStack: 1,  keepLootOnFail: true,  saveCharges: 1, flavour: "Inside, a lock of hair and a whispered vow. Whatever you carry comes home with you." },

  // ---- MYTHIC (sum 5) ---- stored, not rolled in Milestone 1
  { id: "ember_crown",     name: "Ember-Glass Crown",   rarity: "mythic", weight: 3,   stackable: false, maxStack: 1,  keepLootOnFail: false, flavour: "Worn by the last duke. The glass still holds the light of the burning." },
  { id: "saints_reliquary",name: "Reliquary of the Ninth Saint", rarity: "mythic", weight: 2, stackable: false, maxStack: 1, keepLootOnFail: true, saveCharges: 1, flavour: "A gilded box no thief has ever kept for long. It always finds its way back." }
];
```

## 2. Weight check (sums shown)

| Tier | Item weights | Sum | Target |
|---|---|---|---|
| Common (10 items) | 15 + 13 + 12 + 10 + 9 + 8 + 7 + 6 + 5 + 5 | **90** | 90 |
| Rare (4 items) | 1.5 + 1.5 + 1 + 1 | **5** | 5 |
| Mythic (2 items) | 3 + 2 | **5** | 5 |
| **Total** | | **100** | 100 |

Running sum, common: 15, 28, 40, 50, 59, 67, 74, 80, 85, 90.
The rare weights use halves (1.5). Halves are exact in JavaScript floating point, so the sums come out exactly at 5 and 100 with no rounding drift. If the coder prefers integers, multiply every weight by 10 (common 900, rare 50, mythic 50, total 1000). The odds stay the same.

**Chances in a full-table roll (Milestone 2 onward):** chance = weight / 100.
- Rusty Nail 15%, most common. Torn Map Scrap and Ashen Herb 5% each, least common of the commons.
- Each rare 1% to 1.5%. Ember-Glass Crown 3%, Reliquary 2%.
- **keepLootOnFail items:** Charmed Locket (1%) + Reliquary (2%) = **3% per roll**. Expected rolls before the first one = 1 / 0.03 ≈ 33.

**Chances in Milestone 1 (common only):** chance = weight / 90. Rusty Nail 15/90 ≈ 16.7%. Ashen Herb 5/90 ≈ 5.6%.

## 3. ITEMS block (ore and ingot)

```js
// ===== CRAFTING MATERIALS =====
// Kept apart from LOOT_TABLE: these come from ore nodes and the anvil, never from the chest.
const ITEMS = {
  ore:   { id: "ore",   name: "Raw Iron Ore",  stackable: true, maxStack: 50, keepLootOnFail: false, flavour: "Dug from veins the old miners never reached." },
  ingot: { id: "ingot", name: "Iron Ingot",    stackable: true, maxStack: 20, keepLootOnFail: false, flavour: "Hammered on a cracked anvil. Worth more than coin out here." }
};
// Recipe stays in the existing constant: INGOT_RECIPE_ORE = 2 (2 ore -> 1 ingot).
```

**Slot rule for the 20-slot limit (suggested):** one slot holds one stack. A stackable item adds to an existing stack until it reaches maxStack, then opens a new slot. Non-stackable items take one slot each. Example: 60 ore = 2 slots (50 + 10).
Why these stack sizes: with 3 nodes, a 30-second respawn and 1 ore per mine, a player who mines nonstop gets at most 3 ore per 30 seconds = 6 ore per minute. A 50-ore stack is about 8+ minutes of mining, so the first playtest should rarely see ore take more than one slot.

## 4. How a Milestone 1 chest roll works

1. Filter: keep only the rows with `rarity === "common"`.
2. Add up their weights (total = 90).
3. Pick a random number r from 0 up to (not including) the total.
4. Walk the list, subtracting each weight from r. The first item that takes r below zero is the drop.
5. Add it to the inventory with the slot rule above. If the inventory is full, show a message and leave the chest unopened, so the player can come back.

```js
function rollLoot(table, allowedRarities = ["common"]) {
  const pool = table.filter(item => allowedRarities.includes(item.rarity));
  const total = pool.reduce((sum, item) => sum + item.weight, 0);
  let r = Math.random() * total;
  for (const item of pool) {
    r -= item.weight;
    if (r < 0) return item;
  }
  return pool[pool.length - 1]; // guard against rounding at the edge
}
// Milestone 1: rollLoot(LOOT_TABLE)  ->  common only
// Milestone 2: rollLoot(LOOT_TABLE, ["common", "rare", "mythic"])  ->  full 90/5/5
```

Note: the cave layout uses a fixed seed. Math.random() is fine for the chest in Milestone 1. If the owner wants the chest drop to be the same on every new game, swap in the seeded random function the cave already uses.

## 5. Balance notes for Milestone 2

1. **Keep-on-failure frequency (SETTLED, Atlas 2026-11-24).** 3% of full-table rolls give a keepLootOnFail item (about 1 in 33 chests). Rule: when an extraction fails and the player carries an item with keepLootOnFail: true, that item spends one save charge and the rest of the carried loot is kept. Both flagged items have saveCharges: 1, so the item is destroyed after one save. A later item can have more charges. The owner can make charms reusable at any time by raising saveCharges. If the player carries two flagged items, only one is used up (the one with the fewest charges left, so rarer ones are spared). Maths: with one save per item and 3% per roll, a player who opens 1 chest every 5 minutes earns about one save every 167 minutes (5 / 0.03), so most failed runs still lose loot. That is a worked example, not playtest data.

```js
// Milestone 2: failed extraction. Returns the inventory after the failure.
// inventory = array of { item, count } stacks (item is a LOOT_TABLE/ITEMS row).
function resolveFailedExtraction(inventory) {
  const savers = inventory.filter(s => s.item.keepLootOnFail && (s.charges ?? s.item.saveCharges ?? 1) > 0);
  if (savers.length === 0) return [];                       // full loot loss
  savers.sort((a, b) => (a.charges ?? a.item.saveCharges ?? 1) - (b.charges ?? b.item.saveCharges ?? 1));
  const used = savers[0];
  used.charges = (used.charges ?? used.item.saveCharges ?? 1) - 1;
  if (used.charges <= 0) return inventory.filter(s => s !== used); // item destroyed, rest kept
  return inventory;                                         // charge spent, everything kept
}
```
2. **Ore against loot value.** Today one chest gives one item, and ore comes in at most 6 per minute. Once there are several chests, set chest respawn so that rare-or-better items (10% of rolls) arrive at about the rate the owner wants players to see them. Example: if a player opens 1 chest every 5 minutes, they see a rare-or-better item about every 50 minutes (5 / 0.10) and a keep-on-failure item about every 167 minutes (5 / 0.03). Measure real chest-open rates in the playtest before tuning; these are worked examples, not playtest results.
3. **Give commons a use.** Ten commons with no use will fill the 20 slots and feel like junk. In Milestone 2, give 3 or 4 of them a crafting role (for example Frayed Rope + Iron Ingot at the anvil) or a simple trade-in value in game coin (Clipped Copper Bit is the natural coin). Keep anything that drains the inventory in mind as a reason to extract.

**Playtest check for the fun risk:** after 10 chest opens in Milestone 2, ask the owner whether a rare drop felt exciting and whether any common felt pointless. Record it in the Status block.
