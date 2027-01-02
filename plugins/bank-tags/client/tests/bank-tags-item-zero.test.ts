// Item id 0 (Dwarf remains) is an item in the bank like any other: it gets Edit-tags.
import assert from "node:assert/strict";
import { test } from "node:test";

import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { inject } from "@runelite/client/plugins/PluginInjector";
import type { BankTagsClient } from "../game/plugins/banktags/bankClient";
import { Bankmain } from "../game/plugins/banktags/bankmain";
import { BankTagsPlugin } from "../game/plugins/banktags/BankTagsPlugin";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import type { SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { clickMenuEntry, setMenuEventHooks } from "../ui/menu/menuEvents";
import { applyMenuTransform } from "../ui/menu/menuTransforms";

test("Edit-tags on item id 0 keeps its tags, variation tags too", () => {
    const config = inject(ConfigManager);
    const client = {
        widgets: undefined,
        canonicalize: (id: number) => id,
        getItemDefinition: () => ({ name: "Dwarf remains" }),
        getItemContainer: () => undefined,
    } as unknown as BankTagsClient;
    let value = "";
    let done: (text: string) => void = () => {};
    const input: any = {
        addCharValidator: () => input,
        value: (text: string) => ((value = text), input),
        onDone: (callback: (text: string) => void) => ((done = callback), input),
        build: () => input,
    };
    const chatbox: any = { openTextInput: () => input };
    const osrsClient: any = {};
    const bus = new EventBus();
    osrsClient.runeLite = { menus: new MenuEventSource(osrsClient, bus) };
    setMenuEventHooks(osrsClient.runeLite.menus);
    bus.register(new BankTagsPlugin(undefined, { client, configManager: config, chatboxPanelManager: chatbox, runeLite: new ClientImpl(osrsClient) }));
    const menu = (itemId: number) => applyMenuTransform(
        [{ option: "Withdraw-1" }, { option: "Examine" }, { option: "Cancel" }] as SimpleMenuEntry[],
        { surface: "widget", menu: true, widgetId: Bankmain.ITEMS, childIndex: 0, itemId },
    );

    assert.deepEqual(menu(-1).map((e) => e.option), ["Withdraw-1", "Examine", "Cancel"], "-1 is no item");
    assert.deepEqual(menu(0).map((e) => e.option), ["Withdraw-1", "Edit-tags", "Examine", "Cancel"]);
    clickMenuEntry(menu(0)[1], () => {});
    done("quest, junk*");
    assert.equal(config.getConfiguration("banktags", "item_0"), "quest,junk");
    assert.equal(menu(0)[1].option, "Edit-tags (2)");
    clickMenuEntry(menu(0)[1], () => {});
    assert.equal(value, "quest,junk", "each tag once");
    done(value);
    assert.equal(config.getConfiguration("banktags", "item_0"), "quest,junk");
    clickMenuEntry(menu(0)[1], () => {});
    done("");
    assert.equal(config.getConfiguration("banktags", "item_0"), undefined, "emptying the box clears them");
});
