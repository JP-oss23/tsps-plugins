"use strict";

// What a character has learned about places by going there: a ground spawn, a shop keeper, a fishing spot. Pure; times are ms.
// A place it has only heard about (from the Wiki) has no record. A failure is a temporary observation and expires:
//   recently-empty   failed last time, within RECENT: skip it for now
//   unreliable       failed UNRELIABLE_AFTER times and never worked: skip it for LONG, then try again
//   good             it has worked before: prefer it, and one failure only makes it recently-empty
//   heard            no record, or every bad memory has expired: worth trying
const RECENT = 30 * 60 * 1000, LONG = 6 * 60 * 60 * 1000, UNRELIABLE_AFTER = 3, KEEP = 60;

const key = (kind, x, y, what = "") => kind + ":" + x + "," + y + (what ? ":" + String(what).toLowerCase() : "");
// A 16x16 block it found no way into (no route, or only past a requirement): every site in it is out of reach, not only the one it tried
// (seen live: a bot chose the desert mine past Shantay Pass twice, two rocks a block apart, 13-20 s a search each).
const cutKey = (x, y) => key("cut", x >> 4, y >> 4);

function status(places, k, now) {
    const p = places?.[k];
    if (!p) return "heard";
    const failedLast = p.lastFail != null && (p.lastOk == null || p.lastFail > p.lastOk);
    if (!failedLast) return p.ok > 0 ? "good" : "heard";
    const since = now - p.lastFail;
    if (p.ok === 0 && p.fail >= UNRELIABLE_AFTER) return since < LONG ? "unreliable" : "heard";
    return since < RECENT ? "recently-empty" : p.ok > 0 ? "good" : "heard";
}

const avoid = (places, k, now) => ["recently-empty", "unreliable"].includes(status(places, k, now));
// Preferred order among usable places: those that worked, then ones only heard of.
const rank = (places, k, now) => status(places, k, now) === "good" ? 0 : 1;
// How many tiles further a place that worked before is worth walking than one it does not know: a player goes back to its usual spot
// when it is about as near, not across the map (seen live: Roofer at Ardougne walked to Lumbridge Swamp's net spots, which had
// worked once, past Catherby's, 285 s, and a grizzly bear killed it on the way).
const KNOWN_PULL = 60;
/** `list` nearest first by tiles from `here`, a known-good place counted KNOWN_PULL tiles nearer. `keyOf(item)`: its place key. */
function byDistanceAndMemory(list, keyOf, here, places, now) {
    const d = s => Math.abs(s.x - (here?.x ?? s.x)) + Math.abs(s.y - (here?.y ?? s.y)) + (rank(places, keyOf(s), now) ? KNOWN_PULL : 0);
    return [...list].sort((a, b) => d(a) - d(b));
}

// What it saw for itself and will not change soon (an open shop whose list has no such item): out for LONG at once, as UNRELIABLE_AFTER
// failures would make it (seen live: LpAlkh 2060 walked to the same Shop keeper for a Steel axe, then an Iron axe, every 30 minutes).
const never = (places, k, now) => { const p = { ok: 0, fail: 0, ...(places?.[k] ?? {}) }; return note({ ...(places ?? {}), [k]: { ...p, ok: 0, lastOk: null, fail: Math.max(p.fail, UNRELIABLE_AFTER - 1) } }, k, false, now); };
// Record one visit. Returns a new object (the note is saved as JSON), trimmed to the most recently touched places.
function note(places, k, worked, now) {
    const p = { ok: 0, fail: 0, ...(places?.[k] ?? {}) };
    // `streak`: failures in a row since it last worked (a place that once worked is never "unreliable", so waits need their own limit).
    if (worked) { p.ok += 1; p.lastOk = now; p.streak = 0; } else { p.fail += 1; p.lastFail = now; p.streak = (p.streak ?? 0) + 1; }
    const all = { ...(places ?? {}), [k]: p };
    const touched = e => Math.max(e[1].lastOk ?? 0, e[1].lastFail ?? 0);
    return Object.fromEntries(Object.entries(all).sort((a, b) => touched(b) - touched(a)).slice(0, KEEP));
}

// Notes written before places existed kept a plain list of empty spawn tiles: each becomes one failure, seen now.
function migrate(life, now) {
    let places = life?.places ?? {};
    for (const t of life?.noSpawn ?? []) if (!places[key("spawn", t.x, t.y)]) places = note(places, key("spawn", t.x, t.y), false, now);
    return places;
}

// Failures in a row since it last worked (older notes without the field count as one).
const streak = (places, k) => places?.[k]?.streak ?? (places?.[k]?.lastFail != null && (places[k].lastOk == null || places[k].lastFail > places[k].lastOk) ? 1 : 0);

// A requirement on the way (a 66 Agility stepping stone, a quest's gate) is not an empty mine: it holds every site past it, so the
// 32x32 cell it was found from is noted unreliable at once (avoided for LONG), and a site in that cell or any cell next to it is out
// (seen live: Stress 1 chose tin past the Jump-to Stepping stone south of Al Kharid again and again, 12 failed route searches,
// each a block away from the last).
const gateKey = (x, y) => key("gate", x >> 5, y >> 5);
function gate(places, x, y, now) {
    const k = gateKey(x, y);
    const p = { ok: 0, fail: 0, ...(places?.[k] ?? {}) };
    return note({ ...(places ?? {}), [k]: { ...p, fail: Math.max(p.fail, UNRELIABLE_AFTER - 1), lastOk: null } }, k, false, now);
}
function gatedNear(places, x, y, now) {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (avoid(places, key("gate", (x >> 5) + dx, (y >> 5) + dy), now)) return true;
    return false;
}
// A walk that failed past a requirement says so ("failed: The way to (x, y, z) needs: Grapple Broken Raft (...)"): the place's block is
// cut off and its cell gated at once, with no second search. `{ places, needs }`, or null for any other walk.
function walkNeeds(places, walk, area, now) {
    const m = /^failed: The way to .* needs: (.*)$/.exec(String(walk ?? ""));
    if (!m || !area) return null;
    return { places: note(gate(places, area.x, area.y, now), cutKey(area.x, area.y), false, now), needs: m[1].slice(0, 160) };
}
// "No route" to a place far from where it stands (the planner ran out of search, or a river it cannot cross): the block is cut off and its
// cell gated, as past a requirement; the search is not trusted to say why. `{ places, cut }`, or null for a slow walk or one that got near.
function noWay(places, walk, area, here, now) {
    if (!area || !here || !/^failed: No route from /.test(String(walk ?? ""))) return null;
    if ((area.z ?? 0) === (here.z ?? 0) && Math.max(Math.abs(area.x - here.x), Math.abs(area.y - here.y)) <= 20) return null;
    return { places: note(gate(places, area.x, area.y, now), cutKey(area.x, area.y), false, now), cut: "no-route" };
}
// A requirement on the way that is only items ("Go-through Shantay pass (items SHANTAY_PASS=1|UNLOCK_DESERT_ELITE=1)"): what to carry,
// `[{ name, amount }]` (a group name read as the item's: SHANTAY_PASS -> "Shantay pass"; an UNLOCK_ alternative is not an item), or null
// when anything else is asked (a level, a quest) or more than one item (a crossbow and a grapple are gear, not a toll). A player buys
// the pass and goes through; it does not give the desert up.
/**
 * A failed walk as the step reports it. A refusal that names requirements ("The way to ... needs: A (...); B (...)") is kept whole:
 * cut at 80 characters, a boat fare with a grapple and a grove's doors behind it read as the fare alone, a toll to pay, and the next
 * tree in the same grove was chosen (seen live: LpAlkh 3661 at Port Sarim, teak, 283 s a cycle). Anything else is a short line.
 */
const walkFailure = message => "failed: " + (/ needs: /.test(String(message ?? "")) ? String(message).slice(0, 800) : String(message ?? "").slice(0, 80));
/**
 * The refusals of one step: a walk refused for requirements answers every further walk into the same 64x64 region at once (the gate
 * is on the way to all of it), instead of the SDK's walk planning the same refusal again for each tile (30-48 s each, live).
 */
function gatedWalks() {
    const seen = new Map(), key = t => (t.x >> 6) + "," + (t.y >> 6) + "," + (t.z ?? 0);
    return { known: tile => seen.get(key(tile)) ?? null, note: (tile, walk) => { if (/ needs: /.test(String(walk ?? ""))) seen.set(key(tile), walk); return walk; }, forget: () => seen.clear() };
}
const ANY_OF = { SLASH: "Knife", AXE: "Bronze axe", PICKAXE: "Bronze pickaxe" }; // a group that is no item's name: the plain one of it, for sale anywhere
function itemNeeds(text) {
    // "(items COINS=30 (in bank))": the planner's note on where it is says nothing about what is needed.
    const groups = [...String(text ?? "").replace(/ \(in bank\)/g, "").matchAll(/\(([^()]*)\)/g)].map(m => m[1].split(/,\s*/).filter(Boolean));
    if (!groups.length) return null;
    const banked = (String(text).match(/ \(in bank\)/g) ?? []).length === groups.length;
    const out = [], all = groups.flat(), others = all.filter(e => !/\bUNLOCK_CANOE/.test(e)); // a canoe is a shorter way: with something else to bring, that is brought
    for (const entry of others.length ? others : all) {
        const m = /^items (.+)$/.exec(entry.trim());
        if (!m) return null;
        const option = m[1].split("|").map(o => o.split("=")).find(([n, q]) => !/^(?:UNLOCK|WORN)_/.test(n) && /^[A-Z][A-Z0-9_]*$/.test(n) && Number(q) > 0);
        if (!option) return null;
        const name = ANY_OF[option[0]] ?? option[0].charAt(0) + option[0].slice(1).toLowerCase().replace(/_/g, " ");
        if (!out.some(o => o.name === name)) out.push({ name, amount: Number(option[1]) });
    }
    // Several that are all in its bank: the fare among them is what it brings; the way found with it may not need the rest.
    return out.length === 1 ? out : (banked && out.filter(o => o.name === "Coins").length ? out.filter(o => o.name === "Coins") : null);
}
/**
 * What a quest step's refused way takes: itemNeeds, else the one item a crossing on it asks for beside gates that ask for something else
 * (Trollheim's rocks and their boots beside a gap that opens from within): with it the planner may find a way round those.
 */
function questWayItems(text) {
    const whole = itemNeeds(text);
    if (whole) return whole;
    const items = String(text ?? "").split(/; /).flatMap(part => itemNeeds(part) ?? []);
    return new Set(items.map(i => i.name)).size === 1 ? [items[0]] : null;
}
// What the game told it a trip needs (TSPS DesertHeat: "You should get a waterskin for any travelling in the desert.", "You start dying of
// thirst while you're in the desert."): a few full waterskins, as a player reads the warning and buys them.
const TRIP_MESSAGES = [{ re: /get a waterskin|dying of thirst/i, item: { name: "Waterskin(4)", amount: 3 } }];
const tripNeeds = messages => TRIP_MESSAGES.filter(t => (messages ?? []).some(m => t.re.test(String(m?.text ?? m ?? "")))).map(t => ({ ...t.item }));
const DOOR_ROUND = 8; // a thing this close may be in a room whose door is round the corner
const closeBy = (from, to) => Boolean(from && to) && (from.z ?? 0) === (to.z ?? 0) && Math.hypot(to.x - from.x, to.y - from.y) <= DOOR_ROUND;
const MAZE_ACROSS = 30; // with no route planned at all, a target this far off is in the same maze: its doors are tried
const isDoor = l => /^(?:[\w'-]+ ){0,2}(?:door|gate|wall)$/i.test(l.name ?? "") && (l.options ?? l.actions ?? []).some(o => /^open$/i.test(o));
/**
 * In a maze (no route, the goal within MAZE_ACROSS): the untried door nearest `to` of those `reach(door)` says can be clicked from here;
 * with none, the untried one nearest the player, as the rule refuses doors that do open (Ernest the Chicken's, seen live).
 */
function mazeDoor(locs, from, to, tried, reach = () => true) {
    if (!to || (from.z ?? 0) !== (to.z ?? 0) || Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) > MAZE_ACROSS) return null;
    const far = l => Math.hypot(l.x - to.x, l.y - to.y);
    const near = l => Math.hypot(l.x - from.x, l.y - from.y);
    const doors = locs.filter(l => (l.z ?? 0) === (from.z ?? 0) && isDoor(l) && !tried.has(l.x + "," + l.y + "," + (l.z ?? 0)));
    return doors.sort((a, b) => far(a) - far(b)).find(reach) ?? doors.sort((a, b) => near(a) - near(b))[0] ?? null;
}
function blockingDoor(locs, from, to, tried, { maze = false } = {}) {
    if (!to || (from.z ?? 0) !== (to.z ?? 0)) return null;
    const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy);
    if (!len) return null;
    const doors = locs.filter(l => (l.z ?? 0) === (from.z ?? 0) && isDoor(l));
    const fresh = l => !tried.has(l.x + "," + l.y + "," + (l.z ?? 0));
    const far = (l, p) => Math.hypot(l.x - p.x, l.y - p.y);
    const ahead = doors.filter(l => {
        const x = l.x - from.x, y = l.y - from.y, along = x * dx + y * dy;
        return along >= 0 && along <= len * len && Math.abs(x * dy - y * dx) <= len;
    });
    if (ahead.length) return ahead.filter(fresh).sort((a, b) => far(a, from) - far(b, from))[0] ?? null;
    // None in line: the shortest way round by one (seen live: Sea Slug's cabin, 176 times "I can't reach that!" beside its wall).
    return (len <= (maze ? MAZE_ACROSS : DOOR_ROUND) ? doors.filter(fresh).sort((a, b) => far(a, from) + far(a, to) - far(b, from) - far(b, to))[0] : null) ?? null;
}

// Options that take a player across something the route planner does not know as a way (a gangplank, rubble, a crumbled wall), as a
// player tries what lies between them and where they are going. Never up or down: those are other floors' (Questing.otherFloor).
const ACROSS = /^(climb|jump|step|walk|squeeze|crawl|go|pass)[- ](over|across|through|past|under)$|^(cross|squeeze|jump|crawl|pass)$|^swing[- ](on|across|over)$/i;
// A wall that is pushed or knocked at is a door in disguise (the room over Black Knights' Fortress's cauldron, the Carnilleans' hidden
// room, seen live); a boulder is not a way.
const crosses = (l, o) => ACROSS.test(o ?? "") || (/^(push|knock-at)$/i.test(o ?? "") && /\bwall\b/i.test(l?.name ?? ""));
const lower = s => String(s ?? "").toLowerCase();
const ROUND = 6; // tiles further from the target than the player an obstacle may lie: the way in may be on the building's other side
/**
 * Whether a walk left it shut in where it stands: no route at all, or only one that its own quest opens once it is done ("needs: Climb
 * Crumbling wall (quest Watchtower)", the ledge past Gu'Tanoth's gap).
 */
const shutOff = (walk, quest) => /^failed: No route/.test(String(walk ?? "")) || Boolean(quest && / needs: /.test(String(walk ?? "")) && lower(walk).includes("(quest " + lower(quest) + ")"));
/** The nearest untried obstacle in view that does not lead away from the target (`back`: or that does, the way it came); null when there is none. */
function obstacle(locs, from, to, tried, { back = false } = {}) {
    if (!to) return null;
    const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), whole = far(from, to);
    const plain = l => (l.options ?? []).some(o => crosses(l, o)), climb = closeBy(from, to); // "Climb" alone: tried last, for what is a few tiles off
    return locs.filter(l => (l.z ?? 0) === (from.z ?? 0) && (plain(l) || (climb && (l.options ?? []).some(o => CLIMB.test(o ?? "")))) && !tried.has(l.x + "," + l.y + "," + (l.z ?? 0)) && (back || far(l, to) <= whole + ROUND))
        .sort((a, b) => plain(b) - plain(a) || far(a, from) - far(b, from))[0] ?? null;
}
const CLIMB = /^climb$/i;
/** Where a walk was going when something on its planned way stopped it (the SDK's "Stuck at (..) walking to (..)"), else null. */
function stuckAt(walk) {
    const m = /^failed: Stuck at .* walking to \((\d+), (\d+), (\d+)\)/.exec(String(walk ?? ""));
    return m ? { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) } : null;
}
// What can be cleared off a way: a boulder or fallen rock, mined or pushed. Ore ("Iron rocks") is not in the way.
const clearOption = l => (/^(?:boulder|rockfall|rubble|blockage|rockslide)$/i.test(l?.name ?? "") && (l.options ?? []).find(o => /^(?:mine|push|clear)$/i.test(o ?? ""))) || null;
/** The nearest untried one of those that lies ahead, between the player and `to`; null when there is none. */
function inTheWay(locs, from, to, tried) {
    const dx = to.x - from.x, dy = to.y - from.y, far = l => Math.hypot(l.x - from.x, l.y - from.y);
    return locs.filter(l => (l.z ?? 0) === (from.z ?? 0) && clearOption(l) && (l.x - from.x) * dx + (l.y - from.y) * dy > 0 && !tried.has(l.x + "," + l.y + "," + (l.z ?? 0)))
        .sort((a, b) => far(a) - far(b))[0] ?? null;
}
const acrossOption = l => (l?.options ?? []).find(o => crosses(l, o)) ?? (l?.options ?? []).find(o => CLIMB.test(o ?? "")) ?? null;

function guildDenial(messages, since) {
    for (const m of messages) {
        if (m.type !== "typed" || m.from || !(m.serial > since)) continue;
        const match = /^Ranging Guild Doorman\|.*must be a level (\d+) ranger to enter/i.exec(m.text);
        if (match) return Number(match[1]);
    }
    return 0;
}
const guildKey = at => "guild:" + [at.x, at.y, at.z ?? 0].join(",");
function shopAllowed(places, at, sdk) {
    const need = places[guildKey(at)]?.ranged;
    return !need || (sdk.client.read.getSkills().find(s => /^ranged$/i.test(s.name))?.level ?? 0) >= need;
}

// A dangerous crossing blocks this approach for five minutes, not the destination from every direction.
function crossing(from, to) {
    const cell = (t, shift) => [t.x >> shift, t.y >> shift, t.z ?? 0].join(",");
    return "crossing:" + cell(from, 5) + ">" + cell(to, 3);
}
function unsafeApproach(places, from, to, now) {
    const last = places?.[crossing(from, to)]?.lastFail;
    return last != null && now - last < 300000;
}

// The keeper itself, whatever is bought or sold: not there when the shop was asked to open, so no other item sends it back to the empty
// tile for a while (seen live: "No /Sarah/i to trade with nearby" for hours, a new item each time). Seen again: forgotten.
const keeperKey = (keeper, at) => key("keeper", at.x, at.y, keeper);
// The way to it needs what this account does not have (a quest, a level): shut for whatever it wants there next, too.
function keeperPast(places, keeper, at, walk, now) {
    const needs = /^failed: The way to .* needs: (.*)$/.exec(String(walk ?? ""))?.[1];
    return !needs || itemNeeds(needs) ? places : note(places, keeperKey(keeper, at), false, now);
}
function keeperSeen(places, keeper, at, opened, now) {
    const k = keeperKey(keeper, at);
    if (/^No .* to trade with nearby/i.test(String(opened?.message ?? ""))) return note(places, k, false, now);
    if (!opened?.success || !places?.[k]) return places;
    const { [k]: _, ...rest } = places;
    return rest;
}

module.exports = { keeperPast, noWay, stuckAt, clearOption, inTheWay, shutOff, closeBy, obstacle, acrossOption, keeperKey, keeperSeen, crossing, unsafeApproach, blockingDoor, mazeDoor, MAZE_ACROSS, guildDenial, guildKey, shopAllowed, walkFailure, gatedWalks, itemNeeds, questWayItems, tripNeeds, TRIP_MESSAGES, never, walkNeeds, streak, RECENT, LONG, UNRELIABLE_AFTER, KNOWN_PULL, key, cutKey, gateKey, gate, gatedNear, status, avoid, rank, byDistanceAndMemory, note, migrate };
