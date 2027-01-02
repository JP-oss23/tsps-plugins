"use strict";
const { Fight, SHUT, canStep, chaseTile, gap, reaches, sees, stepTo } = require("./Rules");
const { TICK } = require("./Screen");

/**
 * Runs the Studio's boss fights. What the boss does and when is decided by the same rules as in the Studio's preview
 * (Rules.js); this is what carries it out here: a private arena, the boss, its helpers, the floor, and everybody in it.
 */
const STYLES = ["melee", "ranged", "magic"];
const ICON = { melee: 0, ranged: 1, magic: 2 };
const LEAP = 45;
/** Ticks of dark before players are put in, and before the boss is there. */
const DARK = 2;
const FADE = 2;
/** How long others can join before a fight for several begins, and how near they have to be to do so at its door. */
const WAIT = 16;
const NEAR = 15;
/** After the boss died: until the next room opens, or until they are taken out. */
const REST = 6;
const SLOW = "tsps-studio:fight";
const key = (x, y) => `${x},${y}`;

function fightsOf(api, { Place }, screen, scenes, spells, command) {
  const { core } = api;
  const { Animation, CombatFactory, CombatMethod, CombatType, ForceMovement, Graphic, HitDamage, HitMask, Location, PendingHit, Projectile, Skill, World } = core;
  const TYPE = { melee: CombatType.MELEE, ranged: CombatType.RANGED, magic: CombatType.MAGIC };
  const methods = Object.fromEntries(STYLES.map((style) => [style, new (class extends CombatMethod { type() { return TYPE[style]; } hits() { return []; } })()]));
  const styleOf = (hit) => STYLES.find((style) => TYPE[style] === hit.getCombatType?.()) ?? null;
  const WEAKENED = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC];
  /** Whose fight a player is in, and which fight a creature belongs to. */
  const inside = new Map();
  const alive = (player) => player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn?.();
  const plain = (damage) => new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE);

  class Run {
    constructor(def, players) {
      this.def = def; this.now = 0; this.number = 0; this.count = 0; this.over = false;
      this.people = new Map(); this.fallen = new Set(); this.others = new Map();
      this.fight = null; this.npc = null; this.at = [0, 0]; this.film = null; this.lead = null; this.swap = null; this.soon = [];
      this.black = true; this.hunt = null; this.path = []; this.takes = { melee: 100, ranged: 100, magic: 100 }; this.safe = false; this.hidden = false;
      this.slowed = new Map(); this.shaken = 0; this.down = 0; this.shows = false; this.low = false; this.ends = false; this.held = false; this.slots = new Map();
      this.outside = [def.exit.x, def.exit.y, def.exit.plane];
      this.place = new Place(def.name, def.stages(), (player, logout) => this.left(player, logout));
      this.place.lay(def.rooms[0].stage);
      this.place.kept = true;
      for (const player of players) { this.people.set(`p${++this.count}`, player); inside.set(player, this); screen.hold(player); screen.fade(player, true, DARK); }
      this.after(DARK, () => this.begin());
      screen.every(() => this.step());
    }
    get room() { return this.def.rooms[this.number]; }
    after(ticks, run) { this.soon.push({ at: this.now + ticks, run }); }
    everyone() { return [...this.people.values()]; }
    here() { return this.everyone().filter((player) => alive(player) && player.getPrivateArea() === this.place); }
    idOf(player) { for (const [id, one] of this.people) if (one === player) return id; return null; }

    // ---------------------------------------------------------------- rooms
    /** Everybody in, and the boss of this room. */
    begin() {
      if (this.over) return;
      const { room, place } = this;
      let i = 0;
      for (const player of this.everyone()) {
        // Somebody who died or went elsewhere while it grew dark stays out.
        if (!alive(player) || (player.getPrivateArea() && player.getPrivateArea() !== place)) { this.drop(player); screen.clear(player); continue; }
        place.bring(player, this.entrance(room.enter, i++), this.outside);
      }
      if (!this.people.size) { this.close(); return; }
      this.after(1, () => this.boss_(room));
    }
    entrance([x, y], i) { return this.place.open([x + (i % 2 ? (i + 1) >> 1 : -(i >> 1)), y]); }
    boss_(room) {
      if (this.over) return;
      const most = Math.round(room.hitpoints * (1 + (this.def.harder / 100) * (this.people.size - 1)));
      const npc = this.put(room.boss, room.at, most);
      if (!npc) { this.tell(`${this.def.name} cannot begin: this server does not have its boss.`); this.finish(false); return; }
      npc.studioBoss = this;
      this.npc = npc; this.at = [...room.at]; this.most = most; this.form = room.boss; this.down = 0;
      this.hunt = null; this.path = []; this.safe = this.hidden = false; this.takes = { melee: 100, ranged: 100, magic: 100 };
      this.pick = new Map(room.phases.flatMap((phase) => phase.rules.flatMap((rule) => rule.blocks)).map((block) => [block.id, block]));
      this.fight = new Fight(room, this.host());
    }
    /** A creature of this fight, that does nothing of its own accord. */
    put(id, at, hitpoints) {
      const spot = this.place.spot(...at);
      const npc = id >= 0 ? api.spawnNpc({ id, x: spot.getX(), y: spot.getY(), z: spot.getZ(), wanderRadius: 0 }) : null;
      if (!npc) return null;
      npc.studioFight = this;
      npc.__skipDefaultRespawn = true;
      this.place.add(npc);
      npc.setScriptedMovement(true);
      npc.setMultiCombat(true);
      npc.setFlag(core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
      for (const flag of ["combat:no-retaliate", "combat:no-regen", "combat:keep-target", "interaction:keep"]) npc.setFlag(flag, true);
      if (hitpoints > 0) { npc.setMaxHitpoints(hitpoints); npc.setHitpoints(hitpoints); } else { npc.setUntargetable(true); npc.setTakesNoDamage(true); }
      return npc;
    }

    // ---------------------------------------------------------------- time
    step() {
      if (this.over) return false;
      this.now++;
      this.slots.clear();
      for (const player of this.everyone()) if (!player.isRegistered()) this.drop(player);
      if (!this.people.size) { this.close(); return false; }
      for (const one of this.soon.filter(({ at }) => this.now >= at)) { this.soon.splice(this.soon.indexOf(one), 1); one.run(); if (this.over) return false; }
      if (this.lead && this.now >= this.lead.at) this.roll();
      else if (this.film) { this.film.shows = this.film.shows.filter((show) => show.step()); if (this.now >= this.film.until) this.cut(); }
      if (!this.fight) return true;
      const { fight, npc } = this;
      if (npc.isRegistered() && npc.getHitpoints() > 0) this.at = this.place.from(npc.getLocation());
      npc.getCombat().getLastAttack?.()?.reset?.();
      // Nobody moves or is hurt while the fight stands still.
      if (fight.rest) { fight.tick(); this.light(); this.bar(); return true; }
      this.hands(false);
      if (this.down) { if (!npc.isRegistered() || this.now - this.down > 12) { this.won(); return !this.over; } }
      else if (npc.getHitpoints() > 0) { this.stride(); fight.tick(); }
      else { this.down = this.now; this.path = []; this.hunt = null; fight.end(); for (const id of [...this.others.keys()]) this.remove(id); }
      if (this.over) return false;
      if (!fight.rest) this.helpers();
      for (const player of this.here()) { const [x, y] = this.place.from(player.getLocation()), id = this.idOf(player); player.setWalkOnly(SLOW, this.place.slow(x, y) || (this.slowed.get(id) ?? 0) > this.now); }
      if (this.shaken && this.now >= this.shaken) { this.shaken = 0; for (const player of this.here()) screen.shake(player, 0); }
      this.light(); this.bar();
      return true;
    }
    /** Out of the dark, once nothing else is to come first. */
    light() { if (!this.black || this.film || this.lead || this.swap || !this.fight || this.fight.rest) return; this.black = false; for (const player of this.here()) screen.fade(player, false, FADE); }
    hands(held) { if (this.held === held && held) return; this.held = held; if (held) { for (const player of this.everyone()) screen.hold(player); } else for (const player of this.here()) if (screen.held(player)) screen.free(player); }
    /** The boss's bar at the top of the view. */
    bar() {
      const on = !this.fight.rest && !this.black && !this.hidden && this.npc.getHitpoints() > 0, current = Math.max(0, this.npc.getHitpoints());
      for (const player of this.here()) {
        if (on && (!this.shows || !player.studioBar)) { player.studioBar = true; api.emitCustomEvent("boss-hud:show", { player, npcId: this.form, current, maximum: this.most }); }
        else if (on) api.emitCustomEvent("boss-hud:update", { player, npcId: this.form, current, maximum: this.most });
        else if (player.studioBar) { player.studioBar = false; api.emitCustomEvent("boss-hud:hide", { player }); }
      }
      this.shows = on;
    }
    spotOf(npc, at = this.place.from(npc.getLocation())) { return { x: at[0], y: at[1], size: npc.getSize() }; }
    get me() { return { x: this.at[0], y: this.at[1], size: this.npc.getSize() }; }
    get ground() { return { w: this.place.size[0], h: this.place.size[1], flag: (x, y) => this.place.flag(x, y) }; }
    /** One step towards a tile, or towards whom it hunts until it can reach them. */
    walk(npc, me, hunt, path) {
      const others = [this.npc, ...[...this.others.values()].filter(({ most }) => most > 0).map((one) => one.npc)].filter((one) => one !== npc && one.isRegistered());
      const spots = [...others.map((one) => (one === this.npc ? this.me : this.spotOf(one))), ...this.here().map((player) => this.spotOf(player))];
      const busy = (x, y) => spots.some((q) => x >= q.x && y >= q.y && x < q.x + q.size && y < q.y + q.size);
      let to = null;
      if (hunt) {
        const target = this.spotOf(hunt.player);
        if (gap(me, target) === 0) { const [i, j] = [[0, 1], [1, 0], [0, -1], [-1, 0]][Math.floor(Math.random() * 4)]; to = stepTo(this.ground, me, [me.x + i, me.y + j], busy); }
        else if (!reaches(this.ground, me, target, hunt.tiles, hunt.style === "melee", true)) to = stepTo(this.ground, me, chaseTile(me, target), busy);
      } else {
        while (path.length && path[0][0] === me.x && path[0][1] === me.y) path.shift();
        if (path.length) to = stepTo(this.ground, me, path[0], busy);
      }
      if (to) npc.getMovementQueue().reset().addCheckpoint(this.place.spot(...to));
      return to;
    }
    stride() {
      const player = this.hunt && this.people.get(this.hunt.id);
      const to = this.walk(this.npc, this.me, player && alive(player) ? { ...this.hunt, player } : null, this.path);
      if (to) this.at = to;
    }
    /** Its helpers: those that fight do so as their kind does; the others only run after somebody, or stand. */
    helpers() {
      const people = this.here();
      for (const [id, one] of [...this.others]) {
        if (!one.most) continue;
        if (!one.npc.isRegistered() || one.npc.getHitpoints() <= 0) { this.others.delete(id); continue; }
        if (!people.length || one.does === "stands") continue;
        const me = this.spotOf(one.npc), near = [...people].sort((a, b) => gap(me, this.spotOf(a)) - gap(me, this.spotOf(b)))[0];
        if (one.does === "fights") { const target = one.npc.getCombat().getTarget(); if (!target || !people.includes(target)) one.npc.getCombat().attack(near); continue; }
        one.npc.setMobileInteraction(near);
        this.walk(one.npc, me, { player: near, tiles: 1, style: "melee" }, []);
      }
    }

    // ---------------------------------------------------------------- what the rules ask for
    get size() { return this.place.size; }
    blocked(x, y) { return (this.place.flag(x, y) & SHUT) !== 0; }
    players() { const out = []; for (const [id, player] of this.people) if (alive(player) && player.getPrivateArea() === this.place) { const [x, y] = this.place.from(player.getLocation()); out.push({ id, x, y }); } return out; }
    boss() { return { x: this.at[0], y: this.at[1], size: this.npc.getSize(), hitpoints: this.low ? 1 : Math.max(0, this.npc.getHitpoints()), most: this.most }; }
    one(id) { return id === "boss" ? this.npc : this.people.get(id) ?? this.others.get(id)?.npc ?? null; }
    anim(id) { if (id >= 0) this.npc.performAnimation(new Animation(id)); }
    face(at) {
      if (typeof at === "string") { const one = this.one(at); if (one) this.npc.setMobileInteraction(one); return; }
      this.npc.setMobileInteraction(null); this.npc.faceTile(this.place.spot(...at));
    }
    say(text) { this.npc.forceChat(text); }
    tell(text) { for (const player of this.everyone()) if (player.isRegistered()) player.sendMessage(text); }
    graphic(on, id, height = 0, cycles = 0) {
      if (id < 0) return;
      const graphic = Graphic.delayed(id, Math.round(cycles), Math.round(height));
      if (typeof on !== "string") { const spot = this.place.spot(...on); for (const player of this.here()) player.getPacketSender().sendGraphic(graphic, spot); return; }
      const one = this.one(on); if (!one) return;
      // More than one at once each take a place of their own.
      const slot = this.slots.get(one) ?? 0; this.slots.set(one, slot + 1); one.performGraphicInSlot(slot, graphic);
    }
    shoot(to, id, way) {
      const player = this.people.get(to); if (!player || id < 0) return;
      new Projectile(Projectile.centreOf(this.npc), Projectile.centreOf(player), player, id, Math.round(way.start), Math.max(Math.round(way.start) + 1, Math.round(way.end)), Math.round(way.up), Math.round(way.down), this.place).withAngle(15).sendProjectile();
    }
    reach(id, tiles, style) { const player = this.people.get(id); return !!player && alive(player) && reaches(this.ground, this.me, this.spotOf(player), tiles, style === "melee", true); }
    chase(id, tiles, style) {
      const player = id ? this.people.get(id) : null;
      this.hunt = player ? { id, tiles, style } : null;
      if (player) { this.path = []; this.npc.setMobileInteraction(player); }
    }
    sound(id, at) {
      if (id < 0) return;
      const spot = at ? this.place.spot(...at) : null;
      for (const player of this.here()) if (spot) player.getPacketSender().sendAreaSound(id, spot.getX(), spot.getY(), 10, 1, 0); else player.getPacketSender().sendSoundEffect(id, 1, 0, 10);
    }
    protect(takes, icon) { this.takes = { ...takes }; this.npc.setHeadIcon(icon ? ICON[icon] : -1); }
    floor(tiles, look, shut, slow = false) { return this.place.floor(tiles.filter(([x, y]) => this.place.inside(x, y)), this.def.floors[look] ?? -1, shut, slow); }
    unfloor(id) { this.place.clear(id); }
    pool(x, y) { return this.place.pool(x, y); }
    hurt(id, most, delay, how) {
      const player = this.people.get(id); if (!player || !alive(player)) return;
      const queue = player.getCombat().getHitQueue(), wait = Math.max(0, Math.round(delay));
      if (!how) {
        const land = () => { if (!this.over && !this.held && alive(player) && player.getPrivateArea() === this.place) queue.addPendingDamage([plain(Math.round(most)).markAttack()]); };
        if (wait) this.after(wait, land); else land();
        return;
      }
      // Rolled as it swings, against what they wear and pray then.
      const hit = new PendingHit(this.npc, player, methods[how.style], { delay: wait, rollAccuracy: true });
      if (how.through) hit.setProtectionShare(how.through / 100);
      CombatFactory.applyStyleDamage(hit, Math.round(most), { bypassProtectionPrayer: false });
      queue.addPendingHit(hit, World.getProcessCycle() + wait);
    }
    moveBoss(to, how) {
      const { npc } = this, spot = this.place.spot(...to);
      if (how === "wander") { this.hunt = null; this.path = [to]; npc.setMobileInteraction(null); return; }
      if (how === "walk") { this.hunt = null; this.path = this.way(this.me, to); npc.setMobileInteraction(null); return; }
      this.path = []; npc.getMovementQueue().reset();
      if (how === "appear") npc.telejump(spot); else npc.exactMove(spot, { startCycles: 0, endCycles: how === "leap" ? LEAP : TICK });
      this.at = [...to];
    }
    /** The shortest way round what is in between, or as near as there is a way to. */
    way(from, to) {
      const { ground } = this, [w, h] = this.size, was = new Map([[key(from.x, from.y), null]]), queue = [[from.x, from.y]];
      let best = queue[0], least = Math.hypot(from.x - to[0], from.y - to[1]);
      for (let i = 0; i < queue.length && least > 0; i++) {
        const [x, y] = queue[i];
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const at = [x + dx, y + dy];
          if (at[0] < 0 || at[1] < 0 || at[0] >= w || at[1] >= h || was.has(key(...at)) || !canStep(ground, x, y, dx, dy, from.size)) continue;
          was.set(key(...at), [x, y]); queue.push(at);
          const far = Math.hypot(at[0] - to[0], at[1] - to[1]); if (far < least) { least = far; best = at; }
        }
      }
      const out = []; for (let at = best; at && was.get(key(...at)); at = was.get(key(...at))) out.unshift(at);
      return out;
    }
    sees(x, y) { const b = this.me; return (x >= b.x && y >= b.y && x < b.x + b.size && y < b.y + b.size) || (gap(b, { x, y, size: 1 }) <= 60 && sees(this.ground, { x, y, size: 1 }, b)); }
    hurtBoss(amount, ends = false) {
      const { npc } = this, damage = Math.min(npc.getHitpoints(), Math.round(ends ? amount : this.fight.spare(amount)));
      if (damage <= 0) return;
      if (ends && damage >= npc.getHitpoints()) this.ends = true;
      npc.getCombat().getHitQueue().addPendingDamage([plain(damage).markCounted()]);
    }
    warp(id, to) { const player = this.people.get(id); if (!player || !alive(player)) return; player.getCombat().reset(); player.getMovementQueue().reset(); player.moveTo(this.place.spot(...to)); }
    hide(on) {
      this.hidden = on; if (on) this.hunt = null;
      this.npc.setVisible(!on); this.npc.setUntargetable(on); this.shield();
      if (on) for (const player of this.here()) if (player.getCombat().getTarget() === this.npc) player.getCombat().reset();
    }
    guard(on) { this.safe = on; this.shield(); }
    shield() { this.npc.setTakesNoDamage(this.safe || this.hidden); }
    hold(id, how, ticks) {
      const player = this.people.get(id); if (!player || !alive(player)) return;
      if (how === "freeze") CombatFactory.freezeTicks(player, ticks, "You have been frozen!", this.npc);
      else if (how === "stun") CombatFactory.stunTicks(player, ticks, true);
      else this.slowed.set(id, this.now + ticks);
    }
    drain(id, what, percent, ticks) {
      const player = this.people.get(id); if (!player || !alive(player)) return;
      const skills = player.getSkillManager(), share = percent / 100;
      if (what === "run") { player.setRunEnergy(Math.max(0, player.getRunEnergy() - percent)); return; }
      if (what === "prayer") { skills.decreaseCurrentLevel(Skill.PRAYER, Math.ceil(skills.getMaxLevel(Skill.PRAYER) * share), 0); return; }
      const took = WEAKENED.map((skill) => { const n = Math.floor(skills.getCurrentLevel(skill) * share); if (n > 0) skills.decreaseCurrentLevel(skill, n, 0); return [skill, n]; });
      // Given back when it wears off, but never more than they had.
      this.after(ticks, () => { if (!alive(player)) return; for (const [skill, n] of took) { const now = skills.getCurrentLevel(skill), most = skills.getMaxLevel(skill); if (now < most) skills.setCurrentLevel(skill, Math.min(most, now + n), true); } });
    }
    heal(amount) { const { npc } = this; if (npc.getHitpoints() > 0) npc.setHitpoints(Math.min(this.most, npc.getHitpoints() + Math.round(amount))); }
    spawn(npc, at, hitpoints, does = "fights") {
      const one = this.put(npc, at, hitpoints); if (!one) return null;
      const id = `c${++this.count}`;
      if (does === "fights" && hitpoints > 0) one.setScriptedMovement(false);
      this.others.set(id, { npc: one, does, most: hitpoints });
      return id;
    }
    where(id) { const one = this.others.get(id); return one ? this.place.from(one.npc.getLocation()) : null; }
    alive(id) { const one = this.others.get(id); return !!one && one.npc.getHitpoints() > 0; }
    move(id, to) {
      const one = this.others.get(id), at = one && this.where(id); if (!one || (at[0] === to[0] && at[1] === to[1])) return;
      one.npc.exactMove(this.place.spot(...to), { startCycles: 0, endCycles: TICK });
    }
    remove(id) { const one = this.others.get(id); if (!one) return; this.others.delete(id); if (one.npc.isRegistered() || !one.npc.isDyingFunction?.()) api.removeNpc(one.npc); }
    put_(loc, at, shape, turn, open) { return loc >= 0 && this.place.inside(...at) ? this.place.place(loc, at, shape, turn, open) : null; }
    clear(id) { this.place.clear(id); }
    shake(force, ticks) { this.shaken = this.now + ticks; for (const player of this.here()) screen.shake(player, force); }
    prayersOff(id) { const player = this.people.get(id); if (player) core.PrayerHandler.deactivatePrayers(player); }
    push(id, to) {
      const player = this.people.get(id); if (!player || !alive(player)) return;
      const from = player.getLocation().clone(), end = this.place.spot(...to), dx = end.getX() - from.getX(), dy = end.getY() - from.getY();
      if (!dx && !dy) return;
      player.getMovementQueue().reset(); player.moveTo(end);
      // They go backwards, facing where it came from.
      const way = Math.abs(dy) >= Math.abs(dx) ? (dy > 0 ? 2 : 0) : dx > 0 ? 3 : 1;
      const slide = new ForceMovement(from, new Location(dx, dy, 0), 0, TICK, way, -1);
      player.setForceMovement(slide);
      screen.later(2, () => { if (player.getForceMovement() === slide) player.setForceMovement(null); });
    }
    passes(from, to) { return canStep(this.ground, from[0], from[1], to[0] - from[0], to[1] - from[1]); }
    breaks(at) { return this.place.breaks(at); }
    falls(holes) { return this.place.falls(holes); }
    strikes(anim, shot) {
      let long = 1;
      for (const player of this.here()) {
        player.getMovementQueue().reset(); player.setMobileInteraction(this.npc);
        if (anim >= 0) player.performAnimation(new Animation(anim));
        if (shot >= 0) { new Projectile(Projectile.centreOf(player), Projectile.centreOf(this.npc), this.npc, shot, 30, 75, 90, 255, this.place).withAngle(24).sendProjectile(); long = 3; }
      }
      return long;
    }
    flows(from, id) { if (id >= 0) new Projectile(this.place.spot(...from), Projectile.centreOf(this.npc), this.npc, id, 0, 50, 8, 84, this.place).withAngle(20).sendProjectile(); }
    /** The game turns a graphic with whom it is on, so the boss turns with its beam. */
    ray(id, from, to) {
      const { npc } = this, turn = (deg) => Math.round(((-90 - deg) * 2048) / 360) & 2047;
      npc.setMobileInteraction(null); npc.setFaceAngle(turn(to), false);
      this.beam = this.now; this.after(2, () => { if (this.now - this.beam >= 2) npc.setFaceAngle(null); });
      this.graphic("boss", id);
    }
    become(npc) { if (npc < 0 || npc === this.form) return; this.form = npc; this.npc.setNpcTransformationId(npc); }
    cast(id, to) { const spell = this.def.spells.get(id), player = this.people.get(to); return spell && player ? spells.cast(spell, this.npc, player) : null; }

    // ---------------------------------------------------------------- between phases
    /** Everyone stops where they are, and hits on their way are lost: nobody is hurt meanwhile, on either side. */
    still() {
      this.hunt = null; this.path = []; this.slowed.clear(); this.hands(true);
      this.npc.setMobileInteraction(null); this.npc.getMovementQueue().reset(); this.npc.getCombat().getHitQueue().clearIncoming();
      for (const player of this.here()) { player.getCombat().getHitQueue().clearIncoming(); player.getCombat().reset(); }
      for (const { npc } of this.others.values()) { npc.getCombat().reset(); npc.getCombat().getHitQueue().clearIncoming(); }
      if (this.shaken) this.shaken = this.now;
    }
    scene(id) {
      const film = this.def.scenes.get(id); if (!film) return 0;
      this.still();
      const wait = this.black ? 0 : scenes.LEAD;
      if (wait) for (const player of this.here()) screen.fade(player, true, wait);
      this.lead = { film, at: this.now + wait };
      if (!wait) this.roll();
      return wait + scenes.SETTLE + film.length + 1;
    }
    roll() {
      const { film } = this.lead; this.lead = null; this.black = true;
      const shows = [];
      this.film = { shows, until: this.now + scenes.SETTLE + film.length };
      for (const player of this.here()) {
        const back = this.place.from(player.getLocation());
        shows.push(new scenes.Show(film, player, this.outside, (dark, gone) => {
          if (gone) { this.drop(player); return; }
          if (this.over) return;
          screen.hold(player);
          this.place.bring(player, back, this.outside);
          player.getPacketSender().sendCameraReset();
          if (!dark) screen.fade(player, true, 0.1);
        }));
      }
    }
    cut() { const { film } = this; for (const show of film.shows) show.end(null); this.film = null; this.black = true; }
    arena(id, stand, fade, npc) {
      const to = this.def.arenas.get(id)?.(); if (!to) return null;
      this.still();
      const go = () => {
        this.swap = null;
        this.place.lay(to);
        if (npc !== undefined && npc !== null) this.become(npc);
        if (!stand) { this.npc.telejump(this.place.spot(...to.boss)); this.at = [...to.boss]; } else this.npc.telejump(this.place.spot(...this.at));
        let i = 0;
        for (const player of this.here()) { const at = this.place.from(player.getLocation()); player.moveTo(this.place.spot(...(stand ? this.place.open(at) : this.entrance(to.player, i)))); i++; }
        for (const one of this.others.values()) one.npc.telejump(this.place.spot(...this.place.open(this.place.from(one.npc.getLocation()))));
      };
      if (fade && !this.black) {
        for (const player of this.here()) screen.fade(player, true, FADE);
        this.swap = true; this.black = true; this.after(FADE, go);
        return { ticks: 2 * FADE, home: stand ? this.room.at : to.boss };
      }
      go();
      return { ticks: 1, home: stand ? this.room.at : to.boss };
    }

    // ---------------------------------------------------------------- the end
    /** The boss of this room is dead. */
    won() {
      this.fight = null; const old = this.npc; if (old.isRegistered()) api.removeNpc(old);
      this.bar_();
      if (this.number + 1 < this.def.rooms.length) {
        this.tell("The way on opens.");
        this.after(REST - FADE, () => { this.black = true; for (const player of this.here()) { screen.hold(player); screen.fade(player, true, FADE); } });
        this.after(REST, () => {
          this.number++; this.place.lay(this.room.stage);
          if (this.def.death === "waits") for (const player of this.fallen) if (alive(player) && !player.getCombat().getTarget() && free(this.def, player)) { this.people.set(`p${++this.count}`, player); inside.set(player, this); screen.hold(player); screen.fade(player, true, 0.1); }
          this.fallen.clear(); this.begin();
        });
        return;
      }
      this.tell(`You have beaten ${this.def.name}!`);
      this.after(REST, () => this.finish(true));
    }
    bar_() { for (const player of this.everyone()) if (player.studioBar) { player.studioBar = false; if (player.isRegistered()) api.emitCustomEvent("boss-hud:hide", { player }); } }
    /** Everybody out, with what they earned. */
    finish(won) {
      const people = this.everyone();
      for (const player of people) { const living = alive(player); this.out(player); if (won && living) this.reward(player); }
      if (won) for (const player of this.fallen) if (alive(player) && this.def.death === "waits" && !player.getPrivateArea()) this.reward(player);
      this.close();
    }
    reward(player) {
      for (const { item, least, most, oneIn } of this.def.rewards) {
        if (Math.random() * oneIn >= 1) continue;
        player.getInventory().forceAdd(player, new core.Item(item, least + Math.floor(Math.random() * (most - least + 1))));
      }
    }
    /** Takes one player out, as the command does. */
    out(player) {
      if (!this.people.size || inside.get(player) !== this) return;
      this.drop(player);
      if (!alive(player) || player.getPrivateArea() !== this.place) { const show = this.film?.shows.find((x) => x.player === player); if (!show) return; show.end("left"); }
      player.getMovementQueue().reset(); player.getCombat().reset();
      player.moveTo(new Location(...this.outside));
      if (player.getPrivateArea()) player.getPrivateArea().leave(player, false);
    }
    /** They went by a teleport, a death, or by leaving the game. */
    left(player, logout) {
      if (inside.get(player) !== this) return;
      if (!logout && player.studioFell === this) this.fallen.add(player);
      this.drop(player);
    }
    drop(player) {
      if (inside.get(player) === this) inside.delete(player);
      for (const [id, one] of this.people) if (one === player) this.people.delete(id);
      player.studioFell = null;
      screen.free(player); player.setWalkOnly(SLOW, false);
      if (player.isRegistered()) { if (player.studioBar) api.emitCustomEvent("boss-hud:hide", { player }); if (this.shaken) { screen.shake(player, 0); player.getPacketSender().sendCameraReset(); } if (this.black) screen.clear(player); }
      player.studioBar = false;
    }
    close() {
      if (this.over) return;
      this.over = true;
      try { this.fight?.end(); } catch { /* It ends all the same. */ }
      for (const player of this.everyone()) this.out(player);
      this.place.kept = false;
      if (!this.place.isDestroyed()) this.place.destroy();
    }
  }
  // The rules call it `place`; here that is where the fight is.
  Run.prototype.host = function host() {
    const run = this, names = ["blocked", "players", "boss", "anim", "face", "say", "tell", "graphic", "shoot", "reach", "chase", "sound", "protect", "floor", "unfloor", "pool", "hurt", "moveBoss", "sees", "hurtBoss", "warp", "hide", "hold", "drain", "guard", "heal", "spawn", "where", "alive", "move", "remove", "clear", "shake", "prayersOff", "push", "passes", "breaks", "falls", "strikes", "flows", "ray", "scene", "arena", "become", "cast"];
    return { get size() { return run.size; }, place: (...args) => run.put_(...args), ...Object.fromEntries(names.map((name) => [name, (...args) => run[name](...args)])) };
  };

  // -------------------------------------------------------------------- hits, deaths and drops
  const bossOf = (npc) => (npc?.studioBoss && !npc.studioBoss.over && npc.studioBoss.npc === npc ? npc.studioBoss : null);
  const none = (hit) => { for (const part of hit.getHits()) part.setDamage(0); hit.updateTotalDamage(); };
  // As it is thrown, so that a hit that does nothing gives no experience.
  api.onPlayerDealtDamage(({ target, hit }) => { const run = bossOf(target), style = run && styleOf(hit); if (run && (run.safe || run.hidden || (style && !run.takes[style]))) none(hit); });
  api.onNpcHitModify(({ npc, hit }) => {
    const run = bossOf(npc), by = hit.getAttacker?.(), style = run && styleOf(hit);
    if (!run?.fight) return;
    if (run.safe || run.hidden || run.held) { none(hit); return; }
    const parts = hit.getHits(), total = hit.getTotalDamage(), id = by?.isPlayer?.() ? run.idOf(by.getAsPlayer()) : null;
    let left = total > 0 ? run.fight.absorb(Math.floor((total * (style ? run.takes[style] : 100)) / 100), id) : 0;
    if (left !== total) { for (const part of parts) { const now = Math.min(part.getDamage(), left); part.setDamage(now); left -= now; } hit.updateTotalDamage(); }
    if (style) run.fight.struck(style);
  });
  // An ending that the boss itself plays is still to come: until then it keeps its last hitpoint, whatever hits it.
  api.onNpcBeforeDeath((event) => {
    const run = bossOf(event.npc); if (!run?.fight || run.ends) return;
    run.low = true;
    const spared = run.fight.spare(1) === 0 || run.fight.rest > 0;
    run.low = false;
    if (spared) { event.preventDeath = true; event.npc.setHitpoints(1); }
  });
  // What there is to win is the fight's own.
  api.onCustomEvent("npc-drops:claim", (claim) => { if (claim.npc?.studioFight) claim.handled = true; });
  const safe = (player) => inside.get(player)?.def.safe === true;
  api.onShouldDropItemsOnDeath((event) => { if (safe(event.player)) event.shouldDrop = false; });
  api.onPlayerDeath((event) => {
    const run = inside.get(event.player); if (!run) return;
    event.player.studioFell = run;
    if (!run.def.safe) return;
    event.handled = true;
    event.player.moveTo(new Location(...run.outside));
  });
  api.onCustomEvent("gravestones:grave-location", (request) => { const run = inside.get(request.player); if (run) request.tile = { x: run.outside[0], y: run.outside[1], z: run.outside[2] }; });
  api.onServerShutdown(() => { for (const [player] of [...inside]) player.getPrivateArea()?.leave(player, true); });

  // -------------------------------------------------------------------- ways in
  const lobbies = new Map();
  const named = (player) => String(player.getUsername());
  /** Whoever waited may have gone where no teleport leads out of since, so everybody is asked again. */
  function start(def, players) {
    const ready = players.filter((player) => player.isRegistered() && free(def, player));
    if (ready.length) new Run(def, ready);
  }
  /** Whether a player may be taken out of where they are now, by the same rules as any teleport. They are told when not. */
  const free = (def, player) => {
    if (inside.has(player) || scenes.busy(player) || player.getPrivateArea()) { player.sendMessage("You cannot go in now."); return false; }
    return core.TeleportHandler.checkReqs(player, new Location(def.exit.x, def.exit.y, def.exit.plane));
  };
  /** Alone it begins at once. For several, others can join for a while. */
  function enter(def, player, into = null) {
    if (!free(def, player)) return;
    for (const lobby of lobbies.values()) if (lobby.players.includes(player)) { player.sendMessage("It is about to begin."); return; }
    if (into) {
      if (into.players.length >= def.party) { player.sendMessage("They are with as many as can go in."); return; }
      into.players.push(player);
      for (const one of into.players) one.sendMessage(`${named(player)} joins. ${into.players.length} of ${def.party}.`);
      return;
    }
    if (def.party < 2) { new Run(def, [player]); return; }
    const lobby = { def, players: [player] };
    lobbies.set(player, lobby);
    player.sendMessage(`${def.name} begins in ${Math.round(WAIT * 0.6)} seconds. Others can join with ::${def.command} ${named(player).replaceAll(" ", "_")}${def.door ? ", or where you went in" : ""}.`);
    screen.later(WAIT, () => { lobbies.delete(player); start(def, lobby.players); });
  }
  const plainName = (name) => name.toLowerCase().replace(/[_\s]+/g, " ").trim();

  /** `said`: the pack's own row of it, which `::studio` lists. */
  function register(def, said) {
    command([def, said], "command", ({ player, parts }) => {
      const run = inside.get(player);
      if (run) { if (run.def === def && !run.held && !run.black) run.out(player); return; }
      const who = plainName(parts.slice(1).join(" "));
      const lobby = who ? [...lobbies.values()].find((x) => x.def === def && plainName(named(x.players[0])) === who) : null;
      if (who && !lobby) { player.sendMessage("Nobody of that name is about to go in."); return; }
      enter(def, player, lobby);
    }, undefined, `Go into ${def.name}, or out of it.`);
    if (!def.door) return;
    const { door } = def, at = (o) => o.x === door.x && o.y === door.y && o.z === door.plane;
    api.onServerStartup(() => core.ObjectManager.register(new core.GameObject(door.loc, new Location(door.x, door.y, door.plane), 10, door.turn & 3, null), true));
    api.onBeforeObjectInteraction((event) => {
      if (event.handled || event.objectId !== door.loc || !at(event.location) || String(event.option ?? "").toLowerCase() !== door.option.toLowerCase()) return;
      event.handled = true;
      const lobby = [...lobbies.values()].find((x) => x.def === def && x.players[0].isRegistered() && x.players[0].getLocation().isWithinDistance(event.player.getLocation(), NEAR));
      enter(def, event.player, lobby ?? null);
    });
  }
  return { register, inside };
}

module.exports = { fightsOf };
