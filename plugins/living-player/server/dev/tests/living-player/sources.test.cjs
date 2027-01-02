"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const register = require(path.join(repo, "data/sources.json")).sources;
const manifest = require(path.join(repo, "data/wiki-revisions.json"));
const facts = require(path.join(repo, "data/wiki-facts.json"));

const registered = new Set(Object.values(register).flatMap(s => s.files));
// src/Gear is the handwritten planner; the data table is data/combat/Gear.
const generated = fs.readdirSync(path.join(repo, "../src"), { recursive: true }).map(f => f.replaceAll("\\", "/")).filter(f => /(?:^|\/)(WorldIndex|Methods|Entities|Relations|Mechanics|Training|Prices|AcquireData)\./.test(f)
        || /\/combat\/Gear\./.test(f)).map(f => "../src/" + f);
const dataFiles = fs.readdirSync(path.join(repo, "data")).filter(f => f.endsWith(".json") && f !== "sources.json").map(f => "data/" + f);

test("every data file and generated module has a source entry", () => {
    for (const file of [...dataFiles, ...generated]) assert.ok(registered.has(file), file + " is not in data/sources.json");
    for (const file of registered) assert.ok(fs.existsSync(path.join(repo, file)), file + " is registered but missing");
});

test("each entry states its source, how it was read, how far to trust it and what it cannot say", () => {
    for (const [id, s] of Object.entries(register)) {
        assert.ok(s.source && s.pinned, id);
        assert.ok(["full", "partial", "none", "derived"].includes(s.verbatim), id);
        assert.ok(["high", "medium", "low"].includes(s.reliability), id);
        assert.ok(Array.isArray(s.caveats) && s.caveats.length > 0, id);
    }
});

test("a source read only in part or not at all is never graded high", () => {
    for (const [id, s] of Object.entries(register)) if (s.verbatim === "partial" || s.verbatim === "none") assert.notEqual(s.reliability, "high", id);
});

test("pinned Wiki pages carry a revision id, a timestamp and a hash, and every fact page is pinned", () => {
    for (const [title, p] of Object.entries(manifest.pages)) {
        assert.ok(Number.isInteger(p.revid) && p.revid > 0, title);
        assert.match(p.timestamp, /^\d{4}-\d{2}-\d{2}T/);
        assert.match(p.sha256, /^[0-9a-f]{64}$/);
    }
    for (const title of Object.keys(facts.pages)) assert.ok(manifest.pages[title], title);
});
