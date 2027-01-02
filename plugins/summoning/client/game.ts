// What this plugin uses of the client, in one place.

import { sampleActorHeightForWorldTile, sampleActorStandingHeightForWorldTile } from "../../scene/BridgeHeightSampler";
import { getTileRenderFlagAt } from "../../scene/TileRenderFlags";
import { send } from "../../../network/serverConnection/connection/send";
import { projectDeckToWorld } from "../../../render/render/worldEntityMotion";
import { CHANNEL, type ToWorld } from "./messages";

export type { CameraInputContext, ClientPlugin, WidgetOverlay, WidgetOverlayDrawContext } from "../ClientPluginManager";
export type { WidgetActionEvent } from "../../widgets/widgetActionPayload";
export type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
export type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
export { MenuTargetType } from "../../../rs/MenuEntry";
export { ClientState } from "../../ClientState";

let running: any;
/** The client, from when the plugin starts until it stops. */
export const client = (): any => running;
export const setClient = (game: unknown): void => { running = game; };

/** Something for the world's Summoning plugins (messages.ts). */
export const tell = (data: ToWorld): void => send({ type: "plugin_message", payload: { channel: CHANNEL, data: data as any } });
export const order = (...parts: (string | number)[]): void => tell({ type: "order", parts });

/** The cross of a click, where the mouse is: yellow for a walk, red for something that is done to somebody or something. */
export const showCross = (colour: "red" | "yellow"): void => {
    const view = client()?.renderer;
    view?.spawnClickCross?.(undefined, view.toGLClickXY(), colour);
};

// ---- The land. Heights are in tiles, up from the sea; `host` is the renderer ----

const UNDER_ROOF = 4;
/** A roof is about this much higher than the floor it stands on. */
const ROOF = 2;

export const groundAt = (host: any, x: number, z: number): number => -sampleActorHeightForWorldTile(host.mapManager, x, z, 0).height;
/** The same where somebody stands on it: a bridge counts. */
export const standingAt = (host: any, x: number, z: number, level = 0): number => -sampleActorStandingHeightForWorldTile(host.mapManager, x, z, level, 0).height;

/** The top of what is on a tile: the ground, or the roof of the house. */
export function roofAt(host: any, x: number, z: number): number {
    let top = groundAt(host, x, z);
    for (let plane = 0; plane < 3; plane++) {
        if ((getTileRenderFlagAt(host.mapManager, plane, Math.floor(x), Math.floor(z)) & UNDER_ROOF) === 0) continue;
        top = Math.max(top, ROOF - host.sampleHeightAtExactPlane(x, z, plane + 1));
    }
    return top;
}

// ---- Decks: what carries somebody through the air ----

/** Where a deck brings something that stands on it, in 1/128 tile: `view` is the deck's number, or below 0 ashore. */
export const onDeck = (host: any, view: number, x: number, y: number): { x: number; y: number } | undefined => (view < 0 ? { x, y } : projectDeckToWorld(host, view, x, y) ?? undefined);

/** Every world entity that is one of the flyers (`owns`): its number, where it is in tiles, and the south-west tile of its deck's scene. */
export function* decksOf(host: any, owns: (configId: number) => boolean): Generator<{ entity: number; x: number; z: number; deckX: number; deckY: number }> {
    for (const [entity, overlay] of host.worldEntityOverlays) {
        const found = owns(overlay.configId) ? host.osrsClient.worldViewManager.getWorldEntity(entity) : undefined;
        if (found?.hasPosition) yield { entity, x: found.position.x / 128, z: found.position.z / 128, deckX: (overlay.regionX - 6) * 8, deckY: (overlay.regionY - 6) * 8 };
    }
}
/** The configuration number of a world entity, or 0. */
export const configOf = (host: any, entity: number): number => host.worldEntityOverlays.get(entity)?.configId ?? 0;

// ---- The screen ----

/** A place in the world, in tiles, on a floor. */
export type Spot = { x: number; y: number; level: number };
export type Screen = { x: number; y: number };

/** Where a place in the world is on the canvas, in its own pixels. Nothing: behind the camera. */
export function onScreen(game: any, { x, y, level }: Spot, height?: number): Screen | undefined {
    const { renderer } = game, m = game.camera.viewProjMatrix, up = height ?? renderer.sampleHeightAtExactPlane(x, y, level), { width, height: high } = renderer.canvas;
    const w = m[3] * x + m[7] * up + m[11] * y + m[15];
    if (!(w > 0.01)) return undefined;
    return { x: ((m[0] * x + m[4] * up + m[8] * y + m[12]) / w + 1) / 2 * width, y: (1 - (m[1] * x + m[5] * up + m[9] * y + m[13]) / w) / 2 * high };
}

/** Where the player of this client is, also on a deck. */
export function playerSpot(game: any): Spot | undefined {
    const players = game.playerEcs, index = players.getIndexForServerId(game.controlledPlayerServerId);
    if (index === undefined) return undefined;
    const view = players.getWorldViewId(index), x = players.getX(index), y = players.getY(index), at = onDeck(game.renderer, view, x, y) ?? { x, y };
    return { x: at.x / 128, y: at.y / 128, level: view >= 0 ? 0 : players.getLevel(index) | 0 };
}
/** Where the NPC with this number of the server is, in its middle, and how many tiles wide it is. */
export function npcSpot(game: any, serverId: number): (Spot & { size: number }) | undefined {
    const npcs = game.npcEcs, npc = npcs.getEcsIdForServer(serverId);
    if (npc === undefined) return undefined;
    // Its own position counts from the corner of its map square.
    const square = npcs.getMapId(npc), size = Math.max(1, game.npcTypeLoader?.load(npcs.getNpcTypeId(npc) | 0)?.size ?? 1), x = (square >> 8) * 8192 + npcs.getX(npc), y = (square & 255) * 8192 + npcs.getY(npc);
    const at = onDeck(game.renderer, npcs.getWorldViewId(npc), x, y) ?? { x, y };
    return { x: at.x / 128, y: at.y / 128, level: npcs.getLevel(npc) | 0, size };
}
