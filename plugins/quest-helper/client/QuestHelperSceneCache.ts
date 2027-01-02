import type { OsrsClient } from "../../OsrsClient";
import { collectQuestHelperTerrain, type HelperTerrain } from "./QuestHelperGeometry";
import { collectHelperSceneObjects, type HelperSceneMap, type HelperSceneObject } from "./QuestHelperScene";

type Scene = { baseX: number; baseY: number };
type SceneKey = (number | symbol | undefined)[];
type SceneData = { objects: HelperSceneObject[]; terrain?: HelperTerrain };

// The same plain square must cover its entire intersection with the scene. A moving
// overlay or a partial instance can resolve different maps within a single square.
function sceneKey(client: OsrsClient, { baseX, baseY }: Scene): SceneKey | undefined {
    const manager = client.renderer.mapManager;
    if (!manager?.getMapForWorldTile) return;
    const player = client.playerEcs.getIndexForServerId(client.controlledPlayerServerId);
    if (player === undefined || (client.playerEcs.getWorldViewId?.(player) ?? -1) >= 0) return;
    const key: SceneKey = [baseX, baseY];
    for (let x = baseX; x < baseX + 104; x = (x | 63) + 1) {
        for (let y = baseY; y < baseY + 104; y = (y | 63) + 1) {
            const map = manager.getMapForWorldTile(x, y) as unknown as HelperSceneMap | undefined;
            if (!map) {
                key.push(undefined);
                continue;
            }
            const left = map.getRenderBaseTileX(), bottom = map.getRenderBaseTileY(), span = map.getLocalTileSpan();
            if (!map.sceneDataVersion || left > x || bottom > y ||
                left + span <= Math.min(x | 63, baseX + 103) || bottom + span <= Math.min(y | 63, baseY + 103)) return;
            key.push(map.sceneDataVersion, left, bottom, span);
        }
    }
    return key;
}

/** One scene per helper. Only copy version tokens so unloaded GPU maps can be released. */
export class QuestHelperSceneCache {
    private last?: { key: SceneKey; data: SceneData };

    clear(): void { this.last = undefined; }

    read(client: OsrsClient, scene: Scene, geometry: boolean): SceneData {
        const key = sceneKey(client, scene);
        const previous = this.last;
        if (key && previous && key.length === previous.key.length && key.every((v, i) => v === previous.key[i])) {
            if (geometry && !previous.data.terrain) previous.data.terrain = collectQuestHelperTerrain(client, scene);
            return previous.data;
        }
        const data = {
            objects: collectHelperSceneObjects(client, scene),
            terrain: geometry ? collectQuestHelperTerrain(client, scene) : undefined,
        };
        this.last = key ? { key, data } : undefined;
        return data;
    }
}
