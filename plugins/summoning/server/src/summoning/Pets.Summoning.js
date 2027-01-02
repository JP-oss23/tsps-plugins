"use strict";

// The pets of 2009: they come from the pet shop, box traps, eggs and some monsters, need a Summoning level, get hungry, grow up and
// talk. The server's own pet plugin does the following, dropping and picking up; this file only adds what it does not have.

const { number } = require("./Data.Summoning.js");
const Familiars = require("./Familiars.Summoning.js");
const Main = require("../Game.js").main();
const { pets: PETS, talk: TALK } = require("./pets.json");

/** A pet's own time goes in half minutes. */
const STEP_TICKS = 50;
/** In percent: a baby and a grown pet get hungry at another speed. */
const HUNGER = { baby: 1.25, grown: 0.9 }, HUNGRY = 75, STARVING = 90, FED = 15;
/** The chance in 100 of a sound in each half minute. */
const SOUND_CHANCE = 12;
const ATTRIBUTE = "summoning:pets";
const CURRENT = "pets:current";
const STAGES = ["baby", "grown", "overgrown"];
/** The chance in 100 that a monster drops one of these. The numbers for the eggs are those of 2009's drops; crab and parrot are estimates. */
const GECKOS = new Set(["", "-1", "-2", "-3", "-4"].map((end) => number(`summoning:wild-gecko${end}`)));
const DROPS = {
  vulture: ["vulture-egg", 5], "red dragon": ["red-dragon-egg", 0.25], "blue dragon": ["blue-dragon-egg", 0.25],
  "green dragon": ["green-dragon-egg", 0.25], "black dragon": ["black-dragon-egg", 0.25], "rock crab": ["pet-giant-crab", 0.5], pirate: ["pet-ex-ex-parrot", 0.2],
};

let api = null, core = null, levelOf = null;
/** Each stage by its item and by its NPC. */
const byItem = new Map(), byNpc = new Map();
for (const pet of PETS) pet.stages.forEach(({ item, npc }, stage) => {
  byItem.set(number(item), { pet, stage });
  byNpc.set(number(npc), { pet, stage });
});

/** The rows that the server's pet plugin takes in. */
const rows = () => [...byItem].map(([itemId, { pet, stage }]) => ({ petId: number(pet.stages[stage].npc), itemId, enumName: `SUMMONING_${pet.key}_${stage}`.toUpperCase(), reclaimable: false }));

/** How hungry and how grown a player's pet is, by the pet's kind. */
function stateOf(player, pet) {
  const all = player.getAttribute(ATTRIBUTE) ?? {};
  return all[pet.key] ?? { hunger: 0, growth: 0 };
}
const keep = (player, pet, state) => player.setAttribute(ATTRIBUTE, { ...player.getAttribute(ATTRIBUTE), [pet.key]: state });

/** The player's pet that is out, when it is one of these. */
function out(player) {
  const npc = player.getAttribute(CURRENT), known = npc?.isRegistered?.() ? byNpc.get(npc.getId()) : null;
  return known ? { npc, ...known } : null;
}

// The base pet service reports registered pets. A pet still waiting for its index also needs its place.
function hasFollower(player) {
  const request = { player };
  api.emitCustomEvent(CURRENT, request);
  const npc = request.pet ?? player.getAttribute(CURRENT);
  if (!npc || npc.getOwner() !== player) return false;
  return npc.isRegistered() ? core.World.getNpcs().get(npc.getIndex()) === npc : core.World.getAddNPCQueue().includes(npc);
}

const any = (list) => list[core.Misc.getRandom(list.length - 1)];

function grow(player, npc, pet, stage) {
  const next = pet.stages[stage + 1];
  api.emitCustomEvent("pets:replace-follower", { player, npc, npcId: number(next.npc), itemId: number(next.item) });
  player.sendMessage("Your pet has grown larger.");
}

/** Half a minute of a pet's life. */
function step(player) {
  const { npc, pet, stage } = out(player), before = stateOf(player, pet), state = { ...before };
  state.hunger = Math.min(100, state.hunger + (stage ? HUNGER.grown : HUNGER.baby));
  if (state.hunger >= 100) {
    api.emitCustomEvent("pets:release", { player, npc });
    keep(player, pet, undefined);
    return player.sendMessage("<col=ff0000>Your pet has run away.");
  }
  const passed = (mark) => before.hunger < mark && state.hunger >= mark;
  if (passed(STARVING)) player.sendMessage("<col=ff0000>Your pet is starving, feed it before it runs off.");
  else if (passed(HUNGRY)) player.sendMessage("<col=ff0000>Your pet is getting hungry.");
  if (pet.growth && pet.stages[stage + 1]) {
    state.growth += pet.growth;
    if (state.growth >= 100) {
      state.growth = 0;
      keep(player, pet, state);
      return grow(player, npc, pet, stage);
    }
  }
  keep(player, pet, state);
  const sounds = state.hunger >= HUNGRY ? pet.hungry : pet.idle;
  if (sounds.length && core.Misc.getRandom(99) < SOUND_CHANCE) npc.forceChat(any(sounds));
}

/** Food for a pet that is out. True when the item was used on one of these pets. */
function feed(player, target, item) {
  const mine = out(player);
  if (!mine || mine.npc !== target) return byNpc.has(target.getId());
  const { pet } = mine, state = stateOf(player, pet);
  if (!pet.food.some((food) => number(food) === item)) player.sendMessage("Your pet doesn't seem interested in that.");
  else {
    player.getInventory().deleteNumber(item, 1);
    player.performAnimation(new core.Animation(827));
    keep(player, pet, { ...state, hunger: Math.max(0, state.hunger - FED) });
    player.sendMessage(`Your pet happily eats the ${core.ItemDefinition.forId(item).getName().toLowerCase()}.`);
  }
  return true;
}

function talk(player) {
  const { npc, pet, stage } = out(player), { startDialogue } = Main.quests;
  const fits = (TALK[pet.kind] ?? []).filter((row) => (!row.stage.length || row.stage.includes(STAGES[stage])) && (!row.with || row.with.some((item) => player.getInventory().contains(number(item)))));
  const lines = fits.length ? any(fits).lines : [{ npc: any(pet.idle.length ? pet.idle : ["..."]) }];
  startDialogue(api, player, { npcId: npc.getId() }, lines.map((line) => line.npc ? { npc: [line.npc] } : { player: [line.player] }));
}

/** Estimates: where these came from in 2009 is not in OSRS (the Phoenix lair), or was never written down. */
const CHAMELEON_EGG = 1 / 50, EGGLING = 1 / 5000;

/** A box trap with a gecko in it sometimes holds a chameleon egg as well. */
const hunted = (request) => {
  if (!GECKOS.has(request.npcId) || Math.random() >= CHAMELEON_EGG) return;
  request.rewards.push([number("summoning:chameleon-egg"), 1]);
};

/** A phoenix that is out sometimes hatches an eggling, for who has none. */
function hatch(player) {
  const { row, npc } = Familiars.of(player) ?? {};
  if (row?.name !== "Phoenix" || Math.random() >= EGGLING) return;
  const eggling = number(`summoning:pet-${any(["cute", "mean"])}-phoenix-eggling`);
  if (player.getInventory().getFreeSlots() < 1 || player.getInventory().contains(eggling)) return;
  player.getInventory().adds(eggling, 1);
  npc.forceChat("Squawk!");
  player.sendMessage("Your phoenix rises from its ashes with an eggling under its wing.");
}

const drop = (event) => {
  const row = DROPS[String(event.npc?.getCurrentDefinition?.()?.getName?.() ?? "").toLowerCase()];
  if (row && Array.isArray(event.drops) && Math.random() * 100 < row[1]) event.drops.push({ itemId: number(`summoning:${row[0]}`), amount: 1 });
};

function start(pluginApi, summoningLevel) {
  api = pluginApi;
  core = api.core;
  levelOf = summoningLevel;
  api.persistAttribute(ATTRIBUTE, null);
  api.onCustomEvent("pets:can-drop", (request) => {
    if (request.message) return;
    const known = byItem.get(request.itemId);
    if (Familiars.of(request.player)) request.message = "You already have a follower.";
    else if (known && levelOf(request.player) < known.pet.level) request.message = `You need a Summoning level of ${known.pet.level} to raise this pet.`;
  });
  api.onCustomEvent("pets:interact", (request) => {
    if (!byNpc.has(request.npc.getId())) return;
    request.handled = true;
    talk(request.player);
  });
  api.onItemOnNpc((event) => {
    if (!event.handled && feed(event.player, event.target, event.itemId)) event.handled = true;
  });
  api.onCustomEvent("npc-drops:roll", drop);
  api.onCustomEvent("hunter:rewards", hunted);
  api.onPlayerProcess(({ player }) => {
    hatch(player);
    const mine = out(player);
    if (!mine) return;
    mine.npc.summoningTicks = (mine.npc.summoningTicks ?? 0) + 1;
    if (mine.npc.summoningTicks % STEP_TICKS === 0) step(player);
  });
  // Raw fishing bait becomes food for the birds.
  api.onItemOnItem((event) => {
    const pair = [event.usedItemId, event.usedWithItemId], { PESTLE_AND_MORTAR, FISHING_BAIT } = core.ItemIdentifiers;
    if (!pair.includes(PESTLE_AND_MORTAR) || !pair.includes(FISHING_BAIT)) return;
    event.handled = true;
    const amount = event.player.getInventory().getAmount(FISHING_BAIT);
    event.player.getInventory().deleteNumber(FISHING_BAIT, amount);
    event.player.getInventory().adds(number("summoning:ground-fishing-bait"), amount);
    event.player.performAnimation(new core.Animation(364));
    event.player.sendMessage("You grind the fishing bait into a powder.");
  });
}

module.exports = { start, rows, out, hasFollower, stateOf, keep, step, feed, byItem, byNpc, PETS, DROPS, hunted };
