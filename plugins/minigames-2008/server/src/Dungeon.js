"use strict";

// The dungeon under Ferox Enclave (one map square), where Old School keeps the closed lobby of Fist of Guthix and the ruined one of
// Stealing Creation. Each game opens and mends its own part; the rest of the square stays what Old School's cache says.

const CORNER = { x: 3136, y: 9984 };

/** `rocks` are [object, x, y] that lay in the way, `cleared` are areas whose loose things and ruined walls go, `added` is [object, x, y, plane, shape, turn]. */
function mend(api, Maps, { rocks = [], cleared = [], added, roofs = [] }) {
  const inWay = new Set(rocks.map((row) => row.join())), within = (x, y) => cleared.some((area) => x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY);
  return Maps.change(api, CORNER.x, CORNER.y, {
    gone: ([object, east, north, plane]) => plane === 0 && (inWay.has([object, CORNER.x + east, CORNER.y + north].join()) || !CLIFFS.has(object) && within(CORNER.x + east, CORNER.y + north)),
    added: added.map(([object, x, y, ...rest]) => [object, x - CORNER.x, y - CORNER.y, ...rest]),
    roofs: roofs.map(([x, y]) => [x - CORNER.x, y - CORNER.y]),
  });
}
/** The cave's own walls. */
const CLIFFS = new Set([31559, 31560]);

module.exports = { mend, CORNER };
