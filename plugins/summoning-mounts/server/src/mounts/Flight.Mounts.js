"use strict";

// Flying. The dragon in the air is a world entity as Sailing's boats are: a small empty deck with the dragon on it and the rider on its
// back. Which dragons do this and how they look is the `mount` of their row (familiars.json). This file moves it, ground by ground tile; how high it flies is worked out by the Summoning client plugin (Client.js),
// so nobody takes off before that is there.

const Familiars = require("../Game.js").summoning("Familiars");
const { number } = require("../Game.js").summoning("Data");
const Companion = require("../Game.js").summoning("Companion");

/** What the client knows our world entities by (Client.js sends it). The server has no type with this number. */
const CONFIG = 60000;
/** An empty piece of the map, for the deck. */
const TEMPLATE = [184, 576];
/** The deck: the rider's tile, and the south-west tile of the dragon, whose middle is under the rider. */
const SEAT = 4, CORNER = 2, CENTRE = SEAT * 128 + 64;
const TILE = 128;
/** The fastest it goes and what it gains in a tick, and the most it turns on its way and to a target, in 1/128 tile and 1/2048 turn. */
const SPEED = 384, GAIN = 96, TURN = 256, AIM_TURN = 512;
/** Closer to its place than this it glides straight to it. */
const GLIDE = 224;
/** Ticks before the dragon on the ground makes place for the one that flies, before you climb on, before it takes off with you (as long as climb-on), that it sinks before you climb off, and that climb-off takes. */
const SWAP_TICKS = 3, BOARD_TICKS = 5, RISE_TICKS = 4, DROP_TICKS = 4, OFF_TICKS = 3;
/** You climb on and off at its left side, this many tiles from its middle: where climb-on starts and climb-off ends. */
const BESIDE = 2;
/** It looks this far around itself for a place to land. */
const LAND_RANGE = 6;
/** The farthest click it listens to, as far as someone on it can see. */
const FARTHEST = 104;
/** Ticks from the hit that kills a rider until their mount stands beside them; the death animation starts in between. */
const TUMBLE_TICKS = 5, TUMBLE = "summoning-mounts:animations/tumble";
/** Ticks that a fall takes, with the one it starts in; the part of their highest hitpoints that it costs who falls, at least and at most; and how they get up. */
const FALL_TICKS = 3, HURT = [0.4, 0.7], GET_UP = 534;
/** A hit at somebody in the air lands on their mount this often. */
const SHARE = 0.5;
const LAND_ATTRIBUTE = "mounts:land";
const BLOCKED = "won't fly there.", WARNING = "<col=ff0000>You are above the Wilderness: other players can attack you here.";

const flights = new Map(), boarding = new Map();
let api = null, core = null;
/** The player that this file moves itself, so it isn't taken for a teleport. */
let moving = null;

const of = (player) => flights.get(player) ?? null;
/** The ground under someone who flies, or null: the rules of the Wilderness ask for it (Start.js). */
const ground = (mobile) => { const boat = flights.get(mobile)?.boat; return boat ? new core.Location(boat.tileX, boat.tileY, 0) : null; };
const root = (mobile) => core?.BoatManager.rootLocation(mobile) ?? mobile.getLocation();
const middle = (tile) => tile * TILE + TILE / 2;

const settings = new Map();

/** What the map says about a ground tile (4: under a roof), or null where the world ends. */
function tileOf(x, y) {
  const region = (x >> 6) << 8 | y >> 6;
  if (!settings.has(region)) settings.set(region, core.readTemplateRegion(region)?.settings ?? null);
  const tiles = settings.get(region);
  return tiles && tiles[(x & 63) << 6 | y & 63];
}

/** Why it doesn't fly over a tile, or null. */
function refusalAt(x, y) {
  return y >= 6400 || tileOf(x, y) === null ? BLOCKED : null;
}

/** Whether someone can stand on this ground tile in the open air. */
function canLand(x, y) {
  const { RegionManager, Location } = core, tile = new Location(x, y, 0);
  return refusalAt(x, y) === null && (tileOf(x, y) & 4) === 0 && !RegionManager.isWater(tile) && !RegionManager.blocked(tile, null);
}

/** Which of the row's buttons the familiar tab shows. */
const FLY = 0, LAND = 1;

function nearestLanding(x, y, range = LAND_RANGE, fits = () => true) {
  let best = null, least = Infinity;
  for (let dx = -range; dx <= range; dx++) for (let dy = -range; dy <= range; dy++) {
    const distance = dx * dx + dy * dy;
    if (distance < least && canLand(x + dx, y + dy) && fits({ x: x + dx, y: y + dy })) { best = { x: x + dx, y: y + dy }; least = distance; }
  }
  return best;
}

/** What its rider calls it. */
const called = (player) => Familiars.of(player)?.row.mount?.called ?? "dragon";

/** Why this player can't take off here, or null. */
function refusal(player) {
  const at = player.getLocation();
  if (of(player) || boarding.has(player)) return "You are flying already.";
  if (player.getHitpoints() <= 0 || !player.getMovementQueue().getMobility().canMove()) return "You can't get on right now.";
  const missing = Companion.refusal(player);
  if (missing) return missing;
  if (core.BoatManager.getBoatAboard(player)) return "There is no room to take off on a boat.";
  if (player.getPrivateArea?.()) return `The ${called(player)} can't fly in here.`;
  if (at.getZ() !== 0 || at.getY() >= 6400 || (tileOf(at.getX(), at.getY()) ?? 4) & 4) return `The ${called(player)} needs open sky to take off.`;
  return canLand(at.getX(), at.getY()) ? null : `The ${called(player)} can't take off from here.`;
}

const spec = () => ({
  type: "mounts:dragon", configId: CONFIG, templateChunkX: TEMPLATE[0], templateChunkY: TEMPLATE[1], sizeX: 8, sizeZ: 8,
  hull: { offsetX: 0, offsetY: 0, width: TILE, length: TILE }, deckCentreX: CENTRE, deckCentreY: CENTRE, deckLevel: 0,
  walkableDeck: [{ x: SEAT, y: SEAT }], boardingTile: { x: SEAT, y: SEAT }, locs: [], syncLocs: [],
});

function move(player, to) {
  moving = player;
  try { player.moveTo(to); } finally { moving = null; }
}

/** The rider's pose, with their weapon as they hold it on the ground. */
const sit = (player, pose) => core.setSeatedPose(player, pose === null ? null : number(pose));

function takeOff(player) {
  const { BoatManager, NPC, World, Location } = core, familiar = Familiars.of(player), mount = familiar.row.mount, at = player.getLocation().clone();
  // It starts where it stood, looking at you as it did. Then it comes beside you and turns its left side to you.
  const half = familiar.npc.getSize() * TILE / 2, from = familiar.npc.getLocation(), beast = [from.getX() * TILE + half, from.getY() * TILE + half];
  const near = from.getZ() === 0 && from.isWithinDistance(at, 8), start = near ? beast : [middle(at.getX()), middle(at.getY())];
  const dx = start[0] - middle(at.getX()), dy = start[1] - middle(at.getY()), far = Math.hypot(dx, dy), [wayX, wayY] = far ? [dx / far, dy / far] : [1, 0];
  const boat = BoatManager.spawnStatic(player.getIndex(), spec(), { fineX: start[0], fineY: start[1], level: 0, angle: angleTo(-wayX, -wayY) });
  if (!boat) return player.sendMessage("The sky is too busy right now.");
  const deck = BoatManager.getDeck(boat), npc = NPC.create(number(mount.flying), new Location(boat.deckBaseX + CORNER, boat.deckBaseY + CORNER, 0));
  npc.setOwner(player);
  npc.setUntargetable(true);
  npc.setFlag("interaction:keep");
  npc.setFlag("combat:no-retaliate");
  npc.setNpcTransformationId(number(mount.low));
  if (!World.getNpcs().add(npc)) World.getAddNPCQueue().push(npc);
  npc.setMaxHitpoints(familiar.npc.getMaxHitpoints());
  npc.setHitpoints(familiar.npc.getHitpoints());
  deck.enter(npc);
  // The dragon goes ahead: by the time you are on it, the client has loaded its deck and you don't disappear for a moment.
  boarding.set(player, { player, boat, x: Math.round(middle(at.getX()) + wayX * BESIDE * TILE), y: Math.round(middle(at.getY()) + wayY * BESIDE * TILE), angle: (angleTo(wayX, wayY) - 512) & 2047 });
  player.getMovementQueue().reset();
  player.setMobileInteraction(null);
  player.setPositionToFace(new Location(at.getX() + Math.round(wayX * BESIDE), at.getY() + Math.round(wayY * BESIDE), 0));
  // The client keeps the second dragon out of sight until the first is gone (Flight.ts of the client plugin), so it has time to load.
  Familiars.later(SWAP_TICKS, () => { if (Familiars.of(player) === familiar && !familiar.away) Familiars.away(player, npc); });
  Familiars.later(BOARD_TICKS, () => {
    boarding.delete(player);
    const ours = Familiars.of(player) === familiar && familiar.npc === npc && !familiar.dying, no = refusal(player);
    if (player.isRegistered() && ours && !no && player.getLocation().isWithinDistance(at, 3)) return board(player, boat, npc);
    deck.leave(npc, false);
    if (ours && player.isRegistered()) {
      if (no && player.getHitpoints() > 0) player.sendMessage(no);
      Familiars.comeBack(player);
    } else Familiars.remove(npc);
    BoatManager.dispose(boat);
  });
}

function board(player, boat, npc) {
  const { BoatManager, Location } = core, at = player.getLocation();
  player.getCombat().reset();
  player.getMovementQueue().reset();
  const flight = { player, boat, npc, mount: Familiars.of(player).row.mount, land: { x: at.getX(), y: at.getY() }, speed: 0, to: null, face: null, prey: null, aim: null, down: null, landed: null, falls: null, low: RISE_TICKS, nextAttack: 0, over: false, attackable: core.Wilderness.isInLocation(at) };
  flights.set(player, flight);
  player.setAttribute(LAND_ATTRIBUTE, flight.land);
  BoatManager.getDeck(boat).enter(player);
  move(player, new Location(boat.deckBaseX + SEAT, boat.deckBaseY + SEAT, 0));
  sit(player, flight.mount.ride);
  player.performAnimation(new core.Animation(number(flight.mount.on)));
  Familiars.of(player).button = LAND;
  lookAhead(flight);
  player.sendMessage(`Click where you want to fly to. To land, press Land in the familiar tab or right-click the ${called(player)}.`);
}

/** The rider looks where the dragon looks: the bow of the deck, which is south. */
function lookAhead({ player, boat }) {
  player.setMobileInteraction(null);
  player.setPositionToFace(new core.Location(boat.deckBaseX + SEAT, boat.deckBaseY + SEAT - 1, 0));
}

/** The way from here to there, out of 2048: 0 is south, 512 west. */
const FACES = ["SOUTH", "WEST", "NORTH", "EAST"];
const angleTo = (dx, dy) => dx || dy ? Math.round(Math.atan2(-dx, -dy) * 1024 / Math.PI) & 2047 : 0;
const turnTo = (from, to) => ((to - from + 3072) & 2047) - 1024;

/** How a dragon of this size can stand with its middle on `spot` and its rider beside its left: { angle, corner: its south-west tile, tile }. It turns as little as possible. Null without room. */
function climbOff(spot, size, angle) {
  const ways = [[0, 1, 0], [512, 0, -1], [1024, -1, 0], [1536, 0, 1]].sort((a, b) => Math.abs(turnTo(angle, a[0])) - Math.abs(turnTo(angle, b[0])));
  for (const [way, x, y] of ways) {
    const tile = { x: spot.x + x * BESIDE, y: spot.y + y * BESIDE }, half = size >> 1, along = (side) => (side > 0 ? BESIDE - size : side < 0 ? 1 - BESIDE : -half);
    const corner = { x: spot.x + along(x), y: spot.y + along(y) };
    let free = canLand(tile.x, tile.y);
    for (let i = 0; i < size * size && free; i++) free = canLand(corner.x + i % size, corner.y + Math.floor(i / size));
    if (free) return { angle: way, corner, tile };
  }
  return null;
}

/** Where a dragon of this size stands that came down on `spot` (its south-west tile), and where its rider steps off when they can't climb off, on its left or right if possible. Null without room. */
function stepOff(spot, size, angle) {
  const corner = { x: spot.x - (size >> 1), y: spot.y - (size >> 1) };
  for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) if (!canLand(corner.x + x, corner.y + y)) return null;
  const sides = [];
  for (let x = -1; x <= size; x++) for (let y = -1; y <= size; y++) {
    if (x >= 0 && x < size && y >= 0 && y < size) continue;
    const tile = { x: corner.x + x, y: corner.y + y }, ahead = Math.abs(Math.cos((angleTo(x + 0.5 - size / 2, y + 0.5 - size / 2) - angle) * Math.PI / 1024));
    if (canLand(tile.x, tile.y)) sides.push([ahead, tile]);
  }
  return sides.length ? { corner, tile: sides.sort((a, b) => a[0] - b[0])[0][1] } : null;
}

/** Ends the flight. The rider goes to `tile`, or stays where something else moved them (null). */
function end(player, tile) {
  const flight = of(player);
  if (!flight) return;
  const { BoatManager, Location } = core, { boat } = flight;
  flights.delete(player);
  if (flight.over && !tile) wildernessRules()?.postLeave(player, false);
  const familiar = Familiars.of(player);
  if (familiar) familiar.button = FLY;
  player.setAttribute(LAND_ATTRIBUTE, null);
  BoatManager.getDeck(boat)?.leave(player, false);
  BoatManager.getDeck(boat)?.leave(flight.npc, false);
  player.setArea(null);
  sit(player, null);
  if (tile) {
    // Landed, it stays where it came down and you step off beside it.
    const off = familiar && (tile === flight.down || tile === flight.falls?.to) ? flight.off ?? stepOff(tile, core.NpcDefinition.forId(number(familiar.row.npc)).getSize(), boat.angle) : null, to = off?.tile ?? tile;
    move(player, new Location(to.x, to.y, 0));
    // Its last frame stays until here, so nobody is back in the saddle for a moment.
    if (flight.leaves) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
    if (flight.leaves) player.setPositionToFace(new Location(tile.x, tile.y, 0));
    // Who fell lies there, also between trees.
    const corner = off?.corner ?? (flight.falls ? tile : null);
    Familiars.comeBack(player, corner && new Location(corner.x, corner.y, 0), FACES[((boat.angle + 256) >> 9) & 3]);
  } else Familiars.later(1, () => Familiars.comeBack(player));
  BoatManager.dispose(boat);
}

/** The part of the fall that hurts. The server shows a hit a tick after it is given, so this comes a tick before they are down. */
function hurt(player) {
  const { HitDamage, HitMask, Misc } = core, [least, most] = HURT, max = player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(Math.round(max * (least + Misc.getRandom(100) / 100 * (most - least))), HitMask.RED)]);
}

/** Where a dragon at this place can put its rider down: the best place is one with room to climb off, also when that is a bit further. */
function placeToLand(player, x, y) {
  const flight = of(player), size = core.NpcDefinition.forId(number(Familiars.of(player).row.npc)).getSize(), room = (tile) => climbOff(tile, size, flight.boat.angle);
  const spot = nearestLanding(x, y, LAND_RANGE, room) ?? nearestLanding(x, y);
  return spot && { spot, off: room(spot) };
}

/** They stop with everything they do, and nobody can fight the mount any more. */
function stop(flight) {
  Object.assign(flight, { to: null, prey: null, aim: null, face: null, down: null, speed: 0 });
  flight.npc.setUntargetable(true);
  flight.player.getMovementQueue().reset();
}

/** The mount dies in the air: down they go, together. Its rider lands hard and may live. */
function fall(player) {
  const flight = of(player);
  if (!flight || flight.falls) return;
  stop(flight);
  flight.falls = { mount: true, ticks: FALL_TICKS, to: nearestLanding(flight.boat.tileX, flight.boat.tileY) ?? flight.land };
  flight.npc.setNpcTransformationId(number(flight.mount.falling));
}

/** The rider dies in the air: they tip out of the saddle and fall beside the mount, which comes down after them. The server's own death goes on when they lie there. */
function tumble(player) {
  const flight = of(player);
  if (!flight || flight.falls) return;
  stop(flight);
  const { boat } = flight, place = placeToLand(player, boat.tileX, boat.tileY), to = place?.spot ?? flight.land;
  flight.off = place?.off ?? null;
  flight.falls = { mount: false, ticks: TUMBLE_TICKS, to, glide: place && { player, boat, x: middle(to.x), y: middle(to.y), angle: place.off?.angle ?? boat.angle } };
  player.performAnimation(new core.Animation(number(TUMBLE)));
  setLow(flight, true);
}

/** The fall is over. */
function crash(flight) {
  const { player, falls } = flight, familiar = Familiars.of(player);
  if (falls.mount && familiar?.away) familiar.away.hitpoints = 1;
  end(player, falls.to);
  if (!falls.mount) return;
  player.sendMessage("<col=ff0000>Your mount has been killed in the air, and you fall down.");
  if (player.getHitpoints() > 0) player.performAnimation(new core.Animation(GET_UP));
  if (familiar && Familiars.of(player) === familiar) Familiars.die(familiar.npc);
}

/** Hits at somebody in the air are for both: some of them land on the mount. */
function shareHit({ player, hit }) {
  const flight = of(player), damage = hit.getTotalDamage(), from = hit.getAttacker?.();
  if (!flight || flight.falls || !(damage > 0) || !from || from === player || Math.random() >= SHARE) return;
  for (const part of hit.getHits()) part.setDamage(0);
  hit.updateTotalDamage();
  flight.npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);
}

function land(player) {
  const flight = of(player);
  if (!flight || flight.down || flight.falls) return;
  const at = root(player), place = placeToLand(player, at.getX(), at.getY());
  if (!place) return player.sendMessage("There is no place to land here.");
  const { spot, off } = place;
  flight.down = spot;
  flight.prey = null;
  flight.to = [middle(spot.x), middle(spot.y)];
  flight.off = off;
  player.getCombat().reset();
  lookAhead(flight);
}

/** A click on the ground. True when the player flies, so the server doesn't walk them there. */
function steer(player, x, y) {
  const flight = of(player);
  if (!flight) return false;
  const at = root(player);
  if (flight.down || flight.falls || Math.max(Math.abs(x - at.getX()), Math.abs(y - at.getY())) > FARTHEST) return true;
  player.getCombat().reset();
  flight.prey = null;
  flight.to = [middle(x), middle(y)];
  return true;
}

function wayTo({ boat }, mob) {
  const size = mob.getSize() * TILE / 2, at = root(mob);
  return angleTo(at.getX() * TILE + size - boat.fineX, at.getY() * TILE + size - boat.fineY);
}

/** Turns the dragon to something while it isn't going anywhere. */
function lookAt(player, mob) {
  const flight = of(player);
  flight.face = wayTo(flight, mob);
}

/** How far the dragon still has to turn to look at something. */
const offAim = (player, mob) => { const flight = of(player); return Math.abs(turnTo(flight.boat.angle, wayTo(flight, mob))); };

/** The server's rules of the Wilderness only run for who stands in its area, and the rider is on a deck: here they run for the ground below. */
function overWilderness(flight) {
  const { player } = flight, below = ground(player), over = core.Wilderness.isPvpArea(below), attackable = core.Wilderness.isInLocation(below);
  if (over) wildernessRules()?.process(player);
  else if (flight.over) wildernessRules()?.postLeave(player, false);
  if (attackable && !flight.attackable) player.sendMessage(WARNING);
  Object.assign(flight, { over, attackable });
}

function wildernessRules() {
  const request = { rules: null };
  api.emitCustomEvent("wilderness:rules", request);
  return request.rules;
}

/** One tick of one dragon: it turns to where it goes and flies the faster the straighter that is ahead. */
function fly(flight) {
  const { player, boat } = flight, before = [boat.fineX, boat.fineY, boat.angle];
  if (flight.to) {
    const dx = flight.to[0] - boat.fineX, dy = flight.to[1] - boat.fineY, distance = Math.hypot(dx, dy);
    if (distance <= GLIDE) {
      const step = Math.min(distance, Math.max(48, distance / 2));
      if (distance <= 48) { [boat.fineX, boat.fineY] = flight.to; flight.to = null; flight.speed = 0; }
      else { boat.fineX += Math.round(dx / distance * step); boat.fineY += Math.round(dy / distance * step); flight.speed = step; }
    } else {
      const turn = turnTo(boat.angle, angleTo(dx, dy)), rest = Math.abs(turn) - TURN;
      boat.angle = (boat.angle + Math.max(-TURN, Math.min(TURN, turn))) & 2047;
      const wanted = rest > 256 ? 48 : rest > 0 ? 160 : Math.min(SPEED, distance / 2 + 32);
      flight.speed = Math.min(wanted, flight.speed + GAIN);
      const way = boat.angle * Math.PI / 1024;
      boat.fineX = Math.round(boat.fineX - Math.sin(way) * flight.speed);
      boat.fineY = Math.round(boat.fineY - Math.cos(way) * flight.speed);
    }
    const no = refusalAt(boat.tileX, boat.tileY);
    if (no) {
      [boat.fineX, boat.fineY] = before;
      flight.to = null;
      flight.speed = 0;
      flight.down = null;
      player.sendMessage(`The ${called(player)} ${no}`);
    }
  } else if (flight.face !== null) {
    const turn = turnTo(boat.angle, flight.face);
    boat.angle = (boat.angle + Math.max(-AIM_TURN, Math.min(AIM_TURN, turn))) & 2047;
    if (Math.abs(turn) <= AIM_TURN) flight.face = null;
  }
  boat.heading = boat.angle;
  boat.lastStep = { moved: boat.fineX !== before[0] || boat.fineY !== before[1], turned: boat.angle !== before[2], blocked: false, slid: false };
}

/** Whether it is near the ground: it takes off from there, and you step off there. */
function setLow(flight, low) {
  const form = low ? number(flight.mount.low) : -1;
  if (flight.npc.getNpcTransformationId() !== form) flight.npc.setNpcTransformationId(form);
}

/** The dragon comes beside who wants to climb on, in the ticks before they do. */
function comeBeside({ player, boat, x, y, angle }) {
  if (!Familiars.of(player)?.away) return;
  const dx = x - boat.fineX, dy = y - boat.fineY, far = Math.hypot(dx, dy), step = Math.min(1, SPEED / 2 / (far || 1)), turn = turnTo(boat.angle, angle);
  boat.fineX += Math.round(dx * step);
  boat.fineY += Math.round(dy * step);
  boat.angle = boat.heading = (boat.angle + Math.max(-AIM_TURN, Math.min(AIM_TURN, turn))) & 2047;
  boat.lastStep = { moved: far > 0, turned: turn !== 0, blocked: false, slid: false };
}

function tick() {
  for (const wish of boarding.values()) comeBeside(wish);
  for (const flight of [...flights.values()]) {
    const { player, boat } = flight;
    if (!player.isRegistered()) continue;
    // A click on the dragon itself would turn the rider sideways on its back.
    if (player.getInteractingMobile() === flight.npc) lookAhead(flight);
    overWilderness(flight);
    sit(player, flight.mount.ride);
    const familiar = Familiars.of(player);
    if (familiar?.away) familiar.away.hitpoints = Math.max(1, flight.npc.getHitpoints());
    if (flight.falls) {
      if (flight.falls.glide) comeBeside(flight.falls.glide);
      else boat.lastStep = { moved: false, turned: false, blocked: false, slid: false };
      if (--flight.falls.ticks <= 0) crash(flight);
      else if (flight.falls.mount && flight.falls.ticks === 1) hurt(player);
      continue;
    }
    if (flight.low > 0 && !flight.down) {
      if (--flight.low === 0) setLow(flight, false);
      continue;
    }
    // Who is frozen or bound stays where they are, also up here.
    if (player.getTimers().has(core.TimerKey.FREEZE)) flight.speed = 0;
    else fly(flight);
    if (canLand(boat.tileX, boat.tileY)) {
      flight.land = { x: boat.tileX, y: boat.tileY };
      player.setAttribute(LAND_ATTRIBUTE, flight.land);
    }
    if (!flight.down) continue;
    // It sinks while it still glides the last bit.
    if (flight.landed === null) {
      if (flight.to && Math.hypot(flight.to[0] - boat.fineX, flight.to[1] - boat.fineY) > GLIDE) continue;
      flight.landed = DROP_TICKS;
      setLow(flight, true);
      continue;
    }
    flight.landed--;
    if (flight.to) continue;
    // It turns to where there is room for you on its left, and then you climb off.
    const { off } = flight;
    if (off && boat.angle !== off.angle) { flight.face = off.angle; continue; }
    if (flight.landed > 0) continue;
    if (off && !flight.leaves) {
      flight.leaves = true;
      flight.landed = OFF_TICKS;
      player.performAnimation(new core.Animation(number(flight.mount.off)));
      continue;
    }
    end(player, flight.down);
  }
}

function start(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.persistAttribute(LAND_ATTRIBUTE, null);
  core.BoatManager.onAfterTick(tick);
  api.onCustomEvent("summoning:familiar-option", (event) => {
    if (event.clickType !== 3 || !event.familiar.row.mount) return;
    event.handled = true;
    if (of(event.player)) return land(event.player);
    const no = refusal(event.player);
    if (no) return event.player.sendMessage(no);
    takeOff(event.player);
  });
  // You sit on it, so nobody has to walk to it.
  api.onNpcRoute((event) => { if (of(event.player)?.npc === event.npc) Object.assign(event, { range: 10, ignoreProjectileClip: true }); });
  // Time over, or dismissed by something else: it puts you down where that is possible.
  api.onCustomEvent("summoning:familiar-gone", ({ player }) => {
    const flight = of(player);
    if (flight) end(player, flight.land);
  });
  // They can't see how high they are any more: down at once.
  api.onCustomEvent("summoning:companion-gone", ({ player }) => {
    const flight = of(player);
    if (flight) end(player, flight.land);
  });
  // Any move that isn't ours is a teleport.
  core.Mobile.onBeforeTeleport((mobile, to) => {
    const flight = mobile !== moving && mobile.isPlayer() ? of(mobile) : null;
    if (flight && !flight.boat.containsDeckTile(to.getX(), to.getY())) end(mobile, null);
  });
  // What you drop when you die lies on the ground, not in the sky.
  // As early as the server can say it, so the rules of the ground decide what kind of death it is.
  // They only fall after that: for the questions that the server asks now they are where they will lie, and then back in the saddle for the fall.
  api.onCustomEvent("player:death-began", ({ player }) => {
    const flight = of(player);
    if (!flight) return;
    tumble(player);
    const to = flight.off?.tile ?? flight.falls.to;
    flight.seat = player.getLocation();
    player.setLocation(new core.Location(to.x, to.y, 0));
  });
  api.onCustomEvent("player:death-dangerous", ({ player }) => {
    const flight = of(player);
    if (!flight?.seat) return;
    player.setLocation(flight.seat);
    flight.seat = null;
  });
  api.onCustomEvent("summoning:familiar-dying", (event) => {
    if (!of(event.player)) return;
    event.handled = true;
    fall(event.player);
  });
  api.onPlayerHitModify(shareHit);
  api.onPlayerLogout(({ player }) => {
    const flight = of(player);
    if (!flight) return;
    flights.delete(player);
    if (flight.over) wildernessRules()?.postLeave(player, true);
    sit(player, null);
    player.setAttribute(LAND_ATTRIBUTE, null);
    player.setLocation(new core.Location(flight.land.x, flight.land.y, 0));
    core.BoatManager.dispose(flight.boat);
  });
  // Only left over when the server stopped during a flight.
  api.onPlayerLogin(({ player }) => {
    const tile = player.getAttribute(LAND_ATTRIBUTE);
    player.setAttribute(LAND_ATTRIBUTE, null);
    if (tile) player.moveTo(new core.Location(tile.x, tile.y, 0));
  });
}

module.exports = { start, called, of, ground, root, steer, land, fall, lookAt, offAim, middle, TILE, turnTo, angleTo, fly, CONFIG };
