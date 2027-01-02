"use strict";
const path = require("path");

/**
 * The harbours of a world, for the game's own Sailing. Each port of ours goes on its list beside the game's ports, never
 * in place of one: boats are bought, boarded, docked, summoned and recovered there as anywhere. A port has the level of
 * the game's port that the Studio paired it with. Its shipwright is somebody of its own, because Sailing knows a
 * shipwright, and the port where a boat goes, by their name.
 *
 * Not there: port tasks (they go between the game's own ports), and the port's own name in the client's list of boats,
 * which only knows the game's.
 */
/** The game's shipwrights, who stand in the packs. */
const WRIGHTS = [15363, 15377];
/** Asked for as the numbers of ours: low, and one that is taken is skipped (Numbers.js says why they may not be high). */
const OWN = 50000;
/** A boat this near to where a world ends is warned, in tiles. */
const EDGE = 8;
const ID = "tsps-studio-";
const HELLO = "Ahoy! I sell boats, I make them better, and I fetch those that were lost at sea. What can I do for you?";

const isWright = (id) => id >= WRIGHTS[0] && id <= WRIGHTS[1];

/** The game's Sailing, or null when this TSPS has none or another one than this was written for. */
function sailing() {
  const load = (file) => require(path.join(process.cwd(), "plugins/skills/sailing", file));
  try {
    const parts = { content: load("SailingContent.Sailing"), shop: load("BoatShop.Sailing"), yard: load("Shipyard.Sailing"), wright: load("Shipwright.Sailing"), select: load("BoatSelection.Sailing"), before: load("shipwright/Pandemonium.Shipwright"), border: load("hazards/Border.Hazards") };
    const whole = Array.isArray(parts.content.content().docks) && [parts.shop.openShop, parts.yard.customiseBoat, parts.wright.recoverSlot, parts.select.openBoatSelection, parts.before.unlessBeforePandemonium].every((one) => typeof one === "function");
    return whole ? parts : null;
  } catch {
    return null;
  }
}

/** Before anything has its number: a shipwright of its own for every port that has one. Without Sailing nobody stands there who sells boats somewhere else. */
function people(life, on) {
  const others = life.spawns.filter(([id]) => !isWright(id));
  if (!on || !life.ports.length) return { ...life, spawns: others, ports: [] };
  const copies = [];
  const spawns = [];
  const ports = life.ports.map((port) => ({ ...port }));
  for (const spawn of life.spawns.filter(([id]) => isWright(id))) {
    const far = ({ gangplank }) => Math.hypot(gangplank.x - spawn[1], gangplank.y - spawn[2]);
    const port = ports.reduce((a, b) => (far(b) < far(a) ? b : a));
    if (port.shipwright) continue;
    port.shipwright = `Shipwright of ${port.name}`;
    const id = OWN + copies.length;
    copies.push({ kind: "npc", id, baseId: spawn[0], fields: { name: port.shipwright } });
    // They have their own answers below.
    spawns.push([id, ...spawn.slice(1, 6), -1, -1]);
  }
  return { ...life, ports, copies: [...life.copies, ...copies], spawns: [...others, ...spawns] };
}

function attach(api, ports, squares, parts) {
  const { core } = api;
  const { docks } = parts.content.content();
  for (const port of ports) {
    const { as, id, ...rest } = port;
    const like = docks.find((dock) => dock.id === as);
    const dock = { ...rest, id: ID + id, portId: like?.portId ?? 0, selectionDbrow: like?.selectionDbrow, level: like?.level ?? 1 };
    const was = docks.findIndex((one) => one.id === dock.id);
    if (was >= 0) docks[was] = dock; else docks.push(dock);
    core.Sailing.registerDock(dock);
    if (dock.shipwright) wright(api, parts, dock);
  }

  // The sea ends where the game's own does. Ours lies beyond that, and ends where its squares do.
  const lying = new Set(squares);
  const open = (x, y) => lying.has(((x >> 6) << 8) | (y >> 6));
  const { tickBorder, leave } = parts.border;
  if (typeof tickBorder === "function" && typeof leave === "function" && !tickBorder.studio) {
    const tick = (boat, players, x, y) => (open(x - EDGE, y) && open(x + EDGE, y) && open(x, y - EDGE) && open(x, y + EDGE) ? leave(boat, players) : tickBorder(boat, players, x, y));
    tick.studio = true;
    parts.border.tickBorder = tick;
  }
  return ports.length;
}

/** What a shipwright of ours does, by the game's own hands. */
function wright(api, { shop, yard, wright: own, select, before }, dock) {
  const { core } = api;
  const guarded = (service, variant) => before.unlessBeforePandemonium(() => api, service, variant);
  const recover = (event) => {
    const { player, npc } = event;
    const pin = { player, feature: "boat-recovery", resume: () => recover(event) };
    api.emitCustomEvent("bank-pin:guard", pin);
    if (pin.locked) return true;
    select.openBoatSelection(player, select.MODE.RECOVER, dock, (slot) => own.recoverSlot(player, dock, slot, npc.getId()));
    return true;
  };
  const talk = ({ player, npc }) => {
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.NpcDialogue(0, npc.getId(), HELLO, dock.shipwright)));
    return true;
  };
  api.onNpcInteraction(dock.shipwright, {
    "Talk-to": talk, "Buy-boat": guarded(shop.openShop), "Customise-boat": guarded(yard.customiseBoat), "Recover-boat": guarded(recover),
  });
}

module.exports = { people, attach, sailing, isWright };
