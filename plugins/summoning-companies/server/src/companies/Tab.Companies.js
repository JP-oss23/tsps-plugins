"use strict";

// What the summoning tab shows while a company is out: a row for each summon, and the orders, which are for the rows that are ticked. A
// click on a company ticks that one alone. A click on the familiar opens its own page, which is Summoning's.
//
// Move, Attack, Gather, Bring and Special need a target. They are icons: the Summoning client plugin gives the one that was clicked a white border, waits for
// the next click in the world and sends the order. The others are buttons, and work at once, without that plugin too.

const { id } = require("../Game.js");
const Layout = require("../Game.js").summoning("Layout");
const Details = require("../Game.js").summoning("Details");
const Familiars = require("../Game.js").summoning("Familiars");
const Headgear = require("../Game.js").summoning("Headgear");
const Companion = require("../Game.js").summoning("Companion");
const { commands } = require("../Client.js");
const { number } = require("../Game.js").summoning("Data");
const Companies = require("./Companies.Companies.js");
const Orders = require("./Orders.Companies.js");
const Orb = require("./Orb.Companies.js");
const Work = require("./Work.Companies.js");
const Upgrade = require("./Upgrade.Companies.js");

const OVERVIEW = id("summoning-companies:tab"), { FONT, uid } = Layout;
const COLOUR = { bar: 0x397d3b, empty: 0x730606, edge: 0x2c2a23, quiet: 0xc8c0a8, special: 0x4a9ec4 };
const LABELS = { move: "Move", attack: "Attack", gather: "Gather", bring: "Bring", special: "Special", follow: "Follow", hold: "Stay", guard: "Guard", call: "Call", dismiss: "Dismiss" };
/** The orders that the client plugin aims. */
const AIMED = new Set(["move", "attack", "gather", "bring", "special"]);
/** What each does, for the box at the mouse. */
const HINTS = {
  move: ["Move: click a place", "and they go there"],
  attack: ["Attack: click a monster", "and they fight it"],
  gather: ["Gather: click a tree, rock", "or fishing spot"],
  bring: ["Bring: click a bank or player", "and they take their items there"],
  special: ["Special move: click a monster,", "or the ground when it needs none"],
  follow: ["Follow: they walk with you", "and help when you fight"],
  hold: ["Stay: they wait where they are"],
  guard: ["Guard: they stay, and attack", "monsters that come near"],
  call: ["Call: they come to you at once"],
  dismiss: ["Dismiss: send them away"],
};
/** What a right-click says, when it isn't the label. The second option needs no target. */
const OPTIONS = { bring: ["Bring", "Bring now"], special: ["Special move", "Special move now"] };
/** Summoning's own pictures: the whistle, and the wolf with a line through it. The others are in cache/sprites. */
const PICTURES = { call: 1179, dismiss: 1181 };
const BUTTON = 40, ICON = 2100;
/** The orders with their place and size: first the icons that wait for a target, as Client.js says them, and under them the buttons. */
const rowOf = (names, x, y, w, h, step) => names.map((name, i) => [name, x + i * step, y, w, h]);
const GENERAL = [...rowOf([...AIMED], 4, 189, 36, 36, 37), ...rowOf(["follow", "hold", "guard", "call", "dismiss"], 4, 226, 36, 32, 37)];

// ---- The overview ----

/** A row for each company that can be out at once and one for the familiar. Four are in sight; with more the list scrolls. */
const ROWS = Companies.LEVELS.length + 1, IN_SIGHT = 4, ROW_HEIGHT = 38, WIDE = 161;
/** A row has its parts from 3000 on, each row 40 numbers further. The bars of its health and its special move points are in ten pieces. */
const PART = { edge: 1, empty: 2, bar: 10, icon: 20, name: 21, time: 22, does: 23, click: 24, tick: 25, box: 26, open: 27, special: 30 }, FIRST = 3000, NEXT = 40, PIECES = 10;
/** The list, its scroll bar, and for the client how high all rows together are. */
const LIST = 34, SCROLL = 35, HEIGHT = 36, ROW_LAYER = 600;
const part = (row, name) => FIRST + row * NEXT + PART[name];
const ALL = 30, ALL_TEXT = 2010, TITLE = 32;
/** The game's own box for a tick, without and with it. */
const BOX = 697, TICKED = 699;

function orders(tools) {
  GENERAL.forEach(([name, x, y, w, h], i) => {
    const options = OPTIONS[name] ?? [LABELS[name]], more = { opBase: "Summons", name: "Summons", hint: HINTS[name] };
    if (AIMED.has(name)) {
      tools.own(id(`summoning-companies:sprites/${name}`), x, y, w, h, { component: ICON + i, aimedSprite: id(`summoning-companies:sprites/${name}-chosen`) });
      tools.text("", x, y, w, h, { component: BUTTON + i, ...Layout.ops(options), ...more });
      return;
    }
    const picture = PICTURES[name], parent = Layout.button(tools, x, y, w, h, BUTTON + i, options, { icon: picture && [picture, 25, 25], more });
    if (!picture) tools.own(id(`summoning-companies:sprites/${name}`), 0, 0, w, h, { parent });
  });
}

function overview() {
  const tools = Layout.board(OVERVIEW, 190, 261, false), { widgets, layer, image, own, text, fill } = tools;
  text("Summons", 6, 0, 178, 14, { component: TITLE });
  Layout.well(tools, 4, 14, 182, IN_SIGHT * ROW_HEIGHT + 4);
  const list = layer(6, 16, WIDE, IN_SIGHT * ROW_HEIGHT, LIST, { scrollHeight: IN_SIGHT * ROW_HEIGHT });
  layer(168, 16, 16, IN_SIGHT * ROW_HEIGHT, SCROLL, { noClickThrough: true, hidden: true, isHidden: true });
  text(String(IN_SIGHT * ROW_HEIGHT), 0, 0, 1, 1, { component: HEIGHT, parent: tools.back, hidden: true, isHidden: true });
  for (let row = 0; row < ROWS; row++) {
    const inside = { parent: layer(0, row * ROW_HEIGHT, WIDE, ROW_HEIGHT, ROW_LAYER + row, { parentUid: list }) };
    image(null, 0, 1, 36, 32, { ...inside, component: part(row, "icon"), itemQuantityMode: 0 });
    text("", 38, 1, 94, 13, { ...inside, component: part(row, "name"), xTextAlignment: 0 });
    text("", 114, 1, 44, 13, { ...inside, component: part(row, "time"), xTextAlignment: 2 });
    fill(38, 14, 120, 9, { ...inside, component: part(row, "edge"), color: COLOUR.edge });
    fill(39, 15, 118, 4, { ...inside, component: part(row, "empty"), color: COLOUR.empty });
    for (let i = 0; i < PIECES; i++) {
      const x = 39 + Math.floor(i * 11.8);
      fill(x, 15, 12, 4, { ...inside, component: part(row, "bar") + i, color: COLOUR.bar });
      fill(x, 20, 12, 2, { ...inside, component: part(row, "special") + i, color: COLOUR.special });
    }
    text("", 38, 23, 102, 14, { ...inside, component: part(row, "does"), xTextAlignment: 0, textColor: COLOUR.quiet, color: COLOUR.quiet });
    text("", 0, 0, WIDE, ROW_HEIGHT, { ...inside, component: part(row, "click"), ...Layout.ops(["Select"]) });
    text("", 0, 0, WIDE, ROW_HEIGHT, { ...inside, component: part(row, "open"), ...Layout.ops(["Open"]) });
    own(BOX, 141, 21, 17, 17, { ...inside, component: part(row, "tick"), ...Layout.ops(["Add"]) });
    own(TICKED, 141, 21, 17, 17, { ...inside, component: part(row, "box"), ...Layout.ops(["Leave out"]) });
  }
  text("", 0, 0, 182, 16, { parent: Layout.button(tools, 4, 172, 182, 16, ALL, ["Select"]), component: ALL_TEXT, yTextAlignment: 1 });
  orders(tools);
  return { groupId: OVERVIEW, widgets, scroll: [{ viewComponent: LIST, scrollbarComponent: SCROLL, contentHeightComponent: HEIGHT, contentHeight: IN_SIGHT * ROW_HEIGHT }] };
}

const minutes = (ticks) => { const half = Math.ceil(ticks / 50); return `${Math.floor(half / 2)}:${half % 2 ? "30" : "00"}`; };

function healthOf({ members, row, level }) {
  const left = members.filter(({ dying }) => !dying).reduce((sum, { npc, hitpoints }) => sum + (npc?.getHitpoints() ?? hitpoints), 0);
  const { hitpoints, count } = Companies.statsOf(row, level);
  return Math.min(1, left / (hitpoints * count));
}
const nameOf = ({ row, level }) => `${row.name} lvl ${level}`;
function doing(player, company) {
  const { row, order } = company, does = Companies.DOES[order.kind], carried = Companies.held(company);
  const now = Companies.victimOf(player, company) && order.kind !== "attack" ? "Fighting" : typeof does === "function" ? does(order) : does;
  return carried ? `${now.replace(/ you$/, "")} (${carried}/${Companies.statsOf(row, company.level).carry})` : now;
}

/** What a familiar does now, in the words of an order. */
const orderOf = ({ setOn, stays }) => (setOn ? "attack" : stays ? "hold" : "follow");
const FAMILIAR_DOES = { attack: "Attacking", hold: "Staying", follow: "Following you" };

/** What the client shows beside a row while the mouse is on it, a line each. */
function about(player, { row, points, level, members }, does) {
  const scroll = number(row.scroll), name = core?.ItemDefinition.forId(scroll)?.getName().replace(/ scroll$/i, "") ?? "Special move";
  const has = player.getInventory?.().contains(scroll) || Headgear.supplies(player, scroll);
  return [...row.company ? [`Level ${level}, ${members.length} of ${Companies.statsOf(row, level).count} members`, does] : [], `${name}: takes ${row.specialCost} of ${points} points`, ...has ? [] : ["You have no scroll for it"]];
}

/** What the rows say: the companies in the order they came, and then the familiar. */
function rowsOf(player) {
  const familiar = Familiars.of(player);
  const rows = Companies.of(player).map((company) => ({ company, key: Orders.keyOf(company), icon: Upgrade.pouchOf(company.row, company.level), name: nameOf(company), time: minutes(company.ticks), part: healthOf(company), special: company.points / Companies.FULL_SPECIAL, does: doing(player, company), about: about(player, company, Work.tradeOf(company)) }));
  if (familiar) {
    const { row, npc, ticks, away } = familiar, most = row.combat?.hitpoints, now = away?.hitpoints ?? npc?.getHitpoints?.() ?? 0;
    rows.push({ familiar, key: Orders.FAMILIAR, icon: number(row.pouch), name: row.name, time: minutes(ticks), part: most ? Math.min(1, now / most) : 1, special: familiar.points / Familiars.FULL_SPECIAL, about: about(player, familiar), does: away ? "Carrying you" : FAMILIAR_DOES[orderOf(familiar)] });
  }
  return rows;
}

// ---- Which window shows ----

/** Who looks at the page of their familiar. */
const opened = new WeakMap();
/** How many summons each player had. A new one brings the list back. */
const counts = new WeakMap();
/** What the window of each player shows now: { group, ...texts }. */
const shown = new WeakMap();
let core = null;

/** The familiar's page, or without one the list. */
const openPage = (player, familiar) => {
  if (!familiar) return void opened.delete(player);
  // Also right after it came, before the tab counted it.
  counts.set(player, Companies.of(player).length + 1);
  opened.set(player, familiar);
};

/** For Summoning's tab: the number of our window, "back" for the familiar's own page, or nothing without a company. */
function wants(player) {
  const mine = Companies.of(player), familiar = Familiars.of(player), count = mine.length + (familiar ? 1 : 0);
  if (!mine.length) { opened.delete(player); counts.delete(player); return undefined; }
  const fresh = count > (counts.get(player) ?? 0) && counts.has(player);
  counts.set(player, count);
  if (fresh || !familiar || opened.get(player) !== familiar) { opened.delete(player); return OVERVIEW; }
  return "back";
}

/** What the client plugin shows from above and while an order waits: who is out, who listens, and where they are (`StateMessage` of its messages.ts). */
function stateOf(player) {
  const familiar = Orders.familiarOf(player), open = Orb.isOpen(player), indexes = (list, own) => [...list.flatMap(Companies.alive).map(({ npc }) => npc.getIndex()), ...own ? [own.npc.getIndex()] : []];
  const rows = rowsOf(player).map(({ key, icon, name, part: health, about, company, familiar: one }) => ({ key, icon, name, health: Math.ceil(health * 100), about, hears: Orders.isTicked(player, key), ...open && whereIs(company, one) }));
  return { type: "state", open, selected: indexes(Orders.selected(player), Orders.listener(player)), mine: indexes(Companies.of(player), familiar), page: pageKey(player), rows };
}
const NOBODY = { type: "state", open: false, selected: [], mine: [], page: "", rows: [] };
/** Where the player looks: at the familiar's page, or at the one they picked last. The number tells a second time from the first. */
const pageKey = (player) => (opened.has(player) ? Orders.FAMILIAR : Orders.pickedLast(player));
/** While somebody looks into the orb: the tile of a summon, so the camera can go there. */
function whereIs(company, familiar) {
  const npc = company ? Companies.alive(company)[0]?.npc : familiar.npc, at = npc && Companies.tileOf(npc);
  return at && { at: { x: at.x, y: at.y, level: at.z } };
}
/** What the client plugin of each player knows, so it only hears what is new. */
const told = new WeakMap();
function tell(player, state) {
  if (!Companion.isReady(player)) return void told.delete(player);
  const now = JSON.stringify(state);
  if ((told.get(player) ?? JSON.stringify(NOBODY)) === now) return;
  told.set(player, now);
  Companion.send(player, state);
}

/** Ways to send only what is different from what the window shows. */
function writer(player, now) {
  const sender = player.getPacketSender(), at = (component) => uid(now.group, component);
  const set = (key, value, send) => { if (now[key] !== value) { now[key] = value; send(sender, value); } };
  return {
    at, set,
    text: (component, value) => set(component, value, () => sender.sendString(value, at(component))),
    hide: (component, hidden) => set(`h${component}`, hidden, () => sender.sendInterfaceDisplayState(at(component), hidden)),
    bar(first, pieces, full) { for (let i = 0; i < pieces; i++) this.hide(first + i, i >= full); },
  };
}

function renderOverview(player, now) {
  const write = writer(player, now), rows = rowsOf(player), ticked = rows.filter(({ key }) => Orders.isTicked(player, key));
  write.text(HEIGHT, String(Math.max(IN_SIGHT, rows.length) * ROW_HEIGHT));
  write.hide(SCROLL, rows.length <= IN_SIGHT);
  for (let i = 0; i < ROWS; i++) {
    const row = rows[i];
    write.hide(ROW_LAYER + i, !row);
    if (!row) continue;
    write.text(part(i, "name"), row.name);
    write.text(part(i, "time"), row.time);
    write.set(part(i, "icon"), row.icon, (sender) => sender.sendItemOnInterface(write.at(part(i, "icon")), row.icon, 0, 1));
    write.text(part(i, "does"), row.does.length > 19 ? `${row.does.slice(0, 18).trim()}...` : row.does);
    write.hide(part(i, "click"), !row.company);
    write.hide(part(i, "open"), !row.familiar);
    write.hide(part(i, "tick"), ticked.includes(row));
    write.hide(part(i, "box"), !ticked.includes(row));
    write.bar(part(i, "bar"), PIECES, Math.ceil(row.part * PIECES));
    write.bar(part(i, "special"), PIECES, Math.round(row.special * PIECES));
  }
  write.text(ALL_TEXT, ticked.length === rows.length ? "Select none" : "Select all");
}

function render(player) {
  const now = shown.get(player), wanted = wants(player);
  tell(player, stateOf(player));
  // Another window comes in this tick (Details).
  if (!now || now.group !== wanted) return;
  renderOverview(player, now);
}

function click(player, component, action) {
  if (component === ALL) return Orders.isAllTicked(player) ? Orders.tickNone(player) : Orders.tickAll(player);
  const name = GENERAL[component - BUTTON]?.[0];
  if (name) {
    if (!AIMED.has(name) || action === 2) return Orders.ORDERS[name]?.(player);
    // The client plugin aims an icon itself, so this click is of a client without it. Only the second option needs no target: Bring goes to who had it last.
    const no = Companion.refusal(player);
    return no && player.sendMessage(no);
  }
  const row = rowsOf(player)[Math.floor((component - FIRST) / NEXT)];
  if (!row) return undefined;
  switch ((component - FIRST) % NEXT) {
    case PART.click: return Orders.tickOnly(player, row.key);
    case PART.open: return openPage(player, row.familiar);
    default: return Orders.toggle(player, row.key);
  }
}

function start(api) {
  core = api.core;
  api.registerCustomInterface(overview());
  const rows = Array.from({ length: ROWS }, (_, row) => ["click", "open", "tick", "box"].map((name) => part(row, name))).flat();
  const buttons = [ALL, ...GENERAL.map((_order, i) => BUTTON + i), ...rows].map((component) => uid(OVERVIEW, component));
  api.onInterfaceActionButton(buttons, ({ player, buttonId, action }) => {
    if (!Companies.of(player).length) return;
    click(player, buttonId & 0xffff, action);
    render(player);
  });
  Details.shareTab({
    wants,
    opened(player, group) { shown.set(player, { group }); render(player); },
    back(player) { opened.delete(player); },
    choose(player) { openPage(player, Familiars.of(player)); },
  });
  for (const event of ["player:bootstrap-complete", "gameframe:ready"]) api.onCustomEvent(event, ({ player }) => { shown.delete(player); });
  api.onPlayerProcess(({ player }) => {
    if (Companies.of(player).length) return render(player);
    // The client must not go on looking from above when the last one fell.
    shown.delete(player);
    return tell(player, NOBODY);
  });
  api.onCustomEvent("summoning:companion-ready", ({ player }) => {
    told.delete(player);
    Companion.send(player, commands());
  });
}

module.exports = { start, openPage, OVERVIEW, GENERAL, overview, rowsOf, stateOf, wants };
