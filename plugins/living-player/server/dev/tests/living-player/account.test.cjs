"use strict";
const test = require("node:test");
const assert = require("node:assert");
const A = require("../../../src/Account.LivingPlayer.js");

test("the mode comes from the client's account-type varbit", () => {
    assert.deepStrictEqual([0, 1, 2, 3].map(v => A.modeOf(v)), ["none", "ironman", "ultimate", "hardcore"]);
});

test("an unread or unexpected account type is never taken for a main", () => {
    for (const raw of [undefined, null, 99, -1, "1", 1.5]) assert.strictEqual(A.modeOf(raw), "unknown", String(raw));
    assert.deepStrictEqual(A.readMode(0), { mode: "none", confirmed: true }, "0 is a verified main");
    // The previous confirmed mode is kept, unconfirmed, while the read fails.
    assert.deepStrictEqual(A.readMode(undefined, 0, "ironman"), { mode: "ironman", confirmed: false, why: "account type not readable" });
    assert.strictEqual(A.readMode(42, 0, "hardcore").mode, "hardcore");
    assert.strictEqual(A.readMode(42, 0, null).mode, "unknown");
    assert.strictEqual(A.readMode(42, 0, "bogus").mode, "unknown");
    // Unknown defers every restricted action and plays safe; it still banks.
    const p = A.policy({ mode: "unknown", build: "wealth", persona: { aspiration: "wealth" } });
    assert.strictEqual(p.exchange, false);
    assert.strictEqual(p.trade, "none");
    assert.strictEqual(p.othersDrops, false);
    assert.strictEqual(p.routes({ via: "ge" }), false);
    assert.strictEqual(p.safety, "high");
    assert.strictEqual(p.wilderness, false);
    assert.strictEqual(p.bank, true);
    // A failed read is never a change of mode.
    assert.strictEqual(A.change("hardcore", "unknown"), null);
    assert.strictEqual(A.change("hardcore", "hardcore", false), null);
    assert.strictEqual(A.change("hardcore", "ironman", true).why, "fell as a Hardcore Ironman");
});

test("the same fishing scenario gives each account its own behaviour", () => {
    const persona = { aspiration: "wealth", thrift: 80, patience: 50 };
    const run = (mode, build) => A.policy({ mode, build, persona });
    assert.strictEqual(run("none", "wealth").whenFull, "sell", "wealth main sells for profit");
    assert.strictEqual(run("ironman", "wealth").whenFull, "bank", "an ironman keeps fish for cooking and combat, whatever it wants");
    assert.strictEqual(run("ultimate", "main").whenFull, "sell", "an ultimate has no bank");
    assert.strictEqual(run("ultimate", "main").bank, false);
    assert.strictEqual(run("none", "skiller").combat, false, "a level-3 skiller avoids combat XP");
    assert.strictEqual(run("hardcore", "main").safety, "high");
    assert.ok(run("hardcore", "main").maxSpawnWalk < run("none", "main").maxSpawnWalk);
});

test("restrictions win over preferences: no ironman uses the Exchange", () => {
    for (const mode of ["ironman", "ultimate", "hardcore", "group"]) {
        const p = A.policy({ mode, build: "wealth" });
        assert.strictEqual(p.exchange, false, mode);
        assert.strictEqual(p.routes({ via: "ge" }), false, mode);
        assert.strictEqual(p.routes({ via: "shop" }), true, mode);
    }
});

test("the build defaults from the persona unless the plan names one", () => {
    assert.strictEqual(A.buildFor({ aspiration: "wealth" }), "wealth");
    assert.strictEqual(A.buildFor({ aspiration: "maxing" }), "completionist");
    assert.strictEqual(A.buildFor({ aspiration: "specialist" }), "main");
    assert.strictEqual(A.buildFor({ aspiration: "wealth" }, "skiller"), "skiller");
});

test("a Group Ironman shares a bank and trades within its group only", () => {
    const p = A.policy({ mode: "group", build: "wealth" });
    assert.strictEqual(p.sharedBank, true);
    assert.strictEqual(p.trade, "group");
    assert.strictEqual(p.exchange, false);
    assert.strictEqual(p.whenFull, "bank");
    assert.strictEqual(A.policy({ mode: "ironman" }).trade, "none");
    assert.strictEqual(A.policy({ mode: "none" }).trade, "anyone");
});

test("a fallen Hardcore plays as a standard Ironman, and the change is noticed", () => {
    assert.strictEqual(A.modeOf(3, 1), "ironman");
    assert.strictEqual(A.modeOf(5, 1), "group");
    assert.strictEqual(A.modeOf(3, 0), "hardcore");
    assert.deepStrictEqual(A.change("hardcore", "ironman"), { from: "hardcore", to: "ironman", why: "fell as a Hardcore Ironman" });
    assert.strictEqual(A.change("ironman", "none").why, "gave up Ironman status");
    assert.strictEqual(A.change("ironman", "ironman"), null);
    assert.strictEqual(A.change(undefined, "ironman"), null, "first sight is not a change");
});

test("every ironman rule the server enforces is in the restrictions", () => {
    const iron = A.restrictions("ironman"), main = A.restrictions("none");
    for (const rule of ["exchange", "tradePlayers", "stake", "othersDrops", "sharedKills", "shopPlayerStock"]) {
        assert.strictEqual(iron[rule], false, rule);
        assert.strictEqual(main[rule], true, rule);
    }
    assert.strictEqual(A.restrictions("ultimate").dropsAllOnDeath, true);
    assert.strictEqual(A.policy({ mode: "ironman" }).routes({ via: "trade" }), false);
});

test("Hardcore and Ultimate play safe: no Wilderness, short walks, leave when attacked", () => {
    for (const mode of ["hardcore", "ultimate", "group-hardcore"]) {
        const p = A.policy({ mode });
        assert.strictEqual(p.safety, "high", mode);
        assert.strictEqual(p.wilderness, false, mode);
        assert.strictEqual(p.fleeWhenAttacked, true, mode);
    }
    assert.strictEqual(A.policy({ mode: "ironman" }).wilderness, true);
});

test("builds cap skills: a skiller stays level 3, a pure never trains Defence", () => {
    const skiller = A.policy({ build: "skiller" }), pure = A.policy({ build: "pure" });
    assert.strictEqual(skiller.combat, false);
    assert.strictEqual(skiller.trains("attack"), false);
    assert.strictEqual(skiller.trains("fishing"), true);
    assert.strictEqual(pure.trains("defence"), false);
    assert.strictEqual(pure.trains("strength"), true);
    assert.deepStrictEqual(A.capLevels({ defence: 40, attack: 60 }, pure.caps), { defence: 1, attack: 60 });
    assert.deepStrictEqual(A.capLevels({ hitpoints: 30, fishing: 50 }, skiller.caps), { hitpoints: 10, fishing: 50 });
});

test("pure variants train Defence up to their cap and stop there", () => {
    const P = b => A.policy({ mode: "none", build: b, persona: {} });
    assert.ok(P("void").trains("defence", 41) && !P("void").trains("defence", 42));
    assert.ok(P("zerker").trains("defence", 44) && !P("zerker").trains("defence", 45));
    assert.ok(!P("pure").trains("defence", 1) && P("pure").trains("attack", 50));
    assert.ok(!P("mauler").trains("attack", 1) && P("mauler").trains("strength", 50));
    assert.ok(!P("defence-pure").trains("strength", 1) && P("defence-pure").trains("defence", 50));
});

test("combat-only and single-skill builds train only their skills", () => {
    const combat = A.policy({ mode: "none", build: "combat-only", persona: {} });
    assert.ok(combat.trains("attack", 1) && !combat.trains("fishing", 1));
    const spec = A.policy({ mode: "none", build: "specialist", persona: { likes: { mining: 1 } } });
    assert.strictEqual(spec.specialty, "mining");
    assert.ok(spec.trains("mining", 1) && !spec.trains("fishing", 1));
    assert.strictEqual(spec.combat, false);
});

test("XP it cannot take back: a reward into a capped skill is refused, unknown rewards too when the build has caps", () => {
    const pure = A.policy({ mode: "none", build: "pure", persona: {} });
    assert.strictEqual(pure.allowsXp({ attack: 1000 }), true);
    assert.strictEqual(pure.allowsXp({ defence: 1000 }), false);
    assert.strictEqual(pure.allowsXp(null), false, "unknown consequences block the action");
    const voidPure = A.policy({ mode: "none", build: "void", persona: {} });
    assert.strictEqual(voidPure.allowsXp({ defence: 500 }, { defence: 30 }), true);
    assert.strictEqual(voidPure.allowsXp({ defence: 500 }, { defence: 42 }), false);
    assert.strictEqual(A.policy({ mode: "none", build: "main", persona: {} }).allowsXp(null), true);
});
