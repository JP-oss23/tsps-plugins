"use strict";

// Headgear that holds scrolls: the antlers, skull and headdresses of Pikkupstix's shop, and helms that he enchants. While it is worn,
// special moves use its scrolls first. The server does not keep a number on an item, so the scrolls are saved with the player: one kind at a time.

const { FAMILIARS, number } = require("./Data.Summoning.js");

const Items = require("./Items.Summoning.js");

const ATTRIBUTE = "summoning:headgear";
const ROWS = require("./headgear.json").map((row) => ({ ...row, base: number(row.base), enchanted: number(row.enchanted), charged: number(row.charged) }));
const rowOf = (item) => ROWS.find((row) => [row.base, row.enchanted, row.charged].includes(item)) ?? null;

let core = null, levelOf = null, aimOf = null;

/** The scrolls of a player's headgear, with their number of now (undefined when their plugin is gone; they stay in it then). */
function holds(player) {
  const now = player.getAttribute(ATTRIBUTE);
  return now ? { ...now, scroll: Items.known(now.scroll) } : null;
}
const keep = (player, scroll, amount) => player.setAttribute(ATTRIBUTE, amount > 0 ? { scroll: Items.saved(scroll), amount } : null);
const worn = (player) => player.getEquipment().getItems()[core.Equipment.HEAD_SLOT]?.getId() ?? -1;
const nameOf = (scroll) => scroll === undefined ? "unknown scroll" : core.ItemDefinition.forId(scroll).getName().toLowerCase();
const counted = (amount, scroll) => `${amount} ${nameOf(scroll)}${amount === 1 ? "" : "s"}`;
const swap = (player, from, to) => { player.getInventory().deleteNumber(from, 1); player.getInventory().adds(to, 1); };

function swapWorn(player, to) {
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(to)).refreshItems();
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
}

/** Pikkupstix's work on a helm. False for something that is no headgear of this kind. */
function enchant(player, item) {
  const row = rowOf(item);
  if (!row) return false;
  if (item === row.charged) player.sendMessage("You need to remove the scrolls before I can work on that helmet.");
  else if (row.enchanted === row.base) player.sendMessage("That helmet is already able to hold Summoning scrolls - just use your combat scrolls on it.");
  else if (item === row.enchanted) {
    swap(player, row.enchanted, row.base);
    player.sendMessage("Pikkupstix removes the enchantment from your headwear.");
  } else if (levelOf(player) < row.level) player.sendMessage(`You need a Summoning level of ${row.level} to enchant that helmet.`);
  else {
    swap(player, row.base, row.enchanted);
    player.sendMessage("Pikkupstix magically enchants your headwear.");
  }
  return true;
}

/** Puts all scrolls of this kind that fit in the helm. */
function store(player, helm, scroll) {
  const row = rowOf(helm), now = holds(player), stored = now?.amount ?? 0;
  const familiar = FAMILIARS.find((one) => number(one.scroll) === scroll);
  if (aimOf(familiar) !== "fighter") return player.sendMessage("Only combat scrolls can be stored in headgear.");
  if (stored && helm !== row.charged) return player.sendMessage("Your other headgear still holds scrolls. Empty it first.");
  if (stored && now.scroll !== scroll) return player.sendMessage(`This helmet already holds ${nameOf(now.scroll)}s. Empty it first.`);
  const amount = Math.min(row.room - stored, player.getInventory().getAmount(scroll));
  if (amount <= 0) return player.sendMessage("The helmet is full.");
  player.getInventory().deleteNumber(scroll, amount);
  if (helm !== row.charged) swap(player, row.enchanted, row.charged);
  keep(player, scroll, stored + amount);
  player.sendMessage(`You store ${counted(amount, scroll)} in the helmet (${stored + amount}/${row.room}).`);
}

function commune(player) {
  const now = holds(player);
  player.sendMessage(now ? `The helmet holds ${counted(now.amount, now.scroll)}.` : "The helmet holds no scrolls.");
}

function uncharge(player, helm, isWorn) {
  const row = rowOf(helm), now = holds(player), inventory = player.getInventory();
  if (now && now.scroll === undefined) return player.sendMessage("You don't recognise the scrolls in it. They stay in there for now.");
  if (now && inventory.getAddableAmount(new core.Item(now.scroll, now.amount)) < now.amount) return player.sendMessage("You don't have enough inventory space.");
  if (isWorn) swapWorn(player, row.enchanted);
  else swap(player, row.charged, row.enchanted);
  keep(player, null, 0);
  if (!now) return;
  inventory.adds(now.scroll, now.amount);
  player.sendMessage(`You empty the helmet, recovering ${counted(now.amount, now.scroll)}.`);
}

/** Whether the headgear a player wears has this scroll. */
const supplies = (player, scroll) => holds(player)?.scroll === scroll && rowOf(worn(player))?.charged === worn(player);

/** Uses one scroll of the worn headgear. */
function spend(player) {
  const { scroll, amount } = holds(player);
  keep(player, scroll, amount - 1);
  if (amount <= 1) swapWorn(player, rowOf(worn(player)).enchanted);
}

function start(api, summoningLevel, aim) {
  core = api.core;
  levelOf = summoningLevel;
  aimOf = aim;
  const scrolls = new Set(FAMILIARS.map((row) => number(row.scroll)));
  api.persistAttribute(ATTRIBUTE, null);
  api.onItemOnItem((event) => {
    const pair = [event.usedItemId, event.usedWithItemId], scroll = pair.find((item) => scrolls.has(item)), helm = pair.find((item) => { const row = rowOf(item); return row && (item === row.enchanted || item === row.charged); });
    if (!scroll || !helm) return;
    event.handled = true;
    store(event.player, helm, scroll);
  });
  api.onItemAction((event) => {
    const row = rowOf(event.itemId);
    if (event.itemId !== row?.charged) return;
    const isWorn = event.interfaceId === core.Equipment.INVENTORY_INTERFACE_ID;
    // Worn, the two options are the first two after Remove.
    const option = event.option ?? (isWorn ? [null, null, "Commune", "Uncharge"][event.clickType] : null);
    if (option !== "Commune" && option !== "Uncharge") return;
    event.handled = true;
    if (option === "Commune") commune(event.player);
    else uncharge(event.player, event.itemId, isWorn);
  });
}

module.exports = { start, enchant, store, uncharge, supplies, spend, holds, ROWS };
