"use strict";
const { fakeSdk } = require("./fixtures/sdk.cjs");
const test = require("node:test");
const assert = require("node:assert");
const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
const { next, afterCatch, methods } = require("../../../src/Life.LivingPlayer.js");
const { reserve, shortfalls } = require("../../../src/Supplies.LivingPlayer.js");
const Train = require("../../../src/data/skilling/Train.LivingPlayer.js");
const Acquire = require("../../../src/data/economy/Acquire.LivingPlayer.js");

// Bold (risk 80): eight portions to a fight and a batch of eight, the amounts the food tests count in.
const persona = { aspiration: "wealth", thrift: 70, patience: 50, risk: 80 };
const sections = level => Train.methodsFor("fishing", level, { members: false });
// `bankedRaw`: that many Raw shrimps in an open bank (the bank a step reads, not only a total), unless `bank` gives its items.
const input = (level, inv, { bank = null, ...extra } = {}) => ({ level, sections: sections(level), poss: possessions({ inventory: inv, ...(bank || extra.bankedRaw ? { bankOpen: true, bank: bank ?? [{ name: "Raw shrimps", amount: extra.bankedRaw }] } : {}) }), persona, acquire: Acquire, here: { x: 3222, y: 3218 }, free: 28 - inv.length, ...extra });

test("a failed purchase still permits a free net or another permitted supplier", () => {
    const failed = () => true;
    const base = input(1, [{ name: "Coins", amount: 100 }], { failed });
    const free = next({ ...base, acquire: { plan: () => ({ route: { via: "shop", keepers: ["Closed"] },
        alternatives: [{ via: "spawn", at: [[3223,3218,0]] }] }) } });
    assert.equal(free.do, "fetch");
    const acquire = { plan: () => ({ route: { via: "shop", keepers: ["Closed"] },
        alternatives: [{ via: "shop", keepers: ["Open"] }] }) };
    const alt = next({ ...base, acquire, alternativeShops: (_, first, others) => others.filter(k => !first.includes(k)) });
    assert.deepStrictEqual(alt.keepers, ["Open"]);
    const missing = next({ ...base, acquire });
    assert.equal(missing.do, "idle");
    assert.match(missing.why, /Small fishing net/);
    const banked = next(input(1, [], { failed, bank: [{ name: "Small fishing net", amount: 1 }] }));
    assert.equal(banked.do, "withdraw");
});

test("a penniless new character walks to a free net spawn", () => {
    const step = next(input(1, []));
    assert.strictEqual(step.do, "fetch");
    assert.strictEqual(step.item, "Small fishing net");
    assert.deepStrictEqual([step.tile.x, step.tile.y], [3244, 3159]);
});

test("a character holding a net fishes it, and sells when wealthy", () => {
    const step = next(input(1, [{ name: "Small fishing net", amount: 1 }]));
    assert.strictEqual(step.do, "fish");
    assert.strictEqual(step.option, "Net");
    assert.strictEqual(step.whenFull, "sell");
});

test("a modest, spendthrift character banks instead", () => {
    assert.strictEqual(afterCatch({ persona: { aspiration: "maxing", thrift: 20 } }), "bank");
});

test("at level 20 with a net but no fly rod it keeps netting; with the rod it changes method", () => {
    assert.strictEqual(next(input(20, [{ name: "Small fishing net", amount: 1 }])).method, "net fishing");
    const rod = next(input(20, [{ name: "Fly fishing rod", amount: 1 }, { name: "Feather", amount: 50 }, { name: "Small fishing net", amount: 1 }]));
    assert.strictEqual(rod.method, "fly fishing");
    assert.strictEqual(rod.option, "Lure");
});

test("without the economy package a tool-less character idles instead of guessing", () => {
    assert.strictEqual(next(input(1, [], { acquire: null })).do, "idle");
});

test("supplies: thrift sets the coin reserve and tools are reserved", () => {
    const r = reserve({ persona, work: { name: "fly fishing", tools: ["Fly fishing rod"], consumes: { Feather: 10 } } });
    assert.strictEqual(r.coins, 450);
    assert.ok(r.items.some(i => i.item === "Fly fishing rod"));
    const short = shortfalls(r, possessions({ inventory: [{ name: "Fly fishing rod", amount: 1 }] }));
    assert.deepStrictEqual(short.map(s => s.item), ["Feather"]);
});

test("methods never offer quest-gated sections", () => {
    assert.ok(methods({ level: 60, sections: sections(60), poss: possessions({}) }).every(m => !/camdozaal/i.test(m.wiki ?? "")));
});

test("a spawn in the Wilderness or far away is never chosen; an empty spawn falls through to a shop", () => {
    const base = input(1, [{ name: "Coins", amount: 60 }]);
    const Places = require("../../../src/Places.LivingPlayer.js");
    let places = {};
    for (const [x, y] of [[3244, 3159], [3245, 3156]]) places = Places.note(places, Places.key("spawn", x, y), false, 1000);
    const step = next({ ...base, places, now: 2000 });
    assert.strictEqual(step.do, "buy");
    assert.strictEqual(step.via, "shop");
    assert.ok(step.keepers.length > 0);
    // Penniless with every spawn found empty lately: it waits at the nearest for a respawn (it cannot buy).
    const penniless = next({ ...input(1, []), places, now: 2000 });
    assert.deepStrictEqual([penniless.do, penniless.wait], ["fetch", true]);
    // The memory is temporary: an hour later the nearest spawn is worth a look again.
    assert.strictEqual(next({ ...input(1, []), places, now: 1000 + 60 * 60 * 1000 }).do, "fetch");
});

test("a tool it lately failed to buy is not chosen again (buyFailed): no 76 idles in 5 minutes for one net", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    let places = {};
    for (const [x, y] of [[3244, 3159], [3245, 3156]]) places = Places.note(places, Places.key("spawn", x, y), false, 1000);
    const base = { ...input(1, [{ name: "Coins", amount: 60 }]), places, now: 2000 };
    assert.strictEqual(next(base).do, "buy");
    const step = next({ ...base, failed: n => n === "Small fishing net" });
    assert.ok(!(step.do === "buy" && step.item === "Small fishing net"), JSON.stringify(step));
});

// Live 2026-12-24 (13 of 17 fishing methods): a bot asked for raw bass went looking for a small net; only four catches were ever fished.
const row = (name, tool, option, spot, level, inputs = []) => ({ skill: "fishing", kind: "gather", name, level, tools: [[tool]], inputs, outputs: [name], at: { npcs: ["Fishing spot"], locs: [], option, spot } });
test("a fishing method asked for is fished with its own tool, at its own spot, with its own option", () => {
    const bass = row("Raw bass", "Big fishing net", "Big Net", "Big Net/Harpoon", 46);
    const s = next(input(46, [{ name: "Big fishing net", amount: 1 }], { pin: bass }));
    assert.deepEqual([s.do, s.option, s.spot, s.spotTool, s.catches], ["fish", "Big Net", "big_net", "BIG_NET", ["Raw bass"]]);
    const spots = [["Lobster pot", "Cage", "Cage/Harpoon", "LOBSTER_POT"], ["Lobster pot", "Cage", "Cage", "DARK_CRAB_POT"], ["Harpoon", "Harpoon", "Net/Harpoon", "SHARK_HARPOON"], ["Fishing rod", "Bait", "Lure/Bait", "PIKE_ROD"], ["Barbarian rod", "Use-rod", "Use-rod", "BARBARIAN_ROD"]];
    for (const [tool, option, spot, key] of spots) assert.equal(next(input(90, [{ name: tool, amount: 1 }], { pin: row("X", tool, option, spot, 1) })).spotTool, key, spot);
});

test("its bait is whichever of the kinds it has; none banked or carried is bought, and it does not net shrimps instead", () => {
    const any = ["Fishing bait", "Feather", "Roe"], trout = row("Leaping trout", "Barbarian rod", "Use-rod", "Use-rod", 48, [{ name: "Fishing bait", count: 1, any }]);
    assert.equal(next(input(48, [{ name: "Barbarian rod", amount: 1 }, { name: "Feather", amount: 50 }], { pin: trout })).do, "fish");
    const bank = next(input(48, [{ name: "Barbarian rod", amount: 1 }], { pin: trout, bank: [{ name: "Feather", amount: 500 }] }));
    assert.deepEqual([bank.do, bank.items, bank.amounts], ["withdraw", ["Feather"], { Feather: 100 }]);
    const asked = [];
    next(input(48, [{ name: "Small fishing net", amount: 1 }, { name: "Coins", amount: 900 }], { pin: trout, itemId: n => (n === "Barbarian rod" ? 11323 : null), acquire: { plan: (id, n) => { asked.push([id, n]); return { route: null, alternatives: [] }; } } }));
    assert.deepEqual(asked[0], [11323, "Barbarian rod"]);
    // Leaping trout and leather boots are not "Raw ..." and are put away all the same.
    const full = next(input(48, [{ name: "Barbarian rod", amount: 1 }], { pin: trout, full: true, raw: ["Leaping trout"], persona: { ...persona, aspiration: "x", thrift: 10 } }));
    assert.deepEqual([full.do, full.items], ["bank", ["Leaping trout"]]);
    assert.match(require("./fixtures/source.cjs").source(), /: lifeStep\(pinned\?\.capability === "fish"/);
});

test("a full load is sold at a fishing shop by a wealth-minded character", () => {
    const step = next({ ...input(5, [{ name: "Small fishing net", amount: 1 }]), full: true, raw: ["Raw shrimps"] });
    assert.strictEqual(step.do, "sell");
    assert.deepStrictEqual(step.items, ["Raw shrimps"]);
    assert.ok(step.keepers.includes("Gerrant"));
});

test("at level 20 it buys a fly rod and feathers only from money above the reserve", () => {
    const net = [{ name: "Small fishing net", amount: 1 }];
    assert.strictEqual(next(input(20, [...net, { name: "Coins", amount: 60 }])).do, "fish", "60 coins buys no rod and a load of feathers");
    // The reserve is kept down to its last 100 coins for the skill's tools: 400 coins with a 450 reserve buys the rod.
    const saver = next({ ...input(20, []), poss: possessions({ inventory: [...net, { name: "Coins", amount: 400 }], reserveCoins: 450 }) });
    assert.deepStrictEqual([saver.do, saver.item], ["buy", "Fly fishing rod"]);
    assert.strictEqual(next({ ...input(20, []), poss: possessions({ inventory: [...net, { name: "Coins", amount: 150 }], reserveCoins: 450 }) }).do, "fish");
    const rich = next(input(20, [...net, { name: "Coins", amount: 3000 }]));
    assert.strictEqual(rich.do, "buy");
    assert.strictEqual(rich.upgrade, true);
    assert.strictEqual(rich.item, "Fly fishing rod");
    const rod = next(input(20, [...net, { name: "Fly fishing rod", amount: 1 }, { name: "Coins", amount: 3000 }]));
    assert.strictEqual(rod.item, "Feather");
    assert.strictEqual(rod.amount, 100);
});

test("account modes change the same fishing scenario; restrictions win over the persona", () => {
    const Account = require("../../../src/Account.LivingPlayer.js");
    const net = [{ name: "Small fishing net", amount: 1 }];
    const full = (mode, catchOf = { raw: ["Raw shrimps"] }) => next({ ...input(5, net), full: true, ...catchOf, policy: Account.policy({ mode, build: "wealth", persona }) });
    assert.strictEqual(full("none").do, "sell");
    assert.strictEqual(full("ironman").do, "cook", "an ironman cooks its own catch first");
    const cooked = { cooked: ["Shrimps"] };
    assert.strictEqual(full("ironman", cooked).do, "bank", "a wealth-minded ironman still keeps its fish");
    assert.strictEqual(full("ultimate", cooked).do, "sell", "an ultimate cannot bank");
    // A hardcore account does not walk as far for a free item it can buy.
    const acquire = { ...Acquire, plan: () => ({ route: { via: "spawn", at: [[3244, 3159, 0]] }, alternatives: [{ via: "shop", price: 5, keepers: ["Gerrant"] }] }) };
    const far = { ...input(1, [{ name: "Coins", amount: 60 }]), acquire, here: { x: 3244 - 90, y: 3159 } };
    assert.strictEqual(next({ ...far, policy: Account.policy({ mode: "none", persona }) }).do, "fetch");
    assert.strictEqual(next({ ...far, policy: Account.policy({ mode: "hardcore", persona }) }).do, "buy");
});

test("a Group Ironman takes a tool from the group's storage before buying or fetching one", () => {
    const Account = require("../../../src/Account.LivingPlayer.js");
    const poss = possessions({ inventory: [{ name: "Coins", amount: 60 }], lastShared: { items: { "small fishing net": 1 } } });
    const step = next({ ...input(1, []), poss, groupStorage: true, policy: Account.policy({ mode: "group", persona }) });
    assert.deepStrictEqual([step.do, step.from, step.item], ["withdraw", "group storage", "Small fishing net"]);
    const solo = next({ ...input(1, []), poss, groupStorage: true, policy: Account.policy({ mode: "ironman", persona }) });
    assert.notStrictEqual(solo.do, "withdraw", "a solo ironman has no group storage");
});

test("a skiller or a Hardcore leaves when attacked; a main keeps fishing", () => {
    const Account = require("../../../src/Account.LivingPlayer.js");
    const net = [{ name: "Small fishing net", amount: 1 }];
    const under = policy => next({ ...input(1, net), attacked: true, policy });
    assert.strictEqual(under(Account.policy({ build: "skiller", persona })).do, "flee");
    assert.strictEqual(under(Account.policy({ mode: "hardcore", persona })).do, "flee");
    assert.strictEqual(under(Account.policy({ build: "main", persona })).do, "fish");
});

test("a net left in the bank is withdrawn, not fished with and not fetched again", () => {
    const poss = possessions({ inventory: [], bankOpen: true, bank: [{ name: "Small fishing net", count: 1 }] });
    const step = next({ ...input(1, []), poss });
    assert.strictEqual(step.do, "withdraw");
    assert.strictEqual(step.from, "bank");
    assert.deepStrictEqual(step.items, ["Small fishing net"]);
});

test("a banked fly rod and feathers are a free upgrade over the net at hand", () => {
    const poss = possessions({ inventory: [{ name: "Small fishing net", amount: 1 }], bankOpen: true, bank: [{ name: "Fly fishing rod", count: 1 }, { name: "Feather", count: 200 }] });
    const step = next({ ...input(20, []), poss });
    assert.strictEqual(step.do, "withdraw");
    assert.deepStrictEqual(step.items.sort(), ["Feather", "Fly fishing rod"]);
    assert.strictEqual(step.upgrade, true);
});

test("an Ultimate Ironman has no bank to withdraw from", () => {
    const Account = require("../../../src/Account.LivingPlayer.js");
    const poss = possessions({ inventory: [], bankOpen: true, bank: [{ name: "Small fishing net", count: 1 }] });
    const step = next({ ...input(1, []), poss, policy: Account.policy({ mode: "ultimate", build: "main", persona }) });
    assert.notStrictEqual(step.do, "withdraw");
});

test("a cooked load is put away before the next trip, so trips do not shrink", () => {
    const net = { name: "Small fishing net", amount: 1 };
    const half = next(input(1, [net, ...Array(14).fill({ name: "Shrimps", amount: 1 })], { cooked: ["Shrimps"], cookedCount: 14 }));
    assert.ok(["bank", "sell"].includes(half.do), half.do);
    assert.deepStrictEqual(half.items, ["Shrimps"]);
    // A few cooked fish (food it carries) do not send it to the bank.
    const few = next(input(1, [net, ...Array(3).fill({ name: "Shrimps", amount: 1 })], { cooked: ["Shrimps"], cookedCount: 3 }));
    assert.strictEqual(few.do, "fish");
});

test("a fisher who cooks each load: fills up, cooks, banks the cooked fish (keeping its net), fishes again", () => {
    const net = { name: "Small fishing net", amount: 1 };
    const cook = { ...persona, aspiration: "maxing", patience: 55, likes: { cooking: 1 } };
    const full = next(input(1, [net, ...Array(27).fill({ name: "Raw shrimps", amount: 1 })], { persona: cook, full: true, raw: ["Raw shrimps"] }));
    assert.strictEqual(full.do, "cook");
    const cooked = next(input(1, [net, ...Array(20).fill({ name: "Shrimps", amount: 1 })], { persona: cook, cooked: ["Shrimps"], cookedCount: 20 }));
    assert.deepStrictEqual([cooked.do, cooked.items], ["bank", ["Shrimps"]]);
});

test("a patient batch cook banks raw loads, then withdraws and cooks them in a loop, then goes back to fishing", () => {
    const net = { name: "Small fishing net", amount: 1 };
    const batcher = { ...persona, aspiration: "maxing", patience: 80, likes: { cooking: 1, repetition: 1 } };
    const raw27 = Array(27).fill({ name: "Raw shrimps", amount: 1 });
    // Fishing phase: a full load of raw goes to the bank uncooked.
    const banking = next(input(1, [net, ...raw27], { persona: batcher, full: true, raw: ["Raw shrimps"], bankedRaw: 30 }));
    assert.deepStrictEqual([banking.do, banking.items], ["bank", ["Raw shrimps"]]);
    // Enough raw banked: start cooking them, a bag at a time.
    const start = next(input(1, [net], { persona: batcher, bankedRaw: 110 }));
    assert.deepStrictEqual([start.do, start.items, start.batch], ["withdraw", ["Raw shrimps"], "cooking"]);
    assert.strictEqual(start.amounts["Raw shrimps"], 27);
    // While cooking the bank down: cook what it carries, bank the cooked, take the next bag.
    assert.strictEqual(next(input(1, [net, ...raw27], { persona: batcher, full: true, raw: ["Raw shrimps"], bankedRaw: 83, draining: true })).do, "cook");
    assert.strictEqual(next(input(1, [net, ...Array(20).fill({ name: "Shrimps", amount: 1 })], { persona: batcher, cooked: ["Shrimps"], cookedCount: 20, bankedRaw: 83, draining: true })).do, "bank");
    assert.strictEqual(next(input(1, [net], { persona: batcher, bankedRaw: 83, draining: true })).do, "withdraw");
    // The bank is out of raw fish: back to fishing.
    const done = next(input(1, [net], { persona: batcher, bankedRaw: 0, draining: true }));
    assert.deepStrictEqual([done.do, done.batch], ["fish", "fishing"]);
});

test("fishing for combat food: cooks each load at once, even a batch cook or one who would sell; takes banked raw out first", () => {
    const net = { name: "Small fishing net", amount: 1 };
    const raw27 = Array(27).fill({ name: "Raw shrimps", amount: 1 });
    const batcher = { ...persona, aspiration: "maxing", patience: 80, likes: { cooking: 1, repetition: 1 } };
    const seller = { aspiration: "wealth", patience: 20, thrift: 70 };
    // Without forFood the batch cook banks the raw load; with it, it cooks now.
    assert.strictEqual(next(input(1, [net, ...raw27], { persona: batcher, full: true, raw: ["Raw shrimps"], bankedRaw: 30 })).do, "bank");
    assert.strictEqual(next(input(1, [net, ...raw27], { persona: batcher, full: true, raw: ["Raw shrimps"], bankedRaw: 30, forFood: true })).do, "cook");
    // An impatient wealth fisher would sell the catch; needing food, it cooks it.
    assert.notStrictEqual(next(input(1, [net, ...raw27], { persona: seller, full: true, raw: ["Raw shrimps"] })).do, "cook");
    assert.strictEqual(next(input(1, [net, ...raw27], { persona: seller, full: true, raw: ["Raw shrimps"], forFood: true })).do, "cook");
    // Raw fish already in the bank: take them out to cook rather than fish more.
    const w = next(input(1, [net], { persona: batcher, bankedRaw: 36, forFood: true }));
    assert.deepStrictEqual([w.do, w.items], ["withdraw", ["Raw shrimps"]]);
    // A fight's worth and some for burning, not a bag (Bot 7547, 23 raw shrimps for 5 food, then no room for its runes, 2026-12-20).
    assert.strictEqual(w.amounts["Raw shrimps"], 11);
    // A quest limit of three portions are still a normal batch of eight: a walk to a range is not for five fish (owner, 2026-12-20).
    assert.strictEqual(next(input(1, [net], { persona: batcher, bankedRaw: 36, forFood: true, foodWant: 3 })).amounts["Raw shrimps"], 8);
    // What it took out (a bag short of full) is cooked next, not fished over and banked again (live: Bot 5178, withdraw 24 / bank 24).
    const raw24 = Array(24).fill({ name: "Raw shrimps", amount: 1 });
    assert.strictEqual(next(input(1, [net, ...raw24], { persona: batcher, raw: ["Raw shrimps"], forFood: true })).do, "cook");
});

test("fishing for coins (a tool it cannot otherwise get) sells the load, even a cook", () => {
    const net = { name: "Small fishing net", amount: 1 };
    const raw27 = Array(27).fill({ name: "Raw shrimps", amount: 1 });
    const cook = { ...persona, aspiration: "maxing", patience: 50, likes: { cooking: 1 } };
    assert.strictEqual(next(input(1, [net, ...raw27], { persona: cook, full: true, raw: ["Raw shrimps"] })).do, "cook");
    assert.strictEqual(next(input(1, [net, ...raw27], { persona: cook, full: true, raw: ["Raw shrimps"], forCoins: true })).do, "sell");
});

test("every spawn near found empty lately: it waits at the nearest rather than give up", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    const { toolStep } = require("../../../src/Life.LivingPlayer.js");
    const A = require("../../../src/Account.LivingPlayer.js");
    const rules = A.policy({ mode: "none", build: "main", persona });
    const first = toolStep({ tool: "Small fishing net", id: 303, forMethod: "fishing", poss: possessions({ inventory: [] }), rules, acquire: Acquire, persona, here: { x: 3222, y: 3218 }, now: 1000 });
    assert.strictEqual(first.do, "fetch");
    let places = {};
    const spots = (Acquire.plan(303, "Small fishing net", { coins: 0, persona, owned: false }).alternatives ?? []).concat(Acquire.plan(303, "Small fishing net", { coins: 0, persona, owned: false }).route).filter(r => r?.via === "spawn").flatMap(r => r.at ?? []);
    for (const s of spots) places = Places.note(places, Places.key("spawn", s[0], s[1]), false, 1000);
    const waited = toolStep({ tool: "Small fishing net", id: 303, forMethod: "fishing", poss: possessions({ inventory: [] }), rules, acquire: Acquire, persona, here: { x: 3222, y: 3218 }, places, now: 2000 });
    assert.deepStrictEqual([waited?.do, waited?.wait], ["fetch", true]);
});

test("a quest item no keeper it can reach sells is bought on the Exchange instead (audit 2026-12-22: Bucket of milk)", () => {
    const { toolStep } = require("../../../src/Life.LivingPlayer.js");
    const A = require("../../../src/Account.LivingPlayer.js");
    const rules = A.policy({ mode: "none", build: "main", persona });
    const acquire = { plan: () => ({ route: { via: "shop", keepers: [{ npc: "Shop keeper" }], price: 6 }, alternatives: [{ via: "ge", price: 30 }] }) };
    const poss = possessions({ inventory: [{ name: "Coins", amount: 5000 }] });
    const args = { tool: "Bucket of milk", id: 1927, forMethod: "questing", poss, rules, acquire, persona, here: { x: 3222, y: 3218 } };
    assert.strictEqual(toolStep(args).via, "shop");
    const ge = toolStep({ ...args, skipShop: true });
    assert.deepStrictEqual([ge?.do, ge?.via, ge?.implemented], ["buy", "ge", true]);
    // An ironman has no Exchange: nothing, as before.
    assert.strictEqual(toolStep({ ...args, skipShop: true, rules: A.policy({ mode: "ironman", build: "main", persona }) }), null);
});

test("a price it could not pay is remembered until it buys the item; other steps leave it", () => {
    const { unaffordableAfter } = require("../../../src/Life.LivingPlayer.js");
    const buy = { do: "buy", item: "Bucket", via: "shop" };
    const short = unaffordableAfter({}, buy, { shop: "cannot afford 2" }, 1000);
    assert.deepStrictEqual(short, { bucket: { price: 2, at: 1000 } });
    assert.strictEqual(unaffordableAfter(short, { do: "fish" }, {}), short);
    assert.deepStrictEqual(unaffordableAfter(short, buy, { bought: true }), {});
    assert.deepStrictEqual(unaffordableAfter(short, buy, { shop: "sold out" }), short);
    // A buy that failed with no price (the shop did not open, the Exchange refused) is remembered as one it cannot buy, for buyFailed.
    assert.deepStrictEqual(unaffordableAfter({}, buy, { shop: "did not open" }, 2000, { status: "FAILED" }), { bucket: { price: null, unreachable: true, at: 2000, n: 1 } });
    assert.deepStrictEqual(unaffordableAfter({}, { do: "buy", item: "Bronze axe", via: "ge" }, {}, 2000, { status: "UNSUPPORTED" }), { "bronze axe": { price: null, unreachable: true, via: "ge", at: 2000, n: 1 } });
    assert.deepStrictEqual(unaffordableAfter({}, buy, { shop: "danger on the way" }, 2000, { status: "UNREACHABLE" }), {}, "a danger passes: not remembered here");
});

test("a fishing method with no usable spot nearby is passed over for one that has one (live: bait fishing, 19 tries)", () => {
    const kit = [{ name: "Fishing rod", amount: 1 }, { name: "Fishing bait", amount: 50 }, { name: "Small fishing net", amount: 1 }];
    const best = next(input(10, kit));
    const other = next(input(10, kit, { spotKnown: kind => kind !== best.spot }));
    assert.strictEqual(other.do, "fish");
    assert.notStrictEqual(other.spot, best.spot, "the method without a usable spot is passed over");
    // No known usable site means defer instead of buying more tools for the same trip.
    assert.strictEqual(next(input(10, kit, { spotKnown: () => false })).do, "idle");
});

test("an errand for coins: what it withdrew to sell is kept until sold (live: Bot 5178 withdrew ore, then banked it for combat, over and over)", () => {
    const Life = require("../../../src/Life.LivingPlayer.js");
    const s = Life.sellingAfter(null, { do: "withdraw", forMethod: "coins", items: ["Copper ore", "Tin ore"] }, 1000);
    assert.deepStrictEqual([...Life.sellingNow(s, 2000)], ["copper ore", "tin ore"]);
    assert.strictEqual(Life.sellingAfter(s, { do: "bank" }, 2000), s, "still on its way to sell");
    assert.strictEqual(Life.sellingAfter(s, { do: "sell" }, 3000), null, "sold");
    assert.deepStrictEqual([...Life.sellingNow(s, 1000 + 21 * 60000)], [], "forgotten after 20 minutes");
    assert.strictEqual(Life.sellingAfter(null, { do: "withdraw", forMethod: "cooking", items: ["Raw shrimps"] }, 1000), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Fighting\.makeRoom\(\{ carried: inv\.map\(i => i\.name\)\.filter\(n => !selling\.has/);
});

test("a shop with no keeper it can reach is remembered as unreachable, and a purchase forgets it", () => {
    const { unaffordableAfter } = require("../../../src/Life.LivingPlayer.js");
    const buy = { do: "buy", item: "Comp ogre bow", via: "shop" };
    const away = unaffordableAfter({}, buy, { shop: "no keeper it can reach" }, 1000);
    assert.deepStrictEqual(away, { "comp ogre bow": { price: null, unreachable: true, at: 1000 } });
    assert.deepStrictEqual(unaffordableAfter(away, buy, { bought: true }), {});
});

test("cash: a float by thrift, the rest banked when at a bank, a trip only for a big stack, and coins taken out to buy", () => {
    const S = require("../../../src/Supplies.LivingPlayer.js");
    const thrifty = { thrift: 100 }, spender = { thrift: 0 };
    assert.deepStrictEqual([S.cashFloat(thrifty), S.cashFloat(spender)], [50, 500]);
    // At a bank: what is over the float goes in; small change stays.
    assert.strictEqual(S.cashToBank({ carried: 25000, persona: thrifty }), 24950);
    assert.strictEqual(S.cashToBank({ carried: 120, persona: thrifty }), 0);
    assert.strictEqual(S.cashToBank({ carried: 3000, need: 1000, persona: spender }), 2000);
    // A trip of its own: 2,000 over the float for the thriftiest, 10,000 for a spender.
    assert.deepStrictEqual([S.cashErrand({ carried: 2050, persona: thrifty }), S.cashErrand({ carried: 2000, persona: thrifty })], [true, false]);
    assert.deepStrictEqual([S.cashErrand({ carried: 10000, persona: spender }), S.cashErrand({ carried: 10500, persona: spender })], [false, true]);
    // Taking coins out: the shortfall plus its float; nothing when it carries enough or the bank it has seen is too poor. A bank it has
    // never opened is looked in (a new account s 25 coins are there, live 2026-12-21): the withdraw records what the bank holds.
    assert.strictEqual(S.cashFor({ carried: 10, banked: 25000, need: 300, persona: thrifty }), 340);
    assert.strictEqual(S.cashFor({ carried: 400, banked: 25000, need: 300, persona: thrifty }), 0);
    assert.strictEqual(S.cashFor({ carried: 0, banked: null, need: 300, persona: thrifty }), 350, "a bank never opened: it looks");
    assert.strictEqual(S.cashFor({ carried: 0, banked: null, need: 1, persona: thrifty }), 51, "a 1 gp hammer with 25 coins in an unseen bank");
    assert.strictEqual(S.cashFor({ carried: 0, banked: 0, need: 300, persona: thrifty }), 0, "a bank it saw empty: no trip");
    assert.strictEqual(S.cashFor({ carried: 0, banked: 200, need: 300, persona: thrifty }), 0);
    assert.strictEqual(S.cashFor({ carried: 0, banked: 320, need: 300, persona: thrifty }), 320);
});

test("cash wiring: a shop or Exchange buy takes its coins out first, a big stack is banked, and any bank visit puts the extra away", () => {
    const src = require("./fixtures/source.cjs").source();
    const { purchaseCost, reserve } = require("../../../src/Supplies.LivingPlayer.js"), X = require("../../../src/Exchange.LivingPlayer.js");
    const cost = (step, facts = {}) => purchaseCost({ do: "buy", ...step }, { persona, ...facts });
    assert.strictEqual(cost({ via: "shop", amount: 2 }, { value: 100 }), 2 * 155);
    assert.strictEqual(cost({ via: "shop", amount: 2 }, { value: 100, shown: 900 }), 900, "the price the shop showed");
    // On the Exchange the bid (the dearer of plan and guide), and the reserve it must keep, so that Exchange.affordable then agrees.
    const ge = cost({ via: "ge", implemented: true, amount: 3, price: 40 }, { guide: 100 }), keep = reserve({ persona }).coins;
    assert.strictEqual(ge, 3 * X.bidPrice(100) + keep);
    assert.strictEqual(cost({ via: "ge", implemented: true, amount: 30, price: 40, budget: 200 }, { guide: 100 }), 200 + keep, "never more than it means to spend");
    for (const none of [cost({ via: "ge", amount: 1, price: 40 }), cost({ via: "shop" }, { banks: false }), cost({ do: "fish", via: "shop" })]) assert.strictEqual(none, 0);
    assert.match(src, /cashErrand\(\{ carried: coinsHeld\(sdk\), need: Questing\.purseFor\(step\), persona \}\)\) \{\n\s+step = \{ do: "bank", items: \[\], cash: true/);
    // A fighter banks its stack before its next fight (not while something attacks it): the errand skips flee and recover, not fight.
    assert.match(src, /\} else if \(!Life\.strandedNow\(life, now, here\) && !\["flee", "recover", "bank", "withdraw", "sell", "watch", "leave-scene"\]\.includes\(step\.do\) && !\(step\.do === "fight" && attacked\) && policy\.bank !== false && cashErrand/);
    assert.match(src, /for \(const name of step\.items\) await actions\.depositItem\([^\n]*\n\s+await bankCash\(\);/);
    assert.match(src, /if \(!step\.items\.some\(n => \/\^coins\$\/i\.test\(n\)\)\) await bankCash\(\);/);
});

test("the plugin: a fishing spot behind a requirement is gated and the next taken; gated spots count as unknown", () => {
    const src = require("./fixtures/source.cjs").source();
    // Which spot is taken, and what is passed over: reachableSpot (activity.test.cjs). Here: what it passed over is remembered.
    assert.match(src, /for \(const s of chosen\.gated\) \{ places = Places\.gate\(places, s\.x, s\.y, now\);/);
    assert.match(src, /spotKnown: \(kind, ids\) => [^\n]*!Places\.gatedNear\(places, s\.x, s\.y, now\)/);
});

test("a fisher with a few hundred coins buys the fly rod and the feathers it can afford (Hazel at 34 with 399 net-fished for good, 2026-12-20)", () => {
    const { upgradeSpend } = require("../../../src/Life.LivingPlayer.js");
    const fly = { tools: ["Fly fishing rod"], consumes: { Feather: 10 } };
    const price = n => ({ "Fly fishing rod": 5, Feather: 3 })[n];
    assert.deepStrictEqual(upgradeSpend({ ...fly, missing: ["Fly fishing rod", "Feather"] }, 300, price), { amounts: { "Fly fishing rod": 1, Feather: 98 }, cost: 299 });
    assert.deepStrictEqual(upgradeSpend({ ...fly, missing: ["Feather"] }, 1000, price), { amounts: { Feather: 100 }, cost: 300 });   // the usual stock at most
    assert.strictEqual(upgradeSpend({ ...fly, missing: ["Fly fishing rod", "Feather"] }, 80, price), null);                         // not even a load
    // Through next(): at 34 with a net and 399 coins it goes to buy the rod.
    const poss = possessions({ inventory: [{ name: "Small fishing net", amount: 1 }, { name: "Coins", amount: 399 }] });
    const step = next({ ...input(34, []), poss, priceOf: id => ({ 309: { buy: 5 }, 314: { buy: 3 } })[id] ?? null });
    assert.deepStrictEqual([step.do, step.item, step.upgrade], ["buy", "Fly fishing rod", true]);
});

test("the plugin: stranded upstairs goes home; the exchange counts bank stacks by count (Bot 7154, Mid 5, 2026-12-20)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Life\.strandedNow\(life, now, here\) && [^\n]*\(awayFromHome \|\| \(here\.z \?\? 0\) > 0\)[^\n]*step = \{ do: "home"/);
    assert.match(src, /const inBank = n => [^\n]*reduce\(\(t, i\) => t \+ \(i\.amount \?\? i\.count \?\? 1\), 0\)/);
});

test("Home Teleport's cooldown is remembered from the game's refusal and the bot waits instead of casting again (Rosaline, 2026-12-20)", () => {
    const { homeCooldownAfter } = require("../../../src/Life.LivingPlayer.js");
    const now = 1_000_000;
    const until = homeCooldownAfter(null, { do: "home" }, { home: "You need to wait another 14 minutes to cast this spell." }, now);
    assert.equal(until, now + 14 * 60000);
    assert.equal(homeCooldownAfter(until, { do: "lap" }, {}, now + 60000), until, "kept while it runs");
    assert.equal(homeCooldownAfter(until, { do: "lap" }, {}, until + 1), null, "forgotten once over");
    assert.equal(homeCooldownAfter(until, { do: "home" }, { home: "teleported" }, now), null, "cleared by a cast that worked");
    const src = require("./fixtures/source.cjs").source();
    // Both places a home step is chosen (the stranded check and a silent instance) go through Life.homeOrWait.
    assert.equal((src.match(/step = Life\.homeOrWait\(step, life\?\.homeCooldown, now, casts\)/g) ?? []).length, 2);
    assert.match(src, /homeCooldown: Life\.homeCooldownAfter\(life\?\.homeCooldown, step\.step, step, Date\.now\(\)\)/);
});

test("a buy that fails again waits longer each time (an Exchange offer nobody fills): 30 min, 1 h, 2 h ... at most 8 h", () => {
    const L = require("../../../src/Life.LivingPlayer.js");
    const step = { do: "buy", item: "Bronze platebody", via: "ge" }, failed = { status: "FAILED" };
    let u = L.unaffordableAfter({}, step, { offer: "did not fill in time" }, 0, failed);
    assert.strictEqual(L.failedFor(u["bronze platebody"]), 30 * 60000);
    u = L.unaffordableAfter(u, step, {}, 1, failed);
    u = L.unaffordableAfter(u, step, {}, 2, failed);
    assert.deepStrictEqual([u["bronze platebody"].n, L.failedFor(u["bronze platebody"])], [3, 120 * 60000]);
    for (let i = 0; i < 10; i++) u = L.unaffordableAfter(u, step, {}, 3 + i, failed);
    assert.strictEqual(L.failedFor(u["bronze platebody"]), 8 * 60 * 60000);
    assert.strictEqual(L.unaffordableAfter(u, step, { bought: 1 }, 20, { status: "SUCCESS" })["bronze platebody"], undefined, "a purchase forgets it");
});

test("travelItemsAfter: what a trip needs is kept until carried or two hours old", () => {
    const { travelItemsAfter, TRAVEL_KEEP } = require("../../../src/Life.LivingPlayer.js");
    const none = () => 0;
    const a = travelItemsAfter({}, { travelItems: [{ name: "Shantay pass", amount: 1 }] }, 1000, none);
    assert.deepStrictEqual(a, { "shantay pass": { name: "Shantay pass", amount: 1, at: 1000 } });
    assert.deepStrictEqual(travelItemsAfter(a, {}, 2000, none), a, "kept while it has none");
    assert.deepStrictEqual(travelItemsAfter(a, {}, 2000, n => n === "Shantay pass" ? 1 : 0), {}, "forgotten once carried");
    assert.deepStrictEqual(travelItemsAfter(a, {}, 1000 + TRAVEL_KEEP, none), {}, "forgotten when old");
    assert.deepStrictEqual(travelItemsAfter({}, { travelItems: [{ name: "Waterskin(4)", amount: 3 }] }, 5, n => 3), {}, "not noted when it carries enough");
});

// Food batching (owner brief and audit, 2026-12-20). Behavioural: a bag, a bank and a persona in, a step out.
test("food batch: two raw fish are not a cooking trip; it fishes on until the batch, then cooks", () => {
    const net = { name: "Small fishing net", amount: 1 }, shrimp = { name: "Raw shrimps", amount: 1 };
    const two = next(input(1, [net, shrimp, shrimp], { raw: ["Raw shrimps"], persona, forFood: true, foodWant: 5 }));
    assert.strictEqual(two.do, "fish", "two raw shrimps and room for 25 more: keep fishing");
    const seven = next(input(1, [net, ...Array(7).fill(shrimp)], { raw: ["Raw shrimps"], persona, forFood: true, foodWant: 5 }));
    assert.strictEqual(seven.do, "fish", "one short of the batch of eight");
    const eight = next(input(1, [net, ...Array(8).fill(shrimp)], { raw: ["Raw shrimps"], persona, forFood: true, foodWant: 5 }));
    assert.deepStrictEqual([eight.do, eight.batch], ["cook", { raw: 8, target: 8 }]);
    // A cautious character wants 12 food: 12 x 1.3 rounded up is 16, its own minimum too.
    const careful = { ...persona, risk: 20 };
    assert.strictEqual(next(input(1, [net, ...Array(15).fill(shrimp)], { persona: careful, raw: ["Raw shrimps"], forFood: true, foodWant: 12 })).do, "fish");
    assert.strictEqual(next(input(1, [net, ...Array(16).fill(shrimp)], { persona: careful, raw: ["Raw shrimps"], forFood: true, foodWant: 12 })).do, "cook");
});

test("food batch: a partial batch is cooked when there is no room for more, in a hurry, or nothing more can be had", () => {
    const net = { name: "Small fishing net", amount: 1 }, shrimp = { name: "Raw shrimps", amount: 1 }, logs = Array(23).fill({ name: "Logs", amount: 1 });
    // 23 logs, a net and four shrimps: the bag holds no more, so four is the batch.
    assert.strictEqual(next(input(1, [net, ...logs, ...Array(4).fill(shrimp)], { raw: ["Raw shrimps"], forFood: true, full: true })).do, "cook");
    // Hurt, or the session ending: what it has.
    assert.strictEqual(next(input(1, [net, shrimp, shrimp], { raw: ["Raw shrimps"], forFood: true, hurry: true })).do, "cook");
    // No net and none to be had here, nothing banked: two shrimps are all there will be.
    assert.strictEqual(next(input(1, [shrimp, shrimp], { raw: ["Raw shrimps"], forFood: true, acquire: null, spotKnown: () => false })).do, "cook");
});

test("food batch: after burns it tops the batch up from the deficit, and a full load of cooked food needs no more", () => {
    const net = { name: "Small fishing net", amount: 1 }, shrimp = { name: "Raw shrimps", amount: 1 }, cookedShrimp = { name: "Shrimps", amount: 1 };
    // Eight cooked, three burnt: two edible short of five. The next batch is still a normal one, not two fish.
    const inv = [net, cookedShrimp, cookedShrimp, cookedShrimp, shrimp, shrimp];
    assert.strictEqual(next(input(1, inv, { raw: ["Raw shrimps"], cooked: ["Shrimps"], cookedCount: 3, persona, forFood: true, foodWant: 5 })).do, "fish");
    const Fighting = require("../../../src/Fighting.LivingPlayer.js");
    // A burn cannot waive the departure minimum. Even seven cooked portions must be topped up.
    const seven = Array(7).fill("Shrimps");
    assert.strictEqual(Fighting.supply({ carried: seven, persona: { risk: 80 }, rules: {} }).do, "prepare");
    assert.strictEqual(Fighting.supply({ carried: [...seven, "Shrimps"], persona: { risk: 80 }, rules: {} }), null);
    assert.strictEqual(next(input(1, [net, ...seven.map(name => ({name}))], { cooked: ["Shrimps"], cookedCount: 7, persona, forFood: true, foodWant: 8 })).do, "fish");
});

test("food from the bank: only raw fish it can cook, only as many as the bank holds and the bag fits", () => {
    const net = { name: "Small fishing net", amount: 1 };
    // A level 1 cook with raw shark banked: no withdrawal of shrimps that are not there; it fishes.
    const shark = next(input(1, [net], { bank: [{ name: "Raw shark", amount: 20 }], bankedRaw: 20, forFood: true }));
    assert.strictEqual(shark.do, "fish");
    // Two shrimps banked: two taken, not eight.
    const few = next(input(1, [net], { bank: [{ name: "Raw shrimps", amount: 2 }], bankedRaw: 2, forFood: true }));
    assert.deepStrictEqual([few.do, few.amounts], ["withdraw", { "Raw shrimps": 2 }]);
    // 23 separate logs and a net: four free slots, so four, and the visit clears the bag (clear).
    const tight = next(input(1, [net, ...Array(23).fill({ name: "Logs", amount: 1 })], { bankedRaw: 40, forFood: true }));
    assert.deepStrictEqual([tight.do, tight.amounts, tight.clear], ["withdraw", { "Raw shrimps": 4 }, true]);
    // The best it can cook: trout before shrimps at Cooking 15, never the salmon it cannot cook yet.
    const best = next(input(20, [net], { bank: [{ name: "Raw shrimps", amount: 30 }, { name: "Raw trout", amount: 30 }, { name: "Raw salmon", amount: 30 }], bankedRaw: 90, cookLevel: 15, forFood: true }));
    assert.deepStrictEqual(best.items, ["Raw trout"]);
    // Carrying part of a batch with more banked: it tops up rather than cook three.
    const top = next(input(1, [net, ...Array(3).fill({ name: "Raw shrimps", amount: 1 })], { raw: ["Raw shrimps"], bankedRaw: 40, forFood: true }));
    assert.deepStrictEqual([top.do, top.amounts], ["withdraw", { "Raw shrimps": 8 }]);
});

// Live 2026-12-27: eleven bots stood up to half an hour in a tomb or a crypt for Home Teleport with law, air and fire runes in the bag.
test("while Home Teleport cools down, a teleport it has the runes for is cast instead of waiting", () => {
    const { homeOrWait, homeCooldownAfter, TOWNS } = require("../../../src/Life.LivingPlayer.js");
    const now = 1_000_000, until = now + 9 * 60000, home = { do: "home", why: "no shop or bank it can reach from here", quest: "a_quest" };
    assert.deepEqual(homeOrWait(home, until, now, n => n === "Varrock Teleport"), { ...home, spell: "Varrock Teleport", why: "casts Varrock Teleport: " + home.why });
    assert.equal(homeOrWait(home, until, now, () => false).do, "wait");
    assert.equal(homeOrWait(home, until, now, () => { throw new Error("no such query"); }).do, "wait");
    assert.equal(homeOrWait(home, null, now, () => true), home, "the free one while it can be cast");
    assert.ok(TOWNS.includes("Varrock Teleport") && TOWNS.every(n => / Teleport$/.test(n)));
    // The free spell cools down all the same.
    assert.equal(homeCooldownAfter(until, { do: "home", spell: "Varrock Teleport" }, { home: "teleported" }, now), until);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /spellOnTarget\?\.\(step\.spell \?\? "Lumbridge Home Teleport"\)/);
});

// Audit 2026-12-22: Quest 02, in a silent instance, cast Home Teleport into "You need to wait another 10 minutes" every cycle: the
// instance's home step was chosen after the cooldown check. One rule now covers every home step.
test("a home step while Home Teleport cools down waits instead, wherever it came from", () => {
    const { homeOrWait } = require("../../../src/Life.LivingPlayer.js");
    const now = 1_000_000;
    const home = { do: "home", why: "an instance with nothing to watch or do: home teleport" };
    const waited = homeOrWait(home, now + 9 * 60000, now);
    assert.equal(waited.do, "wait");
    assert.match(waited.why, /cooling down \(9 minutes left\): an instance/);
    assert.equal(homeOrWait(home, now - 1, now), home, "cast once the cooldown is over");
    assert.equal(homeOrWait(home, null, now), home);
    const walk = { do: "walk" };
    assert.equal(homeOrWait(walk, now + 60000, now), walk, "other steps untouched");
});

// Repair brief F12.
test("F12: a Group Ironman never plans a group storage trip the player cannot make; it gets the tool another way, step after step", () => {
    const Account = require("../../../src/Account.LivingPlayer.js"), A = require("../../../src/Activity.LivingPlayer.js");
    const policy = Account.policy({ mode: "group", persona }), coins = [{ name: "Coins", amount: 60 }];
    const seen = [["remembered", { lastShared: { items: { "small fishing net": 1 } } }], ["open and empty", { sharedOpen: true, shared: [] }], ["never seen", {}]];
    for (const [what, shared] of seen) {
        const history = [];
        for (let i = 0; i < 3; i++) {
            const step = next({ ...input(1, []), poss: possessions({ inventory: coins, ...shared }), policy });
            assert.notStrictEqual(step.from, "group storage", what);
            assert.ok(["fetch", "buy"].includes(step.do), what + ": " + JSON.stringify(step));
            const s = A.snapshot({ inventory: coins });
            history.push(A.record(step, A.verdict(step, s, A.snapshot({ inventory: [{ name: "Coins", amount: step.do === "buy" ? 50 : 60 }, { name: step.item, amount: step.amount ?? 1 }] }), { walk: "ok" })));
        }
        assert.strictEqual(A.shouldStop(history), null, what);
    }
    // Nothing else either: it says so, and does not claim the storage.
    const none = next({ ...input(1, []), poss: possessions({ lastShared: { items: { "small fishing net": 1 } } }), policy, acquire: null });
    assert.strictEqual(none.do, "idle");
    // A step that asked for it all the same is told the truth.
    assert.strictEqual(A.verdict({ do: "withdraw", from: "group storage", item: "Small fishing net" }, A.snapshot({}), A.snapshot({}), {}).status, A.STATUS.UNSUPPORTED);
});

// Live 2026-12-22: with 25 coins banked and an estimate above that, the cash rule answered "take nothing" and 17 of 40 new accounts
// walked to six towns with no coin on them, again and again.
test("a purchase its coins may cover takes all of them out; one they cannot cover is not set off for", () => {
    const S = require("../../../src/Supplies.LivingPlayer.js"), persona = { thrift: 100 };
    const flour = { do: "buy", item: "Pot of flour", via: "shop", amount: 1 };
    const need = S.purchaseCost(flour, { value: 14, persona }), least = S.leastCost(flour, { value: 14, persona });
    assert.deepStrictEqual([need, least], [26, 14]);
    assert.strictEqual(S.cashFor({ carried: 0, banked: 25, need, least, persona }), 25);
    assert.strictEqual(S.cashFor({ carried: 20, banked: 0, need, least, persona }), 0, "it carries all it has: it goes");
    assert.strictEqual(S.cashFor({ carried: 0, banked: 13, need, least, persona }), 0);
    // Several of an item: one of them is worth the trip. The price the shop showed is what one costs.
    assert.strictEqual(S.leastCost({ ...flour, amount: 10 }, { value: 14, persona }), 14);
    assert.strictEqual(S.leastCost(flour, { value: 14, shown: 18, persona }), 18);
    // The Exchange's bid is what it is.
    const ge = { do: "buy", via: "ge", implemented: true, amount: 1, price: 40 };
    assert.strictEqual(S.leastCost(ge, { guide: 100, persona }), S.purchaseCost(ge, { guide: 100, persona }));
    // What it is short of: null when it can pay, or when its bank was never seen (it looks first).
    assert.strictEqual(S.cannotPay({ carried: 0, banked: 13, least }), true);
    assert.strictEqual(S.cannotPay({ carried: 0, banked: 14, least }), false);
    assert.strictEqual(S.cannotPay({ carried: 0, banked: null, least }), false);
    assert.strictEqual(S.cannotPay({ carried: 0, banked: 500, least, banks: false }), true, "an account that uses no bank has what it carries");
});

test("cash wiring: what it cannot pay for is earned first, before any walk", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /cannotPay\(\{ carried: poss\.coins\.carried \?\? 0, banked: poss\.coins\.banked, least, banks: policy\.bank !== false \}\)\)\n\s+step = \{ do: "idle", why: "no way found to obtain "/);
    assert.match(src, /cashFor\(\{ carried: coinsHeld\(sdk\), banked: poss\.coins\.banked, need: buyCost\(step\), least: buyLeast\(step\), persona \}\)/);
});

// Live 2026-12-22: sdk.data.item's value is the Exchange price. Flour is 94 there and 10 in a shop (25 coins were "too few" for it); a rune
// axe 7,243 and 12,800 (it would arrive short). High alchemy pays 60% of the shop's value, and the SDK gives it (sdk.itemValue).
test("what a shop asks is worked out from the item's shop value, not its Exchange price", () => {
    const W = require("../../../src/World.LivingPlayer.js"), G = require("../../../src/Gathering.LivingPlayer.js");
    const ITEMS = { 1933: { id: 1933, name: "Pot of flour", value: 94, highAlch: 6 }, 1359: { id: 1359, name: "Rune axe", value: 7243, highAlch: 7680 }, 1931: { id: 1931, name: "Pot", value: 15, highAlch: 0 } };
    const sdk = fakeSdk({ itemValue: id => ITEMS[id] ? { id, guide: ITEMS[id].value, highAlch: ITEMS[id].highAlch } : null, npcClusters: () => [], shops: () => [{ name: "Food Store", keepers: [{ name: "Wydin" }], stock: [] }],
        item: id => ITEMS[id] ?? null, obj: n => ({ pot_of_flour: 1933, rune_axe: 1359 })[n] ?? null });
    const world = W.of(sdk);
    assert.deepStrictEqual([world.shopValue(1933), world.shopValue(1359), world.shopValue(1931), world.shopValue(5)], [10, 12800, 1, null]);
    assert.strictEqual(W.of(fakeSdk({ item: id => ITEMS[id] })).shopValue(1933), 94, "no price listed: the item's value");
    assert.strictEqual(G.shopFor({ world, name: "Pot of flour", poss: { coins: { carried: 0, banked: 25, spendable: 25 } } })?.do, "buy");
    assert.strictEqual(G.shopFor({ world, name: "Rune axe", poss: { coins: { carried: 8000, banked: 0, spendable: 8000 } } }), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /purchaseCost\(s, \{ guide: buyGuide\(id\), value: world\.shopValue\(id\)/);
    assert.match(src, /leastCost\(s, \{ guide: buyGuide\(id\), value: world\.shopValue\(id\)/);
});

test("what a way asked for stays in the bag once it carries it: not banked for food and fetched again (aq3, 26 Dec: Rag and Bone Man II's waterskins, 30 rounds)", () => {
    const { wayKeptAfter, wayKept } = require("../../../src/Life.LivingPlayer.js");
    const now = 100 * 60000, asked = { travelItems: [{ name: "Waterskin(4)", amount: 3 }, { name: "Coins", amount: 1600 }] };
    const kept = wayKeptAfter(null, asked, now);
    assert.deepEqual([...wayKept({ wayKept: kept }, now)], [["waterskin(4)", 3], ["waterskin(3)", 3], ["waterskin(2)", 3], ["waterskin(1)", 3]], "half drunk too; coins are the purse's");
    assert.deepEqual(wayKeptAfter(kept, {}, now + 60000), kept, "carried or not");
    assert.deepEqual(wayKeptAfter(kept, {}, now + 61 * 60000), {}, "an hour");
    assert.equal(wayKept({}, now).size, 0);
    const Inv = require("../../../src/Inventory.LivingPlayer.js");
    const bag = [...Array(3).fill("Waterskin(4)"), ...Array.from({ length: 23 }, (_, i) => "Bone " + i), "Old boot", "Old hat"], now1 = wayKept({ wayKept: kept }, now);
    const set = new Map([...bag.slice(3, 26).map(n => [n.toLowerCase(), 1]), ...now1]);
    const room = Inv.gettingFood({ do: "withdraw", items: ["Shark"], amounts: { Shark: 2 }, preparing: "food for Rag and Bone Man II" }, { carried: bag, bank: true, count: n => bag.filter(b => b === n).length, questItems: set, yielding: set });
    assert.ok(!(room.items ?? []).includes("Waterskin(4)"), JSON.stringify(room.items));
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /\.\.\.\(helperItems\?\.all \?\? \[\]\), \.\.\.onTheWay\b[^\n]*?\]\), yielding: helperItems\?\.step \? new Map\(\[\.\.\.helperItems\.step, \.\.\.onTheWay\b[^\n]*?\]\) : null/);
    assert.match(src, /wayKept: Life\.wayKeptAfter\(life\?\.wayKept, step, Date\.now\(\)\)/);
});

test("hemmed in by dangers: errands refused three times from one region are gone about from home (af1, 27 Dec: a level 3 at the Gnome Stronghold, bears by Ardougne)", () => {
    const { hemmedAfter, hemmedNow } = require("../../../src/Life.LivingPlayer.js");
    const now = 100 * 60000, gnome = { x: 2473, y: 3420, z: 2 }, lap = { x: 2476, y: 3437, z: 0 };
    const buy = { step: { do: "buy" }, walk: "failed: danger on the way (grizzly bear near 2641,3279)" };
    const again = { step: { do: "buy" }, walk: "failed: danger on the way (recently refused approach)" };
    const one = hemmedAfter(null, buy, gnome, now), two = hemmedAfter(one, again, lap, now);
    assert.equal(hemmedNow({ hemmed: two }, { do: "buy" }, lap, now), false, "twice may be the one errand");
    const kept = hemmedAfter(two, { step: { do: "withdraw" }, bankOpened: true, walk: "ok" }, lap, now);
    const three = hemmedAfter(kept, again, gnome, now);
    assert.equal(hemmedNow({ hemmed: three }, { do: "buy" }, gnome, now), true, "the bank beside it is no way out");
    assert.equal(hemmedNow({ hemmed: three }, { do: "lap" }, gnome, now), false, "what it can do here it goes on doing");
    assert.equal(hemmedNow({ hemmed: three }, { do: "buy", quest: "x" }, gnome, now), false, "a quest has its own way out");
    assert.equal(hemmedNow({ hemmed: three, homeCooldown: now + 60000 }, { do: "buy" }, gnome, now), false, "not while the spell cools down");
    assert.equal(hemmedNow({ hemmed: three }, { do: "buy" }, { x: 3164, y: 3487, z: 0 }, now), false, "elsewhere");
    assert.equal(hemmedNow({ hemmed: three }, { do: "buy" }, gnome, now + 31 * 60000), false, "long ago");
    assert.equal(hemmedAfter(three, { step: { do: "home" }, home: "teleported" }, { x: 3222, y: 3218, z: 0 }, now), null);
    assert.equal(hemmedAfter(three, { step: { do: "buy" }, walk: "ok" }, { x: 3164, y: 3487, z: 0 }, now), null, "it got through after all");
    assert.equal(hemmedAfter(two, again, { x: 3000, y: 3300, z: 0 }, now).n, 1, "another region starts over");
    assert.equal(hemmedAfter(null, { step: { do: "buy" }, walk: "failed: No route" }, gnome, now), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Life\.hemmedNow\(life, step, here, now\) && awayFromHome [^\n]*step = \{ do: "home"/);
    assert.match(src, /hemmed: Life\.hemmedAfter\(life\?\.hemmed, step, /);
});

test("the stranded mark lapses after ten minutes and with an opened bank (wave 36: a boat fare left in the bank for good)", () => {
    const { strandedNow, strandedAfter } = require("../../../src/Life.LivingPlayer.js");
    const now = 100 * 60000;
    assert.equal(strandedNow({ stranded: now - 9 * 60000 }, now), true);
    assert.equal(strandedNow({ stranded: now - 11 * 60000 }, now), false);
    assert.equal(strandedNow({}, now), false);
    assert.equal(strandedNow(null, now), false);
    assert.equal(strandedAfter(5, { stranded: true }, now), now);
    assert.equal(strandedAfter(5, { step: { do: "home" } }, now), null);
    assert.equal(strandedAfter(5, { bankOpened: true }, now), null);
    assert.equal(strandedAfter(5, { step: { do: "qh-loc" } }, now), 5);
    assert.equal(strandedAfter(undefined, {}, now), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /!attacked && !Life\.strandedNow\(life, now, here\) && policy\.bank !== false/);
    assert.match(src, /stranded: Life\.strandedAfter\(life\?\.stranded, step, Date\.now\(\)\)/);
    // It was found where it stood then: gone from there, it holds no more (live 2026-12-23: Holy Grail, no bank in the Fisher Realm, then
    // back in Draynor Manor 24 tries at a boat whose fare lay in the bank).
    const { strandedFromAfter } = require("../../../src/Life.LivingPlayer.js");
    const realm = { x: 2806, y: 4715, z: 0 }, life = { stranded: now - 60000, strandedFrom: realm };
    assert.equal(strandedNow(life, now, { x: 2790, y: 4730, z: 0 }), true, "still there");
    assert.equal(strandedNow(life, now, { x: 3105, y: 3357, z: 2 }), false, "elsewhere");
    assert.equal(strandedNow({ stranded: now - 60000 }, now, { x: 3105, y: 3357, z: 2 }), true, "a note from before places were kept");
    assert.deepEqual(strandedFromAfter(null, { stranded: true, from: realm }, { x: 1, y: 1 }), realm, "where it looked");
    assert.deepEqual(strandedFromAfter(null, { stranded: true }, realm), realm);
    assert.deepEqual(strandedFromAfter(realm, {}, { x: 1, y: 1 }), realm, "kept until it is stranded elsewhere");
    assert.match(src, /strandedFrom: Life\.strandedFromAfter\(life\?\.strandedFrom, step, /);
    assert.doesNotMatch(src, /strandedNow\(life, now\)/);
    // No other reader of the mark goes round the limit.
    assert.doesNotMatch(src.replace("Life.strandedAfter(life?.stranded,", ""), /life\??\.stranded\b/);
});

test("a free item far off is fetched when nothing nearer gives it: a shop first, then the far spawn (the owner, 2026-12-23)", () => {
    const L = require("../../../src/Life.LivingPlayer.js");
    const spawn = { via: "spawn", at: [[3222, 2218, 0]] }, shop = { via: "shop", keepers: ["Bob"], price: 5 };
    const go = (alternatives, coins = 100) => L.toolStep({ tool: "Rake", id: 5341, forMethod: "farming", poss: { coins: { spendable: coins, carried: coins, banked: 0 }, bankSource: "seen" },
        rules: { routes: () => true, maxSpawnWalk: 120 }, acquire: { plan: () => ({ route: spawn, alternatives }) }, persona: {}, here: { x: 3222, y: 3218, z: 0 } });
    assert.equal(go([shop]).via, "shop", "a shop before a walk of 1000 tiles");
    assert.deepEqual([go([]).do, go([]).tile?.y], ["fetch", 2218], "no other way: the far spawn");
    assert.equal(go([shop], 0).via, "spawn", "no coins: the far spawn");
});

// Live 23 Dec 2026: 14 of 120 walked seven minutes from Lumbridge to Rellekka for an egg (its merchant serves Fremenniks only), past the
// egg on the farm next door and the Exchange, with 25,000 coins.
test("a quest item's shop farther than a quest walk comes after the spawn near by and after the Exchange it can pay", () => {
    const { toolStep } = require("../../../src/Life.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const Account = require("../../../src/Account.LivingPlayer.js");
    const persona = { aspiration: "wealth", patience: 90, thrift: 90, likes: {} };
    const shop = { via: "shop", keepers: ["Sigmund the Merchant"] }, spawn = { via: "spawn", at: [[3177, 3296, 0]] }, ge = { via: "ge", price: 20 };
    const ask = (alternatives, tiles, { coins = 5000, forMethod = "questing", mode = "none", places = {} } = {}) => {
        const r = toolStep({ tool: "Egg", id: 1944, forMethod, poss: possessions({ inventory: coins ? [{ name: "Coins", amount: coins }] : [], bankOpen: true, bank: [] }),
            rules: Account.policy({ mode, build: "main", persona }), acquire: { plan: () => ({ route: shop, alternatives }) }, persona, places, here: { x: 3222, y: 3218, z: 0 }, shopTiles: () => tiles });
        return r && r.do + " " + r.via;
    };
    assert.equal(ask([spawn, ge], 900), "fetch spawn");
    assert.equal(ask([ge], 900), "buy ge");
    assert.equal(ask([ge], 900, { mode: "ironman" }), "buy shop", "no Exchange for it: it walks");
    assert.equal(ask([{ ...ge, price: 9000 }], 900), "buy shop", "nor one it cannot pay");
    assert.equal(ask([], 900), "buy shop", "no other way: it walks");
    assert.equal(ask([spawn, ge], 60), "buy shop", "a shop near by as before");
    assert.equal(ask([spawn, ge], undefined), "buy shop", "one the map does not place, too");
    assert.equal(ask([ge], 900, { forMethod: "mining" }), "buy shop", "a tool's far shop is judged by acquire.tooFar (below)");
});

// Live 28 Dec 2026: 105 of 500 new accounts went from one empty egg spawn to the next, 5,000 coins in the bank, until they gave questing up.
test("a quest item whose spawn it found empty is bought, near by or on the Exchange, before another spawn is tried", () => {
    const Places = require("../../../src/Places.LivingPlayer.js");
    const { toolStep } = require("../../../src/Life.LivingPlayer.js");
    const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const { questBuy } = require("../../../src/Supplies.LivingPlayer.js");
    const Account = require("../../../src/Account.LivingPlayer.js");
    const persona = { aspiration: "wealth", patience: 90, thrift: 90, likes: {} }, now = 5000;
    const spawn = { via: "spawn", at: [[3177, 3296, 0], [3229, 3299, 0]] }, shop = { via: "shop", keepers: ["Shop keeper"] };
    const one = Places.note({}, Places.key("spawn", 3229, 3299), false, 1000), both = Places.note(one, Places.key("spawn", 3177, 3296), false, 1000);
    const ask = (places, { coins = 5000, alternatives = [], forMethod = "questing", mode = "none", unaffordable = {} } = {}) => {
        const rules = Account.policy({ mode, build: "main", persona });
        const r = toolStep({ tool: "Egg", id: 1944, forMethod, poss: possessions({ inventory: coins ? [{ name: "Coins", amount: coins }] : [], bankOpen: true, bank: [] }),
            rules, acquire: { plan: () => ({ route: spawn, alternatives }) }, persona, places, now, here: { x: 3222, y: 3218, z: 0 }, shopTiles: () => 60,
            buyNow: () => questBuy({ item: "Egg", guide: 20, coins, rules, unaffordable, now }) });
        return r && r.do + " " + r.via;
    };
    assert.equal(ask({}), "fetch spawn", "nothing found empty yet: it lies there for free");
    assert.equal(ask(one), "buy ge");
    assert.equal(ask(both), "buy ge", "rather than wait at one");
    assert.equal(ask(one, { alternatives: [shop] }), "buy shop", "a shop near by first");
    assert.equal(ask(one, { coins: 0, alternatives: [shop] }), "fetch spawn", "no coins: the other spawn");
    assert.equal(ask(both, { coins: 0 }), "fetch spawn", "or it waits");
    assert.equal(ask(one, { mode: "ironman" }), "fetch spawn", "no Exchange for it");
    assert.equal(ask(one, { unaffordable: { egg: { unreachable: true, via: "ge", at: now } } }), "fetch spawn", "an offer nobody filled lately");
    assert.equal(ask(one, { forMethod: "mining" }), "fetch spawn", "a gathering tool as before");
});

test("what it may wear: its levels and the quest the game asks for first (live 2026-12-23: dragon battleaxes and halberds bought by accounts without Heroes' Quest or Regicide)", () => {
    const W = require("../../../src/World.LivingPlayer.js"), calls = [];
    const world = W.of(fakeSdk({ canWearWithStats: (stats, id, questDone) => { calls.push(stats); return !questDone || questDone(id === 1377 ? "Heroes' Quest" : "Regicide"); } }));
    const done = q => q === "Regicide";
    assert.deepStrictEqual([world.canWear({ attack: 60 }, 1377, done), world.canWear({ attack: 60 }, 3204, done), world.canWear({ attack: 60 }, 1377)], [false, true, true]);
    assert.deepStrictEqual(calls[0], [60, 1, 1, 10, 1, 1, 1]);
    // Every place the character asks passes the quests it has done.
    const src = require("./fixtures/source.cjs").source();
    assert.deepStrictEqual((src.match(/world\.canWear\([^)]*\)/g) ?? []).filter(c => !/questDone/.test(c)), []);
});

test("what the game tells it, on whichever chat channel: a trapdoor's \"totally locked\" comes as spam (Lost Tribe, live 2026-12-23: opened 14 times, its lock never picked)", () => {
    const W = require("../../../src/World.LivingPlayer.js");
    const chat = [{ serial: 1, type: "game", text: "Nothing interesting happens." }, { serial: 2, type: "typed", chatType: 105, from: null, text: "This trapdoor seems totally locked." },
        { serial: 3, type: "typed", from: "Doorman", text: "You're locked out." }, { serial: 4, type: "public", from: "Bob", text: "it's locked" }];
    const sdk = fakeSdk({ getChat: ({ types, limit = 100 }) => chat.filter(m => !types || types.includes(m.type)).slice(-limit) });
    assert.deepStrictEqual(W.gameSays(sdk, 20).map(m => m.serial), [1, 2]);
    assert.deepStrictEqual(W.gameSays(sdk, 1).map(m => m.serial), [2], "an NPC's line does not use up the number asked for");
    const src = require("./fixtures/source.cjs").source();
    assert.doesNotMatch(src, /types: \["game"\]/, "no read hears only one channel");
});

// Live 2026-12-23, Gu'Tanoth: "no bank found yet (9 more to look at)" 14 times on the same tile.
test("no bank found yet, three times from the same spot: it is stranded there", () => {
    const { bankMissAfter, bankMissed } = require("../../../src/Life.LivingPlayer.js");
    const miss = at => ({ bank: "no bank found yet (9 more to look at)", from: at }), here = { x: 2543, y: 3032 };
    let m = bankMissAfter(null, miss(here));
    assert.equal(bankMissed(m), false);
    m = bankMissAfter(m, miss({ x: 2544, y: 3032 }));
    assert.equal(bankMissed(m), false);
    assert.deepEqual(bankMissAfter(m, { step: { do: "qh-npc" } }), m, "a step without a bank says nothing");
    assert.equal(bankMissed(bankMissAfter(m, miss(here))), true);
    assert.equal(bankMissAfter(m, miss({ x: 2600, y: 3032 })).n, 1, "somewhere else: anew");
    assert.equal(bankMissAfter(m, { bankOpened: true }), null);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /bankMiss: Life\.bankMissAfter\(/);
    assert.match(src, /Life\.bankMissed\(/);
});

// Live 2026-12-23: shops sold out of axes and pickaxes stopped the free bots; the Exchange has them (the owner's call the same day).
test("a tool a shop failed to sell is still looked for on the ground and on the Exchange, until the Exchange fails too", () => {
    const { routesLeft } = require("../../../src/Life.LivingPlayer.js");
    const rules = { routes: r => r.via !== "trade", bank: true };
    const left = failed => ["spawn", "shop", "ge", "trade"].filter(via => routesLeft(rules, "Bronze axe", failed).routes({ via }));
    assert.deepStrictEqual(left(() => false), ["spawn", "shop", "ge"]);
    assert.deepStrictEqual(left((n, via) => via !== "ge"), ["spawn", "ge"]);
    assert.deepStrictEqual(left(() => true), ["spawn"]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /const buyFailed = \(name, via = "shop"\) => /);
});

// A quest's item off the guide price stays with the small-change rule (Supplies.questBuy): past it, it is gathered or fought for.
test("the guide price sends no quest shopper to the Exchange by itself", () => {
    const acquire = { plan: () => ({ route: { via: "ge", price: 210, guide: true }, alternatives: [] }) };
    const ask = forMethod => require("../../../src/Life.LivingPlayer.js").toolStep({ tool: "Iron bar", id: 2351, forMethod, poss: { coins: { spendable: 900, carried: 900, banked: 0 }, bankSource: "open" }, rules: { routes: () => true, maxSpawnWalk: 50 }, acquire, persona: {}, here: { x: 3200, y: 3200, z: 0 } });
    assert.equal(ask("questing"), null);
    assert.equal(ask("mining").via, "ge");
});

// Live 2026-12-23, 120 free accounts: 28 of 78 axe upgrades from shops worked and 8 died, some after twelve minutes' walk to Varlamore
// or the Woodcutting Guild; the Exchange sold 121 of 137.
test("a tool's shop far past the Exchange comes after the Exchange it can pay, known to the economy or only listed by the game", () => {
    const { toolStep, shopFirst } = require("../../../src/Life.LivingPlayer.js");
    const shop = { via: "shop", keepers: ["Perry"] };
    const ask = (alternatives, tooFar, coins = 900) => toolStep({ tool: "Mithril axe", id: 1355, forMethod: "woodcutting", poss: { coins: { spendable: coins, carried: coins, banked: 0 }, bankSource: "open" },
        rules: { routes: () => true, maxSpawnWalk: 50 }, acquire: { plan: () => ({ route: shop, alternatives }), tooFar }, persona: {}, here: { x: 3200, y: 3200, z: 0 } });
    const ge = { via: "ge", price: 500, guide: true }, far = k => k.includes("Perry");
    assert.equal(ask([ge], far).via, "ge");
    assert.equal(ask([ge], () => false).via, "shop", "a shop near by");
    assert.equal(ask([ge], far, 100).via, "shop", "it cannot pay the Exchange: it walks");
    assert.equal(ask([], far).via, "shop", "no other way");
    const listed = { do: "buy", via: "shop", keepers: ["Perry"] }, offer = ask([ge], far);
    assert.equal(shopFirst(offer, () => listed, far), offer, "nor does the game's own list bring the far shop back");
    assert.equal(shopFirst(offer, () => ({ ...listed, keepers: ["Bob"] }), far).via, "shop");
    const src = f => require("node:fs").readFileSync(require("node:path").join(__dirname, "../../../src/" + f), "utf8");
    for (const [f, text] of [["the player", require("./fixtures/source.cjs").source()], ["Gathering", src("Gathering.LivingPlayer.js")]])
        assert.ok(text.split("\n").filter(l => /shopFirst\(/.test(l)).every(l => /tooFar\)/.test(l)), f + ": every shopFirst is told which shops are too far");
});

test("a shop the game lists comes before the Exchange's guide price; a route the economy knows stays", () => {
    const { shopFirst } = require("../../../src/Life.LivingPlayer.js");
    const shop = { do: "buy", via: "shop" }, ge = { do: "buy", via: "ge", guide: true }, known = { do: "buy", via: "ge" };
    assert.deepEqual([shopFirst(ge, () => shop), shopFirst(ge, () => null), shopFirst(known, () => shop), shopFirst(null, () => shop)], [shop, ge, known, shop]);
});

// Live 2026-12-24: in the Underground Pass, a rune arrow in the bank and no way to one, the same withdrawal 24 times over (Regicide).
test("under the ground with no bank in reach it goes home once an errand has failed there three times", () => {
    const { nothingBelow } = require("../../../src/Life.LivingPlayer.js"), below = { x: 2396, y: 9559, z: 0 };
    const errand = { do: "withdraw", items: ["Rune arrow"] };
    assert.equal(nothingBelow(errand, below, 3), true); assert.equal(nothingBelow(errand, below, 2), false, "another bank may answer yet");
    assert.equal(nothingBelow({ do: "qh-loc" }, below, 9), false, "what is played there is no errand");
    assert.equal(nothingBelow(errand, { x: 3200, y: 3200, z: 0 }, 9), false); assert.equal(nothingBelow(errand, { x: 6500, y: 9559, z: 0 }, 9), false, "not out of a quest's own copy");
    assert.match(require("./fixtures/source.cjs").source(), /\|\| Life\.nothingBelow\(step, here, Questing\.errandFails\(life\?\.questLog, step\)\);/);
});

// Live 2026-12-24, Isafdar (Roving Elves): "failed: No route from (2203, 3169, 0) to" one bank after another, fourteen times.
test("no route to a bank, three times from the same spot: it is stranded there", () => {
    const { bankMissAfter, bankMissed } = require("../../../src/Life.LivingPlayer.js");
    const miss = (x, walk = "failed: No route from (2203, 3169, 0) to (2586, 3419, 0)") => ({ bankAt: { x: 2584, y: 3420 }, walk, bank: "could not open: " + walk, from: { x, y: 3169 } });
    const twice = bankMissAfter(bankMissAfter(null, miss(2203)), miss(2202));
    assert.equal(bankMissed(twice), false);
    assert.equal(bankMissed(bankMissAfter(twice, miss(2203))), true);
    assert.deepEqual(bankMissAfter(twice, miss(2203, "failed: Travel timed out at (2203, 3169, 0)")), twice, "a slow walk is no closed way");
    assert.deepEqual(bankMissAfter(twice, { ...miss(2203), bankAt: null }), twice, "a walk to somewhere else says nothing of banks");
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /No route from[^\n]*result\.from = [^\n]*Life\.bankMissed\(/);
});

// The game keeps the fish of some spots by NPC (monkfish, anglerfish, eels, karambwan, Camdozaal's): the row names the tool, or the NPCs.
test("a fishing row's own tool finds its spots; one with none goes by its NPCs; gloves it must wear are said", () => {
    const L = require("../../../src/Life.LivingPlayer.js");
    const row = (name, at, more = {}) => ({ name, level: 62, tools: [["Small fishing net"]], inputs: [], outputs: [name], at: { npcs: ["Fishing spot"], ...at }, ...more });
    const monk = L.rowMethod(row("Raw monkfish", { option: "Net", spot: "Net/Harpoon", tool: "MONKFISH_NET", npcIds: [4316] }));
    assert.deepEqual([monk.spotTool, monk.spot, monk.npcIds], ["MONKFISH_NET", "monkfish_net", undefined], "not the big net that Net/Harpoon means elsewhere");
    const guppy = L.rowMethod(row("Raw guppy", { option: "Small Net", spot: "Small Net/Big Net", npcIds: [10686, 10687] }));
    assert.deepEqual([guppy.spotTool, guppy.npcIds], [null, [10686, 10687]]);
    // Whether a spot is known is asked of those NPCs too (live 2026-12-25: guppy, cavefish, tetra and catfish, "no usable fishing spot").
    const asked = [], { possessions } = require("../../../src/Possessions.LivingPlayer.js");
    const step = L.next({ level: 62, pin: row("Raw guppy", { option: "Small Net", spot: "Small Net/Big Net", npcIds: [10686, 10687] }, { level: 7 }), poss: possessions({ inventory: [{ name: "Small fishing net", amount: 1 }] }),
        persona: { likes: {} }, here: { x: 3222, y: 3218, z: 0 }, spotKnown: (kind, ids) => (asked.push(ids), Boolean(ids)) });
    assert.deepEqual([asked, step.do, step.npcIds], [[[10686, 10687]], "fish", [10686, 10687]]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /spotKnown: \(kind, ids\) => !kind \|\| \(\(ids\?\.length \? World\.clusters\(sdk, "ids", /);
    const eel = L.rowMethod(row("Infernal eel", { option: "Bait", spot: "Bait", tool: "INFERNAL_EEL_ROD", wear: ["Ice gloves", "Smiths gloves (i)"] }, { tools: [["Oily fishing rod"], ["Ice gloves", "Smiths gloves (i)"]] }), n => n === "Smiths gloves (i)");
    assert.deepEqual([eel.tools, eel.wear], [["Oily fishing rod", "Smiths gloves (i)"], ["Ice gloves", "Smiths gloves (i)"]]);
    assert.equal(L.rowMethod(row("Raw lobster", { option: "Cage", spot: "Cage/Harpoon" })).spotTool, "LOBSTER_POT", "a row of an older SDK");
    assert.equal(L.rowMethod(row("Raw what", { option: "Poke", spot: "Poke" })), null);
});

// 25 December: Port Roberts' seven stalls were given up by a bot with 20,000 coins, as only a quest's walk paid for a charter ship.
test("a charter ship to its place of work is a fare like any other: asked, fetched, paid", () => {
    const { fareAsked, withFare } = require("../../../src/Life.LivingPlayer.js");
    const area = { x: 1863, y: 3295, z: 0 };
    const walk = "failed: The way to (1863, 3295, 0) is a charter ship to Port Roberts (COINS=3400): walkTo pays for it with { charters: true }";
    assert.deepEqual(fareAsked(walk, area, { carried: 400, banked: 19600 }), { x: 1863, y: 3295, amount: 3400 });
    assert.equal(fareAsked(walk, area, { carried: 400, banked: 5000 }), null, "over a third of its money");
    assert.equal(fareAsked("failed: The way to (1, 2, 0) is a charter ship to Port Sarim (COINS=1000), then to Port Roberts (COINS=2400): walkTo pays", area, { banked: 20000 }).amount, 3400);
    const step = { do: "interact", area }, fares = [{ x: 1863, y: 3295, amount: 3400, at: 1 }];
    assert.equal(withFare(step, fares, { here: { x: 3200, y: 3200 }, carried: 400, banked: 19600, now: 2 }).do, "withdraw");
    assert.equal(withFare(step, fares, { here: { x: 3200, y: 3200 }, carried: 7000, banked: 13000, now: 2 }).fare, 6800);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /pays: \/\^qh-\/\.test\(step\.do\) \|\| step\.fare > 0 \}/, "with the fare in the bag the walk takes the ship");
});

test("a quest's step in the desert waits for water too, once there is none left to drink (Enakhra's Lament, live 2026-12-25: dead of thirst at the quarry)", () => {
    const { tripWant } = require("../../../src/Life.LivingPlayer.js");
    const memory = { "waterskin(4)": { name: "Waterskin(4)", amount: 3, at: 1 } }, inv = (...n) => n.map(name => ({ name, amount: 1 })), no = () => false;
    assert.equal(tripWant(memory, { do: "gather" }, inv("Waterskin(4)"), no)?.name, "Waterskin(4)", "as before: fewer than it takes along");
    assert.equal(tripWant(memory, { do: "qh-npc" }, inv("Waterskin(0)", "Sandstone (2kg)"), no)?.name, "Waterskin(4)");
    assert.equal(tripWant(memory, { do: "qh-npc" }, inv("Waterskin(1)"), no), null, "a sip left: on with it");
    assert.equal(tripWant({ "shantay pass": { name: "Shantay pass", amount: 1, at: 1 } }, { do: "qh-walk" }, inv(), no)?.name ?? null, null, "the pass is the walk's own business");
    assert.equal(tripWant(memory, { do: "qh-npc" }, inv(), () => true), null, "nobody sells it");
    assert.equal(tripWant(memory, { do: "bank" }, inv(), no), null);
    const plugin = require("./fixtures/source.cjs").source();
    assert.match(plugin, /Life\.tripWant\(life\?\.travelItems, step, inv, buyFailed\)/);
    // Live 2026-12-25 (Desert Treasure I): what the way takes comes out of its bank when it has one there, and a fight for a quest's item leaves it in the bag.
    const { tripStep } = require("../../../src/Life.LivingPlayer.js"), pick = { name: "Bronze pickaxe", amount: 1 }, buy = () => ({ do: "buy", item: "Bronze pickaxe", via: "ge" });
    const out = tripStep(pick, { banked: () => 1, buy });
    assert.deepEqual([out.do, out.items, out.amounts], ["withdraw", ["Bronze pickaxe"], { "Bronze pickaxe": 1 }]);
    assert.deepEqual([tripStep(pick, { banked: () => 0, buy }).do, tripStep(pick, { banked: () => 0, buy }).why], ["buy", "needs a Bronze pickaxe for the way"]);
    assert.equal(tripStep(pick, { banked: () => 0, buy: () => ({ do: "fetch" }) }), null, "as before: only what is sold");
    assert.equal(tripStep(null, { banked: () => 1, buy }), null);
    assert.match(plugin, /Life\.tripStep\(want, /);
    assert.match(plugin, /step\.do === "fight" \? \(step\.questNeeds\?\.length \? undefined : step\.tools \?\? \[\]\)/);
});

// Live 2026-12-26 (Beneath Cursed Sands): three full skins bought at a time and not one empty dropped: 26 of 28 slots of them, no food, and no room for what it dug up.
test("the coins stay in the bag while it sees to its water for a quest", () => {
    const { tripStep } = require("../../../src/Life.LivingPlayer.js"), Questing = require("../../../src/Questing.LivingPlayer.js"), { cashErrand } = require("../../../src/Supplies.LivingPlayer.js");
    const quest = { do: "qh-loc", quest: "beneath_cursed_sands", questName: "Beneath Cursed Sands", coins: 3000 }, trip = tripStep({ name: "Waterskin(4)", amount: 3 }, { carried: ["Coins", "Waterskin(0)"] });
    const banks = step => cashErrand({ carried: 3000, need: Questing.purseFor(step), persona: { thrift: 90, wealth: 0 } });
    assert.equal(banks(trip), true, "an errand of nobody's: banked, taken out again for the quest, and so round (live 2026-12-26)");
    assert.equal(banks(Questing.forQuest(trip, quest)), false);
    assert.equal(Questing.forQuest(trip, { do: "gather" }), trip, "work's own errand is as it was");
    assert.match(require("./fixtures/source.cjs").source(), /if \(trip\) step = Questing\.forQuest\(trip, step\);/);
});

test("empty waterskins are thrown away before full ones are bought", () => {
    const { tripStep } = require("../../../src/Life.LivingPlayer.js"), { classify, guard } = require("../../../src/Inventory.LivingPlayer.js");
    const water = { name: "Waterskin(4)", amount: 3 }, buy = () => ({ do: "buy", item: "Waterskin(4)", via: "ge" }), carried = ["Waterskin(0)", "Coins", "Waterskin(0)"];
    const out = tripStep(water, { buy, carried });
    assert.deepEqual([out.do, out.items], ["drop", ["Waterskin(0)"]]);
    assert.equal(classify("Waterskin(0)", { price: () => 60 }), "junk", "whatever it is worth");
    assert.deepEqual(guard(out, { price: () => 60 }).items, ["Waterskin(0)"]);
    assert.equal(tripStep(water, { buy, carried: ["Coins", "Waterskin(1)"] }).do, "buy");
    assert.equal(tripStep({ name: "Shantay pass", amount: 1 }, { buy: () => ({ do: "buy" }), carried }).do, "buy", "only before more of them");
    assert.match(require("./fixtures/source.cjs").source(), /Life\.tripStep\(want, \{ carried: inv\.map\(i => i\.name\), /);
});

// Live 2026-12-29 (200 characters, eight hours): nine sat in the Ardougne sewers for up to six hours. The way out needs a quest or 31 Thieving, and a place
// under the ground was not "away from home", so none cast the teleport.
test("shut in under the ground it is away from home, as it is above", () => {
    const { away } = require("../../../src/Life.LivingPlayer.js"), sewer = { x: 2633, y: 9723, z: 0 };
    assert.equal(away(sewer, { do: "withdraw" }), true);
    assert.equal(away(sewer, { do: "withdraw", quest: "biohazard" }), false, "a quest's errand down there has its own count (nothingBelow)");
    assert.equal(away({ x: 6500, y: 9723, z: 0 }, { do: "withdraw" }), false, "not out of a quest's own copy");
    assert.equal(away({ x: 2633, y: 3323, z: 0 }, { do: "withdraw", quest: "biohazard" }), true);
    assert.equal(away({ x: 3230, y: 3230, z: 0 }, { do: "withdraw" }), false, "beside Lumbridge");
    assert.match(require("./fixtures/source.cjs").source(), /const awayFromHome = Life\.away\(here, step\) \|\| Life\.nothingBelow\(/);
});
