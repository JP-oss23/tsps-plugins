"use strict";

// The incubator beside each pet shop: an egg goes in, and after a while a baby pet comes out. It holds one egg per player, whichever
// of the incubators they use. The object looks at a varp of its own, so each player sees their own egg.

const { number } = require("./Data.Summoning.js");
const Items = require("./Items.Summoning.js");
const Pets = require("./Pets.Summoning.js");

const INCUBATORS = [number("summoning:incubator"), number("summoning:incubator-empty"), number("summoning:incubator-egg")];
const VARP = 7960, ATTRIBUTE = "summoning:incubator";
const MINUTE = 60_000;
const UNKNOWN = "You don't recognise the egg in it. It stays in there for now.";
/** Egg: what comes out, the level it needs and how many minutes it takes. */
const EGGS = {
  "summoning:penguin-egg": ["penguin", 30, 30], "summoning:raven-egg": ["raven", 50, 30],
  5077: ["saradomin_owl", 70, 60], 5076: ["zamorak_hawk", 70, 60], 5078: ["guthix_raptor", 70, 60],
  "summoning:vulture-egg": ["vulture", 85, 60], "summoning:chameleon-egg": ["chameleon", 90, 60],
  "summoning:red-dragon-egg": ["baby_dragon", 99, 60], "summoning:blue-dragon-egg": ["baby_dragon_1", 99, 60],
  "summoning:green-dragon-egg": ["baby_dragon_2", 99, 60], "summoning:black-dragon-egg": ["baby_dragon_3", 99, 60],
};
const eggs = new Map(Object.entries(EGGS).map(([egg, row]) => [number(/^\d+$/.test(egg) ? Number(egg) : egg), row]));

let core = null, levelOf = null;

/** The egg of a player with its number of now (undefined when its plugin is gone; it stays where it is then). */
function inside(player) {
  const egg = player.getAttribute(ATTRIBUTE);
  return egg ? { ...egg, item: Items.known(egg.item) } : null;
}
const keep = (player, egg) => player.setAttribute(ATTRIBUTE, egg && { ...egg, item: Items.saved(egg.item) });
const show = (player) => player.getPacketSender().sendConfig(VARP, inside(player) ? 1 : 0);
const nameOf = (item) => core.ItemDefinition.forId(item).getName().toLowerCase();
/** Different looks of the same animal: any of them can come out. */
function hatch(key) {
  const looks = Pets.PETS.filter((pet) => pet.key === key || (!key.startsWith("baby_dragon") && pet.kind === key));
  return number(looks[core.Misc.getRandom(looks.length - 1)].stages[0].item);
}

function place(player, item) {
  const row = eggs.get(item);
  if (!row) return player.sendMessage("Nothing interesting happens.");
  const egg = inside(player), [, level, minutes] = row;
  if (egg) return player.sendMessage(egg.ready <= Date.now() ? "Your previous egg has finished hatching, take it out first." : "You already have an egg in this incubator.");
  if (levelOf(player) < level) return player.sendMessage(`You need a Summoning level of ${level} to incubate this egg.`);
  player.getInventory().deleteNumber(item, 1);
  player.performAnimation(new core.Animation(833));
  keep(player, { item, ready: Date.now() + minutes * MINUTE, told: false });
  show(player);
  player.sendMessage("You place the egg in the incubator.");
}

function inspect(player) {
  const egg = inside(player);
  if (!egg) return player.sendMessage("The incubator is currently empty.");
  if (!eggs.has(egg.item)) return player.sendMessage(UNKNOWN);
  if (egg.ready <= Date.now()) return player.sendMessage("The egg inside has finished incubating.");
  player.sendMessage(`There is currently a ${nameOf(egg.item)} incubating.`);
}

function take(player) {
  const egg = inside(player);
  if (!egg || !eggs.has(egg.item)) return inspect(player);
  if (egg.ready > Date.now()) return player.sendMessage("That egg hasn't finished incubating!");
  if (player.getInventory().isFull()) return player.sendMessage("You don't have enough inventory space.");
  const pet = hatch(eggs.get(egg.item)[0]);
  keep(player, null);
  show(player);
  player.getInventory().adds(pet, 1);
  player.sendMessage(`You take your ${nameOf(pet)} out of the incubator.`);
}

function start(api, summoningLevel) {
  core = api.core;
  levelOf = summoningLevel;
  api.persistAttribute(ATTRIBUTE, null);
  api.onPlayerLogin(({ player }) => show(player));
  api.onObjectInteraction((event) => {
    if (!INCUBATORS.includes(event.objectId)) return;
    event.handled = true;
    // Take-egg is the first option once there is an egg in it.
    if (inside(event.player) && event.clickType === 1) take(event.player);
    else inspect(event.player);
  });
  api.onItemOnObject((event) => {
    if (!INCUBATORS.includes(event.objectId)) return;
    event.handled = true;
    place(event.player, event.itemId);
  });
  api.onPlayerProcess(({ player }) => {
    const egg = inside(player);
    if (!egg || egg.told || !eggs.has(egg.item) || egg.ready > Date.now()) return;
    keep(player, { ...egg, told: true });
    player.sendMessage(`Your ${nameOf(egg.item)} has finished hatching.`);
  });
}

module.exports = { start, place, take, inspect, eggs, ATTRIBUTE };
