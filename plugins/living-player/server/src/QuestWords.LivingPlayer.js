"use strict";

// A quest step that is only words (no target from Quest Helper): what the words ask for is found and done.
const { bagItems } = require("./Bag.LivingPlayer");
const Enchanted = require("./Symbol.LivingPlayer");
const Questing = require("./Questing.LivingPlayer");
const Fighting = require("./Fighting.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const World = require("./World.LivingPlayer");
const Helper = require("./Helper.LivingPlayer");
const { onMap } = require("./Nearest.LivingPlayer");

/**
 * A Quest Helper step with no NPC, object or item of its own to go to (Helper.stepFor): items used on each other, an item's own option,
 * the parts of an interface it highlights, or who and what its words name in view (Words). `result.target` says what it acted on or
 * lacked, `result.click` how the click went; nothing is clicked that the words do not name.
 */
const PUZZLE_CLICKS = 120, PUZZLE_SAME = 40; // a piece can be 34 presses of one button from its place (Tower of Life)
async function playWords({ sdk, actions, step, result, through, talkOn, again = null, worked = null, grid = null, world = null, tries = 0, edible = () => false, dock = null, recover = async () => null, walk = async () => "failed", hunting = {} }) {
    const inv = bagItems(sdk) ?? [];
    const hunted = await Enchanted.hunt({ sdk, actions, text: step.why, state: hunting, walk: (at, near) => walk(at, near, 300000), level: sdk.client.read.getSkill?.("magic")?.level ?? 1,
        fight: o => Questing.castOut({ sdk, actions, text: step.why, bonuses: i => world?.item?.(i.id)?.bonuses, eat: async () => { if (!(bagItems(sdk) ?? []).some(edible)) return false; await actions.eatFood(Fighting.FOOD); return true; }, ...o }) });
    if (hunted) { result.target = "the Enchanted symbol: " + hunted.message; result.click = { success: hunted.success, message: hunted.message }; result.learnt = hunted.learnt ?? null; return; }
    const pulled = await Questing.talismansHunt({ sdk, text: step.why, walk });
    if (pulled) { result.led = pulled.said; result.target = "its talismans"; await talkOn(); return; }
    const crossed = await Questing.crossGrid({ sdk, actions, text: step.why, known: grid, edible });
    if (crossed) {
        result.target = "the grid: " + crossed.message;
        result.click = crossed;
        result.grid = crossed.known;
        // A square learnt is a step on, whether it held or gave way.
        result.learnt = crossed.known.gaps.length + crossed.known.firm.length > (grid?.gaps?.length ?? 0) + (grid?.firm?.length ?? 0) ? crossed.message : null;
        return;
    }
    const powered = await Questing.powerGolem({ sdk, actions, step });
    if (powered) {
        result.target = "the golem";
        result.click = powered;
        await talkOn();
        return;
    }
    const turned = await Questing.letterLock({ sdk, text: step.why });
    if (turned) {
        result.target = "the letter lock";
        result.click = turned;
        await talkOn();
        return;
    }
    const joined = await Questing.joinPipes({ sdk, text: step.why });
    if (joined) {
        result.target = "the junction box";
        result.click = joined;
        await talkOn();
        return;
    }
    const mirror = Words.reflects(step.why);
    if (mirror) {
        result.target = "the " + mirror;
        result.click = await Questing.reflect({ sdk, actions, name: mirror });
        await talkOn();
        return;
    }
    const round = Words.onEach(step.why, inv, sdk.client.read.getEquipment?.() ?? []);
    if (round) {
        result.target = round.items.map(i => i.name).join(", ") + " on every " + round.on;
        result.click = await Questing.useOnEach({ sdk, actions, plan: round, talkOn });
        return;
    }
    if (step.station) {
        result.target = step.station.items[0].name + " on a " + step.station.place;
        result.click = await Questing.useStation({ sdk, actions, step, through, talkOn, named: n => Words.mention(step.why, n) >= 0, rows: () => world.methods("crafting") });
        await talkOn();
        return;
    }
    if (step.do === "qh-combine") {
        const dug = await Questing.followKey({ sdk, step, walk: at => walk(at, 1, 300000), says: () => World.gameSays(sdk, 20) });
        if (dug) { result.target = "Enchanted key"; result.click = dug; await talkOn(); return; }
        const pulled = await Questing.followOrb({ sdk, step, edible, walk: at => walk(at, 1, 120000), says: () => World.gameSays(sdk, 20) });
        if (pulled) { result.target = "Locator orb"; result.click = pulled; await talkOn(); return; }
        const own = Questing.ownVerb(step, inv);
        if (own) {
            result.target = own.option + " " + own.item.name;
            sdk.client.write.useItem(own.item.slot, own.option);
            await sdk.client.actions.waitForTicks(2); await talkOn();
            return;
        }
        const off = await Questing.offToCombine({ sdk, actions, items: step.items, inv });
        if (off) { result.takenOff = off; await sdk.client.actions.waitForTicks(1); }
        const pairs = Words.pairs(step.items, off ? bagItems(sdk) ?? [] : inv);
        if (!pairs.length) { result.target = step.items.filter(g => !inv.some(i => g.ids?.includes(i.id) || i.name === g.name)).map(g => g.name).join(" and ") + " not in the bag"; return; }
        const bag = () => (bagItems(sdk) ?? []).map(i => i.id + "x" + (i.count ?? i.amount ?? 1)).sort().join();
        const start = bag();
        const lightAt = await Questing.toFireGround({ sdk, actions, text: step.why, tries, clear: t => sdk.client.queries.fireTileClear?.(sdk.client.read.self(), t) !== false, blocked: t => sdk.client.queries.tileBlocked?.(sdk.client.read.self(), t) === true });
        if (lightAt) result.lightAt = lightAt;
        await Questing.lookTo({ sdk, text: step.why });
        for (const [a, b] of pairs.slice(0, 6)) {
            result.target = a.name + " on " + b.name;
            result.click = await actions.useItemOnItem(a, b, { timeoutTicks: 6 });
            // A make menu it opens: the product the words name, else the first.
            const menu = sdk.client.read.getCreationMenu?.();
            if (menu?.items?.length) {
                const product = menu.items.find(i => Words.mention(step.why, i.name) >= 0) ?? menu.items[0];
                result.made = product.name; result.click = await actions.makeFromMenu(product.name, 28);
            }
            await talkOn();
            // The bag changed: the helper is asked again before anything else is joined.
            if (bag() !== start) break;
        }
        return;
    }
    if (step.do === "qh-item") {
        const click = Words.itemClick(step.verb === "dig" ? { ...step, ids: inv.filter(i => /^spade$/i.test(i.name)).map(i => i.id).concat(-1) } : step, inv);
        if (!click) { result.target = "no " + (step.item ?? "item the words name") + " in the bag to " + step.verb; return; }
        result.target = click.label + " " + click.name;
        // What is dug up needs a slot (Creature of Fenkenstrain's legs, seen live: a full bag, dug 28 times).
        if (step.verb === "dig") { const ate = await Questing.biteForRoom({ sdk, item: step, edible, keep: step.keep ?? [] }); if (ate) result.ate = ate; }
        // By the option's words, as a client sends them: a quest listens for "Read" or "Dig", not a number (seen live: Elemental
        // Workshop's book, The Golem's letter, X Marks the Spot's spade).
        sdk.client.write.useItem(click.slot, click.label);
        await sdk.client.actions.waitForTicks(2); await talkOn();
        if (await Questing.sayNumber({ sdk, text: step.why }) != null) await talkOn();
        for (let n = 1; n < (step.times ?? 1); n++) { const next = bagItems(sdk).find(i => i.name === click.name); if (!next) break; sdk.client.write.useItem(next.slot, click.label); await sdk.client.actions.waitForTicks(2); }
        if (step.then || step.picks) {
            const grown = () => (sdk.client.read.getNearbyLocs?.({ radius: 3 }) ?? []).find(l => (step.then ? Helper.showsAs(l, step.then) && (l.options ?? []).some(Boolean) : (l.options ?? []).some(o => /^pick\b/i.test(o ?? ""))));
            for (let t = 0; t < 8 && !grown(); t++) await sdk.client.actions.waitForTicks(1);
            const plant = grown();
            if (!plant) { result.click = { success: false, message: "nothing grew by the " + step.item }; return; }
            const act = () => actions.interactLoc(plant, plant.options.find(Boolean), { timeoutTicks: 20 });
            result.click = await through(await act(), act, plant); await talkOn();
            return;
        }
        const drawn = await Questing.joinDrawings({ sdk });
        if (drawn) { result.click = drawn; result.target = drawn.message; await actions.closeInterface?.(); await sdk.client.actions.waitForTicks(1); return; }
        const due = Words.waitsFor(step.why);
        if (due) result.came = await Questing.waitCome({ sdk, name: due }) ? due : "no " + due + " came";
        return;
    }
    if (step.do === "qh-emote") {
        const emote = (typeof sdk.data.cache.emotes === "function" ? sdk.data.cache.emotes() ?? [] : []).find(e => e.sprite === step.spriteId);
        if (!emote) { result.click = { success: false, message: "no emote with picture " + step.spriteId + " in the emote tab" }; return; }
        result.target = emote.name;
        const stand = Questing.emotePlace({ step, npcs: sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? [], here: sdk.client.read.location?.(sdk.client.read.self?.()) ?? null, clusters: (kind, keys, at) => { try { return sdk.data.server.npcClusters(kind, keys, at); } catch { return []; } } });
        if (stand) result.stood = String((await actions.walkTo(stand.x, stand.y, 1, { z: stand.z, run: true, timeoutTicks: 60 }))?.message ?? "").slice(0, 60);
        const play = async () => { sdk.client.write.emote(emote.index); await sdk.client.actions.waitForTicks(4); await talkOn(); };
        const who = step.ids?.length ? Helper.npcFor(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], { ids: step.ids, at: step.at, option: "Talk-to", why: step.why }) : null;
        const talk = who && /\btalk\b/i.test(step.why ?? "") ? Helper.npcOption("Talk-to", who.options, "") : null;
        const ask = async () => { const act = () => actions.interactNpc(who, talk, { timeoutTicks: 30 }); result.click = await through(await act(), act, who); await talkOn(); };
        // In the words' order: "Talk to Checkal and flex", "Perform the Goblin Bow next to Mistag and talk to him".
        if (talk && /^talk\b/i.test(step.why)) await ask();
        await play();
        if (talk && !/^talk\b/i.test(step.why)) await ask();
        return;
    }
    if (step.do === "qh-sail") {
        const aboard = () => { try { return sdk.client.read.aboard?.(sdk.client.read.self()) === true; } catch { return false; } };
        if (!aboard()) {
            const plankHere = () => (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => (l.options ?? []).some(o => /^board/i.test(o ?? ""))).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
            let plank = plankHere(), way = "ok";
            for (const at of [dock ?? []].flat()) { if (plank) break; way = await walk(at, 3, 300000); plank = plankHere(); }
            const board = async () => {
                const act = () => actions.interactLoc(plank, plank.options.find(o => /^board/i.test(o ?? "")), { timeoutTicks: 30 });
                result.click = await through(await act(), act, plank);
                for (let t = 0; t < 10 && !aboard(); t++) await sdk.client.actions.waitForTicks(1);
            };
            if (plank) {
                const since = Math.max(0, ...(sdk.client.read.getChat?.({ limit: 1 }) ?? []).map(m => m.serial ?? 0));
                await board();
                const wright = aboard() ? null : await recover(World.gameSays(sdk, 20).filter(m => (m.serial ?? 0) > since)); // lost at sea, or left at another port
                if (wright) { result.recovered = wright; await board(); }
            }
            if (!aboard()) { result.click = { success: false, message: "not aboard a boat" + (plank ? ": the " + plank.name + " did not take it on" : ", and no gangplank in view" + (way === "ok" ? "" : ", nor a way to its dock: " + String(way).replace(/^failed: /, ""))) }; return; }
        }
        // At the helm already it offers Stop-navigating in place of Navigate: steered on.
        const steering = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).some(l => l.name === "Helm" && (l.options ?? []).includes("Stop-navigating"));
        if (steering) result.click = { success: true };
        for (let n = 0; n < 2 && !steering; n++) { result.click = await actions.interactLoc(/^Helm$/, "Navigate", { timeoutTicks: 20 }); if (result.click?.success) break; await sdk.client.actions.waitForTicks(2); }
        if (!result.click?.success) return;
        await sdk.client.actions.waitForTicks(2);
        // As near as the place asks (Quest Helper lights up 5 tiles round it); a quay the hull cannot come that close to, from further off.
        for (const tolerance of [4, 8]) { result.click = await actions.sailTo(step.at.x, step.at.y, tolerance, { timeoutTicks: 2000 }); if (result.click?.success || result.click?.reason !== "cant_reach") break; }
        result.target = "sails to " + step.at.x + "," + step.at.y;
        // What comes next (a gangplank, something to let go or salvage) is done off the helm.
        if (result.click?.success) await actions.interactLoc(/^Helm$/, "Stop-navigating", { timeoutTicks: 10 });
        // Into a cave: taken inside as it comes to the mouth, boat and all, and no way over the sea is left from there.
        const inside = /^sail into\b/i.test(step.why ?? "") && aboard();
        if ((result.click?.success && step.ashore) || inside) {
            // A port's plank or mooring answers from the deck, some way off.
            const offHere = () => (sdk.client.read.getNearbyLocs?.({ radius: 32 }) ?? []).filter(l => (l.options ?? []).includes("Disembark")).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
            let off = offHere();
            for (let t = 0; t < 10 && !off; t++) { await sdk.client.actions.waitForTicks(1); off = offHere(); }
            result.click = off ? await actions.interactLoc(off, "Disembark", { timeoutTicks: 20 }) : { success: false, message: "nothing to go ashore by in view" };
            for (let t = 0; t < 10 && result.click?.success && aboard(); t++) await sdk.client.actions.waitForTicks(1);
        }
        await talkOn();
        return;
    }
    const wept = await Questing.collectTears({ sdk, actions, step });
    if (wept) { result.click = wept; result.target = wept.message; await talkOn(); return; }
    const lockUp = await Questing.oldLock({ sdk, text: step.why });
    if (lockUp) { result.click = lockUp; result.target = lockUp.message; await talkOn(); return; }
    if (step.do === "qh-widget") {
        // A puzzle lights up its next button after each click: followed to its end, as a player does, while what it lights changes now and then.
        const same = (a, b) => a.length === b.length && a.every((c, i) => c.id === b[i].id && c.child === b[i].child);
        const code = await Questing.enterCode({ sdk, step });
        if (code) { result.typed = "code " + code; result.target = "the keypad"; await talkOn(); return; }
        const book = await Questing.openBook({ sdk, text: step.why, clicks: step.clicks });
        if (book) result.read = book;
        const called = await Questing.callUp({ sdk, text: step.why, clicks: step.clicks, talkOn });
        if (called) { result.click = called; result.target = called.message; return; }
        let clicks = step.clicks, still = 0, n = 0, placed = 0;
        while (clicks.length && n < PUZZLE_CLICKS && still < PUZZLE_SAME) {
            for (const c of clicks) {
                if (c.child >= 0 || c.itemId >= 0) sdk.client.write.clickComponentWithOption(c.id, 1, c.child, c.itemId); else sdk.client.write.clickComponent(still ? Questing.buttonOf(sdk, c.id) : c.id, 1); // nothing changed: the button it lies in
                await sdk.client.actions.waitForTicks(again ? 1 : 2);
            }
            // Its tab is open and the guide cannot see it: the first of its list that can be chosen.
            const list = still ? Questing.listBeside(sdk, step.why, clicks[0].id) : null;
            if (list != null) { sdk.client.write.clickComponentWithOption(list, 1, Questing.rowSlot(sdk, list, still - 1), -1); await sdk.client.actions.waitForTicks(1); }
            n += clicks.length;
            let next = again ? await again() : null;
            // The piece in hand is in its place: the next one, until none lights a button.
            if (next?.helper?.kind === "PuzzleStep" && next.do === "qh-words") { placed++; next = (await Questing.pickPiece({ sdk, text: next.why, again }))?.next; if (next) clicks = []; }
            if (next?.do !== "qh-widget") break;
            still = same(next.clicks, clicks) ? still + 1 : 0; clicks = next.clicks;
            // Its Close button is the client's own to answer: closed as Escape closes it (Castle Drakan's clock).
            if (still === 1 && /^close the \w+\.?$/i.test(step.why ?? "") && sdk.client.read.isInterfaceOpen?.(clicks[0].id >> 16)) { await actions.closeInterface?.(); await sdk.client.actions.waitForTicks(1); break; }
            // Its window is shut: opened from what the quest last worked on, then clicked again (The Eyes of Glouphrie's machine, 34 tries).
            if (still === 1 && !result.opened && Questing.windowShut(sdk, clicks)) {
                const shut = await Questing.openPuzzle({ sdk, actions, worked, text: step.why, through });
                if (shut) { result.opened = shut.target; if (shut.click?.success !== false) { still = 0; const lit = await again(); if (lit?.do !== "qh-widget") break; clicks = lit.clicks; } }
            }
        }
        result.clicks = n;
        const typed = await Questing.typeWords({ sdk, step });
        if (typed) result.typed = typed;
        if (placed || (n >= PUZZLE_CLICKS && still < PUZZLE_SAME)) result.puzzling = placed; // part of it done, or more of it to do
        result.target = "clicked " + step.clicks.map(c => (c.id >> 16) + ":" + (c.id & 65535)).join(", ");
        await talkOn();
        return;
    }
    const toCheck = Words.checked(step.why, inv);
    if (toCheck.length) {
        result.target = "Check " + toCheck.map(i => i.name).join(", ");
        for (const i of toCheck) { sdk.client.write.useItem(i.slot, i.options.find(o => /^check$/i.test(o ?? ""))); await sdk.client.actions.waitForTicks(2); await talkOn(); }
        return;
    }
    const lock = await Questing.turnLock({ sdk, text: step.why });
    if (lock) { result.click = lock; result.target = lock.message; await talkOn(); return; }
    const led = await Questing.followArrow({ sdk, actions, text: step.why, talkOn });
    if (led) { result.click = led; result.target = led.message; return; }
    // A puzzle with nothing lit: it is shut, or no piece of it is in hand.
    if (step.helper?.kind === "PuzzleStep" && again) {
        const pick = () => Questing.pickPiece({ sdk, text: step.why, again });
        let next = await pick();
        if (!next) {
            const shut = await Questing.openPuzzle({ sdk, actions, worked, text: step.why, through });
            if (shut) {
                Object.assign(result, shut);
                if (shut.click?.success === false) return;
                const lit = await again();
                next = lit && lit.do !== "qh-words" ? { next: lit } : await pick();
            }
        }
        if (next?.next?.do === "qh-widget") return playWords({ sdk, actions, step: next.next, result, through, talkOn, again, world, tries, edible });
        if (next?.click) { result.click = next.click; result.target = next.click.message; return; }
        if (next || result.click) return;
    }
    const enchanted = await Questing.castCarried({ sdk, text: step.why });
    if (enchanted) { result.click = enchanted; result.target = enchanted.message; return; }
    const hit = Words.inView(step.why, { npcs: sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], locs: sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? [], ground: sdk.client.read.getGroundItems?.({ radius: 15 }) ?? [] });
    const sought = hit ? null : await Questing.toSomebody({ sdk, actions, text: step.why, npcsNamed: names => world.npcsNamed(names, onMap(sdk, sdk.client.read.location(sdk.client.read.self()))), tries });
    if (sought) { result.click = sought; result.target = sought.message; return; }
    if (!hit) { result.target = "nothing the words name is in view"; return; }
    result.target = hit.target.name + "@" + hit.target.x + "," + hit.target.y;
    const act = () => hit.on === "ground" ? actions.pickupItem(hit.target, { timeoutTicks: 20 }) : hit.on === "npc" ? actions.interactNpc(hit.target, hit.option, { timeoutTicks: 30 }) : actions.interactLoc(hit.target, hit.option, { timeoutTicks: 30 });
    if (hit.on === "ground") result.click = await Questing.clickAndTalk({ sdk, act, through, target: hit.target, talkOn, gets: [hit.target.id] });
    else { result.click = await through(await act(), act, hit.target); await talkOn(); }
}

module.exports = { playWords };
