"use strict";

// The Summoning potion: points back, and special move points for the familiar that is out. Its herb is spirit weed, which grows in
// herb patches and which monsters drop in place of another herb now and then.

const Familiars = require("./Familiars.Summoning.js");
const { summoning } = require("./Data.Summoning.js");
const { id } = require("../Game.js");

const SPECIAL = 15;
let core = null;

function drink(player) {
  const skill = summoning(core), manager = player.getSkillManager(), full = manager.getMaxLevel(skill);
  manager.increaseCurrentLevel(skill, 7 + Math.floor(full / 4), full);
  const familiar = Familiars.of(player);
  if (familiar) familiar.points = Math.min(Familiars.FULL_SPECIAL, familiar.points + SPECIAL);
}

/** Spirit weed for another herb or its seed; anything else stays what it is. */
function spiritWeedFor(itemId) {
  const { CROPS } = require("../Game.js").main().crops;
  for (const crop of CROPS.values()) {
    if (crop.type !== "HERB") continue;
    if (crop.seed === itemId) return id("summoning:spirit-weed-seed");
    if (crop.produce === itemId) return id("summoning:grimy-spirit-weed");
  }
  return itemId;
}

function start(api) {
  core = api.core;
  api.onServerStartup(() => api.emitCustomEvent("potions:register", {
    name: "Summoning potion", chains: [[4, 3, 2, 1].map((dose) => id(`summoning:summoning-potion-${dose}`))], effect: drink,
  }));
}

module.exports = { start, drink, spiritWeedFor };
