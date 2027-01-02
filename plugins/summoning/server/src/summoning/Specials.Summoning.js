"use strict";

// The special moves: a scroll and special move points make the familiar do its trick. Each row of familiars.json says which kind it
// is and with what numbers. A kind returns true when it was done; then the scroll and the points are used.

const Items = require("./Items.Summoning.js");
const Headgear = require("./Headgear.Summoning.js");
const Familiars = require("./Familiars.Summoning.js");
const Main = require("../Game.js").main();
const { number, animation, graphic, summoning } = require("./Data.Summoning.js");

const RAW_FISH = { 317: 3, 321: 1, 327: 4, 335: 7, 331: 9, 359: 10, 377: 12, 371: 14, 7944: 16, 383: 20, 395: 21, 389: 22 };
/** Eggs and the cockatrice kind that a spirit cobra makes of them. */
const EGGS = {
  1944: "cockatrice", 5078: "guthatrice", 5077: "saratrice", 5076: "zamatrice",
  "summoning:penguin-egg": "pengatrice", "summoning:raven-egg": "coraxatrice", "summoning:vulture-egg": "vulatrice",
};
const GOLD_BAR = 2357;
/** Mould, what it makes of a gold bar and the Crafting experience. */
const JEWELLERY = [[1592, 1635, 15], [1597, 1654, 20], [11065, 11069, 25], [1595, 1673, 30]];
const VOID_KNIGHTS = [2659, 2658, 0];
const CANNONBALL = 2;
/** The logs of a beaver's Multichop, by the Woodcutting level of their tree. */
const LOGS = [[1, 1511], [15, 1521], [30, 1519], [45, 1517], [60, 1515], [75, 1513]];
const CHOP_TICKS = 10, CHOP_ANIMATION_TICKS = 4;
const MONSTER_LEVELS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC"];
/** This many ticks after the player's own gesture the special move shows on them. */
const OWNER_TICKS = 2;

/** What the buttons in the familiar's tab are used on, by the kind of special move. The other kinds work at a click. */
const AIM = { hit: "fighter", howl: "fighter", famine: "fighter", bank: "item", smelt: "item", swallow: "item", eggs: "item", regrow: "object", multichop: "object", compost: "object" };
/** A row of another plugin says itself what its move is aimed at. */
const aimOf = ({ special }) => special.around ? null : special.aim ?? AIM[special.kind] ?? null;

let api = null, core = null;

const percentOf = (player, skill, percent) => Math.max(1, Math.floor(player.getSkillManager().getMaxLevel(skill) * percent / 100));
function raise(player, name, { amount, percent }) {
  const skill = core.Skill[name];
  player.getSkillManager().increaseCurrentLevelMax(skill, amount ?? percentOf(player, skill, percent));
}

/** The one that a special move is for: the one it was aimed at, or else the one its owner fights. */
function fighter(player, target) {
  const found = target ? Familiars.mayFight(player, target) && target : Familiars.victimOf(player);
  if (!found) player.sendMessage(core.AreaManager.inMulti(player) ? target ? "Your familiar can't fight that." : "Your familiar cannot fight whilst you are not in combat." : "Your familiar can only fight in a multicombat area.");
  else Familiars.setOn(player, found);
  return found || null;
}

/** Everyone near `centre` that the familiar may hit, `most` of them at the most. */
function near(player, npc, centre, most) {
  const { World } = core, found = [], from = centre.getLocation();
  const add = (other) => { if (found.length < most && other !== player && other !== npc && !found.includes(other) && other.getLocation().isWithinDistance(from, 2) && Familiars.mayFight(player, other)) found.push(other); };
  if (centre !== npc) add(centre);
  if (Familiars.dangerousTo(player)) for (const other of World.getPlayers()) if (other) add(other);
  for (const other of World.getNpcsNear(from, 2, player.getPrivateArea?.() ?? null)) if (core.NpcDefinition.forId(other.getId())?.isAttackable?.() !== false) add(other);
  return found;
}

/** What a hit does besides its damage. */
function effects(player, target, special) {
  const { CombatFactory, Misc, Equipment } = core;
  const lower = (name, by) => {
    // A monster has only its combat levels: no prayer or summoning points to take.
    if (!target.isPlayer() && !MONSTER_LEVELS.includes(name)) return;
    const skill = name === "SUMMONING" ? summoning(core) : core.Skill[name]; target.setCurrentLevels?.(skill, Math.max(0, target.getCurrentLevel(skill) - by));
  };
  if (special.heal) player.heal(special.heal);
  if (special.poison) CombatFactory.poisonEntity(target, 6);
  if (special.lower) lower(special.lower, special.by ?? 1);
  for (const name of special.lowerBoth ?? []) lower(name, special.by ?? 1);
  if (special.stun && Misc.getRandom(special.stun[0] - 1) === 0) CombatFactory.stunTicks(target, special.stun[1], true);
  if (special.freeze) CombatFactory.freezeTicks(target, special.freeze, undefined, player);
  if (special.specialEnergy && target.isPlayer()) { target.setSpecialPercentage(Math.floor(target.getSpecialPercentage() * 0.9)); core.CombatSpecial.updateBar(target); }
  if (special.disarm && target.isPlayer()) {
    const worn = target.getEquipment().getItems(), slots = [Equipment.WEAPON_SLOT, Equipment.SHIELD_SLOT].filter((slot) => worn[slot]?.getId() > 0);
    if (!slots.length || target.getInventory().getFreeSlots() < slots.length) return;
    for (const slot of slots) core.EquipPacketListener.unequip(target, slot);
    target.sendMessage(`${player.getUsername()}'s familiar burns the equipment from your hands!`);
  }
}

function hits(player, familiar, special, aimed) {
  const { Graphic } = core, { npc } = familiar;
  if (special.cannonball && !familiar.loaded) { player.sendMessage("Your toad needs to be loaded with a cannonball first."); return false; }
  let targets;
  if (special.around && !aimed) {
    const main = Familiars.victimOf(player);
    targets = near(player, npc, main ?? npc, special.targets);
    if (!targets.length) { player.sendMessage("There is nothing nearby for your familiar to attack."); return false; }
  } else {
    const main = fighter(player, aimed);
    if (!main) return false;
    targets = [main];
  }
  if (special.ambush) Familiars.jump(player, targets[0]);
  familiar.loaded = false;
  for (const target of targets) {
    const delay = special.projectile ? 1 + Familiars.shoot(npc, target, special.projectile) : 1;
    for (let i = 0; i < (special.times ?? 1); i++) {
      Familiars.hit(player, target, special.max, delay, (damage) => {
        if (special.impact) target.performGraphic(new Graphic(number(special.impact)));
        if (damage > 0) effects(player, target, special);
      });
    }
  }
  if (special.says) npc.forceChat(special.says);
  if (special.ends) Familiars.dismiss(player);
  return true;
}

/** Puts a found item where this special move leaves it. */
function leave(player, familiar, special, item, place) {
  const { Location, Item, ItemOnGroundManager, Misc, RegionManager } = core;
  if (special.to === "pack") return Familiars.stow(player, item);
  if (!special.to) return player.getInventory().adds(item, 1);
  const at = familiar.npc.getLocation(), spread = special.to === "around" ? 1 : 0;
  let tile = new Location(at.getX() + (place ? Misc.getRandom(spread * 2) - spread : 0), at.getY() + (place ? Misc.getRandom(spread * 2) - spread : 0), at.getZ());
  if (RegionManager.blocked(tile, player.getPrivateArea?.() ?? null)) tile = at.clone();
  return ItemOnGroundManager.registerLocation(player, new Item(item, 1), tile);
}

/** The farming patch that an object in the world is. */
function patchOf(player, object) {
  return Main.patches?.find(player, object.getId()) ?? null;
}

const KINDS = {
  hit: hits,
  /** The locusts eat the first food another player carries. */
  famine(player, { npc }, special, aimed) {
    const target = aimed ?? Familiars.victimOf(player), { isFoodItem } = Main.food;
    if (!target?.isPlayer()) { player.sendMessage("You can only use this special move on another player."); return false; }
    if (!fighter(player, target)) return false;
    Familiars.shoot(npc, target, special.projectile);
    target.performGraphic(new core.Graphic(number(special.impact)));
    const food = target.getInventory().getItems().find((item) => isFoodItem(item?.getId()));
    if (food) {
      target.getInventory().deleteNumber(food.getId(), 1);
      target.sendMessage("The locusts eat some of your food!");
    }
    return true;
  },
  /** Scares a monster away: it leaves the fight and walks off. */
  howl(player, familiar, special, aimed) {
    const { npc } = familiar;
    const { Projectile, RegionManager } = core, target = aimed ?? Familiars.victimOf(player) ?? player.getCombat().getTarget();
    if (!target?.isNpc?.()) { player.sendMessage("You can only target monsters with this special move."); return false; }
    if (target.getOwner() || !Familiars.legalTarget(player, target) || !RegionManager.canProjectileAttackTarget(player, target)) {
      player.sendMessage("Your wolf cannot scare that target.");
      return false;
    }
    const at = target.getLocation(), queue = target.getMovementQueue(), size = target.getSize();
    // Followers can share their target's tile. In that case flee from the owner.
    const from = at.equals(npc.getLocation()) ? player.getLocation() : npc.getLocation();
    const dx = Math.sign(at.getX() - from.getX()), dy = Math.sign(at.getY() - from.getY());
    let destination = at;
    if (queue.getMobility().canMove()) {
      for (const [x, y] of dx || dy ? [[dx, dy], [-dy, dx], [dy, -dx]] : [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (let step = 0; step < 3; step++) {
          const next = destination.transform(x, y);
          if (!RegionManager.canMovestart(destination, next, size, size, target.getPrivateArea())) break;
          destination = next;
        }
        if (destination !== at) break;
      }
    }
    if (destination === at) { player.sendMessage("That creature has nowhere to flee."); return false; }
    // Continuing the attack makes the monster retaliate and cancel its escape.
    if (player.getCombat().getTarget() === target) player.getCombat().reset();
    if (familiar.setOn === target) familiar.setOn = null;
    familiar.settles = Math.max(familiar.settles ?? 0, 3);
    target.getCombat().reset();
    queue.addSteps(destination);
    Projectile.createProjectile(npc, target, number(special.projectile), 40, 90, 40, 36).sendProjectile();
    return true;
  },
  boost(player, _familiar, special) {
    raise(player, special.skill, special);
    if (special.and) raise(player, special.and, special);
    if (special.heal) player.heal(special.heal);
    return true;
  },
  heal(player, _familiar, special) {
    player.heal(percentOf(player, core.Skill.HITPOINTS, special.percent));
    return true;
  },
  run(player, _familiar, special) {
    if (player.getRunEnergy() >= 100) { player.sendMessage("You already have full run energy."); return false; }
    player.setRunEnergy(Math.min(100, player.getRunEnergy() + percentOf(player, core.Skill.AGILITY, 50)));
    player.getPacketSender().sendRunEnergy();
    if (special.skill) raise(player, special.skill, special);
    return true;
  },
  /** Brings lowered levels back, for some of your blood. */
  restore(player, _familiar, special) {
    const manager = player.getSkillManager();
    Main.consumables.curePoison(player);
    for (const skill of core.Skill.values()) {
      if (skill === core.Skill.HITPOINTS || skill === core.Skill.PRAYER || skill === summoning(core)) continue;
      const now = manager.getCurrentLevel(skill), full = manager.getMaxLevel(skill);
      if (now < full) manager.setCurrentLevel(skill, Math.min(full, now + Math.ceil(full * special.percent / 100)), true);
    }
    player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(1 + core.Misc.getRandom(special.hurt - 1), core.HitMask.RED)]);
    return true;
  },
  /** Finds things: in your pack, in its own, or on the ground around it. */
  items(player, familiar, special) {
    const { Misc, World } = core, now = World.getProcessCycle();
    if (special.wait && now < (familiar.waits ?? 0)) { player.sendMessage("You must wait one minute until using the macaw's special again."); return false; }
    if (special.to === "pack" && Familiars.space(familiar) < special.count) { player.sendMessage("Your familiar is too full to collect items."); return false; }
    if (!special.to && player.getInventory().getFreeSlots() < special.count) { player.sendMessage("You don't have enough space in your inventory."); return false; }
    if (special.wait) familiar.waits = now + special.wait;
    const count = special.least === undefined ? special.count : special.least + Misc.getRandom(special.count - special.least);
    for (let i = 0; i < count; i++) leave(player, familiar, special, number(special.items[special.first && i === 0 ? 0 : Misc.getRandom(special.items.length - 1)]), i);
    return true;
  },
  outpost(player) {
    const [x, y, z] = VOID_KNIGHTS;
    return core.TeleportHandler.checkReqs(player, new core.Location(x, y, z)) !== false && (core.TeleportHandler.teleport(player, new core.Location(x, y, z), player.getSpellbook().getTeleportType(), false), true);
  },
  /** Eats a raw fish for you, bones and all. */
  swallow(player, _familiar, _special, item) {
    if (!item) { player.sendMessage("To cast Swallow Whole, use the Cast button in your familiar's tab on a raw fish."); return false; }
    if (!RAW_FISH[item]) { player.sendMessage("Your bunyip only swallows raw fish."); return false; }
    player.getInventory().deleteNumber(item, 1);
    player.heal(RAW_FISH[item]);
    player.sendMessage("Your bunyip swallows the fish whole, and you feel reinvigorated.");
    return true;
  },
  /** Makes the egg of a cockatrice of another bird's egg. */
  eggs(player, _familiar, _special, item) {
    if (!item) { player.sendMessage("To cast Ophidian Incubation, use the Cast button in its tab, or an egg on the spirit cobra."); return false; }
    const kind = Object.entries(EGGS).find(([egg]) => number(/^\d+$/.test(egg) ? Number(egg) : egg) === item)?.[1];
    if (!kind) { player.sendMessage("The spirit cobra can only work on an egg."); return false; }
    player.getInventory().deleteNumber(item, 1);
    player.getInventory().adds(number(`summoning:${kind}-egg`), 1);
    return true;
  },
  /** Sends an item to the bank. */
  bank(player, { row, npc }, _special, item) {
    if (!item) { player.sendMessage("To cast Winter Storage, use the Cast button in your familiar's tab on an item."); return false; }
    if (item === number(row.scroll) && player.getInventory().getAmount(item) < 2) { player.sendMessage("The yak refuses to bank the scroll powering its special."); return false; }
    if (!Items.plain(player, item)) { player.sendMessage("The yak can't send something with charges or the like on it."); return false; }
    if (!toBank(player, [[item, 1]]).length) return false;
    npc.forceChat("Baroo!");
    return true;
  },
  /** Its fire makes jewellery of a gold bar, by the mould you carry. */
  smelt(player, _familiar, _special, item) {
    if (!item) { player.sendMessage("To cast Immense Heat, use the Cast button in its tab, or a gold bar on the pyrelord."); return false; }
    if (item !== GOLD_BAR) { player.sendMessage("The pyrelord can only work its heat on gold bars."); return false; }
    const inventory = player.getInventory(), made = JEWELLERY.find(([mould]) => inventory.contains(mould));
    if (!made) { player.sendMessage("You need a jewellery mould for this special move."); return false; }
    inventory.deleteNumber(GOLD_BAR, 1);
    inventory.adds(made[1], 1);
    player.getSkillManager().addExperiences(core.Skill.CRAFTING, made[2]);
    return true;
  },
  /** Grows the stump of a farmed tree into a tree again. */
  regrow(player, _familiar, _special, object) {
    const { patches: Farming, patchModel: Model } = Main;
    if (!object) { player.sendMessage("To cast Regrowth, use the Cast button in your familiar's tab on a tree stump."); return false; }
    const patch = patchOf(player, object), state = patch && Farming.stateFor(player, patch);
    if (!state?.stump) { player.sendMessage("Your familiar can only regrow the stumps of felled trees in a farming patch."); return false; }
    state.stump = false;
    if (state.crop === "WILLOW" && state.checked) Model.resetWillowBranches(state, Date.now());
    Farming.syncPatch(player, patch);
    return true;
  },
  /** Fills an empty compost bin, one time in ten with supercompost. */
  compost(player, _familiar, special, object) {
    const Farming = Main.patches;
    if (!object) { player.sendMessage("To cast Generate Compost, use the Cast button in your familiar's tab on a compost bin."); return false; }
    const patch = patchOf(player, object);
    if (!patch?.type.includes("COMPOST") || Farming.stateFor(player, patch).bin?.count) { player.sendMessage("This scroll can only be used on an empty compost bin."); return false; }
    const count = patch.type === "BIG_COMPOST" ? 30 : 15, better = core.Misc.getRandom(9) === 0;
    Farming.stateFor(player, patch).bin = { count, super: better ? count : 0, tomatoes: 0, tier: better ? 2 : 1, closedAt: Date.now(), open: true };
    core.World.sendLocalGraphics(number(special.impact), object.getLocation());
    Farming.syncPatch(player, patch);
    return true;
  },
  /** The beaver walks to a tree, chops at it for a while, and keeps the log in its pack. */
  multichop(player, familiar, special, object) {
    const { Animation, Graphic, Misc } = core;
    if (!object) { player.sendMessage("To cast Multichop, use the Cast button in your familiar's tab on a tree."); return false; }
    const tree = Main.tree(object.getId(), object.getDefinition()?.getName?.());
    if (!tree?.logId || patchOf(player, object)) { player.sendMessage("Your beaver can only chop naturally growing trees."); return false; }
    if (Familiars.space(familiar) < 1) { player.sendMessage("Your beaver's pack is too full to store any more logs."); return false; }
    let chopped = 0;
    familiar.work = {
      at: object,
      step(npc, there) {
        if (!there) return true;
        if (chopped % CHOP_ANIMATION_TICKS === 0) {
          npc.performAnimation(new Animation(number(special.animation)));
          npc.performGraphic(new Graphic(number(special.graphic)));
        }
        if (++chopped < CHOP_TICKS) return true;
        const logs = LOGS.filter(([level]) => level <= tree.requiredLevel), [, log] = logs[Misc.getRandom(logs.length - 1)];
        Familiars.stow(player, log);
        player.sendMessage(`Your beaver chops the tree and stashes some ${core.ItemDefinition.forId(log).getName().toLowerCase()} in its pack.`);
        return false;
      },
    };
    return true;
  },
  /** Sends all essence to the bank, what the titan carries as well. */
  essence(player, { items }) {
    const inventory = player.getInventory(), sent = [1436, 7936].map((id) => [id, Items.plain(player, id), items[id] ?? 0]).filter(([, carried, held]) => carried + held > 0);
    if (!sent.length) { player.sendMessage("You have no essence for your familiar to bank."); return false; }
    const gone = toBank(player, sent);
    for (const id of gone) delete items[id];
    if (gone.length) Familiars.save(player);
    return gone.length > 0;
  },
};

/** Sends [item, how many of the inventory, how many of the familiar] rows to the bank, and says which items went. */
function toBank(player, items) {
  const sent = [];
  for (const [id, amount, held = 0] of items) {
    const tab = core.Bank.getTabForItem(player, id), bank = player.getBank(tab);
    if (bank.getFreeSlots() <= 0 && !bank.contains(id)) { player.sendMessage("Your bank is full."); break; }
    if (amount) Items.takePlain(player, id, amount);
    bank.adds(id, amount + held);
    sent.push(id);
  }
  if (sent.length) player.sendMessage("Your familiar sent it to your bank.");
  return sent;
}

/** The part that every special move has: the scroll, the points, the arms of its owner and the experience. False when it can't be done now, and it said why. */
function mayCast(player, { row, points, busyUntil }, who = "Your familiar") {
  const scroll = number(row.scroll);
  if (core.World.getProcessCycle() < busyUntil) return player.sendMessage(`${who} is busy.`), false;
  if (points < row.specialCost) return player.sendMessage(`${who} does not have enough special move points left.`), false;
  if (!Headgear.supplies(player, scroll) && !player.getInventory().contains(scroll)) return player.sendMessage("You do not have enough scrolls left to do this special move."), false;
  return true;
}

function spend(player, gain, familiar) {
  const { row } = familiar, scroll = number(row.scroll);
  familiar.busyUntil = core.World.getProcessCycle() + 3;
  familiar.points -= row.specialCost;
  if (Headgear.supplies(player, scroll)) Headgear.spend(player);
  else player.getInventory().deleteNumber(scroll, 1);
  player.performAnimation(new core.Animation(animation(7660)));
  player.performGraphic(new core.Graphic(row.special?.hands ? number(row.special.hands) : graphic(1316)));
  core.Sounds.sendSound(player, new core.Sound(4161, 1, 0, 0));
  gain(player, row.scrollXp);
}

/** Does the special move, on `target` when the player aimed it: a fighter, an item's id or an object. */
function cast(player, gain, target = null) {
  const familiar = Familiars.of(player), { Animation, Graphic } = core;
  if (!familiar) return player.sendMessage("You don't have a follower.");
  const { row, npc } = familiar, { special } = row;
  if (familiar.dying || familiar.work) return player.sendMessage("Your familiar is busy.");
  if (!mayCast(player, familiar)) return;
  // Something else may do the move in its own way: the quest's Howl, and the moves of another plugin's familiars. `refused`: it isn't possible now, and it said why.
  const request = { player, familiar, target, done: false, refused: false };
  api.emitCustomEvent("summoning:special", request);
  if (request.refused || !request.done && !KINDS[special.kind]?.(player, familiar, special, target)) return;
  spend(player, gain, familiar);
  Familiars.save(player);
  if (special.animation) npc.performAnimation(new Animation(number(special.animation)));
  if (special.graphic) npc.performGraphic(new Graphic(number(special.graphic)));
  if (special.owner) Familiars.later(OWNER_TICKS, () => player.performGraphic(new Graphic(number(special.owner))));
}

/** Casts at what the player used a button of the familiar's tab on. */
function aim(player, gain, kind, target) {
  const familiar = Familiars.of(player);
  if (!familiar) return player.sendMessage("You don't have a follower.");
  if (aimOf(familiar.row) !== kind) return player.sendMessage("Nothing interesting happens.");
  if (kind === "fighter" && (!Familiars.legalTarget(player, target) || !core.RegionManager.canProjectileAttackTarget(player, target))) {
    return player.sendMessage("Your familiar cannot target that.");
  }
  return cast(player, gain, target);
}

/** The Cast button on an NPC (summoning.hooks.js). */
let aimAt = () => {};

function start(pluginApi, gain) {
  api = pluginApi;
  core = api.core;
  const { GROUPS } = require("./Layout.Summoning.js"), ours = (event) => event.spellWidget >>> 16 === GROUPS.details;
  aimAt = (player, npc) => aim(player, gain, "fighter", npc);
  api.onCustomEvent("magic:spell-on-player", (event) => {
    if (!ours(event)) return;
    event.handled = true;
    aim(event.player, gain, "fighter", event.target);
  });
  api.onSpellOnObject((event) => {
    if (!ours(event)) return;
    event.handled = true;
    aim(event.player, gain, "object", event.object);
  });
  api.onSpellOnItem((event) => {
    if (!ours(event)) return;
    event.handled = true;
    aim(event.player, gain, "item", event.itemId);
  });
}

module.exports = { aimAt: (player, npc) => aimAt(player, npc), start, cast, mayCast, spend, aimOf, KINDS, RAW_FISH, EGGS };
