const assert = require("node:assert/strict");
const test = require("node:test");
const timers = require("../server/plugins/interface/Timers.entry");

function login(world) {
  const packets = [], hooks = [];
  const sender = { sendVarbit: (...args) => packets.push(args), sendConfig: (...args) => packets.push(args) };
  timers.register({
    core: { WorldDefinition: { readWorldConfig: () => world }, TimerKey: { FREEZE: 1 } },
    onPlayerLogin: fn => hooks.push(fn), onPlayerLogout() {}, onPlayerProcess() {}, onCombatHitResolved() {},
  });
  const player = {
    getPacketSender: () => sender, getTimers: () => ({ getTicks: () => 4 }),
    getPoisonDamage: () => 2, hasVengeanceReturn: () => true,
  };
  for (const fn of hooks) fn({ player });
  return packets;
}

test("all feeds share one install and individual opt-outs still work", () => {
  assert.deepEqual(login({}), [[7998, 3], [7999, 0], [7996, 36], [7997, 1], [2451, 0], [2450, 1]]);
  assert.deepEqual(login({ plugins: { FreezeTimer: false, "Poison Timer": false } }), [[2451, 0], [2450, 1]]);
  assert.deepEqual(login({ disabledPlugins: ["VengeanceTimer", "freeze timer"] }), [[7996, 36], [7997, 1]]);
});
