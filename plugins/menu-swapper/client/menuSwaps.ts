import { mapVariation } from "@runelite/client/game/ItemVariationMapping";
import type { MenuEntry } from "@runelite/api/Menu";
import { MenuAction } from "@runelite/api/MenuAction";
import { EQUIPMENT, INVENTORY, SHOPSIDE, WORNITEMS } from "@runelite/api/gameval/InterfaceID";
import type { ClientImpl } from "../../../runelite/impl/ClientImpl";
import type { MenuSwap, MenuSwapKind } from "./types";

export const SWAP_LEFT_CLICK = "Swap left-click";
export const SWAP_SHIFT_CLICK = "Swap shift-click";
export const WALK_HERE = "Walk here";

/** RuneLite's saved op for an NPC's or object's Walk here, and for an item's Use. */
export const NO_OP = -1;
/** RuneLite's op for the Use of an item in another interface; its other ops count from 1. */
export const UI_USE_OP = 0;

export const NPC_OPS: readonly MenuAction[] = [
    MenuAction.NPC_FIRST_OPTION, MenuAction.NPC_SECOND_OPTION, MenuAction.NPC_THIRD_OPTION,
    MenuAction.NPC_FOURTH_OPTION, MenuAction.NPC_FIFTH_OPTION,
];
const OBJECT_OPS: readonly MenuAction[] = [
    MenuAction.GAME_OBJECT_FIRST_OPTION, MenuAction.GAME_OBJECT_SECOND_OPTION, MenuAction.GAME_OBJECT_THIRD_OPTION,
    MenuAction.GAME_OBJECT_FOURTH_OPTION, MenuAction.GAME_OBJECT_FIFTH_OPTION,
];
export const GROUND_ITEM_OPS: readonly MenuAction[] = [
    MenuAction.GROUND_ITEM_FIRST_OPTION, MenuAction.GROUND_ITEM_SECOND_OPTION, MenuAction.GROUND_ITEM_THIRD_OPTION,
    MenuAction.GROUND_ITEM_FOURTH_OPTION, MenuAction.GROUND_ITEM_FIFTH_OPTION,
];
const INTERFACE_OPS: readonly MenuAction[] = [MenuAction.CC_OP, MenuAction.CC_OP_LOW_PRIORITY, MenuAction.WIDGET_TARGET];

/** What a menu entry belongs to, and so which saved swap it has. */
export interface SwapTarget {
    kind: "npc" | "loc" | "item" | "ui";
    /** The swap's key: `npc:<id>`, `loc:<id>`, `item:<base id>` or `ui:<component>_<base id>`. */
    key: string;
    /** A multiloc's base-id key, where swaps were saved before they were keyed by its current form. */
    legacyKey?: string;
    /** The op as RuneLite saves it. None for Examine, and for a shop's item, whose swaps go by name. */
    op?: number;
}

/** Java's String.hashCode: RuneLite saves a held item's sub-op swap as its name's hash. */
export function javaHashCode(text: string): number {
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
    return hash;
}

/** RuneLite's saved op for an object's sub-op (a fairy ring favourite), by the sub-op's own number from 1. */
export const packSubOp = (op: number, subOp: number): number => (subOp << 8) | op;

/** A menu target without the "(ID: 1613)" / "(ID: 10528 3091,3244)" tag debug accounts see. */
export const withoutId = (target: string): string => target.replace(/\s*\(ID:[^)]*\)/gi, "");

/** A menu target without colour tags or a combat level: "Banker", not "<col=ffff00>Banker". */
export function plainTargetName(target: string | undefined): string {
    return withoutId(String(target ?? "").replace(/<[^>]*>/g, ""))
        .replace(/\s*\(level-\d+\)\s*$/i, "")
        .trim();
}

export const isExamine = (entry: MenuEntry): boolean => entry.getOption() === "Examine";

/** An option of an interface's component, not of something in the world. */
export const isInterfaceOp = (entry: MenuEntry): boolean => INTERFACE_OPS.includes(entry.getType());

/** An item being sold to a shop: it follows the swaps it has in the inventory, by the option's name. */
export const isShopMenu = (entries: readonly MenuEntry[]): boolean =>
    entries.some((entry) => entry.getParam1() >>> 16 === SHOPSIDE && isInterfaceOp(entry) && /^sell(?:\s+\d+)?$/i.test(entry.getOption()));

/**
 * The key an interface item's swaps are saved under: its component and, for a slot in a container,
 * its base variation. None for the inventory and worn equipment.
 */
export function uiSwapKey(componentId: number, childIndex: number, itemId: number): string | undefined {
    const group = componentId >>> 16;
    if (group === INVENTORY || group === WORNITEMS || group === EQUIPMENT) return undefined;
    return childIndex < 0 ? `ui:${componentId}` : `ui:${componentId}_${mapVariation(itemId)}`;
}

/** The target of one of an NPC's, object's or interface item's own options (or its Examine). */
export function targetOf(client: ClientImpl, entry: MenuEntry, isShop = false): SwapTarget | undefined {
    const type = entry.getType();
    const npcOp = NPC_OPS.indexOf(type);
    if (npcOp >= 0 || type === MenuAction.EXAMINE_NPC) {
        const id = entry.getNpc()?.getTransformedComposition()?.getId();
        return id === undefined ? undefined : { kind: "npc", key: `npc:${id}`, op: npcOp < 0 ? undefined : npcOp };
    }
    const objectOp = OBJECT_OPS.indexOf(type);
    if (objectOp >= 0 || type === MenuAction.EXAMINE_OBJECT) {
        const base = entry.getIdentifier();
        // The copy of a submenu's row, with its number in the top byte.
        if (base > 0xffffff) return undefined;
        // A multiloc's swaps are saved under its current form.
        const id = client.getObjectDefinition(base)?.getImpostor()?.getId() ?? base;
        return { kind: "loc", key: `loc:${id}`, op: objectOp < 0 ? undefined : objectOp, ...(id !== base && { legacyKey: `loc:${base}` }) };
    }
    const itemId = entry.getItemId();
    if (itemId < 0 || !(INTERFACE_OPS.includes(type) || type === MenuAction.EXAMINE_ITEM)) return undefined;
    const isUse = type === MenuAction.WIDGET_TARGET;
    if (isShop || entry.getParam1() >>> 16 === INVENTORY) {
        const itemOp = entry.getItemOp();
        return { kind: "item", key: `item:${mapVariation(itemId)}`, op: isShop ? undefined : isUse ? NO_OP : itemOp > 0 ? itemOp - 1 : undefined };
    }
    const key = uiSwapKey(entry.getParam1(), entry.getParam0(), itemId);
    if (!key) return undefined;
    return { kind: "ui", key, op: isUse ? UI_USE_OP : type === MenuAction.EXAMINE_ITEM ? undefined : entry.getIdentifier() };
}

/** A saved swap is this option: by op as RuneLite, or by name where one of them has no op. */
export const isSaved = (swap: MenuSwap, op: number | undefined, option: string): boolean =>
    swap.op !== undefined && op !== undefined ? swap.op === op : swap.option.toLowerCase() === option.toLowerCase();

/** An NPC's or object's swap to Walk here. */
export const isWalkHere = (swap: MenuSwap): boolean => swap.op === NO_OP || swap.option.toLowerCase() === "walk here";

/** What a walk through the menu needs beside the menu itself. */
export interface SwapContext {
    /** The target's saved swap for the button and key held now. */
    saved(target: SwapTarget): MenuSwap | undefined;
    /** Copies of submenu rows to put on top once the menu has been walked. */
    copies: { row: MenuEntry; parent: MenuEntry }[];
}

/** Exchanges two entries. Item op 4 and 5 are low priority, which only a right click reaches, so both become normal ops. */
export function exchange(entries: MenuEntry[], a: number, b: number): void {
    if (a === b) return;
    [entries[a], entries[b]] = [entries[b], entries[a]];
    for (const entry of [entries[a], entries[b]]) {
        if (entry.getType() === MenuAction.CC_OP_LOW_PRIORITY) entry.setType(MenuAction.CC_OP);
    }
}

/**
 * RuneLite's swapMenuEntry for the player's own swaps, on the entry at `index` (bottom first). True
 * when the entry's built-in swaps are skipped: always for an item or object with a saved swap, and
 * for an NPC only when this entry was its swap.
 */
export function customSwap(entries: MenuEntry[], index: number, target: SwapTarget, context: SwapContext): boolean {
    const entry = entries[index];
    const top = entries.length - 1;
    const isWorld = target.kind === "npc" || target.kind === "loc";
    const swap = context.saved(target);
    // Walk here works by lowering the target's options, before the menu is sorted.
    if (!swap || (isWorld && isWalkHere(swap))) return false;
    const isSwap = isSaved(swap, target.op, entry.getOption());
    if (target.kind === "npc") {
        if (!isSwap) return false;
        // Past the NPC options above it, other NPCs' too, but not past an object or Walk here.
        let to = index;
        while (to < top && NPC_OPS.includes(entries[to + 1].getType())) to++;
        exchange(entries, index, to);
        return true;
    }
    if (target.kind === "item" && swap.op === NO_OP) {
        // Each option above Use trades places with it in turn, so the others keep their order.
        for (let i = index - 1; i >= 0; i--) {
            if (entries[i].getType() !== MenuAction.WIDGET_TARGET) continue;
            exchange(entries, i, index);
            break;
        }
        return true;
    }
    if (isSwap) exchange(entries, index, top);
    else if (isSubOp(target.kind, swap.op) && target.op !== undefined && target.op >= 0) {
        // A row can't be moved out of its submenu, so a copy of it goes on top.
        const row = entry.getSubMenu()?.getMenuEntries().find((sub) => subOpOf(target, sub) === swap.op);
        if (row) context.copies.push({ row, parent: entry });
    }
    return true;
}

/** A saved op that names a submenu's row: a packed number for an object, the row's hash for an item. */
const isSubOp = (kind: SwapTarget["kind"], op: number | undefined): boolean =>
    op !== undefined && (kind === "loc" ? op > 0xff : kind === "item" && (op < NO_OP || op > 4));

/** The op RuneLite saves for a row of an option's submenu. */
export const subOpOf = (target: SwapTarget, row: MenuEntry): number =>
    target.kind === "loc" ? packSubOp(target.op!, row.getIdentifier() >>> 24) : javaHashCode(row.getOption());

export const swapLabel = (kind: MenuSwapKind): string => (kind === "left" ? SWAP_LEFT_CLICK : SWAP_SHIFT_CLICK);
