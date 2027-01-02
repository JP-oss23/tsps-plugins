// The inventory ruleset (agreed with the owner, 2026-12-17): every carried item has one class, and the class says what may be done with
// it. One place, so no step banks a quest item mid-quest, drops a tool or sells a rare drop. Pure: the player entry passes what the
// client shows (names, prices it remembers, the quests it has open) and applies the answers.
//
//   tool      what an activity needs (axe, net, pickaxe, tinderbox, knife, hammer, shears...)  kept; banked after; never dropped or sold
//   gear      weapons and armour it carries                                                    worn; a spare is banked; never dropped
//   quest     items an open quest needs, gives or marks                                         kept while the quest is open; never disposed
//   food      cooked food (and raw fish it is about to cook)                                    kept for fights; never dropped
//   coins                                                                                       carried, the rest banked; never dropped
//   product   what gathering and production make (logs, ore, fish, bars, wool...)              fill the bag, then by mood: bank, cook, drop, sell
//   valuable  worth a lot (a remembered price at or over VALUABLE coins) or rare               banked or sold, never dropped
//   junk      everything else (burnt food, empty jugs, cheap drops)                            dropped or sold to a general store

const lower = s => String(s ?? "").toLowerCase();
const VALUABLE = 1000;
const TOOL = /^(small fishing net|big fishing net|fishing rod|fly fishing rod|harpoon|lobster pot|tinderbox|knife|hammer|chisel|shears|needle|bucket|pot|jug|(bronze|iron|steel|black|mithril|adamant|rune|dragon|crystal) (axe|pickaxe)|(bronze|iron|steel|black|mithril|adamant|rune|dragon) (felling )?axe)$/i;
const GEAR = /( (sword|scimitar|longsword|dagger|mace|warhammer|battleaxe|2h sword|spear|halberd|claws|whip|bow|shortbow|longbow|crossbow|staff|wand)$|^(staff|wand|shortbow|longbow)( |$))|( (full helm|med helm|platebody|chainbody|platelegs|plateskirt|kiteshield|sq shield|boots|gloves|cape|coif|chaps|vambraces|body|helm|legs|shield)$)|^(amulet|ring) of /i;
const FOOD = require("./Food.LivingPlayer.js").FOOD;
const RAW = /^raw /i;
const PRODUCT = /(^| )(logs|ore|bar|essence|clay|coal|wool|ball of wool|flax|bow string|grain|flour|cowhide|leather|feather|bones|big bones|arrow shafts|unstrung|bowl|onion|cabbage|potato|egg|bucket of milk|pot of flour)$|^raw |^(logs|coal|clay|wool|flax|grain|feather|bones|cowhide|egg|onion)$|^uncut /i;
const JUNK = /^(waterskin\(0\)$|burnt |ashes$|empty |vial$|jug$|bucket$|pot$|broken |damaged |rotten )/i;

/**
 * The class of one item. `ctx`: { questItems: Set of lower-case names an open quest needs or gave, tools: names the current activity
 * needs, price(name) the remembered price or null, cooking: true when raw food is about to be cooked }.
 */
function classify(name, ctx = {}) {
    const n = lower(name);
    if (!n) return "junk";
    // Coin pouches are coins not yet opened (Rewards.openPouches opens them): kept in the bag like coins, never banked, dropped or sold.
    if (n === "coins" || n === "coin pouch") return "coins";
    if (ctx.questItems?.has?.(n) || ctx.handout?.has?.(n)) return "quest";
    // A bird's nest (seeds, rings, a clue) is opened or crushed later: banked, never dropped (owner, 2026-12-20).
    if (/^(bird nest|clue nest|scroll box)/.test(n)) return "valuable";
    // A half-made item (an unstrung bow, unfinished bolts) is what fletching or smithing makes, not gear or junk: a "Shortbow (u)" read
    // as a shortbow was never banked before a trip and filled the bag (seen live: Fresh 4 with 25, Lapper with 20).
    if (/ \((u|unf)\)$/.test(n)) return "product";
    if ((ctx.tools ?? []).some(t => lower(t) === n) || TOOL.test(n)) return "tool";
    if (GEAR.test(n)) return "gear";
    if (FOOD.test(n) || (RAW.test(n) && ctx.cooking)) return "food";
    const price = ctx.price?.(name);
    if (price != null && price >= VALUABLE) return "valuable";
    if (PRODUCT.test(n)) return "product";
    if (JUNK.test(n)) return "junk";
    return price != null && price >= 50 ? "product" : "junk";
}

// What may be done with an item of each class: bank, drop, sell.
const ALLOWED = {
    tool: { bank: true, drop: false, sell: false },
    gear: { bank: true, drop: false, sell: true },
    quest: { bank: false, drop: false, sell: false },
    food: { bank: true, drop: false, sell: true },
    coins: { bank: true, drop: false, sell: false },
    product: { bank: true, drop: true, sell: true },
    valuable: { bank: true, drop: false, sell: true },
    junk: { bank: true, drop: true, sell: true },
};
// Tools for the current activity stay in the bag even when it banks (a player banks the logs, not the axe).
const STAYS = new Set(["tool", "quest", "coins"]);

// How many of a quest item the open quests need (questItems is a Map of lower-case name -> amount; a Set counts one each), and how
// many carried are beyond that (`ctx.count(name)`: carried; unknown: none).
const questNeed = (name, ctx) => ctx.handout?.has?.(lower(name)) ? Infinity : ctx.questItems?.get?.(lower(name)) ?? (ctx.questItems?.has?.(lower(name)) ? 1 : 0);
const surplusOf = (name, ctx) => typeof ctx.count === "function" ? Math.max(0, ctx.count(name) - questNeed(name, ctx)) : 0;

const allowed = (name, how, ctx) => Boolean(ALLOWED[classify(name, ctx)]?.[how]);

// A tool the coming trip does not use. `using`: the tools the trip needs (a fight needs none); unknown (not an array): every tool stays.
// A player banks the axe before going fishing; it does not walk round with an axe, a pickaxe, a net and a tinderbox for good (owner,
// 2026-12-20: "why do all the bots keep tools on them at all times?").
const idleTool = (name, using, ctx) => Array.isArray(using) && classify(name, ctx) === "tool" && !using.some(t => lower(t) === lower(name));

/**
 * A bank, drop or sell step made safe: the items it may not dispose of are taken out, with the reasons kept. Null when nothing is
 * left to do. Steps of other kinds pass unchanged.
 */
function guard(step, ctx = {}) {
    if (step?.notes) return step; // bank notes, on their way to being the item itself
    if (!step || !["bank", "drop", "sell"].includes(step.do) || !Array.isArray(step.items)) return step;
    const kept = [], items = [], amounts = { ...(step.amounts ?? {}) };
    const using = step.using ?? ctx.using;
    for (const name of step.items) {
        const cls = classify(name, ctx);
        // Banking keeps the tools, quest items and coins it is using in the bag; only what it does not need goes in.
        // Food is never dropped but for this: the game said the bag is full, and this many make the room (Questing.spareFood).
        if (step.do === "drop" && step.forRoom && cls === "food" && step.amounts?.[name] > 0) { items.push(name); continue; }
        if (step.do === "drop" && step.forRoom && / rune$/i.test(name)) { items.push(name); continue; } // Questing.spareRunes
        const ok = step.do === "bank" ? ALLOWED[cls].bank && (!STAYS.has(cls) || idleTool(name, using, ctx)) : ALLOWED[cls][step.do];
        // A quest item beyond what the quest asks for is surplus: it keeps what the quest needs and banks the rest (seen live:
        // a miner training for Doric's iron filled its bag with copper, could bank none of it and idled every session).
        const surplus = !ok && cls === "quest" && step.do === "bank" ? surplusOf(name, ctx) : 0;
        if (surplus > 0) { items.push(name); amounts[name] = surplus; kept.push(name + " (quest: keeps " + questNeed(name, ctx) + ")"); continue; }
        // A tool beyond the one it works with is surplus too: smithing makes axes, pickaxes and hammers, and one in hand is all it needs
        // (seen live: a bot carried 22 smithed bronze axes it could neither bank nor sell). Banked or sold, never dropped.
        const spare = !ok && cls === "tool" && (step.do === "bank" || step.do === "sell") && typeof ctx.count === "function" ? Math.max(0, ctx.count(name) - 1) : 0;
        if (spare > 0) { items.push(name); amounts[name] = spare; kept.push(name + " (tool: keeps 1)"); continue; }
        (ok ? items : kept).push(ok ? name : name + " (" + cls + ")");
    }
    if (!items.length) return null;
    return { ...step, items, ...(Object.keys(amounts).length ? { amounts } : {}), ...(kept.length ? { kept } : {}) };
}

/** Whether guard refuses to sell any of it. */
const unsellable = (name, ctx = {}) => !guard({ do: "sell", items: [name] }, ctx);

/**
 * Before a trip, is the bag ready? `purpose`: "gather" (gathering or fishing: nearly empty, so a trip is a full load), "fight" (room for
 * loot, `lootRoom` slots, and no load left from another activity: more than `keepFor` loose items; seen live: a bot went back
 * to fighting with a bag of logs) or "errand" (room for what it collects, `room` slots). Returns a bank step for what it does not need, or null.
 * `bank`: false when the account has no bank (an Ultimate Ironman), then only junk is dropped.
 */
const WAY_OUT = /^(?:law|air|fire) rune$/i; // Varrock Teleport's: a fighter's way out and home
function readyFor(purpose, { carried = [], bank = true, lootRoom = 4, room = 2, keepFor = 4, keep = [], ...ctx } = {}) {
    // What it just took out stays (Activity.justTaken): room comes from the rest of the bag.
    const kept = new Set(keep.map(lower));
    const free = 28 - carried.length;
    // guard counts a quest item's or a tool's surplus by what is carried; this bag, when the caller gave no count of its own.
    ctx = { count: n => carried.filter(x => lower(x) === lower(n)).length, ...ctx };
    // A second copy of a tool or of gear is loose (the guard banks the spare tools and keeps one; gear may be banked): what smithing and
    // fletching make (axes, daggers, shields, bows) would otherwise stay in the bag for good (seen live: Fresh 1 with 22 oak shields).
    const seenTool = new Set();
    const spareTool = n => ["tool", "gear"].includes(classify(n, ctx)) && (seenTool.has(lower(n)) || !seenTool.add(lower(n)));
    const idle = n => (purpose === "gather" || purpose === "fight") && idleTool(n, ctx.using, ctx);
    // A quest item past what the open quests need is loose too (guard banks that surplus; seen live: a bot with 6 clay and 20
    // copper ore for Doric's 4, a full bag, "Could not withdraw Small fishing net" 29 times).
    const seenQuest = new Map();
    const questSurplus = n => classify(n, ctx) === "quest" && seenQuest.set(lower(n), (seenQuest.get(lower(n)) ?? 0) + 1).get(lower(n)) > questNeed(n, ctx);
    const loose = carried.filter(n => !kept.has(lower(n)) && !(purpose === "fight" && WAY_OUT.test(n))).filter(n => spareTool(n) || idle(n) || questSurplus(n) || (!STAYS.has(classify(n, ctx)) && classify(n, ctx) !== "gear" && !(purpose === "fight" && classify(n, ctx) === "food")));
    const need = loose.some(idle) || purpose === "gather" ? loose.length > keepFor || loose.some(idle) : purpose === "fight" ? free < lootRoom || loose.length > keepFor : free < room;
    if (!need || !loose.length) return null;
    const items = [...new Set(loose)];
    // A buy needs only a slot or two: it banks that many of what it carries most of, not the whole load (seen live: a bot
    // banked 25 logs to buy a knife to fletch them, then had none to fletch, chopped again, and so on).
    if (bank && (purpose === "buy" || purpose === "loot")) {
        const most = items.map(nm => [nm, loose.filter(x => x === nm).length]).sort((p, q) => q[1] - p[1])
            .find(([nm]) => guard({ do: "bank", items: [nm] }, ctx));
        if (most) return guard({ do: "bank", items: [most[0]], amounts: { [most[0]]: Math.min(most[1], room - free) }, keepers: [], why: "makes room for what it " + (purpose === "loot" ? "fights for" : "buys") + " (" + free + " free)" }, ctx);
    }
    if (bank) return guard({ do: "bank", items, keepers: [], ...(Array.isArray(ctx.using) ? { using: ctx.using } : {}), why: "clears the bag before " + (purpose === "gather" ? "a full load" : purpose === "fight" ? "fighting (room for loot)" : "the errand") + " (" + free + " free)" }, ctx);
    return guard({ do: "drop", items: items.filter(n => classify(n, ctx) === "junk"), why: "no bank: drops junk to make room" }, ctx);
}

/** Room in a full bag for what a quest step takes out of the bank: with nothing loose, what the step does not use now is put away, and fetched
 *  again when it does (Legends' Quest needs 28 things in all, seen live: "inventory full?" 265 times). */
function roomToTake(ctx) {
    const loose = readyFor("buy", ctx), spare = loose || !ctx.yielding ? null : readyFor("buy", { ...ctx, questItems: ctx.yielding });
    return loose ?? (spare ? { ...spare, yields: true } : null);
}

/**
 * Lower-case names of the carried things only a quest hands out (keys, notes, cogs): destroyed, not dropped, or worth nothing, and not worn. Any of them
 * may belong to a quest it has open (`questLog`: tried and not done), and Quest Helper looks for them in the bag. `itemOf(name)`: data.db.item.
 */
function handouts(carried = [], itemOf = () => null, questLog = {}) {
    if (!Object.values(questLog ?? {}).some(q => q && !q.done)) return new Set();
    return new Set(carried.filter(n => { const i = itemOf(n); return i && (i.value === 0 || (i.actions ?? []).some(a => /^destroy$/i.test(a ?? ""))) && !/^coins$/i.test(n) && !(i.actions ?? []).some(a => /^(wear|wield|equip)$/i.test(a ?? "")); }).map(lower));
}

/** Lower-case names of the items the open quests need, give or mark (the player entry builds it from Questing.QUESTS and its reads). */
function questItems(quests, isOpen = () => true) {
    const out = new Map(); // lower-case name -> how many the open quests need
    const add = (n, amount = 1) => out.set(lower(n), (out.get(lower(n)) ?? 0) + amount);
    for (const [key, q] of Object.entries(quests ?? {})) {
        if (!isOpen(key, q)) continue;
        // Per quest: a material's amount, else one of each thing it names (`needs` repeats the materials); quests add up.
        const want = new Map();
        for (const n of [...(q.needs ?? []), ...(q.marks ?? []), ...(q.makes ?? [])]) want.set(lower(n), Math.max(want.get(lower(n)) ?? 0, 1));
        for (const m of q.materials ?? []) want.set(lower(m.item), Math.max(want.get(lower(m.item)) ?? 0, m.amount ?? 1));
        for (const [n, amount] of want) add(n, amount);
    }
    return out;
}

/** The quest items `guard` holds a step to: a step that `yields` keeps only those the quest's step uses now (gettingFood). */
const itemsFor = (step, ctx = {}) => step?.yields && ctx.yielding ? ctx.yielding : ctx.questItems;

const LESS_FOOD = 4; // portions a bag full of what its quest had it make still takes
const FAIR_FOOD = 8; // and one with only its quest's things to put away: it had just fetched them
/**
 * A step that gets food (`preparing: "food ..."`) with a bag that has no room for it: what it banks first is everything but the food,
 * quest items and tools, never the food it is getting (seen live: a bot, a bag of logs, withdrew 2 fish, banked those 2 as
 * "a full load", again). Only a step that needs room (a catch, a load or loot to come) or that would bank food: a cook or a withdraw
 * goes on as it is (seen live: a bot banked one Clue geode four times instead of cooking). The bank step that turns noted
 * food back into food (`notes`, Fighting.supply) is left whole: that deposit is the point. `ctx`: readyFor's (carried, bank, rules).
 */
function gettingFood(step, ctx = {}) {
    if (!/^food /.test(step?.preparing ?? "")) return step;
    // The quest it is for and the food it left for stay on the step: its coins are not banked with the rest, and the food is taken out next.
    const mine = { ...(step.quest ? { quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}) } : {}), ...(step.foodWant ? { foodWant: step.foodWant } : {}) };
    const needsRoom = ["fish", "gather", "fight"].includes(step.do) && (ctx.carried ?? []).length >= 26;
    const banksFood = step.do === "bank" && !step.notes && (step.items ?? []).some(n => FOOD.test(n));
    const taking = step.do === "withdraw" ? (step.items ?? []).filter(n => FOOD.test(n) || RAW.test(n)) : [];
    const slots = taking.reduce((total, n) => total + (step.amounts?.[n] ?? 1), 0);
    if (slots > 28 - (ctx.carried ?? []).length) {
        const clear = readyFor("fight", { ...ctx, lootRoom: slots, cooking: true });
        if (clear) return { ...clear, ...mine, preparing: step.preparing, why: "makes room for " + slots + " portions" };
        // Nothing else to put away: quest items the step does not use now (Priest in Peril's essence at the Temple Guardian), fetched again when it does.
        // What the quest had it make goes last: the guide does not see it in a bank and asks for another (seen live, Regicide's barrel bomb).
        const room = 28 - (ctx.carried ?? []).length, putAway = now => readyFor("fight", { ...ctx, questItems: now, lootRoom: slots, cooking: true });
        if (ctx.yielding && room >= FAIR_FOOD && taking.length === 1) return { ...step, amounts: { ...step.amounts, [taking[0]]: room } };
        const made = ctx.yielding && (ctx.carried ?? []).some(n => ctx.made?.has(lower(n)) && !ctx.yielding.has(lower(n)));
        const spare = !ctx.yielding ? null : (made ? putAway(new Map([...ctx.made, ...ctx.yielding])) : null) ?? (made && room >= LESS_FOOD ? null : putAway(ctx.yielding));
        if (!spare && made && room >= LESS_FOOD && taking.length === 1) return { ...step, amounts: { ...step.amounts, [taking[0]]: room } };
        if (spare) return { ...spare, ...mine, yields: true, preparing: step.preparing, why: "makes room for " + slots + " portions" };
        if ((ctx.carried ?? []).length >= 28) return { do: "idle", why: "no room for combat food", preparing: step.preparing };
    }
    if (!needsRoom && !banksFood) return step;
    const ready = readyFor("fight", { lootRoom: 6, ...ctx });
    if (ready) return { ...ready, preparing: step.preparing, why: "makes room to get " + step.preparing };
    if (step.do !== "bank") return step;
    const kept = (step.items ?? []).filter(n => !FOOD.test(n));
    return kept.length ? { ...step, items: kept } : { do: "idle", why: "a full bag of what it keeps, getting " + step.preparing };
}

/** Plain rubbish by name, unlike `classify`'s "junk", which is also every name it does not know (a quest's own items among them). */
const rubbish = name => JUNK.test(lower(name)) || /^(big )?bones$/i.test(name ?? "");

module.exports = { unsellable, roomToTake, rubbish, itemsFor, handouts, VALUABLE, classify, allowed, guard, readyFor, gettingFood, questItems, questNeed, ALLOWED };
