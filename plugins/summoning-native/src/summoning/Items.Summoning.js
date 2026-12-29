"use strict";

// Items that this plugin keeps for a player outside the inventory and the bank. The number of a plugin's item can be another one after a
// restart, so what is saved is its name ("summoning-native:raven-egg"). Items of the game itself keep their number.

const { core } = require("../Game.js");

/** Saved items whose plugin is gone, as { name: amount }. They come back to their owner when it is there again. */
const KEPT = "summoning:kept-items";
const MOST = 0x7fffffff;

/** What to save for an item. */
const saved = (item) => core().Item.pluginAliases.savedItem(item);
/** The number of what was saved, or undefined when no plugin has that item now. */
const known = (name) => (/^\d+$/.test(name) ? Number(name) : core().Item.pluginAliases.itemId(name));

/** { number: amount } as it is saved. */
const savedAll = (items) => Object.fromEntries(Object.entries(items).map(([item, amount]) => [saved(Number(item)), amount]));

/** { number: amount } of what was saved. What nobody knows now is kept for its owner. */
function restoreAll(player, items = {}) {
  const here = {}, kept = { ...player.getAttribute(KEPT) };
  let lost = false;
  for (const [name, amount] of Object.entries(items)) {
    const item = known(name);
    if (item !== undefined) here[item] = (here[item] ?? 0) + amount;
    else { kept[name] = (kept[name] ?? 0) + amount; lost = true; }
  }
  if (lost) player.setAttribute(KEPT, kept);
  return here;
}

/** Gives back what was kept and is known again, as much as fits. */
function giveBack(player) {
  const kept = { ...player.getAttribute(KEPT) }, inventory = player.getInventory(), { Item } = core();
  let given = false;
  for (const [name, amount] of Object.entries(kept)) {
    const item = known(name), fits = item === undefined ? 0 : inventory.getAddableAmount(new Item(item, amount));
    if (fits <= 0) continue;
    inventory.adds(item, fits);
    if (fits === amount) delete kept[name];
    else kept[name] = amount - fits;
    given = true;
  }
  if (!given) return;
  player.setAttribute(KEPT, Object.keys(kept).length ? kept : null);
  player.sendMessage("You get back items that were kept for you.");
}

/** Whether `amount` of `product` fits once `inputs` ([item, amount] rows) are gone. Asked before anything is taken. */
function fits(player, inputs, product, amount) {
  const inventory = player.getInventory(), stacks = (item) => core().ItemDefinition.forId(item).isStackable();
  const freed = inputs.reduce((sum, [item, count]) => sum + (stacks(item) ? Number(inventory.getAmount(item) <= count) : count), 0);
  if (!stacks(product)) return inventory.getFreeSlots() + freed >= amount;
  const held = inventory.getAmount(product);
  return held + amount <= MOST && (held > 0 || inventory.getFreeSlots() + freed > 0);
}

/** An item with something of its own on it, such as charges, is more than its number: only plain ones can be counted. */
const plainSlots = (player, item) => player.getInventory().getItems().flatMap((held, slot) => (held?.getId() === item && held.getAmount() > 0 && !Object.keys(held.getMeta() ?? {}).length ? [slot] : []));
const plain = (player, item) => plainSlots(player, item).reduce((sum, slot) => sum + player.getInventory().getItems()[slot].getAmount(), 0);
function takePlain(player, item, amount) {
  const inventory = player.getInventory();
  let left = amount;
  for (const slot of plainSlots(player, item)) {
    const now = Math.min(left, inventory.getItems()[slot].getAmount());
    if (now > 0) inventory.deleteAtSlot(slot, now);
    left -= now;
  }
}

function start(api) {
  api.persistAttribute(KEPT, null);
  api.onPlayerLogin(({ player }) => giveBack(player));
}

module.exports = { KEPT, saved, known, savedAll, restoreAll, giveBack, fits, plain, takePlain, start };
