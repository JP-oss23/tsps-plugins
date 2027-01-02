"use strict";
// Written by TSPS Studio (npm run world -- loader). What runs a fight is in rules/.
const { Fight } = require("./rules/fight.ts");
const { WAYS } = require("./rules/cutscene.ts");
const { SHUT, gap, canStep, stepTo, sees, reaches, chaseTile } = require("./rules/steps.ts");

/** The fields of each block that name an animation, a graphic, a creature or an object. */
const NAMES = {
  "attack": {
    "anim": "seq",
    "shot": "spot",
    "impact": "spot"
  },
  "floor": {
    "anim": "seq",
    "warn": "spot",
    "hit": "spot",
    "pool": "spot"
  },
  "wave": {
    "anim": "seq",
    "warn": "spot",
    "hit": "spot"
  },
  "afflict": {
    "anim": "seq",
    "graphic": "spot"
  },
  "warp": {
    "graphic": "spot",
    "anim": "seq"
  },
  "task": {
    "loc": "loc",
    "sign": "loc",
    "feed": "spot",
    "graphic": "spot"
  },
  "barrier": {
    "anim": "seq",
    "graphic": "spot",
    "burst": "spot"
  },
  "rage": {
    "anim": "seq",
    "graphic": "spot"
  },
  "tether": {
    "link": "spot",
    "anim": "seq"
  },
  "zone": {
    "hit": "spot"
  },
  "break": {
    "graphic": "spot"
  },
  "trail": {
    "warn": "spot",
    "anim": "seq"
  },
  "beam": {
    "ray": "spot",
    "hit": "spot",
    "warn": "spot",
    "anim": "seq"
  },
  "hole": {
    "warn": "spot"
  },
  "turn": {
    "warn": "spot",
    "hit": "spot"
  },
  "storm": {
    "npc": "npc",
    "graphic": "spot"
  },
  "summon": {
    "npc": "npc",
    "burst": "spot",
    "anim": "seq"
  },
  "object": {
    "loc": "loc"
  },
  "move": {
    "anim": "seq",
    "graphic": "spot"
  },
  "guard": {
    "graphic": "spot"
  },
  "pray": {
    "anim": "seq",
    "graphic": "spot"
  },
  "resist": {
    "graphic": "spot"
  },
  "blast": {
    "swing": "seq",
    "shot": "spot",
    "anim": "seq",
    "graphic": "spot"
  },
  "heal": {
    "anim": "seq",
    "graphic": "spot"
  },
  "act": {
    "anim": "seq",
    "graphic": "spot"
  },
  "push": {
    "anim": "seq"
  },
  "prayers": {
    "graphic": "spot"
  },
  "form": {
    "npc": "npc",
    "anim": "seq",
    "graphic": "spot"
  }
};

module.exports = { Fight, WAYS, SHUT, gap, canStep, stepTo, sees, reaches, chaseTile, NAMES };
