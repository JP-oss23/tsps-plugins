"use strict";

// Getting on takes a few ticks. Who died or can't move by then stays on the ground, and gets the familiar back.

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

const SRC = path.join(__dirname, "..", "src");

function board({ during = () => {}, companion = true }) {
  for (const file of Object.keys(require.cache)) if (file.startsWith(SRC)) delete require.cache[file];
  const later = [], log = [], events = {};
  class Location {
    constructor(x, y, z = 0) { Object.assign(this, { x, y, z }); }
    getX() { return this.x; } getY() { return this.y; } getZ() { return this.z; }
    clone() { return new Location(this.x, this.y, this.z); }
    isWithinDistance(other, reach) { return Math.max(Math.abs(this.x - other.x), Math.abs(this.y - other.y)) <= reach; }
  }
  const mobile = (more) => new Proxy({ getLocation: () => new Location(3200, 3200), getSize: () => 3, ...more }, { get: (own, name) => own[name] ?? (() => undefined) });
  const beast = mobile({ name: "on the ground" }), familiar = { npc: beast, row: { npc: 1, mount: { called: "eagle", flying: 2, low: 3, ride: 4, on: 5 } } };
  const state = { hitpoints: 10, canMove: true, familiar, companion };
  const Familiars = { of: () => state.familiar, later: (ticks, action) => later.push([ticks, action]), remove: (npc) => log.push(["remove", npc.name]),
    away: (_player, npc) => { familiar.npc = npc; familiar.away = {}; }, comeBack: () => { familiar.npc = beast; familiar.away = null; log.push(["back"]); } };
  const deck = { enter: (who) => log.push(["enter", who.name]), leave: (who) => log.push(["leave", who.name]) };
  const core = { Location, Animation: class {}, NPC: { create: () => mobile({ name: "flying" }) }, World: { getNpcs: () => ({ add: () => true }) }, Mobile: { onBeforeTeleport() {} },
    Wilderness: { isInLocation: () => false }, RegionManager: { isWater: () => false, blocked: () => false }, readTemplateRegion: () => ({ settings: new Uint8Array(4096) }), setSeatedPose() {},
    BoatManager: { getBoatAboard: () => null, spawnStatic: () => ({ deckBaseX: 0, deckBaseY: 0 }), getDeck: () => deck, dispose: () => log.push(["dispose"]), onAfterTick() {} } };
  const files = { Familiars, Data: { number: (name) => name }, Companion: { refusal: () => (state.companion ? null : "no client plugin") } };
  const api = new Proxy({ core, emitCustomEvent: (_name, request) => { request.services = files; }, onCustomEvent: (name, handler) => { events[name] = handler; } }, { get: (own, name) => own[name] ?? (() => {}) });
  require(path.join(SRC, "Game.js")).start(api, { idOf: () => 1 });
  const Flight = require(path.join(SRC, "mounts", "Flight.Mounts.js"));
  Flight.start(api);
  const queue = { reset() {}, getMobility: () => ({ canMove: () => state.canMove }) };
  const player = mobile({ name: "rider", isRegistered: () => true, getHitpoints: () => state.hitpoints, getMovementQueue: () => queue, getCombat: () => ({ reset() {} }), sendMessage: (text) => log.push(["say", text]) });
  const ask = () => events["summoning:familiar-option"]({ player, familiar, clickType: 3 });
  ask();
  if (!later.length) return { Flight, player, familiar, beast, log, ask, state, events };
  for (const [index, [, action]] of later.sort((a, b) => a[0] - b[0]).entries()) {
    if (index === later.length - 1) during(state);
    action();
  }
  return { Flight, player, familiar, beast, log, ask, state, events };
}

test("who is fine gets on", () => {
  const { Flight, player, log } = board({});
  assert.ok(Flight.of(player));
  assert.ok(log.some(([what, who]) => what === "enter" && who === "rider"));
});

for (const [name, during] of [["dies", (state) => { state.hitpoints = 0; }], ["is frozen or busy", (state) => { state.canMove = false; }]]) test(`who ${name} while getting on stays on the ground`, () => {
  const { Flight, player, familiar, beast, log, ask, state } = board({ during });
  assert.equal(Flight.of(player), null);
  assert.equal(familiar.npc, beast);
  assert.deepEqual(log.filter(([what]) => what !== "say"), [["enter", "flying"], ["leave", "flying"], ["back"], ["dispose"]]);
  // Nothing is left of the try: they can ask again.
  Object.assign(state, { hitpoints: 10, canMove: true });
  const said = log.length;
  ask();
  assert.ok(!log.slice(said).some(([what]) => what === "say"));
});

test("a familiar that is gone by then leaves nothing behind", () => {
  const { Flight, player, log } = board({ during: (state) => { state.familiar = null; } });
  assert.equal(Flight.of(player), null);
  assert.ok(log.some(([what, who]) => what === "remove" && who === "flying"));
  assert.ok(log.some(([what]) => what === "dispose"));
});

test("nobody takes off before their client can show it", () => {
  const { Flight, player, log, ask, state } = board({ companion: false });
  assert.equal(Flight.of(player), null);
  assert.deepEqual(log, [["say", "no client plugin"]]);
  state.companion = true;
  ask();
  assert.ok(log.some(([what, who]) => what === "enter" && who === "flying"), "it was only still loading");
});

test("who loses the client plugin on the way up stays on the ground, and in the air comes down at once", () => {
  const { Flight, player } = board({ during: (state) => { state.companion = false; } });
  assert.equal(Flight.of(player), null);
  const flying = board({});
  assert.ok(flying.Flight.of(flying.player));
  flying.events["summoning:companion-gone"]({ player: flying.player });
  assert.equal(flying.Flight.of(flying.player), null);
  assert.ok(flying.log.some(([what]) => what === "dispose"));
});
