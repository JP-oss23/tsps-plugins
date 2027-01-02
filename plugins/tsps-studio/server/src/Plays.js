"use strict";
const { NAMES } = require("./Rules");
const { placesOf, attach } = require("./Stage");
const { screenOf } = require("./Screen");
const { scenesOf } = require("./Scene");
const { spellsOf } = require("./Spell");
const { fightsOf } = require("./Fight");

/** Everything in a pack that plays: boss fights, cutscenes and spells, said in the numbers things have on this server. */
const LISTS = { item: "items", creature: "npcs", object: "objects", animation: "seqs", effect: "spots" };
const KIND = { seq: "seqs", spot: "spots", npc: "npcs", loc: "objects", item: "items" };
/** The one who watches or fights. */
const PLAYER = "player";

/** A number that a pack uses, or the name of something the Studio made, as the number it has here. -1 when it is not there. */
function namer(pack, to) {
  const made = new Map(pack.things.filter((thing) => LISTS[thing.kind]).map((thing) => [`${LISTS[thing.kind]}/${thing.project}`, thing.id]));
  return (kind, value) => {
    const list = KIND[kind], number = typeof value === "string" ? made.get(`${list}/${value}`) : value;
    if (!Number.isInteger(number)) return -1;
    return to[list].get(number) ?? (typeof value === "string" ? -1 : number);
  };
}
const every = (blocks, run) => blocks.map((block) => ({ ...run(block), ...(block.blocks ? { blocks: every(block.blocks, run) } : {}) }));

/** The same in the numbers of this server. A `stage` is asked for when it is needed: an arena gets its square as the server starts. */
function told(pack, to, arenas) {
  const of = namer(pack, to), notes = [];
  const stageOf = (stage) => ("arena" in stage ? arenas.get(stage.arena) ?? null : () => stage);
  const spells = new Map(pack.spells.map((spell) => [spell.project, {
    ...spell, far: spell.far.map(({ events, end }) => ({ end, events: events.map((event) => ({
      ...event, ...("anim" in event ? { anim: of("seq", event.anim) } : {}), ...("graphic" in event ? { graphic: of("spot", event.graphic) } : {}),
      ...(event.segment ? { segment: { ...event.segment, graphic: of("spot", event.segment.graphic) } } : {}),
    })) })),
  }]));
  const scenes = new Map();
  for (const scene of pack.scenes) {
    const stage = stageOf(scene.stage);
    if (!stage) { notes.push(`the cutscene ${scene.name} is left out: its arena is not in the file`); continue; }
    scenes.set(scene.project, {
      ...scene, get stage() { return stage(); },
      cast: scene.cast.map((actor) => ({ ...actor, who: actor.who === PLAYER ? PLAYER : of("npc", actor.who) })),
      cues: scene.cues.map((cue) => ({ ...cue, ...("anim" in cue ? { anim: of("seq", cue.anim) } : {}), ...("graphic" in cue ? { graphic: of("spot", cue.graphic) } : {}), ...("loc" in cue ? { loc: of("loc", cue.loc) } : {}) })),
    });
  }
  const block = (one) => {
    const fields = NAMES[one.kind] ?? {}, out = { ...one };
    for (const [field, kind] of Object.entries(fields)) if (out[field] !== undefined && out[field] !== "") out[field] = of(kind, out[field]);
    return out;
  };
  const fights = [];
  for (const fight of pack.fights) {
    const rooms = fight.rooms.map((room) => { const stage = stageOf(room.stage); return stage && { ...room, get stage() { return stage(); }, boss: of("npc", room.boss), phases: room.phases.map((phase) => ({ ...phase, rules: phase.rules.map((rule) => ({ ...rule, blocks: every(rule.blocks, block) })) })) }; });
    if (rooms.some((room) => !room || room.boss < 0)) { notes.push(`the fight ${fight.name} is left out: its ${rooms.some((room) => !room) ? "arena" : "boss"} is not loaded`); continue; }
    // The arenas it can change to while it is on.
    const more = new Map([...arenas].filter(([id]) => JSON.stringify(fight.rooms).includes(JSON.stringify(id))));
    fights.push({
      ...fight, rooms, scenes, spells, arenas: more, stages: () => [...rooms.map((room) => room.stage), ...[...more.values()].map((arena) => arena())],
      floors: Object.fromEntries(Object.entries(fight.floors).map(([look, loc]) => [look, of("loc", loc)])),
      rewards: fight.rewards.map((reward) => ({ ...reward, item: of("item", reward.item) })).filter(({ item }) => item >= 0),
      door: fight.door && { ...fight.door, loc: of("loc", fight.door.loc) },
    });
  }
  return { spells, scenes, fights, notes };
}

/** An arena's own spots count from the corner of its map square. */
const inside = (room, [x, y]) => [x - room.corner[0], y - room.corner[1]];

/** One for the whole server: what holds players still listens to everything they send. */
function playsOf(api, command) {
  const { core } = api;
  attach(api);
  const places = placesOf(api), screen = screenOf(api), spells = spellsOf(api, screen), scenes = scenesOf(api, places, screen), fights = fightsOf(api, places, screen, scenes, spells, command);
  const known = new Map();
  // Other plugins: { spell: "its id", from, to } plays it and answers with `land`, the client cycle it lands on; { scene, player } shows one.
  api.onCustomEvent("studio-spell:cast", (request) => { const spell = known.get(request?.spell); if (spell && request.from && request.to) request.land = spells.cast(spell, request.from, request.to).land; });
  const films = new Map();
  api.onCustomEvent("studio-scene:show", (request) => { const scene = films.get(request?.scene); if (scene && request.player) request.shown = scenes.show(scene, request.player); });

  /** `rooms`: the arenas of the pack as they were laid. */
  function load(pack, to, rooms, on) {
    const arenas = new Map(rooms.map((room) => [room.id, () => ({ square: room.square, corner: room.corner, size: room.size, pools: room.pools, player: inside(room, room.player), boss: inside(room, room.boss) })]));
    const { spells: own, scenes: shown, fights: all, notes } = told(pack, to, arenas);
    if (on.spells) for (const [id, spell] of own) known.set(id, spell);
    if (on.scenes) for (const [id, scene] of shown) {
      films.set(id, scene);
      if (scene.command) command([scene, pack.scenes.find((one) => one.project === scene.project)], "command", ({ player }) => { if (!fights.inside.has(player) && !scenes.show(scene, player)) player.sendMessage("You cannot watch that now."); }, core.PlayerRights.ADMINISTRATOR, `Watch ${scene.name}.`);
    }
    if (on.fights) for (const fight of all) fights.register(fight, pack.fights.find((one) => one.project === fight.project));
    return { notes, spells: on.spells ? own.size : 0, scenes: on.scenes ? shown.size : 0, fights: on.fights ? all.length : 0 };
  }
  api.registerCommand("spell", ({ player, parts }) => {
    const spell = known.get(String(parts[1] ?? "").toLowerCase());
    if (!spell) { player.sendMessage(known.size ? `Which one? ${[...known.keys()].join(", ")}` : "There are no spells from the Studio here."); return; }
    const near = [...core.World.getNpcs()].filter((npc) => npc && npc.getPrivateArea() === player.getPrivateArea() && npc.getHitpoints() > 0 && npc.getLocation().getZ() === player.getLocation().getZ() && npc.getLocation().isWithinDistance(player.getLocation(), 12)).sort((a, b) => a.getLocation().getDistance(player.getLocation()) - b.getLocation().getDistance(player.getLocation()))[0];
    if (!near) { player.sendMessage("Stand near a creature to see it cast at."); return; }
    spells.cast(spell, player, near);
  }, core.PlayerRights.ADMINISTRATOR, "See a spell from TSPS Studio, cast at the nearest creature.");
  return { load };
}

module.exports = { playsOf, told };
