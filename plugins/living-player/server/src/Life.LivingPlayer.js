"use strict";

const Places = require("./Places.LivingPlayer");
const Account = require("./Account.LivingPlayer");
const Cooking = require("./Cooking.LivingPlayer");
const Food = require("./Food.LivingPlayer.js");

// The fisherman's decisions, pure: from what the character owns and knows, the next thing to do. Effects live in the plugin.
// Fishing methods map the Wiki's training sections (living-skilling) onto the tool, the spot option and the catch. The mapping is ours;
// the levels and rates come from the Wiki sections. Members methods are left out until a character is known to be a member.
const FISHING = [
    { match: /raw tuna|swordfish|raw lobster/i, name: "harpoon", spotTool: "HARPOON", tools: ["Harpoon"], option: "Harpoon", options: /harpoon/i, spot: "harpoon", min: 35, catches: ["Raw tuna", "Raw swordfish"] },
    { match: /trout|salmon/i, name: "fly fishing", spotTool: "FLY_FISHING_ROD", tools: ["Fly fishing rod"], consumes: { Feather: 10 }, option: "Lure", options: /lure|fly/i, spot: "fly_fishing_rod", min: 20, catches: ["Raw trout", "Raw salmon"] },
    { match: /sardine|herring/i, name: "bait fishing", spotTool: "FISHING_ROD", tools: ["Fishing rod"], consumes: { "Fishing bait": 10 }, option: "Bait", options: /^bait$/i, spot: "fishing_rod", min: 5, catches: ["Raw sardine", "Raw herring"] },
    { match: /shrimp|anchov/i, name: "net fishing", spotTool: "NET", tools: ["Small fishing net"], option: "Net", options: /net/i, spot: "net", min: 1, catches: ["Raw shrimps", "Raw anchovies"] },
];
const ITEM_ID = { "Small fishing net": 303, "Fly fishing rod": 309, "Fishing rod": 307, Feather: 314, "Fishing bait": 313, Harpoon: 311 };

// Which spots a method of the game's list is fished at: the option its spots show and their other one (`at.option`, `at.spot`), to the tool
// the SDK groups spots by. A newer SDK's rows carry that name (`at.tool`), or the NPCs of a spot that has none (`at.npcIds`, Camdozaal).
const SPOT_TOOLS = { "small net|small net/bait": "NET", "net|net/bait": "NET", "bait|small net/bait": "FISHING_ROD", "bait|net/bait": "FISHING_ROD", "lure|lure/bait": "FLY_FISHING_ROD",
    "bait|lure/bait": "PIKE_ROD", "cage|cage/harpoon": "LOBSTER_POT", "harpoon|cage/harpoon": "HARPOON", "big net|big net/harpoon": "BIG_NET", "net|net/harpoon": "BIG_NET",
    "harpoon|big net/harpoon": "SHARK_HARPOON", "harpoon|net/harpoon": "SHARK_HARPOON", "use-rod|use-rod": "BARBARIAN_ROD", "cage|cage": "DARK_CRAB_POT" };
/** One of the game's fishing methods in this table's shape, or null where its spots are not known. `has(name)`: held or banked. */
function rowMethod(row, has = () => false) {
    const option = row?.at?.option, npcIds = row?.at?.npcIds ?? [], spotTool = row?.at?.tool ?? (npcIds.length ? null : SPOT_TOOLS[(option + "|" + row?.at?.spot).toLowerCase()]);
    if (!spotTool && !npcIds.length) return null;
    const consumes = Object.fromEntries((row.inputs ?? []).map(i => [i.any?.find(has) ?? i.name, 10]));
    return { name: row.name, spotTool, tools: (row.tools ?? []).map(t => t.find(has) ?? t[0]), ...(spotTool ? {} : { npcIds }), ...(row.at.wear?.length ? { wear: row.at.wear } : {}), ...(row.inputs?.length ? { consumes } : {}), option, spot: (spotTool ?? row.name).toLowerCase(), min: row.level ?? 1, catches: row.outputs ?? [], row: true };
}

// Methods the character can do at its level, best first (the Wiki's order is by rate), each with the tools not at hand (worn or carried)
// and, of those, the ones its bank holds (`banked`): a tool in the bank must be withdrawn before it fishes.
function methods({ level, sections, poss, pin = null }) {
    const seen = new Set(), out = [];
    const atHand = t => { const h = poss.holds?.(t); return h ? h.worn + h.carried > 0 : poss.has(t); };
    const inBank = t => (poss.holds?.(t)?.banked ?? 0) > 0;
    const shape = (m, wiki) => {
        const missing = [...m.tools, ...Object.keys(m.consumes ?? {})].filter(t => !atHand(t));
        return { ...m, wiki, missing, banked: missing.filter(inBank) };
    };
    const asked = pin && rowMethod(pin, t => atHand(t) || inBank(t));
    if (asked) return [shape(asked, null)]; // the method it was asked for, and no other
    for (const section of sections ?? []) {
        const m = FISHING.find(f => f.match.test(section.n) && section.m === "f2p" && !(section.q?.length));
        if (!m || seen.has(m.name) || level < m.min) continue;
        seen.add(m.name);
        out.push(shape(m, section.n));
    }
    if (!seen.has("net fishing")) out.push(shape(FISHING.at(-1), null));
    return out;
}

// A better method's shopping: its tools and, of what it uses up (feathers, bait), at least a load's worth (LOAD) and up to the usual
// stock (consumes x 10), as many as the coins allow. Null when even the tools and one load are beyond them. Priced 50 a tool and 5 a
// feather or bait when no price is known. Before 2026-12-20 a hundred feathers were priced in, about 550 coins, so fishers with a few
// hundred (Hazel at 34, Mid 6 at 37, Mid 10 at 45) net-fished shrimps for good.
const LOAD = 30;
function upgradeSpend(m, spendable, priceOf = () => null) {
    const price = t => priceOf(t) ?? (m.consumes?.[t] ? 5 : 50);
    const tools = m.missing.filter(t => !m.consumes?.[t]), used = m.missing.filter(t => m.consumes?.[t]);
    const toolCost = tools.reduce((s, t) => s + price(t), 0);
    const unit = used.reduce((s, t) => s + price(t), 0);
    const left = spendable - toolCost;
    if (left < 0 || (used.length && left < unit * LOAD)) return null;
    const amounts = {};
    for (const t of tools) amounts[t] = 1;
    const n = used.length ? Math.min(Math.max(...used.map(t => m.consumes[t] * 10)), Math.floor(left / Math.max(1, unit))) : 0;
    for (const t of used) amounts[t] = n;
    return { amounts, cost: toolCost + unit * n };
}

// What to do with a full inventory of fish. A wealthy ambition or a thrifty nature sells (the Exchange is where the money is); the rest bank it.
function afterCatch({ persona }) {
    return persona.aspiration === "wealth" || persona.thrift >= 60 ? "sell" : "bank";
}

// The next step. `acquire.plan(id, name, {coins, persona, owned})` from the economy package, when installed, picks how to get a missing
// tool; `priceOf(id)` (economy) estimates whether an upgrade is affordable before walking to a shop, whose own price is checked there.
// full: the inventory has no room; raw: the raw fish names carried.
function next({ pin = null, itemId = () => null, groupStorage = false, level, sections, poss, persona, obtain, acquire, priceOf, here, places = {}, now = 0, full = false, raw = [], cooked = [], cookedCount = 0, bankedRaw = 0, draining = false, cookLevel = 1, likes = {}, policy = null, attacked = false, forFood = false, foodWant = null, rawCount = null, free = null, hurry = false, forCoins = false, spotKnown = () => true, keep = null, failed = () => false, alternativeShops = () => [] }) {
    // The account's mode and build decide first (an ironman never uses the Exchange, an Ultimate never banks); the persona only chooses
    // among what is left. Without a policy the account is treated as a normal main.
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    // Attacked while it should not fight (a skiller keeps combat level 3; a Hardcore or Ultimate risks too much): leave first.
    if (attacked && rules.fleeWhenAttacked) return { do: "flee", why: rules.mode + "/" + rules.build };
    // An unavailable method cannot justify another tool purchase or the same failed trip.
    const idOf = name => itemId(name) ?? ITEM_ID[name];
    const options = methods({ level, sections, poss, pin }).filter(m => spotKnown(m.spot, m.npcIds));
    const shopFor = (item, m, amount = 1) => {
        if (!acquire) return null;
        const plan = acquire.plan(idOf(item), item, { coins: poss.coins.carried, persona, owned: false, obtain });
        const shop = [plan.route, ...(plan.alternatives ?? [])].filter(r => r && rules.routes(r)).find(r => r.via === "shop" && r.keepers?.length);
        return shop ? { do: "buy", item, amount, via: "shop", keepers: shop.keepers, forMethod: m.name } : null;
    };
    // A full load is sold or banked first, by temperament; the fishing shops that sold the tools also buy fish.
    // A cooked load goes to the bank or the shop before the next trip, the net kept (or every trip would be shorter than the last);
    // a few cooked fish are food it carries.
    const putAway = !forFood && !full && !raw.length && cooked.length && cookedCount >= 5;
    // Fishing because it needs food to fight (forFood): it cooks every load at once, whatever its usual habit, and eats what is banked first.
    const pref = forFood ? { cook: true, why: "needs food to fight" } : Cooking.wantsToCook({ persona, policy: rules, level: cookLevel, likes: Object.keys(likes).length ? likes : persona?.likes ?? {} });
    const style = forFood ? "each" : forCoins ? null : pref.cook ? Cooking.cookingStyle({ persona, policy: rules }) : null;
    const rawFood = Cooking.FOOD.filter(f => f.min <= cookLevel).map(f => f.raw);
    // Empty slots as the bag has them (`free`); the old count of distinct names called a bag of 23 logs nearly empty.
    const slots = Math.max(0, free ?? 28 - (poss.carried?.size ?? 1));
    // Raw fish in the bank that this Cooking level can cook: a banked raw shark is no food to a level 1 cook.
    const bankedOf = n => Math.max(0, poss.holds?.(n)?.banked ?? 0);
    const bestBanked = rules.bank ? [...rawFood].reverse().find(n => bankedOf(n) > 0) ?? null : null;
    if (forFood) {
        // A batch, not a fish or two (owner, 2026-12-20: two raw shrimps sent a bot to a range): the edible deficit plus a burn
        // allowance, at least a normal batch (Food.rawBatch). It cooks when the bag holds the batch or holds no more, in a hurry
        // (low health, a session ending), or when there is no more to be had (nothing cookable banked, no method it can fish with).
        // Else the next fishing trip's tidy-up banks a raw catch again (seen live: a bot withdrew 24 and banked 24, over and over).
        const canCook = Cooking.cookable(raw, cookLevel);
        const count = canCook.length ? rawCount ?? canCook.reduce((t, f) => t + Math.max(1, poss.holds?.(f.raw)?.carried ?? 1), 0) : 0;
        const batch = Food.rawBatch({ need: foodWant ?? Food.combatLoad(persona), have: cookedCount, raw: count, free: slots, persona });
        const canFish = options.some(m => !m.missing.length);
        if (canCook.length && (batch.enough || full || hurry || (!bestBanked && !canFish)))
            return { do: "cook", raw: canCook.map(f => f.raw), products: canCook.map(f => f.cooked), batch: { raw: count, target: batch.target }, why: "cooks the raw catch it carries, food for fighting (" + count + " of a batch of " + batch.target + ")" };
        // What its bank holds first, as much as the batch still lacks and no more than is there or fits (seen live: a bot took
        // out 23 raw shrimps for 5 food, then had no room for its runes). `clear`: what it carries from before goes in at the same visit.
        if (bestBanked && !full && slots > 0 && count < batch.target)
            return { do: "withdraw", from: "bank", items: [bestBanked], amounts: { [bestBanked]: Math.max(1, Math.min(batch.target - count, bankedOf(bestBanked), slots)) }, clear: true, why: "takes out its raw catch to cook food for fighting" };
    }
    // A batch cook, cooking its bank down: raw carried is cooked (a bag need not be full); with nothing carried it takes the next bag,
    // and when the bank is out of raw fish it goes back to fishing.
    if (style === "batch" && !full && !putAway && !raw.length && (draining || bankedRaw >= Cooking.BATCH_START)) {
        if (bankedRaw > 0) {
            // The bag it will have once the batch's tidy-up has banked the rest: never more than the bank holds of a fish it can cook.
            if (bestBanked) return { do: "withdraw", from: "bank", items: [bestBanked], amounts: { [bestBanked]: Math.max(1, Math.min(27, bankedOf(bestBanked))) }, batch: "cooking", why: "cooks its banked catch, a bag at a time" };
        }
    }
    const backToFishing = style === "batch" && draining && !bestBanked && !raw.length ? { batch: "fishing" } : {};
    if (style === "batch" && draining && raw.length && !full) {
        const canCook = Cooking.cookable(raw, cookLevel);
        if (canCook.length) return { do: "cook", raw: canCook.map(f => f.raw), products: canCook.map(f => f.cooked), why: "cooks its banked catch" };
    }
    if ((full && (raw.length || cooked.length)) || putAway) {
        // Cook first if this character cooks its catch and can cook some of it (Cooking.wantsToCook: different people, different choices);
        // a batch cook that is still fishing banks the raw load instead, to cook later.
        const canCook = Cooking.cookable(raw, cookLevel);
        const banksRaw = style === "batch" && !draining && rules.bank;
        if (banksRaw && raw.length) return { do: "bank", items: [...raw, ...cooked], keepers: [], why: "banks the raw catch to cook later" };
        if (!putAway && canCook.length && pref.cook && !forCoins) return { do: "cook", raw: canCook.map(f => f.raw), products: canCook.map(f => f.cooked), why: pref.why };
        const items = [...raw, ...cooked];
        // Fishing to earn the coins for a tool it cannot otherwise get (forCoins): it sells the load, whatever its habit.
        let how = forCoins ? "sell" : rules.whenFull === "bank" && !rules.bank ? "sell" : rules.whenFull;
        const shops = shopFor("Small fishing net", FISHING.at(-1));
        // Nowhere to sell and nowhere to keep it (an Ultimate far from a shop): make room by dropping the catch, as such a player would.
        if (how === "sell" && !shops?.keepers?.length) how = rules.bank ? "bank" : "drop";
        // A catch a skill it is keen on uses (a cook's raw fish) or a quest needs is kept, not sold (Account.splitFull); earning coins sells all.
        const split = forCoins ? { how, items, why: null } : Account.splitFull(items, how, keep, rules);
        if (split.how === "keep") return { do: "idle", keep: true, why: split.why };
        return { do: split.how, items: split.items, keepers: split.how === "sell" ? shops?.keepers ?? [] : [], why: rules.mode + "/" + rules.build + (split.why ? "; " + split.why : "") };
    }
    if (!options.length) return { do: "idle", why: "no usable fishing spot for the available methods" };
    for (const m of options) {
        if (!m.missing.length) {
            return { do: "fish", method: m.name, tools: m.tools, option: m.option, spot: m.spot, level, minLevel: m.min, catches: m.catches, ...(m.row ? { spotTool: m.spotTool, asked: true, ...(m.npcIds ? { npcIds: m.npcIds } : {}), ...(m.wear ? { wear: m.wear } : {}) } : {}), whenFull: rules.whenFull, ...backToFishing };
        }
        // A better method than what can be done now: buy its tools only from money above the emergency reserve, judged by the known price.
        const held = options.some(o => o !== m && !o.missing.length);
        // Everything it lacks for this method is in its own bank: take it out (free), whether or not something lesser is at hand.
        if (rules.bank && m.missing.length && m.banked.length === m.missing.length) {
            return { do: "withdraw", from: "bank", items: m.banked, ...(m.row && m.consumes ? { amounts: Object.fromEntries(m.banked.map(t => [t, m.consumes[t] ? 100 : 1])) } : {}), forMethod: m.name, upgrade: held };
        }
        if (held) {
            // The tools of the skill it trains are worth the savings down to the last 100 coins (the reserve is up to 600: a thrifty fisher
            // with 400 never bought a 5-coin rod).
            const t = m.missing[0], spend = upgradeSpend(m, Math.max(poss.coins.spendable, (poss.coins.carried ?? 0) + (poss.coins.banked ?? 0) - Math.min(100, poss.coins.emergency ?? 0)), n => priceOf?.(ITEM_ID[n])?.buy ?? null);
            if (spend && !failed(t)) {
                const buy = shopFor(t, m, spend.amounts[t]);
                if (buy) return { ...buy, upgrade: true, estimate: spend.cost };
            }
        }
    }
    // Nothing held can be fished with. A group's shared storage comes first: the tool is already the group's, so take it rather than
    // buy or fetch one (the bank's Group Storage, as a player opens it). Only when the player can make that trip (`groupStorage`): planned
    // without it, the step was refused twice and the whole activity given up, with the tool for sale round the corner.
    if (rules.sharedBank && groupStorage) {
        for (const m of [...options].reverse()) {
            const tool = m.missing.find(t => poss.inShared?.(t));
            if (tool) return { do: "withdraw", from: "group storage", item: tool, forMethod: m.name };
        }
    }
    // Then get the tool for the best method that has a way to be got.
    if (!acquire) return { do: "idle", why: "economy package unavailable: no way to obtain a tool" };
    for (const m of [...options].reverse()) {
        const tool = m.missing[0];
        // Not a tool it lately failed to buy (no keeper it could reach, a price it could not pay; buyFailed, 30 minutes): seen live,
        // LpAlkh 2060 chose the same unreachable Small fishing net 76 times in 5 minutes and idled each time.
        const blocked = failed(tool);
        const amount = m.consumes?.[tool] ? m.consumes[tool] * 10 : 1;
        // A failed purchase never removes a free spawn or a different fishing method.
        const step = toolStep({ tool, id: idOf(tool), amount, forMethod: m.name, poss,
            rules: routesLeft(rules, tool, failed),
            acquire, persona, obtain, places, now, here });
        if (blocked && !step && (poss.coins.carried ?? 0) + (poss.coins.banked ?? 0) > 0) {
            const plan = acquire.plan(idOf(tool), tool, { coins: poss.coins.spendable, persona, owned: false, obtain });
            const shops = [plan.route, ...(plan.alternatives ?? [])].filter(r => r?.via === "shop" && rules.routes(r));
            const primary = shops[0]?.keepers ?? [];
            const keepers = alternativeShops(tool, primary, shops.slice(1).flatMap(r => r.keepers ?? []));
            if (keepers.length && rules.routes({ via: "shop", keepers })) return { do: "buy", item: tool, amount, via: "shop", keepers, forMethod: m.name };
        }
        if (step) return step;
    }
    return { do: "idle", why: "missing fishing supplies: " + [...new Set(options.flatMap(m => m.missing))].join(", ") };
}
// How to get one tool the character lacks, by the routes the economy package knows, filtered by the account's rules: a free spawn
// nearby (not in the Wilderness, not underground, not remembered as empty), a shop when it carries coins, the Exchange (disabled).
// Shared by every gathering activity. Returns a step or null.
// skipShop: no keeper it can reach sells it (session.unreachable): the next way, the Exchange for a quest item a player with coins buys there
// (audit 2026-12-22, owner: "why are bots not trying to buy the tradable version off the g.e if they have the cash": 3 bots idled on
// "no keeper it can reach sells Bucket of milk").
// shopTiles(keepers): how far the nearest of them is, when the map says. A quest item's shop past QUEST_WALK comes after a free spawn near by
// and after the Exchange it can pay (seen live: 14 of 120 walked seven minutes to Rellekka for an egg, past the farm next door).
const QUEST_WALK = 250;
// buyNow(): the Exchange step for a quest item that is small change to it (Supplies.questBuy). A quest item with a spawn it lately found empty is
// bought, near by or there, before another spawn is tried or waited at.
function toolStep({ tool, id, amount = 1, forMethod, poss, rules, acquire, persona, obtain, places = {}, now = 0, here, skipShop = false, shopTiles = () => null, buyNow = () => null }) {
    if (!acquire || id == null) return null;
    const plan = acquire.plan(id, tool, { coins: poss.coins.spendable, persona, owned: false, obtain });
    let farShop = null, lying = null; // `lying`: the spawn to try when it cannot buy a quest item another spawn did not have
    let further = null; // the nearest spawn past that walk, when no other way gives it: the route planner says whether it can be reached
    for (const route of [plan.route, ...(plan.alternatives ?? [])].filter(r => r && rules.routes(r))) {
        // A bank that was never opened may hold the tool: pay only a trivial price for it then; a free ground spawn costs nothing to try.
        if (route.via !== "spawn" && poss.bankSource === "unknown" && (route.price ?? 0) > 100) continue;
        if (route.via === "spawn") {
            const at = s => Places.key("spawn", s[0], s[1]);
            // A quest item lying free is worth a longer walk than earning coins to buy it (seen live: bud at Draynor, 126 and 136
            // tiles from the egg spawns, took surplus out of the bank to sell for an egg's price). A gathering tool's far spawn comes after the shops (below).
            const free = (route.at ?? []).filter(s => !s[3] && !wild(s) && s[2] === 0 && !Places.avoid(places, at(s), now));
            const reach = forMethod === "questing" ? Math.max(QUEST_WALK, rules.maxSpawnWalk ?? 0) : rules.maxSpawnWalk;
            const spots = free.filter(s => dist(s, here) <= reach);
            const emptied = forMethod === "questing" && (route.at ?? []).some(s => dist(s, here) <= reach && Places.avoid(places, at(s), now));
            const nearest = spots.sort((a, b) => Places.rank(places, at(a), now) - Places.rank(places, at(b), now) || dist(a, here) - dist(b, here))[0];
            const fetch = nearest && { do: "fetch", item: tool, via: "spawn", tile: { x: nearest[0], y: nearest[1], z: nearest[2] ?? 0 }, forMethod };
            if (fetch && !emptied) return fetch;
            lying ??= fetch;
            // Every spawn near was found empty lately (others took it): wait at the nearest for it to come back, as a player would,
            // rather than give up; one marked unreliable stays avoided.
            // Waiting has a limit: three empty visits in a row and it looks for another way (live: a bot waited at an empty pickaxe spawn 8 times).
            const waitable = (route.at ?? []).filter(s => !s[3] && !wild(s) && s[2] === 0 && dist(s, here) <= reach && Places.status(places, at(s), now) === "recently-empty" && Places.streak(places, at(s)) < Places.UNRELIABLE_AFTER)
                .sort((a, b) => dist(a, here) - dist(b, here))[0];
            if (waitable && !spots.length) {
                const wait = { do: "fetch", item: tool, via: "spawn", tile: { x: waitable[0], y: waitable[1], z: waitable[2] ?? 0 }, forMethod, wait: true };
                if (!emptied) return wait;
                lying ??= wait;
            }
            further ??= free.sort((a, b) => dist(a, here) - dist(b, here))[0] ?? null;
        } else if (route.via === "shop" && !skipShop && route.keepers?.length && (poss.coins.carried ?? 0) + (poss.coins.banked ?? 0) > 0) {
            const buy = { do: "buy", item: tool, amount, via: "shop", keepers: route.keepers, forMethod };
            if (!(forMethod === "questing" ? (shopTiles(route.keepers) ?? 0) > QUEST_WALK : acquire.tooFar?.(route.keepers))) return buy;
            farShop ??= buy;
        } else if (route.via === "ge") {
            if (lying || (route.guide && forMethod === "questing")) continue; // small change to it, or not at all: Supplies.questBuy
            if (farShop && (route.price ?? 0) > poss.coins.spendable) continue;
            // Open for anything (the owner's call, 2026-12-23); `rules.routes` is the one place that shuts it (Account: `exchange`).
            if (forMethod !== "questing" && (route.price ?? 0) * amount > poss.coins.spendable) continue;
            return { do: "buy", item: tool, ...(amount > 1 ? { amount } : {}), via: "ge", price: route.price ?? null, ...(route.guide ? { guide: true } : {}), forMethod, implemented: true };
        }
    }
    if (lying) return buyNow() ?? lying;
    return farShop ?? (further && { do: "fetch", item: tool, via: "spawn", tile: { x: further[0], y: further[1], z: further[2] ?? 0 }, forMethod });
}
/** `step` (toolStep's), or what `shop()` finds where the economy knows no way but the Exchange's guide price: a shop the game lists. */
const shopFirst = (step, shop, tooFar = () => false) => {
    if (step && !step.guide) return step;
    const listed = shop();
    return listed && !(step && tooFar?.(listed.keepers ?? [])) ? listed : step;
};
/** A shop farther than a quest walk and farther than the Exchange (`tiles`, `exchange`: how far each is): not for a tool the Exchange sells. */
const pastExchange = (tiles, exchange) => (tiles ?? 0) > QUEST_WALK && tiles > exchange;
/** The account's rules for getting `name`: with a shop's sale failed lately only what lies on the ground and the Exchange, unless that failed too (`failed(name, "ge")`). */
const routesLeft = (rules, name, failed = () => false) => (failed(name) ? { ...rules, routes: r => (r.via === "spawn" || (r.via === "ge" && !failed(name, "ge"))) && rules.routes(r) } : rules);
const wild = s => s[0] >= 2944 && s[0] <= 3392 && s[1] >= 3520 && s[1] < 3980;
const dist = (s, here) => here ? Math.abs(s[0] - here.x) + Math.abs(s[1] - here.y) : 0;

// The shop prices it could not pay, by item, after a buy step: "cannot afford N" (the open shop's price) is remembered, a purchase forgets it.
function unaffordableAfter(prev = {}, step, result, now = Date.now(), verdict = null) {
    if (step?.do !== "buy" || !step.item || result?.supplierDenied) return prev ?? {};
    const key = String(step.item).toLowerCase(), m = /cannot afford (\d+)/.exec(result?.shop ?? "");
    const { [key]: _, ...rest } = prev ?? {};
    // A shop no keeper of which it could reach (an ogre's bow sold behind a quest) counts as one it cannot buy from: unreachable.
    if (/no keeper it can reach/.test(result?.shop ?? "")) return { ...rest, [key]: { price: null, unreachable: true, at: now } };
    // A buy that failed with no price to wait for (the shop did not open, the Exchange is not for this, nothing bought) is not tried
    // again for a while either (buyFailed: 30 minutes; seen live: LpAlkh 2060 "did not open" and LpAlkh 9522 "Grand Exchange
    // buying is disabled outside quests", 100 steps each in 5 minutes for a diary task's axe).
    // Failing again (a Grand Exchange offer nobody filled, again) counts up: the wait doubles each time (buyFailed, up to 8 hours;
    // seen live: 30 of 36 Exchange offers went unfilled, each retried 30 minutes later).
    if (!m && !result?.bought && ["FAILED", "UNSUPPORTED"].includes(verdict?.status)) return { ...rest, [key]: { price: null, unreachable: true, ...(step.via === "ge" ? { via: "ge" } : {}), at: now, n: (prev?.[key]?.unreachable ? prev[key].n ?? 1 : 0) + 1 } };
    return m ? { ...rest, [key]: { price: Number(m[1]), at: now } } : result?.bought ? rest : prev ?? {};
}

/** How long a failed buy is not tried again: 30 minutes, doubled for each failure in a row (`n`), at most 8 hours. */
const failedFor = e => Math.min(8 * 60, 30 * 2 ** Math.max(0, (e?.n ?? 1) - 1)) * 60000;

// An errand for coins: what it withdrew to sell is remembered (lower-case names) until it sells or 20 minutes pass.
const SELLING_MS = 20 * 60000;
function sellingAfter(selling, step, now) {
    if (step?.do === "withdraw" && step.forMethod === "coins" && step.items?.length) return { items: step.items.map(x => String(x).toLowerCase()), at: now };
    if (step?.do === "sell") return null;
    return selling && now - (selling.at ?? 0) < SELLING_MS ? selling : null;
}
// Home Teleport's cooldown, read from the game's refusal ("You need to wait another 14 minutes to cast this spell."), until it ends;
// cleared once a cast teleports (seen live: Rosaline, stuck on Draynor's roofs, cast it 18 times in a row while it cooled down).
function homeCooldownAfter(until, step, result, now) {
    if (step?.do === "home") {
        const m = /wait another (\d+) minutes?/i.exec(String(result?.home ?? ""));
        if (m) return now + Number(m[1]) * 60000;
        if (result?.home === "teleported" && !step.spell) return null;
    }
    return until && until > now ? until : null;
}
// A home step while Home Teleport cools down (homeCooldownAfter's `until`): it waits a minute and looks again, as a player does,
// instead of casting into the same refusal; any home step, wherever it was chosen (audit 2026-12-22: a silent instance's).
// With the runes for a town's teleport (`casts(name)`, the SDK's canCast) it casts that instead.
const TOWNS = ["Varrock Teleport", "Lumbridge Teleport", "Falador Teleport", "Camelot Teleport", "Ardougne Teleport"];
function homeOrWait(step, until, now, casts = () => false) {
    if (step?.do !== "home" || !((until ?? 0) > now)) return step;
    const spell = TOWNS.find(n => { try { return casts(n); } catch { return false; } });
    if (spell) return { ...step, spell, why: "casts " + spell + ": " + step.why };
    return { do: "wait", ticks: 100, why: "Home Teleport is cooling down (" + Math.ceil((until - now) / 60000) + " minutes left): " + step.why };
}
const sellingNow = (selling, now) => new Set(selling && now - (selling.at ?? 0) < SELLING_MS ? selling.items ?? [] : []);

// The items its trips need (a Shantay pass, waterskins): `{ [lower name]: { name, amount, at } }`. Added from a step's `travelItems`,
// kept TRAVEL_KEEP so it buys them before going back, and forgotten once it carries them or the memory is old.
const TRAVEL_KEEP = 2 * 3600 * 1000;
function travelItemsAfter(prev, step, now, carried = () => 0) {
    const out = {};
    for (const [k, e] of Object.entries(prev ?? {})) if (now - (e.at ?? 0) < TRAVEL_KEEP && carried(e.name) < e.amount) out[k] = e;
    for (const e of step?.travelItems ?? []) if (e?.name && carried(e.name) < (e.amount ?? 1)) out[String(e.name).toLowerCase()] = { name: e.name, amount: e.amount ?? 1, at: now };
    return out;
}
// What a way asked for stays in the bag for an hour, carried or not: travelItemsAfter forgets it once carried, and room for food took it to the
// bank again (aq3, 26 Dec: Rag and Bone Man II's waterskins). `{ [lower name]: { amount, at } }`; coins are the purse's.
const WAY_KEPT = 3600 * 1000;
function wayKeptAfter(prev, step, now) {
    const out = Object.fromEntries(Object.entries(prev ?? {}).filter(([, e]) => now - e.at < WAY_KEPT));
    for (const e of step?.travelItems ?? []) if (e?.name && !/^coins$/i.test(e.name)) out[String(e.name).toLowerCase()] = { amount: e.amount ?? 1, at: now };
    return out;
}
/** Those as Inventory's quest items (lower-case name -> how many); one with doses, whatever is left in it. */
const wayKept = (life, now) => new Map(Object.entries(life?.wayKept ?? {}).filter(([, e]) => now - e.at < WAY_KEPT).flatMap(([name, e]) =>
    /\(4\)$/.test(name) ? [4, 3, 2, 1].map(n => [name.replace("(4)", "(" + n + ")"), e.amount]) : [[name, e.amount]]));
const TRIP_STEPS = new Set(["gather", "fish", "fight", "walk", "idle"]);
/** What it buys before it goes back: whatever is short before work; before a quest's step only water, and once there is none left to drink. */
function tripWant(memory, step, inv = [], buyFailed = () => false) {
    const held = e => inv.filter(i => i.name === e.name).reduce((n, i) => n + (i.amount ?? 1), 0), dry = !inv.some(i => /^waterskin\([1-4]\)$/i.test(i.name));
    const quest = /^qh-/.test(step?.do ?? "");
    if (!TRIP_STEPS.has(step?.do) && !quest) return null;
    return Object.values(memory ?? {}).find(e => held(e) < e.amount && (!quest || (/^waterskin/i.test(e.name) && dry)) && !buyFailed(e.name)) ?? null;
}
/** That thing `want`: out of its bank when it lies there, else as `buy()` says it is bought; null for any other way. */
function tripStep(want, { banked = () => 0, buy = () => null, carried = [] } = {}) {
    if (!want) return null;
    const empty = "Waterskin(0)";
    if (/^waterskin/i.test(want.name) && carried.includes(empty)) return { do: "drop", items: [empty], why: "its empty waterskins, before it gets full ones" };
    const amount = want.amount ?? 1, why = "needs " + (amount > 1 ? amount + " " : "a ") + want.name + " for the way";
    if (banked(want.name) >= amount) return { do: "withdraw", from: "bank", items: [want.name], amounts: { [want.name]: amount }, forMethod: "travel", why };
    const step = buy();
    return step?.do === "buy" ? { ...step, amount, why } : null;
}
// The boat fares its places of work cost (`life.fares`: { x, y, amount, at }): asked for by a walk, taken out of the bank before the next one.
const FARE_NEAR = 64, FARE_THERE = 150, FARE_MOST = 6, FARE_SHARE = 3;
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
/** The fare a refused walk to `area` asks for, when coins are all it lacks and they are no more than a third of its money; else null. */
function fareAsked(walk, area, { carried = 0, banked = 0 } = {}) {
    const needs = / needs: (.*)$/.exec(String(walk ?? ""))?.[1] ?? / is a charter ship to (.*?\)):/.exec(String(walk ?? ""))?.[1], groups = [...String(needs ?? "").replace(/ \(in bank\)/g, "").matchAll(/\(([^()]*)\)/g)].map(m => /^(?:items )?COINS=(\d+)$/.exec(m[1].trim()));
    if (!area || !groups.length || groups.some(g => !g)) return null;
    const amount = groups.reduce((n, g) => n + Number(g[1]), 0);
    return amount * FARE_SHARE <= carried + banked ? { x: area.x, y: area.y, amount } : null;
}
const faresAfter = (prev, fare, now) => [...(fare ? [{ ...fare, at: now }] : []), ...(prev ?? []).filter(f => now - (f.at ?? 0) < TRAVEL_KEEP && !(fare && apart(f, fare) <= FARE_NEAR))].slice(0, FARE_MOST);
/** A step at a place that costs a fare, set off for from afar: the fare there and back out of the bank first, and kept in the bag (`step.fare`, Questing.purseFor). */
function withFare(step, fares, { here, carried = 0, banked = 0, now = 0 } = {}) {
    if (!step?.area || !here || apart(step.area, here) <= FARE_THERE || ["withdraw", "bank", "buy", "sell"].includes(step.do)) return step;
    const fare = (fares ?? []).find(f => now - (f.at ?? 0) < TRAVEL_KEEP && apart(f, step.area) <= FARE_NEAR);
    if (!fare) return step;
    const both = fare.amount * 2;
    if (carried >= fare.amount) return { ...step, fare: both };
    return carried + banked < fare.amount ? step : { do: "withdraw", from: "bank", items: ["Coins"], amounts: { Coins: Math.min(banked, both - carried) }, fare: both, forMethod: step.forMethod ?? null, why: "takes the boat fare out of the bank" };
}
// No bank or shop in reach (`life.stranded`, when it found that out). It holds for ten minutes: the character moves on, and a mark that
// stayed kept a boat fare in the bank for good (seen live). A bank that opened, or the teleport home, ends it at once.
const STRANDED_FOR = 10 * 60000;
// It is about where it stood then (`life.strandedFrom`): over STRANDED_REACH tiles away, or on another map, it holds no more.
const STRANDED_REACH = 100;
const strandedNow = (life, now, here = null) => {
    if (!life?.stranded || now - life.stranded >= STRANDED_FOR) return false;
    const from = life.strandedFrom;
    return !from || !here || Math.max(Math.abs(from.x - here.x), Math.abs(from.y - here.y)) <= STRANDED_REACH;
};
// Errands whose way was refused for its dangers, from one region (`life.hemmed`): HEMMED_AT of them and Home Teleport is the way out. An
// opened bank does not clear it: there is one inside too (af1, 27 Dec: a level 3 at the Gnome Stronghold, a bear on every way out).
const HEMMED_AT = 3, HEMMED_REACH = 100, HEMMED_FOR = 30 * 60000;
const hemmedHere = (mark, here) => Math.max(Math.abs(mark.x - here.x), Math.abs(mark.y - here.y)) <= HEMMED_REACH;
function hemmedAfter(prev, result, here, now) {
    if (result?.step?.do === "home" && result.home === "teleported") return null;
    if (!here) return prev ?? null;
    const same = prev && now - prev.at < HEMMED_FOR && hemmedHere(prev, here) ? prev : null;
    if (!/^failed: danger (?:there|on the way)/.test(String(result?.walk ?? "")) || result.step?.quest) return same;
    return { x: same?.x ?? here.x, y: same?.y ?? here.y, n: (same?.n ?? 0) + 1, at: now, does: [...new Set([...(same?.does ?? []), result.step?.do])] };
}
/** Whether `step` is one of the errands it cannot get to from in here, and the spell can be cast. */
const hemmedNow = (life, step, here, now) => Boolean(life?.hemmed?.n >= HEMMED_AT && here && !step?.quest && life.hemmed.does.includes(step?.do)
    && now - life.hemmed.at < HEMMED_FOR && hemmedHere(life.hemmed, here) && !((life.homeCooldown ?? 0) > now));
// A flee that found no route out of where it stands (`life.penned`): for two minutes, there, it does what it came for instead.
const PENNED_FOR = 2 * 60000, PENNED_REACH = 5;
const pennedNow = (life, now, here = null) => Boolean(life?.penned && !life.penned.once && here && now - life.penned.at < PENNED_FOR && (life.penned.z ?? 0) === (here.z ?? 0)
    && Math.max(Math.abs(life.penned.x - here.x), Math.abs(life.penned.y - here.y)) <= PENNED_REACH);
// So does one that ran twice (`once`: the first time) and is where it was, still attacked.
const pennedAfter = (prev, step, here, now) => {
    if (step?.step?.do !== "flee") return prev ?? null;
    const at = here && { x: here.x, y: here.y, z: here.z ?? 0, at: now }, same = here && prev && (prev.z ?? 0) === (here.z ?? 0) && Math.max(Math.abs(prev.x - here.x), Math.abs(prev.y - here.y)) <= PENNED_REACH;
    if (!at) return null;
    if (/^failed: No route from/.test(String(step.walk ?? ""))) return at;
    return step.safe === false ? same && now - prev.at < PENNED_FOR ? at : { ...at, once: true } : null;
};
/** An errand (a withdrawal, a purchase) that failed `fails` times under the ground: no bank or shop is going to turn up down there. */
const BELOW_TRIES = 3, COPIES_X = 6400;
const nothingBelow = (step, here, fails) => ["withdraw", "bank", "buy", "qh-get"].includes(step?.do) && here?.y >= 6400 && here.x < COPIES_X && fails >= BELOW_TRIES;
/** Far from Lumbridge, where Home Teleport lands. Under the ground too, but not out of a quest's own copy, nor on its errand (nothingBelow counts those). */
const away = (here, step = null) => Math.max(Math.abs(here.x - 3222), Math.abs(here.y - 3218)) > 120 && (here.y < 9000 || (here.x < COPIES_X && !step?.quest));
const strandedFromAfter = (prev, step, here) => step?.stranded ? step.from ?? here ?? null : prev ?? null;
const strandedAfter = (prev, step, now) => step?.stranded ? now : step?.bankOpened || step?.step?.do === "home" || (step?.step?.over && step.sceneOver) ? null : prev ?? null;

// "No bank found yet" from one spot, or no way to the one it set off for (each time another): after BANK_MISSES of them it is closed in there.
const BANK_MISSES = 3, SAME_SPOT = 8;
const bankMissAfter = (prev, result) => {
    if (result?.bankOpened || result?.step?.do === "home") return null;
    if (!(/^no bank found yet/.test(result?.bank ?? "") || (result?.bankAt && /^failed: No route from/.test(result.walk ?? ""))) || !result.from) return prev ?? null;
    const { x, y } = result.from, same = prev && Math.max(Math.abs(prev.x - x), Math.abs(prev.y - y)) <= SAME_SPOT;
    return { x: same ? prev.x : x, y: same ? prev.y : y, n: (same ? prev.n : 0) + 1 };
};
const bankMissed = miss => (miss?.n ?? 0) >= BANK_MISSES;

// Energy enough to be worth running on (the game switches run off when it is spent, and leaves it off).
const RUN_FROM = 20;
/** The run orb clicked on again before a step, as a player does: a click across a room goes at the setting, unlike a long walk, which asks for it. */
function runOn(sdk) {
    try { const me = sdk.client.read.self(); if (sdk.client.read.running(me) === false && sdk.client.read.runEnergy(me) >= RUN_FROM) sdk.client.write.setRun(true); } catch { /* an SDK that does not say */ }
}

module.exports = { away, wayKeptAfter, wayKept, hemmedAfter, hemmedNow, tripWant, tripStep, pennedNow, pennedAfter, fareAsked, faresAfter, withFare, rowMethod, nothingBelow, runOn, routesLeft, shopFirst, pastExchange, bankMissAfter, bankMissed, strandedNow, strandedAfter, strandedFromAfter, travelItemsAfter, TRAVEL_KEEP, failedFor, upgradeSpend, sellingAfter, homeCooldownAfter, homeOrWait, TOWNS, sellingNow, FISHING, ITEM_ID, methods, afterCatch, next, toolStep, unaffordableAfter };
