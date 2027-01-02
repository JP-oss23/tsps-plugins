"use strict";

// Autonomous combat, the first rungs: pick a monster its combat level and nerve allow, wield the best weapon it carries, fight, eat when
// low, loot what it values, bury bones when it trains Prayer, bank a full load. Pure. Monster levels, hitpoints and drops: the Wiki
// (Chicken, Cow, Goblin, Man, Giant rat, Al Kharid warrior). Where they are: the map (sdk npcClusters "names"), not a table.

const Places = require("./Places.LivingPlayer");
const Food = require("./Food.LivingPlayer.js");
const World = require("./World.LivingPlayer");
const Progression = require("./Progression.LivingPlayer.js");

const MONSTERS = [
    { name: "Chicken", level: 1, hp: 3, loot: ["Feather", "Raw chicken", "Bones"], harmless: true }, // Easy fights still need the departure load.
    { name: "Cow", level: 2, hp: 8, loot: ["Cowhide", "Raw beef", "Bones"] },
    { name: "Goblin", level: 2, hp: 5, loot: ["Bones", "Coins"] },
    { name: "Man", level: 2, hp: 7, loot: ["Bones", "Coins"] },
    { name: "Giant rat", level: 3, hp: 5, loot: ["Bones", "Raw rat meat"] },
    { name: "Al Kharid warrior", level: 9, hp: 19, loot: ["Bones", "Coins"] },
];
// Weapons it may find or make, best first, with the Attack level to wield them (Wiki).
const WEAPONS = [
    ["Bronze scimitar", 1, 1321], ["Bronze longsword", 1, 1291], ["Bronze sword", 1, 1277], ["Bronze mace", 1, 1422], ["Bronze axe", 1, 1351], ["Bronze dagger", 1, 1205],
].map(([name, attack, id]) => ({ name, attack, id }));

/**
 * No weapon to hand (none wielded, none carried): how to get one. A banked one is taken out; otherwise the best weapon its Attack allows
 * that `route(weapon)` can get (a free spawn before a shop: a fresh character has no coins). Null when armed or nothing is reachable.
 * `isWeapon(name)`: the game's own answer (the item's definition: a melee weapon), so any weapon in hand or in the bag is a weapon,
 * not only the six bronze ones below (audit 2026-12-20: a wielded Rune scimitar asked the bank for a Bronze dagger). `bankedWeapons`:
 * the melee weapons its bank holds that it may wield, `[{ name, score }]` (Gear.score): the best comes out, not the first bronze.
 */
function arm({ carried = [], wielded = null, attack = 1, banked = () => 0, rules = {}, route = () => null, isWeapon: known = null, bankedWeapons = [] }) {
    const isWeapon = n => Boolean(known?.(n)) || WEAPONS.some(w => lower(w.name) === lower(n));
    if ((wielded && isWeapon(wielded)) || carried.some(isWeapon)) return null;
    const usable = WEAPONS.filter(w => w.attack <= attack);
    const best = rules.bank === false ? null : [...bankedWeapons].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0] ?? null;
    const inBank = best ?? (rules.bank === false ? null : usable.find(w => banked(w.name) > 0));
    if (inBank) return { do: "withdraw", from: "bank", items: [inBank.name], forMethod: "combat", why: "takes its weapon out of the bank" };
    const steps = usable.map(w => route(w)).filter(Boolean);
    return steps.find(s => s.via === "spawn") ?? steps.find(s => s.via !== "ge") ?? steps[0] ?? null;
}
// With what the Exchange sells a player with coins (seen live, owner: "why are they not buying items off the ge"): tuna to shark.
// What is food and what it heals: Food (one classification for every module).
const FOOD = Food.FOOD;

// Cooked food it can eat, best first, and how much it wants in the bag before it goes to fight (a bolder character takes less).
const FOOD_NAMES = ["Shark", "Monkfish", "Swordfish", "Bass", "Lobster", "Tuna", "Salmon", "Pike", "Trout", "Herring", "Sardine", "Anchovies", "Shrimps"];
/** Cooked fish it buys on the Exchange, best first, with the Cooking level a player needs to have caught it on its own: none (any may buy). */
const BOUGHT_FOOD = ["Shark", "Monkfish", "Swordfish", "Bass", "Lobster", "Tuna", "Salmon", "Trout"];
/**
 * Food off the Exchange when it can afford it without a thought: the best fish whose `want` cost is at most 5% of its spendable coins
 * (a player with 100k buys sharks, one with 3k trout), from 2000 coins up. `guide(name)`: the Exchange guide, null when untraded.
 */
function foodToBuy({ coins = 0, want = 5, guide = () => null }) {
    if (coins < 2000) return null;
    for (const name of BOUGHT_FOOD) { const p = guide(name); if (p && p * want <= coins * 0.05) return { item: name, price: p, amount: want }; }
    return null;
}
const foodWanted = Food.combatLoad;

/**
 * Ready for a fight? Food first: enough in the bag (ready), else some in the bank to take out (withdraw), else it must get some (prepare:
 * fish and cook through the life loop). `banked(name)` is the count in the bank. Null when it carries enough.
 * `noted`: one name for each carried slot of noted food; `easy`: a fight that barely hurts, fed with its least food first;
 * `healOf(name)`: the server's heal table (Food.heal).
 */
function supply({ carried = [], banked = () => 0, persona = {}, rules = {}, step = {}, noted = [], easy = false, healOf = null, want = foodWanted(persona, step) }) {
    // Noted food (the Grand Exchange hands a bought lot over as notes) cannot be eaten: it is not counted, and it is banked so the bank
    // gives it back as food (seen live: Mid 4 bought 16 monkfish four times, counted one, and sold all 64 as stock, again and again).
    // A note is one slot: each noted slot takes one name out of the count, so edible copies of the same food beside a note still count
    // (one note of shrimps used to hide every shrimp it carried).
    const paperLeft = noted.map(lower);
    const have = carried.filter(n => { if (!FOOD.test(n)) return false; const i = paperLeft.indexOf(lower(n)); if (i < 0) return true; paperLeft.splice(i, 1); return false; }).length;
    if (have >= want) return null;
    const paper = [...new Set(noted.filter(n => FOOD.test(n)))];
    // `notes`: this bank step is the food's own way back to being edible, so nothing that keeps food out of the bank may strip it.
    if (paper.length && rules.bank !== false) return { do: "bank", items: paper, keepers: [], notes: true, forMethod: "combat", why: "banks its noted " + paper.join(", ").toLowerCase() + " to take it out as food" };
    // Any food its bank holds (meat, chicken, bread and cake as much as fish), best first, as many kinds as fill the load and never
    // more of one than the bank has.
    const items = [], amounts = {};
    let short = want - have;
    for (const name of rules.bank === false ? [] : Food.ranked({ easy, healOf })) {
        const n = Math.min(short, Math.max(0, banked(name)));
        if (n <= 0) continue;
        items.push(name); amounts[name] = n; short -= n;
        if (short <= 0) break;
    }
    if (items.length) return { do: "withdraw", from: "bank", items, amounts, forMethod: "combat", why: "food before fighting (" + have + "/" + want + ")" };
    return { do: "prepare", need: "food", why: "no food to fight with (" + have + "/" + want + ")" };
}

/**
 * One encounter judged from what a client saw: `max` the target's hitpoints when the bar was full, `low` the lowest it saw, `gone` it
 * left view, `xp` combat XP gained, `left` we retreated. A kill: the bar reached zero, or it vanished with a quarter or less left while
 * we stayed. Damage: what the bar lost (0 when never seen).
 */
function encounter({ max = null, low = null, gone = false, xp = 0, left = false }) {
    const damage = max != null && low != null ? Math.max(0, max - low) : 0;
    // Confirmed: its bar reached zero in view. Probable: it left view with a quarter or less left while we stayed (it may have walked
    // off, or someone else finished it). Kept apart so neither inflates the other.
    const confirmed = low === 0;
    const probable = !confirmed && gone && !left && max != null && low != null && low <= max * 0.25;
    return { killed: confirmed || probable, confirmed, probable, damage, xp, interrupted: !confirmed && !probable && !left, retreated: left };
}

/**
 * What it has learned of each monster (the note's `monsters`, at most 12, the least recent dropped): trips, confirmed kills, unfinished
 * fights, damage, XP, food eaten, retreats and deaths. Pure.
 */
function learn(monsters = {}, e, now = 0) {
    if (!e?.monster) return monsters;
    const k = lower(e.monster), m = { probable: 0, ...(monsters[k] ?? { trips: 0, kills: 0, unfinished: 0, damage: 0, xp: 0, food: 0, retreats: 0, deaths: 0 }) };
    const next = { ...monsters, [k]: { trips: m.trips + 1, kills: m.kills + (e.kills ?? 0), probable: m.probable + (e.probable ?? 0), unfinished: m.unfinished + (e.unfinished ?? 0), damage: m.damage + (e.damage ?? 0),
        xp: m.xp + (e.xp ?? 0), futile: (m.futile ?? 0) + (e.futile ?? 0), food: m.food + (e.food ?? 0), retreats: m.retreats + (e.retreated ? 1 : 0), deaths: m.deaths + (e.died ? 1 : 0), cmb: e.cmb ?? m.cmb ?? null, power: e.power ?? m.power ?? null, at: now } };
    return Object.fromEntries(Object.entries(next).sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)).slice(0, 12));
}

/**
 * Its opinion of a monster from what it learned: food per kill, and whether it is too hard for it now (it retreats or dies on most trips,
 * or eats more than two pieces of food a kill). Null before three trips: one bad fight is not a lesson.
 */
function opinion(m) {
    if (!m) return null;
    const done = m.kills + (m.probable ?? 0);
    // Only 0s on its hitsplats, fight after fight, no XP and no kill: it cannot hurt it as it is (a harpie bug swarm without a lit bug
    // lantern, a kurask without a leaf-bladed weapon), as a player sees and leaves; reconsidered when it is stronger (more worn: the item).
    if ((m.futile ?? 0) >= 3 && !done && !m.xp) return { perKill: null, xpPerKill: 0, confirmed: 0, probable: 0, tooHard: true, cannotHurt: true, why: "cannot hurt it (only 0s)" };
    if (m.trips < 3) return null;
    const perKill = done ? m.food / done : Infinity;
    const tooHard = m.deaths > 0 || m.retreats / m.trips > 0.6 || perKill > 2;
    return { perKill: Number.isFinite(perKill) ? Math.round(perKill * 10) / 10 : null, xpPerKill: done ? Math.round(m.xp / done) : 0, confirmed: m.kills, probable: m.probable ?? 0, tooHard,
        why: tooHard ? (m.deaths ? "died to it" : perKill > 2 ? "eats " + (Number.isFinite(perKill) ? perKill.toFixed(1) : "all its") + " food a kill" : "keeps retreating") : "manageable" };
}

/**
 * How strong it is for a fight, beyond its combat level: combat level, weapon (its rank, higher is better), armour pieces worn, its best
 * food (a heal tier) and protection prayers (Prayer 43: Protect from Melee). A character can grow stronger without a combat level.
 */
const FOOD_TIER = ["shrimps", "anchovies", "sardine", "herring", "trout", "pike", "salmon", "tuna", "lobster", "bass", "swordfish", "monkfish", "shark"];
function power({ levels = {}, wielded = null, worn = [], carried = [] }) {
    const rank = WEAPONS.findIndex(w => lower(w.name) === lower(wielded));
    const isWeapon = n => WEAPONS.some(w => lower(w.name) === lower(n));
    return { cmb: combatLevel(levels), weapon: rank < 0 ? 0 : WEAPONS.length - rank, armour: worn.filter(n => n && !isWeapon(n)).length,
        food: Math.max(0, ...carried.map(n => FOOD_TIER.indexOf(lower(n)) + 1)), prayer: (levels.prayer ?? 1) >= 43 ? 1 : 0 };
}
/** Whether it is stronger now than when it learned a monster was too hard: any of power's measures went up. */
function stronger(now, then) {
    if (!then) return false;
    return ["cmb", "weapon", "armour", "food", "prayer"].some(k => (now?.[k] ?? 0) > (then[k] ?? 0));
}

/**
 * Whether to pick up a drop, and why, by who it is (what it sees on the ground; another player's private drops are never on the ground
 * for it). Coins always. Then, by personality: a wealth-minded character takes what sells (worth 20+), an efficient one only what is
 * worth 100+ (no low-value detours), others 50+; bones when it trains Prayer; raw meat when it gathers its own food (ironman, likes
 * cooking or its own supplies); materials (hides, feathers, ore, logs, gems) for a hoarder (thrift 70+) or an ironman; a better weapon
 * than it wields; an item a quest it wants needs; an unusual item for a collector (curiosity or sentimentality 70+). With fewer than 2
 * free slots only coins and things worth twice its threshold. `price` the item's value or null.
 */
const MATERIALS = /^(cowhide|feather|bones|.* logs|logs|.* ore|uncut .*|clay|wool|ball of wool|flax|bronze bar|iron bar)$/i;
const COMMON = /^(bones|raw .*|cowhide|feather|coins|.* logs|logs|.* ore)$/i;
function wantsLoot(name, { rules = {}, persona = {}, price = null, free = 28, wielded = null, questNeeds = [], coins = null }) {
    const n = lower(name), t = k => persona[k] ?? 50;
    if (n === "coins") return { take: true, why: "coins" };
    // Nearly penniless: feathers (one stacked slot, any general store buys them) pay for its first tools.
    if (n === "feather" && coins != null && coins < 50 && free >= 1) return { take: true, why: "sells them for its first tools" };
    const threshold = persona.aspiration === "wealth" ? 20 : t("efficiency") >= 70 ? 100 : 50;
    // A quest item takes the one slot it made room for (seen live: a bot banked a fish for room, then left each Raw beef: "no room").
    if (free >= 1 && questNeeds.some(q => lower(q) === n)) return { take: true, why: "a quest it wants needs it" };
    if (free < 2) return (price ?? 0) >= threshold * 2 ? { take: true, why: "worth " + price + ", even with a full bag" } : { take: false, why: "no room" };
    const ironman = /ironman|ultimate|hardcore|group/.test(rules.mode ?? "");
    const rank = w => WEAPONS.findIndex(x => lower(x.name) === lower(w));
    if (rank(name) >= 0 && (wielded == null || rank(wielded) < 0 || rank(name) < rank(wielded))) return { take: true, why: "a better weapon" };
    // Bones: buried for Prayer, else sold like any drop when they are worth it (Big bones on the Exchange).
    if (n === "bones" && rules.trains?.("prayer") !== false && t("efficiency") < 85) return { take: true, why: "buries bones for Prayer" };
    if (n === "bones" && (price ?? 0) < threshold) return { take: false, why: "not worth burying" };
    if (/^raw /.test(n)) return (ironman || (persona.likes?.cooking ?? 0) > 0 || (persona.likes?.["gathering own supplies"] ?? 0) > 0) && (persona.likes?.cooking ?? 0) >= 0
        ? { take: true, why: "food it can cook itself" } : { take: false, why: "not its kind of food" };
    if ((price ?? 0) >= threshold) return { take: true, why: "worth " + price + (persona.aspiration === "wealth" ? ": profit" : "") };
    if (MATERIALS.test(n) && (ironman || t("thrift") >= 70)) return { take: true, why: ironman ? "makes its own things" : "might be useful one day" };
    if (!COMMON.test(n) && (t("curiosity") >= 70 || t("sentimentality") >= 70)) return { take: true, why: "an unusual find for its collection" };
    return { take: false, why: t("efficiency") >= 70 ? "not worth the detour" : "not interested" };
}

/**
 * Which things of a pile it looks at, and in what order: what it came for (`needs`) first, then the dearest stack (`price(item)`, one of
 * it or null), `most` of them at most, a time budget for one kill. Whether it takes one is wantsLoot's.
 */
function lootOrder(pile, { needs = [], price = () => null, most = 6 } = {}) {
    const wanted = new Set(needs.map(lower)), rank = i => [wanted.has(lower(i.name)) ? 1 : 0, (price(i) ?? 0) * (i.amount ?? i.count ?? 1)];
    return pile.map(i => [i, ...rank(i)]).sort((a, b) => b[1] - a[1] || b[2] - a[2]).slice(0, most).map(e => e[0]);
}

const RAW_FOOD = /^raw (shrimps|anchovies|sardine|herring|trout|salmon)$/i;
// Things a fighter keeps in its bag: food, weapons and the tools it gathers or cooks with.
const KEEP = /^(small fishing net|fishing rod|fly fishing rod|harpoon|lobster pot|tinderbox|knife|hammer|chisel|coins|(bronze|iron|steel|black|mithril|adamant|rune|dragon) (axe|pickaxe))$/i;

// What it can use right now is never sold for coins; what it might use one day is (the owner's rule: immediate supply, not future
// preference). Ore for Smithing (a furnace needs no tool); logs for Firemaking only with a tinderbox, for Fletching only with a knife;
// feathers only with a fly fishing rod, so a penniless fisherman sells them for its first net.
const NEEDS = { smithing: { item: / ore$|^coal$/i }, firemaking: { item: /logs$/i, tool: /^tinderbox$/i }, fletching: { item: /logs$/i, tool: /^knife$/i } };
/**
 * The quickest coins a character already has: surplus it carries (sold at a general store), else surplus in its bank (taken out first,
 * a few kinds at a time). `banked`: names with a count in the bank. Keeps what `activity` needs, and feathers while it holds a fly rod.
 */
function earnFrom({ carried = [], banked = [], activity = null, bank = true, unsellable = () => false, surplus = n => SURPLUS.test(n) }) {
    const need = NEEDS[activity], holds = re => carried.some(c => re.test(c));
    // No shop it tried would pay for it (a general store pays nothing for a feather): it does not carry it to the shops again for a while.
    // A coin pouch is a pickpocketing product but coins not yet opened: opened, never sold (seen live: Mid 5 and LpFight 2138
    // idled 100 steps on "nothing it may sell (Coin pouch)", the guard refusing what this offered).
    const keep = n => /^coin pouch$/i.test(n) || unsellable(n) || (need && need.item.test(n) && (!need.tool || holds(need.tool))) || (/^feather$/i.test(n) && holds(/^fly fishing rod$/i));
    const mine = [...new Set(carried.filter(n => surplus(n) && !keep(n)))];
    if (mine.length) return { do: "sell", items: mine, keepers: [], general: true, why: "sells its surplus" };
    const stored = bank ? [...new Set(banked.filter(n => surplus(n) && !keep(n)))] : [];
    // A full load at a time (live: a bot took one of each, sold 2 for 2 coins, and went back 40 times).
    if (stored.length && carried.length < 20) {
        const items = stored.slice(0, 4), each = Math.max(1, Math.floor((27 - carried.length) / items.length));
        return { do: "withdraw", from: "bank", items, amounts: Object.fromEntries(items.map(n => [n, each])), forMethod: "coins", why: "takes surplus out to sell" };
    }
    return null;
}

/**
 * A bag too full to prepare in (fewer than `room` free slots): what to put away first, everything but food, weapons and tools.
 * Banked when it banks, else dropped (an Ultimate Ironman). Null when there is room or nothing to clear.
 */
function makeRoom({ carried = [], rules = {}, room = 4, keepRaw = true, keep = [] }) {
    if (28 - carried.length >= room) return null;
    // What it just took out (gear to wear, a quest item) stays (Activity.justTaken).
    const kept = new Set(keep.map(lower));
    carried = carried.filter(n => !kept.has(lower(n)));
    const isWeapon = n => WEAPONS.some(w => lower(w.name) === lower(n));
    // Raw fish it is about to cook into food stay too (or it would bank what it just took out to cook).
    // `keepRaw: false` when it is not about to cook (fighting chickens for coins with a bag of raw shrimps: live, a bot-12-17).
    const items = [...new Set(carried.filter(n => !FOOD.test(n) && (!keepRaw || !RAW_FOOD.test(n)) && !isWeapon(n) && !KEEP.test(n)))];
    // A weapon or tool it carries twice or more: one stays, the copies go (seen live: a bot's bag was 25 smithed bronze axes,
    // all "weapons", so nothing could go and Juliet's message never fitted: it talked to her 34 times).
    const amounts = {};
    for (const n of new Set(carried.filter(n => isWeapon(n) || KEEP.test(n)))) {
        const copies = carried.filter(c => lower(c) === lower(n)).length;
        if (copies > 1) { items.push(n); amounts[n] = copies - 1; }
    }
    if (!items.length) return null;
    return { do: rules.bank === false ? "drop" : "bank", items, ...(Object.keys(amounts).length ? { amounts } : {}), keepers: [], why: "makes room to get ready for combat" };
}

// Surplus a fighter may sell to pay for gear: the products of its gathering (never food, tools or weapons).
const SURPLUS = /( logs|^logs| ore|^uncut |^cowhide$|^feather$|^onion$)/i;

/**
 * A better weapon than the one it wields, bought with its own money: buy it when the coins it carries cover the price and its reserve
 * (a thrifty character keeps more), take coins out of the bank when the bank covers it, else sell surplus it carries or has banked
 * (logs, ore, gems) to raise them. `route(w)` the way to get a weapon (a shop step), `priceOf(w)` its shop price or null, `banked` a Map
 * of banked items by lower-case name. Null when nothing better is sold or it cannot pay even after selling: `saleValue(name)` is what
 * one sold for when it last sold it (null: never sold, so worth a try), and when every surplus item has one and all of it would not
 * cover the price, it does not sell (seen live: a bot sold 20 ores for 6 coins, twice, towards an 89-coin scimitar).
 */
function upgrade({ wielded = null, attack = 1, carried = [], coins = 0, bankedCoins = 0, banked = null, rules = {}, persona = {}, route = () => null, priceOf = () => null, unsellable = () => false, saleValue = () => null, surplus = n => SURPLUS.test(n) }) {
    const rank = n => WEAPONS.findIndex(w => lower(w.name) === lower(n));
    const now = rank(wielded);
    if (now < 0) return null;
    const reserve = (persona.thrift ?? 50) >= 70 ? 20 : 0;
    // Only what a shop has bought lately or not yet refused: an item no shop it tried would buy is not carried back (live: Onion, 5 times).
    const surplusCarried = [...new Set(carried.filter(n => surplus(n) && !unsellable(n)))];
    const surplusBanked = banked ? [...banked.entries()].filter(([n, c]) => c > 0 && surplus(n)).map(([n]) => n[0].toUpperCase() + n.slice(1)).filter(n => !unsellable(n)) : [];
    for (const w of WEAPONS.slice(0, now).filter(w => w.attack <= attack)) {
        // One it already has: wield it, or take it out of the bank, before buying another (seen live: a bot bought six Bronze
        // scimitars in a row and wielded none).
        if (carried.some(n => lower(n) === lower(w.name))) return { do: "equip", item: w.name, slot: "weapon", why: "wields its " + w.name + " (beats its " + wielded + ")" };
        if (rules.bank !== false && (banked?.get?.(lower(w.name)) ?? 0) > 0) return { do: "withdraw", from: "bank", items: [w.name], amounts: { [w.name]: 1 }, forMethod: "combat", why: "takes out its " + w.name + " (beats its " + wielded + ")" };
        const step = route(w), price = step?.price ?? priceOf(w);
        if (!step || step.via !== "shop" || price == null) continue;
        const why = "a " + w.name + " (" + price + " coins) beats its " + wielded;
        if (coins >= price + reserve) return { ...step, why: "buys " + why };
        if (rules.bank !== false && coins + bankedCoins >= price + reserve) return { do: "withdraw", from: "bank", items: ["Coins"], amounts: { Coins: price + reserve - coins }, forMethod: "combat", why: "takes out coins for " + why };
        // What all its surplus would fetch, by what each sold for last time: too little for this weapon, nothing is sold for it.
        const all = [...new Set([...surplusCarried, ...(rules.bank !== false ? surplusBanked : [])])];
        const values = all.map(n => saleValue(n));
        if (all.length && values.every(v => typeof v === "number")) {
            const held = n => carried.filter(c => lower(c) === lower(n)).length + (rules.bank !== false ? banked?.get(lower(n)) ?? 0 : 0);
            const raisable = all.reduce((sum, n, i) => sum + values[i] * held(n), 0);
            if (coins + (rules.bank !== false ? bankedCoins : 0) + raisable < price + reserve) continue;
        }
        if (surplusCarried.length) return { do: "sell", items: surplusCarried, keepers: [], general: true, why: "sells its surplus to afford " + why };
        if (rules.bank !== false && surplusBanked.length && carried.length <= 8) return { do: "withdraw", from: "bank", items: [surplusBanked[0]], amounts: { [surplusBanked[0]]: 27 }, forMethod: "combat", why: "takes out surplus to sell for " + why };
        return null;
    }
    return null;
}

const lower = s => String(s ?? "").toLowerCase();

/** Combat level from base levels, by its best style (Wiki, Combat level). */
const combatLevel = Progression.combatLevel;

/**
 * The monster to fight, from `candidates` (every attackable monster TSPS spawns, with its catalogue combat level; the six-entry table
 * below is only the fallback of an SDK without them): whose level its combat level allows (a cautious character keeps a level below
 * itself, a bold one goes two above), not one it gave up on or was hurt by lately (`avoid(name)`), one the map knows near it
 * (`near(name)`). The one its chooser picked (`prefer`) when it qualifies; else one of the strongest few within reach, chosen by its
 * own seed and the half hour, so characters differ and each changes now and then (owner, 2026-12-20: "We want variety"; live: Mid 4,
 * combat 48 in adamant, fought giant rats for hours because the old table stopped at an Al Kharid warrior).
 * `judge(monster)` (Duel.judge): what the fight would be in the gear it wears. One it cannot beat for a trip, or would take over twice as
 * long over as the quickest of those in reach, is left; when nothing fits, the one it lasts longest against. One it cannot look up goes by level.
 */
const VARIETY = 5, NEAR_CHECKS = 24, SLOW = 0.5, TRAVELS = 30;
// The strongest level it takes on: its own, two above for a bold character, one below for a cautious one.
const fightCap = ({ levels = {}, persona = {} }) => Math.max(1, combatLevel(levels) + ((persona.risk ?? 50) >= 70 ? 2 : (persona.risk ?? 50) <= 30 ? -1 : 0));
/** Whether it may fight a monster at all: its build fights, its nerve allows the level and it has the Slayer level. Asked before where it stands. */
function mayFight({ level, slayer = 1, levels = {}, persona = {}, rules = {} }) {
    return Boolean(rules.combat) && level != null && level <= fightCap({ levels, persona }) && (slayer ?? 1) <= (levels.slayer ?? 1);
}
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
function target({ levels, persona = {}, avoid = () => false, near = () => true, candidates = MONSTERS, prefer = null, seed = "", now = 0, judge = null, worthy = false, awayOf = null }) {
    const cmb = combatLevel(levels), cap = fightCap({ levels, persona });
    const all = candidates.filter(m => m.level <= cap && !avoid(m.name)).sort((a, b) => b.level - a.level || (a.name < b.name ? -1 : 1));
    const view = m => judge?.(m) ?? null, allowed = judge ? all.filter(m => view(m)?.fit !== false) : all;
    const wanted = prefer && allowed.find(m => lower(m.name) === lower(prefer));
    if (wanted && near(wanted.name)) return wanted;
    // The strongest few it can reach (asked nearest-first of the map at most NEAR_CHECKS times), worth its time: a level of at least
    // half its own, unless nothing that strong is near.
    const reach = [];
    // One it travels to: the nearest few of all those worth its level, not the strongest anywhere (seen live: Araxytes, Stingrays).
    if (worthy && awayOf) reach.push(...allowed.filter(m => m.level * 2 >= cmb).map(m => [m, awayOf(m.name)]).filter(([, d]) => d != null).sort((a, b) => a[1] - b[1]).slice(0, VARIETY).map(([m]) => m));
    else for (const m of allowed.slice(0, NEAR_CHECKS)) if (near(m.name) && reach.push(m) >= VARIETY) break;
    const worth = reach.filter(m => m.level * 2 >= cmb);
    if (worthy && !worth.length) return null;
    const good = worth.length ? worth : reach.length ? reach : allowed.slice(NEAR_CHECKS).filter(m => near(m.name)).slice(0, 1);
    const quickest = Math.max(0, ...good.map(m => view(m)?.perTick ?? 0)), pool = good.filter(m => (view(m)?.perTick ?? Infinity) >= SLOW * quickest);
    if (!pool.length && allowed.length < all.length) return all.filter(m => view(m)?.fit === false).sort((a, b) => view(b).kills - view(a).kills).slice(0, NEAR_CHECKS).find(m => near(m.name)) ?? null;
    return pool.length ? pool[hash(seed + ":" + Math.floor(now / 1800000)) % pool.length] : null;
}

/** What it picks up from a kill: what it can use or sell; bones only if it buries them (trains Prayer) or banks everything (ironman). */
function lootFor(monster, { rules, persona = {} } = {}) {
    return monster.loot.filter(item => {
        if (item === "Bones") return rules?.trains?.("prayer") !== false;
        if (/^raw /i.test(item)) return (persona.likes?.cooking ?? 0) >= 0;
        return true;
    });
}

/** The best weapon it carries that its Attack level allows and that beats what it wields; null when the wielded one is best. */
function betterWeapon({ carried = [], wielded = null, attack = 1 }) {
    const rank = name => WEAPONS.findIndex(w => lower(w.name) === lower(name));
    const usable = carried.filter(n => rank(n) >= 0 && WEAPONS[rank(n)].attack <= attack).sort((a, b) => rank(a) - rank(b));
    if (!usable.length) return null;
    // A wielded weapon this list does not know (a Rune 2h sword the gear check chose by its stats) is never swapped for a bronze one
    // (seen live: Mid 8 swapped its Rune 2h sword and Bronze scimitar 42 times, the gear check and this undoing each other).
    if (wielded && (rank(wielded) < 0 || rank(wielded) <= rank(usable[0]))) return null;
    return usable[0];
}

/**
 * The next combat step, or null when the build does not fight: wield a better weapon, bank a full load, or fight the chosen monster.
 * `area(name)`: the map's nearest cluster of that monster ({ x, y, z }) or null; `farArea(name)`: the same however far, for when none is near.
 */
function next({ levels, rules, persona, carried = [], wielded = null, worn = [], full = false, items = [], area, farArea = null, places = {}, now = 0, monsters = {}, only = null, style = "melee", candidates = MONSTERS, prefer = null, seed = "", lootOf = null, judge = null, awayOf = null }) {
    if (!rules.combat) return null;
    // A bow or a spell (Styles) keeps its kit: no melee weapon is wielded over it.
    const weapon = style === "melee" ? betterWeapon({ carried, wielded, attack: levels.attack ?? 1 }) : null;
    if (weapon) return { do: "equip", item: weapon, why: "a better weapon than " + (wielded ?? "bare hands") };
    if (full && items.length) return { do: rules.bank ? "bank" : "sell", items, keepers: [], general: !rules.bank, why: "a full load of loot" };
    // A monster it learned is too hard for it (died to it, keeps retreating, eats too much a kill) is left until its levels rise.
    // Reconsidered once it is stronger than it was then: a combat level, a better weapon, more armour, better food or protection prayers.
    const mine = power({ levels, wielded, worn, carried });
    const avoid = name => { const m = monsters[lower(name)];
        return Places.avoid(places, Places.key("fight", 0, 0, lower(name)), now) || Boolean(opinion(m)?.tooHard && !stronger(mine, m.power ?? { ...mine, cmb: m.cmb ?? 0 })); }; // an older record knew only its combat level
    const pick = (where, worthy = false) => target({ worthy, awayOf: worthy && where === farArea && awayOf ? name => { const at = where(name); return at ? awayOf(at) : null; } : null, levels, persona, avoid, near: name => (!only || lower(name) === lower(only)) && Boolean(where(name)), candidates: only ? MONSTERS.concat(candidates) : candidates, prefer, seed: seed || persona.seed || persona.name || "", now, judge });
    // Past a beginner's levels, one worth its level is worth the walk before a weak one nearby is (seen live: level 75s with a whip
    // stood in line for three level 32 Black Knights beside the Grand Exchange).
    const travels = Boolean(farArea) && !only && combatLevel(levels) >= TRAVELS;
    const good = travels ? pick(area, true) : null, far = travels && !good ? pick(farArea, true) : null;
    const near = good ?? (far ? null : pick(area)), monster = near ?? far ?? (farArea ? pick(farArea) : null);
    if (!monster) return { do: "idle", why: "no monster it may fight known" };
    const at = (near ? area : farArea)(monster.name);
    const food = carried.filter(n => FOOD.test(n)).length;
    // A careful or patient character eats sooner; with no food it leaves earlier.
    // Anyone eats before the monster's best hit could kill it.
    const eatBelow = food ? Math.min(0.8, Math.max((persona.risk ?? 50) >= 70 ? 0.35 : 0.5, judge?.(monster)?.eatAt ?? 0)) : 0;
    return {
        do: "fight", skill: "combat", target: monster.name, level: monster.level, area: { x: at.x, y: at.y, z: at.z ?? 0 },
        k: Places.key("fight", at.x, at.y, lower(monster.name)), loot: lootFor({ loot: monster.loot ?? lootOf?.(monster.name) ?? ["Bones"] }, { rules, persona }), eatBelow, leaveBelow: food ? 0.25 : 0.4,
        bury: rules.trains?.("prayer") !== false, kills: 10 + Math.round((persona.patience ?? 50) / 10), style,
        ...(awayOf ? { away: awayOf(at) } : {}),
    };
}

/**
 * The fight `choose()` picks, once the route planner says there is a way to a far one: `refuse(step, route)` notes one without a way, and
 * the next is chosen, `most` times at most; with none found by then it waits, and looks at the next ones a step later (seen live: the
 * sixth, unasked, was a vampyre past Paterdomus). A near one, or a planner that fails, is not asked about; one
 * under the ground always is, however near (seen live: Edgeville's Earth warriors, behind monkey bars that ask for 15 Agility).
 */
const NEARBY = 150, UNDER = 6400;
async function withRoute({ choose, plan, refuse, most = 5 }) {
    let step = choose();
    for (let i = 0; i < most && step?.do === "fight" && ((step.away ?? 0) > NEARBY || step.area?.y > UNDER); i++) {
        const route = typeof plan === "function" ? await Promise.resolve().then(() => plan(step.area)).catch(() => null) : null;
        if (!route || route.result === "planned") return step;
        refuse(step, route);
        if (i === most - 1) return { do: "idle", why: "no way to any of the last " + most + " fights it looked at: looks further" };
        step = choose();
    }
    return step;
}

/**
 * A fight for one item a quest needs, at a monster from TSPS's catalogue (`level`: its combat level, from read.skillMethods), where the
 * map shows it (`at`): only if the build fights and its nerve allows that level (as `target`); the item is the loot it wants. Else null.
 */
function fightFor({ name, level, levels = {}, persona = {}, rules = {}, carried = [], at, need }) {
    if (!rules.combat || !at) return null;
    if (!mayFight({ level, levels, persona, rules })) return null;
    const food = carried.filter(n => FOOD.test(n)).length;
    return { do: "fight", skill: "combat", target: name, level, area: { x: at.x, y: at.y, z: at.z ?? 0 }, k: Places.key("fight", at.x, at.y, lower(name)),
        loot: [need], eatBelow: food ? 0.5 : 0, leaveBelow: food ? 0.25 : 0.4, bury: false, kills: 3, why: "kills a " + lower(name) + " for " + lower(need) };
}

/**
 * Where to look next for a monster that is not in view: the nearest place the map shows it (clusters, nearest first) within 60 tiles on
 * this floor, not one it has looked at (`looked`: 8-tile cells), and not where it stands. Null when there is none.
 */
/**
 * The melee skill a fight trains and its combat-tab button: the one its goal names (Attack, Strength or Defence) when its build trains
 * it, else the lowest of those its build trains (Attack first on a tie: a better weapon needs it). The button by the tab's layout, the
 * same on every melee tab: top left trains Attack, top right Strength, bottom right Defence (unarmed's Block too); the SDK says which
 * button is selected and its fight type, not the skill (owner, 2026-12-20: "let them choose str attack def etc properly").
 */
const STYLE_SLOT = { attack: 0, strength: 1, defence: 3 };
function meleeStyle({ levels = {}, focus = null, trains = () => true }) {
    const skills = ["attack", "strength", "defence"].filter(s => trains(s));
    const f = lower(focus ?? "");
    const skill = skills.includes(f) ? f : skills.sort((a, b) => (levels[a] ?? 1) - (levels[b] ?? 1))[0] ?? null;
    return skill ? { skill, slot: STYLE_SLOT[skill] } : null;
}

/**
 * Where to fight a monster: the first of its clusters (the map's, nearest first) within 150 tiles that it may go to (`allowed`: the
 * Wilderness rule) and has no reason to skip: a field where the fight just failed (fenced cows, "I can't reach that!"), a block with
 * no way there, or one past a requirement it does not meet (Places). `several`: to train on, a place where at least HERD of them live, as
 * one alone is soon dead or somebody else's. Null when none is left.
 */
const HERD = 3;
/** How far apart two places are on the surface map, dungeons taken as lying under it. */
const overGround = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(World.surface(a).y - World.surface(b).y));
function areaOf(clusters = [], { name, here, places = {}, now = 0, allowed = () => true, reach = 150, several = false } = {}) {
    // Measured over the ground: a dungeon is drawn 6400 tiles north of what stands over it, so the sewers under it were "too far" and it
    // set off for another continent (seen live).
    return [...clusters].sort((a, b) => overGround(a, here) - overGround(b, here)).find(a => allowed(a) && !(several && a.count < HERD) && !Places.unsafeApproach(places, here, a, now) && overGround(a, here) <= reach
        && !Places.avoid(places, Places.key("fight", a.x, a.y, lower(name)), now) && !Places.avoid(places, Places.cutKey(a.x, a.y), now) && !Places.gatedNear(places, a.x, a.y, now)) ?? null;
}
// Where a quest drop's monsters stand, the nearest first: those within walking range (`near(name)`, areaOf's reach), else any on the map
// (`far(name)`: a player travels for a quest item; seen live, Druidic Ritual bots trained on the Death Plateau trolls for raw rat
// meat with the giant rats 400 tiles away). `[{ name, at }]`.
/** The nearest living one of this name on screen: its level and tile (a quest's own foes are on no map). */
function inView(npcs, name, here) {
    const away = n => Math.max(Math.abs(n.x - here.x), Math.abs(n.y - here.y));
    const n = here ? (npcs ?? []).filter(n => lower(n.name) === lower(name) && n.combatLevel > 0 && (n.hitpoints ?? 1) > 0 && (n.z ?? 0) === (here.z ?? 0)).sort((a, b) => away(a) - away(b))[0] : null;
    return n ? { level: n.combatLevel, at: { x: n.x, y: n.y, z: n.z ?? 0 } } : null;
}
function dropSites(names, { here, near, far }) {
    const close = nearestFirst(names.map(name => ({ name, at: near(name) })), here);
    return close.length ? close : nearestFirst(names.map(name => ({ name, at: far(name) })), here);
}
// Placed ones only, a floor away counted as every site search counts it (World.floorCost); equal distances in the order given.
const nearestFirst = (list, here) => list.filter(x => x.at).map(x => [World.floorCost(x.at, here), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
/**
 * The fight for an item one of `names` drops: those it may fight (mayFight, asked first: a refused monster next to it must not hide one
 * it may fight further off), the nearest of them. Each eligible name is looked up on the map once a range, whatever its place in the
 * drop table: a fixed cut of the list lost the nearest one. Null when none.
 */
function itemFight({ names, item, levelOf: listed, slayerOf = () => 1, levels = {}, persona = {}, rules = {}, carried = [], here, near: mapped, far, seen = () => null }) {
    const levelOf = n => listed(n) ?? seen(n)?.level, near = n => seen(n)?.at ?? mapped(n);
    const eligible = [...new Set(names)].filter(n => mayFight({ level: levelOf(n), slayer: slayerOf(n), levels, persona, rules }));
    for (const { name, at } of dropSites(eligible, { here, near, far })) {
        const step = fightFor({ name, level: levelOf(name), levels, persona, rules, carried, at, need: item });
        if (step) return step;
    }
    return null;
}
/** A Slayer task's monsters it may fight, with where each stands (`at(m)`), the nearest first; the later ones are fallbacks. */
function taskSites(monsters, { levels, persona, rules, here, at }) {
    return nearestFirst(monsters.filter(m => mayFight({ level: m.combatLevel, levels, persona, rules })).map(m => ({ m, at: at(m) })), here);
}
// Not one attack landed and every round (or four) found none it could reach: the place is set aside. A quest fight has as many rounds as
// kills it wants (3 for one meat), so four misses never came (seen live: 29 bots at a penned grizzly bear in Varrock, again and again).
function unreachableFight({ kills = 0, probable = 0, unfinished = 0, misses = 0, rounds = Infinity }) {
    return !kills && !probable && !unfinished && misses >= Math.min(4, Math.max(1, rounds));
}
/** None it can reach where it stands: the nearest other place they live the planner has a way to (the nearest `ASKED` are asked about), out of the Wilderness; or null. */
const ASKED = 5;
async function moveOn({ clusters = [], at, looked = new Set(), plan, wild = () => false }) {
    const away = c => Math.max(Math.abs(c.x - at.x), Math.abs(c.y - at.y));
    const others = clusters.filter(c => away(c) > 6 && !looked.has(Math.round(c.x / 8) + "," + Math.round(c.y / 8)) && !wild(c)).sort((a, b) => away(a) - away(b)).slice(0, ASKED);
    for (const c of others) if ((await plan(c.x, c.y, c.z ?? 0))?.result === "planned") return c;
    return null;
}
function nextSpot(clusters = [], at, looked = new Set()) {
    const cell = c => Math.round(c.x / 8) + "," + Math.round(c.y / 8);
    const d = c => Math.max(Math.abs(c.x - at.x), Math.abs(c.y - at.y));
    return clusters.filter(c => (c.z ?? 0) === (at.z ?? 0) && d(c) > 6 && d(c) <= 60 && !looked.has(cell(c))).sort((a, b) => d(a) - d(b))[0] ?? null;
}

/**
 * Food a quest's fight sent it to the bank for and it has not taken out yet (life.foodOwed): from the trip that made room for it until the
 * food is out, 15 minutes at most. The guide's step is another one by the time it stands in the bank ("go down the ladder").
 */
const OWED_MOST = 15 * 60000;
function foodOwedAfter(prev, step, now = 0) {
    if (step?.quest && step.foodWant && step.do === "bank") return { quest: step.quest, want: step.foodWant, at: now };
    if (!prev || step?.quest !== prev.quest || now - prev.at > OWED_MOST || (step.do === "withdraw" && step.foodWant)) return null;
    return prev;
}

/** A step whose words want its weapons left behind or off. */
const bareHanded = step => { const Words = require("./Words.LivingPlayer"), why = String(step?.why ?? ""); return Words.DISARM.test(why) || Words.UNARMED.test(why); };

/**
 * Empty hands before a step the guide warns of a fight on (Words.fightAhead): its own weapon out of the bank first (`arm()`, as before any
 * fight); the attack puts it on (Questing.takeUpArms). The Fremennik Isles, seen live: a spy in jester's clothes only, and then down
 * to level 82 trolls with its weapon in the bank. `barred`: no bank in reach, or a fight on. The step itself when there is nothing to do.
 */
function armAhead(step, { wielded = null, barred = false, spent = false, arm: how = () => null } = {}) {
    // `spent`: a bow with nothing to shoot (Questing.spentBow), no weapon for a fight that is on now either.
    const now = spent && step?.do === "qh-npc" && /^attack$/i.test(step.option ?? "");
    if ((step?.fightAhead !== true && !now) || (wielded && !spent) || barred || bareHanded(step)) return step;
    const got = how();
    return got?.do === "withdraw" ? { ...got, preparing: "a weapon", quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}) } : step;
}

/**
 * Killed on this quest (its log's `fell`) and still without a weapon, a body or legs, the grave gone or out of reach: what it can get for them
 * (`gear()`, the preparation of any fight: out of the bank, a shop, the Exchange) before it goes back. Live 2026-12-25: all four bots of A
 * Kingdom Divided went at Xamphur (level 239) bare-handed until the end. The step itself when dressed, `barred`, or nothing is to be had.
 */
const FELL_FOR = 2 * 3600e3;
function rearm(step, { log = null, now = 0, wielded = null, worn = [], barred = false, gear = () => null } = {}) {
    if (!step?.quest || !/^qh-/.test(step.do ?? "") || !log?.fell || now - log.fell > FELL_FOR || barred || bareHanded(step)) return step;
    if (wielded && [4, 7].every(slot => worn.some(i => i.slot === slot))) return step;
    const got = gear();
    return got && ["withdraw", "buy", "equip"].includes(got.do) ? { ...got, preparing: "what it lost", quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}) } : step;
}

/** A quest's own enemy, met once it is there: left half beaten it is whole again at the next try, so it is fought on while there is food. */
const fightsOn = step => step?.do === "qh-npc" && /^attack$/i.test(step.option ?? "");

const FELL_LOAD = 20;
/** The way to a Moon of Peril, from the camp's caves to its statue: a full load each time, one Moon after another (seen live). */
const toMoon = step => step?.quest === "perilous_moons" && step.do === "qh-loc" && /\b(?:blue|blood|eclipse) moon\b/i.test(step.why ?? "");
// Resolve all planned attacks here, including fights selected after gear and money errands.
function provision(step, { here = null, inventory, itemId, persona, rules, banked, easy, attacked, beats = false, acquire, stranded = false, below = false, copied = false, owed = null, hurt = false, owing = 0 }) {
    if (require("./Questing.LivingPlayer").diesHere(step)) return step;
    const planned = Food.plannedCombat(step), due = !planned && /^qh-/.test(step?.do ?? "") && owed && owed.quest === step.quest;
    // The guide warns of a fight on the way (Words.fightAhead): food is packed for it while a bank is in reach (`below`: underground already, then only
    // `hurt` and without a bite: Mountain Daughter's cave, seen live).
    const moon = toMoon(step), ahead = !planned && !due && (moon || step?.fightAhead === true) && !copied && (moon || !below || ((hurt || step.feeds) && !inventory.some(i => Food.isFood(i?.name))));
    if (!planned && !due && !ahead) return step;
    if ((due || ahead) && (attacked || stranded)) return step;
    // No bank it can reach from a quest's own ground (Keep Le Faye's top floor): it fights on with what it carries; sent for food it
    // could only teleport home and be sent straight back (seen live). The danger watch still flees and eats.
    // Nor from its own copy of a place (`copied`: A Soul's Bane's rage room).
    // Bare-handed fights in a row (Hopespear's goblins) wear out any load, and what it won so far stays with it: home for food before the next.
    if (stranded && !copied && planned && !attacked && /^qh-/.test(step.do) && require("./Words.LivingPlayer").UNARMED.test(step.why ?? "") && !inventory.some(i => Food.isFood(i?.name)))
        return { do: "home", quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), why: "nothing left to eat before the next fight: home for food" };
    if ((stranded || copied) && /^qh-/.test(step.do)) return step;
    const carried = [], noted = [];
    for (const item of inventory) {
        if (Food.isFood(item?.name)) (Food.edible(item, itemId) ? carried : noted).push(item.name);
    }
    // It died on this quest a while ago (Questing.fellLately): the usual load was not enough, so all its bag has room for but two slots.
    const usual = foodWanted(persona, step), want = due ? owed.want : step.fellHere || step.feeds || moon ? Math.max(usual, Math.min(FELL_LOAD, carried.length + 28 - inventory.length - 2)) : usual;
    // Down where a quest's enemy is, half a load does as it did to go in: sent up for the rest it was let in again with the half.
    const inside = planned && below && /^qh-/.test(step.do);
    if (carried.length >= (moon ? want * 2 / 3 : ahead || inside ? want / 2 : due ? want : Food.loadNow(step, want, here))) return step;
    // (`owing`: slots that what its trip still has to buy will take.)
    // A fair load, and no room for the rest: what fills the bag is the quest's own, and would only be fetched again.
    if (planned && !moon && Food.fairLoad(step, { have: carried.length, want, free: 28 - inventory.length - owing })) return step;
    // A quest's enemy it is clearly stronger than is finished off: it ran from a level 13 in a closed cave till the end (Hazeel Cult,
    // seen live). The danger watch still eats, and leaves when it is losing.
    if (attacked && beats && step.do === "qh-npc") return step;
    if (attacked && fightsOn(step) && carried.length) return step;
    if (attacked && !hurt && /^qh-/.test(step.do) && require("./Words.LivingPlayer").UNARMED.test(step.why ?? "")) return step;
    if (attacked) return { do: "flee", why: "under attack without the combat food load" };
    const need = supply({ carried: [...carried, ...noted], noted, persona, rules, banked, easy, step, want });
    if ((due && need?.do !== "withdraw") || (ahead && need?.do === "prepare")) return step;
    const action = need.do === "prepare" ? acquire(want) : need;
    const errand = action && !Food.plannedCombat(action) ? action : { do: "idle", why: "cannot obtain food before combat" };
    return { ...errand, preparing: "food for " + (step.questName || step.target || "combat"), foodWant: want,
        ...(step.quest ? { quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}) } : {}) };
}

// A walk to melee contact and a clear shot are different tests.
function attackable(sdk, targets, manual = false) {
    if (!targets.length) return null;
    const me = sdk.client.read.self(), from = sdk.client.read.location(me);
    const reach = manual ? { style: "magic", distance: 10 } : sdk.client.queries.attackReach(me);
    const near = targets.filter(n => (n.z ?? 0) === (from.z ?? 0) && (n.hitpoints ?? 1) > 0)
        .sort((a, b) => a.distance - b.distance).slice(0, 12);
    if (reach.style !== "melee") return near.find(n => Math.max(Math.abs(n.x - from.x), Math.abs(n.y - from.y)) <= reach.distance
        && sdk.client.queries.projectileClear(me, from, n)) ?? null;
    const handles = new Map(sdk.client.read.npcsNear(me, 16).map(h => [sdk.client.read.index(h), h]));
    return near.find(n => handles.has(n.index) && sdk.client.queries.canReachEntity(me, handles.get(n.index))) ?? null;
}

/**
 * Out of a big attack's way: the nearest tile within a two-tick run that neither a rush straight at `me` (as wide as the monster, RUSH
 * tiles on) nor a blow on the side or corner it faces can reach, beside the monster rather than away from it. `monster`: its south-west
 * tile and `size`. Null when every such tile is `blocked`.
 */
const RUSH = 4, DASH = 3;
function aside({ monster, me, blocked = () => false }) {
    const size = monster.size ?? 1, east = monster.x + size - 1, north = monster.y + size - 1;
    const dX = me.x - (monster.x + east) / 2, dY = me.y - (monster.y + north) / 2, dx = Math.sign(dX), dy = Math.sign(dY);
    const sideX = dx > 0 ? east + 1 : dx < 0 ? monster.x - 1 : null, sideY = dy > 0 ? north + 1 : dy < 0 ? monster.y - 1 : null;
    const inRow = y => y >= monster.y && y <= north, inColumn = x => x >= monster.x && x <= east;
    const hit = (x, y) => (inRow(y) && inColumn(x))
        || (Math.abs(dX) >= Math.abs(dY) && inRow(y) && dx * (x - (dx > 0 ? east : monster.x)) >= 0 && Math.abs(x - (dx > 0 ? east : monster.x)) <= RUSH)
        || (Math.abs(dY) >= Math.abs(dX) && inColumn(x) && dy * (y - (dy > 0 ? north : monster.y)) >= 0 && Math.abs(y - (dy > 0 ? north : monster.y)) <= RUSH)
        || (x === sideX && (inRow(y) || y === sideY)) || (y === sideY && (inColumn(x) || x === sideX));
    const gap = (x, y) => Math.max(monster.x - x, x - east, monster.y - y, y - north);
    let best = null;
    for (let x = me.x - DASH; x <= me.x + DASH; x++) for (let y = me.y - DASH; y <= me.y + DASH; y++) {
        const tile = { x, y, z: me.z ?? 0 }, steps = Math.max(Math.abs(x - me.x), Math.abs(y - me.y)), cost = steps * 100 + gap(x, y) * 10 + Math.abs(x - me.x) + Math.abs(y - me.y);
        if (hit(x, y) || (best && cost >= best.cost) || blocked(tile)) continue;
        best = { ...tile, cost };
    }
    return best && { x: best.x, y: best.y, z: best.z };
}

/**
 * A monster that sounds off before its big attack ("*growls*", "*snorts*": Brutus) aims at where the player stands: it runs aside and
 * waits the blow out. True when it did (the caller clicks the monster again); a sound older than FRESH ticks, one already answered
 * (`state`) or plain words give false.
 */
const SOUND = /^\*.+\*$/, FRESH = 2, BLOW = 4;
async function sidestep({ sdk, seen, size = 1, state = {} }) {
    if (!seen || !SOUND.test(String(seen.chat ?? "")) || seen.chatTick === state.heard || !(sdk.client.read.tick() - seen.chatTick <= FRESH)) return false;
    state.heard = seen.chatTick;
    const me = sdk.client.read.self(), to = aside({ monster: { x: seen.x, y: seen.y, size }, me: sdk.client.read.location(me), blocked: t => sdk.client.queries.tileBlocked?.(me, t) === true });
    if (!to) return false;
    sdk.client.write.walk(to.x, to.y, true);
    while (sdk.client.read.tick() <= seen.chatTick + BLOW) await sdk.client.actions.waitForTicks(1);
    state.dodged = (state.dodged ?? 0) + 1;
    return true;
}

/**
 * Hands that come up under a player, one a tick, and hit who is still there on the next: Xamphur's (14 of them, 6-10 each). While they are seen
 * coming it steps to and fro, never on what he marks the floor with. True when it did (the caller clicks him again).
 */
const PURSUERS = { a_kingdom_divided: { step: /^Fight Xamphur\b/i, graphics: [1918, 1919], marks: 41881 } }, PURSUED = 2, PURSUED_MOST = 20;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
function hands({ sdk, step }) {
    const row = PURSUERS[step?.quest], on = Boolean(row?.step.test(String(step.why ?? "")));
    return async () => {
        const coming = () => on && (sdk.client.read.getGraphics?.({ sinceTick: sdk.client.read.tick() - PURSUED + 1 }) ?? []).some(g => row.graphics.includes(g.id));
        let moved = false;
        for (const end = sdk.client.read.tick() + PURSUED_MOST; sdk.client.read.tick() < end && coming(); moved = true) {
            const at = sdk.client.read.location(sdk.client.read.self()), marks = (sdk.client.read.getNearbyLocs?.({ radius: 5 }) ?? []).filter(l => l.id === row.marks);
            const free = SIDES.map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy, z: at.z ?? 0 })).filter(t => sdk.client.queries.tileBlocked?.(sdk.client.read.self(), t) !== true);
            const to = free.find(t => !marks.some(m => m.x === t.x && m.y === t.y)) ?? free[0];
            if (!to) return moved;
            sdk.client.write.walk(to.x, to.y, false);
            await sdk.client.actions.waitForTicks(1);
        }
        return moved;
    };
}

/**
 * Two who fight as one (The Final Dawn's Lucius and Chimalli). A `safe` NPC (2x2) is the only place his special does not hit: it stands there until
 * it is gone. `spikes` stand where they rose and hurt who is on them; one that `follows` is kept FOLLOWED tiles from. A `shadow` is where an arrow lands `falls` ticks later: off them all until then, on the `spared` tiles where the rest of the floor goes (never the `boss`'s own). True when it did.
 */
const SPECIALS = { the_final_dawn: [
    { step: /^Defeat the cultists\b/i, safe: 14364, shadow: 1448, falls: 4, shots: { 14363: [3298, 3301], 14362: [15, 3303] } },
    { step: /^Defeat Ennius\b/i, boss: 14331, shadow: 3310, spared: 3311, falls: 4 },
    { step: /^Defeat Metzli\b/i, boss: 14313, safe: 14349, shadow: 3310, spared: 3311, falls: 4 },
], desert_treasure_ii: [
    { step: /^Kill the Ancient Guardian\b/i, shadow: 2529, falls: 3 },
], secrets_of_the_north: [
    { step: /^Defeat the Strange Creature\b/i, shadow: 2335, falls: 3, spikes: [46693, 46695, 46697], follows: 46697 },
] }, SAFE_MOST = 12, STRIKES = 8, FOLLOWED = 3;
const specialsOf = step => (SPECIALS[step?.quest] ?? []).find(row => row.step.test(String(step.why ?? ""))) ?? null;
function specials({ sdk, step }) {
    const row = specialsOf(step);
    return async () => {
        if (!row) return false;
        const self = sdk.client.read.self(), here = () => sdk.client.read.location(self), far = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), same = (a, b) => a.x === b.x && a.y === b.y;
        const npc = id => id == null ? null : (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(n => n.id === id || n.shownId === id), sun = () => npc(row.safe);
        const marked = id => (sdk.client.read.getGraphics?.({ sinceTick: sdk.client.read.tick() - row.falls }) ?? []).filter(g => id != null && g.id === id), falling = () => marked(row.shadow), under = at => { const boss = npc(row.boss); return Boolean(boss) && same(boss, at); };
        const spikes = row.spikes ? (sdk.client.read.getNearbyLocs?.({ radius: 8 }) ?? []).filter(l => row.spikes.includes(l.id)) : [], after = spikes.filter(l => l.id === row.follows);
        const go = async tiles => {
            const at = here(), to = tiles.filter(t => sdk.client.queries.tileBlocked?.(self, t) !== true && !under(t) && !spikes.some(l => same(l, t)) && !falling().some(g => same(g, t))).sort((a, b) => far(a, at) - far(b, at))[0];
            if (to && !same(to, at)) sdk.client.write.walk(to.x, to.y, true);
            await sdk.client.actions.waitForTicks(1);
        };
        const start = sdk.client.read.tick();
        let spot = sun();
        for (; spot && sdk.client.read.tick() - start < SAFE_MOST; spot = sun()) await go([0, 1].flatMap(dx => [0, 1].map(dy => ({ x: spot.x + dx, y: spot.y + dy, z: here().z ?? 0 }))));
        if (sdk.client.read.tick() > start) return true;
        if (after.some(l => far(l, here()) <= 1) || spikes.some(l => same(l, here()))) {
            const at = here();
            for (let i = 0; i < 2 && (same(at, here()) || after.some(l => far(l, here()) < FOLLOWED)); i++) await go(Array.from({ length: 81 }, (_, i) => ({ x: at.x + (i % 9) - 4, y: at.y + Math.floor(i / 9) - 4, z: at.z ?? 0 })).filter(t => !same(t, at) && after.every(l => far(l, t) >= FOLLOWED)));
            return true;
        }
        if (!falling().some(g => far(g, here()) <= 1)) return false;
        while (falling().length && sdk.client.read.tick() - start < SAFE_MOST) {
            const at = here(), spared = marked(row.spared);
            if (!under(at) && !falling().some(g => same(g, at))) { await sdk.client.actions.waitForTicks(1); continue; }
            await go(spared.length ? spared.map(g => ({ x: g.x, y: g.y, z: at.z ?? 0 })) : Array.from({ length: 49 }, (_, i) => ({ x: at.x + (i % 7) - 3, y: at.y + Math.floor(i / 7) - 3, z: at.z ?? 0 })));
        }
        return true;
    };
}
/** A boss that hits with something else in each shape it takes (`shapes`, by NPC id), and is seen casting (`anim`) what lands `lands` ticks on: the
 *  protection prayer against it now; null for any other fight, between shapes, or below the prayer's level. */
const FORMS = { secrets_of_the_north: { step: /^Defeat the Strange Creature\b/i, shapes: { 12073: "Protect from Missiles", 12074: "Protect from Melee", 12075: "Protect from Missiles", 12076: "Protect from Missiles" }, casts: { anim: 9918, lands: 4, prayer: "Protect from Magic" } } };
const PRAYER_LEVEL = { "Protect from Magic": 37, "Protect from Missiles": 40, "Protect from Melee": 43 };
function formPrayer({ sdk, step }) {
    const row = FORMS[step?.quest];
    if (!row?.step.test(String(step.why ?? ""))) return null;
    const shape = n => row.shapes[n.id] ?? row.shapes[n.shownId], boss = (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(shape);
    if (!boss) return null;
    const cast = boss.animation === row.casts.anim && sdk.client.read.tick() <= (boss.animationTick ?? -Infinity) + row.casts.lands, prayer = cast ? row.casts.prayer : shape(boss);
    return (sdk.client.read.getSkill?.("prayer")?.baseLevel ?? 1) >= PRAYER_LEVEL[prayer] ? prayer : null;
}
// "Stomp out any of the fires he spawns" (Sins of the Father's Damien): each that burns takes a fifth of the damage done to him.
const STAMPS = /\b(?:stomp|stamp)(?:ing)? out\b[^.]*\bfires?\b/i, STAMP_TRIES = 3;
function stampOut({ sdk, actions, step }) {
    const tried = new Map(), at = l => l.x + "," + l.y, stamp = l => (l.options ?? []).find(o => /^stamp[- ]?out$/i.test(o ?? ""));
    return async () => {
        if (!actions || !STAMPS.test(String(step?.why ?? ""))) return false;
        const fire = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => stamp(l) && (tried.get(at(l)) ?? 0) < STAMP_TRIES).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
        if (!fire) return false;
        const done = await actions.interactLoc(fire, stamp(fire), { timeoutTicks: 8 });
        if (done?.success) tried.delete(at(fire)); else tried.set(at(fire), (tried.get(at(fire)) ?? 0) + 1);
        return true;
    };
}
/** Out of what a quest's boss sends, whichever it is. */
function pursued({ sdk, actions = null, step }) {
    const from = [hands({ sdk, step }), specials({ sdk, step }), stampOut({ sdk, actions, step })];
    return async () => { for (const out of from) if (await out()) return true; return false; };
}
/**
 * A boss's burst round himself, seen as he casts it (`anim`): the Champion of Scabaras' takes 40 to 50 from who is within `reach` tiles, east-west
 * and north-south together, `lands` ticks on. Clear of where he cast it, then back at him; staying out of its reach all the fight costs most of the shots.
 */
const BURSTS = { beneath_cursed_sands: { step: /^Fight the Champion of Scabaras\b/i, boss: 11483, anim: 1056, reach: 4, lands: 4 } }, BURST_RUN = 5;
const burstOf = step => { const row = BURSTS[step?.quest]; return row?.step.test(String(step.why ?? "")) ? row : null; };
/** Whether a boss is stood beside, and only his burst run from. */
const standsBy = step => Boolean(burstOf(step));
// What holds a player where it stands and hurts at the end of it, until it has pulled at it for some ticks (any click to move): the Hespori's vines.
const HOLDS = { a_night_at_the_theatre: { step: /^Fight Hespori\b/i, held: /\bentangles you in some vines\b/i, free: /\bbreak free of the vines\b/i, most: 10 } };
const holdOf = step => { const row = HOLDS[step?.quest]; return row?.step.test(String(step.why ?? "")) ? row : null; };
function pullFree({ sdk, step }) {
    const row = holdOf(step), said = () => (row ? sdk.client.read.getChat?.({ limit: 10 }) ?? [] : []);
    let done = null; // the serial of the hold it has pulled at
    return async () => {
        const held = said().filter(m => row.held.test(m.text ?? "")).at(-1);
        if (!held || held.serial === done || sdk.client.read.tick() > (held.tick ?? 0) + row.most) return false;
        done = held.serial;
        const at = sdk.client.read.location(sdk.client.read.self()), to = SIDES.map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy, z: at.z ?? 0 })).find(t => sdk.client.queries.tileBlocked?.(sdk.client.read.self(), t) !== true) ?? at;
        while (sdk.client.read.tick() <= held.tick + row.most && !said().some(m => m.serial > held.serial && row.free.test(m.text ?? ""))) { sdk.client.write.walk(to.x, to.y, false); await sdk.client.actions.waitForTicks(1); }
        return true;
    };
}
/** Out of either, before all else in a fight. */
function clearOf(ctx) {
    const from = [pullFree(ctx), offBurst(ctx)];
    return async () => { for (const out of from) if (await out()) return true; return false; };
}
function offBurst({ sdk, step }) {
    const row = burstOf(step);
    let over = null; // the tick of the one it has run from
    return async () => {
        const him = row ? (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(n => n.id === row.boss) : null, cast = him?.animation === row?.anim ? him?.animationTick : null;
        if (cast == null || cast === over || sdk.client.read.tick() > cast + row.lands) return false;
        over = cast;
        const self = sdk.client.read.self(), here = () => sdk.client.read.location(self), clear = t => Math.abs(t.x - him.x) + Math.abs(t.y - him.y) > row.reach;
        for (; sdk.client.read.tick() <= cast + row.lands; await sdk.client.actions.waitForTicks(1)) {
            const at = here(), far = t => Math.max(Math.abs(t.x - at.x), Math.abs(t.y - at.y)), wide = BURST_RUN * 2 + 1;
            if (clear(at)) continue;
            const to = Array.from({ length: wide * wide }, (_, i) => ({ x: at.x + (i % wide) - BURST_RUN, y: at.y + Math.floor(i / wide) - BURST_RUN, z: at.z ?? 0 }))
                .filter(t => clear(t) && sdk.client.queries.tileBlocked?.(self, t) !== true).sort((a, b) => far(a) - far(b))[0];
            if (to) sdk.client.write.walk(to.x, to.y, true);
        }
        return true;
    };
}
/** Ticks to wait for the first click of a fight to settle: next to none against a boss whose special it has to see coming. */
function firstWait(step) { return specialsOf(step) || burstOf(step) || holdOf(step) || PURSUERS[step?.quest]?.step.test(String(step.why ?? "")) ? 4 : 30; }
/**
 * A fight's first click, waited on for `most` ticks while it walks up to its foe: until the first blow, the game's refusal (`refused()`: its
 * words), or as soon as it is off its foe (a bite, a throw), so that the watch over the fight clicks again. `click(ticks)` makes it.
 */
const OPENING = 4;
async function openWith({ sdk, foe, most, click, refused }) {
    const first = await click(Math.min(OPENING, most));
    if (!first?.success) return first;
    for (let t = OPENING; ; t++) {
        const no = refused();
        if (no) return { ...first, success: false, reason: /reach/i.test(no) ? "cant_reach" : "refused", message: no };
        const seen = (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => n.index === foe.index), on = sdk.client.read.getPlayer?.()?.targetIndex;
        if (t >= most || !seen || (seen.hitpoints ?? 0) < (foe.hitpoints ?? 0) || (on !== undefined && on !== foe.index) || sdk.client.read.getDialog?.()) return first;
        await sdk.client.actions.waitForTicks(1);
    }
}
/** How long such a fight is watched without a break, in ticks (0: as any other). */
function watchFor(step) { return firstWait(step) < 30 || STAMPS.test(String(step?.why ?? "")) ? 600 : 0; }
/** Of two who strike by turns, the one whose turn is next (the other shot last): the prayer is read as the blow is struck. */
function nextToStrike({ sdk, step, attackers = [] }) {
    const row = specialsOf(step);
    if (!row || attackers.length < 2) return attackers;
    const last = (sdk.client.read.getProjectiles?.({ sinceTick: sdk.client.read.tick() - STRIKES }) ?? []).map(p => Object.keys(row.shots).find(id => row.shots[id].includes(p.id))).filter(Boolean).at(-1);
    const next = last ? attackers.filter(a => a.id !== Number(last)) : [];
    return next.length ? next : attackers;
}

/**
 * The Moons of Peril, by what the client shows (the Wiki: "Remain inside of the highlighted circle"): off the circle it burns, more each time. The
 * Moon hides between rounds, and the arena asks for something else: the ice its weapon froze in, braziers gone out, blood on the floor, a shield
 * to stand behind, clones to meet. `centre`: the middle tile of the Moon. The next click: { walk } | { attack } | { light }, or null to stand.
 */
const MOONS = { blood: { npc: 13016, style: "slash", dead: 9858 }, blue: { npc: 13017, style: "crush", dead: 9859 }, eclipse: { npc: 13018, style: "stab", dead: 9860 } };
const MOON_PIECES = { circle: 13015, ice: [13022, 13023, 13024], broken: 13026, lit: 9848, clone: 13019, shield: 13020, pool: 51046 }, MOON_REST = 80, MOON_LEFT = 25;
function moonOf(step) {
    const moon = step?.quest === "perilous_moons" && step.option === "Attack" ? /^Defeat the (blue|blood|eclipse) moon\b/i.exec(String(step.why ?? ""))?.[1]?.toLowerCase() : null;
    return moon && step.at ? { moon, centre: { x: step.at.x + 2, y: step.at.y + 2 }, style: MOONS[moon].style } : null;
}
/** The Moon the statue has just let it in to, once its arena is in view (hidden between rounds or not); null when the step is no such one, or the way stayed shut. */
async function moonMet({ sdk, step, most = 12 }) {
    const moon = toMoon(step) ? /^Use the statue and kill the (blue|blood|eclipse) moon\b/i.exec(step.why)?.[1]?.toLowerCase() : null;
    for (let t = 0; moon && t < most; t++) {
        const it = (sdk.client.read.getNearbyNpcs?.({ radius: 25 }) ?? []).find(n => n.id === MOONS[moon].npc);
        if (it) return { moon, centre: { x: it.x + 2, y: it.y + 2 }, style: MOONS[moon].style };
        await sdk.client.actions.waitForTicks(1);
    }
    return null;
}
/** Whether the line from the middle of `centre` to the middle of `tile` runs through the 2x2 piece at `box`. */
function shadowed(centre, box, tile) {
    let near = 0, far = 1;
    for (const k of ["x", "y"]) {
        const from = centre[k] + 0.5, by = tile[k] - centre[k];
        if (by === 0) { if (from <= box[k] || from >= box[k] + 2) return false; continue; }
        const a = (box[k] - from) / by, b = (box[k] + 2 - from) / by;
        near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    }
    return near < far;
}
function moonMove({ npcs = [], locs = [], me, armed = true, lit: sign = null, centre, struck = new Set(), blocked = () => false }) {
    const shows = id => npcs.find(n => (n.shownId ?? n.id) === id), may = n => (n.options ?? []).includes("Attack");
    const pooled = t => locs.some(l => l.id === MOON_PIECES.pool && l.x === t.x && l.y === t.y), far = t => Math.max(Math.abs(t.x - me.x), Math.abs(t.y - me.y));
    const to = tiles => { const best = tiles.filter(t => !blocked({ ...t, z: me.z ?? 0 })).map(t => [far(t) * 100 + Math.hypot(t.x - centre.x, t.y - centre.y), t]).sort((a, b) => a[0] - b[0])[0]?.[1]; return best ? { walk: best } : null; };
    const about = (x, y, r, w = 1) => { const all = []; for (let i = x - r; i < x + w + r; i++) for (let j = y - r; j < y + w + r; j++) all.push({ x: i, y: j }); return all; };
    const shield = shows(MOON_PIECES.shield);
    if (shield) {
        const inIt = t => t.x >= shield.x && t.x <= shield.x + 1 && t.y >= shield.y && t.y <= shield.y + 1;
        return !inIt(me) && shadowed(centre, shield, me) ? null : to(about(shield.x, shield.y, 1, 2).filter(t => !inIt(t) && shadowed(centre, shield, t)));
    }
    // The sign is lit under the block that holds its weapon; a blow at another does nothing.
    const ice = armed ? null : npcs.find(n => n.id === MOON_PIECES.ice[sign] && n.shownId !== MOON_PIECES.broken);
    if (ice && may(ice)) return { attack: ice };
    const brazier = locs.filter(l => /^brazier$/i.test(l.name ?? "") && (l.options ?? []).includes("Light")).sort((a, b) => far(a) - far(b))[0];
    if (brazier) return { light: brazier };
    const clones = npcs.filter(n => n.id === MOON_PIECES.clone && may(n));
    if (clones.length) { const next = clones.filter(n => !struck.has(n.index)).sort((a, b) => b.index - a.index)[0]; return next ? { attack: next } : null; }
    const circle = shows(MOON_PIECES.circle), lit = circle ? about(circle.x, circle.y, 0, 2) : null;
    if (lit && (!lit.some(t => far(t) === 0) || pooled(me))) { const dry = to(lit.filter(t => !pooled(t)).filter(t => far(t) > 0)); if (dry) return dry; if (far(circle) > 2) return to(lit); }
    if (!lit && pooled(me)) return to(about(me.x, me.y, 3).filter(t => !pooled(t)));
    const foe = npcs.find(n => /^(?:blood|blue|eclipse) moon$/i.test(n.name ?? "") && may(n)) ?? npcs.filter(n => /^blood jaguar$/i.test(n.name ?? "") && may(n)).sort((a, b) => far(a) - far(b))[0];
    return foe ? { attack: foe } : null;
}
/** One round after another until the Moon is dead ("gone"), it is out of there, or it is hurt with nothing to eat. `eat()`: one bite, whether there was one. */
async function moonFight({ sdk, actions, moon, centre, eat = async () => false, most = 1000 }) {
    const struck = new Set(), end = sdk.client.read.tick() + most, dead = () => sdk.client.read.getVarbit?.(MOONS[moon].dead) === 1;
    for (let quiet = 0; sdk.client.read.tick() < end;) {
        const t0 = sdk.client.read.tick(), here = sdk.client.read.location(sdk.client.read.self()), hp = sdk.client.read.getPlayer?.() ?? {}, share = (hp.hitpoints ?? 1) / (hp.maxHitpoints || 1);
        if (sdk.client.read.getDialog?.()) return "words";
        if (!here || dead() || Math.max(Math.abs(here.x - centre.x), Math.abs(here.y - centre.y)) > MOON_LEFT) return "gone";
        const npcs = sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], locs = sdk.client.read.getNearbyLocs?.({ radius: 30 }) ?? [];
        const move = moonMove({ npcs, locs, me: here, centre, struck, lit: sdk.client.read.getVarbit?.(MOON_PIECES.lit) ?? null, armed: (sdk.client.read.getEquipment?.() ?? []).some(i => i?.id > 0 && i.slot === 3), blocked: t => sdk.client.queries.tileBlocked?.(sdk.client.read.self(), t) === true });
        quiet = npcs.length || move ? 0 : quiet + 1;
        if (quiet > MOON_REST) return "gone";
        // Out of the fire first; a bite costs no step.
        if (move?.walk) sdk.client.write.walk(move.walk.x, move.walk.y, true);
        if (share < 0.6 && !(await eat()) && share < 0.5) {
            const out = locs.find(l => (l.options ?? []).includes("Quick-escape"));
            if (out) await actions.interactLoc(out, "Quick-escape", { timeoutTicks: 10 });
            return "hurt";
        }
        if (move?.light) await actions.interactLoc(move.light, "Light", { timeoutTicks: 10 });
        else if (move?.attack && hp.targetIndex !== move.attack.index) { await actions.attack(move.attack, { timeoutTicks: 3 }); if (move.attack.id === MOON_PIECES.clone) struck.add(move.attack.index); }
        if (sdk.client.read.tick() === t0) await sdk.client.actions.waitForTicks(1);
    }
    return "still there";
}

// Bosses that stand nowhere: kept in, and let out by whoever wants the fight. How is what a player reads of them (Wiki: Brutus); where and
// what they are comes from TSPS.
const PENNED = { brutus: { name: "Brutus", quest: "The Ides of Milk", option: "Release" } }, BACK = 45;
/** Those it may let out (`done(quest)`): `{ name, level, at }`, `at` the gate that offers it (World.gatesOffering). */
function penned({ world, done }) {
    return Object.values(PENNED).filter(p => done(p.quest)).flatMap(p => {
        const gate = world.gatesOffering?.(p.option)?.[0], level = Math.min(...(world.monsters({ npc: p.name }) ?? []).map(m => m.combatLevel).filter(l => l > 0));
        return gate && Number.isFinite(level) ? [{ name: p.name, level, at: { x: gate.x, y: gate.y, z: gate.z ?? 0 } }] : [];
    });
}
/** Lets `name` out by its gate, saying yes if asked, or, inside already, waits for it to come back. Whether it stands there now. */
async function letOut({ sdk, actions, name }) {
    const p = PENNED[lower(name)];
    if (!p) return false;
    const there = () => (sdk.client.read.getNearbyNpcs?.({ radius: 25 }) ?? []).some(n => lower(n.name) === lower(name) && (n.hitpoints ?? 1) > 0 && (n.options ?? []).some(o => /^attack$/i.test(o)));
    const gate = (sdk.client.read.getNearbyLocs?.({ radius: 25 }) ?? []).find(l => (l.options ?? []).includes(p.option));
    if (!there() && gate) await actions.interactLoc(gate, p.option, { timeoutTicks: 20 });
    for (let t = 0; t < BACK && !there(); t++) {
        const yes = (sdk.client.read.getDialog?.()?.options ?? []).findIndex(o => /^yes\.?$/i.test(String(o?.text ?? o)));
        if (yes >= 0) sdk.client.write.clickDialog(yes);
        await sdk.client.actions.waitForTicks(1);
    }
    return there();
}

// Keep an existing firing position only for a free target at the intended site.
function departure(sdk, step) {
    const manual = step.style === "magic" && !!step.spell;
    const actual = manual ? "magic" : sdk.client.queries.attackReach(sdk.client.read.self()).style;
    if (step.style && actual !== step.style && !(actual === "magic" && sdk.client.read.autocastSpell?.(sdk.client.read.self()))) {
        return { restock: "planned " + step.style + " but equipped for " + actual };
    }
    if (actual === "melee" || (step.style && actual !== step.style)) return { walk: true };
    const at = step.area, mine = sdk.client.read.getPlayer()?.index;
    const targets = sdk.client.read.getNearbyNpcs({ radius: 15 }).filter(n => lower(n.name) === lower(step.target)
        && (n.z ?? 0) === (at.z ?? 0) && Math.max(Math.abs(n.x - at.x), Math.abs(n.y - at.y)) <= 6
        && (n.interactingIndex == null || n.interactingIndex < 0 || n.interactingIndex === mine)
        && n.options?.some(o => /^attack$/i.test(o)));
    return { walk: !attackable(sdk, targets, manual) };
}

/**
 * What getting ready for a fight does first. A weapon in hand and room for loot come before a gear list (seen live: Mid 5 fought bare-handed
 * with a steel axe in a bag full of unstrung bows), but what it carries to wear goes on before anything is put away: that would be it.
 */
function readyOrder({ upgrading = null, room = null, kitStep = null, arming = null, gearing = null }) {
    if (upgrading) return { ...upgrading, preparing: "an upgrade" };
    if (gearing?.do === "equip") return { ...gearing, preparing: "better gear" };
    if (room) return { ...room, preparing: "room in the bag" };
    return kitStep ?? (arming ? { ...arming, preparing: "a weapon" } : gearing ? { ...gearing, preparing: "better gear" } : null);
}

module.exports = { formPrayer, readyOrder, fightsOn, armAhead, rearm, moveOn, withRoute, overGround, aside, sidestep, pursued, clearOf, standsBy, firstWait, openWith, watchFor, nextToStrike, moonOf, moonMet, moonMove, moonFight, penned, letOut, PENNED, foodOwedAfter, lootOrder, mayFight, itemFight, inView, taskSites, departure, attackable, provision, areaOf, dropSites, unreachableFight, RAW_FOOD, foodToBuy, BOUGHT_FOOD, meleeStyle, nextSpot, fightFor, earnFrom, NEEDS, wantsLoot, power, stronger, upgrade, SURPLUS, makeRoom, learn, opinion, encounter, arm, FOOD_NAMES, foodWanted, supply, MONSTERS, WEAPONS, FOOD, combatLevel, target, lootFor, betterWeapon, next };
