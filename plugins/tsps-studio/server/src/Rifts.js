"use strict";

/**
 * The ways out of the Emberdeep. Rings of old stone lie cold all over it; three at a time have a rift in them, each for
 * ten minutes, and as one closes another opens somewhere else. One of the three is always well inside. Each leads to one
 * town, and everyone below hears where they open. Stepping through takes time in the open, and a hit stops it.
 */
const OPEN_AT_ONCE = 3;
const LIFE_TICKS = 1000;
/** A tenth of its life before the end, those near it are warned. */
const WARNING_TICKS = 100;
/** "Well inside" is at least this level. */
const INNER_LEVEL = 25;
const LEAVE_TICKS = 16;
/** Nobody starts on the way out within this many ticks of being hit. */
const CALM_TICKS = 8;
/** The home teleport's drawing of a circle: long, and anyone near can see what it means. */
const LEAVING = [[0, 4847, 800], [6, 4850, null], [9, 4853, 802], [12, 4855, 803]];
const GRAPHIC = 1039;
const MINUTE = 100;

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const minutes = (ticks) => { const left = Math.max(1, Math.round(ticks / MINUTE)); return `${left} minute${left === 1 ? "" : "s"}`; };
/** What a deeper way out is worth: 1 at the rim to one and a half in the middle. */
const worthOf = (ring) => 1 + 0.5 * (ring.level - 1) / 49;

function attach(ground, embers) {
  const { api, core, rules: { rifts: rings, gates, locs } } = ground;
  /** Ring -> { gate, ends, warned }. */
  const open = new Map();
  const leaving = new WeakSet();
  let clock = 0;
  const ringAt = (at) => rings.findIndex((ring) => ring.x - 1 === at.x && ring.y - 1 === at.y);

  /** Which ring opens next: never one that is open or has just closed, and an inner one if no other is. */
  function next(closed) {
    const free = rings.map((_, index) => index).filter((index) => !open.has(index) && index !== closed);
    const deep = free.filter((index) => rings[index].level >= INNER_LEVEL);
    return pick([...open.keys()].some((index) => rings[index].level >= INNER_LEVEL) || !deep.length ? free : deep);
  }
  function start(index, ticks) {
    if (index === undefined) return;
    const ring = rings[index];
    const taken = new Set([...open.values()].map(({ gate }) => gate.town));
    const others = gates.filter(({ town }) => !taken.has(town));
    const gate = pick(others.length ? others : gates);
    open.set(index, { gate, ends: clock + ticks, warned: false });
    ground.swap(locs["cold-rift"], locs.rift, ring.x - 1, ring.y - 1);
    ground.flash(GRAPHIC, ring.x, ring.y);
    ground.tellAll(`A rift opens in ${ring.hall}. It leads to ${gate.town}.`);
  }
  function close(index) {
    const ring = rings[index];
    open.delete(index);
    ground.swap(locs.rift, locs["cold-rift"], ring.x - 1, ring.y - 1);
    ground.flash(GRAPHIC, ring.x, ring.y);
    ground.tellAll(`The rift in ${ring.hall} closes.`);
  }
  function tick() {
    clock++;
    for (const [index, rift] of [...open]) {
      if (clock >= rift.ends) {
        close(index);
        start(next(index), LIFE_TICKS);
      } else if (!rift.warned && rift.ends - clock <= WARNING_TICKS) {
        rift.warned = true;
        const at = new core.Location(rings[index].x, rings[index].y, 0);
        for (const player of ground.players()) if (player.getLocation().isWithinDistance(at, 20)) player.sendMessage("The rift flickers. It will close soon.");
      }
    }
  }
  /** Where the ways out are now. */
  function tell(player) {
    for (const [index, rift] of [...open].sort((a, b) => a[1].ends - b[1].ends)) player.sendMessage(`Rift in ${rings[index].hall}, to ${rift.gate.town}: about ${minutes(rift.ends - clock)} left.`);
  }

  function look({ player, location }) {
    const index = ringAt(location);
    const rift = open.get(index);
    if (!rift) return false;
    player.sendMessage(`Through it you see ${rift.gate.town}. It will close in about ${minutes(rift.ends - clock)}.`);
    if (embers.pays) player.sendMessage(`Embers carried out here are worth ${worthOf(rings[index]).toFixed(1)} times as much.`);
    return true;
  }
  function lookCold({ player, location }) {
    if (ringAt(location) < 0) return false;
    player.sendMessage("The stones are cold. A rift may open here in time.");
    tell(player);
    return true;
  }
  function leave({ player, location }) {
    const index = ringAt(location);
    const rift = open.get(index);
    if (!rift) return false;
    if (leaving.has(player)) return true;
    if (player.getCombat().ticksSinceAttacked() < CALM_TICKS) {
      player.sendMessage("You can't step into the rift while you are being attacked.");
      return true;
    }
    player.getCombat().reset();
    player.getMovementQueue().reset();
    const from = player.getLocation().clone();
    leaving.add(player);
    player.sendMessage("The rift takes hold of you. Stand still.");
    let gone = 0;
    const end = (task, message) => {
      leaving.delete(player);
      task.stop();
      if (!message) return;
      player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
      player.sendMessage(message);
    };
    const step = (task) => {
      if (ground.gone(player)) return end(task);
      if (player.getCombat().ticksSinceAttacked() <= gone) return end(task, "The blow tears you out of the rift's hold.");
      if (!player.getLocation().equals(from) || player.getCombat().getTarget()) return end(task, "You step away from the rift.");
      if (open.get(index) !== rift) return end(task, "The rift closes before you are through.");
      if (gone >= LEAVE_TICKS) {
        end(task);
        embers.carryOut(player, worthOf(rings[index]));
        player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
        player.moveTo(ground.freeTileNear(rift.gate.above[0] + 1, rift.gate.above[1] - 2, 1));
        return undefined;
      }
      const stage = LEAVING.find(([at]) => at === gone);
      if (stage) {
        player.performAnimation(new core.Animation(stage[1], core.Priority.HIGH));
        if (stage[2]) player.performGraphic(new core.Graphic(stage[2]));
      }
      gone++;
      return undefined;
    };
    // The world's own task, so that one who dies or leaves is let go of too.
    ground.task(1, null, step);
    return true;
  }

  api.onServerStartup(() => {
    // They start a third of a life apart, so that one of them moves every few minutes.
    for (let n = 1; n <= OPEN_AT_ONCE; n++) start(next(-1), Math.round(LIFE_TICKS * n / OPEN_AT_ONCE));
    ground.task(1, null, tick);
  });
  return { tell, look, lookCold, leave, open, rings, tick, next, close, start };
}

module.exports = { attach, OPEN_AT_ONCE, INNER_LEVEL };
