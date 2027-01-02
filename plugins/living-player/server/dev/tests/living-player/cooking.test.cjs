"use strict";
const test = require("node:test");
const assert = require("node:assert");
const C = require("../../../src/Cooking.LivingPlayer.js");
const Account = require("../../../src/Account.LivingPlayer.js");
const { possessions } = require("../../../src/Possessions.LivingPlayer.js");
const { next } = require("../../../src/Life.LivingPlayer.js");
const Train = require("../../../src/data/skilling/Train.LivingPlayer.js");
const Acquire = require("../../../src/data/economy/Acquire.LivingPlayer.js");

test("only fish this Cooking level allows, highest first", () => {
    assert.deepStrictEqual(C.cookable(["Raw shrimps", "Raw trout"], 1).map(f => f.cooked), ["Shrimps"]);
    assert.deepStrictEqual(C.cookable(["Raw shrimps", "Raw trout"], 15).map(f => f.cooked), ["Trout", "Shrimps"]);
    assert.ok(C.isBurnt("Burnt shrimp") && C.isCooked("Shrimps") && !C.isCooked("Raw shrimps"));
});

test("different people decide differently about their catch", () => {
    const iron = Account.policy({ mode: "ironman", build: "main", persona: {} });
    assert.strictEqual(C.wantsToCook({ policy: { ...iron, mode: "ironman" } }).cook, true);
    assert.strictEqual(C.wantsToCook({ persona: { aspiration: "wealth", patience: 40 }, policy: { mode: "none", build: "wealth" } }).cook, false);
    assert.strictEqual(C.wantsToCook({ persona: { aspiration: "wealth", patience: 40 }, policy: { mode: "none", build: "wealth" }, likes: { cooking: 1 } }).cook, true);
    assert.strictEqual(C.wantsToCook({ persona: { aspiration: "maxing", patience: 70 }, policy: { mode: "none", build: "main" } }).cook, true);
    assert.strictEqual(C.wantsToCook({ persona: { aspiration: "maxing", patience: 20 }, policy: { mode: "none", build: "main" } }).cook, false);
});

// Ranges as sdk.read.objectSites lists them (live map, 2026-12-18): a gated one carries `quests`; Falador's option-less 40297 is not listed.
const SITES = [{ name: "Cooking range", id: 114, x: 3212, y: 3215, z: 0, quests: ["Cook's Assistant"] }, { name: "Range", id: 26181, x: 3230, y: 3196, z: 0 },
    { name: "Range", id: 9682, x: 2970, y: 3209, z: 0 }, { name: "Stove", id: 12269, x: 3077, y: 3495, z: 0 }, { name: "Sink", id: 1, x: 3222, y: 3218, z: 0 }];

test("ranges come from the map: a quest-gated one waits for its quest, the nearest comes first, nothing that is not a range", () => {
    const lumbridge = { x: 3222, y: 3218, z: 0 };
    assert.deepStrictEqual(C.rangesToTry({ here: lumbridge, sites: SITES }).map(r => r.x + "," + r.y), ["3230,3196", "2970,3209", "3077,3495"]);
    assert.strictEqual(C.rangesToTry({ here: lumbridge, sites: SITES, questDone: q => q === "Cook's Assistant" })[0].id, 114);
    assert.strictEqual(C.rangesToTry({ here: { x: 2957, y: 3214, z: 0 }, sites: SITES })[0].id, 9682);
    assert.deepStrictEqual(C.rangesToTry({ here: lumbridge }), [], "no map read, no range: never a remembered table");
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../../../src/Cooking.LivingPlayer.js"), "utf8");
    assert.doesNotMatch(src, /x: \d{4}, y: \d{4}/, "no range coordinates in the package");
});

const sections = level => Train.methodsFor("fishing", level, { members: false });
const fullOf = name => [{ name: "Small fishing net", amount: 1 }, ...Array(27).fill({ name, amount: 1 })];
const base = (inv, extra) => ({ level: 1, sections: sections(1), poss: possessions({ inventory: inv }), acquire: Acquire, here: { x: 3086, y: 3230, z: 0 }, full: true, ...extra });

test("an ironman with a full load of raw shrimps cooks; with cooked shrimps it banks them", () => {
    const persona = { aspiration: "maxing", patience: 50, thrift: 50 };
    const policy = Account.policy({ mode: "ironman", build: "main", persona });
    const cook = next(base(fullOf("Raw shrimps"), { persona, policy, raw: ["Raw shrimps"] }));
    assert.strictEqual(cook.do, "cook");
    assert.deepStrictEqual(cook.products, ["Shrimps"]);
    const bank = next(base(fullOf("Shrimps"), { persona, policy, cooked: ["Shrimps"] }));
    assert.strictEqual(bank.do, "bank");
    assert.deepStrictEqual(bank.items, ["Shrimps"]);
});

test("an impatient wealth main sells its shrimps raw", () => {
    const persona = { aspiration: "wealth", patience: 30, thrift: 70 };
    const policy = Account.policy({ mode: "none", build: "wealth", persona });
    assert.notStrictEqual(next(base(fullOf("Raw shrimps"), { persona, policy, raw: ["Raw shrimps"] })).do, "cook");
});

test("with a tinderbox and logs it cooks on its own fire when no range is near; with a range close by it uses the range", () => {
    const C = require("../../../src/Cooking.LivingPlayer.js");
    const here = { x: 3100, y: 3230, z: 0 };
    const kit = ["Tinderbox", "Logs", "Raw shrimps"];
    assert.strictEqual(C.useFire({ here, range: null, carried: kit }), true);
    assert.strictEqual(C.useFire({ here, range: { x: 3160, y: 3427 }, carried: kit }), true);
    assert.strictEqual(C.useFire({ here, range: { x: 3105, y: 3235 }, carried: kit }), false);
    assert.strictEqual(C.useFire({ here, range: null, carried: ["Logs", "Raw shrimps"] }), false);
});

test("a range it cannot reach (indoors, the walk stopped outside the wall) is used again from each free side in turn (live: Hazel)", () => {
    const D = require("../../../src/Danger.LivingPlayer.js");
    // Port Sarim's range at 3019,3237: from the street the sides come first, the nearest of them first.
    const range = { x: 3019, y: 3237, z: 0 };
    assert.deepStrictEqual(D.besideGrave(range, { x: 3010, y: 3245 }).slice(0, 2), [{ x: 3018, y: 3237, z: 0 }, { x: 3019, y: 3238, z: 0 }]);
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /if \(!used\?\.success && !range\.fire && \/can't reach\/i\.test[\s\S]{0,900}Danger\.besideGrave\(range, [\s\S]{0,600}used = await useIt\(\);/);
});

test("a food is cooked where its row says: Camdozaal's table, a fire only; one that cooks only during a quest is left to the quest", () => {
    const R = require("../../../src/Registry.LivingPlayer.js");
    const row = (name, raw, at, extra = {}) => ({ skill: "cooking", kind: "make", name, inputs: [{ name: raw, count: 1 }], outputs: [name], tools: [], at: { ...at, use: raw }, ...extra });
    assert.equal(R.cookAt(row("Guppy", "Raw guppy", { locs: ["Preparation Table"] })), true);
    assert.equal(R.cookAt(row("Roast rabbit", "Skewered rabbit", { locs: ["Fire"] })), true);
    assert.equal(R.cookAt(row("Shrimps", "Raw shrimps", { locs: ["Range", "Cooking range", "Fire"] })), true);
    assert.equal(R.cookAt(row("Karambwanji", "Raw karambwanji", { locs: ["Range", "Fire"] }, { duringQuest: "Tai Bwo Wannai Trio" })), false);
});
