// Runs the price window on this computer with the real streams: node haul/prices/serve.cjs [port]
// The relay is the same file that goes online, and the page gets the same security rules from netlify.toml.
"use strict";
const http = require("node:http"), fs = require("node:fs"), path = require("node:path"), { Readable } = require("node:stream");
const SITE = path.join(__dirname, "site"), TYPE = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png" };
const rules = () => Object.fromEntries([...fs.readFileSync(path.join(__dirname, "netlify.toml"), "utf8").split("[headers.values]")[1].matchAll(/^\s+([\w-]+) = "(.*)"$/gm)].map((m) => [m[1], m[2]]));

async function start(port = 0) {
  const { default: relay, config } = await import("./netlify/edge-functions/stream.js"), head = rules();
  const server = http.createServer(async (q, r) => {
    const url = new URL(q.url, "http://localhost");
    if (config.path.includes(url.pathname) && q.method === config.method) {
      const gone = new AbortController(); r.on("close", () => gone.abort());
      const a = await relay(new Request(url, { headers: q.headers, signal: gone.signal }));
      r.writeHead(a.status, Object.fromEntries(a.headers)); return Readable.fromWeb(a.body).on("error", () => r.destroy()).pipe(r);
    }
    const file = path.join(SITE, url.pathname === "/" ? "index.html" : path.normalize(url.pathname));
    if (!file.startsWith(SITE + path.sep) || !TYPE[path.extname(file)] || !fs.existsSync(file)) { r.writeHead(404, head); return r.end("Not here."); }
    r.writeHead(200, Object.assign({ "content-type": TYPE[path.extname(file)] }, head)); fs.createReadStream(file).pipe(r);
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}
module.exports = { start, rules };
if (require.main === module) start(+process.argv[2] || 8888).then((s) => console.log(`Real-time prices at ${s.url}`));
