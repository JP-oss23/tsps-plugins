"use strict";
// scripts/living-quest-kit.cjs: the quest stress plan's bank, from Quest Helper's lists.
const test = require("node:test");
const assert = require("node:assert/strict");
const K = require("../../scripts/living-quest-kit.cjs");

const items = { 1927: { id: 1927 }, 1928: { id: 1928, noted: true, noteId: 1927 }, 1944: { id: 1944 }, 952: { id: 952 }, 4151: { id: 4151 } };
for (const [id] of K.SUPPLIES) items[id] ??= { id };

test("every item any quest lists is banked once, at the most one quest asks for; unknown ids and slot notes are left out", () => {
    const quests = {
        a: { items: [{ name: "Bucket of milk", ids: [1928], quantity: 1 }], recommended: [], sections: [{ needs: [{ name: "Egg", ids: [1944], quantity: 3 }] }] },
        b: { items: [{ name: "Egg", ids: [1944], quantity: 5 }, { name: "3 free inventory slots", ids: [] }], recommended: [{ name: "Spade", ids: [9999, 952], quantity: -1 }], sections: [] },
        c: { items: [{ name: "Ghost", ids: [77777], quantity: 1 }, { name: "Abyssal whip", ids: [4151], quantity: 1 }], recommended: [], sections: [] },
    };
    const { bank, missing } = K.bankFor(quests, items);
    const got = new Map(bank);
    assert.equal(got.get(1927), 1, "noted id banked unnoted");
    assert.equal(got.get(1944), 5, "the most one quest asks for, not the sum");
    assert.equal(got.get(952), 1, "the first id the server knows; 'all' (-1) is at least one");
    assert.equal(got.get(995), 10_000_000, "coins for the way");
    assert.equal(got.has(4151), false, "worn gear is not banked as well");
    assert.deepEqual(missing, ["Ghost"]);
});

test("the plan: named new persistent accounts, maxed, questing, setup once", () => {
    const p = K.plan({ count: 3, bank: [[995, 1]] });
    const [row] = p.rows;
    assert.deepEqual(row.names, ["Quest 01", "Quest 02", "Quest 03"]);
    assert.equal(row.persistent, true);
    assert.equal(row.params.activity, "questing");
    assert.deepEqual([row.params.life, row.params.act, row.params.cycles], [true, true, 200], "it plays, not only previews (21 Dec: the first run stood at the spawn)");
    assert.ok(Object.values(row.setup.skills).every(l => l === 99) && Object.keys(row.setup.skills).length === K.SKILLS.length);
    assert.throws(() => K.plan({ count: 1, bank: Array.from({ length: K.BANK_ROOM + 1 }, (_, i) => [i + 1, 1]) }), /more than a bank holds/);
});

test("what only a quest hands out is not banked: a thing that cannot be traded and is listed for a stage alone", () => {
    const has = { ...items, 32: { id: 32, tradeable: false }, 85: { id: 85, tradeable: true }, 4155: { id: 4155, tradeable: false } };
    const quests = { merlins_crystal: { items: [{ name: "Enchanted gem", ids: [4155], quantity: 1 }], recommended: [], sections: [{ needs: [{ name: "Black candle", ids: [32], quantity: 1 }, { name: "Shiny key", ids: [85], quantity: 1 }] }] } };
    const got = new Map(K.bankFor(quests, has).bank);
    assert.deepEqual([got.has(32), got.has(85), got.has(4155)], [false, true, true]);
});

test("a fleet account banks its own quest's items and those of the quests it must do first, never another quest's", () => {
    const { questPlan } = require("../../scripts/living-quest-fleet.cjs");
    const has = { ...items, 35: { id: 35, tradeable: false }, 1937: { id: 1937, tradeable: true } };
    const all = {
        merlins_crystal: { name: "Merlin's Crystal", general: ["Finished Cook's Assistant"], items: [{ name: "Bread", ids: [1937], quantity: 1 }], recommended: [], sections: [] },
        holy_grail: { name: "Holy Grail", general: [], items: [{ name: "Excalibur", ids: [35], quantity: 1 }], recommended: [], sections: [] },
    };
    const { rows } = questPlan(["merlins_crystal", "holy_grail"], 2, all, has);
    const banks = rows.map(r => new Map(r.setup.bank));
    assert.deepEqual([banks[0].has(1937), banks[0].has(35)], [true, false], "Excalibur in the bank: the Lady of the Lake never offers it (wave 4, 22 Dec: 0/3)");
    assert.deepEqual([banks[1].has(1937), banks[1].has(35)], [false, true]);
    assert.equal(banks[0].get(995), 10_000_000);
    assert.deepEqual(rows[0].names, ["Q01a", "Q01b"]);
    assert.equal(rows[0].params.wish, "quests/merlins-crystal");
});

test("an account whose finished quest leaves something behind has it: the workshop's lit furnace, the swamp gate opened to it", () => {
    const { questPlan } = require("../../scripts/living-quest-fleet.cjs");
    const all = { elemental_workshop_i: { name: "Elemental Workshop I" }, elemental_workshop_ii: { name: "Elemental Workshop II", general: ["Finished Elemental Workshop I"] },
        priest_in_peril: { name: "Priest in Peril" }, shades_of_mortton: { name: "Shades of Mort'ton", general: ["Finished Priest in Peril"] }, nature_spirit: { name: "Nature Spirit", general: ["Finished Priest in Peril"] } };
    const [workshop, shades, spirit] = questPlan(["elemental_workshop_ii", "shades_of_mortton", "nature_spirit"], 1, all, items).rows.map(r => r.setup.quests);
    const bits = workshop["Elemental Workshop I"], FINISHED = 1 << 20, WATER = 1 << 5, FIRE = 1 << 7, BELLOWS = 1 << 9;
    assert.ok(Number.isInteger(bits) && [FINISHED, WATER, FIRE, BELLOWS].every(b => bits & b), String(bits));
    assert.deepEqual(shades, { "Priest in Peril": "complete", "Nature Spirit": 5 }, "Mort Myre's gate opens once Nature Spirit is begun");
    assert.deepEqual(spirit, { "Priest in Peril": "complete" }, "never its own");
});

test("a quest that takes any cat is given a plain one (Quest Helper lists the wily hellcat first, which few players have)", () => {
    const items = { 7585: { name: "Wily hellcat" }, 1561: { name: "Pet cat" } };
    const bank = K.bankFor({ q: { items: [{ name: "A cat", ids: [7585, 1561], quantity: 1 }] } }, items).bank;
    assert.ok(JSON.stringify(bank).includes("1561") || JSON.stringify(bank).includes("Pet cat"), JSON.stringify(bank));
    assert.ok(!/7585|Wily/.test(JSON.stringify(bank)));
});

test("a trial whose setup finishes quests logs its bots out and in again: what those quests show is sent at login (The Final Dawn's Servius, wave n9)", async () => {
    const { startPlans } = require("../../scripts/living-quest-fleet.cjs");
    const play = async quests => {
        const calls = [];
        const call = async (tool, args) => { calls.push(args.op + " " + (args.plan?.id ?? args.id)); return JSON.stringify({ instance: "run-" + args.plan?.id, ok: true }); }; // the id the server runs it under
        await startPlans(call, { id: "f", rows: Array.from({ length: 13 }, () => ({ setup: { quests } })) }, async () => { calls.push("wait"); }, () => {});
        return calls;
    };
    assert.deepEqual(await play({ "The Heart of Darkness": "complete" }), ["run f-1", "run f-2", "wait", "stop run-f-1", "stop run-f-2", "wait", "run f-1", "run f-2"]);
    assert.deepEqual(await play({}), ["run f-1", "run f-2"], "nothing finished, nothing to send");
    await assert.rejects(startPlans(async () => '{"ok": false}', { id: "f", rows: [{}] }, async () => {}, () => {}), /did not start/);
});

test("an outfit is every piece of it, not the first of its ids (Mourning's End Part II and Song of the Elves: only the gas mask, waves n8 and n9)", () => {
    const items = Object.fromEntries([1506, 6065, 6067, 385].map(id => [id, { id, tradeable: false }]));
    const ids = needs => K.bankFor({ q: { items: needs } }, items).bank.map(([id]) => id);
    const outfit = ids([{ name: "Full mourners' outfit", ids: [1506, 6065, 6067], quantity: -1 }]);
    assert.deepEqual([1506, 6065, 6067].filter(i => outfit.includes(i)), [1506, 6065, 6067]);
    const robes = ids([{ name: "2 full ham robe sets (7 pieces/set)", ids: [1506, 6065], quantity: 2 }]);
    assert.deepEqual([robes.includes(1506), robes.includes(6065)], [true, true]);
    const paid = K.bankFor({ q: { items: [{ name: "Vyrewatch outfit or 1950 coins", ids: [6065, 6067, 8890], quantity: 1 }] } }, { ...items, 8890: { id: 8890, name: "Coins" } }).bank.map(([id]) => id);
    assert.deepEqual([paid.includes(6067), paid.includes(8890)], [true, false], "the money instead of it is no piece");
    const any = ids([{ name: "Light source", ids: [1506, 6065], quantity: 1 }]);
    assert.deepEqual([any.includes(1506), any.includes(6065)], [true, false], "any one of them still is one");
});

test("the combat fleet: accounts by style and level in gear that fits them, the style they are for the one furthest behind, told only to fight", () => {
    const { combatPlan, COMBAT } = require("../../scripts/living-quest-fleet.cjs");
    const Styles = require("../../../src/Styles.LivingPlayer.js");
    const names = ["Coins", ...new Set(COMBAT.flatMap(k => [...k.wear, ...k.bank.map(b => b[0])]))];
    const items = Object.fromEntries([[617, { id: 617, name: "Coins", noted: false }], [995, { id: 995, name: "Coins", noted: false, stackable: true }], ...names.slice(1).flatMap((name, i) => [[i * 2 + 2, { id: i * 2 + 2, name, noted: true }], [i * 2 + 1, { id: i * 2 + 1, name, noted: false }]])]);
    const plan = combatPlan(2, items);
    assert.equal(plan.rows.length, COMBAT.length);
    for (const [i, row] of plan.rows.entries()) {
        const kit = COMBAT[i], skills = row.setup.skills;
        assert.deepEqual([row.count, row.names.length, row.params.activity, row.params.wish], [2, 2, "combat", ""]);
        assert.ok(row.names.every(n => n.length <= 12), row.names[0]);
        assert.equal(Styles.choose({ levels: skills, persona: { likes: { [kit.style]: kit.level > 1 ? -1 : 0 } } }), kit.style, row.names[0]);
        assert.ok(row.setup.equipment.every(id => items[id].noted === false), "worn, not notes");
        assert.equal(row.setup.bank[0][0], 995, "coins that stack");
        assert.ok(row.setup.bank.some(([id]) => /^(Trout|Lobster|Shark)$/.test(items[id].name)), "food banked");
    }
    assert.throws(() => combatPlan(1, {}), /no item/, "a name the server does not know is said, not left out");
});

test("Haunted Mine's accounts have begun Nature Spirit: the way to the mine is through Mort Myre's gate", () => {
    const { before } = require("../../scripts/living-quest-fleet.cjs");
    assert.deepEqual(before(["Finished Priest in Peril"], "Haunted Mine", null, {}), { "Priest in Peril": "complete", "Nature Spirit": 5 });
    assert.deepEqual(before([], "The Enchanted Key", null, {}), { "Making History": "complete" });
    // "Partial completion of Zogre Flesh Eaters": named, but not as finished or started (live 2026-12-25: idle).
    const bones = before(["Partial completion of Zogre Flesh Eaters"], "Rag and Bone Man II", null, {});
    assert.deepEqual([bones["Creature of Fenkenstrain"], bones["Zogre Flesh Eaters"]], ["complete", "complete"]);
    // That list is empty in the data it is made from (live 2026-12-25: eight waited three hours for it).
    assert.equal(before([], "Rag and Bone Man II", null, {})["Zogre Flesh Eaters"], "complete");
    // Whoever has the Herblore for it has done it, and the game asks (live 2026-12-24: Edmond, 22 times).
    assert.deepEqual(before([], "Song of the Elves", null, {}), { "Druidic Ritual": "complete" });
    // Its scroll read too (stage 30): with it unread Edmond hands out another, and a bag full of the quest's things has no room for it.
    assert.deepEqual(before(["Finished Plague City"], "Song of the Elves", null, {}), { "Plague City": 30, "Druidic Ritual": "complete" });
});
test("what a quest needs besides quests and levels is written into the test accounts' saves between their two logins", async () => {
    const { startPlans, grant, GRANTS } = require("../../scripts/living-quest-fleet.cjs"), { DatabaseSync } = require("node:sqlite"), fs = require("node:fs"), path = require("node:path");
    const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "grant-")), file = path.join(dir, "players.sqlite"), db = new DatabaseSync(file);
    db.exec("create table player_saves (username text primary key, save_json text)");
    for (const name of ["Q01a", "Q02a"]) db.prepare("insert into player_saves values (?, ?)").run(name.toLowerCase(), JSON.stringify({ displayName: name, attributes: { kept: 1 } }));
    assert.equal(grant(file, ["bone_voyage", "crab_quest"]), 1);
    const of = name => JSON.parse(db.prepare("select save_json from player_saves where username = ?").get(name).save_json).attributes;
    assert.deepEqual(of("q01a"), { kept: 1, ...GRANTS.bone_voyage }); assert.deepEqual(of("q02a"), { kept: 1 });
    db.close(); fs.rmSync(dir, { recursive: true });
    const calls = [], call = async (tool, { op }) => { calls.push(op); return '{"instance": "f-1"}'; };
    await startPlans(call, { id: "f", rows: [{ setup: { quests: { a: 1 } } }] }, async () => {}, () => {}, () => calls.push("grant"));
    assert.deepEqual(calls, ["run", "stop", "grant", "run"]);
});

test("a Heroes' Quest account has finished Shield of Arrav in a gang, as every player has: Straven knows only a member", () => {
    const { GRANTS } = require("../../scripts/living-quest-fleet.cjs");
    assert.equal(GRANTS.heroes_quest?.["shield-of-arrav.gang"], 1);
    // Cold War's suit is made at a crafting table 3 at home, days of Construction away for a new account.
    assert.ok(GRANTS.cold_war["construction:house"].owned && JSON.stringify(GRANTS.cold_war).includes("CRAFTING_TABLE_3"));
});

test("a Mage Arena II account has cast each god spell 100 times in the arena, which the miniquest asks for", () => {
    const { GRANTS } = require("../../scripts/living-quest-fleet.cjs");
    for (const god of ["saradomin", "guthix", "zamorak"]) assert.equal(GRANTS.mage_arena_ii?.["mage-arena:charge:" + god], 100);
});

test("a quest that asks for a Sailing level has Pandemonium done, which is where a player gets the first boat (Crab Quest does not list it)", () => {
    const { questPlan } = require("../../scripts/living-quest-fleet.cjs");
    const all = { pandemonium: { name: "Pandemonium", general: [], items: [], recommended: [], sections: [] }, crab_quest: { name: "Crab Quest", general: ["40 Sailing", "30 Fishing"], items: [], recommended: [], sections: [] }, sea_slug: { name: "Sea Slug", general: ["30 Firemaking"], items: [], recommended: [], sections: [] } };
    assert.deepEqual(questPlan(["crab_quest", "sea_slug", "pandemonium"], 1, all, items).rows.map(r => r.setup.quests.Pandemonium), ["complete", undefined, undefined]);
});

test("a Mage Arena II account has had its god cape: Kolodion speaks of the second miniquest to nobody else", () => {
    assert.equal(require("../../scripts/living-quest-fleet.cjs").GRANTS.mage_arena_ii["mage-arena:cape-received"], true);
});

test("a Rag and Bone Man II account may enter Dorgesh-Kaan, where the cave goblins it needs live", () => {
    const { questPlan } = require("../../scripts/living-quest-fleet.cjs");
    const all = { rag_and_bone_man_ii: { name: "Rag and Bone Man II", general: [], items: [], recommended: [], sections: [] } };
    assert.equal(questPlan(["rag_and_bone_man_ii"], 1, all, items).rows[0].setup.quests["Death to the Dorgeshuun"], "complete");
});

test("Monkey Madness II's accounts have King Awowogei freed and the balloon to the Grand Tree, which no setup gives (live 2026-12-26: four stood idle for three hours)", () => {
    const { DatabaseSync } = require("node:sqlite"), { grant } = require("../../scripts/living-quest-fleet.cjs");
    const file = require("node:path").join(require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "mm2-")), "players.sqlite");
    const db = new DatabaseSync(file); db.exec("create table player_saves (username text, save_json text)");
    db.prepare("insert into player_saves values (?, ?)").run("q01a", JSON.stringify({ displayName: "Q01a", attributes: {} }));
    db.close();
    assert.equal(grant(file, ["monkey_madness_ii"]), 1);
    const after = new DatabaseSync(file), given = JSON.parse(after.prepare("select save_json from player_saves").get().save_json).attributes;
    after.close();
    assert.ok(given["recipe-for-disaster:rescues"] & 128, "King Awowogei");
    assert.ok(given["balloon-transport:routes"] & 32, "the Grand Tree, the sixth station");
});

test("a Monkey Madness II account has finished Monkey Madness I, which its guide's list leaves out (live 2026-12-27: Narnode asked for the first one 260 times)", () => {
    const { questPlan } = require("../../scripts/living-quest-fleet.cjs");
    const all = { monkey_madness_ii: { name: "Monkey Madness II", general: ["Finished Watchtower"], items: [], recommended: [], sections: [] },
        monkey_madness_i: { name: "Monkey Madness I", needs: { quests: ["the_grand_tree"] } }, the_grand_tree: { name: "The Grand Tree" } };
    const { quests } = questPlan(["monkey_madness_ii"], 1, all, items).rows[0].setup;
    assert.deepEqual([quests["Monkey Madness I"], quests["The Grand Tree"], quests.Watchtower], ["complete", "complete", "complete"]);
});
