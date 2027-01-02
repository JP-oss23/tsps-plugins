"use strict";

// The familiar's side tab, and the two windows of a beast of burden.

const Familiars = require("./Familiars.Summoning.js");
const Specials = require("./Specials.Summoning.js");
const Headgear = require("./Headgear.Summoning.js");
const { number, summoning } = require("./Data.Summoning.js");
const { OWN_BUTTONS, GROUPS, WAYS, GUIDES, DETAILS, HEAD_BOX, GUIDE, BURDEN, BURDEN_SLOTS, SIDE_SLOTS, PIECES, LAYER_OF, frameOf, uid } = require("./Layout.Summoning.js");

/** While a familiar is out its tab takes the place of the account tab. */
const TAB = 8, TAB_PLACE = (161 << 16) | 84, ACCOUNT_TAB = 109;
const MAIN_MODAL = (161 << 16) | 16, SIDE_MODAL = (161 << 16) | 74;
const AMOUNTS = { 1: 1, 2: 5, 3: 10, 4: Infinity };
const ASK = 5, EXAMINE = 6;

let api = null, core = null, skill = null, gain = null, talk = null;
/** What each player's tab and burden windows show now. */
const shown = new WeakMap();

/**
 * Another plugin's windows in the place of the tab: { wants(player), opened(player, group), back(player), choose(player) }. `wants` gives the number of its
 * window to show, "back" for the familiar's tab with a button to go back to it, or nothing. `opened` runs when a window was just put there,
 * `choose` when the player asks for the familiar's own page.
 */
let other = null;
/** Which of those windows each player sees now. */
const lent = new WeakMap();
const shareTab = (window) => { other = window; };

const detail = (component) => uid(GROUPS.details, component);

/** Sends only what is different from what the tab shows. */
function set(player, key, value, send) {
  const now = shown.get(player);
  if (now[key] === value) return;
  now[key] = value;
  send(player.getPacketSender(), value);
}

function render(player, familiar) {
  const { row, ticks, points } = familiar, manager = player.getSkillManager();
  const text = (component, value) => set(player, component, value, (sender) => sender.sendString(value, detail(component)));
  text(DETAILS.name, row.name);
  text(DETAILS.points, `${manager.getCurrentLevel(skill)}/${manager.getMaxLevel(skill)}`);
  // Half minutes, as the tab of 2009 counts.
  const half = Math.ceil(ticks / 50);
  text(DETAILS.time, `${Math.floor(half / 2)}:${half % 2 ? "30" : "00"}`);
  text(DETAILS.cost, String(row.specialCost));
  text(DETAILS.barText, `Special move: ${points}/${Familiars.FULL_SPECIAL}`);
  set(player, "bar", Math.round(points / Familiars.FULL_SPECIAL * PIECES), (sender, full) => {
    for (let i = 0; i < PIECES; i++) sender.sendInterfaceDisplayState(detail(DETAILS.bar + i), i >= full);
  });
  set(player, "lit", points >= row.specialCost && (player.getInventory().contains(number(row.scroll)) || Headgear.supplies(player, number(row.scroll))), (sender, lit) => sender.sendInterfaceDisplayState(detail(DETAILS.lit), !lit));
  set(player, "carries", Familiars.roomOf(familiar) > 0, (sender, carries) => sender.sendInterfaceDisplayState(detail(DETAILS.take + LAYER_OF), !carries));
  // The buttons are all there; only the one that works now shows.
  const own = Familiars.roomOf(familiar) > 0 ? undefined : row.buttons?.[familiar.button ?? 0];
  set(player, "own", own ?? null, (sender) => OWN_BUTTONS.forEach((label, i) => sender.sendInterfaceDisplayState(detail(DETAILS.own + i + LAYER_OF), label !== own)));
}

/** The option that another plugin gives its familiar, from the tab or its right-click menu. True when that plugin did something. */
function ownOption(player, clickType) {
  const familiar = Familiars.of(player), option = { player, npc: familiar.npc, familiar, clickType, handled: false };
  api.emitCustomEvent("summoning:familiar-option", option);
  return option.handled;
}

function showTab(player, familiar) {
  shown.set(player, { row: familiar.row });
  const sender = player.getPacketSender().sendSubInterface(TAB_PLACE, GROUPS.details, 1);
  sender.sendNpcHeadOnInterface(number(familiar.row.npc), detail(DETAILS.head));
  if (familiar.row.headAnimation) sender.sendInterfaceAnimation(detail(DETAILS.head), number(familiar.row.headAnimation));
  const [zoom, dx, dy] = familiar.row.head;
  sender.sendInterfaceAngle(detail(DETAILS.head), HEAD_BOX.angleX, HEAD_BOX.angleY, zoom).sendInterfacePosition(detail(DETAILS.head), HEAD_BOX.x + dx, HEAD_BOX.y + dy);
  const way = Specials.aimOf(familiar.row) ?? "click";
  Object.keys(WAYS).forEach((name, index) => sender.sendInterfaceDisplayState(detail(DETAILS.cast + index * 2 + LAYER_OF), name !== way));
  sender.sendInterfaceDisplayState(detail(DETAILS.back + LAYER_OF), other?.wants(player) !== "back");
  render(player, familiar);
}

function hideTab(player) {
  if (!shown.has(player)) return;
  shown.delete(player);
  player.getPacketSender().sendSubInterface(TAB_PLACE, ACCOUNT_TAB, 1);
  if (player.getInterfaceId() === GROUPS.burden) player.getPacketSender().sendInterfaceRemoval();
}

/** Brings the familiar's tab to the front. */
function openTab(player) {
  if (!shown.has(player) && !lent.has(player)) return player.sendMessage("You don't have a follower.");
  showOther(player);
  player.getPacketSender().sendTab(TAB);
}

/** The skill guide, on one of its three pages. */
function openGuide(player, page = "guide") {
  player.setInterfaceId(GROUPS[page]);
  player.getPacketSender().sendSubInterface(MAIN_MODAL, GROUPS[page], 0, frameOf(GROUPS[page]));
}

/** One entry for each item a familiar holds, as its window shows them. */
const slotsOf = (familiar) => Object.entries(familiar.items).flatMap(([item, amount]) => Array(amount).fill(Number(item)));

function renderBurden(player, familiar) {
  const items = slotsOf(familiar), inventory = player.getInventory().getItems();
  const show = (group, slot, item, amount) => set(player, `${group}/${slot}`, `${item}x${amount}`, (sender) => {
    if (item > 0) sender.sendItemOnInterface(uid(group, BURDEN.item + slot), item, 0, amount);
    else sender.clearItemOnInterface(uid(group, BURDEN.item + slot));
  });
  for (let slot = 0; slot < BURDEN_SLOTS; slot++) show(GROUPS.burden, slot, items[slot] ?? -1, 1);
  for (let slot = 0; slot < SIDE_SLOTS; slot++) show(GROUPS["burden-side"], slot, inventory[slot]?.getId() ?? -1, inventory[slot]?.getAmount() ?? 0);
}

function openBurden(player) {
  const familiar = Familiars.of(player);
  if (!familiar || !Familiars.roomOf(familiar)) return player.sendMessage("Your familiar can't carry items.");
  const now = shown.get(player);
  if (!now) return;
  for (const key of Object.keys(now)) if (key.includes("/")) delete now[key];
  player.setInterfaceId(GROUPS.burden);
  player.getPacketSender().sendSubInterface(MAIN_MODAL, GROUPS.burden, 0, frameOf(GROUPS.burden)).sendSubInterface(SIDE_MODAL, GROUPS["burden-side"], 3);
  renderBurden(player, familiar);
}

function burdenClick({ player, buttonId, action }) {
  const familiar = Familiars.of(player), group = buttonId >>> 16, component = buttonId & 0xffff;
  if (!familiar || player.getInterfaceId() !== GROUPS.burden) return;
  if (group === GROUPS.burden && component === BURDEN.take) Familiars.takeItems(player);
  else {
    const slot = component - BURDEN.item, out = group === GROUPS.burden;
    const item = out ? slotsOf(familiar)[slot] : player.getInventory().getItems()[slot]?.getId();
    if (!(item > 0)) return;
    if (action === EXAMINE) return player.sendMessage(core.ItemDefinition.forId(item).getExamine());
    const move = (amount) => {
      if (Familiars.of(player) !== familiar || player.getInterfaceId() !== GROUPS.burden || !(amount > 0)) return;
      if (out) Familiars.withdraw(player, item, amount);
      else Familiars.store(player, item, amount);
      renderBurden(player, familiar);
    };
    if (action !== ASK) return AMOUNTS[action] && move(AMOUNTS[action]);
    player.setEnteredAmountAction({ execute: move });
    return player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
  }
  renderBurden(player, familiar);
}

/** The option of a familiar that says Take, or what its plugin makes of it. */
const OWN_OPTION = 3;
const CLICKS = {
  ...Object.fromEntries(OWN_BUTTONS.map((_label, i) => [DETAILS.own + i, (player) => ownOption(player, OWN_OPTION)])),
  [DETAILS.talk]: (player) => { if (Familiars.of(player).npc) talk(player); },
  [DETAILS.back]: (player) => other?.back(player),
  [DETAILS.call]: (player) => Familiars.whistle(player),
  [DETAILS.take]: (player) => Familiars.takeItems(player),
  [DETAILS.cast]: (player) => Specials.cast(player, gain),
  [DETAILS.cast + 1]: (player) => Specials.cast(player, gain),
  [DETAILS.dismiss](player, action) {
    if (action !== 1) return Familiars.dismiss(player);
    api.sendMultiChatboxPrompt(player, "Are you sure you want to dismiss your familiar?", "Yes.", () => Familiars.dismiss(player), "No.", () => {});
  },
};

/** The tab with the familiar's own page, also when another plugin shows something else in it. */
function openFamiliar(player) {
  if (Familiars.of(player)) other?.choose?.(player);
  return openTab(player);
}

/** Puts the window there that belongs there now. */
function showOther(player) {
  const familiar = Familiars.of(player), wanted = other?.wants(player);
  if (typeof wanted === "number") {
    if (lent.get(player) === wanted) return;
    shown.delete(player);
    lent.set(player, wanted);
    player.getPacketSender().sendSubInterface(TAB_PLACE, wanted, 1);
    return void other.opened(player, wanted);
  }
  if (lent.delete(player) && !familiar) player.getPacketSender().sendSubInterface(TAB_PLACE, ACCOUNT_TAB, 1);
  if (!familiar) return hideTab(player);
  if (shown.get(player)?.row !== familiar.row) showTab(player, familiar);
  else render(player, familiar);
}

function start(pluginApi, addExperience, talkTo) {
  api = pluginApi;
  core = api.core;
  skill = summoning(core);
  gain = addExperience;
  talk = talkTo;
  api.onInterfaceActionButton(Object.keys(CLICKS).map((component) => detail(Number(component))), ({ player, buttonId, action }) => {
    if (Familiars.of(player)) CLICKS[buttonId & 0xffff](player, action);
  });
  for (const page of GUIDES) {
    api.onInterfaceActionButton(GUIDES.map((_page, index) => uid(GROUPS[page], GUIDE.tab + index)), ({ player, buttonId }) => {
      if (player.getInterfaceId() === GROUPS[page]) openGuide(player, GUIDES[(buttonId & 0xffff) - GUIDE.tab]);
    });
  }
  const slots = (group, count) => Array.from({ length: count }, (_, slot) => uid(group, BURDEN.item + slot));
  api.onInterfaceActionButton([uid(GROUPS.burden, BURDEN.take), ...slots(GROUPS.burden, BURDEN_SLOTS), ...slots(GROUPS["burden-side"], SIDE_SLOTS)], burdenClick);
  // The login, and Play on the welcome screen, set all tabs anew.
  for (const event of ["player:bootstrap-complete", "gameframe:ready"]) api.onCustomEvent(event, ({ player }) => { shown.delete(player); lent.delete(player); });
  api.onPlayerProcess(({ player }) => {
    showOther(player);
    if (shown.has(player) && player.getInterfaceId() === GROUPS.burden) renderBurden(player, Familiars.of(player));
  });
}

module.exports = { shareTab, ownOption, start, openGuide, openTab, openFamiliar, openBurden };
