import type { Menu, MenuEntry } from "@runelite/api/Menu";
import { MenuAction } from "@runelite/api/MenuAction";

/** What the menu is of: a component of the bank, its child and the item there (-1 for none). */
export type BankMenuContext = { componentId: number; childIndex: number; itemId: number };

const BANK_GROUP = 12;

/** The bank element the menu is of, or undefined for any other menu. */
export function bankMenuContext(entries: readonly MenuEntry[]): BankMenuContext | undefined {
    // Cancel and other plugins' entries name no component.
    const entry = entries.findLast((entry) => entry.getParam1() >>> 16 === BANK_GROUP);
    if (!entry) return undefined;
    return { componentId: entry.getParam1(), childIndex: entry.getParam0(), itemId: entry.getItemId() };
}

/** Adds an option that only the plugin handles. `index` is as in RuneLite's menu: 0 is the lowest. */
export function addOption(menu: Menu, index: number, option: string, target: string, onClick: () => void): void {
    const like = bankMenuContext(menu.getMenuEntries());
    const entry = menu.createMenuEntry(index).setType(MenuAction.RUNELITE).setOption(option).setTarget(target).onClick(() => onClick());
    if (like) entry.setParam0(like.childIndex).setParam1(like.componentId).setItemId(like.itemId);
}

/**
 * Adds an option where RuneLite adds its bank item options: just above "Examine", or last before
 * "Cancel" in a menu without one.
 */
export function addAboveExamine(menu: Menu, option: string, onClick: () => void): void {
    const entries = menu.getMenuEntries();
    const find = (name: string) => entries.findIndex((entry) => entry.getOption() === name);
    const examine = find("Examine");
    addOption(menu, (examine >= 0 ? examine : find("Cancel")) + 1, option, itemTarget(entries), onClick);
}

/** The item's menu target (its orange name), from the menu's other entries. */
function itemTarget(entries: readonly MenuEntry[]): string {
    return entries.findLast((entry) => entry.getOption() !== "Cancel" && entry.getTarget())?.getTarget() ?? "";
}

/**
 * Whether the menu is a bank item's own (RuneLite adds its options as the item's "Examine" is
 * added). Without an Examine, a withdraw op or a Jagex placeholder's "Release" marks it; a layout
 * placeholder has neither.
 */
export function isBankItemMenu(entries: readonly MenuEntry[]): boolean {
    return entries.some((entry) => entry.getOption() === "Examine" || entry.getOption() === "Release" || entry.getOption().startsWith("Withdraw-"));
}
