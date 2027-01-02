import assert from "node:assert/strict";
import { test } from "node:test";
import { MenuSwapperPlugin } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import type { MenuSwapperPluginConfig } from "../game/plugins/menuswapper/types";
import { click, MenuFixture } from "./menuFixture";

// #6735: an inventory item's Drop is a low-priority op (opcode 1007), and since #6729 a 1007 top
// entry makes the left click open the menu. A swap to Drop must drop, not open the menu.
const SHARK = 385;
const KEY = `item:${SHARK}`;
const drop = { option: "Drop", name: "Shark", op: 4 };
const game = new MenuFixture();
const shark = () => game.held(SHARK, "Shark", ["Eat", null, null, null, "Drop"]);

async function withSwaps(config: Partial<MenuSwapperPluginConfig>, run: () => void): Promise<void> {
    const plugin = await game.start(new MenuSwapperPlugin({ load: () => config, save: () => {} }, game.client));
    try {
        run();
    } finally {
        game.bus.unregister(plugin);
        await plugin.stop();
    }
}

test("a swap to Drop drops on left click", () => withSwaps({ swaps: { [KEY]: drop } }, () => {
    const action = game.primary(shark());
    assert.deepEqual([action.option, action.opensMenu], ["Drop", undefined]);
    game.sent.length = 0;
    click(action.entry);
    assert.deepEqual(game.sent, [{ option: "Drop", opIndex: 7, opSubIndex: undefined, slot: 3, itemId: SHARK }]);
}));

test("a shift-click swap to Drop drops with Shift held only", () => withSwaps({ shiftSwaps: { [KEY]: drop } }, () => {
    const action = game.shift(true, () => game.primary(shark()));
    assert.deepEqual([action.option, action.opensMenu], ["Drop", undefined]);
    assert.equal(game.primary(shark()).option, "Eat");
}));

test("an op that is on top without a swap stays low priority, as RuneLite", async () => {
    const onlyDrop = () => ({ ...shark(), targetVerb: undefined, actions: [...new Array(6).fill(null), "Drop"] });
    await withSwaps({ swaps: { [KEY]: drop } }, () => assert.equal(game.primary(onlyDrop()).opensMenu, true));
    await withSwaps({}, () => assert.equal(game.primary(onlyDrop()).opensMenu, true));
});

test("of two ops with one name, the saved one is sent", async () => {
    const glory = () => game.held(1712, "Amulet of glory(4)", [null, "Wear", "Rub", "Rub", "Drop"]);
    for (const [op, sent] of [[3, 6], [2, 4]]) {
        await withSwaps({ swaps: { "item:1704": { option: "Rub", name: "Amulet of glory", op } } }, () => {
            const action = game.primary(glory());
            assert.deepEqual([action.option, action.opIndex], ["Rub", sent]);
        });
    }
    await withSwaps({}, () => assert.equal(game.primary(glory()).option, "Wear"));
});
