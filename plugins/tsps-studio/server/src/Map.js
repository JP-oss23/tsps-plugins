"use strict";
const path = require("path");

/**
 * The world map of a made world. The client's own map screen is drawn from the game's cache and knows nothing of this
 * land, so whoever is on it gets this window instead when they open the map. Its pictures come out of the pack; the
 * client fetches each the first time it is seen. Every picture and name lies still on a sheet, and only the sheets move.
 */
const GROUP = 30310;
/** Asked for as the numbers of the pictures: above the world's own sprites (30000) and below those of the cache editor (2000000). */
const SPRITES = 900000;
const LARGEST = 4 * 1024 * 1024;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const TILE = 64;
const SCRIPT_MAINMODAL_OPEN = 2524;

/** The window, and the hole in it that shows the map. */
const SIZE = { w: 488, h: 326 };
const VIEW = { x: 24, y: 32, w: 440, h: 272 };
/** How many pixels a tile has on each sheet beside that of the whole. */
const CLOSE = [1, 2];
const STEP = 0.5;
/** Ticks after which the sheet is sent again: a client that has just fetched a picture draws it when something in the window moves. */
const AGAIN = [2, 5, 10];
const FONTS = [494, 495, 496];
/** About how wide a letter is, in pixels. */
const LETTER = 7;
const ORBS = ["orbs:worldmap", "orbs_nomap:worldmap", "orbs_osm:worldmap"];
const OP1 = 1 << 1;
const BACK = 0x2e2b23;
const EDGE = 0x5a5245;
const GOLD = 0xff981f;

/** A window's part with all that a client expects of one. */
function widgets(groupId) {
  const list = [];
  const uid = (component) => (groupId << 16) | component;
  const add = (parent, more) => {
    const fileId = list.length;
    const { x = 0, y = 0, w = 0, h = 0, ...rest } = more;
    list.push({
      uid: uid(fileId), id: uid(fileId), childIndex: -1, parentUid: parent, groupId, fileId, isIf3: true, type: 0, contentType: 0,
      rawX: x, rawY: y, rawWidth: w, rawHeight: h, x, y, width: w, height: h, widthMode: 0, heightMode: 0, xPositionMode: 0, yPositionMode: 0,
      scrollX: 0, scrollY: 0, scrollWidth: 0, scrollHeight: 0, isHidden: false, hidden: false, cachedHidden: false, rootIndex: -1, cycle: -1,
      modelFrame: 0, modelFrameCycle: 0, aspectWidth: 1, aspectHeight: 1, itemId: -1, itemQuantity: 0, ...rest,
    });
    return uid(fileId);
  };
  return { list, add };
}
const box = (x, y, w, h, color, more = {}) => ({ type: 3, x, y, w, h, filled: true, textColor: color, color, ...more });
const text = (x, y, w, h, says, more = {}) => ({ type: 4, x, y, w, h, text: says, fontId: 495, textColor: GOLD, color: GOLD, textShadowed: true, xTextAlignment: 1, yTextAlignment: 1, ...more });

/** Everything that never changes: the window with a sheet for each page and each size. */
function windowOf(pages, name) {
  const { list, add } = widgets(GROUP);
  const pictures = new Map();
  const root = add(-1, { w: SIZE.w, h: SIZE.h, xPositionMode: 1, yPositionMode: 1 });
  add(root, box(0, 0, SIZE.w, SIZE.h, 0x000000));
  add(root, box(1, 1, SIZE.w - 2, SIZE.h - 2, EDGE));
  add(root, box(3, 3, SIZE.w - 6, SIZE.h - 6, BACK));
  add(root, text(40, 6, SIZE.w - 80, 22, name, { fontId: 496 }));
  add(root, box(VIEW.x - 1, VIEW.y - 1, VIEW.w + 2, VIEW.h + 2, 0x000000));
  const view = add(root, { ...VIEW });
  const sprite = (file) => { const id = SPRITES + pictures.size; pictures.set(id, file); return id; };
  const sheets = pages.map((page) => {
    const { box: squares, per, scale, page: number, pictures: tiles } = page.pictures;
    const tilesWide = (squares.x1 - squares.x0 + 1) * TILE;
    const tilesHigh = (squares.y1 - squares.y0 + 1) * TILE;
    const x0 = squares.x0 * TILE;
    const y0 = squares.y0 * TILE;
    const ids = new Map(tiles.map(([c, r]) => [`${c}-${r}`, sprite(`${number}-${c}-${r}`)]));
    const whole = scale > 1 ? sprite(`${number}`) : null;
    const sheet = (zoom, last) => {
      const w = Math.ceil(tilesWide * zoom);
      const h = Math.ceil(tilesHigh * zoom);
      const layer = add(view, { x: 0, y: 0, w, h, isHidden: true, hidden: true });
      if (zoom < 1) add(layer, { type: 5, x: 0, y: 0, w, h, spriteId: whole });
      else {
        const side = per * TILE * zoom;
        for (const [c, r] of tiles) add(layer, { type: 5, x: c * side, y: h - (r + 1) * side, w: side, h: side, spriteId: ids.get(`${c}-${r}`) });
      }
      // The names meant for closer than the closest sheet are on that one.
      // A name that would lie over another is left out: it has room on a closer sheet. Large ones go first.
      const written = [];
      for (const { x, y, text: says, size, color, from = 0, to } of [...page.labels].sort((a, b) => (b.size ?? 0) - (a.size ?? 0))) {
        if ((from > zoom && !last) || (to !== undefined && zoom > to)) continue;
        const lines = String(says).split("<br>");
        const high = lines.length * 16;
        const half = Math.max(...lines.map((line) => line.length)) * LETTER / 2;
        // A sheet cuts off what sticks out of it.
        const mx = Math.max(half, Math.min(w - half, Math.round((x - x0) * zoom)));
        const my = Math.max(high / 2, Math.min(h - high / 2, h - Math.round((y - y0) * zoom)));
        if (written.some((one) => Math.abs(one.mx - mx) < one.half + half && Math.abs(one.my - my) < (one.high + high) / 2)) continue;
        written.push({ mx, my, half, high });
        add(layer, text(Math.round(mx) - 90, Math.round(my) - (high >> 1), 180, high, String(says), { fontId: FONTS[size] ?? FONTS[0], textColor: color, color }));
      }
      const you = add(layer, { x: 0, y: 0, w: 9, h: 9 });
      add(you, box(0, 0, 9, 9, 0x000000));
      add(you, box(1, 1, 7, 7, 0xffffff));
      add(you, box(2, 2, 5, 5, 0xd01818));
      return { zoom, layer, you, w, h };
    };
    const zooms = [...(whole === null ? [] : [1 / scale]), ...CLOSE];
    return { name: page.name, x0, y0, wide: tilesWide, high: tilesHigh, sheets: zooms.map((zoom, i) => sheet(zoom, i === zooms.length - 1)), holds: (x, y) => x >= x0 && x < x0 + tilesWide && y >= y0 && y < y0 + tilesHigh };
  });
  const buttons = new Map();
  const button = (x, y, says, does) => {
    const at = add(root, { x, y, w: 20, h: 20 });
    add(at, box(0, 0, 20, 20, 0x000000));
    add(at, box(1, 1, 18, 18, EDGE));
    add(at, text(0, 0, 20, 20, says, { fontId: 496 }));
    buttons.set(add(at, { type: 3, w: 20, h: 20, filled: true, textColor: 0, color: 0, opacity: 255, transparency: 255, flags: OP1, actions: [does] }), does);
  };
  button(SIZE.w - 26, 6, "X", "Close");
  button(8, 6, "+", "Zoom in");
  button(30, 6, "-", "Zoom out");
  button(2, VIEW.y + (VIEW.h >> 1) - 10, "W", "West");
  button(SIZE.w - 22, VIEW.y + (VIEW.h >> 1) - 10, "E", "East");
  button(SIZE.w - 70, 6, "N", "North");
  button(SIZE.w - 48, 6, "S", "South");
  button((SIZE.w >> 1) - 10, SIZE.h - 21, "o", "Where am I?");
  return { list, buttons, sheets, pictures };
}

/** Where a sheet lies so that a tile of it is in the middle, without showing what is past its edge. */
function place(sheet, page, x, y) {
  const along = (room, size, wanted) => (size <= room ? Math.round((room - size) / 2) : Math.round(Math.max(room - size, Math.min(0, wanted))));
  return [
    along(VIEW.w, sheet.w, VIEW.w / 2 - (x - page.x0) * sheet.zoom),
    along(VIEW.h, sheet.h, VIEW.h / 2 - (sheet.h - (y - page.y0) * sheet.zoom)),
  ];
}

/** One picture of the pack as a client takes it. Only a picture is ever sent. */
function picture(pack, file) {
  const bytes = pack.picture(file);
  if (bytes.length > LARGEST || !bytes.subarray(0, 8).equals(PNG)) throw new Error(`map/${file}.png is no picture`);
  return bytes.toString("base64");
}

/** The pictures go out by the way clients fetch the world's own sprites; what is not ours goes on to whoever had it. */
function serve(api, pack, pictures) {
  api.onServerStartup(() => {
    let own = null;
    try { own = require(path.join(process.cwd(), "plugins/world/CustomSprites.plugin"))._test.spritesResource; } catch { /* This TSPS serves its own in another way, or none. */ }
    if (typeof own !== "function") return;
    api.registerContentEndpoint("sprites", (query, segments) => {
      const id = Number(segments[0]);
      const file = segments.length === 1 ? pictures.get(id) : undefined;
      return file === undefined ? own(query, segments) : { id, png: picture(pack, file) };
    });
  });
}

function attach(api, pack) {
  const { core } = api;
  const { list, buttons, sheets, pictures } = windowOf(pack.map, pack.name);
  api.registerCustomInterface({ groupId: GROUP, widgets: list });
  serve(api, pack, pictures);
  /** Player -> what they look at: page, which of its sheets, and the tile in the middle. */
  const looking = new Map();
  const pageAt = (at) => sheets.findIndex((page) => page.holds(at.getX(), at.getY()));

  const later = (ticks, run) => core.TaskManager.submit(new (class extends core.Task { constructor() { super(ticks, false); } execute() { this.stop(); run(); } })());

  function show(player, now, before) {
    const sender = player.getPacketSender();
    const page = sheets[now.page];
    const sheet = page.sheets[now.sheet];
    if (before && before !== sheet) sender.sendInterfaceDisplayState(before.layer, true);
    // Kept inside, so that the next step back is seen at once.
    const halfW = Math.min(page.wide / 2, VIEW.w / 2 / sheet.zoom);
    const halfH = Math.min(page.high / 2, VIEW.h / 2 / sheet.zoom);
    now.x = Math.max(page.x0 + halfW, Math.min(page.x0 + page.wide - halfW, now.x));
    now.y = Math.max(page.y0 + halfH, Math.min(page.y0 + page.high - halfH, now.y));
    const lies = place(sheet, page, now.x, now.y);
    sender.sendInterfacePosition(sheet.layer, ...lies);
    mark(player, now);
    if (before !== sheet) sender.sendInterfaceDisplayState(sheet.layer, false);
    const turn = now.turn = (now.turn ?? 0) + 1;
    for (const ticks of AGAIN) later(ticks, () => { if (looking.get(player) === now && now.turn === turn && player.getInterfaceId?.() === GROUP) sender.sendInterfacePosition(sheet.layer, ...lies); });
  }
  function mark(player, now) {
    const page = sheets[now.page];
    const sheet = page.sheets[now.sheet];
    const at = player.getLocation();
    player.getPacketSender().sendInterfacePosition(sheet.you, Math.round((at.getX() - page.x0 + 0.5) * sheet.zoom) - 4, sheet.h - Math.round((at.getY() - page.y0 + 0.5) * sheet.zoom) - 4);
  }
  function open(player) {
    const at = player.getLocation();
    const page = pageAt(at);
    if (page < 0) return false;
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -3]);
    sender.sendInterface(GROUP);
    const now = { page, sheet: Math.min(1, sheets[page].sheets.length - 1), x: at.getX(), y: at.getY() };
    looking.set(player, now);
    show(player, now, null);
    return true;
  }
  function press(player, does) {
    const now = looking.get(player);
    if (!now || player.getInterfaceId?.() !== GROUP) return;
    if (does === "Close") {
      looking.delete(player);
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    const page = sheets[now.page];
    const before = page.sheets[now.sheet];
    const step = [VIEW.w * STEP / before.zoom, VIEW.h * STEP / before.zoom];
    if (does === "Zoom in") now.sheet = Math.min(page.sheets.length - 1, now.sheet + 1);
    if (does === "Zoom out") now.sheet = Math.max(0, now.sheet - 1);
    if (does === "West") now.x -= step[0];
    if (does === "East") now.x += step[0];
    if (does === "North") now.y += step[1];
    if (does === "South") now.y -= step[1];
    if (does === "Where am I?") {
      const at = player.getLocation();
      if (!page.holds(at.getX(), at.getY())) return;
      [now.x, now.y] = [at.getX(), at.getY()];
    }
    show(player, now, before);
  }

  const orbs = new Set(ORBS.map((orb) => core.CacheDefinitions.getComponentId?.(orb)).filter(Number.isInteger));
  api.onCustomEvent("player:widget-action", (event) => {
    const { player, packet } = event;
    if (event.handled || !orbs.has(packet?.widgetId) || packet.buttonNum !== 2) return;
    if (open(player)) event.handled = true;
  });
  api.onInterfaceActionButton([...buttons.keys()], ({ player, buttonId }) => press(player, buttons.get(buttonId)));
  api.onPlayerLocationChange(({ player }) => {
    const now = looking.get(player);
    if (!now) return;
    if (player.getInterfaceId?.() !== GROUP) looking.delete(player);
    else if (pageAt(player.getLocation()) === now.page) mark(player, now);
  });
  api.onPlayerLogout(({ player }) => looking.delete(player));
  api.registerCommand("worldmap", ({ player }) => { if (!open(player)) player.sendMessage(`That is the map of ${pack.name}, and you are not there.`); }, undefined, `The map of ${pack.name}, when you are there.`);
  return { open, press, looking, sheets, pictures };
}

module.exports = { attach, windowOf, place, picture, GROUP, VIEW };
