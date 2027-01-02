"use strict";

/**
 * Animations and graphics made in the Studio. TSPS keeps one set of these, the cache editor's, and a second call replaces
 * the first, so ours are put beside what is there. Players get them in the same rows as the editor's, after them.
 */
const DATASET = "customAnimations";
const LIMIT = 0xffff;
const MOST_PARTS = 64;
/** An animation's frames are a group of their own. The editor counts up from 30000 and ours count down from the last. */
const LAST_GROUP = 32767;
/** Skeletons that the game does not have. */
const FIRST_SKELETON = 30000;

/** `seq.dat` begins with its frames: how many, how long each is, then each frame's file and each frame's group. */
function inGroup(seq, group) {
  const bytes = Buffer.from(seq, "base64");
  if (bytes[0] !== 1) throw new Error("an animation does not begin with its frames");
  const count = bytes.readUInt16BE(1);
  for (let i = 0; i < count; i++) bytes.writeUInt16BE(group, 3 + 4 * count + 2 * i);
  return bytes.toString("base64");
}

/** A frame begins with the number of the skeleton it moves. */
function onSkeleton(frame, to) {
  const bytes = Buffer.from(frame, "base64");
  const moved = to.get(bytes.readUInt16BE(0));
  if (moved !== undefined) bytes.writeUInt16BE(moved, 0);
  return bytes.toString("base64");
}

function spotOf(graphic, model, anim) {
  const head = Buffer.alloc(anim >= 0 ? 8 : 5);
  head[0] = 3;
  head.writeUInt32BE(model, 1);
  if (anim >= 0) { head[5] = 2; head.writeUInt16BE(anim, 6); }
  return Buffer.concat([head, Buffer.from(graphic.rest, "base64")]).toString("base64");
}

/** One row, or several when it is too much for one packet: the first says how many, and the rest bring more frames. */
function parts(fits, row) {
  if (fits(row)) return [row];
  const frames = Object.entries(row.frames);
  const out = [];
  let next = 0;
  while (next < frames.length || !out.length) {
    const shell = out.length ? { kind: "frames", id: row.id, group: row.group, part: out.length } : { ...row, parts: MOST_PARTS };
    let count = 0;
    while (next + count < frames.length && fits({ ...shell, frames: Object.fromEntries(frames.slice(next, next + count + 1)) })) count++;
    if ((!count && out.length) || out.length === MOST_PARTS) throw new Error(`animation ${row.name} is too large`);
    out.push({ ...shell, frames: Object.fromEntries(frames.slice(next, next + count)) });
    next += count;
  }
  out[0].parts = out.length;
  return out;
}

function create(api, skeletonsTaken) {
  const { CacheDefinitions, encodeContentData } = api.core;
  /** What players are sent: only of packs that the server took. */
  const rows = [];
  const skeletons = new Set(skeletonsTaken);
  let group = LAST_GROUP;
  const fits = (row) => { try { return encodeContentData("server", [{ key: DATASET, rows: [row] }]).length <= LIMIT; } catch { return false; } };

  /** Those of one pack, whose numbers have been given out. Two packs may both have a skeleton of the same number. */
  function rowsOf(prefix, animations, graphics, { seqOf, spotOf: numberOf, modelOf }) {
    const mine = [];
    const moved = new Map();
    for (const id of new Set(animations.flatMap((animation) => Object.keys(animation.skeletons ?? {}).map(Number)))) {
      let to = Math.max(FIRST_SKELETON, id);
      while (skeletons.has(to)) to = to >= 65535 ? FIRST_SKELETON : to + 1;
      skeletons.add(to);
      moved.set(id, to);
    }
    // TSPS finds these by name too, and the name must be nobody else's.
    const called = (name) => `studio_${prefix}_${name}`.replace(/[^a-z0-9_]/g, "_");
    for (const animation of animations) {
      const at = group--;
      const own = Object.entries(animation.skeletons ?? {});
      mine.push(...parts(fits, {
        kind: "seq", id: seqOf(animation.id), name: called(animation.name), group: at, data: inGroup(animation.seq, at),
        frames: Object.fromEntries(Object.entries(animation.frames).map(([file, data]) => [file, onSkeleton(data, moved)])),
        ...(own.length ? { framemaps: Object.fromEntries(own.map(([id, data]) => [moved.get(Number(id)), data])) } : {}),
      }));
    }
    for (const graphic of graphics) mine.push({ kind: "spotanim", id: numberOf(graphic.id), name: called(graphic.name), data: spotOf(graphic, modelOf(graphic.model), seqOf(graphic.anim)) });
    return mine;
  }

  /**
   * Makes the server know those of one pack. The three lists are TSPS's own: it has no call yet that adds to them. A pack
   * with one that cannot be read throws, and leaves the server and the packs before it as they were.
   */
  function add(...pack) {
    const mine = rowsOf(...pack);
    if (!mine.length) return;
    const lists = ["customSequences", "customSpotanims", "customSequenceData"];
    const was = lists.map((name) => CacheDefinitions[name]);
    if (!was.every((list) => list instanceof Map)) throw new Error("this TSPS keeps its animations in another way: update the plugin");
    const given = (kind) => mine.filter((row) => row.kind === kind).map(({ id, name, data }) => ({ id, name, data }));
    const lay = (maps) => lists.forEach((name, i) => { CacheDefinitions[name] = maps[i]; });
    try {
      CacheDefinitions.registerCustomAnimations(given("seq"), given("spotanim"));
    } catch (error) {
      lay(was);
      throw error;
    }
    lay(lists.map((name, i) => new Map([...was[i], ...CacheDefinitions[name]])));
    rows.push(...mine);
  }

  /** Players get them when they log in. */
  function send() {
    if (!rows.length) return;

    const packets = [];
    for (const row of rows) {
      const last = packets.at(-1);
      let together = false;
      if (last) try { together = encodeContentData("server", [{ key: DATASET, rows: [...last, row] }]).length <= LIMIT; } catch { together = false; }
      if (together) last.push(row);
      else packets.push([row]);
    }
    api.onPlayerLogin(({ player }) => {
      for (const some of packets) player.getPacketSender().sendContentData("server", [{ key: DATASET, rows: some }]);
    });
  }
  return { add, send, rows };
}

module.exports = { create, inGroup, onSkeleton, spotOf, parts };
