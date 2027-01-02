// Awareness of its surroundings (the owner's rule, 2026-12-17): every account, at all times, notices when something attacks it while it
// is doing something else (skilling, walking, an errand), decides as a player would (fight back when it is clearly stronger and healthy,
// else leave), and remembers where it happened so it works somewhere else next time, for longer each time it happens again (Places
// streak). Pure; the player entry reads the client scene (NPCs in view: who they target, their combat level, its own hitpoints).

const { bagItems } = require("./Bag.LivingPlayer");
const lower = s => String(s ?? "").toLowerCase();
const AREA = 8;

/** The NPCs in view that are attacking it: they target its index and offer Attack (a guard talking to it is not a threat). */
function threats({ npcs = [], me = {} }) {
    if (me.index == null) return [];
    return npcs.filter(n => n.interactingIndex === me.index && (n.options ?? []).some(o => /^attack$/i.test(o)) && (n.hitpoints ?? 1) > 0);
}

/**
 * What to do about an attacker while busy with `doing`: "ignore" (it is fighting already, or nothing attacks it), "fight" (clearly
 * stronger and healthy, and the account fights) or "flee". `level` its combat level, `hp` its hitpoints as a fraction, `rules` the
 * account policy (combat allowed, flee when attacked for a hardcore account), `persona.bravery` 0-100 nudges the margin.
 */
// Steps that must happen where they are (a quest NPC, a quest's loc): leaving only brings it back to the same attacker, so an even
// match is fought (seen live: a bot, combat 7, left Kaqemeex's stone circle each time a level-7 Dark wizard attacked).
const MUST_BE_HERE = new Set(["talk", "use-on-loc"]);
// An errand is over in a few clicks: healthy, it finishes them beside anything not far too strong (seen live, 120 new accounts: 20
// walked eight minutes to Nurmof and turned back for a level-6 Giant rat before they clicked Trade; 17 left the bank's booth).
const ERRAND = new Set(["buy", "sell", "browse", "bank", "withdraw"]);
// What the wiki says hits for one (`maxHit`, sdk.data.db.monsters: a Mugger, a Highwayman, a level-6 Giant rat) is no danger either, up to
// a level it can kill in fair time (seen live: new accounts left their rocks to such 50 times in half an hour).
const WEAK_LEVEL = 10;
const VERMIN = 3; // combat level, a new character's own: a Giant rat of Lumbridge hits for one, and nobody walks off for it
/** Whether what it was leaving is far behind (`from`, where it met it) and nothing else is on it (`threats`): the step goes on. */
const BEHIND = 30;
const leftBehind = (from, here, threats = []) => Boolean(from && here) && !threats.length && Math.max(Math.abs(from.x - here.x), Math.abs(from.y - here.y)) >= BEHIND;
/** Whether `here` is at the counter of `bank`, the one it walked to: on its floor, a few tiles off. */
const atCounter = (here, bank) => Boolean(here && bank) && (here.z ?? 0) === (bank.z ?? 0) && Math.max(Math.abs(here.x - bank.x), Math.abs(here.y - bank.y)) <= 3;
/** Hits of its hardest a talk, or a quest's click on a thing, may still take: it is over long before. */
const TALK_HITS = 4;
/** Whether `at` is in a copy of a place (x 6400 and beyond), which no walk leaves. */
const inCopy = at => (at?.x ?? 0) >= COPY_X;
function respond({ attacker, level = 3, hp = 1, hitpoints = null, rules = {}, persona = {}, doing = null, food = 0, atBank = false, own = false, shut = false }) {
    if (!attacker || doing === "fight") return "ignore";
    if (rules.fleeWhenAttacked) return "flee";
    // The fight its quest asks for (`own`, Questing.ownFight): it eats and fights on; leaving starts it over (seen live: level 126s left the
    // Kendal, level 70, each time they were under half their hitpoints).
    if (own && rules.combat !== false) return hp >= (food > 0 ? 0.2 : 0.3) ? "ignore" : "flee";
    // At its own gravestone one click (Loot) takes its items back: with half its hitpoints it stays for that click (seen live:
    // a bot walked back to its grave by the Al Kharid scorpions and left again without looting). It leaves once the step ends.
    if (doing === "recover" && hp >= 0.5) return "ignore";
    // Where it must be (a quest's loc or NPC) with food in the bag, it eats and finishes the clicks: leaving brings it back to the same
    // monster (seen live: a bot at the Cauldron of Thunder, a Skeleton). With little health left it still goes.
    if (MUST_BE_HERE.has(doing) && food > 0 && hp >= 0.3) return "ignore";
    if ((MUST_BE_HERE.has(doing) || /^qh-(?:loc|use|take)$/.test(doing ?? "")) && attacker.maxHit > 0 && hitpoints >= TALK_HITS * attacker.maxHit) return "ignore";
    // In a copy of a place (`shut`, inCopy) no route leads away: with food it finishes the quest's click, as at a loc it must be at (live
    // 2026-12-26: Dragon Slayer II's crypts, a level 132 Skeleton by the stairs down, 19 sharks in the bag).
    if (shut && /^qh-(?:loc|use|take)$/.test(doing ?? "") && food > 0 && hp >= 0.3) return "ignore";
    const theirs = attacker.combatLevel || 1;
    if (ERRAND.has(doing) && hp >= 0.5 && !tooStrong(theirs, level)) return "ignore";
    // At the bank's counter (`atBank`, atCounter) one click opens it, and what heals it is in there: it leaves only nearly dead, or hurt
    // by something far too strong (seen live: 40 of 120 new accounts' withdrawals ended there, "leaving: Giant bat").
    if (atBank && (doing === "bank" || doing === "withdraw") && hp >= (tooStrong(theirs, level) ? 0.5 : 0.25)) return "ignore";
    if (rules.combat === false) return "flee";
    if ((theirs <= VERMIN || attacker.maxHit === 1 && theirs <= WEAK_LEVEL) && level >= VERMIN && hp >= 0.5) return "fight";
    // The margin it wants over the attacker: none when brave, 2 levels, 5 when timid; but never more than a share of the attacker's own
    // level (40%, all of it when timid), so a low-level skiller still swats a level-2 spider (seen live: a bot left the
    // Lumbridge furnace for one, twice) while the margins at higher levels stay as they were.
    const bravery = persona.bravery ?? 50, share = bravery >= 70 ? 0 : bravery <= 30 ? 1 : 0.4;
    // With food in the bag it came prepared: only what is far too strong drives off anyone but a timid one.
    if (food > 0 && hp >= 0.5 && bravery > 30 && !tooStrong(theirs, level)) return "fight";
    const margin = Math.max(0, Math.min(bravery >= 70 ? 0 : bravery <= 30 ? 5 : 2, Math.round(share * theirs)) - (MUST_BE_HERE.has(doing) ? 2 : 0));
    return hp >= 0.5 && level >= theirs + margin ? "fight" : "flee";
}

/**
 * In a fight, a monster other than its target attacking it (a giant rat while it hunts frogs): the strongest such attacker and what to
 * do about it. "fight": it turns on it, as a player does (it came prepared: with food in the bag being hurt is no reason to leave, the
 * fight loop eats); "flee": it cannot beat it. Null when only its own target is on it. `isTarget(npc)`: one of the monsters it came for.
 */
function intruder({ attackers = [], isTarget = () => false, level = 3, hp = 1, rules = {}, persona = {}, food = 0 } = {}) {
    const npc = attackers.filter(a => !isTarget(a)).sort((a, b) => (b.combatLevel ?? 1) - (a.combatLevel ?? 1))[0];
    if (!npc) return null;
    const answer = respond({ attacker: npc, level, hp: food > 0 ? Math.max(hp, 0.5) : hp, rules, persona, doing: null });
    return { npc, do: answer === "fight" ? "fight" : "flee" };
}

/**
 * Seen before it attacks (owner 2026-12-21: "they can see their screens"): the nearest monster in view, within `reach` tiles, that the
 * wiki calls aggressive (`aggressive(npc)`, sdk.data.db.monsters), still aggressive to its level (the game's rule: a monster ignores a
 * player above twice its combat level) and that it would not fight (Danger.respond). Null when none, or when one already targets it
 * (that is threats()). A player walks off from a level-26 Giant rat it sees coming rather than wait to be hit.
 */
const LOOM_REACH = 6;
function looming({ npcs = [], me = {}, level = 3, hp = 1, rules = {}, persona = {}, doing = null, food = 0, atBank = false, aggressive = () => false, hitOf = () => null, own = () => false, reach = LOOM_REACH } = {}) {
    if (me.x == null) return null;
    const dist = n => Math.max(Math.abs(n.x - me.x), Math.abs(n.y - me.y));
    return npcs.filter(n => n.x != null && n.interactingIndex !== me.index && (n.options ?? []).some(o => /^attack$/i.test(o)) && (n.hitpoints ?? 1) > 0
        && (n.combatLevel ?? 0) > 0 && level <= 2 * n.combatLevel && dist(n) <= reach && aggressive(n)
        && respond({ attacker: { ...n, maxHit: hitOf(n) }, level, hp, hitpoints: me.hitpoints ?? null, rules, persona, doing, food, atBank, own: own(n), shut: inCopy(me) }) === "flee")
        .sort((a, b) => dist(a) - dist(b))[0] ?? null;
}

/** The key of the area it was attacked in (8x8 tiles), for Places: avoided like a spot that failed. */
const areaKey = (at, Places) => Places.key("danger", Math.floor(at.x / AREA) * AREA, Math.floor(at.y / AREA) * AREA);

/** Attacked lately in the area of `at` or one next to it (a 24x24 window): a monster that chased it off one tree roams to the next
 *  (seen live: a bot left a Giant spider at the Lumbridge oaks four times, each time for the oak one area over). */
const dangerNear = (places, at, Places, now) => [-AREA, 0, AREA].some(dx => [-AREA, 0, AREA].some(dy => Places.avoid(places, areaKey({ x: at.x + dx, y: at.y + dy }, Places), now)));

/** A safe tile to walk to: away from the attacker, `far` tiles on, on the same floor. The caller prefers a bank when one is near. */
/** Whether `tile` is within `reach` tiles of the attacker (a caster reaches about ten; a bank that close is no refuge from it). */
const inReachOf = (tile, attacker, reach = 12) => attacker?.x != null && Math.max(Math.abs(tile.x - attacker.x), Math.abs(tile.y - attacker.y)) <= reach;

function awayFrom(here, attacker, far = 15) {
    const dx = Math.sign(here.x - (attacker?.x ?? here.x)) || 1, dy = Math.sign(here.y - (attacker?.y ?? here.y));
    return { x: here.x + dx * far, y: here.y + dy * far, z: here.z ?? 0 };
}

/**
 * Where to run from an attacker, best first: straight away from it, then the two ways half aside, then the two at right angles (a player
 * runs whichever way is open). `far` tiles out. Pure.
 */
function escapes(here, attacker, far = 15) {
    const ax = Math.sign(here.x - (attacker?.x ?? here.x)), ay = Math.sign(here.y - (attacker?.y ?? here.y));
    const [dx, dy] = ax || ay ? [ax, ay] : [1, 0];
    const turns = [[dx, dy], [Math.sign(dx - dy), Math.sign(dx + dy)], [Math.sign(dx + dy), Math.sign(dy - dx)], [-dy, dx], [dy, -dx]];
    const seen = new Set();
    return turns.filter(([x, y]) => (x || y) && !seen.has(x + "," + y) && seen.add(x + "," + y)).map(([x, y]) => ({ x: here.x + x * far, y: here.y + y * far, z: here.z ?? 0 }));
}

/** Ground it can stand on, joined tile by tile to where it is, within `far` tiles: the farthest from the attacker first, each well apart. */
function refuges({ here, attacker, blocked, far = 20, most = 3, apart = 6 }) {
    const key = t => t.x + "," + t.y, seen = new Set([key(here)]), open = [{ x: here.x, y: here.y, z: here.z ?? 0 }];
    for (let i = 0; i < open.length; i++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const t = { ...open[i], x: open[i].x + dx, y: open[i].y + dy };
        if (Math.max(Math.abs(t.x - here.x), Math.abs(t.y - here.y)) > far || seen.has(key(t))) continue;
        seen.add(key(t));
        if (!blocked(t)) open.push(t);
    }
    const off = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), picked = [];
    for (const t of open.slice(1).sort((a, b) => off(b, attacker) - off(a, attacker))) {
        if (picked.length < most && off(t, attacker) > off(here, attacker) && picked.every(p => off(p, t) >= apart)) picked.push(t);
    }
    return picked;
}
/** Runs to `first`; with no way there, to the refuges in turn. The answer of the last walk (seen live: cornered for ever on a bridge). */
async function runFrom({ first, here, attacker, blocked, walk }) {
    const lost = said => /^failed: No route/.test(String(said));
    let said = await walk(first);
    if (attacker && lost(said)) for (const t of refuges({ here, attacker, blocked })) { said = await walk(t); if (!lost(said)) break; }
    return said;
}

/**
 * Whether the game told it that it died, from the chat lines since the step began: "Oh dear, you are dead!" and, where items stay
 * behind, "... held in a gravestone, near where you died." (TSPS respawns it at once, without Death's Office; seen live).
 * `kept`: a gravestone holds its items; `merged`: the one that stood already.
 */
function died(messages = []) {
    const texts = messages.map(m => String(m?.text ?? m ?? ""));
    const dead = texts.some(t => /oh dear, you are dead/i.test(t));
    const merged = texts.some(t => /added to your previous gravestone/i.test(t));
    return dead ? { kept: merged || texts.some(t => /held in a gravestone/i.test(t)), ...(merged ? { merged } : {}) } : null;
}

/** Dead, waits up to eight ticks for the line that tells of the gravestone (TSPS sends it later than "Oh dear, you are dead!"). */
async function graveSaid(sdk, said) {
    for (let t = 0; t < 8 && died(said())?.kept === false; t++) await sdk.client.actions.waitForTicks(1);
}

/** One line for the journal and the log: what attacked it, where, and what it did. */
const describe = (attacker, at, did) => (attacker?.name ?? "something") + (attacker?.combatLevel ? " (level " + attacker.combatLevel + ")" : "") + (attacker?.seen ? " came near it at " : " attacked it at ") + at.x + "," + at.y + ": " + did;

/** Whatever killed it is far stronger (more than 5 combat levels above): going back means dying again. Unknown is not too strong. */
const tooStrong = (killerLevel, level) => killerLevel > 0 && killerLevel > level + 5;

/**
 * What killed it: the last attacker, when it was met near where it died; else something far stronger that lives there by the map
 * (`hunted`: World.hunted), its level the least that is too strong; else null, unknown.
 */
const KILLER_REACH = 20;
function killerOf(last, died, { hunted = () => false, level = 3 } = {}) {
    if (last && (!last.at || !died || Math.max(Math.abs(last.at.x - died.x), Math.abs(last.at.y - died.y)) <= KILLER_REACH)) return { name: last.name ?? null, level: last.level ?? null };
    return died && hunted(died, level, 10, level + 6) ? { name: null, level: level + 6 } : null;
}

/**
 * The first tile of a way that runs a long stretch (DEADLY_TILES) beside monsters that attack on sight and are far above its level
 * (DEADLY_ABOVE), or null. One monster by the road is run past; White Wolf Mountain at level 3 is not walked over.
 */
const DEADLY_ABOVE = 15, DEADLY_TILES = 16, DEADLY_NEAR = 5;
function deadlyWay(tiles = [], { level = 3, hunted = () => false } = {}) {
    let first = null, n = 0;
    for (let i = 0; i < tiles.length; i += 4) {
        if (!hunted(tiles[i], level, DEADLY_NEAR, level + DEADLY_ABOVE)) continue;
        first ??= tiles[i];
        if ((n += 4) >= DEADLY_TILES) return first;
    }
    return null;
}

/**
 * Whether the way from `from` to `to` is looked over for `deadlyWay` before it sets off: a long one, and whatever is left of one after a
 * detour (`depth`), unless it stands among them already (walking out is always allowed).
 */
const LONG_WAY = 60, REST_OF_WAY = 10;
function checksWay(from, to, { depth = 0, level = 3, hunted = () => false } = {}) {
    const far = Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y));
    return depth ? far > REST_OF_WAY && !hunted(from, level, DEADLY_NEAR, level + DEADLY_ABOVE) : far > LONG_WAY;
}

// A gravestone stands 15 minutes (Wiki, Gravestone); a minute is left to reach it.
const GRAVE_MS = 14 * 60000;
const SHUT_MS = 3 * 60000; // no way to it, asked twice: it goes on meanwhile (the quest may open the way)
/** In Death's Office: out first. The grave it goes back to is the one noted when it died; only without one, where it last stood. */
const deathStep = life => ({ do: "recover", from: "death", grave: life?.grave ?? life?.lastAt ?? null });
/**
 * Back to a grave still standing before anything routine (banking, dropping, selling, the next activity): its things are lost otherwise.
 * Not while it flees or leaves Death's Office, not from inside a scene (`instance`), not where something far stronger killed it, and with
 * no free slot (`free`) the step that makes room goes first, or the stone could give nothing back.
 */
function graveFirst(step, grave, { now = Date.now(), level = 3, instance = false, free = 28 } = {}) {
    if (grave?.shut >= 2 && now - grave.askedAt < SHUT_MS) return step;
    if (!grave || now - grave.at >= GRAVE_MS || tooStrong(grave.killer, level) || instance) return step;
    if (["flee", "recover"].includes(step?.do) || (free <= 0 && ["bank", "drop", "sell"].includes(step?.do))) return step;
    return { do: "recover", from: "grave", tile: grave };
}
/**
 * The way into a quest's own copy of a place (x from COPY_X on): where it stood when a click moved it off. A scene that then moves it on from
 * where that click put it is the same way in. A death in the copy leaves the grave by it (TSPS: the scene's exit).
 */
const COPY_X = 6400, SAME_WAY = 40;
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
function doorAfter(life, step) {
    const door = life?.door ?? null, { stood, jumped } = step ?? {};
    if (!stood || !jumped || step.died) return door;
    if (door && (stood.x >= COPY_X || apart(stood, door.to) <= SAME_WAY)) return { ...door, to: { ...jumped } };
    return stood.x >= COPY_X ? door : { x: stood.x, y: stood.y, z: stood.z ?? 0, to: { ...jumped } };
}
/** Its own gravestone in view (nobody else is shown it), else the noted one. */
function graveInView(npcs = [], grave = null, now = Date.now()) {
    const it = npcs.find(n => /^grave$/i.test(n?.name ?? "") && (n.options ?? []).includes("Loot"));
    return it ? { x: it.x, y: it.y, z: it.z ?? 0, killer: null, at: grave?.at ?? now } : grave;
}
/** What it wore when it died and has not put on again (`wornLast`, noted by every step it lived through), as long as its stone may stand. */
function wearAfter(life, step, worn = [], now = Date.now()) {
    if (step.died) return life?.wornLast?.length ? { names: life.wornLast, at: now } : life?.wear ?? null;
    const names = (life?.wear?.names ?? []).filter(n => !worn.includes(n));
    return names.length && now - life.wear.at < GRAVE_MS ? { names, at: life.wear.at } : null;
}
/** Puts on what it wore when it died, as far as the bag has it: what it put on, or null. Not for a step that wants it without. */
async function wearAgain({ sdk, actions, wear, text = "" }) {
    const Words = require("./Words.LivingPlayer");
    if (!wear?.names?.length || Words.DISARM.test(text) || Words.takesOff(text, [{ id: 1, slot: 3, name: "weapon" }]).length) return null;
    const on = [];
    for (const name of wear.names) {
        if (!(bagItems(sdk) ?? []).some(i => i.name === name)) continue;
        await actions.equipItem(new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"));
        on.push(name);
    }
    return on.length ? on : null;
}
/**
 * Room for what its stone holds, with a full bag: with nothing on it puts on what it carries, else drops food, ten at most and never the last four.
 * There may be no bank to be had (a crypt), and what lies in the stone is worth more. How many places that freed.
 */
async function graveRoom({ sdk, actions }) {
    const bag = () => bagItems(sdk) ?? [], had = bag().length;
    if (had < 28) return 0;
    if (!(sdk.client.read.getEquipment?.() ?? []).length) for (const it of bag().filter(i => (i.options ?? []).some(o => /^(?:wear|wield)$/i.test(o ?? "")))) {
        await actions.equipItem(new RegExp("^" + it.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"));
        await sdk.client.actions.waitForTicks(1);
    }
    if (bag().length >= 28) await dropFood({ sdk, most: 10 });
    return had - bag().length;
}
/** Food dropped for the room, `most` pieces of it and never the last four. */
async function dropFood({ sdk, most = 1 }) {
    for (const it of (bagItems(sdk) ?? []).filter(i => (i.options ?? []).some(o => /^eat$/i.test(o ?? ""))).slice(4).slice(0, most)) { sdk.client.write.useItem(it.slot, "Drop"); await sdk.client.actions.waitForTicks(1); }
}
/** The grave after a step: a new death's, none once looted, gone or run out; Death's Office changes nothing about one it knows of. */
function graveAfter(life, step, now = Date.now()) {
    const grave = life?.grave ?? null;
    if (step.died && step.graveMerged && grave) return { ...grave, at: now };
    if (step.died && step.graveKept && step.died.x >= COPY_X) {
        // At the scene's exit (TSPS), most often in the place it copies (`diedOn`: where it fell, by the map); else by the way in.
        const spots = [step.diedOn?.x < COPY_X ? step.diedOn : null, life?.door].filter(Boolean).map(t => ({ x: t.x, y: t.y, z: t.z ?? 0 }));
        return spots.length ? { ...spots[0], killer: null, at: now, ...(spots[1] ? { or: spots[1] } : {}) } : null;
    }
    if (step.died && step.graveKept) return { ...step.died, killer: step.killer?.level ?? null, at: now };
    if (step.step?.do === "recover" && step.step.from === "death") return grave ?? (step.left && step.grave ? { ...step.grave, killer: null, at: now } : null);
    if (!grave || now - grave.at >= GRAVE_MS) return null;
    const lost = step.step?.do === "recover" && (step.graveDone ? step.graveSeen === false : /^failed: No route/.test(step.walk ?? ""));
    if (lost && grave.or) return { ...grave.or, killer: null, at: grave.at };
    if (step.graveDone) return null;
    return step.step?.do === "recover" && /^failed: No route/.test(step.walk ?? "") ? { ...grave, shut: (grave.shut ?? 0) + 1, askedAt: now } : grave;
}

// Where to stand to Loot a grave the game says it cannot reach: the free tiles beside it, sides first, then corners, nearest first.
// TSPS walks a Loot click from up to 7 tiles only with a clear line to the grave; from inside that box behind a fence it walks the
// player off to the box's edge, away from the grave, and says "I can't reach that!" (seen live: budx from 3253,3232 to the grave
// at 3252,3234 backed off to the fence; right beside the grave Loot worked).
function besideGrave(grave, here, blocked = () => false) {
    const z = grave.z ?? 0, d = t => Math.max(Math.abs(t.x - here.x), Math.abs(t.y - here.y));
    const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([dx, dy], i) => ({ x: grave.x + dx, y: grave.y + dy, z, side: i < 4 }));
    return around.filter(t => !blocked(t)).sort((a, b) => (b.side - a.side) || d(a) - d(b)).map(({ x, y, z }) => ({ x, y, z }));
}

// The monsters that attacked it or killed it, where and how strong, from what it saw (the attacker in view, the game's death message):
// a player's memory of "the spiders by the oaks", not the wiki's. `{ name, level, x, y, z, died, count, at }`, one per kind and area.
// An attack is remembered for 30 minutes, a death for 3 hours, longer each time it happens again (up to 4 times); then it is forgotten.
const FADE_ATTACKED = 30 * 60000, FADE_DIED = 3 * 60 * 60000, KEEP_DANGERS = 40;
const fresh = (d, now) => now - d.at < (d.died ? FADE_DIED : FADE_ATTACKED) * Math.min(4, d.count ?? 1);
function remember(list = [], { name = null, level = null, at = null, died = false, now = Date.now() } = {}) {
    if (!at || at.x == null) return (list ?? []).filter(d => fresh(d, now));
    const n = lower(name) || "something", z = at.z ?? 0;
    const old = (list ?? []).find(d => d.name === n && (d.z ?? 0) === z && Math.abs(d.x - at.x) <= AREA && Math.abs(d.y - at.y) <= AREA);
    const entry = { name: n, level: level ?? old?.level ?? null, x: at.x, y: at.y, z, died: Boolean(died || old?.died), count: (old?.count ?? 0) + 1, at: now };
    return [...(list ?? []).filter(d => d !== old && fresh(d, now)), entry].slice(-KEEP_DANGERS);
}

/** Whether the desert killed it, and nobody it saw: no place to keep away from, but water to bring. */
const diedOfThirst = (messages = [], killer = null) => !killer?.name && messages.some(m => /dying of thirst/i.test(String(m?.text ?? m ?? "")));

/** The memory after a step: its death (result.died, result.killer) or what it fled from (result.fled), added to what it remembered. */
const rememberAfter = (list, result = {}, now = Date.now()) => result?.died && result.thirst ? remember(list, { now }) : result?.died
    ? remember(list, { name: result.killer?.name, level: result.killer?.level, at: result.died, died: true, now })
    : result?.fled ? remember(list, { ...result.fled, now }) : remember(list, { now });

/**
 * The remembered dangers worth walking around for a character of combat `level`: where it died, and monsters it would not take on
 * (Danger.respond's margin: none when brave, more when timid); how far it keeps from each: 15 tiles (the owner's call), 20 where it died, 5 more when timid.
 */
function toAvoid(list = [], { level = 3, persona = {}, now = Date.now() } = {}) {
    const bravery = persona.bravery ?? 50, margin = bravery >= 70 ? 0 : bravery <= 30 ? 5 : 2;
    return (list ?? []).filter(d => fresh(d, now) && (d.died || !d.level || d.level + margin > level))
        .map(d => ({ ...d, radius: (d.died ? 20 : 15) + (bravery <= 30 ? 5 : 0) }));
}

/** Whether a remembered danger on the way stops the walk. Where it died it does not go again, unless a quest leads there: then only after
 *  QUEST_DEATHS deaths there, or when what is there is far too strong (Lost City: killed once by the Tree Spirit, the tree refused for good).
 *  What only came at it, and is not twice its level, a quest goes past: there may be no other way out (Scrambled!'s red dragons). */
const QUEST_DEATHS = 3;
function refuses(d, { level = 3, step = null } = {}) {
    if (d.mapped) return false;
    const quest = /^qh-/.test(step?.do ?? "");
    if (quest && !d.died && (d.level ?? 0) <= level * 2) return false;
    // A killer nobody saw is a guess (killedBy): one death to it says little of the place.
    if (quest && d.died && lower(d.name) === "something") return (d.count ?? 1) >= QUEST_DEATHS;
    return tooStrong(d.level ?? 0, level) || Boolean(d.died && !(quest && (d.count ?? 1) < QUEST_DEATHS));
}

/** The dangers without the foe a quest's fight step named, once the guide has moved on from it with the bot alive: it is beaten, and gone. */
function beaten(list, step, { qhMoved = false, died = false } = {}) {
    if (!list || !qhMoved || died || !step?.quest || !/^(?:defeat|kill|fight)\b/i.test(step.why ?? "")) return list;
    const said = lower(String(step.why).split(".")[0]);
    return list.filter(d => !lower(d.name).split(/[^a-z']+/).some(w => w.length > 3 && new RegExp("\\b" + w + "\\b").test(said)));
}

/** Packs the map shows (World.packs) as dangers to walk around before one ever attacked it; with no way around it goes through, as before. */
const mapped = (packs = []) => packs.map(p => ({ name: "a pack far above its level", x: p.x, y: p.y, z: p.z ?? 0, radius: 15, mapped: true }));

/** Whether any of `dangers` lies near the straight way from `from` to `to` (a cheap check before planning the route). */
const nearWay = (from, to, dangers) => dangers.some(d => (d.z ?? 0) === (to.z ?? 0) && d.x >= Math.min(from.x, to.x) - d.radius - 15
    && d.x <= Math.max(from.x, to.x) + d.radius + 15 && d.y >= Math.min(from.y, to.y) - d.radius - 15 && d.y <= Math.max(from.y, to.y) + d.radius + 15);

/** The first remembered danger a route's tiles pass within its radius of, or null. The last tiles (where it is going) count too. */
function onRoute(tiles = [], dangers = []) {
    for (const t of tiles) {
        const d = dangers.find(d => (d.z ?? 0) === (t.z ?? 0) && Math.max(Math.abs(t.x - d.x), Math.abs(t.y - d.y)) <= d.radius);
        if (d) return d;
    }
    return null;
}

/** Tiles to walk by around a danger, off to either side of the way from `from` to `to`, the shorter way round first. */
function detours(from, to, d) {
    const vx = to.x - from.x, vy = to.y - from.y, len = Math.hypot(vx, vy) || 1, off = d.radius + 6;
    const px = -vy / len, py = vx / len, z = to.z ?? 0;
    const way = t => Math.hypot(t.x - from.x, t.y - from.y) + Math.hypot(to.x - t.x, to.y - t.y);
    return [1, -1].map(side => ({ x: Math.round(d.x + side * px * off), y: Math.round(d.y + side * py * off), z })).sort((a, b) => way(a) - way(b));
}

module.exports = { beaten, inCopy, diedOfThirst, graveSaid, doorAfter, graveInView, graveRoom, dropFood, wearAfter, wearAgain, checksWay, runFrom, mapped, leftBehind, atCounter, refuses, killerOf, deadlyWay, GRAVE_MS, deathStep, graveFirst, graveAfter, looming, LOOM_REACH, intruder, escapes, died, tooStrong, besideGrave, MUST_BE_HERE, threats, respond, areaKey, dangerNear, awayFrom, inReachOf, describe, AREA, lower,
    remember, rememberAfter, toAvoid, nearWay, onRoute, detours };
