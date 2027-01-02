import { clawsOf, hasMouths, isDropped, mouthOf } from "./Flight";

/**
 * The breath of a mount goes straight from the mouth of the head that breathes, in the air and on the ground, and what it drops from its claws. The world
 * says which NPC fires a shot, so two mounts beside each other, or two kinds with the same projectile, never get each other's. `manager` is the ProjectileManager.
 */
export function changeShot(manager: any, shot: any): any {
    const { source: { actor }, sourceHeight, projectileId } = shot, host = manager.renderer, client = host.osrsClient;
    const npc = actor?.kind === "npc" ? client.npcEcs.getEcsIdForServer(actor.serverId) : undefined;
    if (npc === undefined) return shot;
    // By the time that it leaves, that NPC can be gone and its number somebody else's.
    const here = () => client.npcEcs.getEcsIdForServer(actor.serverId) === npc;
    if (isDropped(client, npc, projectileId)) return { ...shot, slope: 0, startPos: 0, start: () => (here() ? clawsOf(client, npc) : undefined) };
    if (!hasMouths(client, npc)) return shot;
    return { ...shot, startPos: 0, start: () => { const from = here() ? mouthOf(host, npc, sourceHeight) : undefined; return from && { ...from, straight: true }; } };
}
