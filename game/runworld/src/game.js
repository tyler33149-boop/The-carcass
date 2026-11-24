/* The crew's game (Milestones 0 + 1). THREE and GameStore are set up in main.js before this runs. */
"use strict";
// ===== TUNING (every number named here) =====
const WORLD_SEED = 1337;            // same seed = same cave
const LOOT_SEED = 4242;             // same seed = same chest roll on a new game
const TICK_SECONDS = 1 / 60;        // fixed simulation step
const MAX_FRAME_SECONDS = 0.25;     // clamp after tab switches
const MOVE_SPEED = 5;               // units per second
const PLAYER_RADIUS = 0.4;
const CAVE_HALF_SIZE = 20;
const WALL_THICKNESS = 1;
const WALL_HEIGHT = 4;
const PILLAR_COUNT = 10;
const PILLAR_MIN_RADIUS = 0.6;
const PILLAR_MAX_RADIUS = 1.4;
const PILLAR_CLEAR_DISTANCE = 3;    // gap kept between pillars and the start, props and other pillars
const PROP_RADIUS = 0.6;            // collision radius of ore nodes, anvil and chest
const PROP_MIN_DISTANCE = 4;        // ore nodes are placed at least this far from other props
const PLACEMENT_TRIES = 200;
const ORE_NODE_COUNT = 3;
const ORE_PER_MINE = 1;
const ORE_RESPAWN_SECONDS = 30;
const INGOT_RECIPE_ORE = 2;         // 2 ore -> 1 ingot
const INVENTORY_SLOTS = 20;
const INTERACT_RANGE = 2.2;
const CAM_DISTANCE = 9;
const CAM_DEFAULT_YAW = 0;          // behind the player, looking toward -z
const CAM_DEFAULT_PITCH = 0.6;      // radians above horizontal
const CAM_PITCH_MIN = 0.15;
const CAM_PITCH_MAX = 1.35;
const CAM_DRAG_SPEED = 0.005;       // radians per pixel
const CAM_LOOK_HEIGHT = 1;
const TORCH_HEIGHT = 2.5;
const MSG_SECONDS = 3;
const AUTOSAVE_SECONDS = 10;
const SAVE_KEY = "mmorpg-proto-m1-save";
const SAVE_VERSION = 1;
const M1_ROLL_RARITIES = ["common"];
const START_POS = { x: 0, z: 0 };
const ANVIL_POS = { x: -6, z: -4 };
const CHEST_POS = { x: 7, z: -8 };

// ===== LOOT TABLE (Comet, Game Economy; Milestone 1 rolls only rarity "common") =====
// Weights per tier: common 90, rare 5, mythic 5 (total 100). keepLootOnFail items carry saveCharges: 1 (Atlas decision).
const LOOT_TABLE = [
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

// ===== CRAFTING MATERIALS (Comet) - from ore nodes and the anvil, never from the chest =====
const ITEMS = {
  ore:   { id: "ore",   name: "Raw Iron Ore", stackable: true, maxStack: 50, keepLootOnFail: false, flavour: "Dug from veins the old miners never reached." },
  ingot: { id: "ingot", name: "Iron Ingot",   stackable: true, maxStack: 20, keepLootOnFail: false, flavour: "Hammered on a cracked anvil. Worth more than coin out here." }
};

const ITEM_DB = {};
for (const it of LOOT_TABLE) ITEM_DB[it.id] = it;
for (const key of Object.keys(ITEMS)) ITEM_DB[key] = ITEMS[key];

// ===== SEEDED RANDOM (same seed = same result, so bugs repeat) =====
function mulberry32(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let lootRng = mulberry32(LOOT_SEED);

// ===== LOOT ROLL (Comet's rollLoot, with a seeded rng) =====
function rollLoot(table, allowedRarities, rng) {
  const pool = table.filter(item => allowedRarities.includes(item.rarity));
  const total = pool.reduce((sum, item) => sum + item.weight, 0);
  let r = rng() * total;
  for (const item of pool) { r -= item.weight; if (r < 0) return item; }
  return pool[pool.length - 1]; // guard against rounding at the edge
}

// ===== INVENTORY (one slot = one stack; non-stackables take a slot each) =====
function itemDef(id) { return ITEM_DB[id]; }
function maxStackOf(id) { const d = itemDef(id); return d.stackable ? d.maxStack : 1; }
function newSlot(id, qty) {
  const def = itemDef(id);
  return def.keepLootOnFail ? { id, qty, charges: def.saveCharges ?? 1 } : { id, qty };
}
function addItem(inv, id, qty) { // returns the amount that did not fit
  const max = maxStackOf(id);
  for (const s of inv) {
    if (qty <= 0) break;
    if (s && s.id === id && s.qty < max) { const n = Math.min(max - s.qty, qty); s.qty += n; qty -= n; }
  }
  for (let i = 0; i < inv.length && qty > 0; i++) {
    if (!inv[i]) { const n = Math.min(max, qty); inv[i] = newSlot(id, n); qty -= n; }
  }
  return qty;
}
function canFit(inv, id, qty) { return addItem(inv.map(s => s && { ...s }), id, qty) === 0; }
function countItem(inv, id) { return inv.reduce((n, s) => n + (s && s.id === id ? s.qty : 0), 0); }
function removeItem(inv, id, qty) { // returns the amount that could not be removed
  for (let i = inv.length - 1; i >= 0 && qty > 0; i--) {
    const s = inv[i];
    if (s && s.id === id) { const n = Math.min(s.qty, qty); s.qty -= n; qty -= n; if (s.qty === 0) inv[i] = null; }
  }
  return qty;
}

// ===== FAILED EXTRACTION (Milestone 2 rule; written now, NOT called in Milestone 1) =====
// Atlas decision 2026-11-24: a keepLootOnFail item saves the carried loot once per charge.
// One charge is used; at 0 charges the item is destroyed and the rest of the loot is kept.
// With no charged item, all carried loot is lost.
function applyFailedExtraction(inv) {
  const idx = inv.findIndex(s => s && itemDef(s.id).keepLootOnFail && (s.charges ?? 0) > 0);
  if (idx === -1) return { saved: false, usedItem: null, inv: new Array(inv.length).fill(null) };
  const out = inv.map(s => s && { ...s });
  out[idx].charges -= 1;
  if (out[idx].charges <= 0) out[idx] = null;
  return { saved: true, usedItem: inv[idx].id, inv: out };
}

// ===== WORLD LAYOUT (seeded) =====
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function randomSpot(rng, margin) {
  const span = CAVE_HALF_SIZE - WALL_THICKNESS / 2 - margin;
  return { x: (rng() * 2 - 1) * span, z: (rng() * 2 - 1) * span };
}
function placeAwayFrom(rng, taken, gap, radius, margin) {
  for (let t = 0; t < PLACEMENT_TRIES; t++) {
    const p = randomSpot(rng, margin);
    if (taken.every(o => Math.hypot(o.x - p.x, o.z - p.z) >= gap + radius + (o.r || 0))) return p;
  }
  return randomSpot(rng, margin); // fallback if the cave is too crowded
}
function generateLayout(seed) {
  const rng = mulberry32(seed);
  const taken = [{ ...START_POS, r: PLAYER_RADIUS }, { ...ANVIL_POS, r: PROP_RADIUS }, { ...CHEST_POS, r: PROP_RADIUS }];
  const ore = [];
  for (let i = 0; i < ORE_NODE_COUNT; i++) {
    const p = placeAwayFrom(rng, taken, PROP_MIN_DISTANCE, PROP_RADIUS, 2);
    ore.push(p); taken.push({ ...p, r: PROP_RADIUS });
  }
  const pillars = [];
  for (let i = 0; i < PILLAR_COUNT; i++) {
    const r = PILLAR_MIN_RADIUS + rng() * (PILLAR_MAX_RADIUS - PILLAR_MIN_RADIUS);
    const p = placeAwayFrom(rng, taken, PILLAR_CLEAR_DISTANCE, r, r + 1);
    pillars.push({ ...p, r }); taken.push({ ...p, r });
  }
  return { ore, pillars };
}
const layout = generateLayout(WORLD_SEED);
const colliders = [
  ...layout.pillars,
  ...layout.ore.map(p => ({ ...p, r: PROP_RADIUS })),
  { ...ANVIL_POS, r: PROP_RADIUS }, { ...CHEST_POS, r: PROP_RADIUS }
];

// ===== SCENE (Three.js r128) =====
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0b10);
scene.fog = new THREE.Fog(0x0b0b10, 15, 45);
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 200);
scene.add(new THREE.HemisphereLight(0x8899aa, 0x221a14, 0.6));
const sun = new THREE.DirectionalLight(0xffffff, 0.3); sun.position.set(5, 10, 3); scene.add(sun);
const torch = new THREE.PointLight(0xffaa66, 1.2, 18); scene.add(torch);

function mat(color) { return new THREE.MeshLambertMaterial({ color }); }
function addMesh(geo, material, x, y, z) { const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); scene.add(m); return m; }

const floor = addMesh(new THREE.PlaneGeometry(CAVE_HALF_SIZE * 2, CAVE_HALF_SIZE * 2), mat(0x3a3128), 0, 0, 0);
floor.rotation.x = -Math.PI / 2;
const wallMat = mat(0x2a2420), wallLen = CAVE_HALF_SIZE * 2 + WALL_THICKNESS;
addMesh(new THREE.BoxGeometry(wallLen, WALL_HEIGHT, WALL_THICKNESS), wallMat, 0, WALL_HEIGHT / 2, -CAVE_HALF_SIZE);
addMesh(new THREE.BoxGeometry(wallLen, WALL_HEIGHT, WALL_THICKNESS), wallMat, 0, WALL_HEIGHT / 2, CAVE_HALF_SIZE);
addMesh(new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, wallLen), wallMat, -CAVE_HALF_SIZE, WALL_HEIGHT / 2, 0);
addMesh(new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, wallLen), wallMat, CAVE_HALF_SIZE, WALL_HEIGHT / 2, 0);
const pillarMat = mat(0x4a4038);
for (const p of layout.pillars) addMesh(new THREE.CylinderGeometry(p.r, p.r * 1.2, WALL_HEIGHT, 10), pillarMat, p.x, WALL_HEIGHT / 2, p.z);

const oreMeshes = layout.ore.map(p => ({
  rock: addMesh(new THREE.DodecahedronGeometry(PROP_RADIUS), mat(0xb07a4a), p.x, PROP_RADIUS, p.z),
  rubble: addMesh(new THREE.DodecahedronGeometry(PROP_RADIUS * 0.45), mat(0x555048), p.x, PROP_RADIUS * 0.3, p.z)
}));
addMesh(new THREE.BoxGeometry(1.2, 0.8, 0.6), mat(0x444a50), ANVIL_POS.x, 0.4, ANVIL_POS.z);
addMesh(new THREE.BoxGeometry(1, 0.6, 0.7), mat(0x6b4423), CHEST_POS.x, 0.3, CHEST_POS.z);
const chestLid = new THREE.Group(); chestLid.position.set(CHEST_POS.x, 0.6, CHEST_POS.z - 0.35); scene.add(chestLid);
const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.15, 0.7), mat(0x8a5a2b)); lidMesh.position.set(0, 0.075, 0.35); chestLid.add(lidMesh);

const playerMesh = new THREE.Group(); scene.add(playerMesh);
const body = new THREE.Mesh(new THREE.CylinderGeometry(PLAYER_RADIUS, PLAYER_RADIUS, 1.2, 12), mat(0x6688aa)); body.position.y = 0.6; playerMesh.add(body);
const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), mat(0xd8b890)); head.position.y = 1.5; playerMesh.add(head);
const nose = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.3), mat(0x333333)); nose.position.set(0, 1.5, 0.3); playerMesh.add(nose);

// ===== GAME STATE =====
const state = {
  player: { x: START_POS.x, z: START_POS.z, facing: Math.PI },
  cam: { yaw: CAM_DEFAULT_YAW, pitch: CAM_DEFAULT_PITCH },
  inv: new Array(INVENTORY_SLOTS).fill(null),
  nodes: layout.ore.map(p => ({ x: p.x, z: p.z, respawn: 0 })), // respawn = seconds left, 0 = ready
  chestOpened: false,
  chestRoll: null,  // item id rolled for the chest; kept so a full inventory can't re-roll it
  panel: null, msgTimer: 0, saveTimer: AUTOSAVE_SECONDS, storageOk: true
};

// ===== INPUT (raw events only; logic reads this object in update) =====
const input = { keys: {}, interact: false, reset: false, dragging: false, lastX: 0, lastY: 0, dYaw: 0, dPitch: 0 };
function isTypingTarget(t) { return !!t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable); }
window.addEventListener("keydown", e => {
  if (e.key === "Escape") { closePanels(); if (isTypingTarget(e.target)) e.target.blur(); return; } // Esc closes panels even from the save text box
  if (isTypingTarget(e.target)) return;
  const k = e.key.toLowerCase(); input.keys[k] = true;
  if (k === "e" && !e.repeat) input.interact = true;
  if (k === "r" && !e.repeat) input.reset = true;
});
window.addEventListener("keyup", e => { input.keys[e.key.toLowerCase()] = false; });
window.addEventListener("blur", () => { input.keys = {}; input.dragging = false; });
const canvas = renderer.domElement;
function endDrag() { input.dragging = false; }
canvas.addEventListener("pointerdown", e => { input.dragging = true; input.lastX = e.clientX; input.lastY = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener("pointermove", e => {
  if (!input.dragging) return;
  input.dYaw += (e.clientX - input.lastX) * CAM_DRAG_SPEED; input.dPitch += (e.clientY - input.lastY) * CAM_DRAG_SPEED;
  input.lastX = e.clientX; input.lastY = e.clientY;
});
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);       // Echo II fix: a cancelled pointer ends the drag
canvas.addEventListener("lostpointercapture", endDrag);  // Echo II fix: losing capture ends the drag
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ===== UI HELPERS =====
const $ = id => document.getElementById(id);
function msg(text) { $("msg").textContent = text; $("msg").style.display = "block"; state.msgTimer = MSG_SECONDS; }
function openPanel(id) {
  closePanels(); state.panel = id; $(id).style.display = "block";
  if (id === "craftPanel") updateCraftInfo();
  if (id === "savePanel") updateStorageInfo();
}
function closePanels() { state.panel = null; for (const p of document.querySelectorAll(".panel")) p.style.display = "none"; }
function updateCraftInfo() {
  const ore = countItem(state.inv, "ore");
  $("craftInfo").textContent = `Recipe: ${INGOT_RECIPE_ORE} ore -> 1 ingot. You have ${ore} ore (enough for ${Math.floor(ore / INGOT_RECIPE_ORE)}).`;
}
function updateStorageInfo() {
  $("storageInfo").textContent = state.storageOk ? "Autosave to browser storage is on." : "Browser storage is blocked here: use Export to keep your progress.";
}
function refreshHud() {
  const hud = $("hud"); hud.innerHTML = "";
  let used = 0;
  for (const s of state.inv) {
    const d = document.createElement("div"); d.className = "slot";
    if (s) {
      used++;
      const def = itemDef(s.id);
      d.classList.add(def.rarity || "material");
      d.title = `${def.name}${def.rarity ? " (" + def.rarity + ")" : ""}\n${def.flavour}` +
        (def.keepLootOnFail ? `\nKeeps carried loot on a failed extraction (${s.charges} charge left)` : "");
      const n = document.createElement("span"); n.textContent = def.name; d.appendChild(n);
      if (s.qty > 1) { const q = document.createElement("span"); q.className = "q"; q.textContent = s.qty; d.appendChild(q); }
    }
    hud.appendChild(d);
  }
  $("slotsUsed").textContent = `Inventory ${used}/${INVENTORY_SLOTS}`;
  if (state.panel === "craftPanel") updateCraftInfo();
}

// ===== INTERACTIONS =====
function nearestInteractable() {
  const p = state.player, list = [];
  state.nodes.forEach((n, i) => { if (n.respawn === 0) list.push({ type: "ore", index: i, x: n.x, z: n.z, label: "E: mine ore" }); });
  list.push({ type: "anvil", ...ANVIL_POS, label: "E: use anvil" });
  if (!state.chestOpened) list.push({ type: "chest", ...CHEST_POS, label: "E: open chest" });
  let best = null, bestD = INTERACT_RANGE;
  for (const t of list) { const d = Math.hypot(t.x - p.x, t.z - p.z); if (d <= bestD) { best = t; bestD = d; } }
  return best;
}
function interact() {
  if (state.panel) { closePanels(); return; }
  const t = nearestInteractable();
  if (!t) { msg("Nothing to use here."); return; }
  if (t.type === "ore") mineNode(t.index);
  else if (t.type === "anvil") openPanel("craftPanel");
  else if (t.type === "chest") openChest();
}
function mineNode(i) {
  if (!canFit(state.inv, "ore", ORE_PER_MINE)) { msg("Inventory full: no room for ore."); return; }
  addItem(state.inv, "ore", ORE_PER_MINE);
  state.nodes[i].respawn = ORE_RESPAWN_SECONDS;
  msg(`+${ORE_PER_MINE} ore. This vein returns in ${ORE_RESPAWN_SECONDS} s.`);
  refreshHud(); saveGame(false);
}
function openChest() {
  if (!state.chestRoll) state.chestRoll = rollLoot(LOOT_TABLE, M1_ROLL_RARITIES, lootRng).id;
  if (!canFit(state.inv, state.chestRoll, 1)) { msg("Inventory full: the chest stays closed. Make room and come back."); return; }
  addItem(state.inv, state.chestRoll, 1);
  state.chestOpened = true;
  const def = itemDef(state.chestRoll);
  msg(`Chest: ${def.name} (${def.rarity}).`);
  refreshHud(); saveGame(false);
}
function craft(all) {
  const possible = Math.floor(countItem(state.inv, "ore") / INGOT_RECIPE_ORE);
  const wanted = all ? possible : Math.min(1, possible);
  if (wanted === 0) { msg(`You need ${INGOT_RECIPE_ORE} ore for an ingot.`); return; }
  let made = 0;
  for (let i = 0; i < wanted; i++) {
    removeItem(state.inv, "ore", INGOT_RECIPE_ORE);
    if (addItem(state.inv, "ingot", 1) > 0) { addItem(state.inv, "ore", INGOT_RECIPE_ORE); break; } // no room: give the ore back
    made++;
  }
  msg(made > 0 ? `Crafted ${made} ingot${made > 1 ? "s" : ""}.` : "Inventory full: no room for an ingot.");
  refreshHud(); saveGame(false);
}
function respawnPlayer() {
  state.player.x = START_POS.x; state.player.z = START_POS.z; state.player.facing = Math.PI;
  resetCamera(); msg("Respawned at the start.");
}
function resetCamera() { state.cam.yaw = CAM_DEFAULT_YAW; state.cam.pitch = CAM_DEFAULT_PITCH; input.dYaw = 0; input.dPitch = 0; }

// ===== SAVE / LOAD (localStorage + JSON export/import fallback) =====
function serialize() {
  return { version: SAVE_VERSION, worldSeed: WORLD_SEED, player: { x: state.player.x, z: state.player.z },
    inv: state.inv, nodes: state.nodes.map(n => n.respawn), chestOpened: state.chestOpened, chestRoll: state.chestRoll };
}
function validateSlot(s) {
  if (s === null) return null;
  if (typeof s !== "object" || !ITEM_DB[s.id]) return "unknown item in inventory";
  if (!Number.isInteger(s.qty) || s.qty < 1 || s.qty > maxStackOf(s.id)) return `bad amount for ${s.id}`;
  if (itemDef(s.id).keepLootOnFail && (!Number.isInteger(s.charges) || s.charges < 0)) return `bad charges for ${s.id}`;
  return null;
}
function validateSave(d) {
  if (!d || typeof d !== "object") return "not a save object";
  if (d.version !== SAVE_VERSION) return "wrong save version";
  if (d.worldSeed !== WORLD_SEED) return "save is from a different cave seed";
  if (!d.player || !Number.isFinite(d.player.x) || !Number.isFinite(d.player.z)) return "bad player position";
  if (!Array.isArray(d.inv) || d.inv.length !== INVENTORY_SLOTS) return `inventory must have ${INVENTORY_SLOTS} slots`;
  for (const s of d.inv) { const err = validateSlot(s); if (err) return err; }
  if (!Array.isArray(d.nodes) || d.nodes.length !== ORE_NODE_COUNT ||
      d.nodes.some(t => !Number.isFinite(t) || t < 0 || t > ORE_RESPAWN_SECONDS)) return "bad ore node timers";
  if (typeof d.chestOpened !== "boolean") return "bad chest state";
  if (d.chestRoll !== null && !ITEM_DB[d.chestRoll]) return "bad chest roll";
  return null;
}
function applySave(d) {
  state.inv = d.inv.map(s => s && { ...s });
  d.nodes.forEach((t, i) => { state.nodes[i].respawn = t; });
  state.chestOpened = d.chestOpened; state.chestRoll = d.chestRoll;
  state.player.x = d.player.x; state.player.z = d.player.z; resolveCollisions(state.player);
  resetCamera(); refreshHud();
}
function saveGame(showMsg) {
  try { GameStore.setItem(SAVE_KEY, JSON.stringify(serialize())); state.storageOk = true; if (showMsg) msg("Saved."); }
  catch (e) { state.storageOk = false; if (showMsg) msg("Browser storage is blocked: use Export to keep your progress."); }
}
function loadGame() {
  let raw = null;
  try { raw = GameStore.getItem(SAVE_KEY); } catch (e) { state.storageOk = false; return false; }
  if (!raw) return false;
  try {
    const d = JSON.parse(raw), err = validateSave(d);
    if (err) { msg("Saved game ignored: " + err + "."); return false; }
    applySave(d); return true;
  } catch (e) { msg("Saved game could not be read."); return false; }
}
function exportSave() { $("saveText").value = JSON.stringify(serialize()); $("saveText").select(); msg("Save exported below: copy it somewhere safe."); }
function importSave() {
  let d;
  try { d = JSON.parse($("saveText").value); } catch (e) { msg("Import failed: that is not valid JSON."); return; }
  const err = validateSave(d);
  if (err) { msg("Import failed: " + err + "."); return; }
  applySave(d); saveGame(false); msg("Save imported.");
}
function newGame() {
  if (!window.confirm("Start a new game? Current progress will be replaced.")) return;
  state.inv = new Array(INVENTORY_SLOTS).fill(null);
  state.nodes.forEach(n => { n.respawn = 0; });
  state.chestOpened = false; state.chestRoll = null; lootRng = mulberry32(LOOT_SEED);
  respawnPlayer(); refreshHud(); saveGame(false); closePanels(); msg("New game started.");
}

// ===== UPDATE (fixed timestep) =====
function resolveCollisions(p) {
  const lim = CAVE_HALF_SIZE - WALL_THICKNESS / 2 - PLAYER_RADIUS;
  p.x = clamp(p.x, -lim, lim); p.z = clamp(p.z, -lim, lim);
  for (const c of colliders) {
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), min = c.r + PLAYER_RADIUS;
    if (d >= min) continue;
    if (d < 1e-6) { p.x = c.x + min; continue; }
    p.x = c.x + (dx / d) * min; p.z = c.z + (dz / d) * min;
  }
}
function readMoveAxes() {
  const k = input.keys; let f = 0, s = 0;
  if (k["w"] || k["arrowup"]) f += 1;
  if (k["s"] || k["arrowdown"]) f -= 1;
  if (k["d"] || k["arrowright"]) s += 1;
  if (k["a"] || k["arrowleft"]) s -= 1;
  return { f, s };
}
function updateCamera() {
  // Drag only adds to yaw/pitch; nothing pulls the camera back (no snap-back). Reset happens on load, R and New game.
  state.cam.yaw -= input.dYaw;
  state.cam.pitch = clamp(state.cam.pitch + input.dPitch, CAM_PITCH_MIN, CAM_PITCH_MAX);
  input.dYaw = 0; input.dPitch = 0;
}
function updatePlayer(dt) {
  if (state.panel) return; // Atlas decision: movement is ignored while a panel is open; the world keeps running
  const { f, s } = readMoveAxes();
  if (f === 0 && s === 0) return;
  const len = Math.hypot(f, s), yaw = state.cam.yaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const mx = (fx * f + rx * s) / len, mz = (fz * f + rz * s) / len;
  const p = state.player;
  p.x += mx * MOVE_SPEED * dt; p.z += mz * MOVE_SPEED * dt; p.facing = Math.atan2(mx, mz);
  resolveCollisions(p);
}
function updateNodes(dt) {
  for (const n of state.nodes) if (n.respawn > 0) n.respawn = Math.max(0, n.respawn - dt);
}
function updateTimers(dt) {
  if (state.msgTimer > 0) { state.msgTimer -= dt; if (state.msgTimer <= 0) $("msg").style.display = "none"; }
  state.saveTimer -= dt;
  if (state.saveTimer <= 0) { state.saveTimer = AUTOSAVE_SECONDS; saveGame(false); }
}
function update(dt) {
  if (input.reset) { input.reset = false; respawnPlayer(); }
  updateCamera();
  updatePlayer(dt);
  updateNodes(dt);
  if (input.interact) { input.interact = false; interact(); }
  updateTimers(dt);
}

// ===== RENDER =====
function render() {
  const p = state.player, c = state.cam;
  playerMesh.position.set(p.x, 0, p.z); playerMesh.rotation.y = p.facing;
  const horiz = Math.cos(c.pitch) * CAM_DISTANCE;
  camera.position.set(p.x + Math.sin(c.yaw) * horiz, CAM_LOOK_HEIGHT + Math.sin(c.pitch) * CAM_DISTANCE, p.z + Math.cos(c.yaw) * horiz);
  camera.lookAt(p.x, CAM_LOOK_HEIGHT, p.z);
  torch.position.set(p.x, TORCH_HEIGHT, p.z);
  state.nodes.forEach((n, i) => { const ready = n.respawn === 0; oreMeshes[i].rock.visible = ready; oreMeshes[i].rubble.visible = !ready; });
  chestLid.rotation.x = state.chestOpened ? -1.9 : 0;
  const t = state.panel ? null : nearestInteractable();
  $("prompt").style.display = t ? "block" : "none";
  if (t) $("prompt").textContent = t.label;
  renderer.render(scene, camera);
}

// ===== BUTTONS =====
$("btnSavePanel").addEventListener("click", () => openPanel("savePanel"));
$("btnCraft1").addEventListener("click", () => craft(false));
$("btnCraftAll").addEventListener("click", () => craft(true));
$("btnSaveNow").addEventListener("click", () => { saveGame(true); updateStorageInfo(); });
$("btnExport").addEventListener("click", exportSave);
$("btnImport").addEventListener("click", importSave);
$("btnNewGame").addEventListener("click", newGame);
for (const b of document.querySelectorAll(".btnClose")) b.addEventListener("click", closePanels);
window.addEventListener("beforeunload", () => saveGame(false));

// ===== MAIN LOOP =====
let lastTime = performance.now(), accumulator = 0;
function frame(now) {
  accumulator += Math.min((now - lastTime) / 1000, MAX_FRAME_SECONDS);
  lastTime = now;
  while (accumulator >= TICK_SECONDS) { update(TICK_SECONDS); accumulator -= TICK_SECONDS; }
  render();
  requestAnimationFrame(frame);
}
if (!loadGame()) { resetCamera(); msg("Welcome. Mine ore (E), craft at the anvil, and open the chest."); }
refreshHud();
requestAnimationFrame(frame);
