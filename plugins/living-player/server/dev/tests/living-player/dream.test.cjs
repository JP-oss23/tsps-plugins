"use strict";
// Lunar Diplomacy's Dream World, live 26 Dec: "Race to the end of the course to win!" names nothing to click, so the bot stood there and cast Home Teleport
// in a dream it cannot be cast in, 75 times. The course, the clouds and the trees below are the game's own (their real tiles, in a copy).
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test"), assert = require("node:assert/strict");
const D = require("../../../src/Dream.LivingPlayer.js");
const OFF = { x: 6912, y: -3456 }, copy = (x, y) => ({ x: x + OFF.x, y: y + OFF.y, z: 2 }), real = (x, y) => ({ x: x - OFF.x, y: y - OFF.y, z: 2 });
const base = w => (fakeSdk({ self: () => 1, location: () => copy(w.me.x, w.me.y), getInstanceTile: (x, y) => copy(x, y), getTemplateTile: (x, y) => real(x, y), getDialog: () => w.dialog ?? null, getVarbit: v => w.vars?.[v] ?? 0,
    getNearbyLocs: () => w.locs().map(l => ({ ...l, ...copy(l.x, l.y) })), getInventory: () => w.bag ?? [], getNearbyNpcs: () => [] }));
const say = why => ({ do: "qh-words", quest: "lunar_diplomacy", why });
const RACE = say("Race to the end of the course to win!"), PATH = { ...say("Work out the route across the cloud tiles through trial and error."), do: "qh-walk" }, TREES = say("Chop 20 logs and deposit them in the log pile.");

function race({ stumbles = [], going = true } = {}) {
    const hurdles = [[1786, 5085], [1784, 5091], [1786, 5096], [1784, 5101]], w = { me: { x: 1785, y: 5081 }, tick: 0, expert: 5081, held: 0, jumps: 0, to: null, vault: null, won: null };
    w.locs = () => hurdles.map(([x, y]) => ({ id: 16600, name: "Hurdle", options: ["Jump-over"], x, y }));
    const sdk = fakeSdk({ ...base(w), write: { walk: (x, y) => { if (!w.held) { w.to = real(x, y); w.vault = null; } }, interactLoc: (x, y, id, option) => { assert.deepEqual([id, option], [16600, "Jump-over"]); if (!going) { w.dialog = { kind: "npc" }; return; } if (!w.held) { w.vault = real(x, y); w.to = { x: w.vault.x + 1, y: w.vault.y - 1 }; } } },
        waitForTicks: async n => { for (let i = 0; i < n; i++) { assert.ok(++w.tick < 2000, "for ever"); if (w.dialog || !going) continue;
            if (w.tick % 4 === 0) w.expert++;
            if (w.held) w.held--;
            else if (w.to) { const bar = hurdles.find(([, y]) => y > w.me.y)?.[1] ?? 9999;
                for (let s = 0; s < 2; s++) { const y = Math.min(w.me.y + Math.sign(w.to.y - w.me.y), bar - 1); w.me = { x: w.me.x + Math.sign(w.to.x - w.me.x), y }; }
                if (w.vault && w.me.y === w.vault.y - 1) { w.held = 10; if (!stumbles.includes(w.jumps++)) w.me = { x: w.me.x, y: w.vault.y + 1 }; w.vault = null; w.to = null; } }
            if (w.me.y >= 5107 || w.expert >= 5107) { w.won = w.me.y >= 5107; w.dialog = { kind: "npc" }; } } } });
    return { w, sdk };
}
test("the race is run over its four hurdles to the end before the Expert is there", async () => {
    for (const stumbles of [[], [1]]) { const { w, sdk } = race({ stumbles }), got = await D.play({ sdk, step: RACE }); assert.equal(w.won, true, stumbles.join()); assert.match(got, /race/); assert.ok(w.jumps <= 5); }
});
test("a race that is over is asked for again", async () => {
    const { w, sdk } = race({ going: false }), asked = [];
    await D.play({ sdk, step: RACE, actions: { talkTo: async who => { asked.push(String(who)); } }, talkOn: async () => { w.dialog = null; } });
    assert.deepEqual(asked, ["Ethereal Expert"]);
});

const PATHS = [[220, 84, 116, 7], [222, 82, 83, 112], [224, 46, 42, 59], [0, 206, 75, 120], [14, 202, 74, 123], [0, 206, 91, 112], [14, 218, 115, 0], [0, 206, 107, 56], [119, 92, 192, 0], [0, 3, 58, 238]];
test("each of the ten ways over the clouds is crossed without a false one", async () => {
    const cols = [1731, 1734, 1737, 1740];
    for (const bits of PATHS) for (const start of [{ x: 1736, y: 5112 }, null]) {
        const w = { me: start ?? { x: 1736, y: 5112 }, tick: 0, busy: 0, falls: 0, vars: Object.fromEntries(bits.map((b, i) => [2412 + i, b])), jumps: 0 };
        w.locs = () => [...cols.flatMap(x => Array.from({ length: 8 }, (_, r) => ({ id: 16638, name: "Dream puff", options: ["Jump-to"], x, y: 5085 + 3 * r }))), ...cols.flatMap(x => [5083, 5108].map(y => ({ id: 16858, name: "Platform edge", options: ["Jump-to"], x, y })))];
        const sdk = fakeSdk({ ...base(w), write: { walk: () => {}, interactLoc: (x, y) => { if (w.busy) return; const t = real(x, y); if (w.me.y >= 5108) { assert.equal(t.y, 5106); w.me = { x: t.x, y: 5108 }; }
            const d = Math.abs(t.x - w.me.x) + Math.abs(t.y - w.me.y), edge = w.me.y === 5108 || t.y === 5083; assert.ok(t.x === w.me.x || t.y === w.me.y, "diagonal"); assert.equal(d, edge ? 2 : 3); w.busy = 6; w.next = t; w.jumps++; } },
            waitForTicks: async n => { for (let i = 0; i < n; i++) { assert.ok(++w.tick < 1000, "for ever"); if (w.busy && --w.busy === 3) { w.me = w.next; if (w.me.y === 5083) w.dialog = { kind: "npc" }; else if (!((bits[cols.indexOf(w.me.x)] >> ((w.me.y - 5085) / 3)) & 1)) { w.falls++; w.me = { x: 1736, y: 5112 }; } } } } });
        const got = await D.play({ sdk, step: PATH });
        assert.deepEqual([w.me.y, w.falls], [5083, 0], bits.join()); assert.match(got, /clouds/);
    }
});

test("twenty logs are cut and piled before the Perceptive has his", async () => {
    const w = { me: { x: 1768, y: 5111 }, tick: 0, bag: [], total: 0, his: 0, stumps: new Map(), chop: null }, mine = [[1749, 5110], [1749, 5112], [1751, 5108], [1751, 5114]], his = [[1767, 5108], [1769, 5110]];
    w.locs = () => [...[...mine, ...his].map(([x, y]) => (w.stumps.get(x + "," + y) > w.tick ? { id: 16605, name: "Dream stump", options: [], x, y } : { id: 16604, name: "Dream tree", options: ["Chop"], x, y })), { id: 15586, name: "Log pile", options: ["Deposit"], x: 1759, y: 5110 }, { id: 15585, name: "Log pile", options: ["Deposit"], x: 1760, y: 5113 }];
    const far = t => Math.max(Math.abs(w.me.x - t.x), Math.abs(w.me.y - t.y));
    const sdk = fakeSdk({ ...base(w), write: { walk: () => {}, interactLoc: (x, y, id) => { const t = real(x, y); assert.ok(id === 15586 ? t.x === 1759 : mine.some(([a, b]) => a === t.x && b === t.y), "his: " + JSON.stringify(t)); w.chop = { t, id, n: 0 }; } },
        waitForTicks: async n => { for (let i = 0; i < n; i++) { assert.ok(++w.tick < 3000, "for ever"); if (w.dialog) return; if (w.tick % 50 === 39) w.his += 2; if (w.his >= 20) { w.dialog = { kind: "npc" }; return; } const c = w.chop; if (!c) continue;
            if (far(c.t) > 1) { for (let s = 0; s < 2 && far(c.t) > 1; s++) w.me = { x: w.me.x + Math.sign(c.t.x - w.me.x), y: w.me.y + Math.sign(c.t.y - w.me.y) }; continue; }
            if (c.id === 15586) { w.total += w.bag.length; w.bag = []; w.chop = null; if (w.total >= 20) w.dialog = { kind: "npc" }; }
            else if (++c.n > 8) { w.bag = [...w.bag, { id: 9067, name: "Dream log" }]; w.stumps.set(c.t.x + "," + c.t.y, w.tick + 39); w.chop = null; } } } });
    const got = await D.play({ sdk, step: TREES });
    assert.ok(w.total >= 20 && w.his < 20, w.total + " to " + w.his); assert.match(got, /logs/);
});

test("it plays only the dream's own steps, and there it is no empty scene", () => {
    const w = { me: { x: 1785, y: 5081 }, locs: () => [] }, sdk = base(w), out = fakeSdk({ ...sdk, location: () => ({ x: 3222, y: 3218, z: 0 }) });
    assert.deepEqual([RACE, PATH, TREES].map(s => D.dreaming(sdk, s)), [true, true, true]);
    assert.equal(D.dreaming(out, RACE), false); assert.equal(D.dreaming(sdk, say("Talk to the Ethereal Expert. Be prepared to race!")), false); assert.equal(D.dreaming(sdk, { ...RACE, quest: "dream_mentor" }), false);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /screen: [^\n]*Dream\.dreaming\(sdk, step\)/); assert.match(src, /await Dream\.play\(\{ sdk, actions, step, talkOn/);
});
