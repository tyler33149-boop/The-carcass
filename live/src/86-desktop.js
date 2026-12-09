// The station as a desktop app (the artifact `desktop` capability).
// In a browser or the Claude app: an "Install as desktop app" button, so the crew can run in its own window.
// In the installed app: its own icon, a menu bar (tray) item so closing the window keeps the crew working on macOS,
// a Dock badge with the approvals waiting, and a notification when a new one arrives. No file or command access.
const CX = window.CX = window.CX || {};
const DK = { api: null, pend: -1, timer: 0, tray: false };
const DISMISS = "cx-desktop-dismissed";

// pendingCount(approvals) -> how many approvals wait for the owner
function pendingCount(list) { return (list || []).filter(a => a && a.status === "pending").length; }
// trayLabel(n) -> the line the menu bar item shows for n waiting approvals
function trayLabel(n) { return n ? `${n} approval${n === 1 ? "" : "s"} waiting` : "No approvals waiting"; }

function iconUrl(template) {
  const c = document.createElement("canvas"); c.width = c.height = template ? 64 : 256;
  const g = c.getContext("2d"), s = c.width;
  if (!template) {   // the app icon: a dark tile, a gold ring and a tower
    g.fillStyle = "#14181f"; g.beginPath(); g.roundRect ? g.roundRect(0, 0, s, s, 56) : g.rect(0, 0, s, s); g.fill();
    g.strokeStyle = "#e0a63a"; g.lineWidth = 14; g.beginPath(); g.arc(s / 2, s / 2, 92, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "#f3ead7"; g.fillRect(108, 70, 40, 120); g.fillRect(88, 176, 80, 14); g.fillStyle = "#e0a63a"; g.fillRect(120, 54, 16, 18);
  } else {           // the menu bar icon: black on transparent, macOS paints it
    g.fillStyle = "#000"; g.lineWidth = 6; g.strokeStyle = "#000"; g.beginPath(); g.arc(32, 32, 26, 0, Math.PI * 2); g.stroke();
    g.fillRect(26, 14, 12, 34); g.fillRect(20, 44, 24, 5);
  }
  return c.toDataURL("image/png");
}

function goApprovals() { document.querySelector('nav button[data-tab="approvals"]')?.click(); }

function bar(text, buttons) {
  document.querySelector(".cx-desk")?.remove();
  const box = document.createElement("div"); box.className = "cx-desk"; box.setAttribute("role", "status");
  const p = document.createElement("span"); p.textContent = text; box.append(p);
  for (const [label, fn, ghost] of buttons) { const b = document.createElement("button"); b.textContent = label; if (ghost) b.className = "ghost"; b.onclick = fn; box.append(b); }
  document.body.append(box); return box;
}

async function offerInstall(api) {
  try { if ((await api.install.state()) !== "available" || localStorage.getItem(DISMISS)) return; } catch { return; }
  const box = bar("Run the station as a desktop app, so the crew keeps working in its own window.", [
    ["Install as desktop app", async () => {
      const r = await api.install.request().catch(() => "failed");
      if (r === "installed") box.remove();
      else if (r !== "cancelled") box.querySelector("span").textContent = "Installing didn't work here. In the Claude desktop app, open this station's menu and pick Install as app.";
    }],
    ["Not now", () => { try { localStorage.setItem(DISMISS, "1"); } catch {} box.remove(); }, true],
  ]);
}

async function setTray(api, n) {
  DK.tray = await api.tray.set({
    icon: iconUrl(true), toolTip: "The crew keeps working while this runs. " + trayLabel(n),
    menu: [
      { label: "Open the station", click: () => api.window.show().catch(() => {}) },
      { label: trayLabel(n), click: () => { api.window.show().catch(() => {}); goApprovals(); } },
    ],
  }).catch(() => false);
}

async function tick() {
  const api = DK.api; if (!api) return;
  let n = 0; try { n = pendingCount(S.approvals); } catch {}
  if (n === DK.pend) return;
  const grew = DK.pend >= 0 && n > DK.pend; DK.pend = n;
  api.app.dock.setBadge(n ? String(n) : "").catch(() => {});
  if (DK.tray) setTray(api, n);
  if (grew) {
    const st = await api.permissions.state("notifications").catch(() => "unavailable");
    if (st === "granted") api.notification.show({ body: `${trayLabel(n)} in Carcass. Open Approvals to decide.` }).catch(() => {});
  }
}

async function inApp(api) {
  api.app.dock.setIcon(iconUrl(false)).catch(() => {});
  const st = await api.permissions.state().catch(() => ({}));
  if (st["menu-bar"] === "granted") await setTray(api, 0);
  if (st["menu-bar"] !== "granted" || st.notifications !== "granted") {
    if (st["menu-bar"] === "unavailable" && st.notifications === "unavailable") return;
    const box = bar("Keep the crew working when you close this window, and get a ping when something needs your OK.", [
      ["Turn on", async () => {
        const r = await api.permissions.request(["menu-bar", "notifications"]).catch(() => ({}));
        if (r["menu-bar"] === "granted") await setTray(api, DK.pend < 0 ? 0 : DK.pend);
        DK.pend = -1; tick(); box.remove();
      }],
      ["Not now", () => box.remove(), true],
    ]);
  }
}

CX.desktop = {
  pendingCount, trayLabel,
  async start(use) {
    const api = await Promise.resolve(use("desktop")).catch(() => null);
    if (!api) return;
    DK.api = api.window ? api : null;
    if (!api.window) return offerInstall(api);
    await inApp(api);
    clearInterval(DK.timer); DK.timer = setInterval(tick, 15000); tick();
  },
};
