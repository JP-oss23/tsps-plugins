"use strict";

// Quests: items. What to fetch, carry, use, drop and make room for, and the record kept of each quest.
const { bagItems } = require("./Bag.LivingPlayer");
const World = require("./World.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const Helper = require("./Helper.LivingPlayer");
const { isFood, BANDAGED } = require("./Food.LivingPlayer");
const {
    lower, stepWords, apart, rotting, UNDER_MAP, MADE_MOST, STATIONS, QUESTS, NO_ROOM, ROOM_MOST, INSTANCE_X, QUIET_SCENES, QUIET_MS, TOOL,
    STYLE_NAMES, lying, ROUND, JUMP, WAYS_MOST, HOPS_MOST, HOP_ENDS, HOP_JOINS, HOP_ON, PLACE, SENT_TO, BACK_TO, QUEST_LOG_MOST, HOLD_MS,
    STUCK_MOST, STUCK_HOLD, STRANDS_MOST, STRAND_HOLD, comesOff, PROTECTS, RESTORES, SIP_UNDER, SIP_EVERY, SIPS, SIP_SHARE, ownCat, CAT,
    KITTEN, CHASES_MOST, CHASE_WAIT, bagCats, letOut, scriptArgs, lead,
} = require("./QuestCore.LivingPlayer");

const PICKAXE = /pickaxe$/i;
// Monsters that wait at no hitpoints for an item (the Wiki's page of each): the most it may have left, and what finishes it. One used too early is
// lost, and a health bar shows no exact count, so half of that. No client data says it: SDK gap "what finishes a monster".
const FINISHED_WITH = [[/^(?:(?:small|desert) )?lizard$/i, 4, [6696]], [/^(?:giant )?rockslug$/i, 4, [4161]], [/^(?:marble )?gargoyle$/i, 8, [4162, 21742, 21754]]];
/** The last blow for the foe at `index`, once it is weak enough and the item is carried: () => whether it was used. */
function finisher({ sdk, actions, index }) {
    return async () => {
        const it = (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(n => n.index === index), row = it && FINISHED_WITH.find(([name]) => name.test(it.name ?? ""));
        if (!row || !(it.hitpoints <= row[1] / 2)) return false;
        const item = (bagItems(sdk) ?? []).find(i => row[2].includes(i?.id));
        return Boolean(item) && Boolean((await actions.useItemOnNpc(item, it, { timeoutTicks: 10 }))?.success);
    };
}
/**
 * "Find The Soul journey book in one of the bookcases, then read it": which one is the library's own secret, so they are searched in turn,
 * SHELVES_A_GO at each try, floor by floor and row by row; read once found. Other books found meanwhile are dropped when the bag is full.
 * What came of it, or null for other words.
 */
const SHELVES_A_GO = 20, LIBRARY_SIZE = 30;
async function searchShelves({ sdk, actions, step, tries = 0, sites, talkOn = async () => {} }) {
    const title = step?.do === "qh-walk" && step.at ? lower(/\bfind (?:the )?(.+?) book in one of the bookcases\b/i.exec(step.why ?? "")?.[1]) : "";
    if (!title) return null;
    const bag = () => bagItems(sdk) ?? [], had = new Set(bag().map(i => i.id)), book = () => bag().find(i => lower(i.name).includes(title));
    const done = async () => { const b = book(); sdk.client.write.useItem(b.slot, "Read"); await sdk.client.actions.waitForTicks(2); await talkOn(); return "found " + b.name; };
    if (book()) return done();
    const row = s => Math.floor(s.y / 5), all = sites().filter(s => Math.max(Math.abs(s.x - step.at.x), Math.abs(s.y - step.at.y)) <= LIBRARY_SIZE)
        .sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || row(a) - row(b) || (row(a) % 2 ? b.x - a.x : a.x - b.x) || a.y - b.y);
    if (!all.length) return null;
    let n = 0;
    for (; n < Math.min(SHELVES_A_GO, all.length); n++) {
        const s = all[(tries * SHELVES_A_GO + n) % all.length];
        if (bag().length >= 28) { const other = bag().find(i => !had.has(i.id) && (i.options ?? []).some(o => /^read$/i.test(o ?? ""))); if (!other) return "no room for a book"; await actions.dropItem(other.name, 1); await sdk.client.actions.waitForTicks(1); }
        const w = await actions.walkTo(s.x, s.y, 2, { z: s.z ?? 0, run: true, timeoutTicks: 100 }).catch(() => null);
        const shelf = w?.success ? sdk.client.read.getNearbyLoc(s.x, s.y, s.id) : null;
        if (!shelf) continue;
        await actions.interactLoc(shelf, "Search", { timeoutTicks: 15 }).catch(() => null);
        await sdk.client.actions.waitForTicks(2);
        if (sdk.client.read.getDialog?.()) await talkOn();
        if (book()) return done();
    }
    return "searched " + n + " of " + all.length + " shelves";
}
const CLOSER = /\bget (?:a (?:bit|little) )?closer\b|\btoo far away\b/i, SIDE_FAR = 4;
/**
 * "I need to get closer to use that.": it works from one side only (Sea Slug's crane, from its controls to the north). Used from its other
 * sides in turn (`act`), the nearest to where the guide points first, till the game says so no more. `messages()`: what it said since the
 * click. The tile it worked from, null when it never complained.
 */
async function getCloser({ sdk, actions, step, messages, act }) {
    const heard = () => messages().filter(m => CLOSER.test(m.text ?? "")).length;
    if (!step.at || !heard()) return null;
    const z = step.at.z ?? 0, sides = [];
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) for (let d = 1; d <= SIDE_FAR; d++) {
        const t = { x: step.at.x + dx * d, y: step.at.y + dy * d, d };
        if (sdk.client.queries.tileBlocked?.(sdk.client.read.self(), { x: t.x, y: t.y, z })) continue;
        sides.push(t);
        break;
    }
    for (const t of sides.sort((a, b) => a.d - b.d)) {
        if (!(await actions.walkTo(t.x, t.y, 0, { z, run: true, timeoutTicks: 60 }))?.success) continue;
        const before = heard();
        await act();
        if (heard() === before) return t.x + "," + t.y;
    }
    return "no side of it is close enough";
}
/**
 * An item on the ground the step only looks at ("Investigate the large hat"): clicked by the step's own word, as its menu has no Take and
 * the server drops a Take it does not offer (Fallen From Grace, 27 Dec: every try "Could not pick up Large hat"). Read to its end; null
 * when the step takes it, or nothing is said within `most` ticks (a name the item does not offer): then it is taken as any other.
 */
async function lookAt({ sdk, item, text, talkOn, most = 15 }) {
    const word = /^(investigate|inspect|read|search|look at)\b/i.exec(text ?? "")?.[1];
    if (!word) return null;
    try { sdk.client.write.pickup(item.x, item.y, item.id, word[0].toUpperCase() + word.slice(1).toLowerCase()); } catch { return null; }
    for (let t = 0; t < most; t += 1) {
        await sdk.client.actions.waitForTicks(1);
        if (sdk.client.read.getDialog?.()) { await talkOn(); return { success: true, message: "looked at it" }; }
    }
    return null;
}
/** An item to pick up that was not there three times running (one lies there for everybody): the step to get it as any other item, or null. */
function gotElsewhere({ step, fails = 0, ground = [], nameOf = () => null }) {
    if (step?.do !== "qh-take" || fails < 3 || ground.some(i => step.ids?.includes(i.id))) return null;
    const id = step.ids?.find(i => nameOf(i)), item = id == null ? null : nameOf(id);
    return item ? { ...step, do: "qh-get", item, ids: [id], count: 1, want: 1 } : null;
}
/** "Pick up the witch's diary ... and read it": the item of `ids` in the bag, read; its name, or null when it is not there or not to be read. */
async function readTaken({ sdk, text, ids = [], talkOn = async () => {} }) {
    const book = Words.thenRead(text) ? (bagItems(sdk) ?? []).find(i => ids.includes(i.id) && (i.options ?? []).some(o => /^read$/i.test(o ?? ""))) : null;
    if (!book) return null;
    sdk.client.write.useItem(book.slot, "Read"); await sdk.client.actions.waitForTicks(2);
    if (sdk.client.read.getDialog?.()) await talkOn();
    return book.name;
}
/** Words that set something in the bag alight, where no fire can be lit (or it was refused, `tries`): off to the nearest tile that takes one, which; or null. */
const FIRE_FAR = 30;
async function toFireGround({ sdk, actions, text, clear, blocked = () => false, tries = 0 }) {
    if (!/\btinderbox\b.*\b(?:on fire|alight|light|burn)\b/i.test(String(text ?? ""))) return null;
    const here = sdk.client.read.location(sdk.client.read.self());
    if (!tries && clear(here)) return null;
    const spot = require("./Gathering.LivingPlayer").fireSpot(here, clear, { skip: t => (t.x === here.x && t.y === here.y) || blocked(t), radius: FIRE_FAR });
    if (!spot) return null;
    await actions.walkTo(spot.x, spot.y, 0, { z: spot.z ?? 0, run: true });
    return spot.x + "," + spot.y;
}
/** "If the door doesn't open, you need to get the shed key from the fountain again": once it did not, the step to the fountain in view; or null. */
function getAgain({ step, log, held = [], locs = [] }) {
    const m = /\bneed to get (?:the |an? )?(.+?) from (?:the |an? )?([^.,]+?) again\b/i.exec(String(step?.why ?? ""));
    if (!m || !log?.stuck?.n || log.stuck.step !== stepWords(step) || held.some(n => Words.mention(m[1], n) >= 0)) return null;
    const from = locs.filter(l => lower(l.name) === lower(m[2]) && (l.options ?? []).some(Boolean)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
    const why = "Search the " + m[2] + " for the " + m[1] + ".";
    return from ? { ...step, ids: [from.id], at: { x: from.x, y: from.y, z: from.z ?? 0 }, why, text: why, helper: { kind: "Again", text: why }, again: m[1] } : null;
}
/** "Fill a druid pouch with at least 5 Mort Myre items": its Fill with BOUNTY of them in the bag, else what is still to get of the first; or null.
 *  Those held as bank notes (`itemId(name)` is another id) fill nothing: banked first, to come out as items. */
function fillPouch({ step, inv = [], itemId = () => null }) {
    const m = step?.at || step?.ids?.length ? null : /^fill (?:an? |the |your )?(.+? pouch) with at least \d+ (.+?) items\b/i.exec(String(step?.why ?? ""));
    const pouch = m && inv.find(i => lower(i.name) === lower(m[1]));
    if (!pouch) return null;
    const all = inv.filter(i => lower(i.name).startsWith(lower(m[2]) + " ")), paper = all.filter(i => (itemId(i.name) ?? i.id) !== i.id);
    const of = all.filter(i => !paper.includes(i)).reduce((t, i) => t + (i.amount ?? i.count ?? 1), 0);
    if (of < BOUNTY && paper.length) return { do: "bank", items: [...new Set(paper.map(i => i.name))], keepers: [], notes: true, forMethod: "questing", skill: "questing", helperQuest: true, quest: step.quest, questName: step.questName, why: "banks its noted " + paper[0].name.toLowerCase() + " to take it out as items for " + (step.questName ?? "the quest") };
    if (of >= BOUNTY) return { ...step, do: "qh-item", item: pouch.name, ids: [pouch.id], verb: "fill", at: null, times: Math.floor(of / BOUNTY) };
    return { ...step, do: "qh-get", item: m[2][0].toUpperCase() + lower(m[2].slice(1)) + " fungus", ids: [], count: BOUNTY * FILLS, why: step.why };
}
/**
 * "Wait for your cabbages to finish growing. If they died you'll need to plant more": what the guide says only in passing. Weeds are raked,
 * a dead crop cleared, a sick one cured, and the bare patch (it goes by its own name again) sown: the tool or seeds it lacks fetched first.
 * What grows is only looked at (`crop`: questLogAfter). Null once it is grown, or for other words.
 */
const PATCH_NAMES = /^(allotment|flower patch|herb patch|hops patch)$/i, SOWN = { cabbages: "Cabbage seed", onions: "Onion seed", marigolds: "Marigold seed" }, PATCH_NEAR = 6;
function replant({ step, inv = [], locs = [] }) {
    const why = String(step?.why ?? ""), crop = step?.at && /\bdied\b.{0,12}\bneed to (?:plant|grow)\b/i.test(why) && Object.keys(SOWN).find(c => lower(why).includes(c));
    if (!crop) return null;
    const patch = locs.filter(l => step.ids?.includes(l.id) && apart(l, step.at) <= PATCH_NEAR).sort((a, b) => apart(a, step.at) - apart(b, step.at))[0];
    const offers = o => (patch?.options ?? []).includes(o), held = n => inv.find(i => i.name === n), at = patch && { x: patch.x, y: patch.y, z: patch.z ?? 0 };
    const bring = (item, count = 1) => ({ ...step, do: "qh-get", item, ids: [], count });
    if (!patch) return null;
    if (offers("Clear")) return held("Spade") ? { ...step, ids: [patch.id], at, text: "Clear the patch." } : bring("Spade");
    if (/^diseased\b/i.test(patch.name)) { const cure = held("Plant cure"); return cure ? { ...step, do: "qh-use", item: cure.name, itemId: cure.id, kind: "loc", ids: [patch.id], at } : bring("Plant cure"); }
    const weeds = offers("Rake");
    if (weeds && !held("Rake")) return bring("Rake");
    if (offers("Harvest") || offers("Pick")) return null;
    if (!weeds && !PATCH_NAMES.test(patch.name)) return { ...step, do: "qh-watch", crop: true };
    if (!held("Seed dibber")) return bring("Seed dibber");
    const count = /^allotment$/i.test(patch.name) ? 3 : 1, seed = held(SOWN[crop]);
    if ((seed?.amount ?? seed?.count ?? (seed ? 1 : 0)) < count) return bring(SOWN[crop], count);
    if (weeds) return { ...step, ids: [patch.id], at, text: "Rake the patch." };
    return { ...step, do: "qh-use", item: seed.name, itemId: seed.id, kind: "loc", ids: [patch.id], at };
}
/**
 * "Use the mushroom on the brown stone. If you already have, search it instead.": the other click on it, every second try from the first that failed; or null.
 * With the item gone from the bag (`step.put`: where it goes), it was put there by its last use: looked at before another is fetched.
 */
function orElse({ step, log }) {
    const put = step?.do === "qh-get" ? step.put : null, verb = (put || step?.do === "qh-use") && Words.OR_ELSE.exec(String((put ?? step).why ?? ""))?.[1];
    if (put) {
        const last = verb && (log?.trail ?? []).filter(t => String(t).includes(put.why.slice(0, 30))).at(-1);
        return /^qh-use /.test(last || "") ? { do: "qh-loc", ids: put.ids, at: put.at, quest: step.quest, questName: step.questName, why: put.why, text: verb[0].toUpperCase() + verb.slice(1).toLowerCase() + " it." } : null;
    }
    if (!verb || !((log?.stuck?.n ?? 0) % 2) || log.stuck.step !== stepWords(step)) return null;
    const { item: _, itemId: __, kind: ___, ...rest } = step;
    return { ...rest, do: "qh-loc", text: verb[0].toUpperCase() + verb.slice(1).toLowerCase() + " it." };
}
/**
 * "Right-click 'bloom' the blessed sickle next to rotten logs for mort myre fungi. Use these to fill the druid pouch.": nothing is pointed at.
 * The sickle's own Bloom beside the nearest such log the map has (the next after a try that failed) and what grew there picked (`picks`); with BOUNTY of them, the pouch's Fill.
 */
const BOUNTY = 3, FILLS = 3; // so many fills (and room in the bag) of a pouch that must last a walk through the swamp: each ghast takes a charge
function bloomFor({ step, inv = [], sites = () => [], here = null, tries = 0 }) {
    const m = step?.at || step?.ids?.length ? null : /'bloom' the .+? next to (?:an? |the )?(.+?)s? for (\w+ \w+)[^.]*\. use these to fill the ([^.]+)/i.exec(String(step?.why ?? ""));
    const offers = re => i => (i.options ?? []).some(o => re.test(o ?? "")), sickle = m && inv.find(offers(/\bbloom$/i));
    if (!sickle) return null;
    const pouch = inv.find(i => Words.mention(m[3], i.name) >= 0 && offers(/^fill$/i)(i));
    if (pouch && inv.filter(i => lower(i.name).startsWith(lower(m[2]))).reduce((t, i) => t + (i.amount ?? i.count ?? 1), 0) >= BOUNTY) return { ...step, do: "qh-item", item: pouch.name, ids: [pouch.id], verb: "fill", at: null };
    const spot = rotting(m[1]).map(n => sites(n, here) ?? []).map(all => all[tries % all.length]).find(Boolean);
    return spot ? { ...step, do: "qh-item", item: sickle.name, ids: [sickle.id], verb: lower(sickle.options.find(o => /\bbloom$/i.test(o ?? ""))), at: { x: spot.x, y: spot.y, z: spot.z ?? 0 }, picks: true } : null;
}
/** A full bag whose bank trip may take none of the quest's things: a little of its food goes instead (Lunar Diplomacy). */
function spareForBank(refused, carried) {
    const food = refused.do === "bank" && carried.length >= 28 ? carried.filter(n => isFood(n)) : [], n = Math.min(FOOD_ASIDE, food.filter(f => f === food[0]).length);
    return n ? { ...refused, items: [food[0]], amounts: { [food[0]]: n }, why: "banks some food: " + (refused.why ?? "no room") } : null;
}
/** A bank, drop or sale that may take nothing (`refused`, Inventory.guard): the guide's step or the fight it was to make room for (`planned`), else food (spareForBank), else idle. */
const FOOD_ASIDE = 2;
const orItself = ({ refused, planned = null, carried = [] }) => ((/^qh-/.test(planned?.do ?? "") && refused.quest === planned.quest) || (planned?.do === "fight" && refused.do === "bank" && /^clears the bag before fighting\b/.test(refused.why ?? "")) ? planned : spareForBank(refused, carried) ?? { do: "idle", why: "nothing it may " + refused.do + " (" + (refused.items ?? []).join(", ").slice(0, 60) + ")" });
/** "After, try scanning with the commorb v2": that item's own Scan, from the bag; its name, or null. */
async function scanWith({ sdk, text }) {
    const named = /\bscan(?:ning)? with (?:the |your )?([^.,]+)/i.exec(text ?? "")?.[1];
    const item = named && bagItems(sdk).find(i => Words.mention(named, i.name) >= 0 && (i.options ?? []).some(o => /^scan$/i.test(o ?? "")));
    if (!item) return null;
    sdk.client.write.useItem(item.slot, item.options.find(o => /^scan$/i.test(o ?? "")));
    await sdk.client.actions.waitForTicks(3);
    return item.name;
}
/** The names a quest step put in the bag that were not there before (dyed mail, a key handed over), coins and junk (`isJunk`) apart;
 *  logs only where it was sent for them: they fall wherever it cuts its way through. */
const madeBy = (step, before, after, isJunk = () => false) => (/^qh-/.test(String(step?.do)) ? [...new Set(after)].filter(n => n && !before.includes(n) && !/^coins$/i.test(n) && !(n === "Logs" && !/\b(?:logs?|chop)\b/i.test(step.why ?? "")) && !isJunk(n)) : []);
/** The names a step used up: fewer of them in the bag after it, what it ate apart. */
const usedBy = (before, after) => [...new Set(before)].filter(n => !isFood(n) && before.filter(b => b === n).length > after.filter(a => a === n).length);
/** A step as it is kept to be played again (questLogAfter's `how`), and what it used up. */
const HOW = ["do", "ids", "at", "item", "kind", "option", "verb", "use", "text", "why", "prefer"];
const sameClick = (a, b) => a.do === b.do && a.at && b.at && a.at.x === b.at.x && a.at.y === b.at.y && (a.at.z ?? 0) === (b.at.z ?? 0) && a.why === b.why;
const howOf = (step, used = []) => ({ ...Object.fromEntries(HOW.filter(k => step[k] != null).map(k => [k, step[k]])), with: used });
/**
 * What the quest had it make, used up and wanted again (the words name it, or the step lists it and no other way was found): the step that
 * made it, or first the one that made what that takes. `held`: the names it carries. Null when it has one or does not know how.
 * An NPC who gave it and is not there: the click that brought them (`after`) first. One it used a thing on that is gone for good is talked to,
 * with the answers the guide gives now ("Could I have another bloom scroll please?").
 * A kill is not sent back to an earlier kill for a drop: what it lists is what it drops itself (each key of Melzar's Maze is a "Key").
 */
const FETCH_TRIES = 6, REMAKE_DEEP = 6, REMAKE_TRIES = 3; // a way that failed this often in a row gives it no more: what it was for is asked for without it
function remake({ log, step, held = [] }) {
    const how = log?.how ?? {}, bare = n => lower(n).replace(/\s*\([1-9]\)$/, ""), charged = n => /\([1-9]\)$/.test(n);
    const has = n => held.some(h => lower(h) === lower(n) || (charged(n) && charged(h) && bare(h) === bare(n)));
    const says = n => Words.mention(Words.sentences(step.why)[0] ?? "", n) >= 0;
    // Told to drop some of what it carries (While Guthix Sleeps' weights): the kind it has none of is not wanted back.
    const named = step?.do === "qh-item" && !step.ids?.length && !(step.verb === "drop" && held.some(says)) ? Object.keys(how).filter(says) : [];
    const wanted = [...(step?.lacking ?? []), ...named, ...(log?.fetch ? [log.fetch.name] : [])].find(n => Object.keys(how).some(h => lower(h) === lower(n)) && !has(n) && (log.gone?.[lower(n)] ?? 0) < REMAKE_TRIES);
    const way = (name, deep) => {
        const key = Object.keys(how).find(h => lower(h) === lower(name));
        if (!key || deep > REMAKE_DEEP || (step.option === "Attack" && how[key].option === "Attack")) return null;
        const as = p => ({ ...p, quest: step.quest, questName: step.questName, skill: "questing", helperQuest: true, helper: { kind: "Again", text: p.why }, ...(step.keep ? { keep: step.keep } : {}), again: key, fetch: wanted });
        if (how[key].after && log.stuck?.step === stepWords(how[key]) && /^no NPC /.test(log.last?.why ?? "")) { const { with: _, ...first } = how[key].after; return as(first); }
        const clicked = how[key].do === "qh-item" && how[key].item && Object.keys(how).some(h => h !== key && lower(h) === lower(how[key].item)) ? [how[key].item] : [];
        const missing = [...(how[key].with ?? []), ...clicked].find(n => !has(n)), from = missing && Object.keys(how).find(h => lower(h) === lower(missing));
        const spent = from && (log.stuck?.n ?? 0) >= REMAKE_TRIES && log.stuck.step === stepWords(how[from]);
        const asks = how[key].kind === "npc" && !from && lower(missing) === lower(how[key].item); // no way to the thing used on them: their talk
        if (missing && !spent && !asks) return way(missing, deep + 1);
        const { with: _, after: __, ...played } = how[key];
        if (played.do !== "qh-use" || played.kind !== "npc" || has(played.item)) return as(played);
        const { item: ___, kind: ____, ...talk } = played;
        return as({ ...talk, do: "qh-npc", option: "Talk-to", prefer: step.prefer?.length ? step.prefer : played.prefer });
    };
    return wanted ? way(wanted, 0) : null;
}
/** "Get 32kg of sandstone and give it to Lazim", none held: a mining trip for it first (`mine`: Gathering.mineFor), else null. */
function mineFirst({ step, held = [], mine }) {
    const m = step?.do === "qh-npc" ? /^get (\d+) ?kg of ([a-z]+) and give it to\b/i.exec(step.why ?? "") : null;
    if (!m || held.some(n => lower(n).startsWith(lower(m[2])))) return null;
    const trip = mine(lower(m[2]), Number(m[1]), step.why);
    return trip && { ...trip, quest: step.quest, questName: step.questName };
}
/** Waiting for what a bait brings, and the bait is gone ("you'll need to place another one"): the last thing the quest had it make is put down. Its name, or null. */
async function baitAgain({ sdk, text, made = [] }) {
    if (!/\b(?:place|drop|put down) another\b/i.test(String(text ?? ""))) return null;
    const last = [...made].reverse().map(n => (bagItems(sdk) ?? []).find(i => lower(i.name) === lower(n))).find(Boolean);
    const drop = (last?.options ?? []).find(o => /^drop$/i.test(o ?? ""));
    if (!drop || [...(sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []), ...(sdk.client.read.getGroundItems?.({ radius: 15 }) ?? [])].some(e => lower(e.name) === lower(last.name))) return null;
    sdk.client.write.useItem(last.slot, drop);
    await sdk.client.actions.waitForTicks(2);
    return last.name;
}
/** What its unfinished quests' steps made (questLogAfter), for the bag rules: lower-case name -> all of it. */
const madeItems = (log = {}) => new Map(Object.values(log ?? {}).filter(e => !e?.done).flatMap(e => e?.made ?? []).map(n => [String(n).toLowerCase(), Infinity]));
/** What to clean when it was told to ("that herb is so dirty ... Please clean it"): the first item in the bag offering Clean, else null. */
const toClean = (said, carried) => (/\b(?:dirty|clean it)\b/i.test(String(said ?? "")) ? (carried ?? []).find(i => (i.options ?? []).some(o => /^clean$/i.test(o ?? ""))) ?? null : null);
/** What a step uses and it wears (the ring of the talk before) comes off into the bag: its name, or null. */
async function offToUse({ sdk, actions, step }) {
    // Port Phasmatys' barrier: "You can't pass the barriers of Port Phasmatys while wearing the bedsheet."
    if (step?.do === "qh-loc" && /^Enter Port Phasmatys\b/i.test(step.why ?? "")) {
        const sheet = (sdk.client.read.getEquipment?.() ?? []).find(i => i?.id > 0 && lower(i.name) === "bedsheet");
        return sheet && (await actions.unequipItem(sheet))?.success ? sheet.name : null;
    }
    const name = lower(step?.item ?? ""), is = i => i?.id > 0 && (lower(i.name) === name || i.id === step.itemId);
    if (step?.do !== "qh-use" || !name || (bagItems(sdk) ?? []).some(is)) return null;
    const worn = (sdk.client.read.getEquipment?.() ?? []).find(is);
    return worn && (await actions.unequipItem(worn))?.success ? worn.name : null;
}
/** The item to use where the words make it ready first (Words.readyFirst): what came of using the one on the other, or already lies there. */
async function makeReady({ sdk, actions, text }) {
    const first = Words.readyFirst(text), bag = () => bagItems(sdk) ?? [];
    if (!first) return null;
    const raw = bag().find(i => lower(i.name) === first.on.toLowerCase()), tool = bag().find(i => lower(i.name) === first.item.toLowerCase());
    if (!raw) return bag().find(i => Words.mention(i.name, first.on) >= 0) ?? null;
    if (!tool) return null;
    const had = new Set(bag().map(i => i.id));
    await actions.useItemOnItem(tool, raw, { timeoutTicks: 6 });
    for (let t = 0; t < 4 && !bag().some(i => !had.has(i.id)); t++) await sdk.client.actions.waitForTicks(1);
    return bag().find(i => !had.has(i.id)) ?? null;
}
/** After an item did nothing on a thing: the thing's own Search, clicked before it is used again (Shilo Village's mound), or its Open (a door
 * whose key only has to be carried, Spirits of the Elid). Null: not now. */
const searchFirst = (options, tries) => (tries % 3 === 1 ? (options ?? []).find(o => /^(search|investigate|inspect)$/i.test(o ?? "")) ?? (options ?? []).find(o => /^open$/i.test(o ?? "")) ?? null : null);
/** "..., then use the magnet on the mouse which emerges" (Words.thenUse), once its target is in view, up to `most` ticks: what it did, or null. */
async function secondUse({ sdk, actions, text, talkOn = async () => {}, most = 16 }) {
    const then = Words.thenUse(text);
    const item = then && (bagItems(sdk) ?? []).find(i => Words.mention(then.item, i.name) >= 0);
    if (!item) return null;
    const named = list => (list ?? []).find(e => String(e.name ?? "").toLowerCase() === then.on);
    for (let t = 0; t <= most; t += 2) {
        const npc = named(sdk.client.read.getNearbyNpcs?.({ radius: 15 })), loc = npc ? null : named(sdk.client.read.getNearbyLocs?.({ radius: 15 }));
        if (npc) await actions.useItemOnNpc(item, npc); else if (loc) await actions.useItemOnLoc(item, loc, { timeoutTicks: 25 });
        if (npc || loc) { await talkOn(); return then.item + " on " + (npc ?? loc).name; }
        await sdk.client.actions.waitForTicks(2);
    }
    return null;
}
/** Goes round everything alike in view with each item (Words.onEach), then uses the last item on the last thing. */
async function useOnEach({ sdk, actions, plan, talkOn = async () => {} }) {
    const named = word => (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).filter(l => String(l.name ?? "").toLowerCase() === word).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    const all = named(plan.on);
    if (!all.length) return { success: false, message: "no " + plan.on + " in view" };
    const put = async (item, loc) => { const r = await actions.useItemOnLoc(item, loc, { timeoutTicks: 25 }); await talkOn(); return r; };
    for (const loc of all) for (const item of plan.items) if (bagItems(sdk).some(i => i.id === item.id)) await put(item, loc);
    const last = plan.then ? named(plan.then.on)[0] : null;
    if (plan.then && !last) return { success: false, message: "no " + plan.then.on + " in view" };
    // Worn to get in here (Glarial's amulet): off first, as only what is in the bag can be used on something.
    if (last && plan.then.worn) await actions.unequipItem(plan.then.item);
    const item = !last ? null : plan.then.worn ? bagItems(sdk).find(i => i.id === plan.then.item.id) : plan.then.item;
    if (last && !item) return { success: false, message: plan.then.item.name + " did not come off" };
    return last ? put(item, last) : { success: true, message: "used on " + all.length };
}
/**
 * The tile of the nearest such place no unfinished quest shuts (`sites(name, from)`: the map's, nearest first), the next one at each further
 * try; or null. Under ground: one close by in the same cave, else the nearest above it, for the tiles of another cave say nothing of the way.
 */
const searched = t => Boolean(t) && t.x >= 2800 && t.x <= 2878 && t.y >= 3325 && t.y <= 3395; // Entrana: the monks take nobody with a weapon or armour on
function stationSite({ station, sites, done = () => true, tries = 0, here = null, wild = () => false }) {
    const under = (here?.y ?? 0) >= UNDER_MAP, near = from => (sites(STATIONS[station.place], from) ?? []).filter(s => (s.quests ?? []).every(q => done(q)));
    const close = under ? near(here).filter(s => Math.max(Math.abs(s.x - here.x), Math.abs(s.y - here.y)) <= 30) : [];
    const above = under && !close.length ? near({ ...here, y: here.y - UNDER_MAP, z: 0 }).filter(s => s.y < UNDER_MAP) : [];
    const all = close.length ? close : above.length ? above : near(here), safe = all.filter(s => !wild(s) && (!searched(s) || searched(here))); // the Resource Area has a furnace too
    const open = safe.length ? safe : all;
    const s = open[tries % Math.max(1, Math.min(open.length, 3))];
    return s ? { x: s.x, y: s.y, z: s.z ?? 0 } : null;
}
/** Uses the step's item on that place in view, answers a make menu with what the words name, and waits for the bag to change. */
async function useStation({ sdk, actions, step, through, talkOn = async () => {}, named = () => false, rows = () => [] }) {
    const { place, items } = step.station;
    const item = bagItems(sdk).find(i => items.some(g => g.ids?.includes(i.id) || g.name === i.name));
    if (!item) return { success: false, message: items.map(g => g.name).join(" or ") + " not in the bag" };
    const loc = (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).filter(l => STATIONS[place].test(l.name ?? "")).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
    if (!loc) return { success: false, message: "no " + place + " in view" };
    // Gold and silver open a menu of their own, a button a product: the one whose mould it carries (Shadow of the Storm's sigil, seen live).
    const holds = n => bagItems(sdk).some(i => lower(i.name) === lower(n));
    // Of several it could make, the one the words name. Family Crest's 'perfect' gold bar is a gold bar there.
    const metal = lower(item.name).replace(/^'perfect' /, "");
    const pieces = /^(?:gold|silver) bar$/.test(metal) && typeof actions.craftJewelry === "function"
        ? (rows() ?? []).filter(r => r.at?.jewellery && r.at.component != null && lower(r.at.use) === metal && r.tools?.length && r.tools.every(any => any.some(holds))) : [];
    const words = " " + lower(step.why).replace(/[^a-z]+/g, " ") + " ", piece = pieces.find(r => words.includes(" " + lower(r.name) + " ")) ?? pieces[0];
    if (piece) return actions.craftJewelry(piece.name, new RegExp("^" + item.name + "$", "i"), { component: piece.at.component });
    const bag = () => bagItems(sdk).map(i => i.id + "x" + (i.count ?? 1)).sort().join(), start = bag();
    const act = () => actions.useItemOnLoc(item, loc, { timeoutTicks: 25 });
    const click = await through(await act(), act, loc);
    if (click?.success === false) return click;
    for (let t = 0; t < 10 && bag() === start; t++) {
        const menu = sdk.client.read.getCreationMenu?.();
        if (menu?.items?.length) {
            // "Smelt the lunar ore into bars" fits every bar by its last word: the one whose first word is said too goes first, then the metal's.
            const first = i => lower(i.name).split(" ")[0], said = menu.items.filter(i => named(i.name));
            return actions.makeFromMenu((said.find(i => words.includes(" " + first(i) + " ")) ?? menu.items.find(i => first(i) === metal.split(" ")[0]) ?? said[0] ?? menu.items[0]).name, 28);
        }
        await talkOn();
        await sdk.client.actions.waitForTicks(1);
    }
    return click;
}
/** Picks up what a kill was for (`ids`; else what the step's words call it, `spoils`), once it lies there, up to `most` ticks: its name, or null. */
async function takeDrop({ sdk, actions, ids, spoils = "", most = 8 }) {
    if (!ids?.length && !spoils) return null;
    const wanted = i => (ids?.length ? ids.includes(i.id) : Words.mention(spoils, i.name) >= 0);
    const item = await groundItem({ sdk, most, find: list => list.filter(wanted).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0] ?? null });
    return item && (await actions.pickupItem(item, { timeoutTicks: 20 }))?.success ? item.name : null;
}
/** The bag is full of what the quest needs and `item` lies there: eats one of its food for the room, as a player does, never what the
 * quest wants (`keep`: names). The bank is too far: what a kill dropped is gone by then. With nothing to eat, one of what it gathered by
 * the way goes (`loose(name)`; Legends' Quest, seen live: the jungle's logs filled the bag and the bullroarer lay at its feet).
 * The name of what went, or null. */
const CHEAP = 500; // coins a stack is worth at most, to be left behind for something the quest needs
async function biteForRoom({ sdk, item, edible, keep = [], loose = () => false, cheap = false }) {
    const inv = bagItems(sdk) ?? [], kept = new Set([...keep].map(lower));
    if (!item || inv.length < 28) return null;
    const food = inv.find(i => edible(i) && !kept.has(lower(i.name)));
    const worth = i => (sdk.data?.db?.itemValue?.(i.id)?.guide ?? Infinity) * (i.amount ?? i.count ?? 1);
    const spare = food ?? inv.find(i => i.id !== item.id && loose(i.name) && !kept.has(lower(i.name)))
        ?? (cheap ? inv.filter(i => i.id !== item.id && !/^coins$/i.test(i.name) && !kept.has(lower(i.name)) && worth(i) <= CHEAP).sort((a, b) => worth(a) - worth(b))[0] : null);
    if (!spare) return null;
    sdk.client.write.useItem(spare.slot, food ? "Eat" : "Drop"); await sdk.client.actions.waitForTicks(food ? 3 : 2);
    return bagItems(sdk).length < 28 ? spare.name : null;
}
/** A talk or a search may hand something over, and to a full bag it is lost (Dragon Slayer I's shield): one of its food is eaten first while SPARE_BITES are left,
 * else one of what it gathered by the way goes (`loose(name)`: Legends' Quest's jungle logs, and no slot for the sketch), never what the quest wants (`needed`: names). */
const SPARE_BITES = 3;
async function biteBefore({ sdk, step, edible, loose = () => false, needed = [] }) {
    if (!["qh-npc", "qh-loc"].includes(step?.do) || step.option === "Attack") return null;
    const spare = (bagItems(sdk) ?? []).filter(edible).length >= SPARE_BITES;
    return biteForRoom({ sdk, item: { id: -1 }, edible: spare ? edible : () => false, loose, keep: [...(step.keep ?? []), ...needed] });
}
/** An item to pick up, waited for up to `most` ticks when it is not there: another player took it, and it comes back where it lay. */
async function groundItem({ sdk, find, most = 60 }) {
    for (let t = 0; ; t += 2) {
        const item = find(sdk.client.read.getGroundItems?.({ radius: 15 }) ?? []);
        if (item || t >= most) return item ?? null;
        await sdk.client.actions.waitForTicks(2);
    }
}
// What a quest's own steps need kept in the bag: its items, marks and materials, and the starter quests' tools and ingredients.
const QUEST_KEEPS = () => new Set(Object.values(QUESTS).flatMap(q => [...(q.needs ?? []), ...(q.marks ?? []), ...(q.materials ?? []).map(m => m.item)])
    .concat(["Shears", "Wool", "Bucket", "Pot", "Egg", "Bucket of milk", "Pot of flour", "Grain", ...COLLECTED]).map(n => n.toLowerCase()));
/**
 * A quest NPC who hands something over needs room for it (`step.room` free slots): what to put away first, never the quest's own
 * items or a pickaxe. Raw food goes too: it is not about to cook (seen live: Fresh 2, 24 raw shrimps and its tools, asked the
 * Duke for the air talisman 2,000 times; "Make some room and I will replace the talisman for you", and makeRoom kept the shrimps).
 * `makeRoom` is Fighting.makeRoom. Null when there is room or nothing it may put away.
 */
// Quest Helper steps that may hand something over (a puppy picked up, an item taken, a reward): one free slot first, keeping what the
// step lists as needed (`step.keep`). Live 2026-12-22: stage 40 of A Ruff Situation, 28/28, "You don't have room to take the stray
// puppy right now" and the scene replayed for hours.
const ROOM_FIRST = "room in the bag";
/** Told there is no room, and nothing but food to put away: as much food dropped as leaves ROOM_MOST free, none the quest asks for. */
function spareFood(step, carried, held, keep) {
    const want = ROOM_MOST - (28 - carried.length);
    if (!held.noRoom || !(held.fails > 0) || want < 1) return null;
    const foods = carried.filter(n => isFood(n) && !keep.has(lower(n)) && !held.all?.has(lower(n)) && !held.handout?.has(lower(n)));
    const amounts = {};
    for (const n of foods.slice(0, want)) amounts[n] = (amounts[n] ?? 0) + 1;
    return foods.length ? { do: "drop", forRoom: true, items: Object.keys(amounts), amounts, keepers: [], quest: step.quest, questName: step.questName, why: "drops some food: no room for what " + (step.questName ?? "the quest") + " hands over", preparing: ROOM_FIRST } : null;
}
// The cheapest runes, the least missed first: a stack weighs nothing and any rune shop has them.
const SMALL_RUNES = ["mind rune", "body rune", "air rune", "water rune", "earth rune", "fire rune"];
/** No bank here, no food, a full bag and told so: one stack of them dropped, none the step uses. */
function spareRunes(step, carried, held, keep) {
    if (!held.noRoom || !(held.fails > 0) || carried.length < 28) return null;
    const name = SMALL_RUNES.filter(k => !keep.has(k) && !held.step?.has(k)).map(k => carried.find(n => lower(n) === k)).find(Boolean);
    return name ? { do: "drop", forRoom: true, items: [name], keepers: [], quest: step.quest, questName: step.questName, why: "drops its " + lower(name) + "s: no room for what " + (step.questName ?? "the quest") + " hands over", preparing: ROOM_FIRST } : null;
}
const QH_ROOM = /^qh-(npc|loc|take|use|follow|words)$/;
// `held`: what the guide's quest needs, `all` of it and what its `step` uses now (Helper.holding), and what a quest handed over (`handout`).
// Who hands over more than one thing at once, by the guide's words: how many.
const HANDS_OVER = [[/^Bring all the items to the Oneiromancer\b/i, 11], [/^Talk to Lord Amlodd in Lletya\b/i, 6]];
const handsOver = step => HANDS_OVER.find(([re]) => re.test(step?.helper?.text ?? ""))?.[1] ?? 0;
const COLLECTED = new Set(["map piece"]); // found one by one, all wanted at once (Dragon Slayer II)
function roomForGift(step, carried, rules, makeRoom, held = {}) {
    if (step?.do === "qh-npc" && step.option === "Attack") return null; // a foe hands nothing over
    // Opened or searched where it stands: no trip to a bank for it.
    if (step?.do === "qh-item") return spareFood(step, carried, held, new Set([...QUEST_KEEPS(), ...(step.keep ?? []).map(lower)]));
    const many = handsOver(step), given = many ? carried.filter(n => (step.keep ?? []).some(k => lower(k) === lower(n))).length : 0; // what it gives makes room itself
    const want = many ? Math.max(1, many - given) : step?.do === "talk" ? step.room : QH_ROOM.test(step?.do ?? "") || (step?.do === "qh-combine" && held.fails > 0) ? 1 : 0;
    if (!want || 28 - carried.length >= want) {
        const food = want ? spareFood(step, carried, held, new Set([...QUEST_KEEPS(), ...(step.keep ?? []).map(lower)])) : null;
        if (food || !want || !held.noRoom || !(held.fails > 0) || 28 - carried.length >= ROOM_MOST) return food;
    }
    if (/^get \d+ ?kg of [a-z]+ and give it to\b/i.test(step.why ?? "")) return null; // it hands something over itself (mineFirst)
    const keep = QUEST_KEEPS();
    for (const n of step.keep ?? []) keep.add(String(n).toLowerCase());
    // It looked and found none it can reach (Regicide, down the Underground Pass): told there is no room, food is what it can give up.
    // Nor is there one in a private scene.
    if ((held.bankless || (held.here?.x ?? 0) >= INSTANCE_X) && rules.bank !== false) return spareFood(step, carried, held, keep) ?? spareRunes(step, carried, held, keep);
    // Its one axe is a tool the guard keeps (Inventory.guard): offered alone, nothing would go.
    // Its one weapon, in no hand (`arms`), would be fetched again at once (Hopespear's Will).
    const itsAxe = k => k === lower(held.arms ?? "") || (/\baxe$/.test(k) && carried.filter(c => lower(c) === k).length === 1);
    const clear = (needed, made = null) => makeRoom({ carried: carried.filter(n => { const k = String(n).toLowerCase(); return !itsAxe(k) && !keep.has(k) && !needed?.has(k) && !held.handout?.has(k) && !made?.has(k) && !PICKAXE.test(n); }), rules, room: 29, keepRaw: false });
    // What the quest had it make goes last: the guide sees no bank and sends it for another, which may be given once (Ghosts Ahoy's model ship,
    // seen live). With food to give up it goes on: told there is no room, it drops some (spareFood).
    // The rest of its kit stays too: banked for one slot, it was fetched again, and banked again (Legends' Quest, 25 December).
    const eats = carried.some(n => isFood(n) && !keep.has(lower(n)) && !held.all?.has(lower(n)));
    const first = clear(held.all, held.made), room = first ?? (held.step && !eats ? clear(held.step, held.made) ?? clear(held.step) : null);
    const spared = spareFood(step, carried, held, keep), going = [...new Set((room?.items ?? []).map(lower))];
    // With many things to come, all this step does not use goes at once; its food and runes only when the rest is not enough.
    if (many && rules.bank !== false && held.step) {
        const items = [...new Set(carried)].filter(n => { const k = lower(n); return k !== "coins" && !held.step.has(k) && !held.handout?.has(k) && !(step.keep ?? []).some(s => lower(s) === k); });
        const rest = items.filter(n => !isFood(n) && !/\brune$/i.test(n)), enough = 28 - carried.filter(n => !rest.includes(n)).length >= want;
        if (items.length) return { do: "bank", items: enough ? rest : items, keepers: [], yields: true, using: [...held.step.keys()], quest: step.quest, questName: step.questName, why: "banks what it does not need now: " + many + " things to be handed over", preparing: ROOM_FIRST };
    }
    // Told there is no room, and what may go leaves less than a few slots: the tools this step does not use too (its bank keeps them).
    if (held.noRoom && held.fails > 0 && !spared && rules.bank !== false && held.step && carried.filter(n => going.includes(lower(n))).length < 3) {
        const tools = [...new Set(carried)].filter(n => { const k = lower(n); return !/^coins$/.test(k) && !held.step.has(k) && !COLLECTED.has(k) && !held.handout?.has(k) && !(step.keep ?? []).some(s => lower(s) === k) && !held.made?.has(k); });
        if (tools.length) return { do: "bank", items: tools, keepers: [], yields: true, using: [...held.step.keys()], quest: step.quest, questName: step.questName, why: "banks its tools: no room for what " + (step.questName ?? "the quest") + " hands over", preparing: ROOM_FIRST };
    }
    if (!room) return spared;
    return room ? { ...room, ...(first ? {} : { yields: true }), ...(held.noRoom ? {} : { ahead: true }), quest: step.quest, questName: step.questName, why: "makes room for what " + (step.npc ?? step.questName ?? "the quest") + " hands over", preparing: ROOM_FIRST } : null;
}
/** One quest's entry for the notes from a Quest Helper reply: its item requirements (ids and quantities). */
function helperEntry(result, now = 0) {
    const items = (result?.overview?.itemRequirements ?? []).filter(i => Array.isArray(i.ids) && i.ids.length).map(i => ({ id: i.ids[0], quantity: Math.max(1, i.quantity ?? 1) }));
    return { at: now, done: /COMPLETE|FINISHED/i.test(String(result?.status ?? result?.questProgress?.find?.(p => p.questKey === result?.questKey)?.status ?? "")), items };
}
/** Item names its unfinished quests still need (fewer held than asked, bag and bank), from the notes. `nameOf(id)`, `held(name)`. */
function helperNeeds(cache = {}, nameOf = () => null, held = () => 0) {
    const out = new Set();
    for (const q of Object.values(cache)) if (!q?.done) for (const i of q.items ?? []) { const n = nameOf(i.id); if (n && held(n) < i.quantity) out.add(n); }
    return [...out];
}
/** The first of these steps that plays a quest where it stands (not an errand, not an item to get), or null. */
const playable = steps => steps.find(s => /^qh-(?!get)/.test(s?.do ?? "")) ?? null;
async function fitStyle({ sdk, actions, text, bonuses, worth: value = () => 0 }) {
    const want = lower(/\bonly damage\b[^.]*\bwith the (stab|slash|crush) attack style\b/i.exec(String(text ?? ""))?.[1]), exactly = n => new RegExp("^" + String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
    const wields = () => (sdk.client.read.getEquipment?.() ?? []).find(i => i?.id > 0 && i.slot === 3)?.name ?? null;
    if (!want) {
        const own = wields(), best = TOOL.test(own ?? "") ? (bagItems(sdk) ?? []).filter(i => value(i) > value({ ...i, ...(sdk.client.read.getEquipment() ?? []).find(e => e?.slot === 3) })).sort((a, b) => value(b) - value(a))[0] : null;
        if (best) await actions.equipItem(exactly(best.name));
        return null;
    }
    const worth = n => Number(bonuses(n)?.[Object.keys(STYLE_NAMES).indexOf(want)] ?? 0);
    const arms = [...(sdk.client.read.getEquipment?.() ?? []).filter(i => i?.id > 0 && i.slot === 3), ...(bagItems(sdk) ?? [])].filter(i => worth(i) > 0).sort((a, b) => worth(b) - worth(a));
    for (const arm of arms) {
        if (wields() !== arm.name && !(await actions.equipItem(exactly(arm.name)))?.success) continue;
        for (let slot = 0; slot < 4; slot++) {
            sdk.client.write.setCombatStyle(slot);
            await sdk.client.actions.waitForTicks(1);
            if (STYLE_NAMES[want].test(sdk.client.queries.getCombatStyle?.()?.name ?? "")) return arm.name;
        }
    }
    return null;
}
async function useOnLying({ sdk, text, most = 10 }) {
    const said = /\buse (?:the |your |an? |some )?(.+?) (?:on|with) (.+)/i.exec(String(text ?? "").replace(/<[^>]*>/g, ""));
    const names = (words, name) => Boolean(name) && lower(words).includes(lower(name));
    const held = said && typeof sdk.client.write.useItemOnGroundItem === "function" ? (bagItems(sdk) ?? []).find(i => names(said[1], i?.name)) : null;
    const lying = held ? (sdk.client.read.getGroundItems?.({ radius: 15 }) ?? []).filter(i => names(said[2], i.name)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0] : null;
    if (!lying) return null;
    const bag = () => (bagItems(sdk) ?? []).map(i => i.id + "x" + i.amount).join(), had = bag();
    sdk.client.write.useItemOnGroundItem(held.slot, lying.x, lying.y, lying.id);
    const came = () => bag() !== had || Boolean(sdk.client.read.getDialog?.());
    for (let t = 0; t < most && !came(); t++) await sdk.client.actions.waitForTicks(1);
    const what = held.name + " on " + lying.name;
    return came() ? { success: true, message: what } : { success: false, message: "nothing came of " + what };
}
/** What a quest's own way leaves in the bag, trip after trip: the jungle cut on the way into the Kharazi gives logs. */
const LEFTOVERS = { legends_quest: "Logs" };
/** What a rake, or the way (LEFTOVERS), left in the bag, dropped, unless the step is about it: six weeds a patch fill it (Garden of Tranquillity). How many. */
async function dropWeeds({ sdk, actions, step }) {
    let dropped = 0;
    for (const name of ["Weeds", LEFTOVERS[step?.quest]].filter(Boolean)) {
        const n = (bagItems(sdk) ?? []).filter(i => i?.name === name).length;
        if (!n || new RegExp("\\b" + name.slice(0, -1) + "s?\\b", "i").test(step?.why ?? "") || (step?.keep ?? []).some(k => lower(k?.name ?? k) === lower(name))) continue;
        await actions.dropItem(name, "all");
        await sdk.client.actions.waitForTicks(1);
        dropped += n;
    }
    return dropped;
}
/** "The portrait drawn is wrong. Drop it and try drawing him again.": that thing out of the bag, dropped; its name, or null. */
async function dropWrong({ sdk, actions, text }) {
    const what = /^the (\w+)\b[^.]*\bis wrong\. drop it\b/i.exec(String(text ?? ""))?.[1];
    const it = what ? (bagItems(sdk) ?? []).find(i => lower(i?.name).split(/\s+/).includes(lower(what))) : null;
    if (!it) return null;
    await actions.dropItem(it.name, 1);
    await sdk.client.actions.waitForTicks(1);
    return it.name;
}
/** How often this very step has failed in a row: what other steps of the quest came to is no reason to give this one up. */
const failsAt = (log, step) => { const s = log?.[step?.quest]?.stuck; return s?.step === stepWords(step) ? s.n : 0; };
/** The same for an errand to a bank or a shop, the bag-clearing done for it counted in (Inventory.readyFor "buy"). */
const errandFails = (log, step) => {
    const s = log?.[step?.quest]?.stuck, for_ = step?.do === "buy" ? " to buy " + step.item : step?.do === "withdraw" ? " to take out " + (step.items ?? []).join(", ") : null;
    return for_ && String(s?.step ?? "").endsWith(for_) ? s.n : failsAt(log, step);
};
const LOSS = new Set(["FAILED", "UNREACHABLE"]);
// Looks at a scene or a wait (crops that take 20 minutes) before the quest is put down for others.
const WATCH_MOST = 20, CROP_LOOKS = 3, CROP_HOLD = 10 * 60000; // a crop's stage takes ten minutes
// Steps in a row that only come back to one of the last ROUND_STEPS it was shown: the quest goes round and round though each step "works"
// (seen live: six quests, up to 380 tries, two failures). Held like a step that fails. TRAIL_MOST outcomes are kept to read.
// A kill for a drop comes back to its own step by nature (In Search of Knowledge's twelve pages): each counts for a fifth.
const FITTED = /^use the tattered \w+ page on the tome/i;
const ROUNDS_MOST = 30, ROUND_STEPS = 16, TRAIL_MOST = 8, HUNT_ROUND = 1 / 5;
/** The log after one acted step (`result.step`, judged `verdict`) and the quests it turned away from (`result.detours`). `plays`: Helper.PLAYS.
 *  `completed`: the names the quest tab shows complete (queries.questStates): a quest ends on a hand-in, then the bot moves on, so no step says so. */
const DIED_ON = 5 * 60000; // since its last step on that quest
function questLogAfter(log = {}, result = {}, verdict = {}, now = Date.now(), plays = null, completed = [], here = null) {
    const out = { ...(log ?? {}) };
    const step = result?.step ?? null;
    const key = step?.quest && (step.helperQuest || step.entry || step.preparing === ROOM_FIRST || step.strands || step.out || /^qh-/.test(String(step.do)) || step.questDone || QUESTS[step.quest]) ? step.quest : null;
    if (key) {
        const e = { ...(out[key] ?? { tries: 0, fails: 0 }) };
        if (step.questName) e.name = step.questName;
        if (step.questDone || step.qh === "complete") { e.done = now; delete e.hold; delete e.stuck; delete e.strands; }
        else {
            e.tries += 1;
            const noWay = w => /^failed: No route from/.test(w ?? ""), lockedIn = noWay(verdict?.why) && (step.ahead || noWay(e.last?.why)); // locked in: twice in a row, or once for room nobody has asked for yet (the second go walked out of the Waterfall Dungeon)
            if (LOSS.has(verdict?.status)) { e.fails += 1; e.last = { at: now, status: verdict.status, why: String(verdict.why ?? "").slice(0, 160), step: String(step.helper?.text ?? step.why ?? "").slice(0, 160), do: step.do }; }
            const fare = LOSS.has(verdict?.status) ? Number(/\bCOINS=(\d+) \(in bank\)/.exec(String(verdict.why ?? ""))?.[1] ?? 0) : 0;
            if ((step.do === "withdraw" || step.notes || step.preparing === ROOM_FIRST) && verdict?.status === "UNREACHABLE" && (/^no bank known/.test(verdict.why ?? "") || (lockedIn && step.preparing === ROOM_FIRST))) { const at = result.from ?? here; e.noBank = now; if (at) e.noBankAt = { x: at.x, y: at.y }; } // where it set off: the walk may have led out of there
            // That was where it looked: carried far off since, it may ask again (seen live: Dragon Slayer II, a full bag beside Fossil Island's chests).
            else if (e.noBankAt && here && apart(e.noBankAt, here) > NO_BANK_ROUND) { delete e.noBank; delete e.noBankAt; }
            // Asked for where no bank is in reach: fetched before it goes back there (owedNow), and kept until it is used.
            const lacked = (step.do === "withdraw" && step.forMethod === "questing" && verdict?.status === "UNREACHABLE" ? step.items ?? [] : step.fetches ?? []).filter(n => n !== "Coins"); // inInstance's
            if (lacked.length) e.owed = [...new Set([...(e.owed ?? []), ...lacked])].slice(-4);
            if (e.owed && result.used?.length) e.owed = e.owed.filter(n => !result.used.includes(n));
            if (fare > 0) { e.fare = Math.max(e.fare ?? 0, fare); e.short = true; }
            else if (!LOSS.has(verdict?.status) && (/^qh-/.test(step.do) || (step.items ?? []).includes("Coins"))) delete e.short;
            if ((step.do === "qh-loc" || (step.do === "qh-use" && step.kind === "loc")) && step.at && !LOSS.has(verdict?.status)) e.worked = { x: step.at.x, y: step.at.y, z: step.at.z ?? 0 };
            if (result.qhMoved || (result.handedOver && !result.asked)) delete e.wants; else if (result.asked) e.wants = result.asked;
            if (result.died) e.fell = now; // its kit may be gone (Fighting.rearm)
            if (step.out && verdict?.status !== "FAILED") e.wentOut = step.out; // the spell not cast yet, it asks again
            if (result.through) e.through = result.through; else if (result.qhMoved) delete e.through;
            const told = Helper.tellsWhich(step.quest, step.helper?.text ?? step.why, [result.said ?? ""].flat().join(" "), e.told);
            if (told) e.told = told;
            const dock = DOCKED.exec([result.said ?? ""].flat().join(" "))?.[1];
            if (dock) e.dock = dock; else if (result.qhMoved) delete e.dock;
            if (result.askedList) e.list = result.askedList; // kept past the step it was said on: fetched while the guide has no name for them (Helper.unnamed)
            const answered = step.do === "qh-npc" && ROUND[step.quest] ? /^([^@]{2,40})@\d[\s\S]*; [1-9]\d* lines/.exec(String(verdict?.why ?? ""))?.[1] : null;
            if (answered) e.asked = [...new Set([...(e.asked ?? []), answered])].slice(-12);
            if (result.made?.length) e.made = [...new Set([...(e.made ?? []), ...result.made])].slice(-MADE_MOST);
            // Who gave it is not there any more: the quest itself took it (The Final Dawn's fragment crumbles). Counted, for remake to let it be.
            for (const n of result.made ?? []) if (e.gone) delete e.gone[lower(n)];
            if (step.again && step.fetch && /^no NPC /.test(verdict?.why ?? "")) e.gone = { ...(e.gone ?? {}), [lower(step.fetch)]: (e.gone?.[lower(step.fetch)] ?? 0) + 1 };
            // Got from an NPC straight after a click on a thing: that click may be what brought them (Nature Spirit's grotto; remake).
            const brought = e.prev && (step.do === "qh-npc" || step.kind === "npc") ? { after: e.prev } : {};
            for (const n of result.made ?? []) if (!step.again && /^qh-(npc|loc|use|item|combine|take)$/.test(step.do)) (e.how ??= {})[n] ??= { ...howOf(step, result.used), ...brought };
            if (step.do === "qh-loc" && !step.again && !LOSS.has(verdict?.status)) e.prev = howOf(step); else if (!step.again) delete e.prev;
            if (result.jumped && !step.again && /^qh-(loc|use|npc|item)$/.test(step.do) && !LOSS.has(verdict?.status)) e.ways = [...(e.ways ?? []).filter(w => !sameClick(w, step)), { ...howOf(step, step.do === "qh-item" ? result.used : []), ...(step.do === "qh-item" && result.stood ? { at: result.stood } : {}), to: result.jumped }].slice(-WAYS_MOST);
            // Back in for a thing it lost: the guide, which knows of no loss, would send it out again. That thing first (remake), a few tries long.
            if (step.again === "way" && /No route/.test(verdict?.why ?? "")) e.ways = (e.ways ?? []).map(w => sameClick(w, step) ? { ...w, shut: (w.shut ?? 0) + 1 } : w);
            if (step.again === "way" && step.fetch && result.jumped) e.fetch = { name: step.fetch, n: 0 };
            else if (e.fetch && result.made?.some(n => lower(n) === lower(e.fetch.name))) delete e.fetch;
            else if (e.fetch && LOSS.has(verdict?.status) && ++e.fetch.n >= FETCH_TRIES) delete e.fetch;
            if (result.hopped && !step.again && /^qh-(loc|use)$/.test(step.do) && !LOSS.has(verdict?.status)) e.hops = [...(e.hops ?? []), { ...howOf(step), to: result.hopped }].slice(-HOPS_MOST);
            const place = step.do === "qh-walk" && step.at && result.qhMoved ? SENT_TO.exec(String(step.why ?? ""))?.[1].trim() : null;
            if (place) e.places = Object.fromEntries(Object.entries({ ...(e.places ?? {}), [place]: { x: step.at.x, y: step.at.y, z: step.at.z ?? 0 } }).slice(-HOPS_MOST));
            const at = stepWords(step);
            if (result.noArms) e.noArms = at;
            if (step.turned && result.click?.reason === "cant_reach") e.behind = { id: step.ids[0], at: now };
            if (result.grid) e.grid = result.grid;
            if (result.huntAt) e.hunt = { step: at, ...result.huntAt }; else if (LOSS.has(verdict?.status) || e.hunt?.step !== at) delete e.hunt;
            if (result.floors && result.floors[0] !== result.floors[1]) e.climbed = { step: at, up: result.floors[1] > result.floors[0] };
            else if (e.climbed?.step !== at) delete e.climbed;
            const waits = /^qh-(?:watch|swap)$/.test(step.do) && !result.qhMoved && verdict?.status === "IN_PROGRESS";
            if (!LOSS.has(verdict?.status) && !waits) delete e.stuck;
            else {
                // Another question lit in the same step: the last visit asked one (seen live: the Guildmaster's, one a visit).
                const asks = step.do === "qh-npc" ? (step.prefer ?? []).join("|").slice(0, 200) : "";
                e.stuck = { step: at, n: (e.stuck?.step === at && (e.stuck.asks ?? "") === asks ? e.stuck.n : 0) + 1, ...(asks ? { asks } : {}) };
            }
            const hold = (ms, why) => { e.holds = (e.holds ?? 0) + 1; e.hold = { at: now, plays, why: why.slice(0, 160), ms: Math.min(HOLD_MS, ms * 2 ** (e.holds - 1)) }; };
            if (step.tooStrong) hold(STUCK_HOLD, String(step.why));
            if (waits && step.crop && e.stuck?.n >= CROP_LOOKS) { e.hold = { at: now, plays, why: ("grows: " + at).slice(0, 160), ms: CROP_HOLD }; delete e.stuck; }
            if (e.stuck?.n >= (waits ? WATCH_MOST : STUCK_MOST)) { hold(STUCK_HOLD, (waits ? "waited on the same step " : "failed the same step ") + e.stuck.n + " times: " + at); delete e.stuck; }
            // Its way refused for danger a moment ago and still refused: the monsters stay, so another quest is played meanwhile (live
            // 2026-12-23: Priest in Peril's ghouls, 23 of 44 such tries straight after the last).
            if (/^failed: danger .*recently refused/.test(verdict?.why ?? "") && e.hold?.at !== now) { hold(STUCK_HOLD, "its way is too dangerous for now: " + at); delete e.stuck; }
            // Food it could not fetch keeps it from nothing: with no bank in reach it fights on with what it carries (Fighting.provision).
            if ((result.stranded && !/^food for /.test(step.preparing ?? "") && !/^makes room to get ready for combat\b/.test(step.why ?? "")) || step.strands) {
                e.strands = (e.strands ?? 0) + 1;
                if (e.strands >= STRANDS_MOST) { hold(STRAND_HOLD, "left it stranded " + e.strands + " times, with no way out but Home Teleport"); delete e.strands; }
            }
            const seen = e.rounds?.seen ?? [], again = seen.includes(at.slice(0, 48));
            // Further than it had come: a trip home before this is no sign of a quest that only strands.
            if (!again && e.strands && !step.strands && /^qh-/.test(step.do) && !LOSS.has(verdict?.status)) delete e.strands;
            e.rounds = { seen: again ? seen : [...seen, at.slice(0, 48)].slice(-ROUND_STEPS), n: again && !waits ? e.rounds.n + ((step.spoils || step.option === "Attack" && /\bwaves\b/i.test(step.why ?? "")) && !LOSS.has(verdict?.status) ? HUNT_ROUND : 1) : again ? e.rounds.n : 0 };
            if (e.rounds.n >= ROUNDS_MOST && !(e.hold?.at === now)) hold(STUCK_HOLD, "went round the same steps " + Math.round(e.rounds.n) + " times: " + at);
            // What a hunt found went where the quest wants it: that is getting on, however many kills the next one takes.
            if (e.hold?.at === now || (FITTED.test(step.why ?? "") && !LOSS.has(verdict?.status))) delete e.rounds;
            e.trail = [...(e.trail ?? []), (step.do + " " + (verdict?.status ?? "?") + ": " + (result.qhMoved && step.why ? String(verdict?.why ?? "").slice(0, 60) + "; after: " + step.why : String(verdict?.why ?? ""))).slice(0, 120)].slice(-TRAIL_MOST);
            if (step.qh === "unsupported") e.hold = { at: now, plays, why: String(step.why ?? "").slice(0, 160) };
        }
        e.at = now;
        out[key] = { name: e.name, tries: e.tries, fails: e.fails, at: e.at, ...(e.fell && !e.done ? { fell: e.fell } : {}), ...(e.told ? { told: e.told } : {}), ...(e.gone && !e.done ? { gone: e.gone } : {}), ...(e.dock ? { dock: e.dock } : {}), ...(e.through && !e.done ? { through: e.through } : {}), ...(e.behind && !e.done ? { behind: e.behind } : {}), ...(e.last ? { last: e.last } : {}), ...(e.prev && !e.done ? { prev: e.prev } : {}), ...(e.hold ? { hold: e.hold } : {}), ...(e.stuck ? { stuck: e.stuck } : {}), ...(e.strands ? { strands: e.strands } : {}), ...(e.climbed ? { climbed: e.climbed } : {}), ...(e.holds ? { holds: e.holds } : {}), ...(e.done ? { done: e.done } : { ...(e.made ? { made: e.made } : {}), ...(e.how ? { how: Object.fromEntries(Object.entries(e.how).slice(-MADE_MOST)) } : {}), ...(e.worked ? { worked: e.worked } : {}), ...(e.hunt ? { hunt: e.hunt } : {}), ...(e.grid ? { grid: e.grid } : {}), ...(e.ways ? { ways: e.ways } : {}), ...(e.fetch ? { fetch: e.fetch } : {}), ...(e.hops ? { hops: e.hops } : {}), ...(e.noArms ? { noArms: e.noArms } : {}), ...(e.places ? { places: e.places } : {}), ...(e.wants ? { wants: e.wants } : {}), ...(e.wentOut ? { wentOut: e.wentOut } : {}), ...(e.list ? { list: e.list } : {}), ...(e.owed?.length ? { owed: e.owed } : {}), ...(e.asked ? { asked: e.asked } : {}), ...(e.fare ? { fare: e.fare } : {}), ...(e.short ? { short: true } : {}), ...(e.noBank ? { noBank: e.noBank, ...(e.noBankAt ? { noBankAt: e.noBankAt } : {}) } : {}), ...(e.rounds ? { rounds: e.rounds } : {}), ...(e.trail ? { trail: e.trail } : {}) }) };
    }
    // Dead on a step of no quest (running from its boss): the one it was on a moment ago lost it.
    const on = result?.died && !key ? Object.keys(out).filter(k => !out[k].done && now - (out[k].at ?? 0) < DIED_ON).sort((a, b) => out[b].at - out[a].at)[0] : null;
    if (on) out[on] = { ...out[on], fell: now };
    for (const d of result?.detours ?? []) {
        if (!d?.quest || d.qh !== "unsupported") continue;
        const e = out[d.quest] ?? { tries: 0, fails: 0 };
        out[d.quest] = { ...e, ...(d.questName ? { name: d.questName } : {}), at: now, hold: { at: now, plays, why: String(d.why ?? "").slice(0, 160) } };
    }
    const finished = new Set(completed ?? []);
    for (const [k, e] of Object.entries(out)) if (!e.done && e.name && finished.has(e.name)) { const { hold, stuck, strands, ...rest } = e; out[k] = { ...rest, done: now }; }
    const keys = Object.keys(out);
    if (keys.length > QUEST_LOG_MOST) for (const k of keys.sort((a, b) => (out[a].at ?? 0) - (out[b].at ?? 0)).slice(0, keys.length - QUEST_LOG_MOST)) delete out[k];
    return out;
}
/**
 * What the quest asked for where it could not get it (`log.owed`; Watchtower's Death rune, deep in Gu'Tanoth, seen live): `name`, the
 * first of it that it does not hold, to get before the guide's step is played; `step` keeps what of it is in the bag there.
 */
function owedNow(step, log, holds) {
    const owed = /^qh-/.test(step?.do ?? "") ? log?.owed ?? [] : [], name = owed.find(n => !holds(n)) ?? null;
    return { step: owed.length && !name ? { ...step, keep: [...new Set([...(step.keep ?? []), ...owed])] } : step, name };
}
/** Whether a quest is held: its step could not be played by this executor (`plays`), within a day. */
const questHeld = (log, key, now = Date.now(), plays = null) => { const h = log?.[key]?.hold; return Boolean(h && h.plays === plays && now - (h.at ?? 0) < (h.ms ?? HOLD_MS)); };
/** How many times in all the quest's present step was tried without moving on, over its holds too. */
const triesOf = (life, key) => { const e = life?.questLog?.[key]; return (e?.holds ?? 0) * STUCK_MOST + (e?.stuck?.n ?? 0); };
/**
 * "Bank all weapons and armour ..., and go to Port Sarim" (Lost City: the monks search whoever boards for Entrana): a trip to the bank to
 * put away what is worn and what in the bag can be, before the step. Null when the words do not ask, or nothing is left.
 */
const wearable = i => (i?.options ?? []).some(o => /^(wield|wear|equip|hold)$/i.test(o ?? ""));
/**
 * What the game said it must wear to go on ("You'll need some climbing boots to go that way."): `wear`, what of it is in the bag to put on;
 * else `bring`, for its next trip (life.travelItems).
 */
function toldToWear(messages = [], bag = []) {
    const wear = new Set(), bring = new Map();
    for (const m of messages) {
        const text = String(m?.text ?? m ?? "").toLowerCase(), way = /\byou(?:'ll| will) need (?:some |an? )?(.+?) to go that way/.exec(text)?.[1];
        if (!way && !/\bneed to (?:be wearing|wear) /.test(text)) continue;
        const it = bag.find(i => wearable(i) && text.includes(String(i.name).toLowerCase()));
        if (it) wear.add(it.name);
        else if (way) bring.set(way, { name: way[0].toUpperCase() + way.slice(1), amount: 1 });
    }
    return { wear: [...wear], bring: [...bring.values()] };
}
/** Before a click on what is to be grappled: a crossbow and a mith grapple on. { wore, bring: what it has not got with it }; null for any other loc. */
const HOOKED = [[/\bcrossbow$/i, "Crossbow"], [/^mith grapple$/i, "Mith grapple"]];
async function armGrapple({ sdk, actions, loc }) {
    if (!(loc?.options ?? []).some(o => /^grapple$/i.test(o ?? ""))) return null;
    const wore = [], bring = [];
    for (const [kind, name] of HOOKED) {
        if ((sdk.client.read.getEquipment?.() ?? []).some(i => i?.id > 0 && kind.test(i.name ?? ""))) continue;
        const it = (bagItems(sdk) ?? []).find(i => kind.test(i.name ?? "") && wearable(i) && (World.idFor(name) ?? i.id) === i.id);
        if (!it) bring.push({ name, amount: 1 });
        else if ((await actions.equipItem(it))?.success) wore.push(it.name);
    }
    return { wore, bring };
}
/**
 * The game says there is no room, and the bag holds more than SPARES of what the quest itself gave (`made`): the rest is dropped, as it can
 * be had again where it came from. For a scene with no bank in reach; a kind the step needs stays whole. How many were dropped.
 * `stranded`: it looked for a bank and found none. With nothing of the quest's to spare, one of the kind it carries most of goes, never the
 * last (Regicide, seen live: 15 coal and a full bag down the Underground Pass, and no room for the oily cloth, 100 tries over).
 */
const SPARES = 3;
const NO_ROOM_FOR = /\btoo full to hold any more ([a-z' ]+)/i;
async function dropSpares({ sdk, step, made = [], messages = [], stranded = false }) {
    if (!messages.some(m => /\b(?:enough|more|any|no) (?:free )?(?:inventory|backpack) (?:space|room)\b|\binventory is (?:too )?full\b/i.test(String(m?.text ?? "")))) return 0;
    let dropped = 0;
    // What it dug up by the way, which the words do not ask for (the ore of "Mine low level rocks for a page").
    const dug = messages.map(m => NO_ROOM_FOR.exec(String(m?.text ?? ""))?.[1].trim().toLowerCase()).find(Boolean);
    if (dug && !String(step?.why ?? "").toLowerCase().includes(dug) && !(step?.keep ?? []).some(k => k.toLowerCase() === dug))
        for (const i of bagItems(sdk).filter(i => i.name?.toLowerCase() === dug)) { sdk.client.write.useItem(i.slot, "Drop"); dropped += 1; await sdk.client.actions.waitForTicks(1); }
    for (const name of new Set(made)) {
        if ((step?.keep ?? []).includes(name)) continue;
        for (const i of bagItems(sdk).filter(i => i.name === name).slice(SPARES)) { sdk.client.write.useItem(i.slot, "Drop"); dropped += 1; await sdk.client.actions.waitForTicks(1); }
    }
    const inv = bagItems(sdk);
    if (!dropped && stranded && inv.length >= 28) {
        const kinds = new Map();
        for (const i of inv) if (!(step?.keep ?? []).includes(i.name) && !made.includes(i.name)) kinds.set(i.name, [...(kinds.get(i.name) ?? []), i]);
        const [most] = [...kinds.values()].filter(k => k.length > 1).sort((a, b) => b.length - a.length);
        if (most) { sdk.client.write.useItem(most[0].slot, "Drop"); dropped = 1; await sdk.client.actions.waitForTicks(1); }
    }
    return dropped;
}
// "Bank everything besides the pebble and some food" (Waterfall Quest's tomb): all but what the words name, what the step needs, food and coins.
const BANK_ALL = /\b(?:bank|deposit|store) everything\b/i;
/** `log`: the quest's own, which knows the step it was turned back from for its arms: what else it holds may be what they meant, so all of it. */
function disarmStep(step, { worn = [], bag = [], free = 28, log = null } = {}) {
    // The guide wants the bag empty as well (Recruitment Drive's Sir Tiffy): the lot goes in, coins and food too.
    const bare = /\binventory\b/.test(step?.empty ?? "");
    const text = String(step?.why ?? ""), all = bare || BANK_ALL.test(text) || Boolean(step && log?.noArms === stepWords(step));
    // What only has to come off goes in the bag where it stands (undress), or to the bank when the bag has no room for it.
    const noRoom = comesOff(step, worn).length > free;
    if (!/^qh-/.test(step?.do ?? "") || !(all || noRoom || Words.DISARM.test(text))) return null;
    const kept = i => !bare && ((step.keep ?? []).includes(i.name) || /^coins$/i.test(i.name) || isFood(i.name) || Words.mention(text, i.name) >= 0);
    const items = [...new Set(bag.filter(i => (all ? !kept(i) : wearable(i))).map(i => i.name))];
    if (!worn.some(i => bare || !(step.keep ?? []).includes(i?.name)) && !items.length) return null;
    return { do: "qh-disarm", items, ...(step.coins ? { coins: step.coins } : {}), quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), skill: "questing", why: "banks its weapons and armour for " + (step.questName ?? "a quest") };
}
/**
 * "Get your weight below 0kg. You can get boots of lightness ..." (Temple of Ikov's bridge): what it wears goes to the bank, then the boots
 * are got as any item is, and put on. A limit above nothing, which the guide lists as a need ("Weight below 30 kg", The Giant Dwarf's
 * bookcases), asks for the first alone. The step to play instead, or null when the words ask for no such thing or nothing is left to do.
 */
const LIGHTER = /\bweight below 0 ?kg\b/i, LIGHT_ENOUGH = /\bweight below [1-9]\d* ?kg\b/i, LIGHT_BOOTS = { name: "Boots of lightness", ids: [88] };
function lighten({ step, bag = [], worn = [] }) {
    const nothing = LIGHTER.test(String(step?.why ?? ""));
    if (!nothing && !(step?.keep ?? []).some(n => LIGHT_ENOUGH.test(n))) return null;
    const boots = i => LIGHT_BOOTS.ids.includes(i?.id), keep = (step.keep ?? []).map(n => String(n).toLowerCase());
    if (worn.some(i => i?.id > 0 && !boots(i) && !keep.includes(String(i.name).toLowerCase())))
        return { do: "qh-disarm", items: [], quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), skill: "questing", why: "banks what it wears, to weigh less" + (nothing ? " than nothing" : "") + " for " + (step.questName ?? "a quest") };
    if (!nothing || worn.some(boots)) return null;
    if (bag.some(boots)) return { ...step, wear: [LIGHT_BOOTS.name] };
    return { ...step, do: "qh-get", item: LIGHT_BOOTS.name, ids: LIGHT_BOOTS.ids, count: 1, want: 1, why: "needs boots of lightness for " + (step.questName ?? "a quest") };
}
/**
 * What of its food goes in the bank before a quest's items come out, when the bag lacks the room for all of them: `{ Shark: 6 }`, or
 * nothing. A step that asks for twenty of a thing takes no fourteen (Wanted!'s essence). With no food left to put aside, what the quest has
 * no use for goes (`needed`: all it needs, by its guide; `made`: what it handed over), never coins or a pickaxe.
 */
function foodAside(step, { bag = [], stacks = () => false, needed = null, made = [] } = {}) {
    if (step?.do !== "withdraw" || !step.quest) return {};
    const held = n => bag.some(i => lower(i.name) === lower(n));
    const slots = (step.items ?? []).reduce((t, n) => t + (stacks(n) ? (held(n) ? 0 : 1) : step.amounts?.[n] ?? 1), 0);
    const out = {}, food = bag.filter(i => isFood(i.name) && !(step.items ?? []).some(n => lower(n) === lower(i.name)));
    const short = Math.max(0, slots - (28 - bag.length)), kept = new Set([...(step.items ?? []), ...(step.keep ?? []), ...made, ...(needed?.keys() ?? [])].map(lower));
    const idle = needed?.size ? bag.filter(i => !food.includes(i) && !kept.has(lower(i.name)) && !/^coins$/i.test(i.name) && !PICKAXE.test(i.name)) : [];
    for (const i of [...food, ...idle].slice(0, short)) out[i.name] = (out[i.name] ?? 0) + 1;
    return out;
}
/** What it is to use (`items`: { name, ids }) and wears with none in the bag (a goblin mail to be dyed) comes off: the names, or null. */
async function offToCombine({ sdk, actions, items, inv }) {
    const is = (g, i) => g.ids?.includes(i.id) || i.name === g.name, done = [];
    for (const g of (items ?? []).filter(g => !inv.some(i => is(g, i)))) {
        const on = (sdk.client.read.getEquipment?.() ?? []).find(i => i?.id > 0 && is(g, i));
        if (on && (await actions.unequipItem(on))?.success) done.push(on.name);
    }
    return done.length ? done : null;
}
/** Prayer potions out of the bank, or bought for a small part of its coins, before a quest's fight it fell in lately (`fellHere`); the step as it is otherwise. */
const noted = i => Array.isArray(i?.options) && !i.options.some(o => /^drink$/i.test(o ?? ""));
function sipsAhead(step, { level = 1, inventory = [], banked = () => 0, price = null, coins = 0, barred = false } = {}) {
    const free = 28 - inventory.length;
    if (barred || !step?.fellHere || !step.quest || step.preparing || !(step.fightAhead || (step.do === "qh-npc" && step.option === "Attack")) || level < PROTECTS["Protect from Melee"][1] || free < 1 || inventory.some(i => RESTORES.test(i?.name ?? "") && !noted(i))) return step;
    const amount = Math.min(2, free), errand = { forMethod: "combat", quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), preparing: "prayer potions", why: "prayer potions before fighting" };
    const paper = inventory.find(i => RESTORES.test(i?.name ?? ""));
    if (paper) return { do: "bank", items: [paper.name], keepers: [], notes: true, ...errand, why: "banks its noted prayer potions, to take them out as they are" };
    if (banked(SIPS) > 0) return { do: "withdraw", from: "bank", items: [SIPS], amounts: { [SIPS]: Math.min(amount, banked(SIPS)) }, ...errand };
    return price && price * amount <= coins * SIP_SHARE ? { do: "buy", via: "ge", implemented: true, item: SIPS, price, amount, ...errand } : step;
}
/** Those it carries, as Inventory's quest items, while it is at a quest's step: no clearing of the bag puts them back. */
function sipsKept(step, inventory = []) {
    const kept = new Map();
    if (step?.quest) for (const i of inventory) if (RESTORES.test(i?.name ?? "") && !noted(i)) kept.set(lower(i.name), (kept.get(lower(i.name)) ?? 0) + 1);
    return kept;
}
/**
 * A thing the words say to pick up that lies in view is taken where it lies: the guide's tile may be off (Witch's House marks the ball
 * outside the shed it is in, and the bot walked out and in again). So is one to buy: its keeper sells it then (Fenkenstrain's brain).
 */
function toDrop(step, { ground = [] } = {}) {
    const words = step?.do === "qh-walk" ? /\b(?:pick up|buy) (?:the |an? |your )?(.+)/i.exec(String(step.why ?? ""))?.[1].toLowerCase() : null;
    const item = words ? ground.find(g => { const name = String(g?.name ?? "").toLowerCase(); return name && words.startsWith(name) && !/[a-z]/.test(words[name.length] ?? ""); }) : null;
    return item ? { ...step, do: "qh-take", ids: [item.id], at: { x: item.x, y: item.y, z: item.z ?? 0 } } : step;
}
// Regicide's still (interface 286): varp 331 has a bit lit in each of four gauges, varp 330 is how far it is. Past the end of a gauge it starts over.
const STILL = { group: 286, gauges: 331, done: 330, full: 26, coal: 119, valveDown: 128, valveUp: 129, tarUp: 131, close: 167, green: 7, warm: 8, most: 12, perCoal: 2 };
/** Works the still until the tar is distilled: the tar full on, the pressure held once in the green, coal as the heat falls. Null when the step is not that. */
async function workStill({ sdk, actions, step }) {
    if (!/^operate the still\b/i.test(String(step?.why ?? ""))) return null;
    const open = () => Boolean(sdk.client.read.isInterfaceOpen?.(STILL.group)), failed = message => ({ success: false, message });
    const click = child => sdk.client.write.clickComponent((STILL.group << 16) | child, 1);
    if (!open()) {
        const still = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).find(l => /^fractionali[sz]ing still$/i.test(l.name ?? ""));
        if (!still) return failed("no still in view");
        await actions.interactLoc(still, "Operate", { timeoutTicks: 30 });
        for (let t = 0; t < 8 && !open(); t++) await sdk.client.actions.waitForTicks(1);
        if (!open()) return failed("the still did not open");
    }
    const lit = (from, size) => { const bits = ((sdk.client.read.getVarp(STILL.gauges) ?? 0) >>> from) & ((1 << size) - 1); return bits ? 31 - Math.clz32(bits) : 0; };
    const coal = () => (bagItems(sdk) ?? []).some(i => i.name === "Coal");
    // Each coal heats it at once and by `perCoal` more in its own time: what is still to come is reckoned with, or it overheats.
    let heat = lit(13, 13), fuel = 0, added = 0, full = false;
    for (let t = 0; t < 600 && open(); t++) {
        const now = lit(13, 13);
        if (now !== heat) { fuel = now < heat ? 0 : Math.max(0, fuel - Math.max(0, now - heat - added)); heat = now; added = 0; }
        if ((sdk.client.read.getVarp(STILL.done) ?? 0) >= STILL.full) { full = true; break; }
        const valve = lit(26, 3), pressure = lit(0, 13);
        if (lit(29, 3) < 2) click(STILL.tarUp);
        else if (valve === 0 && pressure >= STILL.green) click(STILL.valveUp);
        else if (valve === 2 || (valve === 1 && pressure < STILL.green)) click(STILL.valveDown);
        else if (valve === 1 && !added && heat + fuel < STILL.warm && heat + fuel + 1 + STILL.perCoal <= STILL.most) {
            if (coal()) { click(STILL.coal); added = 1; fuel += STILL.perCoal; }
            else if (!fuel && heat < 6) break;
        }
        await sdk.client.actions.waitForTicks(1);
    }
    if (open()) { click(STILL.close); await sdk.client.actions.waitForTicks(2); }
    return full ? { success: true, message: "distilled the tar" } : failed(coal() ? "the still was not done" : "no coal left for the still");
}
/**
 * Dragon Slayer II's map of Fossil Island (interface 305): 36 places in rows of six, five of them fixed. The piece and the turn of each other place are
 * varbits (the map's own script 2110). A piece is dragged onto its place, then turned upright; the last one shuts it. Null when the step is not that.
 */
const LAY_MAP = { group: 305, grid: (305 << 16) | 2, most: 3,
    piece: [6157, 6168, 6159, 6178, 0, 6203, 6173, 6167, 6158, 6169, 6208, 6199, 6204, 6174, 6183, 6176, 6162, 0, 0, 6179, 0, 6180, 6182, 6175, 6184, 6170, 6209, 6190, 6191, 6216, 0, 6217, 6198, 6171, 6200, 6211],
    turn: [6166, 6172, 6177, 6181, 0, 6197, 6201, 6202, 6160, 6161, 6163, 6164, 6165, 6205, 6206, 6207, 6185, 0, 0, 6186, 0, 6187, 6188, 6189, 6210, 6212, 6213, 6214, 6215, 6192, 0, 6193, 6194, 6195, 6196, 6218] };
async function layMap({ sdk, actions, step }) {
    if (!/^complete the map\b/i.test(String(step?.why ?? ""))) return null;
    const open = () => Boolean(sdk.client.read.isInterfaceOpen?.(LAY_MAP.group)), failed = message => ({ success: false, message });
    if (!open()) {
        const map = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).find(l => (l.options ?? []).includes("Complete"));
        if (!map) return failed("no map to complete in view");
        await actions.interactLoc(map, "Complete", { timeoutTicks: 30 });
        for (let t = 0; t < 8 && !open(); t++) await sdk.client.actions.waitForTicks(1);
        if (!open()) return failed("the map did not open");
    }
    const free = LAY_MAP.piece.flatMap((id, i) => (id ? [i] : [])), piece = i => sdk.client.read.getVarbit(LAY_MAP.piece[i]) ?? 0, turn = i => sdk.client.read.getVarbit(LAY_MAP.turn[i]) ?? 0;
    // A move that did not take is made again, a few times.
    const until = async (done, move) => { for (let n = 0; n < LAY_MAP.most && open() && !done(); n++) { move(); await sdk.client.actions.waitForTicks(1); if (!done()) await sdk.client.actions.waitForTicks(1); } return done(); };
    for (const [n, slot] of free.entries()) {
        const right = () => !open() || piece(slot) === n + 1;
        if (!await until(right, () => { const from = free.find(i => piece(i) === n + 1); if (from != null) sdk.client.write.widgetDrag(LAY_MAP.grid, from, -1, LAY_MAP.grid, slot, -1); })) return failed("piece " + (n + 1) + " did not go to its place");
    }
    for (const slot of free) for (let n = 0; n < 4 && open() && turn(slot); n++) {
        const was = turn(slot);
        if (!await until(() => !open() || turn(slot) !== was, () => sdk.client.write.clickComponentWithOption(LAY_MAP.grid, was === 3 ? 1 : 2, slot))) return failed("a piece did not turn");
    }
    await sdk.client.actions.waitForTicks(2);
    return open() ? failed("the map is still open") : { success: true, message: "laid the map" };
}
/** Told there is no room for what the step searches for: a few of what it holds most of (MANY and up) go, never what the words name nor food. What it dropped, or null. */
const MANY = 4, NO_SPACE = /(?:\bnot|n't) have (?:enough |any )?(?:free )?(?:inventory )?(?:space|room)\b/i;
async function dropSurplus({ sdk, text, messages = [] }) {
    if (!messages.some(m => NO_SPACE.test(m?.text ?? ""))) return null;
    const kinds = new Map();
    for (const i of bagItems(sdk) ?? []) if ((i.options ?? []).includes("Drop") && !(i.options ?? []).some(o => /^(?:eat|drink)$/i.test(o ?? "")) && Words.mention(text, i.name) < 0) kinds.set(i.id, [...(kinds.get(i.id) ?? []), i]);
    const most = [...kinds.values()].sort((a, b) => b.length - a.length)[0];
    if (!most || most.length < MANY) return null;
    for (const i of most.slice(0, MANY - 1)) { sdk.client.write.useItem(i.slot, "Drop"); await sdk.client.actions.waitForTicks(1); }
    return most[0].name;
}
const DOCKED = /\byour boat as it is currently docked at (?:the )?([^.]+)\./i;
/** A way that opens to what it wears, which the game lets it put on only near there (a greegree: "nothing happens" off Ape Atoll): to where it can,
 *  and on with it (`walk`: its own, which answers who asks where to). True when it now wears it, so the walk is asked for again. */
const WORN_WAYS = [{ way: /\bOpen Bamboo Gate\b/i, item: /\bgreegree$/i, at: [2803, 2706, 0] }];
async function wornWay({ sdk, actions, walk, message }) {
    const row = / needs: /.test(String(message ?? "")) && WORN_WAYS.find(w => w.way.test(message)), find = list => (list ?? []).find(i => i && row.item.test(i.name ?? ""));
    if (!row || find(sdk.client.read.getEquipment?.()) || !find(bagItems(sdk))) return false;
    const [x, y, z] = row.at;
    if (await walk({ x, y, z }, 2, 240000) !== "ok") return false;
    const item = find(bagItems(sdk));
    if (item && (await actions.equipItem(item))?.success !== true) { sdk.client.write.useItem(item.slot, "Hold"); await sdk.client.actions.waitForTicks(3); }
    return Boolean(find(sdk.client.read.getEquipment?.()));
}
/** Sailed there and the guide did not move on (`fails`): it wants the player on land, not beside it. */
const landNow = (step, fails) => (step?.do === "qh-sail" && !step.ashore && fails > 0 ? { ...step, ashore: true } : step);
// A quest item the game itself says when to use in a fight; the guide's step for it shows only while the map is hidden, before the fight.
const CUES = { what_lies_below: { says: /good time to summon zaff/i, item: /^beacon ring$/i, verb: "operate" } }, CUE_TICKS = 200;
/** In the quest's own copy of a place, with the cue said in the last CUE_TICKS: use the item. Otherwise the step as it was. */
function onCue(step, { chat = [], inv = [], here = null, tick = 0 } = {}) {
    const cue = CUES[step?.quest], item = cue && (here?.x ?? 0) >= INSTANCE_X ? inv.find(i => cue.item.test(i.name)) : null;
    return item && chat.some(m => cue.says.test(m.text ?? "") && tick - m.tick <= CUE_TICKS)
        ? { ...step, do: "qh-item", item: item.name, ids: [item.id], verb: cue.verb, option: undefined, at: null } : step;
}
/**
 * What the guide wants (its kit, or the step shown) and the bag holds only as bank notes, as the Grand Exchange hands over a bought lot: the
 * names to bank, to take out as items. A note's id is its item's plus one. "Can be noted" is left as it is.
 */
function onPaper(result, inv = [], { nameOf = () => null } = {}) {
    const asks = [...(result?.overview?.itemRequirements ?? []), ...(result?.activeStep?.requirements ?? [])].filter(r => r?.ids?.length), real = new Set(asks.flatMap(r => r.ids));
    const wanted = new Set(asks.filter(r => (r.met === false || Helper.uncounted(r)) && !/\bnoted?\b/i.test(r.name ?? "")).flatMap(r => r.ids));
    return [...new Set(inv.filter(i => !real.has(i.id) && wanted.has(i.id - 1) && nameOf(i.id - 1) === i.name).map(i => i.name))];
}
/** The game says what the thing just clicked needs ("You'll need a rope to get down there."): that item, when the bag has it, is used on it. Its name, or null. */
async function useNeeded({ sdk, actions, loc, messages = [] }) {
    const named = messages.map(m => /\byou(?:'ll| will)? need (?:to (?:tie|attach|fasten) )?(?:an? |some |the )?([a-z' -]+?)(?: to\b| before\b|[.!,]|$)/i.exec(String(m?.text ?? ""))?.[1]?.trim().toLowerCase()).filter(Boolean);
    const item = bagItems(sdk).find(i => named.includes(i.name.toLowerCase()));
    return item && (await actions.useItemOnLoc(item, loc, { timeoutTicks: 25 }))?.success ? item.name : null;
}
async function catHunt({ sdk, actions, step, again }) {
    if (!/\byour (?:cat|kitten) catch\b/i.test(String(step.why ?? ""))) return null;
    const own = () => ownCat(sdk);
    // A kitten rarely catches one: it goes into the bag when a grown cat can come out of it.
    const out = own();
    if (out && KITTEN.test(out.name) && bagItems(sdk).length < 28 && bagCats(sdk).some(i => !KITTEN.test(i.name))) {
        await actions.interactNpc(out, "Pick-up", { timeoutTicks: 20 }); for (let t = 0; t < 5 && own(); t++) await sdk.client.actions.waitForTicks(1);
    }
    await letOut(sdk);
    let sent = 0;
    for (; sent < CHASES_MOST; sent++) {
        const cat = own();
        if (!cat) break;
        if ((await actions.interactNpc(cat, "Chase", { timeoutTicks: 20 }))?.success === false) break;
        await sdk.client.actions.waitForTicks(CHASE_WAIT);
        const now = await again();
        if (now?.helper?.text && now.helper.text !== step.helper?.text) { sent += 1; break; }
    }
    return { success: sent > 0, message: sent ? "sent its cat " + sent + " times" : "no cat of its own here" };
}
/**
 * "Pick up the cargo from your ship's cargo hold.": with the hold's window open (943), the first thing it shows is clicked, which puts a crate in
 * the player's hands and shuts it. The hold's container is the one the varp names, sent as another's (+32768). Null when it is not that.
 */
const HOLD = { group: 943, items: 10, varp: 5204, others: 32768 };
async function takeCargo({ sdk, step }) {
    if (!/^pick up the cargo from\b.*\bcargo hold\b/i.test(String(step?.why ?? "")) || !sdk.client.read.isInterfaceOpen?.(HOLD.group)) return null;
    const of = sdk.client.read.getVarp(HOLD.varp) ?? 0, it = [of + HOLD.others, of].flatMap(id => sdk.client.read.getWidgetItems?.(id) ?? []).find(i => i?.id > 0);
    if (!it) return { success: false, message: "nothing in the hold" };
    sdk.client.write.clickComponentWithOption((HOLD.group << 16) | HOLD.items, 1, it.slot, it.id);
    for (let t = 0; t < 5 && sdk.client.read.isInterfaceOpen(HOLD.group); t++) await sdk.client.actions.waitForTicks(1);
    const taken = !sdk.client.read.isInterfaceOpen(HOLD.group);
    return { success: taken, message: (taken ? "took " : "could not take ") + it.name + " out of the hold" };
}
/**
 * The broken egg (Scrambled!): 26 pieces, each turned upright and dropped on its own spot; one at home stays, and its bit is set. The spots are
 * the ones Quest Helper draws for a player, in piece order; a drop sends the piece, where it is let go and its angle.
 */
const EGG = { group: 922, pieces: 7, script: -1829057600, home: 4749, rounds: 3, spots: [
    [194, 121], [217, 27], [260, 22], [250, 41], [175, 58], [198, 60], [288, 71], [231, 71], [231, 99], [257, 113], [273, 115], [306, 119], [243, 149],
    [309, 160], [269, 177], [297, 217], [252, 213], [244, 255], [199, 248], [222, 199], [187, 210], [149, 179], [209, 160], [165, 141], [157, 103], [196, 105]] };
async function mendEgg({ sdk }) {
    const open = () => Boolean(sdk.client.read.isInterfaceOpen?.(EGG.group));
    if (!open()) return null;
    const home = piece => Boolean((sdk.client.read.getVarp(EGG.home) ?? 0) & (1 << piece));
    for (let n = 0; n < EGG.rounds && open(); n++) for (let piece = 0; piece < EGG.spots.length && open(); piece++) {
        if (home(piece)) continue;
        sdk.client.write.send({ type: "local_trigger", widgetId: (EGG.group << 16) | EGG.pieces, childIndex: piece, itemId: -1, opcodeParam: EGG.script, argsData: scriptArgs([piece, ...EGG.spots[piece], 0]) });
        await sdk.client.actions.waitForTicks(2);
    }
    for (let t = 0; t < 5 && open(); t++) await sdk.client.actions.waitForTicks(1);
    return open() ? { success: false, message: "the egg is still in pieces" } : { success: true, message: "put the egg together" };
}
/**
 * Robin's Runedraw (Ghosts Ahoy): one bag, runes worth 1 to 9 and the death rune, which loses the game for who draws it. In turn they draw,
 * or the one ahead holds and the other must pass his total. The totals on the board say what each drew; the better of the two is worked out
 * from what is left in the bag. Closed when it is decided: Robin then speaks, and offers another.
 */
const RUNEDRAW = { group: 9, draw: 5, hold: 6, mine: 27, robins: 29, status: 28, ticks: 25, turns: 12 };
function runedrawMove(mine, robins) {
    const sum = l => l.reduce((a, b) => a + b, 0), seen = new Map();
    // The chance of winning with `bag` (bit n: the rune worth n) and the death rune still to come.
    const each = (bag, death, then) => { let n = 1, p = death; for (let r = 1; r <= 9; r++) if (bag & (1 << r)) { n += 1; p += then(r, bag & ~(1 << r)); } return p / n; };
    const held = (bag, lead) => (lead < 0 ? 0 : each(bag, 1, (r, rest) => held(rest, lead - r)));
    const drawn = (bag, lead) => each(bag, 0, (r, rest) => each(rest, 1, (q, left) => best(left, lead + r - q)));
    const best = (bag, lead) => { const key = bag * 128 + lead + 64; if (!seen.has(key)) seen.set(key, Math.max(drawn(bag, lead), lead > 0 ? held(bag, lead) : 0)); return seen.get(key); };
    const bag = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(r => !mine.includes(r) && !robins.includes(r)).reduce((b, r) => b | (1 << r), 0), lead = sum(mine) - sum(robins);
    return lead > 0 && held(bag, lead) >= drawn(bag, lead) ? "hold" : "draw";
}
async function playRunedraw({ sdk }) {
    const open = () => (sdk.client.read.getInterfaces?.() ?? []).some(i => i.groupId === RUNEDRAW.group);
    if (!open()) return null;
    const text = c => String(sdk.client.read.getWidgetText?.((RUNEDRAW.group << 16) | c) ?? ""), total = c => Number(text(c)) || 0;
    const mine = [], robins = [], sum = l => l.reduce((a, b) => a + b, 0), ended = () => /^You (win|lose)!/.exec(text(RUNEDRAW.status));
    for (let turn = 0; turn < RUNEDRAW.turns && open() && !ended(); turn++) {
        if (total(RUNEDRAW.mine) > sum(mine)) mine.push(total(RUNEDRAW.mine) - sum(mine));
        if (total(RUNEDRAW.robins) > sum(robins)) robins.push(total(RUNEDRAW.robins) - sum(robins));
        const move = runedrawMove(mine, robins), before = total(RUNEDRAW.robins);
        sdk.client.write.clickComponent((RUNEDRAW.group << 16) | RUNEDRAW[move], 1);
        for (let t = 0; t < (move === "hold" ? RUNEDRAW.ticks * 3 : RUNEDRAW.ticks) && open() && !ended() && (move === "hold" || total(RUNEDRAW.robins) === before); t++) await sdk.client.actions.waitForTicks(1);
    }
    const won = ended()?.[1];
    sdk.client.write.closeModal?.();
    await sdk.client.actions.waitForTicks(1);
    return won ? { success: true, message: (won === "win" ? "won" : "lost") + " a game of Runedraw" } : { success: false, message: "the game of Runedraw did not end" };
}
/**
 * "Watering can with at least 1 use" the bag lacks and nobody sells: the empty one, got as any item is, then filled at the nearest water
 * the map has (`sites`, nearest first; `tries`: the next one, when it would not fill there). Null when the step lacks none.
 */
const EMPTY_CAN = "Watering can";
const NOT_WATER = [153]; // Draynor Manor's fountain: piranhas
function fillCan({ step, inv = [], sites = () => [], here = null, tries = 0 }) {
    if (!(step?.lacking ?? []).some(n => /^watering can\b/i.test(n)) || inv.some(i => /^(?:watering can\(\d\)|gricoller's can)$/i.test(i.name))) return null;
    const { lacking: _, ...rest } = step, can = inv.find(i => i.name === EMPTY_CAN);
    if (!can) return { ...rest, do: "qh-get", item: EMPTY_CAN, count: 1, at: null };
    const waters = (sites(here) ?? []).filter(s => (s.z ?? 0) === 0 && !NOT_WATER.includes(s.id)), water = waters[tries % Math.max(1, waters.length)];
    return water ? { ...rest, do: "qh-use", item: EMPTY_CAN, kind: "loc", ids: [water.id], at: { x: water.x, y: water.y, z: 0 }, why: "Fill the watering can with water." } : null;
}
/** Whether a teleport would be cast with runes the quest asks for (`need`: Helper.holding): any mixed rune it wants, or a plain one with few to spare. */
const MIXED_RUNE = /^(?:mist|dust|mud|smoke|steam|lava) rune$/i, RUNES_SPARE = 10;
const runesOwed = (inv, need) => inv.some(i => / rune$/i.test(i.name) && need?.get(lower(i.name)) > 0 && (MIXED_RUNE.test(i.name) || (i.amount ?? i.count ?? 1) < need.get(lower(i.name)) + RUNES_SPARE));
/** How often its menus were answered in vain: in a round of people each is asked for the first time, whatever the step's own count. */
const AGAIN = /\b(?:a few|several|multiple|many) times\b|\bkeep talking\b|^talk to .+ more\.?$/i, AGAIN_MOST = 8; // a talk to be had over and over: the guide's answers stand that long
const ONE_ANSWER = /^climb down the winch\b/i; // only the guide's answer gets on, and it is met on every other try
const menuTries = (step, tries) => step?.round || ONE_ANSWER.test(step?.why ?? "") || (tries < AGAIN_MOST && AGAIN.test(step?.why ?? "")) ? 0 : tries;
/**
 * A place it has stood on in vain, on the tile itself too (nearEnough): the guide's marker may lie outside the guide's own zone, so it
 * stands BESIDE tiles to each side of it in turn. The step, moved.
 */
const BESIDE = 3, BESIDES = [[0, -1], [0, 1], [1, 0], [-1, 0]];
function besideMark({ step, fails = 0 }) {
    if (step?.do !== "qh-walk" || !step.at || fails < 2 || /\bstand\b/i.test(step.why ?? "")) return step;
    const [dx, dy] = BESIDES[(fails - 2) % BESIDES.length];
    return { ...step, beside: true, at: { ...step.at, x: step.at.x + dx * BESIDE, y: step.at.y + dy * BESIDE } };
}
/** Of an item of several kinds (`ids`), the cheapest it can buy: `price(id)` null when it is not for sale, `buy(name, price)` a step or null. */
function anotherKind({ step, nameOf, price, buy }) {
    if ((step?.ids?.length ?? 0) < 2) return null;
    const kinds = step.ids.map(id => ({ name: nameOf(id), price: price(id) })).filter(k => k.name && k.price != null).sort((a, b) => a.price - b.price);
    for (const k of kinds) { const got = buy(k.name, k.price); if (got) return got; }
    return null;
}
/** What the bag holds of the things a step has it carry ("Any plank", "A staff or a pole"), in the order the step lists them. */
function carriedFor(keep = [], inv = []) {
    const words = s => lower(s).split(/[^a-z]+/).filter(w => w.length > 3);
    return keep.map(k => inv.find(i => words(i.name).some(w => words(k).includes(w)))).filter(Boolean);
}
/** "... while wearing the vyre noble outfit": the clothes in the bag of that name, to put on; the guide itself is content with them in the bag. */
function wornWhile(text, bag = []) {
    const set = lower(/\bwhile wearing (?:the |your |a |an |full )*([\w' -]+?)(?: (?:outfit|robes|disguise|set|clothes))?(?=[,.;]|$)/i.exec(String(text ?? ""))?.[1] ?? "").trim();
    return !set || /^(?:outfit|robes|disguise|set|clothes)$/.test(set) ? [] : bag.filter(i => wearable(i) && lower(i.name).startsWith(set)).map(i => i.name);
}
/** Places nobody can walk about without something on: Harmony Island's gas (The Great Brain Robbery). [x1, y1, x2, y2, what]. */
const WORN_AT = [[3771, 2813, 3840, 2881, ["Fishbowl helmet", "Diving apparatus"]]];
const neededHere = at => (at && WORN_AT.find(([x1, y1, x2, y2]) => at.x >= x1 && at.x <= x2 && at.y >= y1 && at.y <= y2)?.[4]) || [];
/** What of it lies in the bag, to put on before a step. */
const wornHere = (at, bag = []) => neededHere(at).filter(n => bag.some(i => wearable(i) && i.name === n));
/** The item in the bag, by one of `ids`, that it can put on: its name, or null. */
const wearsOf = (bag = [], ids = []) => bag.find(i => ids.includes(i.id) && wearable(i))?.name ?? null;
/**
 * The fare or pass a quest's way asked for (life.travelItems: "needs: Charter Trader Crewmember (items COINS=1600)"), out of the bank
 * before it sets off again; null when it carries enough, the bank has too little, or this is no quest step. With savings its purse comes
 * on top, as the way back from the bank costs fares of its own.
 */
function fareStep(step, life, { carried = () => 0, banked = () => 0 } = {}) {
    if (!/^qh-/.test(step?.do ?? "")) return null;
    for (const e of Object.values(life?.travelItems ?? {})) {
        const lacks = (e.amount ?? 1) - carried(e.name);
        if (lacks > 0 && banked(e.name) >= lacks) return { do: "withdraw", from: "bank", items: [e.name], amounts: { [e.name]: lacks + (/^coins$/i.test(e.name) && banked(e.name) >= PURSE * 10 ? PURSE : 0) }, forMethod: "questing", ...(step.quest ? { quest: step.quest, questName: step.questName, entry: step.entry } : {}), skill: "questing", why: "takes " + lacks + " x " + e.name + " out of the bank for the way" };
    }
    return null;
}
/**
 * The coins a Quest Helper step costs (step.coins, Helper.coinsFor), out of the bank before it sets off. Only when it holds less than half:
 * a fare paid on the way is not a reason to turn back; once the step has failed, all it costs. Null when it holds enough or has none banked: the step is played as it is.
 * A way that refused it for a fare the bank holds (`entry.short`, `entry.fare`: questLogAfter) cost more than the purse: the fare comes on
 * top of it (seen live: The Garden of Death's second boat, 2,200, met with 1,260 left, back to the bank for the same 3,000 every time).
 * With savings it always carries PURSE (seen live: two quests stood on a far shore, 30 coins short, with 10M in the bank).
 */
const PURSE = 3000; // fares there and back; a tenth of its savings at the most
/** The coins a quest's step means to spend, which the cash rules (Supplies.cashErrand, cashToBank) leave in the bag; so do a room's price, a house's and the sawmill's; 0 for anything else. */
const purseFor = step => step?.do === "spell" ? step.coins ?? 0 : step?.do === "construct" ? (step.cost ?? step.price ?? (step.fee ?? 0) * 28) + (step.inputs?.find(i => /^coins$/i.test(i.name))?.count ?? 0) : /^qh-/.test(step?.do ?? "") || step?.forMethod === "questing" || step?.quest ? Math.max(PURSE + (step.fare ?? 0), step.coins ?? 0) : step?.fare ?? 0;
/** An errand on the way to a quest's step (room in the bag, a purchase) is that quest's: marked so, its coins stay in the bag. */
const forQuest = (errand, step) => step?.quest ? { ...errand, quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}) } : errand;
const NO_BANK_FOR = 30 * 60_000, NO_BANK_ROUND = 128;
const bankless = (entry, now = Date.now()) => Boolean(entry?.noBank && now - entry.noBank < NO_BANK_FOR);
function coinStep(step, { carried = () => 0, banked = () => 0, free = null } = {}, entry = null, now = Date.now()) {
    if (bankless(entry, now)) return null; // it looked and found none it can reach (Recruitment Drive's rooms)
    if (free === 0 && !carried("Coins")) return null; // no slot for them: on it goes
    const fare = entry?.short ? entry.fare ?? 0 : 0;
    const want = Math.max(step?.coins ?? 0, banked("Coins") >= PURSE * 10 && (fare || !/: on the way: /.test(entry?.trail?.at(-1) ?? "")) ? PURSE + fare : 0);
    const price = failsAt({ [step?.quest]: entry }, step) > 0 ? step.coins ?? 0 : 0; // refused once: all of it
    if (!/^qh-/.test(step?.do ?? "") || !(want > 0) || step.bare || carried("Coins") >= Math.max(fare, price, want / 2)) return null;
    const take = Math.min(want - carried("Coins"), banked("Coins"));
    if (take <= 0) return null;
    return { do: "withdraw", from: "bank", items: ["Coins"], amounts: { Coins: take }, ...(entry?.fare ? { fare: entry.fare } : {}), forMethod: "questing", quest: step.quest, questName: step.questName, ...(step.entry ? { entry: step.entry } : {}), skill: "questing",
        why: "takes " + take + " coins out of the bank for " + (step.questName ?? "a quest") };
}
function ownVerb(step, bag = []) {
    const verb = /^[a-z]+/i.exec(String(step?.why ?? "").trim())?.[0].toLowerCase();
    if (!verb || verb === "use") return null;
    for (const item of bag.filter(i => (step.items ?? []).some(g => g.ids?.includes(i.id) || g.name === i.name))) {
        const option = (item.options ?? []).find(o => String(o ?? "").toLowerCase().split(/[^a-z]/)[0] === verb);
        if (option) return { item, option };
    }
    return null;
}
/** What else the way of a quest step asked for (a knife for a web), not carried: a step to get it, or null. A fare is fareStep's. */
function wayItem(step, life, { count, itemId }) {
    if (!/^qh-(npc|loc|walk|use|take)$/.test(step?.do ?? "")) return null;
    for (const e of Object.values(life?.travelItems ?? {})) {
        const id = /^coins$/i.test(e.name) || count(e.name) >= (e.amount ?? 1) ? null : itemId(e.name);
        if (id != null) return { ...step, do: "qh-get", item: e.name, ids: [id], count: e.amount ?? 1, why: "needs " + e.name + " on the way for " + (step.questName ?? "the quest") };
    }
    return null;
}

module.exports = {
    PICKAXE, finisher, searchShelves, getCloser, lookAt, gotElsewhere, readTaken, toFireGround, getAgain, fillPouch, replant, orElse,
    bloomFor, orItself, scanWith, madeBy, usedBy, remake, mineFirst, baitAgain, madeItems, toClean, offToUse, makeReady, searchFirst,
    secondUse, useOnEach, stationSite, useStation, takeDrop, biteForRoom, biteBefore, groundItem, roomForGift, helperEntry, helperNeeds,
    playable, fitStyle, useOnLying, dropWeeds, dropWrong, failsAt, errandFails, WATCH_MOST, ROUNDS_MOST, questLogAfter, owedNow, questHeld,
    triesOf, wearable, toldToWear, armGrapple, dropSpares, disarmStep, lighten, foodAside, offToCombine, sipsAhead, sipsKept, toDrop,
    workStill, layMap, dropSurplus, wornWay, landNow, onCue, onPaper, useNeeded, catHunt, takeCargo, mendEgg, runedrawMove, playRunedraw,
    fillCan, runesOwed, menuTries, besideMark, anotherKind, carriedFor, wornWhile, neededHere, wornHere, wearsOf, fareStep, PURSE,
    purseFor, forQuest, bankless, coinStep, ownVerb, wayItem,
};
