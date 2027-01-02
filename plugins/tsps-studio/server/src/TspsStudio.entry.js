"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const Pack = require("./Pack");
const Choose = require("./Choose");
const { commandsOf } = require("./Commands");
const Numbers = require("./Numbers");
const Motion = require("./Motion");
const { share } = require("./Share");
const { creatureOf } = require("./Creature");
const { roomOf } = require("./Room");
const { changeOf } = require("./Change");
const Life = require("./Life");
const Travel = require("./Travel");
const Place = require("./Place");
const { playsOf } = require("./Plays");
const Below = require("./Below");
const Ports = require("./Ports");
const WorldMap = require("./Map");

/**
 * Loads what was made in TSPS Studio: gear, items, creatures, objects, animations, graphics, arenas, boss fights, cutscenes, spells and whole worlds.
 * It all goes beside what the server has. Whatever number something else has already, ours moves away from, and what a
 * thing was once given here it keeps, because players' items and squares saved in the map editor hold those numbers.
 */
const NAME = "TspsStudio";
const SOURCE = "tsps-studio";
const MODELS = 1000000;
/** Animations and graphics: far above the game's own. */
const MOVES = 50000;
/** Body kits travel to clients in numbers below 2048. */
const KITS = [1000, 1791];
const ITEM_MODELS = /^(model|(?:male|female)(?:Head)?Model[12]?)$/;
const KEPT = ["items", "npcs", "objects", "seqs", "spots", "rooms"];

/** Written out in full, because the plugin hub reads them without running the plugin. */
const config = {
  "TspsStudio:items": { type: "boolean", label: "Items", help: "Weapons, armour and other items. Off: none are loaded, and nothing drops or sells them. Best while no player owns any.", default: true },
  "TspsStudio:creatures": { type: "boolean", label: "Creatures", help: "Creatures, bosses and people. Off: none are loaded, and nobody stands in a world.", default: true },
  "TspsStudio:objects": { type: "boolean", label: "Objects", help: "Off: only the objects that a world or an arena needs are loaded.", default: true },
  "TspsStudio:animations": { type: "boolean", label: "Animations", help: "Off: only the animations that something else needs are loaded.", default: true },
  "TspsStudio:graphics": { type: "boolean", label: "Graphics", help: "Off: only the graphics that a creature's attacks need are loaded.", default: true },
  "TspsStudio:arenas": { type: "boolean", label: "Arenas", help: "Off: only the arenas that a boss fight or a cutscene needs are loaded.", default: true },
  "TspsStudio:fights": { type: "boolean", label: "Boss fights", help: "Off: no boss fights and no commands or doors into them. The bosses themselves are creatures.", default: true },
  "TspsStudio:scenes": { type: "boolean", label: "Cutscenes", help: "Off: only the cutscenes in a boss fight play.", default: true },
  "TspsStudio:spells": { type: "boolean", label: "Spells", help: "Off: only the spells that a boss fight casts are loaded.", default: true },
  "TspsStudio:worlds": { type: "boolean", label: "Worlds", help: "Off: no world is loaded. To let players leave first, turn off World open to players instead.", default: true },
  "TspsStudio:changes": { type: "boolean", label: "Changes to the game's own things", help: "Off: what the Studio changed about the game's own creatures, objects and items is as it was.", default: true },
  "TspsStudio:clothes": { type: "boolean", label: "Hair and clothes", help: "Off: no new hair or clothes. They need a TSPS that takes them.", default: true },
  "TspsStudio:leaveOut": { type: "string", label: "Files to leave out", help: "Names of files in server/data/studio that are not loaded, with commas between them. For example: ember-blade, cinder-king.", defaultText: "None" },
  "TspsStudio:world": { type: "string", label: "World", help: "Which world to load, by its id, when server/data/studio has more than one.", defaultText: "The only one there is" },
  "TspsStudio:below": { type: "boolean", label: "The caves under a world", help: "The Emberdeep: caves where players can attack each other. Off: there is no way in, and whoever is still there is taken up at login.", default: true },
  "TspsStudio:ships": { type: "boolean", label: "Ships", help: "Off: the harbours of a world are not on Sailing's list, and nobody sells boats there. Boats left there stay with their owners.", default: true },
  "TspsStudio:map": { type: "boolean", label: "World map", help: "Off: the map shows the game's own world, also to players in yours.", default: true },
  "TspsStudio:open": { type: "boolean", label: "World open to players", help: "Off: ::world is closed, and whoever is still there is taken home at login.", default: true },
};

/** What the owner made in the cache editor. Its models are only registered when the server has started, so they are read from its file. */
function editorsOwn(root) {
  const file = path.join(root, "data/definitions/custom-definitions.json");
  if (!fs.existsSync(file)) return { rows: [], assets: [] };
  const { rows = [], assets = [] } = JSON.parse(fs.readFileSync(file, "utf8"));
  return { rows, assets };
}

/** One packet holds so much; what does not fit goes in two, each under a source of its own. */
function registerRows(cache, rows, source) {
  if (!rows.length) return;
  try {
    cache.registerCustomDefinitions(rows, source);
  } catch (error) {
    if (rows.length < 2 || !/^Cannot encode/.test(error.message)) throw error;
    const half = rows.length >> 1;
    registerRows(cache, rows.slice(0, half), `${source}a`);
    registerRows(cache, rows.slice(half), `${source}b`);
  }
}

/** Which numbers a pack's things had here before. */
function remembered(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw new Error(`${file} cannot be read (${error.message}). It says which numbers players' items and saved squares hold, so nothing of it is loaded: restore the file, or delete it if nobody owns anything of this pack`);
  }
}
function remember(file, was, now) {
  const all = Object.fromEntries(KEPT.map((kind) => [kind, { ...was[kind], ...now[kind] }]).filter(([, list]) => Object.keys(list).length));
  if (!Object.keys(all).length || JSON.stringify(all) === JSON.stringify(was)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(all));
  fs.renameSync(`${file}.tmp`, file);
}

/**
 * The numbers that other packs were given here before, so that one that comes later does not take them. Of a pack that is
 * gone only its items and squares count: players may still own those things, and the pack may come back.
 */
function heldBy(saves, id, here) {
  const held = Object.fromEntries(KEPT.map((kind) => [kind, new Set()]));
  if (!fs.existsSync(saves)) return held;
  for (const name of fs.readdirSync(saves)) {
    const other = /^studio-(.+)-numbers\.json$/.exec(name)?.[1];
    if (!other || other === id) continue;
    let list;
    // Its own pack says that it cannot be read.
    try { list = remembered(path.join(saves, name)); } catch { continue; }
    for (const kind of here.has(other) ? KEPT : ["items", "rooms"]) for (const n of Object.values(list[kind] ?? {})) held[kind].add(n);
  }
  return held;
}

/** What is taken on this server, by the owner, by other plugins, and by the packs before. */
function census(cache, root) {
  const editor = editorsOwn(root);
  const others = [...cache.getCustomDefinitions(), ...editor.rows];
  const of = (kind) => others.filter((row) => row.kind === kind).map((row) => row.id);
  const assets = (kind) => editor.assets.filter((asset) => asset.kind === kind);
  const moves = (kind, asset) => {
    const out = new Set(assets(asset).map(({ id }) => id));
    for (let id = MOVES; id <= Numbers.LAST; id++) if (cache.hasDefinition(kind, id)) out.add(id);
    return out;
  };
  return {
    counts: cache.getBaseCounts?.() ?? { objects: 0, npcs: 0, items: 0 },
    models: new Set([...cache.getCustomModels(), ...assets("model")].map((model) => model.id)),
    items: new Set([...of("item"), ...cache.getCustomItems().map((item) => item.id)]),
    npcs: new Set(of("npc")), objects: new Set(of("loc")), kits: new Set(of("idk")),
    seqs: moves("seq", "animation"), spots: moves("spotanim", "graphic"),
    skeletons: assets("animation").flatMap((asset) => asset.framemaps ?? []),
  };
}

/**
 * The pack without the items whose number here belongs to something else now. Players' own items hold that number, so
 * another one would turn them into the other thing. The number stays in the file, and the item comes back when it is free.
 */
function withItsItems(pack, taken, was, notes) {
  const gone = new Set();
  for (const { id, objType } of pack.items) {
    const before = was.items?.[id];
    if (!Number.isInteger(before) || (!taken.items.has(before) && before >= taken.counts.items)) continue;
    gone.add(id);
    notes.push(`${objType?.name ?? `item ${id}`} is left out: players hold it as item ${before}, and something else on this server has that number now. Give the other thing another number, and it comes back`);
  }
  return gone.size ? Choose.withoutItems(pack, gone) : pack;
}

/** Gives everything in a pack its number here, and says it all again in those numbers. Nothing on the server changes yet. */
function number(pack, taken, was, held, notes) {
  const give = (kind, ids, first, last, more = {}) => {
    const before = was[kind] ?? {};
    const mine = new Set(Object.values(before));
    const theirs = [...(held[kind] ?? [])].filter((id) => !mine.has(id));
    // Nor does a new thing get the number of one that is turned off or was taken out.
    const now = new Set(ids);
    if (!pack.world || kind !== "objects") for (const [id, to] of Object.entries(before)) if (!now.has(Number(id))) theirs.push(to);
    const out = Numbers.allot(ids, { first, last, taken: new Set([...taken[kind], ...theirs]), before, ...more });
    for (const id of out.values()) taken[kind].add(id);
    return out;
  };
  const same = (map) => (n) => map.get(n) ?? n;
  const { counts } = taken;
  const from = (count) => Math.max(Numbers.FIRST, count);

  const models = new Map();
  for (const model of [...pack.models, ...[...pack.creatures, ...pack.changes].flatMap((owner) => owner.models ?? [])]) models.set(model.id, model.data);
  const to = {
    models: give("models", [...models.keys()], MODELS, 0x7ffffffe),
    seqs: give("seqs", pack.animations.map(({ id }) => id), MOVES, Numbers.LAST_OF.seqs),
    spots: give("spots", pack.graphics.map(({ id }) => id), MOVES, Numbers.LAST_OF.spots),
    items: give("items", pack.items.map(({ id }) => id), from(counts.items), Numbers.LAST_OF.items),
    npcs: give("npcs", [...pack.creatures, ...(pack.life?.copies ?? [])].map(({ id }) => id), from(counts.npcs), Numbers.LAST_OF.npcs),
    kits: give("kits", pack.kits.map(({ id }) => id), KITS[0], KITS[1]),
  };
  const [modelOf, seqOf, spotOf, itemOf, npcOf, kitOf] = [to.models, to.seqs, to.spots, to.items, to.npcs, to.kits].map(same);
  const listed = (value) => (Array.isArray(value) ? value.map(listed) : modelOf(value));
  /** The fields of a definition: those that name models and animations. */
  const fieldsOf = (fields) => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key,
    value === null ? value : /(models|modelIds)$/i.test(key) ? listed(value) : /seqId$/i.test(key) ? seqOf(value) : value]));
  const goods = (list) => list.map((entry) => ({ ...entry, id: itemOf(entry.id) }));

  const items = pack.items.filter(({ id }) => to.items.has(id)).map(({ models: _, ...item }) => ({
    ...item, id: itemOf(item.id),
    objType: Object.fromEntries(Object.entries(item.objType).map(([key, value]) => [key, ITEM_MODELS.test(key) ? modelOf(value) : value])),
    itemDef: Object.fromEntries(Object.entries(item.itemDef ?? {}).map(([key, value]) => [key, /Anim$/.test(key) ? seqOf(value) : value])),
    // Glows and particles: they name the model they are on.
    ...(item.visuals ? { visuals: { ...item.visuals, models: item.visuals.models.map((model) => ({ ...model, modelId: modelOf(model.modelId) })) } } : {}),
  }));
  const creatures = pack.creatures.filter(({ id }) => to.npcs.has(id)).map((creature) => ({
    ...creature, id: npcOf(creature.id), models: [], drops: goods(creature.drops), source: `${SOURCE}-${pack.id}-${creature.id}`,
    anims: Object.fromEntries(Object.entries(creature.anims).map(([key, value]) => [key, seqOf(value)])),
    attacks: creature.attacks.map((attack) => ({ ...attack, anim: seqOf(attack.anim), cast: spotOf(attack.cast), shot: spotOf(attack.shot), impact: spotOf(attack.impact) })),
    shop: creature.shop && { ...creature.shop, stock: goods(creature.shop.stock) },
    definition: { ...creature.definition, id: npcOf(creature.definition.id), fields: fieldsOf(creature.definition.fields) },
  }));

  // Objects: what is seen most gets a number first, should there be too few. Only a world has so many that they share.
  const squares = new Map([...(pack.world?.squares ?? []), ...(pack.world?.below ?? [])].map((region) => [region, pack.square(region)]));
  const known = new Set(pack.objects.map((row) => row.id));
  const seen = new Map();
  for (const { objects } of squares.values()) Numbers.count(objects, known, seen);
  // What the caves are left and entered by comes first: some of it only stands there while it is open.
  for (const id of Object.values(pack.below?.locs ?? {})) seen.set(id, 1e9);
  const rows = pack.objects.filter((row) => !pack.world || seen.has(row.id)).map((row) => ({ ...row, fields: fieldsOf(row.fields) }));
  const often = (unit) => unit.ids.reduce((sum, n) => sum + (seen.get(n) ?? 0), 0);
  const useful = (unit) => ((unit.row.fields.actions ?? []).some(Boolean) ? 1 : 0);
  const units = pack.world ? share(rows).sort((a, b) => useful(b) - useful(a) || often(b) - often(a)) : rows.map((row) => ({ row, ids: [row.id] }));
  const unitTo = give("objects", units.map((unit) => unit.row.id), from(counts.objects), Numbers.LAST_OF.objects, { runs: Numbers.doorPairs(rows) });
  to.objects = new Map();
  const objects = [];
  let missing = 0;
  for (const { row, ids } of units) {
    const id = unitTo.get(row.id);
    if (id === undefined) { missing += ids.length; continue; }
    objects.push({ ...row, id });
    for (const n of ids) to.objects.set(n, id);
  }
  if (missing) notes.push(`${missing} of its ${rows.length} objects${pack.world ? ", those seen least," : ""} are left out: this server has no numbers left for them`);
  const moved = Object.entries(was.objects ?? {}).filter(([n, id]) => to.objects.has(Number(n)) && to.objects.get(Number(n)) !== id).length;
  if (moved) notes.push(`${moved} of its objects have another number than before. Squares you saved in the map editor may show the wrong ones: save those again`);

  return {
    to, models: [...models].map(([id, data]) => ({ id: modelOf(id), data })), items, creatures, objects, squares, known,
    kits: pack.kits.filter(({ id }) => to.kits.has(id)).map((row) => ({ ...row, id: kitOf(row.id), fields: fieldsOf(row.fields) })),
    changes: pack.changes.map((change) => ({
      ...change, models: [], source: `${SOURCE}-${pack.id}-${change.project}`,
      definitions: change.definitions.map((row) => ({ ...row, fields: fieldsOf(row.fields) })),
      server: Object.fromEntries(Object.entries(change.server).map(([key, value]) => [key, /Anim$/.test(key) ? seqOf(value) : value])),
    })),
    numbers: { modelOf, seqOf, spotOf, itemOf, npcOf },
  };
}

/** Rooms are private copies of a map square that nobody walks on. Each keeps the square it was given here once, with what the owner made of it in the map editor. */
function openRooms(api, pack, made, was, held, save, command) {
  const { core } = api;
  const rooms = pack.rooms.map((room) => ({
    ...room, objects: zlib.deflateSync(Numbers.renumber(zlib.inflateSync(Buffer.from(room.objects, "base64")), made.to.objects, made.known)).toString("base64"),
  }));
  if (!rooms.length) return rooms;
  // Asked without getTemplateRegion, which remembers that a square was empty (Room.js).
  const taken = (region) => !!core.readTemplateRegion(region) || !!core.MapRegionReplacementManager.getReplacementMapData(region);
  api.onServerStartup(() => {
    const mine = {};
    for (const room of rooms) {
      const before = was.rooms?.[room.id];
      if (before !== undefined) room.square = before;
      // In the order of the map from where it was made, past every square that something is on.
      else for (let left = 65536; left && (held.has(room.square) || taken(room.square)); left--) room.square = (room.square + 1) & 0xffff;
      mine[room.id] = room.square;
      if (!taken(room.square)) api.replaceMapRegionData(room.square, new Uint8Array(zlib.inflateSync(Buffer.from(room.terrain, "base64"))), new Uint8Array(zlib.inflateSync(Buffer.from(room.objects, "base64"))));
    }
    save(mine);
  });
  rooms.forEach((room, i) => roomOf(room).register(Object.create(api, { registerCommand: { value: (_, ...given) => command([room, pack.rooms[i]], "word", ...given) } })));
  return rooms;
}

function registerItems(core, items) {
  const cache = core.CacheDefinitions;
  const models = cache.getCustomModels();
  cache.registerCustomItems([...cache.getCustomItems(), ...items]);
  cache.setCustomModels(models);
  const kinds = core.ItemDefinition.forId(1277)?.equipmentType?.constructor;
  for (const { id, baseItemId = -1, itemDef } of items) {
    const props = { ...itemDef };
    if (typeof props.equipmentType === "string") props.equipmentType = kinds?.[props.equipmentType];
    if (typeof props.weaponInterface === "string") props.weaponInterface = core.WeaponInterfaces[props.weaponInterface];
    core.ItemDefinition.registerCustom(id, baseItemId, props);
  }
}

/** The rules of the caves in the numbers and with the squares of this server, or null when something they cannot do without is missing. */
function cavesOf(pack, made, lying) {
  const { below, world } = pack;
  if (!below) return null;
  const { itemOf, npcOf } = made.numbers;
  const locs = Object.fromEntries(Object.entries(below.locs).map(([what, id]) => [what, made.known.has(id) ? made.to.objects.get(id) : id]));
  if (Object.values(locs).some((id) => !Number.isInteger(id)) || !world.below.every((region) => lying.has(region))) return null;
  const ours = new Set(pack.creatures.map(({ id }) => id));
  const items = below.items && made.to.items.has(below.items.ember) && made.to.items.has(below.items.stone) ? { ember: itemOf(below.items.ember), stone: itemOf(below.items.stone) } : null;
  return { ...below, locs, items, spawns: below.spawns.filter(([id]) => id < Numbers.FIRST || !ours.size || made.to.npcs.has(id)).map(([id, ...rest]) => [npcOf(id), ...rest]) };
}

/**
 * Tells the server that these squares are there. It draws up its list from the game's own map, and on a square that is
 * not on it no wall stops anyone and no object can be used, though clients draw both. Twice: the list is made anew while
 * the server starts.
 */
function walkOn(api, squares) {
  const { RegionManager } = api.core;
  const add = () => { for (const region of squares) RegionManager.registerReplacementRegion(region); };
  add();
  api.onServerStartup(add);
}

function layWorld(api, pack, made, notes, on) {
  const { world, life } = pack;
  const { itemOf, npcOf } = made.numbers;
  const lying = new Set();
  let refused = 0;
  for (const [region, { terrain, objects }] of made.squares) {
    if (api.replaceMapRegionData(region, terrain, Numbers.renumber(objects, made.to.objects, made.known))) lying.add(region);
    else refused++;
  }
  walkOn(api, lying);
  if (refused) notes.push(`${refused} of its ${made.squares.size} squares could not be laid; the lines above say why`);
  const caves = cavesOf(pack, made, lying);
  if (pack.below && !caves) notes.push("the caves under it stay shut: some of their squares or objects are missing here");
  // Nobody is put on land that is not there.
  const ours = new Set([...pack.creatures, ...life.copies].map(({ id }) => id));
  Life.attach(api, {
    ...life,
    copies: life.copies.filter(({ id }) => made.to.npcs.has(id)).map((copy) => ({ ...copy, id: npcOf(copy.id) })),
    spawns: life.spawns.filter(([n, x, y]) => lying.has(((x >> 6) << 8) | (y >> 6)) && (!ours.has(n) || made.to.npcs.has(n))).map(([n, ...rest]) => [npcOf(n), ...rest])
      .concat((on.creatures ? caves?.spawns ?? [] : []).map(([n, x, y]) => [n, x, y, 0, 6, -1, -1, -1])),
    shops: life.shops.map((shop) => ({ ...shop, stock: shop.stock.map(([n, ...rest]) => [itemOf(n), ...rest]) })),
  }, SOURCE);
  Travel.attach(api, { ...world, name: pack.name, squares: [...lying].filter((region) => !world.below.includes(region)), below: caves ? world.below : [], buried: caves ? [] : world.buried }, api.getPluginConfig("open", true) !== false);
  if (caves) Below.attach(api, caves, world.zones);
  if (life.ports.length) Ports.attach(api, life.ports, world.squares, on.sailing);
  if (on.map && pack.map?.length) WorldMap.attach(api, pack);
  return { squares: lying.size, ports: life.ports.length };
}

/** Worlds lie on the same squares, so there is never more than one. */
function oneWorld(packs, wanted, say) {
  const worlds = packs.filter((pack) => pack.world);
  const chosen = wanted ? worlds.find((pack) => pack.id === wanted) : worlds.length === 1 ? worlds[0] : null;
  if (wanted && !chosen) say(`there is no world "${wanted}"${worlds.length ? `; there is ${worlds.map((pack) => pack.id).join(", ")}` : ""}, so none is loaded`);
  else if (!chosen && worlds.length) say(`there are ${worlds.length} worlds (${worlds.map((pack) => pack.id).join(", ")}) and none is loaded: say which one in the "World" setting`);
  return packs.filter((pack) => !pack.world || pack === chosen);
}

function load(api, root) {
  const { core } = api;
  const cache = core.CacheDefinitions;
  const folder = path.join(root, "data/studio");
  const say = (text) => console.log(`[${SOURCE}] ${text}.`);
  const fail = (name, error) => console.error(`[${SOURCE}] ${name} was not loaded: ${error.message}.`);
  const every = Pack.all(folder, fail);
  const off = new Set(Choose.KINDS.filter((kind) => api.getPluginConfig(kind, true) === false));
  const wanted = Choose.files(every, api.getPluginConfig("leaveOut", ""), say).filter((pack) => !pack.world || !off.has("worlds"));
  const packs = oneWorld(wanted, String(api.getPluginConfig("world", "") ?? "").trim(), say).map((pack) => Choose.kinds(pack, off));
  if (off.size) say(`turned off in the settings: ${[...off].join(", ")}`);
  if (every.length && !packs.length) return;
  if (!packs.length) {
    say(`nothing to load yet: export something from TSPS Studio and put the file in ${folder}`);
    return;
  }

  const taken = census(cache, root);
  const motion = Motion.create(api, taken.skeletons);
  const ready = [];
  const saves = path.join(root, "data/saves");
  // A file that is left out for now keeps all its numbers. A world does not: it has too many.
  const here = new Set([...packs, ...every.filter((pack) => !pack.world)].map(({ id }) => id));
  const wants = (key) => api.getPluginConfig(key, true) !== false;
  const sailing = packs.some((pack) => pack.life?.ports?.length) && wants("ships") ? Ports.sailing() : null;
  for (const each of packs) {
    let pack = each.below && !wants("below") ? { ...each, below: null } : each;
    try {
      const file = path.join(saves, `studio-${pack.id}-numbers.json`);
      const was = remembered(file);
      const held = heldBy(saves, pack.id, here);
      const notes = [];
      const settled = Place.settle(pack, (region) => !!core.readTemplateRegion(region));
      pack = settled.pack;
      if (pack.life) {
        if (pack.life.ports.length && !sailing && wants("ships")) notes.push("its harbours have no ships: this TSPS has no Sailing that they fit");
        pack = { ...pack, life: Ports.people(pack.life, sailing !== null) };
      }
      if (settled.lost) notes.push(`${settled.lost} of its squares, at the edge of the sea, are left to the game's own map`);
      pack = withItsItems(pack, taken, was, notes);
      ready.push({ pack, file, was, held, notes, made: number(pack, taken, was, held, notes) });
    } catch (error) {
      fail(pack.file, error);
    }
  }

  // ---- From here on the server is changed. Definitions first: squares and spawns speak of them.
  const steps = (entry, run) => { try { run(); } catch (error) { fail(entry.pack.file, error); } };
  // One whose animations cannot be read is left out before anything of it is there.
  const whole = ready.filter((entry) => {
    const { pack, made } = entry;
    try {
      motion.add(pack.id, pack.animations.filter(({ id }) => made.to.seqs.has(id)), pack.graphics.filter(({ id }) => made.to.spots.has(id)), made.numbers);
      return true;
    } catch (error) {
      fail(pack.file, error);
      return false;
    }
  });
  motion.send();
  cache.setCustomModels([...cache.getCustomModels(), ...whole.flatMap(({ made }) => made.models)]);
  const loaded = [];
  const on = { spells: !off.has("spells"), scenes: !off.has("scenes"), fights: !off.has("fights"), creatures: !off.has("creatures"), map: wants("map"), sailing };
  const command = commandsOf(api, say);
  let plays = null;
  for (const entry of whole) {
    const { pack, made, was, held, file, notes } = entry;
    steps(entry, () => {
      const now = { items: made.to.items, npcs: made.to.npcs, objects: made.to.objects, seqs: made.to.seqs, spots: made.to.spots };
      const kept = Object.fromEntries(Object.entries(now).map(([kind, map]) => [kind, Object.fromEntries(map)]));
      remember(file, was, kept);
      if (made.items.length) registerItems(core, made.items);
      registerRows(cache, made.objects, `${SOURCE}-${pack.id}-objects`);
      if (made.kits.length) {
        try { cache.registerCustomDefinitions(made.kits, `${SOURCE}-${pack.id}-kits`); } catch { notes.push("its hair and clothes are left out: this TSPS cannot take new ones yet"); }
      }
      for (const creature of made.creatures) creatureOf(creature).register(api);
      for (const change of made.changes) changeOf(change).register(api);
      const rooms = openRooms(api, pack, made, was, held.rooms, (rooms) => remember(file, remembered(file), { rooms }), command);
      const playing = pack.fights.length + pack.scenes.length + pack.spells.length ? (plays ??= playsOf(api, command)).load(pack, made.to, rooms, on) : { notes: [], fights: 0, scenes: 0, spells: 0 };
      notes.push(...playing.notes);
      const { squares, ports } = pack.world ? layWorld(api, pack, made, notes, on) : { squares: 0, ports: 0 };
      const parts = [["squares", squares], ["ports", ports], ["objects", made.to.objects.size], ["creatures", made.creatures.length], ["items", made.items.length], ["animations", pack.animations.length], ["graphics", pack.graphics.length], ["arenas", pack.rooms.length], ["boss fights", playing.fights], ["cutscenes", playing.scenes], ["spells", playing.spells], ["changes", made.changes.length]];
      say(`${pack.name} (${pack.file}): ${parts.filter(([, n]) => n).map(([what, n]) => `${n} ${n === 1 ? what.slice(0, -1) : what}`).join(", ") || "nothing"}${pack.world ? ". Go there with ::world" : ""}`);
      for (const note of notes) say(note);
      loaded.push(entry);
    });
  }
  listCommand(api, loaded);
}

/** `::studio`: what there is and by which number, for the owner to spawn or place. */
function listCommand(api, loaded) {
  const { core } = api;
  const numberOf = { item: "items", creature: "npcs", object: "objects", animation: "seqs", effect: "spots" };
  const lines = () => loaded.flatMap(({ pack, made }) => [`${pack.name}:`, ...pack.things.flatMap((thing) => {
    if (thing.kind === "arena") { const room = pack.rooms.find((x) => x.id === thing.project); return room ? [`arena ${thing.name}: ::${room.word}`] : []; }
    const play = { fight: pack.fights, scene: pack.scenes, spell: pack.spells }[thing.kind]?.find((x) => x.project === thing.project);
    if (play) return [thing.kind === "spell" ? `spell ${thing.name}: ::spell ${play.project}` : `${thing.kind === "scene" ? "cutscene" : "fight"} ${thing.name}: ::${play.command}`];
    const id = made.to[numberOf[thing.kind]]?.get(thing.id);
    return id === undefined ? [] : [`${thing.kind === "effect" ? "graphic" : thing.kind} ${id}: ${thing.name}`];
  })]);
  api.registerCommand("studio", ({ player }) => { for (const line of lines().slice(0, 100)) player.sendMessage(line); }, core.PlayerRights?.ADMINISTRATOR, "What was made in TSPS Studio, and its numbers here.");
}

function register(api) {
  try {
    load(api, process.cwd());
  } catch (error) {
    // The server itself is fine without these, so it starts all the same and says what to do.
    console.error(`[${SOURCE}] nothing was loaded: ${error.message}.`);
  }
}

module.exports = {
  name: NAME,
  description: "Loads what was made in TSPS Studio: gear, creatures, objects, arenas, boss fights, cutscenes and whole worlds.",
  // Both replace all that was registered before them, so ours has to come after.
  dependsOn: ["ItemDefinitionLoader", "CustomAnimations"],
  config,
  register,
};
