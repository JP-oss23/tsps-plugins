// From shared/steps.ts of TSPS Studio (npm run world -- loader): the part of it that runs in the game. Change it there.
export const OUT = 0x1200000, SOLID = 0x20100, SHUT = 0x240100;
export function canStep(f: Floor, x: number, y: number, dx: number, dy: number, size = 1): boolean {
  const hit = (i: number, j: number, mask: number) => (f.flag(i, j) & mask) !== 0;
  if (size > 1 && dx && dy) {
    const cx = dx < 0 ? x - 1 : x + size, cy = dy > 0 ? y + size : y - 1;
    if (hit(cx, cy, dx < 0 ? (dy > 0 ? 0x12c0138 : 0x12c010e) : dy > 0 ? 0x12c01e0 : 0x12c0183)) return false;
    for (let i = 1; i < size; i++) if (hit(cx, dy > 0 ? y + i : y + i - 1, dx < 0 ? 0x12c013e : 0x12c01e3) || hit(dx < 0 ? x + i - 1 : x + i, cy, dy > 0 ? 0x12c01f8 : 0x12c018f)) return false;
    return true;
  }
  const side = dx < 0 ? 0x12c0108 : 0x12c0180, end = dy < 0 ? 0x12c0102 : 0x12c0120;
  for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
    const p = x + i, q = y + j;
    if (dx && hit(p + dx, q, side) || dy && hit(p, q + dy, end)) return false;
    if (dx && dy && hit(p + dx, q + dy, dx < 0 ? (dy < 0 ? 0x12c010e : 0x12c0138) : dy < 0 ? 0x12c0183 : 0x12c01e0)) return false;
  }
  return true;
}
/** The next step towards a tile: slanted when both ways are left, else along one. Null when it is stuck. `busy`: somebody is there. */
export function stepTo(f: Floor, at: Spot, to: Tile, busy?: (x: number, y: number) => boolean): Tile | null {
  const dx = Math.sign(to[0] - at.x), dy = Math.sign(to[1] - at.y), n = at.size;
  const ok = (i: number, j: number) => {
    if ((!i && !j) || !canStep(f, at.x, at.y, i, j, n)) return false;
    // Only tiles it does not stand on yet count.
    if (busy) for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const p = at.x + i + a, q = at.y + j + b; if ((p < at.x || q < at.y || p >= at.x + n || q >= at.y + n) && busy(p, q)) return false; }
    return true;
  };
  for (const [i, j] of dx && dy ? [[dx, dy], [dx, 0], [0, dy]] : [[dx, dy]]) if (ok(i, j)) return [at.x + i, at.y + j];
  return null;
}

export const gap = (a: Spot, b: Spot) => Math.max(b.x - (a.x + a.size - 1), a.x - (b.x + b.size - 1), b.y - (a.y + a.size - 1), a.y - (b.y + b.size - 1), 0);
const toward = (o: number, other: number, n: number) => (o >= other ? o : o + n - 1 <= other ? o + n - 1 : other);
/** Whether a shot from one reaches the other (RegionManager.canProjectileAttackBounds). */
export function sees(f: Floor, a: Spot, b: Spot): boolean {
  const x0 = toward(a.x, b.x, a.size), y0 = toward(a.y, b.y, a.size), x1 = toward(b.x, a.x, b.size), y1 = toward(b.y, a.y, b.size), dx = x1 - x0, dy = y1 - y0;
  if (!dx && !dy) return true;
  const east = dx >= 0, north = dy >= 0, wide = Math.abs(dx) > Math.abs(dy), S = 65536;
  const xs = 0x10a0000 | (east ? 0x10000 : 0x1000), ys = 0x10a0000 | (north ? 0x4000 : 0x400), far = wide ? Math.abs(dx) : Math.abs(dy), sx = wide ? (east ? 1 : -1) : north ? 1 : -1;
  const shut = (x: number, y: number, mask: number) => (f.flag(x, y) & (x === x1 && y === y1 ? mask & ~0x20000 : mask)) !== 0, slope = Math.trunc(((wide ? dy : dx) * S) / far);
  let along = wide ? x0 : y0, across = (wide ? y0 : x0) * S + S / 2 + ((wide ? north : east) ? 0 : -1);
  for (let i = 0; i < far; i++) {
    along += sx;
    const was = Math.floor(across / S); across += slope; const now = Math.floor(across / S);
    if (wide) { if (shut(along, was, xs) || (now !== was && shut(along, now, ys))) return false; }
    else if (shut(was, along, ys) || (now !== was && shut(now, along, xs))) return false;
  }
  return true;
}
/** Whether `a` can hit `b` from where it stands (CombatRange.canReach). Next to each other in melee means a shared side with no wall on it. `npc`: a creature's line of sight is taken from its target. */
export function reaches(f: Floor, a: Spot, b: Spot, range: number, melee: boolean, npc: boolean): boolean {
  const d = gap(a, b);
  if (d < 1 || d > range) return false;
  if (!melee || range > 1) return npc ? sees(f, b, a) : sees(f, a, b);
  const open = (x: number, y: number, p: number, q: number) => { const m = p > x ? [0x8, 0x80] : p < x ? [0x80, 0x8] : q > y ? [0x2, 0x20] : [0x20, 0x2]; return !(f.flag(x, y) & (m[0] | 0x1080000)) && !(f.flag(p, q) & (m[1] | 0x1080000)); };
  const ax = a.x + a.size - 1, ay = a.y + a.size - 1, bx = b.x + b.size - 1, by = b.y + b.size - 1;
  if (ax + 1 === b.x || bx + 1 === a.x) { const x = ax + 1 === b.x ? ax : a.x, p = ax + 1 === b.x ? b.x : bx; for (let y = Math.max(a.y, b.y); y <= Math.min(ay, by); y++) if (open(x, y, p, y)) return true; }
  if (ay + 1 === b.y || by + 1 === a.y) { const y = ay + 1 === b.y ? ay : a.y, q = ay + 1 === b.y ? b.y : by; for (let x = Math.max(a.x, b.x); x <= Math.min(ax, bx); x++) if (open(x, y, x, q)) return true; }
  return false;
}
/** Where a creature heads when it goes after somebody: straight at them, with no way round what is between (PathFinder.naiveEntityDestination). */
export function chaseTile(a: Spot, b: Spot): Tile {
  const S = a.size, T = b.size, d = a.x - b.x + (a.y - b.y), n = a.x - b.x - (a.y - b.y), sw = n < 0, nw = d >= T - S, ne = n > 0, se = d <= T - S;
  let x: number, y: number;
  if (sw && !nw) { x = -S; y = d >= -S ? Math.min(d + S, T - 1) : n > -S ? -(S + n) : 0; }
  else if (nw && !ne) { x = n >= -T ? Math.min(n + T, T - 1) : d < T ? Math.max(d - T, -(S - 1)) : 0; y = T; }
  else if (ne && !se) { x = T; y = n <= T ? T - n : d < T ? Math.max(d - T, -(S - 1)) : 0; }
  else { x = d > -S ? Math.min(d + S, T - 1) : n < S ? Math.max(n - S, -(S - 1)) : 0; y = -S; }
  return [b.x + x, b.y + y];
}

/** When a creature's shot leaves and lands, in client cycles, how high it flies, and the tick its damage shows. From the creature's middle tile. */
export function flight(from: Spot, to: Spot, style: string): { start: number; end: number; up: number; down: number; land: number } {
  const c = (from.size - 1) >> 1, d = gap({ x: from.x + c, y: from.y + c, size: 1 }, to), magic = style === "magic", end = 46 + d * (magic ? 10 : 5);
  return { start: magic ? 51 : 41, end: Math.max(end, (magic ? 51 : 41) + 1), up: magic ? 43 : 40.75, down: magic ? 31 : 36.5, land: Math.ceil(end / 30) };
}
