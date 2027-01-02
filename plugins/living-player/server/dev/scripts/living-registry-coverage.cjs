"use strict";
// Coverage of the generic activity registry by skill, and the missing capabilities ranked by how many methods each would unlock.
// Reads the checked-in world fixture (7 skills); the other skills are listed as gaps until a candidate SDK run regenerates it.
//   node scripts/living-registry-coverage.cjs
const World = require("../../src/World.LivingPlayer.js");
const R = require("../../src/Registry.LivingPlayer.js");
const ev = require("../data/registry-evidence.json");
const keys = list => list.map(e => e.key ?? e);
const c = R.coverage(R.build(World.fake(require("../tests/living-player/fixtures/world.json"))), { liveVerified: keys(ev.liveVerified), autonomous: keys(ev.autonomous) });
console.table(c.bySkill);
console.log("missing capabilities by methods unlocked:", c.ranked);
console.log("skills the SDK did not enumerate:", c.gaps.map(g => g.skill).join(", "));

// Objective families beside skill methods.
const O = require("../../src/Objectives.LivingPlayer.js");
const Questing = require("../../src/Questing.LivingPlayer.js");
const world = World.fake(require("../tests/living-player/fixtures/world.json"));
const reg = R.build(world), executable = new Set(reg.methods.filter(m => m.stage === "executable").map(m => m.capability));
const q = O.quests(world, { playable: Object.values(Questing.QUESTS).map(x => x.name) }), d = O.diaries(world), t = O.taskCoverage(d, executable);
console.log("quests: discovered", q.length, "executable", q.filter(x => x.stage === "executable").length, "| first walkthroughs by quests that start from them:", O.questGaps(q).slice(0, 6).map(g => g.quest + "(" + g.unlocks + ")").join(", "));
console.log("diaries: tiers", d.length, "tasks", t.tasks, "playable now (every mechanic executable)", t.playableNow, "unclassified", t.unclassified);
console.table(Object.fromEntries(Object.entries(t.byMechanic).sort((a, b) => b[1].tasks - a[1].tasks).map(([k, v]) => [k, v])));
console.log("shops: discovered", O.shops(world).length);
