import type { PluginMessage } from "@runelite/api/events";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import type { WorldMapOverlayContext } from "../ClientPluginManager";

export class WorldMapPlayersPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "World Map Players",
        description: "Shows admins player and bot locations on the world map.",
        configKey: "worldmapplayersplugin",
    };

    private dots: number[][] = [];

    onPluginMessage({ channel, data }: PluginMessage): void {
        if (channel !== "world-map-players") return;
        const { offset, rows } = data;
        if (!Array.isArray(rows) || rows.length > 400 ||
            !rows.every(row => Array.isArray(row) && row.length === 4 && row.every(Number.isSafeInteger))) return;
        if (offset === 0) this.dots = rows;
        else if (offset === this.dots.length) this.dots.push(...rows);
    }

    onGameStateChanged(): void { this.dots = []; }
    protected async shutDown(): Promise<void> { this.dots = []; }

    drawWorldMap({ renderer, bounds, worldToScreen }: WorldMapOverlayContext): void {
        const { x, y, w, h } = bounds;
        for (const [tileX, tileY, plane, bot] of this.dots) {
            const dot = worldToScreen(tileX + 0.5, tileY + 0.5, plane);
            if (!dot || dot.x < x || dot.y < y || dot.x > x + w || dot.y > y + h) continue;
            renderer.drawRect(dot.x - 1.5, dot.y - 1.5, 3, 3, bot ? [1, 1, 1, 1] : [1, 1, 0, 1]);
        }
    }
}
