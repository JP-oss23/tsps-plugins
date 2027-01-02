import { strict as assert } from "node:assert";
import { packTemplateChunk } from "../common/instance/InstanceTypes";
import { InstanceTileIndex, toLocalInstance } from "../game/plugins/shortestpath/InstanceWorldPoint";
import { routingInputs } from "../game/plugins/shortestpath/RoutingInputs";
import type { RoutingSettings } from "../game/plugins/shortestpath/requirement/Requirements";

const index = new InstanceTileIndex();
const point = { x: 3201, y: 3206, plane: 2 };
const scene = { baseX: 6400, baseY: 6400, templates: [0, 1, 2, 3].map(r => [[packTemplateChunk(2, 400, 400, r)]]) };
assert.deepEqual(index.resolve(scene, point), toLocalInstance(scene, point));
assert.deepEqual(index.resolve({ ...scene, templates: [[[-1]]] }, point), []);
assert.deepEqual(index.resolve({ ...scene, templates: null }, point), [point]);

const player = {
    carried: new Map([[42, 2]]), bank: new Map<number, number>(), levels: [5], currentTimeMinutes: 1,
    questState: () => "NOT_STARTED" as const, varbit: () => 0, varp: () => 0,
};
const settings: RoutingSettings = {
    enabled: () => true, cost: () => 5, teleportationItem: "ALL",
    currencyThreshold: 0, respawnPoint: "Lumbridge", declaredUnlocks: new Set(),
};
const cache = routingInputs(player, settings);
cache.player.questState(2);
cache.player.varbit(4);
cache.player.varp(9);
cache.settings.enabled("stairs");
cache.settings.cost("stairs");
assert(cache.matches({ ...player, varp: id => id === 8 ? 1 : 0 }, settings));
for (const change of [{ levels: [6] }, { currentTimeMinutes: 2 }, { bank: null }, { varp: () => 1 },
    { varbit: () => 1 }, { questState: () => "FINISHED" as const }]) {
    assert(!cache.matches({ ...player, ...change }, settings));
}
assert(!cache.matches(player, { ...settings, enabled: () => false }));
assert(!cache.matches(player, { ...settings, cost: () => 1 }));
player.carried.set(42, 1);
assert(!cache.matches(player, settings));
player.carried.set(42, 2);
player.bank.set(9, 1);
assert(!cache.matches(player, settings));
