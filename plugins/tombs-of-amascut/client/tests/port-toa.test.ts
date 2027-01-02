import { strict as assert } from "node:assert";
import { TOA_HUD } from "@runelite/api/gameval/InterfaceID";
import { TOA_OSMUMTEN_VIS } from "@runelite/api/gameval/NpcID";
import { TOA_NEXUS_CRONDIS_DOOR, TOA_NEXUS_HET_DOOR } from "@runelite/api/gameval/ObjectID";
import { TOA_CLIENT_CURRENT_PATH } from "@runelite/api/gameval/VarbitID";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { NpcEcs } from "../game/ecs/NpcEcs";
import { TombsOfAmascutConfig, TombsOfAmascutPlugin } from "../game/plugins/toa/TombsOfAmascutPlugin";
import { KephriWaves, apmekenWarning } from "../game/plugins/toa/ToaEncounter";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { worldEntriesToSimple } from "../ui/menu/MenuBridge";
import { chooseDefaultMenuEntry } from "../ui/menu/MenuEngine";
import { setMenuEventHooks } from "../ui/menu/menuEvents";

// --- Quick Proceed, on the client's own world menu --------------------------------------------
const BASE_NPC = 1;
const npcs = new NpcEcs(4);
const osmumten = npcs.createNpc(50, 50, BASE_NPC, 1, 64, 64, 0, 0, 3200, 3200);
npcs.setServerMapping(osmumten, 11);
const visible: any = { id: TOA_OSMUMTEN_VIS, name: "Osmumten", actions: [], params: new Map() };
let inRaid = true;
let path = 0;
const client: any = {
    npcEcs: npcs,
    npcTypeLoader: { load: (id: number) => id === BASE_NPC ? { id, name: "null", actions: [], params: new Map(), transforms: [TOA_OSMUMTEN_VIS], transform: () => visible } : visible },
    widgetManager: { getInterfaceParentContainerUid: (group: number) => inRaid && group === TOA_HUD ? 1 : undefined },
    varManager: { getVarbit: (id: number) => id === TOA_CLIENT_CURRENT_PATH ? path : 0 },
};
const bus = new EventBus();
client.runeLite = { menus: new MenuEventSource(client, bus) };
setMenuEventHooks(client.runeLite.menus);
const plugin = new TombsOfAmascutPlugin(client);
bus.register(plugin);
const config = inject(ConfigManager);

const noTarget = { targetType: MenuTargetType.NONE, targetId: -1, targetName: "", targetLevel: -1 };
const door = (option: string, actionIndex?: number, targetId = TOA_NEXUS_CRONDIS_DOOR, mapX = 55) =>
    ({ option, targetType: MenuTargetType.LOC, targetId, targetName: "Doorway", targetLevel: -1, mapX, mapY: 66, actionIndex });
const npc = (option: string, actionIndex?: number, npcServerId = 11) =>
    ({ option, targetType: MenuTargetType.NPC, targetId: TOA_OSMUMTEN_VIS, targetName: "Osmumten", targetLevel: -1, npcServerId, mapX: 50, mapY: 50, actionIndex });
/** The left click of a world menu with these options, listed top first. */
const leftClick = (...rows: any[]) => chooseDefaultMenuEntry(worldEntriesToSimple(
    [{ option: "Cancel", ...noTarget }, { option: "Walk here", ...noTarget }, ...rows.reverse()] as OsrsMenuEntry[]), {})?.option;
const atDoor = (id?: number) => leftClick(door("Enter", 0, id), door("Quick-Enter", 1, id), door("Examine", undefined, id));

assert.equal(atDoor(), "Enter", "off by default");
config.setConfigValue(TombsOfAmascutConfig, "quickProceed", "ALL");
assert.equal(atDoor(), "Quick-Enter");
assert.equal(atDoor(1), "Enter", "another door");
assert.equal(leftClick(door("Enter", 0), door("Quick-Enter", 1, TOA_NEXUS_CRONDIS_DOOR, 56)), "Enter", "the quick option of a door elsewhere");
assert.equal(leftClick(door("Enter", 0), door("Quick-Enter", 1, TOA_NEXUS_HET_DOOR)), "Enter", "or of another object on its tile");
assert.equal(leftClick(door("Enter", 0), door("Quick-Use", 1)), "Enter", "another quick option");
assert.equal(leftClick(npc("Talk-to", 0), npc("Quick-Proceed", 1)), "Quick-Proceed", "by the form you see");
assert.equal(leftClick(npc("Talk-to", 0), npc("Ask", 1)), "Talk-to");
visible.id = 2;
assert.equal(leftClick(npc("Talk-to", 0), npc("Quick-Proceed", 1)), "Talk-to", "another NPC");
inRaid = false;
assert.equal(atDoor(), "Enter", "outside the raid");
inRaid = true;
config.setConfigValue(TombsOfAmascutConfig, "quickProceed", "NOT_CRONDIS");
assert.equal(atDoor(), "Enter");
assert.equal(atDoor(TOA_NEXUS_HET_DOOR), "Quick-Enter");
path = 1;
assert.equal(atDoor(), "Quick-Enter", "on another path");

const waves = new KephriWaves();
waves.update(true, false, [1]);
assert.equal(waves.visible.size, 0, "don't guess wave numbers when enabling mid-phase");
waves.update(false, false, []);
waves.update(true, true, [11, 12]);
assert.deepEqual([...waves.visible], [[11, 1], [12, 1]]);
waves.update(true, false, [12, 13]);
assert.deepEqual([...waves.visible], [[12, 1], [13, 2]]);
waves.update(false, false, [13]);
assert.equal(waves.visible.size, 0);
waves.update(true, true, [14]);
assert.equal(waves.visible.get(14), 1);
assert.equal(apmekenWarning("<col=ff00ff>You sense an issue with the roof supports.</col>"), "Repair the roof supports");
assert.equal(apmekenWarning("You take some potions."), undefined);
