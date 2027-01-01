"use strict";

// Keep SDK handles and the account's raw inventory out of saved state and logs.
const { bagItems } = require("./Bag.LivingPlayer");
function observe(sdk) {
    const player = sdk.client.read.getPlayer();
    const skills = sdk.client.read.getSkills().filter(s => s.name && Number.isInteger(s.baseLevel) && s.baseLevel > 0)
        .map(s => ({ name: s.name.toLowerCase(), baseLevel: s.baseLevel }));
    return {
        name: player.name,
        busy: Boolean(player.inCombat || !(player.hitpoints > 0)),
        skills,
        // What the character wears and carries, by id and name only (never saved), and the coins it holds. The bank is not read here.
        owned: [...sdk.client.read.getEquipment(), ...bagItems(sdk)].filter(item => Number.isInteger(item?.id)).map(item => ({ id: item.id, name: item.name })),
        coins: bagItems(sdk).filter(item => /^coins$/i.test(item?.name)).reduce((sum, item) => sum + (item.amount ?? item.count ?? 0), 0),
        // The raw sightings Possessions needs. A closed bank reads as [], so whether it was open is read separately; the Exchange is read
        // only through the client's own state (null outside it). Guarded: an older SDK without these reads sees nothing, as a closed bank.
        equipment: sdk.client.read.getEquipment(),
        inventory: bagItems(sdk),
        bankOpen: typeof sdk.client.read.isBankOpen === "function" ? Boolean(sdk.client.read.isBankOpen()) : false,
        bank: typeof sdk.client.read.isBankOpen === "function" && sdk.client.read.isBankOpen() && typeof sdk.client.read.getBankItems === "function" ? sdk.client.read.getBankItems() : [],
        ge: typeof sdk.client.read.getGEState === "function" ? sdk.client.read.getGEState() ?? null : null,
        hasNet: bagItems(sdk).some(item => /^small fishing net$/i.test(item.name)),
    };
}

module.exports = { observe };
