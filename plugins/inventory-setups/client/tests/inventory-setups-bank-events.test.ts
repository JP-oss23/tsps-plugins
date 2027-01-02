import assert from "node:assert/strict";
import { WidgetClosed, WidgetLoaded } from "@runelite/api/events";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { CLIENT_TOKEN, PluginInjector } from "@runelite/client/plugins/PluginInjector";
import { ClientToolbar } from "@runelite/client/ui/ClientToolbar";
import { InventorySetupsPlugin } from "../game/plugins/inventorysetups/InventorySetupsPlugin";
import { Inventory } from "../rs/inventory/Inventory";

// The panel reads whether the bank is open each time it is told of a change.
const BANK = 12;
let open = false;
const config = new ConfigManager(undefined, undefined);
const clientThread = new ClientThread();
const plugin = new PluginInjector(config)
    .provide(ConfigManager, config)
    .provide(ClientThread, clientThread)
    .provide(ClientToolbar, { addNavigation() {}, removeNavigation() {} })
    .provide(CLIENT_TOKEN, {
        inventory: new Inventory(), equipment: new Inventory(14), lastKnownBank: new Inventory(),
        widgetManager: { getWidgetByUid: () => (open ? {} : undefined) },
    })
    .runWith(() => new InventorySetupsPlugin());
const bus = new EventBus();

async function run(): Promise<void> {
    await plugin.start();
    bus.register(plugin);
    const told: boolean[] = [];
    plugin.subscribe(() => told.push(plugin.isBankOpen()));

    open = true;
    bus.post(new WidgetLoaded(BANK));
    assert.deepEqual(told, [true], "told when the bank opens");

    // The event comes while the interface is still there.
    bus.post(new WidgetClosed(BANK, 0, true));
    open = false;
    clientThread.runInvokes();
    assert.deepEqual(told, [true, false], "told once the bank has closed");

    bus.post(new WidgetLoaded(BANK + 1));
    bus.post(new WidgetClosed(BANK + 1, 0, true));
    clientThread.runInvokes();
    assert.equal(told.length, 2, "other interfaces do not matter");

    bus.unregister(plugin);
    await plugin.stop();
    console.log("inventory-setups-bank-events: ok");
}

run().catch((error) => {
    console.error(error);
    process.exit(1);
});
