"use strict";

// The way to a place far away. The server's own search looks at a part of the map around who walks, so a company that is sent across the country
// gets its way from here: found once for all of them, a piece in each tick, and walked from point to point.

/** Tiles that one search may look at, and all searches together in a tick. A way across half a continent takes a few seconds. */
const MOST = 400_000, EACH_TICK = 15_000;
/** Somewhat greedy: the first way that is nearly the shortest is good enough. */
const GREED = 1.4;
/** One point in so many tiles, how many points ahead somebody walks, and how far the goal may move before the way is another one. */
const SPACING = 6, AHEAD = 2, MOVED = 8, LOST = 25;
/** Without a way to the very place they go to the nearest tile that they can reach, when that is at least so much nearer. */
const NEARER = 8;
const SIDES = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];

let left = EACH_TICK, tick = -1;
const nameOf = (x, y) => x * 65536 + y;
const gap = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** A heap of [cost, x, y], the cheapest first. */
function push(heap, node) {
  let i = heap.push(node) - 1;
  for (let up; i > 0 && heap[up = (i - 1) >> 1][0] > node[0]; i = up) heap[i] = heap[up];
  heap[i] = node;
}
function pop(heap) {
  const top = heap[0], last = heap.pop();
  if (!heap.length) return top;
  let i = 0;
  for (let down; (down = 2 * i + 1) < heap.length; i = down) {
    if (down + 1 < heap.length && heap[down + 1][0] < heap[down][0]) down++;
    if (heap[down][0] >= last[0]) break;
    heap[i] = heap[down];
  }
  heap[i] = last;
  return top;
}

/** Starts a search. `canStep(x, y, nx, ny)` says whether somebody can walk from a tile to the one next to it. */
function search(from, goal, canStep) {
  return { from, goal, canStep, heap: [[gap(from.x, from.y, goal.x, goal.y) * GREED, from.x, from.y]], cost: new Map([[nameOf(from.x, from.y), 0]]), came: new Map(), best: { away: gap(from.x, from.y, goal.x, goal.y), x: from.x, y: from.y }, looked: 0, points: null };
}

function pointsTo({ came, from }, { x, y }) {
  const tiles = [];
  for (let at = nameOf(x, y); at !== undefined; at = came.get(at)) tiles.push({ x: Math.floor(at / 65536), y: at % 65536, z: from.z });
  tiles.reverse();
  return tiles.filter((_, i) => i % SPACING === 0 || i === tiles.length - 1);
}

/** Goes on searching. Gives the search with `points` when it is over; `short` when they can't get to the very place. */
function goOn(job, budget) {
  const { goal, heap, cost, came, canStep } = job;
  for (; budget > 0 && heap.length && job.looked < MOST; budget--) {
    const [, x, y] = pop(heap), here = cost.get(nameOf(x, y));
    job.looked++;
    const away = gap(x, y, goal.x, goal.y);
    if (away < job.best.away) job.best = { away, x, y };
    if (away <= 1) break;
    for (const [dx, dy] of SIDES) {
      const nx = x + dx, ny = y + dy, name = nameOf(nx, ny), next = here + (dx && dy ? 1.01 : 1);
      if ((cost.get(name) ?? Infinity) <= next || !canStep(x, y, nx, ny)) continue;
      cost.set(name, next);
      came.set(name, nameOf(x, y));
      push(heap, [next + gap(nx, ny, goal.x, goal.y) * GREED, nx, ny]);
    }
  }
  if (job.best.away > 1 && heap.length && job.looked < MOST) return job;
  const start = gap(job.from.x, job.from.y, goal.x, goal.y);
  Object.assign(job, { short: job.best.away > 1, points: job.best.away <= 1 || start - job.best.away >= NEARER ? pointsTo(job, job.best) : [], heap: [], cost: null, came: null });
  return job;
}

/**
 * Where somebody at `here` walks now on the way of this company to `goal`: a tile, or null while the way isn't known yet. `false` when there is
 * no way. `company.way` keeps it.
 */
function next(company, here, goal, now, canStep) {
  if (now !== tick) { tick = now; left = EACH_TICK; }
  let { way } = company;
  if (!way || way.goal.z !== goal.z || gap(way.goal.x, way.goal.y, goal.x, goal.y) > MOVED) way = company.way = search(here, { ...goal }, canStep);
  if (!way.points) {
    if (left <= 0) return null;
    const before = way.looked;
    goOn(way, left);
    left -= way.looked - before;
    if (!way.points) return null;
  }
  if (!way.points.length) return false;
  let nearest = 0;
  way.points.forEach((point, i) => { if (gap(point.x, point.y, here.x, here.y) <= gap(way.points[nearest].x, way.points[nearest].y, here.x, here.y)) nearest = i; });
  if (gap(way.points[nearest].x, way.points[nearest].y, here.x, here.y) > LOST) { company.way = null; return null; }
  if (way.short && nearest >= way.points.length - 1) return false;
  return way.points[Math.min(way.points.length - 1, nearest + AHEAD)];
}

module.exports = { search, goOn, next, EACH_TICK, SPACING };
