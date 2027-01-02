"use strict";

const assert = require("node:assert/strict");
const { existsSync, readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const HERE = path.resolve(__dirname, "../..");
const manifest = JSON.parse(readFileSync(path.join(HERE, "plugin.json"), "utf8"));
const source = path.join(__dirname, "../src");

test("all Summoning data references resolve within the base plugin", () => {
  const known = new Set(Object.keys(manifest.server.resources).map(alias => `summoning:${alias}`));
  for (const [kind, things] of Object.entries(manifest.cache))
    for (const name of Object.keys(things)) known.add(["items", "npcs", "objects"].includes(kind) ? `summoning:${name}` : `summoning:${kind}/${name}`);
  const missing = new Set();
  // In data every such text is a name, except the kind of a special move. In code there are also events.
  for (const file of readdirSync(source, { recursive: true }).filter((name) => name.endsWith(".json")))
    for (const [, name] of readFileSync(path.join(source, file), "utf8").matchAll(/(?<!"kind": ?)"((?:summoning|mounts|companies):[a-z0-9/-]+)"/g))
      if (!known.has(name)) missing.add(name);
  assert.deepEqual([...missing], []);
});

test("every file of the cache folder that plugin.json names is there", () => {
  for (const things of Object.values(manifest.cache)) for (const [name, file] of Object.entries(things)) assert.ok(existsSync(path.join(HERE, "cache", file)), name);
});
