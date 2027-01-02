import { strict as assert } from "node:assert";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { ClientState } from "../game/ClientState";
import { InventoryTagsConfig, clampFillOpacity } from "../game/plugins/inventorytags/InventoryTagsConfig";
import { InventoryTagsPlugin } from "../game/plugins/inventorytags/InventoryTagsPlugin";
import { MenuSwapperPlugin } from "../game/plugins/menuswapper/MenuSwapperPlugin";
import {
    INVENTORY_TAG_OPTION,
    canonicalItemId,
    parseTag,
    serializeTag,
    tagSpriteRgba,
} from "../game/plugins/inventorytags/inventoryTags";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import type { SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { widgetEntriesToSimple } from "../ui/menu/MenuBridge";
import { clickMenuEntry, openPluginMenu, setMenuEventHooks } from "../ui/menu/menuEvents";
import { setMenuTransform, type MenuTransformContext } from "../ui/menu/menuTransforms";
import { deriveMenuEntriesForWidget } from "../widgets/menu/utils";

const SHIFT = 81;
const RED = 0xff0000, GREEN = 0x00ff00, BLUE = 0x0000ff;
const options = (entries: SimpleMenuEntry[]) => entries.map((e) => e.option);

// --- Tag storage: RuneLite's Tag { color }, one key per item -------------------------------
assert.equal(parseTag(serializeTag(0x12ab34)), 0x12ab34);
assert.equal(parseTag(undefined), undefined);
assert.equal(parseTag("not json"), undefined, "a malformed value is no tag");
assert.equal(parseTag(JSON.stringify({ color: "red" })), undefined);
assert.equal(clampFillOpacity(400), 255);
assert.equal(clampFillOpacity(-3), 0);
assert.equal(clampFillOpacity("x"), 50);

// --- Noted items and placeholders are their real item (ItemManager.canonicalize) ----------
const objs: Record<number, any> = {
    995: { noteTemplate: -1, placeholderTemplate: -1 },
    996: { noteTemplate: 799, note: 995 },
    17000: { placeholderTemplate: 14401, placeholder: 995 },
};
assert.equal(canonicalItemId(996, (id) => objs[id]), 995);
assert.equal(canonicalItemId(17000, (id) => objs[id]), 995);
assert.equal(canonicalItemId(995, (id) => objs[id]), 995);
assert.equal(canonicalItemId(42), 42, "no definitions: unchanged");

// --- Outline traces transparent pixels touching the sprite; fill is the sprite's shape -----
//  . . .
//  . X .
//  . . .
const sprite = new Int32Array(9);
sprite[4] = 0x123456;
const alphaAt = (rgba: Uint8ClampedArray, i: number) => rgba[i * 4 + 3];
const outline = tagSpriteRgba(sprite, 3, 3, "outline", BLUE, 255);
assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => alphaAt(outline, i)), [0, 255, 0, 255, 0, 255, 0, 255, 0]);
assert.deepEqual([...outline.slice(4, 8)], [0, 0, 255, 255], "outline in the tag colour");
const fill = tagSpriteRgba(sprite, 3, 3, "fill", RED, 50);
assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => alphaAt(fill, i)), [0, 0, 0, 0, 50, 0, 0, 0, 0]);

const ITEMS: Record<number, number> = { 385: RED, 1127: GREEN };
const inventorySlots = [{ slot: 0, itemId: 385, quantity: 1 }, { slot: 1, itemId: 995, quantity: 100 }];
const equipmentSlots = [{ slot: 4, itemId: 1127, quantity: 1 }];
const item = (uid: number, itemId: number, x: number, extra: Record<string, unknown> = {}) =>
    ({ uid, itemId, itemQuantity: 1, itemQuantityMode: 2, _absX: x, _absY: 10, _absWidth: 36, _absHeight: 32, ...extra });
const groups: Record<number, any[]> = {
    149: [{ uid: 149 << 16, children: [item(149 << 16, 385, 0), item(149 << 16, 995, 40), item(149 << 16, 385, 80, { hidden: true })] }],
    387: [item((387 << 16) | 17, 1127, 200)],
    12: [{ uid: 12 << 16, children: [item(12 << 16, 385, 300)] }],
};
/** The item slots a player can right-click, by component. */
const slot = (group: number, child: number, itemId: number, name: string, actions: string[]) =>
    ({ uid: (group << 16) | child, parentUid: -1, groupId: group, fileId: child, childIndex: -1, itemId, name, x: 0, y: 0, width: 36, height: 32, actions, children: [] });
/** A worn slot's parts, made by a script. */
const parts = (group: number, child: number, ...items: { itemId: number; hidden?: boolean }[]) =>
    items.map((item, childIndex) => ({ uid: (group << 16) | (0x8000 + child * 8 + childIndex), parentUid: (group << 16) | child, groupId: group, fileId: -1, childIndex, ...item }));
const shark = slot(149, 0, 385, "Shark", ["Eat", "Drop", "Examine"]);
const platebody: any = { ...slot(387, 17, -1, "Rune platebody", ["Remove", "Examine"]), children: parts(387, 17, { itemId: -1 }, { itemId: 1127 }) };
const bankSide = slot(15, 3, 385, "Shark", ["Deposit-1", "Examine"]);
const bankGrid = slot(12, 13, 385, "Shark", ["Withdraw-1", "Examine"]);
const quiver: any = { ...slot(387, 28, -1, "Dragon arrow", ["Remove", "Examine"]), children: parts(387, 28, { itemId: 995, hidden: true }, { itemId: -1 }, { itemId: 1127 }) };
const emptyWorn: any = { ...slot(387, 18, -1, "", ["Remove"]), children: parts(387, 18, { itemId: -1 }, { itemId: -1 }) };
const components = new Map<number, any>([shark, platebody, quiver, emptyWorn, bankSide, bankGrid].map((w) => [w.uid, w]));
const client: any = {
    gameState: 30,
    inventory: { getSlots: () => inventorySlots },
    equipment: { getSlots: () => equipmentSlots },
    objTypeLoader: { load: (id: number) => objs[id] ?? { noteTemplate: -1, placeholderTemplate: -1 } },
    widgetManager: {
        getWidgetsForGroup: (group: number) => groups[group] ?? [],
        isEffectivelyHidden: () => false,
        getWidgetFlags: () => ~1,
        getWidgetOpMask: () => -1,
        getWidgetByUid: (uid: number) => components.get(uid),
        findComponentChild: (parent: any, index: number) => parent.children[index],
    },
};

async function pluginChecks(): Promise<void> {
    const config = inject(ConfigManager);
    // Menu Swapper leaves other interfaces' item menus alone.
    const swapper = new MenuSwapperPlugin();
    const worn: MenuTransformContext = { surface: "widget", menu: true, widgetId: platebody.uid, childIndex: -1, itemId: 1127 };
    const base: SimpleMenuEntry[] = [{ option: "Remove", target: "Rune platebody" }, { option: "Cancel", target: "" }];
    assert.equal(swapper.transformMenuEntries(base, worn), base, "menu swapper ignores worn items");

    const bus = new EventBus();
    client.runeLite = { menus: new MenuEventSource(client, bus) };
    setMenuEventHooks(client.runeLite.menus);
    const plugin = new InventoryTagsPlugin(client);
    await plugin.start();
    bus.register(plugin);
    for (const [id, color] of Object.entries(ITEMS)) plugin.setTag(Number(id), color);
    assert.equal(config.getConfiguration("inventorytags", "tag_385"), JSON.stringify({ color: "#ff0000" }), "RuneLite's tag_<itemId> key");
    plugin.setTag(996, BLUE);
    assert.equal(plugin.getTag(995), BLUE, "a noted item tags its real item");
    plugin.unsetTag(995);
    assert.ok(config.getConfiguration("inventorytags", "tag_995") == null, "Reset removes the key");

    /** An element's menu as the client builds it, opened with a right click. */
    const derive = (widget: any, pass?: "opening") => deriveMenuEntriesForWidget(widget, false, client.widgetManager.getWidgetFlags,
        client.widgetManager.getWidgetByUid, client.widgetManager.getWidgetOpMask, pass);
    const open = (widget: any) => openPluginMenu(widgetEntriesToSimple(derive(widget, "opening") as any, { ui: {}, chosenWidget: widget, scheduleRender() {} }));
    const tagMenu = (widget: any) => open(widget).find((e) => e.option === INVENTORY_TAG_OPTION)?.subEntries;
    const click = (entries: SimpleMenuEntry[] | undefined, option: string) => {
        const entry = entries?.find((e) => e.option === option);
        assert.ok(entry, option);
        clickMenuEntry(entry, () => entry.onClick?.());
    };
    assert.ok(!options(open(shark)).includes(INVENTORY_TAG_OPTION), "no submenu without Shift");
    ClientState.setKeybindState(SHIFT, true);
    try {
        const menu = open(shark);
        assert.deepEqual(options(menu), ["Eat", "Drop", "Examine", INVENTORY_TAG_OPTION, "Cancel"]);
        assert.equal(menu[3].target, menu[2].target, "named after the item");
        assert.match(menu[3].target ?? "", /Shark/);
        assert.deepEqual(options(tagMenu(shark)!), ["<col=00ff00>Color</col>", "Pick", "Reset"],
            "the worn item's green offered; the item's own red left out");
        click(tagMenu(shark), "<col=00ff00>Color</col>");
        assert.equal(plugin.getTag(385), GREEN, "a Color entry tags the item");
        click(tagMenu(shark), "Reset");
        assert.equal(plugin.getTag(385), undefined, "Reset removes the tag");
        assert.deepEqual(options(tagMenu(shark)!), ["<col=00ff00>Color</col>", "Pick"], "no Reset without a tag");
        plugin.setTag(385, RED);

        click(tagMenu(platebody), "<col=ff0000>Color</col>");
        assert.equal(plugin.getTag(1127), RED, "the item in a worn slot");
        plugin.setTag(1127, GREEN);
        assert.equal(tagMenu(emptyWorn), undefined, "an empty slot has nothing to tag");
        assert.ok(tagMenu(bankSide), "bank side inventory");
        assert.equal(tagMenu(bankGrid), undefined, "the bank's own grid is not tagged (as in RuneLite)");
        assert.ok(!options(derive(shark)).includes(INVENTORY_TAG_OPTION), "only the opened menu gets it");
        Object.assign(ClientState, { isSpellSelected: true, selectedSpellTargetMask: 0x20, selectedSpellActionName: "Use", selectedSpellName: "Knife" });
        assert.deepEqual(options(derive(shark)), ["Use", "Cancel"]);
        assert.equal(tagMenu(shark), undefined, "not while you use an item on it");
        const addRow = (entries: SimpleMenuEntry[]) => [...entries.slice(0, -1), { option: "Swap", target: "" }, entries.at(-1)!];
        setMenuTransform(addRow);
        assert.equal(tagMenu(shark), undefined, "nor with another plugin's option in that menu");
        ClientState.isSpellSelected = false;
        assert.equal(open(shark).find((e) => e.option === INVENTORY_TAG_OPTION)!.target, menu[2].target, "still named after the item");
        setMenuTransform(undefined);

        click(tagMenu(quiver), "<col=ff0000>Color</col>");
        assert.equal(plugin.getTag(1127), RED, "the ammunition in Dizana's quiver, not the hidden item");
        plugin.setTag(1127, GREEN);
    } finally {
        ClientState.setKeybindState(SHIFT, false);
    }

    // Overlay: visible tagged items in tagged interfaces only.
    const signature = () => plugin.widgetOverlay.signature();
    const drawn = () => {
        const calls: string[] = [];
        const renderer: any = {
            getTexture: (key: string) => ({ tex: 1, key }),
            drawTexture: (tex: any) => calls.push(tex.key.split(":")[1]),
            drawRect: () => calls.push("underline"),
            createTextureFromCanvas: () => undefined,
            deleteTexture: () => true,
        };
        const rects = plugin.widgetOverlay.draw({ renderer } as any);
        return { calls, rects };
    };
    let result = drawn();
    assert.deepEqual(result.calls, ["outline", "outline"], "default: outline only, inventory shark and worn platebody");
    assert.equal(result.rects.length, 2, "hidden slots, untagged items and the bank grid are skipped");
    config.setConfigValue(InventoryTagsConfig, "showTagOutline", false);
    config.setConfigValue(InventoryTagsConfig, "tagFill", true);
    config.setConfigValue(InventoryTagsConfig, "tagUnderline", true);
    result = drawn();
    assert.deepEqual(result.calls, ["fill", "underline", "fill", "underline"]);
    config.setConfigValue(InventoryTagsConfig, "fillOpacity", 0);
    assert.deepEqual(drawn().calls, ["underline", "underline"], "fill opacity 0 draws no fill");
    // Texture sources: RuneLite's outline traces the bordered image, the fill the plain one,
    // both without quantity text; the image comes from the draw context on either renderer.
    const requested: string[] = [];
    const uncached: any = {
        renderer: { getTexture: () => undefined, drawTexture() {}, drawRect() {}, createTextureFromCanvas() {}, deleteTexture: () => true },
        itemImage: (itemId: number, quantity: number, outline: number) => {
            requested.push(`${itemId}x${quantity}:${outline}`);
            return undefined;
        },
    };
    config.setConfigValue(InventoryTagsConfig, "showTagOutline", true);
    config.setConfigValue(InventoryTagsConfig, "fillOpacity", 50);
    plugin.widgetOverlay.draw(uncached);
    assert.deepEqual(requested, ["385x1:0", "385x1:1", "1127x1:0", "1127x1:1"]);
    config.setConfigValue(InventoryTagsConfig, "showTagOutline", false);
    config.setConfigValue(InventoryTagsConfig, "fillOpacity", 0);

    const before = signature();
    assert.equal(signature(), before, "a stable scene keeps its signature");
    config.setConfigValue(InventoryTagsConfig, "tagUnderline", false);
    assert.notEqual(signature(), before, "a display change redraws");

    client.gameState = 10;
    assert.equal(signature(), "", "nothing while logged out");
    client.gameState = 30;
    bus.unregister(plugin);
    await plugin.stop();
    assert.equal(signature(), "", "nothing once stopped");
}

pluginChecks()
    .then(() => console.log("inventory tags tests passed"))
    .catch((err) => {
        console.error(err);
        process.exit(1);
    });
