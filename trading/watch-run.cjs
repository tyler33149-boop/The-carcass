/*
 * One hourly check. See trading/README.md.
 *   node trading/watch-run.cjs                                      looks, changes nothing
 *   node trading/watch-run.cjs --go --settings FILE --runs FILE     may stop factory bots that broke a limit
 *
 * FILE is a saved listing of the page's "settings" and "runs" documents. Without a readable settings file the
 * bots are still checked, but nothing is written for the page, so old practice results are never lost.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { api } = require("./factory-run.cjs");
const { watch, readDocs, valueOf } = require("./watch.js");

async function main(flags) {
  const docs = readDocs(valueOf(flags, "--settings")), runs = readDocs(valueOf(flags, "--runs"));
  const last = docs && docs.get("watch"), halt = docs && docs.get("halt"), groups = docs && docs.get("groups");
  const { doc, log, events } = await watch(api, { act: flags.includes("--go"), halted: !!(halt && halt.data.on), prev: last && last.data, groups: groups && groups.data.list,
    runs: runs ? [...runs.values()].map((r) => r.data).sort((a, b) => b.at - a.at) : [] });
  console.log(log.join("\n"));
  if (docs) {
    const file = path.join(__dirname, ".factory", "watch.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(doc));
    console.log(`SAVE ${file} -> document settings/watch, ${last ? "ifVersion " + last.version : "new, no ifVersion"}`);
  } else console.log("SAVE nothing: the page's settings couldn't be read, so its stop switch is unknown.");
  if (doc.error) { console.log(`PROBLEM ${doc.error}`); process.exitCode = 1; }
  console.log(events.length || doc.error ? "RESULT tell the owner" : "RESULT quiet");
}

main(process.argv.slice(2)).catch((e) => { console.log(`PROBLEM ${e.message}\nRESULT tell the owner`); process.exitCode = 1; });
