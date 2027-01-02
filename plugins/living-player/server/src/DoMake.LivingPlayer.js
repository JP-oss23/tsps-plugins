"use strict";

// Steps that turn one thing into another.
const { bagItems } = require("./Bag.LivingPlayer");
const Activity = require("./Activity.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const Smithing = require("./Smithing.LivingPlayer");
const World = require("./World.LivingPlayer");
const Production = require("./Production.LivingPlayer");
const Interaction = require("./Interaction.LivingPlayer");
const Gathering = require("./Gathering.LivingPlayer");
const Cooking = require("./Cooking.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const { byRoute, nearestByRoute, WILD } = require("./Nearest.LivingPlayer");
const { lastSerial, cannotReach, recentMessages, otherSide } = require("./Reaching.LivingPlayer");

/** `step.do === "rub"` */
async function doRub(during) {
    const { now, step, actions, result, sdk } = during;
    // Rub the lamp (Read the book): the skill choice opens (xpreward); each skill in its order until the game takes one. A skill under
    // the lamp's level, or one the lamp does not offer, is refused by the action without a click; the next is tried.
    const item = bagItems(sdk).find(i => i.slot === step.slot && i.name === step.item) ?? bagItems(sdk).find(i => i.name === step.item);
    if (!item) result.rub = "not carried";
    else {
        const at = (item.options ?? []).findIndex(o => o && Activity.exactly(step.option).test(o));
        sdk.client.write.useItem(item.slot, at >= 0 ? at + 1 : 1);
        const tried = [];
        let chosen = null;
        for (const skill of step.skills) {
            const r = await actions.chooseXpReward(skill, { timeoutTicks: tried.length ? 3 : 10 });
            if (r?.success) { chosen = skill; break; }
            tried.push(skill + ":" + (r?.reason ?? "failed"));
            if (r?.reason === "not-open" || r?.reason === "timeout") break;
        }
        result.rub = chosen ? step.item + " for " + chosen : "refused (" + tried.join(", ").slice(0, 80) + ")";
        result.rewarded = chosen;
        if (!chosen) {
            // "Nothing interesting happens" (a quest lamp before its quest lets it) or no skill it may take: left for a while.
            await actions.closeInterface?.();
            during.places = Places.note(during.places, Places.key("reward", 0, 0, String(step.item).toLowerCase()), false, now);
        }
    }
}

/** `step.do === "produce"` */
async function doProduce(during) {
    const { now, result, step, sdk, approach, actions, walkMs, walkTile } = during;
    // Pick until the bag is full, as a player clears a field: what is in view (findNearbyLoc) is what it picks; a picked-clean field
    // regrows in 50 ticks, so it waits a little before giving up. A field with nothing to pick is remembered.
    result.walk = await walkTile(step.at, 6, walkMs(step.at));
    const re = Activity.exactly(step.target), item = Activity.exactly(step.item);
    const count = () => bagItems(sdk).filter(i => item.test(i.name)).reduce((n, i) => n + (i.amount ?? i.count ?? 1), 0);
    const start = count();
    let misses = 0, opened = false;
    for (let i = 0; i < 40 && bagItems(sdk).length < 28 && misses < 4; i++) {
        if (!sdk.client.read.findNearbyLoc?.(re, { radius: 14, option: step.option })) { misses += 2; await sdk.client.actions.waitForTicks(10); continue; }
        const had = count();
        await actions.interactLoc(re, step.option, { timeoutTicks: 15 });
        await sdk.client.actions.waitForTicks(2);
        if (count() > had) { misses = 0; continue; }
        misses += 1;
        // A fenced field: walk to the plant once (approach) and try again.
        if (!opened) { opened = true; await approach(sdk.client.read.findNearbyLoc?.(re, { radius: 14, option: step.option })); }
    }
    result.picked = count() - start;
    result.errand = result.picked > 0 ? "picked " + result.picked + " " + step.item + " (" + step.from + ")" : "nothing to pick here (" + step.from + ")";
    during.places = Places.note(during.places, step.k, result.picked > 0, now);
}

/** `step.do === "smelt" || step.do === "smith"` */
async function doSmith(during) {
    const { now, step, result, sdk, approach, actions, walkMs, walkTile, poss, plan, here, world } = during;
    // Smelt: use the ore on the furnace and choose the bar in the make menu. Smith: use the bars on the anvil and choose the item.
    // Then wait while the inputs go down, as a player watches the batch. Judged by what was made and Smithing XP (Activity.verdict).
    // Checked by its route, not as the crow flies: a toll it cannot pay closes one (seen live: a bot, 6 coins, walked to the
    // Al Kharid furnace and stood at the gate). None it can reach: the step ends.
    const chosen = step.do === "smelt" ? step.furnace : step.anvil;
    const doneQuest = name => { try { return Boolean(sdk.client.queries.questComplete(sdk.client.read.self(), name)); } catch { return false; } };
    const options = Smithing.nearest(world, step.do === "smelt" ? "Furnace" : "Anvil", here, during.places, now, step.do === "smelt" ? "furnace" : "anvil", doneQuest).slice(0, 3);
    // The one it decided on, when its route is planned and affordable (one search); else the best of the rest by route. Ranking all of
    // them overrode a good choice (seen live: Falador lost to Entrana by the Port Sarim boat, which the walk cannot take).
    const place = (chosen && (await byRoute(plan, [chosen], poss.coins.carried))[0]) ?? (options.length ? await nearestByRoute(plan, options.filter(o => o.k !== chosen?.k), poss.coins.carried) : chosen);
    if (!place) { result.smelt = result.smith = ["no " + (step.do === "smelt" ? "furnace" : "anvil") + " it can reach"]; result.unreachable = true; }
    else {
    result[step.do === "smelt" ? "furnaceAt" : "anvilAt"] = { name: place.name, x: place.x, y: place.y };
    result.walk = await walkTile({ x: place.x, y: place.y, z: place.z ?? 0 }, 3, walkMs(place));
    const held = re => bagItems(sdk).filter(i => re.test(i.name)).length;
    const input = Activity.exactly(step.do === "smelt" ? step.ores[0] : step.bar);
    const before = held(input);
    const log = [];
    // Indoors (Doric's anvils behind his door, seen live: four "I can't reach that!" and no grid): when the game says it cannot
    // reach, walk to the furnace or anvil with the SDK's walk (the planner opens the doors) and use it again, once.
    let approached = false;
    for (let tries = 0; tries < 3 && held(input) > 0; tries++) {
        const start = held(input), since = lastSerial(sdk);
        if (step.do === "smelt") {
            const used = await actions.useItemOnLoc(input, /^furnace$/i, { timeoutTicks: 20 });
            if (!used?.success) { log.push(used?.message ?? "could not use the ore"); if (approached || !cannotReach(sdk, since)) break; }
            else {
                const made = await actions.makeFromMenu(step.bar, 28);
                if (!made?.success) log.push(String(made?.message ?? "no menu").slice(0, 80));
            }
        } else {
            // The SDK's anvil action: the bar on the anvil, then the product from TSPS's smithing grid (All of them).
            const made = await Smithing.strike({ actions, product: step.product, bar: input });
            if (!made?.success) log.push(String(made?.message ?? "could not smith").slice(0, 80));
        }
        if (held(input) === start && !approached && cannotReach(sdk, since)) {
            approached = true;
            log.push("could not reach it: " + ((await approach({ name: place.name, x: place.x, y: place.y, z: place.z ?? 0 })) ? "walked to it" : "no way in"));
            continue;
        }
        let last = held(input), still = 0;
        while (still < 8 && held(input) > 0) { await sdk.client.actions.waitForTicks(1); const n = held(input); still = n < last ? 0 : still + 1; last = n; }
        if (held(input) === start) { if (step.do === "smith" && held(input) < step.bars) break; continue; }
        if (step.do === "smith" && held(input) < step.bars) break;
    }
    result[step.do] = log.length ? log : held(input) + " left of " + before;
    during.places = Places.note(during.places, place.k ?? step.k, held(input) < before, now);
    }
}

/** `step.do === "spell"` */
async function doSpell(during) {
    const { now, result, step, sessionEnd0, sdk, actions, walkMs, walkTile, here, world } = during;
    // A spell that is not cast at a monster: on an item, on itself, on a loc or on something lying about (Production.castSpell).
    const xpOf = () => sdk.client.read.getSkills().find(s => /^magic$/i.test(s.name))?.experience ?? 0, xp0 = xpOf(), inBag = n => bagItems(sdk).filter(i => i.name === n).reduce((a, i) => a + (i.amount ?? i.count ?? 1), 0);
    if (step.area) result.walk = await walkTile(step.area, 3, walkMs(step.area));
    const others = kind => (kind === "npc" ? (sdk.client.read.getNearbyNpcs?.({ radius: 9 }) ?? []).filter(n => (n.options ?? []).some(o => /^attack$/i.test(o))) : sdk.client.read.getNearbyPlayers?.({ radius: 9 }) ?? []).sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99));
    // No monster in view to cast it on: to the nearest weak ones, as for a combat spell.
    if (step.cast === "npc" && !others("npc")[0]) {
        const spots = (world.monstersUpTo?.(World.surface(sdk.client.read.getPlayer?.() ?? here), 20) ?? []).filter(a => a.distance <= 150 && !WILD(sdk, a) && !Places.avoid(during.places, Places.key("cast", a.x, a.y), now));
        result.walk = (await Production.toTarget({ spots, pick: () => others("npc")[0] ?? null, wait: () => sdk.client.actions.waitForTicks(1), walk: s => walkTile({ x: s.x, y: s.y, z: s.z ?? 0 }, 4, walkMs(s)), none: s => { during.places = Places.note(during.places, Places.key("cast", s.x, s.y), false, now); } })).walk;
    }
    const castFrom = lastSerial(sdk);
    Object.assign(result, await Production.castSpell({ step, io: { said: () => recentMessages(sdk, castFrom),
        xp: xpOf, wait: () => sdk.client.actions.waitForTicks(1), bag: () => bagItems(sdk), cast: (spell, target) => sdk.client.write.spellOnTarget(spell, target),
        loc: name => (sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? []).filter(l => l.name === name).sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99))[0] ?? null,
        others,
        ground: () => (sdk.client.read.getGroundItems?.({ radius: 9 }) ?? []).sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99))[0] ?? null,
        menu: () => { const items = sdk.client.read.getCreationMenu?.()?.items; return items?.length ? items.map(i => i.name) : null; },
        choose: name => actions.makeFromMenu(new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i"), step.casts),
        sure: () => { const d = sdk.client.read.getDialog?.(), yes = Production.sureOf(d) ?? (d?.kind === "options" ? (d.options ?? []).find(o => /^yes\b/i.test(String(o))) : null); if (yes) sdk.client.actions.clickDialogByText(yes); return Boolean(yes); },
        ready: () => step.runes.every(r => inBag(r.name) >= r.count) && step.uses.every(u => (u.any ?? [u.name]).reduce((a, n) => a + inBag(n), 0) >= u.count) && Date.now() < sessionEnd0,
    } }));
    result.magicXp = xpOf() - xp0;
    if (step.k) during.places = Places.note(during.places, step.k, result.casts > 0, now);
}

/** `step.do === "make"` */
async function doMake(during) {
    const { now, result, step, sdk, actions, plan, approach, walkTile, walkMs } = during;
    // Production by the make menu: items together in the bag, or one used at a station, then the product from the menu.
    const rx = n => new RegExp("^" + String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    const held = n => bagItems(sdk).filter(i => rx(n).test(i.name)).reduce((t, i) => t + (i.amount ?? 1), 0);
    const made = () => step.products.reduce((t, p) => t + held(p), 0);
    const start = made(), startInput = held(step.inputs[0].name);
    const skillXp = () => sdk.client.read.getSkills().find(s => String(s.name).toLowerCase() === step.skill)?.experience ?? 0;
    result.make = [];
    const together = {};
    if (step.station) result.walk = await walkTile(step.area, 3, walkMs(step.area));
    // Runecrafting behind ruins: in (the tiara worn: Enter; else the talisman used on them), Craft-rune at the altar, out by the portal.
    // Each move is checked by where the player stands (a teleport moves it far), and essence of any kind counts (`any`).
    if (step.how === "rune") {
        const essence = () => bagItems(sdk).filter(i => (step.inputs[0].any ?? [step.inputs[0].name]).some(n => rx(n).test(i.name))).length;
        const at = () => { const p = sdk.client.read.getPlayer(); return { x: p.x, y: p.y, z: p.z ?? 0 }; };
        const moved = async (from, ticks) => { for (let t = 0; t < ticks; t++) { await sdk.client.actions.waitForTicks(1); const p = at(); if (Math.max(Math.abs(p.x - from.x), Math.abs(p.y - from.y)) > 15 || p.z !== from.z) return true; } return false; };
        const essence0 = essence(), outside = at();
        const wearing = (sdk.client.read.getEquipment?.() ?? []).some(e => e && (step.entry.wear ?? []).some(w => rx(w).test(e.name)));
        const talisman = bagItems(sdk).find(i => (step.entry.use ?? []).some(u => rx(u).test(i.name)));
        const ruins = /^mysterious ruins$/i;
        const entered = wearing ? await actions.interactLoc(ruins, "Enter") : talisman ? await actions.useItemOnLoc(rx(talisman.name), ruins) : { success: false, message: "no talisman or tiara" };
        if (entered?.success === false || !(await moved(outside, 8))) result.make.push("could not enter the ruins: " + String(entered?.message ?? "no teleport").slice(0, 60));
        else {
            // An item used on the altar (step.useAt: a combination rune's elemental rune, an elemental amulet's gem), one use a batch:
            // again while the inputs last and each use takes some (an amulet is one a use), else Craft-rune once.
            const nearTo = is => Interaction.nearTo({ sdk, is, walk: (tile, tolerance) => walkTile(tile, tolerance, 60000) });
            await nearTo(l => l.id === step.altarId || /^altar$/i.test(l.name ?? ""));
            const altarLoc = () => (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).find(l => l.id === step.altarId) ?? /^altar$/i;
            for (let use = 0; use < (step.useAt ? step.sets : 1); use++) {
                const before = essence();
                if (step.useAt && !step.inputs.every(i => held(i.name) >= i.count)) break;
                const crafted = step.useAt ? await actions.useItemOnLoc(rx(step.useAt), altarLoc()) : await actions.interactLoc(/^altar$/i, "Craft-rune");
                for (let t = 0; t < 10 && essence() === before; t++) await sdk.client.actions.waitForTicks(1);
                if (crafted?.success === false) { result.make.push("altar: " + String(crafted.message ?? "").slice(0, 60)); break; }
                if (essence() === before || essence() === 0) break;
            }
            await nearTo(l => /^portal$/i.test(l.name ?? ""));
            const inside = at();
            const left = await actions.interactLoc(/^portal$/i, "Use");
            if (left?.success === false || !(await moved(inside, 8))) result.make.push("could not leave by the portal");
        }
        result.used = essence0 - essence();
    } else
    // An offering (step.repeat) is one click per item (Chaos altar: one bone each): as many tries as items, else three menu batches.
    for (let tries = 0; tries < (step.repeat ? step.sets + 2 : 3) && step.inputs.every(i => held(i.name) >= i.count); tries++) {
        const before = step.inputs.map(i => held(i.name)), xpBefore = skillXp();
        let used;
        if (step.how === "item") {
            // One item's own option (Clean a grimy herb), item by item, as a player clicks each.
            let clicked = 0;
            for (const item of bagItems(sdk).filter(i => rx(step.inputs[0].name).test(i.name)).slice(0, step.sets)) {
                const at = (item.options ?? []).findIndex(o => o && rx(step.option).test(o));
                sdk.client.write.useItem(item.slot, at >= 0 ? at + 1 : 1);
                clicked += 1;
                await sdk.client.actions.waitForTicks(1);
            }
            used = clicked ? { success: true } : { success: false, message: "no " + step.inputs[0].name + " to " + step.option };
            // A refusal (Herblore before Druidic Ritual) leaves the herb grimy: the game's message says why.
            await sdk.client.actions.waitForTicks(1);
            if (step.inputs.map(i => held(i.name)).every((n, i) => n === before[i])) break;
            continue;
        }
        const stationLoc = () => (sdk.client.read.getNearbyLocs?.({ radius: 5 }) ?? []).find(l => l.x === step.station.x && l.y === step.station.y && l.name === step.station.name) ?? null;
        if (step.how === "combine") used = await Production.combine({ step, memo: together, use: (a, b) => actions.useItemOnItem(rx(a), rx(b)), wait: () => sdk.client.actions.waitForTicks(1), offered: () => sdk.client.read.getCreationMenu?.()?.items?.map(i => i.name) ?? null, started: () => Boolean(sdk.client.read.getCreationMenu?.()) || step.inputs.some((i, n) => held(i.name) !== before[n]) });
        // Jewellery (TSPS crafting_gold / silver_crafting, not a make menu): the SDK's craftJewelry uses the bar on the furnace and picks it.
        else if (step.jewellery) used = await actions.craftJewelry(rx(step.product), rx(step.useAt ?? (step.jewellery + " bar")), { component: step.component });
        else if (step.useAt) used = await Production.startAt({ name: step.station.name, use: () => actions.useItemOnLoc(rx(step.useAt), rx(step.station.name), { timeoutTicks: 20 }), wait: () => sdk.client.actions.waitForTicks(1), spot: () => { const at = sdk.client.read.location(sdk.client.read.self()); return at.x + "," + at.y; },
            started: () => Boolean(sdk.client.read.getCreationMenu?.()) || step.inputs.some((i, n) => held(i.name) !== before[n]), approach: () => approach(step.station), otherSide: () => otherSide({ sdk, actions, plan, result, target: stationLoc() }) });
        // A station named by its id (an altar in the open, among other Altars): that loc, when in view.
        else if (step.locId != null) { const loc = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).find(l => l.id === step.locId); used = loc ? await actions.interactLoc(loc, step.option) : { success: false, message: "no " + step.station.name + " " + step.locId + " in view" }; }
        else used = await actions.interactLoc(rx(step.station.name), step.option);
        if (used && used.success === false) { result.make.push(String(used.message ?? "could not start").slice(0, 80)); break; }
        // A combination with one product makes it at once (live: arrow shafts and feathers, no menu); more than one opens the make menu.
        await sdk.client.actions.waitForTicks(2);
        const offered = sdk.client.read.getCreationMenu?.();
        if (offered) {
            const menu = await actions.makeFromMenu(rx(Production.menuLabel(step.product, (offered.items ?? []).map(i => i.name), step.menu, step.inputs.map(i => i.name))), step.sets);
            if (!menu?.success) result.make.push(String(menu?.message ?? "no make menu").slice(0, 80));
        }
        let last = held(step.inputs[0].name), still = 0;
        // A batch from the menu goes on by itself (8 still ticks end it); an offering is one item a click (3).
        while (still < (step.repeat ? 3 : 8) && step.inputs.every(i => held(i.name) >= i.count)) { await sdk.client.actions.waitForTicks(1); const n = held(step.inputs[0].name); still = n < last ? 0 : still + 1; last = n; }
        if (!Production.goesOn(step, { before, after: step.inputs.map(i => held(i.name)), xp: skillXp() - xpBefore })) break;
    }
    result.madeCount = made() - start;
    // A method with no product (Bury): what it used up.
    if (!step.products.length) result.used = startInput - held(step.inputs[0].name);
    if (step.k) during.places = Places.note(during.places, step.k, result.madeCount > 0, now);
}

/** `step.do === "use-on-loc"` */
async function doUseOnLoc(during) {
    const { step, sdk, result, casting, openBarrier, actions, triedDoors, walkMs, walkTile } = during;
    // An item used on a placed loc (a quest's cauldron): walk there, use it, and see the product in the bag.
    result.walk = await walkTile({ x: step.at.x, y: step.at.y, z: step.at.z ?? 0 }, 3, walkMs(step.at));
    const useOn = item => actions.useItemOnLoc(Activity.exactly(item), Activity.exactly(step.loc), { timeoutTicks: 20 });
    let used = await useOn(step.item);
    // "I can't reach that!" behind a shut door the walk stopped at (seen live: Hazel at the Cauldron of Thunder, three times):
    const destination = sdk.client.read.findNearbyLoc?.(Activity.exactly(step.loc)) ?? step.tile;
    for (let d = 0; d < 3 && !used?.success && /can.t reach/i.test(String(used?.message ?? "")); d++) {
        const door = Places.blockingDoor(sdk.client.read.getNearbyLocs({ radius: 6 }), sdk.client.read.location(sdk.client.read.self()), destination, triedDoors);
        if (!door) break;
        if (/prison/i.test(String(door.name))) {
            triedDoors.add([door.x, door.y, door.z ?? 0].join(","));
            // A prison door guarded by suits of armour (Taverley Dungeon): each Open wakes a suit until none stands, then it opens. A
            // player clicks it again and again to get in before the suits reach them (the owner's tip; TSPS TaverleyDungeon.plugin.js),
            // and does not run from them on the way in (the watchdog lets a dash be).
            casting.dash = true;
            for (let c = 0; c < 4; c++) {
                const shut = sdk.client.read.findNearbyLoc?.(/^(prison )?(door|gate)$/i, { radius: 6, option: "Open" });
                if (!shut) break;
                await actions.interactLoc(shut, "Open", { timeoutTicks: 4 }); await sdk.client.actions.waitForTicks(1);
                result.doors = [...(result.doors ?? []), shut.x + "," + shut.y];
            }
        } else if (!await openBarrier(destination)) break;
        used = await useOn(step.item);
    }
    // Everything else it brought for the loc, in the same trip (the other raw meats, one dash past the suits).
    if (used?.success !== false) for (const m of step.more ?? []) { await useOn(m.item); await sdk.client.actions.waitForTicks(2); }
    casting.dash = false;
    for (let t = 0; t < 3 && !(step.products ?? []).some(n => bagItems(sdk).some(i => i.name === n)); t++) await sdk.client.actions.waitForTicks(1);
    result.used = (step.products ?? []).some(n => bagItems(sdk).some(i => i.name === n)) ? "made " + step.products.join(", ") : String(used?.message ?? "nothing happened").slice(0, 80);
}

/** `step.do === "fletch"` */
async function doFletch(during) {
    const { step, result, sdk, actions } = during;
    // The SDK's fletching action (knife on the logs, the product from the make menu), then wait while the logs go down.
    const logRe = Activity.exactly(step.log);
    const logs = () => bagItems(sdk).filter(i => logRe.test(i.name)).length;
    const productRe = new RegExp("^" + step.product.replace(/[()]/g, "\\$&") + "s?$", "i");
    result.fletch = [];
    // Only while the logs make one more (`per`: two oak logs a shield), or the menu has no such product and the click throws.
    const per = step.per ?? 1;
    for (let tries = 0; tries < 3 && logs() >= per; tries++) {
        const start = logs();
        const made = await actions.fletchLogs(productRe, logRe);
        if (!made?.success) { result.fletch.push(String(made?.message ?? "could not fletch").slice(0, 80)); if (logs() === start) break; }
        let last = logs(), still = 0;
        while (still < 8 && logs() >= per) { await sdk.client.actions.waitForTicks(1); const n = logs(); still = n < last ? 0 : still + 1; last = n; }
        if (logs() === start) continue;
    }
    if (!result.fletch.length) result.fletch = logs() + " " + step.log + " left";
}

/** `step.do === "burn"` */
async function doBurn(during) {
    const { result, run, tileBlocked, fireClear, sdk, actions, step, walkMs, walkTile } = during;
    // Light the logs one by one with the tinderbox where it stands (the game steps the player aside after each fire). Where a fire
    // cannot be lit (one already there, an object, a bank floor), it first looks (sdk.fireTileClear) and stands on the nearest free tile
    // (Gathering.fireSpot); a tile that looked clear and still refused is remembered. Three failures in a row end the step.
    const logRe = new RegExp("^(" + step.logs.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")$", "i");
    const logsLeft = () => bagItems(sdk).filter(i => logRe.test(i.name)).length;
    // A burn that counts only in a place (a diary task): go there first.
    if (step.at) result.walk = await walkTile({ x: step.at.x, y: step.at.y, z: step.at.z ?? 0 }, 3, walkMs(step.at));
    result.burn = [];
    let misses = 0, lit = 0;
    const tried = new Set(), key = t => t.x + "," + t.y;
    for (let i = 0; i < 40 && logsLeft() > 0 && misses < 3; i++) {
        // Look before lighting: a tile with a fire, an object or a bank floor on it is passed over for the nearest free one.
        const stand = sdk.client.read.location(sdk.client.read.self());
        if (!fireClear(stand)) {
            const spot = Gathering.fireSpot(stand, fireClear, { skip: t => tried.has(key(t)) || tileBlocked(t) });
            if (!spot) { result.burn.push("no free tile"); break; }
            tried.add(key(spot));
            await run("walk_to", { tile: spot, tolerance: 0, run: false }, 20000);
            const now = sdk.client.read.location(sdk.client.read.self());
            if (now.x !== spot.x || now.y !== spot.y) { misses += 1; result.burn.push("could not stand at " + key(spot)); continue; }
        }
        const done = await actions.burnLogs(logRe, { timeoutTicks: 20 });
        if (done?.success) { lit += 1; misses = 0; await sdk.client.actions.waitForTicks(2); continue; }
        misses += 1;
        result.burn.push(String(done?.message ?? "not lit").slice(0, 60));
        // It looked clear and still would not light: remember the tile and try the next free one.
        const at = sdk.client.read.location(sdk.client.read.self());
        tried.add(key(at));
        const next = Gathering.fireSpot(at, fireClear, { skip: t => tried.has(key(t)) || tileBlocked(t) });
        if (next) { tried.add(key(next)); await run("walk_to", { tile: next, tolerance: 0, run: false }, 20000); }
    }
    result.lit = lit;
}

/** `step.do === "cook"` */
async function doCook(during) {
    const { actions, sdk, result, now, approach, tileBlocked, here, step, walkMs, walkTile, run, fireClear, inv, poss, world, plan } = during;
    // The nearest range it may use (the map's, Cooking.rangesToTry), walk there, use each raw fish on it and choose it in the make menu; then drop
    // what burnt, as a player clears the inventory. Whether it worked is judged by the cooked count and Cooking XP (Activity.verdict).
    const questDone = name => { try { return Boolean(sdk.client.queries.questComplete(sdk.client.read.self(), name)); } catch { return false; } };
    const ranges = await byRoute(plan, Cooking.rangesToTry({ here, questDone, places: during.places, now, sites: (() => { try { return world.sites(Cooking.RANGE_NAMES, here, 12, { anyFloor: true }) ?? []; } catch { return []; } })() }).slice(0, 3), poss.coins.carried);
    let range = ranges[0] ?? null;
    if (!range) result.rangeSearch = { candidates: ranges.dropped?.length ?? 0, dropped: (ranges.dropped ?? []).slice(0, 3) };
    // With a tinderbox and logs and no range close by, light a fire where it stands and cook on that (Cooking.useFire).
    if (Cooking.useFire({ here, range, carried: inv.map(i => i.name) })) {
        const stand = sdk.client.read.location(sdk.client.read.self());
        const spot = fireClear(stand) ? null : Gathering.fireSpot(stand, fireClear, { skip: tileBlocked });
        if (spot) await run("walk_to", { tile: spot, tolerance: 0, run: false }, 20000);
        const lit = await actions.burnLogs(/^(logs|oak logs|willow logs)$/i, { timeoutTicks: 20 });
        result.fire = lit?.success ? "lit" : String(lit?.message ?? "not lit").slice(0, 60);
        if (lit?.success) { await sdk.client.actions.waitForTicks(2); const by = spot ?? stand; range = { name: "fire", fire: true, x: by.x, y: by.y, z: by.z ?? 0 }; }
    }
    result.cookAt = range ? { name: range.name, x: range.x, y: range.y } : null;
    if (range) {
        if (!range.fire) result.walk = await walkTile({ x: range.x, y: range.y, z: range.z }, 3, walkMs({ x: range.x, y: range.y, z: range.z }));
        result.cook = [];
        // Use the raw fish on the range; answer the make menu if it opens (it may not, when a batch is already going); then wait while
        // the raw fish go down, as a player watches the batch finish. Judged afterwards by the cooked count and Cooking XP.
        const startRaw = {};
        const rawBefore = name => startRaw[name] ??= rawCount(name);
        const rawCount = name => bagItems(sdk).filter(i => Activity.exactly(name).test(i.name)).reduce((n, i) => n + (i.amount ?? i.count ?? 1), 0);
        const rawTotal = () => step.raw.reduce((n, name) => n + rawCount(name), 0);
        const rawAtStart = rawTotal();
        let approached = false;
        for (const rawName of step.raw) {
            for (let tries = 0; tries < 4 && rawCount(rawName) > 0; tries++) {
                startRaw[rawName] = rawCount(rawName);
                const since = lastSerial(sdk);
                const useIt = () => actions.useItemOnLoc(Activity.exactly(rawName), range.fire ? /^fire$/i : /^(range|cooking range|stove)$/i, { timeoutTicks: 20 });
                let used = await useIt();
                // "I can't reach that!": the range is indoors and the walk stopped outside its wall (seen live: Hazel, five ranges, no
                // shrimp cooked; from the street the SDK's walk to the tile beside the range opens the door and the use works). Each free
                // side in turn, as a player walks round (Danger.besideGrave's order), then use it again.
                if (!used?.success && !range.fire && /can't reach/i.test(String(used?.message ?? used?.reason ?? ""))) {
                    result.beside = [];
                    for (const side of Danger.besideGrave(range, sdk.client.read.getPlayer?.() ?? here, tileBlocked).slice(0, 4)) {
                        const w = await actions.walkTo(side.x, side.y, 0, { z: side.z ?? range.z ?? 0, run: true });
                        if (w?.success === false) continue;
                        result.beside.push(side.x + "," + side.y);
                        used = await useIt();
                        if (used?.success || !/can't reach/i.test(String(used?.message ?? used?.reason ?? ""))) break;
                    }
                }
                if (!used?.success) { result.cook.push(rawName + ": " + (used?.message ?? "could not use")); break; }
                // The SDK's make-menu action; no menu and nothing cooking: a wall or door between it and the range (the Leptoc mansion
                // range from its garden). Walk to the range with the SDK's walk (approach: the planner opens the house's doors) and use it again.
                const made = await actions.makeFromMenu(rawName, 28);
                if (!made?.success && rawCount(rawName) === rawBefore(rawName)) {
                    result.cook.push(rawName + ": " + String(made?.message ?? "no menu").slice(0, 50) + (cannotReach(sdk, since) ? "; cannot reach" : ""));
                    if (!approached && (approached = true) && await approach(range)) continue;
                    break;
                }
                let last = rawCount(rawName), still = 0;
                while (still < 6 && rawCount(rawName) > 0) { await sdk.client.actions.waitForTicks(1); const n = rawCount(rawName); still = n < last ? 0 : still + 1; last = n; }
                result.cook.push(rawName + ": " + rawCount(rawName) + " left");
            }
        }
        // The range worked when raw fish went into it (cooked or burnt), not when cooked fish happen to be carried from before.
        if (!range.fire) during.places = Places.note(during.places, Places.key("range", range.x, range.y), rawTotal() < rawAtStart, now);
        result.burnt = bagItems(sdk).filter(i => Cooking.isBurnt(i.name)).length;
        for (const burnt of [...new Set(bagItems(sdk).filter(i => Cooking.isBurnt(i.name)).map(i => i.name))]) {
            try { await actions.dropItem(Activity.exactly(burnt), "all"); } catch { /* dropped what it could */ }
        }
    }
}

module.exports = { doRub, doProduce, doSmith, doSpell, doMake, doUseOnLoc, doFletch, doBurn, doCook };
