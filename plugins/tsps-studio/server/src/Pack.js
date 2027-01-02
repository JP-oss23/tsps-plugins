"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

/**
 * What TSPS Studio exports: a zip in `server/data/studio`, or the folder that comes out of it. `pack.json` says what is
 * in it. Everything else is a list of one kind of thing, and is only there when the pack has any.
 */
const FORMAT = 1;
const LISTS = ["objects", "models", "animations", "graphics", "items", "creatures", "rooms", "kits", "changes", "spells", "scenes", "fights"];
/** No pack needs more, and a zip can say it holds anything. */
const LARGEST = 512 * 1024 * 1024;

/** A zip's files by name, each unpacked when it is asked for. */
function unzip(bytes) {
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("it is cut short, or no zip file. Copy it again");
  const files = new Map();
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left; left--) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error("it is damaged. Copy it again");
    const [method, packed, size] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt32LE(at + 24)];
    const [nameSize, extra, comment, start] = [bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const name = bytes.toString("utf8", at + 46, at + 46 + nameSize).replaceAll("\\", "/");
    files.set(name, () => {
      const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
      const data = bytes.subarray(from, from + packed);
      if (size > LARGEST || (method !== 0 && method !== 8)) throw new Error(`${name} cannot be unpacked`);
      return method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, size) });
    });
    at += 46 + nameSize + extra + comment;
  }
  return files;
}

/** Where `pack.json` is: at the top, or in the one folder that some programs put around it. */
function inside(names) {
  const all = names.filter((name) => /^([^/]+\/)?pack\.json$/.test(name)).sort((a, b) => a.length - b.length);
  return all.length ? all[0].slice(0, -"pack.json".length) : null;
}

function open(file) {
  let get;
  if (fs.statSync(file).isDirectory()) {
    const top = fs.existsSync(path.join(file, "pack.json")) ? file : fs.readdirSync(file).map((name) => path.join(file, name)).find((dir) => fs.existsSync(path.join(dir, "pack.json")));
    if (!top) throw new Error("it has no pack.json, so TSPS Studio did not make it");
    get = (name) => {
      const at = path.resolve(top, name);
      if (!at.startsWith(path.resolve(top) + path.sep)) throw new Error(`it names a file outside itself: ${name}`);
      return fs.existsSync(at) ? fs.readFileSync(at) : null;
    };
  } else {
    const files = unzip(fs.readFileSync(file));
    const top = inside([...files.keys()]);
    if (top === null) throw new Error("it has no pack.json, so TSPS Studio did not make it");
    get = (name) => files.get(top + name)?.() ?? null;
  }
  const about = JSON.parse(get("pack.json").toString("utf8"));
  if (about.format !== FORMAT) throw new Error(`it has format ${about.format} and this plugin reads ${FORMAT}: ${about.format > FORMAT ? "update the plugin" : "export it again"}`);
  if (typeof about.id !== "string" || !/^[a-z][a-z0-9-]{0,39}$/.test(about.id)) throw new Error("it has no name of its own");
  const need = (name) => {
    const bytes = get(name);
    if (!bytes || bytes.length !== about.files[name]?.size) throw new Error(`it is not whole: ${name} is missing or cut short. Copy it again`);
    return bytes;
  };
  const json = (name) => JSON.parse(need(name).toString("utf8"));
  const lists = Object.fromEntries(LISTS.map((name) => [name, about.files[`${name}.json`] ? json(`${name}.json`) : []]));
  return {
    ...lists, id: about.id, name: about.name, things: about.things ?? [], world: about.world ?? null,
    life: about.world ? json("life.json") : null,
    // What is under a world, and how it looks from above. A world made before the Studio wrote these has neither.
    below: about.world && about.files["below.json"] ? json("below.json") : null,
    map: about.world && about.files["map.json"] ? json("map.json") : null,
    picture: (name) => need(`map/${name}.png`),
    square: (region) => unpack(need(`squares/${region}.pack`)),
  };
}

/** Every pack there is, in the order of their names. What cannot be read is told to `wrong`. */
function all(root, wrong) {
  if (!fs.existsSync(root)) return [];
  const out = [];
  const names = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => !entry.name.startsWith(".") && (entry.isDirectory() || /\.zip$/i.test(entry.name))).map((entry) => entry.name).sort();
  for (const name of names) {
    try {
      const pack = open(path.join(root, name));
      const twice = out.find((other) => other.id === pack.id);
      if (twice) throw new Error(`${twice.file} is the same pack: keep one of the two`);
      out.push({ ...pack, file: name });
    } catch (error) {
      wrong(name, error);
    }
  }
  return out;
}

/** A map square as TSPS's map editor saves one: 28 bytes of header around the objects, then the land. */
function unpack(bytes) {
  const size = bytes.readInt32BE(20);
  const land = bytes.readInt32BE(24 + size);
  return { objects: bytes.subarray(24, 24 + size), terrain: bytes.subarray(28 + size, 28 + size + land) };
}

module.exports = { FORMAT, all, open, unpack };
