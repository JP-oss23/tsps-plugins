/*!
 * Summoning for TSPS
 * BSD-2-Clause. See the package LICENSE for the full notice.
 */
"use strict";

// The numbers of this plugin's things are only known at "cache:ready", so what needs them loads there and not at the top of this file.

const Game = require("./Game.js");

const ID = "summoning-native", SAVED_ATTRIBUTE = "summoning:familiar";

/** What each level gives, for the level-up window. */
function unlocks() {
  const { FAMILIARS, number } = require("./summoning/Data.Summoning.js"), levels = {};
  for (const { name, level, pouch } of FAMILIARS) (levels[level] ??= []).push({ text: `You can now make and use ${name[0].toLowerCase()}${name.slice(1)} pouches!`, items: [number(pouch)] });
  return levels;
}

const SKILL = {
  key: "SUMMONING", name: "Summoning",
  // Only an obelisk or a potion gives points back.
  regenerates: false,
  // Half of the level, so the highest combat level is 138 as in 2009. In the Wilderness it only counts for who has a familiar with them.
  combat: { share: 0.5, counts: (player) => !(player?.getWildernessLevel?.() > 0) || Boolean(player.getAttribute?.(SAVED_ATTRIBUTE)) },
  // OSRS has no jingle for the skill, so it has those of the other skill with points that run out.
  music: "Prayer",
  unlocks,
  cape: () => ({ items: [Game.id("summoning:summoning-cape"), Game.id("summoning:summoning-cape-t")], sequence: Game.id("summoning:animations/a8525"), graphic: Game.id("summoning:graphics/g1515"), stallTicks: 11 }),
  icon: () => Game.id("summoning:sprites/s1182"),
  guide: "::familiar guide",
};

// Publish only the operations that companion plugins use, after their data is available.
function services() {
  const select = (source, names) => Object.freeze(Object.fromEntries(names.map(name => {
    if (source[name] === undefined) throw new Error(`Missing Summoning service ${name}`);
    return [name, source[name]];
  })));
  return Object.freeze({
    Companion: select(require("./summoning/Companion.Summoning.js"), ["isReady", "refusal", "send"]),
    Data: select(require("./summoning/Data.Summoning.js"), ["FAMILIARS", "number", "summoning", "animation", "graphic", "spawns"]),
    Details: select(require("./summoning/Details.Summoning.js"), ["openFamiliar", "openTab", "shareTab"]),
    Familiars: select(require("./summoning/Familiars.Summoning.js"), [
      "FULL_SPECIAL", "away", "byNpc", "call", "comeBack", "die", "dismiss", "follow", "hit", "later",
      "mayFight", "of", "remove", "removeNow", "setOn", "shoot", "stay", "strengthen",
    ]),
    Headgear: select(require("./summoning/Headgear.Summoning.js"), ["supplies"]),
    Items: select(require("./summoning/Items.Summoning.js"), ["fits", "restoreAll", "savedAll"]),
    Layout: select(require("./summoning/Layout.Summoning.js"), ["FONT", "uid", "board", "button", "ops", "well"]),
    Specials: select(require("./summoning/Specials.Summoning.js"), ["aimOf", "cast", "mayCast", "spend"]),
  });
}

module.exports = {
  name: "Summoning",
  description: "The Summoning skill: charms, pouches, scrolls, familiars and their points.",
  dependsOn: ["PluginCache", "ContentServices", "ClientContent"],
  register(api) {
    let available;
    api.onCustomEvent("cache:collect", ({ bundles }) => bundles.push({ namespace: ID, directory: __dirname }));
    api.onCustomEvent("cache:ready", (cache) => {
      Game.start(api, cache);
      api.core.Skill.register({ ...SKILL, clientId: Game.id("summoning:skill") });
      require("./Start.js").start(api);
      available = services();
    });
    api.onCustomEvent("summoning:services", (request) => { if (available) request.services = available; });
    api.onCustomEvent("client-content:collect", ({ rows }) => {
      if (!available) return;
      const tabs = { groups: [Game.id("summoning:details")] };
      api.emitCustomEvent("summoning:tabs", tabs);
      rows.push(...require("./Client.js").rows(tabs.groups));
    });
  },
};
