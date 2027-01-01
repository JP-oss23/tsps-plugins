"use strict";

// Steps that keep it alive: running from a fight, and getting its things back after a death.
const Danger = require("./Danger.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const Fighting = require("./Fighting.LivingPlayer");
const { bagItems } = require("./Bag.LivingPlayer");
const World = require("./World.LivingPlayer");
const { nearestBank } = require("./Nearest.LivingPlayer");

/** `step.do === "flee"` */
async function doFlee(during) {
    const { sdk, result, walkTile, tileBlocked, here, persona, lvAll, life, poss, now, plan, world } = during;
    // Leave rather than fight back: to the nearest bank booth on the map (banks are safe), else a few tiles back the way it came.
    // A bank in reach of what attacks it is no refuge (seen live: Hazel, 4 hitpoints, fled to Draynor's bank again and again
    // while a Dark wizard beside it kept casting): run the other way from the attacker, and remember the area as dangerous, so the
    // next flee picks another bank (nearestBank passes over dangerous areas).
    const attacker = Danger.threats({ npcs: sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? [], me: sdk.client.read.getPlayer?.() ?? {} })[0] ?? null;
    if (attacker) during.places = Places.note(during.places, Danger.areaKey(here, Places), false, now);
    const bank = await nearestBank(world, plan, here, { places: during.places, now, radius: 120, coins: poss.coins.carried });
    // The danger hitting it now outranks one it remembers (seen live: Lapper and Fresh 1, fleeing Draynor's dark wizards, had
    // every flee refused, "danger there (jail guard)", and stood being hit: 86 of Lapper's 87 steps). Where to run: the bank, else away
    // from the attacker by the first way not into a remembered danger (Danger.escapes), and then it runs, refused by nothing (depth 2).
    const remembered = Danger.toAvoid(life?.dangers, { level: Fighting.combatLevel(lvAll), persona, now: Date.now() }).filter(d => !Danger.onRoute([here], [d]));
    const clear = t => !tileBlocked(t) && !Danger.onRoute([t], remembered);
    const ways = attacker ? Danger.escapes(here, attacker, 20) : [{ x: here.x + 12, y: here.y, z: here.z ?? 0 }];
    const tile = bank && !(attacker && Danger.inReachOf(bank, attacker)) && !Danger.onRoute([bank], remembered) ? bank : ways.find(clear) ?? ways[0];
    result.from = attacker ? (attacker.name ?? "an attacker") + (tile === bank ? "" : ", away from it") : null;
    result.walk = await Danger.runFrom({ first: tile, here, attacker, blocked: tileBlocked, walk: t => walkTile(t, 3, 90000, 2) });
    result.safe = !sdk.client.read.getPlayer?.()?.inCombat;
}

/** `step.do === "recover"` */
async function doRecover(during) {
    const { result, ctx, poss, now, plan, world, persona, lvAll, life, sdk, here, actions, tileBlocked, step, walkMs, walkTile } = during;
    // Check, then the free button and the pay button (a confirmation answered Yes), and the pay button again to take what it paid for.
    const payGrave = async () => {
        const free = world.component("gravestone_generic:freebutton"), pay = world.component("gravestone_generic:paybutton");
        if (free == null || pay == null) return "no grave interface in the cache";
        const checked = await actions.interactNpc(/^grave$/i, "Check", { timeoutTicks: 20 });
        const group = pay >>> 16, open = () => sdk.client.read.isInterfaceOpen?.(group);
        for (let t = 0; t < 4 && !open(); t++) await sdk.client.actions.waitForTicks(1);
        if (!open()) return "grave did not open (" + String(checked?.message ?? "").slice(0, 40) + ")";
        const n0 = bagItems(sdk).length;
        sdk.client.write.clickComponent(free, 1); await sdk.client.actions.waitForTicks(1);
        for (let i = 0; i < 2; i++) {
            if (!open()) break;
            sdk.client.write.clickComponent(pay, 1); await sdk.client.actions.waitForTicks(2);
            const d = sdk.client.read.getDialog?.(), texts = (d?.options ?? []).map(o => String(o.text ?? o));
            if (texts.length) { const yes = texts.findIndex(t => /^yes/i.test(t)); sdk.client.write.clickDialog(yes < 0 ? 0 : yes); await sdk.client.actions.waitForTicks(2); }
        }
        const said = World.gameSays(sdk, 3).map(m => m.text).join(" / ");
        return bagItems(sdk).length > n0 ? "paid and took " + (bagItems(sdk).length - n0) : "could not pay (" + said.slice(0, 60) + ")";
    };
    // Straight to the gravestone, though it lies where it died (only other dangers on the way are walked round), running.
    result.walk = await walkTile(step.tile, 6, walkMs(step.tile), 0, step.tile);
    // TSPS's grave is an NPC named "Grave" (world/gravestones: Check, Loot), shown only to its owner; Loot takes back what is free.
    const grave = sdk.client.read.findNearbyNpc?.(/^grave$/i) ?? sdk.client.read.findNearbyLoc?.(/grave/i);
    result.graveSeen = Boolean(grave);
    if (grave) {
        const freed = await Danger.graveRoom({ sdk, actions });
        if (freed) result.madeRoom = freed;
        const before = bagItems(sdk).length;
        const loot = () => grave.index != null ? actions.interactNpc(/^grave$/i, "Loot", { timeoutTicks: 20 }) : actions.interactLoc(/grave/i, "Loot", { timeoutTicks: 20 });
        let looted = await loot();
        for (let t = 0; t < 3 && bagItems(sdk).length === before; t++) await sdk.client.actions.waitForTicks(1);
        // "I can't reach that!" from a few tiles off (no clear line over a fence): step right beside the grave and click again, each
        // free side in turn, as a player walks round (Danger.besideGrave). Clicking again from the same spot only backs off again.
        if (bagItems(sdk).length === before && /can't reach/i.test(String(looted?.message ?? looted?.reason ?? "")) && grave.x != null) {
            result.beside = [];
            for (const side of Danger.besideGrave(grave, sdk.client.read.getPlayer?.() ?? here, tileBlocked).slice(0, 4)) {
                const w = await actions.walkTo(side.x, side.y, 0, { z: side.z, run: true });
                if (w?.success === false) continue;
                result.beside.push(side.x + "," + side.y);
                looted = await loot();
                for (let t = 0; t < 3 && bagItems(sdk).length === before; t++) await sdk.client.actions.waitForTicks(1);
                if (bagItems(sdk).length > before || !/can't reach/i.test(String(looted?.message ?? looted?.reason ?? ""))) break;
            }
        }
        // Loot takes only the free items; what is worth more waits behind the grave's fee (TSPS world/gravestones: Check opens it, the
        // pay button pays from the bag or the bank, then takes them). A click that took nothing is not a recovery (seen live:
        // LpAlkh 9481 clicked Loot at the Wizards' Tower, took nothing, called it done and walked off without its gear).
        if (bagItems(sdk).length === before && (sdk.client.read.findNearbyNpc?.(/^grave$/i) ?? null)) result.paid = await payGrave();
        result.loot = bagItems(sdk).length > before ? "looted " + (bagItems(sdk).length - before) : (looted?.success && !sdk.client.read.findNearbyNpc?.(/^grave$/i)) ? "looted" : result.paid ?? looted?.message ?? "could not loot";
    }
    // Done when it took its items or the grave is gone (looted already, or its time ran out); a loot that did not happen (attacked,
    // a full bag) keeps the grave for the next step, within its 14 minutes.
    result.graveDone = !grave || /^looted/.test(String(result.loot ?? ""));
    result.wornAgain = await Danger.wearAgain({ sdk, actions, wear: life?.wear }) ?? result.wornAgain;
    // Its things back where something killed it: off at once, running, to a bank out of that danger, else 20 tiles away from it
    // (the owner's rule, 2026-12-19: run to the stone, take its stuff, run off quickly), rather than stand there for the next step.
    if (/^looted/.test(String(result.loot ?? ""))) {
        let at = here; try { const l = sdk.client.read.location(sdk.client.read.self()); at = { x: l.x, y: l.y, z: l.z ?? 0 }; } catch {}
        const near = Danger.toAvoid(life?.dangers, { level: Fighting.combatLevel(lvAll), persona, now: Date.now() }).filter(d => Danger.onRoute([at], [d]));
        if (near.length) {
            const bank = await nearestBank(world, plan, at, { places: during.places, now, radius: 40, coins: poss.coins.carried });
            const off = bank && !Danger.onRoute([bank], near) ? bank : Danger.awayFrom(at, near[0], near[0].radius + 5);
            const w = await ctx.actions.walkTo(off.x, off.y, 3, { z: off.z ?? at.z ?? 0, run: true });
            result.ranOff = (bank === off ? bank.name ?? "a bank" : off.x + "," + off.y) + (w?.success === false ? " (" + String(w.message ?? "").slice(0, 40) + ")" : "");
        }
    }
}

module.exports = { doFlee, doRecover };
