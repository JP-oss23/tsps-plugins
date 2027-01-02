import { strict as assert } from "node:assert";
import { test } from "node:test";
import { QuestHelperSceneCache } from "../game/plugins/questhelper/QuestHelperSceneCache";

test("the scene cache follows streamed squares, in-place refreshes, the scene base and world views", () => {
    let reads = 0, view = -1, loaded = false, id = 100;
    const square = (base: number) => ({
        sceneDataVersion: Symbol(), getRenderBaseTileX: () => base, getRenderBaseTileY: () => 3200,
        getLocalTileSpan: () => 64, borderSize: 1, heightMapSize: 66,
        heightMapData: new Int16Array(4 * 66 * 66),
        tileRenderFlags: Array.from({ length: 4 }, () => Array.from({ length: 66 }, () => new Uint8Array(66))),
        getLocIdsAtLocal: (p: number, x: number, y: number) => {
            reads++;
            return p || x || y ? [] : [id];
        },
        getLocTypeRotsAtLocal: () => [10],
    });
    const first = square(3200), second = square(3264);
    const client: any = {
        playerEcs: { getIndexForServerId: () => 0, getWorldViewId: () => view },
        worldViewManager: { getWorldView: () => undefined },
        renderer: { mapManager: { getMapForWorldTile: (x: number, y: number) =>
            y >= 3264 ? undefined : x < 3264 ? first : loaded ? second : undefined } },
    };
    const scene = { baseX: 3200, baseY: 3200 };
    const cache = new QuestHelperSceneCache();
    const read = () => cache.read(client, scene, true);
    const objects = cache.read(client, scene, false).objects;
    const initial = read();
    assert.equal(initial.objects, objects);
    reads = 0;
    assert.equal(read().terrain, initial.terrain);
    assert.equal(read().objects, objects);
    assert.equal(reads, 0);
    id = 101;
    first.heightMapData[67] = 4;
    first.sceneDataVersion = Symbol();
    const changed = read();
    assert.equal(changed.objects[0].id, 101);
    assert.equal(initial.objects[0].id, 100);
    assert.notEqual(changed.terrain!.digest, initial.terrain!.digest);
    loaded = true;
    assert.equal(read().objects.length, 2);
    loaded = false;
    assert.equal(read().objects.length, 1);
    scene.baseX++;
    assert.equal(read().objects.length, 0);
    view = 1;
    assert.notEqual(read().objects, read().objects);
    view = -1;
    const before = read();
    cache.clear();
    assert.notEqual(read().objects, before.objects);
});
