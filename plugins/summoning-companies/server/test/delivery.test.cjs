"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const TORSO = 10551, LOGS = 1511;
const api = {
  core: {
    RemoteView: {},
    Item: class {
      constructor(id) { this.id = id; }
      isPlayerTradeable() { return this.id !== TORSO; }
    },
    ItemDefinition: { forId: () => ({ isStackable: () => false }) },
    ItemOnGroundManager: { inventoryCapacity: receiver => receiver.capacity },
    PluginManager: {
      emitCanTrade: (owner, receiver) => receiver.trade,
      callArea: (area, method, owner, receiver) => area[method](owner, receiver),
    },
  },
  emitCustomEvent(name, request) {
    if (name === "content:services") request.services = { pickables: () => [] };
    if (name === "summoning:services") request.services = { Familiars: {}, Data: { FAMILIARS: [] } };
  },
};
require("../src/Game.js").start(api, {});
const Companies = require("../src/companies/Companies.Companies.js");
const Work = require("../src/companies/Work.Companies.js");
Companies.useCoreForTest(api.core);
Work.start(api);

const getLocation = () => ({ getX: () => 3200, getY: () => 3200, getZ: () => 0 });
function player(name) {
  return {
    aid: true, trade: true, capacity: 28, bag: {}, messages: [], getLocation,
    isRegistered: () => true, getUsername: () => name, getArea() { return this.area; },
    getAttribute(key) { assert.equal(key, "accept-aid"); return this.aid; },
    setAttribute() {}, sendMessage(text) { this.messages.push(text); },
    getInventory() { return { adds: (id, count) => { this.bag[id] = (this.bag[id] ?? 0) + count; } }; },
  };
}

function order(items) {
  const owner = player("Owner"), receiver = player("Receiver");
  const npc = { getLocation, setMobileInteraction() {}, forceChat() {} };
  const company = { row: { name: "Goblins", company: {} }, members: [{ npc }], order: { kind: "follow" }, items };
  assert.equal(Work.takesFrom(receiver, owner), true);
  Work.bring(owner, company, { player: receiver });
  return { owner, receiver, company, step: () => Companies.JOBS.bring(owner, company) };
}

test("only tradeable cargo goes to another player, the owner gets the rest", () => {
  const { owner, receiver, company, step } = order({ [TORSO]: 1, [LOGS]: 2 });
  step();
  assert.deepEqual(receiver.bag, { [LOGS]: 2 });
  assert.deepEqual(company.items, { [TORSO]: 1 });
  assert.doesNotMatch(owner.messages.join(" "), /no room/);
  assert.match(owner.messages.join(" "), /trad/i);
  step();
  assert.deepEqual(owner.bag, { [TORSO]: 1 });
  assert.deepEqual(company.items, {});
});

for (const rule of ["Accept Aid", "trade hook", "area"]) {
  test(`Bring rechecks ${rule} at handover and keeps the cargo`, () => {
    const { owner, receiver, company, step } = order({ [LOGS]: 1 });
    if (rule === "Accept Aid") receiver.aid = false;
    if (rule === "trade hook") receiver.trade = false;
    if (rule === "area") owner.area = { canTrade: () => false };
    step();
    assert.deepEqual(receiver.bag, {});
    assert.deepEqual(company.items, { [LOGS]: 1 });
    assert.equal(company.to, null);
    step();
    assert.deepEqual(owner.bag, { [LOGS]: 1 });
  });
}

test("a full bag still waits for space with eligible cargo", () => {
  const { owner, receiver, company, step } = order({ [LOGS]: 2 });
  receiver.capacity = 1;
  step();
  assert.deepEqual(receiver.bag, { [LOGS]: 1 });
  assert.deepEqual(company.items, { [LOGS]: 1 });
  assert.equal(company.to.player, receiver);
  assert.match(owner.messages.join(" "), /no room/);
});
