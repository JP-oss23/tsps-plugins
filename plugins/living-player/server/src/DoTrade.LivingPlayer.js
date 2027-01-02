"use strict";

// Steps that move goods and coins: the Grand Exchange, shops and the bank.
const Exchange = require("./Exchange.LivingPlayer");
const { reserve } = require("./Supplies.LivingPlayer");
const { possessions, remember } = require("./Possessions.LivingPlayer");
const Selling = require("./Selling.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const Activity = require("./Activity.LivingPlayer");
const { bagItems, coinsHeld } = require("./Bag.LivingPlayer");
const World = require("./World.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const Food = require("./Food.LivingPlayer");
const Inventory = require("./Inventory.LivingPlayer");
const Questing = require("./Questing.LivingPlayer");
const Life = require("./Life.LivingPlayer");
const { EXCHANGE_AT, byRoute, nearestKeepers, WILD, worthTheWalk, furtherKeepers } = require("./Nearest.LivingPlayer");
const { lastSerial, shelfCheck } = require("./Reaching.LivingPlayer");

/** `step.do === "buy" && step.via === "ge" && step.implemented` */
async function doExchangeBuy(during) {
    const { actions, sdk, result, policy, persona, life, membersWorld, step, world, buyGuide, danger, walkMs, walkTile } = during;
    // A quest item off the Grand Exchange: walk to it, place a buy offer a little over the stored quote, wait for it, collect it.
    const GE = EXCHANGE_AT;
    result.walk = await walkTile(GE, 6, walkMs(GE));
    if (result.walk === "ok" && !danger.flee) {
        // Tracked by its slot and item; a pending offer for the item is reconciled first; the reserve is never spent (Exchange).
        // Bid from the Exchange's own guide when it is higher than the quote: a bid under the guide may never fill (GrandExchange.plugin.js
        // fillDelayMs; seen live: Stress 2 bid 136 for an Iron longsword, cancelled unfilled each time).
        const ge = await Exchange.buy({ sdk, actions, item: step.item, quantity: step.amount ?? 1, quote: Math.max(step.price ?? 0, buyGuide(world.itemId(step.item)) ?? 0) || step.price, carried: coinsHeld(sdk), reserve: reserve({ persona }).coins, budget: step.budget ?? null, members: membersWorld(), ages: life?.offers, maxAgeMs: Exchange.offerAge(persona) });
        result.offer = ge.why;
        result.ge = { slot: ge.slot, price: ge.price, got: ge.got, ...(ge.shown ? { shown: ge.shown } : {}), ...(ge.reconciled ? { reconciled: true } : {}), ...(ge.cancelled ? { cancelled: true } : {}) };
        result.bought = ge.bought || Boolean(ge.banked);
        if (!result.bought) result.shop = ge.why;
        await actions.closeInterface?.();
        // Sent to the bank by the exchange, for a full bag: looked at there, so it knows of it.
        if (ge.banked && policy.bank !== false && (await actions.openBank({}))?.success) {
            await sdk.client.actions.waitForTicks(1);
            result.bankSnapshot = remember(possessions({ bankOpen: true, bank: sdk.client.read.getBankItems() }), sdk.client.queries.worldCycle?.());
            await actions.closeBank();
        }
    }
}

/** `step.do === "ge-sell"` */
async function doExchangeSell(during) {
    const { actions, now, result, persona, life, membersWorld, step, sdk, world, economy, poss, policy, danger, walkMs, walkTile } = during;
    // A haul sold on the Grand Exchange (Gathering.haulEnd): at the exchange, its banked load taken out as notes from a banker there,
    // one offer per item, a little under the quote; an offer not filled yet is left out and collected next time (Exchange.sell).
    const GE = EXCHANGE_AT;
    result.walk = await walkTile(GE, 6, walkMs(GE));
    if (result.walk === "ok" && !danger.flee) {
        const esc = n => String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // The bank looked at here, at the exchange: what it holds now of each item, not the last look (a player checks before selling).
        if (policy.bank !== false && step.items.some(n => (poss.holds?.(n)?.banked ?? 0) > 0 || step.stockTrip)) {
            const opened = sdk.client.read.isBankOpen() ? { success: true } : await actions.openBank({});
            if (opened?.success) {
                await sdk.client.actions.waitForTicks(1);
                const inBank = n => (sdk.client.read.getBankItems?.() ?? []).filter(i => String(i?.name ?? "").toLowerCase() === String(n).toLowerCase()).reduce((t, i) => t + (i.amount ?? i.count ?? 1), 0); // bank entries carry count (seen live: Mid 5 sold one swordfish a trip, 18 trips)
                result.withdrew = [];
                for (const n of step.items) { const c = inBank(n); if (c > 0) { await actions.withdrawItem(new RegExp("^" + esc(n) + "$", "i"), c, { asNote: true }); result.withdrew.push(c + " " + n); } }
                result.bankSnapshot = remember(possessions({ bankOpen: true, bank: sdk.client.read.getBankItems() }), sdk.client.queries.worldCycle?.());
            } else result.withdrew = "the bank did not open";
            await actions.closeBank();
        }
        const quote = name => { const id = world.itemId(name); const p = id != null ? economy?.acquire?.plan?.(id, name, { coins: 1e9, persona, owned: false }) : null;
            return (p ? [p.route, ...(p.alternatives ?? [])] : []).find(r => r?.via === "ge")?.price ?? null; };
        // Every offer up at once, waited on together (Exchange.sellAll), at its own style's price, never under its floor (Selling).
        const asks = step.asks ?? Object.fromEntries(step.items.map(n => { const q = quote(n); return [n, q ? Selling.ask({ quote: q, value: world.shopValue(world.itemId(n)) ?? 0 }, Selling.style(persona)) : null]; }));
        const all = await Exchange.sellAll({ sdk, actions, items: step.items.map(n => ({ item: n, price: asks[n] ?? null })), waitTicks: step.waitTicks ?? Selling.style(persona).waitTicks, members: membersWorld(), ages: life?.offers, maxAgeMs: Exchange.offerAge(persona) });
        result.sold = all.sold; result.coins = all.coins; result.pending = all.pending;
        result.offers = all.why ? [all.why] : all.results.map(r => r.item + ": " + r.why);
        // An offer the exchange would not take (untradeable, refused) is left out of its stock for a while (Places, as a refused shop sale).
        result.unsold = all.results.filter(r => !r.sold && !r.pending && /no answer|not placed|no price known|carries no/.test(r.why ?? "")).map(r => r.item);
        for (const n of result.unsold) during.places = Places.note(during.places, Places.key("sell", 0, 0, n), false, now);
        // An offer left on the Exchange holds its slot: not offered again until a later look (a player waits for it rather than filling every slot with onions).
        for (const r of all.results.filter(r => r.pending)) during.places = Places.note(during.places, Places.key("sell", 0, 0, r.item), false, now);
        await actions.closeInterface?.();
    }
}

/** `step.do === "buy" && step.via === "shop"` */
async function doShopBuy(during) {
    const { result, sdk, actions, now, step, here, walkMs, walkTile, ctx, policy, plan } = during;
    // Nearest keeper of a shop that stocks it; the price is read from the open shop (the player-visible truth) before buying.
    // Only keepers the travel planner reaches with what it has (a shop past a grapple or an unpaid toll is not tried), as for selling.
    const keepers = await byRoute(plan, nearestKeepers(sdk, step.keepers, here, during.places, now, step.item, policy.wilderness).map(e => ({ ...e, x: e.at.x, y: e.at.y, z: e.at.z })), coinsHeld(sdk));
    result.keepers = keepers.map(k => k.keeper + "@" + k.at.x + "," + k.at.y);
    if (!keepers.length) { result.shop = "no keeper it can reach"; if (step.keepers?.length && Math.max(Math.abs(here.x - 3222), Math.abs(here.y - 3218)) > 120) result.stranded = true; }
    for (const { keeper, at, k } of keepers) {
        result.keeper = keeper;
        ctx.log?.(JSON.stringify({ going: { to: keeper, at: at.x + "," + at.y + "," + (at.z ?? 0), for: "buy " + step.item } }));
        const beforeShop = lastSerial(sdk);
        result.walk = await walkTile({ x: at.x, y: at.y, z: at.z ?? here.z ?? 0 }, 2, walkMs({ x: at.x, y: at.y, z: at.z ?? here.z ?? 0 }));
        const ranged = Places.guildDenial(sdk.client.read.getChat?.({ limit: 20 }) ?? [], beforeShop);
        if (ranged) {
            const gate = Places.guildKey(at);
            during.places = Places.note(during.places, gate, false, now);
            during.places[gate] = { ...during.places[gate], ranged };
            result.supplierDenied = true;
            result.shop = "needs Ranged " + ranged;
            continue;
        }
        if (result.walk !== "ok") { during.places = Places.keeperPast(Places.note(during.places, k, false, now), keeper, at, result.walk, now); continue; }
        const opened = await actions.openShop(Activity.exactly(keeper));
        during.places = Places.keeperSeen(during.places, keeper, at, opened, now);
        const shop = sdk.client.read.getShop();
        const { stock, why: shelf, remember: against } = shelfCheck({ opened: opened?.success, shop, item: step.item });
        // Listed but sold out (others bought it): the same as not stocked here for now; the next keeper is tried.
        // Only what the open shop showed is remembered against it: a shop that did not open (the walk fell short, the run ended)
        // says nothing about its stock (live: bud marked the Lumbridge store "no bucket" with three on the shelf).
        // Not on the open shop's list: out for long (Places.never); sold out restocks (a short memory). Reached but not opened ("I
        // can't reach that!" behind a counter, a keeper that trades only after a quest): that keeper, for this item, is not tried again
        // for a while either (seen live: a bot, Mid 4 and Mid 9 walked back to the same closed keepers).
        if (!stock) {
            result.shop = shelf ?? "did not open";
            if (against) during.places = against === "never" ? Places.never(during.places, k, now) : Places.note(during.places, k, false, now);
            else if (result.walk === "ok") { during.places = Places.note(during.places, k, false, now); result.closedKeeper = (result.closedKeeper ?? []).concat(keeper + "@" + at.x + "," + at.y + ": " + String(opened?.message ?? opened?.reason ?? "").slice(0, 50)); }
            if (shop) await actions.closeShop(); continue;
        }
        result.price = stock.price;
        const coins = bagItems(sdk).filter(item => /^coins$/i.test(item.name)).reduce((n, item) => n + (item.amount ?? item.count ?? 0), 0);
        if (coins < stock.price) { result.shop = "cannot afford " + stock.price; await actions.closeShop(); continue; }
        const amount = Math.min(step.amount ?? 1, Math.floor(coins / Math.max(1, stock.price)));
        const { reply: bought, gained } = await Activity.received(sdk, stock.name, () => actions.buyFromShop(stock, amount));
        result.purchased = gained;
        result.bought = gained > 0;
        if (!gained) result.shop = bought?.message ?? "purchase left inventory unchanged";
        else result.shop = "bought " + gained;
        // It was on the shelf: a buy that did not go through (interrupted) is not the shop's fault.
        during.places = Places.note(during.places, k, result.bought || bagItems(sdk).length >= 28, now);
        await actions.closeShop();
        if (result.bought) break;
        // Refused for a full bag: every keeper would say the same, so the round ends here.
        if (bagItems(sdk).length >= 28) { result.shop = "no room in the bag"; break; }
    }
}

/** `step.do === "sell"` */
async function doShopSell(during) {
    const { now, result, step, sdk, plan, actions, here, walkMs, walkTile, ctx, policy } = during;
    // Sell the catch at the nearest fishing shop, at the price that shop offers.
    const before = coinsHeld(sdk);
    // Five at a time, as a player watches the price: a shop pays less for each one it already holds, so it stops when one pays
    // nothing, keeps the rest and tries the next shop rather than give them away.
    // A step with `amounts` sells only that many (a spare tool: it keeps the one it works with), five at most a click.
    const countOf = name => bagItems(sdk).filter(i => i.name === name).reduce((t, i) => t + (i.amount ?? i.count ?? 1), 0);
    const keep = Selling.keepBack(step, countOf);
    const carriedOf = name => countOf(name) > keep[name];
    const sellSome = async name => { for (let i = 0; i < 6 && carriedOf(name); i++) { const c0 = coinsHeld(sdk); await actions.sellToShop(name, Math.min(5, countOf(name) - keep[name])); if (coinsHeld(sdk) <= c0) break; } };
    const leftToSell = () => Selling.unsold(step, keep, countOf).length > 0;
    const generalStores = (World.clusters(sdk, "generalStoreKeepers", ["keeper"], here) ?? []).filter(a => (policy.wilderness || !WILD(sdk, a)) && !Places.unsafeApproach(during.places, here, a, now) && !Places.avoid(during.places, Places.key("shop", a.x, a.y, "general"), now));
    const allKeepers = nearestKeepers(sdk, step.keepers, here, during.places, now, "sell", policy.wilderness);
    const keepers = worthTheWalk(allKeepers, generalStores, here);
    const reachable = await byRoute(plan, keepers.map(e => ({ ...e, x: e.at.x, y: e.at.y, z: e.at.z })), coinsHeld(sdk));
    result.keepers = reachable.map(k => k.keeper + "@" + k.at.x + "," + k.at.y);
    const atKeepers = async list => { for (const { keeper, at, k } of list) {
        result.keeper = keeper;
        ctx.log?.(JSON.stringify({ going: { to: keeper, at: at.x + "," + at.y + "," + (at.z ?? 0), for: "sell " + step.items.join(", ") } }));
        result.walk = await walkTile({ x: at.x, y: at.y, z: at.z ?? here.z ?? 0 }, 2, walkMs({ x: at.x, y: at.y, z: at.z ?? here.z ?? 0 }));
        if (result.walk !== "ok") { during.places = Places.note(during.places, k, false, now); continue; }
        const atShop = coinsHeld(sdk);
        const opened = await actions.openShop(Activity.exactly(keeper));
        during.places = Places.keeperSeen(during.places, keeper, at, opened, now);
        if (!opened?.success) { during.places = Places.note(during.places, k, false, now); continue; }
        for (const name of step.items) await sellSome(name);
        await actions.closeShop();
        const sold = coinsHeld(sdk) > atShop;
        during.places = Places.note(during.places, k, sold, now);
        if (!leftToSell()) break;
    } };
    await atKeepers(reachable);
    // Nothing sold at the fishing shops (or logs and ore): any general store buys anything, for less.
    if (leftToSell()) {
        // Nearest by route, so a store behind a toll it cannot pay (Al Kharid's, with fewer than 10 coins) is not chosen.
        // Not one where something attacked it lately (seen live: a bot was driven from the store at 2948,3217 by a Jail guard,
        // level 26, and sold nothing; the area is remembered as dangerous, so the next sale goes to another store).
        const stores = (World.clusters(sdk, "generalStoreKeepers", ["keeper"], here) ?? []).filter(a => (policy.wilderness || !WILD(sdk, a)) && !Danger.dangerNear(during.places, a, Places, now)).filter(a => !Places.unsafeApproach(during.places, here, a, now) && !Places.avoid(during.places, Places.key("shop", a.x, a.y, "general"), now)).slice(0, 4)
            .map(a => ({ ...a, d: Math.max(Math.abs(a.x - here.x), Math.abs(a.y - here.y)) }));
        for (const at of (await byRoute(plan, stores, coinsHeld(sdk))).slice(0, 2)) {
            const k = Places.key("shop", at.x, at.y, "general");
            if (Places.avoid(during.places, k, now)) continue;
            result.keeper = "general store@" + at.x + "," + at.y;
            ctx.log?.(JSON.stringify({ going: { to: "general store", at: at.x + "," + at.y + "," + (at.z ?? 0), for: "sell " + step.items.join(", ") } }));
            result.walk = await walkTile({ x: at.x, y: at.y, z: at.z ?? here.z ?? 0 }, 3, walkMs({ x: at.x, y: at.y, z: at.z ?? here.z ?? 0 }));
            if (result.walk !== "ok") { during.places = Places.note(during.places, k, false, now); continue; }
            const atShop = coinsHeld(sdk);
            const opened = await actions.openShop(/shop|store|general|keeper|assistant/i);
            if (!opened?.success) { during.places = Places.note(during.places, k, false, now); continue; }
            for (const name of step.items) await sellSome(name);
            await actions.closeShop();
            during.places = Places.note(during.places, k, coinsHeld(sdk) > atShop, now);
            if (!leftToSell()) break;
        }
    }
    // Still carried: the shops that stock it further off, which buy what a general store will not.
    if (leftToSell()) {
        const far = await byRoute(plan, furtherKeepers(allKeepers, keepers).map(e => ({ ...e, x: e.at.x, y: e.at.y, z: e.at.z })), coinsHeld(sdk));
        if (far.length) { result.further = far.map(k => k.keeper + "@" + k.at.x + "," + k.at.y); await atKeepers(far); }
    }
    result.earned = coinsHeld(sdk) - before;
    // What no shop it tried would buy is remembered, so it is not carried back to the shops for a while.
    result.unsold = Selling.unsold(step, keep, countOf);
    for (const n of result.unsold) during.places = Places.note(during.places, Places.key("sell", 0, 0, n), false, now);
    for (const n of step.items.filter(n => !result.unsold.includes(n))) during.places = Places.note(during.places, Places.key("sell", 0, 0, n), true, now);
}

/** `step.do === "bank"` */
async function doBank(during) {
    const { actions, result, sdk, bankCash, step, toBank } = during;
    // Bank the catch at the nearest bank booth on the map, keeping the tools and coins, and look at the bank while it is open.
    const bank = await toBank({ deposit: !step.look });
    if (bank.opened) {
        // Names as written: "Clue nest (easy)"'s brackets are not a regex group.
        for (const name of step.items) await actions.depositItem(new RegExp("^" + String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i"), step.amounts?.[name] ?? -1);
        await bankCash();
        await sdk.client.actions.waitForTicks(1);
        if (!bank.box) {
            result.bankSeen = sdk.client.read.getBankItems().length;
            result.bankSnapshot = remember(possessions({ bankOpen: true, bank: sdk.client.read.getBankItems() }), sdk.client.queries.worldCycle?.());
        } else result.depositBox = true;
        await actions.closeBank();
    }
}

/** `step.do === "withdraw" && step.from === "bank"` */
async function doWithdraw(during) {
    const { actions, sdk, result, bankCash, step, world, life, helperItems, invRules, toBank } = during;
    // A tool left in its own bank: walk to a bank, open it, take one of each (a stack of a consumable), close it.
    const bank = await toBank();
    if (bank.opened) {
        result.withdraw = [];
        // A batch (a bag of raw fish to cook) wants the whole bag: what it carries from before goes in first, the tools and quest
        // items staying (Inventory.guard). Without this it took 1 of 22 and cooked one fish a trip (seen live: a bot, 27 items).
        if (step.batch || step.clear) {
            const taking = new Set(step.items.map(n => String(n).toLowerCase()));
            const carried = bagItems(sdk).map(i => i.name).filter(n => n && !taking.has(String(n).toLowerCase())
                && !(step.foodWant && (Food.isFood(n) || /^raw /i.test(n))));
            const clear = Inventory.readyFor("gather", { carried, keepFor: 0, keep: step.keeps ?? [], bank: true, ...invRules });
            for (const name of clear?.items ?? []) await actions.depositItem(new RegExp("^" + String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i"), clear.amounts?.[name] ?? -1);
            if (clear) result.deposited = clear.items;
        }
        const aside = Questing.foodAside(step, { bag: bagItems(sdk), needed: helperItems?.all, made: life?.questLog?.[step.quest]?.made, stacks: n => { try { return world.item(world.itemId(n))?.stackable === true; } catch { return false; } } });
        for (const [name, n] of Object.entries(aside)) await actions.depositItem(Activity.exactly(name), n);
        for (const name of step.items) {
            const amount = step.amounts?.[name] ?? (Life.FISHING.some(f => f.consumes?.[name]) ? (step.amount ?? 100) : 1);
            const { reply: took, gained } = await Activity.received(sdk, name, () => actions.withdrawItem(new RegExp("^" + String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i"), amount));
            result.withdrawn = (result.withdrawn ?? 0) + gained;
            result.withdraw.push(name + ": " + (gained ? "ok" : took?.success ? "inventory unchanged" : took?.message ?? "failed"));
        }
        if (!step.items.some(n => /^coins$/i.test(n))) await bankCash();
        await sdk.client.actions.waitForTicks(1);
        result.bankSnapshot = remember(possessions({ bankOpen: true, bank: sdk.client.read.getBankItems() }), sdk.client.queries.worldCycle?.());
        await actions.closeBank();
    }
}

module.exports = { doExchangeBuy, doExchangeSell, doShopBuy, doShopSell, doBank, doWithdraw };
