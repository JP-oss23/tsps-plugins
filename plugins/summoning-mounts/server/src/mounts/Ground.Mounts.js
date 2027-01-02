"use strict";

// Whoever flies sits on a deck in the sky, and the server would let them use that deck as if it were the ground: bury bones in it,
// dig in it, light a fire on it. What needs the ground, or something that stands on it, waits until they have landed.

/** What an item does with the ground at its owner's feet. */
const ITEM_OPTIONS = new Set(["drop", "bury", "scatter", "dig", "lay", "set-up", "plant", "place", "build", "release", "release-all",
  "release all", "bloom", "cast bloom", "ride", "deploy"]);
/** Clicks that are always about something on the ground. */
const ON_THE_GROUND = new Set(["object_option", "item_on_object", "spell_on_object", "item_on_ground", "spell_on_ground"]);
/** The inventory, and which button each of an item's five options is. */
const INVENTORY = 149, OPTION_BUTTONS = [2, 3, 4, 6, 7];
const REFUSED = "You can't reach the ground from up here. Land first.";

const nameOf = (core, itemId) => core.CacheDefinitions.getItem(itemId)?.name ?? "";
/** A fire is made on the ground; anything else that two items make is made in the hand. */
function lightsFire(core, one, other) {
  const names = [nameOf(core, one), nameOf(core, other)];
  return names.some((name) => /logs$/i.test(name)) && names.some((name) => /tinderbox$|bow$/i.test(name));
}

/** The option of an item, by the label that was clicked or by its place in the item's menu. */
function itemOption(core, itemId, label, place) {
  return (label ?? core.CacheDefinitions.getItem(itemId)?.inventoryActions?.[place - 1] ?? "").toLowerCase();
}

/** Anyone on the ground can be attacked from the air, and the mount itself is within reach. The rest has to wait. */
function npcOutOfReach(core, flight, index, attack) {
  const npc = core.World.getNpcs().get(index);
  if (!npc || npc === flight.npc) return false;
  return !attack(core.CacheDefinitions.getNpc(npc.getNpcTransformationId?.() > 0 ? npc.getNpcTransformationId() : npc.getId()));
}

/** Whether a rider's click needs the ground. */
function needsGround(core, flight, packet) {
  const { type } = packet;
  if (ON_THE_GROUND.has(type)) return true;
  if (type === "ground_item_action") return packet.option !== "Examine";
  if (type === "npc_option") return npcOutOfReach(core, flight, packet.index, (type) => type?.actions?.[packet.clickType - 1] === "Attack");
  if (type === "item_on_npc") return npcOutOfReach(core, flight, packet.targetIndex, () => false);
  if (type === "inventory_action") return ITEM_OPTIONS.has(itemOption(core, packet.itemId, packet.option, packet.optionIndex));
  if (type === "widget_action") {
    const place = packet.groupId === INVENTORY && packet.itemId > 0 ? OPTION_BUTTONS.indexOf(packet.buttonNum) + 1 : 0;
    return place > 0 && ITEM_OPTIONS.has(itemOption(core, packet.itemId, null, place));
  }
  if (type === "inventory_use_on") {
    const { target } = packet;
    if (target.kind === "loc" || target.kind === "ground") return true;
    if (target.kind === "npc") return npcOutOfReach(core, flight, target.id, () => false);
    return target.kind === "inventory" && lightsFire(core, packet.itemId, target.itemId);
  }
  if (type === "widget_target") return packet.sourceItemId > 0 && packet.targetItemId > 0 && lightsFire(core, packet.sourceItemId, packet.targetItemId);
  return false;
}

function start(api) {
  const { core } = api, Flight = require("./Flight.Mounts.js");
  api.onCustomEvent("player:input", (event) => {
    const flight = event.handled ? null : Flight.of(event.player);
    if (!flight || !needsGround(core, flight, event.packet)) return;
    event.handled = true;
    event.player.sendMessage(REFUSED);
  });
}

module.exports = { start, needsGround };
