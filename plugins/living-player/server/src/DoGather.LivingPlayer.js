"use strict";

// Steps that take from the world: gathering, chores on objects, traps, laps and fishing.
const Gathering = require("./Gathering.LivingPlayer");
const { bagItems } = require("./Bag.LivingPlayer");
const Activity = require("./Activity.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const Questing = require("./Questing.LivingPlayer");
const Agility = require("./Agility.LivingPlayer");
const Interaction = require("./Interaction.LivingPlayer");
const World = require("./World.LivingPlayer");
const Rewards = require("./Rewards.LivingPlayer");
const Hunter = require("./Hunter.LivingPlayer");
const Life = require("./Life.LivingPlayer");
const { lastSerial, recentMessages, cannotReach, openPouchesNow } = require("./Reaching.LivingPlayer");
const { WILD, reachableSpot, shoreBeside } = require("./Nearest.LivingPlayer");

/** `step.do === "gather"` */
async function doGather(during) {
    const { now, step, result, sdk, actions, gatherLoop, routeFailed, walkMs, walkTile } = during;
    // Walk to the area, then work the nearest tree or rock offering the option until the inventory is full or the session ends.
    const mask = Gathering.toWear(step, sdk.client.read.getEquipment?.(), bagItems(sdk));
    if (mask) result.wore = (await actions.equipItem(Activity.exactly(mask)))?.success ? mask : mask + ": not worn";
    result.walk = await walkTile(step.area, 4, walkMs(step.area));
    await routeFailed(step.area, result.walk);
    const targets = "(" + (step.targets ?? [step.target]).map(t => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")";
    // Reached through an NPC (rune essence: a wizard's Teleport, Gathering.placeFor `via`): with none of its rocks in view it asks the
    // NPC, and judges the Teleport by where it then stands (the mine is far from any path). Out again by the mine's portal, below.
    const inView = () => (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(o => new RegExp("^" + targets + "$", "i").test(o.name));
    let through = null;
    if (step.via && !inView().length) {
        const pos = () => { const p = sdk.client.read.getPlayer(); return { x: p.x, y: p.y, z: p.z ?? 0 }; };
        const from = pos();
        const who = new RegExp("^(" + step.via.npcs.map(n => String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")$", "i");
        const r = await actions.interactNpc(who, step.via.option, { timeoutTicks: 30 });
        for (let t = 0; t < 20 && !through; t++) { await sdk.client.actions.waitForTicks(1); const p = pos(); if (Math.max(Math.abs(p.x - from.x), Math.abs(p.y - from.y)) > 15 || p.z !== from.z) through = from; }
        result.via = through ? step.via.option : "no " + step.via.option + ": " + String(r?.message ?? r?.reason ?? "").slice(0, 60);
    }
    // In the mine the rocks stand in its corners, 16 to 22 tiles from where the Teleport puts it (live playtest 2026-12-20: Aubury's
    // Teleport lands at 2913,4832, the nearest Rune Essence at 2925,4848): the nearest in the mine is its place.
    const rock = through ? sdk.client.read.findNearbyLoc?.(new RegExp("^" + targets + "$", "i"), { radius: 32, option: step.option }) : null;
    if (through) result.rock = rock ? rock.x + "," + rock.y : "none in the mine";
    const near = rock ? [rock] : inView();
    result.seen = near.length;
    const before = bagItems(sdk).filter(i => step.products.some(p => Activity.exactly(p).test(i.name))).length;
    // Through a teleport the area (the NPC) is not where the rocks are: the loop stays among them.
    result.gathered = result.cutOff || (step.via && !through && !near.length) ? "no way in" : await gatherLoop({ target: targets, option: step.option, area: rock ? { x: rock.x, y: rock.y, z: rock.z ?? 0 } : step.area, ms: (step.sessionMinutes ?? 10) * 60000, watch: step.watch ?? null, products: step.products ?? [] });
    const got = bagItems(sdk).filter(i => step.products.some(p => Activity.exactly(p).test(i.name))).length - before;
    // Out of a mine it was teleported to, by its portal, as a player leaves it (the bank and every other step are outside).
    if (step.via && (through || near.length)) {
        const portal = sdk.client.read.findNearbyLoc?.(/^portal$/i, { radius: 32 });
        if (portal) { await actions.interactLoc(portal, portal.options?.find(o => /^(use|exit|enter)$/i.test(o)) ?? "Use", { timeoutTicks: 40 }); await sdk.client.actions.waitForTicks(4); result.left = portal.x + "," + portal.y; }
        else result.left = "no portal in view";
    }
    // Leaving for its safety says nothing about the rocks: only a real try is remembered.
    if (!result.fareAsked && !/^left: /.test(String(result.gathered ?? ""))) during.places = Places.note(during.places, step.k, got > 0, now);
    // Nothing at all, though the loop works any such tree or rock within 15 tiles: the whole block gave nothing (a guild it may not
    // enter, a mine worked out), so the next site is chosen outside it (seen live: a bot chose the Crafting Guild's silver
    // at 2941,3285 and then 2941,3288, a different 8x8 area of the same block).
    // Watched the whole time (a stall's guard) says nothing about the block: only that stall is noted, above.
    if (got === 0 && !result.fareAsked && !/^(left|watched): /.test(String(result.gathered ?? ""))) during.places = Places.note(during.places, Places.cutKey(step.area.x, step.area.y), false, now);
}

/** `["milk", "pick", "mill", "flour", "talk", "shear", "spin", "loc"].includes(step.do)` */
async function doChore(during) {
    const { result, step, questDone, sdk, watchScene, actions, throughDoors, approach, plan, here, life, now } = during;
    // Cook's Assistant's errands (Questing). Each is judged by the item it brings (or the quest tab, for the talk).
    const holds = name => bagItems(sdk).some(i => Activity.exactly(name).test(i.name));
    const go = async (at, tolerance = 2) => { const r = await actions.walkTo(at.x, at.y, tolerance, { z: at.z ?? 0, run: true }); return r?.success === false ? "failed: " + String(r.message ?? "").slice(0, 60) : "ok"; };
    // Underground with no planned way in (the Wizards' Tower basement): walk to the ladder above and climb down first.
    const climbVia = async () => {
        // Underground with its errand on the surface (the skull taken from the Wizards' Tower basement, the coffin next): climb
        // out by the nearest ladder or stairs in view that offers Climb-up, as a player does (seen 2026-12-18: Spook stood at the
        // altar asking for a route to Lumbridge until its session ended).
        if (Questing.climbOut(here, step.at)) {
            const up = sdk.client.read.findNearbyLoc?.(/^(ladder|staircase|stairs)$/i, { radius: 32, option: "Climb-up" });
            if (up) {
                if (Math.max(Math.abs(up.x - here.x), Math.abs(up.y - here.y)) > 2) result.walk = await go({ x: up.x, y: up.y, z: here.z ?? 0 }, 2);
                await actions.interactLoc(up, "Climb-up", { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(3); result.climbed = "up " + up.x + "," + up.y;
            }
            return;
        }
        if (!(step.via && here.y < step.via.below && step.at.y >= step.via.below)) return;
        result.walk = await go(step.via.ladder, 3);
        const ladder = sdk.client.read.findNearbyLoc?.(/^ladder$/i, { radius: 8, option: step.via.option });
        if (ladder) { await actions.interactLoc(ladder, step.via.option, { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(3); result.climbed = ladder.x + "," + ladder.y; }
    };
    result.quest = step.questName;
    if (step.do === "milk") {
        // The dairy cow is a map object, not an NPC. Milk it (its option), else use the bucket on it.
        const fields = Questing.dairyCows({ sdk, here, skip: f => Places.avoid(during.places, Places.key("dairy", f.x, f.y), now) });
        for (const field of fields) {
            result.walk = await go(field, 5);
            // The cow stands in a gated pen (seen in game: the cow at 3172, 3317, the gate at 3176-3177, 3315). Milk it; if that does
            // not reach it, walk to the cow (approach: the planner opens the pen's gate) and milk again.
            let milked = await actions.interactLoc(/^dairy cow$/i, "Milk", { timeoutTicks: 20 });
            if (!holds("Bucket of milk") && await approach(sdk.client.read.findNearbyLoc?.(/^dairy cow$/i))) milked = await actions.interactLoc(/^dairy cow$/i, "Milk", { timeoutTicks: 20 });
            if (!holds("Bucket of milk")) { await actions.useItemOnLoc?.(/^bucket$/i, /^dairy cow$/i); await sdk.client.actions.waitForTicks(6); }
            during.places = Places.note(during.places, Places.key("dairy", field.x, field.y), holds("Bucket of milk"), now);
            result.errand = holds("Bucket of milk") ? "milked" : String(milked?.message ?? "no milk").slice(0, 60);
            if (holds("Bucket of milk")) break;
        }
        if (!fields.length) result.errand = "no dairy cow field left to try";
    } else if (step.do === "shear") {
        // Shear sheep in Fred's field until it has enough wool or the bag is full; a sheared sheep regrows in 50 ticks (Wiki) and some
        // run off ("Persistence is the key"), so a miss is retried on another. A fenced field: walk to a sheep once (approach) and shear again.
        result.walk = await go(step.at, 6);
        const wool = () => bagItems(sdk).filter(i => /^wool$/i.test(i.name)).length;
        const start = wool();
        let misses = 0, opened = false;
        // A sheep that got away ("The... whatever it is... manages to get away from you!") is left for another: the nearest one clicked
        // again and again kept Quest 01 at one sheep for 11 minutes (seen live).
        const gotAway = new Set();
        // The Thing (a creature dressed as a sheep) is learned by its NPC id the first time it escapes, and never sheared again.
        const shun = [...(life?.shunNpcs ?? [])];
        for (let i = 0; i < 60 && wool() - start < step.want && bagItems(sdk).length < 28 && misses < 6; i++) {
            const had = wool(), since = lastSerial(sdk);
            const sheep = Questing.nextSheep(sdk.client.read.getNearbyNpcs?.({ radius: 14 }) ?? [], gotAway, shun);
            if (!sheep && gotAway.size) gotAway.clear();
            const sheared = await actions.interactNpc(sheep ?? /^sheep$/i, "Shear", { timeoutTicks: 15 });
            await sdk.client.actions.waitForTicks(1);
            if (wool() > had) { misses = 0; continue; }
            misses += 1;
            const tried = sheep?.index ?? sheared?.npc?.index;
            if (tried != null) gotAway.add(tried);
            const thingId = sheep?.id ?? sheared?.npc?.id;
            // The Thing rears and runs 3 ticks after the click (SheepShearer.Quest.js): its message may not be in yet.
            if (thingId != null && !shun.includes(thingId) && !Questing.thingGotAway(recentMessages(sdk, since))) await sdk.client.actions.waitForTicks(2);
            if (thingId != null && !shun.includes(thingId) && Questing.thingGotAway(recentMessages(sdk, since))) { shun.push(thingId); result.shunNpcs = [...shun]; }
            // What the client saw on a miss (seen seen live: a bot with shears, 0 wool in two steps, no reason kept).
            if ((result.shearMisses ??= []).length < 4) result.shearMisses.push({ click: String(sheared?.message ?? sheared?.reason ?? (sheared?.success ? "ok" : "failed")).slice(0, 60),
                sheep: sheared?.target ? sheared.target.x + "," + sheared.target.y + " " + (sheared.target.options ?? []).join("/") : null, messages: recentMessages(sdk, since).slice(0, 2) });
            if (!opened && misses >= 2) { opened = true; await approach(sdk.client.read.findNearbyNpc?.(/^sheep$/i, { option: "Shear" })); }
        }
        result.errand = "sheared " + (wool() - start) + " wool";
    } else if (step.do === "spin") {
        // Up to the wheel and spin every wool into balls in the make menu; judged by the balls it holds.
        result.walk = await go(step.at, 3);
        const balls = () => bagItems(sdk).filter(i => /^ball of wool$/i.test(i.name)).length;
        const start = balls();
        // The castle wheel is reached from inside its room only (seen 2026-12-17: from 3207,3212 "I can't reach that!"): when the game
        // says so, walk to the wheel itself with the SDK's walk (the route planner opens the room's door) and click again.
        const since = lastSerial(sdk);
        const clicked = await actions.interactLoc(/^spinning wheel$/i, "Spin", { timeoutTicks: 20 });
        const wheel = sdk.client.read.findNearbyLoc?.(/^spinning wheel$/i);
        const blocked = Boolean(wheel && cannotReach(sdk, since));
        if (blocked && await approach(wheel)) await actions.interactLoc(wheel, "Spin", { timeoutTicks: 20 });
        let made = await actions.makeFromMenu(/ball of wool/i, 28);
        // Audit lead (wheel issue): what the client saw, then the other way a player opens the same menu: wool used on the wheel
        // (Spinning.Crafting.js handles both; MakeScript uses this one).
        const me2 = sdk.client.read.location(sdk.client.read.self());
        result.spin = { at: me2 ? me2.x + "," + me2.y + "," + me2.z : null, wheel: wheel ? (wheel.x + "," + wheel.y + "," + (wheel.z ?? "?")) : "not in view", reach: blocked ? "could not reach" : "ok",
            wool: bagItems(sdk).filter(i => /^wool$/i.test(i.name)).length, click: String(clicked?.message ?? (clicked?.success ? "ok" : "failed")).slice(0, 50),
            menu: String(made?.message ?? (made?.success ? "ok" : "none")).slice(0, 50), messages: recentMessages(sdk, since) };
        // Live (a bot-12-17): two tiles from the castle wheel, Spin and wool-on-wheel both end idle with no message and no
        // menu, so no "can't reach" ever triggered the walk. No menu at all: walk to the wheel (the SDK's walk opens the room's door)
        // and click again, before the other way of opening the menu.
        // A tile next to the wheel can be on the far side of a wall (owner, 2026-12-17: the bot stood at 3209,3211, outside the
        // room, with the wheel at 3209,3212 through the wall). So try each side of the wheel the planner reaches exactly, stand
        // there and click again, until the menu opens: a side that answers is a side in the same room.
        if (!made?.success && wheel) {
            result.spin.sides = [];
            const z = wheel.z ?? here.z ?? 0;
            for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
                const side = { x: wheel.x + dx, y: wheel.y + dy, z };
                const at3 = sdk.client.read.location(sdk.client.read.self());
                let route = null;
                try { route = await plan?.(side.x, side.y, z, { exact: true }); } catch { route = null; }
                if (plan && route?.result !== "planned") { result.spin.sides.push(side.x + "," + side.y + ": no route"); continue; }
                if (!(at3 && at3.x === side.x && at3.y === side.y)) await actions.walkTo(side.x, side.y, 0, { z, run: true });
                await actions.interactLoc(wheel, "Spin", { timeoutTicks: 20 });
                made = await actions.makeFromMenu(/ball of wool/i, 28);
                const me3 = sdk.client.read.location(sdk.client.read.self());
                result.spin.sides.push(side.x + "," + side.y + ": stood " + (me3 ? me3.x + "," + me3.y : "?") + ", " + (made?.success ? "menu" : "no menu"));
                if (made?.success) break;
            }
        }
        if (!made?.success && wheel) {
            const used = await actions.useItemOnLoc(/^wool$/i, /^spinning wheel$/i, { timeoutTicks: 20 });
            made = await actions.makeFromMenu(/ball of wool/i, 28);
            result.spin.useOn = String(used?.message ?? (used?.success ? "ok" : "failed")).slice(0, 50) + " / " + String(made?.message ?? (made?.success ? "menu ok" : "no menu")).slice(0, 40);
        }
        if (!made?.success) result.errand = String(made?.message ?? "no menu").slice(0, 60);
        for (let t = 0, last = -1; t < 90; t++) { await sdk.client.actions.waitForTicks(2); const b = balls(); if (!bagItems(sdk).some(i => /^wool$/i.test(i.name))) break; if (b === last && t > 6) break; last = b; }
        result.errand = result.errand ?? "spun " + (balls() - start) + " balls of wool";
    } else if (step.do === "pick") {
        result.walk = await go(step.at, 6);
        let picked = await actions.interactLoc(/^wheat$/i, "Pick", { timeoutTicks: 20 });
        // The wheat field is fenced like the cows' pen: walk to the wheat (approach) and pick again.
        if (!holds("Grain") && await approach(sdk.client.read.findNearbyLoc?.(/^wheat$/i, { option: "Pick" }))) picked = await actions.interactLoc(/^wheat$/i, "Pick", { timeoutTicks: 20 });
        for (let t = 0; t < 3 && !holds("Grain"); t++) await sdk.client.actions.waitForTicks(1);
        result.errand = holds("Grain") ? "picked grain": String(picked?.message ?? "no grain").slice(0, 60);
    } else if (step.do === "mill" || step.do === "flour") {
        // Up to the hopper, grain in, operate the controls; down to the bin, the pot on it.
        if (step.do === "mill") {
            result.walk = await go(step.at, 3);
            const poured = await actions.useItemOnLoc(/^grain$/i, /^hopper$/i, { timeoutTicks: 20 });
            const operated = await actions.interactLoc(/^hopper controls$/i, "Operate", { timeoutTicks: 20 });
            result.mill = [String(poured?.message ?? "").slice(0, 50), String(operated?.message ?? "").slice(0, 50)];
        }
        result.walk = await go(step.bin ?? step.at, 3);
        const filled = await actions.useItemOnLoc(/^pot$/i, /^flour bin$/i, { timeoutTicks: 20 });
        if (!holds("Pot of flour")) await actions.interactLoc(/^flour bin$/i, "Empty", { timeoutTicks: 20 });
        for (let t = 0; t < 2 && !holds("Pot of flour"); t++) await sdk.client.actions.waitForTicks(1);
        result.errand = holds("Pot of flour") ? "filled the pot" : String(filled?.message ?? "no flour").slice(0, 60);
    } else if (step.do === "loc") {
        // A quest's loc clicked with its own options in turn (The Restless Ghost: the coffin opened then searched, the altar searched),
        // only those it offers now; from underground the ladder first, as a talk does. Then the boxes the click opens are read on.
        await climbVia();
        result.walk = await go(step.at, 2);
        const re = Activity.exactly(step.loc);
        result.clicked = [];
        for (const option of [step.option].flat()) {
            if (!sdk.client.read.findNearbyLoc?.(re, { option })) continue;
            let r = await actions.interactLoc(re, option, { timeoutTicks: 25 });
            if (!r?.success && /can.t reach/i.test(String(r?.message ?? ""))) { if (await approach(sdk.client.read.findNearbyLoc?.(re, { option }))) r = await actions.interactLoc(re, option, { timeoutTicks: 25 }); }
            result.clicked.push(option + ": " + String(r?.message ?? "").slice(0, 40));
            await sdk.client.actions.waitForTicks(option === "Open" ? 5 : 2);
        }
        for (let t = 0; t < 10; t++) { const d = sdk.client.read.getDialog?.(); if (!d || d.options?.length) break; sdk.client.write.continueDialog(); await sdk.client.actions.waitForTicks(1); }
        result.got = (step.products ?? []).filter(holds);
        result.questDone = questDone(step.questName);
    } else {
        await climbVia();
        // The ghost rises from its coffin: the loc opened first, where it stands (The Restless Ghost), then the NPC talked to.
        if (step.opens) {
            result.walk = await go(step.at, 2);
            const named = Activity.exactly(step.opens.loc), find = o => o && sdk.client.read.findNearbyLoc?.(named, { radius: 6, option: o });
            const opt = [step.opens.option, step.opens.already].find(find), shut = find(opt); // already open: Search raises it too
            if (shut) { const r = await actions.interactLoc(shut, opt, { timeoutTicks: 25 }); result.opened = step.opens.loc + ": " + String(r?.message ?? "").slice(0, 40); await sdk.client.actions.waitForTicks(6); }
        }
        // Where the NPC is: the map's NPC clusters by name (sdk.npcClusters) first, the nearest within 40 tiles of the quest's stored tile
        // (several NPCs share a name), else that tile (TSPS's own quest table or the Wiki).
        const site = (() => { try { return (sdk.data.server.npcClusters("names", [String(step.npc).toLowerCase()], step.at) ?? [])
            .filter(c => (c.z ?? 0) === (step.at.z ?? 0) && Math.max(Math.abs(c.x - step.at.x), Math.abs(c.y - step.at.y)) <= 40)[0] ?? null; } catch { return null; } })();
        result.npcFrom = site ? "map" : "table";
        result.walk = await go(site ? { x: site.x, y: site.y, z: site.z ?? step.at.z ?? 0 } : step.at, 4);
        let talked;
        try { talked = await actions.talkTo(Activity.exactly(step.npc), { timeoutTicks: 30 }); }
        catch (e) { if (!/no NPC options/i.test(String(e?.message))) throw e; result.watched = await watchScene(40, 18, step.prefer); talked = { success: false, message: "in a scene" }; }
        // Behind a door: walked up to, doors opened, asked again (throughDoors).
        if (!talked?.success) talked = await throughDoors(talked, () => actions.talkTo(Activity.exactly(step.npc), { timeoutTicks: 30 }), talked?.npc ?? sdk.client.read.findNearbyNpc?.(Activity.exactly(step.npc)), { timeoutToo: true });
        const said = [];
        // Lines read as well as options picked: a talk with no menu (Juliet taking the potion, Father Lawrence) still moved on.
        let lines = 0;
        for (let turn = 0; turn < 60 && talked?.success; turn++) {
            const d = sdk.client.read.getDialog?.();
            // A quest's scene pauses between its lines: wait it out, continuing, before walking off.
            if (!d) { if (step.questName && lines + said.length > 0) result.watched = (result.watched ?? 0) + await watchScene(40, 18, step.prefer); break; }
            const options = d.options ?? (d.kind === "options" ? d.options : null);
            if (options?.length) {
                const texts = options.map(o => o.text ?? o);
                const i = Questing.chooseOption(texts, step.prefer);
                said.push(String(texts[i < 0 ? 0 : i]).replace(/<[^>]*>/g, "").slice(0, 40));
                sdk.client.write.clickDialog(i < 0 ? 0 : i);
            } else { sdk.client.write.continueDialog(); lines += 1; }
            // The next line comes a tick later: read on as soon as it shows, as a player clicks through (at most 3 ticks).
            const shown = JSON.stringify(d);
            for (let t = 0; t < 3; t++) { await sdk.client.actions.waitForTicks(1); if (JSON.stringify(sdk.client.read.getDialog?.() ?? null) !== shown) break; }
        }
        result.said = said;
        result.lines = lines;
        result.questDone = questDone(step.questName);
        if (!talked?.success) result.errand = String(talked?.message ?? "could not talk").slice(0, 60);
    }
}

/** `step.do === "lap"` */
async function doLap(during) {
    const { result, now, step, danger, sdk, walkMs, walkTile, sessionEnd } = during;
    // Laps until the session ends or it must leave (Agility.runLaps; `laps`: as many as a diary task needs). Judged by Agility XP.
    const over = Agility.lapClock((step.sessionMinutes ?? 10) * 60000, Date.now, () => sessionEnd);
    const run = await Agility.runLaps(step, {
        pos: () => { try { const l = sdk.client.read.location(sdk.client.read.self()); return { x: l.x, y: l.y, z: l.z ?? 0 }; } catch { return null; } },
        near: () => sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? [],
        xp: () => sdk.client.read.getSkills().find(s => /^agility$/i.test(s.name))?.experience ?? 0,
        click: loc => sdk.client.write.interactLoc(loc.x, loc.y, loc.id, 1),
        wait: () => sdk.client.actions.waitForTicks(1),
        moving: () => Boolean(sdk.client.read.forceMoving?.(sdk.client.read.self())),
        walk: margin => walkTile(step.area, margin, walkMs(step.area)),
        serial: () => lastSerial(sdk), said: since => recentMessages(sdk, since),
        stop: () => over() || danger.flee,
    });
    const { laps, lost, misses } = run;
    result.lapMisses = misses;
    if (run.walk !== undefined) result.walk = run.walk;
    result.lap = run.notes; result.laps = laps;
    // A course is remembered as failed only when it lost the way or got stuck there, not when the session ran out before a lap
    // (seen live: Lapper's course was "failed there lately" after steps that ended on the clock with no lap tried).
    during.places = Agility.rememberCourse(during.places, step.k, now, result.walk, laps, lost, misses);
}

/** `step.do === "interact"` */
async function doInteract(during) {
    const { now, step, result, walkTile, sdk, actions, persona, danger, sessionEnd, walkMs } = during;
    // Click the method's option on its NPCs until the session ends, the bag fills or it must leave; judged by the skill's XP.
    result.walk = await walkTile(step.area, 4, walkMs(step.area));
    const re = new RegExp("^(" + step.targets.map(t => String(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")$", "i");
    const end = Date.now() + Math.min((step.sessionMinutes ?? 10) * 60000, sessionEnd - Date.now());
    let done = 0, run = { fails: 0, caught: 0 };
    result.interact = [];
    const since0 = lastSerial(sdk), besides = new Set(), cut = new Set(); // whom it went right up to, and whom it leaves alone
    while (Date.now() < end && bagItems(sdk).length < 28 && !danger.flee && !Interaction.givesUp(run)) {
        // Its coin pouches, opened as they pile up (Rewards.openPouches), or when the game says to empty them first.
        const said = World.gameSays(sdk, 3).some(m => (m.serial ?? 0) > since0 && /empty your coin pouches/i.test(m.text ?? ""));
        if (Rewards.openPouches({ inventory: bagItems(sdk), persona, thieving: true, refused: said })) result.pouches = await openPouchesNow(sdk, false);
        const one = Interaction.oneOf(sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? [], step, cut), who = one ?? re, asked = lastSerial(sdk);
        const carriedNow = () => bagItems(sdk).reduce((t, i) => t + (i.amount ?? i.count ?? 1), 0), had = carriedNow();
        const clicked = one === null ? { success: false, reason: "not_found", message: "none of its kind in view" } : /^pickpocket$/i.test(step.option) ? await actions.pickpocketNpc(who) : await actions.interactNpc(who, step.option);
        const r = Interaction.outOfReach(Interaction.picked(clicked, had, carriedNow()), cannotReach(sdk, asked));
        run = Interaction.tally(run, r);
        if (r?.success !== false) done += 1; else { if (result.interact.length < 3) result.interact.push(String(r?.message ?? r?.reason ?? "failed").slice(0, 60)); await sdk.client.actions.waitForTicks(run.rest); }
        // Out of reach: right up to it (the walk opens the door in between), then another of its kind (method check 2026-12-25: Inga, indoors).
        const shut = r?.reason === "cant_reach" ? one ?? (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).filter(n => re.test(String(n.name ?? ""))).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0] : null;
        if (shut && !besides.has(shut.index)) { besides.add(shut.index); await walkTile({ x: shut.x, y: shut.y, z: shut.z ?? sdk.client.read.location(sdk.client.read.self())?.z ?? 0 }, 1, 60000); continue; }
        if (shut) cut.add(shut.index);
        if (r?.reason === "not_found" || r?.reason === "cant_reach") await walkTile(step.area, 4, 60000);
    }
    result.interacted = done;
    during.places = Places.note(during.places, step.k, done > 0, now);
}

/** `step.do === "trap"` */
async function doTrap(during) {
    const { now, step, result, actions, sdk, run, tileBlocked, danger, sessionEnd, walkMs, walkTile } = during;
    // Lay traps among the creatures, up to the level's limit (Hunter.trapLimit), then click what each shows (Hunter.react: Check a catch,
    // Dismantle one that fell, Take one lying on the ground) until the session ends, the bag fills or it must leave; judged by Hunter XP.
    result.walk = await walkTile(step.area, 4, walkMs(step.area));
    const toolRe = new RegExp("^" + String(step.tool).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    const end = Date.now() + Math.min((step.sessionMinutes ?? 10) * 60000, sessionEnd - Date.now());
    const laid = [];
    let caught = 0, layCount = 0, fails = 0;
    result.trap = [];
    const note = m => { if (result.trap.length < 4) result.trap.push(String(m).slice(0, 60)); };
    const hunterXp = () => sdk.client.read.getSkills().find(sk => /^hunter$/i.test(sk.name))?.experience ?? 0;
    // A trap set on the map (Hunter.isSiteTrap: a deadfall's Boulder, a net trap's Young tree): set it on the nearest free site with
    // the row's option (the game takes the logs, net trap or banana), then Check a catch, Dismantle one that fell, set again.
    const inputsLeft = () => (step.inputs ?? []).every(i => bagItems(sdk).some(it => (i.any ?? [i.name]).some(n => new RegExp("^" + String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i").test(it.name))));
    if (step.site) for (const spare of Hunter.surplus({ inputs: step.inputs, bag: bagItems(sdk) })) { sdk.client.write.useItem(spare.slot, "Drop"); await sdk.client.actions.waitForTicks(1); }
    while (step.site && !Hunter.enough(step, bagItems(sdk)) && (!result.walk || result.walk === "ok") && Date.now() < end && bagItems(sdk).length < 27 && !danger.flee && fails < 6) {
        const seen = () => sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? [];
        for (const a of Hunter.reactSite({ laid, locs: seen(), option: step.option })) {
            const i = laid.findIndex(t => t.x === a.x && t.y === a.y);
            if (a.click === "Forget") { laid.splice(i, 1); continue; }
            const xp0 = hunterXp();
            const r = await actions.interactLoc(a.loc, a.click, { timeoutTicks: 20 });
            if (r?.success === false) { fails += 1; note(a.click + ": " + (r.message ?? r.reason ?? "failed")); await sdk.client.actions.waitForTicks(2); continue; }
            laid.splice(i, 1);
            await sdk.client.actions.waitForTicks(3);
            if (hunterXp() > xp0) caught += 1;
        }
        const free = laid.length < step.limit && inputsLeft() ? Hunter.siteFor({ locs: seen(), sites: step.sites, option: step.option, laid, here: sdk.client.read.location(sdk.client.read.self()) }) : null;
        if (free) {
            const r = await actions.interactLoc(free, step.option, { timeoutTicks: 20 });
            await sdk.client.actions.waitForTicks(4);
            const now2 = seen().find(l => l.x === free.x && l.y === free.y);
            // Set: the site shows another loc now (the trap), not the setting option.
            if (r?.success !== false && now2 && now2.id !== free.id) { laid.push({ x: free.x, y: free.y, id: now2.id }); layCount += 1; fails = 0; }
            else { fails += 1; note(step.option + ": " + String(r?.message ?? r?.reason ?? "nothing set at " + free.x + "," + free.y).slice(0, 50)); }
            continue;
        }
        if (!laid.length && !inputsLeft()) { note("nothing left to set a trap with"); break; }
        if (!laid.length && !free) { note("no free " + (step.targets?.[0] ?? "") + " trap site in view"); fails += 1; }
        await sdk.client.actions.waitForTicks(3);
    }
    if (step.site) {
        // Before it goes: a catch checked, a fallen one dismantled; one still set is left (it collapses by itself, as a player's does).
        for (const a of Hunter.reactSite({ laid, locs: sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? [], option: step.option })) if (a.loc) await actions.interactLoc(a.loc, a.click, { timeoutTicks: 20 });
        laid.length = 0;
    }
    while (!step.site && !Hunter.enough(step, bagItems(sdk)) && (!result.walk || result.walk === "ok") && Date.now() < end && bagItems(sdk).length < 27 && !danger.flee && fails < 6) {
        for (const a of Hunter.react({ laid, locs: sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? [], ground: sdk.client.read.getGroundItems?.({ radius: 12 }) ?? [], tool: step.tool })) {
            const i = laid.findIndex(t => t.x === a.x && t.y === a.y);
            if (a.click === "Forget") { laid.splice(i, 1); continue; }
            const xp0 = hunterXp();
            const r = a.click === "Take" ? await actions.pickupItem(toolRe) : await actions.interactLoc(a.loc, a.click);
            if (r?.success === false) { fails += 1; note(a.click + ": " + (r.message ?? r.reason ?? "failed")); await sdk.client.actions.waitForTicks(2); continue; }
            laid.splice(i, 1);
            await sdk.client.actions.waitForTicks(3);
            if (hunterXp() > xp0) caught += 1;
        }
        // Room for another trap: lay it where it stands, or on the nearest free tile (Hunter.layTile), with the item's Lay option.
        const trapItem = bagItems(sdk).find(it => toolRe.test(it.name)), slot = trapItem?.slot;
        if (laid.length < step.limit && slot != null) {
            const me = sdk.client.read.location(sdk.client.read.self());
            const tile = Hunter.layTile(me, laid, tileBlocked);
            if (!tile) { note("no free tile to lay on"); fails += 1; await sdk.client.actions.waitForTicks(2); continue; }
            if (tile.x !== me.x || tile.y !== me.y) await run("walk_to", { tile, tolerance: 0, run: false }, 15000);
            const at = sdk.client.read.location(sdk.client.read.self());
            const layAt = (trapItem.options ?? []).findIndex(o => o && /^lay$/i.test(o));
            if (layAt < 0) { note(step.tool + " shows no Lay option"); break; }
            sdk.client.write.useItem(slot, layAt + 1);
            await sdk.client.actions.waitForTicks(5);
            const loc = (sdk.client.read.getNearbyLocs?.({ radius: 1 }) ?? []).find(l => l.x === at.x && l.y === at.y && toolRe.test(l.name ?? ""));
            if (loc) { laid.push({ x: at.x, y: at.y, id: loc.id }); layCount += 1; fails = 0; }
            else { fails += 1; note("Lay: no " + step.tool + " set at " + at.x + "," + at.y); }
            continue;
        }
        if (!laid.length && slot == null) { note("no " + step.tool + " left"); break; }
        await sdk.client.actions.waitForTicks(3);
    }
    // Its traps are not left on the ground when it goes: each is dismantled or checked, as a player picks them up before leaving.
    for (const a of Hunter.react({ laid, locs: sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? [], ground: sdk.client.read.getGroundItems?.({ radius: 12 }) ?? [], tool: step.tool })) {
        if (a.click === "Forget") continue;
        const still = a.loc && a.click === "Check" ? a.loc : (sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? []).find(l => l.x === a.x && l.y === a.y && toolRe.test(l.name ?? ""));
        if (a.click === "Take") await actions.pickupItem(toolRe); else if (still) await actions.interactLoc(still, a.click === "Check" ? "Check" : "Dismantle");
    }
    for (const t of laid) {
        const loc = (sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? []).find(l => l.x === t.x && l.y === t.y && toolRe.test(l.name ?? ""));
        if (loc && (loc.options ?? []).some(o => /^dismantle$/i.test(o))) await actions.interactLoc(loc, "Dismantle");
    }
    result.caught = caught;
    result.laid = layCount;
    during.places = Places.note(during.places, step.k, caught > 0, now);
}

/** `step.do === "fish"` */
async function doFish(during) {
    const { sdk, result, now, rawBefore, step, gatherLoop, actions, walkMs, walkTile, plan, here, policy } = during;
    const spotKey = s => Places.key("spot", s.x, s.y, step.spot + ":" + (s.z ?? 0));
    const spots = Places.byDistanceAndMemory(((step.npcIds ? World.clusters(sdk, "ids", step.npcIds.map(String), World.surface(here)) : World.clusters(sdk, "fishingSpots", [step.spot], World.surface(here))) ?? []).filter(s => (policy.wilderness || !WILD(sdk, s)) && !Places.unsafeApproach(during.places, here, s, now) && !Places.avoid(during.places, spotKey(s), now) && !Places.gatedNear(during.places, s.x, s.y, now)),
        spotKey, World.surface(here), during.places, now);
    // A spot behind a requirement it lacks (the Fishing Platform's boat, a quest's) is gated and the next one taken, as gathering does
    // (owner, 2026-12-20: Roofer walked round upstairs in Ardougne's houses, cycle after cycle, toward the platform's net spots).
    const chosen = await reachableSpot(plan, spots), spot = chosen.spot;
    for (const s of chosen.gated) { during.places = Places.gate(during.places, s.x, s.y, now); (result.gated ??= []).push(s.x + "," + s.y); }
    for (const s of chosen.missed) { during.places = Places.note(during.places, spotKey(s), false, now); (result.missed ??= []).push(s.x + "," + s.y); }
    if (chosen.shore) result.shore = chosen.shore;
    result.spot = spot ? { x: spot.x, y: spot.y } : null;
    if (spot) {
        // Walk to the spot, then click the option the spot itself shows for this method (spots name their options differently: "Small Net", "Net").
        // The spot's own floor, not the one it stands on (seen live: a bot in the castle bank, floor 2, searched for routes to
        // the swamp's spots on floor 2, 26 times, 503 s).
        const spotZ = spot.z ?? 0;
        result.walk = result.shore ? await walkTile(result.shore, 1, walkMs(result.shore)) : await walkTile({ x: spot.x, y: spot.y, z: spotZ }, 3, walkMs({ x: spot.x, y: spot.y, z: spotZ }));
        // A spot's centre is often water: stand on the shore beside it instead (a few planner checks, only after the walk failed).
        if (!result.shore && result.walk.startsWith("failed") && !/danger|leaving|needs:/.test(result.walk)) {
            const shore = await shoreBeside(plan, spot, spotZ);
            if (shore) { result.shore = shore; result.walk = await walkTile(shore, 1, walkMs(shore)); }
        }
        const near = sdk.client.read.getNearbyNpcs?.({ radius: 15 })?.filter(n => /^(?:rod )?fishing spot$/i.test(n.name)) ?? [];
        // Infernal eels burn bare hands: the row's gloves go on, any one it carries.
        const glove = Gathering.toWear(step, sdk.client.read.getEquipment?.(), bagItems(sdk));
        if (glove) result.wore = (await actions.equipItem(Activity.exactly(glove)))?.success ? glove : glove + ": not worn";
        const method = Life.FISHING.find(f => f.name === step.method);
        const spotTool = step.spotTool ?? method?.spotTool;
        const wanted = step.spotTool || step.asked ? new RegExp("^" + step.option + "$", "i") : method?.options ?? new RegExp(step.option, "i");
        const shown = [...new Set(near.flatMap(n => n.options ?? []))].find(o => o && wanted.test(o)
            && Gathering.usableTarget(sdk, /^(?:rod )?fishing spot$/i, o, true, spotTool));
        result.shown = shown ?? null;
        if (shown && result.walk === "ok") result.fished = await gatherLoop({ target: "(?:Rod )?Fishing spot", option: shown, npc: true, tool: spotTool, area: { x: spot.x, y: spot.y, z: spotZ }, ms: (step.sessionMinutes ?? 10) * 60000 });
        else result.fished = "no spot offering " + step.option + " in view";
    }
    if (spot) during.places = Places.note(during.places, spotKey(spot), Boolean(result.shown) && bagItems(sdk).filter(item => /^raw /i.test(item.name)).length > rawBefore, now);
    result.catch = bagItems(sdk).filter(item => /^raw /i.test(item.name)).map(item => item.name + " x" + (item.amount ?? item.count ?? 1));
}

module.exports = { doGather, doChore, doLap, doInteract, doTrap, doFish };
