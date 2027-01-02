"use strict";
const Embers = require("./Embers");
const Rifts = require("./Rifts");

/**
 * The Emberdeep: the wilderness under a world. Its map, its halls and what lives there come in the pack (`below.json`);
 * the rules are here, and a pack can only fill them in.
 *
 * - Every tile is PvP ground, level 1 at the portals to 50 in the middle. Lantern Hold is safe.
 * - The portals in the towns lead in and never out, and nothing teleports out. The ways out are the rifts (Rifts.js).
 * - What is earned there are living embers, which only count once carried out (Embers.js).
 * - Eight lairs lie one level further down, each with a mouth to go in by and a crack to slip out of.
 */
const SOURCE = "tsps-studio-below";
const KNOWS = "tsps-studio:knows-the-deep";
const TOP_LEVEL = 50;
const SQUARE = 64;
const NO_TELEPORT = "The rock is too deep for magic to reach through. Only a rift leads out of the Emberdeep.";
/** pvp_icons: the two lines under the skull. The client's own script works them out from the game's Wilderness, which this is not. */
const LEVEL_TEXT = (90 << 16) | 50;
const RANGE_TEXT = (90 << 16) | 49;
/** The skull comes a few ticks after a player does, and would wipe what is written before. */
const SKULL_TICKS = 5;
const PORTAL = { animation: 3864, graphic: 1039, ticks: 3 };
const HUM_TICKS = 8;
const CLIMB = 828;
const SQUEEZE = 844;
const CALM_TICKS = 8;
/** Lantern Hold's bankers, by the fountain: creature, tiles from the middle. */
const BANKERS = [[1618, -6, -5], [2897, 6, -5]];

const clamp = (value) => Math.max(0, Math.min(1, value));
const ease = (value) => { const v = clamp(value); return v * v * (3 - 2 * v); };

/** What all of its parts work with. */
function groundOf(api, rules) {
  const { core } = api;
  const { x0, y0, x1, y1 } = rules.squares;
  const all = [x0 * SQUARE, y0 * SQUARE, x1 * SQUARE + SQUARE - 1, y1 * SQUARE + SQUARE - 1];
  const within = ([a, b, c, d], x, y) => x >= a && y >= b && x <= c && y <= d;
  const lairAt = (x, y) => rules.lairs.find(({ box }) => within(box, x, y)) ?? null;
  const insideAt = (x, y) => within(all, x, y) || lairAt(x, y) !== null;
  const ground = {
    api, core, rules, lairAt, insideAt, area: null,
    boxes: [all, ...rules.lairs.map(({ box }) => box)],
    inside: (at) => !!at && insideAt(at.getX(), at.getY()),
    inHold: (at) => Math.hypot(at.getX() - rules.hold.x, at.getY() - rules.hold.y) <= rules.hold.r,
    players: () => ground.area?.getPlayers() ?? [],
    /** 50 in the calm middle, falling to 1 at the rim: the Studio draws its map with the same line. A lair has one level throughout. */
    levelAt(x, y) {
      const lair = lairAt(x, y);
      if (lair) return lair.level;
      const out = Math.hypot((x - rules.middle[0]) / rules.reach[0], (y - rules.middle[1]) / rules.reach[1]);
      const way = (out - rules.calm) / (1 - rules.calm);
      return Math.max(1, Math.min(TOP_LEVEL, Math.round(1 + (TOP_LEVEL - 1) * (1 - ease(way) * 0.35 - clamp(way) * 0.65))));
    },
    task(ticks, owner, action, atOnce = false) {
      const task = new (class extends core.Task {
        constructor() { if (owner) super(Math.max(1, ticks), owner, atOnce); else super(Math.max(1, ticks), atOnce); }
        execute() { action(this); }
      })();
      core.TaskManager.submit(task);
      return task;
    },
    later: (ticks, action, owner = null) => ground.task(ticks, owner, (task) => { task.stop(); action(); }),
    gone: (player) => player.isRegistered?.() === false || player.isDyingReturn?.() === true,
    /** A tile near one that can be stood on, picked at random. */
    freeTileNear(x, y, reach) {
      const free = [];
      for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) {
        const tile = new core.Location(x + a, y + b, 0);
        if (!core.RegionManager.blocked(tile, null)) free.push(tile);
      }
      return free.length ? free[Math.floor(Math.random() * free.length)] : new core.Location(x, y, 0);
    },
    /** Puts an object of ours in a map object's place, or the map's own back. */
    swap(from, to, x, y) {
      const tile = new core.Location(x, y, 0);
      const old = core.MapObjects.get(from, tile, null);
      if (old) {
        core.MapObjects.remove(old);
        core.ObjectManager.deregister(old, false);
      }
      core.ObjectManager.register(new core.GameObject(to, tile, 10, 0, null), true);
    },
    flash(id, x, y) {
      const at = new core.Location(x, y, 0);
      for (const player of ground.players()) if (player.getLocation().isWithinDistance(at, 15)) player.getPacketSender().sendGraphic(new core.Graphic(id, 0, 0), at);
    },
    tellAll(text) { for (const player of ground.players()) player.sendMessage(text); },
  };
  return ground;
}

/** The world's lists of where players may fight, where several may fight one, and where nobody may. */
function openZones(core, zones) {
  const lists = core.WorldDefinition.WORLD_ZONE_BOUNDARIES;
  for (const { minX, minY, maxX, maxY, tags } of zones) for (const tag of tags) {
    if (tag !== "pvp" && tag !== "safe" && tag !== "multi-combat") continue;
    const list = lists[tag];
    if (list.some((one) => one.getX() === minX && one.getX2() === maxX && one.getY() === minY && one.getY2() === maxY)) continue;
    list.push(new core.Boundary(minX, maxX, minY, maxY, 0));
  }
}

/** Somebody has one area at a time, so this one runs the Wilderness plugin's own rules first. */
function areaOf(ground, embers) {
  const { api, core } = ground;
  let found = null;
  const rules = () => {
    if (!found) {
      const request = { rules: null };
      api.emitCustomEvent("wilderness:rules", request);
      found = request.rules;
    }
    return found;
  };
  const shown = new WeakMap();
  const cameIn = new WeakMap();
  const showLevel = (player) => {
    const level = player.getWildernessLevel();
    // Lantern Hold has none.
    if (level < 1) return release(player);
    const combat = player.getSkillManager().getCombatLevel();
    const state = level * 256 + combat;
    if (shown.get(player) === state || core.World.getProcessCycle() - (cameIn.get(player) ?? 0) < SKULL_TICKS) return;
    shown.set(player, state);
    player.getPacketSender().sendString(`Level: ${level}`, LEVEL_TEXT, true);
    player.getPacketSender().sendString(`${Math.max(3, combat - level)}-${Math.min(126, combat + level)}`, RANGE_TEXT, true);
  };
  /** Lets the client's own script write the two lines again. */
  const release = (player) => {
    if (!shown.delete(player)) return;
    for (const line of [LEVEL_TEXT, RANGE_TEXT]) player.getPacketSender().sendString("", line, false);
  };
  return new (class StudioBelow extends core.Area {
    constructor() { super(ground.boxes.map(([minX, minY, maxX, maxY]) => new core.Boundary(minX, maxX, minY, maxY, 0))); }
    process(mobile) {
      rules()?.process(mobile);
      if (!mobile.isPlayer()) return;
      showLevel(mobile.getAsPlayer());
      embers.tick(mobile.getAsPlayer());
    }
    postEnter(mobile) {
      rules()?.postEnter(mobile);
      if (!mobile.isPlayer()) return;
      shown.delete(mobile.getAsPlayer());
      cameIn.set(mobile.getAsPlayer(), core.World.getProcessCycle());
    }
    postLeave(mobile, logout) {
      rules()?.postLeave(mobile, logout);
      if (!mobile.isPlayer()) return;
      if (!logout) release(mobile.getAsPlayer());
      embers.left(mobile.getAsPlayer(), logout);
    }
    canAttack(attacker, target, method) { return rules()?.canAttack(attacker, target, method) ?? null; }
    canHitSecondary(attacker, primary, candidate) { return rules()?.canHitSecondary?.(attacker, primary, candidate) ?? null; }
    canTeleport(player) {
      player.sendMessage(NO_TELEPORT);
      return false;
    }
    npcAggressionTolerance(player, npc) { return rules()?.npcAggressionTolerance(player, npc) ?? null; }
  })();
}

/** Moves a player after a short animation, unless they died, left or were moved meanwhile. */
function go(ground, player, { animation, graphic, ticks }, [x, y], after) {
  const { core } = ground;
  if (player.isTeleportingReturn()) return true;
  const from = player.getLocation().clone();
  player.getMovementQueue().reset();
  player.performAnimation(new core.Animation(animation, core.Priority.HIGH));
  if (graphic) player.performGraphic(new core.Graphic(graphic));
  ground.later(ticks, () => {
    if (ground.gone(player) || !player.getLocation().isWithinDistance(from, 1)) return;
    player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
    player.moveTo(ground.freeTileNear(x, y, 1));
    after?.();
  }, player);
  return true;
}

/** The portals: one in a town, one in the hall under it. They lead in and never out. */
function gates(ground, rifts) {
  const { core, rules } = ground;
  const by = (where, at) => rules.gates.find((gate) => gate[where][0] === at.x && gate[where][1] === at.y);
  const step = (player, gate) => go(ground, player, PORTAL, [gate.below[0] + 1, gate.below[1] - 3], () => {
    player.sendMessage(`The portal goes cold behind you. You are in ${gate.hall}, in the Emberdeep.`);
    rifts.tell(player);
  });
  return ({ player, location }) => {
    const gate = by("above", location);
    if (!gate) {
      if (!by("below", location)) return false;
      player.sendMessage("The portal is cold. It only leads in.");
      rifts.tell(player);
      return true;
    }
    if (player.getAttribute(KNOWS) === true) return step(player, gate);
    const near = player.getLocation().clone();
    const choose = (option) => {
      player.getPacketSender().sendInterfaceRemoval();
      const pick = Number(option);
      if (pick !== 1 && pick !== 2) return;
      if (pick === 2) player.setAttribute(KNOWS, true);
      if (!ground.gone(player) && player.getLocation().isWithinDistance(near, 1)) step(player, gate);
    };
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder()
      .add(new core.StatementDialogue(0, `This portal leads down to ${gate.hall}, in the Emberdeep. Other players can attack you there, and nothing teleports out. The only ways out are rifts, which open in one hall after another.`))
      .add(new core.OptionDialogue(1, { executeOption: choose }, "Step through.", "Step through, and don't ask me again.", "Stay here.")));
    return true;
  };
}

/** The way stones: four round a pad. Touch one, and whoever stands among them a moment later is thrown to another ring. */
function stones(ground) {
  const pads = ground.rules.stones;
  const humming = new Set();
  const throwAll = (index) => {
    humming.delete(index);
    const others = pads.filter((_, n) => n !== index);
    if (!others.length) return;
    const [x, y] = others[Math.floor(Math.random() * others.length)];
    ground.flash(PORTAL.graphic, ...pads[index]);
    for (const player of ground.players()) {
      const at = player.getLocation();
      if (Math.max(Math.abs(at.getX() - pads[index][0]), Math.abs(at.getY() - pads[index][1])) > 2 || ground.gone(player)) continue;
      if (player.getCombat().getTeleblockTimer().finished() === false) {
        player.sendMessage("A magical force holds you where you are.");
        continue;
      }
      player.getCombat().reset();
      player.moveTo(ground.freeTileNear(x, y, 1));
      player.sendMessage("The stones throw you across the deep.");
    }
  };
  return ({ player, location }) => {
    const index = pads.findIndex(([a, b]) => Math.abs(a - location.x) <= 4 && Math.abs(b - location.y) <= 4);
    if (index < 0) return false;
    if (humming.has(index)) return true;
    humming.add(index);
    for (const each of ground.players()) if (each.getLocation().isWithinDistance(player.getLocation(), 8)) each.sendMessage("The stones begin to hum. Stand among them to be carried off.");
    ground.flash(PORTAL.graphic, ...pads[index]);
    ground.later(HUM_TICKS, () => throwAll(index));
    return true;
  };
}

/** The lairs. The mouth leads down and back up, and anyone may follow; the crack leads out only, and nobody fits through it with an attacker at their heels. */
function lairs(ground) {
  const by = (field, at) => ground.rules.lairs.find((lair) => lair[field][0] === at.x && lair[field][1] === at.y);
  const way = (field, use) => (event) => { const lair = by(field, event.location); return lair ? use(event.player, lair) : false; };
  const climb = { animation: CLIMB, ticks: 2 };
  return {
    enter: way("mouth", (player, lair) => go(ground, player, climb, lair.inside, () => player.sendMessage(`You climb down into ${lair.name}. No rift opens this deep.`))),
    look: way("mouth", (player, lair) => {
      const there = ground.players().filter((each) => ground.lairAt(each.getLocation().getX(), each.getLocation().getY()) === lair).length;
      player.sendMessage(`${lair.name}, level ${lair.level}. ${there === 0 ? "You hear nobody down there." : there === 1 ? "Someone is down there." : `You hear ${there} people down there.`}`);
      return true;
    }),
    up: way("up", (player, lair) => go(ground, player, climb, lair.before)),
    squeeze: way("crack", (player, lair) => {
      if (player.getCombat().ticksSinceAttacked() < CALM_TICKS) {
        player.sendMessage("You can't squeeze through while you are being attacked.");
        return true;
      }
      return go(ground, player, { animation: SQUEEZE, ticks: 2 }, lair.out, () => player.sendMessage("The rock closes up behind you. There is no way back in here."));
    }),
  };
}

function attach(api, rules, zones) {
  const ground = groundOf(api, rules);
  const { core } = ground;
  openZones(core, zones);
  core.Wilderness.setLevelSource(SOURCE, (x, y) => (ground.insideAt(x, y) ? ground.levelAt(x, y) : null));
  api.persistAttribute(KNOWS, false);
  const embers = Embers.attach(ground);
  const rifts = Rifts.attach(ground, embers);
  ground.area = areaOf(ground, embers);
  api.registerArea(ground.area);

  const lair = lairs(ground);
  const does = {
    "deep-gate": { Enter: gates(ground, rifts) }, "way-stone": { Touch: stones(ground) },
    rift: { Leave: rifts.leave, "Look-at": rifts.look }, "cold-rift": { "Look-at": rifts.lookCold },
    "lair-mouth": { Enter: lair.enter, "Look-in": lair.look }, "way-up": { "Climb-up": lair.up }, crack: { "Squeeze-through": lair.squeeze },
  };
  // By number and before the rest: the game has a Rift and a Crack of its own.
  const ours = new Map(Object.entries(does).map(([what, options]) => [rules.locs[what], options]));
  api.onBeforeObjectInteraction((event) => {
    if (event.handled) return;
    const options = ours.get(event.objectId);
    const run = options?.[event.definition?.getInteractions()?.[event.clickType - 1]];
    if (run && run(event) !== false) event.handled = true;
  });
  api.onServerStartup(() => {
    // Again, should the server have read its own zones since.
    openZones(core, zones);
    for (const { above: [x, y] } of rules.gates) core.ObjectManager.register(new core.GameObject(rules.locs["deep-gate"], new core.Location(x, y, 0), 10, 0, null), true);
    ground.later(1, () => {
      for (const [id, x, y] of BANKERS) {
        const at = ground.freeTileNear(rules.hold.x + x, rules.hold.y + y, 1);
        api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: 0, wanderRadius: 0 });
      }
    });
  });
  return { ground, rifts, embers, does };
}

module.exports = { attach, groundOf, KNOWS };
