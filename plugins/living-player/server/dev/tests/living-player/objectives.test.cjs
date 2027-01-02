"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const World = require("../../../src/World.LivingPlayer.js");
const O = require("../../../src/Objectives.LivingPlayer.js");
const R = require("../../../src/Registry.LivingPlayer.js");
const Questing = require("../../../src/Questing.LivingPlayer.js");

const fixture = require("./fixtures/world.json");
const world = World.fake(fixture);

test("quests, diary tiers and shops are discovered from what the SDK lists, with stable keys", () => {
    const q = O.quests(world, { playable: Object.values(Questing.QUESTS).map(x => x.name) });
    assert.equal(q.length, fixture.quests.length);
    assert.equal(new Set(q.map(x => x.key)).size, q.length, "keys are unique");
    const druidic = q.find(x => x.key === "quest:druidic ritual");
    assert.deepEqual([druidic.stage, druidic.start], ["executable", "Kaqemeex"], "a walkthrough is registered (Questing.QUESTS.druidic_ritual)");
    assert.equal(q.filter(x => x.stage === "executable").length, Object.keys(Questing.QUESTS).length);
    const d = O.diaries(world), s = O.shops(world);
    assert.deepEqual([d.length, d.reduce((n, x) => n + x.tasks.length, 0)], [48, 492]);
    assert.ok(s.length > 100 && s.every(x => x.key.startsWith("shop:")));
});

test("a quest listing alone supplies no walkthrough: discovered, zero execution, ranked by what starts from it", () => {
    const gaps = O.questGaps(O.quests(world, { playable: [] }));
    assert.ok(gaps.every(g => g.needs.startsWith("walkthrough:")));
    assert.ok(gaps[0].unlocks >= gaps.at(-1).unlocks);
});

test("diary tasks are classified by mechanic; the Lumbridge oak task needs chop and burn, both executable in the registry", () => {
    const reg = R.forWorld(world), executable = new Set(reg.methods.filter(m => m.stage === "executable").map(m => m.capability));
    const d = O.diaries(world), task = d.flatMap(x => x.tasks).find(t => /oak logs/i.test(t.text) && /burn|light/i.test(t.text));
    assert.ok(task, "the oak task exists");
    assert.deepEqual(task.mechanics.sort(), ["burn", "chop"]);
    const c = O.taskCoverage(d, executable);
    assert.equal(c.tasks, 492);
    assert.ok(c.byMechanic.chop.playable && c.byMechanic.burn.playable);
    assert.ok(c.playableNow > 0 && c.playableNow < c.tasks);
    assert.ok(c.unclassified < c.tasks, "some tasks name no mechanic and stay unclassified, not guessed");
});

test("two accounts: quest states differ, definitions do not", () => {
    const a = World.fake({ ...fixture, quests: fixture.quests.map(q => ({ ...q, state: q.name === "Cook's Assistant" ? "complete" : "not_started" })) });
    const b = World.fake(fixture);
    assert.equal(a.quests().find(q => q.name === "Cook's Assistant").state, "complete");
    assert.equal(b.quests().find(q => q.name === "Cook's Assistant").state, "not_started");
    assert.deepEqual(O.quests(a).map(x => x.key), O.quests(b).map(x => x.key));
});

test("the Lumbridge oak diary task: an axe first, an oak inside Lumbridge's square, then the logs burnt there (TSPS counts both in it)", () => {
    const row = O.DIARY_TASKS.find(r => r.key === "diary:lumbridge:easy:oak");
    const here = { x: 3222, y: 3218, z: 0 }, levels = { woodcutting: 15, firemaking: 15 };
    const tools = n => ["bronze axe", "tinderbox"].includes(n.toLowerCase());
    const chop = O.diaryStep(row, { world, here, levels, hasTool: tools });
    assert.deepStrictEqual([chop.do, chop.method, chop.option, chop.products], ["gather", "oak", "Chop down", ["Oak logs"]]);
    assert.ok(O.inBox(chop.area, row.box), JSON.stringify(chop.area));
    const away = { x: 3100, y: 3100, z: 0 };
    const burn = O.diaryStep(row, { world, here: away, levels, hasTool: tools, has: n => n === "Oak logs", chopped: true });
    assert.deepStrictEqual([burn.do, burn.logs, O.inBox(burn.at, row.box)], ["burn", ["Oak logs"], true]);
    assert.strictEqual(O.diaryStep(row, { world, here, levels, hasTool: tools, has: n => n === "Oak logs", chopped: true }).at, null, "already in the place: burns where it stands");
    assert.strictEqual(O.diaryStep(row, { world, here, levels, hasTool: tools, has: n => n === "Oak logs", chopped: false }).do, "gather", "logs cut elsewhere do not count");
    assert.deepStrictEqual(O.diaryStep(row, { world, here, levels, hasTool: () => false, getItem: n => /felling/i.test(n) ? null : { do: "fetch", item: n } }), { do: "fetch", item: "Bronze axe" });
    assert.strictEqual(O.diaryStep(row, { world, here, levels: { woodcutting: 14, firemaking: 15 } }).why, "needs woodcutting 15 and firemaking 15");
});

test("a pinned diary task it lacks a level for names the skill to train first (never granted)", () => {
    const row = O.DIARY_TASKS.find(r => r.key === "diary:lumbridge:easy:oak");
    assert.deepStrictEqual(O.diaryGap(row, { world, levels: { woodcutting: 35, firemaking: 1 } }), { skill: "firemaking", level: 15 });
    assert.deepStrictEqual(O.diaryGap(row, { world, levels: { woodcutting: 1, firemaking: 1 } }), { skill: "woodcutting", level: 15 });
    assert.strictEqual(O.diaryGap(row, { world, levels: { woodcutting: 15, firemaking: 15 } }), null);
});

test("a diary task's needs come from TSPS's methods, and the tab's done count says when the game counted it", () => {
    const row = O.DIARY_TASKS.find(r => r.key === "diary:lumbridge:easy:oak");
    assert.deepStrictEqual(O.diaryNeeds(row, world), [{ skill: "woodcutting", level: 15 }, { skill: "firemaking", level: 15 }]);
    const states = [{ diary: "lumbridge", name: "Lumbridge & Draynor", tier: "easy", done: 3, total: 12 }, { diary: "lumbridge", name: "Lumbridge & Draynor", tier: "medium", done: 0 }];
    assert.strictEqual(O.diaryCount(states, row), 3);
    assert.strictEqual(O.diaryCount([], row), null);
});

test("the player entry plays the diary task its ambition has ready, and remembers it once the tab counted it", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /diaries: Objectives\.DIARY_TASKS\.map\(r => \(\{ key: r\.key, needs: Objectives\.diaryNeeds\(r, world\), done: Boolean\(life\?\.diaryDone\?\.\[r\.key\]\) \|\| Objectives\.diaryAside\(life\?\.diaryStuck, r\.key, Date\.now\(\)\) \}\)\)/);
    assert.match(src, /DIARY_TASKS\.find\(r => r\.key === \(params\.diary \|\| \(asked \? null : planned\?\.diaryReady\)\) && !life\?\.diaryDone\?\.\[r\.key\] && \(r\.key === params\.diary \|\| !Objectives\.diaryAside\(/);
    assert.match(src, /diaryDone: step\.diary\?\.counted && step\.step\?\.diary/);
});

test("diary rows are data: iron in Al Kharid's and Varrock's mines (TSPS's areas), browsing Thessalia's and Sarah's shops", () => {
    const row = k => O.DIARY_TASKS.find(r => r.key === k);
    const pick = ["Bronze pickaxe"].map(s => s.toLowerCase());
    const ctx = { world, here: { x: 3222, y: 3218, z: 0 }, levels: { mining: 15 }, hasTool: n => pick.includes(n.toLowerCase()) };
    const ak = O.diaryStep(row("diary:lumbridge:easy:iron"), ctx);
    assert.deepStrictEqual([ak.do, ak.method, ak.option, ak.products], ["gather", "Iron rocks", "Mine", ["Iron ore"]]);
    assert.ok(O.inBox(ak.area, row("diary:lumbridge:easy:iron").box), JSON.stringify(ak.area));
    const va = O.diaryStep(row("diary:varrock:easy:iron"), ctx);
    assert.ok(O.inBox(va.area, row("diary:varrock:easy:iron").box), JSON.stringify(va.area));
    assert.deepStrictEqual(O.diaryNeeds(row("diary:varrock:easy:iron"), world), [{ skill: "mining", level: 15 }]);
    assert.strictEqual(O.diaryStep(row("diary:varrock:easy:iron"), { ...ctx, levels: { mining: 14 } }).why, "needs mining 15");
    const browse = O.diaryStep(row("diary:varrock:easy:thessalia"), { ...ctx, shopKeepers: shop => shop === "Thessalia's Fine Clothes." ? ["Thessalia"] : [] });
    assert.deepStrictEqual([browse.do, browse.shop, browse.keepers], ["browse", "Thessalia's Fine Clothes.", ["Thessalia"]]);
    assert.deepStrictEqual(O.diaryNeeds(row("diary:falador:easy:sarah"), world), [], "browsing needs no level");
    // Phases: once it holds the oak logs it cut there, it burns; without them (banked) it cuts again.
    const oak = row("diary:lumbridge:easy:oak"), tools = n => ["bronze axe", "tinderbox"].includes(n.toLowerCase());
    const lv = { woodcutting: 15, firemaking: 15 };
    assert.strictEqual(O.diaryStep(oak, { ...ctx, levels: lv, hasTool: tools, phase: 1, has: n => n === "Oak logs" }).do, "burn");
    assert.strictEqual(O.diaryStep(oak, { ...ctx, levels: lv, hasTool: tools, phase: 1, has: () => false }).do, "gather");
});

test("a diary task that fails three cycles running is set aside, and a settled cycle clears it", () => {
    const O = require("../../../src/Objectives.LivingPlayer.js");
    const key = "diary:varrock:easy:thessalia";
    let stuck = {};
    for (let i = 0; i < O.ASIDE_FAILS; i++) {
        assert.equal(O.diaryAside(stuck, key, 1000), false);
        stuck = O.diaryStuckAfter(stuck, key, { counted: false, settled: false }, 1000);
    }
    assert.equal(O.diaryAside(stuck, key, 1000), true);
    assert.equal(O.diaryAside(stuck, key, 1000 + 7 * 3600000), false, "set aside for six hours only");
    assert.deepEqual(O.diaryStuckAfter(stuck, key, { counted: false, settled: true }, 2000), {});
    assert.deepEqual(O.diaryStuckAfter(stuck, key, { counted: true, settled: false }, 2000), {});
});

test("three more diary tasks are data rows over the same actions: willows in Draynor, a dying tree in the Lumber Yard, willows chopped and burnt in Taverley", () => {
    // Dying trees at the Lumber Yard and willows in the Draynor square as the live map places them (objectSites, 2026-12-18); the fixture predates them.
    const w = World.fake({ ...fixture, sites: { ...fixture.sites, "Dying tree": [[3295, 3514], [3296, 3503], [3308, 3495], [3200, 3200]].map(([x, y]) => ({ name: "Dying tree", x, y, z: 0 })), "Willow tree": [...(fixture.sites["Willow tree"] ?? []), ...[[3087, 3231], [3085, 3235], [3083, 3237], [3088, 3227], [3088, 3234]].map(([x, y]) => ({ name: "Willow tree", x, y, z: 0 }))] } });
    const levels = { woodcutting: 35, firemaking: 35 }, tools = n => ["bronze axe", "tinderbox"].includes(n.toLowerCase());
    const row = k => O.DIARY_TASKS.find(r => r.key === k);
    // Each row's text is a task the diary tab lists.
    const listed = JSON.stringify(fixture.diaries);
    for (const k of ["diary:lumbridge:medium:willow", "diary:varrock:easy:dying-tree", "diary:falador:medium:willow"]) assert.ok(row(k).text.test(listed), k);
    const willow = O.diaryStep(row("diary:lumbridge:medium:willow"), { world: w, here: { x: 3222, y: 3218, z: 0 }, levels, hasTool: tools });
    assert.deepStrictEqual([willow.do, willow.method, O.inBox(willow.area, row("diary:lumbridge:medium:willow").box)], ["gather", "willow", true]);
    const dying = O.diaryStep(row("diary:varrock:easy:dying-tree"), { world: w, here: { x: 3210, y: 3420, z: 0 }, levels, hasTool: tools });
    assert.deepStrictEqual([dying.do, dying.target, dying.targets], ["gather", "Dying tree", ["Dying tree"]], "only the dying tree, not any normal tree");
    assert.ok(O.inBox(dying.area, row("diary:varrock:easy:dying-tree").box), JSON.stringify(dying.area));
    const taverley = row("diary:falador:medium:willow");
    assert.deepStrictEqual(O.diaryNeeds(taverley, w), [{ skill: "woodcutting", level: 30 }, { skill: "firemaking", level: 30 }]);
    const burn = O.diaryStep(taverley, { world: w, here: { x: 3000, y: 3400, z: 0 }, levels, hasTool: tools, has: n => n === "Willow logs", phase: 1 });
    assert.deepStrictEqual([burn.do, burn.logs, O.inBox(burn.at, taverley.box)], ["burn", ["Willow logs"], true]);
    assert.strictEqual(O.diaryStep(taverley, { world: w, here: { x: 3000, y: 3400, z: 0 }, levels: { woodcutting: 29, firemaking: 35 } }).why, "needs woodcutting 30 and firemaking 30");
});

test("the diary journal's struck-through lines say which rows are done, a task wrapped over two lines too", () => {
    // As TSPS Journal.AchievementDiaries writes it: headers coloured, a done task's lines each start <str>, an open one <col=000000>.
    const lines = [
        "<col=ffff00>Lumbridge & Draynor", "<col=ffff00>Easy",
        "<str>Chop and burn some oak logs in", "<str>Lumbridge.",
        "<col=000000>Mine some iron ore at the Al Kharid mine.",
        "<str>Chop some willow logs in Draynor Village.",
        "<str>",
        "<col=ffff00>Medium",
    ];
    assert.deepStrictEqual(O.journalDone(lines).sort(), ["diary:lumbridge:easy:oak", "diary:lumbridge:medium:willow"]);
    assert.deepStrictEqual(O.journalDone([]), []);
    assert.deepStrictEqual(O.journalDone(["<col=000000>Chop some willow logs in Draynor Village."]), [], "not struck, not done");
});

test("a journal is read up to its line count (varp 334), not into the lines a longer journal left behind", async () => {
    const { readJournals } = require("./fixtures/source.cjs").player();
    // Every diary the tab lists, in its order. Lumbridge's journal (read before Falador's) is longer: its last line, struck, stays
    // at a place past Falador's count.
    const order = ["Karamja", "Ardougne", "Falador", "Fremennik", "Kandarin", "Desert", "Lumbridge & Draynor", "Morytania", "Varrock", "Wilderness", "Western Provinces", "Kourend & Kebos"];
    const journals = {
        "Lumbridge & Draynor": ["Lumbridge & Draynor Diary", "", "x", "x", "x", "<str>Browse Sarah's Farm Shop.</str>"],
        Falador: ["Falador Diary", "", "<col=000000>Browse Sarah's Farm Shop."],
    };
    const text = new Map(); let open = null, varp = 0;
    const sdk = fakeSdk({
        diaryStates: () => order.map((name, diary) => ({ diary, name })),
        clickComponentWithOption: (_c, _o, slot) => {
            open = order[slot]; const lines = journals[open] ?? [open + " Diary"];
            text.set((741 << 16) | 2, lines[0]); lines.slice(1).forEach((l, i) => text.set((741 << 16) | (4 + i), l)); varp = lines.length - 1;
        },
        waitForTicks: async () => {}, getVarp: id => (id === 334 ? varp : 0),
        getWidgetText: c => text.get(c) ?? null, isInterfaceOpen: () => true, clickComponent: () => {},
    });
    const done = await readJournals(sdk);
    // Falador's own line is not struck: Lumbridge's leftover struck line past Falador's count must not count for it.
    assert.ok(!done.some(k => k.startsWith("diary:falador:")), JSON.stringify(done));
});

test("each run reads the diary journals once before choosing, and keeps what they show done", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /async function readJournals\(sdk\)/);
    assert.match(src, /readJournals\(sdk\)\.catch\(\(\) => \[\]\)[\s\S]{0,400}diaryDone: \{ \.\.\.\(life\?\.diaryDone \?\? \{\}\)/);
});

test("diary lap tasks: one lap of the course the task names, its level from the course's method (Draynor 1, Al Kharid 20)", () => {
    const O = require("../../../src/Objectives.LivingPlayer.js");
    const W = require("../../../src/World.LivingPlayer.js");
    const lap = (name, course, level) => ({ name, kind: "lap", skill: "agility", level, xp: null, tools: [], inputs: [], outputs: [], at: { course } });
    const world = W.fake({ methods: { agility: [lap("Draynor Village Rooftop", "draynor", 1), lap("Al Kharid Rooftop", "alkharid", 20)] },
        courses: [{ key: "draynor", name: "Draynor Village Rooftop", level: 1, obstacles: [{ index: 1, objects: [11404] }, { index: 2, objects: [11405] }] }],
        starts: { draynor: { x: 3103, y: 3279, z: 0 } } });
    const draynor = O.DIARY_TASKS.find(r => r.key === "diary:lumbridge:easy:draynor-lap"), alkharid = O.DIARY_TASKS.find(r => r.key === "diary:lumbridge:medium:alkharid-lap");
    // The task text as the diary lists it (achievement-diaries.json) is the row's.
    assert.match("Complete a lap of the Draynor Village agility course.", draynor.text);
    assert.deepEqual(O.diaryNeeds(draynor, world), [{ skill: "agility", level: 1 }]);
    assert.deepEqual(O.diaryNeeds(alkharid, world), [{ skill: "agility", level: 20 }]);
    const step = O.diaryStep(draynor, { world, here: { x: 3222, y: 3218, z: 0 }, levels: { agility: 1 } });
    assert.deepEqual([step.do, step.course, step.laps, step.area.x, step.area.y, step.obstacles], ["lap", "draynor", 1, 3103, 3279, [[11404], [11405]]]);
    assert.match(O.diaryStep(alkharid, { world, here: { x: 3222, y: 3218, z: 0 }, levels: { agility: 5 } }).why, /needs agility 20/);
    assert.match(O.diaryStep(alkharid, { world, here: { x: 3222, y: 3218, z: 0 }, levels: { agility: 25 } }).why, /no start known/);
    // On the roofs already (logged in mid-lap; live: Tamsin idled there on "no start known"): the lap carries on from the obstacle in view.
    const roof = { x: 3101, y: 3274, z: 3 };
    const nearby = [{ id: 11405, x: 3102, y: 3268, z: 3 }, { id: 11404, x: 3103, y: 3279, z: 0 }];
    const resumed = O.diaryStep(draynor, { world: W.fake({ ...{ methods: { agility: [lap("Draynor Village Rooftop", "draynor", 1)] } }, courses: world.courses(), starts: {} }), here: roof, levels: { agility: 1 }, nearby });
    assert.deepEqual([resumed.do, resumed.resumeAt, resumed.laps, resumed.area.z], ["lap", 1, 1, 3]);
    // The lap executor stops after the laps a diary task needs.
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Agility\.runLaps\(step, \{/, "runLaps stops at step.laps (agility.test)");
});

test("every diary task row names the diary and tier the game's tab lists it under (live: Draynor willow is a medium task, read as easy)", () => {
    const tab = require("./fixtures/diary-tab.json").tasks;
    for (const r of O.DIARY_TASKS) {
        const hit = tab.filter(t => r.text.test(t.text));
        assert.ok(hit.length > 0, r.key + ": no task on the tab matches");
        assert.ok(hit.some(t => t.diary === r.diary && t.tier === r.tier), r.key + " is " + hit.map(t => t.tier + " " + t.diary).join(", "));
        assert.ok(r.key.startsWith("diary:") && r.key.split(":")[2] === r.tier, r.key + ": the key's tier is " + r.tier);
    }
});

// Repair brief, hardcoded values: the diary journal's widgets. A journal that did not open leaves the text of the last one read.
test("a diary journal that does not open, or opens on another diary, marks nothing done; a slow one is waited for", async () => {
    const { readJournals } = require("./fixtures/source.cjs").player();
    const line = "<str>Browse Sarah's Farm Shop.</str>";
    const read = async ({ opens = true, title = "Falador Diary", late = 0 }) => {
        let ticks = 0, asked = false, clicks = 0;
        const shown = () => asked && opens && ticks >= late;
        const sdk = fakeSdk({
            diaryStates: () => [{ diary: 0, name: "Falador" }], clickComponentWithOption: () => { asked = true; ticks = 0; }, clickComponent: () => { clicks += 1; asked = false; },
            waitForTicks: async n => { ticks += n; }, getVarp: id => (id === 334 ? 2 : 0), isInterfaceOpen: id => id === 741 && shown(),
            getWidgetText: c => (opens && !shown() ? null : c === ((741 << 16) | 2) ? title : c === ((741 << 16) | 5) ? line : ""),
        });
        return { done: (await readJournals(sdk)).filter(k => k.startsWith("diary:falador:")), clicks };
    };
    const good = await read({});
    assert.ok(good.done.length === 1 && good.clicks === 1, JSON.stringify(good));
    assert.deepStrictEqual(await read({ opens: false }), { done: [], clicks: 0 }, "an old read of the same diary is still in the widgets");
    assert.deepStrictEqual((await read({ title: "Varrock Diary" })).done, []);
    assert.deepStrictEqual((await read({ late: 4 })).done, good.done, "four ticks late");
});
