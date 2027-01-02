"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const checkout = require("../../scripts/tsps-baseline.cjs").checkout();
const gen = require(path.join(repo, "scripts/living-methods.cjs"));
const methods = require(path.join(repo, "../src/data/knowledge/Methods.LivingPlayer.js"));
const make = JSON.parse(gen.readData(checkout, "make/data/make-methods.json")).methods;
const routines = JSON.parse(gen.readData(checkout, "skilling/data/skilling-routines.json")).routines;

test("every make method and skilling routine is catalogued once, none verified", () => {
    assert.equal(methods.methods.filter(m => m.kind === "make").length, make.length);
    assert.equal(methods.methods.filter(m => m.kind === "routine").length, routines.length);
    assert.equal(new Set(methods.methods.map(m => m.id)).size, methods.methods.length);
    assert.ok(methods.methods.every(m => m.verified === false && m.stage === "proposed"));
});

test("generation is deterministic, current and small", () => {
    assert.equal(gen.render(gen.build({ checkout })), gen.render(gen.build({ checkout })));
    const normalize = t => t.replaceAll("\r\n", "\n");
    const file = path.join(repo, "../src/data/knowledge/Methods.LivingPlayer.js");
    assert.equal(normalize(fs.readFileSync(file, "utf8")), normalize(gen.render(gen.build({ checkout }))));
    assert.ok(Buffer.byteLength(gen.render(gen.build({ checkout }))) < 200 * 1024);
});
