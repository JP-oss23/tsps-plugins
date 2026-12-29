"use strict";

// The places of 2009 that Old School's map doesn't have: Pikkupstix's house with its upper floor and cellar, the pet shop beside it,
// and the open door of Bogrog's hut. map.json has only what is different. It is laid over the map of the cache the server has, so
// the rest of those squares stays as the server has it.
//
// floor:  [x, y, plane, height, overlay, shape, turn, flags, underlay]; null keeps what is there.
// remove: [object, x, y, plane, shape, turn]
// add:    [object, x, y, plane, shape, turn]; an object of this plugin has its name
// new:    the cache has no such square; everything that isn't named is empty and can't be walked on.

const { id } = require("../Game.js");
const CHANGES = require("./map.json");

const SIDE = 64, PLANES = 4, BLOCKED = 1, GROUND = 48 + 1;
/** Old School writes the numbers of a floor in two bytes since this revision. */
const WIDE_FROM = 209;

const tileOf = (x, y, plane) => plane << 12 | (x & 63) << 6 | y & 63;

function readFloor(bytes) {
  let at = 0;
  const wide = () => { at += 2; return bytes[at - 2] << 8 | bytes[at - 1]; };
  return Array.from({ length: PLANES * SIDE * SIDE }, () => {
    const tile = { height: null, overlay: 0, shape: 0, turn: 0, flags: 0, underlay: 0 };
    for (;;) {
      const code = wide();
      if (code === 0) return tile;
      if (code === 1) {
        tile.height = bytes[at++];
        return tile;
      }
      if (code <= GROUND) Object.assign(tile, { overlay: wide(), shape: code - 2 >> 2, turn: code - 2 & 3 });
      else if (code <= 81) tile.flags = code - GROUND;
      else tile.underlay = code - 81;
    }
  });
}

function writeFloor(tiles) {
  const bytes = [], wide = (value) => bytes.push(value >> 8, value & 255);
  for (const { height, overlay, shape, turn, flags, underlay } of tiles) {
    if (overlay) {
      wide(2 + shape * 4 + turn);
      wide(overlay);
    }
    if (flags) wide(GROUND + flags);
    if (underlay) wide(81 + underlay);
    if (height === null) wide(0);
    else {
      wide(1);
      bytes.push(height);
    }
  }
  return Uint8Array.from(bytes);
}

/** Every object of a square as [object, tile, shape and turn]. */
function readObjects(bytes) {
  const rows = [];
  let at = 0;
  const smart = () => bytes[at] < 128 ? bytes[at++] : (at += 2, (bytes[at - 2] << 8 | bytes[at - 1]) - 32768);
  const long = () => {
    let sum = 0, part;
    while ((part = smart()) === 32767) sum += part;
    return sum + part;
  };
  for (let object = -1, step; (step = long());) {
    object += step;
    for (let tile = 0, next; (next = smart());) {
      tile += next - 1;
      rows.push([object, tile, bytes[at++]]);
    }
  }
  return rows;
}

function writeObjects(rows) {
  const bytes = [];
  const smart = (value) => value < 128 ? bytes.push(value) : bytes.push(value + 32768 >> 8, value & 255);
  const long = (value) => {
    for (; value >= 32767; value -= 32767) smart(32767);
    smart(value);
  };
  let object = -1, tile = 0;
  for (const [id, place, kind] of [...rows].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    if (id !== object) {
      if (object >= 0) smart(0);
      long(id - object);
      object = id;
      tile = 0;
    }
    smart(place - tile + 1);
    tile = place;
    bytes.push(kind);
  }
  if (rows.length) smart(0);
  smart(0);
  return Uint8Array.from(bytes);
}

/** The floor and objects of a square with the changes in it. `missing` counts objects to remove that weren't there. */
function change({ floor, remove, add, new: isNew }, square) {
  const tiles = isNew ? Array.from({ length: PLANES * SIDE * SIDE }, () => ({ height: 0, overlay: 0, shape: 0, turn: 0, flags: BLOCKED, underlay: 0 })) : readFloor(square.terrainData);
  for (const [x, y, plane, ...values] of floor) {
    const tile = tiles[tileOf(x, y, plane)];
    ["height", "overlay", "shape", "turn", "flags", "underlay"].forEach((field, index) => { if (values[index] !== null) tile[field] = values[index]; });
  }
  const row = ([object, x, y, plane, shape, turn]) => [typeof object === "number" ? object : id(object), tileOf(x, y, plane), shape << 2 | turn];
  const gone = new Set(remove.map((one) => row(one).join()));
  const objects = (isNew ? [] : readObjects(square.objectData)).filter((one) => !gone.delete(one.join()));
  return { terrain: writeFloor(tiles), objects: writeObjects([...objects, ...add.map(row)]), missing: gone.size };
}

function start(api) {
  const { CacheMaps, CachePipeline } = api.core;
  if (!(CachePipeline.getActive().revision >= WIDE_FROM)) throw new Error("the map of Summoning needs a cache of revision 209 or later");
  for (const [key, changes] of Object.entries(CHANGES)) {
    const region = Number(key), square = CacheMaps.getRegion(region);
    if (!changes.new && !square?.objectData) {
      console.warn(`[summoning] the cache has no map square ${region}; its places are left out`);
      continue;
    }
    const { terrain, objects, missing } = change(changes, square);
    if (missing) console.warn(`[summoning] map square ${region} was changed since this plugin was made: ${missing} objects to remove are not there`);
    api.replaceMapRegionData(region, terrain, objects);
  }
}

module.exports = { start, CHANGES, change, readFloor, writeFloor, readObjects, writeObjects };
