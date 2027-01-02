import assert from "node:assert/strict";

import { ClientThread } from "@runelite/client/callback/ClientThread";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { getVariations, mapVariation } from "@runelite/client/game/ItemVariationMapping";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { sha256Hex } from "../common/utils/sha256";
import type { BankTagsClient } from "../game/plugins/banktags/bankClient";
import { Bankmain, ScriptID } from "../game/plugins/banktags/bankmain";
import { BankTagsPlugin } from "../game/plugins/banktags/BankTagsPlugin";
import { Layout } from "../game/plugins/banktags/tabs/Layout";
import { TabManager } from "../game/plugins/banktags/tabs/TabManager";
import { TagManager } from "../game/plugins/banktags/TagManager";
import { createScriptEvent, ExecutionState } from "../rs/cs2/Cs2Vm";
import { assembleRs2asm } from "../rs/cs2/rs2asm";
import { RUNELITE_BANK_SCRIPTS } from "../rs/cs2/runelite/bankScripts";
import { Opcodes } from "../rs/cs2/Opcodes";
import { Inventory } from "../rs/inventory/Inventory";
import { MenuOptionClicked, ScriptPostFired, WidgetClosed, WidgetDrag } from "@runelite/api/events";
import { MenuAction } from "@runelite/api/MenuAction";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { bindScriptEvents } from "../runelite/impl/ScriptEventSource";
import { shouldLeftClickOpenMenu, type SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { clickMenuEntry, setMenuEventHooks } from "../ui/menu/menuEvents";
import { applyMenuTransform } from "../ui/menu/menuTransforms";
import { createCacheVm } from "../scripts/cache/cs2-sweep";

const config = inject(ConfigManager);
const clearConfig = () => {
    for (const key of config.getConfigurationKeys("banktags.")) config.unsetConfiguration("banktags", key.slice("banktags.".length));
};
clearConfig();

// --- SHA-256 and the assembler ---------------------------------------------------------------

assert.equal(sha256Hex(new Uint8Array(0)), "E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855");
assert.equal(sha256Hex(new TextEncoder().encode("abc")), "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD");

const tiny = assembleRs2asm(`.id 9000
.int_arg_count 1
.obj_arg_count 0
   iload 0 ; the arg
   iconst 2
   if_icmpgt BIG
   sconst "small; still a string"
   return
BIG:
   istore 3
   return`);
assert.equal(tiny.id, 9000);
assert.deepEqual([...tiny.instructions], [Opcodes.ILOAD, Opcodes.ICONST, Opcodes.IF_ICMPGT, Opcodes.SCONST, Opcodes.RETURN, Opcodes.ISTORE, Opcodes.RETURN]);
assert.equal(tiny.intOperands[2], 2, "a jump's offset is target - pc - 1");
assert.equal(tiny.stringOperands[3], "small; still a string", "a ; inside a string isn't a comment");
assert.equal(tiny.localIntCount, 4, "locals: the highest index used, plus one");

// --- The cache's bank scripts are RuneLite's, so RuneLite's patches replace them ----------------

const { vm, scripts, cache } = createCacheVm();
for (const patch of RUNELITE_BANK_SCRIPTS) {
    const script = scripts.load(patch.id)!;
    assert.ok(script.stringOperands.includes(patch.id === 279 ? "bankSearchFilter" : patch.id === 276 ? "getSearchingTagTab" : "setSearchBankInputText"),
        `script ${patch.id} is RuneLite's ${patch.name}`);
}
void cache;

// --- Item variations ---------------------------------------------------------------------------

assert.equal(mapVariation(4151), 4151, "an abyssal whip is its own base");
const dragonScimitar = getVariations(mapVariation(20000));
assert.ok(dragonScimitar.length >= 1);

// --- TagManager and TabManager -----------------------------------------------------------------

const noted = (id: number) => (id === 4152 ? 4151 : id); // a noted whip is the whip
const tags = new TagManager(config, noted);
tags.addTag(4152, "Melee", false);
assert.equal(config.getConfiguration("banktags", "item_4151"), "melee", "stored under the canonical item, standardized");
tags.addTag(4151, "slayer", false);
assert.deepEqual([...tags.getTags(4151, false)], ["melee", "slayer"]);
assert.ok(tags.findTag(4151, "sla"), "a search matches a tag's start");
assert.ok(!tags.findTag(4151, "ayer"));
tags.addTag(4151, "whips", true);
assert.equal(config.getConfiguration("banktags", `item_-${mapVariation(4151)}`), "whips", "a variation tag is under the negated base id");
// As in RuneLite: the variation key's id reads the item's own tags as well.
assert.deepEqual(tags.getItemsForTag("melee"), [4151, -4151]);
tags.renameTag("slayer", "task");
assert.deepEqual([...tags.getTags(4151, false)], ["melee", "task"]);
tags.removeTag("task");
assert.deepEqual([...tags.getTags(4151, false)], ["melee"]);
tags.setHidden("melee", true);
assert.ok(tags.isHidden("Melee"));
tags.setHidden("melee", false);
clearConfig();

const tabs = new TabManager(config);
for (const name of ["a", "b", "c"]) tabs.add(tabs.load(name));
assert.equal(tabs.find("A")?.iconItemId, 952, "a new tab's icon is a spade");
tabs.insert("c", "a");
assert.deepEqual(tabs.tabs.map((t) => t.tag), ["c", "a", "b"], "insert: moved before the destination");
tabs.swap("c", "b");
assert.deepEqual(tabs.tabs.map((t) => t.tag), ["b", "a", "c"]);
tabs.save();
assert.equal(config.getConfiguration("banktags", "tagtabs"), "b,a,c");
assert.equal(config.getConfiguration("banktags", "icon_a"), "952");
clearConfig();

// --- Layout ------------------------------------------------------------------------------------

const l = new Layout("t", [1, 2, -1, 3]);
l.insert(0, 3);
assert.deepEqual(l.getLayout(), [-1, 2, 3, 1], "insert towards the end shifts down to the blank slot");
l.insert(3, 0);
assert.deepEqual(l.getLayout(), [1, 2, 3, -1]);
l.addItemAfter(9, 1);
assert.deepEqual(l.getLayout(), [1, 2, 3, 9]);
l.addItemAfter(8, 2);
assert.deepEqual(l.getLayout(), [1, 2, 3, 9, 8], "no blank slot: the layout grows");
assert.equal(l.lastItemIndex(), 4);

// --- The plugin against the real bank interface -------------------------------------------------

const manager = vm.context.widgetManager;
const bank = new Inventory(1410);
const WHIP = 4151, PLATEBODY = 1127, PLATELEGS = 1079, SHARK = 385, COINS = 995;
[COINS, WHIP, PLATEBODY, PLATELEGS, SHARK].forEach((id, slot) => bank.setSlot(slot, id, id === COINS ? 1000 : 1));
const inventory = new Inventory(28);
inventory.setSlot(0, SHARK, 1);
vm.context.inventories = new Map([[95, bank], [93, inventory], [94, new Inventory(14)]]);
manager.rootInterface = 161;
manager.onLoadListener = (_id: number, widget: any) => vm.runScriptEvent(createScriptEvent({ args: widget.onLoad, widget }), 2000000);
manager.onLoadInvoker = (widget: any) => vm.invokeEventHandler(widget, "onLoad");

const objs = vm.context.objTypeLoader;
const messages: string[] = [];
let dragged: any, draggedOn: any;
const client: BankTagsClient = {
    widgets: manager,
    vm,
    getWidget: (id) => manager.getWidgetByUid(id),
    getItemDefinition: (id) => objs.load(id),
    canonicalize: (id) => id,
    getItemCount: () => objs.getCount(),
    getItemContainer: (id) => vm.context.inventories.get(id),
    getVarbitValue: (id) => vm.context.varManager.getVarbit(id),
    setVarbit: (id, v) => vm.context.varManager.setVarbit(id, v),
    getVarpValue: (id) => vm.context.varManager.getVarp(id),
    getVarcStrValue: (id) => String(vm.context.varManager.getVarcString(id) ?? ""),
    setVarcIntValue: (id, v) => vm.context.varManager.setVarcInt(id, v),
    setVarcStrValue: (id, v) => vm.context.varManager.setVarcString(id, v),
    getEnumIntValue: () => -1,
    runScript: (id, ...args) => {
        assert.notEqual(vm.executionState, ExecutionState.RUNNING, "never from inside a script");
        vm.run(vm.context.loadScript(id), args.filter((a): a is number => typeof a === "number"), []);
    },
    runListener: (widget, event) => {
        if (event === "onLoad") bankBuilds++;
        return vm.invokeEventHandler(widget, event);
    },
    isShiftPressed: () => false,
    playSoundEffect: () => {},
    sendChatMessage: (m) => messages.push(m),
    getDraggedWidget: () => dragged,
    getDraggedOnWidget: () => draggedOn,
    setDraggedOnWidget: () => {},
};
let bankBuilds = 0;
const prompts: { title: string; onDone?: (v: string) => void }[] = [];
let openInput: object | undefined;
const chatbox: any = {
    openTextInput(title: string) {
        const p: (typeof prompts)[number] = { title };
        const b: any = { addCharValidator: () => b, value: () => b, onDone: (f: any) => ((p.onDone = f), b), build: () => (prompts.push(p), b) };
        return b;
    },
    openTextMenuInput: () => {
        const b: any = { option: () => b, onClose: () => b, build: () => b };
        return b;
    },
    getCurrentInput: () => openInput,
    close: () => (openInput = undefined),
};

// The client's own event sources, around the real script VM and bank interface.
const bus = new EventBus();
bindScriptEvents(vm, () => manager, bus);
/** The widget actions the game would run. */
const ran: any[] = [];
const mouse = { clickMode2: 1 };
const osrsClient: any = { cs2Vm: vm, widgetManager: manager, objTypeLoader: objs, inputManager: mouse, handleWidgetAction: (action: any) => ran.push(action) };
const menus = new MenuEventSource(osrsClient, bus);
osrsClient.runeLite = { menus };
setMenuEventHooks(menus);
const menuOf = (widget: any, ...options: string[]): SimpleMenuEntry[] => applyMenuTransform(
    [...options.map((option, i) => ({ option, target: "x", opIndex: i + 1, opcode: MenuAction.CC_OP })), { option: "Cancel", target: "" }] as SimpleMenuEntry[],
    { surface: "widget", menu: true, widgetId: widget.uid, childIndex: widget.childIndex ?? -1, itemId: widget.itemId ?? -1 },
);
const names = (menu: SimpleMenuEntry[]) => menu.map((entry) => entry.option);
/** A click on a row. True when it is left to the game as it was. */
const click = (entry: SimpleMenuEntry): boolean => {
    let isGames = false;
    clickMenuEntry(entry, () => (isGames = true));
    return isGames;
};

const plugin = new BankTagsPlugin(undefined, { client, configManager: config, chatboxPanelManager: chatbox, runeLite: new ClientImpl(osrsClient) });
/** As PluginManager: a plugin hears events once it has started, and no more when it stops. */
const turnOn = async () => {
    await plugin.start();
    bus.register(plugin);
    inject(ClientThread).runInvokes();
};
const turnOff = async () => {
    bus.unregister(plugin);
    await plugin.stop();
};

async function main(): Promise<void> {
    await turnOn();
    for (const root of manager.getAllGroupRoots(12)) manager.triggerOnLoad(root);
    const items = manager.getWidgetByUid(Bankmain.ITEMS)!;
    const build = () => vm.invokeEventHandler(items, "onInvTransmit");
    build();
    const shown = () =>
        (items.children ?? [])
            .filter((c: any) => c && !c.hidden && c.itemId > 0 && c.itemId !== 6512)
            .map((c: any) => [c.childIndex, c.itemId, c.rawX, c.rawY]);
    assert.deepEqual(shown().map(([, id]) => id), [COINS, WHIP, PLATEBODY, PLATELEGS, SHARK], "untagged: the whole bank");

    // The bank draws its own tabs again: the tag tabs find their place again.
    const [scroll] = manager.getWidgetByUid(Bankmain.ITEMS_CONTAINER)!.children!;
    const { rawY } = scroll;
    scroll.rawY = -1;
    bus.post(new ScriptPostFired(ScriptID.BANKMAIN_POPUP_TAB_DRAW));
    assert.equal(scroll.rawY, rawY);

    // The tab layer: scroll, up, down and new-tab buttons in the item container.
    const container = manager.getWidgetByUid(Bankmain.ITEMS_CONTAINER)!;
    assert.equal(container.children!.length, 4);
    assert.equal(container.children![3].spriteId, -205, "the new-tab button is RuneLite's sprite");

    // Edit-tags just above Examine, then tagging two items.
    const bankItemMenu = (slot: number) => menuOf(items.children![slot]!, "Withdraw-1", "Examine");
    let menu = bankItemMenu(1);
    assert.deepEqual(names(menu), ["Withdraw-1", "Edit-tags", "Examine", "Cancel"]);
    assert.equal(menu[1].target, "x", "with the item's name");
    // A menu without Examine: the option goes where it would be.
    assert.deepEqual(names(menuOf(items.children![1]!, "Withdraw-1", "Placeholder")), ["Withdraw-1", "Placeholder", "Edit-tags", "Cancel"]);
    assert.deepEqual(names(menuOf({ ...items.children![10]!, itemId: -1 }, "Withdraw-1", "Examine")), ["Withdraw-1", "Examine", "Cancel"], "an empty slot is no item");
    assert.deepEqual(names(menuOf({ uid: 149 << 16, childIndex: 1, itemId: WHIP }, "Wield", "Examine")), ["Wield", "Examine", "Cancel"], "only in the bank");
    assert.equal(click(menu[1]), false, "the game does nothing for it");
    assert.equal(prompts.at(-1)!.title, "Abyssal whip tags:<br>(append * for variation tag)");
    prompts.pop()!.onDone!("melee, slayer*");
    assert.equal(config.getConfiguration("banktags", "item_4151"), "melee");
    assert.equal(config.getConfiguration("banktags", `item_-${mapVariation(WHIP)}`), "slayer");
    plugin.tagManager.addTag(PLATEBODY, "melee", false);
    assert.equal(bankItemMenu(1)[1].option, "Edit-tags (2)");

    // A tag: search shows only tagged items, even ones whose names match.
    plugin.tagManager.addTag(SHARK, "food", false);
    vm.context.varManager.setVarcString(359, "tag:melee");
    // bankmain_filteritem, as the build calls it while searching.
    const filter = (item: number, search: string) => {
        vm.run(vm.context.loadScript(279), [item, 1], [search]);
        return vm.intStack[0];
    };
    assert.equal(filter(WHIP, "tag:melee"), 1);
    assert.equal(filter(SHARK, "tag:melee"), 0);
    assert.equal(filter(SHARK, "foo"), 1, "a plain search matches a tag too");
    assert.equal(filter(SHARK, "shark"), 1, "and names, as before");

    // Opening a tag tab: only its items.
    plugin.tabManager.add(plugin.tabManager.load("melee"));
    plugin.tabManager.save();
    plugin.openBankTag("melee");
    build();
    assert.deepEqual(shown().map(([, id]) => id), [WHIP, PLATEBODY], "the melee tab");
    assert.equal(manager.getWidgetByUid(Bankmain.TITLE)!.text, "Tag tab <col=ff0000>melee</col>");
    const tabWidgets = container.children!.slice(4);
    assert.equal(tabWidgets.length, 2, "the melee tab: background and icon");
    assert.equal(tabWidgets[0].spriteId, -202, "the open tab's background is the active one");

    // Remove-tag on an item in the tab.
    menu = bankItemMenu(shown()[0][0] as number);
    assert.deepEqual(names(menu), ["Withdraw-1", "Edit-tags (2)", "Remove-tag (melee)", "Examine", "Cancel"]);

    // The deposit buttons tag what they would deposit, with the open tag or one that is asked for.
    menu = menuOf(manager.getWidgetByUid(Bankmain.DEPOSITINV)!, "Deposit inventory");
    assert.deepEqual(names(menu), ["Deposit inventory", "Tag-inventory", "Tag-inventory", "Cancel"], "the deposit stays the left click");
    assert.deepEqual(menu.slice(1, 3).map((e) => e.target), ["<col=ff9040>melee</col>", "x"]);
    assert.deepEqual(names(menuOf(manager.getWidgetByUid(Bankmain.DEPOSITWORN)!, "Deposit worn items")),
        ["Deposit worn items", "Tag-equipment", "Tag-equipment", "Cancel"]);
    click(menu[1]);
    assert.ok(plugin.tagManager.findTag(SHARK, "melee"), "the inventory's shark");
    plugin.tagManager.removeTag(SHARK, "melee");

    // An item dragged onto a tag tab is tagged once the button is let go.
    plugin.closeBankTag();
    build();
    dragged = items.children![4];
    draggedOn = container.children![5];
    bus.post(new WidgetDrag());
    assert.ok(!plugin.tagManager.findTag(SHARK, "melee"), "still held");
    // Let go, or ended by the right button.
    for (const button of [0, 2]) {
        plugin.tagManager.removeTag(SHARK, "melee");
        mouse.clickMode2 = button;
        bus.post(new WidgetDrag());
        assert.ok(plugin.tagManager.findTag(SHARK, "melee"), `button ${button}`);
    }
    dragged = draggedOn = undefined;
    plugin.tagManager.removeTag(SHARK, "melee");

    // A layout: items where it puts them, whatever their bank order.
    const layout = new Layout("melee");
    layout.setItemAtPos(PLATEBODY, 0);
    layout.setItemAtPos(WHIP, 9);
    layout.setItemAtPos(PLATELEGS, 2); // tagged nowhere and not in the tab: a placeholder
    plugin.layoutManager.saveLayout(layout);
    plugin.openBankTag("melee");
    build();
    const laidOut = shown();
    const at = (id: number) => laidOut.find(([, item]) => item === id);
    assert.deepEqual(at(PLATEBODY)!.slice(0, 1), [0]);
    assert.deepEqual(at(WHIP)!.slice(0, 1), [9]);
    assert.deepEqual(at(WHIP)!.slice(2), [51 + 1 * 48, 36], "slot 9: second row, second column");
    assert.equal(items.children![2]!.itemId, PLATELEGS, "the bank has it, so it's drawn from the bank");

    // A layout placeholder's Duplicate/Remove are handled here, and a left click on one opens its menu.
    const placeholderSlot = 2;
    const placeholder = { ...items.children![placeholderSlot]!, itemId: PLATELEGS };
    const placeholderMenu = menuOf(placeholder, "Duplicate-item", "Remove-layout");
    assert.deepEqual(names(placeholderMenu), ["Duplicate-item", "Remove-layout", "Cancel"], "nothing added to a placeholder");
    assert.ok(shouldLeftClickOpenMenu(placeholderMenu, false), "right-click only: a left click opens the menu");
    const laidOutAt = () => plugin.layoutManager.loadLayout("melee")!.getLayout().flatMap((id, slot) => (id === PLATELEGS ? [slot] : []));
    assert.equal(click(placeholderMenu[0]), false, "never the game's");
    assert.deepEqual(laidOutAt(), [2, 3], "a copy in the next free slot");
    assert.equal(click(menuOf({ ...placeholder, childIndex: 3 }, "Duplicate-item", "Remove-layout")[1]), false);
    assert.deepEqual(laidOutAt(), [2]);
    assert.deepEqual(ran, []);
    build();

    // "Auto layout" goes just under a laid-out tab's "Disable layout".
    assert.deepEqual(names(menuOf(container.children![5]!, "View tag tab", "Disable layout", "Delete tag tab")).filter((option) => !option.startsWith("Auto layout: ")),
        ["View tag tab", "Disable layout", "Delete tag tab", "Cancel"]);
    assert.ok(names(menuOf(container.children![5]!, "View tag tab", "Disable layout", "Delete tag tab"))[2].startsWith("Auto layout: "));

    assert.ok((items.children![0] as any).jsListeners?.onDragComplete, "a laid-out item's drag rearranges the layout");

    // A withdraw from a laid-out slot goes to the item's real bank slot.
    openInput = {};
    assert.equal(click(menuOf(items.children![9]!, "Withdraw-1", "Examine")[0]), false);
    assert.deepEqual(ran.map(({ option, slot, itemId, opIndex }) => [option, slot, itemId, opIndex]), [["Withdraw-1", 1, WHIP, 1]], "the whip is in bank slot 1");
    assert.equal(openInput, undefined, "a click in the bank closes the chatbox input");
    assert.equal(click({ option: "Walk here", target: "", opcode: 23, param0: 1, param1: 1 } as SimpleMenuEntry), true, "other clicks are the game's");
    // An older client's calls to its own hooks of these names are ignored.
    const { warn } = console;
    console.warn = (...text) => assert.fail(text.join(" "));
    plugin.onMenuOptionClicked({ option: "View all items" } as any);
    plugin.onScriptPreFired(ScriptID.BANKMAIN_SEARCH_TOGGLE as any);
    console.warn = warn;
    assert.equal(plugin.tabInterface.getActiveTag(), "melee");

    // Export, then import into a fresh profile.
    const exported = plugin.tabInterface.exportTab(plugin.tabManager.find("melee")!);
    // -4151: the whip's variation key, which getItemsForTag lists (as RuneLite's does).
    assert.equal(exported, "banktags,1,melee,952,-4151,layout,0,1127,2,1079,9,4151");
    clearConfig();
    plugin.tabManager.clear();
    plugin.tabInterface.importFromClipboard(exported);
    assert.deepEqual(plugin.layoutManager.loadLayout("melee")!.getLayout().filter((id) => id !== -1), [PLATEBODY, PLATELEGS, WHIP]);
    assert.equal(messages.at(-1), "Tag tab 'melee' has been imported from your clipboard!");

    // A Grand Exchange search for tag:melee lists the tag's tradeable items.
    vm.context.varManager.setVarcString(359, "tag:melee");
    const itemSearch = () => [...vm.itemSearchListeners].some((listener: () => boolean) => listener());
    assert.equal(itemSearch(), true);
    assert.ok(vm.itemSearchResults.includes(WHIP) && vm.itemSearchResults.includes(PLATEBODY));
    assert.equal(vm.itemSearchCount, vm.itemSearchResults.length);
    vm.context.varManager.setVarcString(359, "whip");
    assert.equal(itemSearch(), false, "any other search is the game's");
    vm.context.varManager.setVarcString(359, "");

    // Another tab of the bank closes the tag.
    const seen: unknown[] = [];
    const unsubscribe = bus.subscribe(MenuOptionClicked, () => seen.push(plugin.tabInterface.getActiveTag()));
    click(menuOf(manager.getWidgetByUid(Bankmain.UNIVERSE)!, "View all items")[0]);
    unsubscribe();
    assert.deepEqual(seen, ["melee"], "after the other plugins saw the click");
    assert.equal(plugin.tabInterface.getActiveTag(), null);

    // Closing the tag: the whole bank again.
    plugin.closeBankTag();
    build();
    assert.equal(shown().length, 5);
    // The bank's own drag-complete script is back: the layout's listener is gone.
    assert.equal((items.children![0] as any).jsListeners?.onDragComplete, undefined);
    assert.ok((items.children![0] as any).eventHandlers?.onDragComplete);

    // Closing the bank closes the tag.
    plugin.openBankTag("melee");
    bus.post(new WidgetClosed(12, 0, false));
    assert.equal(plugin.tabInterface.getActiveTag(), "melee", "still loaded");
    bus.post(new WidgetClosed(12, 0, true));
    assert.equal(plugin.tabInterface.getActiveTag(), null);
    config.unsetConfiguration("banktags", "tab"); // or it opens again with the bank
    for (const root of manager.getAllGroupRoots(12)) manager.triggerOnLoad(root);
    build();

    await turnOff();
    assert.equal(container.children, null, "the tab layer is removed");
    assert.deepEqual(names(bankItemMenu(1)), ["Withdraw-1", "Examine", "Cancel"]);

    // On again with the bank open: the tabs are there at once.
    await turnOn();
    assert.ok(container.children!.length >= 4);
    await turnOff();

    // Off again before the next client tick: the bank is built once, for turning off.
    bankBuilds = 0;
    await plugin.start();
    await turnOff();
    inject(ClientThread).runInvokes();
    assert.equal(bankBuilds, 1);
    clearConfig();
    console.log("bank-tags tests passed");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
