"use strict";

// The bot plans: bots that come when a player waits for a game, and the account each bot starts with. Names and rules are those of the
// server's bot plans (docs/agents/bot-deployment.md there); an administrator changes them in ::bots.

const { GUILD, TILES } = require("../gop/Data.js");
const { ARENA, WAITING, LOBBY, QUEUE } = require("../fog/Data.js");
const { PENS, CAMP, LEAST } = require("../sc/Data.js");

const box = ({ minX, minY, maxX, maxY }) => [minX, minY, maxX, maxY];
const variable = (label, value, max) => ({ type: "number", label, default: value, min: 0, max });
const trigger = (question, areas) => ({ id: "fill-areas", ask: true, question, args: { scope: "plan", areas } });
const plan = (id, name, description, more) => ({ id, name, description, category: "minigames", ...more });
const account = (script, name, description, setup) => plan(`default-${script}`, `${name} (default setup)`, description, { rows: [{ script, count: 1, params: {}, setup }] });
const DONE = { all: "complete" };
const skills = (value, ...names) => Object.fromEntries(names.map((name) => [name, value]));

const GAMES = [
  plan("great-orb-project", "The Great Orb Project", "Bots fill both teams while a player is in the Runecrafters' Guild.", {
    trigger: trigger("Play The Great Orb Project with bots?", [{ box: [GUILD.x, GUILD.y, GUILD.x + 63, GUILD.y + 63], plane: GUILD.plane, at: TILES.back, perTick: 2 }]),
    variables: { players: variable("Players per team", 3, 5) },
    rows: ["yellow", "green"].map((team) => ({ script: "great_orb_project", count: "$players", params: { team }, prefix: "OrbBot" })),
  }),
  plan("fist-of-guthix", "Fist of Guthix", "Bots fill the waiting room while a player waits there, until pairing can begin.", {
    trigger: trigger("Play Fist of Guthix with bots?", [{ box: box(WAITING), plane: 0, at: LOBBY.return, perTick: 2, playing: [{ box: [ARENA.x, ARENA.y, ARENA.x + ARENA.width, ARENA.y + ARENA.height], plane: 0 }] }]),
    variables: { melee: variable("Players with a sword, you too", QUEUE.some / 2, 20), ranged: variable("Players with a bow", QUEUE.some / 2, 20) },
    rows: [
      { script: "fist_of_guthix", count: "$melee", params: {}, prefix: "FistBot" },
      { script: "fist_of_guthix", count: "$ranged", params: {}, prefix: "FistBow", setup: { replace: ["equipment"], equipment: ["Magic shortbow", ["Rune arrow", 300], "Green d'hide body", "Green d'hide chaps", "Green d'hide vambraces", "Coif", "Snakeskin boots", "Amulet of power"] } },
    ],
  }),
  plan("stealing-creation", "Stealing Creation", "Bots fill both teams while a player waits behind a stile of the mystics' camp.", {
    trigger: trigger("Play Stealing Creation with bots?", ["blue", "red"].map((team, side) => ({ match: { team }, box: box(PENS[side]), plane: 0, at: CAMP.arrive, perTick: 1 }))),
    variables: { players: variable("Players per team", LEAST, 30) },
    rows: ["blue", "red"].map((team) => ({ script: "stealing_creation", count: "$players", params: { team }, prefix: "ClayBot" })),
  }),
];
const ACCOUNTS = [
  account("great_orb_project", "Great Orb Project", "A runecrafter who may enter the guild, with a free head and hands for the wizards' hat and wands.", {
    skills: { ...skills(70, "runecrafting"), ...skills(50, "agility", "hitpoints", "magic") }, quests: DONE, replace: "all", inventory: [], equipment: ["Blue wizard robe", "Blue skirt", "Leather boots"],
  }),
  account("fist_of_guthix", "Fist of Guthix", "A fighter with a sword, armour and nothing that the cave refuses.", {
    skills: skills(75, "attack", "strength", "defence", "hitpoints", "ranged", "magic"), quests: DONE, replace: "all", inventory: [], postQuestEquipment: true,
    equipment: ["Dragon scimitar", "Rune kiteshield", "Rune full helm", "Rune platebody", "Rune platelegs", "Climbing boots", "Amulet of power"],
  }),
  account("stealing_creation", "Stealing Creation", "Skilled in everything, with empty hands: the mystics take nobody who carries something.", {
    skills: skills(70, "attack", "strength", "defence", "hitpoints", "ranged", "magic", "woodcutting", "mining", "fishing", "hunter", "cooking", "herblore", "crafting", "smithing", "fletching", "runecrafting", "construction", "agility", "thieving"),
    quests: DONE, replace: "all",
  }),
];

module.exports = { GAMES, ALL: [...ACCOUNTS, ...GAMES] };
