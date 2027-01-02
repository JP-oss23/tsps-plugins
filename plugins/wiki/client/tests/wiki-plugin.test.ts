import { openClientUrl } from "../common/openUrl";
import { strict as assert } from "node:assert";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { ClientState } from "../game/ClientState";
import { WikiConfig } from "../game/plugins/wiki/WikiConfig";
import { lookupUrl, pageUrl, searchUrl, WIKI_ICONS, WikiPlugin } from "../game/plugins/wiki/WikiPlugin";
import { MenuTargetType } from "../rs/MenuEntry";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { ScriptPostFired } from "@runelite/api/events";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { widgetEntriesToSimple, worldEntriesToSimple } from "../ui/menu/MenuBridge";
import type { SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { clickMenuEntry, dispatchMenuAction, menuClickListeners, openPluginMenu, setMenuEventHooks, type MenuActionData } from "../ui/menu/menuEvents";
import { MenuState } from "../ui/menu/MenuState";
import { deriveMenuEntriesForWidget } from "../widgets/menu/utils";

// --- Config and URLs -----------------------------------------------------------------------------
assert.equal(WikiConfig.group, "wiki");
assert.equal(WikiConfig.items.showWikiMinimapButton.default, true);
assert.equal(WikiPlugin.descriptor.enabledByDefault, undefined, "on by default, as RuneLite");
assert.equal(lookupUrl({ type: "npc", id: 3106, name: "Man", location: { x: 3211, y: 3227, plane: 0 } }),
    "https://oldschool.runescape.wiki/w/Special:Lookup?type=npc&id=3106&name=Man&x=3211&y=3227&plane=0");
assert.equal(lookupUrl({ type: "item", id: 1351, name: "Bronze axe" }),
    "https://oldschool.runescape.wiki/w/Special:Lookup?type=item&id=1351&name=Bronze+axe");
assert.equal(pageUrl("<col=ff981f>Strength</col>"), "https://oldschool.runescape.wiki/w/Strength");
assert.equal(pageUrl("Noxious Foe"), "https://oldschool.runescape.wiki/w/Noxious_Foe");
assert.equal(searchUrl("dragon scimitar"), "https://oldschool.runescape.wiki/?search=dragon+scimitar");

// --- A game client, as far as the plugin reads it --------------------------------------------------
const items: Record<number, any> = {
    0: { name: "Dwarf remains" },
    1351: { name: "Bronze axe" },
    1352: { name: "Bronze axe", noteTemplate: 799, note: 1351 },
    6512: { name: "null" },
};
const widgets = new Map<number, any>();
/** A component, or a child a script made in one. */
const component = (group: number, fileId: number, parent: number, extra: object) => {
    const w = { uid: (group << 16) | fileId, parentUid: (group << 16) | parent, groupId: group, fileId, childIndex: -1, itemId: -1, x: 0, y: 0, width: 40, height: 20, ...extra };
    widgets.set(w.uid, w);
    return w;
};
const childOf = (parent: any, childIndex: number, extra: object) => {
    const w = { uid: (parent.groupId << 16) | (0x8000 + parent.fileId * 64 + childIndex), parentUid: parent.uid, groupId: parent.groupId, fileId: -1, childIndex,
        itemId: -1, x: 0, y: 0, width: 40, height: 20, ...extra };
    (parent.children ??= [])[childIndex] = w;
    widgets.set(w.uid, w);
    return w;
};
const STRENGTH = ["View <col=ff981f>Strength</col> guide"];
const strength = component(320, 2, 0, { actions: STRENGTH });
const statsButton = component(320, 40, 3, { actions: STRENGTH });
const taskList = component(715, 9, 0, {});
const task = childOf(taskList, 0, { opBase: "<col=ff981f>Noxious\u00a0Foe</col>", actions: ["", "Open"] });
const taskFilter = childOf(component(715, 20, 0, {}), 0, { opBase: "Tier", actions: ["Open"] });
const backpack = component(149, 0, 1, {});
const item = (slot: number, itemId: number, name: string) => childOf(backpack, slot, { itemId, opBase: name, actions: ["Use", "Drop"] });
const notedAxe = item(0, 1352, "Bronze axe");
const remains = item(1, 0, "Dwarf remains");
const toggle = component(116, 3, 0, { actions: ["Toggle"] });
const client: any = {
    objTypeLoader: { load: (id: number) => items[id] },
    npcEcs: {
        getEcsIdForServer: (sid: number) => (sid === 12 ? 4 : undefined),
        getNpcTypeId: () => 3106,
        getWorldX: () => 3211 << 7,
        getWorldY: () => 3227 << 7,
    },
    npcTypeLoader: { load: () => ({ id: 3106, name: "Man" }) },
    locTypeLoader: {
        load: (id: number) => (id === 10778
            ? { id: 10778, name: "null", transforms: [1124], transform: () => ({ id: 1124, name: "Bush" }) }
            : undefined),
    },
    playerEcs: { getIndexForServerId: () => 0, getLevel: () => 0 },
    controlledPlayerServerId: 1,
    widgetManager: {
        getWidgetFlags: () => ~1,
        getWidgetOpMask: () => -1,
        findComponentChild: () => undefined,
        getWidgetByUid: (uid: number) => widgets.get(uid),
    },
};
const opened: string[] = [];
let searches = 0;
const chatbox: any = {
    openTextInput: (prompt: string) => {
        assert.equal(prompt, "OSRS Wiki Search");
        const input: any = { done: undefined as undefined | ((v: string) => void) };
        input.onDone = (fn: (v: string) => void) => { input.done = fn; return input; };
        input.build = () => { searches++; input.done("abyssal whip"); return input; };
        return input;
    },
};
const plugin = new WikiPlugin(client, chatbox);
plugin.browse = (url) => opened.push(url);
void plugin.start();
const bus = new EventBus();
client.runeLite = { menus: new MenuEventSource(client, bus) };
setMenuEventHooks(client.runeLite.menus);
bus.register(plugin);

const selectWiki = () => {
    ClientState.isSpellSelected = true;
    ClientState.selectedSpellWidget = WIKI_ICONS[0];
    ClientState.selectedSpellSourceWidget = { uid: WIKI_ICONS[0] };
    ClientState.selectedSpellTargetMask = ~0;
    ClientState.selectedSpellActionName = "Lookup-entity";
    ClientState.selectedSpellName = "<col=ff9040>Wiki</col>";
};
/** A click without a menu row. True when nothing of it reaches the game. */
const click = (opcode: number, extra: Partial<{ param0: number; param1: number; itemId: number; option: string }> = {}) => {
    let sent = false;
    dispatchMenuAction({ param0: 0, param1: 0, opcode, identifier: 0, itemId: -1, option: "", target: "", screenX: 0, screenY: 0, ...extra }, () => { sent = true; });
    return !sent;
};
/** An element's menu as the client builds it, opened with a right click. */
const open = (widget: any) => openPluginMenu(widgetEntriesToSimple(
    deriveMenuEntriesForWidget(widget, false, client.widgetManager.getWidgetFlags, client.widgetManager.getWidgetByUid, client.widgetManager.getWidgetOpMask, "opening") as any,
    { ui: {}, chosenWidget: widget, scheduleRender() {} }));
/** Clicks a row. True when the game's own action ran. */
const press = (row: SimpleMenuEntry) => {
    let sent = false;
    clickMenuEntry(row, () => { sent = true; });
    return sent;
};

// --- World lookups, through the real menu: the scene's spell-target entries (as the world menu
// builds them while the button is selected), registered in a MenuState and invoked as a left
// click or a menu choice is. The click hook must look the target up itself: the entries' own
// handlers only run after the click hook, which consumes the click.
const unconsumed: MenuActionData[] = [];
// After the plugin: sees only what it lets through, and keeps it from the network in this test.
const spy = (action: MenuActionData) => (unconsumed.push(action), true);
menuClickListeners.add(spy);
const spell = { spellId: 0, spellName: "<col=ff9040>Wiki</col>", spellLevel: 0, runes: null };
const state = new MenuState();
const invokeWorld = (entry: any): MenuActionData => {
    selectWiki();
    unconsumed.length = 0;
    const [simple] = worldEntriesToSimple([entry], { menuState: state, registerWithState: true });
    const index = simple.menuStateIndex!;
    const recorded = { opcode: state.opcodes[index], identifier: state.identifiers[index] } as MenuActionData;
    state.invoke(index, 0, 0);
    return recorded;
};
assert.equal(plugin.isWikiSelected(), false);
selectWiki();
assert.ok(plugin.isWikiSelected());
ClientState.baseX = 3168;
ClientState.baseY = 3168;

let row = invokeWorld({ option: "Lookup-entity", targetName: "<col=ff9040>Wiki</col> -> Man", targetType: MenuTargetType.NPC,
    targetId: 3106, npcServerId: 12, mapX: 43, mapY: 59, spellCast: { ...spell, npcServerId: 12 } });
assert.equal(row.opcode, 8, "WIDGET_TARGET_ON_NPC");
assert.equal(opened.pop(), "https://oldschool.runescape.wiki/w/Special:Lookup?type=npc&id=3106&name=Man&x=3211&y=3227&plane=0");
assert.deepEqual(unconsumed, [], "consumed: no target op to the server");
assert.equal(ClientState.isSpellSelected, false, "a lookup ends the selection");

row = invokeWorld({ option: "Lookup-entity", targetName: "<col=ff9040>Wiki</col> -> Bush", targetType: MenuTargetType.LOC,
    targetId: 10778, mapX: 55, mapY: 49, spellCast: { ...spell, mapX: 55, mapY: 49 } });
assert.equal(row.opcode, 2, "WIDGET_TARGET_ON_GAME_OBJECT");
assert.equal(opened.pop(), "https://oldschool.runescape.wiki/w/Special:Lookup?type=object&id=1124&name=Bush&x=3223&y=3217&plane=0",
    "the object's impostor, at its world tile (scene base + local)");
assert.deepEqual(unconsumed, []);

row = invokeWorld({ option: "Lookup-entity", targetName: "<col=ff9040>Wiki</col> -> Bronze axe", targetType: MenuTargetType.OBJ,
    targetId: 1352, mapX: 55, mapY: 50, spellCast: { ...spell, mapX: 55, mapY: 50 } });
assert.equal(row.opcode, 17, "WIDGET_TARGET_ON_GROUND_ITEM");
assert.equal(opened.pop(), "https://oldschool.runescape.wiki/w/Special:Lookup?type=item&id=1351&name=Bronze+axe",
    "a noted ground item is looked up as its item");
assert.deepEqual(unconsumed, []);
assert.equal(opened.length, 0, "one page per click");

// Without the button selected the same row is the game's (the spy sees it).
ClientState.isSpellSelected = false;
const [walk] = worldEntriesToSimple([{ option: "Walk here", targetType: MenuTargetType.NONE, mapX: 55, mapY: 49 } as any],
    { menuState: state, registerWithState: true });
state.invoke(walk.menuStateIndex!, 0, 0);
assert.equal(unconsumed.length, 1, "not consumed");
assert.equal(opened.length, 0);
menuClickListeners.delete(spy);

// --- Interface items: the selection's target op on an item ---------------------------------------
for (const [widget, page] of [[notedAxe, "id=1351&name=Bronze+axe"], [remains, "id=0&name=Dwarf+remains"]] as const) {
    selectWiki();
    const rows = open(widget);
    assert.deepEqual(rows.map((e) => e.option), ["Lookup-entity", "Cancel"]);
    assert.equal(press(rows[0]), false, "nothing goes to the server");
    assert.equal(opened.pop(), `https://oldschool.runescape.wiki/w/Special:Lookup?type=item&${page}`);
    assert.equal(ClientState.isSpellSelected, false);
}
// Another spell on the item is the game's.
selectWiki();
ClientState.selectedSpellWidget = 218 << 16;
ClientState.selectedSpellSourceWidget = { uid: 218 << 16 };
assert.equal(press(open(notedAxe)[0]), true);
assert.equal(opened.length, 0);
// The same click without a menu row.
selectWiki();
assert.equal(click(25, { param1: 149 << 16, itemId: 1352 }), true, "consumed: nothing goes to the server");
assert.equal(opened.pop(), "https://oldschool.runescape.wiki/w/Special:Lookup?type=item&id=1351&name=Bronze+axe");
selectWiki();
assert.equal(click(25, { param1: 149 << 16, itemId: 0 }), true, "id 0 is an item: Dwarf remains");
assert.equal(opened.pop(), "https://oldschool.runescape.wiki/w/Special:Lookup?type=item&id=0&name=Dwarf+remains");
selectWiki();
assert.equal(click(25, { param1: 149 << 16 }), false, "-1: not an item's target op");
selectWiki();
assert.equal(click(25, { param1: 149 << 16, itemId: 6512 }), true);
assert.equal(opened.length, 0, "a UI dummy item without a name opens nothing");
selectWiki();
assert.equal(click(25, { param1: WIKI_ICONS[0] }), false, "clicking the button again is the game's (deselect)");
assert.equal(click(58, { param1: WIKI_ICONS[0] }), false);
assert.equal(click(8, { param0: 12 }), true, "any other target click while selected stays off the server");
ClientState.isSpellSelected = false;
assert.equal(click(25, { param1: 149 << 16, itemId: 1351 }), false, "nothing selected: not the wiki's");

// --- The button's Search op -----------------------------------------------------------------------
assert.equal(click(57, { param1: WIKI_ICONS[1], option: "Search" }), true);
assert.equal(searches, 1);
assert.equal(opened.pop(), "https://oldschool.runescape.wiki/?search=abyssal+whip");
assert.equal(click(57, { param1: 123, option: "Search" }), false, "another widget's Search");

// --- Skill guides and combat achievement tasks get a Wiki option ---------------------------------
const names = (rows: SimpleMenuEntry[]) => rows.map((e) => e.option.replace(/<[^>]+>/g, ""));
const stats = open(strength);
assert.deepEqual(names(stats), ["View Strength guide", "Wiki", "Cancel"], "under the skill's own option, which stays the left click");
assert.equal(stats[1].target, "<col=ff981f>Strength</col>");
press(stats[1]);
assert.equal(opened.pop(), "https://oldschool.runescape.wiki/w/Strength");
assert.equal(press(stats[0]), true, "the guide still opens");
const tasks = open(task);
assert.deepEqual(names(tasks), ["Open", "Wiki", "Cancel"]);
press(tasks[1]);
assert.equal(opened.pop(), "https://oldschool.runescape.wiki/w/Noxious_Foe");
for (const other of [toggle, statsButton, taskFilter]) assert.ok(!names(open(other)).includes("Wiki"), `${other.uid}`);
assert.equal(opened.length, 0);

// --- Show wiki button: the game's button is hidden while it is off -------------------------------
const icon: any = { uid: WIKI_ICONS[0], hidden: false, isHidden: false };
widgets.set(WIKI_ICONS[0], icon);
client.widgetManager.invalidateWidgetRender = () => {};
client.widgetManager.invalidateWidget = () => {};
const config = inject(ConfigManager);
config.setConfigValue(WikiConfig, "showWikiMinimapButton", false);
plugin.onConfigChanged({ getGroup: () => "wiki" } as any);
assert.equal(icon.hidden, true);
config.setConfigValue(WikiConfig, "showWikiMinimapButton", true);
plugin.onConfigChanged({ getGroup: () => "wiki" } as any);
assert.equal(icon.hidden, false);
// The game's script shows its button again, here while the setting is off.
config.setConfigValue(WikiConfig, "showWikiMinimapButton", false);
bus.post(new ScriptPostFired(1));
assert.equal(icon.hidden, false);
bus.post(new ScriptPostFired(3306));
assert.equal(icon.hidden, true);
config.setConfigValue(WikiConfig, "showWikiMinimapButton", true);
bus.post(new ScriptPostFired(3306));

bus.unregister(plugin);
void plugin.stop();
selectWiki();
assert.equal(click(25, { param1: 149 << 16, itemId: 1351 }), false, "stopped: the game's again");
ClientState.isSpellSelected = false;

console.log("Wiki plugin tests passed");

{
    const calls: unknown[][] = [];
    const open = (...args: any[]) => { calls.push(args); };
    assert.equal(openClientUrl("https://oldschool.runescape.wiki/w/Special:Lookup?type=quest&id=16", true, open), true);
    assert.equal(openClientUrl("https://secure.runescape.com/", false, open), true);
    assert.equal(calls[0][1], "_blank");
    assert.equal(calls[1][1], "_self");
    assert.ok(calls.every(call => call[2] === "noopener,noreferrer"));
    for (const url of ["javascript:alert(1)", "data:text/html,test", "/relative", "invalid"]) assert.equal(openClientUrl(url, true, open), false);
    assert.equal(calls.length, 2, "invalid links never reach the browser");
}
