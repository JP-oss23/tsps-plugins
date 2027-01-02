"use strict";

// Who is out, as a list beside the Summoning orb: a click on the orb opens it, a click on a line picks that one and opens the tab. Another click on the
// orb closes it, and so do the cross and a step.

const { id } = require("../Game.js");
const Layout = require("../Game.js").summoning("Layout");
const Details = require("../Game.js").summoning("Details");
const Companies = require("./Companies.Companies.js");
const Orders = require("./Orders.Companies.js");
const { rowsOf } = require("./Tab.Companies.js");

const LIST = id("summoning-companies:list"), { FONT, uid } = Layout;
/** The place for a window that can be anywhere on the screen. */
const SCREEN = (161 << 16) | 92;
const COLOUR = { edge: 0x000000, face: 0x5d5447, quiet: 0xc8c0a8, white: 0xffffff, gold: 0xffd24a, health: 0x397d3b, lost: 0x730606 };
/** Beside the orb and clear of the tabs, which would cover it. It is seen from the right side of the screen. */
const FROM_RIGHT = 244, TOP = 168;
const WIDTH = 176, HEAD = 18, ROW = 28, PIECES = 10, PIECE = 4;
/** What has a lower number is drawn first, so the ground of a line comes before what is on it. The first line is for all of them together, then one for each company that can be out and one for the familiar. */
const LINES = Companies.LEVELS.length + 2, CLOSE = 3;
const FIRST = 100, NEXT = 40, PART = { row: 0, edge: 1, face: 2, icon: 3, name: 4, does: 5, lost: 6, bar: 10, click: 30 };
const part = (line, name) => FIRST + line * NEXT + PART[name];

function list() {
  const tools = Layout.board(LIST, WIDTH, HEAD + LINES * ROW + 3, false), { widgets, layer, image, text, fill } = tools;
  Object.assign(widgets[0], { xPositionMode: 2, rawX: FROM_RIGHT, x: FROM_RIGHT, rawY: TOP, y: TOP });
  fill(0, 0, WIDTH, HEAD, { color: COLOUR.edge });
  text("Choose a summon", 5, 2, 140, 14, { fontId: FONT.bold, xTextAlignment: 0, textColor: COLOUR.face, color: COLOUR.face, textShadowed: false });
  text("x", WIDTH - 18, 1, 16, 14, { component: CLOSE, ...Layout.ops(["Close"]), textColor: COLOUR.quiet, color: COLOUR.quiet });
  for (let line = 0; line < LINES; line++) {
    const inside = { parent: layer(0, HEAD + line * ROW, WIDTH, ROW, part(line, "row")) };
    fill(0, 0, WIDTH, ROW, { ...inside, component: part(line, "edge"), color: COLOUR.edge });
    fill(1, 0, WIDTH - 2, ROW - 1, { ...inside, component: part(line, "face"), color: COLOUR.face });
    image(null, 1, -2, 36, 32, { ...inside, component: part(line, "icon"), itemQuantityMode: 0 });
    text("", 38, 1, 136, 13, { ...inside, component: part(line, "name"), xTextAlignment: 0, textColor: COLOUR.white, color: COLOUR.white });
    text("", 38, 13, 90, 13, { ...inside, component: part(line, "does"), xTextAlignment: 0, textColor: COLOUR.quiet, color: COLOUR.quiet });
    fill(WIDTH - 45, 16, PIECES * PIECE + 2, 6, { ...inside, component: part(line, "lost"), color: COLOUR.lost });
    for (let i = 0; i < PIECES; i++) fill(WIDTH - 44 + i * PIECE, 17, PIECE, 4, { ...inside, component: part(line, "bar") + i, color: COLOUR.health });
    text("", 0, 0, WIDTH, ROW, { ...inside, component: part(line, "click"), ...Layout.ops(["Open"]) });
  }
  return { groupId: LIST, widgets };
}

/** What the list of each player shows, by component. */
const shown = new WeakMap();

/** Everything that is out, and with more than one of them a line for all. */
function linesOf(player) {
  const rows = rowsOf(player);
  return rows.length > 1 ? [{ key: "all", icon: -1, name: "All summons", does: `${rows.length} are out`, part: null }, ...rows] : rows;
}

function render(player) {
  const now = shown.get(player);
  const sender = player.getPacketSender(), lines = linesOf(player);
  const set = (key, value, send) => { if (now[key] !== value) { now[key] = value; send(value); } };
  const text = (component, value) => set(component, value, () => sender.sendString(value, uid(LIST, component)));
  const hide = (component, hidden) => set(`h${component}`, hidden, () => sender.sendInterfaceDisplayState(uid(LIST, component), hidden));
  for (let i = 0; i < LINES; i++) {
    const line = lines[i];
    hide(part(i, "row"), !line);
    if (!line) continue;
    const listens = line.key === "all" ? Orders.isAllTicked(player) : Orders.isTicked(player, line.key) && !Orders.isAllTicked(player);
    text(part(i, "name"), listens ? `<col=${COLOUR.gold.toString(16)}>${line.name}</col>` : line.name);
    text(part(i, "does"), line.does.length > 17 ? `${line.does.slice(0, 16).trim()}...` : line.does);
    set(part(i, "icon"), line.icon, (icon) => (icon > 0 ? sender.sendItemOnInterface(uid(LIST, part(i, "icon")), icon, 0, 1) : sender.clearItemOnInterface(uid(LIST, part(i, "icon")))));
    hide(part(i, "lost"), line.part === null);
    for (let piece = 0; piece < PIECES; piece++) hide(part(i, "bar") + piece, line.part === null || piece >= Math.ceil(line.part * PIECES));
  }
}

const isOpen = (player) => player.getInterfaceId() === LIST;
const close = (player) => { player.getPacketSender().sendInterfaceRemoval(); };

/** The click on the orb: it opens the list, or closes it. */
function press(player) {
  if (isOpen(player)) return close(player);
  shown.set(player, { at: `${player.getLocation()}` });
  player.setInterfaceId(LIST);
  // Not a modal one: a click beside it still walks, and that step closes it.
  player.getPacketSender().sendSubInterface(SCREEN, LIST, 1);
  return render(player);
}

function pick(player, line, openPage) {
  const row = linesOf(player)[line];
  close(player);
  if (!row) return;
  // The familiar has a page of its own.
  if (row.familiar) Details.openFamiliar(player);
  else Orders.command(player, ["company", "open", row.key], openPage);
}

function start(api, openPage) {
  api.registerCustomInterface(list());
  const clicks = Array.from({ length: LINES }, (_, line) => uid(LIST, part(line, "click")));
  api.onInterfaceActionButton([uid(LIST, CLOSE), ...clicks], ({ player, buttonId }) => {
    if (!isOpen(player)) return;
    const component = buttonId & 0xffff;
    if (component === CLOSE) close(player);
    else pick(player, Math.floor((component - FIRST) / NEXT), openPage);
  });
  api.onPlayerProcess(({ player }) => {
    if (!isOpen(player)) return;
    if (Companies.of(player).length && shown.get(player)?.at === `${player.getLocation()}`) render(player);
    else close(player);
  });
}

module.exports = { start, press, isOpen, linesOf, list, LIST };
