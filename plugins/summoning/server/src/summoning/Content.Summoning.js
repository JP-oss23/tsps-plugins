"use strict";

// What this plugin adds to other skills and systems of the server: a herb with its potion, creatures for box traps, pets, shops, an egg
// in bird's nests, hidden levels, and who may attack a familiar.

const { id } = require("../Game.js");
const { number } = require("./Data.Summoning.js");
const Familiars = require("./Familiars.Summoning.js");
const Specials = require("./Specials.Summoning.js");
const Pets = require("./Pets.Summoning.js");
const SHOPS = require("./shops.json");
const { GROUPS } = require("./Layout.Summoning.js");

/** The pets that box traps catch: how many looks each has, the level and experience of 2009, and the bait it needs. */
const CATCHES = [["raccoon", 3, 27, 100], ["gecko", 5, 27, 100], ["monkey", 10, 27, 100, 1963], ["squirrel", 5, 29, 152, "summoning:nuts"], ["platypus", 3, 48, 204]];
/** The skills that a familiar can give hidden levels for. */
const BOOSTS = ["FARMING", "FISHING", "HUNTER", "MINING", "THIEVING", "WOODCUTTING"];
/** The option of those NPCs that trades. */
const TRADE = 3;
/** In 2009 the raven had a nest of its own; how often it fell is an estimate. */
const EGG_CHANCE = 1 / 20;

function herbs(api) {
  api.emitCustomEvent("farming:register-crop", { key: "SPIRIT_WEED", seed: id("summoning:spirit-weed-seed"), produce: id("summoning:grimy-spirit-weed"), level: 36, plantXp: 32, harvestXp: 36, low: 41, looksLike: "TOADFLAX",
    grows: { name: "Spirit weed", type: "HERB", minutes: 20, stages: 4, regrow: 0, lives: 2 } });
  api.emitCustomEvent("herblore:register", {
    herbs: [{ grimy: id("summoning:grimy-spirit-weed"), clean: id("summoning:clean-spirit-weed"), level: 35, xp: 7.8 }],
    recipes: [
      { product: id("summoning:spirit-weed-potion"), level: 40, xp: 0, ticks: 1, message: "You put the spirit weed into the vial of water.",
        ingredients: [[id("summoning:clean-spirit-weed"), 1], ["vial_water", 1]] },
      { product: id("summoning:summoning-potion-3"), level: 40, xp: 92, ticks: 2, message: "You mix the cockatrice egg into your potion.",
        ingredients: [[id("summoning:spirit-weed-potion"), 1], [id("summoning:cockatrice-egg"), 1]] },
    ],
  });
}

function creatures(api) {
  for (const [name, looks, level, xp, needs] of CATCHES) for (let look = 0; look < looks; look++) {
    const key = look ? `${name}-${look}` : name;
    api.emitCustomEvent("hunter:register-creature", { npc: id(`summoning:wild-${key}`), level, xp, loot: [[id(`summoning:pet-${key}`), 1]], ...needs && { needs: number(needs) } });
  }
}

/** The rows of shops.json with numbers for the names. `keepers`: the NPCs that trade. */
const shops = () => SHOPS.map(({ keepers: _keepers, ...shop }) => ({
  ...shop, id: number(shop.id), originalStock: shop.originalStock.map((line) => ({ ...line, id: number(line.id) })),
  ...shop.prices && { prices: Object.fromEntries(Object.entries(shop.prices).map(([item, price]) => [number(item), price])) },
}));

function trade(api) {
  api.registerDefinitionSource("shops", { name: "summoning", load: shops });
  const byKeeper = new Map(SHOPS.flatMap((shop) => shop.keepers.map((npc) => [number(npc), number(shop.id)])));
  api.onNpcClick([...byKeeper.keys()], TRADE, function openShop(event) {
    event.handled = true;
    api.core.ShopManager.open(event.player, byKeeper.get(event.npcId));
  });
}

/** Sometimes there is an egg in a bird's nest too. */
function egg(api, { player }) {
  if (Math.random() >= EGG_CHANCE) return;
  const item = id("summoning:raven-egg");
  if (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(item, 1);
  else api.core.ItemOnGroundManager.registerNonGlobal(player, new api.core.Item(item, 1));
  player.sendMessage("There is a raven egg in the bird's nest too.");
}

/** The buttons for the special move are aimed as spells are. onSpellOnNpc requires a Magic spell, so validate the widget here. */
function aimedAtNpc(api, event) {
  const { player, packet } = event;
  if (event.handled || packet.type !== "spell_on_npc" || packet.spellWidget >>> 16 !== GROUPS.details) return;
  event.handled = true;
  const npcs = api.core.World.getNpcs();
  if (player.busy() || player.getHitpoints() <= 0 || !Number.isInteger(packet.targetIndex) || packet.targetIndex < 0 || packet.targetIndex >= npcs.capacityReturn()) return;
  const npc = npcs.get(packet.targetIndex);
  if (npc) Specials.aimAt(player, npc);
}

function start(api) {
  herbs(api);
  creatures(api);
  trade(api);
  api.emitCustomEvent("pets:register", { pets: Pets.rows() });
  api.onCustomEvent("woodcutting:nest-search", egg.bind(null, api));
  api.onCustomEvent("player:input", aimedAtNpc.bind(null, api));
  const boosted = new Map(BOOSTS.map((name) => [api.core.Skill[name], name]));
  api.onCustomEvent("skills:roll-boost", (roll) => { if (boosted.has(roll.skill)) roll.boost += Familiars.boostOf(roll.player, boosted.get(roll.skill)); });
  api.onCustomEvent("combat:attack-owned", (event) => {
    const answer = Familiars.refusal(event.player, event.npc);
    if (answer === true) event.allow = true;
    else if (answer) event.message ??= answer;
  });
}

module.exports = { start, shops, CATCHES };
