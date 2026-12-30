"use strict";

const { id } = require("./Game.js");

/** The orders in the order of the tab (Tab.Companies.js): the first five are aimed and have a picture of their own while they wait. */
const AIMS = ["move", "attack", "gather", "bring", "special"];

/** For the client plugin: `CommandsMessage` of its messages.ts. */
const commands = () => (
  {
    pouches: require("./familiars.json").map(row => [row.pouch, ...row.pouches].map(id)),
    type: "commands", group: id("companies:tab"), buttons: 40, icons: 2100,
    images: AIMS.map((aim) => [id(`companies:sprites/${aim}`), id(`companies:sprites/${aim}-chosen`)]),
    list: { first: 3000, each: 40, clicks: [24, 25, 26, 27] }, item: id("companies:orb-of-command"),
  }
);

module.exports = { commands };
