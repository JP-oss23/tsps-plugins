"use strict";

// The familiars that are out: one per player. A familiar follows its owner, fights with them in multicombat areas, can be attacked by
// other players in the Wilderness, carries or finds items, and goes when its time is over, when it is dismissed and when its owner leaves (it is saved, and back at the next login).

const Items = require("./Items.Summoning.js");
const { FAMILIARS, byNpc, SAVED_ATTRIBUTE, animation, graphic, number, summoning } = require("./Data.Summoning.js");

/** Further away than this it comes to its owner by itself. */
const LEASH = 12;
/** It works from where it is when it can't get to the object in this many ticks. */
const WALK_TICKS = 15;
/** How long a dying familiar stays. */
const DEATH_TICKS = 3;
const FULL_SPECIAL = 60;
/** A forager finds something about once in this many ticks, and holds this many. */
const FORAGE_TICKS = 100, FORAGE_ROOM = 30;
/** What the abyssal familiars carry. */
const ESSENCE = [1436, 7936];
const RED = "<col=ff0000>";

const familiars = new Map();
let api = null, core = null, skill = null;

const of = (player) => familiars.get(player) ?? null;
const held = (familiar) => Object.values(familiar.items).reduce((sum, amount) => sum + amount, 0);
const space = (familiar) => roomOf(familiar) - held(familiar);
const roomOf = ({ row }) => row.slots ?? (row.forages ? FORAGE_ROOM : 0);

/** The levels of 2009 for the form that can be attacked, which the server has no data about. */
function setCombatLevels() {
  for (const { combat, attack } of FAMILIARS) {
    if (combat) Object.assign(core.NpcDefinition.forId(number(combat.npc)), {
      hitpoints: combat.hitpoints, stats: combat.stats, respawn: 0, defenceAnim: number(combat.block ?? -1), deathAnim: number(combat.death ?? -1),
      ...attack && { attackAnim: number(attack.animation), attackSpeed: attack.speed, maxHit: attack.max },
    });
  }
}

/** Whether other players may attack the familiars here. */
const dangerous = (player) => core.Wilderness.isInLocation(player.getLocation());

/** In the Wilderness a familiar takes the form that has Attack; anywhere else nobody can hurt it. */
function setForm(player, { npc, row }) {
  if (!row.combat) return;
  const form = dangerous(player) ? number(row.combat.npc) : -1;
  if (npc.getNpcTransformationId() === form) return;
  npc.setNpcTransformationId(form);
  npc.setUntargetable(form === -1);
}

// Queued NPCs only get their menu index once the world registers them.
const pendingFollowers = new WeakSet();
function syncFollower(player, npc) {
  api.emitCustomEvent("pets:sync-follower", { player, npc });
}

const registeredTo = (npc, player) => npc.isRegistered() && npc.getOwner() === player && core.World.getNpcs().get(npc.getIndex()) === npc;

function place(player, row, hitpoints, at = null, face = null, pay = null) {
  const { World, NPC, Graphic } = core;
  const npc = NPC.create(number(row.npc), (at ?? player.getLocation()).clone());
  if (face) npc.setFace(core.Direction[face]);
  npc.setOwner(player);
  // Where another plugin leaves it, it first looks where it did there (see comeBack).
  if (!face) {
    npc.setFollowing(player);
    npc.setMobileInteraction(player);
  }
  npc.setUntargetable(true);
  npc.setFlag(NPC.WALK_THROUGH_ENTITIES_FLAG);
  npc.setFlag("interaction:keep");
  // It fights for its owner (see fight), not by the server's own rules.
  npc.setFlag("combat:no-retaliate");
  if (row.combat) {
    npc.setMaxHitpoints(row.combat.hitpoints);
    npc.setHitpoints(Math.min(hitpoints ?? Infinity, row.combat.hitpoints));
  }
  setForm(player, { npc, row });
  npc.setArea(player.getArea());
  const area = player.getPrivateArea?.();
  area?.add(npc);
  const npcs = World.getNpcs();
  if (pay) {
    // Only an already owned familiar may wait in the world's add queue.
    let paid = false;
    try {
      if (!npcs.add(npc) || !registeredTo(npc, player)) return null;
      paid = pay();
      if (!paid) return null;
    } finally {
      if (!paid) {
        if (npc.isRegistered() && npcs.get(npc.getIndex()) === npc) removeNow(npc);
        area?.remove(npc);
      }
    }
    syncFollower(player, npc);
  } else if (npcs.add(npc)) syncFollower(player, npc);
  else {
    World.getAddNPCQueue().push(npc);
    pendingFollowers.add(npc);
    syncFollower(player, null);
  }
  if (at) return npc;
  npc.performGraphic(new Graphic(graphic(npc.getSize() > 1 ? 1315 : 1314)));
  if (row.spawn) npc.performAnimation(new core.Animation(number(row.spawn)));
  return npc;
}

function remove(npc) {
  const { World } = core;
  const waiting = World.getAddNPCQueue().indexOf(npc);
  if (waiting !== -1) World.getAddNPCQueue().splice(waiting, 1);
  if (pendingFollowers.delete(npc) && !npc.isRegistered()) npc.getPrivateArea?.()?.remove(npc);
  if (npc.isRegistered() && !World.getRemoveNPCQueue().includes(npc)) World.getRemoveNPCQueue().push(npc);
}

/** For one that gets a new place at once: the queue only empties next tick, and until then players would see it twice. */
function removeNow(npc) {
  if (!npc.isRegistered()) return remove(npc);
  core.World.getNpcs().remove(npc);
}

/** Another plugin takes the familiar: `npc` stands for it, and it doesn't follow or fight by itself until `comeBack`. Its time and points go on. */
function away(player, npc) {
  const familiar = familiars.get(player);
  remove(familiar.npc);
  syncFollower(player, null);
  familiar.away = { hitpoints: familiar.npc.getHitpoints() };
  familiar.npc = npc;
  familiar.work = null;
  familiar.setOn = null;
}

/** The ticks that it keeps standing as another plugin left it. */
const SETTLE_TICKS = 2;

/** It is itself again: next to its owner, or on the place (its south-west tile) where the other plugin leaves it, looking to `face` ("NORTH") before it turns to you. */
function comeBack(player, at = null, face = null) {
  const familiar = familiars.get(player);
  if (!familiar?.away) return;
  const { hitpoints } = familiar.away;
  familiar.away = null;
  remove(familiar.npc);
  familiar.npc = place(player, familiar.row, hitpoints, at, face);
  familiar.settles = face ? SETTLE_TICKS : 0;
}

function save(player) {
  const familiar = familiars.get(player);
  player.setAttribute(SAVED_ATTRIBUTE, familiar ? { npc: familiar.row.npc, ticks: familiar.ticks, points: familiar.points, hitpoints: familiar.away?.hitpoints ?? familiar.npc?.getHitpoints?.(), drained: familiar.drained, items: Items.savedAll(familiar.items) } : null);
}

const familiarOf = (row, npc, saved = {}) => ({ row, npc, ticks: saved.ticks ?? row.ticks, points: saved.points ?? FULL_SPECIAL, items: { ...saved.items }, drained: saved.drained ?? 0, nextAttack: 0, busyUntil: 0 });

function summon(player, row, saved, pay) {
  const npc = place(player, row, saved?.hitpoints, null, null, pay);
  if (!npc) return false;
  familiars.set(player, familiarOf(row, npc, saved));
  core.Sounds.sendSound(player, new core.Sound(188, 1, 0, 0));
  save(player);
  return true;
}

/** Whether there is a free place for it next to the player. */
function fits(player, row) {
  const npc = core.NPC.create(number(row.npc), player.getLocation().clone());
  return npc.getSize() === 1 || beside(npc, player, [player]) !== null;
}

/** The same pouch again: its time starts over. */
function renew(player, pay) {
  const familiar = familiars.get(player);
  if (!registeredTo(familiar.npc, player) || !pay()) return false;
  familiar.ticks = familiar.row.ticks;
  save(player);
  return true;
}

function dismiss(player, message = null) {
  const familiar = familiars.get(player);
  if (!familiar) return player.sendMessage("You don't have a follower.");
  if (familiar.dying && !message) return;
  if (familiar.away && !message) return player.sendMessage("You can't dismiss your familiar right now.");
  if (familiar.away) api.emitCustomEvent("summoning:familiar-gone", { player, familiar });
  familiars.delete(player);
  syncFollower(player, null);
  remove(familiar.npc);
  const items = Object.entries(familiar.items);
  for (const [item, amount] of items) for (let i = 0; i < amount; i++) core.ItemOnGroundManager.registerLocation(player, new core.Item(Number(item), 1), familiar.npc.getLocation().clone());
  save(player);
  if (items.length) player.sendMessage(`${RED}Your familiar has dropped all the items it was holding.`);
  else if (message) player.sendMessage(message);
}

/** Puts it next to its owner again. */
function call(player) {
  const familiar = familiars.get(player);
  if (!familiar) return player.sendMessage("You don't have a follower.");
  if (familiar.dying) return;
  if (familiar.away) return player.sendMessage("Your familiar is already with you.");
  const { npc } = familiar;
  follow(player);
  removeNow(npc);
  familiar.npc = place(player, familiar.row, npc.getHitpoints());
}

/** Calls everything that the player has summoned: the familiar, and what other plugins have out ("summoning:call" { player, handled }). */
function whistle(player) {
  const event = { player, handled: false };
  api.emitCustomEvent("summoning:call", event);
  if (familiars.has(player) || !event.handled) call(player);
}

/** Gives a beast of burden up to `most` of one item. */
function store(player, itemId, most = Infinity) {
  const familiar = familiars.get(player);
  if (!familiar?.row.slots) return player.sendMessage("Your familiar can't carry items.");
  if (familiar.row.name.startsWith("Abyssal") && !ESSENCE.includes(itemId)) return player.sendMessage("Your familiar can only hold unnoted essence.");
  const definition = player.getInventory().getItems().find((item) => item?.getId() === itemId)?.getDefinition();
  if (!definition?.isTradeable() || definition.isStackable()) return player.sendMessage("Your familiar can't carry that.");
  const plain = Items.plain(player, itemId);
  if (!plain) return player.sendMessage("Your familiar can't carry something with charges or the like on it.");
  const amount = Math.min(most, plain, familiar.row.slots - held(familiar));
  if (amount <= 0) return player.sendMessage("Your familiar can't carry any more items.");
  Items.takePlain(player, itemId, amount);
  familiar.items[itemId] = (familiar.items[itemId] ?? 0) + amount;
  save(player);
}

/** Takes up to `most` of one item from the familiar. False when there is no room for all of it. */
function withdraw(player, itemId, most) {
  const { items } = familiars.get(player), inventory = player.getInventory();
  const wanted = Math.min(most, items[itemId] ?? 0), taken = Math.min(wanted, inventory.getFreeSlots());
  if (taken > 0) {
    inventory.adds(itemId, taken);
    items[itemId] -= taken;
    if (!items[itemId]) delete items[itemId];
    save(player);
  }
  if (taken < wanted) player.sendMessage("You don't have enough space in your inventory.");
  return taken === wanted;
}

/** Takes as much from the familiar as fits. */
function takeItems(player) {
  const familiar = familiars.get(player);
  if (!familiar || !roomOf(familiar)) return player.sendMessage("Your familiar can't carry items.");
  if (!held(familiar)) return player.sendMessage("Your familiar isn't holding any items.");
  for (const item of Object.keys(familiar.items)) if (!withdraw(player, Number(item), Infinity)) return;
}

/** Whether the familiar may fight this one: in a multicombat area, and a player only where its owner may attack them. */
function legalTarget(player, target) {
  if (!target?.isRegistered() || target === player || target.isUntargetable() || target.getHitpoints() <= 0) return false;
  const at = target.getLocation(), from = player.getLocation();
  if (target.getPrivateArea() !== player.getPrivateArea() || at.getZ() !== from.getZ() || !at.isWithinDistance(from, LEASH)) return false;
  const owner = ownerOf(target);
  if (target.isNpc() && !owner && !target.getCurrentDefinition(player)?.isAttackable()) return false;
  return core.CombatFactory.canAttackPermission(player, owner ?? target) === core.CanAttackResponse.CAN_ATTACK;
}

function mayFight(player, target) {
  if (!target?.isRegistered() || target === familiars.get(player)?.npc || target.isUntargetable() || target.getHitpoints() <= 0) return false;
  if (!core.AreaManager.inMulti(player) || !core.AreaManager.inMulti(target)) return false;
  return legalTarget(player, target);
}

/** Whose familiar this NPC is. */
const ownerOf = (npc) => npc.isNpc() && byNpc.has(npc.getId()) ? npc.getOwner() : null;

/** Asked before every attack on an NPC that has an owner: nothing when it is no familiar, true, or why it can't be attacked. */
function refusal(player, npc) {
  const owner = ownerOf(npc);
  if (!owner) return undefined;
  if (npc.getHitpoints() <= 0) return true;
  if (owner === player) return "You can't just betray your own familiar like that!";
  return mayFight(player, npc) || "You can't attack this familiar here.";
}

/** Does something after some ticks. */
function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new class extends Task {
    constructor() { super(ticks, false); }
    execute() {
      this.stop();
      action();
    }
  }());
}

/** Its hitpoints are gone: it falls, and leaves with a message. */
function die(npc) {
  const player = ownerOf(npc), familiar = familiars.get(player);
  if (familiar?.npc !== npc || familiar.dying) return;
  // The plugin that has it now knows how it dies there ("summoning:familiar-dying" { player, familiar, handled }), and calls this again later.
  if (familiar.away) {
    const event = { player, familiar, handled: false };
    api.emitCustomEvent("summoning:familiar-dying", event);
    if (event.handled) return;
  }
  const { Animation } = core;
  familiar.dying = true;
  npc.setUntargetable(true);
  npc.getMovementQueue().reset();
  if (familiar.row.combat.death) npc.performAnimation(new Animation(number(familiar.row.combat.death)));
  later(DEATH_TICKS, () => { if (familiars.get(player) === familiar) dismiss(player, `${RED}Your familiar has been defeated.`); });
}

/** Whom it can fight: who it was sent at, or whoever its owner fights. `alone`: it was told to stay, so without an order it only fights back. */
function victimOf(player, alone = false) {
  const fight = player.getCombat(), familiar = familiars.get(player), own = familiar?.npc?.getCombat?.();
  if (familiar?.setOn && !(mayFight(player, familiar.setOn) && familiar.setOn.getLocation().isWithinDistance(player.getLocation(), LEASH))) familiar.setOn = null;
  return [familiar?.setOn, ...alone ? [] : [fight.getTarget(), fight.getAttacker?.()], own?.getAttacker?.()].find((target) => target && mayFight(player, target)) ?? null;
}

/** Sends the familiar at this one, whatever its owner does. */
const setOn = (player, target) => { familiars.get(player).setOn = target; };

/** It stays on a place ({ x, y }, or where it is), however far its owner goes, and fights only what comes near, until it is told to follow or is called. */
function stay(player, place = null) {
  const familiar = familiars.get(player), at = familiar.npc.getLocation();
  Object.assign(familiar, { setOn: null, work: null, stays: { x: place?.x ?? at.getX(), y: place?.y ?? at.getY() } });
}

const follow = (player) => { Object.assign(familiars.get(player), { setOn: null, work: null, stays: null }); };

/** Puts the familiar right next to its target at once. */
function jump(player, target) {
  const { npc } = familiars.get(player), place = beside(npc, target, inTheWay(player, target));
  if (place) npc.moveTo(place);
}

/** One item more in what the familiar holds. */
function stow(player, item) {
  const { items } = familiars.get(player);
  items[item] = (items[item] ?? 0) + 1;
  save(player);
}

/** For how long everything that a player has summoned hits harder: the factor, and the tick it ends. */
const stronger = new WeakMap();
const strengthen = (player, factor, ticks) => { stronger.set(player, { factor, until: core.World.getProcessCycle() + ticks }); };
function strengthOf(player) {
  const now = stronger.get(player);
  return now && core.World.getProcessCycle() < now.until ? now.factor : 1;
}

/** One hit of the familiar, for its owner. `after` runs with the damage when it lands. */
function hit(player, target, max, delay = 1, after = null, least = 0) {
  const { HitDamage, HitMask, Misc } = core;
  const damage = new HitDamage(Math.floor((least + Misc.getRandom(max - least)) * strengthOf(player)), HitMask.RED).setSource(player).setOrigin("familiar").onApplied((done) => {
    target.getCombat().addDamage(player, done);
    after?.(done);
  });
  later(delay, () => {
    if (target.isRegistered() && target.getHitpoints() > 0 && !target.isUntargetable() && player.isRegistered() && player.getHitpoints() > 0) target.getCombat().getHitQueue().addPendingDamage([damage]);
  });
}

/** Whether a familiar with its corner on (x, y) stands on `mob`. */
function covers(npc, x, y, mob) {
  const at = mob.getLocation(), size = npc.getSize(), other = mob.getSize();
  return x < at.getX() + other && at.getX() < x + size && y < at.getY() + other && at.getY() < y + size;
}

/** Who a fighting familiar may not stand on: the two who fight, and the familiar of the other one when that one stays where it is. */
function inTheWay(player, target) {
  const other = target.isPlayer() && player.getIndex() > target.getIndex() ? familiars.get(target)?.npc : null;
  return [player, target, ...(other ? [other] : [])];
}

/** The nearest free place against the target. */
function beside(npc, target, taken) {
  const { Location, RegionManager } = core, size = npc.getSize(), reach = target.getSize();
  const from = npc.getLocation(), at = target.getLocation(), area = npc.getPrivateArea?.() ?? null;
  const places = [];
  for (let x = at.getX() - size; x <= at.getX() + reach; x++) for (let y = at.getY() - size; y <= at.getY() + reach; y++) {
    if (taken.some((mob) => covers(npc, x, y, mob))) continue;
    let free = true;
    for (let i = 0; i < size * size && free; i++) free = !RegionManager.blocked(new Location(x + i % size, y + Math.floor(i / size), at.getZ()), area);
    if (free) places.push([Math.max(Math.abs(x - from.getX()), Math.abs(y - from.getY())), x, y]);
  }
  places.sort((a, b) => a[0] - b[0]);
  return places.length ? new Location(places[0][1], places[0][2], at.getZ()) : null;
}

/** A job of the familiar itself, such as chopping: it walks to the object, and `step` says whether it goes on. */
function work(player, familiar) {
  const { npc } = familiar, { at, step } = familiar.work, { PathFinder } = core;
  const definition = at.getDefinition?.(), size = Math.max(definition?.getSizeX?.() ?? 1, definition?.getSizeY?.() ?? 1);
  const mob = { getLocation: () => at.getLocation(), getSize: () => size };
  familiar.work.waited = (familiar.work.waited ?? 0) + 1;
  const place = beside(npc, mob, [player, mob]), there = !place || place.equals(npc.getLocation()) || familiar.work.waited > WALK_TICKS;
  npc.setFollowing(null);
  npc.setMobileInteraction(null);
  if (there) npc.setPositionToFace(at.getLocation());
  else PathFinder.calculateGroundItemRoute(npc, place);
  if (!step(npc, there)) familiar.work = null;
}

function fight(player, familiar) {
  const { npc, row } = familiar, { World, Animation, CombatRange, PathFinder } = core;
  const { stays } = familiar, victim = row.attack ? victimOf(player, Boolean(stays)) : null;
  const target = stays && victim !== familiar.setOn && victim && npc.calculateDistance(victim) > row.attack.range ? null : victim;
  if (!target && stays) {
    npc.setFollowing(null);
    if (npc.getInteractingMobile()) npc.setMobileInteraction(null);
    const at = npc.getLocation();
    if (at.getX() !== stays.x || at.getY() !== stays.y) PathFinder.calculateGroundItemRoute(npc, new core.Location(stays.x, stays.y, at.getZ()));
    return;
  }
  if (!target) {
    if (npc.getInteractingMobile() !== player) { npc.setFollowing(player); npc.setMobileInteraction(player); }
    return;
  }
  if (npc.getInteractingMobile() !== target) { npc.setFollowing(null); npc.setMobileInteraction(target); }
  if (npc.calculateDistance(target) > row.attack.range) return PathFinder.calculateGroundItemRoute(npc, CombatRange.rangedDestination(npc, target, row.attack.range));
  const x = npc.getLocation().getX(), y = npc.getLocation().getY(), taken = inTheWay(player, target);
  if (taken.some((mob) => covers(npc, x, y, mob))) {
    const place = beside(npc, target, taken);
    if (place) PathFinder.calculateGroundItemRoute(npc, place);
  }
  if (World.getProcessCycle() < familiar.nextAttack) return;
  familiar.nextAttack = World.getProcessCycle() + row.attack.speed;
  npc.performAnimation(new Animation(number(row.attack.animation)));
  if (row.attack.graphic) npc.performGraphic(new core.Graphic(number(row.attack.graphic)));
  hit(player, target, row.attack.max, row.attack.projectile ? 1 + shoot(npc, target, row.attack.projectile) : 1);
}

/** Sends a projectile and says how many ticks it flies. `height`: where it starts, up from the feet. */
function shoot(npc, target, projectile, height = 43) {
  const distance = npc.calculateDistance(target);
  core.Projectile.createProjectile(npc, target, number(projectile), 40, 51 + distance * 10, height, 36).sendProjectile();
  return 1 + Math.floor(distance / 2);
}

function tick({ player }) {
  const familiar = familiars.get(player);
  if (!familiar || familiar.dying) return;
  if (!familiar.away && pendingFollowers.has(familiar.npc) && !registeredTo(familiar.npc, player)) return;
  if (!familiar.away) setForm(player, familiar);
  const { row } = familiar, manager = player.getSkillManager();
  familiar.ticks--;
  // Over its whole life a familiar costs its level in points, on top of what the summoning cost.
  familiar.drained += (row.level - row.points + 1) / row.ticks;
  if (familiar.drained > 1 && familiar.ticks > 0) {
    familiar.drained--;
    manager.setCurrentLevel(skill, Math.max(0, manager.getCurrentLevel(skill) - 1), true);
  }
  if (familiar.ticks % 50 === 0) {
    familiar.points = Math.min(FULL_SPECIAL, familiar.points + 15);
    save(player);
  }
  if (familiar.ticks <= 0) return dismiss(player, `${RED}Your familiar has vanished.`);
  if (familiar.ticks === 100) player.sendMessage(`${RED}You have 1 minute before your familiar vanishes.`);
  if (familiar.ticks === 50) player.sendMessage(`${RED}You have 30 seconds before your familiar vanishes.`);
  if (row.forages && core.Misc.getRandom(FORAGE_TICKS - 1) === 0 && held(familiar) < FORAGE_ROOM) stow(player, number(row.forages[core.Misc.getRandom(row.forages.length - 1)]));
  api.emitCustomEvent("summoning:familiar-tick", { player, familiar });
  if (familiar.away) return;
  const at = familiar.npc.getLocation(), to = player.getLocation();
  if (at.getZ() !== to.getZ() || Math.max(Math.abs(at.getX() - to.getX()), Math.abs(at.getY() - to.getY())) > LEASH) {
    // Who was told to stay, stays. A place of its own, such as a dungeon for one player, ends with its owner's visit.
    if (!familiar.stays || (familiar.npc.getPrivateArea?.() ?? null) !== (player.getPrivateArea?.() ?? null)) return call(player);
    return;
  }
  if (!familiar.npc.isRegistered()) return;
  if (pendingFollowers.delete(familiar.npc)) syncFollower(player, familiar.npc);
  if (familiar.settles > 0) return void familiar.settles--;
  if (familiar.work) work(player, familiar);
  else fight(player, familiar);
}

// Opening the details tab needs no approach or line of sight. Use the NPC route limit.
const DETAILS_RANGE = 24;
function routeDetails(event) {
  if (event.clickType !== 1 || event.itemId != null || of(event.player)?.npc !== event.npc) return;
  if (event.definition?.getActions()?.[0] !== "Interact") return;
  event.range = DETAILS_RANGE;
  event.ignoreProjectileClip = true;
}

function start(pluginApi) {
  api = pluginApi;
  core = api.core;
  skill = summoning(core);
  setCombatLevels();
  api.onNpcRoute(routeDetails);
  api.onNpcBeforeDeath((event) => {
    if (!ownerOf(event.npc)) return;
    event.preventDeath = true;
    die(event.npc);
  });
  api.persistAttribute(SAVED_ATTRIBUTE, null);
  api.onPlayerProcess(tick);
  api.onCustomEvent("world:collect-lookouts", collectLookouts);
  api.onPlayerLogin(({ player }) => {
    const saved = player.getAttribute(SAVED_ATTRIBUTE), row = saved && FAMILIARS.find((familiar) => familiar.npc === saved.npc);
    if (row) summon(player, row, { ...saved, items: Items.restoreAll(player, saved.items) });
  });
  api.onPlayerLogout(({ player }) => {
    const familiar = familiars.get(player);
    if (!familiar) return;
    save(player);
    remove(familiar.npc);
    familiars.delete(player);
  });
  // These events only give the outcome of a roll: a failed one gets another chance, about 1 in 100 for each level.
  const again = (name) => (roll) => { if (!roll.success) roll.success = Math.random() * 100 < boostOf(roll.player, name); };
  api.onCustomEvent("firemaking:light-roll", again("FIREMAKING"));
  api.onCustomEvent("thieving:stall-roll", again("THIEVING"));
  api.onPlayerDeath(({ player }) => { if (familiars.has(player)) dismiss(player); });
}

/** The hidden levels that a familiar adds to its owner's rolls in a skill ("WOODCUTTING"). What the skill lets you do stays the same. */
const boostOf = (player, name) => familiars.get(player)?.row.boosts?.[name] ?? 0;

/** For the tests: a familiar without an NPC in the world. */
const restoreForTest = (player, row) => familiars.set(player, familiarOf(row, null));

module.exports = { die, away, comeBack, boostOf, restoreForTest, start, summon, fits, renew, dismiss, call, whistle, store, takeItems, withdraw, legalTarget, mayFight, victimOf, setOn, stay, follow, jump, stow, space, later, dangerousTo: dangerous, refusal, shoot, hit, strengthen, strengthOf, remove, removeNow, of, held, roomOf, FULL_SPECIAL, save, byNpc, animation };

function collectLookouts({ places }) {
  for (const { npc, stays, away } of familiars.values()) {
    if (!stays || away || !npc?.isRegistered()) continue;
    const at = npc.getLocation();
    places.push({ x: at.getX(), y: at.getY(), z: at.getZ() });
  }
}
