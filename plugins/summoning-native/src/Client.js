"use strict";

// What the client shows of this plugin, as rows for "client-content:collect". The skill and the quest are sent by the server itself.

const { id } = require("./Game.js");

/** `groups`: the windows that can be in the familiar's tab ("summoning:tabs"). */
const rows = (groups) => [
  {
    kind: "orb", name: "SummoningOrb", skill: id("summoning:skill"),
    ball: id("summoning:sprites/orb"), empty: id("summoning:sprites/orb-empty"), icon: id("summoning:sprites/wolf"), awake: groups,
    press: "::familiar orb details", target: "Familiar", interact: "::familiar details",
    options: [["Follower details", "::familiar orb details"], ["Call", "::familiar orb call"], ["Cast special", "::familiar orb cast"], ["Take BoB", "::familiar orb take"], ["Dismiss", "::familiar orb dismiss"]],
  },
  { kind: "sideTab", groups, icon: id("summoning:sprites/s1242") },
];

module.exports = { rows };
