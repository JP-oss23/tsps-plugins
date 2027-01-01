"use strict";

// Puts the places of 2008 on map squares that Old School's map doesn't use, in the two files of a square (floor and objects).
//
// floor row:  [x, y, plane, height, overlay, shape, turn, flags, underlay]
// object row: [object, x, y, plane, shape, turn]; an object of this plugin has its name

/** One set for each game: `game` is its Game.js, which knows the names of its things. */
module.exports = ({ id, as }) => {
  const SIDE = 64, PLANES = 4, BLOCKED = 1, GROUND = 49;
  const regionOf = (x, y) => (x >> 6) << 8 | y >> 6;

  function writeFloor(tiles) {
    const bytes = [], wide = (value) => bytes.push(value >> 8, value & 255);
    for (const { height, overlay, shape, turn, flags, underlay } of tiles) {
      if (overlay) { wide(2 + shape * 4 + turn); wide(overlay); }
      if (flags) wide(GROUND + flags);
      if (underlay) wide(81 + underlay);
      if (height === null) wide(0);
      else { wide(1); bytes.push(height); }
    }
    return Uint8Array.from(bytes);
  }

  function writeObjects(rows) {
    const bytes = [];
    const smart = (value) => value < 128 ? bytes.push(value) : bytes.push(value + 32768 >> 8, value & 255);
    const long = (value) => {
      for (; value >= 32767; value -= 32767) smart(32767);
      smart(value);
    };
    let object = -1, tile = 0;
    for (const [number, place, kind] of [...rows].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      if (number !== object) {
        if (object >= 0) smart(0);
        long(number - object);
        object = number;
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

  /** The two files of a new square. What the rows don't name is empty and can't be walked on. */
  function square({ floor, objects }) {
    const tiles = Array.from({ length: PLANES * SIDE * SIDE }, (_tile, index) => ({ height: index < SIDE * SIDE ? 1 : 0, overlay: 0, shape: 0, turn: 0, flags: index < SIDE * SIDE ? BLOCKED : 0, underlay: 0 }));
    for (const [x, y, plane, height, overlay, shape, turn, flags, underlay] of floor) tiles[plane * SIDE * SIDE + x * SIDE + y] = { height: height ?? (plane ? null : 1), overlay, shape, turn, flags, underlay };
    const rows = objects.map(([object, x, y, plane, shape, turn]) => [typeof object === "number" ? object : as("object", object.split(":")[1]), plane << 12 | x << 6 | y, shape << 2 | turn]);
    return [writeFloor(tiles), writeObjects(rows)];
  }

  /** Lays a square whose south-west corner is the tile (x, y). */
  function lay(api, x, y, data) {
    const [terrain, objects] = square(data);
    const region = regionOf(x, y);
    if (!api.replaceMapRegionData(region, terrain, objects)) return false;
    // The game's own cache has no map here, and the server indexes the squares it knows after the plugins load:
    // without this the client shows the place, but the server has no walls or objects in it.
    const { RegionManager } = api.core;
    const index = () => {
      RegionManager.registerReplacementRegion(region);
      RegionManager.reloadRegion(region);
    };
    index();
    api.onServerStartup(index);
    return true;
  }

  /**
   * Lets instances copy their chunks from a square laid here. The server reads a template once, from the game's own cache only,
   * and keeps what it read: it is handed this square for that one reading.
   */
  function offer(api, x, y, data) {
    const { CacheMaps, getTemplateRegion } = api.core, region = regionOf(x, y), own = Object.getOwnPropertyDescriptor(CacheMaps, "getRegion");
    const [terrainData, objectData] = square(data);
    CacheMaps.getRegion = (wanted) => wanted === region ? { terrainData, objectData } : own.value.call(CacheMaps, wanted);
    try { if (!getTemplateRegion(region)) throw new Error(`Stealing Creation could not read its island (map square ${region})`); }
    finally { Object.defineProperty(CacheMaps, "getRegion", own); }
  }

  /** A client only knows a laid square once it has been near it; an island copied from one is black without this. */
  const send = (api, player, x, y) => api.core.MapRegionReplacementManager.sendReplacementToPlayer(player, regionOf(x, y));

  return { lay, offer, send, square, regionOf, id, SIDE };
};
