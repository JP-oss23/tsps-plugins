"use strict";

// Fighting from the air: the rider with bow or spell, the dragon with its breath. And the special moves: a breath that draws a line of
// fire or ice over the ground (fire and frost dragon, only in the air), and one from each of three heads (King Black Dragon, also on land).

const Familiars = require("../Game.js").summoning("Familiars");
const { number } = require("../Game.js").summoning("Data");
const Flight = require("./Flight.Mounts.js");

const WALL = "mounts:wall", THREE_BREATHS = "mounts:three-breaths", ROCK = "mounts:rock";
/** How far the dragon's own attack from the air goes. */
const RANGE = 8;
/** The line: how far away its middle can be, how many tiles it has before and behind that, how near the dragon it starts. */
const WALL_RANGE = 10, WALL_SIDE = 4, NEAREST = 2.5;
/** The special breath (animation dragon-wall) is a stream of short pieces. In client cycles: the first, the time between two, how many on a tile, and their flight. */
const FIRST = 18, NEXT = 3, PIECES = 3, FLIGHT = 6, FLIGHT_TILE = 2;
/** Ticks after the breath starts that its middle lands. */
const WALL_AFTER = 3;
/** It turns to its target first, but no longer than this. */
const TURN_TICKS = 6;
/** It attacks when it looks this near to its target, out of 2048. The rest it turns while the shot is in the air. */
const AIMED = 200;
/** Ticks that a special move takes, in which it looks at that target and does nothing else. */
const SPECIAL_TICKS = 5;
/** Ticks from the start of the eagle's special animation until it lets go of the rock, and how that falls, in client cycles. */
const APPEARS = 2, FALL = 30, FALL_TILE = 4;
/** Fire on the ground hurts every other tick. */
const BURN_EVERY = 2;
const VIEW = 32;
/** The rider keeps this distance to what they chase. */
const KEEP = 5;

let api = null, core = null;

const alive = (mob) => mob?.isRegistered?.() && mob.getHitpoints() > 0 && !mob.isUntargetable();
const multi = (location) => core.Wilderness.isMulti(location.getX(), location.getY(), location.getZ());
const distance = (player, mob) => core.CombatPosition.edgeDistance(player, mob);
/** Their tile in the world. Who flies has another one, on a deck far from here. */
const under = (mob) => Flight.root(mob);
const inAir = (mob) => Flight.of(mob) !== null;

/** A monster that the rider may hurt: no familiars, no one else's, nothing without Attack. */
function prey(player, mob) {
  if (!alive(mob) || !mob.isNpc()) return false;
  const owner = mob.getOwner?.();
  return (!owner || owner === player && !Familiars.byNpc.has(mob.getId())) && core.NpcDefinition.forId(mob.getId())?.isAttackable?.() === true;
}

const animate = (npc, animation) => npc.performAnimation(new core.Animation(number(animation)));

/** The height of a shot says to the client which head breathes: this for the middle one, one less or more for those beside it (Flight.ts of the client plugin). */
const HEAD_HEIGHT = 20;

/** A ball from the dragon in the air to its target; returns the ticks until it is there. */
function spit(player, flight, target, projectile, side = 0) {
  const far = distance(player, target);
  new core.Projectile(head(flight), under(target), target, number(projectile), 40, 55 + far * 8, HEAD_HEIGHT + side, 36, null).withSource(flight.npc).sendProjectile();
  return 2 + Math.floor(far / 3);
}

/** The tile under the dragon's head. The client plugin puts the shot in its mouth: it knows by `withSource` whose it is, and by its height of which head. */
function head({ boat }) {
  const way = boat.angle * Math.PI / 1024, ahead = 300, x = boat.fineX - Math.sin(way) * ahead, y = boat.fineY - Math.cos(way) * ahead;
  return new core.Location(Math.floor(x / Flight.TILE), Math.floor(y / Flight.TILE), 0);
}

/** Does something once the dragon looks at its target. */
function facing(player, flight, target, action, ticks = TURN_TICKS) {
  if (Flight.of(player) !== flight || flight.down || flight.falls) return;
  if (Flight.offAim(player, target) <= AIMED || ticks === 0) return action();
  Familiars.later(1, () => facing(player, flight, target, action, ticks - 1));
}

/** The dragon joins its rider's fight. It and its rider count as one, so it does that outside multicombat areas too. */
function fight(player, flight) {
  if (flight.falls) return;
  const now = core.World.getProcessCycle(), { aim } = flight;
  // A special move goes first, whoever else the rider attacks.
  if (aim && now < aim.until) {
    if (aim.target.isRegistered() && !flight.to) Flight.lookAt(player, aim.target);
    return;
  }
  const combat = player.getCombat(), rival = combat.getTarget();
  const target = [rival, combat.getAttacker?.()].find((mob) => mob && (prey(player, mob) || mob.isPlayer() && multi(under(mob)) && multi(under(player)) && foe(player, mob)));
  // It looks at who its rider fights, also where it may not join in: another player outside multicombat areas.
  const seen = target ?? (rival?.isPlayer() && foe(player, rival) ? rival : null);
  if (seen && !flight.to && distance(player, seen) <= RANGE + 2) Flight.lookAt(player, seen);
  if (!target || distance(player, target) > RANGE + 2) return;
  if (now < flight.nextAttack || Flight.offAim(player, target) > AIMED || distance(player, target) > RANGE) return;
  const { attack } = Familiars.of(player).row;
  flight.nextAttack = now + attack.speed;
  animate(flight.npc, flight.mount.breathe);
  Familiars.hit(player, target, attack.max, spit(player, flight, target, attack.projectile));
}

/** The tiles of the line, near to far: away from (fineX, fineY), with the target in the middle, in single tiles. */
function wallTiles({ fineX, fineY, angle }, target) {
  const { TILE } = Flight, size = target.getSize() >> 1, x = under(target).getX() + size, y = under(target).getY() + size;
  const fromX = fineX / TILE - 0.5, fromY = fineY / TILE - 0.5, way = angle * Math.PI / 1024;
  let dx = x - fromX, dy = y - fromY;
  if (Math.hypot(dx, dy) < 1) { dx = -Math.sin(way); dy = -Math.cos(way); }
  const step = Math.max(Math.abs(dx), Math.abs(dy)), far = Math.hypot(dx, dy), tiles = [];
  for (let i = -WALL_SIDE; i <= WALL_SIDE; i++) {
    const tile = [Math.round(x + dx / step * i), Math.round(y + dy / step * i)];
    if (i === 0 || ((tile[0] - fromX) * dx + (tile[1] - fromY) * dy) / far >= NEAREST) tiles.push(tile);
  }
  return tiles;
}

const stands = (mob, tiles) => {
  const at = under(mob), size = mob.getSize();
  return at.getZ() === 0 && tiles.some(([x, y]) => x >= at.getX() && x < at.getX() + size && y >= at.getY() && y < at.getY() + size);
};

/** A player that this player may fight where they are now. */
const foe = (player, other) => other && other !== player && alive(other) && core.CombatFactory.canAttackPermission(player, other) === core.CanAttackResponse.CAN_ATTACK;

/** A monster that fights another player: outside multicombat areas that is their fight. */
const taken = (player, mob) => [mob.getCombat().getTarget?.(), mob.getCombat().getAttacker?.()].some((other) => other?.isPlayer?.() && other !== player);

/** Whether something went from one side of the wall to the other since the tick before: who runs or goes slantwise never stands on it. */
function crossed(before, mob, tiles) {
  if (!before || under(mob).getZ() !== 0) return false;
  const [x, y] = tiles[0], [toX, toY] = tiles[tiles.length - 1], dx = toX - x, dy = toY - y, long = dx * dx + dy * dy;
  if (!long) return false;
  const now = [under(mob).getX(), under(mob).getY()], side = ([a, b]) => (a - x) * dy - (b - y) * dx, along = ([a, b]) => ((a - x) * dx + (b - y) * dy) / long;
  if (Math.max(Math.abs(now[0] - before[0]), Math.abs(now[1] - before[1])) > 2 || side(before) * side(now) >= 0) return false;
  const middle = (along(before) + along(now)) / 2;
  return middle >= 0 && middle <= 1;
}

/** Who the wall reaches: every monster on its tiles, wherever that is. Players all in a multicombat area, and only the target elsewhere. Nobody who flies: it is on the ground. */
function victims(player, target, tiles, was) {
  if (!tiles.length) return [];
  const [x, y] = tiles[tiles.length >> 1], centre = new core.Location(x, y, 0), all = multi(centre);
  const reached = (mob) => {
    const before = was.get(mob);
    was.set(mob, [under(mob).getX(), under(mob).getY()]);
    return !inAir(mob) && (stands(mob, tiles) || crossed(before, mob, tiles));
  };
  return [
    ...core.World.getNpcsNear(centre, 2 * WALL_SIDE, null).filter((mob) => prey(player, mob) && reached(mob) && (all || mob === target || !taken(player, mob))),
    ...(all ? [...core.World.getPlayers()] : [target]).filter((other) => other?.isPlayer?.() && reached(other) && foe(player, other)),
  ];
}

/** The breath draws the line, piece by piece. Then it stays for some ticks: fire burns who stands in it, ice holds who touches it. */
function draw(player, flight, target, special) {
  const { World, Location, Graphic, Projectile, RegionManager, CombatFactory } = core, { boat, npc } = flight, from = head(flight);
  // It comes down where the target is now, also when that is dead by then. Nothing on water.
  const tiles = wallTiles(boat, target).filter(([x, y]) => stands(target, [[x, y]]) || !RegionManager.isWater(new Location(x, y, 0)));
  const middle = new Location(...tiles[tiles.length >> 1], 0), lands = [];
  animate(npc, special.animation);
  tiles.forEach(([x, y], i) => {
    const flies = FLIGHT + Math.round(Math.hypot(x - from.getX(), y - from.getY()) * FLIGHT_TILE);
    for (let piece = 0; piece < PIECES; piece++) {
      const starts = FIRST + (i * PIECES + piece) * NEXT;
      lands[i] ??= starts + flies;
      new Projectile(from, new Location(x, y, 0), null, number(special.breath), starts, starts + flies, HEAD_HEIGHT, 0, null).withSource(npc).sendProjectile();
    }
  });
  // Who flies stands on a deck far from here, so what they see is measured from the ground under them.
  const show = () => World.forEachNetworkPlayer((viewer) => {
    if (viewer.getPrivateArea?.() && !Flight.of(viewer) || !Flight.root(viewer).isWithinDistance(middle, VIEW)) return;
    tiles.forEach(([x, y], i) => viewer.getPacketSender().sendGraphic(Graphic.delayed(number(special.tiles), lands[i]), new Location(x, y, 0)));
  });
  // Whoever stands in it or walks through it is hurt at once, and by fire again every BURN_EVERY ticks. Ice holds each of them once.
  const next = new Map(), was = new Map();
  const touch = (tick) => {
    for (const mob of victims(player, target, tiles, was)) {
      if (tick < (next.get(mob) ?? 0)) continue;
      next.set(mob, special.bind ? Infinity : tick + BURN_EVERY);
      const [least, max] = tick === 0 ? [special.least, special.max] : special.after;
      Familiars.hit(player, mob, max, 1, null, least);
      if (!special.bind) continue;
      CombatFactory.freezeTicks(mob, special.bind, undefined, player, "ice");
      mob.performGraphic(new Graphic(number(special.bound)));
    }
  };
  for (let tick = 0; tick < special.lasts; tick += special.tileTicks) tick ? Familiars.later(tick, show) : show();
  for (let tick = 0; tick <= special.lasts; tick++) Familiars.later(WALL_AFTER + tick, () => {
    if (player.isRegistered()) touch(tick);
  });
}

const onlyInTheAir = (player) => `The ${Flight.called(player)} only does this in the air. Press Fly in its tab.`;
const tooFar = (player) => `That is too far away for the ${Flight.called(player)}.`;

function wall(event, special, flight, target) {
  const { player } = event;
  if (!flight) return onlyInTheAir(player);
  if (!prey(player, target) && !(target.isPlayer() && foe(player, target))) return "Your familiar can't fight that.";
  if (distance(player, target) > WALL_RANGE) return tooFar(player);
  Familiars.later(1, () => facing(player, flight, target, () => { if (target.isRegistered() && Flight.of(player) === flight) draw(player, flight, target, special); }));
  return null;
}

/** One breath from every head, one after the other. */
function threeBreaths(event, special, flight, target) {
  const { player, familiar } = event, near = () => distance(player, target) <= WALL_RANGE;
  // As the other special moves it also works on monsters outside multicombat areas.
  const may = () => prey(player, target) || (flight ? target.isPlayer() && foe(player, target) : Familiars.mayFight(player, target));
  if (!may()) return "Your familiar can't fight that.";
  if (!near()) return tooFar(player);
  if (!flight) Familiars.setOn(player, target);
  const breaths = () => { for (let i = 0; i < special.times; i++) i ? Familiars.later(i * special.every, () => breath(i)) : breath(i); };
  const breath = (i) => {
    if (Familiars.of(player) !== familiar || Flight.of(player) !== flight || !alive(target) || !near() || !may()) return;
    const npc = flight ? flight.npc : familiar.npc;
    if (i === 0) animate(npc, flight ? special.airAnimation : special.animation);
    if (!flight) npc.setPositionToFace?.(under(target));
    Familiars.hit(player, target, special.max, flight ? spit(player, flight, target, special.projectile, i - 1) : 1 + Familiars.shoot(npc, target, special.projectile, HEAD_HEIGHT + i - 1), null, special.least);
  };
  Familiars.later(1, flight ? () => facing(player, flight, target, breaths) : breaths);
  return null;
}

/** A big rock appears in the claws and falls on one target. */
function rock(event, special, flight, target) {
  const { player } = event;
  if (!flight) return onlyInTheAir(player);
  if (!prey(player, target) && !(target.isPlayer() && foe(player, target))) return "Your familiar can't fight that.";
  if (distance(player, target) > WALL_RANGE) return tooFar(player);
  const ready = () => alive(target) && Flight.of(player) === flight;
  Familiars.later(1, () => facing(player, flight, target, () => {
    if (!ready()) return;
    animate(flight.npc, special.animation);
    flight.npc.performGraphic(new core.Graphic(number(special.held)));
    Familiars.later(APPEARS, () => {
      if (!ready()) return;
      const { boat } = flight, far = distance(player, target), lands = FALL + far * FALL_TILE;
      new core.Projectile(new core.Location(boat.tileX, boat.tileY, 0), under(target), target, number(special.projectile), 0, lands, 0, 20, null).withSource(flight.npc).sendProjectile();
      const ticks = core.Projectile.ticksToLand(lands);
      Familiars.hit(player, target, special.max, ticks, null, special.least);
      Familiars.later(ticks, () => { if (target.isRegistered()) target.performGraphic(new core.Graphic(number(special.breaks))); });
    });
  }));
  return null;
}

function specialMove(event) {
  const { special } = event.familiar.row, move = { [WALL]: wall, [THREE_BREATHS]: threeBreaths, [ROCK]: rock }[special.kind];
  if (!move) return;
  const { player } = event, flight = Flight.of(player), target = event.target ?? player.getCombat().getTarget() ?? flight?.prey;
  const no = flight && (flight.low > 0 || flight.down) ? `The ${Flight.called(player)} flies too low.`
    : !target && (flight || special.kind === THREE_BREATHS) ? "Use the Cast button in your familiar's tab on a target."
    : special.kind !== THREE_BREATHS && target && inAir(target) ? "That only works on a target on the ground."
    : move(event, special, flight, target);
  if (no) {
    event.refused = true;
    return player.sendMessage(no);
  }
  event.done = true;
  if (!flight) return;
  flight.to = null;
  flight.speed = 0;
  Flight.lookAt(player, target);
  flight.aim = { target, until: core.World.getProcessCycle() + TURN_TICKS + SPECIAL_TICKS };
  flight.nextAttack = flight.aim.until;
}

/** A fight between the sky and the ground: bows and spells both ways, no swords. Against players the rules of the Wilderness decide, for the ground below. */
function canAttack(event) {
  const { attacker, target, method } = event, rider = attacker?.isPlayer?.() && Flight.of(attacker) ? attacker : target?.isPlayer?.() && Flight.of(target) ? target : null;
  if (!rider) return;
  const melee = method?.type?.() === core.CombatType.MELEE;
  if (!melee && attacker.isPlayer() && target.isPlayer()) {
    const request = { rules: null };
    api.emitCustomEvent("wilderness:rules", request);
    event.allow = request.rules?.canAttack(attacker, target) === true;
    return;
  }
  event.allow = !melee && (rider === attacker ? prey(rider, target) : attacker.isNpc());
  if (melee && attacker.isPlayer() && rider === target) event.message = "I can't reach that!";
  if (!event.allow && rider === attacker) event.message = melee ? "I can't reach that from up here!" : "You can't attack that from up here.";
}

/** Attack on a player too far away: the dragon flies there first. The server has set the target already and would drop it with a message. */
function attackPlayer({ player, target }) {
  const flight = Flight.of(player);
  if (!flight || flight.down || !foe(player, target)) return;
  const method = core.CombatFactory.getMethod(player);
  flight.to = null;
  flight.prey = null;
  if (method.type() === core.CombatType.MELEE || core.CombatRange.canReach(player, method, target)) return;
  player.getCombat().reset();
  flight.prey = target;
}

/** Attack on a monster too far away: the dragon flies there first. */
function attackOption(event) {
  const { player, npc } = event, flight = Flight.of(player);
  if (!flight || flight.down || !prey(player, npc)) return;
  const method = core.CombatFactory.getMethod(player);
  flight.prey = null;
  if (method.type() === core.CombatType.MELEE || core.CombatRange.canReach(player, method, npc)) { flight.to = null; return; }
  event.handled = true;
  flight.prey = npc;
}

/** One tick of a chase: closer, until the rider can shoot. */
function chase(player, flight) {
  const { prey: mob } = flight;
  if (!prey(player, mob) && !(mob.isPlayer() && foe(player, mob)) || distance(player, mob) > 30) { flight.prey = null; return; }
  if (core.CombatRange.canReach(player, core.CombatFactory.getMethod(player), mob)) {
    flight.prey = null;
    flight.to = null;
    return player.getCombat().attack(mob);
  }
  const { boat } = flight, half = mob.getSize() * Flight.TILE / 2, at = Flight.root(mob), x = at.getX() * Flight.TILE + half, y = at.getY() * Flight.TILE + half;
  const dx = boat.fineX - x, dy = boat.fineY - y, far = Math.hypot(dx, dy) || 1, keep = Math.min(far - Flight.TILE, KEEP * Flight.TILE);
  flight.to = keep > Flight.TILE ? [Math.round(x + dx / far * keep), Math.round(y + dy / far * keep)] : [x, y];
}

function start(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.onCustomEvent("summoning:special", specialMove);
  api.onCustomEvent("summoning:familiar-tick", ({ player }) => {
    const flight = Flight.of(player);
    if (!flight || flight.low > 0 || flight.down) return;
    // A player who is too far away: a walk is no use on a deck, so the dragon goes there.
    const target = player.getCombat().getTarget() ?? flight.rival;
    flight.rival = player.getCombat().getTarget();
    if (!flight.prey && !flight.to && target?.isPlayer() && core.CombatFactory.getMethod(player).type() !== core.CombatType.MELEE && !core.CombatRange.canReach(player, core.CombatFactory.getMethod(player), target)) flight.prey = target;
    if (flight.prey) chase(player, flight);
    fight(player, flight);
  });
  api.onCanAttack(canAttack);
  api.onNpcAttackOption(attackOption);
  api.onPlayerAttack(attackPlayer);
}

module.exports = { crossed, start, wallTiles, WALL_SIDE };
