"use strict";

// What a character knows of the game before it plays: static data and pure functions. Nothing here touches the game, the SDK or a player.
const Acquire = require("./economy/Acquire.LivingPlayer");

module.exports = {
    // The world index, quests and content relationships, entities and the method catalogue.
    knowledge: { ...require("./knowledge/World.LivingPlayer"), route: require("./knowledge/Route.LivingPlayer") },
    // Monster mechanics, gear ladders and fight advice.
    combat: { fight: require("./combat/Fight.LivingPlayer"), equip: require("./combat/Equip.LivingPlayer") },
    // Stored Grand Exchange quotes and where things are had.
    economy: { acquire: Acquire, priceOf: Acquire.priceOf },
    // The Wiki's training methods by skill and level.
    skilling: { train: require("./skilling/Train.LivingPlayer") },
};
