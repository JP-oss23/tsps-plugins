"use strict";

// Quests: fights a step asks for, prayers, spells and weapons.
const { bagItems } = require("./Bag.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const Helper = require("./Helper.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const { isFood, BANDAGED } = require("./Food.LivingPlayer");
const {
    attackableNpc, INSTANCE_X, QUIET_SCENES, QUIET_MS, shows, FREE_WAIT, HUNT_AWAY, HUNT_PLACES, TAKEN, stepWords, bandagesHeld,
    FRIEND_HURT, BANDAGES, BANDAGES_AT_ONCE, BANDAGES_AHEAD, READY, shut, next, takeOff, lower, UNDER_MAP, MADE_MOST, rotting, apart, TOOL,
    STYLE_NAMES, PROTECTS, RESTORES, SIP_UNDER, SIP_EVERY, SIPS, SIP_SHARE, foughtFor,
} = require("./QuestCore.LivingPlayer");

function mayEngage({ sdk, npc, seen, guards = false }) {
    const mine = sdk.client.read.getPlayer?.()?.index, on = n => (n.interactingIndex != null && n.interactingIndex >= 0 && n.interactingPlayer !== false ? n.interactingIndex : null);
    const theirs = on(npc) !== null && on(npc) !== mine, busy = seen.some(n => n.index !== npc.index && mine != null && on(n) === mine && attackableNpc(n));
    if (!theirs && (guards || !busy || on(npc) === mine)) return true; // his `guards` (guardsFirst) with him on it still; one of those on it already is fought back in single-way combat too
    try { const handle = (sdk.client.read.npcsNear(sdk.client.read.self(), 20) ?? []).find(h => sdk.client.read.index(h) === npc.index); return handle != null && sdk.client.queries.inMulti(sdk.client.read.self()) === true && ((sdk.client.read.location(sdk.client.read.self())?.x ?? 0) >= INSTANCE_X || sdk.client.queries.inMulti(handle) === true); } catch { return false; }
}
/** A target that sleeps until it is woken (Vorkath's Poke): woken, and the one that then can be attacked; null when one can be already, or none wakes. */
const ROUSE = /^(?:poke|wake|wake-up|rouse|disturb)$/i, RISES_IN = 20;
async function rouse({ sdk, actions, step, shows }) {
    const seen = () => sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], kind = seen().filter(n => shows(n, step.ids));
    const sleeper = kind.some(attackableNpc) ? null : kind.find(n => (n.options ?? []).some(o => ROUSE.test(o ?? "")));
    if (!sleeper) return null;
    const poked = await actions.interactNpc(sleeper, sleeper.options.find(o => ROUSE.test(o ?? "")), { timeoutTicks: 15 });
    if (poked?.success === false) return null;
    for (let t = 0; t < RISES_IN; t += 2) {
        await sdk.client.actions.waitForTicks(2);
        const up = seen().find(n => n.index === sleeper.index && attackableNpc(n));
        if (up) return up;
    }
    return null;
}
/** One of the step's targets it may engage, waiting up to FREE_WAIT ticks for one. `find` picks among those free, `shun`: ones the game just
 *  refused. `{ npc, taken }`: taken when they are there and every one is somebody else's. */
async function freeTarget({ sdk, step, shows, find, shun = new Set() }) {
    for (let t = 0; ; t += 2) {
        const seen = sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], kind = seen.filter(n => shows(n, step.ids) && attackableNpc(n));
        if (!kind.length) return { npc: null, taken: t > 0 };
        const free = kind.filter(npc => !shun.has(npc.index) && mayEngage({ sdk, npc, seen, guards: step.guards })), npc = free.length ? find(free) : null;
        if (npc) return { npc, taken: false };
        if (t >= FREE_WAIT) return { npc: null, taken: true };
        await sdk.client.actions.waitForTicks(2);
    }
}
/** A kill step at the place it moved its hunt to (questLogAfter `hunt`), while it is the same step. */
function huntStep(log, step) {
    const h = log?.[step?.quest]?.hunt;
    return h && step.option === "Attack" && h.step === stepWords(step) ? { ...step, at: { x: h.x, y: h.y, z: h.z } } : step;
}
/** Bandages out of the medical boxes until it holds `want`: all it needs at once, with the amount typed. A box that gave none is in `empty`. */
async function takeBandages({ sdk, actions, want, talkOn, empty = new Set() }) {
    const boxes = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => (l.options ?? []).includes("Take-many") && !empty.has(l.x + "," + l.y)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    for (const box of boxes) {
        const had = bandagesHeld(sdk), lacks = Math.min(want - had, 28 - (bagItems(sdk) ?? []).length);
        if (lacks < 1) return;
        await actions.interactLoc(box, "Take-many", { timeoutTicks: 10 });
        sdk.client.write.countDialog(lacks);
        for (let t = 0; t < 3 && bandagesHeld(sdk) === had; t++) await sdk.client.actions.waitForTicks(1);
        if (sdk.client.read.getDialog?.()) await talkOn();
        if (bandagesHeld(sdk) - had < lacks) empty.add(box.x + "," + box.y);
    }
}
/** Before it says it is ready to fight, where boxes of bandages stand: enough for the whole fight (its friend falls while it fetches them). */
const stockBandages = async ctx => { if (READY.test(ctx.text ?? "")) await takeBandages({ ...ctx, want: BANDAGES_AHEAD }); };
/** A friend who is fed what it carries (The Blood Moon Rises' Ivan, 15 a bite; a burst takes 33 of his 90), and the step that goes to that fight. */
const FED = /^Kill the vyrewatches around Ivan\b/i, FED_AT = 0.84, REFUSED = 12;
const FEEDS = { the_blood_moon_rises: /^Talk to Ivan in the Myreque Hideout\b.*\bto return to the Castle Drakan courtyard/i };
const fedBy = text => FED.test(text ?? ""), feedsFriend = step => Boolean(FEEDS[step?.quest]?.test(String(step.why ?? "")));
function feeder({ sdk, actions }) {
    let not = -Infinity; // he is in shock at first and takes nothing: the fight goes on meanwhile
    return async () => {
        const friend = () => (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(n => (n.options ?? []).includes("Heal") && n.hitpoints > 0 && n.hitpoints < n.maxHitpoints * FED_AT);
        const food = () => (bagItems(sdk) ?? []).filter(i => isFood(i?.name)).length, hurt = friend(), had = food();
        if (!hurt || !had || sdk.client.read.tick() < not) return false;
        await actions.interactNpc(hurt, "Heal", { timeoutTicks: 4 });
        if (food() >= had) not = sdk.client.read.tick() + REFUSED;
        return true;
    };
}
function friendKeeper({ sdk, actions, text, talkOn }) {
    if (fedBy(text)) return feeder({ sdk, actions });
    if (!BANDAGED.test(text ?? "")) return async () => false;
    const empty = new Set(), held = () => bandagesHeld(sdk);
    return async () => {
        const friend = () => (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(n => (n.options ?? []).includes("Heal") && n.hitpoints > 0 && n.hitpoints < n.maxHitpoints * FRIEND_HURT);
        if (!friend()) return false;
        if (!held()) await takeBandages({ sdk, actions, want: BANDAGES_AT_ONCE, talkOn, empty });
        const hurt = held() ? friend() : null;
        if (hurt) await actions.interactNpc(hurt, "Heal", { timeoutTicks: 10 });
        return Boolean(hurt);
    };
}
const OFF_FOE = 4, BEATEN = 8;
/** Watched for `most` ticks; for `long` while it is `fed`, where the foe has specials to dodge: between two steps nobody dodges (Ennius Tullus burnt who did). */
async function fightOut({ sdk, index, most = 60, long = 0, fed = () => false, sidestep = null, again = null, strike = null, adds = null, flee = null }) {
    let on = null, off = 0, down = 0; // the one of its summoned it is fighting; ticks it has been off its foe; ticks that one lies beaten
    // A bite takes a player off its foe, and only one that sets off its retaliation brings it back.
    const lost = n => { const at = sdk.client.read.getPlayer?.()?.targetIndex; off = at === undefined || at === n.index ? 0 : off + 1; return off > 0 && off % OFF_FOE === 1; };
    for (let t = 0; t < most || (t < long && fed()); t++) {
        if (sdk.client.read.getDialog?.()) return "words";
        const npcs = sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? [], it = npcs.find(n => n.index === index);
        if (!it) return "gone";
        const called = adds ? npcs.filter(n => adds(n) && (n.hitpoints ?? 1) > 0 && !shut(n)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)) : [], next = called.find(n => n.index === on) ?? called[0] ?? null;
        down = !next && it.hitpoints === 0 && shut(it) ? down + 1 : 0;
        if (down >= BEATEN) return "gone";
        if (down) { on = null; await sdk.client.actions.waitForTicks(1); continue; }
        if (await flee?.()) { on = next?.index ?? null; await again?.(next ?? it); continue; }
        if ((next?.index ?? null) !== on) { on = next?.index ?? null; await again?.(next ?? it); continue; }
        if (next) { if (lost(next)) await again?.(next); await sdk.client.actions.waitForTicks(1); continue; }
        if (await sidestep?.(it) || lost(it)) { await again?.(it); if (off) await sdk.client.actions.waitForTicks(1); } else if (!(await strike?.(it))) await sdk.client.actions.waitForTicks(1);
    }
    return "still there";
}
/**
 * "You need to hit him at least once with all 4 elemental blast spell" (Family Crest's Chronozon, whole again when nearly dead otherwise): each
 * cast until the game says he weakens, a splash again. The spells that landed; null for other words. `eat()`: a bite when low.
 */
const FOUR_BLASTS = /\ball (?:4|four) elemental blast spells?\b/i, BLAST_TRIES = 15, WEAKENS = /\bweakens\.\.\./i;
const BLAST_RUNES = { "Wind Blast": { "Air rune": 3, "Death rune": 1 }, "Water Blast": { "Water rune": 3, "Air rune": 3, "Death rune": 1 }, "Earth Blast": { "Earth rune": 4, "Air rune": 3, "Death rune": 1 }, "Fire Blast": { "Fire rune": 5, "Air rune": 4, "Death rune": 1 } };
async function fourBlasts({ sdk, actions, npc, text, eat = async () => false }) {
    if (!FOUR_BLASTS.test(String(text ?? ""))) return null;
    const landed = [], lines = () => sdk.client.read.getChat?.({ limit: 10 }) ?? [], newest = () => lines().at(-1)?.serial ?? 0;
    const foe = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => n.index === npc.index), low = () => { const p = sdk.client.read.getPlayer?.() ?? {}; return (p.hitpoints ?? 1) < 0.55 * (p.maxHitpoints || 1); };
    const runes = spell => Object.entries(BLAST_RUNES[spell]).every(([name, n]) => (bagItems(sdk) ?? []).some(i => i.name === name && (i.amount ?? i.count ?? 1) >= n));
    for (const spell of Object.keys(BLAST_RUNES)) for (let n = 0; n < BLAST_TRIES && runes(spell); n++) {
        if (low()) await eat();
        const him = foe(), since = newest();
        if (!him) return landed;
        await actions.castSpell(him, spell, { timeoutTicks: 5 });
        for (let t = 0; t < 3 && newest() === since; t++) await sdk.client.actions.waitForTicks(1);
        if (lines().some(m => (m.serial ?? 0) > since && WEAKENS.test(m.text ?? ""))) { landed.push(spell); break; }
    }
    return landed;
}
/**
 * A foe that only magic may touch, in one form after another (Kolodion): Fire Blast by hand until none of them is left, off with what it wears that
 * spoils a spell first. With `costs` (rune: how many) another spell, on whoever is named (Symbol.LivingPlayer). "gone", "no runes", "hurt" with nothing to eat, "still there" after `most` ticks; null for other words.
 */
const MAGIC_ALONE = /^Defeat Kolodion's various forms\b/i, MAGIC_BONUS = 3, NEXT_FORM = 25, CAST_TICKS = 5;
async function castOut({ sdk, actions, text, name = "Kolodion", bonuses = () => null, eat = async () => false, most = 900, spell = "Fire Blast", costs = null, first = null, before = null }) {
    if (!costs && !MAGIC_ALONE.test(String(text ?? ""))) return null;
    for (const item of (sdk.client.read.getEquipment?.() ?? []).filter(i => i?.id > 0 && (bonuses(i)?.[MAGIC_BONUS] ?? 0) < 0)) await takeOff({ sdk, actions, item });
    const end = sdk.client.read.tick() + most;
    const runes = () => Object.entries(costs ?? BLAST_RUNES[spell]).every(([rune, n]) => (bagItems(sdk) ?? []).some(i => i.name === rune && (i.amount ?? i.count ?? 1) >= n));
    for (let none = 0; sdk.client.read.tick() < end;) {
        const near = (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).filter(n => (n.options ?? []).some(o => /^attack$/i.test(o ?? "")) && (n.hitpoints ?? 1) > 0), him = near.find(n => n.name === name);
        const foe = him && ((first && near.find(n => first.test(n.name ?? ""))) || him); // what heals him goes first
        if (!foe) { if (++none > NEXT_FORM) return "gone"; await sdk.client.actions.waitForTicks(1); continue; }
        none = 0;
        const p = sdk.client.read.getPlayer?.() ?? {}, share = (p.hitpoints ?? 1) / (p.maxHitpoints || 1);
        if (share < 0.55 && !(await eat()) && share < 0.3) return "hurt";
        if (!runes()) return "no runes";
        await before?.();
        const next = sdk.client.read.tick() + CAST_TICKS;
        await actions.castSpell(foe, spell, { timeoutTicks: 3 });
        if (sdk.client.read.tick() < next) await sdk.client.actions.waitForTicks(next - sdk.client.read.tick());
    }
    return "still there";
}
/**
 * A foe whose head icon shows the prayer against the weapon in hand (Twilight's Promise's knight, after four hits of a kind): a spell, by hand,
 * until the prayer is against magic; then the weapon again. Whether it did something this time: false when he prays against neither, or
 * there are no runes for one.
 */
const PRAYS = { melee: 0, ranged: 1, magic: 2 }, BOLT = { spell: "Fire Bolt", runes: { "Air rune": 3, "Fire rune": 4, "Chaos rune": 1 } };
function otherStyle({ sdk, actions }) {
    let casting = false;
    const hand = () => (BOW.test((sdk.client.read.getEquipment?.() ?? []).find(i => i?.id > 0 && i.slot === 3)?.name ?? "") ? PRAYS.ranged : PRAYS.melee);
    const runes = () => Object.entries(BOLT.runes).every(([name, n]) => (bagItems(sdk) ?? []).some(i => i.name === name && (i.amount ?? i.count ?? 1) >= n));
    return async foe => {
        if (casting && (foe.headIcon === PRAYS.magic || !runes())) { casting = false; await actions.attack(foe, { timeoutTicks: 5 }); return true; }
        if (!casting && foe.headIcon === hand() && runes()) casting = true;
        if (!casting) return false;
        const cast = await actions.castSpell(foe, BOLT.spell, { timeoutTicks: 5 });
        if (cast?.success === false) await sdk.client.actions.waitForTicks(1);
        return true;
    };
}
/** Whether the NPC a "when he attacks you, kill him" step points at has turned on it. */
const onIt = ({ sdk, npc, step }) => Words.fightsAfter(step.why) && step.ids.includes(npc.id) && npc.interactingIndex != null && npc.interactingIndex === sdk.client.read.getPlayer?.()?.index;
/** The fight such a step ends in, to its end (`most` ticks a round, up to `rounds` clicks); null when it asks for none. */
async function fightBack({ sdk, actions, npc, step, rounds = 3 }) {
    if (!Words.fightsAfter(step.why) || !step.ids.includes(npc.id)) return null;
    let end = "still there";
    for (let n = 0; n < rounds && end === "still there"; n++) {
        const it = (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(e => e.index === npc.index && step.ids.includes(e.id));
        if (!it) return { success: true, message: "gone" };
        const click = await actions.interactNpc(it, "Attack", { timeoutTicks: 30 });
        if (click?.success === false) return click;
        end = await fightOut({ sdk, index: npc.index });
    }
    return { success: end !== "still there", message: end };
}
function castBeside({ step, inv = [], locs = [], sites = () => [], here = null }) {
    const m = /\bcast the (.+?) next to (?:an? |the )?(.+?)(?: in | to |[.,]|$)/i.exec(String(step?.why ?? ""));
    if (!m || !step.ids?.length || step.at) return null;
    // Uncast, so what grows there is another player's: that log is passed over (seen live: Nature Spirit's stone took no such fungus).
    const spell = inv.find(i => lower(i.name) === lower(m[1])), grown = locs.filter(l => step.ids.includes(l.id) || step.ids.includes(l.displayId));
    if (!spell) return null;
    const from = here && here.y >= UNDER_MAP ? { ...here, y: here.y - UNDER_MAP, z: 0 } : here;
    const spot = rotting(m[2]).map(n => (sites(n, from) ?? []).find(s => !grown.some(l => apart(l, s) <= 1))).find(Boolean);
    return spot ? { ...step, do: "qh-item", item: spell.name, ids: [spell.id], verb: "cast", at: { x: spot.x, y: spot.y, z: spot.z ?? 0 }, then: step.ids } : null;
}
/** Whether a step names nothing but a tutorial, and the client's own arrow shows what is next in it. */
const arrowLed = (sdk, text) => /\btutorial\b/i.test(text ?? "") && ["tile", "npc"].includes(sdk.client.read.getHintArrow?.()?.kind);
/**
 * "Complete the Guardians of the Rift tutorial.": the flashing arrow is followed as a player does: who it is over is talked to (or given
 * its first option), what it is over is clicked, and an empty tile is walked to. On until it is gone, or ARROW_STILL tries changed neither
 * it nor the bag. Null with no arrow to follow.
 */
const ARROW_MOST = 60, ARROW_STILL = 4, ARROW_WAIT = 20, ARROW_REACH = 2;
async function followArrow({ sdk, actions, text, talkOn }) {
    if (!arrowLed(sdk, text)) return null;
    const mark = () => JSON.stringify([sdk.client.read.getHintArrow?.() ?? null, (bagItems(sdk) ?? []).map(i => [i.id, i.amount ?? i.count ?? 1])]);
    const first = e => (e.options ?? []).find(o => o && !/^examine$/i.test(o));
    // Over a statue that offers nothing: the thing it carries that is named like it ("Portal talisman (water)", the Guardian of Water).
    const bare = hint => (sdk.client.read.getNearbyLocs?.({ radius: 40 }) ?? []).filter(l => l.name && !first(l) && l.x === hint.x && l.y === hint.y)
        .map(l => ({ loc: l, item: (bagItems(sdk) ?? []).find(i => /\btalisman\b/i.test(i.name ?? "") && lower(l.name).split(/\W+/).some(w => w.length > 2 && lower(i.name).split(/\W+/).includes(w))) })).find(b => b.item);
    const said = () => (sdk.client.read.getChat?.({ limit: 6 }) ?? []), latest = () => Math.max(0, ...said().map(m => m.serial ?? 0));
    let moved = 0, still = 0, last = "";
    for (let n = 0; n < ARROW_MOST && still < ARROW_STILL; n++) {
        const hint = sdk.client.read.getHintArrow?.(), before = mark(), since = latest();
        if (!hint) break;
        const put = hint.kind === "npc" ? null : bare(hint);
        const far = l => Math.max(Math.abs(l.x - hint.x), Math.abs(l.y - hint.y)), nearest = list => list.filter(e => e.name && first(e) && far(e) <= ARROW_REACH).sort((a, b) => far(a) - far(b))[0];
        const loc = hint.kind === "npc" ? null : nearest(sdk.client.read.getNearbyLocs?.({ radius: 40 }) ?? []), under = hint.kind === "npc" ? null : nearest(sdk.client.read.getNearbyNpcs?.({ radius: 40 }) ?? []);
        // Between the two, somebody before something; the other one when the last try changed nothing.
        const theirs = under && (!loc || far(under) <= far(loc)), swap = still % 2 === 1 && under && loc;
        if (hint.kind === "npc" || (swap ? !theirs : theirs)) {
            const npc = under ?? (sdk.client.read.getNearbyNpcs?.({ radius: 40 }) ?? []).find(e => e.index === hint.index), option = npc ? first(npc) : null;
            last = npc?.name ?? "somebody not in view";
            if (option) await (/^talk/i.test(option) ? actions.talkTo(npc) : actions.interactNpc(npc, option, { timeoutTicks: 30 }));
        } else if (put) {
            last = put.item.name + " on " + put.loc.name;
            await actions.useItemOnLoc(put.item, put.loc, { timeoutTicks: 40 });
        } else {
            last = loc?.name ?? hint.x + "," + hint.y;
            const clicked = loc ? await actions.interactLoc(loc, first(loc), { timeoutTicks: 40 }) : null;
            if (!clicked || clicked.success === false) await actions.walkTo(hint.x, hint.y, ARROW_REACH, { z: hint.z ?? 0, run: true });
        }
        await talkOn();
        // "I don't think I need to do this right now. I should speak to Tamara.": to whom its own words send it.
        const to = said().filter(m => (m.serial ?? 0) > since).map(m => /\bI should (?:speak|talk) to ([A-Z][\w']+)/.exec(m.text ?? "")?.[1]).find(Boolean);
        const who = to ? (sdk.client.read.getNearbyNpcs?.({ radius: 40 }) ?? []).find(e => String(e.name ?? "").split(" ").includes(to)) : null;
        if (who) { last = who.name; await actions.talkTo(who); await talkOn(); }
        // "You need a chisel to carve the essence into a guardian.": one that lies on the floor there is picked up.
        const tool = said().filter(m => (m.serial ?? 0) > since).map(m => /\bYou need an? (\w+) to\b/i.exec(m.text ?? "")?.[1]).find(Boolean);
        const lies = tool ? (sdk.client.read.getGroundItems?.({ radius: 15 }) ?? []).find(i => lower(i.name).split(" ").includes(lower(tool))) : null;
        if (lies) { last = lies.name; await actions.pickupItem(lies, { timeoutTicks: 20 }); }
        for (let t = 0; t < ARROW_WAIT && mark() === before; t++) await sdk.client.actions.waitForTicks(1);
        if (mark() === before) still++; else { still = 0; moved++; }
    }
    return { success: moved > 0, message: "followed the arrow " + moved + " times, last to " + last };
}
/** The guide has it die in this fight, safely (Koschei's last form): it neither eats, runs nor goes to recover. */
const diesHere = step => /\beither die \(safe death\)/i.test(String(step?.why ?? ""));
/** A step that wakes somebody to kill him: once the sleeper is gone and one of his kind ("guard") is up beside where he lay, the fight with that one; else the step as it is. */
function roused(step, npcs = [], me = null) {
    if (step?.do === "qh-npc" && step.option === "Attack") {
        // What it is to kill lies as rubble (Camdozaal's golems): that is awakened, unless one is up that is its own or nobody's.
        const kind = npcs.filter(n => Helper.showsAs(n, step.ids)), offers = (n, re) => (n.options ?? []).some(o => re.test(o ?? ""));
        if (kind.some(n => offers(n, /^attack$/i) && !(n.interactingIndex >= 0 && n.interactingIndex !== me))) return step;
        const lies = kind.find(n => offers(n, /^awaken$/i));
        return lies ? { ...step, option: "Awaken", ids: [lies.id] } : step;
    }
    if (step?.do !== "qh-npc" || step.option !== "Prod" || !/\bkill\b/i.test(step.why ?? "") || npcs.some(n => Helper.showsAs(n, step.ids))) return step;
    const kind = /\bsleeping (\w+)/i.exec(step.why)?.[1];
    const up = kind && npcs.find(n => lower(n.name).split(" ").includes(lower(kind)) && (n.options ?? []).some(o => /^attack$/i.test(o ?? "")));
    return up ? { ...step, option: "Attack", ids: [up.id] } : step;
}
/**
 * Someone out of reach shot from `step.at` (Heroes' Quest's Grip, through the slit of the side room). Only that tile sees them, and only part of
 * their walk: stand there, wait until they are in line, one click, and stay. Walking to them is the way out of the room.
 */
const SHOT_WAIT = 150; // ticks for them to come into line, or for a hit to tell
async function shootFrom({ sdk, actions, step, most = 600 }) {
    const reach = () => sdk.client.queries.attackReach(sdk.client.read.self()), post = step.at, mark = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => step.ids.includes(n.id) && (n.hitpoints ?? 1) > 0);
    if (reach().style === "melee") {
        const bow = bagItems(sdk).find(i => /\b(?:short|long|cross)?bow$/i.test(i.name ?? ""));
        if (!bow || !(await actions.equipItem(bow))?.success) return { success: false, message: "nothing to shoot with" };
    }
    const shafts = bagItems(sdk).find(i => /\barrows?$/i.test(i.name ?? ""));
    if (shafts) await actions.equipItem(shafts);
    let shot = false, idle = 0;
    for (let t = 0; t < most && idle < SHOT_WAIT; t++) {
        const me = sdk.client.read.location(sdk.client.read.self());
        if (me.x !== post.x || me.y !== post.y) { const w = await actions.walkTo(post.x, post.y, 0, { z: post.z ?? 0, timeoutTicks: 40 }); if (!w?.success) return { success: false, reason: w?.reason, message: "not on the tile to shoot from" }; continue; }
        const it = mark();
        if (!it && shot) return { success: true, message: "shot" };
        const on = shot ? sdk.client.read.target(sdk.client.read.self()) : null, busy = on != null && sdk.client.read.index(on) === it?.index;
        const far = it ? Math.max(Math.abs(it.x - me.x), Math.abs(it.y - me.y)) : Infinity;
        if (it && !busy && far <= reach().distance && sdk.client.queries.projectileClear(sdk.client.read.self(), me, it)) { shot = (await actions.interactNpc(it, "Attack", { timeoutTicks: 3 }))?.success || shot; idle = shot ? 0 : idle + 1; }
        else idle = busy ? 0 : idle + 1;
        await sdk.client.actions.waitForTicks(1);
    }
    return { success: false, message: shot ? "it still stands" : "never in line" };
}
/** The weapon for a creature in view, taken from the room's rack when what is held is for one that is not there: that creature, or null. */
async function swapWeapon({ sdk, actions, text }) {
    const fit = Words.pairedWith(text, sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []);
    const rack = fit && (sdk.client.read.getNearbyLocs?.({ radius: 30 }) ?? []).find(l => /\brack\b/i.test(l.name ?? "") && (l.options ?? []).some(o => /^take/i.test(o ?? "")));
    if (!rack) return null;
    await actions.interactLoc(rack, rack.options.find(o => /^take/i.test(o ?? "")), { timeoutTicks: 40 });
    for (let t = 0; t < 5 && !sdk.client.read.getDialog?.()?.options?.length; t++) await sdk.client.actions.waitForTicks(1);
    const said = (sdk.client.read.getDialog?.()?.options ?? []).map(o => String(o.text ?? o).toLowerCase());
    const i = said.findIndex(t => t.split(/\s+/).includes(fit.weapon));
    if (i < 0) return null;
    sdk.client.write.clickDialog(i);
    const got = () => (bagItems(sdk) ?? []).some(h => h.name.toLowerCase().split(/\s+/).includes(fit.weapon));
    for (let t = 0; t < 4 && !got(); t++) await sdk.client.actions.waitForTicks(1);
    return got() ? fit.npc : null;
}
const BOW = /\b(?:\w+bow|bow)\b/i, OWN_ARROWS = /\b(?:crystal|faerdhinen|craw's|webweaver)\b/i, SHOT = /\b(?:arrows?|bolts?|brutal|javelin)\b/i;
/** Whether food is packed before a step whose words warn of nothing: a way into Isafdar (poison, tripwires and leaf traps, and no bank past the pass),
 *  not once in there; and for the next steps after a death on one, or a fight that drove it off (While Guthix Sleeps' assassins). */
const PACKS_FOR = 30 * 60000; // after a death on the quest
const fellLately = (log, now = Date.now()) => Boolean(log?.fell && now - log.fell < PACKS_FOR);
const packsFood = ({ step, log, here, now = Date.now() }) => fellLately(log, now) || (log?.trail ?? []).slice(-4).some(t => /^qh-\S+ (?:UNSAFE: died|INTERRUPTED: attacked)\b/.test(String(t)))
    || feedsFriend(step) || step?.quest === "defender_of_varrock" && /^Enter the trapdoor to the north/i.test(String(step.why ?? ""))
    || (/\bisafdar\b/i.test(String(step?.why ?? "")) && here != null && !(here.x >= 2130 && here.x <= 2365 && here.y >= 3060 && here.y <= 3340));
/** What hurts every vampyre; most else hurts none of the higher ones. */
const VYRE_BANE = /^(?:blisterwood (?:flail|sickle)|ivandis flail)\b/i;
/** "Use the ancient mace's special attack on Sigmund": that weapon in hand, and its special switched on once the bar holds enough. Whether the next hit is one. */
async function strikeSpecial({ sdk, actions, text }) {
    const name = lower(/\buse (?:the|your) ([a-z' -]+?)'s special attack\b/i.exec(String(text ?? ""))?.[1]);
    if (!name || typeof sdk.client.write.specialAttack !== "function") return false;
    const holds = () => (sdk.client.read.getEquipment?.() ?? []).some(i => i.slot === 3 && lower(i.name) === name);
    if (!holds()) { await actions.equipItem(new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i")); if (!holds()) return false; }
    const me = sdk.client.read.self();
    if (sdk.client.read.specialActive?.(me)) return true;
    if ((sdk.client.read.specialEnergy?.(me) ?? 0) < (sdk.client.read.special?.(me)?.drain ?? 100)) return false;
    sdk.client.write.specialAttack();
    await sdk.client.actions.waitForTicks(1);
    return true;
}
/** What hurts a juvinate too: silver. */
const SILVERED = /^(?:blessed axe|(?:silver|emerald|ruby|diamond|enchanted \w+|blisterwood) sickle|silverlight|darklight|arclight|emberlight|wolfbane|rod of ivandis)\b/i;
/** Whether what it holds is a bow with nothing worn or carried to shoot. */
const spentBow = (held, worn = [], bag = []) => BOW.test(held?.name ?? "") && !OWN_ARROWS.test(held.name) && !worn.some(i => i.slot === 13) && !bag.some(i => SHOT.test(i?.name ?? ""));
/** Empty hands (or a bow with nothing to shoot) before a quest's fight: the best weapon in the bag (`worth(item)`: 0 for none) is wielded; its name, or null. Not where the words want none.
 * With arrows worn and words that want them (Temple of Ikov's ice arrows), or nothing else to take up, it is the bow of its bag. */
async function takeUpArms({ sdk, actions, text, foe = null, needs = [], worth }) {
    if (/\b(?:bare-?handed|unarmed|without (?:any |using )?(?:\w+, )*weapons?)\b/i.test(String(text ?? ""))) return null;
    const wears = () => (sdk.client.read.getEquipment?.() ?? []).filter(i => i?.id > 0), afar = /\bwith an? (?:ranged|magic)(?:\/(?:ranged|magic))? weapon\b|\bweak to ranged\b/i.test(String(text ?? ""));
    // "With a ranged/magic weapon": a bow in the bag and arrows for it, which are worn first.
    const shot = afar && !wears().some(i => i.slot === 13) && (bagItems(sdk) ?? []).some(i => BOW.test(i.name ?? "")) ? (bagItems(sdk) ?? []).find(i => SHOT.test(i.name ?? "")) : null;
    if (shot) await actions.equipItem(new RegExp("^" + String(shot.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i"));
    const worn = wears(), held = worn.find(i => i.slot === 3);
    const bow = worn.some(i => i.slot === 13 && SHOT.test(i.name ?? "")) ? (bagItems(sdk) ?? []).filter(i => BOW.test(i.name ?? "")).slice(0, 1) : [], shoots = afar || /\b(?:arrows?|bolts?)\b/i.test(String(text ?? ""));
    // A weapon the step itself lists (the Blisterwood flail for vampyres, which nothing else hurts) goes before a better one.
    const vyres = /\b(?:vamp[iy]res?|vyre\w*)\b/i.test(String(text ?? "")), juvinate = /\bjuv[ei]nates?\b/i.test(String(text ?? "") + " " + (foe ?? "")), bane = n => ((vyres || juvinate) && VYRE_BANE.test(n ?? "")) || (juvinate && SILVERED.test(n ?? ""));
    const listed = i => needs.some(n => lower(n) === lower(i?.name)) || bane(i?.name), asked = bane(held?.name) || (!juvinate && listed(held)) ? null : (bagItems(sdk) ?? []).find(i => (juvinate ? bane(i.name) : listed(i)) && (bane(i.name) || (worth(i) > 0 && !TOOL.test(i.name))));
    if (asked && (await actions.equipItem(new RegExp("^" + String(asked.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i")))?.success) return asked.name;
    if (held && !spentBow(held, worn, bagItems(sdk) ?? []) && !(shoots && bow.length && !BOW.test(held.name ?? ""))) return null;
    const blades = (bagItems(sdk) ?? []).map(i => ({ name: i.name, worth: worth(i) })).filter(b => b.worth > 0).sort((a, b) => b.worth - a.worth);
    for (const b of shoots ? [...bow, ...blades.slice(0, 3)] : [...blades.slice(0, 3), ...bow]) if ((await actions.equipItem(new RegExp("^" + String(b.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i")))?.success) return b.name;
    return null;
}
/** Before a fight whose words pair weapons with creatures: the weapon for one in view off the rack, when none it has is for any of them. */
async function fitWeapon({ sdk, actions, text }) {
    const seen = sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? [], held = [...(bagItems(sdk) ?? []), ...(sdk.client.read.getEquipment?.() ?? [])].map(i => i?.name ?? "");
    return Words.matchUp(text, held, seen) ? null : swapWeapon({ sdk, actions, text });
}
/** What `find()` looks for, sought up to LOOK_FAR tiles each way from here, in a place with no map to say where it is; or null. */
const LOOK_FAR = 14, LOOK_WAYS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
async function lookRound({ sdk, actions, find }) {
    const from = sdk.client.read.location(sdk.client.read.self());
    const shut = t => { try { return sdk.client.queries.tileBlocked?.(sdk.client.read.self(), t) === true; } catch { return true; } };
    for (const [dx, dy] of LOOK_WAYS) {
        let to = null;
        for (let far = LOOK_FAR; far >= 6 && !to; far--) { const t = { x: from.x + dx * far, y: from.y + dy * far, z: from.z ?? 0 }; if (!shut(t)) to = t; }
        if (!to) continue;
        await actions.walkTo(to.x, to.y, 2, { z: to.z, run: true, timeoutTicks: 30 }).catch(() => null);
        await sdk.client.actions.waitForTicks(1);
        const it = find();
        if (it) return it;
    }
    return null;
}
/** A foe of the quest's own that did not show where the step points, once it has waited there (`fails`): looked for around it, or null. */
const SEEK_NEAR = 16;
async function seekFoe({ sdk, actions, step, fails = 0, find }) {
    const here = sdk.client.read.location(sdk.client.read.self()), at = step?.at;
    if (step?.option !== "Attack" || !fails || !at || (at.z ?? 0) !== (here.z ?? 0) || Math.max(Math.abs(at.x - here.x), Math.abs(at.y - here.y)) > SEEK_NEAR) return null;
    return lookRound({ sdk, actions, find });
}
/** A spell on a thing that stands there: done when it took something from the bag or moved who cast it. "A charge orb" is the one it has the runes for. */
const ORB_RUNES = 30;
async function castOnLoc({ sdk, loc, spell, most }) {
    const amount = n => (bagItems(sdk) ?? []).filter(i => i.name === n).reduce((t, i) => t + (i.amount ?? i.count ?? 1), 0);
    const orb = /\bcharge orb$/i.test(spell) ? ["Water", "Earth", "Fire", "Air"].find(e => amount(e + " rune") >= ORB_RUNES) : null;
    if (/\bcharge orb$/i.test(spell) && !orb) return { success: false, message: "no runes to charge an orb" };
    const name = orb ? "Charge " + orb + " Orb" : spell, state = () => JSON.stringify([(bagItems(sdk) ?? []).map(i => [i.id, i.amount ?? i.count ?? 1]), sdk.client.read.location(sdk.client.read.self())]), before = state();
    sdk.client.write.spellOnTarget(name, { kind: "loc", id: loc.id, x: loc.x, y: loc.y });
    for (let t = 0; t < most && state() === before; t++) await sdk.client.actions.waitForTicks(1);
    return state() !== before ? { success: true, message: "cast " + name + " on the " + loc.name } : { success: false, message: name + " did nothing to the " + loc.name };
}
/** The enchant spell for each gem: the guide says "enchant emerald", the spellbook "Lvl-2 Enchant". */
const ENCHANTS = [["sapphire", "opal"], ["emerald", "jade"], ["ruby", "topaz"], ["diamond"], ["dragonstone"], ["onyx"], ["zenyte"]];
/** "Cast enchant ruby on the sickle.": { item, spell } for a thing in the bag not enchanted yet, else null. */
function castOnCarried({ sdk, cast }) {
    const gem = /^enchant (\w+)$/i.exec(cast.spell)?.[1].toLowerCase(), level = gem ? ENCHANTS.findIndex(g => g.includes(gem)) + 1 : Number(/^lvl-(\d) enchant$/i.exec(cast.spell)?.[1] ?? 0);
    if (!level) return null;
    const words = lower(cast.on).split(/\s+/), bag = (bagItems(sdk) ?? []).filter(i => !/^enchanted\b/i.test(i.name ?? "") && words.every(w => lower(i.name).split(/\s+/).includes(w)));
    const item = bag.find(i => gem && lower(i.name).includes(gem)) ?? bag[0];
    return item ? { item, spell: "Lvl-" + level + " Enchant" } : null;
}
/** That enchant cast, done when the bag changed; null when the words name none or nothing it is for is carried. */
async function castCarried({ sdk, text, most = 10 }) {
    const cast = Words.castOn(text), carried = cast && castOnCarried({ sdk, cast });
    if (!carried) return null;
    const bag = () => JSON.stringify((bagItems(sdk) ?? []).map(i => [i.id, i.slot])), before = bag();
    sdk.client.write.spellOnItem(carried.item.slot, carried.spell);
    for (let t = 0; t < most && bag() === before; t++) await sdk.client.actions.waitForTicks(1);
    return bag() !== before ? { success: true, message: "cast " + carried.spell + " on the " + carried.item.name } : { success: false, message: carried.spell + " did nothing to the " + carried.item.name };
}
/** "Cast the Telekinetic Grab spell on the ancestral key": the spell on that item on the ground, and whether it came. Null for other words. */
async function castStep({ sdk, actions, text, most = 10 }) {
    const cast = Words.castOn(text);
    if (!cast) return null;
    const item = (sdk.client.read.getGroundItems?.({ radius: 15 }) ?? []).find(i => String(i.name ?? "").toLowerCase() === cast.on.toLowerCase());
    const loc = item ? null : (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).find(l => lower(l.name) === lower(cast.on));
    if (loc) return castOnLoc({ sdk, loc, spell: cast.spell, most });
    const carried = item ? null : await castCarried({ sdk, text, most });
    if (carried) return carried;
    if (!item) return { success: false, message: "no " + cast.on + " on the ground to cast " + cast.spell + " on" };
    const held = () => (bagItems(sdk) ?? []).filter(i => i.id === item.id).length;
    const had = held();
    // A wall in between: "I can't reach that!" at once. Then from the other sides of it, two tiles off (the Elid shrine's table: from the west).
    const heard = () => (sdk.client.read.getChat?.({ limit: 10 }) ?? []).filter(m => /^I can't reach that!?$/.test(m.text ?? "")).map(m => m.serial ?? 0).reduce((a, b) => Math.max(a, b), 0);
    for (const [dx, dy] of [[0, 0], [-2, 0], [2, 0], [0, 2], [0, -2]]) {
        if ((dx || dy) && (await actions?.walkTo(item.x + dx, item.y + dy, 0, { timeoutTicks: 60 }))?.success !== true) continue;
        const before = heard();
        sdk.client.write.spellOnTarget(cast.spell, { kind: "ground", id: item.id, x: item.x, y: item.y });
        for (let t = 0; t < most && held() === had && heard() === before; t++) await sdk.client.actions.waitForTicks(1);
        if (held() > had || heard() === before) break;
    }
    return held() > had ? { success: true, message: "cast " + cast.spell } : { success: false, message: cast.spell + " did not bring the " + cast.on };
}
/**
 * A step that starts a fight (Words.startsFight): made ready for as one (Food.plannedCombat). One with an enemy over twice its `level` is
 * put off, and so is the fight itself (Words.killsNow; `combat`: the guide's list of the quest's fights).
 */
const GROWN = 110; // nothing is "too strong yet" for one with next to nothing left to grow
function startsFight(step, level, combat = []) {
    if (!/^qh-/.test(step?.do ?? "")) return step;
    const starts = Words.startsFight(step.why), foe = starts ?? Words.killsNow(step.why, combat);
    if (!foe) return step;
    return foe.level <= level * 2 || level >= GROWN ? (starts ? { ...step, startsFight: true } : step)
        : { ...step, do: "idle", tooStrong: true, why: foe.name + " (level " + foe.level + ") is too strong for combat level " + level + " yet" };
}
/**
 * A quest's own enemy that attacks it (`attacker`) and that it `beats` is fought, whatever the step points at: "Talk to Sammy, then fight
 * the ogre" was left by the arena's escape door, over and over (seen live). In the quest's own copy of a place anything that attacks
 * is the quest's; elsewhere only when the words speak of a fight. Otherwise the step as it was.
 */
const FIGHTING_WORDS = /\b(?:fight|kill|defeat|slay|attack)s?\b/i;
/** Whether `attacker` is the fight the step asks for: the one it attacks, or one its words name and speak of fighting ("Speak to the Kendal, then kill him.": another NPC by then). */
// Its zombies never end, and what the step wants lies among them: neither left for them nor fought one by one.
// The Final Dawn's enforcer (14268) stands past the door the step opens; the patrol goes by the same name (seen live: out again at the sight of him, 90 times).
const PAST_DOOR = { the_final_dawn: [/^Enter the far eastern room\b/i, 14268] };
const pastDoor = (step, npc) => { const p = PAST_DOOR[step?.quest]; return Boolean(p && p[0].test(String(step.why ?? "")) && npc?.id === p[1]); };
const AMONG = { defender_of_varrock: [/^(?:Collect the red mist|Pick up (?:another bottle|3 bottles))\b/i, /^armoured zombie$/i] };
const among = (step, npc) => { const a = AMONG[step?.quest]; return Boolean(a && a[0].test(String(step.why ?? "")) && a[1].test(String(npc?.name ?? ""))); };
const ownFight = (step, attacker) => Boolean(attacker && /^qh-/.test(step?.do ?? "") && (among(step, attacker) || pastDoor(step, attacker) || (step.option === "Attack" && (step.ids ?? []).includes(attacker.id))
    || (FIGHTING_WORDS.test(String(step.why ?? "")) && attacker.name && Words.mention(step.why, String(attacker.name).replace(/^the /i, "")) >= 0)));
/** The fight the guide's next step (`result`) asks for has begun already, with this step's talk: it stays for it, unless nearly dead. */
function fightNext({ result, attacker, hp = 1, food = 0, questKey, questName }) {
    if (!result || !attacker) return false;
    const next = Helper.stepFor(result, { questKey, questName, has: () => true, count: null });
    return ownFight(next, attacker) && Danger.respond({ attacker, hp, food, doing: next.do, own: true }) === "ignore";
}
const SHIELD_FROM = 5; // max hit
function shieldFrom({ attacker = null, attackers = attacker ? [attacker] : [], monsters, prayer = 1 }) {
    // Of several, the one that hits hardest.
    const facts = attackers.map(a => (monsters({ npc: a.id ?? a.name }) ?? [])[0]).filter(f => (f?.maxHit ?? 0) >= SHIELD_FROM).sort((a, b) => b.maxHit - a.maxHit)[0];
    if (!facts) return null;
    const style = (facts.attackTypes ?? []).find(t => Object.values(PROTECTS).some(([re]) => re.test(t)));
    return Object.keys(PROTECTS).find(p => style && PROTECTS[p][0].test(style) && prayer >= PROTECTS[p][1]) ?? null;
}
// Who has to fall before the step's own enemy can be hurt again: Ranis is out of reach while his vyrewatch live ("deal with his vyrewatch first!", seen live: 75 fights of a minute each).
const GUARDS = { taste_of_hope: [/^Defeat Ranis\b/i, [8256, 8257, 8258, 8259]] };
/** Those of them in view (`npcs`) before him, the nearest first. */
function guardsFirst(step, { npcs = [] } = {}) {
    const row = GUARDS[step?.quest];
    if (!row || step.do !== "qh-npc" || !row[0].test(String(step.why ?? ""))) return step;
    const up = npcs.filter(n => row[1].includes(n.id) && (n.hitpoints ?? 1) > 0).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    return up.length ? { ...step, guards: true, ids: row[1].filter(id => up.some(n => n.id === id)), at: { x: up[0].x, y: up[0].y, z: up[0].z ?? 0 } } : step;
}
/** In that fight, the protection prayer the words name, and on a quest's way the one against whatever attacks it (`shield`, shieldFrom): on, on
 *  again when knocked off, and off once nothing is on it. `state` is the step's; one the step before left on is found by looking once. */
// Who strikes who stands beside him, and casts at who does not (seen live: 12 to 22 a blow through the prayer the words name).
const STRIKES_BESIDE = { beneath_cursed_sands: /^Fight the Champion of Scabaras\b/i }, MELEE = "Protect from Melee";
// Who hits for a third through any protection prayer ("Your false gods will not protect you!"), whatever the step's words are when he starts.
const SCORNS_PRAYER = [11529]; // the Head Menaphite Guard
function sip(sdk, state) {
    if (state.sipWait > 0) { state.sipWait--; return; }
    if ((sdk.client.read.getPlayer?.()?.prayerPoints ?? Infinity) >= (sdk.client.read.getSkill?.("prayer")?.baseLevel ?? 1) * SIP_UNDER) return;
    const item = (bagItems(sdk) ?? []).find(i => RESTORES.test(i?.name ?? "")), op = (item?.options ?? []).findIndex(o => /^drink$/i.test(o ?? ""));
    if (op >= 0) { sdk.client.write.useItem(item.slot, op + 1); state.sipWait = SIP_EVERY; }
}
const PRAYS_WITHIN = 30; // tiles from the step's place: points last a valley, not a trip
async function prayThrough({ sdk, actions, step, attacker, state, shield = null }) {
    const me = sdk.client.read.getPlayer?.() ?? {}, near = !step?.at || me.x == null || Math.max(Math.abs(me.x - step.at.x), Math.abs(me.y - step.at.y)) <= PRAYS_WITHIN;
    if (Words.praysNone(step?.why) || SCORNS_PRAYER.includes(attacker?.id)) { state.prayer = null; for (const p of Object.keys(PROTECTS)) if (sdk.client.read.isPrayerActive?.(p)) await actions.deactivatePrayer?.(p); return; }
    const beside = STRIKES_BESIDE[step?.quest]?.test(String(step.why ?? "")) && attacker && Math.abs(me.x - attacker.x) + Math.abs(me.y - attacker.y) === 1 && (sdk.client.read.getSkill?.("prayer")?.baseLevel ?? 1) >= PROTECTS[MELEE][1];
    const prayer = beside ? MELEE : (near && Words.praysFirst(step?.why)) || ownFight(step, attacker) ? Words.praysFor(step.why) ?? shield : shield;
    if (!attacker && !state.prayer && !state.looked) { state.looked = true; state.prayer = Object.keys(PROTECTS).find(p => sdk.client.read.isPrayerActive?.(p)) ?? null; }
    if (prayer) sip(sdk, state);
    if (prayer && (sdk.client.read.getPlayer?.()?.prayerPoints ?? 0) > 0) { state.prayer = prayer; if (!sdk.client.read.isPrayerActive?.(prayer)) await actions.activatePrayer?.(prayer); }
    else if (!attacker && state.prayer) { const on = state.prayer; state.prayer = null; if (sdk.client.read.isPrayerActive?.(on)) await actions.deactivatePrayer?.(on); }
}
/**
 * Prayer points come back only at an altar: with fewer than PRAYS_FROM of them, a quest's fight (`fight`, one ahead, or words that name a prayer) is
 * gone to by way of the nearest, no further off than the fight or the next town. Not `barred` (attacked, underground, a copy of a place). One that gave nothing (`trail`) makes way for the next.
 */
const ALTARS = [409, 14860], PRAYS_FROM = 0.5, PRAY_BY = 256; // the churches' own: no quest, no spellbook, no Wilderness
function prayAhead(step, { points = 0, level = 1, fight = false, barred = false, here = null, sites = () => [], trail = [] } = {}) {
    if (barred || !step?.quest || !/^qh-/.test(step.do ?? "") || level < PROTECTS["Protect from Melee"][1] || points >= level * PRAYS_FROM || !(fight || step.fightAhead || Words.praysFor(step.why))) return step;
    let all = []; try { all = sites() ?? []; } catch { return step; }
    const far = Math.max(PRAY_BY, here && step.at ? apart(here, step.at) : 0);
    const altar = all.filter(s => (s.distance ?? 0) <= far && !trail.some(t => /FAILED/.test(t) && String(t).includes("@" + s.x + "," + s.y))).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
    return altar ? { ...step, do: "qh-loc", option: undefined, kind: undefined, item: undefined, ids: [altar.id], at: { x: altar.x, y: altar.y, z: altar.z ?? 0 }, text: undefined, why: "Pray at the altar.", prefer: [], preparing: "prayer points" } : step;
}
const BEHIND_MS = 10 * 60000; // out of its reach (Wormbrain, behind the bars of his cell): left alone for so long (questLogAfter's `behind`)
/** The last two tries at this very talk came to nothing: a blow closes it. */
const talkBroken = (step, log) => step?.do === "qh-npc" && /^talk-to$/i.test(step.option ?? "") && Boolean(step.why) && (log?.trail?.length ?? 0) >= 2 && log.trail.slice(-2).every(t => t.startsWith("qh-npc FAILED: ") && t.includes("(" + String(step.why).slice(0, 30)));
function turnOn(step, { attacker = null, beats = false, here = null, log = null, now = Date.now() } = {}) {
    if (!attacker || !beats || !/^qh-/.test(step?.do ?? "") || !((here?.x ?? 0) >= INSTANCE_X || FIGHTING_WORDS.test(String(step.why ?? "")) || talkBroken(step, log?.[step.quest]))) return step;
    if (among(step, attacker) || (step.option === "Attack" && (step.ids ?? []).includes(attacker.id))) return step;
    // "Speak to the Kendal, then kill him.": he attacks at sight but cannot be fought before that talk (Mountain Daughter, seen live).
    if ((step.ids ?? []).includes(attacker.id) && /^(?:speak|talk) (?:to|with)\b/i.test(String(step.why ?? ""))) return step;
    if (foughtFor(step, log?.[step.quest])) return step;
    const behind = log?.[step.quest]?.behind;
    if (behind?.id === attacker.id && now - behind.at < BEHIND_MS) return step;
    return { ...step, do: "qh-npc", option: "Attack", turned: true, ids: [attacker.id], at: { x: attacker.x, y: attacker.y, z: attacker.z ?? 0 } };
}
/** Who the words say to fight, in view under another id than the guide's (Evelot once he fights): the one they name that offers Attack, or null. */
function sameFoe(seen, step) {
    const text = String(step?.why ?? "");
    return Words.FIGHT.test(lower(text)) ? seen.find(n => n.name && (n.options ?? []).some(o => /^attack$/i.test(o ?? "")) && Words.mention(text, n.name) >= 0) ?? null : null;
}
/**
 * The Judge of Yama (A Kingdom Divided): he stands still at a pier's end and sends walls of fire down it, each with one row left out, while
 * nobody is beside him. It stands in the gap of the nearest wall ahead, runs on through it, and strikes from beside him; thrown back, it
 * comes again. Eats on the way. Null when the step is not his fight or he is not in view.
 */
const FIRES = { judge: 10938, fire: 10939, size: 4, near: 6, eat: 0.6, most: 800 };
async function pastFires({ sdk, step, edible = () => false }) {
    if (step?.option !== "Attack" || !step.ids?.includes(FIRES.judge)) return null;
    const seen = () => sdk.client.read.getNearbyNpcs?.({ radius: 40 }) ?? [], judge = () => seen().find(n => n.id === FIRES.judge) ?? null;
    let him = judge(), struck = null;
    if (!him) return null;
    for (let t = 0; t < FIRES.most && (him = judge()); t++) {
        const me = sdk.client.read.location(sdk.client.read.self()), hp = sdk.client.read.getPlayer(), beside = him.x + FIRES.size, rows = [0, 1, 2, 3].map(n => him.y + n);
        if (hp.hitpoints <= 0 || me.x < him.x - 2 || !rows.includes(me.y)) return { success: false, message: "no longer on the Judge's pier" };
        const food = hp.hitpoints < (hp.maxHitpoints ?? 99) * FIRES.eat ? bagItems(sdk).find(edible) : null;
        if (food) { sdk.client.write.useItem(food.slot, "Eat"); struck = null; }
        const ahead = seen().filter(n => n.id === FIRES.fire && n.x <= me.x + 1), front = Math.max(...ahead.map(f => f.x));
        const wall = ahead.filter(f => front - f.x <= 1).map(f => f.y), gap = wall.length ? rows.find(y => !wall.includes(y)) ?? me.y : me.y;
        if (me.x === beside && !ahead.length) {
            if (struck === null || t - struck >= 10) { sdk.client.write.interactNpc(him.index, (him.options ?? []).findIndex(o => o === "Attack") >= 0 ? "Attack" : 2); struck = t; }
        } else {
            struck = null;
            // Off the gap's row: aside first, giving ground when the wall is nearly there; on it: straight at him.
            if (me.y !== gap) sdk.client.write.walk(me.x + (me.x - front <= FIRES.near ? Math.abs(gap - me.y) : 0), gap, true);
            else sdk.client.write.walk(beside, gap, true);
        }
        await sdk.client.actions.waitForTicks(1);
    }
    return him ? { success: false, message: "the Judge of Yama still stands" } : { success: true, message: "brought down the Judge of Yama" };
}
/**
 * The Assassin (Secrets of the North): he dodges everything unless he stands on the smoke of one of his bombs. He comes up beside whoever he
 * fights, on the side nearest to him: so it draws him a few tiles off, then runs to the far side of the smoke, and he stops on it. He is
 * struck there; from a vial thrown at its tile it steps to another side of him, which leaves him where he stands.
 */
const SMOKE = { foe: 12062, smoke: 46622, vial: 385, most: 900, eat: 0.6, again: 8, off: 4, sides: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
async function smokeOut({ sdk, step, edible = () => false }) {
    if (step?.option !== "Attack" || !(step.ids?.includes(SMOKE.foe) || (step.quest === "secrets_of_the_north" && /^Defeat the assassin\b/i.test(String(step.why ?? ""))))) return null; // the guide's id is another's
    const foe = () => (sdk.client.read.getNearbyNpcs?.({ radius: 25 }) ?? []).find(n => n.id === SMOKE.foe) ?? null;
    const at = (a, b) => a.x === b.x && a.y === b.y, apart = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    const free = t => sdk.client.queries.tileBlocked?.(sdk.client.read.self(), { ...t, z: sdk.client.read.location(sdk.client.read.self()).z ?? 0 }) !== true;
    const far = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    let him = foe(), struck = -SMOKE.again, vial = null, go = null, stood = 0;
    if (!him) return null;
    // The far side of a smoke from him: the smoke is the nearest to him of all the tiles beside it.
    const behind = s => SMOKE.sides.map(([x, y]) => ({ x: s.x + x, y: s.y + y })).filter(p => free(p) && !at(p, him)
        && SMOKE.sides.map(([x, y]) => ({ x: p.x + x, y: p.y + y })).every(r => at(r, s) || !free(r) || far(r, him) > far(s, him)))[0] ?? null;
    for (let t = 0; t < SMOKE.most && (him = foe()); t++) {
        const me = sdk.client.read.location(sdk.client.read.self()), hp = sdk.client.read.getPlayer(), sides = SMOKE.sides.map(([x, y]) => ({ x: him.x + x, y: him.y + y })).filter(free);
        if (hp.hitpoints <= 0) return { success: false, message: "died to the Assassin" };
        const food = hp.hitpoints < (hp.maxHitpoints ?? 99) * SMOKE.eat ? bagItems(sdk).find(edible) : null;
        if (food) { sdk.client.write.useItem(food.slot, "Eat"); struck = -SMOKE.again; }
        const smokes = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => l.id === SMOKE.smoke);
        const walk = to => { sdk.client.write.walk(to.x, to.y, true); struck = -SMOKE.again; };
        if (him.animation === SMOKE.vial && him.animationTick !== vial?.tick) vial = { tick: him.animationTick, x: me.x, y: me.y };
        if (vial && !vial.over && at(me, vial)) {
            const off = sides.filter(s => !at(s, me)).sort((a, b) => apart(a, me) - apart(b, me))[0] ?? SMOKE.sides.map(([x, y]) => ({ x: me.x + x, y: me.y + y })).find(s => free(s) && !at(s, him));
            if (off) walk(off);
            go = null;
        } else {
            if (vial) vial.over = true;
            if (smokes.some(s => at(s, him))) { go = null; if (t - struck >= SMOKE.again) { sdk.client.write.interactNpc(him.index, "Attack"); struck = t; } }
            else {
                // There, and he has come up beside it without stopping on the smoke: drawn off again.
                stood = go && at(me, go) ? stood + 1 : 0;
                if (go && (stood > (go.draw ? 0 : 2 + far(me, him)) || !smokes.some(s => at(s, go.smoke)))) go = null;
                for (const s of go ? [] : smokes.sort((a, b) => far(a, me) - far(b, me))) {
                    const p = behind(s);
                    if (p) { go = { ...p, smoke: s }; break; }
                }
                if (!go && smokes.length) {
                    const s = smokes[0], tiles = [];
                    for (let x = -7; x <= 7; x++) for (let y = -7; y <= 7; y++) tiles.push({ x: s.x + x, y: s.y + y });
                    const p = tiles.filter(p => far(p, s) >= SMOKE.off && free(p) && !at(p, me)).sort((a, b) => far(a, me) - far(b, me) || apart(a, me) - apart(b, me))[0];
                    if (p) go = { ...p, smoke: s, draw: true };
                }
                if (go && !at(me, go)) walk(go);
            }
        }
        await sdk.client.actions.waitForTicks(1);
    }
    return him ? { success: false, message: "the Assassin still stands" } : { success: true, message: "brought down the Assassin" };
}
/** "Cast a fire spell on the frozen fountain.": the bolt of that kind (the least Enakhra's temple takes), or the spell it names. Null for other words. */
const spellFor = text => { const burst = /^cast (blood|shadow|smoke|ice) burst or higher on\b/i.exec(String(text ?? "").trim())?.[1].toLowerCase(); if (burst) return burst[0].toUpperCase() + burst.slice(1) + " Burst"; const m = /^cast (?:an? (fire|air|wind|water|earth) spell|(crumble undead)) on\b/i.exec(String(text ?? "").trim()); return !m ? null : m[2] ? "Crumble Undead" : { fire: "Fire", air: "Wind", wind: "Wind", water: "Water", earth: "Earth" }[m[1].toLowerCase()] + " Bolt"; };
const CASTS = 8;
/** That spell on that creature, again until it has gone or somebody speaks (the game rolls the hit). Null when the words name none. */
async function castAt({ sdk, actions, npc, text, talkOn = async () => {} }) {
    const spell = spellFor(text);
    if (!spell) return null;
    const there = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).find(n => n.index === npc.index && n.id === npc.id), over = () => !there() || Boolean(sdk.client.read.getDialog?.());
    let spoken = false;
    for (let n = 0; n < CASTS; n++) {
        const cast = await actions.castSpell(there() ?? npc, spell, { timeoutTicks: 8 });
        for (let t = 0; t < 5 && !over(); t++) await sdk.client.actions.waitForTicks(1);
        if (over()) return { success: true, message: spell + " on the " + npc.name };
        // Nobody may cast at it before they have spoken (the Boneguard in Enakhra's temple): once, then the spell again.
        const talk = !spoken && cast?.reason === "not_cast" && (there()?.options ?? []).find(o => /^talk-to$/i.test(o));
        if (talk) { spoken = true; await actions.interactNpc(there(), talk, { timeoutTicks: 20 }); await talkOn(); continue; }
        if (cast?.success === false) return cast;
    }
    return { success: false, message: spell + " did nothing to the " + npc.name };
}

module.exports = {
    mayEngage, rouse, freeTarget, huntStep, stockBandages, fedBy, feedsFriend, friendKeeper, fightOut, fourBlasts, castOut, otherStyle,
    onIt, fightBack, castBeside, arrowLed, followArrow, diesHere, roused, shootFrom, swapWeapon, fellLately, packsFood, strikeSpecial,
    spentBow, takeUpArms, fitWeapon, lookRound, seekFoe, castCarried, castStep, startsFight, ownFight, fightNext, shieldFrom, guardsFirst,
    prayThrough, ALTARS, prayAhead, turnOn, sameFoe, pastFires, smokeOut, spellFor, castAt,
};
