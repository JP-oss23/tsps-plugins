import "./register-render-assets";
import { strict as assert } from "node:assert";
import { ChatMessageType } from "@runelite/api/ChatMessageType";
import { SAILING_SIDEPANEL_PLAYER_AT_HELM as HELM } from "@runelite/api/gameval/VarbitID";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { PluginManager } from "@runelite/client/plugins/PluginManager";
import { CLIENT_TOKEN } from "@runelite/client/plugins/PluginInjector";
import { SailingPlugin } from "../game/plugins/sailing/SailingPlugin";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { worldEntriesToSimple } from "../ui/menu/MenuBridge";
import { chooseDefaultMenuEntry } from "../ui/menu/MenuEngine";
import { setMenuEventHooks } from "../ui/menu/menuEvents";
import { deriveMenuEntriesForWidget } from "../widgets/menu/utils";

const bus = new EventBus();
const config = new ConfigManager(bus);
const injector = new PluginManager(bus, config).getInjector();
const position = { x: 12800, z: 12800, orientation: 1024 };
const bits = new Map([[19181, 80], [19177, 100]]);
let view = 0;
const client: any = {
    playerEcs: { getIndexForServerId: () => 0, getWorldViewId: () => view },
    worldViewManager: { getWorldEntity: () => ({ hasPosition: true, pathSteps: [{ position }] }) },
    varManager: { getVarbit: (id: number) => bits.get(id) ?? 0 },
};
injector.provide(CLIENT_TOKEN, client);
const plugin = injector.runWith(() => new SailingPlugin());
plugin.onGameTick();
position.z += 256;
plugin.onChatMessage({ getType: () => ChatMessageType.SPAM, getMessage: () => "You feel a gust of wind." } as any);
plugin.onGameTick();
assert.match(plugin.widgetOverlay.signature(), /N +2.0 tiles\/tick +80\/100 HP +Trim sails!/);
for (let i = 0; i < 14; i++) plugin.onGameTick();
assert.doesNotMatch(plugin.widgetOverlay.signature(), /Trim/);
config.setConfigValue(SailingPlugin.config, "cargo", true);
// --- Menus: the client's own world menu, with its events -------------------------------------
const menus = new MenuEventSource(client, bus);
client.runeLite = { menus };
setMenuEventHooks(menus);
bus.register(plugin);
const noTarget = { targetType: MenuTargetType.NONE, targetId: -1, targetName: "", targetLevel: -1 };
const loc = (option: string, targetName: string, targetId: number, actionIndex?: number) =>
    ({ option, targetType: MenuTargetType.LOC, targetId, targetName, targetLevel: -1, mapX: 50, mapY: 50, actionIndex });
/** The menu over these objects, listed top first, then its left click. */
const menuOver = (...rows: any[]) => {
    const entries = worldEntriesToSimple([{ option: "Cancel", ...noTarget }, { option: "Walk here", ...noTarget }, ...rows.reverse()] as OsrsMenuEntry[]);
    return [...entries.map((entry) => entry.option), chooseDefaultMenuEntry(entries, {})?.option].join();
};
const overBoth = () => menuOver(loc("Set", "<col=fff>Sails", 2, 0), loc("Open", "<col=fff>Cargo hold", 1, 0), loc("Examine", "Cargo hold", 1));
assert.equal(overBoth(), "Open,Set,Walk here,Examine,Cancel,Open");
bits.set(18410, 1);
assert.equal(overBoth(), "Set,Open,Walk here,Examine,Cancel,Set", "not in a trial");
config.setConfigValue(SailingPlugin.config, "trials", true);
const escape = () => menuOver(loc("Escape", "Helm", 3, 0), loc("Navigate", "Helm", 3, 1));
assert.equal(escape(), "Navigate,Walk here,Escape,Cancel,Navigate");
bits.set(18410, 0);
assert.equal(escape(), "Escape,Navigate,Walk here,Cancel,Escape", "only in a trial");
config.setConfigValue(SailingPlugin.config, "cargo", false);
assert.equal(overBoth(), "Set,Open,Walk here,Examine,Cancel,Set");
config.setConfigValue(SailingPlugin.config, "sails", true);
assert.equal(overBoth(), "Open,Walk here,Set,Examine,Cancel,Open");
assert.equal(menuOver(loc("Set", "Sails", 2, 0)), "Walk here,Set,Cancel,Walk here", "nothing else under the mouse");
assert.equal(menuOver(loc("Use", "Rope -> Sails", 2), loc("Open", "Cargo hold", 1, 0)), "Use,Open,Walk here,Cancel,Use", "using an item");
const button = { uid: (900 << 16) | 1, parentUid: -1, groupId: 900, fileId: 1, childIndex: -1, itemId: -1, name: "", x: 0, y: 0, width: 60, height: 30, actions: ["Escape", "Navigate"] };
client.widgetManager = { getWidgetByUid: () => button, findComponentChild: () => undefined };
bits.set(18410, 1);
assert.deepEqual(deriveMenuEntriesForWidget(button, false, () => ~1).map((entry) => entry.option), ["Escape", "Navigate", "Cancel"], "an interface's menu");
bits.set(18410, 0);
bits.set(HELM, 1);
assert.equal(overBoth(), "Set,Open,Walk here,Examine,Cancel,Set", "at the helm");
bits.set(HELM, 0);
view = -1;
assert.equal(overBoth(), "Set,Open,Walk here,Examine,Cancel,Set", "ashore");
view = 0;
let count = 0;
const map = {
    worldToScreen: (x: number, y: number) => x === 3030 && y === 3198 ? { x: 10, y: 10 } : undefined,
    bounds: { x: 0, y: 0, w: 30, h: 30 }, renderer: { drawRect: () => count++ },
};
plugin.drawWorldMap(map as any);
assert.equal(count, 1);
bits.set(18574, 1);
plugin.drawWorldMap(map as any);
assert.equal(count, 1);
view = -1;
plugin.onGameTick();
assert.equal(plugin.widgetOverlay.signature(), "");
