"use strict";

// What a character knows of the world, read from TSPS through the player SDK and nothing else: the skill catalogue
// (`read.skillMethods`), where things are placed (`read.objectSites`), NPCs by what they offer (`read.npcClusters("options")`), the
// shops (`read.shops`). TSPS defines all of it; the package keeps only a player's head (persona, goals, memory, choices). Static
// answers are cached for the session; `fake(data)` is the same shape for unit tests.
const Banks = require("./Banks.LivingPlayer");

const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
// A floor away costs FLOOR_TILES tiles (stairs or a ladder, about what a player walks to find one): a tree on the ground below beats one
// on a rooftop across the map (seen live: on Lumbridge Castle's roof, "same floor first" sent it to a floor-2 tree 160 tiles off,
// and 81 failed route searches froze the server for 172 s). Sites from every floor, nearest by that measure first.
const FLOOR_TILES = 30;
const byFloor = (list, here) => !here ? list : list.map(a => [a, near(a, here) + FLOOR_TILES * Math.abs((a.z ?? 0) - (here.z ?? 0))])
    .sort((p, q) => p[1] - q[1]).map(p => p[0]);

// NPC clusters on every floor, nearest by byFloor (the SDK answers for the asker's floor only): a player at the castle bank upstairs
// still knows the general store is downstairs (seen live: a bot at 3209,3220,2 found "no keeper it can reach").
const FLOORS = [0, 1, 2, 3];
const PACK = 3, PACK_ABOVE = 15; // a pack (`packs`): how many together, and how far above its level
// Spawn clusters are static (read from the map), so one answer per question, wherever it is asked, serves every repeat across all characters
// sharing the same world `data` (four SDK calls a question; NPC cluster evaluation showed in the 2026-12-20 profile). Re-sorted by
// exact distance to `here` and shallow-copied: a caller may sort or mark its own.
// On a live TSPS server, `Script.PlayerSdk` wraps each bot's `sdk.data` in a per-bot Proxy, so a WeakMap keyed on `data`
// would still create 100 separate caches. When `data.cache.obj` is a function (real server cache), share one module-level
// holder across all bots on the world; unit tests passing null or a plain mock object stay isolated.
const LIVE_WORLD_HOLDER = {};
const clusterCaches = new WeakMap(), CLUSTERS_MOST = 4000;
const siteCaches = new WeakMap(), SITES_MOST = 1000;
const staticCaches = new WeakMap();
const cacheFor = (map, holder) => {
    if (!holder || (typeof holder !== "object" && typeof holder !== "function")) return new Map();
    let c = map.get(holder);
    if (!c) { c = new Map(); map.set(holder, c); }
    return c;
};
const holderFor = data => {
    if (!data || typeof data !== "object") return null;
    try { if (typeof data.cache?.obj === "function") return LIVE_WORLD_HOLDER; } catch { /* mock */ }
    return data;
};
// A fishing spot with water on every tile a player on foot could cast from (3 tiles round) is the ships', out at sea.
const SHORE = 3;
const atSea = (sdk, s) => {
    try {
        for (let dx = -SHORE; dx <= SHORE; dx++) for (let dy = -SHORE; dy <= SHORE; dy++) if (sdk.data.cache.water({ x: s.x + dx, y: s.y + dy, z: s.z ?? 0 }) !== true) return false;
        return true;
    } catch { return false; /* an SDK that cannot tell water */ }
};
const clusters = (sdk, kind, keys, here, sharedHolder = null) => {
    if (!here) return sdk.data.server.npcClusters(kind, keys, here) ?? [];
    const key = kind + "|" + [].concat(keys ?? []).join(",");
    const holder = sharedHolder ?? holderFor(sdk?.data) ?? (sdk && (typeof sdk === "object" || typeof sdk === "function") ? sdk : null);
    const clusterCache = cacheFor(clusterCaches, holder);
    let known = clusterCache.get(key);
    if (!known || Date.now() >= known.until) {
        const all = FLOORS.flatMap(z => sdk.data.server.npcClusters(kind, keys, { ...here, z }) ?? []);
        const rows = kind === "fishingSpots" ? all.filter(s => !atSea(sdk, s)) : all;
        if (clusterCache.size >= CLUSTERS_MOST) clusterCache.clear();
        known = { rows, until: Date.now() + (rows.length ? 60000 : 3000) };
        clusterCache.set(key, known);
    }
    return byFloor(known.rows, here).map(c => ({ ...c, distance: near(c, here) }));
};

/**
 * What `find(reach)` finds near (NEAR tiles), else wherever it is: distance orders what a character would do first, it never makes a place
 * unreachable. Only the route planner says that, when it sets off (the owner, 2026-12-23). `far`: a pinned method, looked for everywhere.
 */
const NEAR = 250;
const nearFirst = (find, { far = false, near = NEAR } = {}) => {
    const close = far ? null : find(near);
    return (Array.isArray(close) ? close.length : close) ? close : find(Infinity);
};

/**
 * Where the shops that stock `item` stand, by the name of their keepers (lower case): `Map(keeper => [{ x, y, z }])`. A keeper's name is
 * not enough: every general store of the game has a "Shop keeper", and only Khazard's sells flour (seen live). Empty when the shop
 * list does not know the item; a keeper is left out when the map does not place its shop, so the caller can go by name.
 */
function stockists(sdk, item, here) {
    const at = new Map();
    if (!item || typeof sdk?.data.db.shops !== "function") return at;
    const cache = cacheFor(staticCaches, holderFor(sdk.data) ?? sdk), key = "stockists:" + String(item).toLowerCase();
    try {
        if (!cache.has(key)) cache.set(key, (sdk.data.db.shops({ item }) ?? []).filter(s => !s.currency || /^coins?$/i.test(s.currency))
            .map(s => ({ shop: String(s.name).toLowerCase(), keepers: [...new Set((s.keepers ?? []).map(k => String(k?.name ?? k).toLowerCase()))] })));
        for (const { shop, keepers } of cache.get(key)) {
            const stands = clusters(sdk, "shops", [shop], here);
            if (stands.length) for (const k of keepers) at.set(k, [...(at.get(k) ?? []), ...stands]);
        }
    } catch { /* an older SDK without shop clusters: by name */ }
    return at;
}

/** Two items go by one name: the one that does the job. A grapple with no rope on it (9418) is "Mith grapple" too, and no bow takes it. */
const BY_NAME = { "mith grapple": 9419 };
const idFor = name => BY_NAME[String(name ?? "").toLowerCase()] ?? null;
function of(sdk) {
    const { data } = sdk;
    const sharedHolder = holderFor(data);
    const sharedCache = sharedHolder ? cacheFor(staticCaches, sharedHolder) : new Map();
    const localCache = new Map();
    const siteCache = cacheFor(siteCaches, sharedHolder ?? (sdk && (typeof sdk === "object" || typeof sdk === "function") ? sdk : null));
    const offeringCache = cacheFor(clusterCaches, sharedHolder ?? (sdk && (typeof sdk === "object" || typeof sdk === "function") ? sdk : null));
    const once = (key, make) => { if (!localCache.has(key)) localCache.set(key, make()); return localCache.get(key); };
    const onceStatic = (key, make) => { if (!sharedCache.has(key)) sharedCache.set(key, make()); return sharedCache.get(key); };
    const cachedSites = (name, here, limit = 8, { anyFloor = false, ids = null } = {}) => {
        // By object id as well: a name can have more places nearby than `limit` (every prayer altar is an "Altar", as the astral one is).
        const only = ids?.length ? { id: [...ids] } : {};
        if (!here || !Number.isFinite(here.x) || !Number.isFinite(here.y)) {
            return sdk.data.cache.objectSites({ name, near: anyFloor ? { x: here?.x, y: here?.y } : here, limit, ...only });
        }
        const nameKey = name instanceof RegExp ? "/" + name.source + "/" + name.flags : "s:" + String(name);
        const key = nameKey + "|" + (here.x >> 4) + "," + (here.y >> 4) + "," + (anyFloor ? "*" : (here.z ?? 0)) + "|" + limit + (only.id ? "|" + only.id.join(",") : "");
        let known = siteCache.get(key);
        if (!known || Date.now() >= known.until) {
            const rows = sdk.data.cache.objectSites({ name, near: anyFloor ? { x: here.x, y: here.y } : here, limit, ...only }) ?? [];
            if (siteCache.size >= SITES_MOST) siteCache.clear();
            known = { rows, until: Date.now() + (rows.length ? 60000 : 3000) };
            siteCache.set(key, known);
        }
        return known.rows
            .map(s => ({ ...s, distance: near(s, here) }))
            .sort((a, b) => a.distance - b.distance)
            .slice(0, limit);
    };
    const starts = new Map();
    // Without the "hunters" kind: the spawns of the aggressive monsters' own ids (the wiki's facts), where a form a fresh account sees lives.
    // Null when the SDK names no ids: unknown.
    const aggressors = () => onceStatic("aggressors", () => {
        try {
            return (sdk.data.server.npcClusterKeys("attackableNames") ?? []).flatMap(name => (typeof sdk?.data.db.monsters === "function" ? sdk.data.db.monsters({ npc: name }) ?? [] : [])
                .filter(m => m.aggressive && Number.isInteger(m.id)).map(m => ({ id: String(m.id), name, level: m.combatLevel })));
        } catch { return []; }
    });
    const byOwnId = fits => {
        const all = aggressors(), rows = all.filter(m => fits(m.level));
        if (!all.length) return null;
        if (!rows.length) return [];
        try {
            const everywhere = (kind, keys) => FLOORS.flatMap(z => sdk.data.server.npcClusters(kind, [...new Set(keys)], { x: 3222, y: 3218, z }) ?? []);
            const fresh = everywhere("attackableNames", rows.map(r => r.name));
            return everywhere("ids", rows.map(r => r.id)).filter(a => fresh.some(b => (b.z ?? 0) === (a.z ?? 0) && near(a, b) <= 16));
        } catch { return null; }
    };
    return {
        /** Is a tile in the Wilderness? Asked through this character's own `sdk`. */
        wild: at => Banks.WILD(sdk, at),
        /** What every character's world on one server has in common, to keep one of what is worked out from static facts; null elsewhere. */
        shared: sharedHolder === LIVE_WORLD_HOLDER ? LIVE_WORLD_HOLDER : null,
        /** Every method of a skill the level allows: `{ name, level, xp, tools, inputs, outputs, at, members, kind }`. */
        methods: (skill, level = 99) => onceStatic("m:" + skill, () => sdk.data.server.skillMethods({ skill }).map(m => (m.name && m.name !== m.name.trim() ? { ...m, name: m.name.trim() } : m))).filter(m => (m.level ?? 1) <= level),
        /** Placed objects by name (a string or RegExp), nearest first, on its floor (`anyFloor`: every floor): `{ name, id, x, y, z, distance }`. */
        sites: (name, here, limit = 8, opts = {}) => cachedSites(name, here, limit, opts),
        /**
         * Placed objects by exact names (case aside), nearest first across all of them. Each name is asked as a string: the map answers a
         * name only for an object nobody clicks (no options: the Ectofuntus "Loader" bones are used on), never for a RegExp (live probe
         * 2026-12-19: Bat bonemeal, "no Loader known" while the Loader stood at 3660,3525,1).
         */
        sitesNamed: (names, here, limit = 8, opts = {}) => names.flatMap(name => cachedSites(name, here, limit, opts) ?? [])
            .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)).slice(0, limit),
        /**
         * The house portals, as the cache names them (poh_<town>_portal; the exit portal aside) and the map places them: `{ town, id, x, y, z }`.
         * A player finds them on the map by the house icon; Construction enters its own house by one.
         */
        housePortals: () => onceStatic("housePortals", () => {
            const id = name => { try { return data?.cache?.loc?.("poh_" + name + "_portal") ?? null; } catch { return null; } };
            const towns = new Map(HOUSE_TOWNS.map(([town, name = town]) => [id(name), town]).filter(([portal]) => portal != null));
            if (!towns.size) return [];
            return (sdk.data.cache.objectSites({ name: "Portal", limit: 5000 }) ?? []).filter(s => towns.has(s.id)).map(s => ({ town: towns.get(s.id), id: s.id, x: s.x, y: s.y, z: s.z ?? 0 }));
        }),
        /** NPCs that offer an option ("bank", "trade"), nearest first: `{ key, x, y, z, count, distance }`. */
        npcsOffering: (option, here) => {
            if (!here || !Number.isFinite(here.x) || !Number.isFinite(here.y)) return sdk.data.server.npcClusters("options", [option], here);
            const key = "opt|" + option + "|" + (here.z ?? 0);
            let known = offeringCache.get(key);
            if (!known || Date.now() >= known.until) {
                const rows = sdk.data.server.npcClusters("options", [option], here) ?? [];
                if (offeringCache.size >= CLUSTERS_MOST) offeringCache.clear();
                known = { rows, until: Date.now() + (rows.length ? 60000 : 3000) };
                offeringCache.set(key, known);
            }
            return known.rows.map(c => ({ ...c, distance: near(c, here) })).sort((a, b) => a.distance - b.distance);
        },
        /** Quests as the client lists them: `{ name, state, members, difficulty, requirements, startNpc }`. */
        quests: () => once("quests", () => sdk.client.queries.questStates()),
        /** Diary tiers: `{ diary, name, tier, done, total, complete, claimed, tasks }`. */
        diaries: () => once("diaries", () => sdk.client.queries.diaryStates()),
        /** The Agility courses a lap can be run on (`read.agilityCourses`): `{ key, name, level, obstacles: [{ index, objects }] }`. */
        courses: () => onceStatic("courses", () => (typeof sdk?.data.server.agilityCourses === "function" ? sdk.data.server.agilityCourses() : null) ?? []),
        /**
         * Where a course's first obstacle stands, from the map (`objectSites`, by id: the SDK's object index would read the whole
         * map for a kind of object it does not know yet, which holds up the game): `{ x, y, z }` or null, on the ground floor only. Only a
         * found start is kept for the session: a failed lookup is asked again next time (seen live: a bot idled on "no start known
         * for the Al Kharid Rooftop" though the index has its Rough wall, a null kept for the whole session).
         */
        courseStart: course => {
            const k = "cs:" + course.key;
            if (sharedCache.has(k)) return sharedCache.get(k);
            const start = (() => {
                const first = Math.min(...course.obstacles.map(o => o.index));
                const ids = course.obstacles.filter(o => o.index === first).flatMap(o => o.objects ?? []);
                try {
                    const here = sdk.client.read.location(sdk.client.read.self());
                    const at = (sdk.data.cache.objectSites({ id: ids, near: { x: here.x, y: here.y }, limit: 500 }) ?? []).find(site => site.z === 0);
                    return at ? { x: at.x, y: at.y, z: at.z } : null;
                } catch { return null; }
            })();
            if (start) sharedCache.set(k, start);
            return start;
        },
        /** Every shop the game lists. */
        allShops: () => onceStatic("shops:all", () => sdk.data.db.shops({})),
        /** NPC groups by name (lower case), nearest first: `{ key, x, y, z, count, distance }`. */
        // Every floor (seen live: Sanfew is upstairs in Taverley, and Druidic Ritual idled on "no Sanfew known on the map").
        npcsNamed: (names, here) => clusters(sdk, "names", names.map(n => String(n).toLowerCase()), here, sharedHolder),
        /** The NPCs of these ids (npcClusters "ids"): the Digsite's one Student with a pocket. Null on an SDK without that kind. */
        npcsWithIds: (ids, here) => {
            try { return clusters(sdk, "ids", ids.map(String), here, sharedHolder); }
            catch (e) { if (/cluster kind/i.test(String(e?.message))) return null; throw e; }
        },
        /**
         * The NPCs of these names that offer `option` (npcClusters "nameOptions", "guard:pickpocket"): Lumbridge Castle's Guards have no
         * Pickpocket, Varrock's have (live probe 2026-12-19: "No Guard to pickpocket"). An SDK without that kind gives the names alone.
         */
        npcsNamedOffering: (names, option, here) => {
            const keys = names.map(n => String(n).toLowerCase() + ":" + String(option).toLowerCase());
            try { return clusters(sdk, "nameOptions", keys, here, sharedHolder); }
            catch (e) { if (!/cluster kind/i.test(String(e?.message))) throw e; }
            return clusters(sdk, "names", names.map(n => String(n).toLowerCase()), here, sharedHolder);
        },
        /**
         * Attackable monsters of `minLevel` or above whose spawns lie within `radius` of a tile, as the wiki's map shows them (static:
         * `npcClusters("combatLevels")`, on that tile's floor): `{ x, y, z, count, distance }`, nearest first. The level is not kept per
         * cluster (the SDK merges the keys asked for), only that something that strong lives there.
         */
        monstersNear: (at, minLevel, radius = 12) => {
            const keys = onceStatic("ck:combatLevels", () => sdk.data.server.npcClusterKeys("combatLevels") ?? []).filter(k => Number(k) >= minLevel);
            if (!keys.length) return [];
            // Asked for every place a character weighs, by every character: the answer for the whole floor is kept a minute.
            const z = at.z ?? 0, key = "strong|" + minLevel + "|" + z;
            let known = offeringCache.get(key);
            if (!known || Date.now() >= known.until) {
                const rows = sdk.data.server.npcClusters("combatLevels", keys, { x: at.x, y: at.y, z }) ?? [];
                if (offeringCache.size >= CLUSTERS_MOST) offeringCache.clear();
                known = { rows, until: Date.now() + (rows.length ? 60000 : 3000) };
                offeringCache.set(key, known);
            }
            return known.rows.map(c => ({ ...c, distance: near(c, at) })).filter(c => c.distance <= radius).sort((p, q) => p.distance - q.distance);
        },
        /**
         * Attackable monsters of combat level `maxLevel` or below, on every floor, nearest first (by byFloor), as the wiki's map shows
         * them (static: `npcClusters("combatLevels")`): `{ x, y, z, count, distance }`. Where a weak target to train on is.
         */
        monstersUpTo: (at, maxLevel) => {
            const keys = onceStatic("ck:combatLevels", () => sdk.data.server.npcClusterKeys("combatLevels") ?? []).filter(k => Number(k) >= 1 && Number(k) <= maxLevel);
            return keys.length ? clusters(sdk, "combatLevels", keys, at, sharedHolder) : [];
        },
        /**
         * Whether something that would hunt a player of combat `level` lives within `radius` of a tile: aggressive, of its level or above,
         * and not below half of it (the game's rule: a monster ignores a player above twice its level). From the wiki's facts and the map's
         * spawns, each by its own id ("hunters"); on an SDK without that kind by name and by level, as a name covers every version of it. `min`: only those
         * of that level or above.
         */
        hunted: (at, level, radius = 10, min = level) => {
            const spots = onceStatic("hunters:" + level + ":" + min, () => {
                const everywhere = (kind, keys) => FLOORS.flatMap(z => sdk.data.server.npcClusters(kind, keys, { x: 3222, y: 3218, z }) ?? []);
                const own = (() => { try { return (sdk.data.server.npcClusterKeys("hunters") ?? []).map(Number).filter(k => k > 0); } catch { return []; } })();
                if (own.length) { const keys = own.filter(k => k >= min && level <= 2 * k).map(String); return keys.length ? everywhere("hunters", keys) : []; }
                const exact = byOwnId(k => k >= min && level <= 2 * k);
                if (exact) return exact;
                const rows = (sdk.data.server.npcClusterKeys("attackableNames") ?? []).map(name => ({ name, levels: (typeof sdk?.data.db.monsters === "function" ? sdk.data.db.monsters({ npc: name }) ?? [] : []).filter(m => m.aggressive && m.combatLevel >= min && level <= 2 * m.combatLevel).map(m => String(m.combatLevel)) })).filter(r => r.levels.length);
                if (!rows.length) return [];
                const strong = everywhere("combatLevels", [...new Set(rows.flatMap(r => r.levels))]);
                return everywhere("attackableNames", rows.map(r => r.name)).filter(a => strong.some(b => b.z === a.z && near(a, b) <= 16));
            });
            return spots.some(s => (s.z ?? 0) === (at.z ?? 0) && near(s, at) <= radius);
        },
        /**
         * Where three or more monsters far above combat `level` (15 or more) that attack on sight live together, on every floor (static:
         * `npcClusters("hunters")`): the dark wizards south of Varrock to a new account. None on an SDK without that kind.
         */
        packs: level => onceStatic("packs:" + level, () => {
            const keys = (() => { try { return (sdk.data.server.npcClusterKeys("hunters") ?? []).map(Number); } catch { return []; } })().filter(k => k >= level + PACK_ABOVE && level <= 2 * k).map(String);
            const spots = keys.length ? FLOORS.flatMap(z => sdk.data.server.npcClusters("hunters", keys, { x: 3222, y: 3218, z }) ?? []) : byOwnId(k => k >= level + PACK_ABOVE && level <= 2 * k) ?? [];
            return spots.filter(c => c.count >= PACK);
        }),
        /** The keys of an NPC cluster kind (static: `npcClusterKeys(kind)`), e.g. every "name:option" the map's NPCs offer. */
        npcKeys: kind => onceStatic("ck:" + kind, () => sdk.data.server.npcClusterKeys(kind) ?? []),
        /** The lower-case names of every attackable monster the map spawns (static: `npcClusterKeys("attackableNames")`), the form a fresh account sees. */
        attackable: () => onceStatic("ck:attackableNames", () => sdk.data.server.npcClusterKeys("attackableNames") ?? []),
        /** Shops by an item they stock or by name: `{ id, name, currency, keepers, stock }`. */
        shops: query => onceStatic("s:" + JSON.stringify(query), () => sdk.data.db.shops(query)),
        // Who drops an item, as the wiki lists it (`read.drops`); an SDK before it answers none.
        drops: query => onceStatic("d:" + JSON.stringify(query), () => typeof sdk?.data.db.drops === "function" ? sdk.data.db.drops(query) ?? [] : []),
        /** The gates whose own type offers `option` (static: objectSites, locType): the cow field's pen gate, "Release". */
        gatesOffering: option => onceStatic("gates:" + option, () => (sdk.data.cache.objectSites({ name: "Gate", limit: 5000 }) ?? []).filter(s => (sdk.data.cache.locType(s.id)?.actions ?? []).includes(option))),
        /** A monster's wiki facts (sdk.data.db.monsters: combatLevel, aggressive, poisonous), by id or name; empty on an SDK without it. */
        monsters: query => onceStatic("mo:" + JSON.stringify(query), () => typeof sdk?.data.db.monsters === "function" ? sdk.data.db.monsters(query) ?? [] : []),
        /** A component's packed id by its cache name ("gravestone_generic:paybutton"; `sdk.data.cache.component`); null if unknown. */
        component: name => onceStatic("c:" + name, () => { try { return data?.cache?.component?.(name) ?? null; } catch { return null; } }),
        /** An item's id by its name as the game shows it ("Bronze axe"), from the cache's names (`sdk.data.cache.obj`); null if unknown. */
        itemId: name => onceStatic("i:" + name, () => {
            if (idFor(name)) return idFor(name);
            const key = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
            return data.cache.obj(key) ?? null;
        }),
        /** An item as a client knows it (`sdk.data.db.item`: name, bonuses, weapon tab, value; `ranged`: the ammunition a bow fires); null if unknown. */
        item: id => Number.isInteger(id) ? onceStatic("it:" + id, () => data.db.item(id) ?? null) : null,
        /**
         * What an item is worth in a shop, null when unknown. `item`'s `value` is the Exchange price (Pot of flour 94, 10 in a shop; a rune
         * axe 7,243, 12,800 in one): the shop's is worked out from high alchemy, always 60% of it (`sdk.data.db.itemValue`).
         */
        shopValue: id => Number.isInteger(id) ? onceStatic("sv:" + id, () => {
            const alch = data.db.itemValue(id)?.highAlch ?? null;
            return alch === null ? data.db.item(id)?.value ?? null : Math.max(1, Math.floor(alch / 0.6 + 1e-6));
        }) : null,
        /** Whether these combat levels, and the quests done (`questDone(name)`), meet an item's wear requirements (`sdk.data.server.canWearWithStats`); true when the SDK cannot say. */
        /**
         * The best tool of a kind ("axe", "pickaxe") among item ids it could get, that its levels let it use (`queries.bestTool` with
         * `among`, TSPS's tool tables); null when none, or when the SDK cannot answer for tools it does not hold (an answer outside the ids).
         */
        bestTool: (kind, ids) => { const id = sdk.client.queries.bestTool(sdk.client.read.self(), kind, { among: ids }) ?? null; return ids.includes(id) ? id : null; },
        canWear: (levels, id, questDone = null) => { try { return data.server.canWearWithStats(STATS.map(k => levels[k] ?? (k === "hitpoints" ? 10 : 1)), id, questDone) !== false; } catch { return true; } },
    };
}

// The seven combat skills in the game's skill order, as canWearWithStats takes them.
const STATS = ["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic"];

/** The towns a house can stand in, and the cache's word for one where it is another. */
const HOUSE_TOWNS = [["rimmington"], ["taverley", "taverly"], ["pollnivneach"], ["hosidius", "kourend"], ["rellekka"], ["aldarin"], ["brimhaven"], ["yanille"], ["prifddinas"]];
/** A world for tests: `{ methods: { skill: [...] }, sites: { name: [...] }, offering: { option: [...] }, shops: [...], drops: [{ item, npc }] }`. */
function fake({ quests = [], diaries = [], methods = {}, sites = {}, offering = {}, shops = [], ids = {}, named = {}, namedOffering = null, monsters = [], courses = [], starts = {}, drops = [], items = {}, wear = () => true, best = () => null, portals = [] } = {}) {
    const sorted = (list, here) => list.map(s => ({ ...s, distance: here ? near(s, here) : 0 })).sort((a, b) => a.distance - b.distance);
    return {
        methods: (skill, level = 99) => (methods[skill] ?? []).filter(m => (m.level ?? 1) <= level),
        sites: (name, here, limit = 8, { anyFloor = false } = {}) => sorted(Object.entries(sites).filter(([key]) => name instanceof RegExp ? name.test(key) : key === name)
            .flatMap(([, list]) => list).filter(s => anyFloor || !here || (s.z ?? 0) === (here.z ?? 0)), here).slice(0, limit),
        sitesNamed: (names, here, limit = 8, { anyFloor = false, ids = null } = {}) => sorted(Object.entries(sites).filter(([key]) => names.some(n => n.toLowerCase() === key.toLowerCase()))
            .flatMap(([, list]) => list).filter(s => (anyFloor || !here || (s.z ?? 0) === (here.z ?? 0)) && (!ids?.length || s.id == null || ids.includes(s.id))), here).slice(0, limit),
        quests: () => quests.map(q => ({ state: "not_started", ...q })),
        diaries: () => diaries.map(d => ({ done: 0, complete: false, claimed: false, ...d })),
        allShops: () => shops,
        courses: () => courses,
        housePortals: () => portals,
        courseStart: course => starts[course.key] ?? null,
        npcsOffering: (option, here) => sorted(offering[option] ?? [], here),
        npcsNamed: (names, here) => sorted(names.flatMap(n => named[String(n).toLowerCase()] ?? []), here),
        // `namedOffering` ({ "guard:pickpocket": [...] }) plays an SDK with "nameOptions"; without it, the names alone, as an older SDK.
        npcsNamedOffering: (names, option, here) => sorted(names.flatMap(n => namedOffering ? namedOffering[String(n).toLowerCase() + ":" + String(option).toLowerCase()] ?? []
            : named[String(n).toLowerCase()] ?? []), here),
        monstersNear: (at, minLevel, radius = 12) => sorted(monsters.filter(m => m.level >= minLevel && (m.z ?? 0) === (at.z ?? 0)), at).filter(m => m.distance <= radius),
        monstersUpTo: (at, maxLevel) => sorted(monsters.filter(m => m.level >= 1 && m.level <= maxLevel), at),
        attackable: () => [...new Set(monsters.filter(m => m.name).map(m => String(m.name).toLowerCase()))],
        shops: query => shops.filter(s => !query?.item || s.stock.some(i => i.name === query.item)),
        drops: query => drops.filter(d => !query?.item || d.item === query.item),
        itemId: name => ids[name] ?? null,
        item: id => items[id] ?? null,
        shopValue: id => items[id]?.value ?? null,
        canWear: (levels, id, questDone) => wear(levels, id, questDone),
        bestTool: (kind, ids) => best(kind, ids),
    };
}

/**
 * A skill's base level from the client's skills (getSkills: "Woodcutting"), by name in any case (activities are "woodcutting");
 * 1 when the client lists none. Live: an exact match read Woodcutting 31 as 1, so a Firemaking bot cut only normal trees.
 */
/**
 * Where to look for surface things (banks, fishing spots, shops) from: underground, the tile above it (a dungeon tile is 6400 north of
 * the surface over it). Searched from the dungeon tile itself nothing is "nearby" (seen live: Tamsin by Taverley Dungeon's
 * cauldron found no bank, a bot in the Wizards' Tower basement no fishing spot, step after step); the walk climbs out (walkTile).
 */
const UNDER = 6400; // tiles: how far north of the ground its dungeons are drawn (every map square of them; Wiki, Coordinates)
const underground = at => (at?.y ?? 0) >= UNDER;
/** Off the surface: underground, or in a place drawn past the surface's north edge (Legends' caves, Iban's cavern, Guthix' temple); Prifddinas is no cave. */
const NORTH_EDGE = 4160, ELVEN_CITY = [3136, 3391, 5952, 6207];
const offSurface = at => (at?.y ?? 0) >= NORTH_EDGE && !(at.x >= ELVEN_CITY[0] && at.x <= ELVEN_CITY[1] && at.y >= ELVEN_CITY[2] && at.y <= ELVEN_CITY[3]);
const surface = at => (at && underground(at) ? { ...at, y: at.y - UNDER } : at);
const levelOf = (skills, name) => (skills ?? []).find(s => String(s.name).toLowerCase() === String(name).toLowerCase())?.baseLevel ?? 1;

/**
 * The order to try a tool group's names in (TSPS lists every tool that works, cheapest first). For axes and pickaxes: from the best one its
 * levels let it use (`queries.bestTool` among them) down, so a level-36 woodcutter tries an adamant axe before a bronze one (live
 * 2026-12-19: Mid bots with Woodcutting 36 bought bronze axes); for other tools, or when the SDK cannot say, the first six as listed.
 * `{ order, best, kind }`: `best` the name TSPS called best, or null.
 */
function toolOrder(world, names = []) {
    const kind = names.some(n => /pickaxe$/i.test(n)) ? "pickaxe" : names.some(n => /(^| )axe$/i.test(n)) ? "axe" : null;
    const ids = names.map(n => world.itemId(n));
    const id = kind ? world.bestTool?.(kind, ids.filter(Number.isInteger)) ?? null : null;
    const at = id === null ? -1 : ids.indexOf(id);
    if (at < 0) return { order: names.slice(0, 6), best: null, kind };
    // Only the ones its levels let it use, each asked of TSPS on its own: the list is by tier, and an unobtainable best one (the league's
    // Echo axe, no requirement) must not lead it down past a Crystal or Dragon axe to a Rune axe it cannot use (seen live: Fresh 4
    // and Stress 3, Woodcutting 1, set out to buy a rune axe).
    const usable = (n, i) => Number.isInteger(ids[i]) && (i === at || world.bestTool(kind, [ids[i]]) === ids[i]);
    return { order: names.slice(0, at + 1).filter(usable).reverse().slice(0, 8), best: names[at], kind };
}

/** A site's distance with another floor counted as FLOOR_TILES further, to sort sites already within reach (byFloor's weight). */
const floorCost = (a, here) => Math.max(Math.abs(a.x - here.x), Math.abs(a.y - here.y)) + FLOOR_TILES * Math.abs((a.z ?? 0) - (here.z ?? 0));

/**
 * The last `limit` lines the game itself told it, on whichever channel: much of what a click answers ("This trapdoor seems totally locked.")
 * comes as a typed message the client hides under Filtered, not as a plain game message. An NPC's or a player's line has a `from`.
 */
const gameSays = (sdk, limit = 100) => (sdk.client.read.getChat?.({ types: ["game", "typed"] }) ?? []).filter(m => !m.from).slice(-limit);

module.exports = { idFor, gameSays, nearFirst, UNDER, underground, offSurface, floorCost, surface, of, fake, near, byFloor, clusters, stockists, FLOOR_TILES, levelOf, toolOrder };
