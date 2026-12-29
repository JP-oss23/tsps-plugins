"use strict";

// Every thing that this plugin names is in a plugin.json of the three Summoning plugins, or has a fixed number in Game.js.

const assert = require("node:assert/strict");
const { existsSync, readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const HERE = path.join(__dirname, ".."), PLUGINS = path.join(HERE, "..");
const PACKAGES = { summoning: "summoning-native", mounts: "summoning-mounts", companies: "summoning-companies" };
const manifestOf = (id) => JSON.parse(readFileSync(path.join(PLUGINS, id, "plugin.json"), "utf8"));
const manifest = manifestOf(path.basename(HERE)), source = path.join(HERE, "src");

test("every thing that the plugin names exists", () => {
  const known = new Set(), fixed = readFileSync(path.join(source, "Game.js"), "utf8").match(/const FIXED = \{[^}]*\}/)?.[0] ?? "";
  for (const [short, id] of Object.entries(PACKAGES)) for (const [kind, things] of Object.entries(manifestOf(id).cache))
    for (const name of Object.keys(things)) known.add(["items", "npcs", "objects"].includes(kind) ? `${short}:${name}` : `${short}:${kind}/${name}`);
  const missing = new Set();
  // In data every such text is a name, except the kind of a special move. In code there are also events.
  for (const file of readdirSync(source, { recursive: true }).filter((name) => name.endsWith(".json")))
    for (const [, name] of readFileSync(path.join(source, file), "utf8").matchAll(/(?<!"kind": ?)"((?:summoning|mounts|companies):[a-z0-9/-]+)"/g))
      if (!known.has(name) && !fixed.includes(`"${name}"`)) missing.add(name);
  assert.deepEqual([...missing], []);
});

test("every file of the cache folder that plugin.json names is there", () => {
  for (const things of Object.values(manifest.cache)) for (const [name, file] of Object.entries(things)) assert.ok(existsSync(path.join(HERE, "cache", file)), name);
});

test("a rider can't do in the air what needs the ground", () => {
  const { needsGround } = require("../src/mounts/Ground.Mounts.js");
  const mount = { getId: () => 1 }, cow = { getId: () => 2 }, man = { getId: () => 3 };
  const items = { 526: { name: "Bones", inventoryActions: ["Bury", null, null, null, "Drop"] }, 379: { name: "Lobster", inventoryActions: ["Eat", null, null, null, "Drop"] },
    590: { name: "Tinderbox" }, 1511: { name: "Logs" }, 946: { name: "Knife" } };
  const core = { CacheDefinitions: { getItem: (id) => items[id], getNpc: (id) => ({ actions: id === 2 ? [null, "Attack"] : ["Talk-to", "Attack"] }) },
    World: { getNpcs: () => ({ get: (index) => [mount, cow, man][index] }) } };
  const refused = (packet) => needsGround(core, { npc: mount }, packet);
  for (const packet of [{ type: "object_option" }, { type: "ground_item_action", option: "Take" }, { type: "inventory_action", itemId: 526, option: "Bury" },
    { type: "inventory_action", itemId: 379, optionIndex: 5 }, { type: "widget_action", groupId: 149, itemId: 526, buttonNum: 2 }, { type: "npc_option", index: 2, clickType: 1 },
    { type: "inventory_use_on", itemId: 590, target: { kind: "inventory", itemId: 1511 } }, { type: "inventory_use_on", itemId: 946, target: { kind: "loc" } }]) assert.equal(refused(packet), true, JSON.stringify(packet));
  for (const packet of [{ type: "move" }, { type: "inventory_action", itemId: 379, option: "Eat" }, { type: "widget_action", groupId: 149, itemId: 379, buttonNum: 2 },
    { type: "npc_option", index: 0, clickType: 1 }, { type: "npc_option", index: 1, clickType: 2 }, { type: "examine_object" },
    { type: "inventory_use_on", itemId: 946, target: { kind: "inventory", itemId: 1511 } }]) assert.equal(refused(packet), false, JSON.stringify(packet));
});
