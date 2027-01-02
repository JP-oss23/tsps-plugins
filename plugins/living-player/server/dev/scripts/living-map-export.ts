// Renders the OSRS world map (main Gielinor area) from the server cache into PNG tiles for the Living Players panel.
// Run from the tsps client dir so its tsx/sharp resolve:
//   cd ../tsps/client && npx tsx ../../tsps-private-plugins/scripts/living-map-export.ts [--bbox lowX,lowY,highX,highY]
// Output: data/map-tiles/z0/<rx>_<ry>.png (256x256 = 4 px per tile, north up) and data/map-tiles/manifest.json
import fs from "fs";
import path from "path";
import zlib from "zlib";

import { CacheSystem } from "../../tsps/client/rs/cache/CacheSystem";
import { ConfigType } from "../../tsps/client/rs/cache/ConfigType";
import { getCacheLoaderFactory } from "../../tsps/client/rs/cache/loader/CacheLoaderFactory";
import { ArchiveMapElementTypeLoader } from "../../tsps/client/rs/config/meltype/MapElementTypeLoader";
import { IndexType } from "../../tsps/client/rs/cache/IndexType";
import { WorldMapState } from "../../tsps/client/rs/map/WorldMapArea";
import { WorldMapArchiveRenderer } from "../../tsps/client/rs/map/WorldMapArchiveRenderer";
import { loadCache, loadCacheInfos, loadCacheList } from "../../tsps/client/scripts/cache/load-util";

const PPT = 4; // pixels per tile
const out = path.resolve(__dirname, "../data/map-tiles");

/** Minimal RGBA PNG encoder (no image library is installed). */
function encodePng(rgba: Uint8Array, width: number, height: number): Buffer {
    const chunk = (type: string, data: Buffer) => {
        const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0);
        return Buffer.concat([len, body, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
    const stride = width * 4 + 1;
    const raw = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * stride + 1);
    }
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function main() {
    const info = loadCacheList(loadCacheInfos()).latest;
    const loaded = loadCache(info);
    const cacheSystem = CacheSystem.fromFiles(info, loaded.files);
    const factory = getCacheLoaderFactory(info, cacheSystem);

    const state = WorldMapState.load(cacheSystem);
    const area = state.mainArea;
    if (!area) throw new Error("No main world map area in this cache");

    const config = cacheSystem.getIndex(IndexType.DAT2.configs);
    const mapFunctions = info.game === "oldschool" ? ConfigType.OSRS.mapFunctions : ConfigType.RS2.mapFunctions;
    const renderer = new WorldMapArchiveRenderer({
        cacheSystem,
        locTypeLoader: factory.getLocTypeLoader(),
        mapElementTypeLoader: config.archiveExists(mapFunctions)
            ? new ArchiveMapElementTypeLoader(info, config.getArchive(mapFunctions)) : undefined,
        overlayTypeLoader: factory.getOverlayTypeLoader(),
        textureLoader: factory.getTextureLoader(),
        mapScenes: factory.getMapScenes(),
        maxRenderedRegionBytes: 0,
    });

    const arg = process.argv.indexOf("--bbox");
    const [lx, ly, hx, hy] = arg > 0
        ? process.argv[arg + 1].split(",").map(Number)
        : [area.regionLowX, area.regionLowY, area.regionHighX, area.regionHighY];

    fs.mkdirSync(path.join(out, "z0"), { recursive: true });
    const regions: string[] = [];
    for (let rx = lx; rx <= hx; rx++) {
        for (let ry = ly; ry <= hy; ry++) {
            const tile = await renderer.loadTile(area, rx, ry, PPT);
            if (!tile) continue;
            const png = encodePng(tile.pixels, tile.width, tile.height);
            fs.writeFileSync(path.join(out, "z0", `${rx}_${ry}.png`), png);
            regions.push(`${rx}_${ry}`);
        }
    }
    fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify({
        tilePx: 64 * PPT, tilesPerRegion: 64, planes: [0], regions: { "0": regions },
        bounds: { lowX: area.regionLowX, lowY: area.regionLowY, highX: area.regionHighX, highY: area.regionHighY },
        cache: info.name,
    }));
    console.log(`wrote ${regions.length} tiles to ${out}`);
}

main().catch(e => { console.error(e); process.exit(1); });
