"use strict";
// TSPS's Player SDK rules, applied to Living Player's code. Upstream's guards (bot-scripts-no-server-hacks, player-sdk-surface,
// bot-scripts-no-admin) scan only TSPS's own tree, so these checks run the same rules over plugins/*/src. The hack list and the API
// are read from the configured TSPS checkout, so they follow the pin.
const { PATHS } = require("./fixtures/sdk.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { checkout: checkoutPath } = require("../../scripts/tsps-baseline.cjs");

const ROOT = path.join(__dirname, "../../../src");
const TSPS = path.join(checkoutPath(), "server");
const sources = () => fs.readdirSync(ROOT, { recursive: true }).filter((f) => f.endsWith(".js") && !/Data\.LivingPlayer|WorldIndex|Methods\.LivingPlayer/.test(f))
    .map((f) => ({ file: f, text: fs.readFileSync(path.join(ROOT, f), "utf8") }));
const hits = (re) => sources().flatMap(({ file, text }) => [...text.matchAll(re)].map((m) => `${file}: ${m[0]}`));

test("no sdk.plan, sdk.admin or sdk.server: a player has none of them", () => {
  assert.deepEqual(hits(/\bsdk\s*\.\s*(plan|admin|server)\b/g), []);
});

test("no own-player server hack (upstream's HACKS list)", () => {
  const guard = fs.readFileSync(path.join(TSPS, "tests", "bot-scripts-no-server-hacks.test.cjs"), "utf8");
  const hacks = [...guard.match(/const HACKS = \[([^\]]+)\]/)[1].matchAll(/"([a-zA-Z]+)"/g)].map((m) => m[1]);
  assert.ok(hacks.length > 10, "read the HACKS list from the checkout");
  assert.deepEqual(hits(new RegExp(`\\.(${hacks.join("|")})\\(`, "g")), []);
});

test("no TSPS server internals required", () => {
  assert.deepEqual(hits(/require\([^)]*(?:\/dist\/|src\/main|server\/plugins|PluginManager|\/game\/)[^)]*\)/g), []);
});

// Comments aside: a comment may name a call to explain why it is not used.
const code = () => sources().map(({ file, text }) => ({ file, text: text.replace(/\/\*[\s\S]*?\*\/|(^|[^:"'`\\/])\/\/[^\n]*/g, "$1") }));
const GROUP = /^(?:client\.(?:read|queries|write|actions)|data\.(?:cache|db|server))$/;
/** Every use of the SDK in a source that is not a documented call at its full path. */
function wrongPaths(text) {
  const wrong = [];
  for (const [, chain] of text.matchAll(/(?<![\w$])sdk((?:\s*\??\.\s*[a-zA-Z_$][\w$]*|\s*\??\.?\s*\[)+)/g)) {
    const parts = chain.split(/\s*\??\.\s*/).filter(Boolean).map((p) => p.trim()), at = parts.slice(0, 2).join(".");
    // The whole group handed over (`sdk.client`, `...sdk.client.actions`), or the static data.
    if (parts.length <= 2 && (parts[0] === "client" || parts[0] === "data") && (parts.length === 1 || GROUP.test(at))) continue;
    if (!GROUP.test(at) || !PATHS.has(parts.slice(0, 3).join("."))) wrong.push("sdk." + parts.slice(0, 3).join("."));
  }
  // The groups under their own names: `actions.walkTo`, and `const { read, write } = sdk.client`.
  const own = /\{([^}]*)\} = (?:\w+\.)?sdk\.client\b/.exec(text)?.[1].split(",").map((n) => n.trim()) ?? [];
  for (const group of new Set(["actions", ...own])) for (const [, name] of text.matchAll(new RegExp("(?<![\\w$.])" + group + "\\s*\\??\\.\\s*([a-zA-Z]+)\\s*(?:\\?\\.)?\\(", "g")))
    if (!PATHS.has("client." + group + "." + name)) wrong.push(group + "." + name);
  return wrong;
}

test("every SDK call is one of API.md's, at its full path", () => {
  assert.ok(PATHS.size > 300, "read the paths from the checkout");
  assert.deepEqual([...new Set(code().flatMap(({ file, text }) => wrongPaths(text).map((w) => file + ": " + w)))], []);
});

test("the path check sees a call in the wrong group, one without its group and one the SDK does not have", () => {
  assert.deepEqual(wrongPaths("sdk.client.read.getInventory(); ctx.sdk.data.db.item(1); const a = { ...sdk.client.actions }; actions.walkTo(1, 2);"), []);
  for (const bad of ["sdk.client.queries.getInventory()", "sdk.getInventory()", "sdk.read.getInventory()", "sdk.client.read.getInventry?.()", "sdk?.[name]", "sdk.data.item(1)", "ctx.sdk.client.queries.getInventory()", "actions.getInventory()", "const { read } = sdk.client; read.walkTo()"])
    assert.equal(wrongPaths(bad).length, 1, bad);
});

test("a way that may not exist is asked for with planRoute, which waits its turn: planTravel searches it all at once and holds up the game", () => {
  assert.deepEqual(code().filter(({ text }) => /\.planTravel\b/.test(text)).map(({ file }) => file), []);
});

test("no two parts require each other: one of them would get undefined for what the other gives", () => {
    const src = path.join(__dirname, "../../../src");
    const asks = new Map(fs.readdirSync(src).filter(f => f.endsWith(".js")).map(f => [f.split(".")[0],
        [...fs.readFileSync(path.join(src, f), "utf8").matchAll(/^const .*= require\("\.\/(\w+)\.LivingPlayer(?:\.js)?"\)/gm)].map(m => m[1])]));
    const loops = [], done = new Set();
    const walk = (name, way) => {
        if (way.includes(name)) return void loops.push([...way.slice(way.indexOf(name)), name].join(" > "));
        if (done.has(name)) return;
        for (const next of asks.get(name) ?? []) walk(next, [...way, name]);
        done.add(name);
    };
    for (const name of asks.keys()) walk(name, []);
    assert.deepEqual(loops, []);
    assert.ok(asks.get("Play").includes("Live"), "the requires are read");
});
