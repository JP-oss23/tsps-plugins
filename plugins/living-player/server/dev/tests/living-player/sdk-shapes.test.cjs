"use strict";
// The test tooling and the checkout's SDK.
const test = require("node:test");
const assert = require("node:assert/strict");

test("the test tooling finds the SDK's script registry on both layouts, and an error inside the module is its own (T1)", () => {
    const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
    const { sdkFile, sdkModule } = require("../../scripts/tsps-sdk.cjs");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-sdk-"));
    try {
        const root = path.join(dir, "server/plugins/player-sdk");
        fs.mkdirSync(path.join(root, "runtime"), { recursive: true });
        assert.throws(() => sdkFile("Script", dir), /No player SDK module Script/);
        fs.writeFileSync(path.join(root, "Script.PlayerSdk.js"), "module.exports = 'flat';");
        assert.equal(sdkModule("Script", dir), "flat");
        fs.writeFileSync(path.join(root, "runtime/Script.PlayerSdk.js"), "require('./not-there');");
        assert.equal(sdkFile("Script", dir), path.join(root, "runtime/Script.PlayerSdk.js"));
        assert.throws(() => sdkModule("Script", dir), /Cannot find module '\.\/not-there'/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    // The selected checkout itself: the registry every consumer uses.
    assert.equal(typeof sdkModule("Script").defineBotScript, "function");
});

// Bench 2026-12-28 (500 characters): nobody closed Quest Helper's panel, so every guide looked at stayed in its memory for half an hour,
// and it ran out after 65 minutes. The server's own runtime and the SDK's own action, with a stand-in for the Java side.
function guideWorld() {
    const path = require("node:path"), server = path.join(require("../../scripts/tsps-baseline.cjs").checkout(), "server/plugins");
    const Mirror = require(path.join(server, "player-sdk/client/mirror/ClientQuestHelper.PlayerSdk.js"));
    const { Actions } = require(path.join(server, "player-sdk/client/actions/QuestHelper.PlayerSdk.js"));
    const { QuestHelperRuntime } = require(path.join(server, "quests/questhelper/Runtime.QuestHelper.js"));
    const state = {}, held = new Set(), sent = [], world = { tick: 0 };
    const quest = { key: "cooks_assistant", name: "Cook's Assistant", varpId: 29, getStage: () => 1, isStarted: () => true, isComplete: () => false, varpValue: s => s };
    const player = { getAttribute: () => undefined, getInventory: () => ({ getItems: () => [] }), getEquipment: () => ({ getItems: () => [] }), getLocation: () => ({ getX: () => 3208, getY: () => 3214, getZ: () => 0 }), getUsername: () => "Bot" };
    const bridge = {
        catalog: async () => ({ quests: [{ questKey: quest.key, supported: true }], diagnostics: [] }),
        evaluate: async r => { held.add(r.session); return { protocol: 1, session: r.session, status: "active", activeStep: { id: "talk", text: ["Talk to the Cook."], targets: [] }, diagnostics: [] }; },
        close: async session => { held.delete(session); },
    };
    const runtime = new QuestHelperRuntime({ getQuests: () => [quest], bridge, send: (_p, data) => Mirror.accept(state, Buffer.from(JSON.stringify({ channel: "quest-helper", data })), world.tick) });
    const seen = () => ({ catalog: state.questHelper?.catalog ?? null, results: state.questHelper?.results ?? [], error: state.questHelper?.error ?? null });
    const client = {
        read: { tick: () => world.tick, getPlayer: () => ({ name: "Bot" }), getVarp: () => 0, getInterfaces: () => [], getQuestHelper: seen,
            getQuestHelperSnapshot: () => ({ varps: {}, varbits: {}, inventory: [], equipment: [], localPlayer: { index: 1, name: "Bot", x: 3208, y: 3214, plane: 0 }, npcs: [], objects: [], groundItems: [], widgets: [] }) },
        queries: {}, actions: {}, write: { questHelper: data => { sent.push(data); void runtime.receive(player, data); } },
    };
    const act = new Actions(); act.sdk = { client };
    act._waitUntil = async (done, ticks) => { for (let n = 0; n <= ticks; n++) { const got = done(); if (got) return got; world.tick++; await new Promise(r => setImmediate(r)); } return false; };
    client.actions.questHelper = act.questHelper.bind(act);
    const settle = async () => { for (let n = 0; n < 5; n++) await new Promise(r => setImmediate(r)); };
    return { guide: require("../../../src/Guide.LivingPlayer").guide({ client }), runtime, player, held, sent, settle, world };
}

test("the Quest Helper panel is shut when it is done with it: the server keeps no guide for it, and the next ask is answered at once", async () => {
    const w = guideWorld();
    w.guide.close();
    assert.equal(w.sent.length, 0, "never opened: nothing to shut");
    assert.equal((await w.guide.ask("cooks_assistant")).success, true);
    assert.equal(w.held.size, 1);
    w.guide.close(); await w.settle();
    assert.equal(w.held.size, 0, "the guide is let go");
    const count = w.sent.length;
    w.guide.close();
    assert.equal(w.sent.length, count, "shut once");
    const again = await w.guide.ask("cooks_assistant");
    assert.equal(again.success, true, JSON.stringify(again));
    assert.equal(w.held.size, 1);
});

test("the player's own Quest Helper panel, opened since, is not shut with the character's", async () => {
    const w = guideWorld();
    await w.guide.ask("cooks_assistant");
    w.world.tick++;
    await w.runtime.receive(w.player, { type: "catalog", protocol: 1, session: "browser-1" }); await w.settle();
    const count = w.sent.length;
    w.guide.close(); await w.settle();
    assert.equal(w.sent.length, count);
    assert.equal(w.runtime.players.get(w.player).session, "browser-1");
});

test("a step that is no quest's shuts the panel after it; a quest's step leaves it open for the next", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /finally \{ over\.done = true; \}\n\s+if \(preview\.life\?\.goal\?\.session !== "questing"\) guide\.close\(\);/);
});
