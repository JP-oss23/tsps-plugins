"use strict";

// What the client has to know of the companies: the content row "commandView" for the orders in their tab and the look from above
// (docs/custom-content.md of TSPS), and the level of a pouch on its picture.

const { id } = require("./Game.js");

/** The orders in the order of the tab (Tab.Companies.js): the first five are aimed and have a picture of their own while they wait. */
const AIMS = ["move", "attack", "gather", "bring", "special"];
const HINTS = [
  ["Move: click a place", "and they go there"],
  ["Attack: click a monster", "and they fight it"],
  ["Gather: click a tree, rock", "or fishing spot"],
  ["Bring: click a bank or player", "and they take their items there"],
  ["Special move: click a monster,", "or the ground when it needs none"],
  ["Follow: they walk with you", "and help when you fight"],
  ["Stay: they wait where they are"],
  ["Guard: they stay, and attack", "monsters that come near"],
  ["Call: they come to you at once"],
  ["Dismiss: send them away"],
];

const rows = () => [
  { kind: "itemMark", pattern: " pouch \\((\\d+)\\)$" },
  {
    kind: "commandView", group: id("companies:tab"), state: 33, buttons: 40, icons: 2100,
    images: AIMS.map((aim) => [id(`companies:sprites/${aim}`), id(`companies:sprites/${aim}-chosen`)]),
    hints: HINTS, list: { first: 3000, each: 40, clicks: [24, 25, 26, 27] }, says: "::company", item: id("companies:orb-of-command"),
    orb: "SummoningOrb", own: { key: "familiar", says: "::familiar details" },
  },
];

module.exports = { rows };
