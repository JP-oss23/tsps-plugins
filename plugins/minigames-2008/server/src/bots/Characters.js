"use strict";

// Who the bots are: for each game a handful of characters with gear, levels and ways of their own, so that no two in a team are alike.
// Each is a row of its game's plan. The looks (hair, beard, clothes, gender) are the server's: it rolls them for every bot.
// An item that starts with `own:` is one of this plugin's: their numbers may change with what else is installed, so a saved plan can't hold them (Bots.js puts them on).

const levels = (value, ...names) => Object.fromEntries(names.map((name) => [name, value]));
/** The levels of a fighter, in the order attack, strength, defence, hitpoints, ranged, magic, prayer. */
const FIGHT = ["attack", "strength", "defence", "hitpoints", "ranged", "magic", "prayer"];
const fighter = (...values) => Object.fromEntries(FIGHT.map((name, index) => [name, values[index]]));

/** Fist of Guthix: about as strong as each other, as anyone may be paired with anyone. `temper` says how soon it heals, flees and comes near. */
const FISTS = [
  { prefix: "Whip", temper: "bold", skills: fighter(85, 85, 82, 85, 70, 70, 70), equipment: ["Helm of neitiznot", "Fighter torso", "Dragon platelegs", "Abyssal whip", "Rune defender", "Barrows gloves", "Dragon boots", "Amulet of fury", "Obsidian cape", "Berserker ring"] },
  { prefix: "Ranger", temper: "careful", skills: fighter(60, 60, 75, 82, 88, 70, 70), equipment: ["Robin hood hat", "Black d'hide body", "Black d'hide chaps", "Black d'hide vambraces", "Magic shortbow", ["Rune arrow", 400], "Ranger boots", "Ava's accumulator", "Amulet of glory", "Archers ring"] },
  { prefix: "Druid", temper: "careful", spell: "Fire Wave", skills: fighter(60, 60, 75, 82, 60, 90, 75), equipment: ["own:fog-druidic-mage-hood-100", "own:fog-druidic-mage-top-100", "own:fog-druidic-mage-bottom-100", "Mystic fire staff", "own:fog-irit-gloves", "Mystic boots", "Guthix cape", "Amulet of glory"] },
  { prefix: "Dharok", temper: "bold", skills: fighter(80, 88, 78, 88, 60, 60, 60), equipment: ["Dharok's helm", "Dharok's platebody", "Dharok's platelegs", "Dharok's greataxe", "own:fog-dragon-gauntlets", "Climbing boots", "Amulet of strength", "Obsidian cape"] },
  { prefix: "Scimmy", temper: "steady", skills: fighter(75, 78, 75, 80, 65, 65, 55), equipment: ["Rune full helm", "Rune platebody", "Rune platelegs", "Dragon scimitar", "own:fog-rune-berserker-shield-100", "own:fog-rune-gauntlets", "Climbing boots", "Amulet of glory"] },
  { prefix: "Bolty", temper: "steady", skills: fighter(60, 60, 78, 82, 84, 60, 60), equipment: ["Archer helm", "Black d'hide body", "Black d'hide chaps", "Black d'hide vambraces", "Rune crossbow", ["Runite bolts", 300], "own:fog-rune-spikeshield-100", "Snakeskin boots", "Ava's accumulator", "Amulet of power"] },
  { prefix: "Ahrim", temper: "careful", spell: "Water Wave", skills: fighter(60, 60, 75, 84, 60, 88, 75), equipment: ["Ahrim's hood", "Ahrim's robetop", "Ahrim's robeskirt", "Ahrim's staff", "Mystic gloves", "Mystic boots", "Saradomin cape", "Amulet of fury"] },
  { prefix: "Viking", temper: "bold", skills: fighter(75, 90, 70, 84, 60, 60, 55), equipment: ["Berserker helm", "Fighter torso", "Rune platelegs", "Dragon battleaxe", "Rune kiteshield", "own:fog-dragon-gauntlets", "Dragon boots", "Amulet of strength", "Berserker ring"] },
  { prefix: "Verac", temper: "steady", skills: fighter(82, 80, 80, 84, 60, 60, 75), equipment: ["Verac's helm", "Verac's brassard", "Verac's plateskirt", "Verac's flail", "own:fog-rune-spikeshield-100", "own:fog-rune-gauntlets", "Dragon boots", "Amulet of glory", "Obsidian cape"] },
  { prefix: "Granite", temper: "bold", skills: fighter(70, 88, 82, 88, 60, 60, 45), equipment: ["Granite helm", "Granite body", "Granite legs", "Granite maul", "own:fog-rune-gauntlets", "Climbing boots", "Amulet of strength"] },
  { prefix: "Karil", temper: "careful", skills: fighter(60, 60, 76, 82, 86, 60, 70), equipment: ["Karil's coif", "Karil's leathertop", "Karil's leatherskirt", "Karil's crossbow", ["Bolt rack", 300], "Ranger boots", "Ava's accumulator", "Amulet of glory"] },
  { prefix: "Battlemage", temper: "steady", spell: "Earth Wave", skills: fighter(65, 60, 74, 82, 60, 86, 60), equipment: ["own:fog-battle-hood-100", "own:fog-battle-top-100", "own:fog-battle-bottom-100", "Ancient staff", "Mystic gloves", "Wizard boots", "Zamorak cape", "Amulet of power"] },
];

/** The Great Orb Project: one in so many turns (`guards`) a bot keeps the other team's orbs away. Hat and wands come from the wizards, so heads and hands are bare. */
const ORBS = [
  { prefix: "Apprentice", guards: 8, skills: { runecrafting: 52, agility: 40, magic: 45, hitpoints: 48 }, green: ["Blue wizard robe", "Blue skirt", "Leather boots"], yellow: ["Black robe", "Zamorak robe legs", "Leather boots"] },
  { prefix: "Crafter", guards: 5, skills: { runecrafting: 71, agility: 62, magic: 68, hitpoints: 65, defence: 50 }, green: ["own:gop-robe-green", "own:gop-skirt-green", "own:gop-gloves-green", "Wizard boots", "Amulet of magic"], yellow: ["own:gop-robe-yellow", "own:gop-skirt-yellow", "own:gop-gloves-yellow", "Wizard boots", "Amulet of glory"] },
  { prefix: "Keeper", guards: 2, skills: { runecrafting: 64, agility: 75, magic: 70, hitpoints: 70, defence: 55 }, green: ["Splitbark body", "Splitbark legs", "Splitbark boots", "Boots of lightness", "Guthix cape"], yellow: ["Mystic robe top", "Mystic robe bottom", "Boots of lightness", "Saradomin cape"] },
  { prefix: "Master", guards: 5, skills: { runecrafting: 99, agility: 80, magic: 92, hitpoints: 88, defence: 70 }, green: ["Runecraft cape", "Infinity top", "Infinity bottoms", "Infinity boots"], yellow: ["Runecraft cape", "Ahrim's robetop", "Ahrim's robeskirt", "Mystic boots"] },
  { prefix: "Ghost", guards: 4, skills: { runecrafting: 77, agility: 55, magic: 77, hitpoints: 72, defence: 45 }, green: ["Ghostly robe", "Ghostly boots", "Ghostly cloak", "Ghostly gloves"], yellow: ["Lunar torso", "Lunar legs", "Lunar boots", "Lunar cape", "Lunar amulet"] },
];

/** Stealing Creation: nobody brings anything, so what they know makes the difference. `likes` is the clay that it goes for first, `kit` how it arms itself. */
const GATHERING = ["woodcutting", "mining", "fishing", "hunter"], WORK = ["cooking", "herblore", "crafting", "smithing", "fletching", "runecrafting", "construction"];
const clay = (gathering, working, own, fights) => ({ ...levels(gathering, ...GATHERING), ...levels(working, ...WORK), agility: 60, thieving: 60, ...fights, ...own });
const CLAYS = [
  { prefix: "Miner", role: "gatherer", likes: "Rock", skills: clay(62, 70, { mining: 92, smithing: 85 }, fighter(60, 65, 60, 65, 50, 50, 43)) },
  { prefix: "Blade", role: "fighter", kit: "melee", skills: clay(64, 80, {}, fighter(85, 85, 82, 86, 60, 60, 70)) },
  { prefix: "Trapper", role: "gatherer", likes: "Swarm", skills: clay(66, 74, { hunter: 95, crafting: 82 }, fighter(50, 50, 55, 62, 75, 55, 45)) },
  { prefix: "Archer", role: "fighter", kit: "ranged", skills: clay(64, 80, {}, fighter(60, 60, 78, 82, 88, 60, 60)) },
  { prefix: "Lumber", role: "gatherer", likes: "Tree", skills: clay(60, 68, { woodcutting: 90, fletching: 84 }, fighter(65, 72, 60, 68, 55, 45, 43)) },
  { prefix: "Angler", role: "gatherer", likes: "Pool", skills: clay(61, 70, { fishing: 93, cooking: 90 }, fighter(55, 55, 55, 64, 50, 65, 50)) },
];

module.exports = { FISTS, ORBS, CLAYS };
