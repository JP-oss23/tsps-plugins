import assert from "node:assert/strict";
import * as AnimationID from "@runelite/api/gameval/AnimationID";
import { MenuAction } from "@runelite/api/MenuAction";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { CLIENT_TOKEN, PluginInjector } from "@runelite/client/plugins/PluginInjector";
import { DoorKickerConfig, DoorKickerPlugin } from "../game/plugins/doorkicker/DoorKickerPlugin";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { dispatchMenuAction, setMenuEventHooks } from "../ui/menu/menuEvents";

// Opening a door-like object through the client's own menu click plays the chosen animation, and the
// click still reaches the game.
const played: number[][] = [];
const client: any = {
    controlledPlayerServerId: 7,
    playerAnimController: { setAnimation: (player: number, sequence: number) => played.push([player, sequence]) },
};
const bus = new EventBus();
const configManager = new ConfigManager(bus);
const plugin = new PluginInjector(configManager).provide(CLIENT_TOKEN, client).provide(ConfigManager, configManager).runWith(() => new DoorKickerPlugin());
setMenuEventHooks(new MenuEventSource(client, bus));
let dispatched = 0;
const click = (option: string, target: string): number[][] => {
    played.length = 0;
    dispatchMenuAction({ param0: 50, param1: 50, opcode: MenuAction.GAME_OBJECT_FIRST_OPTION, identifier: 1535, itemId: -1,
        option, target, screenX: 0, screenY: 0 }, () => dispatched++);
    return [...played];
};

async function main(): Promise<void> {
    await plugin.start();
    bus.register(plugin);
    const kick = [[7, AnimationID.HUMAN_UNARMEDKICK]];
    assert.deepEqual(click("Open", "<col=ffff>Door"), kick);
    assert.deepEqual(click("Open", "<col=ffff>Large gate"), kick);
    assert.deepEqual(click("Open", "<col=ffff>Trapdoor"), kick);
    assert.deepEqual(click("Open", "<col=ffff>Trap door"), kick);
    assert.deepEqual(click("Open", "<col=ffff>Chest"), [], "not a door");
    assert.deepEqual(click("Close", "<col=ffff>Door"), [], "not opening");
    assert.equal(dispatched, 6, "the game still gets every click");

    configManager.setConfigValue(DoorKickerConfig, "animation", "CHEST_KICK");
    assert.deepEqual(click("Open", "<col=ffff>Door"), [[7, AnimationID.HUMAN_KICKS_CHEST_OPEN]]);
    configManager.setConfigValue(DoorKickerConfig, "animation", "PUNCH");
    assert.deepEqual(click("Open", "<col=ffff>Iron gate"), [[7, AnimationID.HUMAN_UNARMEDPUNCH]]);

    played.length = 0;
    plugin.onMenuOptionClicked({ option: "Open", target: "Door" } as any);
    assert.deepEqual(played, [], "an older client's call to its hook of this name is ignored");

    bus.unregister(plugin);
    await plugin.stop();
    assert.deepEqual(click("Open", "<col=ffff>Door"), [], "nothing while off");
    console.log("door kicker: ok");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
