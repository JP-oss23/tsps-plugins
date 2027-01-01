"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const repo = path.resolve(__dirname, "../..");
const file = path.join(repo, "../src/data/knowledge/Entities.LivingPlayer.js");
const entities = require(file);
const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));
const { search, lookup, coverage } = require(path.join(repo, "../src/data/knowledge/World.LivingPlayer.js"));
const source = fs.readFileSync(path.join(repo, "scripts/living-research.py"), "utf8");
const pinned = Object.fromEntries([...source.matchAll(/"([a-z-]+)": "([0-9a-f]{64})"/g)].map(m => [m[1], m[2]]));
const cache = path.join(repo, "dist/research", source.match(/REV = "([0-9a-f]{40})"/)[1]);
const haveCache = fs.existsSync(path.join(cache, "monsters-complete.json"));

test("entities record the pinned source hashes they were built from", () => {
    for (const name of ["monsters-complete", "prayers-complete", "slayer-tasks"]) assert.equal(entities.sources[name], pinned[name], name);
    assert.match(entities.attribution, /osrsreboxed-db/);
});

test("every distinct monster, prayer and slayer task is indexed once", { skip: !haveCache && "pinned export not downloaded" }, () => {
    const read = name => Object.values(JSON.parse(fs.readFileSync(path.join(cache, name + ".json"), "utf8")));
    assert.equal(entities.monsters.length, new Set(read("monsters-complete").map(r => r.name)).size);
    assert.equal(entities.prayers.length, read("prayers-complete").length);
    const tasks = new Set();
    for (const master of Object.values(JSON.parse(fs.readFileSync(path.join(cache, "slayer-tasks.json"), "utf8")))) for (const t of master.tasks) tasks.add(t.name);
    assert.equal(entities.tasks.length, tasks.size);
});

test("keys are unique across the whole world and never collide with the index", () => {
    const keys = [...entities.monsters, ...entities.prayers, ...entities.tasks].map(e => e.key);
    assert.equal(new Set(keys).size, keys.length);
    for (const key of keys) assert.equal(index.entries.some(e => e.key === key), false, key);
});

test("records are compact public facts", () => {
    assert.ok(Buffer.byteLength(fs.readFileSync(file, "utf8")) < 400 * 1024);
    assert.doesNotMatch(JSON.stringify(entities), /"defence_\w*"|"elemental_\w*"|"hitpoints"|"max_hit"/);
    const demon = entities.monsters.find(m => m.name === "Abyssal demon");
    assert.ok(demon.combat[0] <= demon.combat[1]);
    assert.equal(demon.slayerLevel, 85);
});

test("lookup and search reach monsters, prayers and slayer tasks like any other entry", () => {
    assert.equal(search("abyssal demon").find(e => e.family === "monsters").slayerLevel, 85);
    assert.equal(search("piety")[0].family, "prayers");
    assert.equal(lookup("prayers/piety").level, 70);
    assert.ok(search("aberrant spectre").some(e => e.family === "slayer-tasks"));
    assert.equal(lookup("monsters/abyssal-demon").name, "Abyssal demon");
});

test("coverage counts the new families and keeps playable separate", () => {
    const report = coverage({ playable: new Set() });
    assert.equal(report.families.monsters.indexed, entities.monsters.length);
    assert.equal(report.families.prayers.playable, 0);
    assert.equal(report.total.indexed, index.entries.length + entities.monsters.length + entities.prayers.length + entities.tasks.length);
});

test("the generator reproduces the checked-in module exactly", { skip: !haveCache && "pinned export not downloaded" }, () => {
    const out = execFileSync("py", ["-3", path.join(repo, "scripts/living-entities.py"), "--stdout"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const normalize = t => t.replaceAll("\r\n", "\n");
    assert.equal(normalize(out), normalize(fs.readFileSync(file, "utf8")));
});

test("the research layer keeps the full monster records the runtime module drops", () => {
    const full = require(path.join(repo, "data/entities-full.json"));
    assert.deepEqual(full.monsters.map(m => m.key), entities.monsters.map(m => m.key));
    const demon = full.monsters.find(m => m.name === "Abyssal demon");
    assert.ok(demon.slayerMasters.length > 0 && demon.attackTypes.length > 0 && demon.members === true);
    assert.equal(entities.monsters.find(m => m.name === "Abyssal demon").slayerMasters, undefined);
});
