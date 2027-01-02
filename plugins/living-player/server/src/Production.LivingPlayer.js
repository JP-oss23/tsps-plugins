"use strict";

// Reusable production by the make menu, for every skill whose methods are "use these items together" (Fletching, Herblore, Crafting) or
// "use this item at that station" (a potter's wheel, a spinning wheel). Pure, like Gathering: it picks one method the account can make
// now (or the first thing it lacks) from what TSPS lists (Registry), and returns a step the plugin executes with the SDK's useItemOnItem,
// useItemOnLoc or interactLoc followed by makeFromMenu, then verifies by the products in the bag and the skill's XP.
const R = require("./Registry.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const { toolStep } = require("./Life.LivingPlayer");
const Account = require("./Account.LivingPlayer");
const { altarFor } = require("./Helper.LivingPlayer");

const lower = s => String(s ?? "").toLowerCase();
/** Coins are taken out for this many casts of a spell that costs them (Plank Make), and left in the bag while it is cast (Questing.purseFor). */
const PAID_CASTS = 4;
/** What another spellbook's spell must be worth beside the best of its own book, for the walk to the altar. */
const BOOK_WORTH = 1.5;
/** The one teleport whose row names no place it goes to. */
const HOUSE_SPELL = /^teleport to house$/i;
const CAPS = ["item-option", "item-consume", "make-combine", "make-station", "cook-range", "magic:cast", "magic:spell", "runecraft", "offer", "open-altar", "burn-held"];
const atHand = (poss, t) => { const h = poss.holds?.(t); return h ? h.worn + h.carried > 0 : poss.has(t); };
const carried = (poss, t) => poss.holds?.(t)?.carried ?? 0;
const banked = (poss, t) => poss.holds?.(t)?.banked ?? 0;

/** The production methods of a skill, in the registry. */
const methodsOf = (registry, skill) => registry.methods.filter(m => m.skill === skill && m.stage === "executable" && (CAPS.includes(m.capability) || m.asked === skill));

/** An input's names: any one of them will do (read.skillMethods `any`). */
const namesOf = i => i.any ?? [i.name];
const carriedOf = (poss, i) => namesOf(i).reduce((sum, n) => sum + carried(poss, n), 0);
/** How many sets of a method's inputs it carries. */
const sets = (m, poss) => Math.min(...m.method.inputs.map(i => Math.floor(carriedOf(poss, i) / i.count)));

const { nearFirst, byFloor, floorCost } = require("./World.LivingPlayer");
/**
 * The nearest placed station for a method (null for a combine, or when the map has none within reach it has not avoided). A station the
 * game refuses until a quest is done (`quests`, sdk.client.read.objectSites: Cam Torum's Forge, Doric's anvil) is skipped until `questDone` says each is.
 */
function stationFor(world, m, here, places, now, questDone = () => true, reach = Infinity) {
    const locs = m.method.at?.locs ?? [];
    if (!locs.length) return null;
    // A row that names its loc's id (an altar in the open: every prayer altar is an "Altar" too) takes that loc only.
    const id = m.method.at?.locId;
    // One that gives its loc's tile takes the one there (ten altars are called Chaos altar; one takes bones).
    const tile = m.method.at?.tile;
    const sites = world.sitesNamed(locs, here, 8, { anyFloor: true, ...(id != null ? { ids: [id] } : {}) });
    return byFloor((tile ? [sites.find(a => a.x === tile.x && a.y === tile.y) ?? { name: locs[0], x: tile.x, y: tile.y, z: tile.z ?? 0 }] : sites).filter(a => (a.quests ?? []).every(q => questDone(q)) && (id == null || a.id == null || a.id === id)), here)
        .map(a => ({ name: a.name, x: a.x, y: a.y, z: a.z ?? 0, k: Places.key("station", a.x >> 3, a.y >> 3, m.name), d: Math.max(Math.abs(a.x - here.x), Math.abs(a.y - here.y)) }))
        .filter(a => a.d <= reach && !Places.avoid(places, a.k, now)).sort((a, b) => floorCost(a, here) - floorCost(b, here))[0] ?? null;
}

/**
 * The next production step for a skill: `{ do: "make", key, how, use, product, ... }`, a withdraw or an acquisition for the first
 * thing missing, or an idle step with the reason. `pin`: a method name, taken exactly or not at all.
 * Each input comes, in this order, from the bag, the bank, another method of the skill it can make it with (a potion's unfinished
 * potion, its clean herb), a shop TSPS lists (`world.shops`), the economy (`acquire`), a gatherer's step that brings it (`gather(item,
 * count)`: soft clay from its rocks), or a monster that drops it (`world.drops`, fought by `fight(names, item)`). A method whose chain cannot be supplied gives way to the next best.
 */
function next({ world, registry, skill, pin = null, level = 1, poss, persona, acquire, obtain, here, places = {}, now = 0, policy = null, free = 28, fight = null, gather = null, questDone = () => true, taught = () => false, book = null, levels = null, wild = require("./Banks.LivingPlayer").WILD }) {
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    if (!rules.trains(skill, level)) return { do: "idle", why: "a " + rules.build + " build does not train " + skill };
    const all = methodsOf(registry, skill);
    if (!all.length) return { do: "idle", why: "no " + skill + " method this package can make" };
    // A method TSPS refuses until a quest is done (read.skillMethods `quests`: Sanfew serum needs Zogre Flesh Eaters) waits for it.
    const owed = m => (questDone ? (m.method.quests ?? []).find(q => !questDone(q)) : null) ?? null;
    // A method taught outside a quest (read.skillMethods `unlocks`: Otto's barbarian mixes, Primula's super antifire, the Slayer reward
    // for broad arrows) is left alone until the client shows it was taught (`taught`, taughtOf): the game only
    // answers "Nothing interesting happens." Live probe 2026-12-19: Attack mix(2) and Antipoison mix(2), "nothing made".
    const untaught = m => (m.method.unlocks ?? []).find(u => !taught(u)) ?? null;
    // A spell is cast from its own spellbook (read.skillMethods `at.spellbook`); `book` is the one open now. Another is prayed for at its altar.
    const otherBook = m => (book && m.method.at?.spellbook && m.method.at.spellbook !== book ? m.method.at.spellbook : null);
    const noBook = m => { const want = otherBook(m); return Boolean(want) && (!altarFor(want, book) || Places.avoid(places, "book:" + want, now)); };
    // Another skill's level it needs too (read.skillMethods `skills`: Bake Pie's Cooking, 40 Defence for the Lunar book).
    const short = m => Object.entries(m.method.skills ?? {}).filter(([s, n]) => levels && (levels[lower(s)] ?? 1) < n).map(([s, n]) => s + " " + n)[0] ?? null;
    let usable = all.filter(m => m.level <= level && !owed(m) && !untaught(m) && !noBook(m) && !short(m));
    if (pin) {
        const exact = all.find(m => lower(m.name) === lower(pin));
        if (!exact) return { do: "idle", gone: true, why: "no " + skill + " method called " + pin + " in the catalogue any more" };
        if (exact.level > level) return { do: "idle", blocked: "level", why: "needs " + skill + " " + exact.level + " for " + pin };
        if (owed(exact)) return { do: "idle", blocked: "quest", quest: owed(exact), why: pin + " needs " + owed(exact) + " first" };
        if (untaught(exact) && taught(untaught(exact)) !== null) return { do: "idle", blocked: "unlock", unlock: untaught(exact), why: pin + " needs " + untaught(exact) + " taught first" };
        if (short(exact)) return { do: "idle", blocked: "level", why: pin + " needs " + short(exact) };
        if (noBook(exact)) return { do: "idle", blocked: "spellbook", why: pin + " needs the " + otherBook(exact) + " spellbook" };
        usable = [exact];
    }
    const makers = all.filter(m => m.level <= level && !owed(m) && !untaught(m));
    const getItem = (name, forMethod) => toolStep({ tool: name, id: world.itemId(name), forMethod, poss, rules, acquire, persona, obtain, places, now, here });
    const reasons = [];
    let reach = Infinity; // of the stations it looks at now: near ones first (nearFirst, below)
    // One input: null when carried, a step when it can be had, false when no way is known.
    const supply = (name, count, depth) => {
        if (carried(poss, name) >= count) return null;
        if (rules.bank && banked(poss, name) > 0) return { do: "withdraw", from: "bank", items: [name], ...(/^coins$/i.test(name) ? { amounts: { [name]: Math.min(banked(poss, name), count * PAID_CASTS) } } : {}), forMethod: skill };
        if (depth < 3) for (const maker of makers.filter(x => x.method.outputs?.some(o => lower(o) === lower(name)))) {
            const step = chain(maker, depth + 1);
            if (step) return step;
        }
        const shops = (() => { try { return world.shops?.({ item: name }) ?? []; } catch { return []; } })();
        const keepers = [...new Set(shops.flatMap(sh => (sh.keepers ?? []).map(k => typeof k === "string" ? k : k.name).filter(Boolean)))];
        if (keepers.length && (poss.coins?.carried ?? 0) + (poss.coins?.banked ?? 0) > 0) return { do: "buy", item: name, amount: Math.max(count, 10), via: "shop", keepers, forMethod: skill };
        const bought = getItem(name, skill);
        if (bought) return bought;
        // Gathered before fought for (live probe 2026-12-18: soft clay for pots, and the bot went to fight an earthen nagua).
        const gathered = gather ? gather(name, count) : null;
        if (gathered) return gathered;
        const droppers = (() => { try { return world.drops?.({ item: name }) ?? []; } catch { return []; } })();
        const fought = droppers.length && fight ? fight([...new Set(droppers.map(d => d.npc.name))], name) : null;
        if (fought) return fought;
        reasons.push("no way found to obtain " + name);
        return false;
    };
    // A method's next step: its tool, then each input in turn, then the make step itself; false when a piece cannot be had.
    const chain = (m, depth = 0) => {
        const row = m.method;
        // An altar behind ruins needs its talisman in hand or its tiara worn (either opens the ruins): one more tool, any of them.
        const entry = row.at?.entry ? [[...(row.at.entry.use ?? []), ...(row.at.entry.wear ?? [])]] : [];
        const tool = [...(row.tools ?? []), ...entry].find(g => g.length && !g.some(t => atHand(poss, t)));
        if (tool) {
            const inBank = tool.find(t => banked(poss, t));
            if (rules.bank && inBank) return { do: "withdraw", from: "bank", items: [inBank], forMethod: skill };
            const got = getItem(tool[0], skill);
            if (!got) reasons.push("no way found to obtain a " + tool[0]);
            return got ?? false;
        }
        // A spell some staff must be wielded for (Iban Blast, the god spells, Magic Dart): any of them.
        if (row.staves?.length && !row.staves.some(s => (poss.holds?.(s)?.worn ?? 0) > 0)) {
            const staff = row.staves.find(s => carried(poss, s) > 0), kept = row.staves.find(s => banked(poss, s) > 0);
            if (staff) return { do: "equip", item: staff, slot: "weapon", why: row.name + " is cast with it" };
            if (rules.bank && kept) return { do: "withdraw", from: "bank", items: [kept], forMethod: skill };
            const got = getItem(row.staves[0], skill);
            if (!got) reasons.push("no way found to obtain a " + row.staves[0]);
            return got ?? false;
        }
        for (const i of row.inputs) {
            if (i.any && carriedOf(poss, i) >= i.count) continue;
            const step = supply(i.any?.find(n => rules.bank && banked(poss, n) > 0) ?? i.name, i.count, depth);
            if (step !== null) return step;
        }
        return makeStep(m);
    };
    const makeStep = m => {
        const row = m.method, want = otherBook(m), altar = altarFor(want, book);
        if (altar) return { do: "book", skill, method: m.name, book: want, ...altar, area: { name: "the altar for the " + want + " spellbook", ...altar.at }, k: "book:" + want, why: altar.text + ": " + m.name + " needs the " + want + " spellbook" };
        // A spell: its runes are in the bag (the inputs above), so cast it; as many casts as the runes allow (25 at most a step).
        // One that is not cast at a monster, or a combat spell primed on the caster (`at.cast` "self"): Production.castSpell.
        if (m.capability === "magic:spell" || (m.capability === "magic:cast" && (row.at.cast === "self" || HOUSE_SPELL.test(row.at.spell ?? "")))) {
            const isRune = i => /\brune$/i.test(i.name), uses = row.inputs.filter(i => !isRune(i)), box = row.at.area;
            const at = row.at.cast === "loc" ? stationFor(world, m, here, places, now, questDone ?? (() => true), reach) : null;
            if (row.at.cast === "loc" && !at) { reasons.push("no " + (row.at.locs ?? []).join(" or ") + " known within reach for " + m.name); return false; }
            if (at && rules.wilderness === false && wild(at)) { reasons.push("the " + at.name + " for " + m.name + " is in the Wilderness"); return false; }
            const area = at ? { name: at.name, x: at.x, y: at.y, z: at.z } : box ? { name: "where " + row.at.spell + " works", x: Math.floor((box.x1 + box.x2) / 2), y: Math.floor((box.y1 + box.y2) / 2), z: 0 } : null;
            // Something to use up, or cast on: again while it lasts. Else its effect is on already: once.
            const again = uses.length > 0 || row.at.cast === "item", fee = uses.find(i => /^coins$/i.test(i.name))?.count;
            return { do: "spell", skill, method: m.name, key: m.key, spell: row.at.spell, cast: row.at.cast, on: row.at.on ? [row.at.on] : null, menu: row.at.menu ?? null, uses, runes: row.inputs.filter(isRune),
                casts: again ? Math.max(1, Math.min(sets(m, poss), 25)) : 1, station: at, area, k: at?.k ?? null, ...(fee ? { coins: fee * PAID_CASTS } : {}) };
        }
        if (m.capability === "magic:cast") return { ...(row.targets ? { targets: row.targets } : {}), do: "cast", skill, method: m.name, key: m.key, spell: row.at.spell, teleport: row.at.teleport ?? null,
            runes: row.inputs, casts: Math.max(1, Math.min(sets(m, poss), 25)) };
        // Runecrafting: to the tile beside the ruins; the executor goes in, crafts at the altar and leaves by the portal. A row that uses an item
        // on the altar (`at.use`: a combination rune's elemental rune, an elemental amulet's gem) uses it there instead of Craft-rune.
        if (m.capability === "runecraft") {
            const t = row.at.entry.tile, k = Places.key("station", t.x >> 3, t.y >> 3, m.name);
            if (Places.avoid(places, k, now)) { reasons.push("the " + m.name + " ruins failed lately"); return false; }
            return { do: "make", skill, method: m.name, key: m.key, xp: m.xp ?? null, how: "rune", inputs: row.inputs, tools: [], product: row.outputs[0], products: row.outputs ?? [],
                sets: Math.max(1, Math.min(sets(m, poss), 28)), entry: row.at.entry, altarId: row.at.locId, useAt: row.at.use ?? null, station: { name: "Mysterious ruins", x: t.x, y: t.y, z: t.z ?? 0, k },
                area: { name: m.name + " ruins", x: t.x, y: t.y, z: t.z ?? 0 }, k };
        }
        const offering = R.offerAt(row);
        const atStation = R.station(row) || R.cookAt(row) || offering || R.openAltar(row);
        // A pinned method goes to its station wherever it is (live probe: the Ectofuntus Loader, 440 tiles from Lumbridge, "not within reach").
        const station = atStation ? stationFor(world, m, here, places, now, questDone ?? (() => true), reach) : null;
        if (atStation && !station) { reasons.push("no " + row.at.locs.join(" or ") + " known within reach for " + m.name); return false; }
        // An altar in the Wilderness (the Chaos altar) only for an account that goes there (policy.wilderness).
        if (station && rules.wilderness === false && wild(station)) { reasons.push("the " + station.name + " for " + m.name + " is in the Wilderness"); return false; }
        const how = station ? "station" : m.capability === "item-option" || m.capability === "item-consume" ? "item" : "combine";
        const n = Math.max(1, Math.min(sets(m, poss), 28));
        return { do: "make", skill, method: m.name, key: m.key, xp: m.xp ?? null, how, use: R.items(row), inputs: row.inputs, tools: (row.tools ?? []).map(g => g[0]),
            product: row.outputs[0], products: row.outputs ?? [], sets: n, station: station ? { name: station.name, x: station.x, y: station.y, z: station.z, k: station.k } : null, option: row.option ?? row.at?.option ?? null, useAt: row.at?.use ?? null, menu: row.at?.menu ?? null, ...(row.at?.jewellery ? { jewellery: row.at.jewellery, component: row.at.component ?? null } : {}),
            area: station ? { name: station.name, x: station.x, y: station.y, z: station.z } : null, k: station?.k ?? null, ...(offering || m.capability === "burn-held" ? { repeat: true } : {}), ...(R.openAltar(row) ? { locId: row.at.locId } : {}) };
    };
    // Best first: what it can make from the bag now, then what the bank holds, then XP.
    const score = m => (sets(m, poss) > 0 ? 2 : m.method.inputs.every(i => banked(poss, i.name) + carried(poss, i.name) >= i.count) ? 1 : 0);
    // A teleport or a utility spell is cast only when asked for (a pinned method: a diary task's teleport); training casts at a monster where it
    // stands, or makes something of what it has (jewellery enchanted, ore superheated, leather tanned).
    const makes = m => (m.method.outputs ?? []).length > 0 && m.method.inputs.some(i => !/\brune$/i.test(i.name));
    if (!pin) usable = usable.filter(m => !m.method.at?.teleport && (m.capability !== "magic:spell" || makes(m)) && !m.asked);
    const worth = m => m.xp / (otherBook(m) ? BOOK_WORTH : 1);
    const ordered = usable.sort((a, b) => score(b) - score(a) || (worth(b) - worth(a)) || (a.key < b.key ? -1 : 1));
    if (!ordered.length) return { do: "idle", why: "no " + skill + " method at level " + level };
    const found = nearFirst(r => {
        reach = r; reasons.length = 0;
        for (const m of ordered.slice(0, pin ? 1 : 12)) { const step = chain(m); if (step) return step; }
        return null;
    }, { far: Boolean(pin) });
    if (found) return found;
    return { do: "idle", why: reasons[0] ?? "nothing it can make" };
}

/**
 * The make menu's name for a product: its own name when offered, else the longest offered name it ends with (the potter's wheel offers
 * "Pot" for Unfired pot and "Cup" for the oven's Empty cup, live probe 2026-12-18), else the product's name as before.
 */
function menuLabel(product, offered, menu = null, inputs = []) {
    const want = String(product).toLowerCase();
    const names = (offered ?? []).map(String);
    // The row's own label (read.skillMethods at.menu: the wheel's "Set of cups" makes an Unfired cup), when the menu offers it.
    if (menu && names.some(n => n.toLowerCase() === String(menu).toLowerCase())) return names.find(n => n.toLowerCase() === String(menu).toLowerCase());
    if (names.some(n => n.toLowerCase() === want)) return names.find(n => n.toLowerCase() === want);
    // A cooking menu names what goes in, not what comes out (a range offers "Bread dough" for Bread, live probe 2026-12-19).
    const input = names.find(n => inputs.some(i => String(i).toLowerCase() === n.toLowerCase()));
    if (input) return input;
    const ends = names.filter(n => want.endsWith(" " + n.toLowerCase())).sort((a, b) => b.length - a.length);
    if (ends[0]) return ends[0];
    // A longer name with the product's words in order, some cut short ("Unpowered staff orb", "Unstrung composite bow"): the only such one.
    const words = want.split(/\s+/);
    const fits = names.filter(n => { let at = 0; for (const w of n.toLowerCase().split(/\s+/)) if (at < words.length && w.startsWith(words[at])) at += 1; return at === words.length; });
    return fits.length === 1 ? fits[0] : product;
}

/**
 * Two things put together (`use`: the tool first, when there is one). The game wants some tools only carried (a hammer for brutal arrows and
 * crossbows, a pestle for anti-odour salt): where the tool does nothing to the first thing, the first two things go together instead, and
 * `memo` keeps the way that worked. `started()`: the make menu, or something used up. `offered()`: the menu's names, or null: a menu without
 * the product (a chisel on an antler offers bolts, not the sunlight crossbow) is the wrong way too.
 */
async function combine({ step, memo = {}, use, wait, started, offered = () => null }) {
    const inputs = (step.inputs ?? []).map(i => i.name);
    const right = () => { const names = offered(); return !names?.length || names.includes(menuLabel(step.product, names, step.menu, inputs)); };
    const ways = [step.use.slice(0, 2)];
    if ((step.tools ?? []).includes(step.use[0]) && step.inputs.length > 1) ways.push(step.inputs.slice(0, 2).map(i => i.name));
    let used = null;
    for (let w = memo.way ?? 0; w < ways.length; w++) {
        used = await use(...ways[w]);
        if (ways.length === 1) break;
        for (let t = 0; t < 4 && !started(); t++) await wait();
        if (started() && (right() || w === ways.length - 1)) { memo.way = w; break; }
    }
    return used;
}
/** The answer to "Are you sure you wish to teleport to the Wilderness?" for a teleport that was asked for; null for any other menu. */
const BOOK = /^(standard|ancient|arceuus|lunar)$/i;
const sureOf = dialog => {
    const options = dialog?.kind === "options" ? (dialog.options ?? []).map(String) : [];
    // Spellbook Swap's own question, which book: the first it offers (each gives the same experience).
    return options.find(o => /^yes, teleport me now/i.test(o)) ?? (options.length && options.every(o => BOOK.test(o)) ? options[0] : null);
};
/**
 * An item used on a station until it starts: the make menu, or the work itself (`started`), within a few ticks. A range in a house whose
 * wall the walk stopped at answers nothing: walked up to through its door (`approach`), then used again. Next to it already, a wall between
 * them: round to its other side (`otherSide`). `{ success, message }`.
 */
/** A monster for its spell: one in view (`pick()`), else at the nearest of `spots`, four at most; `none(spot)`: nobody free there, or no way to it. */
async function toTarget({ spots, pick, walk, wait, none }) {
    let target = pick(), walked = null, spot = null;
    for (const next of target ? [] : spots.slice(0, 4)) {
        walked = await walk(spot = next);
        for (let t = 0; walked === "ok" && t < 5 && !(target = pick()); t++) await wait();
        if (target) break;
        none(next);
    }
    return { target, spot, walk: walked };
}

/**
 * What was taught outside a quest, as the client is told it (row `unlocks`): Otto's herblore varbit (1: he asked for an attack mix, 3: every
 * mix), Primula's super antifire, the Slayer reward for broad ammunition; Relicym's balm by the quest that teaches it. Unknown: not taught.
 */
const TAUGHT = { barbarian_herblore: [3761, 3], "barbarian_herblore:started": [3761, 1], super_antifire: [6140, 1], "Broader Fletching": [3208, 1] };
const TAUGHT_BY = { relicyms_balm: "Zogre Flesh Eaters" };
/** Never sent to a client (null: only the game's refusal tells), once the quest it also needs is done. */
const UNTOLD = { bones_to_peaches: null, god_spell: null, digsite_pendant: "The Dig Site", cooked_karambwan: "Tai Bwo Wannai Trio" };
const taughtOf = ({ varbitOf, questDone, diaryDone = () => false }) => unlock => {
    if (/^hunter_rumours:/.test(unlock)) return null; // Hunters' Rumours finished: a count no client is sent
    if (unlock in UNTOLD) return UNTOLD[unlock] && !questDone(UNTOLD[unlock]) ? false : null;
    if (unlock === "fremennik_hard_diary") return Boolean(diaryDone("fremennik", "hard"));
    const [id, least] = TAUGHT[unlock] ?? [];
    return id ? (varbitOf(id) ?? 0) >= least : Boolean(TAUGHT_BY[unlock] && questDone(TAUGHT_BY[unlock]));
};
/** What alchemy is never cast on: what pays for the spell, and money. */
const KEEPS = /\brunes?$|^coins$|^platinum token$/i;
const CAST_TICKS = 14, CAST_REST = 5, CAST_MISSES = 3, SOMEONE_COMES = 50; // NPC Contact pays 7 ticks after the click, a grab when it lands; alchemy's own 5
/**
 * A spell cast until its casts or its materials run out, each cast proved by the Magic XP it gave. `io`: `cast(spell, target)`, `xp()`,
 * `wait()` (a tick), `bag()` ([{ name, slot }]), `loc(name)` and `ground()` (in view, or null), `menu()` (a make menu's names, or null),
 * `said()` (what the game said meanwhile), `choose(name)`, `sure()` (answers an "are you sure" question; true when it did), `ready()` (its runes are still there).
 * `{ casts, stuck }`.
 */
async function castSpell({ step, io }) {
    const out = { casts: 0 }, named = names => i => names.some(n => lower(n) === lower(i.name));
    // Somebody else (step.cast "npc", "player"): the nearest in view that has not turned it down; nobody there, it waits a while for one.
    const someone = ["npc", "player"].includes(step.cast), refused = new Set();
    const target = () => {
        if (someone) { const them = io.others(step.cast).find(o => !refused.has(o.index)); return them ? { kind: step.cast, index: them.index } : null; }
        if (step.cast === "item") { const item = io.bag().find(step.on ? named(step.on) : i => !KEEPS.test(i.name)); return item ? { kind: "inventory", slot: item.slot } : null; }
        if (step.cast === "loc") { const loc = io.loc(step.station.name); return loc ? { kind: "loc", id: loc.id, x: loc.x, y: loc.y } : null; }
        if (step.cast === "ground") { const item = io.ground(); return item ? { kind: "ground", id: item.id, x: item.x, y: item.y } : null; }
        return undefined;
    };
    for (let missed = 0; out.casts < step.casts && io.ready();) {
        let at = target();
        for (let t = 0; someone && !at && !refused.size && t < SOMEONE_COMES; t++) { await io.wait(); at = target(); }
        if (at === null && refused.size) { const said = (io.said?.() ?? []).slice(-1)[0]; out.stuck ??= step.spell + " gave nothing on " + refused.size + " " + step.cast + "s" + (said ? ": " + said : ""); break; }
        if (at === null) { if (!out.casts) out.stuck = "no " + (step.station?.name ?? step.on?.[0] ?? (someone ? step.cast : step.cast === "ground" ? "item on the ground" : "item to cast it on")) + " in view"; break; }
        const before = io.xp();
        io.cast(step.spell, at);
        for (let t = 0; t < CAST_TICKS && io.xp() === before; t++) {
            await io.wait();
            const names = io.menu();
            if (names) { await io.choose(menuLabel(step.menu ?? step.method, names)); continue; }
            if (io.sure()) t = 0;
        }
        if (io.xp() > before) { out.casts += 1; missed = 0; }
        else if (someone) refused.add(at.index);
        else if (++missed >= CAST_MISSES) { const said = (io.said?.() ?? []).slice(-2).join(" / "); out.stuck = "no XP from " + CAST_MISSES + " casts in a row" + (said ? ": " + said : ""); break; }
        for (let t = 0; t < CAST_REST && out.casts < step.casts; t++) await io.wait();
    }
    return out;
}

const STARTS_IN = 6, WALKS_MOST = 90; // standing still; on its way there (`spot()`: where it is), round a house to its door
async function startAt({ name, use, wait, started, approach, otherSide = async () => false, spot = () => "" }) {
    let why = null;
    for (let tries = 0, near = false; tries < 3; tries++) {
        const used = await use();
        for (let t = 0, all = 0; used?.success !== false && t < STARTS_IN && all < WALKS_MOST && !started(); all++) {
            const was = spot();
            await wait();
            t = spot() === was ? t + 1 : 0;
        }
        if (started()) return { success: true };
        why = used?.success === false ? String(used.message ?? "could not start") : "nothing happened at the " + name;
        if (!near && await approach()) near = true;
        else if (tries === 2 || !await otherSide()) break;
        else tries = 1;
    }
    return { success: false, message: why };
}

/** Whether there is more to do after a try: something was used up, or an offering gave its XP and the altar kept the bone back (half of them). */
const goesOn = (step, { before, after, xp }) => after.some((n, i) => n !== before[i]) || Boolean(step.repeat && xp > 0);

module.exports = { castSpell, taughtOf, toTarget, goesOn, combine, sureOf, startAt, CAPS, methodsOf, sets, next, menuLabel, stationFor };
