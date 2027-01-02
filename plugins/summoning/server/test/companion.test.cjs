"use strict";

// The client plugin comes when it comes: the server only counts on it between its "ready" and its "gone".

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");

function start() {
  const file = path.join(__dirname, "..", "src", "summoning", "Companion.Summoning.js");
  delete require.cache[file];
  const Companion = require(file), heard = [], sent = [], on = {};
  Companion.start({
    core: { encodePluginMessage: (channel, data) => [channel, data] },
    onCustomEvent: (name, handler) => { on[name] = handler; }, onPlayerLogout: (handler) => { on.logout = handler; },
    emitCustomEvent: (name, { parts }) => heard.push([name.replace("summoning:companion-", ""), ...parts ? [parts] : []]),
  });
  const player = { getSession: () => ({ sendClientPacket: (packet) => sent.push(packet) }) };
  const say = (data, channel = "summoning") => { const event = { player, channel, data, handled: false }; on["network:plugin-message"](event); return event.handled; };
  return { Companion, player, say, heard, sent, logout: () => on.logout({ player }) };
}

test("nothing is sent or done before it is ready, and nothing after it stopped", () => {
  const { Companion, player, say, heard, sent } = start();
  assert.match(Companion.refusal(player), /client plugin/);
  Companion.send(player, { type: "mounts" });
  say({ type: "order", parts: ["follow"] });
  assert.deepEqual([heard, sent], [[], []]);
  assert.equal(say({ type: "ready", version: Companion.VERSION }), true);
  assert.equal(Companion.refusal(player), null);
  Companion.send(player, { type: "mounts" });
  say({ type: "order", parts: ["move", 3200, 3201] });
  say({ type: "gone" });
  say({ type: "gone" });
  say({ type: "order", parts: ["follow"] });
  assert.deepEqual(sent, [["summoning", { type: "mounts" }]]);
  assert.deepEqual(heard, [["ready"], ["order", ["move", "3200", "3201"]], ["gone"]]);
  assert.match(Companion.refusal(player), /client plugin/);
});

test("it starts again after a login, and one of another version doesn't count", () => {
  const { Companion, player, say, heard, logout } = start();
  say({ type: "ready", version: Companion.VERSION });
  logout();
  assert.equal(Companion.isReady(player), false);
  say({ type: "ready", version: Companion.VERSION + 1 });
  assert.equal(Companion.isReady(player), false);
  assert.match(Companion.refusal(player), /version/);
  assert.deepEqual(heard, [["ready"]]);
});

test("what isn't an order is dropped, and other channels are left alone", () => {
  const { Companion, say, heard } = start();
  say({ type: "ready", version: Companion.VERSION });
  for (const parts of [undefined, [], "move", [{}], [null], [1.5], ["x".repeat(33)], Array(7).fill("a")]) say({ type: "order", parts });
  for (const data of [null, undefined, {}, { type: 3 }]) say(data);
  assert.deepEqual(heard, [["ready"]]);
  assert.equal(say({ type: "ready", version: 1 }, "real-weather"), false);
});
