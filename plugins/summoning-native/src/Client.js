"use strict";

// What the client shows of this plugin, as rows for "client-content:collect". The skill and the quest are sent by the server itself.

const { id } = require("./Game.js");

/** `groups`: the windows that can be in the familiar's tab ("summoning:tabs"). */
const rows = (groups) => [
  {
    kind: "orb", name: "SummoningOrb", skill: id("summoning:skill"),
    ball: id("summoning:sprites/orb"), empty: id("summoning:sprites/orb-empty"), icon: id("summoning:sprites/wolf"), awake: groups,
    press: "::familiar details", target: "Familiar", interact: "::familiar details",
    options: [["Follower details", "::familiar details"], ["Call", "::familiar"], ["Cast special", "::familiar cast"], ["Take BoB", "::familiar take"], ["Dismiss", "::familiar dismiss"]],
  },
  { kind: "sideTab", groups, icon: id("summoning:sprites/s1242") },
];

module.exports = { rows };
