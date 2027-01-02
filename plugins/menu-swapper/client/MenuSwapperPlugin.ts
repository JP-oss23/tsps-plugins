import { mapVariation } from "@runelite/client/game/ItemVariationMapping";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { MenuAction } from "@runelite/api/MenuAction";
import type { ConfigChanged, MenuEntryAdded, MenuOpened, PostMenuSort } from "@runelite/api/events";
import { ClientImpl } from "../../../runelite/impl/ClientImpl";
import { ClientState } from "../../ClientState";
import type { OsrsClient } from "../../OsrsClient";
import { createBrowserMenuSwapperPluginPersistence } from "./BrowserMenuSwapperPersistence";
import { MenuEntrySwapperConfig } from "./MenuEntrySwapperConfig";
import { builtInSwap } from "./builtInSwaps";
import {
    customSwap, exchange, GROUND_ITEM_OPS, isInterfaceOp, isShopMenu, isWalkHere, NPC_OPS, targetOf, WALK_HERE, type SwapContext, type SwapTarget,
} from "./menuSwaps";
import { addSwapSubmenus } from "./swapSubmenus";
import type {
    MenuSwap,
    MenuSwapKind,
    MenuSwapperPluginConfig,
    MenuSwapperPluginPersistence,
    MenuSwapperPluginState,
    MenuSwapRules,
} from "./types";

const DEFAULT_CONFIG: MenuSwapperPluginConfig = Object.freeze({
    enabled: true,
    swaps: {},
    shiftSwaps: {},
});

function withDefaults(
    saved: Partial<MenuSwapperPluginConfig> | undefined,
): MenuSwapperPluginConfig {
    return {
        enabled: saved?.enabled ?? DEFAULT_CONFIG.enabled,
        swaps: byBaseItem(saved?.swaps),
        shiftSwaps: byBaseItem(saved?.shiftSwaps),
    };
}

/**
 * Item swaps are kept under the item's base variation, as RuneLite; older saves used the exact id.
 * Ground-item swaps (`obj:` keys) from the old Menu Swapper are dropped: RuneLite has none.
 */
function byBaseItem(swaps: MenuSwapperPluginConfig["swaps"] | undefined): MenuSwapperPluginConfig["swaps"] {
    const kept = Object.entries(swaps ?? {}).filter(([key]) => !key.startsWith("obj:"));
    const entries = kept.map(([key, swap]) => {
        const item = /^item:(\d+)$/.exec(key);
        return [item ? `item:${mapVariation(Number(item[1]))}` : key, swap, key] as const;
    });
    const out: MenuSwapperPluginConfig["swaps"] = {};
    // A swap saved under the base id wins over one converted to it.
    for (const [base, swap, key] of entries) if (base === key) out[base] = swap;
    for (const [base, swap] of entries) out[base] ??= swap;
    return out;
}

/**
 * RuneLite's Menu Entry Swapper: its built-in swaps, set in its settings, and Shift + right-click
 * on a target for "Swap left-click" / "Swap shift-click". Swaps are saved per NPC, object or item id,
 * and for an item in another interface (the bank) per component and item.
 */
export class MenuSwapperPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Menu Entry Swapper",
        description: "Choose the left-click and shift-click options of things.",
        tags: ["menu"],
        configKey: "menuentryswapper",
        // Off until the player turns it on, as in RuneLite.
        enabledByDefault: false,
    };
    static config = MenuEntrySwapperConfig;
    static subscribe = { onMenuEntryAdded: {}, onPostMenuSort: {}, onMenuOpened: {} };

    private readonly settings = inject(MenuEntrySwapperConfig);
    /** The settings as one object, read again after any of them changes. */
    private rules?: MenuSwapRules;
    private readonly persistence?: MenuSwapperPluginPersistence;
    private config: MenuSwapperPluginConfig;
    private state: MenuSwapperPluginState;
    private version = 0;
    private readonly client: ClientImpl;

    constructor(persistence?: MenuSwapperPluginPersistence, private readonly osrsClient: OsrsClient = inject<OsrsClient>(CLIENT_TOKEN)) {
        super();
        this.client = new ClientImpl(osrsClient);
        this.persistence = persistence ?? createBrowserMenuSwapperPluginPersistence("osrs.plugin.menu_swapper.v1");
        this.config = withDefaults(this.persistence?.load());
        this.state = { config: this.config, version: this.version };
    }

    protected async startUp(): Promise<void> {
        // Settings changed while it was off were not heard.
        this.rules = undefined;
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() === MenuEntrySwapperConfig.group) this.rules = undefined;
    }

    private swapRules(): MenuSwapRules {
        if (this.rules) return this.rules;
        const rules: Record<string, unknown> = {};
        for (const [key, read] of Object.entries(this.settings)) rules[key] = (read as () => unknown)();
        return (this.rules = rules as unknown as MenuSwapRules);
    }

    getState(): MenuSwapperPluginState {
        return this.state;
    }

    setConfig(next: Partial<MenuSwapperPluginConfig>): void {
        if (next.enabled !== undefined) {
            void this.setPluginEnabled(next.enabled);
        }
        this.config = withDefaults({ ...this.config, ...next, enabled: this.isEnabled() });
        this.version++;
        this.state = { config: this.config, version: this.version };
        this.persistence?.save(this.config);
    }

    /** Saves a swap for a target key (with RuneLite's op index), or clears it when `option` is null. */
    setSwap(kind: MenuSwapKind, key: string, option: string | null, name: string, op?: number, legacyKey?: string): void {
        const field = kind === "left" ? "swaps" : "shiftSwaps";
        const swaps = { ...this.config[field] };
        // A multiloc's old base-id swap goes too, so a reset doesn't bring it back.
        if (legacyKey) delete swaps[legacyKey];
        if (option === null) delete swaps[key];
        else swaps[key] = op === undefined ? { option, name } : { option, name, op };
        this.setConfig({ [field]: swaps });
        this.osrsClient.addGameMessage?.(swapMessage(kind, key, option, name));
    }

    private saved(kind: MenuSwapKind, { key, legacyKey }: SwapTarget): MenuSwap | undefined {
        const swaps = kind === "left" ? this.config.swaps : this.config.shiftSwaps;
        return swaps[key] ?? (legacyKey ? swaps[legacyKey] : undefined);
    }

    /**
     * Walk here swaps, and "Shift-click Walk here" for a target without a shift-click swap. They lower
     * the target's options instead of raising Walk here, which only goes above the targets swapped to it.
     */
    onMenuEntryAdded(event: MenuEntryAdded): void {
        const shift = ClientState.isShiftPressed();
        const entry = event.getMenuEntry();
        if (isInterfaceOp(entry)) return;
        const rules = this.swapRules();
        if (GROUND_ITEM_OPS.includes(entry.getType())) {
            if (shift && rules.groundItemShiftClickWalkHere) entry.setDeprioritized(true);
            return;
        }
        const target = targetOf(this.client, entry);
        if (target?.op === undefined) return;
        const saved = this.saved(shift ? "shift" : "left", target);
        const walks = saved ? isWalkHere(saved) : shift && (target.kind === "npc" ? rules.npcShiftClickWalkHere : rules.objectShiftClickWalkHere);
        if (walks) entry.setDeprioritized(true);
    }

    /** RuneLite walks the menu from the bottom up, each entry's own swap before its built-in ones. */
    onPostMenuSort(_event: PostMenuSort): void {
        const menu = this.client.getMenu();
        const entries = menu.getMenuEntries();
        const shift = ClientState.isShiftPressed();
        const rules = this.swapRules();
        const isShop = isShopMenu(entries);
        // With Shift held only the shift-click swaps count.
        const kind = shift ? "shift" : "left";
        const context: SwapContext = { saved: (target) => this.saved(kind, target), copies: [] };
        const targets = new Map(entries.map((entry) => [entry, targetOf(this.client, entry, isShop)]));
        const hintArrowNpc = this.client.getHintArrowNpc()?.getIndex();
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            const target = targets.get(entry);
            if (target && (target.kind !== "item" || this.kinds(target).includes(kind)) && customSwap(entries, i, target, context)) continue;
            if (isInterfaceOp(entry) && target?.kind !== "item") continue;
            // The NPC with the hint arrow usually needs its Talk-to, for a clue.
            if (hintArrowNpc !== undefined && NPC_OPS.includes(entry.getType()) && entry.getIdentifier() === hintArrowNpc) continue;
            const other = builtInSwap(entries, i, rules, shift);
            if (other >= 0) exchange(entries, i, other);
        }
        menu.setMenuEntries(entries);
        for (const { row, parent } of context.copies) {
            menu.createMenuEntry(-1)
                .setOption(row.getOption())
                .setTarget(row.getTarget() || parent.getTarget())
                .setIdentifier(row.getIdentifier())
                .setType(row.getType() === MenuAction.CC_OP_LOW_PRIORITY ? MenuAction.CC_OP : row.getType())
                .setItemId(row.getItemId())
                .setParam0(row.getParam0())
                .setParam1(row.getParam1())
                .setWorldViewId(row.getWorldViewId())
                .onClick(row.onClick());
        }
    }

    onMenuOpened(_event: MenuOpened): void {
        if (!ClientState.isShiftPressed()) return;
        addSwapSubmenus(this.client, this.client.getMenu(), {
            kinds: (target) => this.kinds(target),
            saved: (kind, target) => this.saved(kind, target),
            save: (kind, { key, legacyKey }, name, chosen) => this.setSwap(kind, key, chosen?.option ?? null, name, chosen?.op, legacyKey),
        });
    }

    /** The swaps the "Customizable" settings allow for this kind of target. */
    private kinds({ kind }: SwapTarget): MenuSwapKind[] {
        const rules = this.swapRules();
        const both = kind === "npc" ? rules.npcCustomization : kind === "loc" ? rules.objectCustomization : kind === "ui";
        return [
            ...(both || (kind === "item" && rules.leftClickCustomization) ? (["left"] as const) : []),
            ...(both || (kind === "item" && rules.shiftClickCustomization) ? (["shift"] as const) : []),
        ];
    }
}

/** RuneLite's chat confirmation of a swap; a held item's says "held", as RuneLite's. */
export function swapMessage(kind: MenuSwapKind, key: string, option: string | null, name: string): string {
    if (key.startsWith("item:")) {
        return option === null
            ? `The default held ${kind}-click option for '${name}' has been reset.`
            : `The default held ${kind} click option for '${name}' has been set to '${option}'.`;
    }
    // RuneLite's wording for an interface's item differs from an NPC's or object's when reset.
    if (option === null && key.startsWith("ui:")) return `The default ${kind}-click option for '${name}' has been reset.`;
    const start = `The default ${kind} click option for '${name}' has been`;
    if (option === null) return `${start} reset.`;
    return option === WALK_HERE ? `${start} set to Walk here.` : `${start} set to '${option}'.`;
}
