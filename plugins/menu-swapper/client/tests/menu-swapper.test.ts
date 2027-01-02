import assert from "node:assert/strict";
import { test } from "node:test";
import { mapVariation } from "@runelite/client/game/ItemVariationMapping";
import { ClientState } from "../game/ClientState";
import { MenuEntrySwapperConfig } from "../game/plugins/menuswapper/MenuEntrySwapperConfig";
import { MenuSwapperPlugin, swapMessage } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import { javaHashCode, plainTargetName, SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK, withoutId } from "../game/plugins/menuswapper/menuSwaps";
import type { MenuSwap, MenuSwapperPluginConfig } from "../game/plugins/menuswapper/types";
import type { SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { click, find, leftClick, MenuFixture, options } from "./menuFixture";

const BANKER = 3010, GOBLIN = 655, WHIP = 4151, GLORY = 1712, GLORY_BASE = 1704;
const game = new MenuFixture();
let stored: Partial<MenuSwapperPluginConfig> = {};
const create = () => new MenuSwapperPlugin({ load: () => stored, save: (config) => (stored = config) }, game.client);

type Swaps = Record<string, MenuSwap>;
/** Runs with a started plugin that has these swaps. Its built-in Bank and Trade swaps are off unless asked for. */
async function withSwaps(swaps: Swaps, shiftSwaps: Swaps, run: (plugin: MenuSwapperPlugin) => void, builtIns = false): Promise<void> {
    stored = { swaps, shiftSwaps };
    const plugin = create();
    if (!builtIns) Object.assign((plugin as any).settings, { swapBank: () => false, swapTrade: () => false });
    await game.start(plugin);
    try {
        run(plugin);
    } finally {
        game.bus.unregister(plugin);
        await plugin.stop();
    }
}
const swap = (option: string, op?: number): MenuSwap => ({ option, name: "x", ...(op !== undefined && { op }) });

const banker = () => game.npc("Banker", BANKER, 1, ["Talk-to", null, "Bank", "Collect", null]);
const goblin = () => game.npc("Goblin", GOBLIN, 2, [null, "Attack", "Talk-to", null, null]);
const scene = () => game.world(banker(), goblin());
const plainMenu = ["Talk-to", "Bank", "Collect", "Attack", "Talk-to", "Walk here", "Examine", "Examine", "Cancel"];
const openScene = (rows: () => SimpleMenuEntry[] = scene) => game.shift(true, () => game.open(rows()));
const choices = (rows: SimpleMenuEntry[], label: string) => options(find(rows, label)!.subEntries);

test("without a swap the menu stays as it is", () => withSwaps({}, {}, () => {
    assert.deepEqual(options(scene()), plainMenu);
    assert.equal(leftClick(scene())!.option, "Talk-to");
}));

test("an NPC's saved option trades places with the top of the NPC options above it", async () => {
    await withSwaps({ [`npc:${BANKER}`]: swap("Bank", 2) }, {}, () => {
        assert.deepEqual(options(scene()).slice(0, 5), ["Bank", "Talk-to", "Collect", "Attack", "Talk-to"]);
        assert.equal(leftClick(scene())!.option, "Bank");
    });
    await withSwaps({ [`npc:${GOBLIN}`]: swap("Talk-to", 2) }, {}, () => {
        const rows = scene();
        assert.deepEqual(rows.slice(0, 5).map((row) => `${row.option} ${row.targetId}`),
            [`Talk-to ${GOBLIN}`, `Bank ${BANKER}`, `Collect ${BANKER}`, `Attack ${GOBLIN}`, `Talk-to ${BANKER}`]);
        assert.equal(leftClick(rows), rows[0]);
    });
});

test("a swap saved before ops were is found by its name, and a missing option changes nothing", async () => {
    await withSwaps({ [`npc:${BANKER}`]: swap("Collect") }, {}, () => assert.equal(scene()[0].option, "Collect"));
    await withSwaps({ [`npc:${BANKER}`]: swap("Pickpocket", 4) }, {}, () => assert.deepEqual(options(scene()), plainMenu));
});

test("of two options with one name, the saved op is the one", () => withSwaps({ [`npc:${BANKER}`]: swap("Trade", 2) }, {}, () => {
    assert.equal(game.world(game.npc("Banker", BANKER, 1, ["Talk-to", "Trade", "Trade"]))[0].actionIndex, 2);
}));

test("Shift + right-click adds both submenus below each target's Examine", () => withSwaps({}, {}, (plugin) => {
    assert.deepEqual(options(game.open(scene())), plainMenu, "not without Shift");
    const rows = openScene();
    assert.deepEqual(options(rows), [...plainMenu.slice(0, 7), SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK, "Examine", SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK, "Cancel"]);
    assert.equal(leftClick(rows)!.option, "Talk-to");
    assert.equal(rows[7].target, rows[0].target, "the target as the menu names it");
    // The option a click runs now isn't offered.
    assert.deepEqual(options(rows[7].subEntries), ["Bank", "Collect", "Walk here"]);
    // Attack is left to the game's own setting, and hides which option comes first.
    assert.deepEqual(options(rows[10].subEntries), ["Talk-to", "Walk here"]);

    game.messages.length = 0;
    click(rows[7].subEntries![0]);
    assert.deepEqual(stored.swaps, { [`npc:${BANKER}`]: { option: "Bank", name: "Banker", op: 2 } });
    assert.deepEqual(game.messages, ["The default left click option for 'Banker' has been set to 'Bank'."]);
    assert.equal(leftClick(scene())!.option, "Bank", "at once");

    // With a swap, its option is left out, the first one is back and Reset clears it.
    const saved = openScene();
    assert.deepEqual(choices(saved, SWAP_LEFT_CLICK), ["Talk-to", "Collect", "Walk here", "Reset"]);
    assert.deepEqual(choices(saved, SWAP_SHIFT_CLICK), ["Bank", "Collect", "Walk here"]);
    click(saved.find((row) => row.option === SWAP_LEFT_CLICK)!.subEntries![3]);
    assert.deepEqual(stored.swaps, {});
    click(openScene().find((row) => row.option === SWAP_SHIFT_CLICK)!.subEntries![2]);
    assert.deepEqual(stored.shiftSwaps, { [`npc:${BANKER}`]: { option: "Walk here", name: "Banker", op: -1 } });
    assert.ok(plugin.getState().version > 0);
}));

test("an NPC that can be attacked has no option to leave out, also when Attack isn't in the menu", () => withSwaps({}, {}, () => {
    const rows = openScene(() => game.world(game.npc("Guard", 3011, 3, ["Talk-to", "Trade"], ["Talk-to", "Trade", "Attack"])));
    assert.deepEqual(choices(rows, SWAP_LEFT_CLICK), ["Talk-to", "Trade", "Walk here"]);
}));

test("two NPCs of a kind each get their own submenus, with their options once", () => withSwaps({}, {}, () => {
    const rows = openScene(() => game.world(banker(), game.npc("Banker", BANKER, 4, ["Talk-to", null, "Bank"])));
    assert.deepEqual(rows.filter((row) => row.option === SWAP_LEFT_CLICK).map((row) => options(row.subEntries)),
        [["Bank", "Collect", "Walk here"], ["Bank", "Walk here"]]);
}));

test("a Walk here swap puts the NPC's options below Walk here", () => withSwaps({ [`npc:${BANKER}`]: swap("Walk here", -1) }, {}, () => {
    const rows = game.world(banker());
    assert.equal(leftClick(rows)!.option, "Walk here");
    assert.deepEqual(options(rows), ["Walk here", "Examine", "Talk-to", "Bank", "Collect", "Cancel"]);
    assert.equal(game.shift(true, () => game.world(banker()))[0].option, "Talk-to", "a left-click swap isn't for Shift");
    assert.deepEqual(options(scene()).slice(0, 3), ["Attack", "Talk-to", "Walk here"], "another NPC stays above it");
}));

test("with Shift held only the shift-click swap counts", () => withSwaps({ [`npc:${BANKER}`]: swap("Bank", 2) }, { [`npc:${BANKER}`]: swap("Collect", 3) }, () => {
    assert.equal(leftClick(scene())!.option, "Bank");
    assert.equal(leftClick(game.shift(true, scene))!.option, "Collect");
}));

test("an object's swaps are saved under its current form, and it lists every option", async () => {
    const booth = () => game.world(game.loc("Bank booth", 100, ["Bank", "Collect"]));
    game.locTypes.set(200, { id: 200, name: "Bank booth", actions: ["Bank", "Collect"] });
    game.locTypes.set(100, { id: 100, name: "Bank booth", transforms: [200], transform: () => game.locTypes.get(200) });
    await withSwaps({ "loc:200": swap("Collect", 1) }, {}, () => {
        assert.equal(leftClick(booth())!.option, "Collect");
        const rows = openScene(booth);
        assert.deepEqual(choices(rows, SWAP_LEFT_CLICK), ["Bank", "Collect", "Walk here", "Reset"]);
        click(find(rows, SWAP_LEFT_CLICK)!.subEntries![0]);
        assert.deepEqual(stored.swaps, { "loc:200": { option: "Bank", name: "Bank booth", op: 0 } });
    });
    // Saved under the base id, before the form was used: it counts until the player sets or resets the swap.
    await withSwaps({}, { "loc:100": swap("Collect", 1) }, () => {
        const rows = openScene(booth);
        assert.equal(rows[0].option, "Collect");
        assert.equal(choices(rows, SWAP_SHIFT_CLICK).at(-1), "Reset");
        click(find(rows, SWAP_SHIFT_CLICK)!.subEntries!.at(-1));
        assert.deepEqual(stored.shiftSwaps, {});
    });
});

test("an object's fifth option, which sorts below Walk here, is the left click once swapped", async () => {
    const altar = () => game.world(game.loc("Altar", 300, ["Pray-at", null, null, null, "Venerate"]));
    await withSwaps({}, {}, () => assert.deepEqual([options(altar())[1], leftClick(altar())!.option], ["Walk here", "Pray-at"]));
    await withSwaps({ "loc:300": swap("Venerate", 4) }, {}, () => assert.deepEqual([altar()[0].option, leftClick(altar())!.option], ["Venerate", "Venerate"]));
});

test("where targets overlap, an object's option goes to the top and an NPC's stops under an object", async () => {
    const door = () => game.loc("Door", 500, ["Open", "Lock"], 3);
    const chest = () => game.loc("Chest", 600, ["Open", null, null, null, "Search"], 4);
    await withSwaps({}, { [`npc:${BANKER}`]: swap("Collect", 3) }, () => {
        const rows = game.shift(true, () => game.world(door(), banker()));
        assert.equal(leftClick(rows)!.targetId, 500);
        assert.deepEqual(options(rows).slice(0, 5), ["Open", "Lock", "Collect", "Bank", "Talk-to"]);
    });
    await withSwaps({ "loc:500": swap("Lock", 1) }, {}, () => assert.equal(leftClick(game.world(banker(), door()))!.option, "Lock"));
    // Both swapped: the one higher in the menu is the click.
    await withSwaps({ "loc:500": swap("Lock", 1), "loc:600": swap("Search", 4) }, {}, () => {
        const rows = game.world(door(), chest());
        assert.equal(leftClick(rows), rows[0]);
        assert.equal(rows[0].option, "Lock");
    });
});

/** A fairy ring: op 2 has favourites 1 and 3, slot 2 being empty. */
function ring(): SimpleMenuEntry[] {
    const rows = game.loc("Fairy ring", 29495, ["Zanaris", "Configure"]);
    const configure = rows.find((row) => row.option === "Configure")!;
    const { actionIndex: _, ...row } = configure;
    configure.subEntries = [{ ...row, option: "AIQ", subOp: 1 }, { ...row, option: "CKR", subOp: 3 }] as any;
    return game.world(rows);
}

test("a fairy ring's favourites follow their option, and a saved one is the left click", async () => {
    await withSwaps({}, {}, () => {
        const rows = openScene(ring);
        assert.deepEqual(choices(rows, SWAP_LEFT_CLICK), ["Zanaris", "Configure", "AIQ", "CKR", "Walk here"]);
        click(find(rows, SWAP_LEFT_CLICK)!.subEntries![3]);
        assert.deepEqual(stored.swaps, { "loc:29495": { option: "CKR", name: "Fairy ring", op: (3 << 8) | 1 } }, "by its own slot, as RuneLite");
    });
    await withSwaps({ "loc:29495": swap("CKR", (3 << 8) | 1) }, {}, () => {
        const top = leftClick(ring())!;
        assert.deepEqual([top.param0, top.param1], [10, 10]);
        assert.deepEqual([top.option, top.identifier, top.opcode], ["CKR", (3 << 24) | 29495, 4], "the option's second op with its sub-op");
        assert.deepEqual(options(ring()), ["CKR", "Zanaris", "Configure", "Walk here", "Examine", "Cancel"]);
        assert.deepEqual(choices(openScene(ring), SWAP_LEFT_CLICK), ["Zanaris", "Configure", "AIQ", "CKR", "Walk here", "Reset"]);
    });
    await withSwaps({}, { "loc:29495": swap("CKR", (3 << 8) | 1) }, () =>
        assert.deepEqual(choices(openScene(ring), SWAP_LEFT_CLICK), ["Zanaris", "Configure", "AIQ", "CKR", "Walk here"], "the copy on top isn't listed again"));
    await withSwaps({ "loc:29495": swap("BKS", (5 << 8) | 1) }, {}, () =>
        assert.deepEqual(options(ring()), ["Zanaris", "Configure", "Walk here", "Examine", "Cancel"], "a favourite that is gone"));
});

const whip = () => game.held(WHIP, "Abyssal whip", [null, "Wield", null, null, "Drop"]);
const glory = (id = GLORY, more = {}) => game.held(id, "Amulet of glory(4)", [null, null, "Wear", "Rub", "Drop"], more);
const openItem = (widget: any) => game.shift(true, () => game.openWidget(widget));

test("a held item's submenus leave out its default, by op with Use after the fourth", () => withSwaps({}, {}, () => {
    assert.deepEqual(options(openItem(whip())), ["Wield", "Use", "Drop", "Examine", SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK, "Cancel"]);
    assert.deepEqual(choices(openItem(whip()), SWAP_LEFT_CLICK), ["Use", "Drop"]);
    // With Shift, the default is the item's own shift-click op: Drop, when it names none.
    assert.deepEqual(choices(openItem(whip()), SWAP_SHIFT_CLICK), ["Wield", "Use"]);
    assert.deepEqual(choices(openItem(glory(GLORY, { shiftClickIndex: -1 })), SWAP_SHIFT_CLICK), ["Rub", "Use", "Drop"], "or as a left click");
    assert.deepEqual(choices(openItem(game.held(592, "Ashes", [null, null, null, null, "Drop"])), SWAP_LEFT_CLICK), ["Drop"]);
    const rows = openItem(glory());
    assert.deepEqual(choices(rows, SWAP_LEFT_CLICK), ["Rub", "Use", "Drop"]);
    click(find(rows, SWAP_LEFT_CLICK)!.subEntries![0]);
    assert.deepEqual(stored.swaps, { [`item:${GLORY_BASE}`]: { option: "Rub", name: "Amulet of glory(4)", op: 3 } });
    assert.equal(leftClick(game.hover(glory(1710)))!.option, "Rub", "every charge shares it");
}));

test("the first op of the definition is the default, also when the menu doesn't have it", () => withSwaps({}, {}, () => {
    const widget = glory();
    game.objTypes.get(GLORY).inventoryActions = ["Check", null, "Wear", "Rub", "Drop"];
    assert.deepEqual(choices(openItem(widget), SWAP_LEFT_CLICK), ["Wear", "Rub", "Use", "Drop"]);
}));

test("another plugin's option on an item isn't a choice", () => withSwaps({}, {}, () => {
    const other = { onPostMenuSort: () => void game.client.runeLite.menus.getMenu().createMenuEntry(1).setOption("Tag") };
    const plugin = Object.assign(Object.create({ constructor: { subscribe: { onPostMenuSort: {} } } }), other);
    game.bus.register(plugin);
    try {
        const rows = openItem(whip());
        assert.ok(find(rows, "Tag"));
        assert.deepEqual(choices(rows, SWAP_LEFT_CLICK), ["Use", "Drop"]);
    } finally {
        game.bus.unregister(plugin);
    }
}));

test("the game's shift-click drop is listed once, and a shift-click swap goes before it", () => withSwaps({}, { [`item:${WHIP}`]: swap("Use", -1) }, () => {
    ClientState.shiftClickDrop = true;
    try {
        assert.equal(leftClick(game.shift(true, () => game.hover(whip())))!.option, "Use");
        assert.equal(leftClick(game.hover(whip()))!.option, "Wield");
        assert.deepEqual(choices(openItem(whip()), SWAP_LEFT_CLICK), ["Use", "Drop"]);
        assert.equal(leftClick(game.shift(true, () => game.hover(glory())))!.option, "Drop", "no swap of its own");
    } finally {
        ClientState.shiftClickDrop = false;
    }
}));

test("a Use swap moves Use to the top and the others down one, in order", () => withSwaps({ [`item:${mapVariation(12019)}`]: swap("Use", -1) }, {}, () => {
    const bag = game.held(12019, "Coal bag", ["Fill", "Empty", null, "Check", "Drop"]);
    assert.deepEqual(options(game.hover(bag)), ["Use", "Fill", "Empty", "Check", "Drop", "Examine", "Cancel"]);
    assert.equal(leftClick(game.hover(bag))!.option, "Use");
    assert.ok(game.hover(bag).every((row) => !(row.opcode! >= 2000)), "not taken for a Walk here swap");
}));

test("a glory's destinations follow Rub, and a saved one is the left click", async () => {
    // A blank slot keeps its number.
    const subs = { subs: { 3: ["Edgeville", "", "Karamja"] } };
    const hash = javaHashCode("Karamja");
    assert.equal(javaHashCode("Edgeville"), -2045578347, "as Java's \"Edgeville\".hashCode()");
    await withSwaps({}, {}, () => {
        const rows = openItem(glory(GLORY, subs));
        assert.deepEqual(choices(rows, SWAP_LEFT_CLICK), ["Rub", "Edgeville", "Karamja", "Use", "Drop"]);
        click(find(rows, SWAP_LEFT_CLICK)!.subEntries![2]);
        assert.deepEqual(stored.swaps, { [`item:${GLORY_BASE}`]: { option: "Karamja", name: "Amulet of glory(4)", op: hash } });
    });
    await withSwaps({ [`item:${GLORY_BASE}`]: swap("Karamja", hash) }, {}, () => {
        const widget = glory(GLORY, subs);
        const names = ["Karamja", "Wear", "Use", "Rub", "Drop", "Examine", "Cancel"];
        assert.deepEqual(options(game.hover(widget)), names);
        assert.deepEqual(options(game.openWidget(widget)), names, "once in the opened menu too");
        game.sent.length = 0;
        click(game.primary(widget).entry);
        click(game.openWidget(widget)[0]);
        assert.deepEqual(game.sent, [1, 2].map(() => ({ option: "Karamja", opIndex: 6, opSubIndex: 3, slot: 3, itemId: GLORY })));
        assert.equal(game.hover(widget)[0].opcode, 57, "not low priority, as Rub is");
        assert.equal(game.openWidget(widget)[0].target, game.openWidget(widget)[1].target, "with the item's name");
        assert.deepEqual(choices(openItem(widget), SWAP_LEFT_CLICK), ["Rub", "Edgeville", "Use", "Drop", "Reset"]);
        assert.deepEqual(options(game.hover(glory())), ["Wear", "Use", "Rub", "Drop", "Examine", "Cancel"], "a row that is gone");
    });
    await withSwaps({}, { [`item:${GLORY_BASE}`]: swap("Karamja", hash) }, () => {
        const rows = openItem(glory(GLORY, subs));
        assert.equal(rows[0].option, "Karamja");
        assert.deepEqual(choices(rows, SWAP_LEFT_CLICK), ["Rub", "Edgeville", "Karamja", "Use", "Drop"]);
        assert.deepEqual(choices(rows, SWAP_SHIFT_CLICK), ["Wear", "Rub", "Edgeville", "Use", "Reset"]);
    });
});

test("off, it changes nothing; on again, it does", async () => {
    stored = { swaps: { [`npc:${BANKER}`]: swap("Bank", 2) }, shiftSwaps: {} };
    const plugin = await game.start(create());
    assert.equal(scene()[0].option, "Bank");
    game.bus.unregister(plugin);
    await plugin.stop();
    assert.deepEqual(options(openScene()), plainMenu);
    await game.start(plugin);
    assert.equal(scene()[0].option, "Bank");
    game.bus.unregister(plugin);
    await plugin.stop();
});

test("names and chat messages", () => {
    assert.equal(plainTargetName("<col=ffff00>Goblin<col=ff00>  (level-2)"), "Goblin");
    // Debug accounts see an id tag.
    assert.equal(plainTargetName("<col=ffff00>Banker <col=ffffff>(ID: 1613)"), "Banker");
    assert.equal(plainTargetName("<col=00ffff>Closed bank booth (ID: 10528 3091,3244)"), "Closed bank booth");
    assert.equal(plainTargetName("<col=ffff00>Goblin<col=ff00>  (level-2) (ID: 655)"), "Goblin");
    assert.equal(withoutId("<col=00ffff>Bank booth (ID: 10528 3091,3244)"), "<col=00ffff>Bank booth");
    assert.equal(swapMessage("left", "npc:1", "Bank", "Banker"), "The default left click option for 'Banker' has been set to 'Bank'.");
    assert.equal(swapMessage("shift", "loc:1", "Walk here", "Bank booth"), "The default shift click option for 'Bank booth' has been set to Walk here.");
    assert.equal(swapMessage("left", "npc:1", null, "Banker"), "The default left click option for 'Banker' has been reset.");
    assert.equal(swapMessage("left", "item:1704", "Rub", "Amulet of glory(4)"), "The default held left click option for 'Amulet of glory(4)' has been set to 'Rub'.");
    assert.equal(swapMessage("shift", "item:1704", null, "Amulet of glory(4)"), "The default held shift-click option for 'Amulet of glory(4)' has been reset.");
});

test("older saves are read", () => {
    const load = (saved: object) => {
        stored = saved;
        return create().getState().config;
    };
    assert.equal("presets" in load({ presets: { trade: true } }), false, "the old presets are dropped");
    // Item swaps were saved under the exact id; one already under the base id is kept.
    const moved = load({ swaps: { "item:1712": swap("Rub"), "item:1710": swap("Wear"), "item:1704": swap("Remove"), "npc:1": swap("Bank") } }).swaps;
    assert.deepEqual(Object.keys(moved).sort(), ["item:1704", "npc:1"]);
    assert.equal(moved["item:1704"].option, "Remove");
    assert.equal(load({ swaps: { "item:1712": swap("Rub") } }).swaps["item:1704"].option, "Rub");
    // RuneLite has no swaps for ground items.
    const ground = load({ swaps: { "obj:995": swap("Light"), "npc:1": swap("Bank") }, shiftSwaps: { "obj:995": swap("Take") } });
    assert.deepEqual([Object.keys(ground.swaps), Object.keys(ground.shiftSwaps)], [["npc:1"], []]);
    assert.equal(MenuEntrySwapperConfig.group, "menuentryswapper");
});
