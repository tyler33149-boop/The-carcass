/*
 * The relay. Vembit streams its prices to anyone, no key needed, but it doesn't let another web page read them directly.
 * So this page asks its own address, and this passes Vembit's stream straight through.
 *
 * It only talks to this page, it sends Vembit nothing about you, and it can't see an account or place an order.
 */
const FROM = "https://vembit.com/api/market/stream";
const plain = (text, status = 200) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export default async (request) => {
  const from = request.headers.get("sec-fetch-site"); // older phones don't send it
  if (from && from !== "same-origin") return plain("This address only works for the page it belongs to.", 403);
  if (new URL(request.url).pathname === "/clock") return plain(String(Date.now()));
  let up = null;
  try { up = await fetch(FROM, { headers: { accept: "text/event-stream" }, signal: request.signal }); } catch (e) { /* said below */ }
  if (!up || !up.ok || !up.body || !/^text\/event-stream/.test(up.headers.get("content-type") || "")) return plain("Vembit's price stream isn't answering.", 502);
  return new Response(up.body, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" } });
};

export const config = { path: ["/stream", "/clock"], method: "GET" };
