"use strict";
// Generic activity registry, acceptance tests 1-3 and 5 (plan: "Generic activity registry"): a method and site that exist only in the
// fake SDK input flow through discovery, binding, selection, the exact target and option, and verification, with no selector, allowlist
// or per-tree handler changed. Fixture outcomes only; the live run is recorded separately.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const World = require("../../../src/World.LivingPlayer.js");
const G = require("../../../src/Gathering.LivingPlayer.js");
const R = require("../../../src/Registry.LivingPlayer.js");
const Account = require("../../../src/Account.LivingPlayer.js");
const Acquire = require("../../../src/data/economy/Acquire.LivingPlayer.js");
const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
const { verdict, snapshot, STATUS } = require("../../../src/Activity.LivingPlayer.js");

const fixture = require("./fixtures/world.json");
const lumbridge = { x: 3222, y: 3218, z: 0 };
const persona = { aspiration: "maxing", patience: 50, thrift: 50, likes: {} };
const axe = [{ name: "Bronze axe", amount: 1 }];
const ELDER = { tools: [[ "Bronze axe", "Iron axe" ]], inputs: [], outputs: ["Elder logs"], at: { locs: ["Elder tree"], npcs: [], option: "Cut" }, members: false, skill: "woodcutting", kind: "gather", name: "elder", level: 20, xp: 400 };
const ELDER_SITE = [{ name: "Elder tree", x: 3226, y: 3222, z: 0 }, { name: "Elder tree", x: 3230, y: 3225, z: 0 }];

// The same fixture with only what a test adds or removes: nothing in src/ knows "elder".
const worldOf = ({ add = [], drop = [], sites = {}, reverse = false } = {}) => {
    const methods = { ...fixture.methods, woodcutting: [...fixture.methods.woodcutting.filter(m => !drop.includes(m.name)), ...add] };
    if (reverse) methods.woodcutting = [...methods.woodcutting].reverse();
    return World.fake({ ...fixture, methods, sites: { ...fixture.sites, ...sites } });
};
const next = (world, extra = {}) => G.next({ world, skill: "woodcutting", level: 1, poss: possessions({ inventory: axe }), persona, acquire: Acquire, here: lumbridge, ...extra });

test("baseline: the fixed profiles still choose the same woodcutting methods and targets", () => {
    const at = level => { const s = next(worldOf(), { level }); return [s.do, s.method, s.target, s.option]; };
    assert.deepEqual(at(1), ["gather", "normal tree", "Tree", "Chop down"]);
    assert.deepEqual(at(15), ["gather", "oak", "Oak tree", "Chop down"]);
    assert.equal(at(30)[1], "willow");
});

test("an unseen method and site, added only to the fake input, are discovered, bound, chosen and executed exactly", () => {
    const world = worldOf({ add: [ELDER], sites: { "Elder tree": ELDER_SITE } });
    const reg = R.build(world), rec = reg.methods.find(m => m.key === "woodcutting:gather:elder");
    assert.deepEqual([rec.stage, rec.capability, rec.level], ["executable", "gather", 20]);
    // Unpinned it is the best method at 20; pinned (an objective's exact method) it is that one and no other.
    const free = next(world, { level: 20 }), pinned = next(world, { level: 20, pin: "elder" });
    for (const s of [free, pinned]) assert.deepEqual([s.do, s.method, s.key, s.target, s.option, s.products], ["gather", "elder", "woodcutting:gather:elder", "Elder tree", "Cut", ["Elder logs"]]);
    assert.deepEqual([pinned.area.x, pinned.area.y], [3226, 3222]);
    // Verified by the client-visible change it names (its own product in the bag), never by the click.
    const before = snapshot({ inventory: axe });
    assert.equal(verdict(pinned, before, before, { walk: "ok" }).status, STATUS.FAILED);
    const after = snapshot({ inventory: [...axe, { name: "Elder logs", amount: 1 }] });
    assert.equal(verdict(pinned, before, after, { walk: "ok" }).status, STATUS.IN_PROGRESS);
});

test("removing the row: a saved method is reconsidered, never replayed or substituted", () => {
    const gone = worldOf({ sites: { "Elder tree": ELDER_SITE } });
    const s = next(gone, { level: 20, pin: "elder" });
    assert.deepEqual([s.do, s.gone], ["idle", true]);
    assert.equal(R.eligible(R.build(gone), "woodcutting:gather:elder").gone, true);
    assert.equal(next(gone, { level: 20 }).method, "oak");
});

test("blocked cases give a specific reason and a legal detour, never another tree", () => {
    const world = worldOf({ add: [ELDER], sites: { "Elder tree": ELDER_SITE } });
    assert.equal(next(world, { level: 19, pin: "elder" }).blocked, "level");
    const noAxe = next(world, { level: 20, pin: "elder", poss: possessions({ inventory: [{ name: "Coins", amount: 100 }] }) });
    assert.ok(["buy", "fetch", "withdraw"].includes(noAxe.do), noAxe.do);
    // Pinned, it goes to that tree however far (a plan or objective asked for it; live probe: blurite in a dungeon), never another tree.
    const farAway = next(worldOf({ add: [ELDER], sites: { "Elder tree": [{ name: "Elder tree", x: 3226 + 900, y: 3222, z: 0 }] } }), { level: 20, pin: "elder" });
    assert.deepEqual([farAway.do, farAway.target, farAway.area?.x], ["gather", "Elder tree", 3226 + 900]);
    const none = next(worldOf({ add: [ELDER], sites: {} }), { level: 20, pin: "elder" });
    assert.deepEqual([none.do, /Elder tree|no .* known/.test(none.why)], ["idle", true]);
    const restricted = next(world, { level: 20, pin: "elder", policy: Account.policy({ mode: "none", build: "combat-only", persona }) });
    assert.deepEqual([restricted.do, restricted.method], ["idle", undefined]);
});

test("duplicate and reordered rows change nothing", () => {
    const a = worldOf({ add: [ELDER], sites: { "Elder tree": ELDER_SITE } });
    const b = worldOf({ add: [ELDER, { ...ELDER }, { ...ELDER }], sites: { "Elder tree": [...ELDER_SITE, ...ELDER_SITE] }, reverse: true });
    assert.deepEqual(R.build(a).methods.map(m => m.key), R.build(b).methods.map(m => m.key));
    assert.deepEqual(next(a, { level: 20 }), next(b, { level: 20 }));
});

test("an unknown operation is discoverable with zero execution attempts", () => {
    const puzzle = { ...ELDER, name: "clue puzzle", kind: "puzzle", at: null, outputs: [] };
    const world = worldOf({ add: [puzzle] });
    const rec = R.build(world).methods.find(m => m.key === "woodcutting:puzzle:clue puzzle");
    assert.deepEqual([rec.stage, rec.needs], ["discovered", "woodcutting:puzzle"]);
    assert.equal(R.eligible(R.build(world), rec.key, { levels: { woodcutting: 99 } }).ok, false);
    assert.ok(R.coverage(R.build(world)).ranked.some(r => r.needs === "woodcutting:puzzle"));
    // Nothing in the gathering path can pick it, even pinned: it is not a gather method.
    assert.equal(next(world, { level: 99, pin: "clue puzzle" }).gone, true);
});

test("two accounts with different progress read the same definitions", () => {
    const reg = R.build(worldOf({ add: [ELDER], sites: { "Elder tree": ELDER_SITE } }));
    const k = "woodcutting:gather:elder";
    assert.equal(R.eligible(reg, k, { levels: { woodcutting: 25 } }).ok, true);
    assert.equal(R.eligible(reg, k, { levels: { woodcutting: 5 } }).why, "needs woodcutting 20");
});

test("a missing provider is a recorded gap, not a guess", () => {
    const broken = { methods: () => { throw new Error("the player SDK has no skillMethods"); } };
    const reg = R.build(broken, { skills: ["woodcutting", "mining"] });
    assert.deepEqual([reg.methods.length, reg.gaps.length], [0, 2]);
});

test("the registry covers every fixture method inside a small budget", () => {
    const t = Date.now(), reg = R.build(worldOf()), c = R.coverage(reg);
    assert.ok(Date.now() - t < 500);
    assert.ok(JSON.stringify(reg.methods.map(({ key, stage, capability, needs }) => ({ key, stage, capability, needs }))).length < 200000);
    assert.equal(c.bySkill.woodcutting.executable, c.bySkill.woodcutting.discovered);
    assert.ok(c.bySkill.hunter.discovered > c.bySkill.hunter.matched && c.bySkill.hunter.matched > 0, "hunter: bird snares and box traps match; pitfalls and the rest do not yet");
    assert.ok(c.gaps.every(g => R.SKILLS.includes(g.skill)));
});

test("the chooser's playable skills come from the registry: a new gatherable skill needs no list edit", () => {
    const Choices = require("../../../src/Choices.LivingPlayer.js");
    const row = { tools: [], inputs: [], outputs: ["Hide"], at: { locs: ["Snare"], npcs: [], option: "Check" }, members: false, skill: "hunter", kind: "gather", name: "snare", level: 1, xp: 10 };
    const world = World.fake({ ...fixture, methods: { ...fixture.methods, hunter: [row] } });
    const reg = Choices.adapters({ gathering: R.activities(R.forWorld(world)), quests: {}, monsters: [] });
    const entry = { key: "skills/hunter", name: "Hunter", family: "skills" };
    assert.equal(Choices.classify([entry], { registry: reg })[0].status, "playable");
    const bare = Choices.adapters({ gathering: R.activities(R.forWorld(worldOf())), quests: {}, monsters: [] });
    assert.equal(Choices.classify([entry], { registry: bare })[0].status, "unsupported");
});

test("eligibility checks members, combat level, build and unmet requirements before anything is spent", () => {
    const members = { ...ELDER, name: "members tree", members: true, combatLevel: 30 };
    const reg = R.build(worldOf({ add: [members] }));
    const k = "woodcutting:gather:members tree", levels = { woodcutting: 99 };
    assert.match(R.eligible(reg, k, { levels, account: { members: false } }).why, /free-to-play/);
    assert.match(R.eligible(reg, k, { levels, account: { members: true, combatLevel: 3 } }).why, /combat level 30/);
    assert.match(R.eligible(reg, k, { levels, account: { members: true, combatLevel: 40, requires: {}, unmet: () => ["Lost City"] } }).why, /Lost City/);
    assert.equal(R.eligible(reg, k, { levels, account: { members: null, combatLevel: 40 } }).unverified, "membership unknown");
});

test("feeds are read from the methods: logs feed firemaking, ore feeds smithing, no table", () => {
    assert.deepEqual(R.feeds(R.forWorld(worldOf())), { firemaking: "woodcutting", fletching: "woodcutting", smithing: "mining" });
});

test("a lap binds only to a course the SDK can run (live sweep: the Agility Pyramid, left out of read.agilityCourses, was 'executable')", () => {
    const lap = (name, course) => ({ skill: "agility", kind: "lap", name, level: 1, xp: 10, tools: [], inputs: [], outputs: [], at: { course } });
    const methods = { agility: [lap("Gnome Stronghold", "gnome"), lap("Agility Pyramid", "pyramid")] };
    const reg = R.build(World.fake({ methods, courses: [{ key: "gnome", name: "Gnome Stronghold", level: 1, obstacles: [] }] }), { skills: ["agility"] });
    const stage = Object.fromEntries(reg.methods.map(r => [r.name, r.stage]));
    assert.deepEqual(stage, { "Gnome Stronghold": "executable", "Agility Pyramid": "matched" });
    assert.match(reg.methods.find(r => r.name === "Agility Pyramid").why, /no runnable course/);
    // A world that lists no courses at all (a fixture, an older SDK) keeps every lap: nothing to check against.
    const open = R.build(World.fake({ methods }), { skills: ["agility"] });
    assert.ok(open.methods.every(r => r.stage === "executable"));
});

test("a bone buried where it lies (read.skillMethods at.ground: bull bones) is not an inventory action (live probe: 'nothing used')", () => {
    const bury = (name, at) => ({ skill: "prayer", kind: "use", name, level: 1, xp: 40, tools: [], inputs: [{ name, count: 1 }], outputs: [], at, option: "Bury" });
    const reg = R.build(World.fake({ methods: { prayer: [bury("Bones", null), bury("Bull bones", { ground: true })] } }), { skills: ["prayer"] });
    const stage = Object.fromEntries(reg.methods.map(r => [r.name, r.stage]));
    assert.equal(stage["Bones"], "executable");
    assert.notEqual(stage["Bull bones"], "executable");
});

test("a Slayer master's task method is bound to the Slayer executor the chooser already plays (Choices: activity slayer), not reported missing", () => {
    const R = require("../../../src/Registry.LivingPlayer.js");
    const turael = { tools: [], inputs: [], outputs: [], at: { locs: [], npcs: ["Turael", "Aya"], option: "Assignment" }, members: false, skill: "slayer", kind: "task", name: "Turael", level: 1, combat: 0 };
    const b = R.bind(turael);
    assert.strictEqual(b.capability, "slayer:task");
    assert.strictEqual(b.stage, "executable");
});

test("a method with no XP (a net trap from rope and a net) is played as a supply step but never chosen as an activity", () => {
    const net = { tools: [], inputs: [{ name: "Rope", count: 1 }, { name: "Small fishing net", count: 1 }], outputs: ["Net trap"], at: null, members: false, skill: "hunter", kind: "make", name: "Net trap", level: 1, xp: 0 };
    const reg = R.build(World.fake({ methods: { hunter: [net] } }), { skills: ["hunter"] });
    const m = reg.methods.find(x => x.name === "Net trap");
    assert.deepEqual([m.stage, m.capability, m.chooses], ["executable", "make-combine", false]);
    assert.ok(!R.activities(reg).includes("hunter"));
});

// Memory of 28 Dec 2026: 100 characters held 100 registries of the same 2,757 methods, 0.9 MB each.
test("every character on a server reads one registry; a list that could not be read is not kept for the others", () => {
    const World = require("../../../src/World.LivingPlayer.js");
    let broken = true;
    const row = { skill: "fishing", kind: "gather", name: "Shared test shrimps", level: 1, xp: 10, at: { npcs: ["Fishing spot"], option: "Net" }, outputs: ["Raw shrimps"], tools: [], inputs: [] };
    const character = () => {
        const sdk = fakeSdk({ data: { cache: { obj: () => null } }, skillMethods: ({ skill }) => { if (broken) throw new Error("not ready"); return skill === "fishing" ? [row] : []; } });
        return World.of(sdk, sdk.data);
    };
    assert.ok(R.forWorld(character()).gaps.some(g => /not ready/.test(g.why)));
    broken = false;
    const [a, b] = [R.forWorld(character()), R.forWorld(character())];
    assert.ok(a.methods.length > 0, "read once it could be");
    assert.strictEqual(a, b);
});
