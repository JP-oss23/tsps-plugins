import type { Plugin } from "@runelite/client/plugins/Plugin";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { ClientState } from "../game/ClientState";
import { NpcEcs } from "../game/ecs/NpcEcs";
import { createPrimaryWidgetActionResolver } from "../game/widgets/input/widgetPrimaryAction";
import { MenuTargetType, type OsrsMenuEntry } from "../rs/MenuEntry";
import { MenuEventSource } from "../runelite/impl/MenuEventSource";
import { widgetEntriesToSimple, worldEntriesToSimple } from "../ui/menu/MenuBridge";
import { chooseDefaultMenuEntry, type SimpleMenuEntry } from "../ui/menu/MenuEngine";
import { clickMenuEntry, openPluginMenu, setMenuEventHooks } from "../ui/menu/menuEvents";
import { deriveMenuEntriesForWidget, setMenuObjTypeLookup } from "../widgets/menu/utils";

const SHIFT = 81;
type Ops = (string | null)[];

/**
 * A client whose menus are built and opened by the client's own code, for plugins that change them.
 * Menus are written and returned as the player sees them, top first.
 */
export class MenuFixture {
    readonly bus = new EventBus();
    readonly npcTypes = new Map<number, any>();
    readonly locTypes = new Map<number, any>();
    readonly objTypes = new Map<number, any>();
    readonly widgets = new Map<number, any>();
    readonly messages: string[] = [];
    /** Interface ops the clicks sent. */
    readonly sent: { option: string; opIndex: number; opSubIndex?: number; slot: number; itemId: number }[] = [];
    readonly client: any;
    private readonly npcs = new NpcEcs(64);
    private readonly manager: any = {
        getWidgetFlags: () => ~1, getWidgetOpMask: () => -1, getWidgetByUid: (uid: number) => this.widgets.get(uid), canSendResumePauseButton: () => true,
        findComponentChild: (parent: any, index: number) => [...this.widgets.values()].find((w) => w.parentUid === parent?.uid && w.childIndex === index),
        invalidateWidgetRender() {}, invalidateAll() {},
    };

    constructor() {
        ClientState.clearItemSelection();
        ClientState.isSpellSelected = false;
        this.client = {
            npcEcs: this.npcs, varManager: {}, widgetManager: this.manager, menuActiveSimpleEntries: [],
            npcTypeLoader: { load: (id: number) => this.npcTypes.get(id) },
            locTypeLoader: { load: (id: number) => this.locTypes.get(id) },
            objTypeLoader: { load: (id: number) => this.objTypes.get(id) },
            addGameMessage: (text: string) => void this.messages.push(text),
            handleWidgetAction: (event: any) => void this.sent.push({ option: event.option, opIndex: event.opIndex, opSubIndex: event.opSubIndex, slot: event.slot, itemId: event.itemId }),
        };
        this.client.runeLite = { menus: new MenuEventSource(this.client, this.bus) };
        setMenuEventHooks(this.client.runeLite.menus);
        setMenuObjTypeLookup((id) => this.objTypes.get(id));
    }

    async start<T extends Plugin>(plugin: T): Promise<T> {
        await plugin.start();
        this.bus.register(plugin);
        return plugin;
    }

    /** Runs with Shift held, or not. */
    shift<T>(held: boolean, run: () => T): T {
        ClientState.setKeybindState(SHIFT, held);
        try {
            return run();
        } finally {
            ClientState.setKeybindState(SHIFT, false);
        }
    }

    /** An NPC with its ops by number, and the options of its menu. `definition` is what its type says when that differs. */
    npc(name: string, id: number, index: number, ops: Ops, definition: Ops = ops): OsrsMenuEntry[] {
        this.npcTypes.set(id, { id, name, size: 1, actions: definition, params: new Map() });
        if (this.npcs.getEcsIdForServer(index) === undefined) {
            this.npcs.setServerMapping(this.npcs.createNpc(50, 50, id, 1, 64, 64, 0, 0, 3200, 3200), index);
        }
        return this.options({ targetType: MenuTargetType.NPC, targetId: id, targetName: name, npcServerId: index, mapX: 1, mapY: 1 }, ops);
    }

    loc(name: string, id: number, ops: Ops, tile = 10): OsrsMenuEntry[] {
        if (!this.locTypes.has(id)) this.locTypes.set(id, { id, name, actions: ops, params: new Map() });
        return this.options({ targetType: MenuTargetType.LOC, targetId: id, targetName: name, mapX: tile, mapY: tile }, ops);
    }

    groundItem(name: string, id: number, ops: Ops): OsrsMenuEntry[] {
        return this.options({ targetType: MenuTargetType.OBJ, targetId: id, targetName: name, mapX: 11, mapY: 11 }, ops);
    }

    private options(target: Partial<OsrsMenuEntry>, ops: Ops): OsrsMenuEntry[] {
        // The game adds Examine last, so on top, and sorts it down.
        return [
            { ...target, targetLevel: -1, option: "Examine" },
            ...ops.flatMap((option, actionIndex) => (option ? [{ ...target, targetLevel: -1, option, actionIndex }] : [])),
        ] as OsrsMenuEntry[];
    }

    /** The scene's menu: these options over Walk here and Cancel. */
    world(...targets: OsrsMenuEntry[][]): SimpleMenuEntry[] {
        const end = ["Walk here", "Cancel"].map((option) => ({ option, targetType: MenuTargetType.NONE, targetId: -1, targetName: "", targetLevel: -1 }));
        return worldEntriesToSimple([...targets.flat(), ...(end as OsrsMenuEntry[])].reverse());
    }

    /** An item in slot 3 of a component. `actions` are the component's ops from 1, and `subs` a submenu by op. */
    slot(component: number, itemId: number, name: string, actions: Ops, more: { targetVerb?: string; subs?: Record<number, string[]> } = {}): any {
        const uid = component + 0x8003;
        const widget = {
            uid, parentUid: component, groupId: component >>> 16, fileId: -1, childIndex: 3, itemId, name: `<col=ff9040>${name}</col>`,
            x: 0, y: 0, width: 36, height: 32, actions, targetVerb: more.targetVerb, submenuActions: actions.map((_, i) => more.subs?.[i + 1] ?? null),
            eventHandlers: { onOp: {} },
        };
        this.widgets.set(component, { uid: component, parentUid: -1, groupId: component >>> 16, fileId: component & 0xffff });
        this.widgets.set(uid, widget);
        return widget;
    }

    /** A backpack item with its item ops 1-5, Use and Examine, and its definition. */
    held(itemId: number, name: string, ops: Ops, more: { shiftClickIndex?: number; subs?: Record<number, string[]> } = {}): any {
        // -2 is the cache's "not set": Drop, when the item has it.
        const shiftClickIndex = more.shiftClickIndex ?? -2;
        const getShiftClickIndex = () => (shiftClickIndex !== -2 ? shiftClickIndex : ops[4] === "Drop" ? 4 : -1);
        this.objTypes.set(itemId, { id: itemId, name, inventoryActions: ops, shiftClickIndex, getShiftClickIndex, params: new Map() });
        const at = [2, 3, 4, 6, 7];
        const actions: Ops = new Array(10).fill(null);
        ops.forEach((op, i) => (actions[at[i] - 1] = op));
        actions[9] = "Examine";
        return this.slot(149 << 16, itemId, name, actions, { targetVerb: "Use", subs: Object.fromEntries(Object.entries(more.subs ?? {}).map(([i, rows]) => [at[Number(i)], rows])) });
    }

    private derive(widget: any, pass?: "opening"): SimpleMenuEntry[] {
        return deriveMenuEntriesForWidget(widget, false, this.manager.getWidgetFlags, this.manager.getWidgetByUid, this.manager.getWidgetOpMask, pass);
    }

    /** The menu of an interface element under the mouse. */
    hover(widget: any): SimpleMenuEntry[] {
        return this.derive(widget);
    }

    /** What a left click on an interface element does. */
    primary(widget: any): { option: string; opIndex?: number; opensMenu?: boolean; entry?: SimpleMenuEntry } {
        const host: any = { getSpellSelection: () => ({ getWidgetTargetMask: () => 0 }), getLeftClickOpensMenu: () => false };
        return createPrimaryWidgetActionResolver(host, {} as any, this.manager, {} as any)(widget) as any;
    }

    /** The opened menu of an interface element. */
    openWidget(widget: any): SimpleMenuEntry[] {
        return this.open(widgetEntriesToSimple(this.derive(widget, "opening") as any, { ui: {}, chosenWidget: widget, scheduleRender() {} }));
    }

    open(rows: SimpleMenuEntry[]): SimpleMenuEntry[] {
        return openPluginMenu(rows);
    }
}

export const options = (rows: readonly SimpleMenuEntry[] | undefined): string[] => (rows ?? []).map((row) => row.option);
export const leftClick = (rows: SimpleMenuEntry[]): SimpleMenuEntry | undefined => chooseDefaultMenuEntry(rows, {});
export const find = (rows: readonly SimpleMenuEntry[] | undefined, option: string): SimpleMenuEntry | undefined => rows?.find((row) => row.option === option);
/** Clicks a row of an opened menu. */
export const click = (row: SimpleMenuEntry | undefined): void => {
    if (!row) throw new Error("no such menu row");
    clickMenuEntry(row, () => row.onClick?.());
};
