"use strict";

// What the Summoning client plugin has to know of the mounts to draw somebody on them: `MountsMessage` of its messages.ts.

const { id } = require("./Game.js");
const { CONFIG } = require("./mounts/Flight.Mounts.js");
const FAMILIARS = require("./familiars.json");

/** The poses in the saddle: how far up and ahead of somebody who stands there each has a rider, in 1/128 tile. */
const POSES = { "ride": { up: 222, ahead: 70 }, "ride-high": { up: 274, ahead: 74 }, "ride-eagle": { up: 12, ahead: 66 } };
/** Where the fire leaves when a mount stands on the ground, in the order in which its heads breathe. */
const MOUTHS = {
  "summoning-mounts:spirit-dragon": [{ aside: 16, up: 52, ahead: 243 }],
  "summoning-mounts:spirit-frost-dragon": [{ aside: 16, up: 52, ahead: 243 }],
  "summoning-mounts:spirit-king-black-dragon": [{ aside: -82, up: 62, ahead: 265 }, { aside: 21, up: 56, ahead: 312 }, { aside: 104, up: 53, ahead: 254 }],
};
/** How far to the left of the middle of the mount the rider is in each frame of a climb, in 1/128 tile: the tile they climb from, or step on, is two tiles away. */
const ON = [256, 242, 229, 215, 201, 186, 172, 157, 143, 128, 118, 108, 98, 91, 84, 77, 70, 60, 50, 40, 30, 21, 12, 3, 0, 0, 0, 0, 0, 0];
const OFF = [0, 0, 0, 0, 0, 0, 9, 19, 29, 40, 52, 63, 73, 81, 88, 96, 106, 118, 129, 145, 162, 178, 194, 210, 226, 241, 256];

const animation = (name) => id(`summoning-mounts:animations/${name}`);

const message = () => ({
  type: "mounts", config: CONFIG,
  mounts: FAMILIARS.map(({ npc, combat, mount, special }) => ({
    stands: id(npc), fights: id(combat.npc), flies: id(mount.flying), lands: id(mount.low), falls: id(mount.falling), ...MOUTHS[npc] && { mouths: MOUTHS[npc] },
    // What it drops leaves its claws.
    ...special.held && { claws: [id(special.projectile)] },
  })),
  poses: Object.fromEntries(Object.entries(POSES).map(([name, seat]) => [animation(name), seat])),
  climbs: Object.fromEntries(["", "-high", "-eagle"].flatMap((kind) => [[animation(`climb-on${kind}`), ON], [animation(`climb-off${kind}`), OFF]])),
  tumble: animation("tumble"),
});

module.exports = { message };
