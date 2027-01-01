"use strict";

// Mends the ruined lobby of Stealing Creation in the dungeon under Ferox Enclave. What stands there is made of the pieces of the mystics'
// camp as it was in the Gamers' Grotto, put where the ruined walls are. Rows are [object, x, y, plane, shape, turn].

const { PENS, HUT, ROCKS } = require("./Data.js");
const Dungeon = require("../Dungeon.js");

const WALL = 0, CORNER = 2, POST = 3, PLAIN = 10, TURNS = { west: 0, north: 1, east: 2, south: 3 };
const SLOPE = 12, ROOF_CORNER = 16, FLAT = 17, EAVES = 18;
const own = (alias) => `stealing-creation:${alias}`;
const around = ({ minX, maxX, minY, maxY }) => ({ minX: minX - 1, maxX: maxX + 1, minY: minY - 1, maxY: maxY + 1 });
const range = (from, to) => Array.from({ length: to - from + 1 }, (_one, index) => from + index);

/** The four sides of an area, clockwise, each as [name, its tiles]. */
const sides = ({ minX, maxX, minY, maxY }) => [
  ["west", range(minY, maxY).map((y) => [minX, y])], ["north", range(minX, maxX).map((x) => [x, maxY])],
  ["east", range(minY, maxY).reverse().map((y) => [maxX, y])], ["south", range(minX, maxX).reverse().map((x) => [x, minY])],
];
const corners = ({ minX, maxX, minY, maxY }) => [["west", minX, maxY], ["north", maxX, maxY], ["east", maxX, minY], ["south", minX, minY]];
const STEP = { west: [-1, 0], north: [0, 1], east: [1, 0], south: [0, -1] };

/** A wall stands on the tiles around an area, against the area. `piece` names it by side, x, y, place on the side and length of the side. */
function ring(area, post, piece) {
  const walls = sides(area).flatMap(([side, tiles]) => tiles.map(([x, y], index) => {
    const at = [x + STEP[side][0], y + STEP[side][1]], found = piece(side, ...at, index, tiles.length);
    return found && [own(found[0]), ...at, 0, found[1] ?? WALL, TURNS[side] + 2 & 3];
  }).filter(Boolean));
  return [...walls, ...corners(around(area)).map(([side, x, y]) => [own(post), x, y, 0, POST, TURNS[side] + 2 & 3])];
}

function pen(area, team) {
  const { stile } = area, gate = stile.x + 1, look = ["l39734", "l39733"][team], statues = [["l39735", "l39738"], ["l39736", "l39737"]][team];
  const fence = ring(area, "l39728", (side, x, y, index, length) => x === gate && y === stile.y ? null : [index === 0 ? "l39731" : index === length - 1 ? "l39732" : "l39728"]);
  return [...fence, [own(area.stiles[0]), stile.x, stile.y, 0, PLAIN, 3],
    [own(look), gate, stile.y + 1, 0, PLAIN, 3], [own("l39761"), gate, stile.y - 1, 0, PLAIN, 3],
    [own(statues[0]), gate + 1, area.maxY, 0, PLAIN, 3], [own(statues[1]), gate + 1, area.minY, 0, PLAIN, 1]];
}

function hut() {
  const { door, minX, maxX, minY, maxY } = HUT, frame = new Map([[door.y + 2, ["l39742"]], [door.y + 1, ["l39744", POST]], [door.y, ["l39743", POST]], [door.y - 1, ["l39741"]]]);
  const walls = ring(HUT, "l39739", (_side, x, y) => x === door.x ? frame.get(y) ?? ["l39739"] : ["l39739"]);
  const beside = new Map([[door.y + 2, "l39749"], [door.y - 1, "l39750"]]);
  const lining = sides(HUT).flatMap(([side, tiles]) => tiles.slice(1, -1).map(([x, y], index) => {
    if (side === "west" && (y === door.y || y === door.y + 1)) return null;
    return [own(side === "west" && beside.get(y) || ["l39745", "l39746"][index & 1]), x, y, 0, WALL, TURNS[side]];
  }).filter(Boolean));
  const bones = corners(HUT).map(([side, x, y]) => [own("l39745"), x, y, 0, CORNER, TURNS[side]]);
  const inside = [[3188, 10004], [3189, 10004], [3190, 10004]].map(([x, y]) => [own("l39530"), x, y, 0, PLAIN, 0]);
  const stores = [["l39532", 3191, 10000, 1], ["l39532", 3190, 9999, 0], ["l39531", 3188, 9999, 1], ["l39531", 3187, 9999, 0]].map(([alias, x, y, turn]) => [own(alias), x, y, 0, PLAIN, turn]);
  const roof = (x, y, shape, turn) => [own("l39751"), x, y, 1, shape, turn];
  const cover = [
    ...sides(HUT).flatMap(([side, tiles]) => [
      ...tiles.slice(1, -1).map(([x, y]) => roof(x, y, SLOPE, TURNS[side] + 2 & 3)),
      ...tiles.slice(1, -1).map(([x, y]) => roof(x + STEP[side][0], y + STEP[side][1], EAVES, TURNS[side] + 2 & 3)),
    ]),
    ...corners(HUT).map(([side, x, y]) => roof(x, y, ROOF_CORNER, TURNS[side] + 2 & 3)),
    ...range(minX + 1, maxX - 1).flatMap((x) => range(minY + 1, maxY - 1).map((y) => roof(x, y, FLAT, 0))),
  ];
  return [...walls, ...lining, ...bones, ...inside, ...stores, ...cover];
}

/** Blue's pen leans against the cave's wall in one corner: no post fits there. */
const TAKEN = (x, y) => x === 3144 && y === 10010;
const objects = () => [...PENS.flatMap(pen), ...hut()].filter(([, x, y]) => !TAKEN(x, y));
const roofs = () => range(HUT.minX, HUT.maxX).flatMap((x) => range(HUT.minY, HUT.maxY).map((y) => [x, y]));

const lay = (api, Maps) => Dungeon.mend(api, Maps, { rocks: ROCKS, cleared: [...PENS, HUT].map(around), added: objects(), roofs: roofs() });

module.exports = { lay, objects };
