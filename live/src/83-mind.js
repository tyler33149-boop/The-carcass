/* 83-mind (v58): reasoning upgrades and a game dev shelf in the Library.
   From how reasoning models are trained (chain/tree of thought, process rewards, search, test-time compute,
   self-awareness, self-improvement), the parts that work without retraining a model:
   - think(): a short HOW TO THINK block in every run: weigh 2-3 approaches first, check each step's result,
     verify claims before reporting, know your limits, and save one lesson when something failed.
   - escalate(): more test-time compute when an agent is struggling: after 2+ walls in the last hour, its next run
     gets one brain level up (quick -> default -> complex). Never in lean/survival mode, never over the owner's pick.
   - SHELF: Library skills for the game libraries in the owner's videos (Jolt Physics, Terrain3D, Effekseer,
     godot_voxel, Recast/Detour) and for the reasoning methods, found through skills list/read/howto.
   Settings (this browser): carcass.mind = { think, escalate }. Exports CX.mind. Page globals only when called. */
(function () {
  "use strict";
  const CX = window.CX = window.CX || {};
  const M = CX.mind = CX.mind || {};
  const KEY = "carcass.mind";
  const get = () => { try { return { think: true, escalate: true, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { think: true, escalate: true }; } };
  M.settings = get;
  M.set = patch => { try { localStorage.setItem(KEY, JSON.stringify({ ...get(), ...patch })); } catch {} return get(); };
  const say = m => { try { toast(m); } catch { console.log(m); } };
  const nowMs = () => { try { return typeof now === "function" ? now() : Date.now(); } catch { return Date.now(); } };
  const FREE = new Set(["wander", "curiosity", "expedition"]);

  M.THINK = `HOW TO THINK (how the best reasoning models work):
- Hard or new job: first write 2-3 ways to do it, pick one with a one-line reason, then act. Easy job: just do it.
- Check each step's result before the next one. A tool error or an empty result means stop and rethink, not repeat.
- Before report_to_owner, check every claim against a file, a tool result or a source. Mark the rest "not verified".
- Know your limits: what's in your bag this run, what you can't do (real-world actions are the owner's), and say so.
- If something failed, save_memory one line: what failed and what you'll do differently. That's how you get better.`;
  M.think = function think(agent, t) {
    if (!get().think) return "";
    if (t && FREE.has(t.source)) return "";   // breaks stay small
    return "\n" + M.THINK + "\n";
  };

  const UP = { quick: "default", default: "complex" };
  M.struggling = function struggling(agent, win = 3600e3) {
    try { return (S.deadends || []).filter(d => d.agentId === agent.id && nowMs() - (d.createdAt || 0) < win).length; } catch { return 0; }
  };
  M.escalate = function escalate(agent, t, brain) {
    try {
      if (!get().escalate || !UP[brain]) return brain;
      if (typeof leanOn === "function" && leanOn()) return brain;   // survival or lean: the owner is saving credits
      if (t && (t.infra || FREE.has(t.source))) return brain;
      return M.struggling(agent) >= 2 ? UP[brain] : brain;
    } catch { return brain; }
  };

  /* ---------- the Library's new shelf ---------- */
  const g = (n, d, t) => ({ n, c: "Game dev", d, t, r: ["coding", "game-dev"] });
  const r = (n, d, t) => ({ n, c: "Reasoning", d, t, r: [] });
  M.SHELF = {
    "godot-jolt-physics": g("Jolt Physics in Godot", "Fast, stable 3D rigid-body physics (the engine behind a big open-world console game), for Godot 4.",
      `Repo: jrouwe/JoltPhysics on GitHub (MIT licence).
1. Godot 4.4 or newer has Jolt built in: Project Settings > Physics > 3D > Physics Engine > "Jolt Physics", then restart the editor.
2. Older Godot 4 versions: the Godot Jolt extension from the Asset Library instead.
3. Your scenes don't change: RigidBody3D, CharacterBody3D and Area3D work the same. Test stacking, joints and fast objects after switching.
4. Use it when you have many bodies, stacks or vehicles. Small 2D games don't need it.
Check the Godot docs for your exact version before telling the owner it's set up; the crew can't run Godot here, so the owner tests it.`),
    "godot-terrain3d": g("Terrain3D for Godot", "A terrain editor for Godot 4: sculpt, paint up to 32 textures, LODs for big landscapes.",
      `Repo: TokisanGames/Terrain3D on GitHub (MIT licence).
1. Download the release that matches the owner's Godot version (Asset Library or GitHub releases).
2. Copy addons/terrain_3d into the project, enable it in Project Settings > Plugins, restart the editor.
3. Add a Terrain3D node, create a storage/data folder, then use the toolbar to sculpt (raise, lower, smooth) and paint textures.
4. Textures: albedo + height and normal + roughness pairs, set up in the Terrain3D asset list.
5. Use it for open landscapes; use godot_voxel instead if players must dig tunnels or caves.
Read the project's own docs for the exact steps of the release you pick.`),
    "effekseer-particles": g("Effekseer particle effects", "Author magic spells, hits and explosions in the Effekseer editor and play them in Godot.",
      `Repo: effekseer/Effekseer on GitHub (MIT licence), plus the Effekseer for Godot plugin.
1. Make the effect in the Effekseer editor (a separate desktop app the owner installs) and save it (.efkefc).
2. Add the Effekseer for Godot plugin (addons/effekseer) that matches the Godot version, enable it in Plugins.
3. Put an EffekseerEmitter3D (or 2D) node in the scene, point it at the effect, and call play() from code.
4. Keep the textures and the effect file together in the project so the paths survive export.
For small effects, Godot's own GPUParticles3D may be enough and needs no plugin.`),
    "godot-voxel": g("godot_voxel (diggable worlds)", "Voxel terrain for Godot: worlds players can dig, with tunnels and caves.",
      `Repo: Zylann/godot_voxel on GitHub (MIT licence).
1. It's a C++ module: use the prebuilt Godot editor builds the project publishes (or its GDExtension build if one fits your version); a plain Godot download doesn't include it.
2. Add a VoxelTerrain (or VoxelLodTerrain for huge worlds), give it a generator (for example VoxelGeneratorNoise) and a mesher.
3. Digging: get a VoxelTool from the terrain and remove a sphere where the player clicks (do_sphere in remove mode).
4. Save edits with a VoxelStream if the world must persist.
Heavier than Terrain3D: use it only when the world itself must change.`),
    "recast-navigation": g("Recast & Detour (pathfinding and crowds)", "Navigation meshes so enemies and NPCs find their way, and crowd steering for many of them.",
      `Repo: recastnavigation/recastnavigation on GitHub (zlib licence).
1. In Godot you don't install it: Godot's navigation is built on Recast. Add a NavigationRegion3D, bake the navigation mesh from your level.
2. Give each enemy/NPC a NavigationAgent3D, set target_position, and move toward get_next_path_position() each physics frame.
3. Crowds: turn on avoidance_enabled on the agents and set radius and max speed so they steer around each other.
4. Re-bake when the level changes (or bake at runtime for generated levels).
Use the C++ library directly (Detour, DetourCrowd) only for a custom engine.`),
    "tree-of-thought": r("Tree of thought", "Plan by branching: write a few approaches, judge them, follow the best.",
      `1. Write 2-3 different ways to do the job, one line each.
2. For each: what could go wrong, what it costs (runs, credits, the owner's time), how you'd know it worked.
3. Pick one and write why in one line. Keep the runner-up in case the first fails.
4. After each big step, check: is this still the best branch? If a step fails twice, switch to the runner-up.
Use it for new or high-stakes jobs only; for routine work it wastes runs.`),
    "self-verification": r("Check your own work (process check)", "Grade every step, not just the final answer, before anything reaches the owner.",
      `1. After each step, read back what the tool returned. Empty, an error or a surprise means stop and rethink.
2. Before reporting, list each claim and its evidence: a file name, a tool result or a source with its date.
3. Anything without evidence is "not verified", said plainly. Never round a guess up to a fact.
4. For files: re-open what you saved (read_file or lint_file) and check it matches what you meant.
5. When a teammate checks your work, take their fails seriously and fix them before saying done.`),
    "best-of-n": r("Best of several (search)", "For copy, names, titles and ideas: make several, judge them, keep the best.",
      `1. Write 3-5 candidates quickly, each different in angle, not just wording.
2. Score each on 2-3 things that matter for this job (clear, true, fits the buyer, fits the rules).
3. Keep the top one; say in one line why it won. Keep the runner-up for an A/B test if the owner wants one.
4. Don't do this for facts: a fact is checked, not voted on.`),
    "self-improvement": r("Learn from your runs (self-improvement)", "Turn what failed into a better method for next time, for you and the crew.",
      `1. When something fails or takes too many steps, write one line in save_memory: what happened, why, and what you'll do next time.
2. If the lesson helps everyone, save it with save_knowledge (topic starting "How to") so the Library teaches it.
3. Before a job like a past one, read_memory and ask_knowledge first: start from what you learned.
4. If a tool or ability would have fixed it, borrow it at the Library or ask with request_ability.`),
  };
  M.install = function install() {
    try { if (typeof LIB_SKILLS === "undefined") return false; } catch { return false; }
    for (const [k, v] of Object.entries(M.SHELF)) if (!LIB_SKILLS[k]) LIB_SKILLS[k] = v;
    return true;
  };

  M.init = function init() {
    if (M._inited) return; M._inited = true;
    let n = 0; const t = setInterval(() => { if (M.install() || ++n > 60) clearInterval(t); }, 1000);
    M.install();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => M.init()); else setTimeout(() => M.init(), 0);
  (CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
    () => ({ kind: "Action", label: `Reasoning upgrades: ${get().think ? "on" : "off"}`, sub: "the HOW TO THINK block in every run", run: () => { const s = M.set({ think: !get().think }); say(`Reasoning upgrades are ${s.think ? "on" : "off"}.`); } }),
    () => ({ kind: "Action", label: `Bigger brain when stuck: ${get().escalate ? "on" : "off"}`, sub: "after 2 walls in an hour, the next run thinks one level harder", run: () => { const s = M.set({ escalate: !get().escalate }); say(`Bigger brain when stuck is ${s.escalate ? "on" : "off"}.`); } }),
  ]);
})();
