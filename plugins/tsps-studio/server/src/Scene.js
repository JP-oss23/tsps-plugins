"use strict";
const { WAYS, whereabouts } = require("./Stage");
const { TICK } = require("./Screen");

/**
 * Plays the Studio's cutscenes. Everyone who watches has a place of their own and is in it themselves as the player of the
 * scene, so nobody else's scene shows. Whatever ends it, all is given back: the camera, the light and their hands.
 */
/** Ticks in the dark for the place to be drawn before the scene begins. */
const SETTLE = 2;
/** Ticks it takes to go dark before a scene and to grow light after it. */
const LEAD = 2;
/** A creature of the game that is not drawn: what a player is while the scene has them out of sight. */
const UNSEEN = 716;
const EASE = "ease_in_out_sine";

function scenesOf(api, { Place }, screen) {
  const { core } = api;
  const { Animation, Graphic, World } = core;
  const watching = new Map();

  class Show {
    /** `done(dark, gone)`: it is over, and whether the scene ended in the dark. `gone`: "left" or "logout" when the player went away before that. */
    constructor(scene, player, outside, done) {
      this.scene = scene; this.player = player; this.done = done;
      this.at = -SETTLE; this.next = 0; this.dark = true; this.over = false; this.camera = false;
      this.walks = new Map(); this.repeats = []; this.actors = new Map(); this.quiet = -1; this.still = -1; this.ways = new Map();
      this.objects = new Map();
      this.place = new Place(scene.name, [scene.stage], (_, logout) => this.end(logout ? "logout" : "left"));
      this.place.lay(scene.stage);
      const own = scene.cast.find((actor) => actor.who === "player");
      watching.set(player, this);
      screen.hold(player);
      screen.film(player, true);
      this.place.bring(player, own ? own.at : scene.cast[0]?.at ?? [0, 0], outside);
      this.place.free();
      for (const actor of scene.cast) {
        if (actor.who === "player") { if (actor === own) this.actors.set(actor.id, player); continue; }
        if (actor.who < 0) continue;
        const spot = this.place.spot(...actor.at);
        const npc = api.spawnNpc({ id: actor.who, x: spot.getX(), y: spot.getY(), z: spot.getZ(), wanderRadius: 0 });
        if (!npc) continue;
        npc.studioScene = true;
        npc.__skipDefaultRespawn = true;
        this.place.add(npc);
        npc.setScriptedMovement(true);
        npc.setUntargetable(true);
        npc.setTakesNoDamage(true);
        npc.setVisible(actor.shown);
        this.actors.set(actor.id, npc);
      }
      this.sight(!!own && own.shown);
    }
    /** Whether the player themselves is seen. */
    sight(on) { this.player.setNpcTransformationId(on ? -1 : UNSEEN); this.player.getUpdateFlag().flag(core.Flag.APPEARANCE); }
    who(id) { const one = this.actors.get(id); return one && (one === this.player || one.isRegistered()) ? one : null; }
    /** One tick. Answers false once it is over. */
    step() {
      if (this.over) return false;
      const { scene, player } = this;
      if (player.getHitpoints() <= 0 || player.getPrivateArea() !== this.place) { this.end("left"); return false; }
      const now = this.at++;
      if (now < 0) return true;
      if (now === 0) {
        // The camera follows the player until the scene sets it; nobody is seen coming in.
        for (const actor of scene.cast) this.turn(actor.id, WAYS[actor.way] ?? WAYS[4]);
        const first = scene.cues.find((cue) => cue.kind === "fade" && cue.at < 1);
        if (!first) { screen.fade(player, false, 1); this.dark = false; }
      }
      while (this.next < scene.cues.length && Math.floor(scene.cues[this.next].at) <= now) this.play(scene.cues[this.next++], now);
      for (const [id, walk] of this.walks) this.walk(id, walk);
      for (const one of this.repeats) if (one.left > 0 && now >= one.at) { one.left--; one.at += one.long; this.who(one.who)?.performAnimation(new Animation(one.anim)); }
      for (const [id, to] of this.ways) this.look(id, to);
      if (this.quiet >= 0 && now >= this.quiet) { this.quiet = -1; player.getPacketSender().sendInterfaceRemoval(); }
      if (this.still >= 0 && now >= this.still) { this.still = -1; screen.shake(player, 0); }
      if (now >= scene.length) { this.end(null); return false; }
      return true;
    }
    turn(id, [, dx, dy]) {
      const one = this.who(id); if (!one) return;
      const at = one.getLocation(), to = at.transform(dx * 5, dy * 5);
      one.setMobileInteraction(null);
      if (one === this.player) one.setPositionToFace(to); else one.holdFaceTile(to);
    }
    look(id, to) { const one = this.who(id), other = this.who(to); if (one && other) { if (one !== this.player) one.holdFaceTile(null); one.setMobileInteraction(other); } }
    walk(id, walk) {
      const one = this.who(id), steps = walk.run ? 2 : 1, went = walk.path.splice(0, steps);
      if (!one || !went.length) { this.walks.delete(id); if (one === this.player) one.getMovementQueue().setScriptedRun(false); else one?.setMovementSteps(1); return; }
      const queue = one.getMovementQueue();
      queue.reset();
      if (one === this.player) queue.setScriptedRun(went.length > 1); else one.setMovementSteps(went.length);
      for (const at of went) queue.addCheckpoint(this.place.spot(...at));
    }
    play(cue, now) {
      const { player, place } = this, sender = player.getPacketSender(), one = cue.who ? this.who(cue.who) : null;
      switch (cue.kind) {
        case "walk":
          if (!cue.keep) { this.ways.delete(cue.who); if (one) { one.setMobileInteraction(null); if (one !== player) one.holdFaceTile(null); } }
          this.walks.set(cue.who, { path: cue.path.map((at) => [...at]), run: cue.run });
          break;
        case "anim": {
          one?.performAnimation(new Animation(cue.anim));
          const times = Math.max(1, cue.times || 1);
          this.repeats = this.repeats.filter((x) => x.who !== cue.who);
          if (times > 1 && cue.cycles > 0) { const long = Math.max(1, Math.round(cue.cycles / TICK)); this.repeats.push({ who: cue.who, anim: cue.anim, left: times - 1, long, at: now + long }); }
          break;
        }
        case "face": if (cue.to && cue.to !== cue.who) this.ways.set(cue.who, cue.to); else { this.ways.delete(cue.who); if (!cue.to) this.turn(cue.who, WAYS[cue.way] ?? WAYS[4]); } break;
        case "say": one?.forceChat(cue.text); break;
        case "talk": {
          const actor = this.scene.cast.find((x) => x.id === cue.who);
          if (one === player) new core.PlayerDialogue(0, cue.text).sendHeld(player);
          else if (one) new core.NpcDialogue(0, one.getId(), cue.text, actor.name).sendHeld(player);
          else core.StatementDialogue.send(player, cue.text, false);
          this.quiet = now + Math.max(1, cue.for);
          break;
        }
        case "graphic": one?.performGraphic(Graphic.atHeight(cue.graphic, cue.height)); break;
        case "show": case "hide": { const on = cue.kind === "show"; if (one === player) this.sight(on); else one?.setVisible(on); break; }
        case "camera": this.film(cue); break;
        case "follow": this.camera = false; if (!one || one === player) sender.sendCameraReset(); else sender.sendCameraTarget({ npc: one.getIndex() }); break;
        case "fade": screen.fade(player, cue.out, cue.for); this.dark = cue.out; break;
        case "object": {
          const at = cue.tile, id = `${at}/${cue.shape}`, turn = Number(cue.turn) & 3;
          if (this.objects.has(id)) { place.clear(this.objects.get(id)); this.objects.delete(id); }
          if (cue.loc < 0) { const own = place.getTemplateObject(place.spot(...at), cue.shape); if (own) core.ObjectManager.deregister(own, true); break; }
          const made = place.place(cue.loc, at, cue.shape, turn, true);
          this.objects.set(id, made);
          if (cue.anim >= 0 && place.thing(made)) screen.later(1, () => { if (!this.over && place.thing(made)) sender.sendObjectAnimation(place.thing(made), new Animation(cue.anim)); });
          break;
        }
        case "shake": screen.shake(player, cue.force); this.still = now + Math.max(1, cue.for); break;
        case "sound": sender.sendSoundEffect(cue.sound, 1, 0, 10); break;
        case "message": player.sendMessage(cue.text); break;
        default: break;
      }
    }
    film({ from, look, glide }) {
      const sender = this.player.getPacketSender(), spot = ([x, y]) => this.place.spot(Math.floor(x), Math.floor(y)), high = (z) => Math.max(-32768, Math.min(32767, Math.round(z)));
      const way = this.camera && glide > 0 ? { cycles: Math.max(1, Math.round(glide * TICK)), easing: EASE } : { rate: 100, rate2: 100 };
      const a = spot(from), b = spot(look);
      sender.sendCameraMoveTo(a.getX(), a.getY(), high(from[2]), way);
      sender.sendCameraLookAt(b.getX(), b.getY(), high(look[2]), way);
      this.camera = true;
    }
    /** Gives everything back, once, whatever ended it. */
    end(gone) {
      if (this.over) return;
      this.over = true;
      const { player } = this, sender = player.getPacketSender();
      if (watching.get(player) === this) watching.delete(player);
      if (player.isRegistered() && gone !== "logout") {
        player.getMovementQueue().reset();
        screen.shake(player, 0);
        sender.sendCameraReset();
        screen.film(player, false);
        if (this.quiet >= 0) sender.sendInterfaceRemoval();
        player.setMobileInteraction(null);
        if (gone) screen.clear(player);
      }
      player.getMovementQueue().setScriptedRun(false);
      this.sight(true);
      screen.free(player);
      this.done(this.dark, gone);
      if (!this.place.isDestroyed()) this.place.destroy();
    }
  }

  /** Whether something else has the player: a death, a teleport, a trade. */
  const busy = (player) => watching.has(player) || screen.held(player) || player.getHitpoints() <= 0 || player.isDyingReturn?.() || player.isTeleportingReturn?.() || player.getStatus() === core.PlayerStatus.TRADING;
  /** For one player on their own: from where they are, and back there, or to the scene's own way out. */
  function show(scene, player) {
    if (busy(player)) return false;
    const back = whereabouts(core, player), to = scene.exit ? [scene.exit.x, scene.exit.y, scene.exit.plane] : back;
    if (player.getPrivateArea() || !core.TeleportHandler.checkReqs(player, new core.Location(...to))) return false;
    const from = player.getTeleportSerial?.();
    screen.hold(player);
    screen.fade(player, true, LEAD);
    screen.later(LEAD, () => {
      if (!player.isRegistered()) return;
      if (player.getHitpoints() <= 0 || player.getTeleportSerial?.() !== from) { screen.free(player); screen.clear(player); return; }
      const film = new Show(scene, player, to, (dark, gone) => {
        if (gone) return;
        player.moveTo(new core.Location(...to));
        if (player.getPrivateArea() === film.place) film.place.leave(player, false);
        player.getPacketSender().sendCameraReset();
        screen.fade(player, false, LEAD);
      });
      screen.every(() => film.step());
    });
    return true;
  }
  api.onServerShutdown(() => { for (const [player, film] of [...watching]) film.place.leave(player, true); });
  return { Show, show, busy, SETTLE, LEAD, World };
}

module.exports = { scenesOf };
