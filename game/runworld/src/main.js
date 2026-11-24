// Boot: load Three.js r128 (bundled, because RUN.world blocks outside scripts), set up saving, then start the game.
import * as THREE from 'three';
window.THREE = THREE;

// Saving. Inside RUN.world, browser storage doesn't exist, so saves go to the player's RUN.world storage
// (appStorage: per player, per game, synced). Elsewhere (local testing, other hosting) they go to the browser.
// The game reads saves synchronously, so the save is loaded into memory before the game starts.
async function makeStore() {
  const memory = new Map();
  try {
    if (import.meta.env.MODE === 'web') throw new Error('web build: use browser storage');   // npm run build:web (itch.io, GitHub Pages...)
    const { default: RundotGameAPI } = await import('@series-inc/rundot-game-sdk/api');
    const cloud = RundotGameAPI && RundotGameAPI.appStorage;
    if (!cloud) throw new Error('no appStorage');
    const all = await Promise.race([cloud.getAllData(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 4000))]);
    for (const [k, v] of Object.entries(all || {})) memory.set(k, v);   // every saved key, so the game can read them synchronously
    return {
      where: 'RUN.world',
      getItem: k => (memory.has(k) ? memory.get(k) : null),
      setItem: (k, v) => { memory.set(k, String(v)); cloud.setItem(k, String(v)).catch(() => {}); },
    };
  } catch {
    let ls = null; try { ls = window.localStorage; ls.getItem('x'); } catch { ls = null; }
    return {
      where: ls ? 'browser' : 'memory',
      getItem: k => (ls ? ls.getItem(k) : (memory.has(k) ? memory.get(k) : null)),
      setItem: (k, v) => { if (ls) ls.setItem(k, String(v)); else memory.set(k, String(v)); },
    };
  }
}

window.GameStore = await makeStore();
await import('./game.js');
