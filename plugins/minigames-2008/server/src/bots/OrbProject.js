"use strict";

// The Great Orb Project: joins a team in the Runecrafters' Guild, goes through each portal, and pulls the orbs of its team into the altar.

const { ALTARS, TOWER, TILES, GUILD, WAND } = require("../gop/Data.js");
const Windows = require("../gop/Windows.js");
const { apart, nearest, hash, me, wait, until, pack, worn, locs, npcs, walk, use, talk, answer, pageOf, again } = require("./Play.js");

/** Of so many bots one keeps the other team's orbs away. */
const GUARDS = 5;
/** Ticks that one click on an orb is given before the next. */
const PULL = 6;
const PEOPLE = { yellow: /^Wizard Vief$/, green: /^Wizard Acantha$/ };

const teamOf = (ctx) => (worn(ctx, /^(Yellow|Green) (attractor|repeller)$/) ?? pack(ctx, /^(Yellow|Green) (attractor|repeller)$/)[0])?.name.split(" ")[0].toLowerCase() ?? null;
const inGuild = (ctx) => { const { x, y, z } = me(ctx); return z === GUILD.plane && x >> 6 === GUILD.x >> 6 && y >> 6 === GUILD.y >> 6; };
const portal = (ctx) => nearest(me(ctx), npcs(ctx, /^Portal$/));
const orbs = (ctx, team) => npcs(ctx, new RegExp(`^${team} orb$`, "i"));

/** The middle of the altar here: each copy of a temple lies as its original does. */
function middle(ctx) {
  const here = me(ctx), from = ctx.sdk.client.read.getTemplateTile();
  const row = from && ALTARS.find(({ altar }) => altar[0] >> 6 === from.x >> 6 && altar[1] >> 6 === from.y >> 6);
  return row ? { x: row.altar[0] + here.x - from.x + 1, y: row.altar[1] + here.y - from.y + 1 } : null;
}
/** Where to stand: an orb comes towards who attracts it, so its altar has to lie between them, and a repelled one goes the other way. */
function stand(orb, altar, far) {
  const dx = Math.sign(orb.x - altar.x), dy = Math.sign(orb.y - altar.y), side = far ? -2 : 2;
  const place = { x: altar.x + side * dx, y: altar.y + side * dy };
  if (!far || apart(place, orb) <= WAND.range) return place;
  // Too far off for the wand: first it is led closer, from a place between the two.
  const step = WAND.range - 1, gone = Math.max(Math.abs(orb.x - altar.x), Math.abs(orb.y - altar.y));
  return { x: Math.round(orb.x - (orb.x - altar.x) * step / gone), y: Math.round(orb.y - (orb.y - altar.y) * step / gone) };
}

const tasks = [
  pageOf(Windows.RESULT),
  {
    name: "talk", when: (ctx) => ctx.sdk.client.read.getDialog(), run: (ctx) => answer(ctx, [/^yes/i, /stay/i]),
  },
  {
    name: "go through the portal", when: (ctx) => teamOf(ctx) && portal(ctx),
    async run(ctx) {
      // Two ticks at the most, so that a team doesn't go through as one.
      await wait(ctx, 1 + ctx.state.number % 2);
      const gate = portal(ctx), from = me(ctx);
      if (!gate) return;
      ctx.sdk.client.write.interactNpc(gate.index, "Enter");
      await until(ctx, () => apart(me(ctx), from) > 20 && !portal(ctx), 15);
    },
  },
  {
    name: "wait for the game", when: (ctx) => teamOf(ctx) && inGuild(ctx),
    run: (ctx) => apart(me(ctx), TILES.portal) > 3 ? walk(ctx, TILES.portal, { near: 2, ticks: 30, until: () => portal(ctx) !== null }) : wait(ctx),
  },
  {
    name: "move an orb", when: (ctx) => teamOf(ctx) && middle(ctx) && orbs(ctx, teamOf(ctx)).length,
    async run(ctx) {
      const { sdk, state } = ctx, team = teamOf(ctx), rival = team === "yellow" ? "green" : "yellow", altar = middle(ctx);
      const guards = state.number % GUARDS === GUARDS - 1 && orbs(ctx, rival).length > 0, all = orbs(ctx, guards ? rival : team).sort((a, b) => apart(a, altar) - apart(b, altar));
      const orb = all.find(({ index }) => index === state.orb) ?? all[state.number % all.length];
      state.orb = orb.index;
      const place = stand(orb, altar, !guards);
      if (apart(me(ctx), place) > 1) await walk(ctx, place, { ticks: 8, until: () => !npcs(ctx, / orb$/).some(({ index }) => index === orb.index) });
      if (guards && Math.random() < 0.15 && use(ctx, / barrier generator$/, "Make-barrier")) return wait(ctx, 2);
      sdk.client.write.interactNpc(orb.index, guards ? "Repel" : "Attract");
      await until(ctx, () => !npcs(ctx, / orb$/).some(({ index }) => index === orb.index), PULL);
    },
  },
  {
    name: "wait at the altar", when: (ctx) => teamOf(ctx),
    async run(ctx) {
      const altar = middle(ctx);
      if (altar && apart(me(ctx), altar) > 4) return walk(ctx, { x: altar.x - 2 + ctx.state.number % 5, y: altar.y - 3 }, { near: 2, ticks: 20 });
      await wait(ctx);
    },
  },
  {
    name: "join a team", when: inGuild,
    async run(ctx) {
      const { params, state } = ctx, team = params.team === "any" ? ["yellow", "green"][(state.number + (state.tries ?? 0)) % 2] : params.team;
      state.tries = (state.tries ?? 0) + 1;
      const wizard = npcs(ctx, PEOPLE[team])[0];
      if (!wizard) return walk(ctx, TILES.back, { ticks: 30 });
      await talk(ctx, wizard, "Join", [/^yes/i, /join/i]);
      if (!teamOf(ctx)) await wait(ctx, 10);
    },
  },
  {
    name: "go to the guild",
    async run(ctx) {
      const walked = await walk(ctx, TOWER, { near: 3, ticks: 3000 });
      if (!walked.success) throw new Error(`Could not reach the portal in the Wizards' Tower: ${walked.message}`);
      const gate = nearest(TOWER, locs(ctx, /^Portal$/, "Enter", 10));
      if (gate) ctx.sdk.client.write.interactLoc(gate.x, gate.y, gate.id, "Enter");
      await until(ctx, () => inGuild(ctx), 15);
    },
  },
];

module.exports = {
  id: "great_orb_project",
  name: "Great Orb Project",
  description: "Plays The Great Orb Project: joins a team in the Runecrafters' Guild, follows the portals from altar to altar and pulls its team's orbs in; one in five repels the other team's. Needs 50 Runecraft and Rune Mysteries.",
  activity: "great-orb-project",
  params: { team: { type: "choice", label: "Team", choices: ["any", "yellow", "green"], default: "any" }, again },
  onStart({ sdk, state }) { state.number = hash(sdk.client.read.getPlayer().name); },
  tasks,
  stand,
};
