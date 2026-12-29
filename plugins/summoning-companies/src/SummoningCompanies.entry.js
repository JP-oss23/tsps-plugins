/*!
 * Summoning Companies for TSPS
 * BSD-2-Clause. See the package LICENSE for the full notice.
 */
"use strict";

// The numbers of this plugin's things are only known at "cache:ready", so what needs them loads there and not at the top of this file.

const Game = require("./Game.js");

const ID = "summoning-companies";

module.exports = {
  name: "SummoningCompanies",
  description: "Groups of fighters and workers that are summoned with a pouch and take orders.",
  dependsOn: ["PluginCache", "ContentServices", "ClientContent", "Summoning"],
  register(api) {
    let ready = false;
    api.onCustomEvent("cache:collect", ({ bundles }) => bundles.push({ namespace: ID, directory: __dirname }));
    // Summoning listens first (dependsOn), so its parts are there.
    api.onCustomEvent("cache:ready", (cache) => {
      Game.start(api, cache);
      require("./Start.js").start(api);
      ready = true;
    });
    api.onCustomEvent("summoning:familiars", ({ rows }) => rows.push(...require("./familiars.json")));
    api.onCustomEvent("summoning:tabs", ({ groups }) => groups.push(Game.id("companies:tab")));
    api.onCustomEvent("client-content:collect", ({ rows }) => { if (ready) rows.push(...require("./Client.js").rows()); });
  },
};
