"use strict";
const { SHUT, WAYS } = require("./Rules");

/**
 * Private places that fights and cutscenes play in: a copy of an arena, or of a part of the game's map, that only the
 * players put into it see. Everything is said in tiles from the south-west corner of that place, as in the Studio.
 */
const OUTSIDE = "tsps-studio:outside";
const CHUNK = 8;
/** What a tile that nobody can walk on is marked with. It stops feet, not shots. */
const HOLE = 0x200000;
const EDGE = 0x1200000;
const FLOOR = 22;
const solid = (shape) => shape >= 9 && shape <= 11;
const key = (x, y) => `${x},${y}`;

/** How many chunks a stage takes, with one round a part of the map so that it does not end at its last tile. */
function chunksOf(stage) {
  if (stage.square !== undefined) return [CHUNK, CHUNK];
  const across = (from, long) => ((from + long - 1) >> 3) - (from >> 3) + 3;
  return [across(stage.x, stage.w), across(stage.y, stage.h)];
}

function placesOf(api) {
  const { core } = api;
  const { GameObject, Location, ObjectDefinition, ObjectManager } = core;
  const edits = core.MapRegionReplacementManager;

  class Place extends core.TemplatedInstanceArea {
    /** `gone(player, logout)` hears of everyone who leaves in a way that was not asked for here. */
    constructor(name, stages, gone) {
      const sizes = stages.map(chunksOf);
      super(Math.max(...sizes.map(([w]) => w)), Math.max(...sizes.map(([, h]) => h)));
      this.title = name;
      this.gone = gone;
      /** Stays while everybody is away in a cutscene. */
      this.kept = false;
      this.moving = new Set();
      this.things = new Map();
      this.count = 0;
      this.clear_();
    }
    clear_() { this.layers = new Map(); this.shown = new Map(); this.marks = new Map(); this.wrecks = new Set(); }
    getName() { return this.title; }
    isMulti() { return true; }

    // ---- coming and going
    /** Puts a player on a tile of this place. `outside` is where they go back to when the server or their own game stops. */
    bring(player, [x, y], outside) {
      const from = player.getPrivateArea();
      if (outside) player.setAttribute(OUTSIDE, outside);
      player.getMovementQueue().reset();
      if (from !== this) {
        from?.moving?.add(player);
        this.moving.add(player);
        try { this.enter(player); } finally { from?.moving?.delete(player); this.moving.delete(player); }
      }
      if (this.stage.square !== undefined) edits.sendReplacementToPlayer(player, this.stage.square);
      player.moveTo(this.spot(x, y));
    }
    postLeave(mobile, logout) {
      const player = mobile.isPlayer?.() ? mobile.getAsPlayer() : null;
      const left = player && !this.moving.has(player);
      if (left && logout) {
        const outside = player.getAttribute(OUTSIDE);
        // Nobody is saved in a place that will be gone.
        if (Array.isArray(outside)) player.setLocation(new Location(...outside));
      }
      if (this.kept && !this.isDestroyed()) this.remove(mobile); else super.postLeave(mobile, logout);
      if (left) { player.setAttribute(OUTSIDE, null); this.gone(player, logout); }
    }

    // ---- the ground
    /** Lays a stage. What was put on the last one stays where it stood. */
    lay(stage) {
      const things = [...this.things.values()];
      for (const thing of things) this.away_(thing);
      this.stage = stage;
      this.size = stage.size ?? [stage.w, stage.h];
      this.plane = stage.plane ?? 0;
      if (stage.square !== undefined) for (const player of this.getPlayers()) edits.sendReplacementToPlayer(player, stage.square);
      const map = stage.square === undefined;
      const [fromX, fromY] = map ? [(stage.x >> 3) - 1, (stage.y >> 3) - 1] : [(stage.square >> 8) * CHUNK, (stage.square & 255) * CHUNK];
      this.corner = map ? [stage.x - fromX * CHUNK, stage.y - fromY * CHUNK] : stage.corner;
      const [w, h] = chunksOf(stage);
      for (let plane = 0; plane < 4; plane++) for (let x = 0; x < this.widthChunks; x++) for (let y = 0; y < this.heightChunks; y++) {
        const there = x < w && y < h && fromX + x >= 0 && fromY + y >= 0;
        this.setChunk(plane, x, y, there ? { sourceChunkX: fromX + x, sourceChunkY: fromY + y, sourcePlane: plane, rotation: 0 } : null);
      }
      this.clear_();
      this.pools = new Set((stage.pools ?? []).map(([x, y]) => key(x, y)));
      const [wide, deep] = this.size;
      this.firm = new Uint8Array(wide * deep);
      for (let x = 0; x < wide; x++) for (let y = 0; y < deep; y++) this.firm[x * deep + y] = this.flag(x, y) & SHUT ? 1 : 0;
      this.own = null;
      for (let x = -1; x <= wide; x++) for (let y = -1; y <= deep; y++) if (x < 0 || y < 0 || x === wide || y === deep) this.mark_(x, y, true);
      for (const thing of things) this.put_(thing);
    }
    spot(x, y) { return this.tile(this.corner[0] + x, this.corner[1] + y, this.plane); }
    from(location) { return [location.getX() - this.getBaseX() - this.corner[0], location.getY() - this.getBaseY() - this.corner[1]]; }
    inside(x, y) { return x >= 0 && y >= 0 && x < this.size[0] && y < this.size[1]; }
    flag(x, y) { return this.inside(x, y) ? this.getClip(this.spot(x, y)) : EDGE; }
    blocked(x, y) { return (this.flag(x, y) & SHUT) !== 0; }
    pool(x, y) { return this.pools.has(key(x, y)); }
    /** The nearest tile to stand on. */
    open([x, y]) {
      for (let r = 0; r < 20; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r && !this.blocked(x + i, y + j)) return [x + i, y + j];
      return [x, y];
    }
    /** Opens or shuts a tile over what the map says of it; null gives it back. */
    mark_(x, y, shut) {
      const at = key(x, y), spot = this.spot(x, y);
      if (!this.contains(spot)) return;
      const clip = this.getClip(spot);
      if (!this.marks.has(at)) { if (shut === null) return; this.marks.set(at, clip & HOLE); }
      this.setClip(spot, (clip & ~HOLE) | (shut === null ? this.marks.get(at) : shut ? HOLE : 0));
      if (shut === null) this.marks.delete(at);
    }
    seal_(tiles) {
      for (const [x, y] of tiles) {
        const at = key(x, y);
        let shut = null;
        for (const thing of this.things.values()) if (thing.laid && thing.tiles && thing.tiles.has(at)) { if (thing.shut) { shut = true; break; } if (this.pool(x, y)) shut = false; }
        this.mark_(x, y, shut);
      }
    }

    // ---- floors and objects
    /** Another floor over tiles, by the object that shows it (-1: nothing to see). */
    floor(tiles, loc, shut, slow) { return this.keep_({ floor: loc, list: tiles, tiles: new Set(tiles.map(([x, y]) => key(x, y))), shut, slow }); }
    slow(x, y) { const at = key(x, y); for (const thing of this.things.values()) if (thing.slow && thing.tiles.has(at)) return true; return false; }
    place(loc, at, shape, turn, open) { return this.keep_({ loc, at, shape, turn: turn & 3, open }); }
    keep_(thing) { const id = `t${++this.count}`; this.things.set(id, thing); this.put_(thing); return id; }
    clear(id) { const thing = this.things.get(id); if (!thing) return; this.things.delete(id); this.away_(thing); }
    thing(id) { return this.things.get(id)?.object ?? null; }

    put_(thing) {
      thing.laid = true;
      if (thing.tiles) {
        if (thing.floor >= 0) for (const at of thing.list) this.layer_(at, { of: thing, loc: thing.floor, turn: 0 });
        this.seal_(thing.list);
      } else if (thing.shape === FLOOR) this.layer_(thing.at, { of: thing, loc: thing.loc, turn: thing.turn });
      else {
        const spot = this.spot(...thing.at);
        const definition = ObjectDefinition.forId(thing.loc);
        thing.was = this.getTemplateObject(spot, thing.shape);
        thing.under = [];
        if (thing.open) for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) if (x < Math.max(definition?.getSizeX() ?? 1, definition?.getSizeY() ?? 1) && y < Math.max(definition?.getSizeX() ?? 1, definition?.getSizeY() ?? 1)) { const under = this.spot(thing.at[0] + x, thing.at[1] + y); if (this.contains(under)) thing.under.push([under, this.getClip(under)]); }
        thing.object = new GameObject(thing.loc, spot, thing.shape, thing.turn, this);
        ObjectManager.register(thing.object, true);
        for (const [under, clip] of thing.under) this.setClip(under, clip);
      }
    }
    away_(thing) {
      thing.laid = false;
      if (thing.tiles) {
        if (thing.floor >= 0) for (const at of thing.list) this.unlayer_(at, thing);
        this.seal_(thing.list);
      } else if (thing.shape === FLOOR) this.unlayer_(thing.at, thing);
      else if (thing.object) {
        ObjectManager.deregister(thing.object, true);
        if (thing.was && !this.isDestroyed()) ObjectManager.register(thing.was, true);
        for (const [under, clip] of thing.under) this.setClip(under, clip);
        thing.object = null;
      }
    }
    /** One flat thing shows on a tile at a time: the last that was laid. */
    layer_([x, y], row) { const at = key(x, y); if (!this.layers.has(at)) this.layers.set(at, []); this.layers.get(at).push(row); this.show_(x, y); }
    unlayer_([x, y], thing) { const at = key(x, y), list = this.layers.get(at); if (!list) return; const rest = list.filter((row) => row.of !== thing); if (rest.length) this.layers.set(at, rest); else this.layers.delete(at); this.show_(x, y); }
    show_(x, y) {
      const at = key(x, y), want = this.layers.get(at)?.at(-1) ?? null, now = this.shown.get(at), spot = this.spot(x, y);
      if (now?.row === want || (!now && !want)) return;
      const own = now ? now.own : this.getTemplateObject(spot, FLOOR);
      if (want) {
        const object = new GameObject(want.loc, spot, FLOOR, want.turn, this);
        ObjectManager.register(object, true);
        this.shown.set(at, { row: want, object, own });
      } else {
        ObjectManager.deregister(now.object, true);
        if (own) ObjectManager.register(own, true);
        this.shown.delete(at);
      }
    }

    // ---- what the place itself has standing on it
    solids_() {
      if (this.own) return this.own;
      this.own = [];
      for (let x = 0; x < this.size[0]; x++) for (let y = 0; y < this.size[1]; y++) for (const object of this.getTemplateObjects(this.spot(x, y))) {
        if (!solid(object.getType())) continue;
        const d = ObjectDefinition.forId(object.getId()), turned = object.getFace() & 1, w = d?.getSizeX() ?? 1, h = d?.getSizeY() ?? 1;
        this.own.push({ object, x, y, w: turned ? h : w, h: turned ? w : h });
      }
      return this.own;
    }
    firmAt_(x, y) { return this.firm[x * this.size[1] + y] === 1; }
    wreck_(solidThing) {
      this.wrecks.add(solidThing);
      ObjectManager.deregister(solidThing.object, true);
      const tiles = [];
      for (let i = 0; i < solidThing.w; i++) for (let j = 0; j < solidThing.h; j++) if (this.inside(solidThing.x + i, solidThing.y + j)) tiles.push([solidThing.x + i, solidThing.y + j]);
      return tiles;
    }
    /** Takes away the solid thing on a tile, for good. Gives its tiles, or null when nothing solid stands there. */
    breaks([x, y]) {
      const it = this.solids_().find((o) => !this.wrecks.has(o) && x >= o.x && y >= o.y && x < o.x + o.w && y < o.y + o.h && this.firmAt_(x, y));
      return it ? this.wreck_(it) : null;
    }
    /** Takes down what has no floor left beside it once `holes` are gone too. What stands at the water is held up from outside. */
    falls(holes) {
      const gone = new Set(holes.map(([x, y]) => key(x, y))), down = [], all = this.solids_();
      for (const thing of this.things.values()) if (thing.shut) for (const at of thing.tiles) gone.add(at);
      const stands = (x, y) => all.some((o) => x >= o.x && y >= o.y && x < o.x + o.w && y < o.y + o.h);
      for (const o of all) {
        if (this.wrecks.has(o)) continue;
        let floor = 0, left = false;
        for (let x = o.x - 1; x <= o.x + o.w && !left; x++) for (let y = o.y - 1; y <= o.y + o.h && !left; y++) {
          const own = x >= o.x && y >= o.y && x < o.x + o.w && y < o.y + o.h;
          if (!this.inside(x, y) || (own && this.firmAt_(x, y))) continue;
          if (this.firmAt_(x, y)) { if (!stands(x, y)) left = true; continue; }
          floor++;
          if (!gone.has(key(x, y))) left = true;
        }
        if (floor && !left) down.push(...this.wreck_(o).filter(([x, y]) => !gone.has(key(x, y))));
      }
      return down;
    }
    /** For a cutscene: its people go where the scene says, whatever stands there. */
    free() {
      for (let x = 0; x < this.size[0]; x++) for (let y = 0; y < this.size[1]; y++) this.setClip(this.spot(x, y), 0);
    }
  }

  return { Place, tidy: (player) => player.setAttribute(OUTSIDE, null) };
}

/** Whoever was in one of these when the server stopped is put back where they came from. */
function attach(api) {
  const { core } = api;
  api.persistAttribute(OUTSIDE, undefined, { boundToPlace: true });
  api.onPlayerLogin(({ player }) => {
    const outside = player.getAttribute(OUTSIDE);
    if (!Array.isArray(outside)) return;
    player.setAttribute(OUTSIDE, null);
    player.moveTo(new core.Location(...outside));
  });
}

/** Where they are now, or the server's own start for whoever comes from another private place. */
function whereabouts(core, player) {
  const at = player.getPrivateArea() ? core.GameConstants.DEFAULT_LOCATION : player.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
}

module.exports = { OUTSIDE, WAYS, placesOf, attach, whereabouts };
