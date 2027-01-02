"use strict";
const zlib = require("zlib");
const Numbers = require("./Numbers");

/**
 * What the owner leaves out in the plugin's settings: whole files, or one kind of thing in all of them. What is left
 * still works: an animation, a graphic or an object that something else needs is loaded with it all the same.
 */
const KINDS = ["items", "creatures", "objects", "animations", "graphics", "arenas", "fights", "scenes", "spells", "worlds", "changes", "clothes"];

const names = (text) => String(text ?? "").toLowerCase().split(/[,\n]/).map((name) => name.trim().replace(/\.zip$/, "")).filter(Boolean);

/** Every number in `value` that stands under a name that `says` accepts. */
function under(value, says, out = new Set(), yes = false) {
  if (typeof value === "number") { if (yes) out.add(value); } else if (value && typeof value === "object") {
    for (const [key, one] of Object.entries(value)) under(one, says, out, yes || (!Array.isArray(value) && says(key)));
  }
  return out;
}

/** The packs without the files named in `text`. */
function files(packs, text, say) {
  const wanted = new Set(names(text));
  const called = (pack) => [pack.id, pack.file.toLowerCase().replace(/\.zip$/, "")];
  for (const name of wanted) if (!packs.some((pack) => called(pack).includes(name))) say(`there is no file "${name}" to leave out`);
  return packs.filter((pack) => !called(pack).some((name) => wanted.has(name)));
}

/** A pack without some of its items: nothing drops or sells them either. */
function withoutItems(pack, gone) {
  const goods = (list) => list.filter(({ id }) => !gone.has(id));
  return {
    ...pack, items: goods(pack.items),
    creatures: pack.creatures.map((creature) => {
      const stock = goods(creature.shop?.stock ?? []);
      return { ...creature, drops: goods(creature.drops), shop: stock.length ? { ...creature.shop, stock } : null };
    }),
    ...(pack.life ? { life: { ...pack.life, shops: pack.life.shops.map((shop) => ({ ...shop, stock: shop.stock.filter(([id]) => !gone.has(id)) })) } } : {}),
  };
}

/** A pack without the kinds that are `off`. */
function kinds(pack, off) {
  if (!off.size) return pack;
  const out = { ...pack };
  if (off.has("changes")) out.changes = [];
  if (off.has("clothes")) out.kits = [];
  // A fight takes the cutscenes and the spells it plays along, and each of these its arenas.
  if (off.has("fights")) out.fights = [];
  const played = JSON.stringify(out.fights);
  if (off.has("scenes")) out.scenes = pack.scenes.filter(({ project }) => played.includes(JSON.stringify(project)));
  if (off.has("spells")) out.spells = pack.spells.filter(({ project }) => played.includes(JSON.stringify(project)));
  const plays = [out.fights, out.scenes, out.spells];
  const said = JSON.stringify(plays);
  if (off.has("arenas")) out.rooms = pack.rooms.filter(({ id }) => said.includes(JSON.stringify(id)));
  // What plays names things by their number or by what the Studio calls them.
  const inPlay = under(plays, () => true);
  for (const { project, id } of pack.things) if (id !== undefined && said.includes(JSON.stringify(project))) inPlay.add(id);
  if (off.has("creatures")) {
    out.creatures = pack.creatures.filter(({ id }) => inPlay.has(id)).map((creature) => ({ ...creature, spawns: [] }));
    if (pack.life) out.life = { ...pack.life, spawns: [], copies: [] };
  }
  if (off.has("items")) Object.assign(out, withoutItems(out, new Set(pack.items.map(({ id }) => id))));
  if (off.has("objects") && !pack.world) {
    const known = new Set(pack.objects.map(({ id }) => id));
    const seen = new Map();
    for (const room of out.rooms) Numbers.count(zlib.inflateSync(Buffer.from(room.objects, "base64")), known, seen);
    // The open leaf of a door goes with the shut one.
    for (const [shut, open] of Numbers.doorPairs(pack.objects)) if (seen.has(shut)) seen.set(open, 1);
    out.objects = pack.objects.filter(({ id }) => seen.has(id) || inPlay.has(id));
  }
  const users = () => [out.items, out.creatures, out.objects, out.changes, out.kits, out.life?.copies];
  if (off.has("graphics")) {
    const used = under(users(), (key) => /^(cast|shot|impact)$/.test(key));
    out.graphics = pack.graphics.filter(({ id }) => used.has(id) || inPlay.has(id));
  }
  if (off.has("animations")) {
    const used = under([...users(), out.graphics.map(({ anim }) => ({ anim }))], (key) => /(seqId|anims?)$/i.test(key));
    out.animations = pack.animations.filter(({ id }) => used.has(id) || inPlay.has(id));
  }
  // Models go to every player who logs in, so those of what was left out stay behind.
  const shown = under([...users(), out.graphics], () => true);
  out.models = pack.models.filter(({ id }) => shown.has(id));
  return out;
}

module.exports = { KINDS, files, kinds, withoutItems };
