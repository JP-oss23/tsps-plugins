const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const Agility = require("../../../src/Agility.LivingPlayer.js");
const Registry = require("../../../src/Registry.LivingPlayer.js");
const World = require("../../../src/World.LivingPlayer.js");
const Places = require("../../../src/Places.LivingPlayer.js");

// The SDK's rows and courses as the probe read them live (2026-12-18): `lap` methods with `at.course`, courses with ordered obstacle ids.
const lap = (name, course, level) => ({ name, kind: "lap", skill: "agility", level, xp: null, tools: [], inputs: [], outputs: [], at: { course } });
const COURSES = [
    { key: "draynor", name: "Draynor Village Rooftop", level: 1, obstacles: [11404, 11405, 11406, 11430, 11630, 11631, 11632].map((id, i) => ({ index: i + 1, objects: [id] })) },
    { key: "alkharid", name: "Al Kharid Rooftop", level: 20, obstacles: [{ index: 1, objects: [11633] }, { index: 2, objects: [14398] }] },
    { key: "gnome", name: "Gnome Stronghold Agility", level: 1, obstacles: [{ index: 1, objects: [23145] }, { index: 7, objects: [23138] }, { index: 7, objects: [23139] }] },
    { key: "wilderness", name: "Wilderness Agility", level: 49, obstacles: [{ index: 1, objects: [23137] }] },
];
const STARTS = { draynor: { x: 3103, y: 3279, z: 0 }, alkharid: { x: 3273, y: 3195, z: 0 }, wilderness: { x: 3004, y: 3937, z: 0 } };
const world = World.fake({ methods: { agility: [lap("Draynor Village Rooftop", "draynor", 1), lap("Al Kharid Rooftop", "alkharid", 20), lap("Gnome Stronghold Agility", "gnome", 1), lap("Wilderness Agility", "wilderness", 49)] }, courses: COURSES, starts: STARTS });
const registry = Registry.build(world, { skills: ["agility"] });
const lumbridge = { x: 3222, y: 3218, z: 0 };
const ask = (extra = {}) => Agility.next({ registry, courses: world.courses(), startOf: c => world.courseStart(c), here: lumbridge, ...extra });

test("an Agility lap binds to the agility:lap capability: executable, exact and in the chooser (live-proven 2026-12-18)", () => {
    const m = registry.methods.find(r => r.name === "Draynor Village Rooftop");
    assert.equal(m.stage, "executable");
    assert.equal(m.capability, "agility:lap");
    assert.equal(m.exact, true);
    assert.equal(m.chooses, true);
    assert.ok(Registry.activities(registry).includes("agility"), "the chooser can pick Agility");
});

test("the obstacles run in index order, alternatives of one index merged (the Gnome course's two pipes)", () => {
    assert.deepEqual(Agility.groups(COURSES[2].obstacles), [[23145], [23138, 23139]]);
    assert.deepEqual(Agility.groups(COURSES[0].obstacles).map(g => g[0]), [11404, 11405, 11406, 11430, 11630, 11631, 11632]);
});

test("the next obstacle is the nearest one in view on its own floor", () => {
    const locs = [{ id: 11405, x: 3098, y: 3277, z: 3 }, { id: 11405, x: 3090, y: 3277, z: 3 }, { id: 11405, x: 3098, y: 3278, z: 0 }, { id: 11406, x: 3092, y: 3276, z: 3 }];
    assert.deepEqual(Agility.obstacleIn(locs, [11405], { x: 3099, y: 3277, z: 3 }), locs[0]);
    assert.equal(Agility.obstacleIn(locs, [11430], { x: 3099, y: 3277, z: 3 }), null, "not in view: it fell or lost the way");
});

test("an obstacle is over when the player has moved and stands still, not on XP alone (live: the wall's XP came before the climb)", () => {
    assert.equal(Agility.obstacleDone({ moved: false, still: 9, xp: 5 }), false, "XP before the move");
    assert.equal(Agility.obstacleDone({ moved: true, still: 2, xp: 7 }), true);
    assert.equal(Agility.obstacleDone({ moved: true, still: 2, xp: 0 }), false);
    assert.equal(Agility.obstacleDone({ moved: true, still: 4, xp: 0 }), true, "the first tightrope gives no XP");
});

test("it runs the hardest course its level allows that it can reach; a pin, the level, its health and the Wilderness decide", () => {
    const one = ask({ level: 1 });
    assert.equal(one.do, "lap");
    assert.equal(one.course, "draynor", "the Gnome course has no known start, so it is not chosen");
    assert.deepEqual(one.area, { name: "Draynor Village Rooftop", x: 3103, y: 3279, z: 0 });
    assert.equal(one.obstacles.length, 7);
    assert.equal(ask({ level: 25 }).course, "alkharid");
    assert.equal(ask({ level: 25, pin: "Draynor Village Rooftop" }).course, "draynor");
    assert.match(ask({ level: 5, pin: "Al Kharid Rooftop" }).why, /needs agility 20/);
    assert.match(ask({ level: 25, hp: 4, maxHp: 10 }).why, /too hurt/);
    // At 49 the Wilderness course is the hardest, but only a player who goes there runs it.
    const careful = { trains: () => true, wilderness: false, sessionMinutes: 10 };
    assert.equal(ask({ level: 60, policy: careful }).course, "alkharid");
    assert.equal(ask({ level: 60, policy: { ...careful, wilderness: true }, here: { x: 3080, y: 3800, z: 0 } }).course, "wilderness");
    // A course it failed at lately is passed over.
    const places = Places.note(Places.note({}, Places.key("course", 3273, 3195, "alkharid"), false, 1), Places.key("course", 3273, 3195, "alkharid"), false, 2);
    assert.ok(Places.avoid(places, Places.key("course", 3273, 3195, "alkharid"), 3));
    assert.equal(ask({ level: 25, places, now: 3 }).course, "draynor");
});

test("the plugin runs a lap step with the raw click and the moved-and-still wait", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /step\.do === "lap"[\s\S]{0,600}Agility\.runLaps\(step[\s\S]{0,700}sdk\.client\.write\.interactLoc\(loc\.x, loc\.y, loc\.id, 1\)/);
    assert.match(src, /lapping \? Agility\.next\(/);
});

test("an idle step says why each course was passed over (live 2026-12-18: Lapper idled with no reason)", () => {
    const why = Agility.next({ registry, courses: world.courses(), startOf: () => null, here: lumbridge, level: 4 }).why;
    assert.match(why, /Draynor Village Rooftop: no start on the map/);
    assert.match(Agility.next({ registry, courses: [], startOf: () => null, here: lumbridge, level: 4 }).why, /not in the course list/);
});

test("a lap step that ran out of session time without trying is not remembered as a failed course", () => {
    const original = {};
    assert.strictEqual(Agility.rememberCourse(original, "k", 100, "ok", 0, 0, 0), original);
    assert.strictEqual(Agility.rememberCourse(original, "k", 100, "failed: Travel timed out", 0, 0, 0), original);
    const blocked = Agility.rememberCourse(original, "k", 100, "failed: The way to this course needs: Climb (65 Agility)", 0, 0, 0);
    assert.ok(Places.avoid(blocked, "k", 101));
    assert.equal(Agility.rememberCourse(original, "k", 100, "ok", 1, 0, 0).k.ok, 1);
});

test("on a roof mid-course it carries on from the nearest obstacle in view, without the ground start (live: Lapper idled on Draynor's roof)", () => {
    const roof = { x: 3092, y: 3266, z: 3 };
    const nearby = [{ id: 11406, x: 3101, y: 3266, z: 3 }, { id: 11430, x: 3092, y: 3263, z: 3 }, { id: 11630, x: 3089, y: 3256, z: 3 }, { id: 11404, x: 3103, y: 3279, z: 0 }];
    const step = Agility.next({ registry, courses: world.courses(), startOf: () => null, here: roof, level: 10, nearby });
    assert.deepStrictEqual([step.do, step.course, step.resumeAt, step.area.z], ["lap", "draynor", 3, 3]);
    assert.match(step.why, /carries on along the Draynor Village Rooftop from obstacle 4/);
    // On the ground the course starts at its start, as before; nothing in view on the roof: the start as before (idle here: none known).
    assert.strictEqual(Agility.next({ registry, courses: world.courses(), startOf: () => null, here: roof, level: 10, nearby: [] }).do, "idle");
    assert.strictEqual(ask({ level: 10, nearby }).resumeAt, undefined);
});

test("one failed lap after good ones does not bench the course; two in a row do (live: Lapper idled at Draynor after 4 laps and 1 failure)", () => {
    const k = Places.key("course", STARTS.draynor.x, STARTS.draynor.y, "draynor");
    const now = 1_000_000;
    let places = {};
    for (let i = 0; i < 4; i++) places = Places.note(places, k, true, now - 600000);
    places = Places.note(places, k, false, now - 60000);
    assert.strictEqual(ask({ level: 10, places, now }).course, "draynor");
    places = Places.note(places, k, false, now - 30000);
    assert.match(ask({ level: 10, places, now }).why, /Draynor Village Rooftop: failed there lately/);
});

test("a course starts at the nearest ground-floor place of its first obstacle; one not found is asked again, a found one is kept (World.of courseStart)", () => {
    const World = require("../../../src/World.LivingPlayer.js");
    let calls = 0;
    const sdk = fakeSdk({ self: () => ({ id: 1 }), location: () => ({ x: 3222, y: 3218, z: 0 }), objectSites: ({ id, near }) => {
        calls++;
        if (calls === 1) throw new Error("not ready");
        assert.deepStrictEqual([id, near], [[11633], { x: 3222, y: 3218 }]);
        return [{ id: 11633, x: 3230, y: 3200, z: 1 }, { id: 11633, x: 3273, y: 3195, z: 0, distance: 51 }, { id: 11633, x: 3400, y: 3195, z: 0 }];
    } });
    const world = World.of(sdk);
    const course = { key: "alkharid", obstacles: [{ index: 1, objects: [11633] }] };
    assert.strictEqual(world.courseStart(course), null);
    assert.deepStrictEqual(world.courseStart(course), { x: 3273, y: 3195, z: 0 });
    assert.deepStrictEqual(world.courseStart(course), { x: 3273, y: 3195, z: 0 });
    assert.strictEqual(calls, 2);
});

test("on a course's roof the lap is finished before anything else (live: Fresh 4 left Draynor's roof for the bank and was stuck there)", () => {
    const roof = { x: 3094, y: 3255, z: 3 };
    const nearby = [{ id: 11630, x: 3089, y: 3256, z: 3 }, { id: 11631, x: 3088, y: 3255, z: 3 }, { id: 11404, x: 3103, y: 3279, z: 0 }];
    const bank = { do: "bank", items: ["Raw shrimps"], why: "bag full" };
    const s = Agility.finishFirst(bank, { courses: COURSES, here: roof, nearby });
    assert.deepStrictEqual([s.do, s.course, s.resumeAt, s.laps, s.then], ["lap", "draynor", 4, 1, "bank"]);
    // On the ground, or upstairs with no course in view, or a lap already: the step stands.
    assert.strictEqual(Agility.finishFirst(bank, { courses: COURSES, here: { ...roof, z: 0 }, nearby }), null);
    assert.strictEqual(Agility.finishFirst(bank, { courses: COURSES, here: { x: 3208, y: 3220, z: 2 }, nearby: [{ id: 1, x: 3208, y: 3221, z: 2 }] }), null);
    assert.strictEqual(Agility.finishFirst({ do: "lap", course: s.course }, { courses: COURSES, here: roof, nearby }), null, "its own lap");
    // Another course chosen from up here is reached by finishing this one (live 2026-12-23: seven bots on Draynor's and Shayzien's
    // roofs, "No route from (3094, 3255, 3)" to Al Kharid's).
    assert.strictEqual(Agility.finishFirst({ do: "lap", course: "another" }, { courses: COURSES, here: roof, nearby })?.course, s.course);
    assert.doesNotMatch(require("./fixtures/source.cjs").source(), /> 0 && step\?\.do !== "lap"\) \{\s+const finish = Agility/);
    // The plugin puts it in front of the step it chose.
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /let finish = \(here\?\.z \?\? 0\) > 0 \? Agility\.finishFirst\(step, \{ courses: world\.courses\(\), here, nearby: /);
});

test("the plugin: stuck finishing a course from mid-way (two failed tries), it casts Home Teleport instead of trying again", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(Places\.streak\(places, finish\.k\) >= 2 && !inDeathsOffice\(sdk\)\) step = \{ do: "home"/);
    // And when agility is what it chose: its own resume lap that failed twice from the roof (Tamsin, Varrock clothes line).
    assert.match(src, /else if \(step\?\.do === "lap" && step\.resumeAt != null && \(here\?\.z \?\? 0\) > 0 && Places\.streak\(places, step\.k\) >= 2 && !inDeathsOffice\(sdk\)\)\s+step = \{ do: "home"/);
});

test("stuck at an obstacle it had just crossed, it goes on to the next one in view (Tamsin, Varrock clothes line, 2026-12-20)", () => {
    const Agility = require("../../../src/Agility.LivingPlayer.js");
    const obstacles = [[14412], [14413], [14414]];
    const here = { x: 3210, y: 3414, z: 3 };
    const nearby = [{ id: 14413, x: 3213, y: 3414, z: 3 }, { id: 14414, x: 3200, y: 3416, z: 3 }];
    assert.deepStrictEqual(Agility.skipAhead(obstacles, 1, nearby, here), { id: 14414, x: 3200, y: 3416, z: 3 });
    assert.strictEqual(Agility.skipAhead(obstacles, 1, nearby.slice(0, 1), here), null);   // nothing ahead in view: it really is stuck
    assert.strictEqual(Agility.skipAhead(obstacles, 2, nearby, here), null);               // the last obstacle has none after it
});

test("a lap stuck beside an obstacle it has crossed clicks the one ahead", async () => {
    const at = { x: 3210, y: 3414, z: 3 }, log = [];
    const r = await Agility.runLaps({ obstacles: [[14412], [14413], [14414]], resumeAt: 1, laps: 1 }, fakeSdk({
        pos: () => ({ ...at }), near: () => [{ id: 14413, x: 3213, y: 3414, z: 3 }, { id: 14414, x: 3200, y: 3416, z: 3 }], xp: () => 0, serial: () => 0, said: () => [],
        wait: async () => {}, moving: () => false, stop: () => false, walk: async () => { throw new Error("a roof has no walk back"); },
        click: loc => { log.push(loc.id); if (loc.id === 14414) at.x = 3199; },
    }));
    assert.deepEqual(log, [14413, 14414]);
    assert.equal(r.laps, 1);
});

test("no course is out of reach for its distance: a near one first, else the far one (the owner, 2026-12-23: only the route planner says unreachable)", () => {
    assert.equal(ask({ level: 25, here: { x: 3103, y: 2700, z: 0 } }).course, "alkharid", "495 and more tiles from every course: still one to go to");
    const near = { ...STARTS, alkharid: { x: 3273, y: 1000, z: 0 } };
    assert.equal(ask({ level: 25, startOf: c => near[c.key] ?? null }).course, "draynor", "the near course before a better one across the world");
});

// The Barbarian Outpost, live 2026-12-24: 3 tiles from the rope is the far side of the fence. "I can't reach that!", a walk round the fence
// taken for the obstacle done, and "lost at obstacle 4" four times.
function course({ fenced }) {
    const at = { x: 2554, y: 3554, z: 0 }, log = [], state = { xp: 0, serial: 0, said: [] };
    return { log, state, io: fakeSdk({
        pos: () => ({ ...at }), near: () => [{ id: 1, x: 2551, y: 3550, z: 0 }, { id: 2, x: 2550, y: 3546, z: 0 }], xp: () => state.xp, serial: () => state.serial,
        wait: async () => {}, moving: () => false, stop: () => false,
        said: since => state.said.filter(m => m.serial > since).map(m => m.text),
        walk: async margin => { log.push("walk " + margin); if (margin === 0) { at.x = 2551; at.y = 3551; } return "ok"; },
        click: loc => {
            log.push("click " + loc.id);
            if (fenced && at.x > 2552) { at.y = at.y === 3554 ? 3541 : 3554; state.said.push({ serial: ++state.serial, text: "I can't reach that!" }); return; }
            at.x -= 1; at.y = loc.id === 1 ? 3549 : 3546; state.xp += 10;
        },
    }) };
}

test("an obstacle the game says it cannot reach is not done: it walks to the course's own start and laps", async () => {
    const c = course({ fenced: true });
    const r = await Agility.runLaps({ obstacles: [[1], [2]], laps: 1 }, c.io);
    assert.deepEqual(c.log, ["walk 3", "click 1", "walk 0", "click 1", "click 2"]);
    assert.equal(r.laps, 1);
    assert.equal(r.lost, 0);
});

test("a lap in reach walks near the start once and clicks each obstacle", async () => {
    const c = course({ fenced: false });
    const r = await Agility.runLaps({ obstacles: [[1], [2]], laps: 1 }, c.io);
    assert.deepEqual(c.log, ["walk 3", "click 1", "click 2"]);
    assert.equal(r.laps, 1);
});

test("a course it can never reach ends after four tries", async () => {
    const c = course({ fenced: true });
    c.io.walk = async margin => { c.log.push("walk " + margin); return "ok"; };
    const r = await Agility.runLaps({ obstacles: [[1], [2]] }, c.io);
    assert.equal(r.laps, 0);
    assert.equal(r.misses, 4);
    assert.match(r.notes[0], /can't reach obstacle 1/);
});

// Live 2026-12-24 (One Small Favour, three accounts): the weather vane is on a roof of Seers' course; each time up its ladder they ran the lap instead.
test("a quest's step on this very roof is played, not the lap", () => {
    const roof = { x: 3094, y: 3255, z: 3 }, nearby = [{ id: 11630, x: 3089, y: 3256, z: 3 }, { id: 11631, x: 3088, y: 3255, z: 3 }];
    const vane = at => ({ do: "qh-loc", ids: [5811], at });
    const first = step => Agility.finishFirst(step, { courses: COURSES, here: roof, nearby });
    assert.strictEqual(first(vane({ x: 3085, y: 3258, z: 3 })), null);
    assert.strictEqual(first(vane({ x: 3085, y: 3258, z: 0 }))?.do, "lap", "on the ground: down first");
    assert.strictEqual(first(vane({ x: 3300, y: 3258, z: 3 }))?.do, "lap", "another roof");
    assert.strictEqual(first(vane(null))?.do, "lap");
});

// Q06d in The Feud, 24 December: upstairs in the mayor's house, six tiles from a roof of Pollnivneach's course, it waited 25 minutes
// for Home Teleport ("no obstacle it can reach") beside the staircase it came up by.
test("a floor with stairs down it can walk to is a house, not a course's roof", async () => {
    const roof = { x: 3094, y: 3255, z: 3 }, obstacle = { id: 11630, x: 3089, y: 3256, z: 3 };
    const stairs = { id: 6245, name: "Staircase", options: ["Climb-down"], x: 3095, y: 3254, z: 3 };
    const walk = { result: "planned", legs: [{ kind: "walk", tiles: [] }] }, { fakeSdk } = require("./fixtures/sdk.cjs");
    const house = (near, way) => Agility.stairsDown({ sdk: fakeSdk({ planRoute: async () => way, planTravel: () => assert.fail("a search that holds up the game") }), here: roof, nearby: [obstacle, near] });
    assert.strictEqual(await house(stairs, walk), true);
    assert.strictEqual(await house(stairs, { result: "planned", legs: [{ kind: "transport", transport: {} }] }), false, "the house next door's");
    assert.strictEqual(await house(stairs, { result: "no-route" }), false, "stairs on another roof");
    assert.strictEqual(await house({ ...stairs, options: ["Climb-up"] }, walk), false);
    assert.strictEqual(await house({ ...stairs, z: 2 }, walk), false);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(finish && await Agility\.stairsDown\(\{ sdk, here, nearby: /);
});

// Live 2026-12-25 (method check): the Barbarian Outpost's ledge ends upstairs and its walls are on the ground, down a ladder. The lap was lost there,
// and taken up again at the ledge it had just crossed: "can't reach obstacle 4 from 2532,3547,1".
function upstairs(at, { floors }) {
    const log = [], state = { xp: 0, serial: 0, said: [] };
    const locs = [{ id: 1, x: 2538, y: 3545, z: 0, name: "Obstacle net", options: ["Climb-over"] }, { id: 2, x: 2535, y: 3547, z: 1, name: "Balancing ledge", options: ["Walk-across"] },
        ...(floors ? [{ id: 9, x: 2532, y: 3545, z: 1, name: "Ladder", options: ["Climb-down"] }] : []), { id: 3, x: 2536, y: 3553, z: 0, name: "Crumbling wall", options: ["Climb-over"] }];
    return { log, io: fakeSdk({
        pos: () => ({ ...at }), near: () => locs.filter(l => l.z === at.z), xp: () => state.xp, serial: () => state.serial, wait: async () => {}, moving: () => false, stop: () => false,
        said: since => state.said.filter(m => m.serial > since).map(m => m.text), walk: async margin => { log.push("walk " + margin); Object.assign(at, { x: 2540, y: 3545, z: 0 }); return "ok"; },
        click: loc => {
            log.push("click " + loc.id);
            if (loc.id === 2 && at.x <= 2532) { state.said.push({ serial: ++state.serial, text: "I can't reach that!" }); return; }
            Object.assign(at, loc.id === 1 ? { x: 2537, y: 3546, z: 1 } : loc.id === 2 ? { x: 2532, y: 3547 } : loc.id === 9 ? { x: 2532, y: 3546, z: 0 } : { x: 2538, y: 3553 });
            if (loc.id !== 9) state.xp += 10;
        },
    }) };
}
test("the next obstacle a floor down: by the ladder there, and the lap goes on", async () => {
    const c = upstairs({ x: 2541, y: 3545, z: 0 }, { floors: true });
    const r = await Agility.runLaps({ obstacles: [[1], [2], [3]], laps: 1 }, c.io);
    assert.deepEqual([c.log, r.laps, r.lost], [["walk 3", "click 1", "click 2", "click 9", "click 3"], 1, 0]);
    const roof = upstairs({ x: 2541, y: 3545, z: 0 }, { floors: false });
    roof.io.stop = () => roof.log.length > 4;
    assert.ok((await Agility.runLaps({ obstacles: [[1], [2], [3]] }, roof.io)).lost > 0, "no ladder: lost, as before");
});
test("taken up past the obstacle in view: down the ladder there, and on with the next", async () => {
    const c = upstairs({ x: 2532, y: 3547, z: 1 }, { floors: true });
    const r = await Agility.runLaps({ obstacles: [[1], [2], [3]], resumeAt: 1, laps: 1 }, c.io);
    assert.deepEqual([c.log, r.laps], [["click 2", "click 9", "click 3"], 1]);
});
