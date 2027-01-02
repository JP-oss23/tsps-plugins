/*!
 * Summoning Mounts for TSPS
 * BSD-2-Clause. See the package LICENSE for the full notice.
 */
"use strict";

// The numbers of this plugin's things are only known at "cache:ready", so what needs them loads there and not at the top of this file.

const Game = require("./Game.js");

const ID = "summoning-mounts";

module.exports = {
  name: "SummoningMounts",
  description: "Familiars that carry their owner through the air.",
  dependsOn: ["PluginCache", "ContentServices", "Summoning"],
  register(api) {
    api.onCustomEvent("cache:collect", ({ bundles }) => bundles.push({ namespace: ID, directory: __dirname }));
    // Summoning listens first (dependsOn), so its parts are there.
    api.onCustomEvent("cache:ready", (cache) => {
      Game.start(api, cache);
      require("./Start.js").start(api);
    });
    api.onCustomEvent("summoning:familiars", ({ rows }) => rows.push(...require("./familiars.json")));
  },
};
