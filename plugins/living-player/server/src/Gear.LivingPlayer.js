"use strict";

// Gear upgrades, as a player keeps a best-in-slot list for each style at its levels and works toward it (owner, 2026-12-20: for its
// current and banked styles, bought or hunted, "hunting items that can be bought sometimes can make players money"). Pure. Every fact
// about an item comes from TSPS through the SDK (`sdk.data.db.item`: equipSlot, bonuses, weapon tab, value; `canWearWithStats`), shops
// from `read.shops`, drops and their chance per kill from `read.drops`: no gear table here.
//
// One step at a time, the biggest gain first: wear a better item it carries, take a better one out of the bank, else buy it or hunt
// it, whichever costs it less: the price against what it earns, or the kills the drop needs (its chance per kill) less what the rest of
// the loot is worth. A thrifty or combat-loving character leans to hunting, an impatient or rich one to buying.

const lower = s => String(s ?? "").toLowerCase();
// sdk.data.db.item equipSlot numbers (the game's equipment slots).
const SLOT = { head: 0, cape: 1, neck: 2, weapon: 3, body: 4, shield: 5, legs: 7, hands: 9, feet: 10, ring: 12 };
const SLOTS = Object.keys(SLOT);
// Bonus positions in sdk.data.db.item(id).bonuses.
const B = { stab: 0, slash: 1, crush: 2, magic: 3, ranged: 4, dStab: 5, dSlash: 6, dCrush: 7, dMagic: 8, dRanged: 9, strength: 10, rangedStrength: 11, magicDamage: 12, prayer: 13 };
// A gain smaller than this is not worth a trip (a +1 is a rounding of a player's attention).
const MIN_GAIN = 2;
// Nor is a paid one (bought or hunted) under this share of what its whole kit scores (seen live: at Melee 75 in full kit it crossed
// the map for a Cape of Legends, and ten minutes went on shopping before the first fight).
const WORTH_BUYING = 0.04;

/** The style a weapon fights with (sdk.data.db.item): ranged by its ammunition record, magic by a staff's tab, else melee. */
function weaponStyle(def) {
    if (!def) return "melee";
    if (def.ranged) return "ranged";
    if (/STAFF|WAND|TRIDENT|SCEPTRE/i.test(def.weaponInterface ?? "")) return "magic";
    return "melee";
}

const USUAL_SPEED = 4; // ticks between a scimitar's or a whip's attacks: what a weapon's speed is measured against
/** What an item is worth to a style: its attack and strength for the style, a little of its defences. A weapon of another style is 0. */
function score(def, style) {
    if (!def || !Array.isArray(def.bonuses)) return 0;
    const b = i => Number(def.bonuses[i] ?? 0);
    if (def.equipSlot === SLOT.weapon && weaponStyle(def) !== style) return 0;
    const defence = (b(B.dStab) + b(B.dSlash) + b(B.dCrush) + b(B.dMagic) + b(B.dRanged)) / 5;
    if (style === "ranged") return b(B.ranged) + 1.5 * b(B.rangedStrength) + 0.3 * defence;
    if (style === "magic") return b(B.magic) + 3 * b(B.magicDamage) + 0.3 * defence;
    const attack = Math.max(b(B.stab), b(B.slash), b(B.crush)), rest = 0.3 * defence + 0.1 * b(B.prayer);
    // A weapon by its damage a tick, as the game rolls it: accuracy and max hit each grow with 64 + the bonus, over the ticks between attacks.
    if (def.equipSlot === SLOT.weapon && attack <= 0 && b(B.strength) <= 0) return 0; // a toy, however fast
    if (def.equipSlot === SLOT.weapon && def.attackSpeed > 0) return (64 + attack) * (64 + b(B.strength)) / 64 * (USUAL_SPEED / def.attackSpeed) - 64 + rest;
    return attack + 1.5 * b(B.strength) + rest;
}

/**
 * Buy or hunt one item: hours of its earning the price costs, against hours of kills (1 / chance per kill, at `killsPerHour`) less what
 * the other loot of those kills is worth in hours (`lootPerKill` coins). A thrifty character (thrift >= 70) feels a price more, one who
 * likes combat feels kills less, an impatient one (patience <= 30) feels a long hunt more. `{ way: "buy" | "hunt", buyHours, huntHours }`.
 */
function buyOrHunt({ price = null, rarity = null, killsPerHour = 60, lootPerKill = 0, earnPerHour = 50000, persona = {} }) {
    const earn = Math.max(1000, earnPerHour);
    const buyHours = price == null ? Infinity : (price / earn) * ((persona.thrift ?? 50) >= 70 ? 1.5 : 1);
    let huntHours = Infinity;
    if (rarity && rarity > 0) {
        const kills = 1 / rarity;
        const hours = kills / Math.max(1, killsPerHour);
        huntHours = Math.max(0, hours - (kills * lootPerKill) / earn) * ((persona.likes?.combat ?? 0) > 0 ? 0.7 : 1) * ((persona.patience ?? 50) <= 30 ? 1.5 : 1);
    }
    return { way: huntHours < buyHours ? "hunt" : "buy", buyHours, huntHours };
}

/**
 * The next gear step for a style, or null. `worn`: { slot name: def } (sdk.data.db.item of what it wears); `candidates`: items it could
 * have, `{ def, where: "carried"|"bank"|"shop"|"ge"|"drop", price?, npc?, rarity?, keepers?, lootPerKill? }`; `canWear(id)`; `coins` it
 * can spend; `members` world. Steps: { do: "equip", item, slot } | { do: "withdraw", from: "bank", items, forMethod: "gear" } |
 * { do: "buy", item, via: "shop"|"ge", price, keepers? } | { do: "hunt", npc, item, rarity }; each with `gear: { slot, from, to, gain }`.
 */
/** Under combat level 10 with a weapon, body and legs on (`worn` by slot), it fights before it looks for better: every level makes this gear old. */
const BEGINNER = 10;
const fightsFirst = (level, worn = {}) => level != null && level < BEGINNER && Boolean(worn.weapon && worn.body && worn.legs);
/** The most kills it would set out to hunt one drop for: 100, plus 4 for each point of patience (300 at 50). */
const maxHunt = (persona = {}) => 100 + 4 * (persona.patience ?? 50);

function next({ style = "melee", worn = {}, candidates = [], canWear = () => true, coins = 0, members = false, persona = {}, earnPerHour, killsPerHour = () => 60, locked = [], level = null }) {
    if (fightsFirst(level, worn)) candidates = candidates.filter(c => ["carried", "bank"].includes(c.where));
    const twoHanded = worn.weapon?.twoHanded === true;
    const choices = [];
    // `locked`: names of worn items the task depends on (Slayer.kit: earmuffs, a leaf-bladed sword). Their slots are left alone, and
    // a locked shield is not put away for a two-handed weapon: a generic upgrade never replaces mandatory gear.
    const least = Math.max(MIN_GAIN, WORTH_BUYING * SLOTS.reduce((t, s) => t + score(worn[s], style), 0));
    const held = new Set(locked.map(lower));
    const isLocked = slot => held.has(lower(worn[slot]?.name));
    for (const slot of SLOTS) {
        if (isLocked(slot)) continue;
        if (slot === "shield" && twoHanded) continue;
        // Ranged and Magic weapons come with their ammunition or runes (Styles' kits); the gear here is melee's weapon and every armour slot.
        if (slot === "weapon" && style !== "melee") continue;
        const now = score(worn[slot], style);
        for (const c of candidates) {
            const def = c.def;
            if (!def || def.equipSlot !== SLOT[slot] || (def.members && !members) || !canWear(def.id)) continue;
            // The loadout, not the slot (audit 2026-12-20: a two-handed weapon gaining 3 took the place of a shield worth 12): a
            // two-handed weapon is judged against the weapon and the shield it puts away together.
            if (slot === "weapon" && def.twoHanded && isLocked("shield")) continue;
            const displaced = slot === "weapon" && def.twoHanded && worn.shield ? Math.max(0, score(worn.shield, style)) : 0;
            const gain = score(def, style) - now - displaced;
            if (gain < (["carried", "bank"].includes(c.where) ? MIN_GAIN : least)) continue;
            choices.push({ slot, c, gain });
        }
    }
    // What costs nothing first (wearing what it carries, then taking out what it banked), then the biggest gain among what costs it.
    const cost = { carried: 0, bank: 1, shop: 2, ge: 2, drop: 2 };
    choices.sort((a, b) => cost[a.c.where] - cost[b.c.where] || b.gain - a.gain);
    const tried = new Set();
    for (const { slot, c, gain } of choices) {
        const key = slot + ":" + c.def.id;
        const gear = { slot, from: worn[slot]?.name ?? null, to: c.def.name, gain: Math.round(gain) };
        const why = "a " + c.def.name + " beats its " + (worn[slot]?.name ?? "empty " + slot) + " for " + style;
        if (c.where === "carried") return { do: "equip", item: c.def.name, slot, gear, why: "wears " + why };
        if (c.where === "bank") return { do: "withdraw", from: "bank", items: [c.def.name], amounts: { [c.def.name]: 1 }, forMethod: "gear", gear, why: "takes out " + why };
        if (tried.has(key)) continue;
        tried.add(key);
        // The ways to get this item: bought (shop or Exchange) or hunted, whichever costs it less.
        const ways = candidates.filter(o => o.def?.id === c.def.id && ["shop", "ge", "drop"].includes(o.where));
        const sold = ways.filter(o => o.where !== "drop" && o.price != null).sort((a, b) => a.price - b.price)[0] ?? null;
        const dropped = ways.filter(o => o.where === "drop" && o.rarity > 0).sort((a, b) => b.rarity - a.rarity)[0] ?? null;
        const pick = buyOrHunt({ price: sold && sold.price <= coins ? sold.price : null, rarity: dropped?.rarity ?? null, killsPerHour: dropped ? killsPerHour(dropped.npc) : 60, lootPerKill: dropped?.lootPerKill ?? 0, earnPerHour, persona });
        // Not a hunt no player would start: more kills than its patience bears (100 to 500; seen live: Mid 5 set out for an Amulet
        // of avarice, about 4186 Revenant kills).
        if (pick.way === "hunt" && dropped && Number.isFinite(pick.huntHours) && 1 / dropped.rarity <= maxHunt(persona)) return { do: "hunt", npc: dropped.npc, item: c.def.name, rarity: dropped.rarity, gear, why: "hunts " + dropped.npc + " for " + why + " (about " + Math.round(1 / dropped.rarity) + " kills)" };
        if (sold && sold.price <= coins) return { do: "buy", item: c.def.name, via: sold.where, price: sold.price, ...(sold.keepers ? { keepers: sold.keepers } : {}), forMethod: "gear", gear, why: "buys " + why + " (" + sold.price + " coins)" };
    }
    return null;
}

/**
 * What it could wear, from what a player knows: its own equipment, bag and bank, the game's shops (`shops`: read.shops, priced at the
 * item's value until the open shop shows its own), the Exchange (`gePrice(id)`: its quote, for anything it saw in a shop or a drop table)
 * and the drop tables of the monsters it may fight (`monsters`, `drops(npc)`: read.drops, likeliest first). `item(id)` and `itemId(name)`
 * are sdk.data. Every drop candidate carries `lootPerKill`: the value of the rest of that monster's table per kill.
 * `{ worn: { slot name: def }, candidates }`.
 */
/** What a player browsing the Exchange would look at for its body, beyond what it saw in shops and drop tables: the metal sets, leather. */
const METALS = ["Bronze", "Iron", "Steel", "Black", "Mithril", "Adamant", "Rune"];
const MARKET = [...METALS.flatMap(m => ["full helm", "med helm", "platebody", "chainbody", "platelegs", "plateskirt", "kiteshield", "sq shield", "scimitar", "longsword", "sword", "battleaxe", "2h sword", "warhammer"].map(p => m + " " + p)),
    "Leather body", "Leather chaps", "Leather boots", "Leather gloves", "Leather vambraces", "Coif", "Hardleather body", "Studded body", "Studded chaps",
    "Green d'hide body", "Green d'hide chaps", "Green d'hide vambraces", "Amulet of strength", "Amulet of power", "Amulet of magic"];
/** `market`: item ids it also prices on the Exchange (MARKET, by name). */
function gather({ resting = false, item, itemId, worn = [], carried = [], banked = [], shops = [], monsters = [], drops = () => [], gePrice = () => null, failed = () => false, market = [], shopValue = () => null }) {
    const slotOf = def => SLOTS.find(s => SLOT[s] === def?.equipSlot) ?? null;
    const wearable = def => Boolean(def && slotOf(def) && Array.isArray(def.bonuses));
    const wornBy = {};
    for (const w of worn) { const def = item(w?.id); if (wearable(def)) wornBy[slotOf(def)] = def; }
    const candidates = [];
    const seen = new Map();
    const add = (def, c) => { if (!wearable(def)) return; candidates.push({ def, ...c }); if (!seen.has(def.id)) seen.set(def.id, def); };
    for (const i of carried) add(item(i?.id), { where: "carried" });
    for (const [name, count] of banked) if (count > 0) { const id = itemId(name); if (id != null) add(item(id), { where: "bank" }); }
    // `resting`: a purchase just failed, so nothing is bought there (shops, or the Exchange: "ge") for a while; what it owns or can hunt still counts.
    const rests = typeof resting === "function" ? resting : () => resting;
    for (const s of shops) {
        if (s.currency && !/^coins?$/i.test(s.currency)) continue;
        for (const i of s.stock ?? []) {
            const def = item(i.id);
            if (!wearable(def)) continue;
            if (rests("shop") || failed(def.name, "shop")) { if (!seen.has(def.id)) seen.set(def.id, def); continue; }
            add(def, { where: "shop", price: Math.max(1, shopValue(def.id) ?? def.value ?? 1), keepers: (s.keepers ?? []).map(k => typeof k === "string" ? k : k.name).filter(Boolean) });
        }
    }
    for (const npc of monsters) {
        const table = (() => { try { return drops(npc) ?? []; } catch { return []; } })().filter(d => !d.tertiary && d.rarity > 0);
        const worth = table.map(d => ({ d, v: (item(d.id)?.value ?? 0) * d.rarity }));
        const total = worth.reduce((t, x) => t + x.v, 0);
        for (const { d, v } of worth) add(item(d.id), { where: "drop", npc, rarity: d.rarity, lootPerKill: Math.round(total - v) });
    }
    for (const id of market) { const def = item(id); if (wearable(def) && !seen.has(def.id)) seen.set(def.id, def); }
    for (const def of seen.values()) {
        if (rests("ge") || failed(def.name, "ge")) continue;
        const price = (() => { try { return gePrice(def.id); } catch { return null; } })();
        if (typeof price === "number" && price > 0) add(def, { where: "ge", price });
    }
    return { worn: wornBy, candidates };
}

/**
 * Its best gear sets, never sold (owner, 2026-12-20: "this really needs to be a thing we need to protect - bots best gearsets"; LpFight 8299
 * sold its Bronze full helm and sq shield for coins): for each style (melee, ranged, magic) and slot, the best item it owns that it can wear,
 * and the best it owns at all (kept for the levels to come). `owned`: item defs (worn, carried, banked). A Set of lower-case names.
 */
function keepSet({ owned = [], canWear = () => true }) {
    const keep = new Set();
    for (const style of ["melee", "ranged", "magic"]) for (const slot of SLOTS) {
        let best = null, bestNow = null;
        for (const def of owned) {
            if (!def || def.equipSlot !== SLOT[slot]) continue;
            const s = score(def, style);
            if (s <= 0) continue;
            if (!best || s > best.s) best = { def, s };
            if (canWear(def.id) && (!bestNow || s > bestNow.s)) bestNow = { def, s };
        }
        for (const b of [best, bestNow]) if (b) keep.add(String(b.def.name).toLowerCase());
    }
    return keep;
}

module.exports = { fightsFirst, keepSet, MARKET, SLOT, SLOTS, B, MIN_GAIN, weaponStyle, score, buyOrHunt, next, gather };
