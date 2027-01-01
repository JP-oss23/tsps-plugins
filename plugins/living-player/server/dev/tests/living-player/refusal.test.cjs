"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Ref = require("../../../src/Refusal.LivingPlayer.js");
const K = require("../../../src/data/knowledge/World.LivingPlayer.js");

const catalogue = K.catalogue();

test("the game's own Herblore refusal is classified with its quest and skill", () => {
    const r = Ref.classify("You must complete the Druidic Ritual quest to unlock the Herblore skill.");
    assert.deepEqual([r.kind, r.quest, r.what], ["quest", "Druidic Ritual", "Herblore"]);
});

test("other refusals are classified generally, and ordinary messages teach nothing", () => {
    assert.deepEqual(Ref.classify("You need a Firemaking level of 15 to burn oak logs.").kind, "skill");
    assert.deepEqual(Ref.classify("You need at least level 40 Mining to mine that.").skill, "mining");
    assert.equal(Ref.classify("This is a members' item.").kind, "members");
    assert.equal(Ref.classify("You need a hammer to do that.").item, "hammer");
    assert.equal(Ref.classify("Your inventory is too full to hold any more logs.").kind, "space");
    assert.equal(Ref.classify("You attach feathers to 15 arrow shafts.").kind, "other");
    assert.equal(Ref.firstRefusal(["You swing.", "You can't reach that!"]).kind, "reach");
});

test("a quest refusal becomes a learned requirement of the skill, resolved to the catalogue key, without naming Herblore", () => {
    const l = Ref.learn(Ref.classify("You must complete the Druidic Ritual quest to unlock the Herblore skill."), { step: { key: "herblore:make:guam potion (unf)", skill: "herblore" }, catalogue, now: 5 });
    assert.equal(l.for, "skills/herblore");
    assert.ok(l.quests.length === 1 && catalogue.find(e => e.key === l.quests[0])?.name === "Druidic Ritual", JSON.stringify(l));
    const kept = Ref.remember({}, l);
    assert.deepEqual(Ref.questsFor(kept, "skills/herblore"), l.quests);
    assert.deepEqual(Ref.questsFor(Ref.remember(kept, l), "skills/herblore"), l.quests, "idempotent");
});

test("an unknown quest name is kept as unknown, never guessed", () => {
    const l = Ref.learn(Ref.classify("You must complete the Imaginary Business quest to unlock the Herblore skill."), { step: { skill: "herblore" }, catalogue });
    assert.deepEqual([l.quests, l.unknownQuest], [[], "Imaginary Business"]);
});

// ---- planner: a learned refusal becomes a quest step toward the same goal, generically ----
const P = require("../../../src/Progression.LivingPlayer.js");
const C = require("../../../src/Choices.LivingPlayer.js");
const Account = require("../../../src/Account.LivingPlayer.js");
const Fighting = require("../../../src/Fighting.LivingPlayer.js");
const Questing = require("../../../src/Questing.LivingPlayer.js");

const druidic = catalogue.find(e => e.family === "quests" && e.name === "Druidic Ritual")?.key;
const refused = Ref.remember({}, Ref.learn(Ref.classify("You must complete the Druidic Ritual quest to unlock the Herblore skill."), { step: { skill: "herblore" }, catalogue }));
const levels = { attack: 1, strength: 1, defence: 1, hitpoints: 10, herblore: 1 };
const persona = { name: "h", likes: {} };
const plan = (learned, registry, done = () => false) => P.plan({ catalogue, lookup: K.lookup, requirementsOf: k => [...(K.requirementsOf(k) ?? []), ...Ref.questsFor(learned, k)],
    persona, rules: Account.policy({ persona, build: "main" }), registry, levels, done, guide: K.guideOrder(), now: 1000, wish: { key: "skills/herblore", target: 10 } });

test("before the refusal, a Herblore wish is a Herblore step; after it, the quest is played toward it, for the same parent", () => {
    const reg = C.adapters({ gathering: ["herblore"], quests: Questing.QUESTS, monsters: Fighting.MONSTERS });
    assert.equal(plan({}, reg).step.key, "skills/herblore");
    const after = plan(refused, reg);
    assert.ok(after.gated.some(g => g.key === "skills/herblore" && g.quests.includes(druidic)), JSON.stringify(after.gated));
    assert.notEqual(after.step?.key, "skills/herblore", "no Herblore step while the quest is undone");
    // The quest has a walkthrough (Questing.QUESTS.druidic_ritual): it is the step itself, played toward the same Herblore parent.
    assert.deepEqual([after.step?.key, after.step?.activity, after.step?.offer?.quest, after.step?.parents], [druidic, "questing", "druidic_ritual", ["skills/herblore"]]);
    assert.deepEqual(after.missing, []);
});

test("once the quest is done the Herblore step returns", () => {
    const reg = C.adapters({ gathering: ["herblore"], quests: Questing.QUESTS, monsters: Fighting.MONSTERS });
    const done = k => (k === druidic ? true : false);
    assert.equal(plan(refused, reg, done).step.key, "skills/herblore");
});

test("the chooser treats the refused skill as blocked by the quest, not playable", () => {
    const reg = C.adapters({ gathering: ["herblore"], quests: Questing.QUESTS, monsters: Fighting.MONSTERS });
    const entry = catalogue.filter(e => e.key === "skills/herblore");
    const cls = learned => C.classify(entry, { rules: Account.policy({ persona, build: "main" }), levels, done: () => false, combatLevel: 3, registry: reg, learned })[0];
    assert.equal(cls({}).status, "playable");
    assert.deepEqual([cls(refused).status, cls(refused).why], ["blocked", "needs " + druidic]);
});

test("the plan's wish reaches the live planner (a plan hands a character a goal as a parameter)", () => {
    const src = require("./fixtures/source.cjs").source();
    assert.match(src, /Progression\.plan\(\{[\s\S]{0,900}wish: params\.wish \|\| null/);
});

test("TSPS's skill gate (read.skillMethods quests) puts the quest before the skill, with no refusal needed (live: Bot 5178)", () => {
    const { withGates } = require("./fixtures/source.cjs").player();
    const world = { methods: skill => skill === "herblore" ? [{ name: "Guam leaf", quests: ["Druidic Ritual"] }, { name: "Attack potion", quests: ["Druidic Ritual"] }] : [{ name: "Logs" }] };
    const catalogue = [{ key: "quests/druidic-ritual", name: "Druidic Ritual", family: "quests" }, { key: "skills/herblore", name: "Herblore", family: "skills" }];
    const base = k => (k === "quests/x" ? ["quests/y"] : []);
    const req = withGates(base, world, catalogue);
    assert.deepStrictEqual(req("skills/herblore"), ["quests/druidic-ritual"]);
    assert.deepStrictEqual(req("skills/woodcutting"), []);
    assert.deepStrictEqual(req("quests/x"), ["quests/y"], "the knowledge base's own requirements are kept");
    assert.strictEqual(withGates(base, world, catalogue), req, "one function per world and base, so the planner's cache holds");
});

test("a skill's gate is only the quests every method needs: one recipe's quest (Sanfew's Zogre, ogre arrows' Chompy) gates that recipe, not the skill", () => {
    const { withGates } = require("./fixtures/source.cjs").player();
    const world = { methods: skill => ({
        herblore: [{ name: "Guam leaf", quests: ["Druidic Ritual"] }, { name: "Sanfew serum(4)", quests: ["Druidic Ritual", "Zogre Flesh Eaters"] }],
        fletching: [{ name: "Arrow shaft" }, { name: "Ogre arrow shaft", quests: ["Big Chompy Bird Hunting"] }],
    })[skill] ?? [] };
    const catalogue = [{ key: "quests/druidic-ritual", name: "Druidic Ritual", family: "quests" }, { key: "quests/zogre", name: "Zogre Flesh Eaters", family: "quests" },
        { key: "quests/chompy", name: "Big Chompy Bird Hunting", family: "quests" }];
    const req = withGates(() => [], world, catalogue);
    assert.deepStrictEqual(req("skills/herblore"), ["quests/druidic-ritual"]);
    assert.deepStrictEqual(req("skills/fletching"), []);
});

test("Mort Myre's gate names who to see, not the quest: Nature Spirit is learned as what the quest behind it needs first (live: Haunted Mine)", () => {
    const said = Ref.classify("Mort Myre is a dangerous Ghast infested swamp. Do not enter if you value your life. All persons wishing to enter must see Drezel.");
    assert.deepEqual([said.kind, said.quest], ["quest", "Nature Spirit"]);
    const l = Ref.learn(said, { step: { do: "qh-npc", entry: "quests/haunted-mine", skill: "questing" }, catalogue: [{ key: "quests/nature-spirit", name: "Nature Spirit", family: "quests" }, { key: "quests/haunted-mine", name: "Haunted Mine", family: "quests" }] });
    assert.deepEqual([l.for, l.quests], ["quests/haunted-mine", ["quests/nature-spirit"]]);
    assert.deepEqual(Ref.questsFor(Ref.remember({}, l), "quests/haunted-mine"), ["quests/nature-spirit"]);
});
