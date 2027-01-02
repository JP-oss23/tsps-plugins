import { strict as assert } from "node:assert";
import { collectHelperWidgets } from "../game/plugins/questhelper/QuestHelperSnapshot";
import { SnapshotReuse } from "../game/plugins/questhelper/QuestHelperReuse";
import type { HelperWidget } from "../game/plugins/questhelper/QuestHelperProtocol";
import { WidgetManager } from "../widgets/WidgetManager";

// Quest Helper reuses its last widget walk while nothing it read has changed: the shape through
// WidgetManager.structureVersion, every field by comparison. Each write below goes straight to
// the node, with no invalidation, as scripts, packets and plugins can.

const ROOT = 162;
const MODAL = 231;
const HOST = (ROOT << 16) | 5;

const makeManager = (children: number[]) => new WidgetManager({} as never, {
    loadWidgetGroup(groupId: number) {
        const node = (fileId: number, parentUid = -1): any => ({
            uid: (groupId << 16) | fileId, id: (groupId << 16) | fileId, groupId, fileId, parentUid, childIndex: -1,
            type: 0, rawX: 0, rawY: 0, rawWidth: 200, rawHeight: 200, x: 0, y: 0, width: 200, height: 200,
            hidden: false, isHidden: false, text: "",
        });
        const root = node(0);
        const widgets = new Map<number, any>([[root.uid, root]]);
        for (const child of children) widgets.set((groupId << 16) | child, node(child, root.uid));
        return { root, widgets };
    },
    unloadGroup() {},
} as never);
const manager = makeManager([4, 5, 6]);
manager.setRootInterface(ROOT);

const find = (widgets: (HelperWidget | null)[] | undefined, uid: number): HelperWidget | undefined => {
    for (const w of widgets ?? []) {
        if (!w) continue;
        if (w.runtimeId === uid) return w;
        const hit = find(w.staticChildren, uid) ?? find(w.dynamicChildren, uid) ?? find(w.nestedChildren, uid);
        if (hit) return hit;
    }
    return undefined;
};
const widget = (uid: number) => manager.getWidgetByUid(uid)!;

let last = collectHelperWidgets(manager);
assert.ok(find(last, (ROOT << 16) | 4), "the root's static children are walked");
assert.equal(collectHelperWidgets(manager), last, "an unchanged tree hands back the same walk");

const changed = (why: string) => {
    const next = collectHelperWidgets(manager);
    assert.notEqual(next, last, why);
    assert.equal(collectHelperWidgets(manager), next, `${why}: and is reused again after`);
    last = next;
    return next;
};

// Field writes with no invalidation.
widget((ROOT << 16) | 4).text = "Talk-to";
assert.equal(find(changed("a text write"), (ROOT << 16) | 4)?.text, "Talk-to");
widget((ROOT << 16) | 4).itemId = 1944;
assert.equal(find(changed("an item write"), (ROOT << 16) | 4)?.itemId, 1944);
widget((ROOT << 16) | 6)._absX = 37;
assert.equal(find(changed("a layout write"), (ROOT << 16) | 6)?.bounds?.x, 37);
widget((ROOT << 16) | 6).opBase = "Pick";
assert.equal(find(changed("an op base write"), (ROOT << 16) | 6)?.name, "Pick");

// A parent's hidden flag hides everything under it.
widget((ROOT << 16) | 0).hidden = true;
assert.equal(find(changed("hiding the root"), (ROOT << 16) | 6)?.hidden, true);
widget((ROOT << 16) | 0).hidden = false;
assert.equal(find(changed("showing it again"), (ROOT << 16) | 6)?.hidden, false);

// Shape: an interface opens in a container and closes again.
manager.openSubInterface(HOST, MODAL, 0);
assert.ok(find(changed("an opened interface"), (MODAL << 16) | 4), "its widgets are walked");
widget((MODAL << 16) | 4).text = "Second page";
assert.equal(find(changed("a write in the opened interface"), (MODAL << 16) | 4)?.text, "Second page");
manager.closeSubInterface(HOST);
assert.equal(find(changed("a closed interface"), (MODAL << 16) | 4), undefined, "its widgets are gone");

// Dynamic children: a CC_CREATE-style slot, then a slot swapped in place.
const parent = widget((ROOT << 16) | 4);
const child: any = { uid: 0x7fff0001, id: parent.uid, groupId: ROOT, fileId: -1, parentUid: parent.uid, childIndex: 0,
    type: 4, x: 0, y: 0, width: 10, height: 10, hidden: false, isHidden: false, text: "One" };
parent.children = [child];
manager.registerWidget(child);
assert.equal(find(changed("a created child"), child.uid)?.text, "One");
const swapped: any = { ...child, uid: 0x7fff0002, text: "Two" };
parent.children[0] = swapped;
assert.equal(find(changed("a slot swapped without registering"), swapped.uid)?.text, "Two");
swapped.childIndex = -1;
swapped.fileId = 3;
assert.equal(find(changed("a slot no longer a runtime child"), swapped.uid), undefined);

// A widget created elsewhere moves the counter but leaves the walk; a mount swapped for another shows.
manager.registerWidget({ ...swapped, uid: 0x7fff0003, childIndex: 1 });
assert.equal(collectHelperWidgets(manager), last, "a widget outside the walked tree changes nothing");
manager.openSubInterface(HOST, MODAL, 0);
changed("an interface opened again");
manager.openSubInterface(HOST, 232, 0);
const other = changed("another interface in its place");
assert.ok(find(other, (232 << 16) | 4) && !find(other, (MODAL << 16) | 4), "only the new one is walked");
manager.closeSubInterface(HOST);
changed("and closed");

// The digest of a reused walk is not recomputed.
const reuse = new SnapshotReuse();
const snapshot: any = { widgets: last };
const first = reuse.prepare("s", snapshot).digests?.widgets;
reuse.accept("s", { widgets: first });
assert.equal(reuse.prepare("s", { widgets: collectHelperWidgets(manager) } as any).reuse?.widgets, first, "the same walk is named by the held digest");

// The mouse-over text of every top level is rebuilt each frame: its widgets are not sent, and new
// ones leave the digest as it was.
const TOPLEVELS = [[548, 5], [161, 37], [164, 69], [165, 36], [601, 132]];
let uid = 0x7fff1000;
const slot = (parent: any, childIndex: number, fields: object): any => ({ uid: uid++, id: parent.uid, groupId: parent.groupId,
    fileId: -1, parentUid: parent.uid, childIndex, type: 4, x: 0, y: 0, width: 36, height: 32, hidden: false, isHidden: false, ...fields });
for (const [group, component] of TOPLEVELS) {
    const top = makeManager([component]);
    top.setRootInterface(group);
    const mouseover = top.getWidgetByUid((group << 16) | component)!;
    const digests = new SnapshotReuse();
    const send = (text: string) => {
        const child = slot(mouseover, 0, { text });
        mouseover.children = [child];
        top.registerWidget(child);
        const widgets = collectHelperWidgets(top);
        assert.deepEqual(find(widgets, mouseover.uid)?.dynamicChildren, [], `${group}: the text's widgets are not sent`);
        return digests.prepare("s", { widgets } as any);
    };
    digests.accept("s", { widgets: send("Walk here").digests?.widgets });
    assert.ok(send("Walk here").reuse?.widgets, `${group}: the same text made again is not sent again`);
    assert.ok(send("Talk-to Hans").reuse?.widgets, `${group}: nor is another text`);
    const walk = collectHelperWidgets(top);
    send("Walk here");
    assert.equal(collectHelperWidgets(top), walk, `${group}: nor does it walk the tree again`);
}

// The bank's item slots are not sent either, however many there are; the open bank still is.
const BANKMAIN = 12, BANK_ITEMS = (BANKMAIN << 16) | 12;
const withBank = makeManager([5, 12]);
withBank.setRootInterface(ROOT);
withBank.openSubInterface(HOST, BANKMAIN, 0);
const items = withBank.getWidgetByUid(BANK_ITEMS)!;
const size = () => JSON.stringify(collectHelperWidgets(withBank)).length;
const emptyBank = size();
items.children = Array.from({ length: 1400 }, (_, i) => slot(items, i, { itemId: i + 1, itemQuantity: 5, opBase: "Item" }));
for (const child of items.children) withBank.registerWidget(child!);
assert.equal(size(), emptyBank, "a full bank adds nothing to the widget tree");
const openBank = collectHelperWidgets(withBank);
assert.equal(find(openBank, BANK_ITEMS)?.hidden, false, "the engine still sees the open bank");
items.children[0]!.itemQuantity = 4;
assert.equal(collectHelperWidgets(withBank), openBank, "a withdrawal is no change to the tree");
withBank.closeSubInterface(HOST);
assert.equal(find(collectHelperWidgets(withBank), BANK_ITEMS), undefined, "a closed bank is gone");

console.log("quest helper widget walk reuse passed");
