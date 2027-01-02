"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("airborne weapons and spells cannot hit players, including other riders", t => {
  const rider = { isPlayer: () => true }, ground = { isPlayer: () => true };
  const otherRider = { isPlayer: () => true };
  const api = {
    core: { CombatType: { MELEE: "melee" } },
    emitCustomEvent(name, event) {
      if (name === "summoning:services") event.services = { Data: {}, Familiars: {}, Companion: {} };
      if (name === "wilderness:rules") event.rules = { canAttack: () => true };
    },
    onCustomEvent() {}, onNpcAttackOption() {},
    onCanAttack(handler) { this.check = handler; },
  };
  require("../src/Game").start(api, {});
  const flight = require("../src/mounts/Flight.Mounts");
  t.mock.method(flight, "of", player => player === ground ? null : {});
  require("../src/mounts/Fight.Mounts").start(api);
  function allowed(attacker, target, type) {
    const event = { attacker, target, method: type && { type: () => type } };
    api.check(event);
    return event.allow;
  }
  for (const type of ["ranged", "magic", "melee"]) {
    assert.equal(allowed(rider, ground, type), false);
    assert.equal(allowed(rider, otherRider, type), false);
  }
  assert.equal(allowed(ground, rider, "ranged"), true);
  assert.equal(allowed(ground, rider, "melee"), false);
  assert.equal(allowed(rider, ground), true);
  assert.equal(allowed(ground, ground, "ranged"), undefined);
});
