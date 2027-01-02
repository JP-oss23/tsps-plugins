"use strict";

// The grids: making pouches and scrolls at the obelisk, and swapping them for shards with Bogrog. A row that you can do is in
// colour, the others are grey.

const { FAMILIARS, animation, number, summoning } = require("./Data.Summoning.js");
const { GROUPS, GRID, COLOUR, frameOf, uid } = require("./Layout.Summoning.js");
const Items = require("./Items.Summoning.js");
const { id } = require("../Game.js");

const SCROLLS_PER_POUCH = 10;
/** Ticks before the pouches are there. */
const INFUSE_TICKS = 4;
const MAIN_MODAL = (161 << 16) | 16;
const SHARDS = id("summoning:spirit-shards");
/** Bogrog gives back this part of a pouch's shards. */
const REFUND = 0.7;
const AMOUNTS = { 1: 1, 2: 5, 3: 10, 4: Infinity };
const ASK = 5, TELL = 6, CHOOSE = 7;

const shardsIn = (row) => row.needs.find(([item]) => number(item) === SHARDS)?.[1] ?? 0;
const refundOf = (row) => Math.floor(shardsIn(row) * REFUND);

/** The four windows: what goes in, what comes out, and the experience. `other` is the window behind the second tab. */
const WINDOWS = {
  pouches: { other: "scrolls", needs: (row) => row.needs, product: (row) => row.pouch, each: () => 1, xp: (row) => row.infuseXp, makes: true },
  scrolls: { other: "pouches", needs: (row) => [[row.pouch, 1]], product: (row) => row.scroll, each: () => SCROLLS_PER_POUCH, xp: (row) => row.scrollXp, makes: true },
  "swap-pouches": { other: "swap-scrolls", needs: (row) => [[row.pouch, 1]], product: () => SHARDS, each: refundOf, shows: (row) => row.pouch },
  // A pouch is ten scrolls, so a scroll is worth a tenth of its pouch: one shard for so many scrolls, or so many for one.
  "swap-scrolls": { other: "swap-pouches", needs: (row) => [[row.scroll, Math.max(1, Math.ceil(SCROLLS_PER_POUCH / refundOf(row)))]], product: () => SHARDS, each: (row) => Math.max(1, Math.floor(refundOf(row) / SCROLLS_PER_POUCH)), shows: (row) => row.scroll },
};
const nameOf = (group) => Object.keys(WINDOWS).find((name) => GROUPS[name] === group);
/** 0xRRGGBB as the 15 bits of the colour packet. */
const short = (colour) => ((colour >> 19) & 31) << 10 | ((colour >> 11) & 31) << 5 | ((colour >> 3) & 31);

let api = null, core = null, skill = null, gain = null;
/** What the open window of a player shows, so only what changes is sent. */
const shown = new WeakMap();

const levelOf = (player) => player.getSkillManager().getMaxLevel(skill);
const most = (player, window, row) => Math.min(...window.needs(row).map(([item, amount]) => Math.floor(player.getInventory().getAmount(number(item)) / amount)));
const can = (player, window, row) => (!window.makes || row.level <= levelOf(player)) && most(player, window, row) > 0;
const itemName = (item) => core.ItemDefinition.forId(number(item)).getName().toLowerCase();

function render(player, name) {
  const window = WINDOWS[name], sender = player.getPacketSender(), before = shown.get(player);
  const now = FAMILIARS.map((row) => can(player, window, row));
  FAMILIARS.forEach((row, index) => {
    if (before?.name === name && before.now[index] === now[index]) return;
    const item = now[index] ? (window.shows ?? window.product)(row) : name.endsWith("scrolls") ? row.ghostScroll : row.ghostPouch;
    sender.sendItemOnInterface(uid(GROUPS[name], GRID.icon + index), number(item), 0, 1);
    sender.sendInterfaceColour(uid(GROUPS[name], GRID.name + index), short(now[index] ? COLOUR.can : COLOUR.cannot));
  });
  shown.set(player, { name, now });
}

function open(player, name) {
  shown.delete(player);
  player.setInterfaceId(GROUPS[name]);
  player.getPacketSender().sendSubInterface(MAIN_MODAL, GROUPS[name], 0, frameOf(GROUPS[name]));
  render(player, name);
}

/** What is missing, in words. */
function tell(player, name, row) {
  const window = WINDOWS[name];
  if (!window.makes) {
    const [[, needed]] = window.needs(row), shards = window.each(row), what = name.endsWith("scrolls") ? "scroll" : "pouch";
    return player.sendMessage(needed > 1 ? `You will receive 1 shard for every ${needed} ${what}s.` : `You will receive ${shards} shard${shards === 1 ? "" : "s"} per ${what}.`);
  }
  if (row.level > levelOf(player)) player.sendMessage(`You need a Summoning level of ${row.level} to make this.`);
  player.sendMessage(`This ${name === "scrolls" ? "scroll" : "pouch"} requires ${window.needs(row).map(([item, amount]) => `${amount} x ${itemName(item)}`).join(", ")}.`);
}

function make(player, name, row, wanted) {
  const window = WINDOWS[name], inventory = player.getInventory();
  if (!can(player, window, row)) return tell(player, name, row);
  const finish = () => {
    const count = Math.min(wanted, most(player, window, row));
    if (!player.isRegistered() || count <= 0) return;
    const inputs = window.needs(row).map(([item, amount]) => [number(item), amount * count]), product = number(window.product(row)), made = window.each(row) * count;
    if (!Items.fits(player, inputs, product, made)) return player.sendMessage("You don't have enough inventory space.");
    for (const [item, amount] of inputs) inventory.deleteNumber(item, amount);
    inventory.adds(product, made);
    if (window.xp) gain(player, window.xp(row) * count);
  };
  if (!window.makes) { finish(); return render(player, name); }
  player.getPacketSender().sendInterfaceRemoval();
  player.performAnimation(new core.Animation(animation(9068)));
  const infusing = player.getAnimationGeneration();
  api.getTaskManager().submit(new class extends core.Task {
    constructor() { super(INFUSE_TICKS, false); }
    execute() {
      this.stop();
      finish();
      // The animation repeats its last part until something stops it. What the player does since then goes on.
      if (player.getAnimationGeneration() === infusing) player.performAnimation(core.Animation.DEFAULT_RESET_ANIMATION);
    }
  }());
}

function click({ player, buttonId, action }) {
  const name = nameOf(buttonId >>> 16), component = buttonId & 0xffff;
  if (!name || player.getInterfaceId() !== buttonId >>> 16) return;
  if (component === GRID.tab) return open(player, WINDOWS[name].other);
  const row = FAMILIARS[component - GRID.icon];
  if (!row) return;
  if (action === TELL) return tell(player, name, row);
  // The plugin of a row with better pouches has a window for them.
  if (action === CHOOSE) return void (row.pouches && api.emitCustomEvent("summoning:choose-level", { player, row }));
  if (action !== ASK) return AMOUNTS[action] && make(player, name, row, AMOUNTS[action]);
  player.setEnteredAmountAction({ execute: (amount) => { if (amount > 0 && player.getInterfaceId() === GROUPS[name]) make(player, name, row, amount); } });
  player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
}

function start(pluginApi, addExperience) {
  api = pluginApi;
  core = api.core;
  skill = summoning(core);
  gain = addExperience;
  for (const name of Object.keys(WINDOWS)) {
    api.onInterfaceActionButton([GRID.tab, ...FAMILIARS.map((_row, index) => GRID.icon + index)].map((component) => uid(GROUPS[name], component)), click);
  }
  // Something else can change what you carry while the window is open.
  api.onPlayerProcess(({ player }) => {
    const name = shown.get(player)?.name;
    if (!name) return;
    if (player.getInterfaceId() === GROUPS[name]) render(player, name);
    else shown.delete(player);
  });
}

module.exports = { start, open, WINDOWS, refundOf };
