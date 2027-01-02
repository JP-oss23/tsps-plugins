"use strict";

/**
 * What the Emberdeep pays. Kills and gathering there give living embers, more of them the deeper you are and the longer
 * you have stayed. They cannot be banked or traded and lie where you die. Carried out through a rift they set into
 * emberstones, which are yours. A pack without the two items, or a server that has items turned off, pays nothing.
 */
const MOST = 2_147_483_647;
const HEAT_TICKS = 200;
const HEAT_STEPS = 10;
const HEAT_EACH = 0.2;
/** Gathered experience for one ember at level 1, with no heat. */
const EXPERIENCE = 60;
const GATHERING = ["MINING", "WOODCUTTING", "FISHING", "HUNTER"];

const stepOf = (ticks) => Math.min(HEAT_STEPS, Math.floor(ticks / HEAT_TICKS));
const depthOf = (level) => 0.5 + level / 50;

function attach(ground) {
  const { api, core, rules } = ground;
  const { ember, stone } = rules.items ?? {};
  const pays = Number.isInteger(ember) && Number.isInteger(stone);
  /** Ticks spent down there since coming in, not counting Lantern Hold. Leaving, dying and logging out forget it. */
  const heat = new WeakMap();
  /** Experience towards the next ember. */
  const gathered = new WeakMap();
  /** Those whom a rift has just taken, and those who died: their embers are settled. */
  const settled = new WeakSet();
  const timesOf = (player) => 1 + HEAT_EACH * stepOf(heat.get(player) ?? 0);
  const levelOf = (at) => ground.levelAt(at.getX(), at.getY());
  const held = (player) => player.getInventory().getAmount(ember);

  function give(player, amount, where) {
    const inventory = player.getInventory();
    const has = held(player);
    const add = Math.min(amount, MOST - has);
    if (add < 1) return;
    if (has > 0 || inventory.getFreeSlots() > 0) inventory.adds(ember, add);
    else core.ItemOnGroundManager.registerLocation(player, new core.Item(ember, add), where);
  }

  function killed({ killer, npc }) {
    if (!killer?.isPlayer?.() || !npc || !ground.inside(npc.getLocation())) return;
    const combat = npc.getDefinition()?.getCombatLevel?.() || 1;
    give(killer, Math.max(1, Math.round(combat / 10 * depthOf(levelOf(npc.getLocation())) * timesOf(killer))), npc.getLocation().clone());
  }

  function gathers({ player, skill, experience }) {
    const at = player.getLocation();
    if (!ground.inside(at) || !GATHERING.some((name) => core.Skill[name] === skill)) return;
    const total = (gathered.get(player) ?? 0) + Number(experience) * depthOf(levelOf(at)) * timesOf(player);
    const embers = Math.floor(total / EXPERIENCE);
    gathered.set(player, total - embers * EXPERIENCE);
    if (embers > 0) give(player, embers, at.clone());
  }

  /** Before the death takes what it takes: every living ember falls, kept items or not, to the killer first. */
  function died({ player, killer, location }) {
    const below = ground.inside(location);
    if (below) settled.add(player);
    heat.delete(player);
    const had = held(player);
    if (had < 1) return;
    player.getInventory().deleteNumber(ember, had);
    if (below) core.ItemOnGroundManager.registerLocation(killer?.isPlayer?.() ? killer : player, new core.Item(ember, had), location.clone());
  }

  if (pays) {
    api.onNpcDeath(killed);
    api.onExperienceGained(gathers);
    api.onCustomEvent("player:death-bones", died);
  }
  api.onCanBankItem((event) => {
    const isEmber = pays && event.item?.getId?.() === ember;
    if (!isEmber && !ground.inside(event.player?.getLocation?.())) return;
    event.allow = false;
    if (!event.quiet) event.player.sendMessage(isEmber ? "Living embers can't be banked. Carry them out through a rift." : "Lantern Hold hands out what is yours, but takes nothing in.");
  });

  return {
    pays, killed, gathers, died,
    tick(player) {
      if (!pays || ground.inHold(player.getLocation())) return;
      const before = heat.get(player) ?? 0;
      heat.set(player, before + 1);
      if (stepOf(before + 1) !== stepOf(before)) player.sendMessage(`The deep grows used to you. You now find ${timesOf(player).toFixed(1)} times as many embers.`);
    },
    /** Through a rift: the embers set. `worth` is what this way out is worth. */
    carryOut(player, worth) {
      settled.add(player);
      heat.delete(player);
      const inventory = player.getInventory();
      const had = pays ? held(player) : 0;
      if (had < 1) {
        player.sendMessage("You climb out into the daylight.");
        return;
      }
      const stones = Math.min(MOST - inventory.getAmount(stone), Math.max(1, Math.floor(had * worth)));
      inventory.deleteNumber(ember, had);
      if (stones > 0) inventory.adds(stone, stones);
      player.sendMessage(`In the daylight your ${had.toLocaleString("en-US")} living embers set into ${stones.toLocaleString("en-US")} emberstones.`);
    },
    /** Out by any other way (staff, an event): the embers go out. */
    left(player, logout) {
      heat.delete(player);
      if (settled.delete(player) || logout || !pays) return;
      ground.later(1, () => {
        if (player.isRegistered?.() === false || ground.inside(player.getLocation())) return;
        const had = held(player);
        if (had < 1) return;
        player.getInventory().deleteNumber(ember, had);
        player.sendMessage("Away from the deep, your living embers go out.");
      });
    },
  };
}

module.exports = { attach };
