import assert from "node:assert/strict";
import { test } from "node:test";
import { SHOPSIDE } from "@runelite/api/gameval/InterfaceID";
import { MenuSwapperPlugin } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import { SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK } from "../game/plugins/menuswapper/menuSwaps";
import type { MenuSwapperPluginConfig } from "../game/plugins/menuswapper/types";
import { click, find, leftClick, MenuFixture, options } from "./menuFixture";

// An item being sold to a shop uses the swaps it has in the inventory, by the option's name.
const ARROW = 882;
const game = new MenuFixture();
const arrow = game.slot((SHOPSIDE << 16) | 4, ARROW, "Bronze arrow", ["Value", "Sell 1", "Sell 5", "Sell 10", "Sell 50", null, null, null, null, "Examine"]);
let stored: Partial<MenuSwapperPluginConfig> = {};

test("a shop item's options can be swapped, and both submenus leave out the right ones", async () => {
    await game.start(new MenuSwapperPlugin({ load: () => stored, save: (config) => (stored = config) }, game.client));
    const open = () => game.shift(true, () => game.openWidget(arrow));
    assert.deepEqual(options(find(open(), SWAP_LEFT_CLICK)!.subEntries), ["Sell 1", "Sell 5", "Sell 10", "Sell 50"], "not its first option");
    const shift = find(open(), SWAP_SHIFT_CLICK)!;
    assert.deepEqual(options(shift.subEntries), ["Value", "Sell 1", "Sell 5", "Sell 10", "Sell 50"]);
    click(shift.subEntries![4]);
    assert.deepEqual(stored.shiftSwaps, { [`item:${ARROW}`]: { option: "Sell 50", name: "Bronze arrow" } });
    assert.equal(leftClick(game.shift(true, () => game.hover(arrow)))!.option, "Sell 50");
    assert.equal(leftClick(game.hover(arrow))!.option, "Value");
    assert.deepEqual(options(find(open(), SWAP_SHIFT_CLICK)!.subEntries), ["Value", "Sell 1", "Sell 5", "Sell 10", "Reset"]);
});
