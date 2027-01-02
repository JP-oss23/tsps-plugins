"use strict";

// Pouches of a level, from I to X. In this window you choose a level to make, and what you start with: nothing, or a pouch of any lower
// level that you have. It costs the steps in between, so both ways cost the same. The company that a pouch calls is stronger and looks
// it (Companies.statsOf and dressOf).

const { id } = require("../Game.js");
const Layout = require("../Game.js").summoning("Layout");
const { number, spawns, animation } = require("../Game.js").summoning("Data");
const Items = require("../Game.js").summoning("Items");
const Companies = require("./Companies.Companies.js");
const { MOST_LEVEL } = Companies;

const WINDOW = id("summoning-companies:upgrade"), { FONT, uid } = Layout, MAIN_MODAL = (161 << 16) | 16;
const COLOUR = { better: 0x5fe04a, short: 0xff4040, quiet: 0xc8c0a8 };
/** The layer that Old School's script draws a window's frame in, and that script. */
const FRAME = 2, FRAME_SCRIPT = 227, TITLE = "Pouch levels";
const PART = { from: 20, to: 21, fromName: 22, toName: 23, before: 30, after: 40, need: 50, count: 60, button: 70, note: 71, less: 80, more: 81, lower: 82, higher: 83 };
const LABEL = 2000, NEEDS = 4, INFUSE_TICKS = 4, REACH = 10;
/** What the window compares: a name, and the number of a company with these stats. */
const LINES = [
  ["Members", ({ count }) => count], ["Health of each", ({ hitpoints }) => hitpoints], ["Hits up to", ({ max }) => max], ["Carries", ({ carry }) => carry],
  ["Stays", ({ ticks }) => `${Math.round(ticks / 100)} min`], ["Works", ({ talent }) => `${Math.round(talent * 100)}%`],
];

let api = null, core = null, levelIn = null, gain = null;
/** What each player has in the window: { row, from, to }. `from` 0 is a new pouch. */
const shown = new WeakMap();

/** The level of a pouch of this row, by its item. */
const levelOf = (row, item) => 1 + Math.max(0, (row.pouches ?? []).findIndex((pouch) => number(pouch) === item) + 1);
const pouchOf = (row, level) => number(level === 1 ? row.pouch : row.pouches[level - 2]);
/** What it takes to make a pouch of level `to` out of one of level `from`, or out of nothing (0): { level, xp, needs }. */
function costOf(row, from, to) {
  const steps = row.company.upgrades.slice(Math.max(0, from - 1), to - 1), needs = new Map(), first = from ? [] : [{ level: row.level, xp: row.infuseXp, needs: row.needs }];
  let level = 0, xp = 0;
  for (const step of [...first, ...steps]) {
    level = Math.max(level, step.level);
    xp += step.xp;
    for (const [item, amount] of step.needs) needs.set(number(item), (needs.get(number(item)) ?? 0) + amount);
  }
  return { level, xp, needs: [...needs] };
}
const found = (item) => { for (const row of Companies.COMPANIES) for (let level = 1; level <= MOST_LEVEL; level++) if (pouchOf(row, level) === item) return { row, level }; return null; };

function window() {
  const tools = Layout.board(WINDOW, 330, 282, true), { widgets, layer, image, text, fill } = tools;
  layer(0, 0, 330, 282, FRAME);
  Layout.well(tools, 10, 42, 310, 52);
  image(null, 52, 48, 36, 32, { component: PART.from, itemQuantityMode: 0 });
  image(null, 242, 48, 36, 32, { component: PART.to, itemQuantityMode: 0 });
  const arrow = (label, option, x, component) => text(label, 0, 0, 20, 20, { parent: Layout.button(tools, x, 54, 20, 20, component, [option]), component: component + LABEL, fontId: FONT.bold, yTextAlignment: 1 });
  arrow("<lt>", "Start with a lower one", 26, PART.less);
  arrow(">", "Start with a higher one", 94, PART.more);
  arrow("<lt>", "Lower level", 216, PART.lower);
  arrow(">", "Higher level", 284, PART.higher);
  text("becomes", 125, 50, 80, 30, { fontId: FONT.normal, yTextAlignment: 1, textColor: COLOUR.quiet, color: COLOUR.quiet });
  text("", 10, 79, 122, 14, { component: PART.fromName });
  text("", 200, 79, 120, 14, { component: PART.toName });
  LINES.forEach(([name], i) => {
    const y = 100 + i * 15;
    if (i % 2 === 0) fill(10, y, 310, 15, { opacity: 235, transparency: 235 });
    text(name, 20, y, 110, 15, { xTextAlignment: 0, yTextAlignment: 1 });
    text("", 140, y, 70, 15, { component: PART.before + i, yTextAlignment: 1, textColor: COLOUR.quiet, color: COLOUR.quiet });
    text("", 235, y, 70, 15, { component: PART.after + i, yTextAlignment: 1, textColor: COLOUR.better, color: COLOUR.better });
  });
  Layout.well(tools, 10, 193, 214, 50);
  for (let i = 0; i < NEEDS; i++) {
    image(null, 19 + i * 53, 196, 36, 32, { component: PART.need + i, itemQuantityMode: 0 });
    text("", 11 + i * 53, 228, 53, 14, { component: PART.count + i });
  }
  text("", 0, 0, 90, 50, { parent: Layout.button(tools, 230, 193, 90, 50, PART.button, ["Infuse"]), component: PART.button + LABEL, fontId: FONT.bold, yTextAlignment: 1 });
  text("", 10, 249, 310, 22, { component: PART.note, yTextAlignment: 1 });
  return { groupId: WINDOW, widgets };
}

const OBELISKS = new Set(spawns.objects.map((row) => row.id));
/** Whether an obelisk of Summoning stands near, big or small. */
function byObelisk(player) {
  const { MapObjects, Location } = core, { x, y, z } = Companies.tileOf(player);
  for (let dx = -REACH; dx <= REACH; dx++) for (let dy = -REACH; dy <= REACH; dy++) {
    if (MapObjects.getObjectsAt(new Location(x + dx, y + dy, z), null).some((object) => OBELISKS.has(object.getId()) && /obelisk/i.test(object.getDefinition()?.getName?.() ?? ""))) return true;
  }
  return false;
}

/** The item and its bank note, which is as good: a high level takes more things than you can carry. */
function formsOf(item) {
  const definition = core.ItemDefinition.forId(item), note = definition.isNoted?.() || definition.isStackable?.() ? -1 : definition.getNoteId?.() ?? -1;
  return note > 0 && note !== item ? [item, note] : [item];
}
const amountOf = (player, item) => formsOf(item).reduce((sum, form) => sum + player.getInventory().getAmount(form), 0);
/** What goes for so many of an item, as [item or its note, amount] rows. */
function takes(player, item, amount) {
  let left = amount;
  return formsOf(item).map((form) => {
    const now = Math.min(left, player.getInventory().getAmount(form));
    left -= now;
    return [form, now];
  }).filter(([, now]) => now > 0);
}
const take = (player, item, amount) => { for (const [form, now] of takes(player, item, amount)) player.getInventory().deleteNumber(form, now); };
/** A short number: 12K. */
const short = (amount) => (amount > 9999 ? `${Math.floor(amount / 1000)}K` : String(amount));

/** Why this can't be made now, or nothing. */
function refusal(player, { row, from, to }) {
  const cost = costOf(row, from, to);
  if (levelIn(player) < cost.level) return `You need a Summoning level of ${cost.level} for that.`;
  if (from && !amountOf(player, pouchOf(row, from))) return "You don't have that pouch.";
  const lacks = cost.needs.find(([item, amount]) => amountOf(player, item) < amount);
  if (lacks) return `You need more: ${lacks[1]} x ${core.ItemDefinition.forId(lacks[0]).getName().toLowerCase()}.`;
  if (!Items.fits(player, [...(from ? [[pouchOf(row, from), 1]] : []), ...cost.needs.flatMap(([item, amount]) => takes(player, item, amount))], pouchOf(row, to), 1)) return "You need a free inventory slot.";
  return byObelisk(player) ? null : "Stand near an obelisk of Summoning to do that.";
}

function render(player) {
  const now = shown.get(player), { row, from, to } = now, cost = costOf(row, from, to), sender = player.getPacketSender(), at = (component) => uid(WINDOW, component);
  const before = from ? Companies.statsOf(row, from) : null, after = Companies.statsOf(row, to);
  sender.sendInterfaceDisplayState(at(PART.from), !from);
  if (from) sender.sendItemOnInterface(at(PART.from), pouchOf(row, from), 0, 1);
  sender.sendItemOnInterface(at(PART.to), pouchOf(row, to), 0, 1);
  sender.sendString(from ? `${row.name} level ${from}` : "A new pouch", at(PART.fromName));
  sender.sendString(`${row.name} level ${to}`, at(PART.toName));
  LINES.forEach(([, value], i) => {
    sender.sendString(before ? String(value(before)) : "-", at(PART.before + i));
    sender.sendString(String(value(after)), at(PART.after + i));
  });
  for (let i = 0; i < NEEDS; i++) {
    const need = cost.needs[i];
    sender.sendInterfaceDisplayState(at(PART.need + i), !need);
    sender.sendInterfaceDisplayState(at(PART.count + i), !need);
    if (!need) continue;
    const have = amountOf(player, need[0]);
    sender.sendItemOnInterface(at(PART.need + i), need[0], 0, 1);
    sender.sendString(`<col=${have >= need[1] ? "5fe04a" : "ff4040"}>${short(have)}/${short(need[1])}`, at(PART.count + i));
  }
  const wrong = refusal(player, now), does = from ? "Upgrade" : "Infuse";
  sender.sendString(wrong ? `<col=9f9f9f>${does}` : does, at(PART.button + LABEL));
  sender.sendString(wrong ? `<col=ff4040>${wrong}` : `${cost.xp} Summoning experience`, at(PART.note));
}

/** Opens the window: to make a pouch of `row` out of one of level `from`, or (0) out of nothing. */
function open(player, row, from = 0, to = from + 1) {
  if (from >= MOST_LEVEL) return player.sendMessage("This pouch can't get any better.");
  shown.set(player, { row, from, to: Math.min(MOST_LEVEL, to) });
  player.setInterfaceId(WINDOW);
  player.getPacketSender().sendSubInterface(MAIN_MODAL, WINDOW, 0, { postScripts: [{ scriptId: FRAME_SCRIPT, args: [uid(WINDOW, FRAME), TITLE] }] });
  return render(player);
}

/** The arrows. What you start with goes along nothing and the pouches that you have; the level you make stays above it. */
function choose(player, part) {
  const now = shown.get(player), { row, from, to } = now;
  if (part === PART.lower) now.to = Math.max(from + 1, to - 1);
  else if (part === PART.higher) now.to = Math.min(MOST_LEVEL, to + 1);
  else {
    const have = [0, ...Array.from({ length: MOST_LEVEL - 1 }, (_, i) => i + 1).filter((level) => amountOf(player, pouchOf(row, level)) > 0)];
    const next = part === PART.less ? have.filter((level) => level < from).at(-1) : have.find((level) => level > from);
    if (next === undefined) return player.sendMessage(part === PART.less ? "That is a new pouch already." : `You have no better pouch of ${row.name.toLowerCase()} with you.`);
    now.from = next;
    now.to = Math.max(next + 1, to);
  }
  return render(player);
}

function infuse(player) {
  const now = { ...shown.get(player) }, { row, from, to } = now;
  const wrong = refusal(player, now);
  if (wrong) return player.sendMessage(wrong);
  player.getPacketSender().sendInterfaceRemoval();
  player.performAnimation(new core.Animation(animation(9068)));
  api.getTaskManager().submit(new class extends core.Task {
    constructor() { super(INFUSE_TICKS, false); }
    execute() {
      this.stop();
      if (!player.isRegistered() || refusal(player, now)) return;
      const cost = costOf(row, from, to);
      if (from) take(player, pouchOf(row, from), 1);
      for (const [item, amount] of cost.needs) take(player, item, amount);
      player.getInventory().adds(pouchOf(row, to), 1);
      gain(player, cost.xp);
      player.sendMessage(`You have a pouch of ${row.name.toLowerCase()} of level ${to} now.`);
      if (to < MOST_LEVEL) open(player, row, to);
    }
  }());
}

function click(player, part) {
  if (!shown.has(player) || player.getInterfaceId() !== WINDOW) return;
  if (part === PART.button) infuse(player);
  else choose(player, part);
}

function start(pluginApi, summoningLevel, addExperience) {
  api = pluginApi;
  core = api.core;
  levelIn = summoningLevel;
  gain = addExperience;
  api.registerCustomInterface(window());
  api.onInterfaceActionButton([PART.button, PART.less, PART.more, PART.lower, PART.higher].map((part) => uid(WINDOW, part)), ({ player, buttonId }) => click(player, buttonId & 0xffff));
  // "Choose level" on a pouch in the window of an obelisk.
  api.onCustomEvent("summoning:choose-level", ({ player, row }) => { if (Companies.COMPANIES.includes(row)) open(player, row); });
  const upgrade = (player, item) => { const { row, level } = found(item); open(player, row, level); };
  api.onItemAction((event) => {
    if (event.option !== "Upgrade" || !found(event.itemId)) return;
    event.handled = true;
    upgrade(event.player, event.itemId);
  });
  api.onItemOnObject((event) => {
    const item = event.item?.getId?.() ?? event.itemId;
    if (!OBELISKS.has(event.object?.getId?.() ?? event.objectId) || !found(item)) return;
    event.handled = true;
    upgrade(event.player, item);
  });
}

module.exports = { start, open, window, levelOf, pouchOf, costOf, refusal, LINES };
