"use strict";

// One-off input capture: read the cache's quest table (DB table 0) rows through the agent MCP of an
// isolated TSPS runtime and keep the public columns. Reproducible: the output is checked in as
// data/quest-cache.json and the index generator reads it, so building needs no running server.
// Usage: node scripts/dump-quest-cache.cjs <mcp-port>
const fs = require("node:fs");
const path = require("node:path");
const port = Number(process.argv[2]);
if (!port) throw new Error("Usage: node scripts/dump-quest-cache.cjs <mcp-port>");
const LISTS = ["requirement_stats", "requirement_quests", "stat_xp_awarded", "recommended_stats"];
const KEEP = ["id", "displayname", "members", "difficulty", "length", "series", "seriesno", "parent_quest", "requirement_stats", "requirement_quests", "requirement_questpoints", "requirement_combat", "recommended_combat", "stat_xp_awarded", "prerequisite_direct", "prerequisite_indirect"];

async function call(name, args) {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const text = await res.text();
    const body = JSON.parse(text.startsWith("event:") || text.startsWith("data:") ? text.split("\n").find(l => l.startsWith("data:")).slice(5) : text);
    return JSON.parse(body.result.content[0].text);
}

(async () => {
    const rows = [];
    let misses = 0;
    for (let id = 0; id < 6000 && misses < 1500; id++) {
        const r = await call("cache_inspect", { kind: "dbro", id });
        if (!r.exists || r.values?.tableId !== 0) { misses++; continue; }
        misses = 0;
        const row = { row: id };
        for (const [label, value] of Object.entries(r.values.columns)) {
            const name = label.replace(/^\d+ \(|\)$/g, "");
            if (KEEP.includes(name)) row[name] = LISTS.includes(name) ? value : value[0];
        }
        rows.push(row);
    }
    rows.sort((a, b) => a.id - b.id);
    const out = path.join(__dirname, "../data/quest-cache.json");
    fs.writeFileSync(out, JSON.stringify({ source: "cache 243 DB table 0 (quest)", rows }) + "\n");
    console.log(rows.length, "quest rows ->", out);
})();
