// How high mounts fly. The server only says where one is and whether it is near the ground; the height comes from the land and
// the roofs under it, so it never flies through a hill or a house. Heights here are in tiles, up from the sea.

import { mat4 } from "gl-matrix";
import { pointOf, type ActorTransform, type Place, type RaisedDeck } from "../../../content/Hooks";
import { configOf, decksOf, groundAt, onDeck, roofAt } from "./game";
import type { Mount, MountsMessage } from "./messages";
import { forgetBacks, movedBack, seatedOn, spotNow, type Moved } from "./Saddle";

/** How far it flies above the highest thing under it. */
const CRUISE = 4.2;
/** The server says with the height of a shot which head breathes: this for the middle one, one less or more for those beside it. It comes here times four. */
const HEAD_HEIGHT = 20, HEIGHT_UNIT = 4;
/** Where the breath starts while the model isn't there yet: up from the feet of the mount and ahead of its middle. */
const MOUTH_UP = 0.4, MOUTH_AHEAD = 1.9;
/** The middle of what hangs in the claws, down from the feet. */
const CLAWS_DOWN = 0.84;
/** It looks at the land so many tiles around itself. */
const AROUND = 3;
/** It rises and sinks as on a spring that doesn't bounce: slowly at first, slowly at the end. How stiff that is, and its top speed. */
const STIFF = 3.4;
const FASTEST = 5;
/** What falls goes faster and faster: how much each second, in tiles a second. */
const GRAVITY = 8;

interface Flight extends RaisedDeck {
    /** The number of its world entity, and how fast it rises, in tiles a second. */
    entity: number;
    rise: number;
}

type Form = "stands" | "fights" | "flies" | "lands" | "falls";
const FORMS: Form[] = ["stands", "fights", "flies", "lands", "falls"];
/** What the world said of its mounts, by number. */
let known: { config: number; forms: Map<number, { form: Form; mount: Mount }>; poses: MountsMessage["poses"]; climbs: MountsMessage["climbs"]; tumble: number } = nothing();
function nothing() { return { config: -1, forms: new Map(), poses: {}, climbs: {}, tumble: -1 }; }
export function setMounts({ config, mounts, poses, climbs, tumble }: MountsMessage): void {
    const forms = new Map<number, { form: Form; mount: Mount }>();
    for (const mount of mounts) for (const form of FORMS) if (mount[form]) forms.set(mount[form]!, { form, mount });
    known = { config, forms, poses, climbs, tumble };
}
/** Nothing of a world, its mounts and who rode them stays. */
export function forgetMounts(): void {
    known = nothing();
    for (const map of [flights, leaving, settled, tumbles, backs]) map.clear();
    forgetBacks();
    aboard.clear();
    standing = [];
}
const mountOfType = (npcId: number, ...forms: Form[]): Mount | undefined => {
    const found = known.forms.get(npcId & 0xffff);
    return found && forms.includes(found.form) ? found.mount : undefined;
};
export const isFlying = (npcId: number) => mountOfType(npcId, "flies") !== undefined;
const isLanding = (npcId: number) => mountOfType(npcId, "lands") !== undefined;
const isFalling = (npcId: number) => mountOfType(npcId, "falls") !== undefined;
const isStanding = (npcId: number) => mountOfType(npcId, "stands", "fights") !== undefined;
export const isRiding = (sequence: number) => known.poses[sequence] !== undefined;
export const isClimb = (action: number) => known.climbs[action] !== undefined;

/** How far a rider who climbs on or off is from the saddle now, to the left of the mount, in 1/128 tile. 0 for one who sits. */
export function asideOf(players: any, player: number): number {
    const path = known.climbs[players.getAnimActionSeqId(player)];
    if (!path) return 0;
    const frame = Math.min(path.length - 1, players.getAnimSeqFrame(player));
    const next = path[Math.min(path.length - 1, frame + 1)];
    return path[frame] + (next - path[frame]) * Math.min(1, players.getAnimSeqFrameCycle(player) / CLIMB_FRAME);
}
/** Cycles that each frame of a climb lasts, and how far from the middle it starts or ends. */
const CLIMB_FRAME = 3;
export const BESIDE = 256;

/** Who climbs off, by their number of the server, and the middle of their mount. The client gives the place of somebody who is gone to the next one. */
const leaving = new Map<number, { x: number; z: number }>();

/** Who climbed off stands on the ground now and looks at the mount, as at the end of the climb: they don't have to turn to it any more. */
function stepOff(host: any): void {
    // Without a mount in the air and nobody who just got off, there is nobody to look for.
    if (!flights.size && !leaving.size) return;
    const players = host.osrsClient.playerEcs, gone = new Set(leaving.keys());
    for (const serverId of players.getAllServerIds()) {
        gone.delete(serverId);
        const player = players.getIndexForServerId(serverId);
        if (player === undefined) continue;
        const flight = flights.get(players.getWorldViewId(player));
        const from = leaving.get(serverId);
        if (flight) {
            if (asideOf(players, player) > BESIDE / 2) leaving.set(serverId, { x: flight.x, z: flight.z });
            else leaving.delete(serverId);
        } else if (from) {
            leaving.delete(serverId);
            const dx = from.x - players.getX(player) / 128;
            const dz = from.z - players.getY(player) / 128;
            if (Math.hypot(dx, dz) < 4) players.setRotationImmediate(player, Math.round(Math.atan2(-dx, -dz) * 1024 / Math.PI) & 2047);
        }
    }
    for (const serverId of gone) leaving.delete(serverId);
}

/** Who sat down, or gets up, goes along with the movements of the mount in this time: a climb is made for a mount that stands still. */
const SETTLE_MS = 350;
const settled = new Map<number, { part: number; at: number }>();
function settle(player: number, climbs: boolean): number {
    const now = performance.now(), before = settled.get(player), wanted = climbs ? 0 : 1;
    const step = before ? (now - before.at) / SETTLE_MS : 1;
    const part = before && step < 3 ? Math.max(0, Math.min(1, before.part + (climbs ? -step : step))) : wanted;
    settled.set(player, { part, at: now });
    return part;
}

/** A rider who died: they slip sideways out of the saddle and are on the ground beside the mount after this time. In the first part of it they only slip. */
const TUMBLE_MS = 2350, TIPS = 0.08;
export const isTumble = (action: number) => action >= 0 && action === known.tumble;
const tumbles = new Map<number, { view: number; at: number; from: number }>();

/** Where somebody is who falls off, or who fell off: how far to the left of the mount (1/128 tile), how high above the sea (tiles), and the part of the way that they still have to go. */
export function tumbleOf(host: any, player: number): { aside: number; up: number; left: number } | undefined {
    const client = host.osrsClient, players = client.playerEcs, view = players.getWorldViewId(player), flight = flightOf(view);
    let row = tumbles.get(player);
    if (row && (!flight || row.view !== view)) { tumbles.delete(player); row = undefined; }
    if (!flight) return undefined;
    if (!row) {
        if (!isTumble(players.getAnimActionSeqId(player))) return undefined;
        row = { view, at: performance.now(), from: flight.over + riderUp(client, player) };
        tumbles.set(player, row);
    }
    const part = Math.min(1, (performance.now() - row.at) / TUMBLE_MS), down = Math.max(0, (part - TIPS) / (1 - TIPS)), aside = BESIDE * Math.sin(part * Math.PI / 2);
    const under = onDeck(host, view, players.getX(player) + aside, players.getY(player)), ground = under ? groundAt(host, under.x / 128, under.y / 128) : flight.up - flight.over;
    return { aside, up: ground + row.from * (1 - down * down), left: 1 - part };
}

/** The mounts on each deck and those that stand ashore or fight, found once for each picture: a world can have hundreds of NPCs. */
const aboard = new Map<number, number[]>();
let standing: number[] = [];
function findMounts(client: any, decks: Set<number>): void {
    aboard.clear();
    standing = [];
    if (!decks.size) return;
    const npcs = client.npcEcs;
    npcs.forEachActive((npc: number) => {
        const deck = npcs.getWorldViewId(npc);
        if (decks.has(deck)) aboard.set(deck, [...aboard.get(deck) ?? [], npc]);
        if (isStanding(npcs.getNpcTypeId(npc))) standing.push(npc);
    });
}

/** The NPC under a rider, and its row. */
function mountOf(client: any, player: number) {
    const deck = client.playerEcs.getWorldViewId(player);
    for (const npc of aboard.get(deck) ?? []) {
        // It can be gone since this picture began.
        if (client.npcEcs.getWorldViewId(npc) !== deck) continue;
        const type = client.npcEcs.getNpcTypeId(npc), mount = mountOfType(type, "flies", "lands", "falls");
        if (mount) return { npc, mount };
    }
    return undefined;
}

/** The last that is known of the back under each rider. */
const backs = new Map<number, Moved>();
const poseOf = (client: any, player: number) => known.poses[client.playerEcs.getAnimMovementSeqId(player)];
/** How much higher than the feet of the mount a rider is, in tiles, as their pose has it: somebody who stands there would sit at 0. */
export const riderUp = (client: any, player: number): number => {
    const pose = poseOf(client, player);
    return pose ? (mountOf(client, player)?.mount.saddle ? backs.get(player)?.up ?? pose.up : pose.up) / 128 : 0;
};

/** How a rider sits at this moment, with whatever the mount does: fly, attack or its special. */
export function rider(host: any, player: number): ActorTransform | undefined {
    const client = host.osrsClient, players = client.playerEcs, sits = poseOf(client, player), found = sits && mountOf(client, player);
    if (!found) return undefined;
    const falls = tumbleOf(host, player);
    if (falls) {
        const ahead = (found.mount.saddle ?? sits).ahead * falls.left;
        const move = mat4.fromTranslation(mat4.create(), [falls.aside / 128, flightOf(players.getWorldViewId(player))!.up - falls.up, -ahead / 128]);
        return { body: move, feet: move };
    }
    const saddle = found.mount.saddle ?? sits, aside = asideOf(players, player);
    // While a frame is still on its way, the back stays as it was.
    const moved = movedBack(host, found.npc, saddle) ?? backs.get(player);
    if (moved) backs.set(player, moved);
    return seatedOn(moved, sits, saddle, aside / 128, settle(player, isClimb(players.getAnimActionSeqId(player))));
}

const flights = new Map<number, Flight>();
let last = 0;

export const isMount = (configId: number) => known.config === (configId & 0xffff);

export const flightOf = (entityIndex: number | undefined): Flight | undefined =>
    entityIndex === undefined || entityIndex < 0 ? undefined : flights.get(entityIndex);

export const allFlights = () => flights.values();

/** Whether shots of this NPC leave from a mouth. */
export const hasMouths = (client: any, npc: number): boolean => Boolean(mountOfType(client.npcEcs.getNpcTypeId(npc), "stands", "fights", "flies")?.mouths);

/** Where the breath of this mount leaves now: at the mouth of the head that breathes, whatever the head does. Nothing for an NPC without mouths. */
export function mouthOf(host: any, npc: number, height: number): Place | undefined {
    const type = host.osrsClient.npcEcs.getNpcTypeId(npc), row = mountOfType(type, "stands", "fights", "flies");
    if (!row?.mouths) return undefined;
    const middle = row.mouths.length >> 1, beside = height / HEIGHT_UNIT - HEAD_HEIGHT, head = Math.abs(beside) <= middle ? middle + beside : middle;
    return pointOf(host, npc, spotNow(host, npc, row.mouths[head], row.stands) ?? [0, -MOUTH_UP, -MOUTH_AHEAD]);
}

/** Whether this shot of this NPC falls from its claws, and where those are while it flies. */
export const isDropped = (client: any, npc: number, projectile: number): boolean => Boolean(mountOfType(client.npcEcs.getNpcTypeId(npc), "flies")?.claws?.includes(projectile & 0xffff));
export function clawsOf(client: any, npc: number): Place | undefined {
    const flight = flightOf(client.npcEcs.getWorldViewId(npc));
    return flight && { x: flight.x, z: flight.z, up: flight.up - CLAWS_DOWN };
}

/** Where something is `seconds` later on its way to `wanted`, and how fast it goes then. */
export function spring(at: number, speed: number, wanted: number, seconds: number): [number, number] {
    const off = at - wanted;
    const pull = speed + STIFF * off;
    const left = Math.exp(-STIFF * seconds);
    const next = wanted + (off + pull * seconds) * left;
    const rise = (speed - STIFF * pull * seconds) * left;
    if (Math.abs(rise) <= FASTEST) return [next, rise];
    const most = Math.sign(rise) * FASTEST;
    return [at + most * seconds, most];
}

/** The same for something that falls: it stops at the ground. */
export function drop(at: number, speed: number, ground: number, seconds: number): [number, number] {
    const rise = Math.min(speed, 0) - GRAVITY * seconds, next = at + rise * seconds;
    return next <= ground ? [ground, 0] : [next, rise];
}

/** Whether what flies on this deck has a form of this kind. */
const has = (host: any, entityIndex: number, form: (npcId: number) => boolean): boolean => (aboard.get(entityIndex) ?? []).some((npc) => form(host.osrsClient.npcEcs.getNpcTypeId(npc)));

/** Whether the mount is still there on the ground: the one that takes its place waits under it, out of sight. */
function standsAt(host: any, x: number, z: number): boolean {
    const npcs = host.osrsClient.npcEcs;
    return standing.some((index) => {
        const map = npcs.getMapId(index);
        return Math.hypot(((map >> 8) << 6) + npcs.getX(index) / 128 - x, ((map & 255) << 6) + npcs.getY(index) / 128 - z) < 4;
    });
}
const UNDER_GROUND = 40;

/** Works out the height of every mount for this frame. */
export function updateFlights(host: any): void {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - last) / 1000);
    last = now;
    stepOff(host);
    for (const entity of flights.keys()) if (!isMount(configOf(host, entity))) flights.delete(entity);
    const decks = [...decksOf(host, isMount)];
    findMounts(host.osrsClient, new Set(decks.map(({ entity }) => entity)));
    for (const { entity, x, z, deckX, deckY } of decks) {
        const ground = groundAt(host, x, z);
        let wanted = ground;
        const falls = has(host, entity, isFalling), low = falls || has(host, entity, isLanding);
        const waits = low && !falls && standsAt(host, x, z);
        if (!low) {
            for (let dx = -AROUND; dx <= AROUND; dx++) for (let dz = -AROUND; dz <= AROUND; dz++) wanted = Math.max(wanted, roofAt(host, x + dx, z + dz));
            wanted += CRUISE;
        }
        const before = flights.get(entity);
        const [up, rise] = waits ? [ground - UNDER_GROUND, 0] : before && falls ? drop(before.up, before.rise, ground, seconds) : before && before.over > -UNDER_GROUND / 2 ? spring(before.up, before.rise, wanted, seconds) : [wanted, 0];
        flights.set(entity, { entity, up, rise, over: up - ground, x, z, deckX, deckY });
    }
}
