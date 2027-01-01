import { rotateChunkX, rotateChunkY, unpackTemplateChunk } from "../../../common/instance/InstanceTypes";
import type { WorldMapOverlayContext } from "../ClientPluginManager";
import type { HelperStep, ReadonlyClientSnapshot, WorldTile } from "./QuestHelperProtocol";

export type Segment = { x1:number; y1:number; x2:number; y2:number };
type Project = (tile:WorldTile) => readonly [number,number] | undefined;
type Bounds = {x:number;y:number;w:number;h:number};

/** Clip at the viewport edge even when both endpoints are outside. */
function clip(a:readonly number[], b:readonly number[], bounds?:Bounds): Segment | undefined {
    const dx = b[0]-a[0], dy = b[1]-a[1];
    let lo = 0, hi = 1;
    if (bounds) {
        for (const [change, room] of [[-dx,a[0]-bounds.x],[dx,bounds.x+bounds.w-a[0]],
            [-dy,a[1]-bounds.y],[dy,bounds.y+bounds.h-a[1]]]) {
            if (change === 0 && room < 0) return;
            if (change < 0) lo = Math.max(lo,room/change);
            if (change > 0) hi = Math.min(hi,room/change);
            if (lo >= hi) return;
        }
    }
    return {x1:a[0]+lo*dx,y1:a[1]+lo*dy,x2:a[0]+hi*dx,y2:a[1]+hi*dy};
}

export function projectRoute(points:WorldTile[],project:Project,bounds?:Bounds):Segment[] {
    const lines: Segment[] = [];
    let previous: ReturnType<Project>;
    for (let i=0;i<points.length;i++) {
        const tile = points[i];
        const current = tile.x || tile.y || tile.plane ? project(tile) : undefined;
        if (current && previous && points[i-1].plane === tile.plane) {
            const line = clip(previous,current,bounds);
            if (line) lines.push(line);
        }
        previous = current;
    }
    return lines;
}

const cache = new WeakMap<ReadonlyClientSnapshot,{step:HelperStep;points:WorldTile[]}>();
export function sceneRoute(step:HelperStep,snapshot:ReadonlyClientSnapshot):WorldTile[] {
    const path = step.linePoints;
    if (!path || path.length < 2) return [];
    const plane = snapshot.plane;
    const instance = snapshot.instanceTemplateChunks?.[plane];
    if (!instance) return path;
    const hit = cache.get(snapshot);
    if (hit?.step === step) return hit.points;
    const chunks = new Map<number,{x:number;y:number;rotation:number}>();
    instance.forEach((column,x)=>column.forEach((packed,y)=>{
        if (packed < 0) return;
        const key = packed >>> 3;
        if (!chunks.has(key)) chunks.set(key,{x,y,rotation:unpackTemplateChunk(packed).rotation});
    }));
    const points = path.map(({x,y,plane:sourcePlane})=>{
        const chunk = chunks.get((sourcePlane<<21)|((x>>3)<<11)|(y>>3));
        if (!chunk || (!x && !y)) return {x:0,y:0,plane:0};
        return {x:snapshot.baseX+8*chunk.x+rotateChunkX(x&7,y&7,chunk.rotation),
            y:snapshot.baseY+8*chunk.y+rotateChunkY(x&7,y&7,chunk.rotation),plane};
    });
    cache.set(snapshot,{step,points});
    return points;
}

export function mapRoute(context: WorldMapOverlayContext, step: HelperStep): Segment[] {
    const points = step.worldLinePoints ?? step.linePoints;
    if (!points?.length) return [];
    return projectRoute(points,tile=>{
        const p = context.worldToScreen(tile.x,tile.y,tile.plane);
        return p && [p.x+context.pixelsPerTileX/2,p.y-context.pixelsPerTileY/2];
    },context.bounds);
}
