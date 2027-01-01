// QuestHelperBankTagService and BankTabItem. The bank displays every requirement,
// while the Grand Exchange uses only IDs from the missing-items pass.
import { adjustedQuantity, type Memory } from "./Evaluate";

type Row = Record<string, any>;
type Ref = {ref: number};
type TabItem = {
  quantity: number; text?: string; itemIds: number[]; displayId: number; details?: string; met: boolean;
};
type Section = {name: string; items: TabItem[]; recommendedItems: TabItem[]};

export function bankTab(graph: Row, panels: Row[], snapshot: Row, memory: Memory, check: (ref: Ref) => boolean | undefined) {
  if (!panels.length) return {sections: [], missingItems: []};
  const node = (ref: Ref): Row => graph.nodes[ref.ref];
  const visible = (ref: Ref) => !check(node(ref).conditionToHide);
  const quantities = new Map<number, number>();
  const stacks = new Map<number, number>();
  for (const container of [snapshot.equipment, snapshot.inventory, snapshot.bank]) {
    for (const item of container ?? []) {
      if (!item || item.id < 0 || item.quantity <= 0) continue;
      quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.quantity);
      stacks.set(item.id, (stacks.get(item.id) ?? 0) + 1);
    }
  }

  function allIds(item: Row) {
    return [...new Set<number>([item.id, ...item.alternateItems ?? []])];
  }
  // Unlike the tick on the tab, an alternative can qualify while stored in the bank.
  function owned(ref: Ref): boolean {
    const item = node(ref);
    if (item.itemRequirements) {
      const parts: Ref[] = item.itemRequirements;
      return item.logicType === "AND" ? parts.every(owned) : parts.some(owned);
    }
    const count = allIds(item).reduce((sum, id) => sum + (item.charges?.[id] != null
      ? item.charges[id] * (stacks.get(id) ?? 0) : quantities.get(id) ?? 0), 0);
    return count >= adjustedQuantity(item, memory);
  }

  function expand(ref: Ref, name?: string): TabItem[] {
    const item = node(ref);
    const parts: Ref[] = item.itemRequirements;
    if (parts) {
      if (item.logicType === "AND") return parts.flatMap(part => expand(part));
      if (item.logicType !== "OR") return [];
      const candidates = parts.filter(visible);
      const match = candidates.find(owned);
      if (match) return expand(match);
      return candidates.length ? expand(candidates[0], name ?? item.name) : expand(parts[0]);
    }
    const ids = allIds(item);
    if (item.displayItemId == null && ids.includes(-1)) return [];
    const id = quantities.has(item.displayItemId) ? item.displayItemId : ids.find(id => quantities.has(id)) ?? item.id;
    const displayId = id === -1 ? item.displayItemId : id;
    return [{
      quantity: adjustedQuantity(item, memory), text: name ?? item.name, displayId, itemIds: [displayId],
      ...(item.tooltip != null && {details: item.tooltip}), met: check(ref) === true,
    }];
  }

  const shown = panels.filter(panel => !check(panel.hideCondition));
  function sections(onlyMissing: boolean): Section[] {
    const result: Section[] = [];
    const filter = (refs: Ref[] | null, fallback = false) => (refs ?? []).filter(ref => {
      const item = ref && node(ref);
      return item?.type.startsWith("requirements.item.") && Number.isInteger(item.id) && visible(ref)
        && (!onlyMissing || !(fallback ? check(ref) : owned(ref)));
    });
    const rows = (refs: Ref[]) => refs.flatMap(ref => expand(ref));
    const recommended = filter(graph.recommended);
    if (recommended.length) result.push({name:"Recommended items", items:rows(recommended), recommendedItems:[]});
    for (const panel of shown) {
      const items = filter(panel.requirements);
      if (items.length) result.push({
        name:panel.header, items:rows(items), recommendedItems:rows(filter(panel.recommended)),
      });
    }
    // The upstream fallback evaluates carried items, even when a bank snapshot is present.
    if (!result.length || (result.length === 1 && result[0].name === "Recommended items")) {
      result.push({name:"Required items", items:rows(filter(graph.items, true)), recommendedItems:[]});
    }
    return result;
  }
  const missing = sections(true).flatMap(section => section.items.map(item => item.displayId));
  return {sections: sections(false), missingItems: [...new Set(missing)]};
}
