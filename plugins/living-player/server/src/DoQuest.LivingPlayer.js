"use strict";

// One step of a quest, as Quest Helper shows it.
const Helper = require("./Helper.LivingPlayer");
const Questing = require("./Questing.LivingPlayer");
const World = require("./World.LivingPlayer");
const { bagItems } = require("./Bag.LivingPlayer");
const Activity = require("./Activity.LivingPlayer");
const Inventory = require("./Inventory.LivingPlayer");
const Sneaking = require("./Sneaking.LivingPlayer");
const Dream = require("./Dream.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const Fighting = require("./Fighting.LivingPlayer");
const Banks = require("./Banks.LivingPlayer");
const Gear = require("./Gear.LivingPlayer");
const Slider = require("./Slider.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const Food = require("./Food.LivingPlayer");
const { lastSerial, clearWay, throughMaze, behindDoor, refusedFight, saidInStep } = require("./Reaching.LivingPlayer");
const { onMap } = require("./Nearest.LivingPlayer");
const { sizeOf } = require("./Options.LivingPlayer");
const { playWords } = require("./QuestWords.LivingPlayer");

/** `/^qh-/.test(step.do ?? "")` */
const OWN_BOATS = [19258, 19296, 19334, 19372, 19410]; // sailing_boat_1..5_owned
const BOAT_PORT = 2; // sailing_boat_N_port, so far after it

async function doQuest(during) {
    const { result, step, sdk, inv, actions, danger, edible, maxHp, world, walkTile, answer, chatFrom, plan, stepSince, session, life,
        throughDoors, watchScene, helperItems, invRules, openBarrier, refused, triedDoors, across, triedObstacles } = during;
    const wornFirst = (sdk.client.read.getEquipment?.() ?? []).filter(i => i?.id > 0);
    // A Quest Helper step (Helper.stepFor): go where it points, click what it highlights, answer with its dialogue choices, then ask
    // the helper again; the step moving on is the progress, as a player watches the panel.
    const near = (list, ids, at) => list.filter(e => Helper.showsAs(e, ids)).sort((a, b) => (at ? Math.max(Math.abs(a.x - at.x), Math.abs(a.y - at.y)) - Math.max(Math.abs(b.x - at.x), Math.abs(b.y - at.y)) : (a.distance ?? 0) - (b.distance ?? 0)))[0] ?? null;
    // The panel is open while it talks, as a player's is: it hears the lines, and looks at each message box while it is up.
    during.ear = Questing.listener({ since: lastSerial(sdk), chat: () => World.gameSays(sdk, 100), look: async () => { if (typeof actions.questHelper === "function") await actions.questHelper(step.quest, { timeoutTicks: 20 }).catch(() => null); } });
    // Gear the step wants worn, before it sets off: a door on the way may ask for it too.
    for (const name of new Set([...(step.wear ?? []), ...Questing.wornWhile(step.why, bagItems(sdk)), ...Questing.wornHere(sdk.client.read.location(sdk.client.read.self()), bagItems(sdk))])) {
        const on = await actions.equipItem(Activity.exactly(name));
        (result.wore ??= []).push(on?.success ? name : name + ": " + String(on?.message ?? "not put on").slice(0, 60));
    }
    // Under the map with the step on the surface (the Wizards' Tower basement, seen live: "No route from (3104, 9571, 0)"): climb
    // up by the nearest ladder or stairs offering Climb-up first, as a player does; no route is planned out from below.
    if (step.at && step.do !== "qh-sail" && Questing.climbOut(sdk.client.read.location(sdk.client.read.self()), step.at)) {
        const up = sdk.client.read.findNearbyLoc?.(/^(ladder|staircase|stairs)$/i, { radius: 32, option: "Climb-up" });
        if (up) { await actions.interactLoc(up, "Climb-up", { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(3); result.climbed = "up " + up.x + "," + up.y; }
        else result.climbed = "no ladder up in view";
    }
    // A follow step starts where the NPC is, not where it is going (seen live: Ruff bots walked to the Cooks' Guild every cycle
    // while their dogs waited at the den); its search below walks to it.
    // Already in view by its ids, in a quest's own copy of a place (whose steps keep the real place's tiles): clicked from here.
    const bitten = await Questing.biteBefore({ sdk, step, edible, loose: n => Inventory.classify(n, invRules) === "product", needed: [...(helperItems?.all?.keys?.() ?? [])] });
    if (bitten) result.ate = bitten;
    const standing = sdk.client.read.location(sdk.client.read.self());
    const inSight = () => (step.do === "qh-npc" && Boolean(Helper.npcSeen(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], step))) || Boolean(step.ids?.length && [...(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []), ...(sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? [])].some(e => Helper.showsAs(e, step.ids)));
    const copied = (standing?.x ?? 0) >= Questing.INSTANCE_X && (step.at?.x ?? 0) < Questing.INSTANCE_X;
    // Over ground somebody watches (Witch's House's garden): from hedge to hedge, not straight across.
    const watched = copied ? null : Sneaking.watchedWay(step, sdk.client.read.location(sdk.client.read.self()));
    if (watched) {
        if (!watched.inside) result.walk = await walkTile(watched.enter, 0, 180000);
        result.sneaked = await Sneaking.sneak({ sdk, way: watched });
    }
    // Its tile in the copy it stands in (Questing.inCopy): no route is planned in there, the SDK's walk finds the way.
    // Let in by Juna already: she is only asked out again.
    await Questing.collectTears({ sdk, actions, step });
    const brokeOut = await Sneaking.breakJail({ sdk, actions, step, edible });
    const guards = brokeOut ?? (Dream.dreaming(sdk, step) ? "in the dream" : await Sneaking.pastGuards({ sdk, step, edible }));
    if (guards) result.sneaked = guards;
    else if (step.copy && (step.afar || !inSight())) { const w = await Questing.walkThrough({ walk: () => actions.walkTo(step.at.x, step.at.y, Questing.nearInCopy(step, Questing.failsAt(life?.questLog, step)), { z: step.at.z, run: true, timeoutTicks: 100 }).catch(e => ({ success: false, message: String(e?.message ?? e) })), through: (click, redo) => throughDoors(click, redo, { ...step.at, name: "its place" }) }); result.walkNote = String(w?.message ?? "").slice(0, 80); }
    result.round = await Questing.roundFloor({ sdk, step }) ?? undefined;
    if (step.at) result.beam = await Questing.throughBeam({ sdk, actions, at: step.at }) ?? undefined;
    const leftIt = await Questing.enterAgain({ sdk, step, fails: Questing.failsAt(life?.questLog, step), walk: at => walkTile(at, 2, 60000) });
    if (leftIt) result.reentered = leftIt;
    if (!step.copy && !step.lead && step.at && !(watched && result.sneaked !== "caught" && watched.goal === step.at) && !["qh-follow", "qh-sail"].includes(step.do) && !copied) result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000);
    // The way is barred to who does not wear the right thing (Trollheim's rocks, turned back at again and again): on it goes, then on.
    if (typeof result.walk === "string" && result.walk.startsWith("failed")) {
        const heard = World.gameSays(sdk, 30).filter(m => (m.serial ?? 0) > chatFrom);
        const told = Questing.toldToWear(heard, bagItems(sdk));
        const out = await Questing.passOut({ sdk, actions, messages: heard });
        let on = Boolean(out);
        if (out) result.passed = out;
        for (const name of told.wear) { const r = await actions.equipItem(Activity.exactly(name)); on ||= Boolean(r?.success); (result.wore ??= []).push(r?.success ? name : name + ": " + String(r?.message ?? "not put on").slice(0, 60)); }
        if (told.bring.length) result.travelItems = told.bring;
        if (on) { refused.forget(); result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000); }
    }
    // On another floor with no route planned: the ladder or stairs in view, then the walk again.
    const floor = Questing.otherFloor(sdk.client.read.location(sdk.client.read.self()), step.at, result.walk);
    const took = await Questing.takeStairs({ sdk, actions, floor });
    if (took) { result.climbed = took; result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000); }
    // A boulder on the way: off it, then the walk again.
    for (let o = 0; o < 3 && step.at && await clearWay({ sdk, actions, walk: result.walk, tried: triedObstacles, result }); o++) {
        result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000);
    }
    // No way there that the planner knows, and something to cross in view: across it, then the walk again.
    for (let o = 0; o < 3 && step.at && Places.shutOff(result.walk, step.questName); o++) {
        if (!await across(step.at) && !await across(step.at, true)) break;
        refused.forget(); // asked again from the other side
        result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000);
        // Over the wall, the way to another floor may be open now.
        const on = Questing.otherFloor(sdk.client.read.location(sdk.client.read.self()), step.at, result.walk), down = await Questing.takeStairs({ sdk, actions, floor: on });
        if (down) { result.climbed = down; result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000); }
    }
    // Shut in by jungle: cut a plant at a time toward it, and on.
    for (let o = 0; o < 40; o++) {
        const cut = await Questing.cutThrough({ sdk, at: step.at, walk: result.walk, where: () => sdk.client.read.location(sdk.client.read.self()), act: async l => {
            await actions.interactLoc(l, (l.options ?? []).find(o => /^chop/i.test(o ?? "")), { timeoutTicks: 30 }); } });
        if (!cut) break;
        result.cut = (result.cut ?? 0) + 1;
        refused.forget();
        result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000);
    }
    if (await Questing.overBridge({ sdk, actions, step, walk: result.walk })) { refused.forget(); result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000); }
    if (await Questing.intoWild({ sdk, actions, step, walk: result.walk })) { refused.forget(); result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000); }
    // Nor that, and what the step is for is close by: the rooms between, door by door.
    const barred = Questing.barredBy({ seen: (sdk.client.read.getNearbyLocs?.({ radius: 30 }) ?? []).filter(l => Helper.showsAs(l, step.ids ?? [])), step, here: sdk.client.read.location(sdk.client.read.self()), walk: result.walk });
    if (barred && await throughMaze({ sdk, actions, target: barred, triedDoors, places: during.places, result, talkOn: answer, failed: key => { during.places = Places.note(during.places, key, false, Date.now()); } })) result.walk = "ok";
    // No way it can take, and the words say who takes a player there (Client of Kourend: Veos in Port Sarim): asked, then the walk again.
    const ferry = step.at && /^failed/.test(String(result.walk ?? "")) ? Words.carrier(step.why) : null;
    if (ferry) {
        const by = world.npcsNamed([ferry.npc], sdk.client.read.location(sdk.client.read.self()))?.[0];
        const there = by && Math.max(Math.abs(by.x - step.at.x), Math.abs(by.y - step.at.y)) > 100;
        if (there) await walkTile(by, 4, 180000);
        const from = sdk.client.read.location(sdk.client.read.self());
        const who = there ? (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(n => n.name === ferry.npc) : null;
        if (who) {
            await actions.interactNpc(who, "Talk-to", { timeoutTicks: 30 });
            await watchScene(40, 12, [...(step.prefer ?? []).filter(p => /take me|travel|sail/.test(p)), "take me", "travel to", "yes"]);
            const now = sdk.client.read.location(sdk.client.read.self());
            result.ferry = ferry.npc + (Math.max(Math.abs(now.x - from.x), Math.abs(now.y - from.y)) > 100 ? " took it over" : " did not take it: " + (result.said ?? "said nothing"));
            result.walk = await walkTile(step.at, 5, 180000);
        }
    }
    // No way to that one, and others of its kind stand elsewhere: the next of them.
    if (/^failed: No route/.test(String(result.walk ?? "")) && step.ids?.length) {
        const here = sdk.client.read.location(sdk.client.read.self());
        for (const other of Questing.othersOf({ step, here, sites: World.clusters(sdk, "ids", step.ids.map(String), here) })) {
            const walk = await walkTile(other, 5, 180000);
            if (/^failed/.test(String(walk ?? ""))) continue;
            Object.assign(step, { at: other }); result.walk = walk; result.other = other.x + "," + other.y;
            break;
        }
    }
    // Still none, and the step is an NPC's: near enough to see them is near enough to call to them (Eagles' Peak's chasm).
    if (step.do === "qh-npc" && step.at && !inSight() && /^failed: No route/.test(String(result.walk ?? ""))) {
        for (const reach of [10, 18]) {
            const w = await actions.walkTo(step.at.x, step.at.y, reach, { z: step.at.z ?? 0, run: true, timeoutTicks: 100 }).catch(() => null);
            if (w?.success) { await sdk.client.actions.waitForTicks(2); result.nearer = reach; break; }
        }
    }
    // No way to its tile: a fare or pass the way asks for is noted, to bring next time (Questing.fareStep, life.travelItems); a
    // target seen from where the walk ended is still clicked, as a player clicks what they see.
    if ((await Questing.wornWay({ sdk, actions, walk: walkTile, message: result.walk }) || await Questing.ownWay({ sdk, actions, questName: step.questName, message: result.walk }))) { result.through = "its quest's own way"; refused.forget(); result.walk = await walkTile(step.at, Questing.nearEnough(step, Questing.failsAt(life?.questLog, step)), 180000); }
    if (typeof result.walk === "string" && result.walk.startsWith("failed")) {
        result.noArms = Questing.barsArms(sdk.client.read.getChat?.({ limit: 30 }), chatFrom) || undefined;
        const fare = Places.questWayItems(/needs: (.*)$/.exec(result.walk)?.[1]);
        if (fare) result.travelItems = fare;
        else if (inSight() && !Questing.elsewhere(step, sdk.client.read.location(sdk.client.read.self()), Questing.failsAt(life?.questLog, step))) { result.walkNote = result.walk; delete result.walk; }
    }
    if (!(typeof result.walk === "string" && result.walk.startsWith("failed"))) {
        // "UNEQUIP ALL COMBAT GEAR and enter the camp": off it comes, here and not on the way (seen live: jailed at the gate every time).
        const off = await Questing.undress({ sdk, actions, step });
        if (off) result.undressed = off.join(", ");
        const tries = Questing.triesOf(life, step.quest);
        const stood = onMap(sdk, sdk.client.read.location(sdk.client.read.self()));
        const again = async () => { const r = await Questing.orNearer(actions, step.quest, await actions.questHelper?.(step.quest, { timeoutTicks: 20 }).catch(() => null)); return r?.success ? Helper.stepFor(r.result, { questKey: step.quest, questName: step.questName, has: () => true, count: null }) : null; };
        const stepAgain = again; // the NPC block below has an `again` of its own
        // A scene between two lines runs on for a few ticks without a box (Fight Arena's run into the arena takes four): TALK_QUIET.
        const talkOn = async () => {
            result.lines = await watchScene(40, Questing.talkQuiet(Questing.failsAt(life?.questLog, step)), step.prefer ?? [], null, Questing.menuTries(step, tries));
            const grid = await Questing.alignGrid({ sdk });
            if (grid) result.aligned = grid.message;
            const flown = await Questing.flyBalloon({ sdk });
            if (flown) { result.click = flown; await watchScene(20, 10, step.prefer ?? []); }
            const discs = await Questing.workDiscs({ sdk, actions, more: () => Questing.moreDiscs({ sdk, walk: at => actions.walkTo(at.x, at.y, 3, { z: at.z, run: true }), talk: async (from, answers) => { const act = () => actions.interactNpc(from, "Talk-to", { timeoutTicks: 30 }); return Boolean((await throughDoors(await act(), act, from))?.success && (await watchScene(40, 6, answers), true)); } }) });
            if (discs) { result.click = discs; await watchScene(40, 10, step.prefer ?? []); }
            const code = await Questing.enterCode({ sdk, step });
            if (code) { result.typed = "code " + code; await watchScene(20, 4, step.prefer ?? []); }
        };
        const bite = async () => { if (!bagItems(sdk).some(edible)) return false; await actions.eatFood(Fighting.FOOD); return true; };
        const fightMoon = async moon => { result.fought = await Fighting.moonFight({ sdk, actions, ...moon, eat: bite }); if (result.fought === "words") await talkOn(); };
        const dreamt = await Dream.play({ sdk, actions, step, talkOn });
        if (dreamt) result.sneaked = dreamt;
        if (/^qh-(?:loc|use|walk|item)$/.test(step.do)) await Questing.dropWeeds({ sdk, actions, step });
        const tailed = step.do === "qh-follow" && step.unseen ? await Questing.tail({ sdk, ids: step.ids, behind: step.behind, narrow: step.narrow }) : null;
        const led = step.lead ? await Questing.lead({ sdk, to: step.at, talk: async npc => { await actions.interactNpc(npc, "Talk-to", { timeoutTicks: 15 }); await sdk.client.actions.waitForTicks(2); await talkOn(); } }) : null;
        const offered = await Questing.offerings({ sdk, actions, step });
        if (offered?.lacks) result.travelItems = offered.lacks;
        if (step.lead && !led) result.walk = await walkTile(step.at, 2, 60000);
        if (led) { result.led = led; await sdk.client.actions.waitForTicks(5); await talkOn(); } else
        if (guards) { if (sdk.client.read.getDialog?.()) await talkOn(); }
        else if (offered) { result.target = "the six pillars"; result.click = offered; if (sdk.client.read.getDialog?.()) await talkOn(); }
        else if (tailed) { result.followed = tailed; await sdk.client.actions.waitForTicks(5); await talkOn(); }
        else if (step.do === "qh-follow") {
            // Follow the NPC as a player does: walk after it whenever it is more than three tiles off, until it has stood still for
            // FOLLOW_STILL ticks (where it was going) or a scene or a line opens on the way (watched). A Ruff Situation's dog walks
            // on only while its player is within 10 tiles (TSPS ARuffSituation.Quest.js processRoute).
            const FOLLOW_STILL = 15;
            // Where to look when it is not in view: where it last saw it, where the quest's last step was, then rings around where Quest Helper points (or here).
            const FOLLOW_SEARCH = Helper.followSearch(Helper.followSeenAt(life?.followSeen, step), step.at ?? sdk.client.read.location(sdk.client.read.self()), step.roam ?? 0, Helper.lastAt(life, step.quest));
            // A time limit on looking, so a lost NPC ends the step ("not in view") and it thinks again, instead of searching for an hour.
            const searchUntil = Date.now() + 240000;
            let still = 0, last = null, walks = 0, seen = 0, looked = 0, moved = false, nudged = 0;
            // A stopped NPC that a click sets going again (A Ruff Situation's dog at the den, after a relog): click it, then follow
            // on in the same step, since it walks only while its player stays near (seen live: bots clicked, left, never followed).
            for (let round = 0; round < 3; round++) {
            for (let t = 0; t < 400 && still < FOLLOW_STILL; t++) {
                if (sdk.client.read.getDialog?.()) { result.lines = await watchScene(40, 4, step.prefer ?? []); break; }
                const all = sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [];
                const it = Helper.followTarget(all, step.ids, step.why);
                if (!it && !seen && looked < FOLLOW_SEARCH.length && Date.now() < searchUntil) {
                    // Long enough to get there (a tick a tile, running is two): a walk cut short leaves the bot between spots.
                    const far = s => { const me = sdk.client.read.location(sdk.client.read.self()); return Math.max(Math.abs(s.x - me.x), Math.abs(s.y - me.y)); };
                    const spot = FOLLOW_SEARCH[looked++];
                    await actions.walkTo(spot.x, spot.y, 3, { z: spot.z, run: true, timeoutTicks: Math.max(25, far(spot)) }).catch(() => null);
                    still = 0; continue;
                }
                if (!it) { still += 1; await sdk.client.actions.waitForTicks(1); continue; }
                seen += 1;
                result.followSeen = { x: it.x, y: it.y, z: it.z ?? 0 };
                const key = it.x + "," + it.y;
                if (last && key !== last) moved = true;
                still = key === last ? still + 1 : 0; last = key;
                const me = sdk.client.read.location(sdk.client.read.self());
                if (Math.max(Math.abs(it.x - me.x), Math.abs(it.y - me.y)) > 3) { walks += 1; await actions.walkTo(it.x, it.y, 2, { z: it.z ?? 0, run: true, timeoutTicks: 6 }).catch(() => null); }
                else await sdk.client.actions.waitForTicks(1);
            }
            if (!(still >= FOLLOW_STILL && seen && moved === false && !sdk.client.read.getDialog?.() && Helper.returnTo(step.why) == null)) break;
            const here = Helper.followTarget(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], step.ids, step.why);
            const go = (here?.options ?? []).find(o => !/^(examine|walk|dismiss|shoo)/i.test(o));
            if (!here || !go) break;
            nudged += 1; result.click = await actions.interactNpc(here, go, { timeoutTicks: 30 });
            if (sdk.client.read.getDialog?.()) { await talkOn(); break; }
            still = 0; last = null;
            }
            result.followed = { seen, walks, looked, nudged, at: last, stoppedStill: still >= FOLLOW_STILL };
            // It never moved: the step's own fallback, "If she isn't there, return to the guard": talk to the NPC it names there.
            const back = Helper.returnTo(step.why);
            if (!moved && back && !sdk.client.read.getDialog?.()) {
                const who = (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => String(n.name ?? "").toLowerCase() === back && (n.options ?? []).some(o => /^talk/i.test(o)));
                if (who) { result.returned = back; result.click = await actions.interactNpc(who, (who.options ?? []).find(o => /^talk/i.test(o)), { timeoutTicks: 30 }); await talkOn(); }
                else result.returned = "no " + back + " in view";
            } else if (result.followed.stoppedStill && !sdk.client.read.getDialog?.()) {
                const all = sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [];
                const it = Helper.followTarget(all, step.ids, step.why);
                const option = (it?.options ?? []).find(o => !/^(examine|walk|dismiss|shoo)/i.test(o));
                if (it && option) { result.click = await actions.interactNpc(it, option, { timeoutTicks: 30 }); await talkOn(); }
            }
            if (!seen) result.click = { success: false, message: "no NPC " + step.ids.join("/") + " in view to follow" };
        } else if (step.do === "qh-swap") {
            result.click = await Questing.handOver({ sdk, actions, step, talk: talkOn });
        } else if (step.do === "qh-shoot") {
            result.click = await Questing.shootFrom({ sdk, actions, step });
        } else if (step.do === "qh-herd") {
            const it = Helper.npcFor(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], step, tries, sdk.client.read.getPlayer?.()?.index);
            result.target = it ? it.name + "@" + it.x + "," + it.y : "no NPC " + step.ids.join("/") + " in view";
            if (it) result.click = step.haul ? await Questing.haul({ sdk, actions }) : await Questing.herd({ sdk, actions, npc: it, to: step.to, option: step.option });
        } else if (step.do === "qh-npc" || (step.do === "qh-use" && step.kind === "npc")) {
            result.tookOff = await Questing.offToUse({ sdk, actions, step }) ?? undefined;
            let npc = null;
            // What it is killed for lies there already (a kill the last try did not wait for).
            const lying = step.drops || step.spoils ? await Questing.takeDrop({ sdk, actions, ids: step.drops, spoils: step.spoils, most: 0 }) : null;
            if (lying) result.drop = lying;
            const cat = await Questing.catOut({ sdk, step });
            if (cat) result.catOut = cat;
            const hunt = await Questing.catHunt({ sdk, actions, step, again: stepAgain }) ?? await Questing.pastFires({ sdk, step, edible }) ?? await Questing.smokeOut({ sdk, step, edible });
            if (hunt) result.click = hunt;
            const led = await Questing.talismanHunt({ sdk, text: step.why, walk: (at, near) => walkTile(at, near, 40000) });
            if (led) result.led = led.said;
            // A Moon of Peril hides between its rounds: the fight goes on from wherever it stands in the arena (Fighting.moonFight).
            const moon = Fighting.moonOf(step), moonRound = () => fightMoon(moon);
            if (moon && !(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).some(n => Helper.showsAs(n, step.ids) && (n.options ?? []).includes("Attack"))) await moonRound();
            for (let t = 0; t < 8 && !npc && !lying && !hunt; t++) { const seen = sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []; npc = Helper.npcFor(seen, step, tries, sdk.client.read.getPlayer?.()?.index); if (!npc) await sdk.client.actions.waitForTicks(2); }
            if (!npc && !lying && step.option === "Attack") npc = await Questing.swapWeapon({ sdk, actions, text: step.why });
            if (!npc && !lying && Questing.looksAbout(step, copied)) npc = await Questing.lookRound({ sdk, actions, find: () => Helper.npcFor(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], step, tries, sdk.client.read.getPlayer?.()?.index) });
            if (!npc && !lying && !hunt) npc = Questing.sameFoe(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], step);
            if (!npc && !lying && !hunt && !copied && !step.copy) {
                const there = await Questing.huntNamed({ sdk, step, shows: Helper.showsAs, names: world.npcKeys?.("names") ?? [], fails: Questing.failsAt(life?.questLog, step), walk: at => walkTile(at, 4, 180000),
                    sites: name => (world.npcsNamed([name], onMap(sdk, sdk.client.read.location(sdk.client.read.self()))) ?? []).filter(s => !Banks.WILD(sdk, s) || Banks.WILD(sdk, step.at ?? s)) });
                if (there) { result.huntAt = there; npc = Helper.npcFor(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], step, tries, sdk.client.read.getPlayer?.()?.index); }
            }
            if (!npc && !lying && !hunt && !copied && !step.copy) npc = await Questing.seekFoe({ sdk, actions, step, fails: Questing.failsAt(life?.questLog, step), find: () => Helper.npcFor(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], step, tries, sdk.client.read.getPlayer?.()?.index) });
            // The combat check: one it may engage now, waited for; none, and it goes where else they live (never into the Wilderness unasked).
            const refusedOnes = new Set(), free = () => Questing.freeTarget({ sdk, step, shows: Helper.showsAs, shun: refusedOnes, find: list => Helper.npcFor(list, step, tries, sdk.client.read.getPlayer?.()?.index) });
            if (npc && step.do === "qh-npc" && step.option === "Attack" && Helper.showsAs(npc, step.ids)) {
                const woken = await Questing.rouse({ sdk, actions, step, shows: Helper.showsAs });
                if (woken) result.woke = woken.name;
                const name = npc.name, got = woken ? { npc: woken, taken: false } : await free();
                npc = got.npc;
                if (!npc && got.taken && !copied && !step.copy && !step.guards) {
                    const sites = (world.npcsNamed([name], onMap(sdk, sdk.client.read.location(sdk.client.read.self()))) ?? []).filter(s => !Banks.WILD(sdk, s) || Banks.WILD(sdk, step.at ?? s));
                    const there = await Questing.huntElsewhere({ sdk, step, shows: Helper.showsAs, sites, walk: at => walkTile(at, 4, 180000) });
                    if (there) { result.huntAt = there; npc = (await free()).npc; }
                }
                if (!npc && got.taken) result.qhTaken = "every " + name + " is somebody else's fight";
            }
            result.target = result.qhTaken && !npc ? result.qhTaken : hunt ? hunt.message : lying ? "picked up " + lying : npc ? npc.name + "@" + npc.x + "," + npc.y : "no NPC " + step.ids.join("/") + " in view";
            // The NPC again after a walk or a door (it may have stepped): the same one by its index, else as found before.
            const again = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => n.index === npc.index) ?? npc;
            // Only an option the NPC shows, by the step's words: a shop to buy from, a fight, else a talk (Helper.npcOption).
            const wantOption = npc && step.option ? Helper.npcOption(step.option, npc.options, step.why ?? step.helper?.text ?? "", step.prefer) : null;
            const cured = npc && step.do === "qh-npc" ? await Questing.cureFirst({ sdk, actions, npc, option: wantOption }) : null;
            if (cured) result.cured = cured;
            if (npc) await Questing.stockBandages({ sdk, actions, text: step.why, talkOn });
            if (npc && /^push$/i.test(wantOption ?? "")) result.pushes = await Questing.standToPush({ sdk, actions, npc, text: step.why });
            if (npc && step.rob) { result.click = await Questing.rob({ sdk, actions, npc, step, talkOn }); await sdk.client.actions.waitForTicks(4); }
            else if (npc && step.do === "qh-use") result.click = await Questing.giveEach({ sdk, step, give: () => Questing.clickAndTalk({ sdk, act: () => actions.useItemOnNpc(Activity.exactly(step.item), again()), through: throughDoors, target: npc, talkOn }) });
            else if (npc && step.do === "qh-npc" && Questing.spellFor(step.why)) { result.click = await Questing.castAt({ sdk, actions, npc, text: step.why, talkOn }); await talkOn(); }
            else if (npc && wantOption === "Recover-boat") { const by = await Questing.recoverBoat({ sdk, actions }); result.click = { success: Boolean(by), message: by ? "boat brought by " + by : "the boat was not brought" }; }
            else if (npc && wantOption === "Trade") {
                // The words say what to buy ("Purchase a bucket from the Lumbridge General Store"): the stock named in them.
                if (Words.talkFirst(step.why) && (npc.options ?? []).some(o => /^talk-to$/i.test(o))) { await actions.interactNpc(npc, "Talk-to", { timeoutTicks: 30 }); await talkOn(); }
                result.click = await actions.openShop(again());
                // Every one it names and does not hold yet (Ali Morrisane's headpiece and fake beard).
                const lacks = i => Words.toBuy(step.helper?.text, i.name) - bagItems(sdk).filter(h => h.name === i.name).reduce((n, h) => n + (h.count ?? 1), 0);
                const stock = (sdk.client.read.getShop?.()?.items ?? []).filter(i => i.count > 0 && lacks(i) > 0);
                const bought = [];
                for (const i of stock.slice(0, 5)) bought.push((await actions.buyFromShop(i, lacks(i)))?.success ? i.name : "could not buy " + i.name);
                result.bought = bought.join(", ") || "nothing in the words on the shelf";
                await actions.closeShop?.();
            } else if (npc) {
                // Only an option the NPC shows: the step's, else Talk-to when the step is a talk; never a click it does not offer.
                const option = wantOption;
                if (!option) result.click = await behindDoor({ npc, wanted: step.option, openBarrier });
                else if (/^attack$/i.test(option)) {
                    // The weapon its words pair with a creature in view: wielded, and that creature is the one fought.
                    const blade = Words.fightsWith(step.why, bagItems(sdk));
                    if (blade) result.wielded = blade.name + ((await actions.equipItem(Activity.exactly(blade.name)))?.success ? "" : ": not wielded");
                    const drawn = await Questing.takeUpArms({ sdk, actions, text: step.why, worth: i => { const d = world?.item?.(i.id); return d?.equipSlot === Gear.SLOT.weapon ? Gear.score(d, "melee") : 0; }, needs: step.keep, foe: npc.name });
                    if (drawn) result.wielded = drawn;
                    await Questing.fitWeapon({ sdk, actions, text: step.why });
                    const fits = await Questing.fitStyle({ sdk, actions, text: moon ? "Only damage it with the " + moon.style + " attack style" : step.why, bonuses: i => world?.item?.(i.id)?.bonuses, worth: i => { const d = world?.item?.(i.id); return d?.equipSlot === Gear.SLOT.weapon ? Gear.score(d, "melee") : 0; } });
                    if (fits) result.wielded = fits;
                    const fit = Words.matchUp(step.why, [...bagItems(sdk), ...(sdk.client.read.getEquipment?.() ?? [])].map(i => i.name), sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []);
                    if (fit) { npc = fit.npc; result.target = npc.name + "@" + npc.x + "," + npc.y; if (bagItems(sdk).some(i => i.name === fit.item)) await actions.equipItem(Activity.exactly(fit.item)); }
                    const blasts = await Questing.fourBlasts({ sdk, actions, npc, text: step.why, eat: bite });
                    if (blasts) result.blasts = blasts.join(", ") || "none landed";
                    if (await Questing.strikeSpecial({ sdk, actions, text: step.why })) result.special = true;
                    const attack = () => {
                        const fresh = sdk.client.read.getNearbyNpcs({ radius: 20 }).find(n => n.index === npc.index && n.id === npc.id && n.name === npc.name);
                        const since = lastSerial(sdk);
                        return fresh && Fighting.attackable(sdk, [fresh])
                            ? Fighting.openWith({ sdk, foe: fresh, most: Questing.fedBy(step.why) ? 4 : Fighting.firstWait(step), refused: () => refusedFight(sdk, since), click: n => actions.interactNpc(fresh, option, { timeoutTicks: n }) })
                            : { success: false, reason: "cant_reach" };
                    };
                    result.click = await throughDoors(await attack(), attack, npc);
                    // Somebody was quicker: another one it may engage, not the same again.
                    for (let n = 0; n < 3 && !fit && Questing.TAKEN.test(String(result.click?.message ?? "")); n++) {
                        refusedOnes.add(npc.index);
                        const next = (await free()).npc;
                        if (!next) { result.qhTaken = "every " + npc.name + " is somebody else's fight"; break; }
                        npc = next; result.target = npc.name + "@" + npc.x + "," + npc.y;
                        result.click = await throughDoors(await attack(), attack, npc);
                    }
                }
                if (!option) { /* nothing to click */ }
                else if (moon && option === "Attack") await moonRound();
                else if (option === "Attack" && (result.fought = await Questing.castOut({ sdk, actions, text: step.why, bonuses: i => world?.item?.(i.id)?.bonuses, eat: bite }))) { /* fought with magic alone */ }
                else if (option === "Attack") {
                    const dodge = {}, tend = Questing.friendKeeper({ sdk, actions, text: step.why, talkOn }),
                        finish = Questing.finisher({ sdk, actions, index: npc.index }),
                        clear = Fighting.clearOf({ sdk, step }),
                        back = Fighting.standsBy(step) ? async () => false : Questing.keepOff({ sdk, text: step.why }),
                        hands = Fighting.pursued({ sdk, actions, step });
                    result.fought = await Questing.fightOut({ sdk, index: npc.index, adds: Questing.summonedBy(step), long: Fighting.watchFor(step), fed: () => bagItems(sdk).some(edible),
                        flee: async () => (await clear?.()) || (await finish()) || (await tend()),
                        sidestep: async n => (await hands()) || (await back(n, sizeOf(world, n))) || Fighting.sidestep({ sdk, seen: n, size: sizeOf(world, n), state: dodge }),
                        again: n => actions.attack(n, { timeoutTicks: 5 }), strike: Questing.otherStyle({ sdk, actions }) });
                    if (dodge.dodged) result.dodged = dodge.dodged;
                    if (result.fought === "words") await talkOn();
                    result.drop = await Questing.takeDrop({ sdk, actions, ids: step.drops, spoils: step.spoils });
                }
                else await Questing.holdFire({ sdk, npc, option, danger, act: async () => {
                    if (!Questing.onIt({ sdk, npc, step })) result.click = await throughDoors(await actions.interactNpc(npc, option, { timeoutTicks: 30 }), () => actions.interactNpc(again(), option, { timeoutTicks: 30 }), npc);
                    const other = await Questing.orNamesake({ click: result.click, npc, npcs: sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], option, here: sdk.client.read.location(sdk.client.read.self()), act: n => actions.interactNpc(n, option, { timeoutTicks: 30 }) });
                    if (other.npc !== npc) { npc = other.npc; result.click = other.click; result.target = npc.name + "@" + npc.x + "," + npc.y; }
                    if (option === "Glider") result.flown = await Questing.pickPlace({ sdk, text: step.why });
                    await talkOn();
                    if (await Questing.sayNumber({ sdk, text: step.why }) != null) await talkOn();
                    result.dice = await Questing.playDice({ sdk, text: step.why, talkOn });
                    result.agreed = await Questing.onceAgreed({ sdk, actions, text: step.why }) ?? undefined;
                    const fight = await Questing.fightBack({ sdk, actions, npc, step });
                    if (fight) { result.click = fight; await talkOn(); }
                    // As many as the words say: the helper moves on after the first, and the later ones are needed (Big Chompy's toads).
                    for (let n = 0; n < 6 && result.click?.success && Words.stillToMake(step.why, bagItems(sdk)) > 0; n++) {
                        const next = near(sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], step.ids);
                        if (!next || !(await actions.interactNpc(next, option, { timeoutTicks: 30 }))?.success) break;
                        await talkOn(); result.more = (result.more ?? 0) + 1;
                    }
                } });
                const dirty = Questing.toClean(result.said, bagItems(sdk));
                if (dirty) { sdk.client.write.useItem(dirty.slot, "Clean"); await sdk.client.actions.waitForTicks(2); result.cleaned = dirty.name; }
            }
        } else if (step.do === "qh-loc" || step.do === "qh-use") {
            result.tookOff = await Questing.offToUse({ sdk, actions, step }) ?? undefined;
            const wrong = await Questing.dropWrong({ sdk, actions, text: step.why });
            if (wrong) result.droppedWrong = wrong;
            const bridged = await Questing.crossBridge({ sdk, actions, step });
            const cast = bridged ?? await Questing.dialRings({ sdk, actions, text: step.why }) ?? await Questing.castStep({ sdk, actions, text: step.why }) ?? await Questing.trialOrder({ sdk, actions, step }) ?? await Questing.workStill({ sdk, actions, step }) ?? await Questing.layMap({ sdk, actions, step }) ?? await Questing.forge({ sdk, text: step.why });
            if (cast) { result.click = cast; result.target = cast.message; }
            const walked = cast ? null : await Questing.toPlaced({ sdk, actions, step, shows: Helper.showsAs, tries, real: t => onMap(sdk, t) });
            if (walked) result.walked = walked;
            let loc = null;
            for (let t = 0; t < 4 && !loc && !cast; t++) { const seen = sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? [];
                const first = Helper.onSpot(seen, near(seen, step.ids, step.at), step.at);
                // Several alike round where it points (bushes, crates): another of them each try.
                const alike = Helper.alikes(seen, first, step);
                loc = Helper.saidInstead(seen, first, step.text ?? step.why, step.at, Questing.sows(step) ? 0 : tries) ?? (walked ? first : null) ?? Helper.nthOf(alike, tries) ?? Helper.named(seen, step.text ?? step.why, step.at, 6) ?? Helper.standingAt(seen, step.text ?? step.why, step.at) ?? Helper.upThere(seen, step.text ?? step.why, step.at) ?? Helper.openedAt(seen, step.at) ?? (t === 3 ? Helper.byVerb(seen, step.text ?? step.why) : null); if (!loc) await sdk.client.actions.waitForTicks(1); }
            if (!cast) result.target = loc ? (loc.name ?? loc.id) + "@" + loc.x + "," + loc.y : "no object " + step.ids.join("/") + " in view (sees " + ([...new Set((sdk.client.read.getNearbyLocs?.({ radius: 6 }) ?? []).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)).map(l => (l.name ?? "?") + " " + l.id))].slice(0, 5).join(", ") || "nothing") + ")";
            result.ashore = await Questing.ashore({ sdk, actions, loc }) ?? undefined;
            const away = loc ? Words.absent(step.why) : null;
            if (away) result.waitedOut = await Questing.waitGone({ sdk, name: away, loc });
            const uses = step.do === "qh-use" && !Helper.onTheWay(step.why, loc);
            const hooked = await Questing.armGrapple({ sdk, actions, loc });
            if (hooked?.wore.length) result.wore = hooked.wore;
            if (hooked?.bring.length) result.travelItems = hooked.bring;
            const glimpse = () => Questing.glimpse({ step, ask: () => actions.questHelper(step.quest, { timeoutTicks: 6, radius: Questing.scene(sdk.client.read.location(sdk.client.read.self())), events: during.ear.events() }) });
            const ready = uses ? await Questing.makeReady({ sdk, actions, text: step.why }) : null;
            if (ready) result.ready = ready.name;
            const lit = step.itemId == null ? null : bagItems(sdk).find(i => i.id === step.itemId) ?? null;
            const look = uses && loc ? Questing.searchFirst(loc.options, tries) : null;
            if (look) { await actions.interactLoc(loc, look, { timeoutTicks: 25 }); await talkOn(); result.searched = look; }
            const before = Math.max(0, ...(sdk.client.read.getChat?.({ limit: 1 }) ?? []).map(m => m.serial ?? 0));
            if (loc && uses) result.click = await Questing.clickAndTalk({ sdk, act: async () => { const put = await Questing.walkedTo({ sdk, actions, act: () => actions.useItemOnLoc(ready ?? lit ?? Activity.exactly(step.item), loc, { timeoutTicks: 25 }) }); await glimpse(); return put; }, through: throughDoors, target: loc, talkOn });
            const own = loc && uses ? await Questing.ownOption({ step, loc, messages: World.gameSays(sdk, 20).filter(m => (m.serial ?? 0) > before),
                act: o => Questing.clickAndTalk({ sdk, act: () => Questing.walkedTo({ sdk, actions, act: () => actions.interactLoc(loc, o, { timeoutTicks: 25 }) }), through: throughDoors, target: loc, talkOn }) }) : null;
            if (own) { result.click = own.click; result.option = own.option; }
            if (loc && uses) result.then = await Questing.secondUse({ sdk, actions, text: step.why, talkOn });
            else if (loc) {
                // The option the words ask for; none, with an item highlighted for it: that item is used on it ("Put garlic in the pipes").
                const side = sdk.client.read.location(sdk.client.read.self()), z0 = side?.z ?? 0;
                const asked = Questing.sameWay(life?.questLog, step, loc.options ?? []) ?? Helper.optionFor(step.text ?? step.why, loc.options ?? [], { strict: true });
                const tool = Words.usesOn({ asked, use: step.use, options: loc.options ?? [], tries }) ? Helper.litItem(bagItems(sdk), step.use) : null;
                const option = tool ? null : asked ?? Helper.optionFor(step.text ?? step.why, loc.options ?? []);
                result.option = tool ? "use " + tool.name : option;
                await Questing.lineUp({ sdk, loc, option });
                if (tool) loc = await Questing.weedFirst({ sdk, actions, loc, tool });
                if (tool) { const use = () => Questing.walkedTo({ sdk, actions, act: () => actions.useItemOnLoc(tool, loc, { timeoutTicks: 25 }), loc, uses: tool.id }); result.click = await throughDoors(await use(), use, loc); await talkOn(); }
                else if ((result.click = await Questing.buildOn({ sdk, actions, loc, option, step }))) await talkOn();
                else if (option) { const go = () => Questing.walkedTo({ sdk, actions, act: () => actions.interactLoc(loc, option, { timeoutTicks: 30 }), loc }); const sinceClick = Math.max(0, ...(sdk.client.read.getChat?.({ limit: 1 }) ?? []).map(m => m.serial ?? 0)), told = (since = sinceClick) => World.gameSays(sdk, 20).filter(m => (m.serial ?? 0) > since);
                    result.click = await throughDoors(await go(), go, loc);
                    ({ loc, click: result.click } = await Questing.orAnother({ click: result.click, loc, option, here: sdk.client.read.location(sdk.client.read.self()), alike: Helper.alikes(sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? [], loc, step), act: l => { loc = l; return go(); } }));
                    await sdk.client.actions.waitForTicks(2); result.chose = await Questing.fromMenu({ sdk, actions, text: step.why }); await talkOn(); await glimpse();
                    result.closer = await Questing.getCloser({ sdk, actions, step, messages: told, act: async () => { result.click = await go(); await sdk.client.actions.waitForTicks(2); await talkOn(); } });
                    const room = await Questing.dropSurplus({ sdk, text: step.why, messages: told() });
                    if (room) { result.option += ", dropped " + room; result.click = await go(); await sdk.client.actions.waitForTicks(2); await talkOn(); }
                    const boat = await Questing.recoverBoat({ sdk, actions, messages: told() });
                    if (boat) { result.option += ", brought by " + boat; result.click = await go(); await sdk.client.actions.waitForTicks(2); await talkOn(); }
                    const unlocked = await Questing.pickLock({ sdk, actions, loc, messages: told() });
                    if (unlocked) { result.option += ", picked"; result.click = await actions.interactLoc(unlocked, Helper.optionFor(step.text ?? step.why, unlocked.options ?? []) ?? unlocked.options[0], { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(2); await talkOn(); }
                    const with_ = await Questing.useNeeded({ sdk, actions, loc, messages: told() });
                    if (with_) { result.option += ", used " + with_; await sdk.client.actions.waitForTicks(3); await talkOn(); }
                    let other = sinceClick;
                    result.others = await Questing.otherThan({ sdk, step, loc, messages: told(), told: () => told(other), act: async l => {
                        other = Math.max(sinceClick, ...told().map(m => m.serial ?? 0));
                        await actions.interactLoc(l, Helper.optionFor(step.text ?? step.why, l.options ?? []) ?? l.options?.find(Boolean), { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(2); await talkOn(); } });
                    result.round = await Questing.searchRound({ sdk, step, loc, messages: told(), sites: names => world.sitesNamed(names, onMap(sdk, sdk.client.read.location(sdk.client.read.self())), 60), walk: s => walkTile({ x: s.x, y: s.y, z: s.z ?? 0 }, 2, 60000),
                        act: async (l, verb) => { await actions.interactLoc(l, verb, { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(2); await talkOn(); } });
                    result.floorsRound = await Questing.searchFloors({ sdk, actions, step, loc, act: async l => { await actions.interactLoc(l, "Search", { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(2); await talkOn(); },
                        leads: (l, floor) => { const at = onMap(sdk, l), to = (at.z ?? l.z ?? 0) + (floor === "Climb-up" ? 1 : -1); return (world.sitesNamed([l.name], at, 40, { anyFloor: true }) ?? []).some(s => (s.z ?? 0) === to && Math.max(Math.abs(s.x - at.x), Math.abs(s.y - at.y)) <= 2); } });
                    result.dropped = await Questing.dropSpares({ sdk, step, made: life?.questLog?.[step.quest]?.made, messages: [...told(), { text: result.said }], stranded: tries >= 2 || Questing.bankless(life?.questLog?.[step.quest]) });
                    if (result.click?.success) result.inside = await Questing.stepInside({ sdk, loc }) ?? undefined;
                    if (result.click?.success) result.worked = await Questing.workAt({ sdk, step, again }); if (result.click?.success) result.over = await Questing.overAgain({ step, again, act: async () => { await go(); await sdk.client.actions.waitForTicks(2); await talkOn(); } });
                    if (result.click?.success) result.each = await Questing.eachOnce({ sdk, step, again, first: loc, act: async l => { await actions.interactLoc(l, option, { timeoutTicks: 30 }); await sdk.client.actions.waitForTicks(3); await talkOn(); } });
                    // "Investigate the stairs, then climb them": the second click on it, once the first is done.
                    const after = result.click?.success && !Words.thenRead(step.why) ? Words.thenOption(step.text ?? step.why, loc.options ?? [], option) : null;
                    if (after) { const on = () => Questing.walkedTo({ sdk, actions, act: () => actions.interactLoc(loc, after, { timeoutTicks: 30 }) }); result.option += ", " + after; result.click = await throughDoors(await on(), on, loc); await sdk.client.actions.waitForTicks(2); await talkOn(); } }
                if (loc) result.steppedOn = await Questing.stepOnto({ sdk, loc, text: step.why, option: result.option }) ?? undefined;
                // What the quest gave for it, a kind at a time ("How many would you like to add?": All).
                for (const item of Words.toLoad(step.why, life?.questLog?.[step.quest]?.made, bagItems(sdk))) {
                    const put = await actions.useItemOnLoc(item, loc, { timeoutTicks: 25 });
                    (result.loaded ??= []).push(item.name + (put?.success === false ? ": " + String(put.message ?? "").slice(0, 40) : ""));
                    await watchScene(40, Questing.TALK_QUIET, ["all"]);
                }
                const term = result.click?.success ? await Questing.typeWords({ sdk, step }) : null;
                if (term) { result.typed = term; await talkOn(); }
                const coded = await Questing.padCode({ sdk, step });
                if (coded != null) { result.click = { success: true, message: "entered " + coded }; result.target = result.click.message; await talkOn(); }
                // The lock its click opened, when the words give its password.
                const lock = Words.lockWord(step.why) ? await Questing.turnLock({ sdk, text: step.why }) : null;
                if (lock) { result.click = lock; result.target = lock.message; }
                const picked = await Questing.pickPins({ sdk }) ?? await Questing.pickRunes({ sdk });
                if (picked) { result.click = picked; result.target = picked.message; await talkOn(); }
                result.pressed = await Questing.pressButton({ sdk, text: step.why });
                if (result.pressed) await watchScene(40, Questing.TALK_QUIET, step.prefer ?? []);
                result.row = await Questing.pickRow({ sdk, text: step.why });
                if (result.row) await talkOn();
                result.fromLocker = await Questing.fromLocker({ sdk, text: step.why });
                result.slid = /\bpuzzle\b/i.test(step.why ?? "") ? await Slider.play({ sdk }) : null;
                if (result.slid) await watchScene(40, Questing.TALK_QUIET, step.prefer ?? []);
                result.scanned = await Questing.scanWith({ sdk, text: step.why });
                if (result.scanned) await watchScene(40, Questing.TALK_QUIET, step.prefer ?? []);
                result.floors = [z0, sdk.client.read.location(sdk.client.read.self())?.z ?? 0];
                result.through = Questing.wentThrough({ step, loc, from: side, to: sdk.client.read.location(sdk.client.read.self()) }) ?? undefined;
                // "..., then read it": what it was sent to find, now in the bag.
                if (Words.thenRead(step.why)) {
                    const book = bagItems(sdk).filter(i => (i.options ?? []).some(o => /^read$/i.test(o ?? ""))).find(i => Words.mention(step.why, i.name) >= 0 || !inv.some(b => b.id === i.id));
                    if (book) { sdk.client.write.useItem(book.slot, "Read"); await sdk.client.actions.waitForTicks(2); await talkOn(); result.read = book.name; }
                }
            }
        } else if (step.do === "qh-take") {
            // Taken on an earlier try: only the reading is left.
            result.read = await Questing.readTaken({ sdk, text: step.why, ids: step.ids, talkOn });
            const item = result.read ? null : await Questing.groundItem({ sdk, find: list => near(list, step.ids, step.at) });
            result.target = result.read ? "read " + result.read : item ? item.name + "@" + item.x + "," + item.y : "no item " + step.ids.join("/") + " on the ground";
            result.ate = await Questing.biteForRoom({ sdk, item, edible, loose: n => Inventory.classify(n, invRules) === "product", keep: [...(step.keep ?? []), ...(helperItems?.all?.keys?.() ?? [])], cheap: true });
            // Through a door in the way, as any other click (Ernest the Chicken's poison: "I can't reach that!" until held, seen live).
            if (item) result.click = await Questing.lookAt({ sdk, item, text: step.helper?.text ?? step.why, talkOn }) ?? await Questing.clickAndTalk({ sdk, act: () => actions.pickupItem(item, { timeoutTicks: 20 }), through: throughDoors, target: item, talkOn, gets: [item.id] });
            if (item) result.read = await Questing.readTaken({ sdk, text: step.why, ids: step.ids, talkOn });
        } else if (step.do === "qh-watch") {
            const put = await Questing.baitAgain({ sdk, text: step.why, made: life?.questLog?.[step.quest]?.made });
            if (put) result.bait = put;
            result.lines = await watchScene(60, 20, step.prefer ?? []);
        } else if (step.do === "qh-walk" && (result.shelves = await Questing.searchShelves({ sdk, actions, step, tries, talkOn, sites: () => world.sites("Bookshelf", step.at, 1000, { anyFloor: true }) ?? [] }) ?? undefined)) {
            result.target = result.shelves;
        } else if (step.do === "qh-walk" && (result.click = await Questing.castStep({ sdk, actions, text: step.why }) ?? await Questing.useOnLying({ sdk, text: step.why }) ?? await Questing.locateHere({ sdk, step }) ?? undefined)) {
            result.target = result.click.message;
            await talkOn();
        } else if (["qh-combine", "qh-item", "qh-widget", "qh-words", "qh-emote", "qh-sail"].includes(step.do) || (step.do === "qh-walk" && Words.inView(step.why, { npcs: sdk.client.read.getNearbyNpcs?.({ radius: 12 }) ?? [], locs: sdk.client.read.getNearbyLocs?.({ radius: 12 }) ?? [], ground: sdk.client.read.getGroundItems?.({ radius: 12 }) ?? [] }))) {
            await playWords({ sdk, actions, step, result, through: throughDoors, talkOn, again, worked: life?.questLog?.[step.quest]?.worked, grid: life?.questLog?.[step.quest]?.grid, world, tries, edible, dock: Questing.boatPlanks({ ports: OWN_BOATS.filter(id => (sdk.client.read.getVarbit?.(id) ?? 0) > 0).map(id => sdk.client.read.getVarbit(id + BOAT_PORT)), here: onMap(sdk, sdk.client.read.location(sdk.client.read.self())), first: sdk.data.server.sailingDock?.() ?? null, planks: at => world.sites("Gangplank", at, 8) ?? [] }), recover: messages => Questing.recoverBoat({ sdk, actions, messages }), walk: (at, near, ms = 60000) => walkTile(at, near, ms), hunting: (session.symbol ??= {}) });
        }
        const met = result.click?.success ? await Fighting.moonMet({ sdk, step }) : null;
        if (met) await fightMoon(met);
        if (result.click?.success && result.lines) result.rode = await Questing.rideOut({ sdk, text: step.why });
        result.jumped = Danger.died(World.gameSays(sdk, 30).filter(m => (m.serial ?? 0) > stepSince)) ? null : Questing.jumpedTo(stood, onMap(sdk, sdk.client.read.location(sdk.client.read.self())));
        if (result.jumped) result.stood = stood;
        else if (/^qh-(loc|use)$/.test(step.do)) result.hopped = await Questing.hoppedTo({ plan, from: stood, to: sdk.client.read.location(sdk.client.read.self()) }) ?? undefined;
        result.noArms = Questing.barsArms(sdk.client.read.getChat?.({ limit: 30 }), chatFrom) || undefined;
        if (result.click && result.click.success === false) result.qhWhy = String(result.click.message ?? result.click.reason ?? "").slice(0, 100);
    }
    const crate = await Questing.takeCargo({ sdk, step });
    if (crate) { result.click = crate; await sdk.client.actions.waitForTicks(2); }
    const tiles = await Questing.turnTiles({ sdk });
    if (tiles) { result.click = tiles; result.target = "the door's tiles"; }
    const lock = await Questing.starLock({ sdk });
    if (lock) { result.click = lock; result.target = lock.message; }
    const egg = await Questing.mendEgg({ sdk });
    if (egg) { result.click = egg; result.target = egg.message; await answer(); }
    const goblin = await Questing.becomeGoblin({ sdk });
    if (goblin) { result.click = goblin; result.target = goblin.message; }
    // A won game is one of the four Robin's signature takes; a lost one is played again.
    const cards = await Questing.playRunedraw({ sdk });
    if (cards) { result.click = cards; result.target = cards.message; }
    const page = await Questing.pastePage({ sdk });
    if (page) { result.click = page; result.target = "the torn page"; }
    const tears = await Questing.collectTears({ sdk, actions, step });
    if (tears) { result.click = tears; result.target = tears.message; }
    const water = await Questing.waterTree({ sdk, actions, step, walk: (at, near) => walkTile(at, near, 60000) });
    if (water) { result.click = water; result.target = water.message; }
    const riddle = await Questing.roseRiddles({ sdk, actions, step, walk: (at, near) => walkTile(at, near, 60000) });
    if (riddle) { result.click = riddle; result.target = riddle.message; }
    const armour = await Questing.gearCyrisus({ sdk, actions });
    if (armour) { result.click = armour; result.target = "Cyrisus's bank"; }
    const safe = await Questing.dialSafe({ sdk, step });
    if (safe) { result.click = safe; result.target = safe.message; }
    const picks = await Questing.pickTumblers({ sdk, step });
    if (picks) { result.click = picks; result.target = picks.message; }
    const trek = await Questing.pickRoute({ sdk, step });
    if (trek) { result.click = trek; result.target = trek.message; }
    const kept = await Questing.takeBack({ sdk, edible: i => Food.edible(i, world.itemId) });
    if (kept) { result.click = kept; result.target = kept.message; result.said = [result.said ?? [], kept.message].flat(); }
    // Asked again: the step it shows now. A finished quest, or another step, is progress.
    const after = typeof actions.questHelper === "function" ? await Questing.orNearer(actions, step.quest, await actions.questHelper(step.quest, { timeoutTicks: 60, radius: Questing.scene(sdk.client.read.location(sdk.client.read.self())), events: during.ear.events() }).catch(() => null), { events: during.ear.events() }) : null;
    const on = after?.success ? Helper.movedOn(step, after.result, { questKey: step.quest, questName: step.questName }, result.target) : null;
    result.questDone = Boolean(on?.done);
    const health = () => { const me = sdk.client.read.getPlayer?.() ?? {}; return (me.hitpoints ?? maxHp) / maxHp; };
    if (danger.flee && after?.success && Questing.fightNext({ result: after.result, attacker: danger.flee, hp: health(), food: bagItems(sdk).filter(edible).length, questKey: step.quest, questName: step.questName })) { danger.nextIsFight = danger.flee.name; danger.flee = null; }
    const freed = await Questing.freeHands({ sdk, actions, said: saidInStep(sdk, result) }); // the next try has them free
    if (freed) result.freed = freed.join(", ");
    // What it took off is in its bag now and was made by no step.
    result.made = Questing.madeBy(step, [...inv, ...wornFirst].map(i => i.name), bagItems(sdk).map(i => i.name), Inventory.rubbish);
    result.used = Questing.usedBy(inv.map(i => i.name), bagItems(sdk).map(i => i.name));
    result.qhMoved = Boolean(on?.moved) && !step.again; // a step of before is not the one the guide shows: judged by what it made
    result.qhNext = on?.next ?? (after ? after.message : null);
}

module.exports = { doQuest, OWN_BOATS, BOAT_PORT };
