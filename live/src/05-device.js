// 05-device.js: how much 3D city this device should carry (v34). Loads first so every module can ask.
//   CX.cityMode(): "full" (computers), "lite" (phones and tablets: smaller textures and signs, simple distant people,
//   no people shadows, a capped resolution) or "off" (the 2D view instead of the 3D city, for phones that still struggle).
//   The owner can switch it in Search ("City detail"); the choice is saved on this device.
const CX = window.CX = window.CX || {};
const KEY = "carcass.city3d", MODES = ["full", "lite", "off"];
CX.cityMode = function cityMode() {
  try { const m = localStorage.getItem(KEY); if (MODES.includes(m)) return m; } catch {}
  const small = Math.min(screen.width || 9999, screen.height || 9999) < 900, touch = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || "");
  return small || touch ? "lite" : "full";
};
CX.setCityMode = function setCityMode(m) { if (!MODES.includes(m)) return; try { localStorage.setItem(KEY, m); } catch {} };
if (!Object.getOwnPropertyDescriptor(CX, "lite")) Object.defineProperty(CX, "lite", { get: () => CX.cityMode() === "lite", configurable: true });
const NAMES = { full: "Full (computers)", lite: "Lite (phones)", off: "Off (2D view)" };
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: `City detail: ${NAMES[CX.cityMode()]}`, sub: "tap to switch: Full, Lite, Off. Lite or Off if the app crashes or runs hot", run: () => {
    const next = MODES[(MODES.indexOf(CX.cityMode()) + 1) % MODES.length]; CX.setCityMode(next);
    try { toast(`City detail: ${NAMES[next]}. Reloading…`); } catch {}
    setTimeout(() => { try { location.reload(); } catch {} }, 700);
  } }),
]);
