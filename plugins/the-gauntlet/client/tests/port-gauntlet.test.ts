import { strict as assert } from "node:assert";
import * as ItemID from "@runelite/api/gameval/ItemID";
import { ScriptPreFired } from "@runelite/api/events";
import { PLAYER_IN_GAUNTLET } from "@runelite/api/gameval/VarbitID";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { PluginInjector } from "@runelite/client/plugins/PluginInjector";
import type { OsrsClient } from "../game/OsrsClient";
import { GauntletPlugin, gauntletInventory, gauntletTime } from "../game/plugins/gauntlet/GauntletPlugin";

assert.equal(gauntletTime(1000, true), "10:00");
assert.equal(gauntletTime(750, true), "7:30");
assert.equal(gauntletTime(1, true), "0:01");
assert.equal(gauntletTime(1), "0:00");
assert.equal(gauntletTime(-1, true), "0:00");
assert.equal(gauntletTime(101), "1:00");

const counts = new Map(gauntletInventory([
    { itemId: ItemID.GAUNTLET_CRYSTAL_SHARD_HM, quantity: 120 },
    { itemId: ItemID.GAUNTLET_ORE_HM, quantity: 1 },
    { itemId: ItemID.GAUNTLET_ORE_HM, quantity: 1 },
    { itemId: ItemID.GAUNTLET_RAW_FOOD, quantity: 2 },
    { itemId: ItemID.GAUNTLET_FOOD, quantity: 3 },
    { itemId: 995, quantity: 1000 },
]));
assert.equal(counts.get("Shards"), "120");
assert.equal(counts.get("Ore"), "2");
assert.equal(counts.get("Bark"), "0");
assert.equal(counts.get("Paddlefish"), "5");

/** The server starts the preparation timer with client script 2914: [ticks, ...]. */
async function timer(): Promise<void> {
    let inRun = false;
    const client = {
        varManager: { getVarbit: (id: number) => id === PLAYER_IN_GAUNTLET && inRun ? 1 : 0 },
        inventory: { getSlots: () => [] },
    } as unknown as OsrsClient;
    const config = new ConfigManager(undefined);
    const plugin = new PluginInjector(config).provide(ConfigManager, config).runWith(() => new GauntletPlugin(client));
    await plugin.start();
    const bus = new EventBus();
    bus.register(plugin);
    const fire = (...args: number[]) => bus.post(new ScriptPreFired(2914, { getArguments: () => [2914, ...args] } as any));
    const left = () => (plugin as any).rows()?.entries.find(([label]: [string]) => label === "Preparation left")?.[1];

    fire(500, 1);
    inRun = true;
    assert.equal(left(), undefined, "outside a run");
    plugin.onScriptPreFired(2914);
    assert.equal(left(), undefined, "an older client's hook of the same name");
    bus.post(new ScriptPreFired(2915, { getArguments: () => [2915, 500] } as any));
    assert.equal(left(), undefined, "another script");
    fire(500, 1);
    assert.equal(left(), "5:00");
    bus.post(new ScriptPreFired(2914));
    assert.equal(left(), "10:00", "without arguments: the normal preparation time");
    await plugin.stop();
}

void timer();
