"use strict";

// What the plugin keeps for a player and what it trades: saved by name, never half done, and nothing that has something of its own on it.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const SRC = path.join(__dirname, "..", "src"), MOST = 0x7fffffff, COINS = 995;

/** Whether a plugin's item stacks, as its file in cache/items says. */
const stacksByFile = (name) => {
  const file = path.join(__dirname, "../..", "cache", "items", `${String(name).split(":")[1]}.json`);
  return fs.existsSync(file) && JSON.parse(fs.readFileSync(file, "utf8")).fields.stackability === 1;
};

/** Stands for any part of the server that a test doesn't look at. */
const any = new Proxy(function () {}, { get: (_own, name) => (name === Symbol.iterator ? function* () {} : name === Symbol.toPrimitive ? () => 0 : any), apply: () => any });

/** The plugin in a small server where its things start at the number `first`, and items without `gone` in their name exist. */
function world(first, gone = null) {
  for (const file of Object.keys(require.cache)) if (file.startsWith(SRC)) delete require.cache[file];
  const ids = new Map(), names = new Map(), login = [];
  const idOf = (name, kind) => {
    if (!/:(sprite|animation|graphic|model)$/.test(`:${kind}`) && kind !== "item") throw new Error("not one of these");
    if (!ids.has(name)) { ids.set(name, first + ids.size); names.set(first + ids.size - 1, name); }
    return ids.get(name);
  };
  class Item {
    static pluginAliases = { savedItem: (id) => names.get(id) ?? id, itemId: (name) => (gone?.test(name) ? undefined : idOf(name, "item")) };
    constructor(id, amount = 1, meta = null) { Object.assign(this, { id, amount, meta }); }
    getId() { return this.id; }
    getAmount() { return this.amount; }
    getMeta() { return this.meta; }
    getDefinition() { return core.ItemDefinition.forId(this.id); }
  }
  const tasks = [];
  const core = {
    Item, Animation: class { static DEFAULT_RESET_ANIMATION = new this(); }, Graphic: class {}, Task: class { stop() {} }, Misc: { getRandom: () => 0 }, RemoteView: any, ItemIdentifiers: {},
    ItemDefinition: { forId: (id) => ({ getName: () => String(names.get(id) ?? id), isStackable: () => id === COINS || stacksByFile(names.get(id)), isTradeable: () => true }) },
    Skill: { values: () => [{ getClientId: () => 24 }] }, NpcDefinition: { forId: () => ({}) },
  };
  const api = new Proxy({ core, emitCustomEvent: (name, request) => { if (name === "content:services") request.services = any; },
    getTaskManager: () => ({ submit: (task) => tasks.push(task) }), onPlayerLogin: (handler) => login.push(handler) }, { get: (own, name) => own[name] ?? (() => {}) });
  require(path.join(SRC, "Game.js")).start(api, { idOf });
  const load = (file) => require(path.join(SRC, "summoning", `${file}.Summoning.js`));
  return { api, core, load, tasks, login, number: load("Data").number, Item };
}

function playerOf({ core }, items = [], attributes = {}, slots = 28) {
  const rows = Array.from({ length: slots }, (_, slot) => items[slot] ?? new core.Item(-1, 0)), said = [], stacks = (id) => core.ItemDefinition.forId(id).isStackable();
  const inventory = {
    getItems: () => rows, getAmount: (id) => rows.reduce((sum, item) => sum + (item.id === id ? item.amount : 0), 0), contains: (id) => rows.some((item) => item.id === id),
    getFreeSlots: () => rows.filter(({ id }) => id < 0).length, isFull: () => !rows.some(({ id }) => id < 0),
    getAddableAmount: ({ id, amount }) => (stacks(id) ? (inventory.contains(id) ? Math.min(amount, MOST - inventory.getAmount(id)) : inventory.getFreeSlots() ? amount : 0) : Math.min(amount, inventory.getFreeSlots())),
    deleteAtSlot(slot, amount) { rows[slot].amount -= amount; if (rows[slot].amount <= 0) rows[slot] = new core.Item(-1, 0); },
    deleteNumber(id, amount) { for (let slot = 0; slot < slots && amount > 0; slot++) if (rows[slot].id === id) { const now = Math.min(amount, rows[slot].amount); inventory.deleteAtSlot(slot, now); amount -= now; } },
    adds(id, amount) {
      const same = stacks(id) && rows.find((item) => item.id === id);
      if (same) same.amount = Math.min(MOST, same.amount + amount);
      else for (let left = stacks(id) ? 1 : amount; left > 0; left--) { const slot = rows.findIndex((item) => item.id < 0); if (slot >= 0) rows[slot] = new core.Item(id, stacks(id) ? amount : 1); }
    },
  };
  const sender = new Proxy({}, { get: () => () => sender });
  const played = [];
  const player = { attributes, said, played, getInventory: () => inventory, getAttribute: (key) => attributes[key], setAttribute: (key, value) => { attributes[key] = value; }, sendMessage: (text) => said.push(text),
    getPacketSender: () => sender, performAnimation: (animation) => { played.push(animation); }, getAnimationGeneration: () => played.length, isRegistered: () => true, setInterfaceId: (id) => { player.window = id; }, getInterfaceId: () => player.window,
    getSkillManager: () => ({ getMaxLevel: () => 99, getCurrentLevel: () => 99 }), setEnteredAmountAction: (action) => { player.entered = action; }, getUpdateFlag: () => ({ flag() {} }) };
  return player;
}
const reload = (player) => JSON.parse(JSON.stringify(player.attributes));

test("an egg and the scrolls in a helm are the same after a restart with other numbers", () => {
  const before = world(40_000), egg = before.number("summoning:raven-egg");
  const Incubator = before.load("Incubator"), Headgear = before.load("Headgear");
  Incubator.start(before.api, () => 99);
  Headgear.start(before.api, () => 99, () => "fighter");
  const helm = Headgear.ROWS[0], scroll = before.number("summoning:howl-scroll");
  const player = playerOf(before, [new before.Item(egg), new before.Item(helm.enchanted), new before.Item(scroll, 5)]);
  Incubator.place(player, egg);
  Headgear.store(player, helm.enchanted, scroll);
  assert.equal(player.attributes["summoning:incubator"].item, "summoning:raven-egg");
  assert.deepEqual(player.attributes["summoning:headgear"], { scroll: "summoning:howl-scroll", amount: 5 });

  const after = world(70_000), saved = reload(player);
  after.number("summoning:pouch");
  saved["summoning:incubator"].ready = 0;
  const Later = after.load("Incubator"), Helms = after.load("Headgear");
  Later.start(after.api, () => 99);
  Helms.start(after.api, () => 99, () => "fighter");
  const again = playerOf(after, [new after.Item(Helms.ROWS[0].charged)], saved);
  assert.notEqual(after.number("summoning:howl-scroll"), scroll);
  Later.take(again);
  assert.equal(again.attributes["summoning:incubator"], null);
  assert.equal(again.getInventory().getFreeSlots(), 26, "a raven came out");
  Helms.uncharge(again, Helms.ROWS[0].charged, false);
  assert.equal(again.getInventory().getAmount(after.number("summoning:howl-scroll")), 5);
});

test("an egg or scroll that nobody knows now stays saved", () => {
  const server = world(40_000, /raven-egg|howl/), attributes = { "summoning:incubator": { item: "summoning:raven-egg", ready: 0 }, "summoning:headgear": { scroll: "summoning:howl-scroll", amount: 3 } };
  const Incubator = server.load("Incubator"), Headgear = server.load("Headgear"), before = structuredClone(attributes);
  Incubator.start(server.api, () => 99);
  Headgear.start(server.api, () => 99, () => "fighter");
  const player = playerOf(server, [], attributes);
  Incubator.take(player);
  Headgear.uncharge(player, Headgear.ROWS[0].charged, false);
  assert.deepEqual(player.attributes, before);
});

test("what a familiar carried comes back by name, and the unknown is kept until its plugin is there again", () => {
  const before = world(40_000), Items = before.load("Items"), pouch = before.number("summoning:pouch");
  const carried = Items.savedAll({ [pouch]: 3, 1511: 2 });
  assert.deepEqual(carried, { "summoning:pouch": 3, 1511: 2 });

  const without = world(50_000, /other-plugin/), player = playerOf(without);
  assert.deepEqual(without.load("Items").restoreAll(player, { ...carried, "other-plugin:gem": 4 }), { [without.number("summoning:pouch")]: 3, 1511: 2 });
  assert.deepEqual(player.attributes["summoning:kept-items"], { "other-plugin:gem": 4 });
  without.load("Items").giveBack(player);
  assert.deepEqual(player.attributes["summoning:kept-items"], { "other-plugin:gem": 4 });

  const again = world(60_000), owner = playerOf(again, [], reload(player), 3);
  again.load("Items").giveBack(owner);
  assert.equal(owner.getInventory().getAmount(again.core.Item.pluginAliases.itemId("other-plugin:gem")), 3);
  assert.deepEqual(owner.attributes["summoning:kept-items"], { "other-plugin:gem": 1 });
});

test("without room for what comes out, nothing goes in and there is no experience", () => {
  const server = world(40_000), Creation = server.load("Creation"), { FAMILIARS } = server.load("Data"), { GROUPS } = server.load("Layout");
  let gained = 0, press = null;
  Creation.start(new Proxy(server.api, { get: (api, name) => (name === "onInterfaceActionButton" ? (_buttons, handler) => { press = handler; } : api[name]) }), (_player, xp) => { gained += xp; });
  const row = FAMILIARS.find(({ name }) => name === "Spirit wolf"), needs = row.needs.map(([item, amount]) => [server.number(item), amount]);
  const stacks = (id) => server.core.ItemDefinition.forId(id).isStackable();
  const { GRID, uid } = server.load("Layout"), button = uid(GROUPS.pouches, GRID.icon + FAMILIARS.indexOf(row));
  const make = (player) => {
    player.window = GROUPS.pouches;
    press({ player, buttonId: button, action: 1 });
    server.tasks.pop().execute();
  };
  // A full pack with enough for two: only the bone that goes makes room, the stacks all stay.
  const pack = needs.flatMap(([id, amount]) => (stacks(id) ? [new server.Item(id, amount * 2)] : Array.from({ length: amount * 2 }, () => new server.Item(id))));
  const pouch = server.number("summoning:pouch"), product = server.number(row.pouch), fits = playerOf(server, pack, {}, pack.length), held = (id) => fits.getInventory().getAmount(id);
  assert.deepEqual([stacks(pouch), stacks(product), needs.filter(([id]) => !stacks(id)).length], [true, false, 1]);
  assert.equal(fits.getInventory().isFull(), true);
  make(fits);
  assert.equal(held(product), 1);
  for (const [id, amount] of needs) assert.equal(held(id), amount);
  assert.equal(fits.getInventory().getItems().filter(({ id }) => id === pouch).length, 1);
  assert.equal(fits.getInventory().isFull(), true);
  assert.equal(gained, row.infuseXp);
  const Items = server.load("Items"), gold = server.number("summoning:gold-charm"), full = playerOf(server, [new server.Item(gold, 2)], {}, 1);
  assert.equal(Items.fits(full, [[gold, 1]], server.number(row.pouch), 1), false);
  assert.equal(Items.fits(full, [[gold, 2]], server.number(row.pouch), 1), true);
  // A stack of scrolls that can't grow.
  const scroll = server.number(row.scroll), many = playerOf(server, [new server.Item(server.number(row.pouch)), new server.Item(scroll, MOST - 5)], {}, 2);
  many.window = GROUPS.scrolls;
  gained = 0;
  press({ player: many, buttonId: uid(GROUPS.scrolls, GRID.icon + FAMILIARS.indexOf(row)), action: 1 });
  server.tasks.pop().execute();
  assert.equal(gained, 0);
  assert.equal(many.getInventory().getAmount(server.number(row.pouch)), 1);
  assert.equal(many.getInventory().getAmount(scroll), MOST - 5);
});

test("shards are only sold when the coins fit", () => {
  const server = world(40_000), shards = server.number("summoning:spirit-shards"), talk = path.join(SRC, "Talk.js");
  require.cache[talk] = { id: talk, filename: talk, loaded: true, exports: { npc: () => null, me: () => null, note: () => null, choose: () => null, run: (step) => step, start: (_api, player, _npc, steps) => { for (const step of steps) step?.(player); } } };
  let click = null;
  server.load("People").start(new Proxy(server.api, { get: (api, name) => (name === "onNpcInteraction" ? (handler) => { click = handler; } : api[name]) }), () => 99);
  const sell = (player, amount) => { click({ player, npcId: server.number("summoning:pet-shop-owner-taverley"), clickType: 4 }); player.entered.execute(amount); };
  const full = playerOf(server, [new server.Item(shards, 10)], {}, 1);
  sell(full, 4);
  assert.deepEqual([full.getInventory().getAmount(shards), full.getInventory().getAmount(COINS)], [10, 0]);
  sell(full, 10);
  assert.deepEqual([full.getInventory().getAmount(shards), full.getInventory().getAmount(COINS)], [0, 250]);
  const rich = playerOf(server, [new server.Item(shards, 10), new server.Item(COINS, MOST - 20)]);
  sell(rich, 1);
  assert.deepEqual([rich.getInventory().getAmount(shards), rich.getInventory().getAmount(COINS)], [10, MOST - 20]);
});

test("only Interact on the owner's current familiar opens details from a distance", () => {
  const server = world(40_000), Familiars = server.load("Familiars");
  let route;
  server.api.onNpcRoute = (handler) => { route = handler; };
  Familiars.start(server.api);
  const player = playerOf(server), npc = {};
  Familiars.restoreForTest(player, server.load("Data").FAMILIARS[0]);
  Familiars.of(player).npc = npc;
  const reach = (overrides = {}) => {
    const event = { player, npc, clickType: 1, definition: { getActions: () => ["Interact"] }, range: 1, ignoreProjectileClip: false, ...overrides };
    route(event);
    return [event.range, event.ignoreProjectileClip];
  };
  assert.deepEqual(reach(), [24, true]);
  for (const other of [{ player: {} }, { npc: {} }, { clickType: 2 }, { itemId: 4151 }, { definition: { getActions: () => ["Talk-to"] } }]) {
    assert.deepEqual(reach(other), [1, false]);
  }
  Familiars.of(player).npc = {};
  assert.deepEqual(reach(), [1, false]);
});

test("a familiar only takes items with nothing of their own on them", () => {
  const server = world(40_000), Familiars = server.load("Familiars"), { FAMILIARS } = server.load("Data"), row = FAMILIARS.find(({ name }) => name === "Spirit terrorbird");
  Familiars.start(server.api);
  const player = playerOf(server, [new server.Item(4151, 1, { charges: 7 }), new server.Item(4151)]);
  Familiars.restoreForTest(player, row);
  Familiars.store(player, 4151);
  assert.deepEqual(Familiars.of(player).items, { 4151: 1 });
  assert.deepEqual(player.getInventory().getItems()[0].getMeta(), { charges: 7 });
  Familiars.store(player, 4151);
  assert.deepEqual(Familiars.of(player).items, { 4151: 1 });
  assert.match(player.said.at(-1), /can't carry something with charges/);
  Familiars.takeItems(player);
  assert.equal(player.getInventory().getAmount(4151), 2);
});

test("Wolf Whistle has its row in the quest list", () => {
  const server = world(40_000), Game = require(path.join(SRC, "Game.js"));
  let quest = null;
  const services = { quests: { registerQuest: (_api, definition) => { quest = definition; return { getStage: () => 0 }; } }, scenes: { holdSceneClicks() {} } };
  const main = Game.main;
  Game.main = () => services;
  try { server.load("Quest").start(server.api, () => {}); } finally { Game.main = main; }
  assert.deepEqual(quest.list, { rowId: Game.id("summoning:wolf-whistle") });
  assert.ok(Number.isInteger(quest.varpId));
  assert.equal(typeof quest.buildJournal, "function");
});

test("Howl moves a monster sharing the wolf's tile and refuses a trapped target", () => {
  const server = world(40_000), specials = server.load("Specials");
  server.load("Familiars").start(server.api);
  specials.start(server.api, () => {});
  server.core.CanAttackResponse = { CAN_ATTACK: 1 };
  server.core.CombatFactory = { canAttackPermission: () => 1 };
  const tile = (x, y) => ({ getZ: () => 0, isWithinDistance: (other, distance) => Math.hypot(x - other.getX(), y - other.getY()) <= distance, getX: () => x, getY: () => y, equals: other => other.getX() === x && other.getY() === y, transform: (dx, dy) => tile(x + dx, y + dy) });
  const moves = [];
  const queue = { getMobility: () => ({ canMove: () => true }), addSteps: to => moves.push([to.getX(), to.getY()]) };
  const npc = { getLocation: () => tile(5, 5) };
  const target = { ...npc, getId: () => 3258, getCurrentDefinition: () => ({ isAttackable: () => true }), getOwner: () => null, isRegistered: () => true, isUntargetable: () => false, getHitpoints: () => 5, isNpc: () => true, getSize: () => 1, getPrivateArea: () => null, getMovementQueue: () => queue, getCombat: () => ({ reset() {} }) };
  let opponent = target;
  const player = { getPrivateArea: () => null, getLocation: () => tile(5, 6), sendMessage() {}, getCombat: () => ({ getTarget: () => opponent, reset: () => { opponent = null; } }) };
  const familiar = { npc, setOn: target };
  server.core.Projectile = { createProjectile: () => ({ sendProjectile() {} }) };
  server.core.RegionManager = { canProjectileAttackTarget: () => true, canMovestart: () => true };
  const cast = () => specials.KINDS.howl(player, familiar, { projectile: "summoning:graphics/g1333" }, target);
  for (const changes of [{ getLocation: () => tile(100, 100) }, { getPrivateArea: () => ({}) }, { getCurrentDefinition: () => ({ isAttackable: () => false }) }]) {
    assert.equal(specials.KINDS.howl(player, familiar, {}, { ...target, ...changes }), false);
  }
  assert.equal(opponent, target);
  assert.equal(cast(), true);
  assert.deepEqual(moves, [[5, 2]]);
  assert.equal(opponent, null);
  assert.equal(familiar.setOn, null);
  assert.equal(familiar.settles, 3);
  server.core.RegionManager.canMovestart = () => false;
  assert.equal(cast(), false);
  assert.equal(moves.length, 1);
});

test("a familiar and a standard server pet share one follower place", () => {
  const server = world(40_000), Pets = server.load("Pets"), Familiars = server.load("Familiars");
  const player = playerOf(server), pet = { getOwner: () => player, getIndex: () => 5, isRegistered: () => registered };
  let registered = true, canDrop;
  const queue = [];
  server.core.World = { getNpcs: () => ({ get: index => index === 5 ? pet : null }), getAddNPCQueue: () => queue };
  server.api.onCustomEvent = (name, handler) => { if (name === "pets:can-drop") canDrop = handler; };
  server.api.emitCustomEvent = (name, request) => { if (name === "pets:current" && registered) request.pet = pet; };
  Pets.start(server.api, () => 99);
  const drop = { player, itemId: 20851 }; // Olmlet
  canDrop(drop);
  assert.equal(drop.message, undefined);
  Familiars.restoreForTest(player, server.load("Data").FAMILIARS[0]);
  canDrop(drop);
  assert.equal(drop.message, "You already have a follower.");
  assert.equal(Pets.hasFollower(player), true);
  registered = false;
  player.setAttribute("pets:current", pet);
  queue.push(pet);
  assert.equal(Pets.hasFollower(player), true);
  queue.pop();
  assert.equal(Pets.hasFollower(player), false);
});

test("a paid summon requires an NPC slot and an owned follower waits without losing time", () => {
  const server = world(40_000), Familiars = server.load("Familiars"), player = playerOf(server);
  const row = { ...server.load("Data").FAMILIARS[0], combat: null, spawn: null };
  const queue = [], npc = { isRegistered: () => false, getHitpoints: () => 7 };
  player.getLocation = () => ({ clone: () => ({}) });
  player.getArea = () => null;
  server.core.NPC = { create: () => new Proxy(npc, { get: (obj, key) => obj[key] ?? any }) };
  server.core.World = { getNpcs: () => ({ add: () => false }), getAddNPCQueue: () => queue };
  server.core.Sound = class {};
  server.core.Sounds = any;
  let tick;
  server.api.onPlayerProcess = handler => { tick = handler; };
  Familiars.start(server.api);
  Familiars.summon(player, row, undefined, () => assert.fail("payment before admission"));
  assert.ok(!Familiars.of(player));
  assert.equal(queue.length, 0);
  Familiars.summon(player, row, { ticks: 90, points: 8, items: { 1511: 2 } });
  const owned = Familiars.of(player);
  assert.equal(queue.length, 1);
  assert.ok(queue.pop() === owned.npc);
  tick({ player });
  assert.equal(owned.ticks, 90);
  assert.equal(owned.points, 8);
  assert.equal(owned.items[1511], 2);

  // An add callback can change the candidate's owner or leave another NPC in its slot.
  const owner = Object.assign(playerOf(server), { getLocation: player.getLocation, getArea: player.getArea });
  for (const replacement of [null, { getIndex: () => 1 }]) {
    let occupant;
    const list = {
      add(candidate) { candidate.setOwner(player); occupant = replacement ?? candidate; return true; },
      get: index => index === 1 ? occupant : null,
      remove() { occupant = null; },
    };
    server.core.World.getNpcs = () => list;
    Object.assign(npc, { isRegistered: () => true, getIndex: () => 1, setOwner(value) { this.owner = value; }, getOwner() { return this.owner; } });
    Familiars.summon(owner, row, undefined, () => assert.fail("unexpected payment"));
    assert.ok(occupant === replacement);
    assert.ok(!Familiars.of(owner));
  }
});

test("the infusing animation stops with the pouch, and not what the player does since", () => {
  const server = world(40_000), Creation = server.load("Creation"), { FAMILIARS } = server.load("Data"), { GROUPS, GRID, uid } = server.load("Layout");
  const reset = server.core.Animation.DEFAULT_RESET_ANIMATION, [row] = FAMILIARS, clicks = new Map();
  server.api.onInterfaceActionButton = (buttons, handler) => buttons.forEach((button) => clicks.set(button, handler));
  Creation.start(server.api, () => {});
  const infuse = (during = () => {}) => {
    const player = playerOf(server, row.needs.map(([item, amount]) => new server.Item(server.number(item), amount)));
    Creation.open(player, "pouches");
    const buttonId = uid(GROUPS.pouches, GRID.icon);
    clicks.get(buttonId)({ player, buttonId, action: 1 });
    assert.equal(player.played.length, 1);
    during(player);
    server.tasks.pop().execute();
    return player;
  };
  const made = infuse();
  assert.equal(made.getInventory().getAmount(server.number(row.pouch)), 1);
  assert.equal(made.played.at(-1), reset);
  const dropped = infuse((player) => player.getInventory().deleteNumber(server.number(row.needs[0][0]), 1));
  assert.equal(dropped.getInventory().getAmount(server.number(row.pouch)), 0);
  assert.equal(dropped.played.at(-1), reset, "also when nothing was made");
  const other = new server.core.Animation();
  assert.equal(infuse((player) => player.performAnimation(other)).played.at(-1), other);
});
