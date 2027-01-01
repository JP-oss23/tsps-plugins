"use strict";
// What the client's Living Player Panel asks the server: only an administrator is answered, and every answer fits one message.
const test = require("node:test");
const assert = require("node:assert/strict");
const Settings = require("../../../src/Settings.LivingPlayer");
const Window = require("../../../src/Window.LivingPlayer");

function server({ admin = true } = {}) {
    const sent = [], did = [];
    const api = {
        core: { PlayerRights: { hasAdminRights: p => p.admin }, encodePluginMessage: (channel, data) => ({ channel, data }) },
        onCustomEvent: (name, f) => { assert.equal(name, "network:plugin-message"); api.receive = f; },
    };
    Window.register(api, { say: words => { did.push(words); return "done: " + words.join(" "); }, state: () => ({ total: 120, running: true, playing: Settings.online(), most: 200, missing: ["Quest Helper"] }) });
    const player = { admin, getSession: () => ({ sendClientPacket: p => sent.push(p) }) };
    const ask = (data, channel = Window.CHANNEL) => { sent.length = 0; const event = { player, channel, data, handled: false }; api.receive(event); assert.equal(event.handled, channel === Window.CHANNEL); return sent.map(p => { assert.equal(p.channel, Window.CHANNEL); return p.data; }); };
    return { ask, did, player };
}
const brief = (n, more = {}) => ({ doing: "fishing", step: "fish shrimps", why: "food for later", went: "SUCCESS", at: { x: 3240 + n, y: 3150, z: 0 }, combat: 3 + n, total: 32 + n, quests: 2, goal: "Fishing 20", journal: [{ at: 1, text: "fishing " + n }], ...more });
function play(count) { for (let i = 0; i < count; i++) { const name = "Living" + String(i + 1).padStart(3, "0"); Settings.enter(name); Settings.tell(name, brief(i)); } }
test.beforeEach(() => { Settings.load({ getPluginConfig: () => 2000 }); });
test.afterEach(() => { for (const [name] of Settings.everyone()) Settings.leave(name); });

test("somebody without the rank is refused whatever they ask, and nothing is done", () => {
    play(2);
    const h = server({ admin: false });
    for (const data of [{ type: "status" }, { type: "list" }, { type: "one", name: "Living001" }, { type: "do", words: ["stop"] }, null]) assert.deepEqual(h.ask(data), [{ type: "refused" }]);
    assert.deepEqual(h.did, []);
});

test("a demoted administrator is refused at their next message", () => {
    const h = server();
    assert.equal(h.ask({ type: "status" })[0].type, "status");
    h.player.admin = false;
    assert.deepEqual(h.ask({ type: "do", words: ["stop"] }), [{ type: "refused" }]);
    assert.deepEqual(h.did, []);
});

test("another plugin's channel is left alone", () => assert.deepEqual(server().ask({ type: "status" }, "bestiary"), []));

test("status: how many, whether they run, what is missing and the server's memory", () => {
    play(3);
    const [s] = server().ask({ type: "status" });
    assert.deepEqual([s.total, s.running, s.playing, s.most, s.missing], [120, true, 3, 200, ["Quest Helper"]]);
    assert.ok(s.memory > 10 && s.memory < 10000, "megabytes");
});

test("the list comes in pages in name order, and by part of a name", () => {
    play(60);
    const h = server();
    const [first] = h.ask({ type: "list", from: 0 }), [last] = h.ask({ type: "list", from: 50 });
    assert.deepEqual([first.from, first.of, first.rows.length, first.rows[0]], [0, 60, 25, { name: "Living001", doing: "fishing", step: "fish shrimps", total: 32 }]);
    assert.deepEqual(last.rows.map(r => r.name).slice(-1), ["Living060"]);
    assert.deepEqual(h.ask({ type: "list", from: 0, find: "vING05" })[0].rows.map(r => r.name), Array.from({ length: 10 }, (_, i) => "Living05" + i));
    for (const from of [-5, "x", 1e9, null]) assert.equal(h.ask({ type: "list", from })[0].type, "list");
});

test("one character: what it does, why, how it went and what it remembers; one that left is said to be gone", () => {
    play(2);
    const h = server(), [one] = h.ask({ type: "one", name: "Living002" });
    assert.deepEqual([one.name, one.doing, one.why, one.went, one.at, one.goal, one.recent], ["Living002", "fishing", "food for later", "SUCCESS", { x: 3241, y: 3150, z: 0 }, "Fishing 20", [{ at: 1, text: "fishing 1" }]]);
    assert.deepEqual(h.ask({ type: "one", name: "Nobody" }), [{ type: "gone", name: "Nobody" }]);
});

test("the buttons say the same words as ::living, then the new state; anything else does nothing", () => {
    const h = server();
    const [said, state] = h.ask({ type: "do", words: ["add", "5"] });
    assert.deepEqual([said, state.type], [{ type: "said", text: "done: add 5" }, "status"]);
    for (const words of ["stop", [], [{}], ["add", 5], Array(9).fill("add")]) assert.deepEqual(h.ask({ type: "do", words }), []);
    assert.deepEqual(h.did, [["add", "5"]]);
    assert.deepEqual(h.ask({ type: "dance" }), []);
});

test("every answer fits one message (16,384 bytes), however long the words are", () => {
    const long = "x".repeat(4000);
    for (let i = 0; i < 40; i++) { const name = "Living" + i; Settings.enter(name); Settings.tell(name, brief(i, { doing: long, step: long, why: long, goal: long, journal: Array.from({ length: 50 }, () => ({ at: 1, text: long })) })); }
    const h = server();
    for (const data of [{ type: "list" }, { type: "one", name: "Living3" }]) assert.ok(Buffer.byteLength(JSON.stringify(h.ask(data)[0])) < 14000);
});

test("a step in words: what it does and to what, without the marks of a search pattern", () => {
    const say = Window.inWords;
    assert.equal(say({ do: "gather", target: "^(?:Oak|Willow) tree$" }), "gather Oak or Willow tree");
    assert.equal(say({ do: "quest", questName: "Cook's Assistant" }), "quest Cook's Assistant");
    assert.equal(say({ do: "withdraw", items: ["Coins", "Rune axe"] }), "withdraw Coins, Rune axe");
    assert.equal(say({ do: "idle" }), "idle");
    assert.equal(say(null), null);
});

test("a character that left is no longer told about", () => {
    Settings.enter("Living1"); Settings.leave("Living1"); Settings.tell("Living1", brief(1));
    assert.deepEqual(Settings.everyone(), []);
});

test("the settings: what each is and stands at, to look at; they are changed in the server's own panel", () => {
    const { config } = require("./fixtures/source.cjs").player();
    Settings.load({ getPluginConfig: (_, other) => other }, config);
    const h = server(), [all] = h.ask({ type: "settings" });
    assert.equal(all.type, "settings");
    assert.equal(all.rows.length, Object.keys(config).length);
    assert.deepEqual(all.rows.find(r => r.key === "starterCoins"), { key: "starterCoins", group: "The server", label: "Starter coins", help: config["LivingPlayer:starterCoins"].help, type: "number", min: 0, max: 100000000, integer: true, value: 5000 });
    assert.ok(Buffer.byteLength(JSON.stringify(all)) < 14000);
    assert.deepEqual(h.ask({ type: "set", key: "starterCoins", value: 9 }), []);
    assert.equal(Settings.get("starterCoins"), 5000);
    h.player.admin = false;
    assert.deepEqual(h.ask({ type: "settings" }), [{ type: "refused" }]);
});
