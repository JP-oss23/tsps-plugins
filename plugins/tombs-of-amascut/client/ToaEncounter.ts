import * as NpcID from "@runelite/api/gameval/NpcID";
import * as ObjectID from "@runelite/api/gameval/ObjectID";
import type { Menu } from "@runelite/api/Menu";
import { MenuAction } from "@runelite/api/MenuAction";

const QUICK_OBJECTS = new Set([
    ObjectID.TOA_NEXUS_CRONDIS_DOOR, ObjectID.TOA_NEXUS_SCABARAS_DOOR, ObjectID.TOA_NEXUS_HET_DOOR,
    ObjectID.TOA_NEXUS_APMEKEN_DOOR, ObjectID.TOA_PATH_BARRIER, ObjectID.KEPHRI_TELEPORT,
    ObjectID.ZEBAK_TELEPORT, ObjectID.AKKHA_TELEPORT, ObjectID.BABA_TELEPORT, ObjectID.TOA_DOOR_CONTINUE,
    ObjectID.TOA_SCABARAS_CONTINUE, ObjectID.TOA_PATH_CRONDIS_CONTINUE, ObjectID.TOA_PATH_APMEKEN_CONTINUE,
    ObjectID.TOA_NEXUS_WARDENS_DOOR_OPEN,
]);
const QUICK_NPCS = new Set([NpcID.TOA_OSMUMTEN_VIS, NpcID.TOA_OSMUMTEN_WARDENS_VIS, NpcID.TOA_OSMUMTEN_VAULT_VIS_2]);
const PROCEED_OPTIONS = new Map([["Enter", "Quick-Enter"], ["Use", "Quick-Use"], ["Pass", "Quick-Pass"]]);
export const CRONDIS = 4;
export const APMEKEN = 3;

/** Puts the quick option of the door or NPC under the mouse on top of the menu, which makes it the left click. */
export function prioritizeQuickProceed(menu: Menu, excludeCrondis: boolean): void {
    const entries = menu.getMenuEntries();
    const topDown = [...entries].reverse();
    const first = topDown.find((entry) =>
        entry.getType() === MenuAction.GAME_OBJECT_FIRST_OPTION || entry.getType() === MenuAction.NPC_FIRST_OPTION);
    if (!first) return;
    const id = first.getIdentifier();
    const npc = first.getNpc();
    if (npc) {
        if (!QUICK_NPCS.has(npc.getId()) || first.getOption() !== "Talk-to") return;
    } else if (!QUICK_OBJECTS.has(id) ||
        (excludeCrondis && (id === ObjectID.TOA_PATH_BARRIER || id === ObjectID.TOA_NEXUS_CRONDIS_DOOR))) {
        return;
    }
    const quick = topDown.find((entry) => entry.getIdentifier() === id && entry.getNpc() === npc &&
        entry.getParam0() === first.getParam0() && entry.getParam1() === first.getParam1() && !entry.isDeprioritized() &&
        (npc ? /^Quick-(Proceed|Continue|Leave)$/.test(entry.getOption()) : entry.getOption() === PROCEED_OPTIONS.get(first.getOption())));
    if (quick) menu.setMenuEntries([...entries.filter((entry) => entry !== quick), quick]);
}

export class KephriWaves {
    private wave = 0;
    private active = false;
    readonly visible = new Map<number, number>();

    update(shielded: boolean, sawShieldStart: boolean, liveSwarms: readonly number[]): void {
        if (!shielded) {
            this.active = false;
            this.wave = 0;
            this.visible.clear();
            return;
        }
        if (sawShieldStart) this.active = true;
        if (!this.active) return;
        const live = new Set(liveSwarms);
        for (const id of this.visible.keys()) {
            if (!live.has(id)) this.visible.delete(id);
        }
        const incoming = liveSwarms.filter((id) => !this.visible.has(id));
        if (incoming.length) {
            this.wave++;
            for (const id of incoming) this.visible.set(id, this.wave);
        }
    }
}

export function apmekenWarning(message: string): string | undefined {
    const text = message.replace(/<[^>]*>/g, "").trim();
    if (text === "You sense some strange fumes coming from holes in the floor.") return "Neutralise the fumes";
    if (text === "You sense an issue with the roof supports.") return "Repair the roof supports";
    if (text === "You sense Amascut's corruption beginning to take hold.") return "Cleanse the corruption";
    if (text === "You sense an issue somewhere in the room.") return "Wait for Apmeken’s Sight";
}
