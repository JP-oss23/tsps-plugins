"use strict";

// Steps on its own ground: the house and the farming patches.
const Construction = require("./Construction.LivingPlayer");
const World = require("./World.LivingPlayer");
const { bagItems } = require("./Bag.LivingPlayer");
const Farming = require("./Farming.LivingPlayer");
const Activity = require("./Activity.LivingPlayer");

/** `step.do === "construct"` */
async function doConstruct(during) {
    const { step, sdk, result, actions, danger, walkMs, walkTile } = during;
    // Construction (Construction.next): buy a house from an estate agent; leave the house by its portal; or enter by the house portal
    // in building mode, Build the piece on its space and Remove it, again while the materials last (sdk.client.actions.buildFurniture,
    // removeFurniture), then out by the portal. Judged by Construction XP.
    const rx = n => new RegExp("^" + String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    const inside = () => Construction.inHouse(sdk.client.read.location(sdk.client.read.self()));
    const saidSince = since => World.gameSays(sdk, 10).filter(m => (m.serial ?? 0) > since).map(m => m.text);
    const lastSerial = () => (sdk.client.read.getChat?.({ limit: 1 }) ?? []).at(-1)?.serial ?? 0;
    result.construct = [];
    const note = m => { if (result.construct.length < 6) result.construct.push(String(m).slice(0, 70)); };
    const leave = async () => {
        const up = await Construction.goUp({ sdk, actions });
        if (up !== "ok") note("up: " + up);
        // The exit portal is the only Portal inside.
        const r = await actions.interactLoc(/^portal$/i, "Enter", { timeoutTicks: 30 });
        for (let t = 0; t < 8 && inside(); t++) await sdk.client.actions.waitForTicks(1);
        if (inside()) note("leave: " + String(r?.message ?? r?.reason ?? "still inside"));
        result.outOfHouse = !inside();
    };
    if (step.action === "buy-house") {
        result.walk = await walkTile(step.area, 4, walkMs(step.area));
        if (!result.walk || result.walk === "ok") {
            const since = lastSerial();
            const r = await actions.interactNpc(/^estate agent$/i, "Talk-to", { timeoutTicks: 30 });
            if (r?.success === false) note("talk: " + String(r.message ?? r.reason));
            else {
                const d = await actions.navigateDialog?.(["How can I get a house?", "Yes please!"], { timeoutTicks: 30 });
                if (d?.success === false) note("dialogue: " + String(d.message ?? d.reason));
                for (let t = 0; t < 6 && !result.bought; t++) { await sdk.client.actions.waitForTicks(1); result.bought = saidSince(since).some(l => /house portal/i.test(l)); }
                await actions.dismissBlockingUI?.();
            }
        }
    } else if (step.action === "visit") {
        result.walk = await walkTile(step.area, 3, walkMs(step.area));
        if (!result.walk || result.walk === "ok") {
            const r = await actions.interactLoc(/^portal$/i, "Home", { timeoutTicks: 30 });
            for (let t = 0; t < 8 && !inside(); t++) await sdk.client.actions.waitForTicks(1);
            if (!inside()) note("portal: " + String(r?.message ?? r?.reason ?? "did not get in"));
        }
    } else if (step.action === "leave") {
        if (inside()) await leave(); else result.outOfHouse = true;
    } else if (step.action === "sawmill") {
        // Planks: an operator's Buy-plank opens a make menu of logs; the log picked, All of them (the fee per plank is taken in coins).
        result.walk = await walkTile(step.area, 4, walkMs(step.area));
        if (!result.walk || result.walk === "ok") {
            const planks = () => bagItems(sdk).filter(i => rx(step.plank).test(i.name)).reduce((t, i) => t + (i.amount ?? 1), 0);
            const before = planks();
            const r = await actions.interactNpc(/^sawmill operator$/i, step.option ?? "Buy-plank", { timeoutTicks: 30 });
            if (r?.success === false) note("operator: " + String(r.message ?? r.reason));
            else {
                const made = await actions.makeFromMenu(Construction.millLabel(step.menu), 28, { timeoutTicks: 30 });
                if (made?.success === false) note("menu: " + String(made.message ?? made.reason));
                for (let t = 0; t < 4 && planks() === before; t++) await sdk.client.actions.waitForTicks(1);
            }
            result.planks = planks() - before;
        }
    } else if (typeof actions.buildFurniture !== "function" || (step.action === "build-room" && typeof actions.buildRoom !== "function")) {
        note("the player SDK has no " + (step.action === "build-room" ? "buildRoom" : "buildFurniture") + " (TSPS feat/sdk-skill-rows-farming-hunter)");
    } else {
        if (!inside()) {
            result.walk = await walkTile(step.area, 3, walkMs(step.area));
            if (!result.walk || result.walk === "ok") {
                const since = lastSerial();
                const r = await actions.interactLoc(/^portal$/i, "Build mode", { timeoutTicks: 30 });
                for (let t = 0; t < 8 && !inside(); t++) await sdk.client.actions.waitForTicks(1);
                if (saidSince(since).some(l => /do not own a house/i.test(l))) { result.noHouse = true; note("no house"); }
                else if (!inside()) note("portal: " + String(r?.message ?? r?.reason ?? "did not get in"));
            }
        }
        // What stands below the house: down first. A way down that is not there any more is built again.
        let down = "ok";
        if (inside() && step.down && step.action !== "dig") {
            down = await Construction.goDown({ sdk, actions, down: step.down });
            if (down !== "ok") { note("down: " + down); if (/^no .* in the house$/.test(down)) result.stairsGone = step.down.piece; }
        }
        // The first room under the way down, by its own question.
        if (step.action === "dig" && inside()) {
            const dug = await Construction.goDown({ sdk, actions, down: step.down, dig: true });
            if (dug === "ok") result.roomBuilt = step.room.name;
            else { note("dig: " + dug + (sdk.client.read.getDialog?.()?.text ? ", " + sdk.client.read.getDialog().text : "")); await actions.dismissBlockingUI?.(); if (/^no .* in the house$/.test(dug)) result.stairsGone = step.down.piece; }
        }
        // The way down stays: no Remove after it. One that stands from before counts.
        if (step.action === "build-stairs" && inside()) {
            const r = await Construction.buildPiece({ actions, step }), stands = () => Boolean(sdk.client.read.findNearbyLoc?.(rx(step.method), { radius: 60 }));
            if (r?.success === false && !stands()) note("build: " + String(r.message ?? r.reason)); else result.stairsBuilt = step.method;
        }
        // A new room through a doorway (sdk.client.actions.buildRoom): the game's refusal (level, coins, the house's size) is remembered.
        if (step.action === "build-room") {
            if (inside() && down === "ok" && Construction.roomStands(step, sdk.client.read.getNearbyLocs?.({ radius: 60 }) ?? [])) result.roomBuilt = step.room.name;
            else if (inside() && down === "ok") {
                const r = await actions.buildRoom(step.room.id, { timeoutTicks: 20 });
                if (r?.success === false) { note("room: " + String(r.message ?? r.reason)); if (r.reason === "refused") result.roomRefused = String(r.message ?? "refused"); }
                else result.roomBuilt = step.room.name;
            }
        }
        // A room step builds no furniture this time.
        const sets = ["build-room", "dig", "build-stairs"].includes(step.action) || down !== "ok" ? 0 : Math.max(1, step.sets ?? 1);
        let built = 0, swapped = false;
        const buildOnce = () => Construction.buildPiece({ sdk, actions, step });
        for (let n = 0; n < sets && inside() && !danger.flee; n++) {
            let r = await buildOnce();
            // Every space taken (a piece left from an earlier visit): that piece comes out first, as a player clears the space.
            if (r?.reason === "no_space") {
                // (Or one of the pieces it is made from, left half way.)
                const old = Construction.standing(step, sdk.client.read.getNearbyLocs?.({ radius: 60 }) ?? []);
                if (old && (await actions.removeFurniture(old.loc, { timeoutTicks: 20 }))?.success !== false) { swapped = old.other; r = await buildOnce(); }
            }
            if (r?.success === false) { const box = sdk.client.read.getDialog?.()?.text; note("build: " + String(r.message ?? r.reason) + (box ? ", " + box : "")); await actions.dismissBlockingUI?.(); break; }
            built += 1;
            // In place of another piece, the last stays: it may be the way out (the oubliette's ladder).
            if (swapped && n === sets - 1) break;
            const out = await actions.removeFurniture(r.built, { timeoutTicks: 20 });
            if (out?.success === false) { note("remove: " + String(out.message ?? out.reason)); break; }
        }
        result.built = built;
        // Out of materials: out by the portal now, to the bank or the shop.
        const held = Construction.setsHeld({ holds: n => ({ worn: 0, carried: bagItems(sdk).filter(i => rx(n).test(i.name)).reduce((t, i) => t + (i.amount ?? 1), 0), banked: 0 }), has: () => false }, { inputs: step.inputs ?? [] });
        if (inside() && held < 1 && !["build-room", "dig", "build-stairs"].includes(step.action)) await leave();
    }
}

/** `step.do === "farm" && step.action === "raise"` */
async function doRaise(during) {
    const { step, result, sdk, actions, walkMs, walkTile } = during;
    // Raising a sapling (Farming.raiseStep): water the seedling or sow the seed from the bag; fill an empty plant pot at its patch
    // (raked first: TSPS fills a pot only from an empty, weeded patch). Judged by the next item of the chain appearing in the bag.
    const rx = n => new RegExp("^" + String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    const count = n => bagItems(sdk).filter(i => rx(n).test(i.name)).reduce((t, i) => t + (i.amount ?? 1), 0);
    const want = step.stage === "fill" ? step.filled : null;
    if (step.stage === "fill") {
        result.walk = await walkTile(step.area, 3, walkMs(step.area));
        const p = step.patch;
        const patchLoc = () => (sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? []).filter(l => Math.max(Math.abs(l.x - p.x), Math.abs(l.y - p.y)) <= 1).sort((a, b) => (b.id === p.id) - (a.id === p.id))[0] ?? null;
        for (let n = 0; n < 4 && (!result.walk || result.walk === "ok"); n++) {
            const loc = patchLoc();
            if (!loc) { result.raised = "no patch in view"; break; }
            if ((loc.options ?? []).some(o => /^rake$/i.test(o))) { await actions.interactLoc(loc, "Rake"); for (let t = 0; t < 25 && (patchLoc()?.options ?? []).some(o => /^rake$/i.test(o)); t++) await sdk.client.actions.waitForTicks(1); continue; }
            const before = count(want);
            const r = await actions.useItemOnLoc(rx(step.pot), loc);
            for (let t = 0; t < 6 && count(want) === before; t++) await sdk.client.actions.waitForTicks(1);
            result.raised = count(want) > before ? "filled a plant pot" : "fill: " + String(r?.message ?? r?.reason ?? "the pot stayed empty").slice(0, 60);
            break;
        }
    } else {
        const [a, b] = step.use;
        const before = count(a);
        const r = await actions.useItemOnItem(rx(a), rx(b));
        for (let t = 0; t < 6 && count(a) === before; t++) await sdk.client.actions.waitForTicks(1);
        result.raised = count(a) < before ? (step.stage === "sow" ? "sowed " + a : "watered " + a) : step.stage + ": " + String(r?.message ?? r?.reason ?? "nothing happened").slice(0, 60);
    }
}

/** `step.do === "farm"` */
async function doFarm(during) {
    const { result, sdk, actions, step, danger, life, walkMs, walkTile } = during;
    // At a patch: rake the weeds, plant the seed, harvest or pick a grown crop (and plant again), clear a dead one, or see it still
    // growing and come back later (Farming.atPatch, from the patch's look as the client shows it). Its planted patches are its memory.
    result.walk = await walkTile(step.area, 3, walkMs(step.area));
    let farm = Farming.pruned(life?.farm ?? {}, Date.now());
    const p = step.patch;
    const seedRe = step.seed ? new RegExp("^" + String(step.seed).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i") : null;
    const seedsHeld = () => seedRe ? bagItems(sdk).filter(i => seedRe.test(i.name)).reduce((t, i) => t + (i.amount ?? 1), 0) : 0;
    const patchLoc = () => Farming.patchLoc(sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? [], p, sdk.client.read.getPlayer());
    const lookChanged = async (before, ticks) => { for (let t = 0; t < ticks; t++) { await sdk.client.actions.waitForTicks(1); const now2 = patchLoc(); if (!now2 || now2.id !== before?.id || String(now2.options) !== String(before?.options)) return true; } return false; };
    result.farmed = [];
    if (!result.walk || result.walk === "ok") for (let n = 0; n < 12 && !danger.flee; n++) {
        const loc = patchLoc(), what = Farming.atPatch(loc, p);
        if (bagItems(sdk).length >= 28 && Farming.needsRoom(what.do)) { result.farmed.push("no room in the bag"); break; }
        if (what.do === "lost") { result.farmed.push("no patch in view"); farm = Farming.looked(farm, p.id, Date.now(), "lost"); break; }
        if (what.do === "wait") { result.farmed.push("wait: " + what.why); result.waiting = what.why; farm = Farming.looked(farm, p.id, Date.now(), what.why); break; }
        if (what.do === "plant") {
            if (!seedRe || seedsHeld() < (step.count ?? 1)) { result.farmed.push("empty, no seeds"); farm = Farming.looked(farm, p.id, Date.now(), "harvested"); break; }
            // A vine patch is treated first; one treated already keeps the saltpetre.
            if (step.treat && bagItems(sdk).some(i => i.name === step.treat)) { await actions.useItemOnLoc(Activity.exactly(step.treat), loc); await sdk.client.actions.waitForTicks(3); }
            const before = seedsHeld();
            const r = await actions.useItemOnLoc(seedRe, loc);
            for (let t = 0; t < 6 && seedsHeld() === before; t++) await sdk.client.actions.waitForTicks(1);
            if (seedsHeld() < before) { result.planted = true; result.farmed.push("planted " + step.seed); farm = Farming.planted(Farming.looked(farm, p.id, Date.now(), "harvested"), p, step.method, Date.now()); }
            else result.farmed.push("plant: " + String(r?.message ?? "the seed did not go in").slice(0, 60));
            break;
        }
        // Rake, Harvest, Pick, Clear: one click, then wait while it works (the look changes, or the bag stops filling).
        const r = await actions.interactLoc(loc, what.do);
        if (r?.success === false) { result.farmed.push(what.do + ": " + String(r.message ?? r.reason ?? "failed").slice(0, 60)); break; }
        const bag0 = bagItems(sdk).length;
        await lookChanged(loc, what.do === "Rake" ? 25 : 40);
        result.farmed.push(what.do);
        // A tree's or bush's health checked: it stays its own (fruit, berries, the axe next). Picked, harvested, dug up or cleared: free.
        if (/^(harvest|pick(-[a-z]+)?)$/i.test(what.do)) farm = Farming.looked(farm, p.id, Date.now(), "harvested");
        if (/^(clear|dig-up|dig)$/i.test(what.do)) farm = Farming.looked(farm, p.id, Date.now(), "cleared");
        if (what.do === "Check-health") { result.checked = true; farm = Farming.looked(farm, p.id, Date.now(), "checked"); }
        if (bagItems(sdk).length >= 28 && bagItems(sdk).length > bag0) break;
    }
    result.farm = farm;
}

module.exports = { doConstruct, doRaise, doFarm };
