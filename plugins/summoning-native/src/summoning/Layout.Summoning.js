"use strict";

// The skill's windows: the pouches and scrolls at the obelisk, the same grid for Bogrog's swapping, the familiar's own side tab, a
// beast of burden's two and the skill guide. What is where comes from the interfaces of 2009 (669, 673, 662, 671 and 665); how it
// looks is Old School's: the frame of its windows (script 227), the buttons and special attack bar of its combat tab, and its fonts.

const { id } = require("../Game.js");
const { TYPE_RECTANGLE, TYPE_TEXT, TYPE_GRAPHIC, TYPE_MODEL, createWidgetGroup } = require("../Game.js").main().widgets;
const { FAMILIARS, number } = require("./Data.Summoning.js");
const { pets: PETS } = require("./pets.json");
const HEADGEAR = require("./headgear.json");
/** Kinds whose own name says too little. */
const PET_NAMES = { baby_dragon: "Baby dragon", ex_ex_parrot: "Ex-ex-parrot", mean_phoenix_eggling: "Mean phoenix eggling", cute_phoenix_eggling: "Cute phoenix eggling" };

const FONT = { small: 494, normal: 495, bold: 496, fancy: 497 };
const COLOUR = { title: 0xff981f, can: 0xff981f, cannot: 0x9f9f9f, need: 0xaf6a1a, white: 0xffffff, bar: 0x397d3b, barEmpty: 0x730606, barEdge: 0x2c2a23, barText: 0x000010, dark: 0x0e0e0c, light: 0x474745 };
/** Old School's script that draws a window's frame, title and close button in a layer. */
const FRAME_SCRIPT = 227;
/** Opens a side tab. A move that is aimed at an item opens the inventory, as High Alchemy does: the client opens no tab while you aim. */
const TAB_SCRIPT = 915, INVENTORY_TAB = 3;
/** The nine images of a button of the combat tab, and of one that is on. */
const BUTTON = 1141, BUTTON_ON = 1150, CORNER = 6;
const sprite = (n) => id(`summoning:sprites/s${n}`);
/** The flags that let a click on the first `n` options through. */
const ops = (actions) => ({ actions, flags: actions.reduce((bits, _action, index) => bits | (1 << (index + 1)), 0) });

/** A button that picks a target for the special move, as a spell does. The client only aims a button that has no action of its own. */
const aimed = (targets) => ({ ...targets === WAYS.item && { onTargetEnter: [TAB_SCRIPT, INVENTORY_TAB] }, flags: targets, spellActionName: "Cast", targetVerb: "Cast", opBase: "Special move", name: "Special move" });

/** The pages of the skill guide. */
const GUIDES = ["guide", "guide-pets", "guide-other"];
const GROUPS = Object.fromEntries(["pouches", "scrolls", "swap-pouches", "swap-scrolls", "details", "burden", "burden-side", ...GUIDES].map((name) => [name, id(`summoning:${name}`)]));
const uid = (group, component) => (group << 16) | component;

/** The layers of the window's frame (script 227 draws in it) and of what lies under the rest. */
const FRAME = 2, BACK = 3;
/** A group with short ways to add an image, a text and a rectangle. */
function board(group, width, height, centred) {
  const { widgets, add } = createWidgetGroup(group);
  const mode = centred ? { xPositionMode: 1, yPositionMode: 1 } : {};
  const root = add(0, -1, { rawWidth: width, rawHeight: height, width, height, ...mode });
  let next = 1000;
  const box = (x, y, w, h) => ({ rawX: x, rawY: y, rawWidth: w, rawHeight: h, x, y, width: w, height: h });
  // The client draws a lower number first, so what lies under the rest has a layer with a low number.
  const back = add(BACK, root, box(0, 0, width, height));
  const at = (component) => component ?? next++;
  return {
    widgets, root, back,
    layer: (x, y, w, h, component, more) => add(at(component), root, { ...box(x, y, w, h), ...more }),
    image: (n, x, y, w, h, { parent = root, component, ...more } = {}) => add(at(component), parent, { ...box(x, y, w, h), type: TYPE_GRAPHIC, spriteId: n === null ? -1 : sprite(n), ...more }),
    /** An image that the game already has. */
    own: (n, x, y, w, h, { parent = root, component, ...more } = {}) => add(at(component), parent, { ...box(x, y, w, h), type: TYPE_GRAPHIC, spriteId: n, ...more }),
    text: (text, x, y, w, h, { parent = root, component, ...more } = {}) => add(at(component), parent, { ...box(x, y, w, h), type: TYPE_TEXT, text, fontId: FONT.small, textShadowed: true, xTextAlignment: 1, textColor: COLOUR.title, color: more.textColor ?? COLOUR.title, ...more }),
    fill: (x, y, w, h, { parent = root, component, ...more } = {}) => add(at(component), parent, { ...box(x, y, w, h), type: TYPE_RECTANGLE, filled: true, color: 0, ...more }),
    model: (x, y, w, h, { parent = root, component, ...more } = {}) => add(at(component), parent, { ...box(x, y, w, h), type: TYPE_MODEL, modelId: -1, ...more }),
  };
}

/** The layer of a button has this number more than the button itself: hide that one to hide it all. */
const LAYER_OF = 500;
/** A button of Old School with an image in its middle. An empty text over the whole of it takes the click. */
function button({ layer, own, text }, x, y, w, h, component, actions, { on = false, icon, more = {} } = {}) {
  const parent = layer(x, y, w, h, component && component + LAYER_OF), first = on ? BUTTON_ON : BUTTON;
  const widths = [[0, CORNER], [CORNER, w - 2 * CORNER], [w - CORNER, CORNER]], heights = [[0, CORNER], [CORNER, h - 2 * CORNER], [h - CORNER, CORNER]];
  heights.forEach(([top, high], row) => widths.forEach(([left, wide], column) => own(first + row * 3 + column, left, top, wide, high, { parent, spriteTiling: true })));
  if (icon) own(sprite(icon[0]), Math.floor((w - icon[1]) / 2), Math.floor((h - icon[2]) / 2), icon[1], icon[2], { parent });
  if (component) text("", 0, 0, w, h, { parent, component, ...(actions ? ops(actions) : {}), ...more });
  return parent;
}

/** A dark inset with the double line of Old School's lists. */
function well({ fill, back }, x, y, w, h) {
  const more = { parent: back };
  fill(x, y, w, h, { opacity: 200, transparency: 200, ...more });
  fill(x, y, w, h, { filled: false, color: COLOUR.dark, ...more });
  fill(x + 1, y + 1, w - 2, h - 2, { filled: false, color: COLOUR.light, ...more });
}

/** The grid of pouches or scrolls: four in a row. */
const GRID = {
  tab: 41, view: 50, bar: 51, band: 60, icon: 5000, name: 6000,
};
const COLUMNS = 4, ROW = 68, COLUMN = 112;

function grid(name, { title, tabTitle, scrolls, options }) {
  const group = GROUPS[name], tools = board(group, 488, 334, true), { widgets, layer, image, text, fill } = tools;
  layer(0, 0, 488, 334, FRAME);
  // The red wolf or claw is the window that is open; the other one opens its window.
  const tab = (x, icon, open) => button(tools, x, 6, 58, 22, open ? undefined : GRID.tab, open ? undefined : [tabTitle], { on: open, icon: [icon, 35, 19] });
  tab(9, 1191, !scrolls);
  tab(69, 1190, scrolls);
  well(tools, 10, 42, 468, 282);
  const rows = Math.ceil(FAMILIARS.length / COLUMNS);
  const view = layer(12, 44, 448, 278, GRID.view, { scrollHeight: rows * ROW });
  layer(460, 44, 16, 278, GRID.bar, { noClickThrough: true });
  FAMILIARS.forEach((row, index) => {
    const x = (index % COLUMNS) * COLUMN, y = Math.floor(index / COLUMNS) * ROW;
    if (index % COLUMNS === 0) fill(0, y, 448, ROW, { parent: view, component: GRID.band + index / COLUMNS, opacity: (index / COLUMNS) % 2 ? 235 : 255, transparency: (index / COLUMNS) % 2 ? 235 : 255 });
    const product = number(scrolls ? row.scroll : row.pouch);
    // What the box of the client shows while the mouse is on it. It counts what you have by itself.
    const needs = name.startsWith("swap") ? [] : scrolls ? [[number(row.pouch), 1]] : row.needs.map(([item, amount]) => [number(item), amount]);
    image(null, x + 38, y + 4, 36, 32, {
      parent: view, component: GRID.icon + index, itemId: number(scrolls ? row.ghostScroll : row.ghostPouch), itemQuantity: 1, itemQuantityMode: 0,
      borderType: 1, spriteShadow: 0x333333, needs: { product, level: row.level, items: needs }, ...ops(name === "pouches" && row.pouches ? [...options, "Choose level"] : options),
    });
    text(row.name, x + 6, y + 37, 100, 28, { parent: view, component: GRID.name + index, fontId: FONT.normal, lineHeight: 13, textColor: COLOUR.cannot, color: COLOUR.cannot });
  });
  return { groupId: group, widgets, scroll: [{ viewComponent: GRID.view, scrollbarComponent: GRID.bar, contentHeight: rows * ROW }], title };
}

const DETAILS = { head: 10, points: 41, time: 42, call: 43, dismiss: 44, name: 45, take: 46, scroll: 47, lit: 48, cost: 49, cast: 51, bar: 60, barText: 90, own: 100, back: 120, talk: 125 };
/** What the familiars of other plugins can do at a press of a button: one button for each word (row.buttons). They carry nothing, so it is in the place of Take BoB. */
const OWN_BUTTONS = [...new Set(FAMILIARS.flatMap((row) => row.buttons ?? []))];
/** The pictures of those that have one, 44 by 34 (row.buttonIcons). */
const OWN_ICONS = Object.assign({}, ...FAMILIARS.map((row) => row.buttonIcons));
/** What those buttons do, for the box at the mouse (row.buttonHints). */
const OWN_HINTS = Object.assign({}, ...FAMILIARS.map((row) => row.buttonHints));
/** The special move has its buttons once for each way to use it; the tab shows the pair that the familiar needs. The numbers say what they can be aimed at. */
const WAYS = { click: 0, fighter: 1 << 12 | 1 << 14, object: 1 << 13, item: 1 << 15 | 1 << 16 };
/** The head, turned as in 2009. Each familiar has its own zoom and place (familiars.json), so that every head fills the box. */
const HEAD_BOX = { x: 46, y: 9, w: 78, h: 86, angleX: 2033, angleY: 1833 };
/** The special move bar is in this many pieces. */
const PIECES = 24;

function details() {
  const tools = board(GROUPS.details, 190, 261, false), { widgets, back, layer, image, own, text, fill, model } = tools;
  // The special attack bar of the combat tab.
  fill(21, 8, 148, 16, { parent: back, filled: false, color: COLOUR.barEdge });
  fill(22, 9, 146, 14, { parent: back, color: COLOUR.barEmpty });
  for (let i = 0; i < PIECES; i++) fill(23 + i * 6, 9, 6, 14, { component: DETAILS.bar + i, color: COLOUR.bar });
  text("Special move", 21, 8, 148, 16, { component: DETAILS.barText, textColor: COLOUR.barText, color: COLOUR.barText, yTextAlignment: 1, textShadowed: false });
  well(tools, 12, 29, 166, 108);
  const picture = layer(14, 31, 162, 104, 9);
  model(HEAD_BOX.x, HEAD_BOX.y, HEAD_BOX.w, HEAD_BOX.h, { parent: picture, component: DETAILS.head, rotationX: HEAD_BOX.angleX, rotationZ: 0, rotationY: HEAD_BOX.angleY, modelAngleX: HEAD_BOX.angleX, modelAngleY: HEAD_BOX.angleY, modelZoom: 2168 });
  text("", 0, 0, 162, 104, { parent: picture, component: DETAILS.talk, ...ops(["Talk-to"]), opBase: "Familiar", name: "Familiar" });
  image(1195, 17, 33, 32, 36, { component: DETAILS.scroll, aimedSprite: sprite("1195-chosen") });
  image(1194, 17, 33, 32, 36, { component: DETAILS.lit, aimedSprite: sprite("1194-chosen"), hidden: true, isHidden: true });
  text("", 17, 69, 32, 13, { component: DETAILS.cost });
  Object.values(WAYS).forEach((targets, way) => {
    const component = DETAILS.cast + way * 2, parent = layer(0, 0, 190, 137, component + LAYER_OF), use = targets ? aimed(targets) : { ...ops(["Cast"]), opBase: "Special move", name: "Special move" };
    text("", 21, 8, 148, 16, { parent, component, ...use });
    text("", 17, 33, 32, 36, { parent, component: component + 1, ...use });
  });
  // Only there when another plugin shares the tab (Details).
  text("List", 0, 0, 34, 18, { parent: button(tools, 141, 32, 34, 18, DETAILS.back, ["Back to the list"]), yTextAlignment: 1 });
  text("", 5, 140, 180, 22, { component: DETAILS.name, fontId: FONT.fancy, yTextAlignment: 1 });
  image(1182, 32, 166, 25, 25);
  image(1178, 134, 166, 25, 25);
  text("", 12, 193, 65, 14, { component: DETAILS.points, yTextAlignment: 1 });
  text("", 114, 193, 65, 14, { component: DETAILS.time, yTextAlignment: 1 });
  button(tools, 14, 213, 50, 40, DETAILS.call, ["Call Follower"], { more: { hint: ["Call: your familiar comes to you"] }, icon: [1179, 25, 25] });
  button(tools, 70, 213, 50, 40, DETAILS.take, ["Take BoB"], { more: { hint: ["Take items: everything that it carries"] }, icon: [777, 21, 21] });
  OWN_BUTTONS.forEach((label, i) => {
    const parent = button(tools, 70, 213, 50, 40, DETAILS.own + i, [label], { more: { opBase: "Familiar", name: "Familiar", ...OWN_HINTS[label] && { hint: [OWN_HINTS[label]] } } });
    if (OWN_ICONS[label]) own(number(OWN_ICONS[label]), 3, 3, 44, 34, { parent });
    else text(label, 0, 0, 50, 40, { parent, fontId: FONT.bold, yTextAlignment: 1 });
  });
  button(tools, 126, 213, 50, 40, DETAILS.dismiss, ["Dismiss Familiar", "Dismiss Now"], { more: { hint: ["Dismiss: send your familiar away"] }, icon: [1181, 25, 25] });
  return { groupId: GROUPS.details, widgets };
}

const BURDEN = { take: 41, item: 50 };
const BURDEN_SLOTS = 30, SIDE_SLOTS = 28;
const amounts = (verb) => [...["1", "5", "10", "All", "X"].map((amount) => `${verb}-${amount}`), "Examine"];

function burden() {
  const tools = board(GROUPS.burden, 400, 334, true), { widgets, back, layer, image, fill } = tools;
  layer(0, 0, 400, 334, FRAME);
  well(tools, 10, 42, 326, 282);
  for (let row = 1; row < 5; row++) for (const [i, color] of [COLOUR.dark, COLOUR.light].entries()) fill(12, 42 + row * 56 + i, 322, 1, { parent: back, color });
  for (let column = 1; column < 6; column++) for (const [i, color] of [COLOUR.dark, COLOUR.light].entries()) fill(10 + column * 54 + i, 44, 1, 278, { parent: back, color });
  button(tools, 344, 284, 46, 40, BURDEN.take, ["Take BoB"], { icon: [777, 21, 21] });
  for (let i = 0; i < BURDEN_SLOTS; i++) image(null, 20 + (i % 6) * 54, 55 + Math.floor(i / 6) * 56, 36, 32, { component: BURDEN.item + i, itemQuantityMode: 0, ...ops(amounts("Withdraw")) });
  return { groupId: GROUPS.burden, widgets, title: "Familiar Inventory" };
}

function burdenSide() {
  const { widgets, image } = board(GROUPS["burden-side"], 190, 261, false);
  for (let i = 0; i < SIDE_SLOTS; i++) image(null, 16 + (i % 4) * 42, 8 + Math.floor(i / 4) * 36, 36, 32, { component: BURDEN.item + i, itemQuantityMode: 2, ...ops(amounts("Store")) });
  return { groupId: GROUPS["burden-side"], widgets };
}

const GUIDE = { tab: 41, view: 50, bar: 51 };
const GUIDE_TITLES = ["Familiars", "Pets", "Other"], GUIDE_ROW = 38;
/** What each page shows: [level, item, text]. */
const levels = {
  guide: () => FAMILIARS.map((row) => [row.level, row.pouch, row.name]),
  "guide-pets": () => [...new Map(PETS.map((pet) => [pet.kind, pet])).values()].map((pet) => [pet.level, pet.stages[0].item, PET_NAMES[pet.kind] ?? pet.kind.replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase())]),
  "guide-other": () => [...HEADGEAR.map((row) => [row.level, row.enchanted, `${row.name}: holds ${row.room} scrolls`]), [99, "summoning:summoning-cape", "Summoning cape"]],
};

function guide(index) {
  const name = GUIDES[index], group = GROUPS[name], tools = board(group, 488, 334, true), { widgets, layer, image, text, fill } = tools;
  const rows = levels[name]().sort((a, b) => a[0] - b[0]);
  layer(0, 0, 488, 334, FRAME);
  well(tools, 10, 42, 342, 282);
  const view = layer(12, 44, 322, 278, GUIDE.view, { scrollHeight: rows.length * GUIDE_ROW });
  layer(334, 44, 16, 278, GUIDE.bar, { noClickThrough: true });
  rows.forEach(([level, item, what], row) => {
    const y = row * GUIDE_ROW;
    fill(0, y, 322, GUIDE_ROW, { parent: view, opacity: row % 2 ? 235 : 255, transparency: row % 2 ? 235 : 255 });
    text(String(level), 4, y, 32, GUIDE_ROW, { parent: view, fontId: FONT.bold, yTextAlignment: 1 });
    image(null, 40, y + 3, 36, 32, { parent: view, itemId: number(item), itemQuantity: 1, itemQuantityMode: 0 });
    text(what, 86, y, 230, GUIDE_ROW, { parent: view, fontId: FONT.normal, xTextAlignment: 0, yTextAlignment: 1 });
  });
  GUIDE_TITLES.forEach((title, tab) => {
    const parent = button(tools, 360, 44 + tab * 34, 118, 30, tab === index ? undefined : GUIDE.tab + tab, tab === index ? undefined : ["View"], { on: tab === index });
    text(title, 0, 0, 118, 30, { parent, fontId: FONT.normal, yTextAlignment: 1 });
  });
  return { groupId: group, widgets, scroll: [{ viewComponent: GUIDE.view, scrollbarComponent: GUIDE.bar, contentHeight: rows.length * GUIDE_ROW }], title: "Summoning Guide" };
}

const times = (verb) => [verb, `${verb}-5`, `${verb}-10`, `${verb}-All`, `${verb}-X`];
const DEFINITIONS = [
  grid("pouches", { title: "Summoning Pouch Creation", tabTitle: "Transform Scrolls", scrolls: false, options: [...times("Infuse"), "List"] }),
  grid("scrolls", { title: "Scroll Creation", tabTitle: "Infuse Pouches", scrolls: true, options: [...times("Transform"), "List"] }),
  grid("swap-pouches", { title: "Trade Pouches for Shards", tabTitle: "Trade Scrolls", scrolls: false, options: [...times("Trade"), "Value"] }),
  grid("swap-scrolls", { title: "Trade Scrolls for Shards", tabTitle: "Trade Pouches", scrolls: true, options: [...times("Trade"), "Value"] }),
  details(), burden(), burdenSide(), ...GUIDES.map((_name, index) => guide(index)),
];

/** The title that script 227 writes in the frame of a window. */
const TITLES = new Map(DEFINITIONS.filter(({ title }) => title).map(({ groupId, title }) => [groupId, title]));
/** For the packet that opens a window: draws its frame as soon as the client has the window. */
const frameOf = (group) => ({ postScripts: [{ scriptId: FRAME_SCRIPT, args: [uid(group, FRAME), TITLES.get(group)] }] });

module.exports = { board, button, well, ops, FONT, OWN_BUTTONS, WAYS, GUIDES, GUIDE, HEAD_BOX, LAYER_OF, frameOf, DEFINITIONS, GROUPS, GRID, DETAILS, BURDEN, BURDEN_SLOTS, SIDE_SLOTS, PIECES, COLOUR, uid };
