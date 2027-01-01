"use strict";
// Construction in its own house: buy the house, enter in building mode, Build a piece on a space, Remove it, again. The pure part.
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../../../src/Construction.LivingPlayer.js");
const R = require("../../../src/Registry.LivingPlayer.js");
const World = require("../../../src/World.LivingPlayer.js");

// Rows as the SDK gives them since feat/sdk-skill-rows-farming-hunter (at.spaces, nails as any nails).
const NAILS = ["Bronze nails", "Iron nails", "Steel nails"];
const tools = [["Hammer"], ["Saw"]];
const crude = { skill: "construction", kind: "make", name: "Crude wooden chair", level: 1, xp: 58, tools, outputs: [], members: false,
    inputs: [{ name: "Plank", count: 2 }, { name: "Bronze nails", count: 2, any: NAILS }],
    at: { house: true, furniture: "CRUDE_WOODEN_CHAIR", spaces: [{ name: "Chair space", rooms: ["parlour"], slot: 1 }] } };
const wooden = { ...crude, name: "Wooden chair", level: 8, xp: 87, inputs: [{ name: "Plank", count: 3 }, { name: "Bronze nails", count: 3, any: NAILS }],
    at: { house: true, furniture: "WOODEN_CHAIR", spaces: [{ name: "Chair space", rooms: ["parlour"], slot: 2 }] } };
const larder = { ...crude, name: "Wooden larder", level: 9, xp: 228, inputs: [{ name: "Plank", count: 8 }, { name: "Bronze nails", count: 8, any: NAILS }],
    at: { house: true, furniture: "WOODEN_LARDER", spaces: [{ name: "Larder space", rooms: ["kitchen"], slot: 1 }] } };
const fern = { ...crude, name: "Fern", level: 1, xp: 31, inputs: [{ name: "Bagged plant 1", count: 1 }],
    at: { house: true, furniture: "FERN", spaces: [{ name: "Big Plant space 1", rooms: ["garden"], slot: 1 }] } };
const old = { ...crude, name: "Crude wooden chair (old row)", at: { house: true, furniture: "CRUDE_WOODEN_CHAIR" } };

const RIMMINGTON = { x: 2953, y: 3224, z: 0 };
const world = (more = {}) => World.fake({ methods: { construction: [crude, wooden, larder, fern] }, ids: { Hammer: 2347, Saw: 8794, Plank: 960 },
    named: { "estate agent": [{ key: "estate agent", x: 3240, y: 3475, z: 0 }] }, portals: [{ town: "rimmington", id: 15478, ...RIMMINGTON }], ...more });
const registry = w => R.build(w, { skills: ["construction"] });
const poss = (held = {}, banked = {}, coins = 0) => ({
    holds: t => ({ worn: 0, carried: held[t] ?? 0, banked: banked[t] ?? 0 }), has: t => (held[t] ?? 0) > 0,
    coins: { spendable: coins, carried: coins, banked: 0 }, bankSource: "known",
});
const persona = { archetype: "skiller" };
const policy = { trains: () => true, bank: true, routes: () => true, build: "main" };
const step = (w, p, more = {}) => C.next({ world: w, registry: registry(w), level: 10, poss: p, persona, here: RIMMINGTON, policy, ...more });

test("registry: a furniture row that names its spaces binds to build (out of the chooser until a live run); a row without spaces does not", () => {
    for (const m of [crude, wooden, larder]) assert.deepEqual([R.bind(m).capability, R.bind(m).stage, R.bind(m).chooses], ["build", "executable", false], m.name);
    assert.notEqual(R.bind(old).stage, "executable");
});

test("with a hammer, a saw, planks and nails: build the best chair it can on a space of a room its house has, as many as it carries", () => {
    const s = step(world(), poss({ Hammer: 1, Saw: 1, Plank: 9, "Bronze nails": 20 }));
    assert.equal(s.do, "construct");
    assert.equal(s.action, "build");
    assert.equal(s.method, "Wooden chair", "the wooden chair gives more XP than the crude one; the larder needs a kitchen it has not built");
    assert.deepEqual(s.spaces, [{ name: "Chair space", slot: 2 }]);
    assert.equal(s.sets, 3, "nine planks: three chairs of three");
    assert.deepEqual([s.portal.x, s.portal.y], [RIMMINGTON.x, RIMMINGTON.y]);
    assert.equal(s.skill, "construction");
});

test("a kitchen it has built opens the larder", () => {
    const s = step(world(), poss({ Hammer: 1, Saw: 1, Plank: 16, "Bronze nails": 20 }), { house: { owned: true, rooms: ["kitchen"] } });
    assert.equal(s.method, "Wooden larder");
});

test("any nails do: iron nails count for a row that names bronze", () => {
    const s = step(world(), poss({ Hammer: 1, Saw: 1, Plank: 2, "Iron nails": 5 }));
    assert.deepEqual([s.do, s.method, s.sets], ["construct", "Crude wooden chair", 1]);
});

test("tools first: a saw from the bank; planks from the bank before buying", () => {
    assert.deepEqual(step(world(), poss({ Hammer: 1 }, { Saw: 1 })).items, ["Saw"]);
    const w = step(world(), poss({ Hammer: 1, Saw: 1, "Bronze nails": 20 }, { Plank: 30 }));
    assert.deepEqual([w.do, w.items], ["withdraw", ["Plank"]]);
});

test("no house: buy one from an estate agent with 1000 coins, else say so", () => {
    const buy = step(world(), poss({ Hammer: 1, Saw: 1, Plank: 4, "Bronze nails": 4 }, {}, 1500), { house: { owned: false } });
    assert.deepEqual([buy.do, buy.action, buy.npcs], ["construct", "buy-house", ["Estate agent"]]);
    assert.deepEqual([buy.area.x, buy.area.y], [3240, 3475]);
    const poor = step(world(), poss({ Hammer: 1, Saw: 1, Plank: 4, "Bronze nails": 4 }, {}, 200), { house: { owned: false } });
    assert.equal(poor.do, "idle");
    assert.match(poor.why, /1,?000 coins/);
});

test("in the house with nothing left to build: leave by the portal first", () => {
    const s = step(world(), poss({ Hammer: 1, Saw: 1 }, { Plank: 30 }), { here: { x: 6452, y: 6459, z: 1 } });
    assert.deepEqual([s.do, s.action], ["construct", "leave"]);
    assert.equal(C.inHouse({ x: 6452, y: 6459, z: 1 }), true);
    assert.equal(C.inHouse(RIMMINGTON), false);
});

test("its house portal: the town it bought in, else the nearest house portal", () => {
    const w = world({ portals: [{ town: "rimmington", id: 15478, ...RIMMINGTON }, { town: "taverly", id: 15477, x: 2894, y: 3465, z: 0 }] });
    const p = poss({ Hammer: 1, Saw: 1, Plank: 2, "Bronze nails": 2 });
    assert.equal(step(w, p, { house: { owned: true, town: "Taverley" } }).portal.town, "taverly");
    assert.equal(step(w, p, { here: { x: 2900, y: 3460, z: 0 } }).portal.town, "taverly");
    assert.equal(step(w, p, { house: { owned: true, town: "Rimmington" }, here: { x: 2900, y: 3460, z: 0 } }).portal.town, "rimmington");
});

test("what it learns from what the game says: no house, a house bought and where", () => {
    assert.deepEqual(C.heard({}, ["You do not own a house. Speak to an Estate agent to buy one."]), { owned: false });
    assert.deepEqual(C.heard({ owned: false }, ["Thank you. Go through the Rimmington house portal and you will find your house ready for you to start building in it."]), { owned: true, town: "Rimmington" });
    assert.deepEqual(C.heard({ owned: true, town: "Rimmington" }, ["Nothing interesting happens."]), { owned: true, town: "Rimmington" });
});

test("verdict: Construction XP from pieces built succeeds; a bought house, a left house; no house or no XP fails", () => {
    const { STATUS, snapshot, verdict } = require("../../../src/Activity.LivingPlayer.js");
    const same = snapshot({ inventory: [{ name: "Hammer" }], skills: [{ name: "construction", xp: 0 }] });
    const more = snapshot({ inventory: [{ name: "Hammer" }], skills: [{ name: "construction", xp: 174 }] });
    const build = { do: "construct", action: "build", method: "Wooden chair" };
    assert.equal(verdict(build, same, more, { walk: "ok", built: 2 }).status, STATUS.SUCCESS);
    assert.equal(verdict(build, same, same, { walk: "ok", noHouse: true, construct: ["no house"] }).status, STATUS.FAILED);
    assert.equal(verdict(build, same, same, { walk: "ok", construct: ["build: Nothing was built on the Chair space"] }).why, "build: Nothing was built on the Chair space");
    // A piece the game gives no experience for (a beehive: 0 on its row; live 2026-12-25, "no Construction XP") is judged by its being built.
    const hive = { ...build, method: "Beehive (style 1)", xp: 0 };
    assert.deepEqual([1, 0].map(built => verdict(hive, same, same, { walk: "ok", built }).status), [STATUS.SUCCESS, STATUS.FAILED]);
    assert.equal(verdict({ ...build, xp: 87 }, same, same, { walk: "ok", built: 1 }).status, STATUS.FAILED, "one that should give some");
    const w = world({ methods: { construction: [{ ...fern, name: "Beehive (style 1)", xp: 0 }] } });
    assert.equal(step(w, poss({ Hammer: 1, Saw: 1, "Bagged plant 1": 1 }), { pin: "Beehive (style 1)", house: { owned: true, rooms: ["garden"] } }).xp, 0);
    assert.equal(verdict({ do: "construct", action: "buy-house" }, same, same, { walk: "ok", bought: true }).status, STATUS.SUCCESS);
    assert.equal(verdict({ do: "construct", action: "buy-house" }, same, same, { walk: "ok", construct: ["talk: not found"] }).status, STATUS.FAILED);
    assert.equal(verdict({ do: "construct", action: "leave" }, same, same, { outOfHouse: true }).status, STATUS.SUCCESS);
});

// Rooms and the sawmill, as the SDK rows give them since 29328aa4c1 (kind "room"; a plank row: an operator's Buy-plank).
const kitchen = { skill: "construction", kind: "room", name: "kitchen", level: 5, xp: 0, tools: [], outputs: [], inputs: [{ name: "Coins", count: 5000 }], at: { house: true, room: { id: 3, key: "KITCHEN" }, outdoors: false, basement: false } };
const study = { ...kitchen, name: "study", level: 40, inputs: [{ name: "Coins", count: 50000 }], at: { ...kitchen.at, room: { id: 13, key: "STUDY" } } };
const dungeon = { ...kitchen, name: "dungeon corridor", level: 1, inputs: [{ name: "Coins", count: 100 }], at: { ...kitchen.at, room: { id: 17, key: "DUNGEON_CORRIDOR" }, basement: true } };
const plank = { skill: "construction", kind: "make", name: "Plank", level: null, xp: 0, tools: [], outputs: ["Plank"], members: false,
    inputs: [{ name: "Logs", count: 1 }, { name: "Coins", count: 100 }], at: { npcs: ["Sawmill operator"], option: "Buy-plank", menu: "Logs" } };
const SAWMILL = { key: "sawmill operator", x: 3302, y: 3492, z: 0 };
const full = (more = {}) => World.fake({ methods: { construction: [crude, wooden, larder, fern, kitchen, study, dungeon, plank] }, ids: { Hammer: 2347, Saw: 8794, Plank: 960, Logs: 1511 },
    named: { "estate agent": [{ key: "estate agent", x: 3240, y: 3475, z: 0 }], "sawmill operator": [SAWMILL] }, portals: [{ town: "rimmington", id: 15478, ...RIMMINGTON }], ...more });
const kit = { Hammer: 1, Saw: 1, Plank: 16, "Bronze nails": 30 };

test("registry: a room row and a sawmill plank row are Construction's, never chosen for themselves (no XP)", () => {
    assert.deepEqual([R.bind(kitchen).capability, R.bind(kitchen).stage, R.bind(kitchen).chooses], ["room", "executable", false]);
    assert.deepEqual([R.bind(plank).capability, R.bind(plank).stage, R.bind(plank).chooses], ["sawmill", "executable", false]);
});

test("a room whose furniture pays better, at its level and paid with the coins it carries: build that room first", () => {
    const s = step(full(), poss(kit, {}, 6000));
    assert.deepEqual([s.do, s.action, s.room.id, s.room.name, s.cost], ["construct", "build-room", 3, "kitchen", 5000]);
    assert.deepEqual([s.portal.x, s.portal.y], [RIMMINGTON.x, RIMMINGTON.y]);
    assert.equal(step(full(), poss(kit, {}, 3000)).method, "Wooden chair", "too few coins: what the rooms it has offer");
    assert.equal(step(full(), poss(kit, {}, 6000), { house: { owned: true, rooms: ["kitchen"] } }).method, "Wooden larder");
    assert.equal(step(full(), poss(kit, {}, 6000), { house: { owned: true, roomRefused: { level: 10, why: "You can only build 3 rooms" } } }).method, "Wooden chair", "refused at this level: not again until it levels");
    assert.equal(step(full(), poss(kit, {}, 6000), { level: 11, house: { owned: true, roomRefused: { level: 10 } } }).action, "build-room");
});

test("a room's coins come out of the bank first", () => {
    const s = step(full(), { ...poss(kit, {}, 0), coins: { spendable: 9000, carried: 0, banked: 9000 } });
    assert.deepEqual([s.do, s.items], ["withdraw", ["Coins"]]);
    assert.equal(s.amounts?.Coins, 5000, "the room's price, not a coin at a time (live 2026-12-24: 440 trips to one booth)");
    const part = step(full(), { ...poss(kit, {}, 1200), coins: { spendable: 9000, carried: 1200, banked: 7800 } });
    assert.equal(part.amounts?.Coins, 3800, "what it still lacks");
    const house = step(full(), { ...poss(kit, {}, 0), coins: { spendable: 9000, carried: 0, banked: 9000 } }, { house: { owned: false } });
    assert.deepEqual([house.do, house.amounts?.Coins], ["withdraw", 1000]);
});

// Live 2026-12-24 (every furniture check): 10,000 taken out for a room, banked again as idle cash, taken out, for eight minutes.
test("the coins a room, a house or the sawmill costs stay in the bag on the way there", () => {
    const { purseFor } = require("../../../src/Questing.LivingPlayer.js"), { cashErrand } = require("../../../src/Supplies.LivingPlayer.js");
    const room = step(full(), poss(kit, {}, 10000));
    assert.deepEqual([room.action, room.cost], ["build-room", 5000]);
    assert.equal(purseFor(room), 5000);
    assert.equal(purseFor({ do: "construct", action: "buy-house", price: 1000 }), 1000);
    assert.equal(purseFor({ do: "construct", action: "sawmill", fee: 250 }), 7000);
    assert.equal(purseFor({ do: "construct", action: "build" }), 0);
    const persona = { thrift: 90 };
    assert.equal(cashErrand({ carried: 10000, need: purseFor({ do: "construct", action: "build-room", cost: 10000 }), persona }), false);
    assert.equal(cashErrand({ carried: 10000, need: 0, persona }), true);
});

test("no planks: logs and the fee to a sawmill operator; logs from the bank; logs gathered when it has none", () => {
    const logs = { Hammer: 1, Saw: 1, "Bronze nails": 30, Logs: 10 };
    const s = step(full(), poss(logs, {}, 2000));
    assert.deepEqual([s.do, s.action, s.npcs, s.option, s.menu, s.plank], ["construct", "sawmill", ["Sawmill operator"], "Buy-plank", "Logs", "Plank"]);
    assert.deepEqual([s.area.x, s.area.y], [SAWMILL.x, SAWMILL.y]);
    const w = step(full(), poss({ Hammer: 1, Saw: 1, "Bronze nails": 30 }, { Logs: 20 }, 2000));
    assert.deepEqual([w.do, w.items], ["withdraw", ["Logs"]]);
    const chop = { do: "gather", skill: "woodcutting", why: "gathers logs" };
    assert.equal(step(full(), poss({ Hammer: 1, Saw: 1, "Bronze nails": 30 }, {}, 2000), fakeSdk({ gather: (item) => (item === "Logs" ? chop : null) })), chop);
    const broke = step(full(), poss(logs, {}, 50));
    assert.notEqual(broke.action, "sawmill", "the fee needs coins");
});

test("house memory after a step: a room built is its own; a room refused waits for the next level; chat still teaches ownership", () => {
    const built = C.houseAfter({ owned: true }, { step: { do: "construct", action: "build-room" }, roomBuilt: "kitchen" }, [], 12);
    assert.deepEqual(built.rooms, ["kitchen"]);
    assert.deepEqual(C.houseAfter(built, { step: { do: "construct", action: "build-room" }, roomBuilt: "kitchen" }, [], 12).rooms, ["kitchen"], "once");
    const refused = C.houseAfter({ owned: true }, { step: { do: "construct", action: "build-room" }, roomRefused: "You can only build 3 rooms with your Construction level." }, [], 12);
    assert.deepEqual(refused.roomRefused, { level: 12, why: "You can only build 3 rooms with your Construction level." });
    assert.equal(C.houseAfter(refused, { step: { do: "construct", action: "build-room" }, roomBuilt: "kitchen" }, [], 13).roomRefused, undefined, "a room built clears it");
    assert.equal(C.houseAfter({}, { step: { do: "idle" } }, ["You do not own a house. Speak to an Estate agent to buy one."], 1).owned, false);
});

test("verdict: a room built, planks from the sawmill", () => {
    const { STATUS, snapshot, verdict } = require("../../../src/Activity.LivingPlayer.js");
    const same = snapshot({ inventory: [], skills: [{ name: "construction", xp: 0 }] });
    assert.equal(verdict({ do: "construct", action: "build-room", room: { name: "kitchen" } }, same, same, { walk: "ok", roomBuilt: "kitchen" }).status, STATUS.SUCCESS);
    assert.equal(verdict({ do: "construct", action: "build-room", room: { name: "kitchen" } }, same, same, { walk: "ok", construct: ["room: refused"] }).status, STATUS.FAILED);
    assert.equal(verdict({ do: "construct", action: "sawmill", plank: "Plank" }, same, same, { walk: "ok", planks: 10 }).status, STATUS.SUCCESS);
    assert.equal(verdict({ do: "construct", action: "sawmill", plank: "Plank" }, same, same, { walk: "ok", planks: 0, construct: ["menu: timeout"] }).status, STATUS.FAILED);
});

const plankRow = { skill: "construction", kind: "make", name: "Oak plank", level: 1, xp: 0, tools: [], outputs: ["Oak plank"], members: false,
    inputs: [{ name: "Oak logs", count: 1 }, { name: "Coins", count: 250 }], at: { npcs: ["Sawmill operator"], option: "Buy-plank", menu: "Oak" } };
const gardenRow = { skill: "construction", kind: "room", name: "garden", level: 1, xp: 0, tools: [], outputs: [], members: false,
    inputs: [{ name: "Coins", count: 1000 }], at: { house: true, room: { id: 2, key: "garden" } } };
const milled = () => world({ methods: { construction: [crude, plankRow, gardenRow] }, named: { "estate agent": [{ key: "estate agent", x: 3240, y: 3475, z: 0 }], "sawmill operator": [{ key: "sawmill operator", x: 3302, y: 3492, z: 0 }] } });

test("a pinned plank is sawn at a mill, as many as its logs and coins allow (method check 2026-12-24: 'no furniture called Oak plank')", () => {
    const s = step(milled(), poss({ "Oak logs": 9 }, {}, 5000), { pin: "Oak plank" });
    assert.deepEqual([s.do, s.action, s.plank, s.log, s.area.x], ["construct", "sawmill", "Oak plank", "Oak logs", 3302]);
    const poor = step(milled(), poss({ "Oak logs": 9 }, {}, 10), { pin: "Oak plank" });
    assert.equal(poor.do, "idle");
    assert.doesNotMatch(poor.why, /catalogue/);
});

test("a pinned room is built in its house, once it has one and the coins", () => {
    const s = step(milled(), poss({}, {}, 5000), { pin: "garden", house: { owned: true, town: "Rimmington" } });
    assert.deepEqual([s.do, s.action, s.room, s.cost], ["construct", "build-room", { id: 2, key: "garden", name: "garden" }, 1000]);
    assert.equal(step(milled(), poss({}, {}, 5000), { pin: "garden", house: { owned: false } }).action, "buy-house");
    assert.match(step(milled(), poss({}, {}, 5), { pin: "garden" }).why, /costs 1000 coins/);
});

// Live 2026-12-24: "no house portal known" for every builder. The cache's names are asked for one at a time (data.cache.loc); the list of
// objects names them PORTAL_51 and so on.
test("the house portals are found by the cache's own names", () => {
    const ids = { poh_rimmington_portal: 15478, poh_taverly_portal: 15477, poh_kourend_portal: 28822, poh_exit_portal: 4525 };
    const sites = [{ name: "Portal", id: 15478, x: 2951, y: 3222, z: 0 }, { name: "Portal", id: 4525, x: 7, y: 7, z: 0 }, { name: "Portal", id: 99, x: 5, y: 5, z: 0 }, { name: "Portal", id: 28822, x: 1740, y: 3515, z: 0 }, { name: "Portal", id: 15477, x: 2891, y: 3463, z: 0 }];
    const sdk = fakeSdk({ data: { cache: { objects: Object.assign(() => null, { PORTAL_51: 15478 }), loc: n => ids[n] ?? null, objectSites: () => sites } } });
    sdk.objectSites = sdk.data.cache.objectSites;
    assert.deepEqual(World.of(sdk, sdk.data).housePortals().map(p => [p.town, p.id, p.x]), [["rimmington", 15478, 2951], ["hosidius", 28822, 1740], ["taverley", 15477, 2891]]);
});

// The game sends the client its house's place (varbit 2187, POH_HOUSE_LOCATION: 0 none, else the town's number), so an account
// that has no house buys one first instead of walking to a portal to be told.
test("whether it has a house comes from the house's place the game sent: none, a town's, or not known", () => {
    assert.deepEqual(C.knownHouse({}, 0), { owned: false });
    assert.deepEqual(C.knownHouse({}, 6), { owned: true, town: "Yanille" });
    assert.deepEqual(C.knownHouse({ owned: false, rooms: ["kitchen"] }, 1), { owned: true, town: "Rimmington", rooms: ["kitchen"] });
    assert.deepEqual(C.knownHouse({ owned: true, town: "Taverley" }, 0), { owned: true, town: "Taverley" }, "bought this visit: the estate agent's word stands");
    assert.deepEqual(C.knownHouse({ rooms: ["kitchen"] }, undefined), { rooms: ["kitchen"] }, "an SDK without the read");
    const buy = step(world(), poss({ Hammer: 1, Saw: 1, Plank: 4, "Bronze nails": 4 }, {}, 1500), { house: C.knownHouse({}, 0) });
    assert.equal(buy.action, "buy-house");
});

// Pieces made from the piece before them (live 2026-12-24: 32 of them, "can only be built by upgrading the previous piece").
const wardrobe = (name, furniture, planks, slot, upgrades) => ({ ...crude, name, level: 42, xp: 100, inputs: planks, at: { house: true, furniture, spaces: [{ name: "Wardrobe space", rooms: ["costume room"], slot }], ...(upgrades && { upgrades }) } });
const OAK = wardrobe("Oak wardrobe", "OAK_W", [{ name: "Oak plank", count: 4 }], 1), CARVED = wardrobe("Carved oak wardrobe", "CARVED_W", [{ name: "Oak plank", count: 6 }], 2, "OAK_W");
const TEAK = wardrobe("Teak wardrobe", "TEAK_W", [{ name: "Teak plank", count: 4 }], 3, "CARVED_W");

test("a piece made from the one before it: the whole chain's planks, and the pieces to stand there first", () => {
    const w = world({ methods: { construction: [OAK, CARVED, TEAK] } });
    const at = (held, pin) => step(w, poss({ Hammer: 1, Saw: 1, ...held }), { level: 60, pin, house: { owned: true, rooms: ["costume room"] } });
    const teak = at({ "Oak plank": 10, "Teak plank": 4 }, "Teak wardrobe");
    assert.deepEqual([teak.do, teak.action, teak.sets], ["construct", "build", 1]);
    assert.deepEqual(teak.first.map(p => p.name), ["Oak wardrobe", "Carved oak wardrobe"]);
    assert.deepEqual(teak.inputs.map(i => [i.name, i.count]), [["Oak plank", 10], ["Teak plank", 4]]);
    assert.notEqual(at({ "Teak plank": 4 }, "Teak wardrobe").action, "build", "the oak ones' planks too");
    assert.deepEqual(at({ "Oak plank": 4 }, "Oak wardrobe").first, []);
});

test("building one: each piece on the last by Upgrade, on the space it was begun on; a refusal ends it", async () => {
    const clicks = [];
    const actions = fakeSdk({ buildFurniture: async (what, slot, o = {}) => { clicks.push([what instanceof RegExp ? what.source : what.id, slot, o.option ?? "Build"]); return { success: true, built: { id: 100 + clicks.length, name: "x" }, space: { name: "Wardrobe space" } }; } });
    const plan = { first: [{ name: OAK.name, spaces: OAK.at.spaces }, { name: CARVED.name, spaces: CARVED.at.spaces }], spaces: TEAK.at.spaces };
    const r = await C.buildPiece({ actions, step: plan });
    assert.deepEqual(clicks, [["^Wardrobe space$", 1, "Build"], [101, 2, "Upgrade"], [102, 3, "Upgrade"]]);
    assert.equal(r.built.id, 103);
    const none = await C.buildPiece({ actions: { buildFurniture: async () => ({ success: false, reason: "no_space" }) }, step: plan });
    assert.equal(none.reason, "no_space");
});

// Live 2026-12-25 (method check): a skill hall has two Armour spaces, one for Castle Wars armour and one for metal armour: the nearest was
// asked for adamantite, and nothing was built.
test("a space that will not take the piece: another of the same name is tried, each kind once", async () => {
    const stands = [{ name: "Armour space", id: 15385, x: 1, y: 1, options: ["Build"] }, { name: "Armour space", id: 15384, x: 6, y: 1, options: ["Build"] }, { name: "Armour space", id: 15385, x: 9, y: 1, options: ["Build"] }, { name: "Rug space", id: 5, x: 2, y: 2, options: ["Build"] }];
    const run = async takes => { const asked = []; const r = await C.buildPiece({ sdk: fakeSdk({ getNearbyLocs: () => stands }), step: { first: [], spaces: [{ name: "Armour space", slot: 2 }] },
        actions: { buildFurniture: async (what, slot) => { const at = what instanceof RegExp ? stands[0] : what; asked.push(at.id); return at.id === takes ? { success: true, built: { id: 7 }, space: at } : { success: false, reason: "not_built", space: at }; } } }); return [asked, r.success]; };
    assert.deepEqual(await run(15384), [[15385, 15384], true]);
    assert.deepEqual(await run(1), [[15385, 15384], false], "the third is of a kind already asked");
    assert.match(require("./fixtures/source.cjs").source(), /buildOnce = \(\) => Construction\.buildPiece\(\{ sdk, actions, step \}\)/);
});

test("a second skill it lacks (a rune case's Runecraft) rules a piece out; the pin says which", () => {
    const rune = { ...crude, name: "Rune case 1", skills: { Runecrafting: 14 } };
    const w = world({ methods: { construction: [rune, crude] } }), held = poss({ Hammer: 1, Saw: 1, Plank: 9, "Bronze nails": 20 });
    assert.equal(step(w, held, { levels: { runecrafting: 13 } }).method, "Crude wooden chair");
    const pinned = step(w, held, { levels: { runecrafting: 13 }, pin: "Rune case 1" });
    assert.deepEqual([pinned.do, pinned.blocked], ["idle", "level"]);
    assert.match(pinned.why, /Runecrafting 14/);
    assert.equal(step(w, held, { levels: { runecrafting: 14 }, pin: "Rune case 1" }).action, "build");
});

test("a centrepiece goes in a second garden: the first one's is the exit portal (live 2026-12-24: 'No Centrepiece space')", () => {
    const rock = { ...crude, name: "Decorative rock", at: { house: true, furniture: "ROCK", spaces: [{ name: "Centrepiece space", rooms: ["garden"], slot: 2 }] } };
    const garden = { skill: "construction", kind: "room", name: "garden", level: 1, xp: 0, tools: [], outputs: [], members: true, inputs: [{ name: "Coins", count: 1000 }], at: { house: true, room: { id: 1, key: "GARDEN" }, basement: false } };
    const w = world({ methods: { construction: [rock, garden] } }), held = poss({ Hammer: 1, Saw: 1, Plank: 9, "Bronze nails": 20 }, {}, 5000);
    const s = step(w, held, { pin: "Decorative rock", house: { owned: true } });
    assert.deepEqual([s.action, s.room?.name], ["build-room", "garden"]);
    assert.equal(step(w, held, { pin: "Decorative rock", house: { owned: true, rooms: ["garden"] } }).action, "build");
});

// Live 2026-12-24: 47 rows of furniture and rooms, "none it can add": all of them stand below the house. A garden's Dungeon entrance or a throne
// room's trapdoor asks to build the room below it, with the staircase or ladder there; from that room on, doorways as above.
const roomRow = (name, id, cost, level, basement = false) => ({ skill: "construction", kind: "room", name, level, xp: 0, tools: [], outputs: [], members: true, inputs: [{ name: "Coins", count: cost }], at: { house: true, room: { id, key: name.toUpperCase().replace(/ /g, "_") }, basement } });
const piece = (name, level, inputs, rooms, space, slot = 1) => ({ skill: "construction", kind: "make", name, level, xp: 100, tools, outputs: [], members: false, inputs, at: { house: true, furniture: name.toUpperCase().replace(/ /g, "_"), spaces: [{ name: space, rooms, slot }] } });
const below = () => world({ methods: { construction: [roomRow("garden", 1, 1000, 1), roomRow("throne room", 15, 150000, 60), roomRow("dungeon stairs", 18, 7500, 70, true), roomRow("dungeon corridor", 17, 7500, 70, true), roomRow("oubliette", 16, 150000, 65, true),
    piece("Dungeon entrance", 70, [{ name: "Marble block", count: 1 }], ["garden"], "Centrepiece space", 5), piece("Oak trapdoor", 68, [{ name: "Oak plank", count: 5 }], ["throne room"], "Trapdoor space"),
    piece("Oak staircase", 27, [{ name: "Oak plank", count: 10 }, { name: "Steel bar", count: 4 }], ["skill hall", "dungeon stairs"], "Stair Space"), piece("Oak ladder", 68, [{ name: "Oak plank", count: 5 }], ["oubliette"], "Ladder space"),
    piece("Spike trap", 72, [{ name: "Coins", count: 100 }], ["dungeon corridor"], "Trap space"), piece("Tentacle pool", 71, [{ name: "Bucket of water", count: 20 }], ["oubliette"], "Floor space")] } });

test("furniture below the house: the garden, its entrance, the stairs room under it, the room, and only then the piece", () => {
    const has = poss({ Hammer: 1, Saw: 1, "Marble block": 1, "Oak plank": 10, "Steel bar": 4, Coins: 100 }, {}, 100000), go = (house, p = has, pin = "Spike trap", level = 75) => step(below(), p, { pin, level, house: { owned: true, ...house } });
    assert.deepEqual([go({}).action, go({}).room?.name], ["build-room", "garden"]);
    const entrance = go({ rooms: ["garden"] });
    assert.deepEqual([entrance.action, entrance.method, entrance.spaces], ["build-stairs", "Dungeon entrance", [{ name: "Centrepiece space", slot: 5 }]]);
    const dig = go({ rooms: ["garden"], stairs: ["Dungeon entrance"] });
    assert.deepEqual([dig.action, dig.room.name, dig.cost, dig.down], ["dig", "dungeon stairs", 7500, { piece: "Dungeon entrance", options: ["Enter"] }]);
    const corridor = go({ rooms: ["garden", "dungeon stairs"], stairs: ["Dungeon entrance"] });
    assert.deepEqual([corridor.action, corridor.room.name, corridor.down?.piece], ["build-room", "dungeon corridor", "Dungeon entrance"]);
    const trap = go({ rooms: ["garden", "dungeon stairs", "dungeon corridor"], stairs: ["Dungeon entrance"] });
    assert.deepEqual([trap.action, trap.method, trap.down?.piece], ["build", "Spike trap", "Dungeon entrance"]);
    // What a stage lacks is got first, and one it can never pay for or has not the level for is said.
    const bare = poss({ Hammer: 1, Saw: 1 }, { "Marble block": 1 }, 100000);
    assert.deepEqual([go({ rooms: ["garden"] }, bare).do, go({ rooms: ["garden"] }, bare).items], ["withdraw", ["Marble block"]]);
    assert.match(go({}, poss({ Hammer: 1, Saw: 1 }, {}, 500)).why, /none it can add/);
    // The oubliette lies under the throne room, by its trapdoor.
    const rich = poss({ Hammer: 1, Saw: 1, "Oak plank": 10, "Bucket of water": 20 }, {}, 400000), pool = house => go(house, rich, "Tentacle pool");
    assert.equal(pool({}).room.name, "throne room");
    assert.equal(pool({ rooms: ["throne room"] }).method, "Oak trapdoor");
    assert.deepEqual([pool({ rooms: ["throne room"], stairs: ["Oak trapdoor"] }).room.name, pool({ rooms: ["throne room"], stairs: ["Oak trapdoor"] }).down], ["oubliette", { piece: "Oak trapdoor", options: ["Go-down", "Open"] }]);
    assert.equal(pool({ rooms: ["throne room", "oubliette"], stairs: ["Oak trapdoor"] }).action, "build");
    assert.match(go({}, rich, "oubliette", 67).why, /needs construction 68 for a Oak (?:trapdoor|ladder)/);
    // A room asked for by name goes the same way, and is there once it is dug.
    assert.equal(go({ rooms: ["garden"], stairs: ["Dungeon entrance"] }, has, "dungeon stairs").action, "dig");
    assert.equal(go({ rooms: ["garden", "dungeon stairs"], stairs: ["Dungeon entrance"] }, has, "dungeon corridor").action, "build-room");
});

test("house memory: stairs it left standing are its own, and the way down is used from then on", () => {
    const h = C.houseAfter({ owned: true, rooms: ["garden"] }, { stairsBuilt: "Dungeon entrance" }, []);
    assert.deepEqual(h.stairs, ["Dungeon entrance"]);
    assert.deepEqual(C.houseAfter(h, { roomBuilt: "dungeon stairs" }, []).rooms, ["garden", "dungeon stairs"]);
    assert.deepEqual(C.houseAfter(h, { stairsGone: "Dungeon entrance" }, []).stairs, []);
});

test("down the entrance, up again to leave: each click until it is on the other floor; at a stair to nowhere the room is asked for", async () => {
    let z = 1, dug = false, asked = null, open = false; const clicks = [];
    const locs = () => (z === 1 ? [{ name: "Oak trapdoor", x: 1, y: 1, options: open ? ["Go-down", "Close"] : ["Open", "Remove"] }] : [{ name: "Ladder", x: 1, y: 1, options: ["Climb", "Remove"] }]);
    const sdk = fakeSdk({ self: () => 1, location: () => ({ x: 6500, y: 100, z }), waitForTicks: async () => {}, getNearbyLocs: locs, getDialog: () => asked });
    const actions = fakeSdk({ interactLoc: async (l, option) => { clicks.push(option); if (option === "Open") open = true; else if (option === "Go-down") { if (dug) z = 0; else asked = { options: ["Yes", "No"] }; } else if (option === "Climb") z = 1; return { success: true }; },
        navigateDialog: async answers => { clicks.push(...answers); asked = null; dug = true; return { success: true }; } });
    const down = { piece: "Oak trapdoor", options: ["Go-down", "Open"] };
    assert.equal(await C.goDown({ sdk, actions, down, dig: false }), "nothing below");
    assert.equal(await C.goDown({ sdk, actions, down, dig: true }), "ok");
    assert.deepEqual([z, dug], [0, true]);
    assert.equal(await C.goUp({ sdk, actions }), "ok");
    assert.equal(z, 1);
    assert.equal(await C.goDown({ sdk: fakeSdk({ ...sdk, getNearbyLocs: () => [] }), actions, down, dig: false }), "no Oak trapdoor in the house");
});

test("the plugin goes down for a room or a piece below, builds the way down and leaves it standing, and climbs up before the portal", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const leave = async \(\) => \{\s*const up = await Construction\.goUp\(\{ sdk, actions \}\);/);
    assert.match(src, /step\.action === "dig"/); assert.match(src, /Construction\.goDown\(\{ sdk, actions, down: step\.down, dig: true \}\)/);
    assert.match(src, /result\.stairsBuilt = step\.method/); assert.match(src, /result\.stairsGone = step\.down\.piece/);
    const A = require("../../../src/Activity.LivingPlayer.js"), v = (step, result, xp = {}) => A.verdict({ do: "construct", skill: "construction", ...step }, { xp: {}, coins: 0 }, { xp, coins: 0 }, result);
    assert.equal(v({ action: "dig", room: { name: "dungeon stairs" } }, { roomBuilt: "dungeon stairs" }).status, "SUCCESS");
    assert.equal(v({ action: "dig", room: { name: "dungeon stairs" } }, { construct: ["no way"] }).status, "FAILED");
    assert.equal(v({ action: "build-stairs", method: "Dungeon entrance" }, { stairsBuilt: "Dungeon entrance" }).status, "SUCCESS");
});

test("the house is left by its portal's Enter: a number is no option of it", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /actions\.interactLoc\(\/\^portal\$\/i, "Enter"/);
    assert.doesNotMatch(src, /interactLoc\([^,()]*, \d/);
});

// Quest server, 27 Dec (Cold War, four of four): "Travel to your POH ..." was words with nothing in view.
test("a quest that is played at its own workshop table goes in by the house portal, and is not sent out for it", () => {
    const C2 = require("../../../src/Construction.LivingPlayer.js"), portal = { x: 2954, y: 3224, z: 0 };
    const words = { do: "qh-words", quest: "cold_war", why: "Travel to your POH or another POH with a Crafting table 3 or 4." };
    const step = C2.visitFor({ step: words, portal, here: { x: 2706, y: 3735, z: 0 } });
    assert.deepEqual([step.do, step.action, step.quest, step.area.x, step.area.y], ["construct", "visit", "cold_war", 2954, 3224]);
    assert.equal(C2.visitFor({ step: words, portal, here: { x: 6675, y: 6448, z: 1 } }), words, "in it already");
    assert.equal(C2.visitFor({ step: words, portal: null, here: { x: 2706, y: 3735, z: 0 } }), words);
    const talk = { do: "qh-npc", quest: "cold_war", why: "Talk to Larry." };
    assert.equal(C2.visitFor({ step: talk, portal, here: { x: 1, y: 1, z: 0 } }), talk);
    // In the house: its table is there to be used; Larry is not.
    const here = { x: 6675, y: 6448, z: 1 }, locs = [{ name: "Portal", options: ["Enter", "Lock"] }, { id: 6798, name: "Crafting table 3", options: ["Craft"] }];
    assert.equal(C2.outFirst({ here, step: { do: "qh-loc", quest: "cold_war", ids: [6798, 6799] }, locs }), null);
    assert.equal(C2.outFirst({ here, step: { ...talk, ids: [828] }, locs })?.action, "leave");
});

// Methods server, 24 Dec: in need of a marble block from the bank it stood in its new garden, took the house for a scene and teleported home.
test("inside its own house anything but building starts by leaving through the portal; another instance is no house", () => {
    const C2 = require("../../../src/Construction.LivingPlayer.js"), here = { x: 6675, y: 6448, z: 1 };
    const portal = { name: "Portal", options: ["Enter", "Lock", "Remove"] }, bank = { do: "withdraw", items: ["Marble block"] };
    const out = C2.outFirst({ here, step: bank, locs: [portal] });
    assert.equal(out.do, "construct"); assert.equal(out.action, "leave");
    assert.equal(C2.outFirst({ here: { ...here, z: 0 }, step: bank, locs: [{ name: "Guard hotspot", options: ["Build"] }] })?.action, "leave", "on the floor below too");
    assert.equal(C2.outFirst({ here, step: { do: "construct", action: "build" }, locs: [portal] }), null);
    assert.equal(C2.outFirst({ here, step: { do: "construct", action: "buy-house" }, locs: [portal] })?.action, "leave");
    assert.equal(C2.outFirst({ here, step: bank, locs: [{ name: "Portal", options: ["Enter"] }] }), null);
    assert.equal(C2.outFirst({ here: { x: 3200, y: 3200, z: 0 }, step: bank, locs: [portal] }), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const outOfHouse = Construction\.outFirst\([\s\S]{0,500}else if \(outOfHouse\) step = outOfHouse;[\s\S]{0,1000}else if \(\(here\?\.x \?\? 0\) >= Questing\.INSTANCE_X/);
});

test("a piece's materials leave the bank in one trip, as many whole pieces' worth as the bag takes (live 2026-12-25: one plank or stone a trip, thirty trips, nothing built)", () => {
    const go = (held, banked) => step(world(), poss({ Hammer: 1, Saw: 1, ...held }, banked));
    const w = go({ "Bronze nails": 2 }, { Plank: 30, "Bronze nails": 30 });
    assert.deepEqual([w.do, w.items, w.amounts], ["withdraw", ["Plank", "Bronze nails"], { Plank: 24, "Bronze nails": 22 }], "eight chairs of three");
    assert.deepEqual(go({ Plank: 1 }, { Plank: 5, "Iron nails": 9 }).amounts, { Plank: 5, "Iron nails": 6 }, "no more than the bank has");
    const throne = { ...crude, name: "Demonic throne", level: 1, inputs: [{ name: "Magic stone", count: 25 }], at: { house: true, furniture: "THRONE", spaces: [{ name: "Throne space", rooms: ["parlour"], slot: 1 }] } };
    const big = step(world({ methods: { construction: [throne] } }), poss({ Hammer: 1, Saw: 1 }, { "Magic stone": 75 }));
    assert.deepEqual([big.items, big.amounts], [["Magic stone"], { "Magic stone": 25 }], "a piece dearer than the usual load is taken whole");
});

test("a room that stands already is its own: seen by its spaces, no second one asked for (live 2026-12-25: 'the room was not offered')", () => {
    const locs = [{ name: "Larder space", options: ["Build"] }];
    const s = step(world({ methods: { construction: [larder, kitchen] } }), poss({ Hammer: 1, Saw: 1, Plank: 8, "Bronze nails": 8 }, {}, 100000), { pin: "Wooden larder", house: { owned: true } });
    assert.deepEqual([s.action, s.room.name, s.spaces], ["build-room", "kitchen", ["Larder space"]]);
    assert.equal(C.roomStands(s, locs), true);
    assert.equal(C.roomStands(s, [{ name: "Chair space", options: ["Build"] }]), false);
    assert.equal(C.roomStands({ ...s, spaces: ["Centrepiece space"] }, [{ name: "Centrepiece space" }]), false, "a garden's is the exit portal's too");
    assert.equal(C.roomStands({ room: s.room }, locs), false);
});

test("the sawmill's menu names the wood and its price, not the log (live 2026-12-25: 'no Oak logs; it offers Wood - 100gp, Oak - 250gp')", () => {
    const menu = ["Wood - 100gp", "Oak - 250gp", "Teak - 500gp", "Rosewood - 7,500gp"], pick = log => menu.filter(m => C.millLabel(log).test(m));
    assert.deepEqual([pick("Logs"), pick("Oak logs"), pick("Teak logs"), pick("Rosewood logs")], [["Wood - 100gp"], ["Oak - 250gp"], ["Teak - 500gp"], ["Rosewood - 7,500gp"]]);
    assert.ok(C.millLabel("Oak logs").test("Oak logs") && C.millLabel("Logs").test("Logs") && C.millLabel("Oak").test("Oak"), "the names as they were");
    assert.match(require("./fixtures/source.cjs").source(), /makeFromMenu\(Construction\.millLabel\(step\.menu\), 28/);
});

test("a space another piece stands on: that one comes out first, and the last one built stays (live 2026-12-25: the oubliette's Oak ladder)", () => {
    const ladder = (name, planks, slot) => ({ ...crude, name, level: 68, xp: 100, inputs: [{ name: planks, count: 5 }], at: { house: true, furniture: name, spaces: [{ name: "Ladder space", rooms: ["oubliette"], slot }] } });
    const w = world({ methods: { construction: [ladder("Oak ladder", "Oak plank", 1), ladder("Teak ladder", "Teak plank", 2), OAK] } });
    const plan = step(w, poss({ Hammer: 1, Saw: 1, "Teak plank": 10 }), { level: 80, pin: "Teak ladder", house: { owned: true, rooms: ["oubliette"] } });
    assert.deepEqual([plan.action, plan.others], ["build", ["Oak ladder"]]);
    const src = require("./fixtures/source.cjs").source();
    // In the game all three are a plain "Ladder" (13328-13330; live 2026-12-25: "No Ladder space" beside the one to take out).
    const loc = (name, more = {}) => ({ name, options: ["Climb", "Remove-room", "Remove"], x: 1, y: 1, distance: 3, ...more });
    const it = { method: "Teak ladder", others: ["Oak ladder"] };
    assert.deepEqual(C.standing(it, [loc("Oak trapdoor"), loc("Ladder")]), { loc: loc("Ladder"), other: true });
    assert.equal(C.standing(it, [loc("Ladder", { options: ["Climb"] }), loc("Bladder")]), null, "not one it can take out");
    assert.deepEqual(C.standing({ method: "Crude chair", others: ["Oak chair"] }, [loc("Oak chair", { distance: 1 }), loc("Crude chair")]), { loc: loc("Crude chair"), other: false }, "its own first");
    assert.match(src, /Construction\.standing\(step, /);
    assert.match(src, /if \(swapped && n === sets - 1\) break;/);
});
