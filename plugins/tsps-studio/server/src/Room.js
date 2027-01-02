"use strict";
// Written by TSPS Studio (npm run world -- loader), from engine/arena-plugin.ts. Change it there.
function roomOf(ROOM) {
  const module = { exports: {} };
  const { inflateSync } = require("zlib");
  const OUTSIDE = "studio-room:" + ROOM.id;
  const rooms = new Map();

  module.exports = {
    name: "Studio: " + ROOM.name,
    description: "Private copies of " + ROOM.name,
    register(api) {
      const { core } = api, bytes = (text) => new Uint8Array(inflateSync(Buffer.from(text, "base64")));
      const at = ([x, y, z]) => new core.Location(x, y, z || 0);
      let ready = false;

      class Room extends core.TemplatedInstanceArea {
        constructor() {
          super(8, 8);
          this.outside = new Map();
          for (let z = 0; z < 4; z++) this.copySquare(8, (ROOM.square >> 8) * 8, (ROOM.square & 255) * 8, z, 0, 0, z, 0);
        }
        getName() { return ROOM.name; }
        isMulti() { return true; }
        /** Every way out comes by here: a teleport, a death, the command, logging out. The last to leave closes it. */
        postLeave(mobile, logout) {
          const player = mobile.isPlayer && mobile.isPlayer() ? mobile.getAsPlayer() : null, outside = player && this.outside.get(player);
          if (player) {
            this.outside.delete(player); rooms.delete(player);
            // Nobody is saved in a room that will be gone.
            if (logout && outside) player.setLocation(at(outside));
            player.setAttribute(OUTSIDE, null);
          }
          super.postLeave(mobile, logout);
        }
      }

      function enter(player, room) {
        if (!ready || rooms.has(player) || player.getHitpoints() <= 0) return null;
        const from = player.getLocation(), home = core.GameConstants.DEFAULT_LOCATION;
        // Somebody who comes from another private place cannot go back there.
        const spot = player.getPrivateArea() ? home : from, outside = [spot.getX(), spot.getY(), spot.getZ()];
        const area = room && !room.isDestroyed() ? room : new Room();
        player.getMovementQueue().reset();
        area.enter(player);
        area.outside.set(player, outside); rooms.set(player, area);
        player.setAttribute(OUTSIDE, outside);
        // The player's own client draws the copy, from a square that is nowhere near.
        edits.sendReplacementToPlayer(player, ROOM.square);
        player.moveTo(area.tile(ROOM.player[0], ROOM.player[1], 0));
        return area;
      }
      function leave(player) {
        const area = rooms.get(player); if (!area) return false;
        player.getMovementQueue().reset();
        player.moveTo(at(area.outside.get(player)));
        if (rooms.has(player)) area.leave(player, false);
        return true;
      }

      api.persistAttribute(OUTSIDE, undefined, { boundToPlace: true });
      const edits = core.MapRegionReplacementManager;
      api.onServerStartup(() => {
        // What was saved of it in the map editor goes before what the Studio made.
        if (!edits.getReplacementMapData(ROOM.square)) api.replaceMapRegionData(ROOM.square, bytes(ROOM.terrain), bytes(ROOM.objects));
        // A private copy is made of what TSPS read of the square, once, and it only looks in the game's cache. So that one time it is handed ours.
        const maps = core.CacheMaps, own = maps.getRegion;
        maps.getRegion = function (region) { return region === ROOM.square ? edits.getReplacementMapData(region) || own.call(maps, region) : own.call(maps, region); };
        try { ready = !!core.getTemplateRegion(ROOM.square); } finally { maps.getRegion = own; }
        if (!ready) api.log(ROOM.name + " is closed: its map square could not be read.");
      });
      // The server stopped while they were in.
      api.onPlayerLogin(({ player }) => {
        const outside = player.getAttribute(OUTSIDE); if (!Array.isArray(outside) || rooms.has(player)) return;
        player.setAttribute(OUTSIDE, null); player.moveTo(at(outside));
      });
      api.onPlayerLogout(({ player }) => { const area = rooms.get(player); if (area) area.leave(player, true); });
      api.onServerShutdown(() => { for (const [player, area] of [...rooms]) area.leave(player, true); });
      api.onCustomEvent("gravestones:grave-location", (request) => {
        const area = rooms.get(request.player), outside = area && area.outside.get(request.player);
        if (outside) request.tile = { x: outside[0], y: outside[1], z: outside[2] };
      });
      // Other plugins send players in: { player, room: "the arena's id", with: a player already inside }. It answers with the area and where things go.
      api.onCustomEvent("studio-room:enter", (request) => {
        if (!request || request.room !== ROOM.id || request.area) return;
        request.area = enter(request.player, request.with && rooms.get(request.with));
        if (request.area) request.spots = { player: request.area.tile(ROOM.player[0], ROOM.player[1], 0), boss: request.area.tile(ROOM.boss[0], ROOM.boss[1], 0) };
      });
      api.onCustomEvent("studio-room:leave", (request) => { if (request && request.room === ROOM.id) request.left = leave(request.player); });
      api.registerCommand(ROOM.word, ({ player }) => {
        if (leave(player)) return;
        if (!enter(player)) player.sendMessage(ready ? "You cannot go in now." : ROOM.name + " is closed. The server's log says why.");
      }, core.PlayerRights.ADMINISTRATOR, "Go in or out of a private copy of " + ROOM.name);
    },
  };

  return module.exports;
}

module.exports = { roomOf };
