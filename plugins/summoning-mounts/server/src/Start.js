"use strict";

// Familiars that carry their owner through the air. The familiar itself (pouch, scroll, following, fighting on the ground) is a row in
// familiars.json, and the Summoning plugin does the rest.

const Flight = require("./mounts/Flight.Mounts.js");
const Fight = require("./mounts/Fight.Mounts.js");
const Ground = require("./mounts/Ground.Mounts.js");
const Companion = require("./Game.js").summoning("Companion");

module.exports = {
  start(api) {
    Flight.start(api);
    Fight.start(api);
    Ground.start(api);
    api.onCustomEvent("summoning:companion-ready", ({ player }) => Companion.send(player, require("./Client.js").message()));
    // Whoever flies is where the ground under them is, not where their deck is.
    api.onCustomEvent("world:ground-location", (event) => { event.location = Flight.ground(event.mobile) ?? event.location; });
    // Trees and rocks are below who flies.
    api.onCustomEvent("combat:clear-line", (line) => { if (Flight.of(line.attacker) || Flight.of(line.target)) line.clear = true; });
    // A click on the ground is where it flies to.
    api.onCustomEvent("player:input", (event) => {
      if (event.packet.type === "move" && !event.handled && Flight.steer(event.player, event.packet.worldX, event.packet.worldY)) event.handled = true;
    });
  },
};
