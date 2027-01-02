"use strict";

// Getting to what it wants to click: which one it can reach, the doors, gates and rocks in the way, and what the game says when it
// cannot.
const Rewards = require("./Rewards.LivingPlayer");
const { bagItems } = require("./Bag.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const Questing = require("./Questing.LivingPlayer");
const Fighting = require("./Fighting.LivingPlayer");
const World = require("./World.LivingPlayer");
const Activity = require("./Activity.LivingPlayer");

// Whether the game said it could not reach something since chat serial `since` (a game message, as the player reads it).
// A click on something it cannot reach answers "I can't reach that!" at once, but the server's walk-to-interact task stays busy for about
// 30 ticks, so the SDK's click waits that out (live, bud 2026-12-17: 15-18 s stands before every fenced cow, wheat field and gate). A player
// sees the message and walks round at once: the click returns as failed (`cant_reach`) the tick the message arrives, and the caller walks.
const REACH_CLICKS = ["interactLoc", "interactNpc", "useItemOnLoc", "useItemOnNpc", "pickupItem", "attack", "talkTo", "gather", "openShop", "openBank"];
// While it is leaving because something attacks it (Danger), no new click goes out: the step ends and it walks away.
const STOPPABLE = [...REACH_CLICKS, "walkTo", "makeFromMenu", "withdrawItem", "eatFood"];
// Click the coin pouch stack's Open-all (the item's own option, as a player's click) and wait for the coins; how many it opened.
async function openPouchesNow(sdk, wait) {
    const p = Rewards.pouches(bagItems(sdk));
    if (!p) return "none";
    sdk.client.write.useItem(p.slot, p.option);
    for (let i = 0; i < (wait ? 4 : 3); i++) { await sdk.client.actions.waitForTicks(1); if (!Rewards.pouches(bagItems(sdk))) return "opened " + p.count; }
    const left = Rewards.pouches(bagItems(sdk));
    return left && left.count >= p.count ? "not opened (" + p.count + ")" : "opened " + (p.count - (left?.count ?? 0));
}
// The first of these NPCs (nearest first) that the bot can walk into reach of, or null when none is or the client cannot tell.
function reachableFirst(sdk, npcs) {
    if (!npcs.length || typeof sdk.client.queries.canReachEntity !== "function" || typeof sdk.client.read.npcsNear !== "function") return null;
    try {
        const me = sdk.client.read.self();
        const handles = new Map((sdk.client.read.npcsNear(me, 16) ?? []).map(h => [sdk.client.read.index(h), h]));
        return npcs.find(n => handles.has(n.index) && sdk.client.queries.canReachEntity(me, handles.get(n.index))) ?? null;
    } catch { return null; }
}
function reachableTarget(sdk, kind, target, option) {
    if (!(target instanceof RegExp) && typeof target !== "string") return target;
    try {
        const re = target instanceof RegExp ? target : new RegExp("^" + String(target).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
        const offers = e => !option || (e.options ?? e.actions ?? []).some(o => String(o).toLowerCase() === String(option).toLowerCase());
        const me = sdk.client.read.self();
        if (kind === "loc") {
            const near = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => re.test(l.name ?? "") && offers(l)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)).slice(0, 6);
            if (near.length < 2 || typeof sdk.client.queries.canReachObject !== "function") return target;
            return near.find(l => sdk.client.queries.canReachObject(me, l)) ?? target;
        }
        const near = (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).filter(n => re.test(n.name ?? "") && offers(n)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)).slice(0, 6);
        if (near.length < 2 || typeof sdk.client.queries.canReachEntity !== "function" || typeof sdk.client.read.npcsNear !== "function") return target;
        const handles = new Map((sdk.client.read.npcsNear(me, 16) ?? []).map(h => [sdk.client.read.index(h), h]));
        return near.find(n => handles.has(n.index) && sdk.client.queries.canReachEntity(me, handles.get(n.index))) ?? target;
    } catch { return target; }
}
async function tryBarrier({ sdk, actions, target, triedDoors, places, result, failed, talkOn = null, maze = false, door = null }) {
    const near = () => sdk.client.read.getNearbyLocs({ radius: maze ? 12 : 6 });
    door ??= Places.blockingDoor(near(), sdk.client.read.location(sdk.client.read.self()), target, triedDoors, { maze });
    if (!door) return false;
    triedDoors.add([door.x, door.y, door.z ?? 0].join(","));
    const key = Places.key("door", door.x, door.y, String(door.z ?? 0));
    if (Date.now() - (places[key]?.lastFail ?? 0) < 60000) return false;
    const stood = sdk.client.read.location(sdk.client.read.self());
    let since = lastSerial(sdk), opened = await actions.interactLoc(door, "Open", { timeoutTicks: 15 });
    await sdk.client.actions.waitForTicks(2);
    // A door with a puzzle on it: solved, it is unlocked, and the next click goes through.
    if (await Questing.answerRow({ sdk })) { since = lastSerial(sdk); opened = await actions.interactLoc(door, "Open", { timeoutTicks: 15 }); await sdk.client.actions.waitForTicks(2); }
    // A door that asks first (the banquet hall of Black Knights' Fortress): answered with the step's own words, then it lets through.
    const asked = Boolean(talkOn && sdk.client.read.getDialog?.());
    if (asked) await talkOn();
    // A yes may fade the screen and move the player a few ticks on (Fight Arena's "Return to the arena?", seen live).
    const moved = () => { const at = sdk.client.read.location(sdk.client.read.self()); return at.x !== stood.x || at.y !== stood.y; };
    for (let t = 0; asked && !moved() && t < 10; t++) await sdk.client.actions.waitForTicks(1);
    const now = sdk.client.read.location(sdk.client.read.self()), crossed = asked && (now.x !== stood.x || now.y !== stood.y);
    result.doors = [...(result.doors ?? []), door.x + "," + door.y];
    // One that lets the player through and shuts behind them (Ernest the Chicken's maze): moved, and nothing said it is locked.
    const refused = (sdk.client.read.getChat?.({ limit: 10 }) ?? []).some(m => (m.serial ?? 0) > since && /locked|won't (?:open|budge)|can't (?:open|reach|go)/i.test(m.text ?? ""));
    const through = maze && Boolean(opened?.success) && moved() && !refused;
    // Or a wall that takes them across and is shut again (Elemental Workshop's odd wall, seen live: its other leaf took them back out):
    // the door lies between where it stood and the target, and no longer once it has moved.
    const beyond = p => (p.x - door.x) * (target.x - door.x) + (p.y - door.y) * (target.y - door.y) > 0;
    const across = Boolean(target && opened?.success) && !refused && !beyond(stood) && beyond(now);
    const changed = crossed || through || across || !!opened?.success && !Places.guildDenial(sdk.client.read.getChat?.({ limit: 10 }) ?? [], since)
        && !near().some(l => l.x === door.x && l.y === door.y && (l.z ?? 0) === (door.z ?? 0)
            && (l.options ?? l.actions ?? []).some(o => /^open$/i.test(o)));
    if (!changed) failed(key);
    return changed;
}
/**
 * A maze of doors the planner knows no way through (Ernest the Chicken's levers): the doors it can click from here, the one nearest the
 * goal first, each once, until the goal itself can be clicked. `rest` is tryBarrier's. Whether it got there.
 */
const MAZE_DOORS = 12, MAZE_VIEW = 20;
async function throughMaze({ sdk, target, triedDoors, ...rest }) {
    const reach = l => { try { return sdk.client.queries.canReachObject?.(sdk.client.read.self(), l) === true; } catch { return false; } };
    const inView = () => sdk.client.read.getNearbyLocs?.({ radius: MAZE_VIEW }) ?? [];
    const there = () => { const it = target.id == null ? null : inView().find(l => l.x === target.x && l.y === target.y && l.id === target.id); return Boolean(it) && reach(it); };
    for (let n = 0; n < MAZE_DOORS && !there(); n++) {
        const door = Places.mazeDoor(inView(), sdk.client.read.location(sdk.client.read.self()), target, triedDoors, reach);
        if (!door) return false;
        await tryBarrier({ sdk, target, triedDoors, ...rest, maze: true, door });
    }
    return there();
}
/**
 * An NPC without the option wanted. One that shows nothing at all to click stands where it cannot be spoken to from here (Fight
 * Arena's Sammy, seen from outside the arena: 160 tries, seen live): the door between is opened. One with other options is not.
 */
async function behindDoor({ npc, wanted, openBarrier }) {
    const shown = npc.options ?? [];
    if (!shown.some(o => !/^(examine|walk)/i.test(o)) && await openBarrier(npc)) return { success: true, message: "through the door to " + npc.name };
    return { success: false, message: "no " + wanted + " on " + npc.name + " (" + (shown.join(", ") || "no options") + ")" };
}
const BACK_VIEW = 24; // the way it came lies as far off as it walked since
const FAR_VIEW = 30;  // with nothing to cross near it: as far as it sees
/**
 * Clicks across the obstacle in view on the way to `target` (Places.obstacle), each once a step; whether it took the player anywhere.
 * `back`: with none on the way, the one it came over. `keep`: what the step has it carry, used on one its click does not move it over.
 */
async function pastObstacle({ sdk, actions, target, tried, result, talkOn = null, back = false, keep = [] }) {
    const from = sdk.client.read.location(sdk.client.read.self());
    const seen = radius => Places.obstacle(sdk.client.read.getNearbyLocs?.({ radius }) ?? [], from, target, tried, { back });
    const it = back ? seen(BACK_VIEW) : seen(15) ?? seen(FAR_VIEW);
    if (!it) return false;
    tried.add([it.x, it.y, it.z ?? 0].join(","));
    (result.obstacles ??= []).push((it.name ?? it.id) + "@" + it.x + "," + it.y);
    await actions.interactLoc(it, Places.acrossOption(it), { timeoutTicks: 30 });
    await sdk.client.actions.waitForTicks(4);
    if (talkOn && sdk.client.read.getDialog?.()) await talkOn();
    if (await isAcross({ sdk, it, from, target })) return true;
    for (const item of Questing.carriedFor(keep, bagItems(sdk) ?? [])) {
        await actions.useItemOnLoc(item, it, { timeoutTicks: 20 });
        await sdk.client.actions.waitForTicks(4);
        if (talkOn && sdk.client.read.getDialog?.()) await talkOn();
        if (await isAcross({ sdk, it, from, target })) return true;
    }
    return false;
}
/** Whether it is over the obstacle `it`, clicked from `from`, not only beside it: no longer on that side of it. */
async function isAcross({ sdk, it, from, target }) {
    const now = sdk.client.read.location(sdk.client.read.self()), side = p => Math.sign((p.x - it.x) * (target.x - it.x) + (p.y - it.y) * (target.y - it.y));
    if ((now.z ?? 0) !== (from.z ?? 0) || side(now) !== side(from) || Math.max(Math.abs(now.x - it.x), Math.abs(now.y - it.y)) > 6) return true;
    // On its far edge (Gu'Tanoth's gap is clicked by the edge it lands on): across when the route planner knows no way back.
    if (typeof sdk.client.queries.routeExists !== "function" || (now.x === from.x && now.y === from.y)) return false;
    let way;
    for (let t = 0; t < 10 && (way = sdk.client.queries.routeExists(sdk.client.read.self(), { x: from.x, y: from.y, z: from.z ?? 0 })) === undefined; t++) await sdk.client.actions.waitForTicks(1);
    return way === false;
}
/**
 * A walk that stuck on its planned way: the boulder ahead mined or pushed off it (Places.inTheWay), each once a step. The planner knows
 * the map, not what stands in a player's own copy of it (Tale of the Righteous's cave, seen live). Whether it is gone.
 */
async function clearWay({ sdk, actions, walk, tried, result }) {
    const to = Places.stuckAt(walk);
    const it = to && Places.inTheWay(sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? [], sdk.client.read.location(sdk.client.read.self()), to, tried);
    if (!it) return false;
    tried.add([it.x, it.y, it.z ?? 0].join(","));
    (result.obstacles ??= []).push((it.name ?? it.id) + "@" + it.x + "," + it.y);
    await actions.interactLoc(it, Places.clearOption(it), { timeoutTicks: 30 });
    const stands = () => (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).some(l => l.id === it.id && l.x === it.x && l.y === it.y);
    for (let t = 0; t < 12 && stands(); t++) await sdk.client.actions.waitForTicks(1);
    return !stands();
}
const HOPS_MOST = 30, JUMP_TO = /^jump[- ]to$/i;
/**
 * Over rocks that offer "Jump-To" until `target` can be clicked: from each rock every other once, those it has not stood on first, the
 * nearest first. Whether it got there; `result.hops` counts its landings.
 */
async function overRocks({ sdk, actions, target, result }) {
    const key = l => l.x + "," + l.y, me = () => sdk.client.read.location(sdk.client.read.self());
    const there = () => { try { return sdk.client.queries.canReachObject?.(sdk.client.read.self(), target) === true; } catch { return false; } };
    const tried = new Set(), stood = new Set();
    let on = key(me());
    for (let i = 0; i < HOPS_MOST; i++) {
        if (i && there()) return true;
        const at = me(), far = l => Math.hypot(l.x - at.x, l.y - at.y);
        stood.add(key(at));
        const rock = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => (l.options ?? []).some(o => JUMP_TO.test(o ?? "")) && key(l) !== key(at) && !tried.has(on + ">" + key(l)))
            .sort((a, b) => stood.has(key(a)) - stood.has(key(b)) || far(a) - far(b))[0];
        if (!rock) return false;
        tried.add(on + ">" + key(rock));
        await actions.interactLoc(rock, rock.options.find(o => JUMP_TO.test(o ?? "")), { timeoutTicks: 15 });
        await sdk.client.actions.waitForTicks(3);
        const now = me();
        if (Math.max(Math.abs(now.x - rock.x), Math.abs(now.y - rock.y)) <= 2 && key(now) !== key(at)) { on = key(rock); stood.add(on); result.hops = (result.hops ?? 0) + 1; }
    }
    return there();
}
// Close to a thing but on the wrong side of a wall (seen live: Fight Arena's chest, the Wizards' Tower staircase, Sir Vyvin's
// cupboard): the planner counts within one tile as arrived, whatever stands between. When the client's own route finder says the thing
// cannot be clicked from here, a tile beside it that is reached through a door (or another transport) is on its other side: it walks to
// that very tile. A tile reached without one is on this side, where the click has just failed.
// Two tries that lead nowhere end it: a side with no way, or a walk that stopped at a locked door (every side is behind the same one).
const BESIDE = [[0, 1], [1, 0], [0, -1], [-1, 0], [2, 0], [0, 2], [2, 1], [1, 2], [3, 0], [0, 3], [-1, 1]];
const NO_WAY_ROUND = 2;
async function otherSide({ sdk, actions, plan, target, result }) {
    if (!target || typeof plan !== "function") return false;
    const z = target.z ?? 0;
    const canClick = () => {
        try { return target.index != null ? Boolean(reachableFirst(sdk, [target])) : sdk.client.queries.canReachObject?.(sdk.client.read.self(), target) === true; } catch { return false; }
    };
    const shut = t => { try { return sdk.client.queries.tileBlocked?.(sdk.client.read.self(), t) === true; } catch { return false; } };
    // An item on the ground (it has no menu of its own): the object rule says nothing of it. A tile beside it with no wall between, however
    // the way there goes: a door that stands open is no door on the route (The Giant Dwarf's left boot).
    if (target.index == null && target.type == null && !target.options && typeof sdk.client.queries.projectileClear === "function") {
        const at = sdk.client.read.location(sdk.client.read.self()), open = t => { try { return sdk.client.queries.projectileClear(sdk.client.read.self(), t, { x: target.x, y: target.y, z }) === true; } catch { return false; } };
        if (Math.max(Math.abs(at.x - target.x), Math.abs(at.y - target.y)) <= 1 && open(at)) return false;
        let lost = 0;
        for (const [dx, dy] of BESIDE.slice(0, 4)) {
            const t = { x: target.x + dx, y: target.y + dy, z };
            if (shut(t) || !open(t)) continue;
            const walked = (await plan(t.x, t.y, z, { reach: 0 }).catch(() => null))?.result === "planned" && await actions.walkTo(t.x, t.y, 0, { z, run: true, timeoutTicks: 200 });
            if (walked?.success) { result.otherSide = (target.name ?? "it") + "@" + target.x + "," + target.y + " from " + t.x + "," + t.y; return true; }
            if (++lost >= NO_WAY_ROUND) return false;
        }
        return false;
    }
    if (canClick()) return false;
    // A door's two sides, by the edge of its tile it stands on: once the walk has gone through, that was the click (Holy Grail's whistle room).
    const past = t => [t.x < target.x, t.y > target.y, t.x > target.x, t.y < target.y][target.orientation & 3], leaf = target.type === 0 && /\b(?:door|gate)\b/i.test(target.name ?? "");
    // Or by the route itself, which went through it or its other leaf: one standing open is turned, and its edge says nothing (Temple of Ikov).
    const by = route => (route.legs ?? []).some(l => l.kind === "transport" && [l.transport?.object ?? l.arrive].some(d => d && (d.z ?? 0) === z && Math.max(Math.abs(d.x - target.x), Math.abs(d.y - target.y)) <= 1));
    const from = sdk.client.read.location(sdk.client.read.self());
    let none = 0;
    for (const [dx, dy] of BESIDE) {
        const t = { x: target.x + dx, y: target.y + dy, z };
        if (shut(t)) continue;
        const route = await plan(t.x, t.y, z, { reach: 0 }).catch(() => null);
        if (route?.result !== "planned") { if (++none >= NO_WAY_ROUND) return false; continue; }
        if (!(route.legs ?? []).some(l => l.kind === "transport")) continue;
        const walked = await actions.walkTo(t.x, t.y, 0, { z, run: true, timeoutTicks: 200 });
        if (walked?.success && leaf && (past(from) !== past(t) || by(route))) { result.otherSide = "through " + target.name; return "through"; }
        if (walked?.success && canClick()) {
            result.otherSide = (target.name ?? "it") + "@" + target.x + "," + target.y + " from " + t.x + "," + t.y;
            return true;
        }
        if (!walked?.success && ++none >= NO_WAY_ROUND) return false;
    }
    return false;
}
function reachOrWalk(actions, sdk, stop = () => null, jitter = () => 0) {
    if (!actions || actions.__reach) return actions;
    // The SDK's actions use private fields: every other method is called on the real object (a Proxy that binds), never on a copy.
    const own = { __reach: true };
    for (const name of STOPPABLE) {
        if (typeof actions[name] !== "function") continue;
        if (!REACH_CLICKS.includes(name)) { own[name] = async (...args) => { if (stop()) return { success: false, reason: "fleeing", message: stop() }; const j = jitter(name); if (j) await sdk.client.actions.waitForTicks(j); return actions[name](...args); }; continue; }
        own[name] = async (...args) => {
            if (stop()) return { success: false, reason: "fleeing", message: stop() };
            const j = jitter(name);
            if (j) await sdk.client.actions.waitForTicks(j);
            // A target named by pattern: the nearest one it can walk to, not the nearest in a straight line (the SDK's pick ignores fences;
            // seen live, bud clicked a cow and wheat behind fences). sdk.canReachObject / canReachEntity are rule reads.
            if (name === "interactLoc") args[0] = reachableTarget(sdk, "loc", args[0], args[1]);
            else if (name === "interactNpc") args[0] = reachableTarget(sdk, "npc", args[0], args[1]);
            else if (name === "attack") args[0] = reachableTarget(sdk, "npc", args[0], "Attack");
            else if (name === "openShop" && args[0] != null) args[0] = reachableTarget(sdk, "npc", args[0], "Trade");
            else if (name === "gather") args[0] = reachableTarget(sdk, args[2]?.npc ? "npc" : "loc", args[0], args[1]);
            // A click may be delayed by jitter. Resolve the same NPC again before dispatch.
            if ((name === "attack" || (name === "interactNpc" && /^attack$/i.test(args[1]))) && args[0]?.index != null) {
                const old = args[0];
                const seen = sdk.client.read.getNearbyNpcs({ radius: 15 }), fresh = seen.find(n => n.index === old.index && n.id === old.id && n.name === old.name);
                if (!fresh || !(fresh.options ?? []).some(o => /^attack$/i.test(o))
                    || !Fighting.attackable(sdk, [fresh])) return { success: false, reason: "cant_reach", target: old };
                // Somebody else's fight (Questing.mayEngage: multi is anybody's): no door leads to it, another target does.
                if (!Questing.mayEngage({ sdk, npc: fresh, seen: [fresh] })) return name === "attack" ? { success: false, reason: "cant_reach", target: old } : { success: false, reason: "taken", message: "Someone else is fighting that.", target: old };
                args[0] = fresh;
            }
            const since = lastSerial(sdk);
            let done = false;
            // An attack counts as begun by the SDK the tick its target is set, before the game's answer: a refusal that follows ("I can't
            // reach that!", "I'm already under attack.", "Someone else is fighting that.") makes it a failed click (seen live: RouteProbe
            // attacked an imp while a bear hit it, success with "I'm already under attack.").
            const click = Promise.resolve(actions[name](...args)).then(async r => {
                if ((name === "attack" || (name === "interactNpc" && /^attack$/i.test(args[1]))) && r?.success) { await sdk.client.actions.waitForTicks(1); const no = refusedFight(sdk, since); if (no) r = { ...r, success: false, reason: /reach/i.test(no) ? "cant_reach" : "refused", message: no }; }
                done = true; return r;
            });
            click.catch(() => {});
            const watch = (async () => {
                for (let t = 0; t < 60 && !done; t++) {
                    await sdk.client.actions.waitForTicks(1);
                    if (!done && cannotReach(sdk, since)) return { success: false, reason: "cant_reach", message: "I can't reach that!" };
                }
                return click;
            })();
            return Promise.race([click, watch]);
        };
    }
    return new Proxy(actions, { get: (target, key) => key in own ? own[key] : (typeof target[key] === "function" ? target[key].bind(target) : target[key]) });
}
const refusedFight = (sdk, since) => World.gameSays(sdk, 10).find(m => (m.serial ?? 0) > since && /can't reach that|already under attack|someone else is fighting|not in a multi/i.test(m.text ?? ""))?.text ?? null;
const cannotReach = (sdk, since) => World.gameSays(sdk, 10).some(m => (m.serial ?? 0) > since && /can't reach that/i.test(m.text ?? ""));
const noRoom = (sdk, since) => Questing.toldNoRoom(World.gameSays(sdk, 10), since) || World.gameSays(sdk, 10).some(m => (m.serial ?? 0) > since && /don.t have (enough )?(room|space)|inventory is (too )?full|not enough (inventory )?space/i.test(m.text ?? ""));
const lastSerial = sdk => (sdk.client.read.getChat?.({ limit: 1 }) ?? []).at(-1)?.serial ?? 0;
const recentMessages = (sdk, since) => World.gameSays(sdk, 10).filter(m => (m.serial ?? 0) > since).map(m => String(m.text ?? "").slice(0, 60)).slice(-4);
// All it was told while it did the step: in the boxes it clicked through (`said`) and by the game in the chat box since the step began.
const saidInStep = (sdk, { said, chatFrom } = {}) => [said ?? [], World.gameSays(sdk, 20).filter(m => (m.serial ?? 0) > (chatFrom ?? Infinity)).map(m => String(m.text ?? "").replace(/<[^>]*>/g, ""))].flat().join(" ");
// Death's Office: Death and his portal are in view (a player knows where they are after dying).
const inDeathsOffice = sdk => Boolean(sdk.client.read.findNearbyNpc?.(/^death$/i)) && Boolean(sdk.client.read.findNearbyLoc?.(/^portal$/i));
// Leave Death's Office as a player does: hear what Death has to say (the first death keeps a player until every topic is heard; a heard
// topic is struck through), say "I think I'm done here.", then use the portal. Bounded; returns whether it got out.
async function leaveDeathsOffice(sdk, actions) {
    let talked = 0;
    for (let i = 0; i < 80 && inDeathsOffice(sdk); i++) {
        const d = sdk.client.read.getDialog?.();
        if (d?.kind === "options") {
            const options = d.options ?? [];
            const fresh = options.find(o => !/<str>/i.test(o) && !/done here/i.test(o));
            const done = options.find(o => /done here/i.test(o));
            sdk.client.actions.clickDialogByText(String(fresh ?? done ?? options[0]).replace(/<[^>]*>/g, ""));
        } else if (d) sdk.client.write.continueDialog();
        else if (i % 6 === 0) { await actions.interactLoc(/^portal$/i, "Use", { timeoutTicks: 8 }); }
        else if (i % 6 === 3 && talked < 6) { talked += 1; await actions.interactNpc?.(/^death$/i, "Talk-to"); }
        await sdk.client.actions.waitForTicks(1);
    }
    return !inDeathsOffice(sdk);
}
// Send one walk as Activity.walkChoice decided (`how`): the walk_to child, or the SDK's walk with the step's whole budget (its own default,
// 500 ticks, is too short for Lumbridge to a dungeon). `through(tile, tolerance, ms)`: a door that asked a question closed it and failed the
// walk; it answers and goes on, or null. Not after a timeout, which would spend the whole budget again. "ok" or "failed: why".
// `pays`: a quest's walk, or one that carries its fare (Life.withFare), which takes a charter ship and pays its fare where no other way goes (walkTo's charters).
async function sendWalk({ run, actions, through, note = () => {} }, { tile, tolerance, ms, how, pays = false }) {
    const byShip = said => pays && / is a charter ship to /.test(said ?? "");
    let ship = false;
    if (how.child) {
        const walked = await run("walk_to", { tile, tolerance, run: true }, ms);
        ship = walked.startsWith("failed") && byShip(walked);
        if (!ship) return walked.startsWith("failed") ? (await through(tile, tolerance, ms)) ?? walked : walked;
    }
    const go = more => actions.walkTo(tile.x, tile.y, tolerance, { z: how.to, run: true, teleports: how.teleports, timeoutTicks: how.ticks, stopOnQuestion: true, ...more });
    const t = Date.now();
    let w = await go(ship ? { charters: true } : {});
    if (!ship && w?.success === false && byShip(w.message)) w = await go({ charters: true });
    note("walkTo floor " + how.from + "->" + how.to + " " + (Date.now() - t) + " to " + tile.x + "," + tile.y + "," + how.to);
    if (w?.success !== false) return "ok";
    return (w.reason !== "timeout" ? await through(tile, tolerance, ms) : null) ?? Places.walkFailure(w.message);
}
/**
 * Take what lies at a spawn: walk there, then click until the bag holds `step.amount` (one) more of the item than before. Counted in units
 * of that item, not in bag slots: a stack that grew is a success, and an item it already had says nothing about the spawn. `result` gets
 * `walk`, `pickup` and `got`; `walk()` is the caller's walk, `blocked(tile)` whether a tile cannot be stood on.
 */
async function fetchSpawn({ sdk, actions, step, result, walk, blocked }) {
    const item = Activity.exactly(step.item);
    const units = () => bagItems(sdk).filter(i => item.test(i.name)).reduce((n, i) => n + (i.amount ?? i.count ?? 1), 0);
    const before = units(), missing = () => units() - before < (step.amount ?? 1);
    result.walk = await walk();
    for (let attempt = 0; result.walk === "ok" && attempt < (step.wait ? 8 : 3) && missing(); attempt++) {
        // A spawn is either an item lying on the ground or a map object with "Take" (the Lumbridge Swamp net is object 674): try both,
        // as a player would click whichever is there.
        const had = units();
        try {
            const ground = await actions.pickupItem(item, { timeoutTicks: 30 });
            if (!ground?.success) {
                const took = await actions.interactLoc(item, "Take", { timeoutTicks: 30 });
                result.pickup = took?.success ? "took object" : (ground?.message ?? "") + "; " + (took?.message ?? "");
            } else result.pickup = "picked up";
        } catch (error) { result.pickup = String(error?.message ?? error).slice(0, 100); }
        // Only a miss waits (for the spawn to come back): a pickup that worked moves straight on.
        if (units() <= had) await sdk.client.actions.waitForTicks(3);
    }
    // An item on a table (a blocked tile) is taken from beside it, and not every side reaches it (seen live: the Lumbridge kitchen
    // knife, "I can't reach that!" from the west, taken from the east). Each free side in turn, as a player walks round the table.
    if (result.walk === "ok" && missing() && blocked(step.tile)) {
        const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: step.tile.x + dx, y: step.tile.y + dy, z: step.tile.z ?? 0 })).filter(t => !blocked(t));
        for (const side of sides) {
            if (!missing()) break;
            const w = await actions.walkTo(side.x, side.y, 0, { z: side.z, run: true });
            if (w?.success === false) continue;
            try { const got = await actions.pickupItem(item, { timeoutTicks: 10 }); if (got?.success) result.pickup = "picked up from " + side.x + "," + side.y; } catch { /* the next side */ }
        }
    }
    result.got = !missing();
}
/**
 * What an open shop's shelf says of one item: `{ stock, why, remember }`. `stock` when it can be bought. `remember` is what to hold against the
 * shop: "for a while" when it is sold out, "never" when it is not on the list at all, null when it is there or the shop did not open (a shop
 * not seen says nothing about its stock; live: bud marked the Lumbridge store "no bucket" with three on the shelf).
 */
function shelfCheck({ opened, shop, item }) {
    const named = Activity.exactly(item), stock = shop?.items?.find(i => named.test(i.name)) ?? null;
    if (opened && stock && stock.count !== 0) return { stock, why: null, remember: null };
    return { stock: null, why: !shop ? "did not open" : stock ? "sold out" : "not stocked", remember: !shop ? null : stock ? "for a while" : "never" };
}

module.exports = { reachableFirst, reachableTarget, tryBarrier, throughMaze, behindDoor, pastObstacle, clearWay, overRocks, otherSide,
    reachOrWalk, saidInStep, sendWalk, fetchSpawn, shelfCheck, inDeathsOffice, lastSerial, noRoom, leaveDeathsOffice,
    openPouchesNow, refusedFight, recentMessages, cannotReach };
