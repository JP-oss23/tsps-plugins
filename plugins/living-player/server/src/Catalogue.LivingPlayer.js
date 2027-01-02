"use strict";

// First research example only. Output unlocks differ even at the same fishing spot.
const netFishing = {
    id: "net_fishing",
    source: "https://oldschool.runescape.wiki/w/Pay-to-play_Fishing_training",
    verifiedInGame: false,
    outputs: [
        { item: "raw shrimps", level: 1 },
        { item: "raw anchovies", level: 15 },
    ],
};

function fishingPreview(level) {
    return {
        method: netFishing.id,
        verifiedInGame: netFishing.verifiedInGame,
        possibleCatch: netFishing.outputs.filter(o => level >= o.level).map(o => o.item),
    };
}

module.exports = { fishingPreview };
