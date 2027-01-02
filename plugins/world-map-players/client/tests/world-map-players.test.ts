import assert from "node:assert/strict";
import { PluginMessage } from "../runelite/api/events";
import { WorldMapPlayersPlugin } from "../game/plugins/worldmapplayers/WorldMapPlayersPlugin";

const plugin = new WorldMapPlayersPlugin();
const send = (offset: number, rows: unknown[]) => plugin.onPluginMessage(new PluginMessage("world-map-players", { offset, rows }));
function draw() {
    const calls: unknown[][] = [];
    plugin.drawWorldMap({
        renderer: { drawRect: (...args: unknown[]) => calls.push(args) } as any,
        bounds: { x: 0, y: 0, w: 100, h: 100 }, pixelsPerTileX: 1, pixelsPerTileY: 1,
        worldToScreen: (x, y, plane) => plane === 0 ? { x, y } : undefined,
    });
    return calls;
}
send(0, [[5, 10, 0, 0], [110, 120, 0, 1], [15, 10, 1, 0]]);
send(3, [[15, 20, 0, 1]]);
send(3, [[11, 11, 0, 1]]);
send(0, [null]);
assert.deepEqual(draw(), [[4, 9, 3, 3, [1, 1, 0, 1]], [14, 19, 3, 3, [1, 1, 1, 1]]]);
send(0, []);
assert.deepEqual(draw(), []);
send(0, [[5, 10, 0, 0]]);
plugin.onGameStateChanged();
assert.deepEqual(draw(), []);
