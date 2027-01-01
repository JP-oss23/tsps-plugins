"use strict";

// Every number of the game. docs/MECHANICS.md says where each one comes from.

/** The places of 2008 lie 448 tiles west and 320 south of where they were, on free squares of Old School's map. */
const SHIFT = { x: -448, y: -320 };
const old = (x, y, z = 0) => ({ x: x + SHIFT.x, y: y + SHIFT.y, z });
const SQUARES = ["25_87", "25_88", "26_88", "25_89", "26_89"];

/** The arena: 96 by 88 tiles from this corner, with the Fist in the middle. */
const ARENA = { ...old(1616, 5648), width: 96, height: 88, centre: 48 };
const arena = (x, y) => ({ x: ARENA.x + x, y: ARENA.y + y, z: 0 });
const HOUSES = [arena(35, 55), arena(51, 56), arena(40, 35), arena(60, 40)];
const DISPENSERS = [arena(10, 49), arena(18, 25), arena(22, 73), arena(45, 12), arena(45, 83), arena(71, 67), arena(78, 28), arena(84, 47)];

/** The waiting room of 2008, and the cave under Ferox Enclave that is the lobby. */
const WAITING = { minX: old(1605, 0).x, maxX: old(1656, 0).x, minY: old(0, 5583).y, maxY: old(0, 5621).y, plane: 0, arrive: old(1652, 5600) };
const LOBBY = {
  minX: 3146, maxX: 3199, minY: 9988, maxY: 10021, plane: 0, arrive: { x: 3170, y: 10011, z: 0 },
  /** The way in: a passageway on each side of the rock between the dungeon's corridor and the cave. They stand back to back, as their backs are open. */
  way: { x: 3162, y: 10022, z: 0, face: 2 }, out: { x: 3163, y: 10023, z: 0 },
  back: { x: 3162, y: 10021, z: 0, face: 0 }, inside: { x: 3162, y: 10020, z: 0 },
  /** The passageway to the waiting room, the scoreboard and a bank chest. */
  passage: { x: 3177, y: 10014, z: 0, face: 0 }, return: { x: 3177, y: 10013, z: 0 }, score: { x: 3163, y: 10016, z: 0, face: 0 }, bank: { x: 3172, y: 10013, z: 0, face: 0 },
};
const BANK_CHEST = 4483;
const PEOPLE = [["fiara", 3168, 10012, 1], ["reggie", 3172, 10004, 0], ["getorix", 3163, 10010, 2], ["pontimer", 3159, 10007, 2], ["alran", 3172, 9999, 2]];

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
const ORB_TICKS = 3, RESPAWN = 20;
/** Players waiting, and ticks until they are paired. */
const QUEUE = { least: 16, soon: 25, some: 8, later: 100, most: 250 };
const LEFT = { unseen: 500, middle: 150 };
const TOKENS = { won: 1, charge: 500, levels: 250, most: 25, effort: 1000, lost: 1, marks: 3 };
const RATING = { change: 10, margin: 500, most: 20, forfeit: 20 };

/** Runes that the generic runes of the game stand for. */
const ELEMENTAL = [554, 555, 556, 557];
const CATALYTIC = [558, 559, 560, 561, 562, 563, 564, 565, 566, 9075];

module.exports = { SHIFT, old, SQUARES, ARENA, HOUSES, DISPENSERS, WAITING, LOBBY, PEOPLE, ROUND, CHARGE, HOUSE, SUPPLIES, STONES, BANDAGE, ORB_TICKS, RESPAWN, QUEUE, LEFT, TOKENS, RATING, ELEMENTAL, CATALYTIC, BANK_CHEST };
