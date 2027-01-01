

// Its parts: Core is shared, and no other part uses another.
module.exports = {
    ...require("./QuestPuzzles.LivingPlayer"),
    ...require("./QuestWays.LivingPlayer"),
    ...require("./QuestFights.LivingPlayer"),
    ...require("./QuestTalk.LivingPlayer"),
    ...require("./QuestThings.LivingPlayer"),
    ...require("./QuestCore.LivingPlayer"),
};
