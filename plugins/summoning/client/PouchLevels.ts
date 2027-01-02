import { BANKMAIN, BANKSIDE, BANK_DEPOSITBOX, INVENTORY, SHARED_BANK, SHARED_BANK_SIDE, SHOPMAIN, SHOPSIDE, TRADEMAIN, TRADESIDE, GE_OFFERS_SIDE, GE_PRICECHECKER_SIDE, GRAVESTONE_RETRIEVAL } from "@runelite/api/gameval/InterfaceID";
import { Color } from "@runelite/awt/Color";
import { GLGraphics2D } from "@runelite/client/ui/overlay/GLGraphics2D";
import type { WidgetNode } from "../../../widgets/WidgetNode";
import type { OsrsClient } from "../../OsrsClient";
import type { WidgetOverlay, WidgetOverlayDrawContext } from "./game";

const ITEM_GROUPS = new Set([INVENTORY, BANKMAIN, BANKSIDE, BANK_DEPOSITBOX, SHARED_BANK, SHARED_BANK_SIDE,
    SHOPMAIN, SHOPSIDE, TRADEMAIN, TRADESIDE, GE_OFFERS_SIDE, GE_PRICECHECKER_SIDE, GRAVESTONE_RETRIEVAL]);
type Slot = { x: number; y: number; w: number; h: number; level: number };

/** Pouch tiers are supplied by Companies and apply only to this world's item IDs. */
export class PouchLevels implements WidgetOverlay {
    private readonly levels = new Map<number, number>();
    private slots: Slot[] = [];
    constructor(private readonly client: OsrsClient) {}

    setPouches(rows: number[][]): void {
        this.slots = [];
        this.levels.clear();
        if (!Array.isArray(rows)) return;
        for (const row of rows) if (Array.isArray(row)) {
            row.forEach((id, i) => { if (Number.isInteger(id) && id > 0) this.levels.set(id, i + 1); });
        }
    }

    private visible() {
        const slots: Slot[] = [];
        const manager = this.client.widgetManager;
        if (!manager || !this.levels.size) return slots;
        const visit = (widget: WidgetNode) => {
            if (widget.hidden || widget.isHidden) return;
            const level = this.levels.get(widget.itemId ?? -1);
            if (level && !manager.isEffectivelyHidden(widget.uid)) {
                const { _absX: x, _absY: y, _absWidth: w, _absHeight: h } = widget;
                if (x != null && y != null && w && h) slots.push({ x, y, w, h, level });
            }
            if (widget.children) for (const child of manager.getDynamicChildrenByParent(widget)) visit(child);
        };
        for (const { group } of manager.interfaceParents.values()) {
            if (ITEM_GROUPS.has(group)) for (const widget of manager.getWidgetsForGroup(group)) visit(widget);
        }
        return slots;
    }

    signature(): string {
        this.slots = this.visible();
        return this.slots.length ? JSON.stringify(this.slots) : "";
    }

    draw(context: WidgetOverlayDrawContext) {
        const slots = this.slots;
        if (!slots.length) return slots;
        const graphics = new GLGraphics2D(context);
        for (const slot of slots) {
            const text = String(slot.level);
            const x = slot.x + slot.w - graphics.getFontMetrics().stringWidth(text) - 2, y = slot.y + slot.h - 2;
            graphics.setColor(Color.BLACK);
            graphics.drawString(text, x + 1, y + 1);
            graphics.setColor(Color.WHITE);
            graphics.drawString(text, x, y);
        }
        return slots;
    }
}
