"use strict";

// The companies that are out: one of each kind per player, next to a familiar. A company is a few members with one order. This file has the
// members themselves: they appear, walk, fight, get hurt and leave. Work.Companies.js has the jobs, Specials.Companies.js the special moves.

const Eyes = require("../Game.js").core().RemoteView;
const Route = require("./Route.Companies.js");
const Familiars = require("../Game.js").summoning("Familiars");
const Items = require("../Game.js").summoning("Items");
const { FAMILIARS, number, summoning, animation, graphic } = require("../Game.js").summoning("Data");

const COMPANIES = FAMILIARS.filter((row) => row.company);
const SAVED_ATTRIBUTE = "companies:out";
/** The Summoning levels for the first company, the second, and so on to seven at once. */
const LEVELS = [1, 50, 60, 70, 80, 90, 99];
/** Who follows and is further away than this from its owner is put next to them, as a familiar. With any other order they stay where they are,
 *  however far their owner goes. */
const LEASH = 14;
/** Who carries things to somebody walks this far; further is too far to come back from. */
const WORK_LEASH = 50;
/** How far a company sees, and how far it goes for a fight that nobody told it to pick. */
const SIGHT = Eyes.SIGHT;
/** The server's own search finds the way to a place this near; the way to anything further is Route.Companies.js'. */
const NEARBY = 20;
/** Members who follow and are this far behind are put next to their owner. */
const LEFT_BEHIND = 9;
/** So many ticks on one tile while it wants to be somewhere else: it is stuck. */
const STUCK_TICKS = 6;
/** How high a spell and a bow glow at who shoots, and where a spell hits, as the server has it for players. */
const HANDS = 92, CHEST = 124;
const DEATH_TICKS = 3, SAVE_TICKS = 50;
/** What each level of a pouch adds to the first: a part of the health, the hits, what they carry, their time and how fast they work. */
const PER_LEVEL = { hitpoints: 0.25, max: 0.2, carry: 0.25, ticks: 0.1, talent: 0.15 };
/** The levels that bring one member more. */
const MORE_MEMBERS = [3, 5, 8], MOST_LEVEL = 10;
/** How the levels are written. */
/** How much bigger they get with each level. */
const GROWTH = 0.025;
/** A guard goes at monsters this near its spot. */
const GUARD_REACH = 5;
const FULL_SPECIAL = Familiars.FULL_SPECIAL;
const RED = "<col=ff0000>";
/** They walk in rows behind their owner. How wide a row is: [members in all, places from the middle]. */
const ROWS = [[5, [-1, 1]], [12, [-1, 0, 1]], [Infinity, [-2, -1, 0, 1, 2]]];
/** They stand still until their owner is this many tiles from where they came to rest. */
const SLACK = 2;
/** The last tiles where an owner walked that are remembered, and a step longer than this is a teleport. */
const TRAIL = 16, JUMP = 3;
/** Around a spot. */
const AROUND = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]];

const out = new Map();
let api = null, core = null, skill = null, now = 0;

const NONE = [];
const of = (player) => out.get(player) ?? NONE;
/** Members that wait for land (their owner logged in at sea) have no NPC yet. */
const alive = (company) => company.members.filter((member) => !member.dying && member.npc);
const held = ({ items }) => Object.entries(items).reduce((sum, [item, amount]) => sum + (stacks(Number(item)) ? 1 : amount), 0);
/** The numbers of a company with a pouch of this level (1 to 10). */
function statsOf(row, level = 1) {
  const kind = row.company, more = (part, value) => value * (1 + PER_LEVEL[part] * (level - 1));
  return {
    hitpoints: Math.round(more("hitpoints", kind.hitpoints)), max: Math.ceil(more("max", row.attack.max)), carry: Math.round(more("carry", kind.carry)),
    ticks: Math.round(more("ticks", row.ticks)), talent: more("talent", 1), count: kind.count + MORE_MEMBERS.filter((needed) => level >= needed).length,
  };
}
const lookOf = ({ row }, { look }) => row.company.members[look % row.company.members.length];
const sizeOf = (npc) => core?.CacheDefinitions.getNpc(npc)?.size ?? 1;
/** How a member of a company of this level looks: { like, size } for setTypeCustomisation. A row has ever stronger `looks`, the first is its own; with each
 *  level a few members more get the next one, so no two levels are the same. */
function dressOf(row, level, look) {
  const { members, looks = [] } = row.company, step = (level - 1) / (MOST_LEVEL - 1) * looks.length;
  const at = Math.min(looks.length, Math.floor(step + (look % members.length) / members.length)), better = level > 1 && at > 0 ? looks[at - 1] : null;
  const size = 1 + GROWTH * (level - 1), like = better ? better[look % better.length] : undefined;
  // A look that is much bigger than their own is drawn smaller: they stand close together.
  const room = like === undefined ? 1 : Math.min(1, (sizeOf(number(members[look % members.length].npc)) + 1) / sizeOf(like));
  return { size: size * room, like };
}
const traitOf = ({ row }, kind) => (row.company.trait?.kind === kind ? row.company.trait : null);
const stacks = (item) => core.ItemDefinition.forId(item).isStackable();
/** How many more of this item the company can carry. */
function roomFor(company, item) {
  if (stacks(item) && company.items[item]) return Infinity;
  const free = statsOf(company.row, company.level).carry - held(company);
  return free <= 0 ? 0 : stacks(item) ? Infinity : free;
}
const nameOf = ({ row }) => row.name.toLowerCase();
/** The boat or the flying mount (it is one too) that someone is on. */
const vessel = (mob) => (mob.isPlayer?.() && core.BoatManager?.getBoatAboard(mob)) || null;
/** Where something is. For a player on a boat or in the air: the tile under them, for there their companies walk. */
const tileOf = (mob) => {
  const boat = vessel(mob);
  if (boat) return { x: boat.tileX, y: boat.tileY, z: 0 };
  const at = mob.getLocation();
  return { x: at.getX(), y: at.getY(), z: at.getZ() };
};
const areaOf = (player) => (vessel(player) ? null : player.getPrivateArea?.() ?? null);
const far = (a, b) => (a.z !== b.z ? Infinity : Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)));
/** Who works is not lost when its owner is on another floor. */
const across = (a, b) => far({ ...a, z: 0 }, { ...b, z: 0 });
const limitFor = (level) => Math.max(1, LEVELS.filter((needed) => level >= needed).length);

/** Whose member this NPC is: { player, company, member }. */
function memberOf(npc) {
  const player = npc?.isNpc?.() ? npc.getOwner?.() : null;
  for (const company of player ? of(player) : NONE) {
    const member = company.members.find((one) => one.npc === npc);
    if (member) return { player, company, member };
  }
  return null;
}

/** What the server has to know of the members for a fight. */
function setCombatLevels() {
  for (const { company, attack } of COMPANIES) for (const { npc, animation: swing, block = company.block, death = company.death } of company.members) {
    Object.assign(core.NpcDefinition.forId(number(npc)), {
      hitpoints: company.hitpoints, stats: company.stats, respawn: 0, defenceAnim: number(block), deathAnim: number(death), attackAnim: number(swing), attackSpeed: attack.speed, maxHit: attack.max,
    });
  }
}

/** The bridges and piers around a player: the map has them as water. The open sea is water too and nothing blocks it, but nobody can walk
 *  to it from there. Worked out again when the player is on another tile. */
const BRIDGES = 16, bridges = new WeakMap();
function bridgesOf(player) {
  const { RegionManager, Location } = core, start = tileOf(player), area = areaOf(player), key = `${start.x},${start.y},${start.z}`, known = bridges.get(player);
  if (known?.key === key && known.area === area) return known.tiles;
  const tiles = new Set(), seen = new Set([`${start.x},${start.y}`]), open = [start];
  for (const { x, y } of open) {
    if (RegionManager.isWater(new Location(x, y, start.z))) tiles.add(`${x},${y}`);
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const next = { x: x + dx, y: y + dy, z: start.z }, name = `${next.x},${next.y}`;
      if (seen.has(name) || far(next, start) > BRIDGES || !RegionManager.canMove(x, y, next.x, next.y, start.z, 1, 1, area)) continue;
      seen.add(name);
      open.push(next);
    }
  }
  bridges.set(player, { key, area, tiles });
  return tiles;
}

/** Whether a member can stand on a tile. Never on water, except on a bridge or pier that its owner can walk to. */
function isFree(x, y, z, area, owner = null) {
  const { RegionManager, Location } = core, tile = new Location(x, y, z);
  if (RegionManager.blocked(tile, area)) return false;
  return !RegionManager.isWater(tile) || Boolean(owner?.isPlayer?.()) && !vessel(owner) && bridgesOf(owner).has(`${x},${y}`);
}

const NOBODY = new Set();
const tilesOf = ({ x, y }, size) => Array.from({ length: size * size }, (_, i) => `${x + i % size},${y + Math.floor(i / size)}`);
/** The tiles that the other members of a player have as their places, and the one of the player. */
function takenBy(player, member) {
  const taken = new Set(tilesOf(tileOf(player), 1));
  for (const { members } of of(player)) for (const { npc, spot } of members) if (spot && npc && npc !== member.npc) for (const tile of tilesOf(spot, npc.getSize())) taken.add(tile);
  return taken;
}

/** The free tile nearest to a wish that can be seen from `from`, so nobody ends up behind a wall. Nobody stands on a `taken` one, if it can be helped. Null when there is only water. */
function freeNear(npc, from, wish, taken = NOBODY) {
  const { RegionManager, Location } = core, area = npc.getPrivateArea?.() ?? null, start = new Location(from.x, from.y, from.z), size = npc.getSize(), owner = npc.getOwner?.();
  const fits = (x, y) => {
    for (let i = 0; i < size * size; i++) if (taken.has(`${x + i % size},${y + Math.floor(i / size)}`) || !isFree(x + i % size, y + Math.floor(i / size), from.z, area, owner)) return false;
    return RegionManager.canProjectileAttackReturn(start, new Location(x, y, from.z), 1, area);
  };
  for (let reach = 0; reach <= 4; reach++) for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) === reach && fits(wish.x + dx, wish.y + dy)) return { x: wish.x + dx, y: wish.y + dy, z: from.z };
  }
  if (taken.size) return freeNear(npc, from, wish);
  return isFree(from.x, from.y, from.z, area, owner) || !core.RegionManager.isWater(new Location(from.x, from.y, from.z)) ? from : null;
}

function addNpc(player, { row, level }, look, at, hitpoints) {
  const { NPC, World, Location, Graphic } = core;
  const npc = NPC.create(number(look.npc), new Location(at.x, at.y, at.z));
  npc.setOwner(player);
  npc.setFlag(NPC.WALK_THROUGH_ENTITIES_FLAG);
  npc.setFlag("interaction:keep");
  // They fight for their owner (see fight), not by the server's own rules.
  npc.setFlag("combat:no-retaliate");
  if (level > 1) npc.setTypeCustomisation(dressOf(row, level, look.place));
  setOptions({ npc });
  npc.setMaxHitpoints(statsOf(row, level).hitpoints);
  npc.setHitpoints(hitpoints);
  if (!vessel(player)) npc.setArea(player.getArea());
  areaOf(player)?.add(npc);
  if (!World.getNpcs().add(npc)) World.getAddNPCQueue().push(npc);
  npc.performGraphic(new Graphic(graphic(npc.getSize() > 1 ? 1315 : 1314)));
  return npc;
}

// ---- Behind their owner ----

/** The way each owner walked: { tiles: newest first, pace: tiles in this tick, rest: where they stopped, or null while they walk }. */
const trails = new WeakMap();

/** Notes where the owner is now. Once a tick. */
function follow(player) {
  const here = tileOf(player), before = trails.get(player), last = before?.tiles[0], pace = last ? far(last, here) : Infinity;
  // Nobody walked yet: as if the owner came from the south.
  if (pace > JUMP) return void trails.set(player, { tiles: Array.from({ length: TRAIL }, (_, i) => ({ x: here.x, y: here.y - i, z: here.z })), pace: 0, rest: here });
  let { x, y } = last;
  while (x !== here.x || y !== here.y) {
    x += Math.sign(here.x - x);
    y += Math.sign(here.y - y);
    before.tiles.unshift({ x, y, z: here.z });
  }
  before.tiles.length = Math.min(before.tiles.length, TRAIL);
  if (pace === 0 && before.pace === 0) before.rest ??= here;
  else if (before.rest && far(before.rest, here) >= SLACK) before.rest = null;
  before.pace = pace;
}

/** Where the n-th of `count` members walks: some steps back on the way of their owner, and to the side of it. So they go round a corner one row after the other. */
function placeBehind(tiles, n, count) {
  const across = ROWS.find(([most]) => count <= most)[1], back = 1 + Math.floor(n / across.length), side = across[n % across.length];
  const at = tiles[Math.min(back, tiles.length - 1)], ahead = tiles[Math.max(0, back - 2)], after = tiles[Math.min(back + 1, tiles.length - 1)];
  const dx = Math.sign(ahead.x - after.x), dy = Math.sign(ahead.y - after.y);
  return { at, wish: { x: at.x + dy * side, y: at.y - dx * side } };
}

/** The place of a member among everyone who follows. */
function behind(player, member) {
  const everyone = of(player).filter(({ order: { at } }) => !at).flatMap(alive), { tiles } = trails.get(player), here = tileOf(player);
  const { at, wish } = placeBehind(tiles, Math.max(0, everyone.indexOf(member)), everyone.length);
  // Before the owner walked, the way behind them can be a wall.
  return { from: isFree(at.x, at.y, at.z, areaOf(player), player) ? at : here, wish };
}

/** Whether there is land for a company at its owner: not when they are out at sea, on a boat or on a mount. */
function hasLand(player) {
  const here = tileOf(player), area = areaOf(player);
  if (!vessel(player)) return true;
  for (let dx = -4; dx <= 4; dx++) for (let dy = -4; dy <= 4; dy++) if (isFree(here.x + dx, here.y + dy, here.z, area) && core.RegionManager.canProjectileAttackReturn(new core.Location(here.x, here.y, here.z), new core.Location(here.x + dx, here.y + dy, here.z), 1, area)) return true;
  return false;
}

/** Puts all members behind their owner, as new NPCs: that works after a teleport and on another floor too. */
function bring(player, company, missing = false) {
  if (!trails.has(player) || far(trails.get(player).tiles[0], tileOf(player)) > 0) follow(player);
  company.members.forEach((member) => {
    if (member.dying || missing && member.npc) return;
    const hitpoints = member.npc?.getHitpoints() ?? member.hitpoints;
    if (member.npc) Familiars.removeNow(member.npc);
    const look = lookOf(company, member), { from, wish } = behind(player, member);
    member.npc = null;
    const like = core.NPC.create(number(look.npc), new core.Location(from.x, from.y, from.z)), here = tileOf(player);
    like.setOwner(player);
    const place = freeNear(like, from, wish, takenBy(player, member)) ?? freeNear(like, here, here);
    if (!place) return;
    Object.assign(member, { npc: addNpc(player, company, { ...look, place: member.look }, place, hitpoints), goal: null, still: 0, spot: place, wish: `${wish.x},${wish.y}` });
  });
}

function save(player) {
  const list = of(player).map(({ row, level, ticks, points, drained, items, members }) => ({ key: row.company.key, level, ticks, points, drained, items: Items.savedAll(items), members: members.filter((member) => !member.dying).map(({ look, npc, hitpoints }) => ({ look, hitpoints: npc?.getHitpoints() ?? hitpoints })) }));
  player.setAttribute(SAVED_ATTRIBUTE, list.length ? list : null);
}

const FOLLOW = Object.freeze({ kind: "follow" });
const memberFrom = ({ look, hitpoints }) => ({ look, hitpoints, npc: null, goal: null, still: 0, nextAttack: 0, nextWork: 0, dying: false });
const companyOf = (row, saved = {}, level = Math.min(MOST_LEVEL, saved.level ?? 1), stats = statsOf(row, level)) => ({
  row, level, order: FOLLOW, to: null, ticks: saved.ticks ?? stats.ticks, points: saved.points ?? FULL_SPECIAL, drained: saved.drained ?? 0, items: { ...saved.items }, busyUntil: 0, effect: null,
  members: (saved.members ?? Array.from({ length: stats.count }, (_, look) => ({ look, hitpoints: stats.hitpoints }))).map(memberFrom),
});

function add(player, row, saved) {
  const company = companyOf(row, saved);
  if (!out.has(player)) out.set(player, []);
  out.get(player).push(company);
  bring(player, company);
  core.Sounds.sendSound(player, new core.Sound(188, 1, 0, 0));
  save(player);
  return company;
}

/** What a pouch of `tier` does. True when the company came, or started its time over. */
function summon(player, row, level, tier = 1) {
  const mine = of(player), same = mine.find((company) => company.row === row);
  if (same && same.level !== tier) {
    player.sendMessage(`Your ${nameOf(same)} of level ${same.level} are still here. Dismiss them first.`);
    return false;
  }
  if (same) {
    same.ticks = statsOf(row, tier).ticks;
    save(player);
    player.sendMessage(`Your ${nameOf(same)} will stay longer.`);
    return true;
  }
  if (mine.length >= limitFor(level)) {
    player.sendMessage(`You need a Summoning level of ${LEVELS[mine.length]} to lead another company.`);
    return false;
  }
  if (!hasLand(player)) {
    player.sendMessage(`There is only water here. Your ${nameOf({ row })} need land to stand on.`);
    return false;
  }
  add(player, row, { level: tier });
  return true;
}

/** The company goes. What it carries falls where its first member stands. */
function leave(player, company, message = null) {
  const mine = out.get(player);
  if (!mine?.includes(company)) return;
  mine.splice(mine.indexOf(company), 1);
  if (!mine.length) out.delete(player);
  const at = (alive(company)[0] ?? company.members.at(-1))?.npc?.getLocation() ?? player.getLocation(), items = Object.entries(company.items);
  for (const { npc } of company.members) if (npc) Familiars.remove(npc);
  for (const [item, amount] of items) for (let left = amount; left > 0; left -= stacks(Number(item)) ? amount : 1) core.ItemOnGroundManager.registerLocation(player, new core.Item(Number(item), stacks(Number(item)) ? amount : 1), at.clone());
  save(player);
  if (message) player.sendMessage(message);
  if (items.length) player.sendMessage(`${RED}Your ${nameOf(company)} have dropped everything they were carrying.`);
}

const dismiss = (player, company) => leave(player, company, `Your ${nameOf(company)} leave.`);

/** A member's hitpoints are gone. The company goes with its last one. */
function die(npc) {
  const { player, company, member } = memberOf(npc) ?? {};
  if (!member || member.dying) return;
  member.dying = true;
  npc.setUntargetable(true);
  npc.getMovementQueue().reset();
  npc.performAnimation(new core.Animation(number(lookOf(company, member).death ?? company.row.company.death)));
  Familiars.later(DEATH_TICKS, () => {
    if (!of(player).includes(company)) return;
    Familiars.remove(npc);
    company.members.splice(company.members.indexOf(member), 1);
    if (!company.members.length) return leave(player, company, `${RED}The last of your ${nameOf(company)} has fallen.`);
    player.sendMessage(`${RED}One of your ${nameOf(company)} has fallen. ${company.members.length === 1 ? "One is" : `${company.members.length} are`} left.`);
    const rise = traitOf(company, "rise");
    if (rise && !member.risen) later(company, rise.ticks, () => {
      company.members.push({ ...memberFrom({ look: member.look, hitpoints: Math.ceil(statsOf(company.row, company.level).hitpoints / 2) }), risen: true });
      bring(player, company, true);
      player.sendMessage(`One of your ${nameOf(company)} gets up again.`);
    });
    save(player);
  });
}

/** Something that a company does later, when it is still there. */
const later = (company, ticks, action) => Familiars.later(ticks, () => { if ([...out.values()].some((mine) => mine.includes(company))) action(); });

// ---- Walking ----

const at = (member, goal) => { const here = tileOf(member.npc); return here.x === goal.x && here.y === goal.y; };

/** Sends a member somewhere. Says whether it is there, or gave up so near that it counts. */
function go(company, member, goal, run = !company.row.company.slow, pace = 1) {
  const { npc } = member, { PathFinder, Location } = core, here = tileOf(npc);
  if (at(member, goal)) { member.goal = null; member.still = 0; return true; }
  const stands = member.last?.x === here.x && member.last?.y === here.y;
  member.last = here;
  member.still = stands ? member.still + 1 : 0;
  if (member.still >= STUCK_TICKS && far(here, goal) <= 2) return true;
  npc.setMovementSteps(run && far(here, goal) > 2 ? 2 : pace);
  if (far(here, goal) > NEARBY) {
    const area = npc.getPrivateArea?.() ?? null, owner = npc.getOwner?.();
    const point = here.z !== goal.z ? false : Route.next(company, here, goal, now, (x, y, nx, ny) => core.RegionManager.canMove(x, y, nx, ny, here.z, 1, 1, area) && isFree(nx, ny, here.z, area, owner));
    // Nobody is stuck while they think about the way.
    if (point === null) { member.still = 0; return false; }
    if (point === false) { company.lost = true; return false; }
    goal = point;
  }
  if (!member.goal || member.goal.x !== goal.x || member.goal.y !== goal.y || stands) {
    member.goal = goal;
    npc.setFollowing(null);
    PathFinder.calculateGroundItemRoute(npc, new Location(goal.x, goal.y, goal.z));
  }
  return false;
}

/** The nearest free tile against something, `wide` and `high` in tiles. `claimed` has the tiles that somebody else has. */
function beside(npc, { x, y, z }, wide, claimed, high = wide) {
  const size = npc.getSize(), here = tileOf(npc), area = npc.getPrivateArea?.() ?? null, tiles = [];
  for (let tx = x - size; tx <= x + wide; tx++) for (let ty = y - size; ty <= y + high; ty++) {
    const inX = tx + size > x && tx < x + wide, inY = ty + size > y && ty < y + high;
    // Not on it, and not at a corner: from there nothing can hit.
    if (inX === inY || claimed.has(`${tx},${ty}`)) continue;
    let open = true;
    for (let i = 0; i < size * size && open; i++) open = isFree(tx + i % size, ty + Math.floor(i / size), z, area, npc.getOwner?.());
    if (open) tiles.push({ x: tx, y: ty, z });
  }
  return tiles.sort((a, b) => far(a, here) - far(b, here))[0] ?? null;
}

// ---- Fighting ----

/** Where players may fight what belongs to another: in the multicombat areas of the Wilderness, as with familiars. */
const lawless = (mob) => core.Wilderness.isInLocation(mob.getLocation()) && core.AreaManager.inMulti(mob);
/** Whether a player and their companies may hurt what is of `other`: `target`, a member or the player self. When one of the two is somewhere else, only the place counts. */
const mayHarm = (player, other, target) => lawless(target) && (!lawless(player) || !lawless(other) || core.CombatFactory.canAttackPermission(player, other) === core.CanAttackResponse.CAN_ATTACK);

/** Asked before every attack on an NPC that has an owner: nothing when it is no member, true, or why not. */
function refusal(attacker, npc) {
  const owned = memberOf(npc);
  if (!owned) return undefined;
  if (owned.player === attacker) return "They are on your side.";
  return lawless(attacker) && mayHarm(attacker, owned.player, npc) || "You can't attack that company here.";
}

/** Everybody sees Attack on a member, but only where they can do it. Bit i is option i + 1. */
const ALL_OPTIONS = 0b11111, NO_ATTACK = 0b11101;
const setOptions = ({ npc }) => { const options = lawless(npc) ? ALL_OPTIONS : NO_ATTACK; if (npc.getEnabledOps() !== options) npc.setEnabledOps(options); };

/** Whether a company may fight this one. */
function mayFight(player, target) {
  if (!target?.isRegistered?.() || target.getHitpoints() <= 0 || target.isUntargetable()) return false;
  const other = target.isNpc?.() ? target.getOwner?.() : target;
  if (other === player || Familiars.of(player)?.npc === target) return false;
  if (other) return (target.isPlayer?.() || memberOf(target) !== null || Familiars.byNpc.has(target.getId())) && mayHarm(player, other, target);
  if ((target.getPrivateArea?.() ?? null) !== areaOf(player) || !(target.getDefinition?.()?.isAttackable?.() ?? true)) return false;
  // Where one fights one, the monster of somebody else is theirs.
  const by = target.getCombat().getAttacker?.();
  return core.AreaManager.inMulti(target) || !by || by === player || !by.isPlayer();
}

const single = (target) => !core.AreaManager.inMulti(target);
const near = (player) => (target) => far(tileOf(target), tileOf(player)) <= LEASH;
/** The tiles from where the companies of a player see: one for each group of members that stand together. */
function eyesOf(player) {
  const eyes = [];
  for (const { npc } of of(player).flatMap(alive)) { const at = tileOf(npc); if (npc.isRegistered() && !eyes.some((eye) => far(eye, at) <= 1)) eyes.push(at); }
  return eyes;
}
/** The NPCs near a player or one of their members. Worked out once a tick. */
const sights = new WeakMap();
function around(player) {
  const known = sights.get(player);
  if (known?.tick === now) return known.npcs;
  const here = tileOf(player), area = areaOf(player), npcs = new Set();
  for (const { x, y, z } of [here, ...eyesOf(player)]) for (const npc of core.World.getNpcsNear(new core.Location(x, y, z), SIGHT, area)) npcs.add(npc);
  const list = [...npcs];
  sights.set(player, { tick: now, npcs: list });
  return list;
}
/** The monsters and players that attack the player or one of the player's members. */
const attackers = (player) => {
  const mine = new Set([player, ...of(player).flatMap(alive).map(({ npc }) => npc)]);
  const players = new Set([...mine].map((mob) => mob.getCombat?.().getAttacker?.()).filter((mob) => mob?.isPlayer?.()));
  return [...players, ...around(player)].filter((mob) => mine.has(mob.getCombat().getTarget()) && mayFight(player, mob));
};
const nearest = (list, spot) => list.map((npc) => [far(tileOf(npc), spot), npc]).sort((a, b) => a[0] - b[0])[0]?.[1] ?? null;

/** Told to follow it leaves its fight, and fights again when all of it is with its owner, or after a while when somebody can't get there. */
const CALLED_TICKS = 12, WITH_OWNER = 4;
const callBack = (company) => order(company, { kind: "follow", called: now + CALLED_TICKS });
function isCalled(player, { order: current, members }) {
  if (!current.called) return false;
  if (now >= current.called || members.every(({ npc, dying }) => dying || !npc || far(tileOf(npc), tileOf(player)) <= WITH_OWNER)) current.called = 0;
  return current.called > 0;
}

/** Whom the company fights now. Null: nobody. */
function victimOf(player, company) {
  const { order } = company, close = near(player);
  const good = (target) => target && mayFight(player, target) && close(target);
  // Sent at something, they go for it wherever it is.
  if (order.kind === "attack") return mayFight(player, order.target) ? order.target : null;
  if (isCalled(player, company)) return null;
  // Following, it doesn't run back to a fight that its owner left behind.
  if (order.kind === "follow") return [player.getCombat().getTarget(), ...attackers(player).filter((npc) => npc.getCombat().getTarget() === player || far(tileOf(npc), tileOf(player)) <= WITH_OWNER)].find(good) ?? null;
  const own = new Set(alive(company).map(({ npc }) => npc));
  if (order.kind === "hold") return nearest(attackers(player).filter((npc) => own.has(npc.getCombat().getTarget()) && far(tileOf(npc), order.at) <= Math.max(2, company.row.attack.range)), order.at);
  if (order.kind !== "guard") return null;
  const threats = attackers(player).filter((npc) => far(tileOf(npc), order.at) <= SIGHT);
  if (threats.length) return nearest(threats, order.at);
  return nearest(around(player).filter((npc) => canBeAttacked(npc) && mayFight(player, npc) && far(tileOf(npc), order.at) <= GUARD_REACH), order.at);
}

/** Whether it has an Attack option: a guard leaves shopkeepers and fishing spots alone. */
const canBeAttacked = (npc) => (core.CacheDefinitions.getNpc(npc.getId())?.actions ?? NONE).includes("Attack");

/** The members who may join in: all of them in a multicombat area, else one of all the companies together. */
function fighters(player, company, target) {
  if (!single(target)) return alive(company);
  const first = of(player).map((one) => victimOf(player, one) === target ? alive(one)[0] : null).find(Boolean);
  return alive(company).filter((member) => member === first);
}

const effectOf = (company, kind) => (company.effect?.kind === kind && now < company.effect.until ? company.effect : null);

/** A monster turns on who attacks it: always when it has nobody else, and now and then when it is after the owner. */
function provoke(player, company, member, target) {
  if (!target.isNpc() || target.hasFlag?.("combat:no-retaliate")) return;
  const aim = target.getCombat().getTarget(), busy = aim && aim.isRegistered() && aim.getHitpoints() > 0;
  if (!busy || aim === player && Math.random() < company.row.company.taunt / alive(company).length) target.getCombat().attack(member.npc);
}

/** One attack of a member on a target it can reach. */
function strike(player, company, member, target) {
  const { npc } = member, { attack } = company.row, { Animation, Graphic } = core;
  member.nextAttack = now + Math.max(2, attack.speed - (effectOf(company, "frenzy")?.faster ?? 0));
  npc.performAnimation(new Animation(number(lookOf(company, member).animation)));
  provoke(player, company, member, target);
  if (attack.graphic) npc.performGraphic(Graphic.atHeight(attack.graphic, HANDS));
  const delay = attack.projectile ? 1 + Familiars.shoot(npc, target, attack.projectile) : 1;
  const most = Math.max(1, Math.round(statsOf(company.row, company.level).max * strengthOf(player, company, member, target)));
  Familiars.hit(player, target, most, delay, (done) => {
    if (attack.impact) target.performGraphic(Graphic.atHeight(attack.impact, CHEST));
    if (member.dying || !npc.isRegistered()) return;
    provoke(player, company, member, target);
    if (!(done > 0)) return;
    const { kind, ...how } = company.row.company.trait ?? {};
    HITS[kind]?.({ player, company, npc, target, done, ...how });
  });
}

/** How much harder a member hits now than its number says. */
function strengthOf(player, company, member, target) {
  const rage = traitOf(company, "rage"), pack = traitOf(company, "pack"), cry = effectOf(company, "cry");
  const hurt = 1 - member.npc.getHitpoints() / Math.max(1, member.npc.getMaxHitpoints());
  const others = pack ? alive(company).filter(({ npc }) => npc !== member.npc && npc.getInteractingMobile() === target).length : 0;
  return (cry?.given ?? 1) * (1 + (rage ? rage.most * hurt : 0) + (pack ? pack.each * others : 0));
}

const chanceOf = (chance) => core.Misc.getRandom(99) < chance;
/** Puts something in what a company carries: as many as there is room for. */
function give(company, item, amount) {
  const given = Math.min(amount, roomFor(company, item));
  if (given > 0) company.items[item] = (company.items[item] ?? 0) + given;
  return Math.max(0, given);
}

/** The traits that work at a hit. */
const HITS = {
  steal: ({ company, target, item, chance, most }) => { if (target.isNpc() && chanceOf(chance)) give(company, item, 1 + core.Misc.getRandom(most - 1)); },
  poison: ({ target, chance, damage }) => { if (chanceOf(chance)) core.CombatFactory.poisonEntity(target, damage); },
  stun: ({ target, chance, ticks }) => { if (chanceOf(chance)) core.CombatFactory.stunTicks(target, ticks, true); },
  leech: ({ npc, done, part }) => npc.heal(Math.max(1, Math.floor(done * part))),
  burn: ({ player, target, chance, damage }) => { if (chanceOf(chance)) Familiars.hit(player, target, damage, 2, null, 1); },
  splash({ player, target, done, part }) {
    if (!core.AreaManager.inMulti(target)) return;
    const middle = tileOf(target), most = Math.max(1, Math.floor(done * part));
    for (const other of around(player)) if (other !== target && far(tileOf(other), middle) <= 1 && other.getCombat().getTarget() && mayFight(player, other)) Familiars.hit(player, other, most, 1);
  },
};

/** The traits that work by themselves, once in so many ticks. */
const HELPS = {
  heal: (player, { amount }) => player.heal(amount),
  energy: (player, { amount }) => { player.addRunEnergyUnits(amount * 100); player.getPacketSender().sendRunEnergy?.(); },
  prayer: (player, { amount }) => { const manager = player.getSkillManager(), { PRAYER } = core.Skill; if (manager.getCurrentLevel(PRAYER) < manager.getMaxLevel(PRAYER)) manager.increaseCurrentLevel(PRAYER, amount, manager.getMaxLevel(PRAYER)); },
};
/** The hidden levels that the companies of a player add to a skill ("MINING"). */
const boostOf = (player, name) => of(player).reduce((sum, company) => { const boost = traitOf(company, "boost"); return sum + (boost?.skill === name ? boost.levels : 0); }, 0);

/** The damage to a member after its trait and what lasts. The one who hits a hot skin burns their hand. */
function takenBySkin({ npc, hit }) {
  const { player, company } = memberOf(npc) ?? {};
  if (!company) return;
  const lasting = effectOf(company, "wall") ?? effectOf(company, "frenzy"), factor = (lasting?.taken ?? 1) * (traitOf(company, "tough")?.taken ?? 1);
  if (factor !== 1) {
    for (const part of hit.getHits()) part.setDamage(Math.floor(part.getDamage() * factor));
    hit.updateTotalDamage();
  }
  const reflect = traitOf(company, "reflect"), from = hit.getAttacker?.(), back = reflect ? Math.floor(hit.getTotalDamage() * reflect.part) : 0;
  if (back > 0 && mayFight(player, from)) Familiars.hit(player, from, back, 1, null, back);
}

function fight(player, company, member, target, claimed) {
  const { npc } = member, { attack } = company.row;
  if (npc.getInteractingMobile() !== target) npc.setMobileInteraction(target);
  const distance = npc.calculateDistance(target), over = distance === 0;
  if (attack.range > 1 && !over) {
    if (distance > attack.range || !core.RegionManager.canProjectileAttackTarget(npc, target)) return void go(company, member, { ...tileOf(target) });
    npc.getMovementQueue().reset();
    member.goal = null;
  } else {
    const here = tileOf(npc), place = beside(npc, tileOf(target), target.getSize(), claimed);
    if (place) claimed.add(`${place.x},${place.y}`);
    // All sides taken: it waits for its turn a step away.
    if (!place) return;
    if (!go(company, member, place) && (over || npc.calculateDistance(target) > 1 || far(here, place) > 1)) return;
  }
  if (now >= member.nextAttack) strike(player, company, member, target);
}

// ---- Orders ----

/** Jobs of other files, by order: (player, company, claimed) => whether it goes on. */
const JOBS = {};
/** How the tab says what a company does. */
const DOES = { follow: "Following you", hold: "Staying", guard: "Guarding the spot", attack: ({ target }) => `Attacking ${core.NpcDefinition.forId(target.getId()).getName()}` };

/** What a company does when its job is over: it follows its owner, or stays where it is when they are far away. */
function rest(player, company) {
  const at = alive(company)[0]?.npc;
  return at && far(tileOf(at), tileOf(player)) > LEASH ? { kind: "hold", at: tileOf(at) } : FOLLOW;
}

/** Gives an order. A job that ends goes on with `then`. */
function order(company, next) {
  Object.assign(company, { order: next, way: null, lost: false });
  for (const member of company.members) Object.assign(member, { goal: null, still: 0, job: null, bad: null });
}

/** The whistle: these companies are at their owner at once, wherever they are and whatever they do, as a familiar. */
function call(player, list = of(player)) {
  if (list.length && !hasLand(player)) return player.sendMessage("There is only water here. They need land to stand on.");
  for (const company of list) {
    callBack(company);
    bring(player, company);
  }
  return undefined;
}

/** What the company does while it doesn't fight. */
function idle(player, company, busy) {
  const { order: now } = company, here = tileOf(player), { rest, pace } = trails.get(player), walks = !now.at && !rest;
  alive(company).forEach((member, n) => {
    if (busy.has(member)) return;
    const { npc } = member;
    if (now.at) {
      if (npc.getInteractingMobile()) npc.setMobileInteraction(null);
    } else {
      // On their way they look where they go; when they are there, at you.
      const look = walks ? null : player;
      if (npc.getInteractingMobile() !== look) npc.setMobileInteraction(look);
      // Someone who runs is followed by running, also by the slow ones.
      if (far(tileOf(npc), here) > LEFT_BEHIND || member.still >= STUCK_TICKS && far(tileOf(npc), here) > 3) member.away = true;
    }
    if (now.at || walks || !member.spot || !member.wish || member.away || member.follows !== true) {
      const { from, wish } = now.at ? { from: now.at, wish: { x: now.at.x + AROUND[n % AROUND.length][0], y: now.at.y + AROUND[n % AROUND.length][1] } } : behind(player, member), key = `${wish.x},${wish.y}`;
      if (member.wish !== key) { member.wish = key; member.spot = freeNear(npc, from, wish, takenBy(player, member)); }
      member.follows = !now.at;
    }
    // Only water there: it waits on the shore.
    if (!member.spot) return;
    if (member.away) { member.away = false; return lift(npc, member.spot, member); }
    go(company, member, member.spot, now.at ? undefined : true, walks ? Math.max(1, Math.min(2, pace)) : 1);
  });
}

function lift(npc, place, member) {
  npc.moveTo(new core.Location(place.x, place.y, place.z));
  Object.assign(member, { goal: null, still: 0, last: null });
}

function step(player, company, claimed) {
  const { order: now } = company;
  // No way there: they stay as near as they could get.
  if (company.lost) {
    player.sendMessage(`Your ${nameOf(company)} can't find a way there.`);
    return void order(company, { kind: "hold", at: tileOf(alive(company)[0].npc) });
  }
  if (now.kind === "attack" && !victimOf(player, company)) order(company, now.then ?? rest(player, company));
  if (JOBS[now.kind]) {
    if (!JOBS[now.kind](player, company, claimed)) order(company, now.then ?? rest(player, company));
    return;
  }
  const target = victimOf(player, company), busy = new Set(target ? fighters(player, company, target) : NONE);
  // Who follows doesn't fight on where its owner has left.
  if (company.order.kind === "follow") for (const member of busy) if (far(tileOf(member.npc), tileOf(player)) > LEASH) busy.delete(member);
  for (const member of busy) fight(player, company, member, target, claimed);
  idle(player, company, busy);
}

/** The time and the points, as a familiar's. False when the company left. */
function age(player, company) {
  const { row } = company, manager = player.getSkillManager();
  company.ticks--;
  company.drained += (row.level - row.points + 1) / row.ticks;
  if (company.drained > 1 && company.ticks > 0) {
    company.drained--;
    manager.setCurrentLevel(skill, Math.max(0, manager.getCurrentLevel(skill) - 1), true);
  }
  if (company.ticks % SAVE_TICKS === 0) {
    company.points = Math.min(FULL_SPECIAL, company.points + 15);
    save(player);
  }
  if (company.ticks <= 0) return leave(player, company, `${RED}The time of your ${nameOf(company)} is over.`), false;
  if (company.ticks === 100) player.sendMessage(`${RED}Your ${nameOf(company)} leave in 1 minute.`);
  return true;
}

function tick(player) {
  const mine = of(player);
  if (!mine.length || player.getHitpoints() <= 0) return;
  now = core.World.getProcessCycle();
  follow(player);
  const claimed = new Set();
  for (const company of [...mine]) {
    if (!age(player, company)) continue;
    const here = tileOf(player), members = alive(company);
    if (company.members.some((member) => !member.dying && !member.npc) && hasLand(player)) bring(player, company, true);
    if (!members.length) continue;
    members.forEach(setOptions);
    // Who follows and is left behind comes at once, and so does everyone when their owner goes in or out of a place of its own.
    const outside = members.some(({ npc }) => (npc.getPrivateArea?.() ?? null) !== areaOf(player));
    if (outside || company.order.kind === "follow" && Math.min(...members.map(({ npc }) => far(tileOf(npc), here))) > LEASH) {
      // Over water there is no place for them: they wait where they are until there is land under their owner.
      if (!hasLand(player)) continue;
      if (company.order.kind !== "follow") order(company, FOLLOW);
      bring(player, company);
      continue;
    }
    if (company.row.company.grows) JOBS.grow(player, company);
    const { trait } = company.row.company;
    if (HELPS[trait?.kind] && now % trait.ticks === 0) HELPS[trait.kind](player, trait);
    if (members.every(({ npc }) => npc.isRegistered())) step(player, company, claimed);
  }
}

function start(pluginApi) {
  api = pluginApi;
  core = api.core;
  skill = summoning(core);
  setCombatLevels();
  api.persistAttribute(SAVED_ATTRIBUTE, null);
  api.onNpcBeforeDeath((event) => {
    if (!memberOf(event.npc)) return;
    event.preventDeath = true;
    die(event.npc);
  });
  api.onNpcHitModify(takenBySkin);
  api.onPlayerProcess(({ player }) => tick(player));
  // The world goes on where they are, also without a player near.
  api.onCustomEvent("world:collect-lookouts", collectLookouts);
  api.onPlayerLogin(({ player }) => {
    for (const saved of player.getAttribute(SAVED_ATTRIBUTE) ?? NONE) {
      const row = COMPANIES.find(({ company }) => company.key === saved.key);
      if (row && saved.members?.length) add(player, row, { ...saved, items: Items.restoreAll(player, saved.items) });
    }
  });
  api.onPlayerLogout(({ player }) => {
    if (!out.has(player)) return;
    save(player);
    for (const company of of(player)) for (const { npc } of company.members) if (npc) Familiars.remove(npc);
    out.delete(player);
  });
  api.onPlayerDeath(({ player }) => { for (const company of [...of(player)]) leave(player, company, `Your ${nameOf(company)} leave.`); });
}

/** For the tests: the parts of the server that the plain functions read. */
const useCoreForTest = (part) => { core = part; };

/** For the tests: a company without NPCs in the world. */
function restoreForTest(player, row, saved) {
  if (!out.has(player)) out.set(player, []);
  const company = companyOf(row, saved);
  out.get(player).push(company);
  return company;
}

module.exports = {
  COMPANIES, SAVED_ATTRIBUTE, LEVELS, placeBehind, HANDS, CHEST, LEASH, SIGHT, eyesOf, around, rest, GUARD_REACH, callBack, JOBS, DOES, FULL_SPECIAL, start, of, alive, dressOf, held, roomFor, stacks, nameOf, tileOf, far, limitFor, memberOf, summon, dismiss, order, call, statsOf, lookOf, give, boostOf, MOST_LEVEL, WORK_LEASH, across, isFree, areaOf, go, at, beside, STUCK_TICKS,
  mayFight, refusal, victimOf, attackers, freeNear, effectOf, save, restoreForTest, useCoreForTest, animation, cycle: () => now,
};

function collectLookouts({ places }) {
  for (const player of out.keys()) places.push(...eyesOf(player));
}
