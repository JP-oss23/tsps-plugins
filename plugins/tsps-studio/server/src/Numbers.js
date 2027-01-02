"use strict";

/**
 * Everything has a number, and a package comes with its own. On this server something else may have one of them: an item
 * of the owner's, another plugin's creature. Then ours moves to a free one, everywhere it is spoken of. The choice is kept
 * in a file, because players' saved items hold those numbers.
 */
const LAST = 65534;
const FIRST = 50000;
/**
 * The last number a new thing of ours may get. What is above stays free for what comes to the server after us. TSPS adds
 * its seasonal events right behind the highest creature and object there is, so a high one of ours would push them, and
 * everything after them, off the end. Ghost Mounts of this hub always takes creatures 64000 to 64199, items 64700 to
 * 64711 and animation 64980.
 */
const LAST_OF = { seqs: 64979, spots: LAST, items: 64699, npcs: 63899, objects: 65334 };

/** The free number nearest after what was asked for, going round to the start. */
function freeFrom(wanted, first, last, taken) {
  for (let id = Math.max(first, wanted); id <= last; id++) if (!taken.has(id)) return id;
  for (let id = first; id < wanted && id <= last; id++) if (!taken.has(id)) return id;
  return null;
}

/**
 * Gives each of `ours` a number: the one it had before on this server, else its own, else a free one. `runs` are numbers
 * that have to stay next to each other (a shut door and its open leaf). `keeps(id)`: a number past the usual rule that
 * may be used as it is. Returns old -> new for all of them; what no number is left for is absent.
 */
function allot(ours, { first, last, taken, before = {}, runs = [], keeps = () => false }) {
  const out = new Map();
  const used = new Set(taken);
  const free = (id) => !used.has(id) && ((id >= first && id <= last) || keeps(id));
  const give = (from, to) => { out.set(from, to); used.add(to); };
  // Those that already have one here go first, so that nobody else is given it.
  for (const id of ours) if (Number.isInteger(before[id]) && free(before[id])) give(id, before[id]);
  for (const id of ours) if (!out.has(id) && before[id] === undefined && free(id)) give(id, id);
  const following = new Map(runs);
  const second = new Set(following.values());
  for (const [a, b] of runs) {
    if (out.has(a) && out.get(b) === out.get(a) + 1) continue;
    for (const id of [a, b]) if (out.has(id)) { used.delete(out.get(id)); out.delete(id); }
    for (let id = first; id < last; id++) if (!used.has(id) && !used.has(id + 1)) { give(a, id); give(b, id + 1); break; }
  }
  for (const id of ours) {
    if (out.has(id) || following.has(id) || second.has(id)) continue;
    const to = freeFrom(id, first, last, used);
    if (to !== null) give(id, to);
  }
  return out;
}

/** The objects of a square with other numbers. One whose number is not in `map` and is one of `ours` is left out. */
function renumber(bytes, map, ours) {
  let at = 0;
  const small = () => { const a = bytes[at]; if (a < 128) { at++; return a; } const v = bytes.readUInt16BE(at) - 32768; at += 2; return v; };
  const groups = new Map();
  let id = -1;
  for (;;) {
    let step = 0;
    let part;
    do { part = small(); step += part; } while (part === 32767);
    if (step === 0) break;
    id += step;
    const places = [];
    let place = 0;
    for (let next = small(); next; next = small()) { place += next - 1; places.push([place, bytes[at++]]); }
    const to = ours.has(id) ? map.get(id) : id;
    if (to !== undefined) groups.set(to, [...(groups.get(to) ?? []), ...places]);
  }
  const out = [];
  const put = (v) => { if (v < 128) out.push(v); else out.push(((v + 32768) >> 8) & 255, v & 255); };
  const putLong = (v) => { while (v >= 32767) { put(32767); v -= 32767; } put(v); };
  let was = -1;
  for (const [to, places] of [...groups].sort((a, b) => a[0] - b[0])) {
    putLong(to - was);
    was = to;
    let last = 0;
    for (const [place, look] of places.sort((a, b) => a[0] - b[0])) { put(place - last + 1); out.push(look); last = place; }
    put(0);
  }
  put(0);
  return Buffer.from(out);
}

/** How often each of `ours` stands on a square: when numbers run short, what is seen most goes first. */
function count(bytes, ours, seen) {
  let at = 0;
  const small = () => { const a = bytes[at]; if (a < 128) { at++; return a; } const v = bytes.readUInt16BE(at) - 32768; at += 2; return v; };
  let id = -1;
  for (;;) {
    let step = 0;
    let part;
    do { part = small(); step += part; } while (part === 32767);
    if (step === 0) return;
    id += step;
    let n = 0;
    while (small()) { at++; n++; }
    if (ours.has(id)) seen.set(id, (seen.get(id) ?? 0) + n);
  }
}

/** A shut door and its open leaf: TSPS knows the open one by its number, which is one higher. */
function doorPairs(rows) {
  const by = new Map(rows.map((r) => [r.id, r]));
  const does = (r, what) => (r?.fields?.actions ?? []).includes(what);
  return rows.filter((r) => does(r, "Open") && does(by.get(r.id + 1), "Close")).map((r) => [r.id, r.id + 1]);
}

module.exports = { LAST, LAST_OF, FIRST, allot, renumber, count, doorPairs };
