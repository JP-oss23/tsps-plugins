import type { Menu, MenuEntry } from "@runelite/api/Menu";
import { MenuAction } from "@runelite/api/MenuAction";
import type { ClientImpl } from "../../../runelite/impl/ClientImpl";
import {
    isExamine, isSaved, isShopMenu, NO_OP, plainTargetName, subOpOf, swapLabel, targetOf, UI_USE_OP, WALK_HERE, withoutId, type SwapTarget,
} from "./menuSwaps";
import type { MenuSwap, MenuSwapKind } from "./types";

/** An option a submenu offers, with the op it is saved by. `rank` is its place when that isn't the op's. */
type Choice = { option: string; op?: number; rank?: number };
type Option = { entry: MenuEntry; target: SwapTarget };

export interface SubmenuHost {
    /** Which of the two submenus this kind of target gets (RuneLite's "Customizable" settings). */
    kinds(target: SwapTarget): MenuSwapKind[];
    saved(kind: MenuSwapKind, target: SwapTarget): MenuSwap | undefined;
    /** Saves the option, or clears the swap when it is null. */
    save(kind: MenuSwapKind, target: SwapTarget, name: string, chosen: Choice | null): void;
}

const isAttack = (option: string | null | undefined) => option?.toLowerCase() === "attack";
/** RuneLite lists an interface item's Use after its fifth op. */
const uiRank = (op: number) => (op === UI_USE_OP ? 5.5 : op);

/** Adds "Swap left-click" and "Swap shift-click" to the opened menu, bottom first, for each target in it. */
export function addSwapSubmenus(client: ClientImpl, menu: Menu, host: SubmenuHost): void {
    const entries = menu.getMenuEntries();
    const isShop = isShopMenu(entries);
    const targets = entries.map((entry) => targetOf(client, entry, isShop));
    const optionsOf = (wanted: (entry: MenuEntry, target: SwapTarget) => boolean): Option[] =>
        entries.flatMap((entry, i) => {
            const target = targets[i];
            return target && !isExamine(entry) && wanted(entry, target) ? [{ entry, target }] : [];
        }).reverse();

    // From the top down, so that the places of the entries still to come stay as they are.
    for (let at = entries.length - 1; at >= 0; at--) {
        const examine = entries[at], target = targets[at];
        // As RuneLite, they go below the target's Examine: one without it gets none.
        if (!target || target.kind === "ui" || !isExamine(examine)) continue;
        // Two NPCs or objects of a kind in one menu are two targets.
        const own = optionsOf((entry, other) => other.key === target.key && (target.kind === "item" || (entry.getIdentifier() === examine.getIdentifier() &&
            entry.getParam0() === examine.getParam0() && entry.getParam1() === examine.getParam1())));
        add(menu, at, examine, target, host, (kind, saved) =>
            target.kind === "npc" ? npcChoices(examine, own, saved)
                : target.kind === "loc" ? [...withSubOps(own), { option: WALK_HERE, op: NO_OP }]
                    : isShop ? shopChoices(own, kind, saved) : itemChoices(client, examine.getItemId(), own, kind, saved));
    }

    const ui = optionsOf((_, target) => target.kind === "ui" && target.op !== undefined);
    // An item with a single option has nothing to swap.
    if (ui.length < 2) return;
    // Its own left click isn't offered, whatever is swapped now: Reset brings it back.
    const first = Math.min(...ui.map(({ target }) => uiRank(target.op!)));
    add(menu, Math.min(2, entries.length), ui[0].entry, ui[0].target, host, (_, saved) =>
        ui.filter(({ target }) => uiRank(target.op!) !== first && target.op !== saved?.op)
            .map(({ entry, target }) => ({ option: plainTargetName(entry.getOption()), op: target.op })));
}

function add(
    menu: Menu, at: number, like: MenuEntry, target: SwapTarget, host: SubmenuHost,
    choices: (kind: MenuSwapKind, saved: MenuSwap | undefined) => Choice[],
): void {
    const name = plainTargetName(like.getTarget());
    for (const kind of host.kinds(target)) {
        const saved = host.saved(kind, target);
        const submenu = menu.createMenuEntry(at).setOption(swapLabel(kind)).setTarget(withoutId(like.getTarget())).setType(MenuAction.RUNELITE).createSubMenu();
        const row = (option: string, chosen: Choice | null) =>
            submenu.createMenuEntry(0).setOption(option).setType(MenuAction.RUNELITE).onClick(() => host.save(kind, target, name, chosen));
        for (const { option, op } of choices(kind, saved)) row(option, { option, op });
        if (saved) row("Reset", null);
    }
}

/** A target's options by op number, each once, with an item's Use after its fourth and sub-options after their own. */
function withSubOps(options: Option[]): Choice[] {
    const choices = new Map<number, Choice>();
    for (const { entry, target } of options) {
        const { op } = target;
        // The copy of an item's submenu row that a swap put on top has none.
        if (op === undefined) continue;
        const rank = op === NO_OP ? 3.5 : op;
        choices.set(op, { option: entry.getOption(), op, rank });
        if (op === NO_OP) continue;
        [...(entry.getSubMenu()?.getMenuEntries() ?? [])].reverse().forEach((row, i) => {
            const subOp = subOpOf(target, row);
            choices.set(subOp, { option: row.getOption(), op: subOp, rank: rank + (i + 1) / 1000 });
        });
    }
    return [...choices.values()].sort((a, b) => a.rank! - b.rank!);
}

/** Attack is left to the game's own setting, and the option a click runs now isn't offered. */
function npcChoices(examine: MenuEntry, options: Option[], saved: MenuSwap | undefined): Choice[] {
    const actions = examine.getNpc()?.getTransformedComposition()?.getActions() ?? [];
    // With Attack, which the game's setting moves or hides, the first option can't be told.
    const first = actions.some(isAttack) ? -1 : actions.findIndex((action) => !!action);
    const isCurrent = ({ option, op }: Choice) => (saved ? isSaved(saved, op, option) : op === first);
    return [...withSubOps(options).filter((choice) => !isAttack(choice.option) && !isCurrent(choice)), { option: WALK_HERE, op: NO_OP }];
}

function itemChoices(client: ClientImpl, itemId: number, options: Option[], kind: MenuSwapKind, saved: MenuSwap | undefined): Choice[] {
    const item = client.getItemDefinition(itemId);
    const choices = withSubOps(options);
    // RuneLite's defaultOp: with Shift the item's own shift-click op, else the first of ops 1-3, else Use.
    const shiftOp = kind === "shift" ? item?.getShiftClickActionIndex() ?? -1 : -1;
    const firstOp = item?.getInventoryActions().slice(0, 3).findIndex((action) => !!action) ?? NO_OP;
    const defaultOp = shiftOp >= 0 ? shiftOp : firstOp;
    return choices.filter(({ option, op }) => op !== defaultOp && (op === NO_OP || !saved || !isSaved(saved, op, option)));
}

/** A shop's options are saved by name, and its first one is the left click. */
function shopChoices(options: Option[], kind: MenuSwapKind, saved: MenuSwap | undefined): Choice[] {
    const ordered = [...options].sort((a, b) => a.entry.getIdentifier() - b.entry.getIdentifier()).map(({ entry }) => entry.getOption());
    return ordered.filter((option, i) => !(kind === "left" && i === 0) && !(saved && isSaved(saved, undefined, option))).map((option) => ({ option }));
}
