// RuneLite's UI swaps: an item in the bank (or any interface but the inventory and worn equipment)
// has its own left-click and shift-click, saved per component and item (tsps #10376).
import assert from "node:assert/strict";
import { test } from "node:test";
import { MenuSwapperPlugin, swapMessage } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import { SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK, uiSwapKey } from "../game/plugins/menuswapper/menuSwaps";
import type { MenuSwapperPluginConfig } from "../game/plugins/menuswapper/types";
import { Plugin } from "@runelite/client/plugins/Plugin";
import { click, find, MenuFixture, options } from "./menuFixture";

const BANK_ITEMS = (12 << 16) | 12;
const WHIP = 4151;
const KEY = `ui:${BANK_ITEMS}_${WHIP}`;
const game = new MenuFixture();
const ops = ["Withdraw-1", "Withdraw-5", "Withdraw-10", null, "Withdraw-X", "Withdraw-All", null, null, null, "Examine"];
const whip = game.slot(BANK_ITEMS, WHIP, "Abyssal whip", ops);
const all = { option: "Withdraw-All", name: "Abyssal whip", op: 6 };
const ten = { option: "Withdraw-10", name: "Abyssal whip", op: 3 };
let stored: Partial<MenuSwapperPluginConfig> = {};

async function withSwaps(config: Partial<MenuSwapperPluginConfig>, run: () => void): Promise<void> {
    stored = { swaps: {}, shiftSwaps: {}, ...config };
    const plugin = await game.start(new MenuSwapperPlugin({ load: () => stored, save: (next) => (stored = next) }, game.client));
    try {
        run();
    } finally {
        game.bus.unregister(plugin);
        await plugin.stop();
    }
}
const open = (shift = false, widget = whip) => game.shift(shift, () => game.openWidget(widget));

test("a saved swap trades places with the top entry, and is a normal left click", () => withSwaps({ swaps: { [KEY]: all } }, () => {
    assert.deepEqual(options(open()), ["Withdraw-All", "Withdraw-5", "Withdraw-10", "Withdraw-X", "Withdraw-1", "Examine", "Cancel"]);
    assert.equal(open()[0].opcode, 57, "not the low-priority op, whose click opens the menu");
    const action = game.primary(whip);
    assert.deepEqual([action.option, action.opensMenu], ["Withdraw-All", undefined]);
    game.sent.length = 0;
    click(action.entry);
    assert.deepEqual(game.sent, [{ option: "Withdraw-All", opIndex: 6, opSubIndex: undefined, slot: 3, itemId: WHIP }]);
}));

test("Shift held uses only the shift-click swap", async () => {
    await withSwaps({ swaps: { [KEY]: all }, shiftSwaps: { [KEY]: ten } }, () =>
        assert.deepEqual([open()[0].option, open(true)[0].option], ["Withdraw-All", "Withdraw-10"]));
    await withSwaps({ swaps: { [KEY]: all } }, () => assert.equal(open(true)[0].option, "Withdraw-1"));
});

test("the submenus are above Examine, only with Shift held", () => withSwaps({}, () => {
    const plain = ["Withdraw-1", "Withdraw-5", "Withdraw-10", "Withdraw-X", "Withdraw-All", "Examine", "Cancel"];
    assert.deepEqual(options(open()), plain);
    const rows = open(true);
    assert.deepEqual(options(rows), [...plain.slice(0, 5), SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK, "Examine", "Cancel"]);
    const left = find(rows, SWAP_LEFT_CLICK)!;
    assert.deepEqual(options(left.subEntries), plain.slice(1, 5), "every op but the default one and Examine, which is never a left click here");
    click(left.subEntries![3]);
    assert.deepEqual(stored.swaps, { [KEY]: all });
}));

test("a saved swap is not offered again, and Reset clears it", () => withSwaps({ shiftSwaps: { [KEY]: ten } }, () => {
    const shift = find(open(true), SWAP_SHIFT_CLICK)!;
    assert.deepEqual(options(shift.subEntries), ["Withdraw-5", "Withdraw-X", "Withdraw-All", "Reset"]);
    click(shift.subEntries!.at(-1));
    assert.deepEqual(stored.shiftSwaps, {});
    assert.equal(game.messages.at(-1), "The default shift-click option for 'Abyssal whip' has been reset.");
}));

test("the bank's items and its inventory side are swapped apart, and an item's variations together", () => {
    const side = (15 << 16) | 3;
    assert.notEqual(uiSwapKey(BANK_ITEMS, 3, WHIP), uiSwapKey(side, 3, WHIP));
    assert.equal(uiSwapKey(BANK_ITEMS, 0, 1712), uiSwapKey(BANK_ITEMS, 9, 1706), "amulet of glory (4) and (1)");
    assert.equal(uiSwapKey((149 << 16), 3, WHIP), undefined, "the inventory has its own swaps");
    assert.equal(uiSwapKey((387 << 16) | 18, 1, WHIP), undefined, "worn equipment has none");
    assert.equal(uiSwapKey((84 << 16) | 10, 1, WHIP), undefined, "nor has it in Equipment Stats");
});

test("an item with one op, worn equipment and an interface without an item are left alone", () => withSwaps({}, () => {
    const single = game.slot((12 << 16) | 13, WHIP, "Abyssal whip", [...new Array(9).fill(null), "Examine"]);
    assert.deepEqual(options(open(true, single)), ["Examine", "Cancel"]);
    const opener = game.slot((12 << 16) | 14, WHIP, "Abyssal whip", ["Open", ...new Array(8).fill(null), "Examine"]);
    assert.deepEqual(options(open(true, opener)), ["Open", "Examine", "Cancel"]);
    const worn = game.slot((387 << 16) | 17, 1127, "Rune platebody", ["Remove", "Check", ...new Array(7).fill(null), "Examine"]);
    assert.deepEqual(options(open(true, worn)), ["Remove", "Check", "Examine", "Cancel"]);
    const skill = game.slot((320 << 16) | 1, -1, "", ["View", "Set goal"]);
    assert.deepEqual(options(open(true, skill)), ["View", "Set goal", "Cancel"]);
}));

test("another plugin's option is not offered as a swap", () => withSwaps({}, () => {
    class EditTags extends Plugin {
        static subscribe = { onPostMenuSort: {} };
        onPostMenuSort(): void {
            const menu = game.client.runeLite.menus.getMenu();
            menu.createMenuEntry(menu.getMenuEntries().length - 2).setOption("Edit-tags");
        }
    }
    const other = new EditTags();
    game.bus.register(other);
    try {
        const rows = open(true);
        assert.ok(options(rows).includes("Edit-tags"));
        assert.deepEqual(options(find(rows, SWAP_LEFT_CLICK)!.subEntries), ["Withdraw-5", "Withdraw-10", "Withdraw-X", "Withdraw-All"]);
    } finally {
        game.bus.unregister(other);
    }
}));

test("every option offered becomes the left click it names", async () => {
    const offered: string[] = [];
    await withSwaps({}, () => void offered.push(...options(find(open(true), SWAP_LEFT_CLICK)!.subEntries)));
    assert.equal(offered.length, 4);
    for (const [i, option] of offered.entries()) {
        await withSwaps({}, () => {
            click(find(open(true), SWAP_LEFT_CLICK)!.subEntries![i]);
            assert.deepEqual([open()[0].option, game.primary(whip).option], [option, option]);
        });
    }
});

test("item id 0 (Dwarf remains) is an item", () => withSwaps({ swaps: { [`ui:${BANK_ITEMS}_0`]: all } }, () => {
    assert.equal(open(false, game.slot(BANK_ITEMS, 0, "Dwarf remains", ops))[0].option, "Withdraw-All");
}));

test("RuneLite's chat line", () => {
    assert.equal(swapMessage("left", KEY, "Withdraw-All", "Abyssal whip"), "The default left click option for 'Abyssal whip' has been set to 'Withdraw-All'.");
});
