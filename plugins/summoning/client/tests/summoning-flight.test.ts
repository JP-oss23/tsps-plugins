import assert from "node:assert/strict";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";
import { CLIENT_TOKEN, PluginInjector } from "@runelite/client/plugins/PluginInjector";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { PouchLevels } from "../game/plugins/summoning/PouchLevels";
import { SummoningPlugin } from "../game/plugins/summoning/SummoningPlugin";
import { isRaised, raisedDeck } from "../content/Hooks";
import { Camera } from "../game/Camera";
import { CommandView } from "../game/plugins/summoning/CommandView";
import { setClient } from "../game/plugins/summoning/game";
import { allFlights, drop, flightOf, forgetMounts, isFlying, isMount, isRiding, setMounts, spring, updateFlights } from "../game/plugins/summoning/Flight";

const clientPlugins = new ClientPluginManager();
const client = { clientPlugins, isLoggedIn: () => false };
(globalThis as any).__osrsClient = client;
const injector = new PluginInjector(new ConfigManager(undefined)).provide(CLIENT_TOKEN, client);
const plugin = injector.runWith(() => new SummoningPlugin());
clientPlugins.replace([plugin]);

// Two dragons that fire the same projectile, one of them with three heads, and an eagle that drops it.
const FLAME = 393, DRAGON = 100, KING = 200, EAGLE = 300, CONFIG = 60000;
const mouth = (aside: number) => ({ aside, up: 60, ahead: 250 });
const mounts = [
    { stands: DRAGON, flies: DRAGON + 1, lands: DRAGON + 2, mouths: [mouth(0)] },
    { stands: KING, flies: KING + 1, lands: KING + 2, mouths: [mouth(-80), mouth(0), mouth(80)] },
    { stands: EAGLE, flies: EAGLE + 1, lands: EAGLE + 2, claws: [FLAME] },
];
setMounts({ type: "mounts", config: CONFIG, mounts, poses: { 5: { up: 222, ahead: 70 } }, climbs: {}, tumble: 9 });
assert.deepEqual([isMount(CONFIG), isMount(CONFIG + 1), isFlying(KING + 1), isFlying(KING), isRiding(5), isRiding(6)], [true, false, true, false, true, false]);

// All of them stand on the same tile, so only their number says whose shot it is.
{
    const types = [DRAGON, KING, EAGLE + 1, 7], still = { getX: () => 64, getY: () => 64, getMapId: () => 0, getRotation: () => 0, getLevel: () => 0, getWorldViewId: () => -1 };
    const alive = new Map(types.map((_type, id) => [id, id]));
    const host: any = {
        osrsClient: { npcEcs: { ...still, getNpcTypeId: (npc: number) => types[npc], getEcsIdForServer: (id: number) => alive.get(id) } }, sampleHeightAtExactPlane: () => 0,
        // The models aren't there yet: the shot leaves from about where a mouth is.
        actors: undefined,
    };
    const shot = (serverId: number | undefined, height = 80) => clientPlugins.changeProjectile({ renderer: host } as any, { projectileId: FLAME, slope: 16, startPos: 3, sourceHeight: height, source: { tileX: 0, tileY: 0, actor: serverId === undefined ? undefined : { kind: "npc", serverId } } } as any);
    for (const npc of [0, 1]) assert.equal(shot(npc).start!()!.straight, true);
    assert.equal(shot(2).slope, 0, "the same projectile falls when the eagle has it");
    const plain = shot(3);
    assert.equal(plain.start, undefined, "somebody else with the same projectile");
    assert.equal(shot(undefined).start, undefined, "nobody is guessed from the tile");
    const late = shot(0);
    alive.delete(0);
    assert.equal(late.start!(), undefined, "it is gone before its shot leaves");
}

// It rises and sinks without bouncing, and what falls stops at the ground.
{
    let [at, speed] = [0, 0];
    for (let i = 0; i < 300; i++) { [at, speed] = spring(at, speed, 4, 1 / 60); assert.ok(at <= 4.0001); }
    assert.ok(Math.abs(at - 4) < 0.01);
    assert.deepEqual(drop(0.01, -3, 0, 1 / 60), [0, 0]);
}

// The players and NPCs are only looked through when something flies, and then once for each picture, however many decks there are.
{
    const looked = { players: 0, npcs: 0 }, overlay = { configId: CONFIG, regionX: 100, regionY: 100 };
    const host: any = {
        worldEntityOverlays: new Map(), mapManager: { getMapForWorldTile: () => undefined, getMap: () => undefined }, sampleHeightAtExactPlane: () => 0,
        osrsClient: {
            worldViewManager: { getWorldEntity: () => ({ hasPosition: true, position: { x: 6400, z: 6400 } }) },
            playerEcs: { getAllServerIds: () => { looked.players++; return []; } },
            npcEcs: { forEachActive: (each: (npc: number) => void) => { looked.npcs++; [0, 1].forEach(each); }, getWorldViewId: (npc: number) => npc + 1, getNpcTypeId: (npc: number) => [DRAGON + 1, KING + 2][npc] },
        },
    };
    updateFlights(host);
    assert.deepEqual(looked, { players: 0, npcs: 0 }, "nothing flies");
    for (const entity of [1, 2]) host.worldEntityOverlays.set(entity, overlay);
    updateFlights(host);
    assert.equal(looked.npcs, 1);
    assert.ok(flightOf(1)!.over > 3 && flightOf(2)!.over < 0.01, "one flies and one lands, each on its own deck");
    updateFlights(host);
    assert.deepEqual(looked, { players: 1, npcs: 2 });
    host.worldEntityOverlays.clear();
    updateFlights(host);
    looked.players = looked.npcs = 0;
    updateFlights(host);
    assert.deepEqual(looked, { players: 0, npcs: 0 }, "it is gone");
}

// Somebody who goes out of sight while they climb off is forgotten, and whoever gets their place in the client isn't turned. Who does get off is.
for (const next of ["nobody", "another", "same"] as const) {
    setMounts({ type: "mounts", config: CONFIG, mounts, poses: {}, climbs: { 8: [256, 256] }, tumble: 9 });
    const turned: number[] = [], overlay = { configId: CONFIG, regionX: 100, regionY: 100 };
    let ids = [41], view = 1, looked = 0;
    const host: any = {
        worldEntityOverlays: new Map([[1, overlay]]), mapManager: { getMapForWorldTile: () => undefined }, sampleHeightAtExactPlane: () => 0,
        osrsClient: {
            worldViewManager: { getWorldEntity: () => ({ hasPosition: true, position: { x: 6400, z: 6400 } }) },
            playerEcs: {
                getAllServerIds: () => { looked++; return ids; }, getIndexForServerId: () => 0, getWorldViewId: () => view, getX: () => 6500, getY: () => 6400,
                getAnimActionSeqId: () => 8, getAnimSeqFrame: () => 0, getAnimSeqFrameCycle: () => 0, setRotationImmediate: () => turned.push(ids[0]),
            },
            npcEcs: { forEachActive: () => {} },
        },
    };
    // The first time it finds the mount, the second time who climbs off it.
    updateFlights(host);
    updateFlights(host);
    host.worldEntityOverlays.clear();
    view = -1;
    ids = { nobody: [], another: [42], same: [41] }[next];
    updateFlights(host);
    updateFlights(host);
    looked = 0;
    for (let i = 0; i < 60; i++) updateFlights(host);
    assert.deepEqual([turned, looked], [next === "same" ? [41] : [], 0], next);
}

// The view from above gives the camera back as it was, also when it was further up or down than the game itself lets it.
for (const pitch of [650, -100, 200]) {
    const camera = new Camera(0, 0, 0, 200, 0), view = new CommandView(), input: any = { isKeyDown: () => false };
    camera.setPitchRelaxed(true);
    camera.updatePitch(0, pitch - camera.getTargetPitch());
    // It is still on its way there.
    camera.pitch = pitch - 5;
    setClient({ camera, renderer: { osrsClient: {} }, playerEcs: { getIndexForServerId: () => undefined }, controlledPlayerServerId: 1 });
    (view as any).before = { pitch: camera.pitch, target: camera.getTargetPitch(), relaxed: true };
    camera.snapToPitch(400);
    view.handleCameraKeys({ camera, input, deltaTime: 0.02 } as any);
    assert.deepEqual([camera.pitch, camera.getTargetPitch(), camera.isPitchRelaxed], [pitch - 5, pitch, true]);
    setClient(undefined);
}

// Another world has none of this, also when the hooks are still there.
{
    assert.equal(isRaised(CONFIG), true);
    assert.deepEqual(clientPlugins.screenButtons(), [plugin.screenButton]);
    clientPlugins.replace([]);
    assert.equal(isRaised(CONFIG), false);
    assert.deepEqual(clientPlugins.screenButtons(), []);
    clientPlugins.replace([plugin]);
    assert.equal(isRaised(CONFIG), true);
    forgetMounts();
    assert.deepEqual([isMount(CONFIG), isFlying(KING + 1), isRiding(5), raisedDeck(1), [...allFlights()].length], [false, false, false, undefined, 0]);
    assert.equal(isMount(-1), false);
    clientPlugins.replace([]);
}

console.log("summoning flight: ok");

// Only pouches declared by this world get labels. Hidden items and stale worlds leave no marks.
{
    const widget = { uid: 1, itemId: 12, _absX: 1, _absY: 2, _absWidth: 36, _absHeight: 32 };
    let scans = 0;
    const manager = { interfaceParents: new Map([[1, { group: 149 }], [2, { group: 161 }]]),
        getWidgetsForGroup: (group: number) => { assert.equal(group, 149); scans++; return [widget]; }, isEffectivelyHidden: () => false };
    const levels = new PouchLevels({ widgetManager: manager } as any);
    levels.setPouches([[11, 12]]);
    assert.match(levels.signature(), /"level":2/);
    assert.equal(scans, 1);
    manager.isEffectivelyHidden = () => true;
    assert.equal(levels.signature(), "");
    assert.deepEqual(levels.draw({} as any), []);
    assert.equal(scans, 2);
    manager.isEffectivelyHidden = () => false;
    levels.setPouches([]);
    assert.equal(levels.signature(), "");
}
