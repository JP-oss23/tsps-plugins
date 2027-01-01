"use strict";
// Past a watcher who walks up and down (Witch's House's garden, waves 9 and 33: every account was sent out again and again).
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../../../src/Sneaking.LivingPlayer.js");

// The garden as the map has it, 2901,3460 to 2933,3466 (# cannot be stood on); the hedges at 3461/3462 and 3464/3465 are tall but for gaps.
const ROWS = { 3467: ".......###..#####################", 3466: "........###......................", 3465: ".###############################.", 3464: ".#.............................#.", 3463: ".##...........................##.", 3462: ".#.............................#.", 3461: ".###############################.", 3460: "................................." };
const blocked = (x, y) => x < 2901 || x > 2933 || !ROWS[y] ? !(y > 3467 && y <= 3475 && x >= 2911 && x <= 2912) : ROWS[y][x - 2901] === "#";
const low = new Set([2909, 2910, 2917, 2918, 2925, 2926]); // low hedge: seen over
const tall = (x, y) => (y === 3461 || y === 3465) && blocked(x, y) && !low.has(x);
const between = (a, b) => { const n = S && Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), out = []; for (let i = 1; i < n; i++) out.push([Math.round(a.x + (b.x - a.x) * i / n), Math.round(a.y + (b.y - a.y) * i / n)]); return out; };
const line = (a, b) => !between(a, b).some(([x, y]) => tall(x, y));

/** The garden and Nora, a tile a tick between 2904 and 2930; the player runs two tiles a tick. */
function garden({ start, nora, dir = 1, view = 25 }) {
    let me = { ...start, z: 0 }, target = null, x = nora, d = dir, ticks = 0, seen = 0;
    const sees = () => { const n = { x, y: 3463 }; if (Math.max(Math.abs(n.x - me.x), Math.abs(n.y - me.y)) > 3) return false; for (let y = me.y + Math.sign(3463 - me.y); y !== 3463 && me.y !== 3463; y += Math.sign(3463 - me.y)) if (tall(me.x, y)) return false; return line(me, n); };
    const step = () => { for (let i = 0; i < 2 && target && (me.x !== target.x || me.y !== target.y); i++) { const sx = Math.sign(target.x - me.x), sy = Math.sign(target.y - me.y); me = { x: me.x + sx, y: me.y + (sx ? 0 : sy), z: 0 }; assert.equal(blocked(me.x, me.y), false, "walked into " + me.x + "," + me.y); } };
    const sdk = fakeSdk({
        self: () => 1, location: () => ({ ...me }), runEnergy: () => 100, tileBlocked: (_, t) => blocked(t.x, t.y), projectileClear: (_, a, b) => line(a, b),
        getNearbyNpcs: () => (Math.abs(x - me.x) <= view ? [{ name: "Nora T. Hagg", x, y: 3463, z: 0 }] : []), write: { walk: (tx, ty) => { target = { x: tx, y: ty }; } },
        waitForTicks: async n => { for (let i = 0; i < n; i++) { ticks++; if (x >= 2930) d = -1; else if (x <= 2904) d = 1; x += d; step(); if (sees()) seen++; } },
    });
    return { sdk, me: () => me, ticks: () => ticks, seen: () => seen };
}
const step = (x, y) => ({ quest: "witchs_house", at: { x, y, z: 0 } });

test("the fountain, the shed and the way out are reached unseen, wherever the witch is", async () => {
    for (const nora of [2904, 2911, 2917, 2924, 2930]) for (const dir of [1, -1]) for (const [from, to] of [[{ x: 2901, y: 3465 }, step(2910, 3471)], [{ x: 2911, y: 3469 }, step(2934, 3463)], [{ x: 2933, y: 3463 }, step(2929, 3456)]]) {
        const g = garden({ start: from, nora, dir }), way = S.watchedWay(to, g.sdk.location());
        assert.ok(way, "watched ground");
        const end = await S.sneak({ sdk: g.sdk, way });
        assert.deepEqual([end, g.seen()], ["there", 0], JSON.stringify({ nora, dir, from, to: to.at, at: g.me(), ticks: g.ticks() }));
        assert.ok(g.ticks() < 300, "in a few minutes: " + g.ticks());
    }
});

test("the same way walked straight on is seen (the garden above does catch)", async () => {
    let caught = 0;
    for (const nora of [2904, 2911, 2917, 2924, 2930]) {
        const g = garden({ start: { x: 2901, y: 3460 }, nora });
        g.sdk.write.walk(2933, 3460, true); await g.sdk.waitForTicks(20);
        caught += g.seen() > 0 ? 1 : 0;
    }
    assert.ok(caught >= 2, String(caught));
});

test("only on the watched ground of a quest that has one", () => {
    assert.equal(S.watchedWay({ quest: "cooks_assistant", at: { x: 2910, y: 3471, z: 0 } }, { x: 2901, y: 3465, z: 0 }), null);
    assert.equal(S.watchedWay(step(2929, 3456), { x: 2929, y: 3456, z: 0 }), null, "outside, and staying there");
    assert.equal(S.watchedWay(step(2910, 3471), { x: 2902, y: 3473, z: 0 }).inside, false, "in the house: to its way in first");
    assert.equal(S.watchedWay({ quest: "witchs_house" }, { x: 2901, y: 3465, z: 0 }), null, "no place given");
    assert.equal(S.watchedWay(step(2936, 3463), { x: 2935, y: 3463, z: 0 }), null, "in the shed already");
});

test("sent out: it says so instead of standing there", async () => {
    const g = garden({ start: { x: 2901, y: 3465 }, nora: 2910 }), way = S.watchedWay(step(2910, 3471), g.sdk.location());
    let n = 0; const sdk = fakeSdk({ ...g.sdk, location: () => (++n > 6 ? { x: 2929, y: 3456, z: 0 } : g.sdk.location()) });
    assert.equal(await S.sneak({ sdk, way }), "caught");
});

// The Final Dawn's basement corridor as the map has it (1678,9698 to 1709,9709), its guard as recorded: 1684 to 1703 along 9706, a rest at each
// end, and who stands within two tiles of him along it and one across is put back at the stairs (live 2026-12-24: 40 tries, all thrown out).
const HALL = { 9709: "##########.######.######.####...", 9708: "##########.######.######.####...", 9707: "##.........................##...", 9706: "##..............................", 9705: "##.........................##...",
    9704: "##...#####.######.######.####...", 9703: "##...#####..###.#...##.....#####", 9702: "##...###....####....##...#######", 9701: "##...###.##.###.....##...####..#", 9700: ".....###..#.......#.##....###...", 9699: ".....###..#..###..###########...", 9698: ".....####.####################.#" };
const walled = (x, y) => !HALL[y] || x < 1678 || x > 1709 || HALL[y][x - 1678] === "#";
function hall({ start, guard, dir = 1, gone = false }) {
    let me = { ...start, z: 0 }, target = null, x = guard, d = dir, rest = 0, ticks = 0, caught = 0;
    const tick = () => {
        ticks++;
        for (let n = 0; n < 2 && target; n++) {
            const next = { x: me.x + Math.sign(target.x - me.x), y: me.y + Math.sign(target.y - me.y), z: 0 };
            if (walled(next.x, next.y) || (next.x === me.x && next.y === me.y)) { target = null; break; }
            me = next;
        }
        if (!gone && Math.abs(me.x - x) <= 2 && Math.abs(me.y - 9706) <= 1) { caught++; me = { x: 1679, y: 9698, z: 0 }; target = null; rest = 2; }
        else if (rest) rest--;
        else { x += d; if (x >= 1703 || x <= 1684) { d = x >= 1703 ? -1 : 1; rest = 3; } }
    };
    const sdk = fakeSdk({ self: () => 0, location: () => ({ ...me }), tileBlocked: (h, t) => walled(t.x, t.y), projectileClear: () => true, runEnergy: () => 100,
        getNearbyNpcs: () => gone ? [] : [{ name: "Emissary Enforcer", x, y: 9706 }], waitForTicks: async n => { for (let i = 0; i < n; i++) tick(); }, write: { walk: (a, b) => { target = { x: a, y: b }; } } });
    return { sdk, me: () => me, caught: () => caught, ticks: () => ticks };
}
const DOOR = { do: "qh-loc", quest: "the_final_dawn", at: { x: 1706, y: 9706, z: 0 } };

// Live 2026-12-24: once he has been met behind the chest nobody walks the corridor any more; it stood at the stairs' side, "there", 9 times over.
test("with nobody on watch it waits as long as he could be out of view, then walks the whole way", async () => {
    const w = hall({ start: { x: 1681, y: 9702 }, guard: 1684, gone: true });
    assert.equal(await S.sneak({ sdk: w.sdk, way: S.watchedWay(DOOR, w.me()) }), "there");
    assert.deepEqual([w.me().x, w.me().y], [1705, 9706]);
    assert.ok(w.ticks() >= 60 && w.ticks() < 120, "in " + w.ticks() + " ticks");
});

test("The Final Dawn: from alcove to alcove along the guard's corridor, wherever he is at the start", async () => {
    for (let guard = 1684; guard <= 1703; guard++) for (const dir of [1, -1]) {
        const w = hall({ start: { x: 1681, y: 9702 }, guard, dir }), way = S.watchedWay(DOOR, w.me());
        assert.ok(way?.inside, "the stairs' side of it is on the way");
        assert.equal(await S.sneak({ sdk: w.sdk, way }), "there", guard + "/" + dir);
        assert.deepEqual([w.me().x, w.me().y, w.caught()], [1705, 9706, 0], guard + "/" + dir);
        await w.sdk.waitForTicks(2); // the click on the door
        assert.equal(w.caught(), 0);
        assert.ok(w.ticks() < 200, "in " + w.ticks() + " ticks");
    }
});

test("The Final Dawn: beyond the door it goes on as usual; to a room behind it the way leads by the door", () => {
    assert.equal(S.watchedWay(DOOR, { x: 1712, y: 9704, z: 0 }), null);
    assert.equal(S.watchedWay({ ...DOOR, at: { x: 1676, y: 3244, z: 0 } }, { x: 1650, y: 3100, z: 0 }), null);
    const far = S.watchedWay({ ...DOOR, at: { x: 1723, y: 9708, z: 0 } }, { x: 1679, y: 9698, z: 0 });
    assert.deepEqual([far.goal, far.reach], [{ x: 1705, y: 9706, z: 0 }, 0]);
});

// Death to the Dorgeshuun's storerooms (waves of 24 Dec: 125 rounds and more, each ended in the H.A.M. cell). The rules are TSPS's
// (Infiltration.DeathToTheDorgeshuun.js): who sees whom, the third guard's walk of eight tiles with four ticks at each end, the two cracks.
const OFF = 6400;
function storerooms({ dead = 1, at, guard = 2567, dir = 1, zanikAt = [2569, 5189] }) {
    let me = { x: at[0], y: at[1] }, target = null, squeeze = null, g = guard, d = dir, stood = 0, caught = null, dialog = null, told = null, zanik = { x: zanikAt[0], y: zanikAt[1] }, passing = false;
    const lines = [], real = t => ({ x: t.x + OFF, y: t.y, z: 0 }), was = [];
    const NOW = { options: ["Now!", "Isn't shooting people in the back wrong?"] };
    const inRow = () => dead === 2 || dead === 1;
    const catchIt = why => { caught = why; me = { x: 100, y: 100 }; target = null; dialog = null; };
    const step = () => {
        if (inRow()) { if (g === (d > 0 ? 2575 : 2567)) { if (++stood > 4) { stood = 0; d = -d; g += d; } } else g += d; }
        if (squeeze) { me = squeeze; squeeze = null; }
        for (let i = 0; i < 2 && target && (me.x !== target.x || me.y !== target.y); i++) me = { x: me.x + Math.sign(target.x - me.x), y: me.y + Math.sign(target.y - me.y) };
        was.push(me.x + "," + me.y);
        if (caught) return;
        if (dead === 1 && me.x === 2566 && me.y > 5189 && me.y < 5192) return catchIt("second");
        if (inRow() && me.y === 5195 && (me.x - g) * d >= 0) return catchIt("third");
        if (dead === 4 && me.y >= 5201) { if (told && Math.abs(told.x - me.x) >= 9 && told.y >= 5197) dead = 5; else catchIt("fifth"); }
    };
    const guards = () => [[1, 2566, 5192], [2, g, 5195], [3, 2577, 5198], [4, 2571, 5202]].filter(([n]) => n >= dead).map(([n, x, y]) => ({ index: n + 1, name: "Guard", options: ["Talk-to"], ...real({ x, y }) }));
    const sdk = fakeSdk({
        self: () => 1, location: () => (caught ? { x: me.x, y: me.y, z: 0 } : real(me)),
        getTemplateTile: (x, y) => (x >= OFF ? { x: x - OFF, y, z: 0 } : null), getInstanceTile: (x, y) => (caught ? null : real({ x, y })),
        getNearbyNpcs: () => (caught ? [] : [...guards(), { index: 9, name: "Zanik", options: ["Talk-to"], ...real(zanik) }]),
        getNearbyLocs: () => [[2569, 5190], [2569, 5194]].map(([x, y]) => ({ id: 15731, name: "Crack", options: ["Squeeze-through"], ...real({ x, y }) })),
        getDialog: () => dialog, continueDialog: () => { dialog = dialog?.next ?? null; },
        clickDialog: i => { assert.equal(dialog.options[i], "Now!"); lines.push("Now!"); dialog = null; if (d > 0) dead = 3; else catchIt("shooting"); },
        write: {
            walk: (x, y) => { target = { x: x - OFF, y }; },
            interactLoc: (x, y) => { const t = { x: x - OFF, y }; target = null; if (t.y === 5190 && me.x === 2569 && me.y === 5189) squeeze = { x: 2569, y: 5190 }; else if (t.y === 5194 && me.x === 2569 && me.y === 5194) squeeze = { x: 2569, y: 5195 }; else passing = true; },
            interactNpc: index => { target = null; if (index === 2 && me.y >= 5192) { dead = 2; dialog = { text: "Thanks!", next: { text: "Is the coast clear?", next: NOW } }; } else if (index === 9 && dead === 2) dialog = NOW; },
        },
        waitForTicks: async n => { for (let i = 0; i < n; i++) step(); },
    });
    return { sdk, wait: () => { told = zanik; }, me: () => me, dead: () => dead, caught: () => caught, missed: () => passing, was };
}
const dorg = why => ({ quest: "death_to_the_dorgeshuun", do: "qh-npc", why });
const SECOND_GUARD = dorg("Go through the nearby crack, then out the other side. Talk to the second guard to turn them around so Zanik can kill them.");
const THIRD_GUARD = dorg("Wait for the third guard to be walking away, then tell Zanik to kill them.");

test("Death to the Dorgeshuun: through both cracks behind the walking guard, and Zanik shoots only at his back, wherever he is at the start", async () => {
    for (const dir of [1, -1]) for (let guard = 2567; guard <= 2575; guard++) for (const at of [[2567, 5189], [2566, 5188], [2569, 5192]]) {
        const room = storerooms({ at, guard, dir });
        assert.equal(await S.pastGuards({ sdk: room.sdk, step: SECOND_GUARD }), "done", at + " with the guard at " + guard + " " + dir + ": " + room.caught());
        assert.equal(room.caught(), null); assert.equal(room.dead(), 3); assert.equal(room.missed(), false);
    }
});
test("Death to the Dorgeshuun: asked again, Zanik is told Now! when the guard walks away", async () => {
    for (const dir of [1, -1]) for (let guard = 2567; guard <= 2575; guard++) {
        const room = storerooms({ dead: 2, at: [2566, 5193], guard, dir });
        assert.equal(await S.pastGuards({ sdk: room.sdk, step: THIRD_GUARD }), "done");
        assert.equal(room.dead(), 3, "guard at " + guard + " " + dir + ": " + room.caught());
    }
});
test("Death to the Dorgeshuun: to the last guard by the west, not along his own row", async () => {
    const room = storerooms({ dead: 4, at: [2577, 5200], zanikAt: [2577, 5199] });
    room.wait();
    assert.equal(await S.pastGuards({ sdk: room.sdk, step: dorg("Approach the final guard from the west so Zanik can kill them.") }), "there");
    assert.equal(room.dead(), 5); assert.ok(room.was.includes("2566,5195"));
});
test("Death to the Dorgeshuun: only in the storerooms, only for those steps; sent to the cell it says so", async () => {
    const room = storerooms({ at: [2567, 5189] });
    assert.equal(S.guardLeg(room.sdk, dorg("Listen to the door.")), null);
    assert.equal(S.guardLeg(room.sdk, { ...SECOND_GUARD, quest: "other" }), null);
    assert.equal(S.guardLeg(fakeSdk({ ...room.sdk, location: () => ({ x: 3166, y: 9623, z: 0 }), getTemplateTile: () => null }), SECOND_GUARD), null);
    assert.equal(S.guardLeg(fakeSdk({ ...room.sdk, getTemplateTile: undefined }), SECOND_GUARD), null);
    const shut = storerooms({ dead: 4, at: [2577, 5200] }); // Zanik was told nothing: the last guard sees the player
    assert.equal(await S.pastGuards({ sdk: shut.sdk, step: dorg("Approach the final guard from the west so Zanik can kill them.") }), "caught");
    const source = require("./fixtures/source.cjs").source();
    assert.match(source, /Sneaking\.pastGuards\(\{ sdk, step, edible \}\)/);
});

// Another Slice of H.A.M.'s tunnel, by TSPS's own rules (2026-12-24: four bots behind the crates, both sergeants fighting, nobody left for the ladder guard).
function hamTunnel({ at = [2397, 5556], busy = false } = {}) {
    const BASE = 6000, d = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])), room = ([x, y]) => x >= 2399 && y >= 5539;
    let me = [...at], goal = null, dialog = null, tick = 0, patrol = null, out = null, door = null, ladder = null;
    const was = [], serg = [{ id: 5161, at: [2396, 5556], mode: "follow" }, { id: 5162, at: [2398, 5556], mode: "follow" }];
    const guards = [{ k: "a", at: [2410, 5536], mode: "off" }, { k: "b", at: [2411, 5536], mode: "off" }, { k: "c", at: [2413, 5527], mode: "watch" }];
    if (busy) { serg.forEach(s => { s.mode = "fight"; s.at = [2398, 5537]; }); guards[0].mode = guards[1].mode = "fight"; guards[0].at = guards[1].at = [2399, 5537]; guards.push({ k: "d", at: [2399, 5536], mode: "fight" }); patrol = 0; }
    const step = (o, to) => { if (room(o) !== room(to)) { const inside = room(o), gate = inside ? [2399, 5542] : [2398, 5542]; if (d(o, gate) === 0) { [o[0], o[1]] = inside ? [2398, 5542] : [2399, 5542]; return; } to = gate; }
        const dx = Math.sign(to[0] - o[0]), dy = Math.sign(to[1] - o[1]); // the passage, then the corridor
        if (!room(o) && o[0] <= 2398 && to[0] > 2398 && o[1] > 5537) { o[1] -= 1; return; }
        if (!room(o) && o[1] <= 5538 && o[1] >= 5536 && to[1] > 5538 && o[0] > 2398) { o[0] -= 1; return; }
        o[0] += dx; o[1] += dy; };
    const one = () => {
        tick += 1; const hidden = room(me);
        for (let i = 0; i < 2 && goal && d(me, goal); i++) step(me, goal);
        if (door && d(me, [door === "in" ? 2398 : 2399, 5542]) === 0) { me = door === "in" ? [2400, 5542] : [2397, 5542]; door = null; goal = null; }
        if (ladder && d(me, ladder.at) <= 1) { out = ladder.way; return; }
        was.push(me.join());
        if (patrol === null && me[1] <= 5552) { patrol = tick; guards[0].mode = guards[1].mode = "wait"; guards[0].go = tick + 12; guards[1].go = tick + 14; }
        if (patrol !== null && me[0] >= 2402 && !room(me) && !guards[3]) guards.push({ k: "d", at: [2412, 5527], mode: "wait", go: tick + 1 });
        for (const s of serg) if (s.mode === "follow" && d(s.at, me) > 1) step(s.at, me);
        for (const g of guards) {
            if (g.mode === "wait" && tick >= g.go) g.mode = "west";
            if (g.mode === "west" || g.mode === "look") {
                if (!hidden && !room(me) && d(g.at, me) <= (g.mode === "look" ? 10 : 3)) { out = "caught"; return; }
                const s = serg.find(s => !room(s.at) && d(g.at, s.at) <= (g.mode === "look" ? 20 : 1));
                if (s) { g.mode = "engage"; g.s = s; if (s.mode === "follow") s.mode = "wait"; continue; }
                if (d(g.at, [2398, 5537])) step(g.at, [2398, 5537]); else g.mode = "look";
            } else if (g.mode === "engage") { if (d(g.at, g.s.at) <= 1) { g.mode = g.s.mode = "fight"; } else step(g.at, g.s.at); }
            else if (g.mode === "watch" && me[0] >= 2410 && me[1] <= 5536) {
                const s = serg.find(s => s.mode === "follow" && d(s.at, me) <= 3 && !room(s.at));
                if (!s) { out = "caught"; return; }
                g.mode = s.mode = "fight"; g.at = [2411, 5531]; s.at = [2411, 5532];
            }
        }
    };
    const shift = ([x, y]) => ({ x: x + BASE, y, z: 0 });
    const sdk = fakeSdk({
        self: () => 1, location: () => out ? { x: 3170, y: 3173, z: 0 } : shift(me), getTemplateTile: (x, y) => x > BASE ? { x: x - BASE, y, z: 0 } : null, getInstanceTile: (x, y) => ({ x: x + BASE, y, z: 0 }),
        getDialog: () => dialog, continueDialog: () => { dialog = null; },
        clickDialog: i => { const o = dialog.options[i]; if (/^One of you wait/.test(o)) { serg.find(s => s !== dialog.to).mode = "wait"; } dialog = null; },
        getNearbyNpcs: () => out ? [] : [...serg.map((s, i) => ({ index: i, id: s.id, name: "Sergeant " + (i ? "Slimetoes" : "Mossfists"), ...shift(s.at) })), ...guards.map((g, i) => ({ index: 10 + i, id: 5141, name: "Guard", ...shift(g.at) }))],
        getNearbyLocs: () => [{ id: 23378, name: "Door", options: ["Open"], ...shift([2399, 5542]) }, { id: 23376, name: "Ladder", options: ["Climb-down"], ...shift([2412, 5526]) }, { id: 23377, name: "Ladder", options: ["Climb-up"], ...shift([2397, 5558]) }],
        waitForTicks: async n => { for (let i = 0; i < n && !out; i++) one(); },
        write: { walk: (x, y) => { goal = [x - BASE, y]; door = ladder = null; }, interactNpc: i => { dialog = { kind: "options", to: serg[i], options: ["Both of you wait here", "One of you wait here", "Never mind"] }; },
            interactLoc: (x, y, id) => { if (id === 23378) { door = room(me) ? "out" : "in"; goal = room(me) ? [2399, 5542] : [2398, 5542]; } else { goal = [x - BASE, y]; ladder = { at: goal, way: id === 23376 ? "down" : "up" }; } } },
    });
    return { sdk, out: () => out, was };
}
const SLICE = { quest: "another_slice_of_ham", why: "Hide behind the marked crate, and wait for the guards to walk past and around the corner." };
test("Another Slice of H.A.M.: one sergeant is bait at the top, the other comes along for the guard at the ladder", async () => {
    const t = hamTunnel();
    assert.equal(await S.pastGuards({ sdk: t.sdk, step: SLICE }), "through", String(t.out()));
    assert.equal(t.out(), "down");
});
test("Another Slice of H.A.M.: with both sergeants tied up by the first guards it goes back up and starts over", async () => {
    const t = hamTunnel({ at: [2407, 5538], busy: true });
    assert.equal(await S.pastGuards({ sdk: t.sdk, step: SLICE }), "starts over");
    assert.equal(t.out(), "up");
    assert.equal(await S.pastGuards({ sdk: fakeSdk({ ...t.sdk, getTemplateTile: () => null }), step: SLICE }), null, "only in the tunnel");
});
test("Another Slice of H.A.M.: waiting in the side room is still the tunnel's play, not a silent scene", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const shown = H.toldOn({ activeStep: { id: "DetailedQuestStep", kind: "DetailedQuestStep", text: ["Wait for the guards to go around the corner."], targets: [], requirements: [], dialogueChoices: [], choiceRules: [], inventoryHighlights: [] } }, "another_slice_of_ham", {}, null, () => null, { has: () => true });
    const s = H.stepFor(shown, { has: () => true });
    assert.deepEqual([s.do, s.ids[0], s.at.x, s.at.y], ["qh-loc", 23283, 2408, 5538]);
});

// Beneath Cursed Sands' two levers, by TSPS's own rules (Tomb.BeneathCursedSands.js): the darts stun for three ticks and do 5 to 10, and the
// second lever counts for 101 ticks after the first (aq5, 2026-12-24: four bots walked it like any way, never ate, and died there 3 times each).
function leverMaze({ at = [3437, 9239], hp = 99, food = 12, energy = 100, darts = 11 } = {}) {
    const BASE = 6000, levers = [[3439, 9225], [3439, 9271]], d = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    let me = [...at], goal = null, stun = 0, tick = 0, first = null, dead = false, done = false, lever = null, spent = 0; const ate = [], pulls = [];
    const one = () => {
        tick += 1;
        if (first && tick >= first.until) first = null;
        const lane = me[0] <= 3412 || (me[0] >= 3416 && me[0] <= 3431);
        if (!goal) energy = Math.min(100, energy + 1);
        if (stun > 0) { stun -= 1; return; }
        if (!done && lane && tick % darts === 0) { hp -= 10; stun = 3; goal = null; lever = null; if (hp <= 0) dead = true; return; }
        for (let i = 0; i < (energy > 0 ? 2 : 1) && goal && d(me, goal); i++) { me[0] += Math.sign(goal[0] - me[0]); me[1] += Math.sign(goal[1] - me[1]); energy = Math.max(0, energy - 0.5); }
        if (goal && !d(me, goal)) goal = null;
        if (lever !== null && d(me, levers[lever]) <= 1) { pulls.push(lever); if (!first) first = { lever, until: tick + 101 }; else if (first.lever !== lever) done = true; lever = null; goal = null; }
    };
    const shift = ([x, y]) => ({ x: x + BASE, y, z: 0 });
    const sdk = fakeSdk({
        self: () => 1, location: () => dead ? { x: 3222, y: 3218, z: 0 } : shift(me), getTemplateTile: (x, y) => x > BASE ? { x: x - BASE, y, z: 0 } : null, getInstanceTile: (x, y) => ({ x: x + BASE, y, z: 0 }),
        hitpoints: () => hp, getSkill: () => ({ baseLevel: 99 }), runEnergy: () => Math.floor(energy), running: () => true, getDialog: () => null, continueDialog: () => {},
        getInventory: () => Array.from({ length: food }, (_, slot) => ({ id: 379, name: "Lobster", slot })), useItem: (slot, option) => { ate.push(option); food -= 1; hp = Math.min(99, hp + 12); lever = null; goal = null; },
        getNearbyLocs: () => levers.map((l, i) => ({ id: done || first?.lever === i ? 43968 : 43967, name: "Lever", options: ["Pull"], ...shift(l) })),
        waitForTicks: async n => { for (let i = 0; i < n && !dead; i++) one(); },
        write: { setRun: () => {}, walk: (x, y) => { if (stun) return; goal = [x - BASE, y]; if (d(me, goal) > 20) goal = null; lever = null; }, interactLoc: (x, y, id) => { if (stun || id !== 43967) return; goal = [x - BASE - 1, y]; lever = levers.findIndex(l => l[1] === y); } },
    });
    return { sdk, state: () => ({ dead, done, pulls, ate: ate.length, hp }) };
}
const LEVER = { quest: "beneath_cursed_sands", why: "Avoid the projectiles, run west to the junction, run south, follow the corridor, and pull the lever at the end." };
const eats = { edible: i => i.name === "Lobster" };
test("Beneath Cursed Sands: both levers are run for in one go, and it eats on the way", async () => {
    const t = leverMaze();
    assert.equal(await S.pastGuards({ sdk: t.sdk, step: LEVER, ...eats }), "done");
    const s = t.state();
    assert.deepEqual([s.dead, s.done, s.pulls], [false, true, [0, 1]]);
    assert.ok(s.ate > 0, "hurt by the darts, it ate");
});
test("Beneath Cursed Sands: the run waits where no dart comes until there is energy for it", async () => {
    const t = leverMaze({ energy: 5 });
    assert.equal(await S.pastGuards({ sdk: t.sdk, step: LEVER, ...eats }), "done");
    assert.deepEqual(t.state().pulls, [0, 1], "the first lever is not pulled with no legs left for the second");
});
test("Beneath Cursed Sands: a lever run cut short by its guide's second step goes on to the second lever, and none is played elsewhere", async () => {
    const t = leverMaze({ at: [3411, 9258] });
    assert.equal(await S.pastGuards({ sdk: t.sdk, step: { ...LEVER, why: "As fast as possible, run back to the juncture, then run north and pull the second lever." }, ...eats }), "done");
    assert.equal(t.state().done, true, "whichever is pulled first");
    assert.equal(await S.pastGuards({ sdk: fakeSdk({ ...t.sdk, getTemplateTile: () => null }), step: LEVER, ...eats }), null);
});

// A walker along a route and a player whose clicks are walked one tile a tick (two when it runs).
const walkers = ({ me, them, tick }) => {
    const sent = [], talked = [];
    const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    let to = null, run = false;
    const sdk = fakeSdk({ self: () => 0, location: () => ({ ...me, z: 0 }), getDialog: () => null, getPlayer: () => ({ ...me, index: 1 }), getNearbyNpcs: () => (them ? [{ ...them }] : []),
        write: { walk: (x, y, r) => { to = { x, y }; run = r === true; sent.push([x, y, run]); }, npc: () => talked.push(1) },
        waitForTicks: async n => { for (let i = 0; i < n; i++) { for (let s = 0; s < (run ? 2 : 1) && to && near(me, to); s++) { me.x += Math.sign(to.x - me.x); me.y += Math.sign(to.y - me.y); } them = tick(them, me) ?? null; } } });
    return { sdk, sent, talked, me, near };
};

test("one who looks back from ten tiles is followed from twelve, never so far that they are lost (live 2026-12-24: Sins of the Father's Carl)", async () => {
    const H = require("../../../src/Helper.LivingPlayer.js"), Q = require("../../../src/Questing.LivingPlayer.js");
    const step = text => H.stepFor({ status: "in_progress", activeStep: { id: "NpcStep:1", text: [text], targets: [{ id: 9558, x: 3714, y: 3328, plane: 0 }] } }, { questKey: "sins_of_the_father" });
    assert.equal(step("Follow Carl, hiding behind objects when he turns around.").behind, 12);
    assert.equal(step("Follow the guard, hiding behind the market stalls so he does not see you.").behind, undefined, "the guard, as before");
    let n = 0, worst = 0, nearest = 99;
    const w = walkers(fakeSdk({ me: { x: 3754, y: 3307 }, them: { id: 9558, index: 7, x: 3748, y: 3310 }, tick: (them, me) => {
        if (++n > 90) return null;
        const next = { ...them, ...(n % 23 < 15 ? {} : {}), ...(n <= 8 ? { y: them.y + 1 } : n > 23 ? { x: them.x - 1 } : {}) };
        const off = Math.max(Math.abs(next.x - me.x), Math.abs(next.y - me.y));
        worst = Math.max(worst, off); if (n > 15 && n <= 23) nearest = Math.min(nearest, off); if (n === 90) nearest = Math.min(nearest, off);
        return next;
    } }));
    const out = await Q.tail({ sdk: w.sdk, ids: [9558], behind: 12 });
    assert.equal(out.end, "gone");
    assert.ok(worst <= 14, "never lost: " + worst);
    assert.ok(nearest > 10, "never in his view when he looks: " + nearest);
});

// Live 2026-12-25: he stood looking round by the time the bot began, it took that for walking and went up to him, 48 times a bot. His whole walk
// by TSPS's rules (Slepe.SinsOfTheFather.js), one key a step as on a keypad (w north), "!" where he stops 15 ticks and from the 7th looks back.
test("Carl is followed the whole way to the church, whether he walks or stands when it begins", async () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    const WALK = "wwwwwwww!wqwwqwqqqqaaaaaaaa!azzazazaaaaaqqqaqaaa!aaazzzzaaazzxxx!xcxxxxxcdddddeedddeeeedddd!ddddddddccxxcxxxzaaazxxxxx";
    for (const late of [0, 3, 8, 9, 10, 11, 12, 14]) {
        const steps = WALK.match(/.!?/g), looks = { at: 0, dx: 0, dy: 0 };
        let failed = null, at = 0, ended = false;
        const w = walkers(fakeSdk({ me: { x: 3754, y: 3307 }, them: { id: 9558, index: 7, x: 3748, y: 3310 }, tick: (them, me) => {
            if (!them) return null;
            const off = Math.max(Math.abs(them.x - me.x), Math.abs(them.y - me.y));
            if (off <= 1 || off > 14) { failed ??= off <= 1 ? "ran into him" : "lost him"; return null; }
            if (looks.at && ++looks.at >= 7 && off <= 10 && looks.dx * (me.x - them.x) + looks.dy * (me.y - them.y) > 0) { failed ??= "seen at " + them.x + "," + them.y; return null; }
            if (looks.at && looks.at < 15) return them;
            looks.at = 0;
            if (at >= steps.length) { ended = true; return null; }
            const key = "qweasdzxc".indexOf(steps[at][0]), dx = key % 3 - 1, dy = 1 - Math.floor(key / 3);
            if (steps[at++][1]) Object.assign(looks, { at: 1, dx: -dx, dy: -dy });
            return { ...them, x: them.x + dx, y: them.y + dy };
        } }));
        await w.sdk.waitForTicks(late);
        await Q.tail({ sdk: w.sdk, ids: [9558], behind: 12 });
        assert.deepEqual([failed, ended], [null, true], "begun " + late + " ticks late, at step " + at);
    }
});

test("somebody led: walked, not run, with them beside it, and told to come on when they stop (live 2026-12-24: Twilight's Promise's drunk knight)", async () => {
    const H = require("../../../src/Helper.LivingPlayer.js"), Q = require("../../../src/Questing.LivingPlayer.js");
    const text = "Lead the knight to the fountain to the east. Whenever they stop following you, talk to them again.";
    const step = H.stepFor({ status: "in_progress", activeStep: { id: "DetailedQuestStep:1", text: [text], targets: [{ kind: "tile", x: 1757, y: 3068, plane: 0 }] } }, { questKey: "twilights_promise" });
    assert.deepEqual([step.do, step.lead], ["qh-walk", true]);
    let resting = false, n = 0, worst = 0;
    const w = walkers(fakeSdk({ me: { x: 1722, y: 3075 }, them: { id: 13393, index: 9, x: 1721, y: 3075, name: "Knight of Varlamore", interactingIndex: 1 }, tick: (them, me) => {
        if (++n === 12) resting = true;
        const off = Math.max(Math.abs(them.x - me.x), Math.abs(them.y - me.y)); worst = Math.max(worst, off);
        if (Math.max(Math.abs(them.x - 1757), Math.abs(them.y - 3068)) <= 2) return null;
        return resting || off <= 1 ? them : { ...them, x: them.x + Math.sign(me.x - them.x), y: them.y + Math.sign(me.y - them.y) };
    } }));
    let talks = 0;
    const out = await Q.lead({ sdk: w.sdk, to: { x: 1757, y: 3068 }, talk: async () => { talks++; resting = false; } });
    assert.equal(out.end, "gone", "at the fountain the scene takes over");
    assert.equal(talks, 1);
    assert.ok(worst <= 8, "never far ahead: " + worst);
    assert.ok(w.sent.every(s => s[2] === false), "never runs");
    assert.equal(await Q.lead({ sdk: walkers(fakeSdk({ me: { x: 1, y: 1 }, them: null, tick: () => null })).sdk, to: { x: 9, y: 9 }, talk: async () => {} }), null, "nobody follows: the plain walk");
});

test("Shades of Mort'ton: the temple is repaired by a click on its wall, where the guide only names the place", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    for (const text of ["Repair the temple north east of Mort'ton. Do this on World 377 to make it faster and easier.", "Keep repairing the temple until 20 sanctity."]) {
        const step = H.stepFor(H.toldOn({ status: "in_progress", activeStep: { id: "ConditionalStep:1", text: [text], targets: [{ kind: "tile", x: 3506, y: 3316, plane: 0 }] } }, "shades_of_mortton", { trail: [] }, { x: 3503, y: 3317, z: 0 }, () => 0, { has: () => true }), { questKey: "shades_of_mortton", here: { x: 3503, y: 3317, z: 0 } });
        assert.equal(step.do, "qh-loc", text);
        assert.ok(step.ids.includes(4068) && step.ids.includes(4078), "a wall at any state of repair");
        assert.deepEqual([step.at.x, step.at.y], [3506, 3318]);
    }
});

test("Land of the Goblins: back to the temple by the cave by the Fishing Guild, which the guide names without words", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const at = (text, here) => H.stepFor(H.toldOn({ status: "in_progress", activeStep: { id: "ConditionalStep:1", text: [text], targets: [] } }, "land_of_the_goblins", { trail: [] }, here, () => 0, { has: n => / dye$/.test(n) }), { questKey: "land_of_the_goblins", here, has: () => true });
    for (const text of ["Return to the goblin temple with all the dyes and some combat gear.", "Return to the goblin temple with some combat gear."]) {
        const step = at(text, { x: 3092, y: 3245, z: 0 });
        assert.deepEqual([step.do, step.ids, step.at.x, step.at.y], ["qh-loc", [2], 2624, 3393]);
    }
    assert.notEqual(at("Return to the goblin temple with some combat gear.", { x: 2590, y: 9830, z: 0 }).do, "qh-loc", "in the cave the guide goes on");
});

test("Land of the Goblins: in the cave with the potion, it is drunk and then the stairs are taken, though the guide keeps its first words", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const at = (goblin, bag, here = { x: 2620, y: 9797, z: 0 }) => H.stepFor(H.toldOn({ status: "in_progress", activeStep: { id: "ConditionalStep:1", text: ["Return to the goblin temple with all the dyes and some combat gear."], targets: [] } }, "land_of_the_goblins", { trail: [] }, here,
        id => (id === 13612 ? goblin : 0), { has: () => true, countId: id => bag[id] ?? 0 }), { questKey: "land_of_the_goblins", here, has: () => true });
    const drink = at(0, { 26585: 1 });
    assert.deepEqual([drink.do, drink.ids, drink.why], ["qh-item", [26585], "Drink the goblin potion."]);
    const down = at(1, { 26585: 1 });
    assert.deepEqual([down.do, down.ids, down.at.x, down.at.y], ["qh-loc", [43261], 2581, 9853]);
});

test("Land of the Goblins: with the last dose drunk, another potion is brewed before the temple (25 Dec: four bots, 800 tries each in the cave)", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const at = (bag, here = { x: 2620, y: 9797, z: 0 }, goblin = 0) => H.stepFor(H.toldOn({ status: "in_progress", activeStep: { id: "ConditionalStep:1", text: ["Return to the goblin temple with some combat gear."], targets: [] } }, "land_of_the_goblins", { trail: [] }, here,
        id => (id === 13612 ? goblin : 0), { has: n => (n === "Pharmakos berries" ? bag[26569] > 0 : n === "Toadflax potion (unf)" ? bag[3002] > 0 : false), countId: id => bag[id] ?? 0 }), { questKey: "land_of_the_goblins", here, has: n => (n === "Toadflax potion (unf)" ? bag[3002] > 0 : true) });
    for (const here of [{ x: 2620, y: 9797, z: 0 }, { x: 3164, y: 3487, z: 0 }]) {
        assert.match(JSON.stringify(at({}, here)), /Toadflax potion \(unf\)/);
        const pick = at({ 3002: 1 }, here);
        assert.deepEqual([pick.do, pick.ids, pick.at.x, pick.at.y], ["qh-loc", [43158], 2925, 3327]);
        assert.equal(at({ 3002: 1, 26569: 1 }, here).do, "qh-combine");
    }
    assert.equal(at({ 26583: 1 }).why, "Drink the goblin potion.");
    assert.deepEqual(at({ 26583: 1 }, { x: 3164, y: 3487, z: 0 }).ids, [2]);
    assert.deepEqual(at({}, undefined, 1).ids, [43261], "a goblin already");
    assert.doesNotMatch(JSON.stringify(at({}, { x: 3744, y: 4305, z: 0 })), /Toadflax|Pharmakos/, "in the temple");
});

test("the goblin a potion makes of it is confirmed in the window that opens (Hopespear's Will: drunk 168 times, never confirmed)", async () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    let open = [90, 739]; const pressed = [];
    const sdk = fakeSdk({ getInterfaces: () => open.map(groupId => ({ groupId })), clickComponent: (uid, option) => { pressed.push([uid >>> 16, uid & 0xffff, option]); open = [90]; }, waitForTicks: async () => {} });
    assert.equal((await Q.becomeGoblin({ sdk })).success, true);
    assert.deepEqual(pressed, [[739, 30, 1]]);
    assert.equal(await Q.becomeGoblin({ sdk }), null, "no window: nothing to do");
});

test("Making Friends with My Arm: past the tied rope the climb goes on, though the guide sends it back for another rope (four of four)", () => {
    const H = require("../../../src/Helper.LivingPlayer.js");
    const at = (x, y, text = "Search the wrecked boat for a rope.") => H.stepFor(H.toldOn({ status: "in_progress", activeStep: { id: "ObjectStep:1", kind: "ObjectStep", text: [text], targets: [{ kind: "object", id: 33195, ids: [33195], x: 2856, y: 3971, plane: 0 }] } }, "making_friends_with_my_arm", { trail: [] }, { x, y, z: 0 },
        id => (id === 6528 ? 41 : 0), { has: n => n !== "Rope" }), { questKey: "making_friends_with_my_arm", here: { x, y, z: 0 }, has: () => true });
    assert.deepEqual([[2855, 3964], [2853, 3961], [2858, 3961], [2858, 3958]].map(p => at(...p).ids[0]), [33328, 33190, 33191, 33192]);
    const talk = at(2857, 3954, "Board Larry's boat to Weiss.");
    assert.deepEqual([talk.do, talk.ids, talk.prefer], ["qh-npc", [8442], ["you only need to let my arm in, not me."]]);
    assert.equal(at(2851, 3966).ids[0], 33195, "on the shore the boat is searched");
});

// `streets`: the houses are there too, so the player gets nowhere but along his way (or a tile beside it).
async function alongCarl(streets, { text = "Follow Carl, hiding behind objects when he turns around.", key = "sins_of_the_father", start = [[3754, 3307], [3752, 3308], [3750, 3309]], way, quarter = false, most = 13, late = 0 } = {}) {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    // His corners; at those marked he stands for fifteen ticks and from the seventh sees ten tiles the way he came.
    const corners = way ?? [[3748, 3310], [3748, 3318, 1], [3748, 3319], [3747, 3320], [3747, 3322], [3746, 3323], [3746, 3324], [3742, 3328], [3734, 3328, 1], [3733, 3328], [3731, 3326], [3730, 3326], [3729, 3325], [3728, 3325], [3727, 3324], [3722, 3324], [3719, 3327], [3718, 3327], [3717, 3328],
        [3714, 3328, 1], [3711, 3328], [3707, 3324], [3704, 3324], [3702, 3322], [3702, 3319, 1], [3702, 3318], [3703, 3317], [3703, 3312], [3704, 3311], [3709, 3311], [3711, 3313], [3714, 3313], [3718, 3317], [3722, 3317, 1], [3730, 3317], [3732, 3315], [3732, 3313], [3733, 3312], [3733, 3309], [3732, 3308], [3729, 3308], [3728, 3307], [3728, 3302]];
    const route = [];
    corners.forEach(([x, y, look], i) => { let at = i ? corners[i - 1] : [x, y]; at = [at[0], at[1]]; if (!i) route.push({ x, y }); while (at[0] !== x || at[1] !== y) { at = [at[0] + Math.sign(x - at[0]), at[1] + Math.sign(y - at[1])]; route.push({ x: at[0], y: at[1] }); } if (look) route.at(-1).look = true; });
    const me = { x: start[0][0], y: start[0][1] }, carl = { id: 9558, index: 7, ...route[0] };
    let i = 0, looking = 0, ticks = 0, failed = null, to = null, run = false, clicked = null;
    const off = () => Math.max(Math.abs(me.x - carl.x), Math.abs(me.y - carl.y));
    const street = new Set(route.concat(start.map(([x, y]) => ({ x, y }))).flatMap(t => [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => (t.x + dx) + "," + (t.y + dy)))));
    // The next tile of the shortest way there on the streets, from there back to where it stands.
    const wayTo = goal => {
        const seen = new Set([goal.x + "," + goal.y]);
        for (let ring = [goal]; ring.length;) {
            const beside = ring.find(t => Math.max(Math.abs(t.x - me.x), Math.abs(t.y - me.y)) <= 1);
            if (beside) return ring.some(t => t.x === me.x && t.y === me.y) ? me : beside;
            const next = [];
            for (const t of ring) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const k = (t.x + dx) + "," + (t.y + dy); if (street.has(k) && !seen.has(k)) { seen.add(k); next.push({ x: t.x + dx, y: t.y + dy }); } }
            ring = next;
        }
        return me;
    };
    const tick = () => {
        ticks++;
        for (let s = 0; s < (run ? 2 : 1) && to; s++) { const next = streets ? wayTo(to) : { x: me.x + Math.sign(to.x - me.x), y: me.y + Math.sign(to.y - me.y) }; me.x = next.x; me.y = next.y; }
        if (clicked) { [to, run] = clicked; clicked = null; }
        const on = route[i], was = route[i - 1] ?? on;
        if (on.look && looking < 15) { const ahead = (was.x - on.x) * (me.x - carl.x) + (was.y - on.y) * (me.y - carl.y), aside = quarter ? Math.abs((was.x - on.x) * (me.y - carl.y) - (was.y - on.y) * (me.x - carl.x)) : 0; if (++looking >= 7 && off() <= 10 && ahead > aside) failed ??= "seen from " + off() + " at step " + i; }
        else if (i < route.length - 1) { looking = 0; i++; carl.x = route[i].x; carl.y = route[i].y; }
        if (ticks > 8 && off() > 14) failed ??= "lost at step " + i;
        if (off() <= 1) failed ??= "walked into him at step " + i;
    };
    const sdk = fakeSdk({ self: () => 0, location: () => ({ ...me, z: 0 }), getDialog: () => (i === route.length - 1 ? {} : null), getNearbyNpcs: () => [{ ...carl }], write: { walk: (x, y, r) => { clicked = [{ x, y }, r === true]; } }, waitForTicks: async n => { for (let k = 0; k < n; k++) tick(); } });
    if (late) await sdk.waitForTicks(late);
    let furthest = 0; const wait = sdk.waitForTicks; sdk.waitForTicks = async n => { await wait(n); furthest = Math.max(furthest, off()); };
    const H = require("../../../src/Helper.LivingPlayer.js");
    const step = H.stepFor({ status: "in_progress", activeStep: { id: "NpcStep:1", text: [text], targets: [{ id: 9558, x: route[0].x, y: route[0].y, plane: 0 }] } }, { questKey: key });
    const out = await Q.tail({ sdk, ids: [9558], behind: step.behind, narrow: step.narrow });
    assert.equal(failed, null);
    assert.equal(out.end, "talk");
    assert.ok(furthest <= most, "never further: " + furthest);
}
test("Carl's own way through Slepe, followed with a tick's delay on every click: never past fourteen tiles, never within ten when he looks back", () => alongCarl(false));
// Live 26 Dec: "You failed to stay close enough to Carl." at the same bend, 30 times a bot: he comes back round a block, near as the crow flies.
test("Carl's way with the houses between: where he doubles back round a block he is followed round it, not waited for", () => alongCarl(true));

// Live 27 Dec: 34 of 34 free bots failed it at his first look back: he sees ten tiles too (TSPS ChildrenOfTheSun TAIL_VIEW_RANGE), and they kept five behind.
for (const streets of [false, true]) for (const late of [0, 4, 8, 12, 16, 20, 24]) test("Children of the Sun's guard, who looks back five times on his way through Varrock, is followed out of his sight" + (streets ? ", between the houses" : "") + (late ? ", begun " + late + " ticks late" : ""), () => alongCarl(streets, { late,
    key: "children_of_the_sun", start: [[3226, 3428], [3227, 3429]], quarter: true, most: 14, // lost past fourteen
    text: "Follow the guard slowly behind them, hiding in the marked locations to avoid him spotting you. Do not let him get too far from you or you'll fail.",
    way: [[3228, 3430], [3236, 3430], [3237, 3429], [3239, 3429, 1], [3241, 3429], [3242, 3428], [3242, 3424], [3243, 3423], [3243, 3412, 1], [3243, 3410], [3242, 3409], [3242, 3402], [3241, 3401], [3239, 3401, 1], [3237, 3401], [3235, 3399],
        [3235, 3390], [3236, 3389], [3243, 3389, 1], [3248, 3389], [3249, 3390], [3249, 3396], [3250, 3397], [3253, 3397, 1], [3255, 3397], [3258, 3400], [3259, 3400]],
}));

test("Ghosts Ahoy: Robin's Runedraw is played, by the two totals on the board (four of four opened it, never drew, and lost by talking again)", async () => {
    const Q = require("../../../src/Questing.LivingPlayer.js");
    // Nothing drawn: draw. Far ahead with little left but the death rune: hold. Behind: there is no holding.
    assert.equal(Q.runedrawMove([], []), "draw");
    assert.equal(Q.runedrawMove([9, 8, 7, 6], [1, 2, 3, 4]), "hold");
    assert.equal(Q.runedrawMove([1, 2], [9, 8]), "draw");
    // The board as Runedraw.GhostsAhoy.js keeps it: Robin draws two ticks after a draw, five after a hold.
    const game = bag => {
        const mine = [], robins = [], pressed = []; let over = null, held = false, wait = 0, open = true;
        const sum = l => l.reduce((a, b) => a + b, 0), turn = () => !over && !held && mine.length === robins.length;
        const sdk = fakeSdk({ getInterfaces: () => (open ? [{ groupId: 9 }] : []), closeModal: () => { open = false; },
            getWidgetText: uid => ({ 27: mine.length ? String(sum(mine)) : "", 29: robins.length ? String(sum(robins)) : "", 28: over === "won" ? "You win!" : over ? "You lose!" : held ? "HELD" : turn() && mine.length ? "Your turn" : "" })[uid & 65535] ?? null,
            clickComponent: uid => { const c = uid & 65535; if (!turn()) return; pressed.push(c);
                if (c === 6) { if (sum(mine) > sum(robins)) { held = true; wait = 5; } return; }
                const r = bag.shift(); if (!r) over = "lost"; else { mine.push(r); wait = 2; } },
            waitForTicks: async n => { for (let i = 0; i < n; i++) if (wait > 0 && --wait === 0 && !over) { const r = bag.shift(); if (!r) over = "won"; else { robins.push(r); if (held) { if (sum(robins) > sum(mine)) over = "lost"; else wait = 2; } } } } });
        return { sdk, pressed, isOpen: () => open };
    };
    const won = game([5, 0]);
    assert.deepEqual([(await Q.playRunedraw(won)).message, won.isOpen()], ["won a game of Runedraw", false]);
    assert.deepEqual(won.pressed, [5]);
    const lost = game([9, 1, 0]);
    const said = (await Q.playRunedraw(lost)).message;
    assert.match(said, /^(won|lost) a game of Runedraw$/);
    assert.equal(lost.isOpen(), false);
    const shut = game([1]); shut.sdk.closeModal();
    assert.equal(await Q.playRunedraw(shut), null, "no board: nothing to do");
});

// Live 2026-12-24 (Monkey Madness I): "No route from (2772, 2794, 0) to (2778, 2802, 0)": the cell's door only offers Pick-lock, and a guard
// who comes to the wall and goes again sends back whoever he meets.
test("out of Marim's cell: the lock is picked as the guard goes away, and the way out keeps clear of both guards", async () => {
    const round = [[16, 2772, 2800], [17, 2772, 2799], [18, 2772, 2798], [19, 2772, 2797], [20, 2772, 2796], [30, 2771, 2796], [40, 2772, 2796], [50, 2772, 2797], [51, 2772, 2798], [52, 2772, 2799], [53, 2772, 2800], [54, 2772, 2801]];
    const duty = [[0, 2768, 2798], [2, 2769, 2798], [3, 2770, 2798], [4, 2770, 2799], [5, 2770, 2800], [6, 2771, 2801], [7, 2772, 2801], ...round, ...round.map(([t, x, y]) => [t + 48, x, y]), [112, 2771, 2801], [113, 2770, 2800], [114, 2770, 2799], [115, 2770, 2798], [116, 2769, 2798], [117, 2768, 2798], [118, 2767, 2799], [119, 2767, 2800]];
    const on = t => { let at = [2767, 2800]; for (const [from, x, y] of duty) if (from <= t) at = [x, y]; return at; };
    // The house's walls as the map has them (y, then x from 2760: can one step north, east). Live 2026-12-24: the way went through the wall by
    // the corridor's west end, so the walk led round by the guard's own way, into him, every time.
    const walls = new Map(`
        2806 ne ne ne ne ne ne ne ne ne ne ne n| ## ## ne ne ne ne ne ne
        2805 ne ne ne ne ne ne ne ne ne ne ne ne -e -e ne ne ne ne ne ne
        2804 ne ne ne n| -e -e -e -e -e -| ne ne ne ne ne ne ne ne ne ne
        2803 ne ne ne n| ne ne ne ne ne n| n| ## ne ne ne ne ne ne ne ne
        2802 ne ne ne n| ne ne ne ne ne n| -e -e -e -| -e -e -| ne ne ne
        2801 ne -e -e n| ## ## ne ne ne n| ne ne ne n| ne ne n| ne ne ne
        2800 ne ne ne n| ## ## ne ne ne n| ne n| ne n| ne ne n| ne ne ne
        2799 ## ## ne ne -e -e -e ne ne ne ne n| ne n| -e -e -| ne ne ne
        2798 ## ## ne ne ne ne ne ne ne ne ne n| ne n| ne ne n| ne ne ne
        2797 -e -e ne ne ne n| -e -e -e -e -e -e ne n| -e -e -| ne ne ne
        2796 ne ne ne ne ne n| ne ne ne ne ne ne ne n| ne ne n| ne ne ne`.trim().split("\n").flatMap(line => { const [y, ...cells] = line.trim().split(/ +/); return cells.map((c, i) => [(2760 + i) + "," + y, c]); }));
    const cell = (x, y) => walls.get(x + "," + y) ?? "ne", free1 = (x, y) => cell(x, y) !== "##";
    const straight = (x, y, dx, dy) => free1(x + dx, y + dy) && (dy ? cell(x, Math.min(y, y + dy))[0] === "n" : cell(Math.min(x, x + dx), y)[1] === "e");
    const steps = (x, y, dx, dy) => dx && dy ? straight(x, y, dx, 0) && straight(x + dx, y, 0, dy) && straight(x, y, 0, dy) && straight(x, y + dy, dx, 0) : straight(x, y, dx, dy);
    const route = (from, to) => { const seen = new Map([[from.x + "," + from.y, null]]), line = [from];
        for (const t of line) { if (t.x === to.x && t.y === to.y) { const way = []; for (let k = t; k; k = seen.get(k.x + "," + k.y)) way.unshift(k); return way.slice(1); }
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) { const n = { x: t.x + dx, y: t.y + dy }, k = n.x + "," + n.y; if (n.x < 2760 || n.x > 2779 || n.y < 2796 || n.y > 2806 || seen.has(k) || !steps(t.x, t.y, dx, dy)) continue; seen.set(k, t); line.push(n); } }
        return []; };
    let punches = 0, escapes = 0;
    for (let start = 0; start < 126; start += 7) for (const luck of [0, 1]) {
        let me = { x: 2776, y: 2793, z: 0 }, target = null, tick = start, picking = 0, fails = luck, gone = 0;
        const inCell = () => me.x >= 2770 && me.x <= 2777 && me.y >= 2792 && me.y <= 2795;
        const guards = () => { const t = tick % 252, a = on(t < 126 ? t : 125), b = on(t >= 126 ? t - 126 : 125); return [{ id: 5247, name: "Trefaji", x: a[0], y: a[1], z: 0 }, { id: 5248, name: "Aberab", x: b[0], y: b[1], z: 0 }]; };
        const go = () => { if (!target) return; if (inCell()) { me = { ...me, ...target }; return; } const way = route(me, target).slice(0, 2); if (way.length) me = { ...me, ...way.at(-1) }; };
        const sdk = fakeSdk({ self: () => 1, location: () => ({ ...me }), getChat: () => [], getNearbyNpcs: () => guards(),
            getNearbyLocs: () => [{ id: 4800, name: "Jail Door", x: 2774, y: 2796, options: ["Pick-lock"] }, { id: 4799, name: "Jail Door", x: 2771, y: 2795, options: ["Pick-lock"] }],
            write: { walk: (x, y) => { target = { x, y }; }, interactLoc: () => assert.fail("by the actions") },
            waitForTicks: async n => { for (let i = 0; i < n; i++) { assert.ok(++tick < start + 1500, "goes on for ever"); go();
                if (picking && --picking === 0) { if (fails-- > 0) continue; me = { x: 2771, y: 2796, z: 0 }; target = null; }
                if (!inCell() && !picking && guards().some(g => Math.max(Math.abs(g.x - me.x), Math.abs(g.y - me.y)) <= 1)) { punches++; me = { x: 2772, y: 2794, z: 0 }; target = null; } } } });
        const actions = fakeSdk({ interactLoc: async (l, option) => { assert.deepEqual([l.x, l.y, option], [2771, 2795, "Pick-lock"], "his own cell's door"); target = null; me = { x: 2771, y: 2795, z: 0 }; picking = 5; return { success: true }; } });
        const step = { do: "qh-watch", quest: "monkey_madness_i", at: { x: 2779, y: 2802, z: 0 }, why: "Wait for the gorilla guard to start going away from the prison cell, then sneak out and go to the north side of the prison." };
        const got = await S.breakJail({ sdk, actions, step: luck ? step : { do: "recover", from: "grave", tile: { x: 2781, y: 2780, z: 0 } } });
        assert.equal(got, "out of the cell", JSON.stringify({ start, luck, me })); escapes++; assert.ok(me.x <= 2763 || me.y >= 2805, JSON.stringify(me));
    }
    assert.ok(punches <= escapes / 4, punches + " blows in " + escapes);
    const free = fakeSdk({ self: () => 1, location: () => ({ x: 2721, y: 2750, z: 0 }) });
    assert.equal(await S.breakJail({ sdk: free, actions: {}, step: { quest: "monkey_madness_i", why: "sneak out" } }), null, "not in the cell");
    const plugin = require("./fixtures/source.cjs").source();
    assert.match(plugin, /Sneaking\.breakJail\(\{ sdk, actions, step, edible \}\)/);
});

// Live 2026-12-25 (Monkey Madness I): shot down on its way to its gravestone or to the valley, it woke in the cell and gave its gear up after three
// "No route from (2776, 2794, 0)": only the guide's own "sneak out" step picked the lock.
test("a walk that starts or ends up in Marim's cell gets out of it first, whatever it is for", async () => {
    const jail = { x: 2776, y: 2794, z: 0 }, free = { x: 2760, y: 2805, z: 0 };
    let me = jail, walks = 0;
    const sdk = fakeSdk({ self: () => 1, location: () => ({ ...me }) });
    const out = async () => { if (me !== jail) return null; me = free; return "out of the cell"; };
    const walk = async () => { walks++; return me === jail ? "failed: No route from (2776, 2794, 0) to (2781, 2780, 0)" : "ok"; };
    assert.deepEqual(await S.walkFromJail({ sdk, walk, out }), "ok");
    assert.equal(walks, 1, "out before it walks");
    // Knocked out on the way: out, and on it goes.
    me = free; walks = 0;
    const shot = async () => { if (walks++ === 0) { me = jail; return "failed: No route from (2776, 2794, 0) to (2721, 2749, 0)"; } return me === jail ? "failed" : "ok"; };
    assert.deepEqual([await S.walkFromJail({ sdk, walk: shot, out }), walks], ["ok", 2]);
    // Anywhere else a failed walk stays one failed walk.
    me = free; walks = 0;
    assert.deepEqual([await S.walkFromJail({ sdk, walk: async () => { walks++; return "failed: No route"; }, out }), walks], ["failed: No route", 1]);
    // Never out: it says so instead of asking for ever.
    me = jail; walks = 0;
    assert.match(await S.walkFromJail({ sdk, walk, out: async () => "still in the cell" }), /^failed/);
    assert.ok(walks <= 1);
    const plugin = require("./fixtures/source.cjs").source();
    assert.match(plugin, /Sneaking\.walkFromJail\(/);
});

// Live 2026-12-26 (Monkey Madness I): a spider and an archer behind the wall had it "leaving" its cell, which stops every other click: 27 minutes at a
// time beside a lock it never picked.
test("in Marim's prison nothing makes it leave but the lock", () => {
    for (const [x, y] of [[2772, 2793], [2776, 2794], [2771, 2796], [2769, 2797], [2762, 2798], [2760, 2805]]) assert.equal(S.jailed({ x, y, z: 0 }), true, x + "," + y);
    for (const t of [{ x: 2772, y: 2793, z: 1 }, { x: 2779, y: 2802, z: 0 }, { x: 2721, y: 2750, z: 0 }, {}, null]) assert.equal(S.jailed(t), false, JSON.stringify(t));
    const plugin = require("./fixtures/source.cjs").source();
    assert.match(plugin, /if \(Sneaking\.jailed\(me\)\) \{ danger\.flee = null; continue; \}\s+if \(danger\.flee\) continue;/, "before any danger counts");
});
