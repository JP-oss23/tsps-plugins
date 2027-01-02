"use strict";

/** Who stands where in the world, what they say and what they sell. */
const SHOPS = 910000;
const OFFER = { ask: "Good day! Would you like to see what I have?", yes: "Yes, please.", no: "No, thank you." };
/** North, east, south, west as the server's spawn list counts them. */
const LOOKS = [6, 4, 1, 3];

/** The spawns as rows of TSPS's own list, which the map editor can move and take out like any other. */
const spawnRows = (life) => life.spawns.map(([id, x, y, level, wanderRadius, face]) => ({ id, x, y, level, wanderRadius, ...(face >= 0 ? { direction: LOOKS[face] } : {}) }));

function attach(api, life, source) {
  const { core } = api;
  const key = (id, at) => [id, at.getX(), at.getY(), at.getZ()].join();
  // By the tile somebody was put on: one that comes back after a death is a new one on the same spot.
  const posts = new Map(life.spawns.map(([id, x, y, z, , , says, sells]) => [[id, x, y, z].join(), { says, sells, line: x * 7 + y }]));
  if (life.copies.length) core.CacheDefinitions.registerCustomDefinitions(life.copies, `${source}-sellers`);
  api.registerDefinitionSource("npc_spawns", { name: source, load: () => spawnRows(life) });
  api.onServerStartup(() => {
    life.shops.forEach((shop, i) => core.ShopManager.registerShop(new core.ShopDefinition(SHOPS + i, shop.name, "COINS",
      shop.stock.map(([id, amount, restockTicks]) => ({ id, amount, restockTicks })), 100, 100, 100, source)));
    for (const row of life.copies) Object.assign(core.NpcDefinition.forId(row.id), { hitpoints: 10, attackable: false });
  });

  // The chat goes first: left open behind the shop, its next click would close the shop.
  const sell = (player, post) => {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    core.ShopManager.open(player, SHOPS + post.sells);
  };
  api.onBeforeNpcInteraction((event) => {
    const { player, npc, npcId } = event;
    const post = posts.get(key(npcId, npc.getSpawnPosition()));
    const option = event.definition?.getActions?.()?.[event.clickType - 1];
    if (!post || event.handled || (option !== "Talk-to" && option !== "Trade")) return;
    if (option === "Trade") {
      if (post.sells < 0) return;
      event.handled = true;
      sell(player, post);
      return;
    }
    if (post.sells < 0 && post.says < 0) return;
    event.handled = true;
    const chain = new core.DialogueChainBuilder();
    const who = event.definition.getName();
    if (post.sells < 0) {
      const lines = life.talk[post.says];
      chain.add(new core.NpcDialogue(0, npcId, lines[post.line++ % lines.length], who));
    } else {
      const answer = { executeOption: (n) => { if (Number(n) === 1) sell(player, post); else player.getPacketSender().sendInterfaceRemoval(); } };
      chain.add(new core.NpcDialogue(0, npcId, OFFER.ask, who)).add(new core.OptionDialogue(1, answer, OFFER.yes, OFFER.no));
    }
    player.getDialogueManager().startDialogues(chain);
  });
}

module.exports = { attach, spawnRows, SHOPS };
