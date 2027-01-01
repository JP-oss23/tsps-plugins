"use strict";

const Exchange = require("./Exchange.LivingPlayer");
const World = require("./World.LivingPlayer");
const { TELEPORT_TRIP } = require("./Activity.LivingPlayer");

// What a character keeps back from spending: an emergency coin reserve and the supplies its current work consumes or needs.
// Pure. Reservations feed Possessions.reserveCoins and the shopping reserve, so purchases never spend a tool, food or rune the work needs.
// A thrifty character keeps more coins back; a patient one keeps a larger stock of consumables.
function reserve({ persona, work = null, combat = false, level = {} } = {}) {
    const thrift = persona?.thrift ?? 50, patience = persona?.patience ?? 50;
    const coins = 100 + Math.round(thrift * 5);
    const items = [];
    for (const tool of work?.tools ?? []) items.push({ item: tool, qty: 1, reason: "tool for " + work.name });
    for (const [name, perTrip] of Object.entries(work?.consumes ?? {})) items.push({ item: name, qty: Math.ceil(perTrip * (1 + patience / 100)), reason: "used by " + work.name });
    if (combat) items.push({ item: "food", qty: 5 + Math.floor((level.hitpoints ?? 10) / 20), reason: "healing between fights" });
    return { coins, items };
}

// Which reservations the character is short of, given what it holds anywhere it can see (Possessions.holds).
function shortfalls(res, poss) {
    return res.items.map(r => ({ ...r, have: poss.holds(r.item).total, short: Math.max(0, r.qty - poss.holds(r.item).total) })).filter(r => r.short > 0 && r.item !== "food");
}

// Cash (the owner's rule, 2026-12-19): coin stacks stay in the bank; it carries coins only when it means to spend them, and a small
// float besides. A thrifty character walks about with 50 coins, a spender with up to 500.
const cashFloat = persona => 50 + Math.round((100 - (persona?.thrift ?? 50)) * 4.5);
/** Coins to put in the bank while it is at one: what is over its float (or over what a purchase it plans needs), when worth the click. */
function cashToBank({ carried = 0, need = 0, persona } = {}) {
    const keep = Math.max(cashFloat(persona), need), extra = carried - keep;
    return extra >= Math.max(100, keep) ? extra : 0;
}
/** Whether a stack (over its float, or over what it is about to spend) is worth a trip to the bank on its own: 2,000 over the float for the thriftiest, up to 10,000 for a spender. */
const cashErrand = ({ carried = 0, need = 0, persona } = {}) => carried - Math.max(cashFloat(persona), need) >= 2000 + (100 - (persona?.thrift ?? 50)) * 80;
/**
 * Coins to take out for a purchase of about `need`: the shortfall and its float on top, when the bank holds enough; 0 when it carries
 * enough or the bank it has seen cannot cover it. A bank never opened (`banked` null) is looked in for the same amount: a new account s
 * coins are there (Tutorial Island banks them), and the withdraw records what the bank holds, so it is asked once.
 * `need` is an estimate on the high side; `least` is what it may cost (leastCost). Between the two it takes all it has, and the open shop
 * decides (seen live: 25 coins, flour estimated at 26, worth 14: it took none and toured six towns with an empty purse).
 */
function cashFor({ carried = 0, banked = null, need = 0, least = need, persona } = {}) {
    if (carried >= need) return 0;
    if (banked === null) return need + cashFloat(persona) - carried;
    if (!banked) return 0;
    return banked >= Math.min(need, least) - carried ? Math.min(need + cashFloat(persona) - carried, banked) : 0;
}
/**
 * About what a purchase takes out of its coins, 0 when none come from a bank (`banks` false) or it is not one the player makes: the Exchange's
 * bid (Exchange.bidPrice, of the planned price or the guide, whichever is more) and the reserve it leaves untouched (Exchange.affordable;
 * seen live: a bot and Stress 2, "cannot afford 54 and keep 425 in reserve", every armour buy), or half again a shop item's
 * `value`. A price the open shop showed it could not pay (`shown`) counts over the estimate (Life.unaffordableAfter: "cannot afford N").
 */
function purchaseCost(step, { guide = null, value = null, shown = 0, persona, banks = true } = {}) {
    if (!banks || step.do !== "buy" || !(step.via === "shop" || (step.via === "ge" && step.implemented))) return 0;
    const ge = step.via === "ge";
    const each = ge ? Exchange.bidPrice(Math.max(step.price ?? 0, guide ?? 0)) ?? 1 : Math.ceil(Math.max(1, value ?? 1) * 1.5) + 5;
    const all = Math.min(each * (step.amount ?? 1), step.budget ?? Infinity);
    return Math.max(all, shown ?? 0) + (ge ? reserve({ persona }).coins : 0);
}
/** The least a shop purchase may cost: one of the item at its `value`, or the price the shop showed. The Exchange's bid is what it is. */
function leastCost(step, facts = {}) {
    const all = purchaseCost(step, { ...facts, banks: true });
    return step.do === "buy" && step.via === "shop" ? Math.min(all, Math.max(1, facts.value ?? 1, facts.shown ?? 0)) : all;
}
/** Whether all its coins are too few for what it wants to buy. A bank it has never seen (`banked` null) may hold them: it looks first. */
const cannotPay = ({ carried = 0, banked = null, least = 0, banks = true } = {}) => banks && banked === null ? false : carried + (banks ? banked : 0) < least;
/**
 * The bag slots a purchase of about `cost` needs before it sets off: one for the item, and one for the coins when it carries none and
 * takes them out of the bank first (with room for the item alone, the coins filled it and the buy had none again).
 */
const buySlots = ({ cost = 0, carried = 0, banked = null, persona } = {}) => 1 + (carried <= 0 && cashFor({ carried, banked, need: cost, persona }) > 0 ? 1 : 0);

const TELEPORT_STAFF = [
    { rune: "Air rune", re: /\b(air|dust|mist|smoke)\b.*\b(staff|battlestaff)\b|\bstaff of air\b/i },
    { rune: "Water rune", re: /\b(water|mist|mud|steam)\b.*\b(staff|battlestaff)\b|\bstaff of water\b/i },
    { rune: "Earth rune", re: /\b(earth|dust|mud|lava)\b.*\b(staff|battlestaff)\b|\bstaff of earth\b/i },
    { rune: "Fire rune", re: /\b(fire|smoke|steam|lava)\b.*\b(staff|battlestaff)\b|\bstaff of fire\b/i },
];

/** Teleport runes for standard spellbook teleports TSPS `#viaTeleport` can cast at `magic`, skipping elements supplied by a worn staff. */
function teleportRunes({ magic = 1, worn = [], casts = 12 } = {}) {
    if ((magic ?? 1) < 25) return [];
    const wornNames = (worn ?? []).map(i => String(typeof i === "string" ? i : i?.name ?? ""));
    const supplied = new Set(TELEPORT_STAFF.filter(s => wornNames.some(n => s.re.test(n))).map(s => s.rune));
    const list = [
        { item: "Law rune", qty: casts, fallbackPrice: 140 },
        { item: "Air rune", qty: casts * 3, fallbackPrice: 6 },
        { item: "Fire rune", qty: casts, fallbackPrice: 6 },
    ];
    if (magic >= 31) list.push({ item: "Earth rune", qty: casts, fallbackPrice: 6 });
    if (magic >= 37) list.push({ item: "Water rune", qty: casts, fallbackPrice: 6 });
    return list.filter(r => !supplied.has(r.item));
}

/** Whether the bot currently carries Law runes and has Magic >= 25 so `walkTo(..., { teleports: true })` can cast a teleport. */
function hasTeleportRunes(inv = [], magic = 1) {
    if ((magic ?? 1) < 25) return false;
    return (inv ?? []).some(i => /^law rune$/i.test(String(i?.name ?? "")) && (i.amount ?? i.count ?? 1) >= 1);
}

/**
 * GE buy step for teleport runes when the account's rules let it use the Exchange (Account.policy `routes`; no Ironman may), it has
 * Magic >= 25 and spare coins above its reserve (`spendable >= 5000`). At most 15% of them (`budget`) at the price it will bid
 * (Exchange.bidPrice, over the quote), so it buys fewer when they are dear, and none when that would leave it wanting more at once; the
 * Exchange checks `budget` again at the price of the day.
 */
function teleportSupply({ magic = 1, poss, rules, persona, spendable = 0, worn = [], guidePrice = null, buyFailed = null } = {}) {
    if (!rules?.routes?.({ via: "ge" }) || (magic ?? 1) < 25 || (spendable ?? 0) < 5000) return null;
    const casts = 10 + Math.round((persona?.patience ?? 50) / 10);
    const maxSpend = Math.floor(spendable * 0.15);
    for (const r of teleportRunes({ magic, worn, casts })) {
        if (buyFailed?.(r.item)) continue;
        const held = poss?.holds?.(r.item)?.total ?? 0;
        const enough = Math.ceil(r.qty / 3);
        if (held >= enough) continue;
        const price = Math.max(1, Number(guidePrice?.(r.item)) || r.fallbackPrice);
        const amount = Math.min(Math.max(1, r.qty - held), Math.floor(maxSpend / Exchange.bidPrice(price)));
        if (held + amount < enough) continue;
        return {
            do: "buy",
            via: "ge",
            implemented: true,
            item: r.item,
            amount,
            price,
            budget: maxSpend,
            why: `stock ${r.item}s for teleport travel`,
        };
    }
    return null;
}

/**
 * A quest's item from the Exchange, for a player to whom it is small change: `count` at its guide price costs no more than a twentieth of all
 * its coins. Null for a poorer one, an Ironman, an item with no price, and for a while after an offer for it nobody filled (`unaffordable`).
 */
const SMALL_CHANGE = 0.05;
function questBuy({ item, count = 1, guide = null, coins = 0, rules, unaffordable = {}, now = Date.now() }) {
    const bid = Exchange.bidPrice(guide), failed = unaffordable?.[String(item).toLowerCase()];
    if (!rules?.routes?.({ via: "ge" }) || bid == null || bid * count > coins * SMALL_CHANGE) return null;
    if (failed?.via === "ge" && now - failed.at < require("./Life.LivingPlayer").failedFor(failed)) return null;
    return { do: "buy", item, amount: count, via: "ge", price: guide, implemented: true, forMethod: "questing" };
}

/**
 * A guide's step that is only words and says to buy so many of an item on the Exchange ("Either buy 10 wooden cats from the G.E., ..."): as many
 * of those it lacks as its coins pay for; with too few for one, an idle step that says so (`cost`), and the coins are earned first. Null for any other.
 */
const TOLD_TO_BUY = /\bbuy (\d+|an?) ([a-z][a-z' -]*?) (?:from|on|at) the (?:g\.?e\b|grand exchange)/i;
function toldToBuy({ step, itemOf, guide, count, carried = null, coins = 0, rules }) {
    const told = step?.do === "qh-words" && !step.at ? TOLD_TO_BUY.exec(String(step.why ?? "")) : null;
    if (!told || !rules?.routes?.({ via: "ge" })) return null;
    const name = told[2].toLowerCase(), item = itemOf(name) ?? itemOf(name.replace(/s$/, "")), lacks = item ? (Number(told[1]) || 1) - count(item.id) : 0;
    const short = item && lacks <= 0 && carried ? (Number(told[1]) || 1) - carried(item.id) : 0;
    if (short > 0) return { ...step, do: "withdraw", from: "bank", items: [item.name], amounts: { [item.name]: short }, forMethod: "questing", why: "takes " + short + " x " + item.name + " out of the bank for " + step.questName };
    const price = lacks > 0 ? guide(item.id) : null, bid = price == null ? null : Exchange.bidPrice(price);
    if (bid == null) return null;
    const amount = Math.min(lacks, Math.floor(coins / bid));
    return amount > 0 ? { ...step, do: "buy", item: item.name, amount, via: "ge", price, implemented: true, forMethod: "questing" }
        : { ...step, do: "idle", why: "no way found to get " + item.name + " for " + step.questName + " (cannot afford " + bid + " yet)", item: item.name, cost: bid };
}

// What helps a trip, from the bank it stands near (owner, 2026-12-21: "before a travel if close to a bank the bot will check for stuff that
// will help it get there faster"): the runes of the spellbook teleport that lands nearest where it is going, when that saves enough of
// the walk to pay for the detour to the bank, taken out for TRAVEL_CASTS casts (there and once more); the SDK's walk then casts it
// (walkTo teleports). Spells are TSPS's (sdk.data.server.skillMethods: runes and where each lands). Pure; null when nothing helps.
const TRAVEL_MIN_TRIP = TELEPORT_TRIP;  // tiles: the walk's own teleport threshold (Activity.walkChoice)
const TRAVEL_NEAR_BANK = 20; // tiles: a bank further off is not on the way
const TRAVEL_MIN_SAVE = 40;  // tiles saved, after the detour there and back
const TRAVEL_CASTS = 2;
const tiles = (a, b) => World.near(World.surface(a), World.surface(b)); // a dungeon counts as the tile above it
function travelKit({ from, to, magic = 1, spellbook = "normal", members = true, carried = () => 0, banked = () => null, worn = [], bankAt = null, spells = [], doing = null, free = 28 } = {}) {
    if (!from || !to || !bankAt || !(bankAt.d <= TRAVEL_NEAR_BANK)) return null;
    if (doing === "bank" || doing === "withdraw") return null; // it is on its way to a bank already
    const trip = tiles(from, to);
    if (trip < TRAVEL_MIN_TRIP) return null;
    const wornNames = (worn ?? []).map(i => String(typeof i === "string" ? i : i?.name ?? ""));
    const staffed = new Set(TELEPORT_STAFF.filter(st => wornNames.some(n => st.re.test(n))).map(st => st.rune.toLowerCase()));
    let best = null;
    for (const sp of spells) {
        const land = sp?.at?.teleport;
        if (!land || (sp.level ?? 1) > magic || (sp.at.spellbook ?? "normal") !== spellbook || (sp.members && !members)) continue;
        const saves = trip - tiles(land, to) - 2 * bankAt.d;
        if (saves < TRAVEL_MIN_SAVE || (best && saves <= best.saves)) continue;
        const need = (sp.inputs ?? []).filter(r => !staffed.has(String(r.name).toLowerCase())).map(r => ({ name: r.name, lack: Math.max(0, r.count * TRAVEL_CASTS - (carried(r.name) ?? 0)) }));
        if (need.every(r => r.lack === 0)) return null; // it carries what the walk needs: the walk casts it
        if (need.some(r => r.lack > 0 && !((banked(r.name) ?? 0) >= r.lack))) continue; // unseen bank (null) or too few
        if (need.filter(r => r.lack > 0 && !(carried(r.name) > 0)).length > free) continue; // no slot for a stack it does not carry yet
        best = { spell: sp.name, saves, amounts: Object.fromEntries(need.filter(r => r.lack > 0).map(r => [r.name, r.lack])) };
    }
    if (!best) return null;
    return { ...best, items: Object.keys(best.amounts), why: "takes runes for " + best.spell + " out of the bank: it saves about " + best.saves + " tiles of walking" };
}

/** What an item sells for on the Exchange, by its facts (`item`: sdk.data.db.item) and prices (`value`: read.itemValue); null for one that cannot be
 *  traded, which has a guide price all the same, or whose guide of 1 marks no market. */
const marketPrice = (item, value) => (item?.tradeable !== false && value?.guide > 1 ? value.guide : null);
module.exports = { toldToBuy, marketPrice, purchaseCost, leastCost, cannotPay, buySlots, reserve, shortfalls, cashFloat, cashToBank, cashErrand, cashFor, teleportRunes, hasTeleportRunes, teleportSupply, questBuy, travelKit, TRAVEL_MIN_TRIP };
