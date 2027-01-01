"use strict";

// Mends the ruined lobby of Stealing Creation in the dungeon under Ferox Enclave. What stands there is made of the pieces of the mystics'
// camp as it was in the Gamers' Grotto, put where the ruined walls are. Rows are [object, x, y, plane, shape, turn].

const { CAMP, PENS, HUT, SHOP, PORTAL, ROCKS } = require("./Data.js");
const Dungeon = require("../Dungeon.js");

const WALL = 0, CORNER = 2, POST = 3, PLAIN = 10, TILTED = 11, TURNS = { west: 0, north: 1, east: 2, south: 3 };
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

function hut(area, inside) {
  const { door, minX, maxX, minY, maxY } = area, frame = new Map([[door.y + 2, ["l39742"]], [door.y + 1, ["l39744", POST]], [door.y, ["l39743", POST]], [door.y - 1, ["l39741"]]]);
  const walls = ring(area, "l39739", (_side, x, y) => x === door.x ? frame.get(y) ?? ["l39739"] : ["l39739"]);
  const beside = new Map([[door.y + 2, "l39749"], [door.y - 1, "l39750"]]);
  const lining = sides(area).flatMap(([side, tiles]) => tiles.slice(1, -1).map(([x, y], index) => {
    if (side === "west" && (y === door.y || y === door.y + 1)) return null;
    return [own(side === "west" && beside.get(y) || ["l39745", "l39746"][index & 1]), x, y, 0, WALL, TURNS[side]];
  }).filter(Boolean));
  const bones = corners(area).map(([side, x, y]) => [own("l39745"), x, y, 0, CORNER, TURNS[side]]);
  const roof = (x, y, shape, turn) => [own("l39751"), x, y, 1, shape, turn];
  const cover = [
    ...sides(area).flatMap(([side, tiles]) => [
      ...tiles.slice(1, -1).map(([x, y]) => roof(x, y, SLOPE, TURNS[side] + 2 & 3)),
      ...tiles.slice(1, -1).map(([x, y]) => roof(x + STEP[side][0], y + STEP[side][1], EAVES, TURNS[side] + 2 & 3)),
    ]),
    ...corners(area).map(([side, x, y]) => roof(x, y, ROOF_CORNER, TURNS[side] + 2 & 3)),
    ...range(minX + 1, maxX - 1).flatMap((x) => range(minY + 1, maxY - 1).map((y) => roof(x, y, FLAT, 0))),
  ];
  return [...walls, ...lining, ...bones, ...inside.map(([alias, x, y, turn]) => [own(alias), x, y, 0, PLAIN, turn]), ...cover];
}

const BEDS = [["l39530", 3188, 10004, 0], ["l39530", 3189, 10004, 0], ["l39530", 3190, 10004, 0], ["l39532", 3191, 10000, 1], ["l39532", 3190, 9999, 0], ["l39531", 3188, 9999, 1], ["l39531", 3187, 9999, 0]];
const STORES = [["l39532", 3172, 10005, 2], ["l39532", 3172, 10004, 1], ["l39531", 3171, 10005, 3], ["l39531", 3172, 10002, 1], ["l39532", 3171, 10002, 0]];

/** The portal on its platform, as far from the middle as in 2008. The platform is a raised floor: what stands under it is one plane lower than it. */
function portal() {
  const { middle: { x, y } } = PORTAL, under = -1, post = "l39762", torch = "l39763";
  return [
    ["l39515", -1, 0, 0, PLAIN, 0], ["l39516", 0, -2, 0, PLAIN, 0], ["l39518", 0, 0, under, PLAIN, 0], ["l39518", 1, 0, under, PLAIN, 0], ["l39518", 1, -1, under, PLAIN, 0],
    ["l39520", 0, 1, under, PLAIN, 0], ["l39520", 1, 1, under, PLAIN, 0], ["l39521", -1, 0, under, PLAIN, 0], ["l39523", -1, -1, under, PLAIN, 0], ["l39523", 0, -1, under, PLAIN, 0], ["l39524", -1, 1, under, PLAIN, 0],
    [post, -2, -1, 0, TILTED, 0], [post, -2, 0, 0, PLAIN, 1], [post, -2, 1, 0, PLAIN, 1], [post, -2, 2, 0, TILTED, 1], [post, -1, 2, 0, PLAIN, 2], [post, 0, 2, 0, PLAIN, 2], [post, 1, 2, 0, PLAIN, 2],
    [post, 2, 2, 0, TILTED, 2], [post, 2, 1, 0, PLAIN, 3], [post, 2, 0, 0, PLAIN, 3], [post, 2, -1, 0, TILTED, 3], [post, -1, -2, 0, PLAIN, 0], [post, 1, -2, 0, PLAIN, 0],
    [torch, -1, -3, 0, PLAIN, 0], [torch, 3, -3, 0, PLAIN, 0],
  ].map(([alias, east, north, ...rest]) => [own(alias), x + east, y + north, ...rest]);
}

/** Blue's pen leans against the cave's wall in one corner: no post fits there. */
const TAKEN = (x, y) => x === 3144 && y === 10010;
const objects = () => [...PENS.flatMap(pen), ...hut(HUT, BEDS), ...hut(SHOP, STORES), ...portal()].filter(([, x, y]) => !TAKEN(x, y));
/** The tent goes with its roof and the crates behind it. */
const tent = { ...around(SHOP), maxY: 10008, roof: true };
/** The roofs of 2008 lie low: the plane above the huts is hardly higher than the ground. */
const low = () => [HUT, SHOP].map(around).flatMap(({ minX, maxX, minY, maxY }) => range(minX, maxX + 1).flatMap((x) => range(minY, maxY + 1).map((y) => [x, y, 1, { height: 1 }])));
const roofs = () => range(HUT.minX, HUT.maxX).flatMap((x) => range(HUT.minY, HUT.maxY).map((y) => [x, y]));

/** The ground of the camp: dirt, darker along the rock, with trodden paths of grey stone between the portal, the pens and the huts. */
const DIRT = [63, 63, 98], LIGHT = 64, DARK = 35, STONE = 654, NARROW = 1.7;
const PATHS = [
  [[3166, 10021], [3164, 10015], [3165, 10011], [3165, 9996]], [[3165, 10007], [3162, 10007]], [[3165, 10011], [3172, 10010]], [[3162, 10004], [3168, 10004]],
  [[3164, 9998], [3161, 10000], [3161, 10002], [3154, 10002]], [[3154, 10002], [3150, 10005], [3151, 10009], [3151, 10013]],
  [[3154, 10002], [3154, 9996], [3160, 9990], [3172, 9990], [3182, 9995], [3184, 10002]],
];
function toPath(x, y) {
  const far = ([[ax, ay], [bx, by]]) => {
    const [dx, dy] = [bx - ax, by - ay], along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - ax - along * dx, y - ay - along * dy);
  };
  return Math.min(...PATHS.flatMap((path) => path.slice(1).map((to, index) => far([path[index], to]))));
}
const on = (area, x, y) => x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY;
const HALF = 1;
function paint(x, y, { rock, overlay }) {
  if (!on(CAMP, x, y)) return null;
  if (rock) return { underlay: DARK };
  const trodden = (east, north) => toPath(x + east, y + north) < NARROW;
  const patch = Dungeon.chance(x >> 1, y >> 1), pen = PENS.some((one) => on(one, x, y));
  const underlay = pen && patch > 0.6 ? LIGHT : DIRT[Math.floor(patch * 3)];
  if (pen) return { overlay: 0, shape: 0, turn: 0, underlay };
  if (overlay) return { underlay };
  if (trodden(0, 0)) return { overlay: STONE, shape: 0, turn: 0, underlay };
  // In the corners of a path half the tile is stone.
  const half = [[1, 0], [0, -1], [-1, 0], [0, 1]].findIndex(([east, north], index, all) => trodden(east, north) && trodden(...all[index + 1 & 3]));
  return half < 0 ? { underlay } : { overlay: STONE, shape: HALF, turn: half + 3 & 3, underlay };
}

/** Only a little rubble is left on the ground, away from the paths. */
const sweep = (x, y) => on(CAMP, x, y) && (toPath(x, y) < 3 || Dungeon.chance(x, y, 3) < 0.6);

const lay = (api, Maps) => Dungeon.mend(api, Maps, { sweep, rocks: ROCKS, open: [CAMP], cleared: [...[...PENS, HUT, PORTAL].map(around), tent], added: objects(), roofs: roofs(), ground: low(), paint });

module.exports = { lay, objects };
