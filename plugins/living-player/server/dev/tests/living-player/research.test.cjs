"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const checkout = require("../../scripts/tsps-baseline.cjs").checkout();
const guides = require("../../data/living-guides.json");
const world = require("../../../src/data/knowledge/WorldIndex.LivingPlayer.js");
const host = path.join(checkout, "server/plugins");

test("every indexed skill has a sourced research candidate, separate from verified play", () => {
    const expected = world.entries.filter(e => e.family === "skills").map(e => e.name.toLowerCase());
    assert.deepEqual(guides.skills.map(r => r.skill).sort(), expected.sort());
    for (const row of guides.skills) {
        assert.equal(row.verified, false);
        for (const slug of [row.guide, ...row.related]) assert.ok(guides.sources[slug], slug);
    }
    for (const url of Object.values(guides.sources)) assert.equal(new URL(url).origin, "https://oldschool.runescape.wiki");
});

// The probes run the Living Player on one exact method (upstream 83e2ce0300 removed the Agility and Thieving bot scripts they named):
// the script and its parameters as the SDK resolves them, and a method key the registry says bots play.
test("proposed Agility and Thieving probes resolve against the Living Player's parameters and playable methods", () => {
    const registry = require("../../scripts/tsps-sdk.cjs").sdkModule("Script");
    const script = registry.defineBotScript(require("./fixtures/source.cjs").player().script);
    const Registry = require("../../../src/Registry.LivingPlayer.js");
    const methods = Registry.forWorld(require("../../../src/World.LivingPlayer.js").fake(require("./fixtures/world.json"))).methods;
    for (const skill of ["agility", "thieving"]) {
        const { probe } = guides.skills.find(r => r.skill === skill);
        assert.equal(probe.script, script.id);
        const resolved = registry.resolveParams(script, probe.params);
        for (const [key, value] of Object.entries(probe.params)) assert.equal(resolved[key], value);
        const method = methods.find(m => m.key === probe.params.method);
        assert.ok(method && method.skill === skill && method.stage === "executable", probe.params.method);
    }
});

test("comparison groups use local wearable IDs and quest checks have sources", () => {
    const items = require(path.join(checkout, "server/data/definitions/item-gameplay.json"));
    const byId = new Map(items.map(i => [i.id, i]));
    const seen = new Set();
    for (const group of Object.values(guides.gear)) {
        assert.ok(guides.sources[group.guide]);
        for (const id of group.items) {
            const item = byId.get(id);
            assert.ok(item && !item.noted && item.equipmentType && item.equipmentType !== "NONE", String(id));
            seen.add(id);
        }
    }
    for (const [id, gate] of Object.entries(guides.extraQuestChecks)) {
        assert.ok(seen.has(Number(id)));
        assert.ok(guides.sources[gate.guide] && gate.quest);
    }
});
