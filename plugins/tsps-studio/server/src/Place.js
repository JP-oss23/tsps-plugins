"use strict";

/**
 * Where a world lies. The Studio writes every world on map columns 176-223, where the server can hold it but no client
 * draws it: clients stop at column 99 and row 199. Within that, these places are empty in the game's own map and hold a
 * whole world, with the caves under it and the lairs under those. They never change, because squares saved in the map
 * editor and players who logged out there are kept by them.
 */
const SQUARE = 64;
const COLUMNS = 100;
const ROWS = 200;
/** Squares as the Studio numbers them, first and last, and how far each part moves. */
const PARTS = {
  world: { x0: 176, y0: 34, x1: 223, y1: 67, east: -124, north: 132 },
  deep: { x0: 188, y0: 70, x1: 203, y1: 83, east: -108, north: 66 },
  lairs: { x0: 190, y0: 172, x1: 201, y1: 181, east: -108, north: -20 },
};
const { east: EAST, north: NORTH } = PARTS.world;

const partOf = (x, y) => Object.values(PARTS).find((part) => x >= part.x0 && x <= part.x1 && y >= part.y0 && y <= part.y1) ?? null;
const moved = (region) => {
  const part = partOf(region >> 8, region & 0xff);
  if (!part) return -1;
  const x = (region >> 8) + part.east;
  const y = (region & 0xff) + part.north;
  return x >= 0 && x < COLUMNS && y >= 0 && y < ROWS ? (x << 8) | y : -1;
};
/** How far a tile moves, in tiles: which part it is in says so. */
function tiles(x, y) {
  const part = partOf(x >> 6, y >> 6);
  if (!part) throw new Error(`it speaks of tile ${x}, ${y}, which is not where the Studio puts worlds, so make the file again with a newer Studio`);
  return [part.east * SQUARE, part.north * SQUARE];
}
/** A tile written as [x, y, ...], as { x, y, ... }, or as squares { x0, y0, x1, y1 }, in its place here. */
const at = ([x, y, ...rest]) => { const [a, b] = tiles(x, y); return [x + a, y + b, ...rest]; };
const spot = (tile) => { const [a, b] = tiles(tile.x, tile.y); return { ...tile, x: tile.x + a, y: tile.y + b }; };
function box({ x0, y0, x1, y1 }) {
  const [a, b] = tiles(x0 * SQUARE, y0 * SQUARE).map((far) => far / SQUARE);
  return { x0: x0 + a, y0: y0 + b, x1: x1 + a, y1: y1 + b };
}
/** Where a boat lies, in 128ths of a tile. */
const berth = (place) => { const [a, b] = tiles(place.fineX >> 7, place.fineY >> 7); return { ...place, fineX: place.fineX + a * 128, fineY: place.fineY + b * 128 }; };

function port(one) {
  return {
    ...one, buoy: one.buoy && spot(one.buoy), gangplank: spot(one.gangplank), landing: spot(one.landing), mooring: berth(one.mooring),
    moorings: Object.fromEntries(Object.entries(one.moorings ?? {}).map(([kind, place]) => [kind, berth(place)])),
  };
}

function below(rules) {
  const tile4 = ([x0, y0, x1, y1]) => [...at([x0, y0]), ...at([x1, y1])];
  return {
    ...rules, squares: box(rules.squares), middle: at(rules.middle), hold: spot(rules.hold),
    lairs: rules.lairs.map((lair) => ({ ...lair, box: tile4(lair.box), ...Object.fromEntries(["mouth", "before", "up", "inside", "crack", "out", "heart"].map((key) => [key, at(lair[key])])) })),
    gates: rules.gates.map((gate) => ({ ...gate, above: at(gate.above), below: at(gate.below) })),
    halls: rules.halls.map(([name, x, y]) => [name, ...at([x, y])]),
    stones: rules.stones.map(at), rifts: rules.rifts.map(spot), spawns: rules.spawns.map(([id, x, y]) => [id, ...at([x, y])]),
  };
}
const zone = (one) => { const [minX, minY] = at([one.minX, one.minY]); const [maxX, maxY] = at([one.maxX, one.maxY]); return { ...one, minX, minY, maxX, maxY }; };

/** A page of the map: the names on it and the squares it shows. */
const page = (one) => ({ name: one.name, background: one.background, labels: (one.labels ?? []).map(spot), pictures: one.pictures && { ...one.pictures, box: box(one.pictures.box) } });

/** The pack with its world in that place. `taken` says whether the game has a square of its own somewhere: the game keeps it. */
function settle(pack, taken) {
  if (!pack.world) return { pack, lost: 0 };
  const from = new Map();
  const lay = (regions) => regions.flatMap((region) => {
    const to = moved(region);
    if (to < 0) throw new Error(`its square ${region} is not where the Studio puts worlds, so make the file again with a newer Studio`);
    if (taken(to)) return [];
    from.set(to, region);
    return [to];
  });
  const squares = lay(pack.world.squares);
  const under = pack.below ? lay(pack.world.below) : [];
  return {
    lost: pack.world.squares.length - squares.length,
    pack: {
      ...pack,
      world: { ...pack.world, squares, below: under, buried: pack.world.below.map(moved), start: spot(pack.world.start), zones: pack.below ? (pack.world.zones ?? []).map(zone) : [] },
      // Caves that are not whole stay shut: a way in must have a way out.
      below: pack.below && under.length === pack.world.below.length ? below(pack.below) : null,
      map: pack.map && [pack.map, ...(pack.below ? (pack.map.below ?? []).map((one) => one.map) : [])].map(page).filter((one) => one.pictures),
      life: pack.life && { ...pack.life, spawns: pack.life.spawns.filter(([, x, y]) => partOf(x >> 6, y >> 6)).map(([id, ...rest]) => [id, ...at(rest)]), ports: (pack.life.ports ?? []).map(port) },
      square: (region) => pack.square(from.get(region) ?? region),
    },
  };
}

module.exports = { settle, EAST, NORTH, PARTS };
