"use strict";

// Every number of the game. docs/MECHANICS.md says where each one comes from.

/** The mystics' camp of 2008 lies 1920 tiles west and 2048 north of where it was, on free squares of Old School's map. */
const camp = (x, y, z = 0) => ({ x: x - 1920, y: y + 2048, z });
const CAMP_SQUARES = [["48_56", 3072, 3584], ["49_56", 3136, 3584]];
const CAMP = { ...box(3113, 3156, 3608, 3647), arrive: camp(3135, 3631), portal: camp(3133, 3635) };
function box(x0, x1, y0, y1) { const low = camp(x0, y0), high = camp(x1, y1); return { minX: low.x, minY: low.y, maxX: high.x, maxY: high.y, plane: 0 }; }
/** Each team waits behind a fence; its stiles are [object, x, y]. */
const PENS = [
  { ...box(3124, 3131, 3617, 3630), enter: (y) => ({ ...camp(3129, y) }), stiles: ["l39508", "l39509"], out: camp(3133, 3624) },
  { ...box(3139, 3146, 3617, 3630), enter: (y) => ({ ...camp(3141, y) }), stiles: ["l39510"], out: camp(3136, 3624) },
];
/** The way in, on the grass of Ferox Enclave. */
const ENTRANCE = { portal: { x: 3143, y: 3630, z: 0 }, arrive: { x: 3143, y: 3628, z: 0 }, mystic: { x: 3141, y: 3629, z: 0 } };
const PEOPLE = [["head-mystic", camp(3134, 3628)], ["rewards-mystic", camp(3136, 3626)], ["mystic-3", camp(3135, 3618)]];

/** The square that holds one of each plot, copied to a free square too. */
const TEMPLATE = { x: 18 * 64, y: 90 * 64, chunkX: 18 * 8, chunkY: 90 * 8 };
const SIZE = 8;
const PLOT = {
  base: [0, 0], empty: [1, 3], rift: [0, 4], wall: [1, 4], fog: [0, 3], rock: [2, 4], altar: [1, 2], kiln: [0, 2],
  /** With clay of class 1 to 5: one chunk further west for each class. */
  rocks: [7, 3], trees: [7, 0], pools: [7, 2], swarms: [7, 1],
};
const RESERVED = [[0, 1], [1, 0], [1, 1]];
const SKILL_PLOTS = ["rocks", "trees", "pools", "swarms"], OBSTACLES = ["rift", "wall", "fog", "rock", "altar"];
const SHARE = { skill: 0.3, obstacle: 0.2 }, CLAY_LEFT = 60, LOOK_FULL = 30;

const TEAMS = ["blue", "red"];
const CLOCK = { wait: 200, game: 2000, last: 100, left: 500, end: 8 };
const LEAST = 5;

/** How clay is taken: the skill, the tool, the first of five animations, and the looks (full, half, empty) by class. */
const row = (...ids) => ids.map((id) => `l${id}`);
const GATHER = {
  rocks: { skill: "MINING", tool: "pickaxe", animation: 10603, looks: [null, ...[0, 1, 2, 3].map((n) => row(39550 + n, 39554 + n, 39558 + n))] },
  trees: { skill: "WOODCUTTING", tool: "hatchet", animation: 10608, looks: [null, ...[3, 2, 1, 0].map((n) => row(39586 + n, 39590 + n, 39594 + n))] },
  pools: { skill: "FISHING", tool: "harpoon", animation: 10613, looks: [null, ...[[39569, 39565, 39573], [39564, 39568, 39572], [39563, 39567, 39571], [39562, 39566, 39570]].map((one) => row(...one))] },
  swarms: { skill: "HUNTER", tool: "butterfly-net", animation: 10618, looks: [null, ...[3, 2, 1, 0].map((n) => row(39574 + n, 39578 + n, 39582 + n))] },
};
const FRAGMENTS = ["l39548", "l39548", "empty-fragments"], PICK_UP = 10602;
const DIFFICULTY = [10, 90, 125, 175, 241], TOOL = [20, 51, 65, 101, 151], LEAST_DELAY = 2;
const levelFor = (kind) => Math.max(1, (kind - 1) * 20);

/** What the kiln makes: [alias or function, skill, how many of one clay, the table in the base that keeps it, its name]. */
const TABLES = { clay: "l39534", barrier: "l39535", tool: "l39536", "melee weapon": "l39537", "melee armour": "l39538", bow: "l39539", "ranger armour": "l39540", "mage weapon": "l39541", "mage armour": "l39542", potion: "l39543", food: "l39544", summoning: "l39545" };
const POTIONS = ["prayer", "energy", "super-attack", "super-strength", "ranging", "defence", "magic", "summoning"];
const KILN = [
  ...[["hatchet", "SMITHING"], ["pickaxe", "SMITHING"], ["harpoon", "CRAFTING"], ["butterfly-net", "CRAFTING"]].map(([name, skill]) => [name, skill, 1, "tool"]),
  ["barrier", "CONSTRUCTION", 1, "barrier"], ["food", "COOKING", 1, "food"],
  ...["helm", "platelegs", "platebody"].map((name) => [name, "SMITHING", 1, "melee armour"]),
  ...["coif", "chaps", "body"].map((name) => [name, "CRAFTING", 1, "ranger armour"]),
  ...["hat", "robe-bottom", "robe-top"].map((name) => [name, "CRAFTING", 1, "mage armour"]),
  ...["dagger", "scimitar", "warhammer"].map((name) => [name, "SMITHING", 1, "melee weapon"]),
  ["bow", "FLETCHING", 1, "bow"], ["arrows", "FLETCHING", 15, "bow"], ["staff", "CRAFTING", 1, "mage weapon"],
  ["elemental-rune", "RUNECRAFTING", "15 x class", "mage weapon"], ["catalytic-rune", "RUNECRAFTING", "15 x class", "mage weapon"],
  ["pouch", null, 1, "summoning"], ["deposit-scroll", null, "class", "summoning"],
  ...POTIONS.map((name) => [`${name}-potion`, "HERBLORE", 1, "potion"]),
].map(([name, skill, amount, table]) => ({
  name, skill, table,
  item: (kind) => /rune$|scroll$/.test(name) ? name : `${name}-${kind}`,
  amount: (kind) => amount === "15 x class" ? 15 * kind : amount === "class" ? kind : amount,
}));
/** What wearing a class of something asks for. */
const WIELD = { hatchet: "WOODCUTTING", pickaxe: "MINING", harpoon: "FISHING", "butterfly-net": "HUNTER", dagger: "ATTACK", scimitar: "ATTACK", warhammer: "ATTACK", helm: "DEFENCE", platebody: "DEFENCE", platelegs: "DEFENCE", coif: "RANGED", body: "RANGED", chaps: "RANGED", bow: "RANGED", arrows: "RANGED", hat: "MAGIC", "robe-top": "MAGIC", "robe-bottom": "MAGIC", staff: "MAGIC" };

const SCORE = { clay: 15, damage: 5, deposit: 2, win: 1.1, each: 1000, tiers: [20000, 22000, 26000, 34000, 50000, 82000, 146000], first: 20 };
const BARRIER = { cost: 4, health: 4, repair: 4, decay: 64, clear: 2, near: 6 };
const KILN_SHELTER = 17;
const PICKPOCKET = { delay: 3, gap: 20 };
const AGILITY = { rift: 40, wall: 60 };
const FOOD = { heal: 4, delay: 3 };
/** Clay familiars by class: hitpoints, clay they carry and the most they hit. */
const FAMILIARS = [[10, 1, 2], [25, 6, 3], [50, 12, 5], [75, 18, 8], [100, 24, 12]].map(([hitpoints, carries, hit]) => ({ hitpoints, carries, hit }));
const ELEMENTAL = [554, 555, 556, 557], CATALYTIC = [558, 559, 560, 561, 562, 563, 564, 565, 566, 9075];

const SKILLS = {
  skill: ["WOODCUTTING", "MINING", "FISHING", "HUNTER", "COOKING", "HERBLORE", "CRAFTING", "SMITHING", "FLETCHING", "RUNECRAFTING", "CONSTRUCTION"],
  combat: ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "RANGED", "MAGIC", "PRAYER"],
};

module.exports = { camp, CAMP_SQUARES, CAMP, PENS, ENTRANCE, PEOPLE, TEMPLATE, SIZE, PLOT, RESERVED, SKILL_PLOTS, OBSTACLES, SHARE, CLAY_LEFT, LOOK_FULL, TEAMS, CLOCK, LEAST, GATHER, FRAGMENTS, PICK_UP, DIFFICULTY, TOOL, LEAST_DELAY, levelFor, TABLES, POTIONS, KILN, WIELD, SCORE, BARRIER, KILN_SHELTER, PICKPOCKET, AGILITY, FOOD, FAMILIARS, ELEMENTAL, CATALYTIC, SKILLS };
