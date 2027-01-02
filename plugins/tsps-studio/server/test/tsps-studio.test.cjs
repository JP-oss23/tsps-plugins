"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const zlib = require("node:zlib");
const Pack = require("../src/Pack");
const Choose = require("../src/Choose");
const Motion = require("../src/Motion");
const Numbers = require("../src/Numbers");
const { share } = require("../src/Share");
const plugin = require("../TspsStudio.plugin.js");

/** Objects of a square as the game writes them: [id, tile, shape and turn]. */
function objects(list) {
  const out = [];
  const put = (v) => { if (v < 128) out.push(v); else out.push(((v + 32768) >> 8) & 255, v & 255); };
  let was = -1;
  for (const id of [...new Set(list.map((o) => o[0]))].sort((a, b) => a - b)) {
    let step = id - was;
    while (step >= 32767) { put(32767); step -= 32767; }
    put(step);
    was = id;
    let last = 0;
    for (const [, place, look] of list.filter((o) => o[0] === id).sort((a, b) => a[1] - b[1])) { put(place - last + 1); out.push(look); last = place; }
    put(0);
  }
  put(0);
  return Buffer.from(out);
}
function placed(bytes) {
  let at = 0;
  const small = () => { const a = bytes[at]; if (a < 128) { at++; return a; } const v = bytes.readUInt16BE(at) - 32768; at += 2; return v; };
  const out = [];
  for (let id = -1; ;) {
    let step = 0;
    let part;
    do { part = small(); step += part; } while (part === 32767);
    if (!step) return out;
    id += step;
    let place = 0;
    for (let next = small(); next; next = small()) { place += next - 1; out.push([id, place, bytes[at++]]); }
  }
}
function pack(objectBytes, land = Buffer.from([1, 2, 3])) {
  const head = Buffer.alloc(24);
  head.writeInt32BE(objectBytes.length, 20);
  const size = Buffer.alloc(4);
  size.writeInt32BE(land.length);
  return Buffer.concat([head, objectBytes, size, land]);
}
const loc = (id, shape, more = {}) => ({ kind: "loc", id, baseId: null, fields: { name: "null", desc: "", models: [[1100000 + id]], types: [shape], actions: [], ...more } });
const REGION = (200 << 8) | 50;
/** Where the plugin puts that square of a world: within what a client can draw. */
const LAID = (76 << 8) | 182;

/** An animation of two frames that share a picture, on a skeleton of its own. */
const SEQ = Buffer.from([1, 0, 2, 0, 4, 0, 4, 0, 0, 0, 0, 117, 48, 117, 48, 0]).toString("base64");
const FRAME = Buffer.from([117, 48, 1, 0]).toString("base64");
const moving = (id, name) => ({ id, name, seq: SEQ, frames: { 0: FRAME }, skeletons: { 30000: "AQAA" } });
const WORLD = () => ({
  id: "test", name: "Test", things: [], world: { seed: 5, start: { x: 200 * 64 + 1, y: 50 * 64 + 1, z: 0 }, squares: [REGION], below: [], zones: [] },
  lists: {
    objects: [loc(62000, 0), loc(62001, 18), loc(62002, 0), loc(65000, 10, { name: "Chest", actions: ["Open"], seqId: 60001 })],
    models: [62000, 62001, 62002, 65000].map((id) => ({ id: 1100000 + id, data: "AA==" })),
    animations: [moving(60001, "chest")],
    items: [{ id: 60000, baseItemId: 1277, objType: { name: "Ember sword", model: 1200000 }, itemDef: { equipmentType: "WEAPON", attackAnim: 60001 } }],
    life: { spawns: [[51000, 200 * 64 + 5, 50 * 64 + 6, 0, 3, 0, -1, 0], [51000, 9, 9, 0, 3, 0, -1, 0]], talk: [], shops: [{ name: "Test shop", stock: [[60000, 1, 10], [995, 5, 10]] }], copies: [{ kind: "npc", id: 51000, baseId: 1, fields: { name: "Ann" } }], ports: [] },
  },
  squares: { [REGION]: pack(objects([[62000, 0, 0], [62001, 0, 72], [62002, 65, 1], [65000, 70, 40], [1276, 90, 40]])) },
});
/** Things without a world: an object the owner places, a graphic that moves, and an arena with the object in it. */
const THINGS = () => ({
  id: "things", name: "Things", things: [{ project: "chest", kind: "object", name: "Chest", id: 65000 }, { project: "den", kind: "arena", name: "Den" }],
  lists: {
    objects: [loc(65000, 10, { name: "Chest" })], models: [{ id: 1165000, data: "AA==" }, { id: 1300000, data: "AA==" }], animations: [moving(60001, "puff")],
    graphics: [{ id: 60001, name: "puff", model: 1300000, anim: 60001, rest: "AA==" }],
    rooms: [{ id: "den", word: "den", name: "Den", square: REGION, player: [1, 1], boss: [5, 5], terrain: zlib.deflateSync(Buffer.from([1])).toString("base64"), objects: zlib.deflateSync(objects([[65000, 70, 40]])).toString("base64") }],
  },
});
const filesOf = ({ lists, squares = {}, ...about }, format = 1) => {
  const all = { ...Object.fromEntries(Object.entries(lists).map(([name, data]) => [`${name}.json`, Buffer.from(JSON.stringify(data))])), ...Object.fromEntries(Object.entries(squares).map(([region, bytes]) => [`squares/${region}.pack`, bytes])) };
  return { "pack.json": Buffer.from(JSON.stringify({ format, ...about, files: Object.fromEntries(Object.entries(all).map(([name, bytes]) => [name, { size: bytes.length }])) })), ...all };
};
/** A zip as the Studio writes one. */
function zip(files) {
  const out = [];
  const list = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const body = zlib.deflateRawSync(data);
    const head = Buffer.alloc(30);
    const row = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0);
    row.writeUInt32LE(0x02014b50, 0);
    for (const [bytes, from] of [[head, 8], [row, 10]]) { bytes.writeUInt16LE(8, from); bytes.writeUInt32LE(body.length, from + 10); bytes.writeUInt32LE(data.length, from + 14); bytes.writeUInt16LE(name.length, from + 18); }
    row.writeUInt32LE(at, 42);
    out.push(head, Buffer.from(name), body);
    list.push(row, Buffer.from(name));
    at += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(list.length / 2, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...out, ...list, end]);
}

function server(edit = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-studio-"));
  const studio = path.join(root, "data/studio");
  const state = { root, studio, packs: [WORLD()], items: [], rows: [], models: [], config: {}, squares: new Set(), edited: new Set(), files: {}, taken: [] };
  edit(state);
  fs.mkdirSync(studio, { recursive: true });
  for (const one of state.packs) for (const [name, bytes] of Object.entries(filesOf(one, state.format))) {
    const file = path.join(studio, one.id, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  }
  for (const [name, bytes] of Object.entries(state.files)) fs.writeFileSync(path.join(studio, name), bytes);

  const got = { rows: new Map(), items: state.items, models: state.models, squares: new Map(), spawns: [], commands: {}, startup: [], login: [], shops: [], custom: new Map(), sent: [], moves: null, read: new Map(), maps: { getRegion: (region) => (state.squares.has(region) ? {} : null) } };
  class Location { constructor(x, y, z = 0) { Object.assign(this, { x, y, z }); } getX() { return this.x; } getY() { return this.y; } getZ() { return this.z; } clone() { return new Location(this.x, this.y, this.z); } }
  got.zones = { pvp: [], safe: [], "multi-combat": [] };
  got.standing = [];
  got.tasks = [];
  got.rights = {};
  got.walked = new Set();
  got.hooks = {};
  class WEAPON {}
  WEAPON.WEAPON = "a weapon";
  const cache = {
    customSequences: new Map([[60001, { name: "the_editors" }]]), customSpotanims: new Map(), customSequenceData: new Map(),
    getBaseCounts: () => ({ objects: 63934, npcs: 17000, items: 33000, seqs: 1 }),
    hasDefinition: (kind, id) => (kind === "seq" ? cache.customSequences : cache.customSpotanims).has(id),
    getCustomDefinitions: () => state.rows, getCustomItems: () => got.items, getCustomModels: () => got.models,
    registerCustomItems: (rows) => { got.items = rows; got.models = []; }, setCustomModels: (models) => { got.models = models; },
    registerCustomDefinitions: (rows, source) => { if (rows.length > 2) throw new Error("Cannot encode custom definitions"); got.rows.set(source, rows); },
    registerCustomAnimations: (seqs, spots) => { if (state.refuse && seqs.some(({ name }) => name.includes(`_${state.refuse}_`))) { cache.customSequences = new Map(); throw new Error("cannot be decoded"); } got.moves = { seqs: [...(got.moves?.seqs ?? []), ...seqs], spots: [...(got.moves?.spots ?? []), ...spots] }; cache.customSequences = new Map(seqs.map((row) => [row.id, row])); cache.customSpotanims = new Map(spots.map((row) => [row.id, row])); cache.customSequenceData = new Map(); },
  };
  const core = new Proxy({
    CacheDefinitions: cache, encodeContentData: (_, sets) => Buffer.from(JSON.stringify(sets)),
    ItemDefinition: { forId: () => ({ equipmentType: new WEAPON() }), registerCustom: (id, base, props) => got.custom.set(id, { base, props }) },
    NpcDefinition: { forId: () => ({}) }, WeaponInterfaces: {}, PlayerRights: {},
    // As TSPS has them: it looks in the game's own map, and remembers what it found the first time.
    CacheMaps: got.maps, readTemplateRegion: (region) => got.maps.getRegion(region), getTemplateRegion: (region) => { if (!got.read.has(region)) got.read.set(region, core.readTemplateRegion(region)); return got.read.get(region); },
    MapRegionReplacementManager: { getReplacementMapData: (region) => (got.squares.has(region) || state.edited.has(region) ? { terrainData: new Uint8Array(1), objectData: null } : null), sendReplacementToPlayer: (player, region) => got.sent.push(region) },
    Area: class { getPlayers() { return []; } }, Location, Boundary: class { constructor(...given) { this.given = given; } getX() { return this.given[0]; } getX2() { return this.given[1]; } getY() { return this.given[2]; } getY2() { return this.given[3]; } },
    WorldDefinition: { WORLD_ZONE_BOUNDARIES: got.zones, WORLD_SPAWN: new Location(3200, 3200) }, Wilderness: { setLevelSource: (_, source) => { got.level = source; } },
    TeleportHandler: { checkReqs: () => true, teleport: (player, to) => { player.at = to; } }, TeleportType: {}, TaskManager: { submit: (task) => got.tasks.push(task) }, RegionManager: { blocked: () => false, registerReplacementRegion: (region) => { if (got.squares.has(region)) got.walked.add(region); } }, MapObjects: { get: () => null },
    GameObject: class { constructor(id, at) { Object.assign(this, { id, at }); } }, ObjectManager: { register: (object) => got.standing.push(object) },
    ShopManager: { registerShop: (shop) => got.shops.push(shop) }, ShopDefinition: class { constructor(...given) { this.given = given; } },
  }, { get: (all, key) => all[key] ?? class {} });
  const api = new Proxy({
    core, getPluginConfig: (key, none) => state.config[key] ?? none, onPlayerLogin: (run) => got.login.push(run),
    onServerStartup: (run) => got.startup.push(run), registerCommand: (name, run, rights) => { got.commands[name] = run; got.rights[name] = rights; }, getRegisteredCommands: (player) => (player.getRights().getId() >= 4 ? [...state.taken, ...Object.keys(got.commands)].map((command) => ({ command, description: "" })) : []),
    registerDefinitionSource: (_, source) => { got.spawns = source.load(); },
    replaceMapRegionData: (region, terrain, bytes) => { got.squares.set(region, { terrain, objects: placed(Buffer.from(bytes)) }); return true; },
    onBeforeObjectInteraction: (run) => { got.hooks.object = run; }, registerCustomInterface: (one) => { got.window = one; }, registerContentEndpoint: (name, run) => { got.served = run; },
    onCustomEvent: (name, run) => { got.hooks[name] = run; }, onInterfaceActionButton: (_, run) => { got.hooks.button = run; }, spawnNpc: (one) => got.bankers.push(one),
  }, { get: (all, key) => all[key] ?? (() => {}) });
  got.bankers = [];
  const lines = [];
  const { log, error } = console;
  const cwd = process.cwd;
  console.log = console.error = (line) => lines.push(line);
  process.cwd = () => root;
  try { plugin.register(api); got.walkedFirst = [...got.walked]; got.walked.clear(); got.startup.forEach((run) => run()); } finally { Object.assign(console, { log, error }); process.cwd = cwd; }
  return { ...got, cache, Location, log: lines.join("\n"), root };
}
const saved = (got, id = "test") => JSON.parse(fs.readFileSync(path.join(got.root, `data/saves/studio-${id}-numbers.json`), "utf8"));
const rowsOf = (got) => [...got.rows].filter(([source]) => /^tsps-studio-.*-objects/.test(source)).flatMap(([, rows]) => rows);

test("a world is laid beside the game, on numbers the server can give out", () => {
  const got = server();
  const rows = rowsOf(got);
  assert.ok(rows.every((row) => row.id >= 63934 && row.id <= 65534), JSON.stringify(rows.map((row) => row.id)));
  const there = got.squares.get(LAID).objects;
  assert.equal(there.length, 5);
  assert.ok(there.some(([id]) => id === 1276), "an object of the game changed its number");
  // Whatever stands somewhere has a model for the way it is placed.
  for (const [id, , look] of there) if (id !== 1276) assert.ok(rows.find((row) => row.id === id).fields.types.includes(look >> 2), `${id} has no look for ${look >> 2}`);
  const move = rows.find((row) => row.fields.name === "Chest").fields.seqId;
  assert.notEqual(move, 60001, "the cache editor has an animation of that number");
  assert.equal(got.custom.get(60000).props.attackAnim, move);
  assert.deepEqual([...got.cache.customSequences.keys()], [60001, move], "the editor's own animation is gone");
  assert.match(got.log, /Go there with ::world/);
});

test("the server knows every square that was laid, or its walls would stop nobody and its objects do nothing", () => {
  const got = server((s) => { s.packs = [CAVES()]; });
  assert.ok(got.walkedFirst.includes(LAID));
  // Its list is made anew after the plugins have loaded.
  assert.deepEqual([...got.walked].sort(), [...got.squares.keys()].sort());
});

test("a file cannot take a command of the server, which would give it another rank", () => {
  const free = server((s) => { s.packs = [THINGS()]; });
  const word = Object.keys(free.commands).find((name) => name !== "studio" && name !== "spell");
  const got = server((s) => { s.packs = [THINGS()]; s.taken = [word]; });
  assert.equal(got.commands[word], undefined);
  assert.equal(typeof got.commands[`studio-${word}`], "function");
  assert.match(got.log, new RegExp(`::${word} is in use on this server.*::studio-${word}`));
  // And the owner's list says the name that works.
  const said = [];
  got.commands.studio({ player: { sendMessage: (line) => said.push(line) } });
  assert.ok(said.some((line) => line.endsWith(`::studio-${word}`)), said.join(" | "));
});

test("::world takes players back to where they came from, but never to a place that is gone or into the Wilderness", () => {
  const got = server();
  const from = (x, y, more = {}) => {
    const kept = {};
    const player = { at: new got.Location(x, y), getLocation() { return this.at; }, getAttribute: (key) => kept[key], setAttribute: (key, value) => { kept[key] = value; }, sendMessage: () => {}, ...more };
    got.commands.world({ player });
    assert.equal(player.at.x >> 6, LAID >> 8, "not in the world");
    delete player.getPrivateArea;
    delete player.getWildernessLevel;
    got.commands.world({ player });
    return [player.at.x, player.at.y];
  };
  assert.deepEqual(from(3094, 3493), [3094, 3493]);
  assert.deepEqual(from(6451, 6450, { getPrivateArea: () => ({}) }), [3200, 3200], "a house that has closed");
  assert.deepEqual(from(3094, 3900, { getWildernessLevel: () => 48 }), [3200, 3200]);
});

test("an item whose number was taken since is left out, for players' own would turn into the other thing", () => {
  const first = server();
  const was = { ...saved(first), items: { 60000: 61234 } };
  const got = server((s) => { s.items = [{ id: 61234, objType: { name: "The owner's" } }]; fs.mkdirSync(path.join(s.root, "data/saves"), { recursive: true }); fs.writeFileSync(path.join(s.root, "data/saves/studio-test-numbers.json"), JSON.stringify(was)); });
  assert.deepEqual(got.items.map(({ id }) => id), [61234]);
  assert.deepEqual(saved(got).items, { 60000: 61234 }, "the number is forgotten, so it could never come back");
  assert.match(got.log, /Ember sword is left out: players hold it as item 61234/);
  assert.deepEqual(got.shops[0].given[3].map((entry) => entry.id), [995], "the shop sells something else instead");
});

test("a file with an animation that cannot be read is left out, and the others keep theirs", () => {
  const got = server((s) => { const bad = THINGS(); bad.id = "bad"; bad.lists.animations = [{ ...moving(60002, "broken"), seq: "AgAA" }]; s.packs = [bad, THINGS()]; });
  assert.match(got.log, /bad was not loaded: an animation does not begin with its frames/);
  assert.match(got.log, /Things \(things\): 1 object, 1 animation/);
  assert.doesNotMatch(got.log, /\(bad\):/);
  assert.equal(got.cache.customSequences.size, 2, "the editor's and the good file's");
  // Refused by the server and not by us: what was there before stays too.
  const refused = server((s) => { s.packs = [{ ...THINGS(), id: "bad" }, THINGS()]; s.refuse = "bad"; });
  assert.match(refused.log, /bad was not loaded: cannot be decoded/);
  assert.equal(refused.cache.customSequences.size, 2);
});

test("nobody stands on land that was not laid", () => assert.deepEqual(server().spawns.map((spawn) => spawn.x), [76 * 64 + 5]));

test("what the server has already keeps its number, and ours moves everywhere it is spoken of", () => {
  const got = server((s) => { s.items = [{ id: 60000, objType: { name: "The owner's" } }]; s.rows = [{ kind: "npc", id: 51000, baseId: 1, fields: {} }, { kind: "loc", id: 65000, baseId: 1, fields: {} }]; });
  assert.equal(got.items[0].objType.name, "The owner's");
  const sword = got.items[1].id;
  assert.notEqual(sword, 60000);
  assert.deepEqual(got.shops[0].given[3].map((entry) => entry.id), [sword, 995]);
  assert.equal(got.custom.get(sword).props.equipmentType, "a weapon");
  assert.notEqual(got.spawns[0].id, 51000);
  assert.ok(!rowsOf(got).some((row) => row.id === 65000));
  assert.deepEqual(Object.keys(saved(got).items), ["60000"]);
});

test("the owner's cache editor counts, although it is read later", () => {
  const got = server((s) => { fs.mkdirSync(path.join(s.root, "data/definitions"), { recursive: true }); fs.writeFileSync(path.join(s.root, "data/definitions/custom-definitions.json"), JSON.stringify({ rows: [{ kind: "loc", id: 65000 }] })); });
  assert.ok(!rowsOf(got).some((row) => row.id === 65000));
});

test("everything keeps the number it was given here before, or saved squares would show other objects", () => {
  const first = server((s) => { s.rows = [{ kind: "loc", id: 65000, baseId: 1, fields: {} }]; });
  const was = saved(first);
  assert.notEqual(was.objects[65000], 65000);
  // What was in the way is gone since.
  const again = server((s) => { fs.mkdirSync(path.join(s.root, "data/saves"), { recursive: true }); fs.writeFileSync(path.join(s.root, "data/saves/studio-test-numbers.json"), JSON.stringify({ ...was, items: { 60000: 61234 } })); });
  assert.equal(again.items[0].id, 61234);
  assert.deepEqual(saved(again).objects, was.objects);
  assert.deepEqual(again.squares.get(LAID).objects, first.squares.get(LAID).objects);
});

test("a pack that is not whole is said and left out, and the others still load", () => {
  const cut = server((s) => { s.format = 9; });
  assert.match(cut.log, /test was not loaded: .*format 9/);
  assert.equal(cut.squares.size, 0);
  const short = server((s) => { s.packs = [THINGS()]; s.files["cut.zip"] = zip(filesOf(WORLD())).subarray(0, 300); });
  assert.match(short.log, /cut\.zip was not loaded: it is cut short/);
  assert.match(short.log, /Things \(things\): 1 object, 1 animation, 1 graphic, 1 arena/);
});

test("of two worlds the owner chooses one, and things without a world load beside it", () => {
  const two = (config) => server((s) => { s.packs = [WORLD(), { ...WORLD(), id: "other", name: "Other" }, THINGS()]; s.config = config; });
  const none = two({});
  assert.match(none.log, /there are 2 worlds \(other, test\) and none is loaded/);
  assert.match(none.log, /Things \(things\)/);
  assert.match(two({ world: "other" }).log, /Other \(other\).*::world/);
  assert.match(two({ world: "gone" }).log, /there is no world "gone"/);
});

test("its settings are ones TSPS shows: named after the plugin, each with one default", () => {
  const { name, config } = plugin;
  assert.deepEqual(Object.keys(config), [...Choose.KINDS, "leaveOut", "world", "below", "ships", "map", "open"].map((key) => `${name}:${key}`));
  for (const setting of Object.values(config)) {
    assert.ok(setting.label && setting.help);
    assert.notEqual(setting.default === undefined, setting.defaultText === undefined);
  }
});

test("a pack that comes later takes no number and no square that another had here before", () => {
  const first = server((s) => { s.packs = [THINGS()]; });
  const was = saved(first, "things");
  const keep = (s) => { fs.mkdirSync(path.join(s.root, "data/saves"), { recursive: true }); fs.writeFileSync(path.join(s.root, "data/saves/studio-things-numbers.json"), JSON.stringify(was)); };
  // "a" is read before "things" and asks for the very same numbers.
  const both = server((s) => { s.packs = [{ ...THINGS(), id: "a", name: "A" }, THINGS()]; keep(s); });
  for (const kind of ["objects", "seqs", "spots", "rooms"]) {
    assert.ok(Object.keys(was[kind]).length, kind);
    assert.deepEqual(saved(both, "things")[kind], was[kind]);
    const theirs = new Set(Object.values(was[kind]));
    assert.ok(Object.values(saved(both, "a")[kind]).every((id) => !theirs.has(id)), kind);
  }
  assert.doesNotMatch(both.log, /another number than before/);
});

test("items of a pack that was taken away keep their numbers, for whoever still owns them", () => {
  const got = server((s) => {
    fs.mkdirSync(path.join(s.root, "data/saves"), { recursive: true });
    fs.writeFileSync(path.join(s.root, "data/saves/studio-gone-numbers.json"), JSON.stringify({ items: { 1: 60000 } }));
  });
  assert.ok(!Object.values(saved(got).items).includes(60000));
});

/** Something of every kind, where one needs another. */
const MIXED = () => {
  const all = THINGS();
  all.lists.objects.push(loc(65010, 10, { name: "Lamp", seqId: 60002 }));
  all.lists.models.push({ id: 1165010, data: "AA==" });
  all.lists.animations.push(moving(60002, "lamp"), moving(60003, "swing"), moving(60004, "wave"));
  all.lists.items = [{ id: 60000, baseItemId: 1277, objType: { name: "Ember sword", model: 1300000 }, itemDef: { attackAnim: 60003 } }];
  return all;
};
const mixed = (config) => server((s) => { s.packs = [MIXED()]; s.config = config; });
const names = (got) => (got.moves?.seqs ?? []).map((row) => row.name).filter((name) => name !== "the_editors").sort();

test("each kind can be turned off, and what something else needs still loads", () => {
  assert.deepEqual(names(mixed({})).length, 4);

  const bare = mixed({ objects: false });
  assert.deepEqual(rowsOf(bare).map((row) => row.fields.name), ["Chest"], "the arena needs the chest, and nothing needs the lamp");
  assert.equal(bare.squares.size, 1);
  assert.ok(!bare.models.some(({ id }) => id === 1165010), "players would load a model nobody can see");
  assert.equal(rowsOf(mixed({ objects: false, arenas: false })).length, 0);

  const still = mixed({ animations: false });
  assert.equal(names(still).length, 3, "the wave is the only one nobody uses");
  assert.equal(names(mixed({ animations: false, items: false, graphics: false, objects: false })).length, 0);

  const none = mixed({ items: false });
  assert.equal(none.items.length, 0);
  assert.match(none.log, /turned off in the settings: items/);
  assert.equal(mixed({ arenas: false }).commands.den, undefined);
  assert.equal((mixed({ graphics: false }).moves?.spots ?? []).length, 0);
});

test("a world without items or creatures still stands, and without worlds nothing of it is there", () => {
  const poor = server((s) => { s.config = { items: false }; });
  assert.equal(poor.squares.size, 1);
  assert.deepEqual(poor.shops[0].given.find(Array.isArray).map(({ id }) => id), [995]);
  const empty = server((s) => { s.config = { creatures: false }; });
  assert.equal(empty.squares.size, 1);
  assert.equal(empty.spawns.length, 0);
  const none = server((s) => { s.packs = [WORLD(), THINGS()]; s.config = { worlds: false }; });
  assert.ok(!none.squares.has(LAID) || !none.commands.world);
  assert.match(none.log, /Things \(things\)/);
  assert.doesNotMatch(none.log, /Test \(test\)/);
});

test("a file can be left out by its name, and what is turned off gets its numbers back", () => {
  const got = server((s) => { s.packs = [WORLD(), THINGS()]; s.config = { leaveOut: "Things.zip, nothing" }; });
  assert.match(got.log, /Test \(test\)/);
  assert.doesNotMatch(got.log, /Things \(things\)/);
  assert.match(got.log, /there is no file "nothing" to leave out/);

  const file = "data/saves/studio-things-numbers.json";
  const was = { items: { 60000: 60007, 60001: 60000 } };
  const off = server((s) => { s.packs = [MIXED()]; s.config = { items: false }; fs.mkdirSync(path.join(s.root, "data/saves"), { recursive: true }); fs.writeFileSync(path.join(s.root, file), JSON.stringify(was)); });
  assert.deepEqual(saved(off, "things").items, was.items);
});

test("the glow of an item follows its model to another number", () => {
  const got = server((s) => {
    s.models = [{ id: 1200000, data: "AA==" }];
    const one = WORLD();
    one.lists.items[0].visuals = { version: 1, models: [{ modelId: 1200000, particles: [] }] };
    one.lists.models.push({ id: 1200000, data: "AQ==" });
    s.packs = [one];
  });
  const { visuals, objType } = got.items.at(-1);
  assert.notEqual(objType.model, 1200000);
  assert.equal(visuals.models[0].modelId, objType.model);
});

test("a zip loads as its folder does, also with a folder around it", () => {
  const plain = server((s) => { s.packs = [THINGS()]; });
  for (const around of ["", "things/"]) {
    const got = server((s) => { s.packs = []; s.files["things.zip"] = zip(Object.fromEntries(Object.entries(filesOf(THINGS())).map(([name, bytes]) => [around + name, bytes]))); });
    assert.deepEqual(rowsOf(got), rowsOf(plain));
    assert.deepEqual([...got.squares.keys()], [...plain.squares.keys()]);
  }
});

test("nothing of ours gets a high number, for the events of TSPS and Ghost Mounts come later and need those", () => {
  const high = () => {
    const all = WORLD(), to = { 60000: 64700, 60001: 64980, 51000: 64000, 65000: 65500 };
    all.lists = JSON.parse(JSON.stringify(all.lists).replace(/\b(60000|60001|51000|65000)\b/g, (id) => to[id]));
    all.squares = { [REGION]: pack(objects([[62000, 0, 0], [62001, 0, 72], [62002, 65, 1], [65500, 70, 40]])) };
    return all;
  };
  const check = (got) => {
    const [item, move, person] = [got.items.at(-1).id, got.moves.seqs.at(-1).id, got.spawns[0].id];
    assert.ok(item < 64700, `item ${item}`);
    assert.ok(move < 64980, `animation ${move}`);
    assert.ok(person < 63900, `creature ${person}`);
    assert.ok(rowsOf(got).some(({ fields }) => fields.name === "Chest") && rowsOf(got).every(({ id }) => id <= 65334), JSON.stringify(rowsOf(got).map(({ id }) => id)));
  };
  check(server((s) => { s.packs = [high()]; }));
  // One that was given such a number by a version before this moves too.
  const before = JSON.stringify({ items: { 64700: 64700 }, npcs: { 64000: 64400 }, seqs: { 64980: 64980 }, objects: { 65500: 65500 } });
  check(server((s) => { s.packs = [high()]; fs.mkdirSync(path.join(s.root, "data/saves"), { recursive: true }); fs.writeFileSync(path.join(s.root, "data/saves/studio-test-numbers.json"), before); }));
});

test("two packs with the same numbers both get their own", () => {
  const got = server((s) => { s.packs = [WORLD(), THINGS()]; });
  const chests = rowsOf(got).filter((row) => row.fields.name === "Chest");
  assert.equal(new Set(chests.map((row) => row.id)).size, 2);
  const seqs = got.moves.seqs.map((row) => row.id);
  assert.equal(new Set(seqs).size, 2);
  got.login.forEach((run) => run({ player: { getPacketSender: () => ({ sendContentData: (_, sets) => got.sent.push(...sets) }), getAttribute() {} } }));
  const rows = got.sent.flatMap((set) => set.rows);
  assert.ok(!rows.some((row) => row.kind === "reset"), "players would lose the cache editor's animations");
  const [one, other] = rows.filter((row) => row.kind === "seq");
  assert.notEqual(one.group, other.group);
  const [mine, theirs] = [one, other].map((row) => Object.keys(row.framemaps)[0]);
  assert.notEqual(mine, theirs, "two skeletons under one number");
  assert.equal(Buffer.from(other.frames[0], "base64").readUInt16BE(0), Number(theirs));
});

test("a world lies where clients draw it, and leaves the game's own squares alone", () => {
  const got = server();
  assert.deepEqual([...got.squares.keys()], [LAID]);
  assert.ok(LAID >> 8 < 100 && (LAID & 0xff) < 200, "no client draws a square there");
  // Who stands in it moves with it; who would stand on no land is left out.
  assert.deepEqual(got.spawns.map(({ x, y }) => [x, y]), [[76 * 64 + 5, 182 * 64 + 6]]);
  const full = server((s) => { s.squares = new Set([LAID]); });
  assert.equal(full.squares.size, 0);
  assert.match(full.log, /1 of its squares.*left to the game's own map/);
});

test("an arena takes a square that nothing is on, holds our objects, and stays there", () => {
  const got = server((s) => { s.packs = [THINGS()]; s.squares = new Set([REGION, REGION + 1]); });
  assert.deepEqual([...got.squares.keys()], [REGION + 2]);
  const chest = rowsOf(got)[0].id;
  assert.deepEqual(got.squares.get(REGION + 2).objects, [[chest, 70, 40]]);
  assert.equal(saved(got, "things").rooms.den, REGION + 2);
  // It opens: TSPS has read the square, though the game's own map has none there, and looks in that map again afterwards.
  assert.ok(got.read.get(REGION + 2));
  assert.equal(got.maps.getRegion(REGION + 2), null);
  // Saved in the map editor since: that is what is there.
  const edited = server((s) => { s.packs = [THINGS()]; s.squares = new Set([REGION, REGION + 1]); s.edited = new Set([REGION + 2]); fs.mkdirSync(path.join(s.root, "data/saves"), { recursive: true }); fs.writeFileSync(path.join(s.root, "data/saves/studio-things-numbers.json"), JSON.stringify(saved(got, "things"))); });
  assert.equal(edited.squares.size, 0);
});

test("a graphic is pointed at its model and animation here", () => {
  assert.deepEqual([...Buffer.from(Motion.spotOf({ rest: "BACAAA==" }, 1300000, 60002), "base64")], [3, 0, 19, 214, 32, 2, 234, 98, 4, 0, 128, 0]);
});

test("an animation too large for a packet goes in parts that hold all its frames", () => {
  const frames = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, "AAAA"]));
  const rows = Motion.parts((row) => Object.keys(row.frames).length <= 4, { kind: "seq", id: 1, name: "a", group: 9, data: "", frames });
  assert.deepEqual(rows.map((row) => row.kind), ["seq", "frames", "frames"]);
  assert.equal(rows[0].parts, 3);
  assert.deepEqual(Object.assign({}, ...rows.map((row) => row.frames)), frames);
});

test("scenery that is alike shares a number, one that can be clicked does not", () => {
  const units = share([loc(1, 0), loc(2, 18), loc(3, 0), loc(4, 12, { clipType: 1 }), loc(5, 13, { actions: ["Open"] })]);
  assert.deepEqual(units.map((unit) => unit.ids), [[1, 2], [3], [4], [5]]);
  assert.deepEqual(units[0].row.fields.types, [0, 18]);
});

test("a shut door and its open leaf stay next to each other", () => {
  const out = Numbers.allot([100, 7, 8], { first: 50, last: 60, taken: new Set([51]), runs: [[7, 8]] });
  assert.equal(out.get(8), out.get(7) + 1);
});

test("when numbers run out the last are left out of the square", () => {
  const map = Numbers.allot([5, 6], { first: 50, last: 50, taken: [] });
  assert.deepEqual([...map], [[5, 50]]);
  assert.deepEqual(placed(Numbers.renumber(objects([[5, 1, 0], [6, 2, 0], [40000, 3, 4]]), map, new Set([5, 6]))), [[50, 1, 0], [40000, 3, 4]]);
});

test("a square comes apart into its objects and its land", () => assert.deepEqual([...Pack.unpack(pack(Buffer.from([0]), Buffer.from([9, 8]))).terrain], [9, 8]));

test("a creature's mind picks its attacks, and special ones when it is time", () => {
  const { creatureOf } = require("../src/Creature");
  const got = {};
  const hit = { id: "hit", style: "melee", when: "usual", maxHit: 1, range: 1, speed: 4, anim: -1, cast: -1, shot: -1, impact: -1, lands: "aimed" };
  class CombatMethod {}
  const names = new Proxy({ CombatMethod, CombatType: { MELEE: "melee", RANGED: "ranged", MAGIC: "magic" }, CacheDefinitions: { registerCustomDefinitions() {} }, World: { getProcessCycle: () => 1 } }, { get: (all, key) => all[key] ?? class {} });
  const api = new Proxy({ core: names, registerNpcCombatMethodProvider: (ids, Method) => Object.assign(got, { ids, Method }) }, { get: (all, key) => all[key] ?? (() => {}) });
  creatureOf({ id: 51000, name: "Rat", source: "x", stats: { hitpoints: 5 }, attacks: [hit], fights: { temper: "back", sight: 4, mix: "any", misses: 3, shout: "", pray: "", hits: 0, respawn: 25 }, options: ["Attack"], talk: [], drops: [], spawns: [], shop: null, models: [], definition: {} }).register(api);
  const npc = { getHitpoints: () => 5, setHeadIcon() {} };
  assert.deepEqual(got.ids, [51000]);
  assert.equal(new got.Method(npc).choose(npc, null).id, "hit");
});

/** The same world with caves under it: a hall with a portal and seven rings, and a lair further down. */
const DEEP = (190 << 8) | 72;
const LAIR = (190 << 8) | 172;
const DUG = [(82 << 8) | 138, (82 << 8) | 152];
const CAVES = (edit = () => {}) => {
  const all = WORLD();
  const [x, y] = [190 * 64, 72 * 64];
  const down = 172 * 64;
  const names = ["deep-gate", "rift", "cold-rift", "way-stone", "lair-mouth", "way-up", "crack"];
  const locs = Object.fromEntries(names.map((name, i) => [name, 58000 + i]));
  all.lists.objects.push(...names.map((name, i) => loc(58000 + i, 10, { name, actions: ["Enter"] })));
  all.lists.models.push(...names.map((_, i) => ({ id: 1158000 + i, data: "AA==" })));
  all.lists.items.push({ id: 51392, baseItemId: 453, objType: { name: "Living ember" }, itemDef: {} }, { id: 51393, baseItemId: 453, objType: { name: "Emberstone" }, itemDef: {} });
  all.world.below = [DEEP, LAIR];
  all.world.zones = [{ minX: x, minY: y, maxX: x + 63, maxY: y + 63, z: 0, tags: ["pvp"] }];
  all.squares[DEEP] = pack(objects([[58000, 70, 40], [58002, 200, 40]]));
  all.squares[LAIR] = pack(objects([[58005, 70, 40]]));
  all.lists.below = {
    locs, squares: { x0: 190, y0: 72, x1: 190, y1: 72 }, middle: [x + 32, y + 32], reach: [32, 32], calm: 0.2, hold: { x: x + 32, y: y + 32, r: 4 }, halls: [["Hall", x + 5, y + 5]],
    lairs: [{ id: "den", name: "The Den", level: 30, box: [x, down, x + 63, down + 63], mouth: [x + 20, y + 20], before: [x + 21, y + 18], up: [x + 2, down + 2], inside: [x + 3, down + 3], crack: [x + 9, down + 9], out: [x + 40, y + 40], heart: [x + 30, down + 30, 9] }],
    gates: [{ id: "hall", town: "Town", hall: "Hall", above: [200 * 64 + 9, 50 * 64 + 9, 1, 2], below: [x + 8, y + 8] }], stones: [[x + 50, y + 50]],
    rifts: Array.from({ length: 7 }, (_, i) => ({ x: x + 4 + i * 8, y: y + 30, hall: `Hall ${i}`, level: i < 2 ? 40 : 5 })), spawns: [[51000, x + 12, y + 12], [70, x + 13, y + 13]], items: { ember: 51392, stone: 51393 },
  };
  all.lists.map = { name: "Test", squares: { x0: 200, y0: 50, x1: 200, y1: 50 }, background: 0, labels: [{ x: 200 * 64 + 30, y: 50 * 64 + 30, text: "Town", size: 1, color: 0xffffff, from: 0 }], icons: [], pictures: { page: 0, box: { x0: 200, y0: 50, x1: 200, y1: 50 }, per: 4, scale: 1, pictures: [[0, 0]] } };
  all.squares.map = Buffer.alloc(0);
  edit(all);
  return all;
};
const deep = (config = {}, edit, more = () => {}) => server((s) => { s.packs = [CAVES(edit)]; s.config = config; more(s); });

test("the caves lie where clients draw them, and everything in them moves along", () => {
  const got = deep();
  assert.deepEqual([...got.squares.keys()].sort((a, b) => a - b), [...DUG, LAID].sort((a, b) => a - b));
  assert.doesNotMatch(got.log, /stay shut|was not loaded/);
  const number = saved(got).objects;
  const portal = got.standing.find(({ id }) => id === number[58000]);
  assert.deepEqual([portal.at.x, portal.at.y], [76 * 64 + 9, 182 * 64 + 9], "the portal stands in its town");
  assert.deepEqual(got.zones.pvp.map((one) => one.given.slice(0, 4)), [[82 * 64, 82 * 64 + 63, 138 * 64, 138 * 64 + 63]]);
  assert.equal(got.level(82 * 64 + 32, 138 * 64 + 32), 50);
  assert.equal(got.level(82 * 64 + 1, 138 * 64 + 1), 1);
  assert.equal(got.level(82 * 64 + 5, 152 * 64 + 5), 30, "a lair has one level");
  assert.equal(got.level(3200, 3600), null, "the game's own Wilderness is not ours to say");
  assert.ok(got.spawns.some(({ id, x, y }) => id === 70 && x === 82 * 64 + 13 && y === 138 * 64 + 13));
});

test("three rifts are open, on numbers of this server, and one of them is well inside", () => {
  const got = deep();
  const { 58001: rift } = saved(got).objects;
  const open = got.standing.filter(({ id }) => id === rift);
  assert.equal(open.length, 3);
  assert.ok(open.some(({ at }) => (at.x - 82 * 64 - 3) / 8 < 2), "no way out from the middle");
});

test("caves that are turned off or not whole stay shut, and nobody is left in them", () => {
  for (const got of [deep({ below: false }), deep({}, undefined, (s) => { s.squares = new Set([DUG[1]]); }), deep({}, (all) => { delete all.lists.below; })]) {
    assert.ok(got.squares.has(LAID));
    assert.equal(got.standing.length, 0);
    assert.equal(got.zones.pvp.length, 0, "players could be attacked on the way");
    const moves = [];
    const at = { getX: () => 82 * 64 + 5, getY: () => 138 * 64 + 5 };
    for (const login of got.login) login({ player: { getPacketSender: () => new Proxy({}, { get: () => () => {} }), getLocation: () => at, moveTo: (to) => moves.push([to.x, to.y]) } });
    assert.deepEqual(moves, [[76 * 64 + 1, 182 * 64 + 1]]);
  }
});

test("each harbour has a shipwright of its own, and without Sailing nobody sells boats", () => {
  const Ports = require("../src/Ports");
  const port = (id, x) => ({ as: "port_sarim", id, name: id, gangplank: { x, y: 50, z: 0 } });
  const life = { ports: [port("east", 100), port("west", 10)], copies: [], spawns: [[15363, 12, 50, 0, 0, 0, 3, -1], [15364, 101, 50, 0, 0, 0, 3, -1], [70, 5, 5, 0, 0, 0, -1, -1]] };
  const on = Ports.people(life, true);
  assert.deepEqual(on.ports.map(({ shipwright }) => shipwright), ["Shipwright of east", "Shipwright of west"]);
  assert.ok(on.copies.every(({ id }) => id >= Numbers.FIRST && id < Numbers.FIRST + 100), "a high number leaves no room for what is added later");
  assert.deepEqual(on.copies.map(({ baseId, fields }) => [baseId, fields.name]), [[15363, "Shipwright of west"], [15364, "Shipwright of east"]]);
  assert.ok(on.spawns.every(([id]) => !Ports.isWright(id)), "the game's own shipwright would sell a boat to the game's own port");
  const off = Ports.people(life, false);
  assert.deepEqual([off.ports.length, off.spawns.length], [0, 1]);
  assert.equal(life.ports[0].shipwright, undefined);
});

test("a fight takes nobody out of where no teleport leads out of, neither when it begins nor when it brings them back", () => {
  // Its rules are TypeScript that Node alone does not take, so it is built as the plugin is.
  const built = { exports: {} }, { buildSync } = require("esbuild");
  new Function("module", "exports", "require", buildSync({ entryPoints: [path.join(__dirname, "../src/Fight.js")], bundle: true, write: false, platform: "node", format: "cjs" }).outputFiles[0].text)(built, built.exports, require);
  const { fightsOf } = built.exports;
  const refused = new Set(), brought = [], later = [], steps = [];
  class Place { constructor() { this.kept = false; } lay() {} open(at) { return at; } bring(player) { brought.push(player.name); } isDestroyed() { return false; } destroy() {} }
  const core = new Proxy({ CombatType: {}, Skill: {}, HitMask: {}, TeleportHandler: { checkReqs: (player) => !refused.has(player.name) } }, { get: (all, key) => all[key] ?? class {} });
  const api = new Proxy({ core }, { get: (all, key) => all[key] ?? (() => {}) });
  const screen = new Proxy({ later: (_, run) => later.push(run), every: (run) => steps.push(run) }, { get: (all, key) => all[key] ?? (() => {}) });
  const person = (name) => ({ name, getUsername: () => name, isRegistered: () => true, getHitpoints: () => 10, getPrivateArea: () => null, sendMessage() {}, setWalkOnly() {}, getCombat: () => ({ getTarget: () => null }) });
  let word; const room = { stage: 0, enter: [1, 1] }, def = { name: "Trial", command: "trial", party: 3, death: "waits", harder: 0, exit: { x: 1, y: 1, plane: 0 }, rooms: [room, room], stages: () => [], rewards: [] };
  const fights = fightsOf(api, { Place }, screen, { busy: () => false }, {}, (_, __, run) => { word = run; });
  fights.register(def);
  const [ann, bob, cas] = ["ann", "bob", "cas"].map(person), tick = (n) => { for (let i = 0; i < n; i++) for (const step of steps) step(); };
  word({ player: ann, parts: ["trial"] }); for (const player of [bob, cas]) word({ player, parts: ["trial", "ann"] });
  // Cas goes into the caves while the others wait.
  refused.add("cas"); later.shift()();
  const run = fights.inside.get(ann); run.boss_ = () => {}; tick(3);
  assert.deepEqual(brought, ["ann", "bob"]); assert.equal(fights.inside.has(cas), false);
  // Bob dies in the first room, and is in the caves when the next one opens.
  const next = (gone) => { run.drop(bob); run.fallen.add(bob); run.number = 0; run.npc = { isRegistered: () => false }; brought.length = 0; refused.clear(); if (gone) refused.add("bob"); run.won(); tick(9); return [...brought]; };
  assert.deepEqual(next(true), ["ann"]); assert.equal(fights.inside.has(bob), false);
  assert.deepEqual(next(false), ["ann", "bob"]);
  // With nobody left who may go, there is no fight.
  const dan = person("dan"); word({ player: dan, parts: ["trial"] }); refused.add("dan"); later.shift()(); assert.equal(fights.inside.has(dan), false);
});

test("the map keeps what is looked at in the middle, and never shows what is past its edge", () => {
  const { windowOf, place, VIEW } = require("../src/Map");
  const page = { name: "Test", labels: [{ x: 64 * 52 + 30, y: 64 * 166 + 30, text: "Town", size: 1, color: 1, from: 3 }], pictures: { page: 0, box: { x0: 52, y0: 166, x1: 99, y1: 199 }, per: 4, scale: 8, pictures: [[0, 0], [11, 8]] } };
  const { sheets: [one], list, pictures } = windowOf([page], "Test");
  assert.equal(new Set(list.map(({ uid }) => uid)).size, list.length);
  assert.deepEqual([...pictures.values()], ["0-0-0", "0-11-8", "0"]);
  const [whole, near, close] = one.sheets;
  assert.deepEqual([whole.w, whole.h], [384, 272]);
  const [x, y] = place(near, one, 52 * 64 + 1000, 166 * 64 + 1000);
  assert.deepEqual([x + 1000, y + near.h - 1000], [VIEW.w / 2, VIEW.h / 2]);
  assert.deepEqual(place(near, one, 52 * 64, 166 * 64), [0, VIEW.h - near.h], "south-west");
  assert.deepEqual(place(near, one, 100 * 64, 200 * 64), [VIEW.w - near.w, 0], "north-east");
  // North is up: the first row of squares lies at the bottom.
  assert.equal(list.find((part) => part.parentUid === near.layer && part.spriteId === 900000).y, near.h - 256);
  assert.equal(list.filter(({ text }) => text === "Town").length, 1, "a name meant for closer is on the closest sheet");
  assert.equal(list.find(({ text }) => text === "Town").parentUid, close.layer);
});

test("names on the map never lie over each other, and the large ones stay", () => {
  const { windowOf } = require("../src/Map");
  const spot = { x: 64 * 60, y: 64 * 170, color: 1, from: 0 };
  const page = { name: "Test", labels: [{ ...spot, text: "Village", size: 0 }, { ...spot, x: spot.x + 60, text: "Kingdom", size: 2 }], pictures: { page: 0, box: { x0: 52, y0: 166, x1: 99, y1: 199 }, per: 4, scale: 8, pictures: [[0, 0]] } };
  const { sheets: [{ sheets: [whole, , close] }], list } = windowOf([page], "Test");
  const on = (sheet) => list.filter((part) => part.parentUid === sheet.layer && part.type === 4).map((part) => part.text);
  assert.deepEqual(on(whole), ["Kingdom"]);
  assert.deepEqual(on(close), ["Kingdom", "Village"], "there is room for both close by");
});

test("only a picture goes out as a picture of the map", () => {
  const { picture } = require("../src/Map");
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from("rest")]);
  assert.equal(picture({ picture: () => png }, "0-0-0"), png.toString("base64"));
  assert.throws(() => picture({ picture: () => Buffer.from("<script>") }, "0-0-0"), /is no picture/);
});
