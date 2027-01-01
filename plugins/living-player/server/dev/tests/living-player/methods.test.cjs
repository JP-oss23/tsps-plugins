"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const methods = require(path.join(repo, "../src/data/knowledge/Methods.LivingPlayer.js"));
const index = require(path.join(repo, "../src/data/knowledge/WorldIndex.LivingPlayer.js"));
const { methodsFor, obtain, consumers, routeCoverage } = require(path.join(repo, "../src/data/knowledge/Route.LivingPlayer.js"));

test("records keep public facts and no script internals", () => {
    const text = JSON.stringify(methods);
    assert.doesNotMatch(text, /recipe|actions|stallSeconds|\$level|server\//);
    for (const m of methods.methods) {
        assert.ok(index.entries.some(e => e.family === "skills" && e.name.toLowerCase() === m.skill), m.id + " " + m.skill);
        assert.ok(Number.isInteger(m.level) && m.level >= 1);
    }
});

test("a level above 99 is flagged and never counted as a route", () => {
    const burn = methods.methods.find(m => m.id === "burn-logs");
    assert.equal(burn.level, 120);
    assert.equal(burn.levelAbove99, true);
    assert.ok(!methodsFor("firemaking", 99).some(m => m.id === "burn-logs"));
    assert.ok(!methodsFor("firemaking", 99).some(m => m.levelAbove99));
});

test("methods are found by skill and level, and by what they make or use", () => {
    assert.ok(methodsFor("fishing", 1).some(m => m.id === "net_fishing"));
    assert.ok(!methodsFor("fishing", 19).some(m => m.id === "fly_fishing"));
    assert.ok(methodsFor("fishing", 20).some(m => m.id === "fly_fishing"));
    assert.ok(obtain("anchovies").some(m => m.id === "cook-anchovies-outside"));
    assert.ok(obtain("raw_anchovies").some(m => m.id === "net_fishing"));
    assert.ok(consumers("raw_anchovies").some(m => m.id === "cook-anchovies-outside"));
    assert.deepEqual(obtain("zzz-nothing"), []);
});

test("route coverage names every skill and its uncovered levels honestly", () => {
    const report = routeCoverage();
    const skills = index.entries.filter(e => e.family === "skills").map(e => e.name.toLowerCase()).sort();
    assert.deepEqual(Object.keys(report.skills).sort(), skills);
    assert.ok(report.skills.cooking.methods >= 23);
    assert.equal(report.skills.cooking.gaps.includes(1), false);
    assert.equal(report.skills.agility.methods, 0);
    assert.equal(report.skills.agility.gaps.length, 98);
    assert.ok(report.skills.cooking.gaps.every(l => l >= 1 && l <= 98));
    assert.ok(report.total.uncovered > 0);
});
