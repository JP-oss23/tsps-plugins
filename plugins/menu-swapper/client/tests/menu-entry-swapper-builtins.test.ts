import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import type { ConfigStorage } from "../runelite/client/config/ConfigStorage";
import { CLIENT_TOKEN } from "@runelite/client/plugins/PluginInjector";
import { PluginManager } from "../runelite/client/plugins/PluginManager";
import { DesertAmuletMode, FairyRingMode, MenuEntrySwapperConfig, StairsMode } from "../game/plugins/menuswapper/MenuEntrySwapperConfig";
import { MenuSwapperPlugin } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import { SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK } from "../game/plugins/menuswapper/menuSwaps";
import type { MenuSwap, MenuSwapRules } from "../game/plugins/menuswapper/types";
import { hintArrow } from "../game/HintArrow";
import type { SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { leftClick as leftClickOf, MenuFixture, options } from "./menuFixture";

const game = new MenuFixture();
const defaults = Object.fromEntries(Object.entries(MenuEntrySwapperConfig.items).map(([key, item]) => [key, item.default])) as unknown as MenuSwapRules;
type Saved = { swaps?: Record<string, MenuSwap>; shiftSwaps?: Record<string, MenuSwap> };

/** A menu with RuneLite's default settings but for these. */
function run(menu: () => SimpleMenuEntry[], rules: Partial<MenuSwapRules> = {}, shift = false, saved: Saved = {}): SimpleMenuEntry[] {
    const plugin = new MenuSwapperPlugin({ load: () => saved, save: () => {} }, game.client);
    Object.assign((plugin as any).settings, Object.fromEntries(Object.entries({ ...defaults, ...rules }).map(([key, value]) => [key, () => value])));
    game.bus.register(plugin);
    try {
        return game.shift(shift, menu);
    } finally {
        game.bus.unregister(plugin);
    }
}
const leftClick = (rows: SimpleMenuEntry[]) => leftClickOf(rows)?.option;
const top = (...args: Parameters<typeof run>) => leftClick(run(...args));
const saved = (key: string, option: string, op: number): Saved => ({ swaps: { [key]: { option, name: "x", op } } });

const bankerRows = () => game.npc("Banker", 3010, 1, ["Talk-to", null, "Bank", "Collect"]);
const banker = () => game.world(bankerRows());
const stairs = () => game.world(game.loc("Staircase", 16671, ["Climb", "Climb-up", "Climb-down"]));
const ring = () => game.world(game.loc("Fairy ring", 29495, ["Zanaris", "Configure", "Last-destination (BKR)"]));
const npc = (name: string, id: number, ...ops: string[]) => () => game.world(game.npc(name, id, id % 50 + 10, ops));

test("the settings are RuneLite's", () => {
    assert.equal(MenuEntrySwapperConfig.group, "menuentryswapper");
    assert.equal(MenuEntrySwapperConfig.items.swapBank.keyName, "swapBanker");
    assert.equal(defaults.swapBank, true);
    assert.equal(defaults.swapBones, false);
    assert.equal(defaults.swapFairyRing, FairyRingMode.LAST_DESTINATION);
    assert.deepEqual(
        Object.values(MenuEntrySwapperConfig.items).filter((i) => i.section === "npcs").map((i) => i.name),
        ["Customizable left- and shift-click", "Shift-click Walk here", "Assignment", "Bank", "Chase", "Deposit items",
            "Essence mine teleport", "Exchange", "Help", "Pay", "Teleport to abyss", "Tempoross leave", "Trade", "Travel"],
        "the order of RuneLite's panel (position, then name)",
    );
    assert.deepEqual(MenuEntrySwapperConfig.items.swapFairyRing.enumLabels,
        { ZANARIS: "Zanaris", LAST_DESTINATION: "Last-Destination", CONFIGURE: "Configure", OFF: "Off" });
    assert.deepEqual(MenuEntrySwapperConfig.items.swapKaramjaGlovesMode.enumLabels,
        { WEAR: "Wear", GEM_MINE: "Gem Mine", SLAYER_MASTER: "Slayer Master" }, "Text.titleCase");
});

test("Bank is swapped by default, on its own target", () => {
    assert.deepEqual(options(run(banker)).slice(0, 4), ["Bank", "Talk-to", "Collect", "Walk here"]);
    assert.deepEqual(options(run(banker, { swapBank: false })).slice(0, 4), ["Talk-to", "Bank", "Collect", "Walk here"]);
    const mixed = () => game.world(game.npc("Goblin", 655, 2, ["Attack", "Talk-to"]), bankerRows());
    assert.deepEqual(options(run(mixed)).slice(0, 4), ["Attack", "Talk-to", "Bank", "Talk-to"]);
    assert.equal(leftClick(run(banker, {}, false, saved("npc:3010", "Collect", 3))), "Collect", "a saved swap goes before it");
});

test("the NPC with the hint arrow keeps Talk-to", () => {
    const before = { type: hintArrow.type, npcId: hintArrow.npcId };
    try {
        Object.assign(hintArrow, { type: 1, npcId: 1 });
        assert.equal(top(banker), "Talk-to");
        assert.equal(top(banker, {}, false, saved("npc:3010", "Collect", 3)), "Collect", "but for the player's own swap");
        hintArrow.npcId = 9;
        assert.equal(top(() => game.world(bankerRows(), game.npc("Guide", 306, 9, ["Talk-to"]))), "Bank", "another NPC has it");
    } finally {
        Object.assign(hintArrow, before);
    }
});

test("the first swap that is on wins, and some need the target's name", () => {
    const master = npc("Turael", 401, "Talk-to", "Assignment", "Trade", "Rewards");
    assert.equal(top(master), "Assignment");
    assert.equal(top(master, { swapAssignment: false }), "Trade");
    assert.equal(top(npc("Elstan", 2663, "Talk-to", "Pay (north)", "Pay (south)", "Trade")), "Pay (north)");
    const aubury = npc("Aubury", 2886, "Talk-to", "Trade", "Teleport");
    assert.equal(top(aubury, { swapTrade: false }), "Talk-to", "off by default");
    assert.equal(top(aubury, { swapTrade: false, swapEssenceMineTeleport: true }), "Teleport");
    assert.equal(top(npc("Mage of Zamorak", 2581, "Talk-to", "Trade", "Teleport")), "Teleport");
});

test("fairy rings and stairs", () => {
    assert.equal(top(ring), "Last-destination (BKR)");
    assert.equal(top(ring, { swapFairyRing: FairyRingMode.CONFIGURE }), "Configure");
    assert.equal(top(ring, { swapFairyRing: FairyRingMode.OFF }), "Zanaris");
    assert.equal(top(stairs), "Climb");
    assert.equal(top(stairs, { swapStairsLeftClick: StairsMode.CLIMB_DOWN }), "Climb-down");
    assert.equal(top(stairs, { swapStairsShiftClick: StairsMode.CLIMB_UP }), "Climb");
    assert.equal(top(stairs, { swapStairsShiftClick: StairsMode.CLIMB_UP }, true), "Climb-up");
});

test("held items", () => {
    const amulet = () => game.hover(game.held(13136, "Desert amulet 4", [null, null, "Wear", "Nardah", "Kalphite Cave"]));
    assert.equal(top(amulet), "Wear");
    assert.equal(top(amulet, { swapDesertAmuletMode: DesertAmuletMode.NARDAH }), "Nardah");
    assert.equal(top(amulet, { swapDesertAmuletMode: DesertAmuletMode.KALPHITE_CAVE }), "Kalphite Cave");
    assert.equal(top(() => game.hover(game.held(526, "Bones", ["Bury", null, null, null, "Drop"])), { swapBones: true }), "Use");
    assert.equal(top(() => game.hover(game.held(199, "Grimy guam leaf", ["Clean", null, null, null, "Drop"])), { swapHerbs: true }), "Use");
    // They are for the inventory and the world, not for other interfaces.
    assert.equal(top(() => game.hover(game.slot((12 << 16) | 12, 526, "Bones", ["Bury", "Use"])), { swapBones: true }), "Bury");
});

test("Shift-click Walk here, per kind of target", () => {
    const scene = () => game.world(bankerRows(), game.loc("Bank booth", 10355, ["Bank", "Collect"]), game.groundItem("Coins", 995, [null, null, "Take"]));
    // The banker's options go below Walk here in the opened menu too, so the booth is the left click.
    const rows = run(scene, { npcShiftClickWalkHere: true }, true);
    assert.deepEqual(rows.slice(0, 8).map((row) => `${row.option} ${row.targetId}`),
        ["Bank 10355", "Collect 10355", "Take 995", "Walk here -1", "Examine 3010", "Bank 3010", "Talk-to 3010", "Collect 3010"]);
    const every = { npcShiftClickWalkHere: true, objectShiftClickWalkHere: true, groundItemShiftClickWalkHere: true };
    assert.equal(top(scene, every, true), "Walk here");
    assert.equal(options(run(scene, every)).indexOf("Walk here"), 6, "only with Shift held");
    // A shift-click swap of the target's own keeps it above Walk here.
    const collect = options(run(banker, every, true, { shiftSwaps: { "npc:3010": { option: "Collect", name: "Banker", op: 3 } } }));
    assert.equal(collect[0], "Collect");
    assert.ok(collect.indexOf("Talk-to") < collect.indexOf("Walk here"));
});

test("the Customizable settings", () => {
    const subs = (menu: () => SimpleMenuEntry[], rules: Partial<MenuSwapRules>) =>
        options(run(menu, rules, true)).filter((option) => option === SWAP_LEFT_CLICK || option === SWAP_SHIFT_CLICK);
    assert.deepEqual(subs(() => game.open(banker()), {}), [SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK]);
    assert.deepEqual(subs(() => game.open(banker()), { npcCustomization: false }), []);
    assert.deepEqual(subs(() => game.open(stairs()), {}), [SWAP_LEFT_CLICK, SWAP_SHIFT_CLICK]);
    assert.deepEqual(subs(() => game.open(stairs()), { objectCustomization: false }), []);
    assert.deepEqual(subs(() => game.open(game.world(game.groundItem("Coins", 995, [null, null, "Take"]))), {}), [], "ground items have no swaps, as RuneLite");
    const whip = game.held(4151, "Abyssal whip", [null, "Wield", null, null, "Drop"]);
    assert.deepEqual(subs(() => game.openWidget(whip), { leftClickCustomization: false }), [SWAP_SHIFT_CLICK]);
    assert.deepEqual(subs(() => game.openWidget(whip), { shiftClickCustomization: false }), [SWAP_LEFT_CLICK]);
    const toDrop = saved("item:4151", "Drop", 4);
    assert.equal(top(() => game.hover(whip), {}, false, toDrop), "Drop");
    assert.equal(top(() => game.hover(whip), { leftClickCustomization: false }, false, toDrop), "Wield");
});

test("an NPC's other options keep their built-in swaps, and so does an object swapped to Walk here", () => {
    const rows = run(() => game.world(game.npc("Banker", 3010, 1, ["Collect", "Talk-to", "Bank"])), {}, false, saved("npc:3010", "Collect", 0));
    assert.deepEqual(options(rows).slice(0, 3), ["Collect", "Bank", "Talk-to"]);
    const walk = run(stairs, { swapStairsLeftClick: StairsMode.CLIMB_DOWN }, false, saved("loc:16671", "Walk here", -1));
    assert.deepEqual(options(walk).slice(0, 5), ["Walk here", "Examine", "Climb-down", "Climb-up", "Climb"]);
});

test("with Shift held a left-click swap doesn't count, and the built-in ones do", () => {
    assert.equal(top(banker, {}, true, saved("npc:3010", "Collect", 3)), "Bank");
    assert.equal(top(stairs, { swapStairsShiftClick: StairsMode.CLIMB_DOWN }, true, saved("loc:16671", "Climb-up", 1)), "Climb-down");
});

test("an object with a saved swap gets no built-in swaps on its other options", () => {
    assert.deepEqual(options(run(ring, {}, false, saved("loc:29495", "Configure", 1))).slice(0, 3), ["Configure", "Zanaris", "Last-destination (BKR)"]);
    const steps = () => game.world(game.loc("Staircase", 16672, ["Climb-up", "Climb", "Climb-down"]));
    const down = { swapStairsLeftClick: StairsMode.CLIMB_DOWN };
    assert.deepEqual(options(run(steps, down, false, saved("loc:16672", "Climb-up", 0))).slice(0, 3), ["Climb-up", "Climb", "Climb-down"]);
    assert.deepEqual(options(run(steps, down)).slice(0, 3), ["Climb-up", "Climb-down", "Climb"]);
});

class MemoryStorage implements ConfigStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string) { return this.values.get(key) ?? null; }
    setItem(key: string, value: string) { this.values.set(key, value); }
    removeItem(key: string) { this.values.delete(key); }
    key(index: number) { return [...this.values.keys()][index] ?? null; }
    get length() { return this.values.size; }
}

test("through the plugin manager, a changed setting applies at once and turning it off stops it", async () => {
    const configManager = new ConfigManager(game.bus, new MemoryStorage());
    const manager = new PluginManager(game.bus, configManager);
    manager.getInjector().provide(CLIENT_TOKEN, game.client);
    manager.loadCorePlugins([MenuSwapperPlugin]);
    assert.equal(leftClick(banker()), "Talk-to", "off by default");
    await manager.setPluginEnabled(MenuSwapperPlugin, true);
    assert.equal(leftClick(banker()), "Bank");
    configManager.setConfiguration("menuentryswapper", "swapBanker", false);
    assert.equal(leftClick(banker()), "Talk-to");
    configManager.setConfiguration("menuentryswapper", "swapBanker", true);
    assert.equal(leftClick(banker()), "Bank");
    await manager.setPluginEnabled(MenuSwapperPlugin, false);
    assert.equal(leftClick(banker()), "Talk-to");
});
