// 10-core.js: small helpers every other part uses. Nothing here talks to Claude, a broker or the page.
const CX = window.CX = window.CX || {};
const K = CX.core = {};
K.H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
K.str = (v, n = 400) => String(v == null || typeof v === "object" ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
K.text = (v, n = 4000) => String(v == null || typeof v === "object" ? "" : v).trim().slice(0, n);   // keeps line breaks
K.list = (v, n, len) => (Array.isArray(v) ? v : []).map(x => K.str(x, len)).filter(Boolean).slice(0, n);
K.obj = v => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
K.json = reply => { const s = String(reply || ""), a = s.indexOf("{"), z = s.lastIndexOf("}"); if (a < 0 || z <= a) return null; try { return K.obj(JSON.parse(s.slice(a, z + 1))); } catch { return null; } };
K.num = v => { const n = typeof v === "string" ? Number(v.replace(/[$,\s]/g, "") || NaN) : typeof v === "number" ? v : NaN; return Number.isFinite(n) ? n : null; };
K.clip = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
K.usd = v => { const n = K.num(v); return n == null ? "–" : (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
K.price = v => { const n = K.num(v); if (n == null) return "–"; const a = Math.abs(n), d = a >= 1000 ? 2 : a >= 10 ? 3 : a >= 0.1 ? 5 : 8; return n.toLocaleString("en-US", { minimumFractionDigits: Math.min(2, d), maximumFractionDigits: d }); };
K.ago = (t, now = Date.now()) => { const m = Math.max(0, Math.round((now - t) / 6e4)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
K.dayStart = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
K.sleep = ms => new Promise(r => setTimeout(r, ms));
K.id = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => (b % 36).toString(36)).join("");
K.join = xs => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
