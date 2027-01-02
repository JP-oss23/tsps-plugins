"use strict";

// What a familiar does besides fighting, carrying and its special move: it talks (talk.json, see README about where that comes from),
// says something now and then, works on what is used on it, and some have an option of their own.

const Familiars = require("./Familiars.Summoning.js");
const Specials = require("./Specials.Summoning.js");
const Main = require("../Game.js").main(), { DialogueExpression } = require("../Game.js").core();
const TALK = require("./talk.json");
const { number, summoning, animation, graphic } = require("./Data.Summoning.js");

/** It says something once in this many ticks, half of the time. */
const CHAT_TICKS = 50;
/** The bunyip and the void spinner heal their owner a little, once in this many ticks. */
const MEND_TICKS = 25;
const ESSENCE = 7936, EARTH_RUNE = 557, NATURE_RUNE = 561, WATER_RUNE = 555, CANNONBALL = 2;
const BOWL = 1923, HOT_WATER = 4456, GLORIES = [1704, 1706, 1708, 1710], CHARGED_GLORY = 1712;
/** Where some familiars take their owner, and how the refusal calls them. */
const PLACES = { graahk: [2786, 3002, "the graahk"], kyatt: [2326, 3636, "the kyatt"], larupia: [2556, 2913, "the larupia"], lava: [3030, 3838, "the lava titan"] };
const TELEPORT_WILDERNESS = 20;
/** The ores that a desert wyrm digs for, the best last. */
const BURROW = ["Copper rocks", "Tin rocks", "Clay rocks", "Blurite rocks", "Iron rocks"], BURROW_RANGE = 7, BURROW_TICKS = 8;
/** The options of the overlord and the smoke devil: their magic at once, for points of the skill. */
const BLASTS = { Drown: 7, Flames: 15 }, BLAST_POINTS = 2, CURE_POINTS = 2;
const MOODS = { Quiz: "DEFAULT", Laugh: "LAUGHING", Angry: "ANGRY_1", Shock: "DISTRESSED", Sad: "SAD", Scared: "DISTRESSED", Shifty: "EVIL", Frustrated: "ANNOYED", Drunk: "DISORIENTED_LEFT" };

let api = null, core = null, skill = null, gain = null;

/** What it says. A row of another plugin brings its own. */
const talkOf = (row) => row.talk ? row : TALK[row.name];

/** What the player has on them, by a part of its name. */
const carries = (player, pattern) => player.getInventory().getItems().some((item) => item?.getId() > 0 && pattern.test(item.getDefinition().getName()));
const wears = (player, pattern) => player.getEquipment().getItems().some((item) => item?.getId() > 0 && pattern.test(item.getDefinition().getName()));
const healthy = (player) => player.getHitpoints() / player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
const heldBy = (player) => Familiars.held(Familiars.of(player));
/** How far the player's talk with a giant ent is: it says one word at a time. */
const entWords = new WeakMap();

const CONDITIONS = {
  toad: (player) => carries(player, /^Swamp toad$/i),
  busy: (player) => Boolean(Familiars.of(player).work),
  logs: (player) => carries(player, /logs$/i),
  tired: (player) => player.getRunEnergy() < 12,
  rawFish: (player) => carries(player, /^(raw|leaping) /i),
  carries: (player) => heldBy(player) > 0,
  mirrorShield: (player) => wears(player, /^Mirror shield$/i),
  pickaxe: (player) => wears(player, /pickaxe/i),
  tinderbox: (player) => carries(player, /^Tinderbox$/i),
  papayas: (player) => player.getInventory().getAmount(5972) > 3,
  chinchompas: (player) => carries(player, /chinchompa/i),
  fremennik(player) {
    const quest = { player, key: "fremennik_trials", complete: null };
    api.emitCustomEvent("quest:is-complete", quest);
    return quest.complete === true;
  },
  sharks: (player) => player.getInventory().getAmount(383) >= 2,
  horns: (player) => wears(player, /guthan's helm|berserker helm|archer helm|dragon med helm|bandos/i),
  fireCape: (player) => carries(player, /^Fire cape/i) || wears(player, /^Fire cape/i),
  net: (player) => carries(player, /butterfly net/i) || wears(player, /butterfly net/i),
  charos: (player) => wears(player, /ring of charos/i),
  keris: (player) => carries(player, /^Keris/i) || wears(player, /^Keris/i),
  flies: (player) => carries(player, /^Flies$/i),
  upTo8: (player) => heldBy(player) <= 8,
  has9: (player) => heldBy(player) === 9,
  has10: (player) => heldBy(player) === 10,
  has11: (player) => heldBy(player) === 11,
  prayerPotion: (player) => carries(player, /^Prayer potion/i),
  bones: (player) => carries(player, /bones$/i),
  wool: (player) => carries(player, /^(ball of|black) wool|^ball of black wool/i),
  snelm: (player) => wears(player, /snelm/i),
  hurt60: (player) => healthy(player) < 0.6,
  hurt50: (player) => healthy(player) < 0.5,
  stage0: (player) => (entWords.get(player) ?? 0) === 0,
  stage1: (player) => entWords.get(player) === 1,
  stage2: (player) => entWords.get(player) === 2,
};

/** The lines that count for this player now: up to the first end, with one of each set of talks. */
function linesFor(player, steps, lines = []) {
  for (const step of steps) {
    if (step.end) return { lines, ended: true };
    const inner = step.any ? step.any[core.Misc.getRandom(step.any.length - 1)] : step.if ? CONDITIONS[step.if](player) ? step.then : [] : null;
    if (!inner) lines.push(step);
    else if (linesFor(player, inner, lines).ended) return { lines, ended: true };
  }
  return { lines, ended: false };
}

function teleport(player, name) {
  const [x, y, who] = PLACES[name], { TeleportHandler, Location } = core;
  if (dangerousLevel(player) > TELEPORT_WILDERNESS) return player.sendMessage(`You cannot teleport with ${who} above level ${TELEPORT_WILDERNESS} wilderness.`);
  const to = new Location(x, y, 0);
  if (TeleportHandler.checkReqs(player, to) !== false) TeleportHandler.teleport(player, to, player.getSpellbook().getTeleportType(), false);
}
const dangerousLevel = (player) => core.Wilderness.isIn(player) ? player.getWildernessLevel() : 0;

/** Plays the lines up to a choice in the chatbox. The head moves as the familiar's own does. */
function play(player, npcId, head, lines) {
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue, StatementDialogue, ActionDialogue } = core;
  const chain = new DialogueChainBuilder(), text = (line) => line.replaceAll("$name", player.getUsername());
  const stop = lines.findIndex((step) => step.choice || step.teleport), said = stop === -1 ? lines : lines.slice(0, stop);
  let count = 0;
  for (const step of said) {
    if (step.stage !== undefined) entWords.set(player, step.stage);
    else if (step.npc) chain.add(new NpcDialogue(count++, npcId, text(step.npc), undefined, head));
    else if (step.player) chain.add(new PlayerDialogue(count++, text(step.player), DialogueExpression[MOODS[step.mood]] ?? DialogueExpression.HAPPY));
    else chain.add(new StatementDialogue(count++, text(step.say)));
  }
  const next = lines[stop];
  const go = () => {
    player.getDialogueManager().reset();
    if (next?.choice) {
      return api.sendMultiChatboxPrompt(player, "Select an Option", ...next.choice.flatMap(({ text: option, echo, next: after }) => [option, () => play(player, npcId, head, [...echo ? [{ player: option }] : [], ...linesFor(player, after).lines])]));
    }
    player.getPacketSender().sendInterfaceRemoval();
    if (next) teleport(player, next.teleport);
  };
  if (!count) return go();
  chain.add(new ActionDialogue(count, { execute: go }));
  player.getDialogueManager().startDialogues(chain);
}

function talk(player) {
  const { row } = Familiars.of(player);
  const head = row.headAnimation ? number(row.headAnimation) << 16 >> 16 : undefined;
  play(player, number(row.npc), head, linesFor(player, talkOf(row).talk).lines);
}

// ---- The options of their own ----

/** Uses points of the skill, if there are enough. */
function pay(player, points) {
  const manager = player.getSkillManager(), now = manager.getCurrentLevel(skill);
  if (now < points) { player.sendMessage("You do not have enough summoning points to do that."); return false; }
  manager.setCurrentLevel(skill, now - points, true);
  return true;
}

function burrow(player) {
  const { MapObjects, Animation, Graphic, Item, ItemOnGroundManager, World } = core, familiar = Familiars.of(player), { npc } = familiar;
  const at = player.getLocation(), found = new Set();
  for (let x = -BURROW_RANGE; x <= BURROW_RANGE; x++) for (let y = -BURROW_RANGE; y <= BURROW_RANGE; y++) {
    found.add(MapObjects.getType(at.transform(x, y), 10, player.getPrivateArea?.() ?? null)?.getDefinition()?.getName?.());
  }
  const name = BURROW.findLast((rocks) => found.has(rocks));
  const rock = name && Main.rock(name);
  if (!rock) return player.sendMessage("There are no rocks around here for the desert wyrm to mine from!");
  if (World.getProcessCycle() < familiar.busyUntil) return player.sendMessage("Your familiar is busy.");
  familiar.busyUntil = World.getProcessCycle() + BURROW_TICKS;
  npc.performAnimation(new Animation(animation(7800)));
  npc.performGraphic(new Graphic(graphic(1412)));
  Familiars.later(BURROW_TICKS, () => {
    if (Familiars.of(player) !== familiar || familiar.npc !== npc) return;
    Familiars.call(player);
    ItemOnGroundManager.registerLocation(player, new Item(rock.oreId, 1), familiar.npc.getLocation().clone());
  });
}

function blast(player, max) {
  const familiar = Familiars.of(player), { npc, row } = familiar, { World, Animation, Graphic } = core;
  const target = Familiars.victimOf(player);
  if (!target) return player.sendMessage("Your familiar has no target to attack.");
  if (World.getProcessCycle() < familiar.busyUntil) return player.sendMessage("Your familiar is busy.");
  if (!pay(player, BLAST_POINTS)) return;
  familiar.busyUntil = World.getProcessCycle() + row.attack.speed;
  npc.performAnimation(new Animation(number(row.attack.animation)));
  if (row.attack.graphic) npc.performGraphic(new Graphic(number(row.attack.graphic)));
  Familiars.hit(player, target, max, row.attack.projectile ? 1 + Familiars.shoot(npc, target, row.attack.projectile) : 1);
}

function cure(player) {
  const { npc } = Familiars.of(player), { Animation, Graphic, Sounds, Sound } = core;
  if (!player.isPoisoned()) return player.sendMessage("You're not suffering from poison!");
  if (!pay(player, CURE_POINTS)) return;
  npc.performAnimation(new Animation(animation(8267)));
  npc.performGraphic(new Graphic(graphic(1356)));
  Sounds.sendSound(player, new Sound(4372, 1, 0, 0));
  Main.consumables.curePoison(player);
}

const special = (player, action) => action === "Burrow" ? burrow(player) : action === "Cure" ? cure(player) : blast(player, BLASTS[action]);

// ---- What is used on them ----

const swap = (player, from, to, amount = 1) => { player.getInventory().deleteNumber(from, 1); player.getInventory().adds(to, amount); };

/** Lights logs where the familiar stands, without a tinderbox. False for what is no logs. */
function light(player, item) {
  const logs = Main.firemaking, log = logs?.log(item), { npc, row } = Familiars.of(player);
  const name = row.name.toLowerCase();
  if (!log) return player.sendMessage(`The ${name} only burns logs.`);
  if (!logs.canPlayerBurnLog(player, item)) return player.sendMessage(`You need a Firemaking level of ${log.requiredLevel} to burn this.`);
  const at = npc.getLocation().clone();
  if (!logs.canLightFireAt(player, at, player.getPrivateArea?.())) return;
  player.getInventory().deleteNumber(item, 1);
  npc.performAnimation(new core.Animation(animation(row.name === "Pyrelord" ? 8085 : 7871)));
  Familiars.later(2, () => {
    logs.spawnFire(player, at, log);
    logs.grantFiremakingLogXp(player, log);
    player.getSkillManager().addExperiences(core.Skill.FIREMAKING, 10);
    player.sendMessage(`The ${name} breathes fire and the logs begin to burn.`);
  });
}

const cast = (player, item) => Specials.cast(player, gain, item);
const USES = {
  Pyrelord: (player, item) => item === 2357 ? cast(player, item) : light(player, item),
  "Forge regent": light,
  "Spirit cobra": (player, item) => Object.keys(Specials.EGGS).some((egg) => number(/^\d+$/.test(egg) ? Number(egg) : egg) === item) ? cast(player, item) : false,
  "Giant ent"(player, item) {
    if (item !== ESSENCE) return false;
    swap(player, ESSENCE, core.Misc.getRandom(8) < 4 ? EARTH_RUNE : NATURE_RUNE);
    player.sendMessage("Your giant ent transmutes the essence into a rune.");
  },
  Bunyip(player, item) {
    const heals = Specials.RAW_FISH[item];
    if (!heals) return player.sendMessage("Your bunyip only transmutes raw fish.");
    const name = core.ItemDefinition.forId(item).getName().toLowerCase();
    swap(player, item, WATER_RUNE, 1 + core.Misc.getRandom(Math.max(1, heals) - 1));
    player.performAnimation(new core.Animation(animation(2779)));
    core.Projectile.createProjectile(player, Familiars.of(player).npc, graphic(1435), 40, 61, 40, 36).sendProjectile();
    player.sendMessage(`Your bunyip transmutes the ${name} into some water runes.`);
  },
  "Geyser titan"(player, item) {
    if (item === BOWL) {
      swap(player, BOWL, HOT_WATER);
      return player.sendMessage("You hold the bowl up to the geyser titan and it fills with boiling water.");
    }
    if (!GLORIES.includes(item)) return false;
    swap(player, item, CHARGED_GLORY);
    player.sendMessage("You feel a power emanating from the geyser titan as it recharges your amulet.");
  },
  "Barker toad"(player, item) {
    const familiar = Familiars.of(player);
    if (item !== CANNONBALL) return false;
    if (familiar.loaded) return player.sendMessage("Your toad is already loaded.");
    player.getInventory().deleteNumber(CANNONBALL, 1);
    familiar.loaded = true;
    familiar.npc.performAnimation(new core.Animation(animation(7704)));
    familiar.npc.performGraphic(new core.Graphic(graphic(1400)));
    player.sendMessage("You load the cannonball into the toad's gaping mouth.");
  },
};

/** Uses an item on the player's familiar. False when the familiar has no use for it. */
const useItem = (player, item) => {
  const use = USES[Familiars.of(player).row.name];
  return Boolean(use) && use(player, item) !== false;
};

function tick({ player, familiar }) {
  const { row, ticks, npc } = familiar;
  if (row.mends && ticks % MEND_TICKS === 0 && healthy(player) < 1 && player.getHitpoints() > 0) player.heal(row.mends);
  const lines = talkOf(row).overhead;
  if (lines && ticks % CHAT_TICKS === 0 && core.Misc.getRandom(1) === 0) npc.forceChat(lines[core.Misc.getRandom(lines.length - 1)]);
}

function start(pluginApi, addExperience) {
  api = pluginApi;
  core = api.core;
  skill = summoning(core);
  gain = addExperience;
  api.onCustomEvent("summoning:familiar-tick", tick);
}

module.exports = { start, talk, special, useItem, linesFor, CONDITIONS, PLACES };
