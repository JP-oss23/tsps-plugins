"use strict";

// Every number of the game. docs/MECHANICS.md says where each one comes from.

/** The arena of 2008 lies 448 tiles west and 320 south of where it was, on free squares of Old School's map. */
const SHIFT = { x: -448, y: -320 };
const old = (x, y, z = 0) => ({ x: x + SHIFT.x, y: y + SHIFT.y, z });
const SQUARES = ["25_88", "26_88", "25_89", "26_89"];

/** The arena: 96 by 88 tiles from this corner, with the Fist in the middle. */
const ARENA = { ...old(1616, 5648), width: 96, height: 88, centre: 48 };
const arena = (x, y) => ({ x: ARENA.x + x, y: ARENA.y + y, z: 0 });
const HOUSES = [arena(35, 55), arena(51, 56), arena(40, 35), arena(60, 40)];
const DISPENSERS = [arena(10, 49), arena(18, 25), arena(22, 73), arena(45, 12), arena(45, 83), arena(71, 67), arena(78, 28), arena(84, 47)];

/**
 * The lobby is Old School's own closed site of Fist of Guthix, in the dungeon under Ferox Enclave. Its eastern end is the waiting room,
 * behind an energy barrier as the houses of the arena have, between rocks.
 */
const LOBBY = {
  minX: 3170, maxX: 3188, minY: 10021, maxY: 10031, plane: 0, arrive: { x: 3175, y: 10026, z: 0 },
  barriers: [{ x: 3190, y: 10025, z: 0, face: 0 }, { x: 3190, y: 10026, z: 0, face: 0 }], return: { x: 3188, y: 10026, z: 0 },
  score: { x: 3176, y: 10022, z: 0, face: 2 }, bank: { x: 3186, y: 10030, z: 0, face: 0 },
};
const WAITING = { minX: 3190, maxX: 3198, minY: 10022, maxY: 10032, plane: 0, arrive: { x: 3192, y: 10026, z: 0 } };
/** The rocks that kept everyone out, and those that part the waiting room from the rest: [object, x, y]. */
const ROCKS = [[14454, 3168, 10026], [14452, 3169, 10026], [31570, 3171, 10027]];
const PARTING = [[14450, 3189, 10023, 0], [14451, 3189, 10027, 1]];
const BANK_CHEST = 4483;
const PEOPLE = [["fiara", 3186, 10027, 1], ["reggie", 3182, 10028, 0], ["getorix", 3176, 10025, 2], ["pontimer", 3179, 10026, 2], ["alran", 3184, 10024, 2]];

const ROUND = { ticks: 1000, break: 5, countdown: 5 };
const CHARGE = {
  most: 5000, every: 5,
  /** Tiles from the middle of the Fist, charge each time. */
  rates: [[4, 28], [8, 21], [18, 15], [26, 10], [34, 6], [Infinity, 3]],
  stage: 1000,
  /** Every sixth time it takes levels (down to half) and hitpoints. */
  hurt: 6, drain: [[28, 3, 2], [21, 2, 2], [0, 1, 1]], floor: 0.5,
  run: 3,
};
const HOUSE = { wait: 34, every: 8, damage: 3, entry: 0.1, cost: 20, chance: 0.9 };
const SUPPLIES = [["bandages", 5], ["catalytic-rune", 300], ["elemental-rune", 1000], ["tele-orb", 1]];
const STONES = ["stone-1", "stone-2", "stone-3", "stone-4", "stone-5"];
const BANDAGE = { level: 99, heal: 15, delay: 3 };
const ORB_TICKS = 3, PORTAL_TICKS = 4, RESPAWN = 20;
/** Players waiting, and ticks until they are paired. */
const QUEUE = { least: 16, soon: 25, some: 8, later: 100, most: 250 };
const LEFT = { unseen: 500, middle: 150 };
const TOKENS = { won: 1, charge: 500, levels: 250, most: 25, lost: 1, marks: 1 };
const RATING = { change: 10, margin: 500, most: 20, forfeit: 20 };

/** Runes that the generic runes of the game stand for. */
const ELEMENTAL = [554, 555, 556, 557];
const CATALYTIC = [558, 559, 560, 561, 562, 563, 564, 565, 566, 9075];

module.exports = { SHIFT, old, SQUARES, ARENA, HOUSES, DISPENSERS, WAITING, LOBBY, ROCKS, PARTING, PEOPLE, ROUND, CHARGE, HOUSE, SUPPLIES, STONES, BANDAGE, ORB_TICKS, PORTAL_TICKS, RESPAWN, QUEUE, LEFT, TOKENS, RATING, ELEMENTAL, CATALYTIC, BANK_CHEST };
