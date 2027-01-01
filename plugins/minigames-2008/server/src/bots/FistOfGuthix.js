"use strict";

// Fist of Guthix: waits to be paired, gathers charge near the middle while it is hunted, and hunts while it isn't.

const { ARENA, WAITING, LOBBY, CHARGE } = require("../fog/Data.js");
const Windows = require("../fog/Windows.js");
const { apart, nearest, inBox, hash, me, wait, until, pack, worn, locs, npcs, walk, tap, use, click, answer, talk, pageOf, again } = require("./Play.js");

const ARENA_BOX = { minX: ARENA.x, minY: ARENA.y, maxX: ARENA.x + ARENA.width, maxY: ARENA.y + ARENA.height, plane: 0 };
const MIDDLE = { x: ARENA.x + ARENA.centre, y: ARENA.y + ARENA.centre, z: 0 };
const BACK = { ...LOBBY, maxY: LOBBY.maxY };
/** It heals below this part of its hitpoints, and leaves by tele-orb below the second. */
const HEAL = 0.6, FLEE = 0.25;
/** How near a hunter may come before it moves, and how far from the middle it runs. */
const NEAR = 5, RING = [3, 7, 12, 17];
/** What the stone takes the place of. */
const HANDS = [3, 5];
const STONE = /^Stone of power$/;

const text = ({ sdk }, widget) => sdk.client.read.getWidgetText(widget) ?? "";
const inArena = (ctx) => inBox(me(ctx), ARENA_BOX);
const isHunted = (ctx) => /hunted/.test(text(ctx, Windows.ROLE));
const handsOf = ({ sdk }) => HANDS.map((slot) => sdk.client.read.getEquipmentItem(slot)).filter((item) => item && !STONE.test(item.name)).map((item) => item.name);
const running = (ctx) => !/Get ready/.test(text(ctx, Windows.NOTE));
/** The other player, by the name that the game shows. */
function opponent(ctx) {
  const name = text(ctx, Windows.OTHER).replace(/<[^>]*>/g, "").split(":")[0].toLowerCase();
  return ctx.sdk.client.read.getNearbyPlayers({ radius: 64 }).find((other) => other.name.toLowerCase() === name) ?? null;
}
/** The spot near the middle that is farthest from the hunter for what it costs in charge. */
function refuge(hunter, from) {
  const spots = [];
  for (const ring of RING) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) spots.push({ x: MIDDLE.x + dx * ring, y: MIDDLE.y + dy * ring, z: 0, ring });
  const worth = (spot) => Math.min(20, apart(spot, hunter)) - spot.ring * 0.6 - apart(spot, from) * 0.2;
  return spots.sort((a, b) => worth(b) - worth(a))[0];
}
/** Bandages when it is hurt; whether it used any. */
function heal(ctx) {
  const { hitpoints, maxHitpoints } = me(ctx), tick = ctx.sdk.client.read.tick();
  if (hitpoints <= 0 || hitpoints > maxHitpoints * HEAL || (ctx.state.healed ?? 0) + 3 > tick) return false;
  ctx.state.healed = tick;
  return use(ctx, /^Bandages$/, "Heal");
}

async function gather(ctx) {
  const hunter = opponent(ctx), here = me(ctx);
  if (!worn(ctx, STONE)) {
    if (pack(ctx, STONE).length) { ctx.state.hands = handsOf(ctx); use(ctx, STONE, "Wield"); return until(ctx, () => worn(ctx, STONE), 3); }
    return click(ctx, nearest(here, locs(ctx, /^Stone dispenser$/, "Take-stone")), "Take-stone", () => pack(ctx, STONE).length, 25);
  }
  if (heal(ctx)) return wait(ctx);
  if (hunter && here.hitpoints < here.maxHitpoints * FLEE && apart(here, hunter) <= NEAR && use(ctx, /^Tele-orb$/, "Activate")) return wait(ctx, 5);
  const chased = hunter && apart(here, hunter) <= NEAR;
  if (chased || apart(here, MIDDLE) > CHARGE.rates[2][0]) {
    const to = hunter ? refuge(hunter, here) : { ...MIDDLE, x: MIDDLE.x + 3 };
    return walk(ctx, to, { near: 2, ticks: 6 });
  }
  return wait(ctx);
}
async function hunt(ctx) {
  const { sdk, state } = ctx, quarry = opponent(ctx), gone = state.hands?.find((name) => pack(ctx, name).length);
  // The stone took the place of its weapon and shield. What can't go back on isn't tried again.
  if (gone) { state.hands = state.hands.filter((name) => name !== gone); return sdk.client.actions.equipItem(gone); }
  if (heal(ctx)) return wait(ctx);
  if (!quarry) return apart(me(ctx), MIDDLE) > 8 ? walk(ctx, MIDDLE, { near: 5, ticks: 5 }) : wait(ctx);
  if (me(ctx).targetIndex !== quarry.index || !me(ctx).inCombat) tap(ctx, (write) => write.interactPlayer(quarry.index, "Attack"));
  return wait(ctx, 2);
}

const tasks = [
  pageOf(Windows.RESULT),
  { name: "fight", when: (ctx) => inArena(ctx), run: (ctx) => !running(ctx) ? wait(ctx) : isHunted(ctx) ? gather(ctx) : hunt(ctx) },
  { name: "wait to be paired", when: (ctx) => inBox(me(ctx), WAITING), async run(ctx) {
      const { state, sdk } = ctx, gone = state.hands?.find((name) => pack(ctx, name).length);
      if (!gone) return wait(ctx);
      state.hands = state.hands.filter((name) => name !== gone);
      await sdk.client.actions.equipItem(gone);
    } },
  { name: "talk", when: (ctx) => ctx.sdk.client.read.getDialog(), run: (ctx) => answer(ctx, [/how|what|tell|yes/i]) },
  {
    name: "enter the waiting room", when: (ctx) => inBox(me(ctx), BACK),
    async run(ctx) {
      const { state, sdk } = ctx;
      // Fiara lets nobody through who hasn't spoken to her.
      if (!state.met) { state.met = true; return talk(ctx, npcs(ctx, /^Fiara$/)[0], "Talk-to", [/how|what|tell|yes/i]); }
      const way = locs(ctx, /^Passageway$/, "Go-through").find(({ x, y }) => x === LOBBY.passage.x && Math.abs(y - LOBBY.passage.y) <= 1);
      if (!way) return walk(ctx, LOBBY.return, { ticks: 40 });
      if (await click(ctx, way, "Go-through", () => inBox(me(ctx), WAITING) || sdk.client.read.getDialog(), 25) && inBox(me(ctx), WAITING)) return;
      state.refused = (state.refused ?? 0) + 1;
      if (state.refused >= 5) throw new Error("Fist of Guthix doesn't let it in: no food, potions or runes, and 8 free places in the pack");
      state.met = false;
      await wait(ctx, 5);
    },
  },
  {
    name: "go to the cave",
    async run(ctx) {
      const walked = await walk(ctx, LOBBY.out, { ticks: 3000 });
      if (!walked.success) throw new Error(`Could not reach the cave under Ferox Enclave: ${walked.message}`);
      await click(ctx, nearest(me(ctx), locs(ctx, /^Passageway$/, "Go-through", 6)), "Go-through", () => inBox(me(ctx), BACK), 15);
    },
  },
];

module.exports = {
  id: "fist_of_guthix",
  name: "Fist of Guthix",
  description: "Plays Fist of Guthix: waits to be paired, takes a stone and gathers charge near the middle while it is hunted, and attacks while it hunts. It brings its own weapon and no food.",
  activity: "fist-of-guthix",
  params: { again },
  onStart({ sdk, state }) { state.number = hash(sdk.client.read.getPlayer().name); },
  tasks,
  refuge,
};
