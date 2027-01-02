"use strict";

/** What a cutscene does to a player's own screen: dark and light, and hands off the game while it plays. */
const FADE = (161 << 16) | 1;
const FADE_INTERFACE = 174;
const FADE_SCRIPT = 948;
const TICK = 30;
/** As the game's own cutscenes set them: a cutscene is on, gravestones are hidden, and the minimap is off. */
const CUTSCENE = 542;
const GRAVES = 12139;
const MINIMAP = 6719;
const AXES = [0, 1, 2];

function screenOf(api) {
  const { core } = api;
  const { Task, TaskManager } = core;
  const held = new Set();
  const later = (ticks, run) => TaskManager.submit(new (class extends Task { constructor() { super(Math.max(1, ticks), false); } execute() { this.stop(); run(); } })());
  /** Runs `step` every tick until it answers false. */
  const every = (step) => TaskManager.submit(new (class extends Task {
    constructor() { super(1, false); }
    execute() { let on = false; try { on = step() !== false; } finally { if (!on) this.stop(); } }
  })());

  function fade(player, out, ticks) {
    const sender = player.getPacketSender();
    const cycles = Math.max(1, Math.round(ticks * TICK));
    const mount = sender.mountSubInterface(FADE, FADE_INTERFACE, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, cycles] : [0, 0, 0, 255, cycles] }] });
    if (!out) later(Math.ceil(ticks) + 1, () => { if (player.isRegistered()) sender.closeSubInterfaceMount(mount); });
  }
  const clear = (player) => player.getPacketSender().closeSubInterface(FADE);

  /** Nothing the player clicks or presses does anything, and what they were doing ends. */
  function hold(player) {
    if (held.has(player)) return;
    held.add(player);
    player.getMovementQueue().reset();
    player.getCombat().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }
  const free = (player) => { held.delete(player); };
  function film(player, on) {
    const sender = player.getPacketSender(), bit = on ? 1 : 0;
    sender.sendVarbit(CUTSCENE, bit);
    sender.sendVarbit(GRAVES, bit);
    sender.sendVarbit(MINIMAP, on ? 2 : 0);
    sender.sendHideNpcOps(on);
    sender.sendHideObjOps(on);
  }
  const shake = (player, force) => { for (const axis of AXES) player.getPacketSender().sendCameraShake(axis, Math.min(255, Math.max(0, Math.round(force))), 0, 0); };

  // Everything that reaches the server from a player who is held stops here. Leaving the game does not pass by.
  const stop = (event) => { if (held.has(event.player)) event.handled = true; };
  for (const name of ["player:world-input", "player:widget-action", "interface:close"]) api.onCustomEvent(name, stop);
  api.onCustomEvent("player:before-movement-input", (event) => { if (held.has(event.player)) { event.packet.active = false; event.held = true; event.handled = true; } });
  api.onPlayerLogout(({ player }) => { held.delete(player); });

  return { fade, clear, hold, free, film, shake, later, every, held: (player) => held.has(player) };
}

module.exports = { screenOf, TICK };
