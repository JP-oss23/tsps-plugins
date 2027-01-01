const assert = require("node:assert/strict");
const test = require("node:test");
const plugin = require("../server/plugins/interface/WorldMapPlayers.entry");

test("only an admin viewing the map receives bounded snapshots, including the empty map", () => {
  let tick, admin = false, open = true;
  const sent = [];
  const player = {
    getPacketSender: () => ({ isWorldMapOpen: () => open }),
    getSession: () => ({ sendClientPacket: packet => sent.push(packet) }),
  };
  const players = Array.from({ length: 401 }, (_, index) => ({
    getLocation: () => ({ getX: () => 16000 + index, getY: () => 16000, getZ: () => 2 }),
    isPlayerBot: () => index === 400,
  }));
  plugin.register({
    onPlayerProcess: handler => { tick = () => handler({ player }); },
    core: {
      PlayerRights: { hasAdminRights: () => admin },
      World: { getPlayers: () => players },
      encodePluginMessage(channel, data) {
        assert.equal(channel, "world-map-players");
        assert.ok(Buffer.byteLength(JSON.stringify({ channel, data })) <= 16384);
        return data;
      },
    },
  });
  tick();
  admin = true;
  open = false;
  tick();
  assert.equal(sent.length, 0);
  open = true;
  tick();
  assert.deepEqual(sent.map(page => page.offset), [0, 400]);
  assert.deepEqual(sent[0].rows[0], [16000, 16000, 2, 0]);
  assert.deepEqual(sent[1].rows, [[16400, 16000, 2, 1]]);
  players.length = 0;
  tick(); tick(); tick();
  assert.equal(sent.length, 2);
  tick();
  assert.deepEqual(sent[2], { offset: 0, rows: [] });
  admin = false;
  for (let i = 0; i < 5; i++) tick();
  assert.equal(sent.length, 3);
});
