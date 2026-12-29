"use strict";

// Pikkupstix's house: the ladder to the room of the wolpertinger, and the trapdoor to the cellar with the obelisk. Also his
// assistant Stikklebrix, who got no further than White Wolf Mountain.

const { number } = require("./Data.Summoning.js");
const Quest = require("./Quest.Summoning.js");

const UP = number("summoning:house-ladder"), DOWN = number("summoning:house-ladder-top"), CELLAR_LADDER = number("summoning:cellar-ladder");
const TRAPDOORS = ["trapdoor", "trapdoor-closed", "trapdoor-open"].map((name) => number(`summoning:${name}`));
const BODY = number("summoning:dead-body"), KEY = number("summoning:trapdoor-key");
const CLIMB = 828, CLIMB_DOWN = 827;
/** What the trapdoor looks like to a player: shut (0) or open (1). */
const VARP = 7902;
const UNLOCKED = "summoning:trapdoor", SEARCHED = "summoning:stikklebrix";
const GROUND = [2926, 3442, 0], ROOM = [2926, 3442, 1], CELLAR = [2209, 5348, 0], HOUSE = [2926, 3444, 0];

let core = null;
const open = new WeakSet();

function climb(player, [x, y, z], animation = CLIMB, after = () => {}) {
  player.getMovementQueue().reset();
  player.performAnimation(new core.Animation(animation));
  Quest.later(1, () => {
    if (player.isRegistered?.() === false) return;
    player.moveTo(new core.Location(x, y, z));
    after();
  });
}

function show(player, isOpen) {
  if (isOpen) open.add(player);
  else open.delete(player);
  player.getPacketSender().sendConfig(VARP, isOpen ? 1 : 0);
}

/** The key opens it once; who has shown Pikkupstix the pouch, or knew the skill already, doesn't need one. */
function unlock(player) {
  if (player.getAttribute(UNLOCKED) || Quest.mayUseCellar(player)) return true;
  if (!player.getInventory().contains(KEY)) return false;
  player.getInventory().deleteNumber(KEY, 1);
  player.setAttribute(UNLOCKED, 1);
  return true;
}

function trapdoor(player, clickType) {
  if (!open.has(player)) {
    if (!unlock(player)) return player.sendMessage("The trapdoor is locked.");
    return show(player, true);
  }
  if (clickType === 2) return show(player, false);
  climb(player, CELLAR, CLIMB_DOWN);
}

function search(player) {
  const bones = Quest.WOLF_BONES, inventory = player.getInventory();
  const finds = Quest.needsBones(player) && !player.getAttribute(SEARCHED) && !inventory.contains(bones) && inventory.getFreeSlots() >= Quest.BONES;
  if (!finds) return player.sendMessage("You search the dead body but find nothing.");
  player.setAttribute(SEARCHED, 1);
  inventory.adds(bones, Quest.BONES);
  player.sendMessage("You search the dead body and find two wolf bones.");
}

function start(api) {
  core = api.core;
  api.persistAttribute(UNLOCKED, 0);
  api.persistAttribute(SEARCHED, 0);
  // Before the server's own code for every ladder, which would climb these without the quest.
  api.onBeforeObjectInteraction((event) => {
    const { player, objectId, clickType } = event;
    if (objectId === UP) Quest.goUp(player, (after) => climb(player, ROOM, CLIMB, after));
    else if (objectId === DOWN) Quest.goDown(player, () => climb(player, GROUND, CLIMB_DOWN));
    else if (objectId === CELLAR_LADDER) climb(player, HOUSE);
    else if (TRAPDOORS.includes(objectId)) trapdoor(player, clickType);
    else if (objectId === BODY) search(player);
    else return;
    event.handled = true;
  });
}

module.exports = { start, unlock, GROUND, CLIMB_DOWN };
