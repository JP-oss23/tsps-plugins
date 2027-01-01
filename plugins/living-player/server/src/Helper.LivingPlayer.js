"use strict";

// Any quest, played from Quest Helper's step as a player plays it (owner, 2026-12-20: "the majority of players use quest helper").
// The client's Quest Helper panel (sdk actions.questHelper, read from the packets the client is sent) says what to do now: a step's
// kind (NpcStep, ObjectStep, ItemStep, a tile), its text, its targets (ids and the tile to go to), its requirements and the dialogue
// choices to pick. This turns one step into one Living Player step; the executor walks there and clicks, then asks again.
// Pure: the plugin asks the helper and runs the step. A step it cannot play yet is an idle with the reason, so the gaps can be listed.

const Enchanted = require("./Symbol.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const { VERBS, optionFor } = Words;

const lower = s => String(s ?? "").toLowerCase();
const clean = s => String(s ?? "").replace(/<[^>]*>/g, "").trim();

/** The step's class from its id ("com.questhelper.steps.NpcStep:f1c8add3" -> "NpcStep"). */
// The chat menu every "Select an option" is drawn in (its interface group).
const CHAT_MENU = 219;
const kindOf = step => String(step?.id ?? "").split(":")[0].split(".").pop();

/** The helper's key for a quest: the catalogue's own key, or the quest whose name matches (keys differ: cooks_assistant, quests/cooks-assistant). */
// One index per catalog list (the chooser asks for every quest on every decision: 2.6% of all CPU at 100 bots, 21 Dec). The first
// entry wins in each map, as the old linear find did.
const norm = s => lower(s).replace(/[^a-z0-9]/g, "");
const indexes = new WeakMap();
function indexOf(catalog) {
    let ix = indexes.get(catalog);
    if (ix) return ix;
    ix = { exact: new Map(), key: new Map(), name: new Map() };
    const first = (map, k, v) => { if (!map.has(k)) map.set(k, v); };
    for (const q of catalog) { first(ix.exact, lower(q.questKey), q); first(ix.key, norm(q.questKey), q); first(ix.name, norm(q.name), q); }
    indexes.set(catalog, ix);
    return ix;
}
function keyFor(quest, catalog = []) {
    const want = lower(quest).replace(/^quests\//, "");
    const ix = indexOf(catalog);
    const hit = ix.exact.get(want) ?? ix.key.get(norm(want)) ?? ix.name.get(norm(want));
    return hit?.questKey ?? null;
}

/** "2 x Coins" -> { name: "Coins", count: 2 }. */
const IVAN_EATS = 10; // salmon he is given, of the 15 he has room for
const CLEARED = /\bafter banking all your items\b/i, SEERS_DOOR = /^(?:go up the ladder|enter the solution to peer's door|solve peer's challenge|click on the door again)\b/i;
const EMPTY = /^nothing in your\b[ ,]*(.+)$/i;
function need(requirement) {
    const m = /^(\d+)\s*x\s+(.+)$/i.exec(clean(requirement?.name));
    // A quantity under one is Quest Helper's "not counted": the number its words start with then ("20 Rune or Pure Essence").
    const told = Number(requirement?.quantity ?? NaN), worded = Number(m?.[1] ?? (told < 1 ? /^(\d+)\s/.exec(clean(requirement?.name))?.[1] : NaN));
    return { name: m ? m[2] : clean(requirement?.name), count: told >= 1 ? told : worded || 1 };
}

// The most of an item that does not stack one trip carries, leaving room for the rest a quest asks for ("50 x Rune or Pure Essence").
const BAG_MOST = 24;
// "Waterskin(4), bring a few to avoid drinking it": how many more than it asks for are bought, when none is left.
const A_FEW = /\bbring (?:a few|several|extra|some extra)\b/i, SPARE = 2;
const MANY = /^many\b/i, STOCK = 10; // "Many lockpicks", which the guide does not count: how many a trip brings, once none is left
const uncounted = r => MANY.test(clean(r?.name)) && Number(r?.quantity) < 1;
const SOME_FOOD = /^(?:place|put) some food\b/i; // a ghast on the way rots a piece
const CASTS = 10; // casts' worth of runes for a grab from under somebody's eyes
/**
 * A requirement as an item to get: `{ item, label, ids, count }`. Its label is often no item's name ("Any bow", "Cheese (multiple if you
 * mess up)"): it goes by its first kind's own name then, the label kept. `nameOf(id)`, `stacks(id)` from the item's own data.
 */
function wanted(requirement, { nameOf = () => null, stacks = () => true } = {}) {
    const n = need(requirement), ids = requirement.ids ?? [];
    const kinds = ids.map(id => nameOf(id)).filter(Boolean);
    // "Watering can with at least 1 use": the kind its words begin with, before the list's first (Gricoller's can, which nobody sells).
    const begun = kinds.find(k => /\(\d+\)$/.test(k) && lower(n.name).startsWith(lower(k).replace(/\s*\(\d+\)$/, "")));
    const item = kinds.length && !kinds.some(k => lower(k) === lower(n.name)) ? begun ?? kinds[0] : n.name;
    return { name: n.name, item, label: item === n.name ? null : n.name, ids, count: ids.every(id => stacks(id)) ? n.count : Math.min(n.count, BAG_MOST), ...(A_FEW.test(n.name) ? { spare: SPARE } : {}) };
}
/** A set of clothes ("2 full ham robe sets", "Butler's uniform") lists every piece it takes, where another list is one of a kind: a requirement a piece. */
const SET = /^(?:(\d+) )?(?:full .+|.*\b(?:outfit|uniform|robes|robe sets?))\b/i;
/** "3 pieces of black clothing", any of a list: worn together, so one for each of as many places on the body (`slotOf`), the list's first ones. */
const WORN_PIECES = /\bpieces of .*\b(?:clothing|clothes|armour)\b/i;
function pieces(requirement, nameOf = () => null, slotOf = () => null) {
    const n = need(requirement), m = SET.exec(n.name), ids = requirement?.ids ?? [];
    if (n.count > 1 && WORN_PIECES.test(n.name)) {
        const places = [...new Set(ids.map(slotOf).filter(s => s !== null))].slice(0, n.count);
        if (places.length < n.count) return [requirement];
        return places.map(s => ids.filter(id => slotOf(id) === s && nameOf(id))).map(own => ({ ...requirement, name: nameOf(own[0]), ids: own, quantity: 1 }));
    }
    const named = m && ids.length > 1 ? ids.map(id => [id, nameOf(id)]) : [];
    if (!named.length || named.some(([, name]) => !name)) return [requirement];
    return [...new Set(named.map(([, name]) => name))].map(name => ({ ...requirement, name, ids: named.filter(([, x]) => x === name).map(([id]) => id), quantity: Math.max(Number(m[1] ?? 1), n.count) }));
}
/**
 * The ids of a list's items whose own name another of its items has too (the two halves of a robe, both "Ghostly robe"): the name cannot
 * tell them apart, so they are counted by id. Items that share an id are one item listed twice.
 */
function twins(requirements, nameOf) {
    const named = new Map();
    for (const r of requirements ?? []) for (const id of r?.ids ?? []) { const n = lower(nameOf(id) ?? ""); if (n) named.set(n, [...(named.get(n) ?? []), r.ids]); }
    return new Set([...named.values()].filter(lists => lists.some(a => !a.some(id => lists[0].includes(id)))).flat(2));
}
/**
 * How many more of `n` (wanted) to get: what it lacks, of a thing that does not stack no more than the `room` free slots; none when the
 * bag is full and holds some, so the step is played with those (seen live: Priest in Peril's essence, 166 refused withdrawals).
 * An item of several kinds stacks only when every kind does.
 */
const lacking = (n, held, room, stacks) => {
    const lacks = held >= n.count ? 0 : n.count - held + (n.spare ?? 0);
    if (!lacks || room === null || n.ids.every(id => stacks(id))) return lacks;
    return held > 0 ? Math.min(lacks, room) : lacks;
};
/** Whether an item stacks: as the item's data says (`known`), else by the bag, which holds one that does in one slot; not held, it does not. */
const stacksBy = (known, slots) => known ?? slots === 1;
/** A step to get an item, unless it buys at a shop what `unreachable` says no shop it can reach sells: the next way is looked for. */
const canBuy = (step, unreachable = []) => (step?.do === "buy" && step.via === "shop" && unreachable.some(n => lower(n) === lower(step.item)) ? null : step ?? null);
/** One of several alike, another each try (Tower of Life's bushes: the nearest was searched every time). */
const nthOf = (list, n = 0) => list.length ? list[n % list.length] : null;
/** The objects a step could as well mean as `first`: its name, any id of the step's, on its floor and in its room; from where the step
 *  points (or stands) outward; with an id each and no place given, in one order wherever it stands, so that each try has another. */
function alikes(seen, first, step) {
    if (!first) return [];
    // A lock is picked where the guide points: the next cell is another cell.
    if (step.at && first.x === step.at.x && first.y === step.at.y && (first.options ?? []).some(o => /^pick[- ]?lock$/i.test(o ?? ""))) return [first];
    // A thing is put where the guide points: the next plinth is for the next book.
    const spot = step.do === "qh-use" && step.at && /^(?:place|put) .+ on (?:the|a) /i.test(step.why ?? "") ? seen.find(e => e.x === step.at.x && e.y === step.at.y && (e.z ?? 0) === (first.z ?? 0) && e.name === first.name) : null;
    if (spot) return [spot];
    const far = e => Math.max(Math.abs(e.x - first.x), Math.abs(e.y - first.y)), one = e => lower(e.name).replace(/s$/, ""); // a Crate is as good as Crates
    let list = seen.filter(e => (e.id === first.id && far(e) <= 15) || (showsAs(e, step.ids) && (e.name === first.name || (!step.at && one(e) === one(first))) && far(e) <= 25)).filter(e => (e.z ?? 0) === (first.z ?? 0));
    // A cart goes where it goes: the next row's goes elsewhere.
    if (step.at && first.x === step.at.x && first.y === step.at.y && (first.options ?? []).some(o => /^ride$/i.test(o ?? ""))) return [first];
    // A spot to dig is one patch: the tiles that touch it, not the next site's.
    if (step.at && /\bdig\b.*\bspot\b/i.test(step.why ?? "")) {
        const patch = new Set([first]);
        for (const p of patch) for (const e of list) if (Math.max(Math.abs(e.x - p.x), Math.abs(e.y - p.y)) <= 1) patch.add(e);
        list = list.filter(e => patch.has(e));
    }
    return list.sort(step.at || list.every(e => e.id === first.id) ? (a, b) => Math.hypot(a.x - first.x, a.y - first.y) - Math.hypot(b.x - first.x, b.y - first.y) : (a, b) => a.x - b.x || a.y - b.y);
}

const npcAt = (id, x, y, plane) => [{ kind: "npc", id, ids: [id], x, y, plane }];
const TOLD = {
    // Brundt keeps what a death in the prison lost, and lets no one in before it is collected (seen live: three bots, 50 to 88 tries at the door).
    the_fremennik_exiles: { step: /^Enter the door, ready to fight/i, said: /\bI have some things for you!/i, over: /\bIt has everything back that was kept for it/i, text: "Talk to Brundt the Chieftain to collect your items.",
        choice: ["Ask about collecting items."], targets: npcAt(9268, 2466, 4010, 0) },
    // The talk after the harvest cut short, My Arm only sends one down to Burntmeat, whose own talk goes on with the quest.
    my_arms_big_adventure: { step: /^Talk to My Arm\b/i, said: /^He downstairs in da kitchen\b/i, over: /^LOTS of burnt meat\b|\bsee what My Arm want\b/i, text: "Talk to Burntmeat in the Troll Stronghold.", choice: [], targets: npcAt(4157, 2845, 10057, 1) },
    // It waits for a line of Reldo's that TSPS's transcript has otherwise.
    giant_dwarf: { step: /Reldo in Varrock Castle/i, said: /^Well, not totally random/i, text: "Talk to Thurgo at Mudskipper Point.",
        choice: ["Something else.", "Would you like a redberry pie?", "Can you help me with this ancient axe?", "Can you repair that axe now?"], targets: npcAt(4733, 3001, 3144, 0) },
    death_plateau: { step: /give him a Blurberry Special/i, said: /You give Harold a Blurberry Special/i, text: "Gamble with Harold (101 coins to immediately bankrupt him).", choice: "Would you like to gamble?" },
    // It waits for a variable the game does not send when Sithik is asked of the disease.
    zogre_flesh_eaters: { step: /transformed Sithik/i, asks: /get rid of the disease/i, said: /We'll see about that!|No\.\.\.noo\.\.\.please, I'll tell you/i,
        text: "Talk to Grish south of Castle Wars.", choice: "I found who's responsible for the Zogres being here.", targets: npcAt(860, 2447, 3049, 0) },
    // It waits for the stage TSPS sets once Larry has seen him.
    making_friends_with_my_arm: [{ step: /^Talk to My Arm on the roof/i, said: /^(?:Okieday, )?My Arm know (?:da place|how to find it)\b/i, text: "Talk to Larry north east of Rellekka.",
        choice: "Can I transport My Arm in your boat?", targets: npcAt(828, 2707, 3733, 0) },
        // And for the stage that comes with the rope and pickaxe out of the wreck.
        { step: /^Attempt to mine the cave entrance/i, said: /\bif I got into the cave from above\b/i, text: "Search the wrecked boat for a pickaxe and rope.",
            choice: ["Take rope", "Take pickaxe"], targets: [{ kind: "object", id: 33195, ids: [33195], x: 2856, y: 3971, plane: 0 }] }],
    // It knows of him only from inside the gate the guard has unlocked.
    legends_quest: { step: /^Talk to one of the guards outside the Legends' Guild/i, said: /^Good luck!$/i, text: "Talk to Radimus Erkle in the Legends' Guild.",
        choice: ["Yes actually, what's involved?", "Yes, it sounds great!", "Yes.", "Can I speak to someone in charge?", "Can I go on the quest?", "Yes, I'd like to talk to Grand Vizier Erkle."], targets: [{ kind: "npc", id: 3953, ids: [3953, 10712, 10713], x: 2725, y: 3368, plane: 0 }] },
    // The King's scroll lost with its things: he writes another.
    royal_trouble: { step: /^Go down the ladder south of Miscellania castle/i, said: /\bsignature and a statement saying\b/i, lacks: "Scroll", text: "Talk to King Vargas in Miscellania castle.", choice: [], targets: npcAt(3668, 2501, 3860, 1) },
    // It waits for a follower: in TSPS Grubfoot comes along when Zanik is spoken to.
    land_of_the_goblins: { step: /^Talk to Grubfoot in the Dorgeshuun Mines/i, said: /^Follow me\.$/i, text: "Talk to Zanik in Oldak's lab.",
        choice: ["So why have you come to talk to Zanik?", "What was this new dream?", "I'm ready."], targets: npcAt(11260, 2703, 5366, 0) },
};
/** Forms of an NPC the guide names that TSPS does not show yet (a row in the plan's SDK gaps), and the one that stands there. */
const STANDS_IN = { dream_mentor: { 3466: 3465, 3467: 3465, 3468: 3465 }, wanted: { 10681: 2886 } };
/** An answer the guide leaves out of a step's: the menu that follows the ones it gives. */
const ANSWERS_TOO = { giant_dwarf: [{ step: /^Talk to Thurgo\b/i, choice: "Can you help me with this ancient axe?" }, { step: /^Talk to Thurgo\b/i, choice: "Would you like a redberry pie?" }, { step: /^Talk to Reldo\b/i, choice: "What do you know about the Imcando dwarves?" }] };
const PENGUIN_EMOTES = 223; // its buttons are 1-8, their pictures 9-16
const QUETZAL_MAP = 874; // interface
const WAITED = 8; // watches of three quarters of a minute
/** Talks a quest's guide leaves out, by the quest's own variables (the client's): the Wiki has Royal Trouble's regent report to King Vargas
 *  before and after Queen Sigrid, and to her again once her citizens have spoken; each waits for the other's report. */
const BERRY = [{ kind: "npc", id: 4132, ids: [4132, 4134], x: 2833, y: 10083, plane: 0 }];
// Hazeel's raft goes nowhere until his cult's five valves are set, which the guide tells only in Hazeel Cult: each in turn since the raft last stuck.
const VALVES = [["first", 2844, 2562, 3247, "right"], ["second", 2845, 2572, 3263, "right"], ["third", 2846, 2585, 3245, "left"], ["fourth", 2847, 2597, 3263, "right"], ["fifth", 2848, 2611, 3242, "right"]];
// Some of them right, it stops at an island short of the end: the raft there goes back to the cave, and the valves are set again.
const RAFT_FAILED = /current is flowing against|moved on: Enter the cave.*; after: Board the raft/;
const ISLANDS = [[2578, 9686], [2591, 9694], [2616, 9725], [2600, 9711]];
const islandSteps = ISLANDS.map(([x, y]) => ({ when: (v, { here }) => (here?.z ?? 0) === 0 && Math.max(Math.abs((here?.x ?? 0) - x), Math.abs((here?.y ?? 0) - y)) <= 4,
    step: /^(?:Board the raft|Enter the cave that leads to the Ardougne sewers)/i, text: "Board the raft back.", targets: [{ kind: "object", id: 2849, ids: [2849], x, y, plane: 0 }] }));
/** Underground Pass: Iban's cavern, the dwarves' camp under it, the steps that want the doll, and one without it (or without the journal, unread). */
const inPass = here => here?.z === 1 && within(here, [2110, 2177, 4544, 4739]), inCamp = here => here?.z === 0 && within(here, [2304, 2365, 9789, 9921]);
const OF_DOLL = /\b(?:Holthion|Doomion|Othainian|Kalrag|dwarf encampment|bucket of brew|brew barrel|the tomb|on the doll|disciple of Iban)\b/i;
const dollless = (v, { countId }) => Boolean(countId) && (!countId(1492) || (!v(9133) && !countId(1494)));
const sinceRaft = trail => trail.slice(trail.findLastIndex(t => RAFT_FAILED.test(t)) + 1);
const valveSteps = VALVES.map(([nth, id, x, y, way], i) => ({
    when: (v, { trail }) => { const since = sinceRaft(trail), turned = n => since.some(t => t.includes("the " + VALVES[n][0] + " sewer valve")); return (since.length < trail.length || VALVES.some((_, n) => turned(n))) && !turned(i) && !VALVES.some((_, n) => n > i && turned(n)); },
    step: /^(?:Board the raft|Enter the cave that leads to the Ardougne sewers)/i, text: "Turn the " + nth + " sewer valve to the " + way + ".", choice: "Turn it to the " + way + ".", targets: [{ kind: "object", id, ids: [id], x, y, plane: 0 }] }));
/** The Temple of Tribes' north-east room, the guide's two zones of it. */
const inCells = t => Boolean(t) && ((t.x >= 3754 && t.x <= 3757 && t.y >= 4329 && t.y <= 4337) || (t.x >= 3742 && t.x <= 3757 && t.y >= 4337 && t.y <= 4352));
/** Followed by somebody who looks back ten tiles (TSPS Slepe.SinsOfTheFather VIEW_RANGE, ChildrenOfTheSun TAIL_VIEW_RANGE; lost past fourteen): kept twelve behind. */
const LOOKS_FAR = /\bhiding (?:behind objects when he turns around|in the marked locations to avoid him)\b/;
/** Places nobody walks out of: `by` lets people go. Entered for a quest, left for whatever comes next (the way itself is a row in the plan's SDK gaps). */
const within = (t, z) => Boolean(t) && t.x >= z[0] && t.x <= z[1] && t.y >= z[2] && t.y <= z[3];
// The Heart of Darkness' frozen platforms: each is jumped to from the one before, and no route is planned over them. The first from the ledge before them.
const JUMPS = [[1698, 9655], [1696, 9655], [1694, 9655], [1694, 9657], [1694, 9659], [1692, 9659]];
const jumpFrom = here => (here?.z !== 1 ? -1 : within(here, [1698, 1701, 9653, 9657]) ? 0 : JUMPS.findIndex(([x, y]) => here.x === x && here.y === y));
const PLATFORMS = [{ when: (v, { here }) => here?.z === 1 && here.x > 1701, step: /^Jump over the frozen platforms/i, text: "Go to the frozen platforms.", walk: true, targets: [{ kind: "tile", x: 1698, y: 9655, plane: 1 }] },
    ...JUMPS.slice(1).map(([x, y], n) => ({ when: (v, { here }) => jumpFrom(here) === n, step: /^Jump over the frozen platforms/i, text: "Jump to the next platform.", object: true, targets: [{ kind: "object", id: n === 4 ? 54538 : 54539, ids: [n === 4 ? 54538 : 54539], x, y, plane: 1 }] }))];
const LET_OUT = [
    // The goblin temple's six rooms, each past its guard (white, yellow, black, blue, orange, purple).
    ...[[3724, 3731, 4313, 4322, 11319, 3732, 4320], [3722, 3735, 4328, 4333, 11321, 3735, 4329], [3752, 3757, 4329, 4342, 11318, 3753, 4329], [3757, 3763, 4315, 4324, 11316, 3756, 4320], [3753, 3766, 4306, 4310, 11317, 3753, 4311],
        [3728, 3735, 4298, 4311, 11320, 3735, 4311]].map(([x1, x2, y1, y2, id, x, y]) => ({ quest: "land_of_the_goblins", here: [x1, x2, y1, y2], all: [x1 - 1, x2, y1, y2 + 1], text: "Pass by the guard to leave the room.", by: { kind: "npc", id, ids: [id], x, y, plane: 0 } })),
    { here: [1535, 1571, 10205, 10236], all: [1530, 1600, 10190, 10240], text: "Teleport out of the archive with Istoria.", by: { kind: "npc", id: 11151, ids: [11151, 11112, 11113], x: 1553, y: 10222, plane: 0 } },
    // Lady Trahaearn's cave: no route leaves it.
    { quest: "song_of_the_elves", here: [2325, 2345, 9565, 9580], all: [2325, 2345, 9565, 9580], text: "Enter the crevice out of the cave.", by: { kind: "object", id: 35841, ids: [35841], x: 2334, y: 9580, plane: 0 } },
    // The King freed, the guide is in the court room or in Camelot, and the route data has no ladder out of the fortress's cellar.
    { quest: "kings_ransom", here: [1856, 1879, 4224, 4255], all: [1856, 1879, 4224, 4255], text: "Climb the ladder out of the cellar.", by: { kind: "object", id: 25844, ids: [25844], x: 1867, y: 4244, plane: 0 } },
    { quest: "kings_ransom", here: [3015, 3016, 3517, 3519], all: [3015, 3016, 3517, 3519], text: "Push the wall to leave the secret room.", by: { kind: "object", id: 2341, ids: [2341], x: 3016, y: 3517, plane: 0 } },
    { quest: "a_kingdom_divided", z: 1, here: [1765, 1773, 3679, 3687], all: [1765, 1773, 3679, 3687], text: "Climb down the wall.", by: { kind: "object", id: 42450, ids: [42450], x: 1772, y: 3679, plane: 1 } },
    { quest: "mournings_end_part_i", here: [2031, 2050, 4625, 4652], all: [2031, 2050, 4625, 4652], text: "Climb the ladder out of the mourners' basement.", by: { kind: "object", id: 8785, ids: [8785], x: 2044, y: 4650, plane: 0 } },
    // The spikes under Isafdar's leaves: whoever falls stands on the rocks that lead out.
    { here: [2313, 2314, 9656, 9657], all: [2313, 2314, 9656, 9657], text: "Climb the rocks out of the pit.", by: { kind: "object", id: 3927, ids: [3927], x: 2314, y: 9657, plane: 0 } },
    // Holgart's boat is lost during it: only Jeb rows back.
    { quest: "the_slug_menace", here: [2755, 2800, 3265, 3300], all: [2755, 2800, 3265, 3300], text: "Travel with Jeb back to Witchaven.", by: { kind: "npc", id: 6241, ids: [6241, 4803], x: 2785, y: 3276, plane: 0 } },
    // A barrow's crypt is left only by its own staircase, which the route data does not have (Ahrim, Dharok, Guthan, Karil, Torag, Verac).
    ...[[3549, 3562, 9693, 9705, 20667, 3559, 9703], [3547, 3560, 9709, 9719, 20668, 3558, 9718], [3533, 3548, 9698, 9711, 20669, 3534, 9706], [3544, 3559, 9678, 9690, 20670, 3546, 9686],
        [3563, 3577, 9682, 9694, 20671, 3566, 9683], [3567, 3580, 9701, 9712, 20672, 3578, 9704]].map(([x1, x2, y1, y2, id, x, y]) => ({ quest: "his_faithful_servants", z: 3, here: [x1, x2, y1, y2],
        all: [x1, x2, y1, y2], text: "Climb the staircase out of the crypt.", by: { kind: "object", id, ids: [id], x, y, plane: 3 } }))];
/**
 * Legends' Quest's carved rocks: the guide wants to see every gem on its rock at once, but each fades after a while and stays placed. So each
 * gem still in the bag goes on its own rock (the Wiki's list), but not again where it did nothing; from outside, all seven are brought.
 */
const GEM_ROCKS = [["Sapphire", 1607, 2781, 9291], ["Diamond", 1601, 2774, 9287], ["Ruby", 1603, 2767, 9289], ["Red topaz", 1613, 2772, 9295], ["Jade", 1611, 2771, 9303], ["Emerald", 1605, 2757, 9297], ["Opal", 1609, 2764, 9309]];
function gemRocks(result, words, here, has, trail) {
    const step = result?.activeStep;
    if (!step || !/^use an? .*\bcarved rock\b/i.test(words)) return null;
    const next = within(here, [2745, 2795, 9280, 9325]) ? GEM_ROCKS.find(([name, , x, y]) => has(name) && !trail.some(t => String(t).includes("@" + x + "," + y))) : null;
    if (!next) return within(here, [2745, 2795, 9280, 9325]) ? null : { ...result, activeStep: { ...step, requirements: GEM_ROCKS.map(([name, id]) => ({ name, ids: [id], quantity: 1, met: has(name) })) } };
    const [name, id, x, y] = next;
    return { ...result, activeStep: { ...step, id: "ObjectStep", kind: "ObjectStep", text: ["Use the " + name.toLowerCase() + " on its carved rock."], targets: [{ kind: "object", id: 2928, ids: [2928], x, y, plane: 0 }], dialogueChoices: [], choiceRules: [],
        requirements: [{ name, ids: [id], quantity: 1, met: true, highlighted: true }], inventoryHighlights: [{ id, name }] } };
}
const SHRINK = [{ name: "Shrunk ogleroot", id: 11205 }, { name: "Tarromin potion (unf)", id: 95 }];
const SNIPERS = /^(?:Talk to Zanik in the railway, and then go|Go to Goblin Village, ready to fight|Talk to General Wartface and General Bentnoze in Goblin Village\.)/i;
/**
 * Zanik, left behind by any teleport on the way to the generals, waits at the dig again: in by the doorway, out with her, and Oldak sends both
 * to the village once more (varbit 3557: she is at the dig; varp 447: who follows).
 */
const GENERALS = /^Talk to General Wartface and General Bentnoze in Goblin Village\./i, inDig = t => within(t, [2480, 2530, 5520, 5635]);
const withZanik = varp => (varp(447) ?? 0) >>> 16 === 5147, inVillage = t => within(t, [2935, 2980, 3480, 3530]);
const ZANIK_AGAIN = [
    { when: (v, { here }) => v(3557) === 1 && !inDig(here), step: GENERALS, text: "Enter the railway entrance in the south west of Dorgesh-Kaan.", targets: [{ kind: "object", id: 23052, ids: [23052], x: 2695, y: 5277, plane: 1 }] },
    { when: v => v(3557) === 1, step: GENERALS, text: "Talk to Zanik.", choice: "Yes", targets: [{ kind: "npc", id: 5184, ids: [5184], x: 2512, y: 5564, plane: 0 }] },
    { when: (v, { varp, here }) => withZanik(varp) && inDig(here), step: GENERALS, text: "Leave the railway.", targets: [{ kind: "object", id: 23285, ids: [23285], x: 2521, y: 5607, plane: 0 }] },
    { when: (v, { varp, here }) => withZanik(varp) && Boolean(here) && !inVillage(here), step: GENERALS, text: "Talk to Oldak in the north west of Dorgesh-Kaan with Zanik.", targets: [{ kind: "npc", id: 11398, ids: [11398, 11384], x: 2704, y: 5365, plane: 0 }] }];
/** The hidden room behind the Forthos Ruins' vines, whose gap is squeezed through from either side: its tile outside is no part of it. */
const inHiddenRoom = t => (t?.z ?? 0) === 0 && within(t, [1669, 1672, 3576, 3581]) && !(t.x === 1672 && t.y <= 3577);
const VINES = { text: "Squeeze through the vines.", targets: [{ kind: "object", id: 42444, ids: [42444], x: 1671, y: 3577, plane: 0 }] };
/**
 * The Slug Menace's runes, in one step of the guide: shaped from their page (its own options), then used on their altar, five times over. A failure
 * breaks the essence or the blank, so each is asked by what is held (by id: a blank's rune shares its name with the ordinary one) or in the door.
 */
const SHAPED = [["air", "Page 1", 9684, 9692, 9693, 2623, 34760, 2844, 4834], ["earth", "Page 1", 9684, 9694, 9695, 2622, 34763, 2658, 4841], ["fire", "Page 2", 9685, 9698, 9699, 2624, 34764, 2585, 4838],
    ["water", "Page 2", 9685, 9690, 9691, 2625, 34762, 2716, 4836], ["mind", "Page 3", 9686, 9696, 9697, 2626, 34761, 2786, 4841]];
// The dining room's clocks in Castle Drakan (window 963; which one it shows, varbit 15520): each hand's hour, where it belongs, and its two arrows.
const CLOCK_HANDS = [[[15514, 11, 10, 11], [15513, 9, 14, 15]], [[15517, 0, 10, 11], [15515, 4, 14, 15]]];
const castleClock = v => CLOCK_HANDS[v(15520) === 1 ? 1 : 0].flatMap(([bit, hour, on, back]) => {
    const ahead = (hour - (v(bit) ?? 0) + 12) % 12;
    return Array(Math.min(ahead, 12 - ahead)).fill(963 << 16 | (ahead < 6 ? on : back));
});
const PAGES = /^Right-click each page to turn/i, JEB = LET_OUT.find(p => p.quest === "the_slug_menace");
const CATS = ["Pet kitten", "Pet cat", "Overgrown cat", "Wily cat", "Lazy cat", "Hell-kitten", "Hell cat", "Overgrown hellcat", "Wily hellcat", "Lazy hell cat"];
const shapedRunes = SHAPED.flatMap(([rune, page, pageId, blank, made, used, altar, x, y]) => {
    const due = (v, { countId }) => Boolean(countId) && v(used) !== 1 && countId(made) === 0, name = "Blank " + rune + " rune";
    return [{ when: (v, on) => due(v, on) && on.countId(blank) > 0 && within(on.here, [x - 30, x + 30, y - 30, y + 30]), step: PAGES, text: "Use the " + name.toLowerCase() + " on the altar.", uses: { name, id: blank }, targets: [{ kind: "object", id: altar, ids: [altar], x, y, plane: 0 }] },
        { when: (v, on) => due(v, on) && on.countId(blank) > 0, step: PAGES, text: "Enter the " + rune + " altar.", targets: [] },
        { when: (v, on) => due(v, on) && on.countId(7936) + on.countId(1436) === 0, step: PAGES, text: "Get essence for the runes.", get: { name: "Pure essence", id: 7936, count: 5 } },
        { when: due, step: PAGES, text: "Right-click the " + page + " and select 'shape-" + rune + "'.", clicks: { name: page, id: pageId } }];
});
const JAR_BACK = /^Drop the canopic jar in the spot/i;
const ROBE_GIVEN = v => v.trail.some(t => /FAILED: Tegid@/.test(t)), TO_TEGID = /^Talk to Tegid\b.*\bdirty robe\b/i, ROBE = /\brobe\b/i;
// The closed tunnel of Forgettable Tale...: TSPS has one machine and no switches, and sends none of the guide's puzzle bits. In the first room
// the stones of the box go in the machinery and the cart is ridden, before the talk is overheard and again after the library.
const inTunnel = here => within(here, [1855, 1870, 4950, 4960]), inLibrary = here => within(here, [1897, 1914, 4958, 4970]);
const GOBLIN_CAVE = [2560, 2623, 9792, 9855];
// The brew has three doses and each way in takes one: the guide, content with one brewed, says nothing of another.
const brew = step => [{ when: (v, on) => brewsAgain(v, on) && !on.countId(3002), step, text: "Get a toadflax potion (unf) for another goblin potion.", get: { name: "Toadflax potion (unf)", id: 3002, count: 1 } },
    { when: (v, on) => brewsAgain(v, on) && !on.countId(26569), step, object: true, text: "Pick some pharmakos berries from the bush.", targets: tunnelLoc(43158, 2925, 3327, 0) },
    { when: brewsAgain, step, text: "Use the pharmakos berries on the unfinished toadflax potion.", mix: [{ name: "Pharmakos berries", id: 26569 }, { name: "Toadflax potion (unf)", id: 3002 }] }];
const brewsAgain = (v, { here, countId }) => Boolean(countId && here) && v(13612) !== 1 && !(here.x > 3700 && here.y > 4200) && ![26581, 26583, 26585, 26587].some(id => countId(id) > 0);
const tunnelLoc = (id, x, y, plane) => [{ kind: "object", id, ids: [id], x, y, plane }];
const tunnelSteps = [
    // The room where the talk is overheard: its hole leads on into the library.
    { when: (v, { here }) => (here?.z ?? 0) === 2 && within(here, [1878, 1890, 4972, 4992]), object: true, text: "Enter the cave entrance.", targets: tunnelLoc(8884, 1889, 4982, 2) },
    { when: (v, { here, has }) => inTunnel(here) && has("Square stone"), object: true, text: "Control the dwarven machinery.", targets: tunnelLoc(8878, 1860, 4955, 1) },
    { when: (v, { here, trail }) => inTunnel(here) && /FAILED: (?:Box@1862,4954|Dwarven machinery)/.test(trail.at(-1) ?? ""), object: true, text: "Ride the cart, both hands free.", targets: tunnelLoc(8924, 1864, 4957, 1) },
    ...[[v => v(833) !== 1, "Search the nearby bookcase.", 8910, 1904, 4967], [v => v(834) !== 1, "Search the crate with a letter in it.", 8915, 1910, 4966], [v => v(835) !== 1, "Search the crate with a report in it.", 8916, 1903, 4970],
        [v => v(822) < 118, "Search the crate with administrative papers in it.", 8914, 1906, 4965], [() => true, "Enter the cave out of the library.", 8884, 1914, 4965]]
        .map(([left, text, id, x, y]) => ({ when: (v, { here }) => inLibrary(here) && left(v), object: true, text, targets: tunnelLoc(id, x, y, 2) }))];
const DYED_MAIL = ["Yellow", "Blue", "Orange", "Purple", "Black"]; // what Aggie bleaches
// The battle for Ardougne: TSPS fights it on the map itself, the guide looks for a copy of the town and sends the fighter back to the bed (seen live).
const TO_BED = /^Search the bed in the house west of the Mourner base/i, SOTE = 9016;
const boxed = (here, x0, x1, y0, y1, z = 0) => Boolean(here) && here.x >= x0 && here.x <= x1 && here.y >= y0 && here.y <= y1 && (here.z ?? 0) <= z;
const foes = (ids, x, y, z = 0) => ids.map(id => ({ kind: "npc", id, ids, x, y, plane: z }));
const WEISS_WAY = [[33227, 2853, 3943, [2835, 2893, 3915, 3947], "Descend the hole."], [33237, 2703, 5794, [2690, 2709, 5795, 5807], "Pass the narrow gap."], [33238, 2710, 5782, [2690, 2709, 5777, 5793], "Cross the water's edge."],
    [33238, 2730, 5781, [2710, 2730, 5777, 5785], "Cross the water's edge."], [33331, 2734, 5792, [2731, 2741, 5777, 5791], "Cross the water's edge."], [33331, 2737, 5808, [2731, 2741, 5792, 5808], "Cross the water's edge."],
    [33247, 2736, 5817, [2731, 2741, 5809, 5820], "Mine the cave exit."]];
/** The runes of an enchant the guide asks for as "runes or tablet", which names no item to get. */
const enchantRunes = (gem, runes) => runes.map(([name, id, count]) => ({ when: (v, { countId }) => Boolean(countId) && countId(id) < count,
    step: new RegExp("^Cast enchant " + gem + " on", "i"), text: "Get the runes for the enchant.", get: { name, id, count } }));
/** Desert Treasure II's four totems, a burst each (varbit: lit): their runes are had before the Digsite's winch, for those not lit yet. */
const TOTEMS = [[15117, { 560: 2, 562: 4, 554: 2, 556: 2 }], [15118, { 560: 2, 562: 4, 566: 2, 556: 1 }], [15119, { 560: 2, 562: 4, 565: 2 }], [15120, { 560: 2, 562: 4, 555: 4 }]];
const totemRunes = [["Death rune", 560], ["Chaos rune", 562], ["Blood rune", 565], ["Soul rune", 566], ["Water rune", 555], ["Air rune", 556], ["Fire rune", 554]].map(([name, id]) => {
    const want = v => TOTEMS.reduce((n, [lit, runes]) => n + (v(lit) === 1 ? 0 : runes[id] ?? 0), 0);
    return { when: (v, { countId }) => Boolean(countId) && countId(id) < want(v), step: /^(?:Enter the winch\b|Cast (?:blood|shadow|smoke|ice) burst or higher on\b)/i, text: "Get the runes for the totems.",
        get: { name, id, count: TOTEMS.reduce((n, [, runes]) => n + (runes[id] ?? 0), 0) } };
});
// Ghosts Ahoy's rowing boat takes 25 ecto-tokens and the town's gate 2; no one sells them: five for each pot of bonemeal and bucket of slime
// offered at the Ectofuntus, kept by the disciples beside it (varbits 4769 and 5671: how many wait).
const ECTO_TOKENS = (() => {
    const waiting = v => (v(4769) || 0) + 64 * (v(5671) || 0), short = (v, { countId }) => 27 - countId(4278) - waiting(v);
    const step = /^(?:Travel on the rowing boat|Enter Port Phasmatys)/i;
    // The gate paid, 25 is enough; before the map is whole the quest passes it for its 2.
    const due = (v, on) => Boolean(on.countId) && on.has("Treasure map") && on.countId(4278) < 25;
    const lots = (v, on) => Math.ceil(short(v, on) / 5);
    // How much of `made` it lacks, and so of what that is made from: neither is sold for long (seen live), so it makes both.
    const lacks = (v, on, made) => (due(v, on) ? lots(v, on) - on.countId(made) : 0), pile = [1, 2, 3, 4, 5, 6];
    const get = (made, name, id) => pile.map(n => ({ when: (v, on) => lacks(v, on, made) === n && on.countId(id) < n, step, text: "Get " + lower(name) + " for the Ectofuntus.", get: { name, id, count: n } }));
    const at = (id, x, y, plane, ids = [id]) => [{ kind: "object", id, ids, x, y, plane }], grinder = v => v(210) || 0; // ahoy_grinder_status: 1 in the hopper, 2 in the bin
    return [{ when: (v, on) => due(v, on) && waiting(v) > 0 && short(v, on) <= 0, step, text: "Talk to the Ghost disciple.", targets: [{ kind: "npc", id: 2988, ids: [2988], x: 3655, y: 3516, plane: 0 }] },
        { when: (v, on) => lacks(v, on, 4255) > 0 && grinder(v) === 2 && on.countId(1931) > 0, step, text: "Empty the bin of the grinder.", object: true, targets: at(16656, 3658, 3525, 1) },
        { when: (v, on) => lacks(v, on, 4255) > 0 && grinder(v) === 1, step, text: "Wind the bone grinder.", object: true, targets: at(16655, 3659, 3525, 1) },
        ...get(4255, "Pot", 1931), ...get(4255, "Bones", 526),
        { when: (v, on) => lacks(v, on, 4255) > 0, step, text: "Use the bones on the loader.", uses: { name: "Bones", id: 526 }, targets: at(16654, 3660, 3525, 1) },
        ...get(4286, "Bucket", 1925),
        { when: (v, on) => lacks(v, on, 4286) > 0, step, text: "Use the bucket on the pool of slime.", uses: { name: "Bucket", id: 1925 }, targets: at(17117, 3679, 9883, 0, [17116, 17117, 17118, 17119]) },
        { when: (v, on) => due(v, on) && short(v, on) > 0, step, text: "Worship the Ectofuntus.", object: true, targets: [{ kind: "object", id: 16648, ids: [16648], x: 3658, y: 3518, plane: 0 }] }];
})();
/** What a quest's every step needs on it, though the guide lists it for some: never put in the bank to make room. */
const NEVER_BANKED = { garden_of_tranquillity: ["Rake", "Seed dibber", "Marigold seed", "Onion seed", "Cabbage seed"], legends_quest: ["Radimus notes", "Machete"] };
// The Fishing Colony, and the strip between its wall's hole and its gate; when Swan Song (varbit 2098) plays within, and when away from it.
const COLONY = [2305, 2365, 3663, 3712], COLONY_PEN = [2338, 2349, 3654, 3662];
const toColony = stage => (stage >= 55 && stage < 90) || (stage >= 140 && stage < 200), fromColony = stage => stage >= 90 && stage < 140;
// Every bucket full (7626; 1925 is empty, 7622 and 7624 take more): up, and onto the pile outside the inn. The guide only says so.
/** Aurel's crate took no mackerel twice over, so it is snails he asked for. */
const SNAILS = ["Thin snail", "Lean snail", "Fat snail"], noMackerel = (v, trail) => v(1992) === 0 && (trail ?? []).filter(t => /after: Use the raw mackerel\b/.test(t)).length >= 2;
const FULL_BUCKETS = (full => [
    { when: (v, { here, countId }) => (here?.z ?? 0) === 1 && full(countId) && ![1925, 7622, 7624].some(id => countId(id) > 0), step: /^Mine all the rubble in the room/i, text: "Climb up the ladder.", object: true, targets: [{ kind: "object", id: 12779, ids: [12779], x: 3490, y: 9632, plane: 1 }] },
    { when: (v, { here, countId }) => within(here, [3470, 3510, 3215, 3250]) && full(countId), step: /^(?:Enter the trapdoor|Mine all the rubble)/i, text: "Empty the buckets on the rubble pile.", object: true, choice: "Yes.", targets: [{ kind: "object", id: 12749, ids: [12749], x: 3489, y: 3227, plane: 0 }] }
])(countId => Boolean(countId) && countId(7626) > 0);
// Mourning's End Part I's four toads: a dye on the empty bellows, those on a swamp toad (item ids, and the colour's number in the device, varbit 804, and its flock's varbit).
const inRantzCave = here => Boolean(here) && here.x >= 2625 && here.x <= 2660 && here.y >= 9370 && here.y <= 9410;
const DYED_TOADS = [["Red", 1763, 6085, 6090, 1, 801], ["Green", 1771, 6088, 6092, 2, 803], ["Blue", 1767, 6086, 6089, 3, 800], ["Yellow", 1765, 6087, 6091, 4, 802]].flatMap(([colour, dye, full, toad, loaded, sheep]) => {
    const lacks = (v, countId) => Boolean(countId) && countId(toad) === 0 && v(804) !== loaded && v(sheep) !== 1, step = /^You need to make some dyed toads/i, name = colour + " dye";
    return [{ when: (v, { countId }) => lacks(v, countId) && countId(full) > 0, step, text: "Use the " + name.toLowerCase() + " bellows on a swamp toad.", uses: { name: name + " bellows", id: full }, targets: [{ kind: "npc", id: 1473, ids: [1473], x: 2599, y: 2966, plane: 0 }] },
        { when: (v, { countId }) => lacks(v, countId) && countId(2871) > 0 && countId(dye) > 0, step, text: "Use the " + name.toLowerCase() + " on the ogre bellows.", mix: [{ name, id: dye }, { name: "Ogre bellows", id: 2871 }] },
        { when: (v, { countId }) => lacks(v, countId) && countId(dye) === 0, step, text: "Get the " + name.toLowerCase() + ".", get: { name, id: dye, count: 1 } },
        { when: (v, { countId, here }) => lacks(v, countId) && countId(2871) === 0 && !inRantzCave(here), step, object: true, text: "Enter Rantz's cave.", targets: [{ kind: "object", id: 3379, ids: [3379], x: 2629, y: 2998, plane: 0 }] },
        { when: (v, { countId }) => lacks(v, countId) && countId(2871) === 0, step, object: true, text: "Open the chest in the cave for some ogre bellows.", targets: [{ kind: "object", id: 3377, ids: [3377, 3378], x: 2637, y: 9398, plane: 0 }] }];
});
const SEWN = /^Have Rimae\b.*\btan \d+ suqah hides?/i, sews = (countId, ...rest) => Boolean(countId) && countId(9081) > 0 && rest.every(id => countId(id) === 0);
// "Aim and Fire isn't available here: use the loaded device directly on a sheep of that colour." (TSPS)
const FIRED_AT = [["red", 5305, 3986, 2611, 3344], ["green", 5306, 3987, 2621, 3368], ["blue", 5307, 3988, 2562, 3390], ["yellow", 5308, 3989, 2610, 3391]].map(([colour, id, too, x, y]) => ({
    when: () => true, step: new RegExp("^Wield the fixed device\\b.*\\ba " + colour + " sheep", "i"), text: "Use the fixed device on a " + colour + " sheep.", uses: { name: "Fixed device", id: 6082 }, targets: [{ kind: "npc", id, ids: [id, too], x, y, plane: 0 }] }));
const TEMPLE_WALL = { object: true, text: "Repair the temple wall.", brings: /^(?:\d+ x )?(?:olive oil|serum)/i,
    targets: [{ kind: "object", id: 4068, ids: [4068, 4069, 4070, 4071, 4072, 4073, 4074, 4075, 4076, 4077, 4078], x: 3506, y: 3318, plane: 0 }] };
const PYRE_STEP = /^Use the (?:pyre log in a funeral pyre|sacred oil on a log)/i, PYRE_LAID = [4094, 4095, 4096, 4097, 4098, 4099], PYRE_READY = [4100, 4101, 4102, 4103, 4104, 4105];
// The Oneiromancer's eight pieces, each with the varbit that says she has it.
const LUNAR_WEAR = [[9096, "Lunar helm", 2436], [9101, "Lunar cape", 2437], [9102, "Lunar amulet", 2438], [9097, "Lunar torso", 2439], [9099, "Lunar gloves", 2440], [9100, "Lunar boots", 2441], [9098, "Lunar legs", 2442], [9104, "Lunar ring", 2443]];
const FOR_PAGES = /^Kill any monsters in the Forthos Dungeon for pages/i;
// The Meiyerditch mine (floor 2, no way out but its guards', who want the cart full: Hassle.DarknessOfHallowvale.js): 2588 is what the cart holds.
const PICKAXES = [1265, 1267, 1269, 1271, 1273, 1275, 11920, 12297, 12797, 13243, 20014, 23276, 23680, 25063, 25112, 25376], DAEYALT = 9632, CART_FULL = 15, A_LOAD = 3;
const ROCKS = [[2392, 4626], [2394, 4628], [2395, 4629], [2395, 4631], [2397, 4634], [2389, 4634], [2385, 4636], [2383, 4636], [2383, 4630], [2381, 4627], [2382, 4625], [2378, 4626], [2378, 4624]];
const inMine = here => Boolean(here) && here.z === 2 && within(here, [2376, 2399, 4616, 4638]);
const workMine = () => {
    const step = /^Mine Daeyalt ore from the walls/i, npc = (ids, x, y) => [{ kind: "npc", id: ids[0], ids, x, y, plane: 2 }], left = v => CART_FULL - (v(2588) ?? 0), row = (when, rest) => ({ when: (v, on) => inMine(on.here) && Boolean(on.countId) && when(v, on.countId), step, ...rest });
    return [row(v => left(v) <= 0, { text: "Talk to the Vampyre Juvinate to leave.", targets: npc([3690, 3691], 2389, 4624) }),
        row((v, n) => n(DAEYALT) >= Math.min(A_LOAD, left(v)), { text: "Use the daeyalt ore on the mine cart.", uses: { name: "Daeyalt ore", id: DAEYALT }, targets: [{ kind: "object", id: 18119, ids: [18119, 17966, 17967, 17968, 17969], x: 2392, y: 4630, plane: 2 }] }),
        row((v, n) => !PICKAXES.some(id => n(id) > 0), { text: "Talk to a Meiyerditch miner.", choice: "Do you have a spare pick?", targets: npc([3819, 3820, 3821, 3822, 3823, 3824], 2389, 4624) }),
        row(() => true, { object: true, text: "Mine the Daeyalt rocks.", targets: ROCKS.map(([x, y]) => ({ kind: "object", id: 17962, ids: [17962], x, y, plane: 2 })) })];
};
const OF_PARTNER = /^You'll need your partner to give you a miscellaneous key/i;
// Lights that light from the bag (lit candle lanterns, oil lamp and lantern, bullseye lantern): a mining helmet does only while worn, and a fight takes it off.
const GOLEM = [49511];
const BAG_LIGHTS = [4531, 4534, 4524, 4539, 4550], DARK_CAVES = /^(?:Enter the hole to the Lumbridge Swamp|Kill Cave Goblins in the east of the Lumbridge Caves)\b/i;
const LEFT_OUT = {
    // The duck swims off down the current: followed by boat, not on foot.
    current_affairs: [{ when: () => true, step: /^Follow the Current duck\b/i, walk: true, text: "Sail after the Current duck to where it ends up, south-west of Entrana.", targets: [{ kind: "tile", x: 2802, y: 3322, plane: 0 }] }],
    // The hides tanned, the guide still says to have them tanned.
    lunar_diplomacy: [[1733, "Needle", 1], [1734, "Thread", 4]].map(([id, name, count]) => ({ when: (v, { countId }) => sews(countId, id), step: SEWN, text: "Get " + name.toLowerCase() + " for the lunar clothes.", get: { name, id, count } }))
        // "Bring all the items": which, the guide does not say, and some went to the bank for room.
        .concat(LUNAR_WEAR.map(([id, name, given]) => ({ when: (v, { countId }) => Boolean(countId) && v(given) !== 1 && !countId(id), step: /^Bring all the items to the Oneiromancer\b/i, text: "Get the " + name.toLowerCase() + " for the Oneiromancer.", get: { name, id, count: 1 } })))
        .concat([[9097, "Lunar Torso"], [9098, "Lunar Trousers"], [9099, "Lunar Gloves"], [9100, "Lunar Boots"]].map(([id, choice]) => ({ when: (v, { countId }) => sews(countId, id), step: SEWN, text: "Use the needle on the suqah leather.", choice, mix: [{ name: "Needle", id: 1733 }, { name: "Suqah leather", id: 9081 }] }))),
    // The guide asks for the tools once down there, and the only way back for them is Home Teleport.
    in_aid_of_the_myreque: [{ when: v => v(1982) === 1, step: /^Use the key on the keyhole near Drezel/i, object: true, text: "Climb down the trapdoor to the library.", brings: /^$/, targets: [{ kind: "object", id: 12762, ids: [12762, 12763], x: 3441, y: 9899, plane: 0 }] }, ...[["Spade", 952, ["Spade"]], ["Bronze pickaxe", 1265, ["Bronze", "Iron", "Steel", "Black", "Mithril", "Adamant", "Rune", "Dragon", "Infernal", "Crystal"].map(n => n + " pickaxe")], ["Bucket", 1925, ["Bucket", "Bucket of rubble"]]]
        .map(([name, id, any]) => ({ when: (v, { has }) => !any.some(n => has(n)), step: /^Enter the trapdoor\b/i, text: "Get a " + lower(name) + " to clear the cellar.", get: { name, id, count: 1 } })).concat(FULL_BUCKETS,
        // The guide lists the wares and leaves the crate out of it (seen live: a tinderbox on a bronze axe, 275 times).
        [["Tinderbox", 590, 1993, 3], ["Bronze axe", 1351, 1991, 10], ["Raw mackerel", 353, 1992, 10], ["Thin snail", 3363, 1992, 10], ["Lean snail", 3365, 1992, 10], ["Fat snail", 3367, 1992, 10]].map(([name, id, put, all]) => ({
        when: (v, { has, trail }) => Boolean(has?.("Crate") && has(name)) && v(put) < all && !(id === 353 && (SNAILS.some(n => has(n)) || noMackerel(v, trail))), step: name === "Raw mackerel" ? /^Fill the crate with (?!.*and 10 raw snails)/i : /^Fill the crate with/i,
        text: "Use the " + name.toLowerCase() + " on the crate.", choice: ["Yes, I'll fill the crate."], mix: [{ name, id }, { name: "Crate", id: 7630 }] })),
        // Aurel asks for one or the other, and the guide says either.
        [{ when: (v, { has, trail }) => Boolean(has?.("Crate")) && !SNAILS.some(n => has(n)) && noMackerel(v, trail), step: /^Fill the crate with/i, text: "Get snails for the crate.", get: { name: "Thin snail", id: 3363, count: 10 } }],
        [{ when: (v, { has }) => Boolean(has?.("Crate")) && !SNAILS.some(n => has(n)) && v(1992) < 10, step: /^Fill the crate with .*and 10 raw snails/i, text: "Get snails for the crate.", get: { name: "Thin snail", id: 3363, count: 10 } }],
        // The guide's piece of wall has no name or option here: the bank's own is "Damaged wall" (seen live: the bank booth beside it, 930 times).
        [{ when: () => true, step: /^Repair the bank's outside wall/i, object: true, text: "Repair the bank's damaged wall.", choice: "Yes.", brings: /^$/, targets: [{ kind: "object", id: 12760, ids: [12760, 12787], x: 3491, y: 3211, plane: 0 }] }],
        // Ivan flees when he is hurt with nothing to eat, and the swamp is then empty; only words ask for it ("You can give him ... salmon").
        [{ when: (v, { has }) => v(2005) < IVAN_EATS && !has("Salmon"), step: /^Talk to Ivan in the Myreque Hideout\b/i, text: "Get salmon for Ivan.", get: { name: "Salmon", id: 329, count: IVAN_EATS } },
        { when: (v, { has }) => v(2005) < IVAN_EATS && has("Salmon"), step: /^Talk to Ivan in the Myreque Hideout\b/i, text: "Use the salmon on Ivan.", choice: "Yes, I'll offer all of this food item in my inventory to Ivan.", uses: { name: "Salmon", id: 329 }, targets: [{ kind: "npc", id: 5053, ids: [5053], x: 3506, y: 9837, plane: 0 }] },
        { when: (v, { here, seesNpc }) => (here?.x ?? 0) >= 6400 && Boolean(seesNpc) && ![4441, 4442, 4443].some(id => seesNpc(id)), step: /^Kill the juvenates\b/i, object: true, text: "Leave the swamp by the exit path.", brings: /^$/, targets: [{ kind: "object", id: 12820, ids: [12820] }] }])],
    // "Ranged combat gear" is no item: a champion whose burst hits whoever stands within four tiles.
    beneath_cursed_sands: [
        // The guard's fight is fought in a copy of the necropolis; who left it is taken back there by Maisa.
        { when: (v, { here }) => here && here.x < 6400, step: /^Fight the Head Menaphite Guard\b/i, text: "Talk to Maisa outside the necropolis.", targets: npcAt(11474, 3326, 2741, 0) },
        ...[["Rune crossbow", 9185, 1], ["Runite bolts", 9144, 200]].map(([name, id, count]) => ({ when: (v, { here, has }) => (here?.x ?? 0) < 6400 && !has(name), step: /^(?:Return to the Ruins of Ullek|Enter the dungeon)\b/i,
        text: "Get " + name.toLowerCase() + " for the champion.", get: { name, id, count } }))],
    // Koschei stays where a fight was left, out of the guide's sight from the arena's other end.
    fremennik_trials: [[2659, 2673, 2648, 10086], [2641, 2658, 2668, 10092]].map(([x1, x2, x, y]) => ({ when: (v, { here, trail }) => within(here, [x1, x2, 10064, 10100]) && here.z === 2 && trail.length >= 3 && trail.slice(-3).every(t => /^qh-watch\b/.test(t)),
        step: /^Wait for Koschei\b/i, walk: true, text: "Look for Koschei at the other end of the arena.", targets: [{ kind: "tile", x, y, plane: 2 }] })),
    garden_of_tranquillity: [{ when: (v, { seesNpc }) => Boolean(seesNpc?.(1394)), step: /^Push the trolley\b/i, haul: true }, { when: (v, { has }) => !has("White tree shoot"), step: /^Use the shoot on a plant pot/i, text: "Use secateurs on the white tree on top of Ice Mountain.", uses: { name: "Secateurs", id: 5329 }, targets: [{ kind: "object", id: 9263, ids: [9263], x: 3008, y: 3498, plane: 0 }] }],
    // A name searched for whose talk was cut short stays at 1, and Dr Banikan says no more of it: searched for again (rsprox 1703).
    desert_treasure_ii: [{ when: (v, { trail }) => trail.length >= 3 && trail.slice(-3).every(t => /Shadow Blocker from the workbench/i.test(t)), step: /^Get the Shadow Blocker from the workbench/i, object: true, text: "Pick up the shadow blocker.", targets: [{ kind: "object", id: 48213, ids: [48213], x: 2606, y: 6359, plane: 0 }] },
        { when: (v, { here, sees }) => Boolean(sees) && within(here, [2342, 2352, 6352, 6366]) && !sees(48258), step: /^Unlock the door inside the furnace building/i, walk: true, text: "Go through the open door of the furnace building.", targets: [{ kind: "tile", x: 2353, y: 6361, plane: 0 }] },
        ...totemRunes, ...[["Vardorvis", 15111], ["Perseriya", 15112], ["Sucellus", 15113], ["Whisperer", 15114]].map(([name, bit]) => ({ when: v => v(bit) === 1, step: new RegExp("^Ask Dr Banikan about " + name + "\\b", "i"), object: true, choice: "Yes.", text: "Operate the golem, and search for the term : \"" + name + "\".", targets: [{ kind: "object", id: GOLEM[0], ids: GOLEM, x: 2783, y: 6444, plane: 0 }] }))],
    taste_of_hope: [...enchantRunes("emerald", [["Cosmic rune", 564, 1], ["Air rune", 556, 3]]),
        // The guide has the fight in a copy of the square; here he stands where he spoke. What it brings (the flail) is brought still.
        { when: v => v(6396) === 140, step: /^Talk to Kael outside/i, text: "Defeat Ranis.", brings: /^$/, targets: [{ kind: "npc", id: 8244, ids: [8244, 8245, 8246, 8247, 8248], x: 3649, y: 3227, plane: 0 }] }],
    ghosts_ahoy: ECTO_TOKENS,
    great_brain_robbery: [{ when: (v, { countId }) => Boolean(countId) && countId(10891) < 10, step: /^Either buy 10 wooden cats\b/i, text: "Get 10 wooden cats.", get: { name: "Wooden cat", id: 10891, count: 10 } },
        { when: (v, { seesNpc }) => Boolean(seesNpc) && seesNpc(547) && !seesNpc(600), step: /^Defeat the barrelchest\b/i, text: "Talk to Mi-Gor.", targets: [{ kind: "npc", id: 547, ids: [547] }] },
        { when: (v, { has }) => has("Prayer book"), step: /\brecite the prayer book\b/i, text: "Use the 'recite' option on the prayer book.", clicks: { name: "Prayer book", id: 10890 } }, { when: (v, { has }) => has("Holy symbol"), step: /^Speak to Brother Tranquility to transport to Harmony/i, puts: [1718] }],
    the_fremennik_exiles: [{ when: (v, { has }) => !has("Fremennik shield"), step: /^You can get a fremennik shield/i, text: "Get a Fremennik shield.", get: { name: "Fremennik shield", id: 3758, count: 1 } }],
    // The guide's tile is the island's middle, and she is laid down there from the bag. Once challenged the Kendal has no more to say.
    mountain_daughter: [{ when: (v, { trail }) => /FAILED: .*Pick up the Corpse of Woman/i.test(trail.at(-1) ?? ""), step: /^Pick up the Corpse of Woman/i, text: "Leave the cave.", object: true, targets: [{ kind: "object", id: 5858, ids: [5858], x: 2805, y: 10104, plane: 0 }] },
        { when: (v, { here, has }) => has("Corpse of woman") && here?.x >= 2779 && here.x <= 2785 && here.y >= 3691 && here.y <= 3697, step: /\bbury the corpse\b/i, text: "Bury the corpse of woman.", targets: [] },
        { when: v => v(268) === 1, step: /^Speak to the Kendal, then kill him/i, text: "Kill the Kendal.", targets: [{ kind: "npc", id: 1377, ids: [1377, 1378, 2019], x: 2788, y: 10081, plane: 0 }] }],
    // The guide's bridge asks for its second rung only, and its tree is the one at the south end: on the mended bridge the way on is the north one.
    in_search_of_the_myreque: [{ when: (v, { here }) => v(178) === 1 && (here?.z ?? 0) === 0 && here?.x === 3502 && here.y >= 3427 && here.y <= 3430, text: "Climb down the tree at the far end of the bridge.", object: true,
        targets: [{ kind: "object", id: 5003, ids: [5003], x: 3502, y: 3431, plane: 0 }] }],
    // Lazim only says what he thinks of the head: it goes on the statue by hand. The four heads are one name, each its own id.
    // The guide lists "Runes to cast ...", which it cannot name: a dozen bolts of each kind before the temple, and in there those of the cast itself.
    enakhras_lament: [{ when: v => v(1602) >= 4, step: /^Take sandstone from the nearby rubble/i, text: "Talk to the Boneguard to finish the quest.", targets: [{ kind: "npc", id: 3577, ids: [3577, 3578], x: 3105, y: 9297, plane: 1 }] }, { when: (v, { has }) => !has("Sandstone (5kg)"), step: /^Take sandstone from the nearby rubble/i, object: true, text: "Take a rock from the rubble.", targets: tunnelLoc(34663, 3108, 9295, 1) }, ...[6989, 6990, 6991, 6992].map(id => ({ when: (v, { trail, countId }) => Boolean(countId) && countId(id) > 0 && /\bLazim@.*\(Give Lazim the head/i.test(trail.at(-1) ?? ""), step: /^Give Lazim the head/i,
        text: "Use the stone head on the statue.", uses: { name: "Stone head", id }, targets: [{ kind: "object", id: 10952, ids: [10952], x: 3190, y: 2926, plane: 0 }] })),
        ...[["Fire rune", 554, 50], ["Air rune", 556, 70], ["Earth rune", 557, 16], ["Chaos rune", 562, 30]].flatMap(([name, id, count], i) => [
        { when: (v, { countId, here }) => Boolean(countId) && here?.y < 5000 && countId(id) < count, text: "Get the runes for the temple's spells.", get: { name, id, count } },
        ...[[/^Cast a fire spell/i, [4, 3, 0, 1]], [/^Cast an air spell/i, [0, 2, 0, 1]], [/^Cast crumble undead/i, [0, 2, 2, 1]]].map(([step, one]) => ({ when: (v, { countId }) => Boolean(countId) && countId(id) < one[i], step, text: "Get the runes for the spell.", get: { name, id, count } }))])],
    creature_of_fenkenstrain: [{ when: () => true, step: /^Go back to the first floor of the castle and talk to Dr/i, text: "Talk to Dr Fenkenstrain.", targets: npcAt(2014, 3551, 3550, 0) }],
    // Shaped on the Fishing Platform (their step names no place): off it, as LET_OUT, for an altar or for essence.
    // "I'd better carry my CommOrb so that Savant can see what's going on" (seen live: two of four bots, forty tries each).
    the_slug_menace: [{ when: (v, { countId }) => Boolean(countId) && countId(9681) + countId(6635) === 0, step: /^Enter the wall just east of where you come down/i, text: "Talk to Sir Tiffy Cashien in Falador Park for another CommOrb.", targets: [{ kind: "npc", id: 4687, ids: [4687, 8045, 8157, 8165, 8173, 11021], x: 2997, y: 3373, plane: 0 }] },
        { when: (v, { here, countId }) => Boolean(countId) && within(here, JEB.here) && (countId(7936) + countId(1436) === 0 || SHAPED.some(([, , , blank]) => countId(blank) > 0)), step: PAGES, text: JEB.text, targets: [JEB.by] }, ...shapedRunes],
    // Its tunnel is under a table until searched (2597 = 1) and opened (2); the guide draws a line through it, and the routes know only the open one
    // (seen live: four bots, 46 to 57 tries each, back and forth through the houses).
    // The canyon is behind the grapple tree, which the guide has only on the way to Longramble (seen live: four bots went out for food, 400 to 900 tries each).
    the_path_of_glouphrie: [{ when: (v, { here }) => Boolean(here) && !within(here, [2300, 2352, 3084, 3127]) && !within(here, [1460, 1550, 4200, 4300]), step: /^(?:Enter the sewer to the west|Talk to the Spirit Tree|Use the Crystal Chime on the Spirit Tree)/i,
        object: true, text: "Grapple the tree south of Longramble.", targets: [{ kind: "object", id: 49908, ids: [49908], x: 2333, y: 3077, plane: 0 }] }],
    // The seed that is planted is called a Consecration seed.
    roving_elves: [{ when: () => true, step: /^Plant the consecrated seed/i, text: "Use the 'plant' option on the consecration seed.", clicks: { name: "Consecration seed", id: 4206 } }],
    // Out of Meiyerditch (healed, or dead) before its base is found, the guide goes on along the walls: the boat first.
    // The castle is drawn on three tiles only, and the step's own words are a line on the panel: walked to within two of it and left.
    // The book lies where no walk reaches it, and its name is not the guide's.
    darkness_of_hallowvale: [...workMine(), { when: () => true, step: /^Telegrab the Haemalchemy book/i, walk: true, text: "Cast the Telekinetic Grab spell on the Haemalchemy volume 1.", targets: [{ kind: "tile", x: 3628, y: 9690, plane: 0 }] }, ...[[/^Sketch the north side of Castle Drakan/i, 3556, 3379], [/^Sketch the west side of Castle Drakan/i, 3522, 3357], [/^(?:Sketch|Finish sketching) the south side of Castle Drakan/i, 3572, 3331]].flatMap(([step, x, y]) => {
        const on = here => here?.x === x && here?.y === y && (here.z ?? 0) === 0, holds = has => has("Charcoal") && has("Papyrus");
        return [{ when: (v, { here, has }) => on(here) && holds(has), step, text: "Use the charcoal on the papyrus.", mix: [{ name: "Charcoal", id: 973 }, { name: "Papyrus", id: 970 }] },
            { when: (v, { here, has }) => Boolean(here) && !on(here) && holds(has), step, walk: true, text: "Stand on the marked spot to sketch the castle.", targets: [{ kind: "tile", x, y, plane: 0 }] }]; }), { when: (v, { here }) => Boolean(here) && !within(here, [3586, 3643, 3157, 3330]), step: /^(?:Follow the path to the Meiyerditch|Continue until you reach a wall|Repair the ladder downstairs|Use a knife on the wall you eventually|Press the decorated wall)/i,
        object: true, text: "Board the boat.", targets: [{ kind: "object", id: 12945, ids: [12945], x: 3523, y: 3170, plane: 0 }] }, ...[["Search the table.", 0], ["Open the trapdoor under the table.", 1]].map(([text, found]) => ({ when: (v, { here }) => (here?.z ?? 0) === 0 && within(here, [3597, 3604, 3213, 3218]) && v(2597) === found,
        step: /^Follow the path to the Meiyerditch Myreque base/i, text, targets: [{ kind: "object", id: 18083, ids: [18083], x: 3598, y: 3216, plane: 0 }] }))],
    // The hideout's last stand is words only. The bloodvelds (16143) burst on whoever is beside them: left to come.
    // "Any monsters": the temple spiders, the weakest there that no red dragon stands beside. The game drops the page it has fewest of.
    in_search_of_knowledge: [[23510, "Tattered moon page", 23504, "Tome of the Moon"], [23512, "Tattered sun page", 23506, "Tome of the Sun"], [23514, "Tattered temple page", 23508, "Tome of the Temple"]]
        .map(([id, name, tome, book]) => ({ when: (v, { has }) => has(name) && has(book), step: FOR_PAGES, text: "Use the " + name.toLowerCase() + " on the tome.", mix: [{ name, id }, { name: book, id: tome }] }))
        .concat([{ when: () => true, step: FOR_PAGES, text: "Kill a temple spider for a tattered moon page, a tattered sun page or a tattered temple page.", brings: /^$/, targets: npcAt(8703, 1833, 9957, 0) }]),
    // It lights up nothing to click, and out of the trek there is a path to leave by.
    sins_of_the_father: [...enchantRunes("ruby", [["Cosmic rune", 564, 1], ["Fire rune", 554, 5]]), { when: (v, { countId }) => Boolean(countId) && [24673, 24674, 24675].some(id => !countId(id)), step: /^Talk to Veliaf outside the church in Slepe\b/i, object: true, text: "Open the chest in Old Man Ral's basement for the vyre noble clothes.", brings: /^$/, targets: [{ kind: "object", id: 37986, ids: [37986, 37987], x: 3600, y: 9617, plane: 0 }] },
        // Nobody gets through the cracked wall undisguised; the same chest has the scented set by then (searchDisguiseChest).
        { when: (v, { has, worn }) => ["Vyre noble top", "Vyre noble legs", "Vyre noble shoes"].some(n => !has(n) && !worn(n)), step: /^(?:Go to Darkmeyer\b|Speak to (?:Desmodus Lasiurus|Mordan Mikazsi|Maria Gadderanks)\b)/i, object: true, text: "Open the chest in Old Man Ral's basement for the vyre noble clothes.", brings: /^$/, targets: [{ kind: "object", id: 37986, ids: [37986, 37987], x: 3600, y: 9617, plane: 0 }] },
        { when: () => true, step: /^Combine the vines together/i, text: "Use the short vines on each other.", mix: [{ name: "Short vine", id: 7778 }, { name: "Short vine", id: 7778 }] }],
    // Ivan takes nobody back to Castle Drakan but in the vyre noble outfit; the guide says so for the first trip alone.
    // The dungeon's south stairs, the guide's, lead nowhere in the game yet; the north ones do.
    the_blood_moon_rises: [
        { when: () => true, step: /^Rotate the hand$/i, lights: castleClock },
        { when: () => true, step: /^Pray at the shrine to let your Drakan's Medallion\b/i, object: true, text: "Pray at the shrine in the castle's lobby.", brings: /medallion/i, targets: [{ kind: "object", id: 61226, ids: [61225, 61226], x: 3168, y: 7707, plane: 0 }] },
        ...[[15541, 61642, 7391, "third"], [15542, 61643, 7390, "fourth"], [15539, 61640, 7393, "first"], [15540, 61641, 7392, "second"]].map(([bit, id, y, which]) => ({ when: v => v(bit) === 1, step: /^Investigate the throne/i, object: true, text: "Pull the lever of the " + which + " bust.", targets: tunnelLoc(id, 2317, y, 0) })),
        { when: (v, { here }) => within(here, [3142, 3187, 7569, 7595]), step: /^Enter the trapdoor behind Canifis/i, object: true, text: "Climb up the stairs.", targets: tunnelLoc(61208, 3147, 7585, 0) },
        { when: () => true, step: /^Climb up the stairs to the Castle Drakan lobby/i, object: true, text: "Climb up the stairs.", targets: [{ kind: "object", id: 61208, ids: [61208], x: 3147, y: 7585, plane: 0 }] },
        { when: () => true, step: /^Talk to Ivan in the Myreque Hideout\b.*\bto return to the Castle Drakan courtyard/i, puts: [24676, 24678, 24680] },
        { when: () => true, step: /^Kill the vyrewatches and defend Ivan/i, text: "Kill the vyrewatches around Ivan.", brings: /^$/,
        targets: [{ kind: "npc", id: 16139, ids: [16139, 16141, 16142, 16144, 16145, 16147], x: 3573, y: 3358, plane: 0 }] }],
    // He wants a pie of his own before he looks at the axe, which the guide only lists for the whole quest.
    // Its cat ran off when it died (varp 447: who follows).
    ictlharins_little_helper: [{ when: v => v(418) === 24, step: /^Leave the pyramid/i, object: true, text: "Open the eastern room's door.", targets: tunnelLoc(44060, 3306, 9199, 0) },
        { when: (v, { varp, has }) => !(varp(447) > 0) && !CATS.some(has), step: /^(?:Talk to the (?:Sphinx|Wanderer)|Enter the (?:rock west|pyramid in))\b/i, text: "Talk to Gertrude west of Varrock.", choice: ["Do you have any more kittens?", "Yes please."],
        targets: [{ kind: "npc", id: 7723, ids: [7723, 7284], x: 3148, y: 3413, plane: 0 }] },
    // Dropped anywhere but in its own room, behind the west door's puzzle (varbit 418: 12, 13 once open), the jar is dust; the pyramid's door and the High Priest give another.
    { when: (v, { has }) => !has("Canopic jar"), step: JAR_BACK, text: "Climb up the ladder.", object: true, targets: [{ kind: "object", id: 6645, ids: [6645], x: 3277, y: 9172, plane: 0 }] },
    { when: v => v(418) === 12, step: JAR_BACK, text: "Open the western door.", object: true, targets: [{ kind: "object", id: 44059, ids: [44059], x: 3280, y: 9199, plane: 0 }] }],
    // The guide's tile is the fire altar; what is clicked is a wall (4068 broken, 4069-4077 as it is built up, 4078 whole: Reinforce).
    shades_of_mortton: [{ when: () => true, step: /^(?:Repair the temple|Keep repairing the temple)/i, ...TEMPLE_WALL },
        // It crumbles between the repair and the light, and the guide still says to light it.
        { when: (v, { sees }) => Boolean(sees) && sees(4092), step: /^Light the fire altar/i, ...TEMPLE_WALL },
        // One step for the whole pyre: with its logs laid (4094-4099 by their wood) the guide asks for logs again, never for the remains or the light.
        { when: (v, { sees }) => Boolean(sees) && PYRE_READY.some(sees), step: PYRE_STEP, object: true, text: "Light the funeral pyre.", targets: [{ kind: "object", id: PYRE_READY[0], ids: PYRE_READY }] },
        { when: (v, { sees, countId }) => Boolean(sees) && countId?.(3438) === 0 && PYRE_LAID.some(sees), step: PYRE_STEP, text: "Use a loar remain on the pyre.", uses: { name: "Loar remains", id: 3396 }, targets: [{ kind: "object", id: PYRE_LAID[0], ids: PYRE_LAID }] }],
    // "Two combat styles", which the guide has no item for: runes for Fire Bolt beside the weapon (Questing.otherStyle).
    // Each moon's arena is behind the statue of its hall; the guide only says to defeat it (tiles: the cache map, the arena's own from TSPS).
    perilous_moons: [["blue", 51373, 1439, 9659, h => h.y < 9663], ["blood", 51372, 1410, 9631, h => h.x > 1408], ["eclipse", 51374, 1467, 9631, h => h.x < 1471]]
        .map(([moon, id, x, y, outside]) => ({ when: (v, { here }) => Boolean(here) && outside(here), step: new RegExp("^Defeat the " + moon + " moon", "i"), object: true, choice: "Yes. I know that dropped items may be irretrievable.",
            text: "Use the statue and kill the " + moon + " moon (level 329).", targets: [{ kind: "object", id, ids: [id], x, y, plane: 0 }] })),
    // The guide knows no words of a guilty Adrius: heard out twice and still to be asked, it is him.
    the_heart_of_darkness: [
        ...PLATFORMS,
        { when: () => true, step: /^Enter the temple to the east of the tower for a cutscene/i, text: "Talk to Forebearer Fides.", brings: /^$/, targets: [{ kind: "npc", id: 13715, ids: [13715], x: 1685, y: 3247, plane: 0 }] },
        { when: (v, { trail }) => trail.some(t => /moved on: Talk to Tenoch\b.*\bafter: Talk to Eleuia\b/.test(t)) && !trail.some(t => /\(Accuse Adrius\b/.test(t)), step: /^Talk to Tenoch/i, text: "Accuse Adrius.", choice: ["Yes.", "Choose Adrius."], targets: [{ kind: "npc", id: 13782, ids: [13782], x: 1645, y: 3220, plane: 2 }] },
        { when: (v, { trail }) => trail.length >= 2 && trail.slice(-2).every(t => /Adrius@.*\(Talk to Adrius\.\)/.test(t)), step: /^Talk to Adrius/i, text: "Accuse Adrius.", choice: ["Yes.", "Choose Adrius."], targets: [{ kind: "npc", id: 13782, ids: [13782], x: 1645, y: 3220, plane: 2 }] },
        { when: () => true, step: /^Travel on Renu to the Quetzacalli Gorge/i, text: "Travel to the Quetzacalli Gorge.", walk: true, targets: [{ kind: "tile", x: 1499, y: 3221, plane: 0 }] }],
    // Only magic touches Kolodion, and "Runes for fighting Kolodion" names none: a hundred Fire Blasts (Questing.castOut), got before the Wilderness.
    mage_arena_i: [["Fire rune", 554, 500], ["Air rune", 556, 400], ["Death rune", 560, 100]]
        .map(([name, id, count]) => ({ when: (v, { countId, varp }) => Boolean(countId) && (varp?.(267) ?? 0) < 6 && countId(id) < count / 4, step: /^(?:Pull the lever in the building north of the Mage Arena|Talk to Kolodion, ready|Defeat Kolodion's)/i, text: "Get runes for fighting Kolodion.", get: { name, id, count } })),
    // The guide marks where each follower may come up on its own map, and names no runes: got first, then the symbol is read (Symbol.LivingPlayer).
    mage_arena_ii: ["Saradomin", "Guthix", "Zamorak"].flatMap((god, i) => {
        const step = new RegExp("\\blocate the " + god + " boss\\b", "i"), staff = [god + " staff", 2415 + i, 1], find = "Locate the " + god + " boss with the Enchanted symbol.", there = here => Enchanted.inWild(here);
        return [...[["Blood rune", 565, 300], ["Air rune", 556, 400], ["Fire rune", 554, 400], ["Prayer potion(4)", 2434, 4], ["Shark", 385, 12], staff].map(([name, id, count]) => ({ step, text: "Get what the " + god + " boss takes.", get: { name, id, count },
            when: (v, { countId, worn, here }) => Boolean(countId) && !(id === staff[1] && worn?.(name)) && (there(here) ? id === 385 && countId(id) < 1 : countId(id) < Math.ceil(count / 3)) })),
        { step, when: (v, { here }) => !there(here), text: "Bank everything besides the Enchanted symbol, " + god + " staff, Blood rune, Air rune, Fire rune, Law rune, Prayer potion(4), Prayer potion(3), Knife and some food. " + find, mix: [{ name: "Enchanted symbol", id: 21800 }] },
        { step, when: () => true, text: find, mix: [{ name: "Enchanted symbol", id: 21800 }] }];
    }),
    // "Runes for casting each of the 4 blast spells" names none: a dozen casts of each, for the splashes (Questing.fourBlasts).
    family_crest: [["Air rune", 556, 156], ["Water rune", 555, 36], ["Earth rune", 557, 48], ["Fire rune", 554, 60], ["Death rune", 560, 48]]
        .map(([name, id, count]) => ({ when: (v, on) => Boolean(on.countId) && on.countId(id) < count / 3, step: /\bready to kill Chronozon\b/i, text: "Get runes for the four blast spells.", get: { name, id, count } })),
    twilights_promise: [{ when: () => true, step: /^Travel with Renu to Teomat/i, text: "Fly to the Teomat.", walk: true, targets: [{ kind: "tile", x: 1437, y: 3171, plane: 0 }] },
        ...[["Air rune", 556, 120], ["Fire rune", 554, 160], ["Chaos rune", 562, 40]].map(([name, id, count]) => ({ when: (v, on) => Boolean(on.countId) && on.countId(id) < count / 2, step: /^Enter the Colosseum\b|\bin the north training room\b/i, text: "Get runes for a second combat style.", get: { name, id, count } }))],
    giant_dwarf: [{ when: (v, { has }) => v(580) === 0 && !has("Redberry pie"), step: /^Talk to Thurgo\b/i, text: "Get a redberry pie for Thurgo.", get: { name: "Redberry pie", id: 2325, count: 1 } }],
    // "Magic or ranged combat gear" is no item: what reaches the two snipers across the tower's gap, for any level.
    another_slice_of_ham: [{ when: (v, { has }) => !has("Shortbow"), step: SNIPERS, text: "Get a bow for the snipers.", get: { name: "Shortbow", id: 841, count: 1 } },
        { when: (v, { has }) => !has("Iron arrow"), step: SNIPERS, text: "Get arrows for the snipers.", get: { name: "Iron arrow", id: 884, count: 100 } }, ...ZANIK_AGAIN,
        // In the side room it waits as behind the crate: the same play goes on (Sneaking.pastGuards).
        { when: () => true, step: /^Wait for the guards to go around the corner/i, text: "Hide behind the marked crate, and wait for the guards.", object: true, targets: [{ kind: "object", id: 23283, ids: [23283], x: 2408, y: 5538, plane: 0 }] }],
    // "Catch two", with the box trap it carries: an item to get, however it can (Hunter plays the trap).
    tai_bwo_wannai_trio: [{ when: (v, { has }) => !has("Raw karambwan"), step: /^Fish raw Karambwan next to/i, text: "Get raw karambwan.", get: { name: "Raw karambwan", id: 3142, count: 1 } }],
    // Three thickets in a row before the Tyras Camp, the guide naming the first all along ("Use the barrel bomb" on it, too).
    regicide: [{ when: (v, { has }) => has("Barrel bomb") && !has("Cooked rabbit"), step: /^Enter the Underground Pass/i, text: "Get a cooked rabbit for the guard.", get: { name: "Cooked rabbit", id: 3228, count: 1 } },
        { when: (v, { here }) => within(here, [2232, 2317, 3111, 3173]), step: /\bnorth of the Tyras Camp\b/i, text: "Through the dense forest to the Tyras Camp.", walk: true, targets: [{ kind: "tile", x: 2230, y: 3149, plane: 0 }] },
        { when: (v, { here }) => within(here, [2226, 2239, 3144, 3153]), step: /^Report back to Lord Iorwerth/i, text: "Back through the dense forest.", walk: true, targets: [{ kind: "tile", x: 2241, y: 3149, plane: 0 }] },
        { when: (v, { has }) => !has("Coal"), step: /^Operate the still/i, text: "Get coal for the still.", get: { name: "Coal", id: 453, count: 20 } }],
    // A filled bottle counts as a bottle for the guide.
    defender_of_varrock: [{ when: (v, { here }) => within(here, [3490, 3620, 4530, 4630]), step: /^Report back to Elias/i, object: true, text: "Climb up out of Zemouregal's base.", targets: tunnelLoc(50143, 3559, 4552, 0) },
        { when: (v, { has }) => !has("Bottle"), step: /^Collect the red mist/i, text: "Pick up another bottle.", targets: [{ kind: "item", id: 28804, ids: [28804], x: 3537, y: 4572, plane: 0 }] }],
    at_first_light: [{ when: () => true, step: /^Catch two Embertailed Jerboa/i, text: "Get two jerboa tails.", get: { name: "Jerboa tail", id: 29166, count: 2 } }],
    // "Both your tarromin potion", says the guide, and goes on after one: the second is for the bean stalk.
    grim_tales: [{ when: (v, { has }) => SHRINK.every(i => has(i.name)), step: /shrink/i, text: "Add the shrunk ogleroot to your other tarromin potion (unf).", mix: SHRINK },
        { when: (v, { has }) => !has("Shrink-me-quick"), step: /^Use a shrink potion on the bean stalk/i, text: "Add the shrunk ogleroot to a tarromin potion (unf).", mix: SHRINK }],
    // The guide's note only: the stout Khorvak wants is on the table beside him.
    forgettable_tale: [...tunnelSteps, { when: (v, { has, here }) => !has("Dwarven stout") && within(here, [2835, 2885, 9860, 9900]), step: /Khorvak under White Wolf Mountain/i, text: "Pick up the dwarven stout.", targets: [{ kind: "item", id: 1913, ids: [1913], x: 2863, y: 9875, plane: 0 }] }],
    secrets_of_the_north: [...islandSteps, ...valveSteps],
    // Freed (stage 26), she is gone and the guide still says her cell: past its guard, then to the high priest. The one in the cell is
    // another NPC than the one in the lab, whom the guide names.
    // The guide's list of dyes is in the note only, and inside there is no shop to go back to.
    land_of_the_goblins: [{ when: (v, { here }) => within(here, [3500, 3650, 4340, 4420]), step: /./, text: "Open the strange box.", object: true, targets: [{ kind: "object", id: 43246, ids: [43246], x: 3536, y: 4388, plane: 0 }] },
        { when: (v, { here }) => here && here.x >= 3712 && here.x <= 3775 && here.y >= 4288 && here.y <= 4351, step: /^Return to the goblin temple with some combat gear/i, text: "Enter the crypt.",
        targets: [{ kind: "object", id: 43088, ids: [43088], x: 3743, y: 4332, plane: 0 }], object: true, choice: "Yes." },
        ...[["Yellow", 1765, "Yurkolgokh"], ["Blue", 1767, "Ekeleshuun"], ["Orange", 1769, "Narogoshuun"], ["Purple", 1773, "Horogothgar"]].map(([colour, id, key]) => ({
        when: (v, { here, has }) => here && here.y < 5000 && !(here.x > 3700 && here.y > 4200) && !within(here, GOBLIN_CAVE) && ![colour + " dye", colour + " goblin mail", key + " key"].some(n => has(n)),
        step: /^Return to the goblin temple with all the dyes/i, text: "Get the " + lower(colour) + " dye.", get: { name: colour + " dye", id, count: 1 } })),
        ...brew(/^Return to the goblin temple with/i),
        { when: (v, { here }) => here && here.y < 5000 && !(here.x > 3700 && here.y > 4200), step: /^Return to the goblin temple with/i, object: true, text: "Enter the Goblin Cave east of the Fishing Guild.", targets: tunnelLoc(2, 2624, 3393, 0) },
        // In the cave the guide keeps those words and shows neither the potion nor the stairs.
        ...[[4, 26581], [3, 26583], [2, 26585], [1, 26587]].map(([doses, id]) => ({ when: (v, { here, countId }) => within(here, GOBLIN_CAVE) && v(13612) !== 1 && Boolean(countId?.(id)), step: /^Return to the goblin temple with/i, text: "Drink the goblin potion.", clicks: { name: "Goblin potion(" + doses + ")", id } })),
        { when: (v, { here }) => within(here, GOBLIN_CAVE) && v(13612) === 1, step: /^Return to the goblin temple with/i, object: true, text: "Go down the stairs to the goblin temple.", targets: tunnelLoc(43261, 2581, 9853, 0) },
        { when: (v, { has }) => has("Whitefish") && DYED_MAIL.some(n => has(n + " goblin mail")), step: /^Bring the whitefish and .*goblin mail to Aggie/i, text: "Use the whitefish on Aggie.", uses: { name: "Whitefish", id: 26579 }, targets: [{ kind: "npc", id: 4284, ids: [4284, 120], x: 3086, y: 3258, plane: 0 }] },
        { when: (v, { here }) => v(13599) === 26 && inCells(here), step: /^Talk to Zanik in the cell/i, text: "Pass by the guard to leave the northeastern room.", targets: npcAt(11318, 3753, 4329, 0) },
        { when: v => v(13599) === 26, text: "Talk to High Priest Bighead.", targets: npcAt(11267, 3744, 4328, 0) }, { when: () => true, step: /^Talk to Zanik in the cell/i, text: "Talk to Zanik in the cell.", targets: npcAt(11264, 3755, 4340, 0) }],
    // Either answers for both, and TSPS counts only Adala's answer (a row in the plan's SDK gaps).
    death_on_the_isle: [{ when: (v, { trail }) => /^qh-npc FAILED: Patzi/.test(trail.at(-1) ?? ""), step: /^Interrogate Patzi and Adala/i, text: "Interrogate Patzi and Adala.", targets: npcAt(13820, 1447, 2935, 0) }],
    // The tree stands behind the edge, out of reach from the ledge; TSPS takes the rope at the cliff in front of it as well.
    // The rope tied (status 41) and not yet at Boulder, the guide starts the climb again: on from the ledge it stands on.
    // Past the fence the guide goes on only in a copy of the town, which TSPS has not: each piece of the way has its own row.
    making_friends_with_my_arm: [{ when: (v, { has }) => has("Weiss fire notes"), step: /^Talk to Snowflake\.$/i, text: "Read the Weiss fire notes.", targets: [] }, // she waits for it to be read
        { when: (v, { trail }) => /FAILED: Read Weiss fire notes\b/.test(trail.at(-1) ?? ""), step: /^Read the Weiss fire notes/i, text: "Talk to Snowflake.", targets: [{ kind: "npc", id: 8431, ids: [8431], x: 2872, y: 3934, plane: 0 }] }, // read already
        ...WEISS_WAY.map(([id, x, y, on, text]) => ({ when: (v, { here }) => v(6528) >= 50 && v(6528) < 76 && within(here, on), object: true, text, targets: [{ kind: "object", id, ids: id === 33331 ? [33331, 33238] : [id], x, y, plane: 0 }] })),
        ...[[33328, 2854, 3962, [2853, 2855, 3964, 3964], "Climb the rope."], [33190, 2855, 3961, [2853, 2855, 3961, 3963], "Cross the ledge."], [33191, 2859, 3961, [2857, 2860, 3961, 3962], "Climb the rockslide."], [33192, 2857, 3956, [2857, 2860, 3956, 3960], "Pass the fallen tree."]]
        .map(([id, x, y, on, text]) => ({ when: (v, { here }) => v(6528) === 41 && within(here, on), step: /^(?:Search the wrecked boat|Board Larry)/i, object: true, text, targets: [{ kind: "object", id, ids: [id], x, y, plane: 0 }] })),
        { when: (v, { here }) => v(6528) === 41 && within(here, [2851, 2881, 3946, 3957]), step: /^(?:Search the wrecked boat|Board Larry)/i, text: "Talk to Boulder.", choice: "You only need to let My Arm in, not me.", targets: [{ kind: "npc", id: 8442, ids: [8442], x: 2865, y: 3947, plane: 0 }] },
        { when: () => true, step: /^Use a rope on the nearby tree/i, text: "Use a rope on the cliff.", uses: { name: "Rope", id: 954 }, targets: [{ kind: "object", id: 33328, ids: [33328], x: 2854, y: 3962, plane: 0 }] }],
    // Any of its ways counts a point each; a raw lobster handed to him is one (64 are wanted).
    throne_of_miscellania: [{ when: (v, { countId }) => countId?.(377) > 0, step: /^Reach 75% support/i, text: "Get 20 raw lobsters and use them on Fisherman Frodi.", uses: { name: "Raw lobster", id: 377 }, targets: npcAt(3655, 2576, 3852, 0) },
        { when: () => true, step: /^Reach 75% support/i, text: "Get raw lobsters for Fisherman Frodi.", get: { name: "Raw lobster", id: 377, count: 20 } }],
    // The soap is on top of the basket only once its owner has been spoken to; the guide does not say so.
    // The guide has the naphtha made in one step. Its barrel lies in the orchard, its tar is Isafdar's; varbit 8448: the tar is in the still.
    mournings_end_part_i: [...[
        { when: (v, { has }) => (v(8448) === 1 || has("Barrel of coal tar")) && !has("Coal"), text: "Get coal for the still.", get: { name: "Coal", id: 453, count: 12 } },
        { when: v => v(8448) === 1, object: true, text: "Operate the still.", targets: tunnelLoc(4026, 2927, 3212, 0) },
        { when: (v, { has }) => has("Barrel of coal tar"), text: "Use the barrel of coal tar on the still.", uses: { name: "Barrel of coal tar", id: 3220 }, targets: tunnelLoc(4026, 2927, 3212, 0) },
        { when: (v, { countId }) => countId?.(3216) > 0, object: true, text: "Take coal tar in the barrel.", targets: tunnelLoc(3975, 2263, 3127, 0) },
        { when: () => true, text: "Pick up a barrel.", targets: [{ kind: "item", id: 3216, ids: [3216], x: 2487, y: 3371, plane: 0 }] }].map(r => ({ ...r, step: /^Make some Naphtha\b/i })),
        // The game heats it on this range and Lletya's alone (SDK row "naphtha-range").
        { when: () => true, step: /^Cook the toxic naphtha on a range/i, text: "Use the toxic naphtha on the range.", uses: { name: "Toxic naphtha", id: 6096 }, targets: [{ kind: "object", id: 26181, ids: [26181], x: 2547, y: 3322, plane: 0 }] },
        { when: (v, { trail }) => /FAILED: Laundry Basket@/.test(trail.at(-1) ?? ""), step: /^Search Tegid's laundry basket/i, text: "Talk to Tegid.", targets: [{ kind: "npc", id: 4766, ids: [4766], x: 2913, y: 3417, plane: 0 }] },
        { when: (v, { here, countId }) => inRantzCave(here) && [2871, 6085, 6086, 6087, 6088].some(id => countId?.(id) > 0), step: /^You need to make some dyed toads/i, object: true, text: "Leave Rantz's cave.", targets: [{ kind: "object", id: 3381, ids: [3380, 3381], x: 2647, y: 9377, plane: 0 }] }, ...DYED_TOADS, ...FIRED_AT],
    // The dispenser solves the mirrors here and opens the light door (varbit 1158; 1330: been through); the guide goes on with the puzzle.
    mournings_end_part_ii: [{ when: v => v(1158) === 1 && v(1330) !== 1, object: true, text: "Pass through the light door to the Death Altar.", targets: [{ kind: "object", id: 9788, ids: [9788], x: 1865, y: 4639, plane: 0 }] }],
    // Movario's pressure gauge: the guide names no menu line, and its door is the piece behind the one that opens. Once the weights balance the
    // player stands past that door, on a tile no way leads from ("You can now teleport out"): on to who wants the notes, by Home Teleport.
    // With the notes it is sent back to Thaerisk from the ground floor too, where nobody may teleport before that door: up to the painting.
    // Let out onto one tile by the balanced door, and the guide still weighs it: with the notes, on to Thaerisk.
    while_guthix_sleeps: [...[["Unpowered orb", 567, 1], ["Cosmic rune", 564, 3], ["Water rune", 555, 30]].map(([name, id, count]) => ({ when: (v, { countId }) => Boolean(countId) && (id === 555 ? [554, 555, 556, 557] : [id]).every(r => countId(r) < count),
            step: /^Cast one of the charge orb spells\b/i, text: "Get what charges an orb.", get: { name, id, count } })),
        { when: () => true, step: /^Use the sketch on Idria\b/i, text: "Talk to Idria.", brings: /^$/, targets: [{ kind: "npc", id: 13540, ids: [13540], x: 2989, y: 3342, plane: 0 }] }, { when: (v, { has }) => has("Snapdragon seed"), step: /^Get a snapdragon seed from Thaerisk/i, text: "Talk to Betty in Port Sarim's magic shop.", choice: "Could you help me make some enriched snapdragon?", brings: /^$/, targets: [{ kind: "npc", id: 5905, ids: [5905], x: 3014, y: 3258, plane: 0 }] },
        { when: (v, { trail }) => trail.filter(t => /Thaerisk@.*\(Get a snapdragon seed/i.test(t)).length >= 2, step: /^Get a snapdragon seed from Thaerisk/i, text: "Get a snapdragon seed for Betty.", get: { name: "Snapdragon seed", id: 5300, count: 1 } }, { when: (v, { here }) => here?.x === 4188 && here.y === 4953, step: /^(?:Cross over the broken wall|Take \d+ kg|Use all your weights|Drop some of the weights|Remove weights|Leave through the door in the north-east)/i, object: true, text: "Return to Thaerisk upstairs in Taverley with the notes.",
        targets: [{ kind: "object", id: 53347, ids: [53347], x: 2915, y: 3450, plane: 0 }] }, { when: (v, { here }) => within(here, [4160, 4223, 4928, 4991]) && !(here.z > 0), step: /^Return to Thaerisk upstairs in Taverley with the notes/i, object: true, text: "Climb up the spiral staircase.",
        targets: [{ kind: "object", id: 53924, ids: [53924], x: 4181, y: 4950, plane: 0 }] }, { when: (v, { here }) => within(here, [4168, 4190, 4948, 4960]) && here.z === 1, step: /^Take \d+ kg from the pile of weights/i, object: true, text: "Climb over the broken wall.",
        targets: [{ kind: "object", id: 53884, ids: [53884], x: 4179, y: 4947, plane: 1 }] }, ...[1, 2, 5].map(kilos => ({ when: () => true, step: new RegExp("^Take " + kilos + " kg from the pile of weights", "i"), object: true, text: "Take " + kilos + " kg from the pile of weights in the room.", choice: kilos + "kg weight.",
        targets: [{ kind: "object", id: 53935, ids: [53935], x: 4177, y: 4945, plane: 1 }] })),
        ...[["Climb over the broken wall.", 53884, 4179, 4948], ["Open the door in the north-east.", 53897, 4187, 4953]].map(([text, id, x, y], i) => ({
            when: (v, { here }) => i > 0 || here?.y <= 4946, step: /^Leave through the door in the north-east/i, object: true, text,
            targets: [{ kind: "object", id, ids: [id], x, y, plane: 1 }] }))],
    // The cart has no options: the bar is used on it.
    elemental_workshop_ii: [{ when: () => true, step: /^Place the elemental bar on the jig cart/i, text: "Use the elemental metal on the jig cart.", uses: { name: "Elemental metal", id: 2893 }, targets: [{ kind: "npc", id: 5221, ids: [5221], x: 1954, y: 5147, plane: 2 }] }],
    // Five for him to turn into chicken cages (Dialogue.OneSmallFavour.js); the guide has him only talked to.
    one_small_favour: [{ when: (v, { countId }) => Boolean(countId) && countId(424) < 5, step: /^(?:Return to Horvik\b|Talk to Horvik once more)/i, text: "Get the pigeon cages from behind Jerico's house for Horvik.", get: { name: "Pigeon cage", id: 424, count: 5 }, targets: [{ kind: "tile", x: 2618, y: 3324, plane: 0 }] }],
    // The guide has the step that gets the key, and goes past it to the locked door.
    eadgars_ruse: [
    // Its own fire burnt out and the guide still sees it: the trolls keep one burning.
    { when: (v, { sees }) => Boolean(sees) && !sees(26185), step: /^Use the troll thistle on the fire/i, text: "Use the troll thistle on the fire outside the Troll Stronghold.", uses: { name: "Troll thistle", id: 3262 }, targets: [{ kind: "object", id: 3769, ids: [3769], x: 2849, y: 3678, plane: 0 }] },
    // Eadgar keeps what he is given of his list and the guide does not see it: with the robe handed in, Tegid only says "I suppose it is". The rest goes to Eadgar.
    { when: (v, at) => ROBE_GIVEN(at) && at.here?.y > 6400, step: TO_TEGID, brings: ROBE, text: "Bring Eadgar all the listed items.", targets: [{ kind: "npc", id: 4118, ids: [4118], x: 2891, y: 10086, plane: 2 }] },
    { when: (v, at) => ROBE_GIVEN(at), step: TO_TEGID, brings: ROBE, text: "Climb to the top of Trollheim and enter Eadgar's cave.", object: true, targets: [{ kind: "object", id: 3759, ids: [3759], x: 2893, y: 3673, plane: 0 }] },
    { when: (v, { trail, has }) => !has("Cell key 2") && trail.filter(t => /^qh-npc .*(?:FAILED: Berry|moved on: Unlock Eadgar)/.test(t)).length >= 3, step: /^Unlock Eadgar's cell/i, text: "Kill Berry for a cell key.", targets: BERRY },
    { when: (v, { has }) => !has("Cell key 2"), step: /^Unlock Eadgar's cell/i, text: "Pickpocket Berry for a cell key.", targets: BERRY }],
    // Until Plague City's scroll is read he speaks of nothing else, and gives another to who asks.
    // Damis shows himself only to a wearer of the ring, and comes when it is put on in his room.
    desert_treasure_i: [{ when: (v, { countId }) => Boolean(countId) && countId(4657) > 0, step: /\bwait for Damis to spawn\b/i, puts: [4657] }],
    song_of_the_elves: [
        { when: (v, { here }) => v(SOTE) === 44 && boxed(here, 2539, 2554, 3310, 3330), step: TO_BED, text: "Kill the 10 mourners.", targets: foes([8844, 8845, 8846], 2547, 3315).slice(0, 1) },
        { when: (v, { here }) => v(SOTE) === 45 && boxed(here, 2539, 2554, 3310, 3330), step: TO_BED, text: "Enter the Mourner HQ's basement.", object: true, targets: [{ kind: "object", id: 35815, ids: [35815, 8783], x: 2542, y: 3327, plane: 0 }] },
        { when: (v, { here }) => v(SOTE) === 45 && boxed(here, 2024, 2056, 4616, 4664), step: TO_BED, text: "Kill the 11 mourners.", targets: foes([8844, 8845, 8846], 2039, 4636).slice(0, 1) },
        { when: (v, { here, trail }) => v(SOTE) === 48 && boxed(here, 2568, 2615, 3268, 3340, 1) && (here.z === 1 || /^qh-npc (?:FAILED|MISSING|UNREACHABLE): no (?:NPC|Paladin|Knight)/i.test(trail.at(-1) ?? "")), step: TO_BED, text: "Kill the 15 knights upstairs.", targets: foes([8850, 8852, 8849, 8851], 2577, 3293, 1).slice(0, 1) },
        { when: (v, { here }) => v(SOTE) === 48 && boxed(here, 2568, 2615, 3268, 3340, 1), step: TO_BED, text: "Kill the 15 knights in the courtyard and upstairs.", targets: foes([8849, 8850, 8851, 8852], 2584, 3290).slice(0, 1) },
        { when: (v, { trail, has }) => /^qh-npc FAILED: Edmond/.test(trail.at(-1) ?? "") && has("Ardougne teleport scroll"), step: /^Talk to Edmond/i, text: "Read the Ardougne teleport scroll.", targets: [] },
        { when: (v, { has }) => has("Ardougne knight platebody") && !has("Steel platelegs") && !has("Ardougne knight platelegs"), step: /^Return to Edmond in East Ardougne\./i, text: "Get steel platelegs for the disguise.", get: { name: "Steel platelegs", id: 1069, count: 1 } },
        { when: (v, { has }) => has("Ardougne knight platebody"), step: /^Return to Edmond in East Ardougne\./i, puts: [23785, 23787, 1069, 23789] }],
    // The route planner has no way over the wall of Elvarg's lair (a row in the plan's SDK gaps): climbed from the Karamja side.
    // The spawn does not wait: the mural brings it back, or reads on once it is dead.
    // The guide's maze is words and a line, whose last point lies in the room behind its tunnel; its end is the pipe.
    // Nothing is done to the doll before its journal is read (varbit 9133), which the guide does not say; both come again from the witch's chest.
    // The guide waits for a second player's key and candlestick; the game lets a Phoenix member round by Charlie alone (varp 188: 3 Alfonse, 4 Charlie), and Grip
    // is shot through the slit of the side room.
    hopespears_will: brew(/^(?:Drink the goblin potion|Enter the Goblin Cave)\b/i),
    heroes_quest: [...[["Maple shortbow", 853, 1], ["Steel arrow", 886, 100]].map(([name, id, count]) => ({ when: (v, { varp, has, worn }) => varp(188) >= 3 && !has(name) && !worn(name), step: OF_PARTNER, text: "Get a " + name.toLowerCase() + " for Grip.", get: { name, id, count } })),
        { when: (v, { varp }) => varp(188) === 3, step: OF_PARTNER, text: "Talk to Charlie the Cook in the back of the restaurant.", choice: ["I'm looking for a gherkin...", "I want to steal Scarface Pete's candlesticks."], targets: npcAt(4921, 2790, 3191, 0) },
        { when: (v, { varp, here }) => varp(188) >= 4 && (within(here, [2780, 2786, 3188, 3196]) || within(here, [2783, 2797, 3194, 3199])), step: OF_PARTNER, object: true, text: "Open the door to the north west.", targets: [{ kind: "object", id: 2622, ids: [2622], x: 2781, y: 3197, plane: 0 }] },
        { when: (v, { varp }) => varp(188) >= 4, step: OF_PARTNER, object: true, text: "Push the wall to enter Pete's garden.", targets: [{ kind: "object", id: 2629, ids: [2629], x: 2787, y: 3190, plane: 0 }] },
        { when: () => true, step: /^Wait for your partner to lure Grip\b/i, text: "Kill Grip with a ranged weapon.", shoot: true, targets: npcAt(4919, 2780, 3198, 0) }],
    // Another player's to give (Questing.handOver): asked for by the Varrock Museum's curator, where both gangs' members end up.
    shield_of_arrav: [{ when: () => true, step: /^Trade one of your certificate halves\b/i, text: "Swap certificate halves with a member of the other gang.", swap: "half" },
        { when: () => true, step: /^Get the weapon storeroom key from another player\b/i, text: "Ask a member of the Phoenix Gang for the weapon store key.", swap: "key" }],
    my_arms_big_adventure: [{ when: (v, { countId }) => countId?.(5348) > 0 && countId(5347) > 0, step: /^Repair the rake\b/i, text: "Use the rake head on the rake handle.", mix: [{ name: "Rake head", id: 5348 }, { name: "Rake handle", id: 5347 }] },
        // The tubers given (2799 at 8), the guide, which counts to 7, asks for the rake again.
        { when: v => v(2799) === 8, step: /^Give My Arm a rake\b/i, text: "Give My Arm a seed dibber.", uses: { name: "Seed dibber", id: 5343 }, targets: [{ kind: "npc", id: 742, ids: [742, 8411], x: 2829, y: 3695, plane: 0 }] },
        // Planted (9): the dwarf's scene, missed, waits for the next talk with him (selectMyArmVariant).
        { when: v => v(2799) >= 9, step: /^Give My Arm a rake\b/i, text: "Talk to My Arm.", brings: /^$/, targets: [{ kind: "npc", id: 742, ids: [742, 8411], x: 2829, y: 3695, plane: 0 }] }],
    underground_pass: [...[[1035, "Zamorak monk top"], [1033, "Zamorak monk bottom"]].map(([id, name]) => ({ when: (v, { countId, lies }) => Boolean(countId) && Boolean(lies?.(id)) && !countId(id), step: /\bKill a disciple of Iban and take their robes/i, text: "Take the disciple's " + name.toLowerCase() + ".", get: { name, id, count: 1 } })),
        { when: (v, { here, countId }) => Boolean(countId) && countId(1494) > 0 && !v(9133) && (inPass(here) || inCamp(here)), step: OF_DOLL, text: "Read the old journal.", clicks: { name: "Old journal", id: 1494 } },
        { when: (v, on) => inPass(on.here) && dollless(v, on), step: OF_DOLL, object: true, text: "Search the chest in the witch's house.", targets: tunnelLoc(3272, 2157, 4564, 1) },
        { when: (v, on) => inCamp(on.here) && dollless(v, on), step: OF_DOLL, object: true, text: "Climb up through the tunnel.", targets: tunnelLoc(3223, 2336, 9793, 0) },
        { when: (v, { here }) => within(here, [2440, 2502, 9700, 9730]), step: /^Enter the dungeon\b/i, walk: true, text: "Walk on to the bridge.", targets: [{ kind: "tile", x: 2460, y: 9717, plane: 0 }] },
        { when: () => true, step: /^Navigate the maze\b/i, object: true, text: "Enter the pipe to the next section.", targets: tunnelLoc(3237, 2418, 9605, 0) }],
    // Its varbit 15: the census found and not handed over. Lost, the marked bookcase gives it again.
    dragon_slayer_ii: [
        { when: (v, { has }) => !has("Chisel"), step: /^Use the glassblowing pipe on a dragonstone\b/i, text: "Get a chisel to cut the dragonstone.", get: { name: "Chisel", id: 1755, count: 1 } },
        { when: (v, { has }) => v(6107) === 15 && !has("Varrock census records"), step: /^Talk to Reldo again/i, object: true, text: "Search the bookcase for the census.", targets: tunnelLoc(32462, 3211, 3495, 0) },
        { when: (v, { here }) => here?.z === 3 && here.x >= 6400, step: /^Climb down to the bottom of the crypts/i, object: true, text: "Climb down the ladder.", targets: [{ kind: "object", id: 32399, ids: [32399], x: 1483, y: 9933, plane: 3 }] },
        { when: () => true, step: /^Use a catspeak amulet \(e\) to locate Bob the Cat\b/i, text: "Talk to Bob the Cat by the Varrock anvil.", brings: /^$/, targets: npcAt(8034, 3186, 3423, 0) },
        { when: (v, { here }) => here?.y > 10424 && here.y < 10490 && within(here, [3530, 3570, 10424, 10490]), step: /^Talk to Dallas in the far north of the room/i, object: true, text: "Climb up the staircase.", targets: tunnelLoc(32113, 3549, 10469, 0) },
        { when: () => true, step: /^(?:Drag to swap the highlighted tiles|Click the highlighted tiles to rotate)/i, object: true, text: "Complete the map.", targets: tunnelLoc(29910, 3763, 3868, 0) },
        { when: (v, { trail }) => /FAILED: no NPC 8056 in view/.test(trail.at(-1) ?? ""), step: /^Kill the spawn/i, object: true, text: "Inspect the mural.", targets: [{ kind: "object", id: 32203, ids: [32203], x: 2866, y: 9680, plane: 0 }] },
        { when: (v, { here }) => here?.y > 9595 && here.y < 9665 && here.x > 2820 && here.x <= 2846, step: /^Talk to Dallas in Elvarg's Lair/i, text: "Climb over the wall into Elvarg's lair.",
        targets: [{ kind: "object", id: 25161, ids: [25161], x: 2846, y: 9635, plane: 0 }] }],
    // Its scene over, the chamber's door is a plain one that a route leads through.
    // TSPS stays on 5 from Herman's plea until the Wise Old Man has heard of it; the guide sends it back to Herman for as long.
    swan_song: [{ when: v => v(2098) === 5, step: /^Talk to Herman Carnos outside/i, text: "Talk to the Wise Old Man in Draynor Village.",
        choice: ["Draynor Village", "You used to be a famous adventurer, didn't you?"], targets: npcAt(2108, 3089, 3253, 0) },
        // Four of the eight trolls stand outside the wall and four within, the hole between them; the guide knows only those within.
        { when: (v, { trail }) => v(2098) === 50 && /no NPC 4308 in view/.test(trail.at(-1) ?? ""), step: /^Kill the sea trolls/i, object: true, text: "Enter the Hole back out of the colony.", targets: tunnelLoc(12656, 2344, 3654, 0) },
        { when: (v, { here, trail }) => v(2098) === 50 && here?.y <= 3653 && !/no NPC 4308 in view/.test(trail.at(-1) ?? ""), step: /^Enter the Fishing Colony/i, text: "Kill the sea trolls outside the wall.", targets: npcAt(4308, 2331, 3652, 0) },
        { when: (v, { trail }) => trail.slice(-2).some(t => /no NPC 4308 in view/.test(t)), step: /^Kill the sea trolls/i, text: "Walk on into the Fishing Colony.", walk: true, targets: [{ kind: "tile", x: 2344, y: 3668, plane: 0 }] },
        // Its hole and gate are ways only for those who finished it: in for its jobs and the last fight, out for the wizards between.
        ...[[true, 3651, here => !within(here, COLONY) && !within(here, COLONY_PEN)], [false, 3654, here => within(here, COLONY_PEN)]]
            .map(([inward, y, at]) => ({ when: (v, { here }) => Boolean(here) && at(here) && (inward ? toColony(v(2098)) : fromColony(v(2098))), object: true, brings: /^$/, text: "Enter the Hole at the Fishing Colony's wall.", targets: tunnelLoc(12656, 2344, y, 0) })),
        { when: (v, { here }) => (toColony(v(2098)) && within(here, COLONY_PEN)) || (fromColony(v(2098)) && within(here, COLONY)), object: true, text: "Open the Colony gate.", targets: [{ kind: "object", id: 12723, ids: [12723, 12725], x: 2343, y: 3662, plane: 0 }] }],
    royal_trouble: [
    { when: v => v(2141) === 10 && v(2143) === 1, text: "Report to King Vargas in Miscellania Castle.", targets: npcAt(3668, 2501, 3860, 1) },
    { when: v => v(2142) === 10 && v(2144) === 1, text: "Return to Queen Sigrid in Etceteria Castle.", choice: "I suppose so...", targets: npcAt(765, 2612, 3875, 1) },
    { when: v => v(2141) === 20 && v(2142) === 20, text: "Report to King Vargas in Miscellania Castle.", targets: npcAt(3668, 2501, 3860, 1) }],
    // Lord Trobin stands entranced there: Asteros beside him tells of it (the quest's stages 5 and 6).
    the_ascent_of_arceuus: [{ when: v => v(7856) === 5 || v(7856) === 6, step: /^Talk to Lord Trobin/i, text: "Talk to Asteros Arceuus.", targets: [{ kind: "npc", id: 10889, ids: [10889, 10978, 10979], x: 1578, y: 3820, plane: 1 }] }],
    // Its guide takes the first part's end (varp 714) for its own start; nothing drops a bone before it is asked for (varp 6253).
    // Both stand at the far end of the spider cave, on the map without a name; the guide gives no place.
    a_night_at_the_theatre: [
        { when: () => true, step: /^Search the skeleton found near the Egg Sac\b/i, object: true, text: "Search the skeleton.", targets: [{ kind: "object", id: 33112, ids: [33112, 42605], x: 3682, y: 9839, plane: 0 }] },
        { when: () => true, step: /^Exit the spider cave\b/i, object: true, text: "Exit the spider cave.", targets: [{ kind: "object", id: 42595, ids: [42595], x: 3678, y: 9795, plane: 0 }] },
        { when: () => true, step: /\buse the Sulphuric acid on the Egg sac\b/i, text: "Use the sulphuric acid on the egg sac.", uses: { name: "Sulphuric acid", id: 25966 }, targets: [{ kind: "object", id: 33111, ids: [33111, 42600, 42601], x: 3677, y: 9836, plane: 0 }] }],
    rag_and_bone_man_ii: [{ when: (v, { countId }) => Boolean(countId) && !BAG_LIGHTS.some(id => countId(id) > 0) && !countId(4529), step: DARK_CAVES, text: "Get a candle lantern for the caves.", get: { name: "Candle lantern", id: 4529, count: 1 } },
        { when: (v, { countId }) => Boolean(countId) && !BAG_LIGHTS.some(id => countId(id) > 0) && countId(4529) > 0, step: DARK_CAVES, text: "Light the candle lantern.", mix: [{ name: "Tinderbox", id: 590 }, { name: "Candle lantern", id: 4529 }] }, { when: (v, { varp }) => varp(714) === 4 && !varp(6253), text: "Talk to the Odd Old Man.", choice: "So how are those displays coming along?", targets: [{ kind: "npc", id: 16895, ids: [1259, 16895], x: 3362, y: 3502, plane: 0 }] }],
    // Handed to a full bag, or lost: a forester gives another for a look at the finished map (the Wiki's Bullroarer).
    // Inside Ungadulu's ring of fire (no route leads out of it) the flames, investigated, offer the leap; once he is freed they let one through.
    // "Runes for any charge orb spell" is one cosmic rune to the guide: those of Charge Water Orb, the lowest, for two casts.
    legends_quest: [...[["Cosmic rune", 564, 3], ["Water rune", 555, 30]].map(([name, id, cast]) => ({ when: (v, on) => Boolean(on.countId) && on.countId(id) < cast, step: /^Cast a charge orb spell\b|^Return to the Kharazi Jungle\b.*\bsome fights\b/i, text: "Get runes to charge an orb.", get: { name, id, count: cast * 2 } })),
        // Every way down after the brew passes the ancient gate, which takes an orb, and the steps past it want one more in the bag.
        ...[["Cosmic rune", 564, 3, 6], ["Water rune", 555, 30, 60], ["Unpowered orb", 567, 2, 2]].map(([name, id, least, count]) => ({ when: (v, on) => Boolean(on.countId) && on.countId(id) < least && !(on.here?.y >= 5000) && on.varp(139) >= 14 && on.varp(139) < 25,
            step: /^Search and then enter the Mossy Rocks\b|^Return to the Kharazi Jungle\b.*\bsome fights\b/i, text: "Get what the ancient gate takes.", get: { name, id, count } })),
        // The guide wants it lit and in the bag; the game wants it drunk, once, and the winch then takes nobody's potion.
        { when: (v, { has }) => has("Bravery potion"), step: /^Drink the bravery potion, then climb/i, text: "Drink the bravery potion.", clicks: { name: "Bravery potion", id: 739 }, choice: "Yes, I'll bravely drink the Bravery Potion." },
        { when: (v, { here, trail }) => within(here, [2750, 2770, 9320, 9340]) && !(trail.length >= 3 && trail.slice(-3).every(t => /\bWinch@/.test(t))), step: /^Drink the bravery potion, then climb/i, object: true, text: "Climb down the winch.",
            choice: ["Yes, I'll shimmy down the rope into possible doom.", "I'm not scared. Let's go!"], targets: [{ kind: "object", id: 2934, ids: [2934, 2935], x: 2761, y: 9331, plane: 0 }] },
        { when: (v, { here }) => within(here, [2789, 2796, 9325, 9332]), step: /^Leave the cave back/i, object: true, text: "Investigate the Fire Wall.", choice: "Leap out of the flaming octagram.", targets: tunnelLoc(2908, 2797, 9326, 0) },
        { when: (v, { has, here }) => !has("Radimus notes") && here?.y >= 2941 && here.y < 5000, step: /\bKharazi\b|\bMossy Rocks?\b|^Swing the bullroarer/i, text: "Get the Radimus notes, the map of the jungle.", get: { name: "Radimus notes", id: 715, count: 1 } },
        { when: (v, { has }) => !has("Bullroarer"), step: /^Swing the bullroarer/i, text: "Use the Radimus notes on a Jungle Forester outside the Kharazi Jungle.", choice: "Go ahead, make a copy!", targets: [{ kind: "npc", id: 3954, ids: [3954, 3955], x: 2867, y: 2942, plane: 0 }] }],
    // TSPS counts Gossip's three answers up to 20 and goes on with Anna; the guide waits for 25.
    kings_ransom: [{ when: v => v(3888) === 20, step: /^Ask Gossip all 3/i, text: "Talk to Anna in the Seers' Village Court House.", choice: "Okay, I guess I don't have much of a choice.", targets: [{ kind: "npc", id: 4220, ids: [4220, 1995, 967, 969], x: 2737, y: 3466, plane: 0 }] }],
    // Steve writes the job in the log, and the guide only lists it: Junior Jim has another for who lost theirs. The guide's own answer ("Any word from Old Grog?") starts nothing.
    prying_times: [{ when: (v, { has }) => !has("Captain's log"), step: /^Talk to 'Squawking' Steve Beanie/i, text: "Ask Junior Jim for another captain's log.", targets: npcAt(14972, 3058, 2979, 0), choice: ["More options...", "Could I have another captain's log?"] },
        { when: () => true, step: /to start the quest/i, text: "Talk to 'Squawking' Steve Beanie behind the Pandemonium bar to start the quest.", choice: ["Got any work that needs doing here?", "About that job you wanted doing..."], targets: npcAt(14968, 3050, 2966, 0) }],
    // In TSPS Zanik notices it only once one of the guards has been asked too, which the guide does not say.
    death_to_the_dorgeshuun: [{ when: (v, { trail }) => trail.length >= 3 && trail.slice(-3).every(t => /next to the rubble/i.test(t)), step: /next to the rubble/i, text: "Talk to a H.A.M. Guard near the door.", targets: [{ kind: "npc", id: 2537, ids: [2536, 2537, 2538], x: 3166, y: 9623, plane: 0 }] }],
    // In TSPS Fuggy tells of her only once the Commander has heard of the pub.
    // And the shack's crates open only for who has found the note under its bed (the Wiki has it so too).
    // His hands gone (10956) he is not the guide's Xamphur, and he has them back once the two summoned ones are dead (Xamphur.AKingdomDivided.js).
    // The ways off the iceberg are, to the route planner, for who has done the quest; the game takes anyone who came.
    fallen_from_grace: [{ when: () => true, step: /^Sail into the cave on the south west/i, text: "Sail into the cave on the south west of the island.", targets: [{ kind: "tile", x: 2559, y: 2203, plane: 0 }] }], // the cave has no option: its mouth, on the sea
    cold_war: [{ when: (v, { here }) => here?.z === 1 && within(here, [2640, 2690, 3970, 4015]), step: /\bArdougne Zoo\b/i, object: true, text: "Take the boat off the iceberg.", targets: [{ kind: "object", id: 21175, ids: [21175], x: 2654, y: 3985, plane: 1 }] },
        // The penguins speak to a penguin only, and the suit comes off with every journey (varbit 3306: in it).
        ...[[/^Return to the Ardougne Zoo penguin/i, "at the Ardougne Zoo", [827], 2597, 3266, 0], [/^Speak to the sheep-penguins/i, "in the Lumbridge sheep farm", [1980, 827], 3212, 3263, 0],
            [/^(?:Jump in the penguin suit|Talk to Noodle|Give Noodle|Talk to the KGP Agent again|Enter the avalanche)/i, "on the iceberg", [829], 2670, 3988, 1]].map(([step, where, ids, x, y, plane]) => ({
            when: (v, { here }) => v(3306) !== 1 && (!plane || (here?.z === 1 && within(here, [2620, 2700, 3970, 4030]))), step, text: "Unequip cape and weapons and right-click Tuxedo-time Larry " + where + ".", choice: ["Yes"],
            targets: [{ kind: "npc", id: ids[0], ids, x, y, plane }] }))],
    troubled_tortugans: [{ when: (v, { here }) => Boolean(here) && Math.max(Math.abs(here.x - 2962), Math.abs(here.y - 2605)) > 40, step: /^Pick up seaweed from the shore/i, text: "Go back to the Injured Tortugan's island, where the seaweed is.",
        targets: [{ kind: "npc", id: 14990, ids: [14986, 14990], x: 2962, y: 2605, plane: 0 }] }, ...[["Saw", 8794, 9625], ["Hammer", 2347, 25644, 29775]].map(([name, id, ...or]) => ({ when: (v, { countId }) => Boolean(countId) && ![id, ...or].some(n => countId(n) > 0), step: /^Repair Elder (?:Krill|Coco|Strom)'s\b/i, text: "Get a " + name.toLowerCase() + " for the repairs.", get: { name, id, count: 1 } }))],
    // Used on him the note does nothing: he reads it when he is spoken to.
    monkey_madness_ii: [{ when: () => true, step: /^Return to Narnode with the translation/i, text: "Talk to King Narnode Shareen.", targets: [{ kind: "npc", id: 8019, ids: [8019, 8020], x: 2465, y: 3496, plane: 0 }] }],
    a_kingdom_divided: [{ when: (v, { has }) => has("Dark nullifier"), step: /^Enter the Chasm of Fire\b/i, text: "Talk to the Disciple of Yama.", brings: /^$/, targets: [{ kind: "npc", id: 7669, ids: [7669, 7670, 14186, 14187], x: 1439, y: 3667, plane: 0 }] },
        { when: (v, { has }) => has("Research notes"), step: /^Search the table in the north of the room you fought Xamphur/i, text: "Read the research notes.", clicks: { name: "Research notes", id: 25824 } },
        { when: (v, { seesNpc }) => Boolean(seesNpc) && (seesNpc(10957) || seesNpc(10958)), text: "Kill the Phantom Hands.", targets: [{ kind: "npc", id: 10957, ids: [10957, 10958] }] },
        { when: (v, { seesNpc }) => Boolean(seesNpc) && seesNpc(10956), text: "Fight Xamphur.", targets: [{ kind: "npc", id: 10955, ids: [10955, 10956] }] }, { when: (v, { trail }) => /FAILED: Crates@1281,3763/.test(trail.at(-1) ?? ""), step: /^Inspect the crates in the north west corner of the shack/i, text: "Search the bed in the shack.", object: true, targets: [{ kind: "object", id: 34501, ids: [34501], x: 1287, y: 3762, plane: 0 }] },
        { when: (v, { here }) => inHiddenRoom(here), step: /\bstone pile\b/i, ...VINES }, { when: (v, { here }) => v(12296) < 52 && Boolean(here) && !inHiddenRoom(here), step: /^Check the panel on the wall\b/i, ...VINES }, { when: (v, { trail }) => trail.length >= 2 && trail.slice(-2).every(t => /FAILED: Fuggy/.test(t)), step: /^Talk to Fuggy\b/i, text: "Talk to Commander Fullore outside the Councillor's home.",
        choice: ["I think I know where Councillor Hughes has gone.", "The Deeper Lode."], targets: [{ kind: "npc", id: 10922, ids: [10922, 10923], x: 1676, y: 3674, plane: 0 }] }],
    // The guide points at the end of the dog's walk; it waits by the goblins (TSPS's own tile for that stage).
    // Its fight is in a copy of the place for the guide, in the open here: from the scene's end on (stage 90) both outlaws stand there.
    a_ruff_situation: [{ when: v => v(15889) === 90, step: /\bready to fight\b/i, text: "Kill both outlaws (level 22 and level 23), then watch the cutscene.", targets: [{ kind: "npc", id: 16527, ids: [16527, 16528], x: 3136, y: 3474, plane: 0 }] }, { when: (v, { trail }) => trail.length >= 2 && trail.slice(-2).every(t => /no NPC 16504/.test(t)), step: /\bstray dog and follow her\b.*\bgap in the wall\b/i, text: "Interact with the stray dog and follow her until a cutscene triggers by the gap in the wall.",
        targets: [{ kind: "npc", id: 16504, ids: [16504, 16505], x: 3132, y: 3436, plane: 0 }] }],
    // In TSPS the next stage comes with the talk, not with the five and a half minutes.
    fairytale_ii_cure_a_queen: [{ when: (v, { trail }) => trail.length >= WAITED && trail.slice(-WAITED).every(t => /Wait 5 minutes/.test(t)), step: /^Wait 5 minutes/i, text: "Return to Martin in the Draynor Market.", choice: "Ask about the quest.", targets: npcAt(5832, 3078, 3256, 0) }] };
/** What a guide waits for that TSPS has not, and the guide's own step after it: Tale of the Righteous' crystal puzzle (its quest file says so). */
const NOT_HERE = { tale_of_the_righteous: { step: /the Strange Device/i, text: "Investigate the skeleton in the north cell.", targets: [{ kind: "object", id: 31962, ids: [31962], x: 1577, y: 10213, plane: 0 }] } };
/** Which of the quest's TOLD rows what was `said` at the step `text` answers: true for a quest's only row, else [its number], added to `before`; false for none. */
function tellsWhich(quest, text, said, before = null) {
    const over = [TOLD[quest] ?? []].flat().findIndex(r => r.over?.test(said)); // an errand done with: the guide's own step again
    if (over >= 0) return (Array.isArray(before) ? before : []).filter(i => i !== over);
    const rows = [TOLD[quest] ?? []].flat(), n = rows.findIndex(r => r.said.test(said) && (rows.length === 1 || r.step.test(String(text ?? ""))));
    return n < 0 ? false : rows.length === 1 ? true : [...new Set([...(Array.isArray(before) ? before : []), n])];
}
const tellsOn = (quest, text, said) => Boolean(tellsWhich(quest, text, said));
/**
 * The guide's answer, moved on by what the game has said (`log.told`, Questing.questLogAfter) where the guide itself never notices: its Death
 * Plateau sets the one variable for Harold's drink and for Dunstan's certificate, so it asks for drink after drink (2026-12-23).
 * And by where it stands (`here`): The Depths of Despair's last cave counts for the guide only as a copy of its own, which TSPS has not, so
 * it says to enter the caves from inside them; the quest's own varbit (`varbitOf`, the client's) says what is next there.
 */
const INSIDE = { the_depths_of_despair: { varbit: 6027, step: /^Enter the Crabclaw Caves/i, by: {
    7: { kind: "NpcStep", text: ["Speak to Artur Hosidius."], targets: [{ kind: "npc", id: 7898, ids: [7898] }] },
    8: { kind: "NpcStep", text: ["Kill the Sand Snake."], targets: [{ kind: "npc", id: 7903, ids: [7903] }] },
    9: { kind: "ObjectStep", text: ["Search the chest."], targets: [{ kind: "object", id: 31703, ids: [31703] }] } } } };
/**
 * Dragon Slayer I (seen live). STRIP: the guide takes all the ground from Melzar's Maze north to the edge of the world for the maze, so
 * who only passes there is told to go in, and is told of the mines again on its first floor: the guide's step of before (`before`) goes on.
 * GIVEN: outside the mines it asks for everything the magic door takes, also what the door has (`varpOf`, the bits the guide itself reads).
 */
const STRIP = { dragon_slayer_i: { x: [2922, 2942], y: 3260, step: /^Enter Melzar's Maze/i } };
const GIVEN = { dragon_slayer_i: { varp: 177, step: /^Go down the ladder in the dwarven camp/i, bits: { silk: 17, "unfired bowl": 18, "lobster pot": 19, "wizard's mind bomb": 20 } } };
/** "food: 5x some type food, 5x some other type of food, 4x a third type of food" (Dream Mentor) names no item: three kinds that every shop
 *  or range has, shared out evenly. Who is fed gets what there is most of, so never the same twice running. `count(name)`: carried. */
const SEVERAL_FOODS = /^food: .*\btypes? (?:of )?food\b/i, MEALS = [["Bread", 2309], ["Shrimps", 315], ["Cooked meat", 2142]];
function meals(result, count, countId) {
    const step = result?.activeStep, ask = (step?.requirements ?? []).find(r => SEVERAL_FOODS.test(need(r).name));
    if (!ask || !count) return result;
    const n = need(ask).count, held = MEALS.map(([name]) => count(name)), most = held.indexOf(Math.max(...held));
    const feeding = /^feed\b/i.test((step.text ?? []).map(clean).join(" ").trim()) && held.filter(h => h > 0).length > 1;
    // Bank notes of it feed nobody (Questing.onPaper banks them, to come out as food).
    const id = i => MEALS[i][1], paper = (item, all) => Boolean(countId) && all > 0 && countId(item) < all;
    const enough = feeding || held.reduce((a, b) => a + b, 0) >= n;
    const requirements = MEALS.map(([name, id], i) => ({ name, ids: [id], quantity: Math.ceil((n - i) / MEALS.length) })).map((r, i) => ({ ...r, met: paper(id(i), held[i]) ? false : enough || held[i] >= r.quantity }));
    return { ...result, activeStep: { ...step, requirements: [...step.requirements.filter(r => r !== ask), ...requirements], ...(feeding ? { inventoryHighlights: [{ id: MEALS[most][1], name: MEALS[most][0] }] } : {}) } };
}
/** Defender of Varrock's invaded palace is a copy of the real one, `by` tiles off, and the guide takes only its north for it (seen live:
 *  "No route" from its south to the real stairs, 100 times). Who stands anywhere in the copy goes to the copy's own; `ids`: its people. */
const COPIED = { defender_of_varrock: { here: [3840, 3967, 4864, 4991], from: [3200, 3227, 3442, 3500], by: [704, 1472], ids: [[/King Roald/i, 12621], [/Aeonisig/i, 12620], [/Sir Prysin/i, 12622]] } };
function inTheCopy(result, copy, here, said) {
    if (!copy || !here || !within(here, copy.here) || !result?.activeStep?.targets?.some(t => within(t, copy.from))) return result;
    const own = copy.ids.find(([name]) => name.test(said))?.[1];
    return { ...result, activeStep: { ...result.activeStep, targets: result.activeStep.targets.map(t => (!within(t, copy.from) ? t : { ...t, x: t.x + copy.by[0], y: t.y + copy.by[1], ...(own && t.kind === "npc" ? { id: own, ids: [own] } : {}) })) } };
}
// Where the guide goes blank: what to do there, beside the object itself. Yewnock's machine, once opened (seen live).
const BLANK = { the_path_of_glouphrie: { text: "Operate Yewnock's machine and solve the puzzle.", id: 49662, x: 2774, y: 4256, z: 0, near: 14 } };
/** Whether the bag has the item as a bank note alone (its number plus one), which nobody takes. */
const onlyNote = (id, countId) => Boolean(countId) && !(countId(id) > 0) && countId(id + 1) > 0;

/** A step played again (`again`, Questing.remake) is none of the guide's, so what stands before that step (`LEFT_OUT`) is looked up here: that thing first, or null. */
function overFirst({ step, here, varbitOf = () => null }) {
    if (step?.do !== "qh-loc" || !step.again) return null;
    const row = LEFT_OUT[step.quest]?.find(r => r.step?.test(step.why ?? "") && r.when(varbitOf, { here, trail: [], varp: () => 0, has: () => false }));
    const on = row?.object && row.text !== step.why ? row.targets?.[0] : null;
    if (!on || (on.x === step.at?.x && on.y === step.at?.y)) return null;
    const { again: _, fetch: __, prefer: ___, ...rest } = step;
    return { ...rest, ids: on.ids, at: { x: on.x, y: on.y, z: on.plane ?? 0 }, text: row.text, why: row.text, ...(row.choice ? { prefer: [row.choice].flat() } : {}), helper: { kind: "ObjectStep", text: row.text } };
}
function toldOn(result, questKey, log, here = null, varbitOf = () => null, { varpOf = () => 0, before = null, has = () => false, worn = () => false, count = null, countId = null, sees = null, seesNpc = null, lies = null, without = () => false } = {}) {
    result = inTheCopy(meals(result, count, countId), COPIED[questKey], here, (result?.activeStep?.text ?? []).map(clean).join(" "));
    const blank = BLANK[questKey];
    if (blank && result && !result.activeStep && !result.step && !["complete", "closed"].includes(result.status) && here && (here.z ?? 0) === blank.z && Math.max(Math.abs(here.x - blank.x), Math.abs(here.y - blank.y)) <= blank.near)
        result = { ...result, activeStep: { id: "ObjectStep:blank", kind: "ObjectStep", text: [blank.text], targets: [{ kind: "object", id: blank.id, ids: [blank.id], x: blank.x, y: blank.y, z: blank.z }] } };
    const forms = STANDS_IN[questKey];
    if (forms && result?.activeStep?.targets?.some(t => forms[t.id])) result = { ...result, activeStep: { ...result.activeStep, targets: result.activeStep.targets.map(t => (forms[t.id] ? { ...t, ids: [...new Set([...(t.ids ?? [t.id]), forms[t.id]])] } : t)) } };
    for (const also of ANSWERS_TOO[questKey] ?? []) if (result?.activeStep?.text?.some(t => also.step.test(clean(t))) && !(result.activeStep.dialogueChoices ?? []).some(c => c?.text === also.choice)) result = { ...result, activeStep: { ...result.activeStep, dialogueChoices: [...(result.activeStep.dialogueChoices ?? []), { text: also.choice }] } };
    // As stepFor reads them: a step with none of its own has the line under the title on the guide's panel.
    const words = r => { const own = ((r?.activeStep ?? r?.step)?.text ?? []).map(clean).join(" ").trim(); return own || clean(r?.overlayPanel?.[1]?.left ?? ""); }, strip = STRIP[questKey];
    if (strip && before && here && (here.z ?? 0) === 0 && here.x >= strip.x[0] && here.x <= strip.x[1] && here.y > strip.y && strip.step.test(words(result)) && !strip.step.test(words(before))) result = before;
    const given = GIVEN[questKey];
    if (given?.step.test(words(result)) && result.activeStep) {
        const has = varpOf(given.varp) ?? 0;
        return { ...result, activeStep: { ...result.activeStep, requirements: (result.activeStep.requirements ?? []).filter(r => !(has & (1 << (given.bits[lower(need(r)?.name)] ?? 31)))) } };
    }
    const inside = INSIDE[questKey], shown = result?.activeStep, next = inside?.by[varbitOf(inside.varbit)];
    if (next && here?.y > 6400 && inside.step.test(words(result))) return { ...result, activeStep: { ...shown, requirements: [], inventoryHighlights: [], ...next } };
    // The guide has the orange priest in the blue one's room (3762,4318): let out of his own again and again (seen live: four bots, 775 tries each).
    if (questKey === "land_of_the_goblins" && shown?.targets?.some(t => t.x === 3762 && t.y === 4318)) return { ...result, activeStep: { ...shown, targets: shown.targets.map(t => t.x === 3762 && t.y === 4318 ? { ...t, x: 3761, y: 4307 } : t) } };
    const shut = shown?.targets?.length ? LET_OUT.find(p => (!p.quest || p.quest === questKey) && (p.z == null || here?.z === p.z) && within(here, p.here) && !shown.targets.some(t => t.x == null || within(t, p.all))) : null; // one with no place is where it stands (a foe just risen)
    if (shut) return { ...result, activeStep: { ...shown, ...(shut.by.kind === "object" ? { id: "ObjectStep", kind: "ObjectStep" } : { id: "NpcStep", kind: "NpcStep" }), text: [shut.text], targets: [shut.by], dialogueChoices: [], choiceRules: [], requirements: [], inventoryHighlights: [] } };
    const gem = questKey === "legends_quest" ? gemRocks(result, words(result), here, has, log?.trail ?? []) : null;
    if (gem) return gem;
    const past = NOT_HERE[questKey];
    if (shown && past?.step.test(words(result))) return { ...result, activeStep: { ...shown, id: "ObjectStep", kind: "ObjectStep", text: [past.text], targets: past.targets, dialogueChoices: [], choiceRules: [], requirements: [], inventoryHighlights: [] } };
    const missed = shown && LEFT_OUT[questKey]?.find(r => !(r.get && without(r.get.name)) && r.when(varbitOf, { varp: varpOf, trail: log?.trail ?? [], has, worn, here, countId, sees, seesNpc, lies }) && (r.step?.test(words(result)) ?? true));
    if (missed?.mix) return { ...result, activeStep: { ...shown, id: "DetailedQuestStep", kind: "DetailedQuestStep", text: [missed.text], targets: [], dialogueChoices: [missed.choice ?? []].flat().map(text => ({ text })), choiceRules: [], requirements: missed.mix.map(i => ({ name: "1 x " + i.name, ids: [i.id], quantity: 1, met: has(i.name), highlighted: true })), inventoryHighlights: missed.mix } };
    // `targets`: where it lies on the ground, for when nobody sells it.
    // Three tries at it in vain (out of reach, or no room), and it is got as any other.
    const vain = (log?.trail ?? []).slice(-3), enough = Boolean(missed?.get) && vain.length === 3 && vain.every(t => /^qh-take (?!SUCCESS)/.test(t) && t.includes("after: " + missed.text.slice(0, 30)));
    const lying = missed?.get && !missed.targets && !enough && here && lies?.(missed.get.id) ? [{ kind: "item", id: missed.get.id, ids: [missed.get.id], x: here.x, y: here.y, plane: here.z ?? 0 }] : null;
    if (lying) return { ...result, activeStep: { ...shown, guide: words(result), id: "DetailedQuestStep", kind: "DetailedQuestStep", targets: lying, worldPoint: lying[0], text: [missed.text], dialogueChoices: [], choiceRules: [], requirements: [], inventoryHighlights: [] } };
    if (missed?.get) return { ...result, activeStep: { ...shown, ...(missed.targets ? { id: "DetailedQuestStep", kind: "DetailedQuestStep", targets: missed.targets, worldPoint: missed.targets[0] } : {}), text: [missed.text], requirements: [{ name: missed.get.count + " x " + missed.get.name, ids: [missed.get.id], quantity: missed.get.count, met: false }], inventoryHighlights: [] } };
    // The step as it is, with these put on first: the guide is content with them in the bag, the game is not.
    if (missed?.swap) return { ...result, activeStep: { ...shown, swap: missed.swap, text: [missed.text], targets: [], dialogueChoices: [{ text: "Yes" }], choiceRules: [], requirements: [], inventoryHighlights: [] } };
    if (missed?.haul) return { ...result, activeStep: { ...shown, haul: true } };
    // What the guide draws in a window by itself, worked out from what the window shows (component ids, in the order to click them).
    const lights = missed?.lights?.(varbitOf) ?? null;
    if (lights) return { ...result, activeStep: { ...shown, id: "DetailedQuestStep", kind: "DetailedQuestStep", targets: [], dialogueChoices: [], choiceRules: [], requirements: [], inventoryHighlights: [], widgetHighlights: lights.map(id => ({ kind: "widget", id })) } };
    if (missed?.puts) return { ...result, activeStep: { ...shown, puts: missed.puts } };
    if (missed?.clicks) return { ...result, activeStep: { ...shown, id: "DetailedQuestStep", kind: "DetailedQuestStep", text: [missed.text], targets: [], dialogueChoices: [missed.choice ?? []].flat().map(text => ({ text })), choiceRules: [], requirements: [{ name: "1 x " + missed.clicks.name, ids: [missed.clicks.id], quantity: 1, met: has(missed.clicks.name) }], inventoryHighlights: [] } };
    // `brings`: the step's own list is still brought, all but what it matches.
    const list = missed?.brings ? (shown.requirements ?? []).filter(r => !missed.brings.test(r?.name ?? "")) : [];
    const lit = missed?.uses;
    const onto = missed?.targets?.[0]?.kind === "npc" ? "NpcStep" : "ObjectStep";
    if (lit) return { ...result, activeStep: { ...shown, id: onto, kind: onto, text: [missed.text], targets: missed.targets, dialogueChoices: [missed.choice ?? []].flat().map(text => ({ text })), choiceRules: [], requirements: [{ name: "1 x " + lit.name, ids: [lit.id], quantity: 1, met: has(lit.name) && !onlyNote(lit.id, countId) }], inventoryHighlights: [{ id: lit.id, name: lit.name }] } };
    if (missed?.walk) return { ...result, activeStep: { ...shown, id: "DetailedQuestStep", kind: "DetailedQuestStep", text: [missed.text], targets: missed.targets, dialogueChoices: [], choiceRules: [], requirements: [], inventoryHighlights: [] } };
    if (missed?.object) return { ...result, activeStep: { ...shown, id: "ObjectStep", kind: "ObjectStep", text: [missed.text], targets: missed.targets, dialogueChoices: [missed.choice ?? []].flat().map(text => ({ text })), choiceRules: [], requirements: list, inventoryHighlights: [] } };
    // `shoot`: from the target's tile, which is the player's (Questing.shootFrom).
    if (missed) return { ...result, activeStep: { ...shown, ...(missed.shoot ? { shoot: true } : {}), guide: words(result), id: "NpcStep", text: [missed.text], targets: missed.targets, dialogueChoices: [missed.choice ?? []].flat().map(text => ({ text })), choiceRules: [], requirements: list, inventoryHighlights: [] } };
    const step = result?.activeStep, row = [TOLD[questKey] ?? []].flat().find((r, i) => r.step.test(words(result)) && (log?.told === true || log?.told?.includes?.(i)));
    if (!row || !step || (row.lacks && has(row.lacks)) || (row.asks && !(step.dialogueChoices ?? []).some(c => row.asks.test(c?.text ?? "")))) return result;
    return { ...result, activeStep: { ...step, ...(row.targets ? { id: row.targets[0].kind === "object" ? "ObjectStep" : "NpcStep", ...(row.targets[0].kind === "object" ? { kind: "ObjectStep" } : {}), targets: row.targets } : {}), text: [row.text], dialogueChoices: [row.choice].flat().map(text => ({ text })), choiceRules: [], requirements: (step.requirements ?? []).filter(r => /coins$/i.test(r?.name ?? "")), inventoryHighlights: [] } };
}

/** Whether it goes on without an item the step lists: one it found no way to get (`lost`); in a quest's copy a potion (Beneath Cursed Sands' Antipoison), which is
 *  no more than wished for, and anything at all while Home Teleport, the way out, is cooling down. */
const goesWithout = ({ here = null, name = "", item = "", lost = null, cooling = false }) => Boolean(lost?.has(name)) || (here?.x ?? 0) >= 6400 && (cooling || /\(\d\)$/.test(String(item || name)));
/**
 * The Living Player step for a Quest Helper answer (actions.questHelper's `result`). `has(name)`: carried (by name). `without(name)`:
 * an item it found no way to get, so the step is played without it (many are handed over on the way). Steps:
 *   { do: "qh-get", item, ids, count }            an item the step needs and the bag lacks (the plugin's usual ways to get an item)
 *   { do: "qh-npc", ids, at, option, prefer }     go to the NPC and click it: Talk-to (prefer: the dialogue choices), Attack, Trade
 *   { do: "qh-use", item, kind, ids, at }         use a highlighted item on the NPC or object
 *   { do: "qh-loc", ids, at, text }               go to the object and click the option the text asks for (optionFor, in view)
 *   { do: "qh-take", ids, at }                    pick an item up from the ground
 *   { do: "qh-walk", at }                         go to the tile, then do there what the words say (Words.inView)
 *   { do: "qh-combine", items: [{ name, ids }] }  use items in the bag on each other
 *   { do: "qh-item", item, ids, verb, at }        click an item in the bag: Read, Open, Drink, Wear, Dig (Words.itemClick)
 *   { do: "qh-widget", clicks: [{ id, child }] }  click what it highlights in the open interface
 *   { do: "qh-emote", spriteId, ids, at }         play that emote on the tile, or beside the NPC
 *   { do: "qh-sail", at }                         steer the boat to that place on the sea
 *   { do: "qh-watch" }                            a cutscene or a wait: watched
 *   { do: "qh-words", at }                        no target: who or what the words name, in view (Words.inView)
 *   { do: "idle", qh: "unsupported", why }        a step it cannot play yet
 * Every step carries `quest`, `questName`, `skill: "questing"` and `helper: { kind, text }`.
 */
function stepFor(result, { questKey, questName = questKey, has = () => false, count = null, nameOf = () => null, slotOf = () => null, stacks = () => true, without = () => false, wears = () => null, room = null, countId = null } = {}) {
    // How many of an item it holds (carried and worn): `count(name)`, else all or nothing by `has`; of any of its kinds by their names.
    const holds = name => (count ? Math.max(0, count(name)) : has(name) ? Infinity : 0);
    const alike = countId ? twins((result?.activeStep ?? result?.step)?.requirements, nameOf) : new Set();
    const held = n => (n.ids ?? []).some(id => alike.has(id)) ? n.ids.reduce((t, id) => t + countId(id), 0) : Math.min(count ? Infinity : n.count, [...new Set([n.name, ...(n.ids ?? []).map(id => nameOf(id)).filter(Boolean)])].reduce((t, name) => t + holds(name), 0));
    const base = { quest: questKey, questName, skill: "questing", helperQuest: true };
    if (!result) return { ...base, do: "idle", qh: "no-answer", why: "Quest Helper did not answer" };
    if (result.status === "complete" || result.status === "closed") return { ...base, do: "idle", qh: "complete", questDone: true, why: questName + " is complete" };
    const step = result.activeStep ?? result.step ?? null;
    if (!step) return { ...base, do: "idle", qh: "no-step", why: "Quest Helper shows no step (" + (result.status ?? "unknown") + ")" };
    // No words of its own (The Lost Tribe's Sigmund, seen live): the line under the title on the guide's panel, which a player reads.
    const wording = (step.text ?? []).map(clean).join(" "), shown = wording.trim() || (step.inventoryHighlights?.length && !step.targets?.length) ? null : clean(result.overlayPanel?.[1]?.left ?? "");
    const kind = kindOf(step), text = shown && !/:$/.test(shown) ? shown : wording;
    const helper = { kind, text: text.slice(0, 160), ...(result?.activeStep?.guide ? { guide: result.activeStep.guide.slice(0, 160) } : {}) };
    // What the step lists as needed stays in the bag when it makes room (Questing.roomForGift).
    // Before the quest starts, what it got ready with too (prep), in every kind (seen live: Priest in Peril's essence, banked and
    // taken out again 130 times).
    const starting = (result.questProgress ?? []).find(q => q?.questKey === questKey)?.status === "NOT_STARTED" ? result.overview?.itemRequirements ?? [] : [];
    const keep = [...new Set([...(NEVER_BANKED[questKey] ?? []), ...(step.requirements ?? []).map(r => need(r)?.name), ...starting.flatMap(r => [need(r)?.name, ...(r?.ids ?? []).map(id => nameOf(id))])].filter(Boolean))];
    const coins = coinsFor(result, step, text);
    // "Nothing in your inventory or equipped" (NoItemRequirement): what has to be empty, not an item to get (Questing.disarmStep, comesOff).
    const empty = (step.requirements ?? []).filter(r => r?.met === false).map(r => EMPTY.exec(clean(r.name))?.[1]).find(Boolean) ?? (CLEARED.test(text) ? "inventory or equipped" : undefined);
    const bare = (step.requirements ?? []).some(r => /\binventory\b/i.test(EMPTY.exec(clean(r?.name))?.[1] ?? "")) || CLEARED.test(text) || (questKey === "fremennik_trials" && SEERS_DOOR.test(text)); // empty by now or not: it stays so
    const on = { ...base, helper, ...(bare ? { bare } : {}), ...(keep.length ? { keep } : {}), ...(coins && !bare ? { coins } : {}), ...(empty ? { empty: lower(empty) } : {}) };
    const target = (step.targets ?? [])[0] ?? null;
    const at = target && Number.isFinite(target.x) ? { x: target.x, y: target.y, z: target.plane ?? 0 } : null;
    const ids = target ? [...new Set([...(target.ids ?? []), ...(Number.isInteger(target.id) ? [target.id] : [])])] : [];
    // What it points at, by the target itself: a quest's own step class or id (Recipe for Disaster's "opening-start") is played too.
    const aim = !ids.length ? null : ["npc", "object", "item"].includes(target.kind) ? target.kind : { NpcStep: "npc", ObjectStep: "object", ItemStep: "item" }[kind] ?? null;
    const itemReqs = (step.requirements ?? []).filter(r => r && (r.ids ?? []).length && !/coins$/i.test(need(r).name) && !EMPTY.test(clean(r.name)) && !/^optionally\b/i.test(clean(r.name))).flatMap(r => (WORN_PIECES.test(clean(r.name)) || (r.met === false && SET.test(clean(r.name))) ? pieces(r, nameOf, slotOf) : [r]));
    // The item the step is for picking up is not one it needs first (seen live: five bots on Misthalin's island looked for a
    // bank with a bucket, beside the bucket). With no place given ("Get some climbing boots") it is an item to get, as before.
    const loot = aim === "npc" ? Words.killedFor(text) : "", dropped = r => Boolean(loot) && (/^(?:(?:the|its|their|some) )?(?:items|drops|loot)\b/i.test(loot) || Words.mention(loot, need(r).name) >= 0);
    // Nor is what the step fills, when it holds the empty one (Sleeping Giants' bucket, seen live: sent for water, underground).
    const filled = aim === "object" ? itemReqs.filter(r => r.met === false).map(r => Words.fills(text, need(r).name)).find(n => n && holds(n) > 0) ?? null : null;
    // An item step whose words use the item ("Combine ...", "Blow the whistle"): nothing lies on the ground (seen live: Heroes' Quest, Holy Grail).
    const uses = aim === "item" && (Words.COMBINE.test(Words.afterLook(lower(text))) || /^(?:blow|play|drink|eat|read|wear|wield|equip|rub|activate|bury|inspect)$/.test(Words.itemVerb(text) ?? ""));
    const fromBank = /\bfrom (?:your|the) bank\b/i.test(text); // "Go retrieve Excalibur from your bank": it lies nowhere
    const gives = r => !fromBank && (dropped(r) || (filled && Words.fills(text, need(r).name) === filled) || (aim === "object" && Words.searchedFor(text, need(r).name)) || (aim === "npc" && Words.askedFor(text, need(r).name)) || (aim === "item" && !uses && r.ids.some(id => ids.includes(id))) || ((aim || at || /^pick ?up\b/i.test(text)) && Words.takes(text, need(r).name)));
    // What the fight drops goes where the words say as soon as it holds both (What Lies Below, seen live: a bag full of papers).
    const put = aim === "npc" ? Words.putInto(text, itemReqs.map(r => ({ name: need(r).name, ids: r.ids }))) : [];
    if (put.length && put.every(g => held({ ...g, count: 1 }) > 0)) return { ...on, do: "qh-combine", items: put, at: null, prefer: [], why: text };
    // What the step says it needs and the bag lacks, first: a player gets the items before walking off. Coins are the shop's problem.
    // By the amount, not by presence (audit 2026-12-20: one Clay of six went to the NPC): `count` is what it still lacks.
    const lacksOf = itemReqs.filter(r => (r.met === false || uncounted(r)) && !gives(r)).map(r => ({ ...wanted(r, { nameOf, stacks }), ...(uncounted(r) ? { spare: STOCK - 1 } : {}) })).map(n => (/ rune$/i.test(n.item) && Words.castOn(text) ? { ...n, spare: n.count * (CASTS - 1) } : SOME_FOOD.test(text) ? { ...n, spare: SPARE } : n)).filter(n => lacking(n, held(n), room, stacks) > 0);
    const missing = lacksOf.find(n => !without(n.name, n.item));
    if (missing) {
        const lacks = lacking(missing, held(missing), room, stacks);
        return { ...on, do: "qh-get", item: missing.item, ...(missing.label ? { label: missing.label } : {}), ids: missing.ids, count: lacks, want: missing.count + (missing.spare ?? 0), ...(Words.givenBackBy(text) ? { giver: Words.givenBackBy(text) } : {}), ...(at && Words.OR_ELSE.test(text) ? { put: { ids, at, why: text } } : {}), why: "needs " + lacks + " x " + missing.name + " for " + questName + (lacks < missing.count ? " (" + held(missing) + " of " + missing.count + " held)" : "") };
    }
    if (lacksOf.length) on.lacking = lacksOf.map(n => n.name);
    // Carried, yet not met: Quest Helper wants it worn. Put on as the step begins (seen live: Black Knights' Fortress's door, Witch's
    // House's gate, Fight Arena's guard and Plague City's pipe, up to 380 tries each with the gear in the bag). `wears(ids)`: Questing.wearsOf.
    // Once for each item, not each name: the two halves of a robe may share one (Spirits of the Elid).
    const unworn = new Map(itemReqs.filter(r => r.met === false && !gives(r)).map(r => [r.ids.join(), wears(r.ids)]).concat((step.puts ?? []).map(id => [String(id), wears([id])])));
    const wear = [...unworn.values()].filter(Boolean);
    if (wear.length) on.wear = wear;
    const words = lower(text);
    // The steps around this one light their own answers in the chat menu as well (choiceRules: Murder Mystery's "Why'd you buy poison").
    const around = (step.choiceRules ?? []).filter(r => r?.text && r.groupId === CHAT_MENU && r.replace == null).map(r => r.text);
    // The side the words name answers a menu too ("Turn the valve ... to the right": Hazeel Cult's was turned left).
    // One it gives only where others are missing (`excludes`: "None of the above.") comes after those.
    const unless = new Set((step.choiceRules ?? []).filter(r => r?.excludes?.length).map(r => r.text));
    // Those to a screen of its own (Garden of Tranquillity's diplomacy test) are told apart: Questing.readScene finds them on it.
    const quiz = (step.choiceRules ?? []).filter(r => r?.text && r.groupId !== CHAT_MENU && r.replace == null).map(r => r.text);
    if (quiz.length) on.quiz = quiz;
    // On which menus an answer is not given (Questing.allowed): one also given without such a mark goes everywhere.
    const always = new Set((step.choiceRules ?? []).filter(r => r?.text && !r.excludes?.length).map(r => r.text));
    const kept = (step.choiceRules ?? []).filter(r => r?.text && r.excludes?.length && !always.has(r.text)).map(r => ({ text: lower(clean(r.text)), excludes: r.excludes.map(e => lower(clean(e))) }));
    if (kept.length) on.unless = kept;
    const answers = [...(step.dialogueChoices ?? []).map(c => c?.text ?? c), ...around].sort((a, b) => unless.has(a) - unless.has(b));
    const prefer = [...Words.inOrder(text), ...new Set(answers.map(c => lower(clean(c))).filter(Boolean)), ...(words.match(/\bto the (?:left|right)\b/g) ?? []).slice(0, 1)];
    // A highlight may be an item id (954, { id: 954 } or { name: "954" }): named from the cache (`nameOf`), so it is matched by name
    // and, when the bag lacks it, fetched first (audit 2026-12-22: "No /^954$/i in the inventory" every cycle for the rope).
    const highlights = (step.inventoryHighlights ?? []).map(h => {
        const raw = h && typeof h === "object" ? clean(h.name ?? "") : clean(h ?? "");
        const id = Number.isInteger(h?.id) ? h.id : /^\d+$/.test(raw) ? Number(raw) : null;
        const named = id !== null && (!raw || /^\d+$/.test(raw)) ? nameOf(id) ?? (r => r && need(r).name)((step.requirements ?? []).find(r => r?.ids?.includes(id))) : null;
        return { id, name: named ?? raw };
    }).filter(h => h.name);
    const highlighted = highlights.map(h => h.name);
    // Several lit up for one need (any fire arrow): the one it holds stands for the first.
    const heldOf = first => (first?.id == null ? first : highlights.find(h => (step.requirements ?? []).some(r => r?.ids?.includes(first.id) && r.ids.includes(h.id)) && held({ name: h.name, count: 1 }) > 0) ?? first);
    // An emote it lights up in the emote tab, by its picture; its NPC (if any) is who it is played to, not one to talk to.
    const emote = (step.widgetHighlights ?? []).find(r => r?.kind === "emote" && Number.isInteger(r.spriteId));
    if (emote) return { ...on, do: "qh-emote", spriteId: emote.spriteId, ids: aim === "npc" ? ids : [], at, prefer, why: text };
    // A place on the sea to steer to. "Sail to Entrana" by a monk or a gangplank is that NPC's or object's click, below.
    if (at && !aim && (kind === "SailStep" || /^sail\b/.test(words))) return { ...on, do: "qh-sail", at, prefer, why: text };
    // No words and an item lit up: the item is for the NPC or object (Gertrude's cat, Dwarf Cannon's toolkit; the words are on the section,
    // which the bridge leaves out). Something to give back, lit up, too ("Return the kitten to Gertrude's cat").
    if ((/^use /.test(words) || !words.trim() || (aim === "npc" && Words.givenTimes(text) > 0) || (aim === "npc" && /^(?:return|give|hand|feed|offer|deliver|place|put) /.test(words))) && highlighted.length && (aim === "npc" || aim === "object")) {
        const first = heldOf(highlights[0]);
        if (first.id !== null && !/^\d+$/.test(first.name) && !without(first.name)) {
            // By its id: Death Plateau's five stones are all "Stone ball" (seen live). `exact`: it holds another of that name.
            const taken = itemReqs.filter(r => r.ids.includes(first.id)).flatMap(r => r.ids);
            const named = held({ name: first.name, count: 1 }) >= 1, exact = named && Boolean(countId) && ![first.id, ...taken].some(id => countId(id) > 0);
            if (!named || exact) return { ...on, do: "qh-get", item: first.name, ids: [first.id], count: 1, want: 1, ...(exact ? { exact } : {}), why: "needs 1 x " + first.name + " for " + questName };
        }
        return { ...on, do: "qh-use", item: first.name, ...(first.id !== null ? { itemId: first.id } : {}), kind: aim === "npc" ? "npc" : "loc", ids, at, prefer, why: text };
    }
    if (filled) return { ...on, do: "qh-use", item: filled, kind: "loc", ids, at, prefer, why: text };
    // "Use the bucket on the barrel" with nothing highlighted: the item between "use" and "on" that the step needs or the bag holds (live
    // 2026-12-22: Misthalin Mystery's barrel was searched again and again). "Use the ladder" names no such item: a click on it.
    const using = aim === "npc" || aim === "object" ? (/(?:^|\b(?:and|then|go|right-click) )use (?:the |your |an? |some )?(.+?) (?:on|with) /.exec(words) ?? /\bby using (?:the |your |an? |some )?(.+?) on (?:it|them|the)\b/.exec(words) ?? /[.] use (?:the |your |an? |some )?([^.]+?) on (?:him|her|it|them)\b/.exec(words))?.[1] : null;
    // "... then use the vodka on the pineapple chunks": both are items, for each other, once the talk before it is done (Eadgar's Ruse's Pete).
    const other = using && aim === "npc" ? /^(?: (?:the|your|an?|some))? ?([^.,]+)/.exec(words.slice(words.indexOf(using) + using.length).replace(/^ (?:on|with)/, ""))?.[1] : null;
    if (using && !(other && itemReqs.some(r => Words.mention(other, need(r).name) >= 0))) {
        const need1 = itemReqs.map(r => ({ ...need(r), ids: r.ids })).find(n => Words.mention(using, n.name) >= 0);
        const name = need1 ? [need1.name, ...need1.ids.map(id => nameOf(id)).filter(Boolean)].find(n => holds(n) > 0) : holds(using) > 0 ? using : null;
        if (name) return { ...on, do: "qh-use", item: name, kind: aim === "npc" ? "npc" : "loc", ids, at, prefer, why: text };
    }
    // "Use the key to open the gate": the key it needs and holds, on the gate.
    const key = aim === "object" && /^use (?:the |your )?(?:[a-z']+ )*key to (?:open|unlock)\b/.test(words) ? itemReqs.map(r => need(r).name).find(n => /\bkey$/i.test(n) && holds(n) > 0) : null;
    if (key) return { ...on, do: "qh-use", item: key, kind: "loc", ids, at, prefer, why: text };
    if (step.haul) return { ...on, do: "qh-herd", haul: true, ids: [1394], at: null, option: "Push", why: text }; // Questing.haul
    if (step.swap) return { ...on, do: "qh-swap", asks: step.swap, ids: [], at: { x: 3254, y: 3446, z: 0 }, prefer, why: text };
    if (step.shoot) return { ...on, do: "qh-shoot", ids, at, why: text };
    if (aim === "npc") {
        // An instruction that is not a click on the NPC (audit 2026-12-20: Children of the Sun's "Follow the guard ... hide" became
        // Talk-to, on an NPC with no Talk-to): named and left, so the quest waits and another activity goes on, never a wrong click.
        // A plain follow is played: stay near the NPC as it walks (A Ruff Situation's dog walks on only while its player is near);
        // one with hiding in it is played from further behind (Questing.tail).
        // "Follow the path west of Burthorpe" is the way to the NPC (Troll Stronghold's Tenzing).
        const way = /^follow (?:the |this )?(?:\w+ )?(?:path|road|trail|track|tunnel|passage|river|coast)\b/.test(words);
        const unseen = /\b(hid(e|ing)|sneak|unseen|without being seen|not see|does not see|doesn't see)\b/.test(words);
        if (/^follow\b/.test(words) && !way) return { ...on, ...(unseen ? { unseen } : {}), ...(LOOKS_FAR.test(words) ? { behind: 12, ...(/marked locations/.test(words) ? { narrow: true } : {}) } : {}), do: "qh-follow", ids, at, roam: Number.isFinite(target?.roam) ? target.roam : 0, why: text };
        // "Wait ... for Idris to appear. Afterwards, go talk to Lord Iorwerth": the talk is what it points at.
        if (Words.WATCH.test(words) && !/\bafterwards,? (?:go )?(?:talk|speak) to\b/.test(words)) return { ...on, do: "qh-watch", ids, at, prefer, why: text };
        // A pocket picked by a trick (The Feud): Questing.rob.
        const rob = /\bpickpocket\b/.test(words) ? (/\bknock (?:him|her|it|them) out\b/.test(words) ? "knock-out" : /\bdistract/.test(words) ? "distract" : null) : null;
        if (rob) return { ...on, do: "qh-npc", ids, at, option: rob === "distract" ? "Talk-to" : "Lure", rob, prefer, why: text };
        const verb = way ? null : UNPLAYED.exec(words)?.[1];
        if (verb) return { ...on, do: "idle", qh: "unsupported", unsupported: verb, why: "cannot play a \"" + verb + "\" step yet: " + text.slice(0, 100) };
        // An animal driven to the tile it marks (Sheep Herder's gate): Questing.herd.
        // One to wake and kill (Observatory Quest's sleeping guard) is prodded, then fought once up: Questing.roused.
        const wake = /^prod\b/.test(words) && /\bkill (?:him|her|it|them)\b/.test(words);
        const gate = /^prod\b/.test(words) && !wake ? (step.targets ?? []).find(t => t?.kind === "tile" && t.marked) : null;
        if (gate) return { ...on, do: "qh-herd", ids, at, to: { x: gate.x, y: gate.y, z: gate.plane ?? 0 }, option: "Prod", why: text };
        const option = wake ? "Prod" : /^(kill|defeat|attack|slay|fight)|^use .+ to hunt down\b/.test(words) ? "Attack" : /^(purchase|buy|trade)/.test(words) ? "Trade" : /^pickpocket|\binstead of talking to (?:him|her|them)\b.*\bpickpocket\b/.test(words) ? "Pickpocket" : "Talk-to";
        const drops = itemReqs.filter(r => r.met === false && dropped(r)).flatMap(r => r.ids);
        return { ...on, do: "qh-npc", ids, at, option, prefer, ...(drops.length ? { drops } : option === "Attack" && Words.killedFor(text) ? { spoils: Words.killedFor(text) } : {}), why: text };
    }
    // A piece of jewellery at any furnace, from the bar it needs (Family Crest's perfect ruby necklace): the furnace's own menu, not a click on it.
    const bar = aim === "object" && !at && /^make (?:a|an|the) .+ at (?:a|any) furnace\b/.test(words) ? itemReqs.find(r => /\bbar$/i.test(clean(need(r).name))) : null;
    if (bar) return { ...on, do: "qh-words", station: { place: "furnace", items: [{ name: need(bar).name, ids: bar.ids }] }, prefer, why: text };
    // An item highlighted for an object is the one a player uses on it when no option of the object is what the words ask ("Put garlic in the pipes").
    const lit = heldOf(highlights.find(x => x.id === null || !/^\d+$/.test(x.name)));
    // Nothing lit, and the words put something in or on it that the step needs ("Place some food in the nearby chest").
    const inIt = !lit && aim === "object" ? /^(?:place|put) (.+?) (?:in|into|on|onto) /.exec(words)?.[1] : null;
    const placed = inIt ? itemReqs.find(r => r.met !== false && Words.mention(inIt, need(r).name.replace(/^any /i, "")) >= 0) : null;
    // "Use the Lunar Altar to make some lunar glass.", with nothing lit: of what the step takes, the one single thing in the bag.
    const single = !lit && aim === "object" && /^use (?:the |an? |your )?.+? to make\b/.test(words) ? itemReqs.filter(r => r.met !== false && need(r).count === 1 && holds(need(r).name) > 0) : [];
    if (single.length === 1) return { ...on, do: "qh-use", item: need(single[0]).name, kind: "loc", ids, at, prefer, why: text };
    const use = lit ? { name: lit.name, ids: lit.id === null ? [] : [lit.id] } : placed ? { name: need(placed).name, ids: placed.ids } : null;
    // Something lit up to be cooked on it: a click on a range cooks only what it knows as food (Mourning's End Part I's toxic naphtha).
    if (aim === "object" && lit && /^cook /.test(words) && Words.mention(words, lit.name) >= 0 && holds(lit.name) > 0) return { ...on, do: "qh-use", item: lit.name, ...(lit.id !== null ? { itemId: lit.id } : {}), kind: "loc", ids, at, prefer, why: text };
    if (aim === "object") return { ...on, do: "qh-loc", ids, at, text, prefer, ...(use ? { use } : {}), why: text };
    // Items in the bag to join, though the guide calls it an item step (Creature of Fenkenstrain's amulets, seen live).
    const joined = aim === "item" && Words.COMBINE.test(Words.afterLook(words)) ? Words.together(text, itemReqs.map(r => ({ name: need(r).name, ids: r.ids, highlighted: highlights.some(h => r.ids.includes(h.id)) }))) : [];
    if (joined.length && joined.every(g => held({ ...g, count: 1 }) > 0)) return { ...on, do: "qh-combine", items: joined, at, prefer, why: text };
    if (aim === "item" && !uses) return { ...on, do: "qh-take", ids, at, why: text };
    const taken = itemReqs.find(r => gives(r) && r.met === false) ?? itemReqs.find(gives) // the one it still lacks first (Olaf's ropes, after his barrels)
        ?? (!aim && at && /^get\b.* (?:from|behind)\b/.test(words) ? itemReqs.find(r => r.met === false && Words.mention(text, need(r).name) >= 0) : null); // nowhere to buy, but it lies there
    if (taken) return { ...on, do: "qh-take", ids: taken.ids, at, why: text };
    // No NPC, object or item to go to: what Quest Helper highlights in an interface, a scene to watch, items in the bag, else the words.
    const clicks = (step.widgetHighlights ?? []).filter(r => ["step", "button", "widget"].includes(r?.kind) && Number.isInteger(r.id)).map(r => ({ id: r.id, child: r.child ?? -1, itemId: r.itemId ?? -1 }));
    // The quetzal's map, lit before it is open: the walk there takes the quetzal by itself.
    for (const c of clicks) if (c.id >>> 16 === PENGUIN_EMOTES && (c.id & 0xffff) > 8) c.id -= 8;
    if (clicks.length && !(at && clicks.every(c => c.id >>> 16 === QUETZAL_MAP))) return { ...on, do: "qh-widget", clicks, ...(prefer.length ? { prefer } : {}), why: text };
    if (Words.WATCH.test(words)) return { ...on, do: "qh-watch", at, prefer, why: text };
    if (kind === "DigStep" || /^dig\b/.test(words)) return { ...on, do: "qh-item", item: "Spade", ids: [], verb: "dig", at, prefer, why: text };
    const lights = new Set(highlights.map(x => x.id).filter(id => id !== null));
    const groups = itemReqs.map(r => ({ name: need(r).name, ids: r.ids, highlighted: r.ids.some(id => lights.has(id)) || highlighted.some(n => lower(n) === lower(need(r).name)) }));
    const station = at ? null : Words.station(text, groups);
    if (station) return { ...on, do: "qh-words", station, prefer, why: text };
    const waters = !at && /^water\b/.test(words) && groups.some(g => /^watering can\b/i.test(g.name)); // a plant in its pot, in the bag
    const pair = waters || Words.COMBINE.test(Words.afterLook(words)) ? Words.together(text, groups) : [];
    if (pair.length) return { ...on, do: "qh-combine", items: pair, at, prefer, why: text };
    // "Right-click the Commorb and select 'contact' ..." (Wanted!, seen live): that option of an item it needs.
    const menu = /\bright[- ]click (?:on )?(?:the )?(.+?) and select (?:the )?['"\u2018\u201c]?([\w-]+)/.exec(words), clicked = menu && groups.find(g => Words.mention(menu[1], g.name) >= 0);
    if (clicked) return { ...on, do: "qh-item", item: clicked.name, ids: clicked.ids, verb: menu[2], at, prefer, why: text };
    const quoted = /^use the ['"\u2018\u201c]([\w-]+)['"\u2019\u201d] option on (?:the |your )?(.+)/.exec(words), its = quoted && groups.find(g => Words.mention(quoted[2], g.name) >= 0);
    if (its) return { ...on, do: "qh-item", item: its.name, ids: its.ids, verb: quoted[1], at, prefer, why: text };
    const fills = at ? null : /\bthen put (?:\d+ |the |some )*([^.]+?) in(?:to)? (?:the |your )?([^.]+)/.exec(words), both = fills ? [fills[1], fills[2]].map(n => groups.find(g => Words.mention(n, g.name) >= 0)) : [];
    if (both[0] && both[1] && both[0] !== both[1]) return { ...on, do: "qh-combine", items: both.map(({ name, ids }) => ({ name, ids })), at, prefer, why: text };
    // "Check the 8-gallon jug and empty it.": the second is what it is for.
    const empties = /^check the [^.]+ and (empty) it\b/.exec(words);
    if (empties && !at) return { ...on, do: "qh-item", item: null, ids: [], verb: empties[1], at: null, prefer, why: text };
    const verb = Words.itemVerb(text);
    if (verb) {
        // The item it highlights, else the one it needs that the words name; "Search the tent" with no item to match is about what is in view.
        const it = groups.find(g => g.highlighted) ?? groups.find(g => Words.mention(text, g.name) >= 0);
        if (it || /^(read|drink|eat|equip|wear|wield|drop|bury)$/.test(verb)) return { ...on, do: "qh-item", item: it?.name ?? null, ids: it?.ids ?? [], verb, at, prefer, why: text };
    }
    // What to do once there, said after the way ("Once on stage, play the enchanted lyre.", "Stand in the south room and drink the potion"): on
    // that very tile.
    const there = at ? /^stand [^.,]+ and right-click (\w+) (?:the |your )?(.+)/.exec(words) : null, one = there && groups.find(g => Words.mention(there[2], g.name) >= 0 || lower(g.name).startsWith(there[2].replace(/\W+$/, "")));
    if (one) return { ...on, do: "qh-item", item: one.name, ids: one.ids, verb: there[1], at, exact: true, prefer, why: text };
    const later = /\bonce [^.,]+, (play|blow|read|ring|rub|activate|equip|wear|wield) /.exec(words) ?? (at ? /^stand [^.,]+ and (play|blow|read|ring|rub|activate|drink|eat|equip|wear|wield) /.exec(words) : null);
    const then = later && groups.find(g => Words.mention(words.slice(later.index), g.name) >= 0);
    if (then) return { ...on, do: "qh-item", item: then.name, ids: then.ids, verb: later[1], at, exact: true, prefer, why: text };
    // A shadow device goes down on the player's own tile, by its own "Place" (Desert Treasure II's Whisperer).
    const device = at && questKey === "desert_treasure_ii" ? /\bplace the (shadow blocker|(?:revitalising )?idol|anima portal)\b/.exec(words) : null, down = device && groups.find(g => lower(g.name).endsWith(device[1]) && held({ ...g, count: 1 }) > 0);
    if (down) return { ...on, do: "qh-item", item: down.name, ids: down.ids, verb: "place", at, exact: true, prefer, why: text };
    // No words and two items, both in the bag, one of them lit up: used on each other (Getting Ahead's knife and soft clay, seen live).
    if (!words.trim() && !at && groups.length === 2 && groups.some(g => g.highlighted) && groups.every(g => held({ ...g, count: 1 }) > 0)) return { ...on, do: "qh-combine", items: groups, at, prefer, why: text };
    // No words, an item in the bag lit up: its own option ("Clean" on Jungle Potion's herbs).
    const own = !words.trim() && !at ? groups.find(g => g.highlighted && held({ ...g, count: 1 }) > 0) : null;
    if (own) return { ...on, do: "qh-item", item: own.name, ids: own.ids, verb: "", at, prefer, why: text };
    // The way out every player has, when the words ask to teleport and point at nothing (Lost City's Entrana dungeon), or only to go back
    // to a town (Merlin's Crystal: "Return to Catherby." from Keep Le Faye's roof; the next step has its own place).
    if (!at && (/^teleport (?:away|out|home|to lumbridge)\b/.test(words) || /^(?:return|go back|head back) to [a-z']+(?: [a-z']+)?\.?$/.test(words.trim()))) return { ...on, do: "home", why: text };
    if (at) return { ...on, do: "qh-walk", at, prefer, ...(/^lead (?:the |him |her |them )/.test(words) ? { lead: true } : {}), why: text };
    if (words.trim() && kind !== "PuzzleWrapperStep") return { ...on, do: "qh-words", prefer, why: text };
    return { ...on, do: "idle", qh: "unsupported", why: "cannot play " + (kind || "this") + " step yet: " + text.slice(0, 100) };
}

/**
 * Whether the object a "use X on Y" step points at is only the way to Y: stairs or a ladder its words do not name (Quest Helper gives the
 * climb the words of the step after it). It is climbed, not used on.
 */
const unspaced = s => lower(clean(s)).replace(/ /g, ""); // "the bean stalk" is the Beanstalk
const onTheWay = (text, loc) => Boolean(clean(text)) && (loc?.options ?? []).some(o => /^climb/i.test(o ?? "")) && Words.mention(text, loc?.name ?? "") < 0 && !unspaced(text).includes(unspaced(loc?.name ?? "?"));

// What a purchase whose price the words do not give is allowed for (a beer, a rum, a disguise).
const BUYING = 100;
/** The coins to carry for a step: what it lists, a price in its words, the quest's own list (fares it names nowhere else), else a purchase's. */
function coinsFor(result, step, text) {
    const thousands = r => Number(/\b(\d+)k gp\b/i.exec(clean(r?.name))?.[1] ?? 0) * 1000; // "... OR 10k gp" (Wanted!'s Commorb)
    const listed = list => Math.max(0, ...(list ?? []).filter(Boolean).map(r => (/coins$/i.test(need(r).name) ? need(r).count : thousands(r))));
    const said = Math.max(0, ...[...String(text).matchAll(/\b(\d[\d,]*) ?(?:coins|gp|gold)\b/gi)].map(m => Number(m[1].replace(/,/g, ""))));
    const panel = Math.max(0, ...(result?.overlayPanel ?? []).map(line => thousands({ name: line?.left }))); // told nowhere else
    return Math.max(listed(step?.requirements), said, panel) || listed(result?.overview?.itemRequirements) || (Words.BUY.test(lower(text)) ? BUYING : 0);
}

/** Whether the guide's step takes items it has no name for ("3 items Mortifer told you to get"): what was said in the talk names them. */
const unnamed = result => (result?.activeStep?.requirements ?? []).some(r => r.ids?.length && r.ids.every(id => id < 0));

/**
 * The option to click on a step's NPC: the step's own when the NPC shows it; a talk step also takes any "Talk..." it shows; with no
 * list from the client (older SDK), the step's. `answers`: the dialogue choices the guide gives. Null when none it shows fits, or it shows none: nothing is clicked.
 */
function npcOption(wanted, shown, text = "", answers = []) {
    if (!Array.isArray(shown)) return wanted;
    const words = lower(text), can = o => shown.find(s => lower(s) === o) ?? null;
    // One of the guide's answers is the purchase ("Buy a drink"): it is made in talk, not from the shop (Desert Treasure I, seen live).
    if (/^(talk|trade)/i.test(wanted) && (answers ?? []).some(a => /^(?:i'd like to )?buy\b/i.test(a)) && can("talk-to")) return can("talk-to");
    // The words say to buy, wherever in them, and the NPC trades: its shop (Zembo's rum). To kill, and it has no talk: a fight (What
    // Lies Below's outlaws, "Go to the Bandits ... and kill 5", 1,874 failed talks, seen live).
    // Not what it may buy there "if you still need them", after what it came to say (Oronwen's dyes, seen live).
    const told = Words.sentences(text), must = told.filter((s, i) => !i || !/\bif you (?:still )?need\b/.test(s)).join(" ");
    if (/^talk/i.test(wanted) && Words.BUY.test(must) && can("trade")) return can("trade");
    if (/^talk/i.test(wanted) && Words.FIGHT.test(words) && can("attack") && !shown.some(o => /^talk/i.test(o))) return can("attack");
    if (/^talk/i.test(wanted) && /^accuse\b/.test(words) && can("choose")) return can("choose"); // the traitor in the Tower of Ascension
    if (/^talk/i.test(wanted) && /\bretrieve\b/.test(words) && can("pick-up")) return can("pick-up"); // the witch's cat
    // "Fly with Captain Errdo to Gandius", "Travel with the glider": the pilot's glider (Questing.pickPlace).
    if (/^talk/i.test(wanted) && /^fly\b|\bglider\b/.test(words) && can("glider")) return can("glider");
    if (/^talk/i.test(wanted) && /\bcan teleport you there\b/.test(words) && can("teleport")) return can("teleport");
    // A talk is only the guess for an instruction with no other verb: the instruction's own first word, when the NPC shows it as an
    // option, is the click ("Interact with the stray dog", seen live: its only option was Interact), quoted or not ("Right-click 'sober-up' on Skippy"). A fight is never swapped.
    const verb = /^talk/i.test(wanted) ? lower(String(text).trim().replace(/^right[- ]click (?:and )?/i, "").split(/\s+/)[0] ?? "").replace(/^['"\u2018\u201c]|['"\u2019\u201d]$/g, "") : "";
    const own = verb ? shown.find(o => lower(o) === verb && !/^(talk|examine|walk)/i.test(o)) : null;
    if (own) return own;
    // A seller with no shop is asked in talk (Vampyre Slayer's bartender: "no Trade on Bartender", seen live).
    const plain = o => lower(o).replace(/-/g, ""), exact = shown.find(o => plain(o) === plain(wanted)) ?? (/^(talk|trade)/i.test(wanted) ? shown.find(o => /^talk/i.test(o)) : null)
        ?? (/^pickpocket$/i.test(wanted) ? shown.find(o => /^steal-from$/i.test(o)) : null); // the Dig Site's workmen
    if (exact) return exact;
    // A talk to an NPC with one option besides Examine and Walk: that one is the talk ("Talk to the stray dog", only Interact shown,
    // seen live: stage 50 of A Ruff Situation, Q06 and Q39 stuck). Several and no Talk-to: no guess.
    const only = /^talk/i.test(wanted) ? shown.filter(o => !/^(?:examine|walk(?:[ -]here)?)$/i.test(o)) : [];
    return only.length === 1 && !/^attack$/i.test(only[0]) ? only[0] : null;
}

/** The talk that gets a lost item back from its `giver` (Words.givenBackBy), the answer that names the item first; null without one. */
function askGiver(step) {
    return step?.giver ? { ...step, do: "qh-npc", ids: [], at: null, option: "Talk-to", prefer: [lower(step.item)], why: step.helper?.text ?? step.why } : null;
}
/** The item in the bag that a guide lights up (`use`: its name and `ids`): that very one, as several may share the name; else by its name. */
function litItem(items, use) {
    return use ? items.find(i => use.ids?.includes(i.id)) ?? items.find(i => lower(i.name) === lower(use.name)) ?? null : null;
}

/**
 * An item a step needs that is in its bank: a withdraw step, not a purchase, for what the step still lacks (`count`) or as much of
 * it as the bank holds; the rest is got the usual ways next. A bank it has never looked in is tried first, as a player who logs in
 * knows their bank does (an account stocked when it was made would otherwise buy what it owns); the withdrawal remembers the bank,
 * so the next pass knows. Null when the bank holds none or the account has no bank.
 */
function getFrom(step, poss, rules = {}, nameOf = null) {
    if (step?.do !== "qh-get" || rules?.bank === false) return null;
    // An item the step accepts in several kinds (Quest Helper's alternates: "Fur" is any of Fur, Bear fur, Grey wolf fur...): the kind
    // it has banked is the one it takes (seen live: Quest 50, Bear fur banked, looked for a shop selling "Fur").
    if (nameOf && !((poss?.holds?.(step.item)?.banked ?? 0) > 0)) {
        const other = itemNames(step, nameOf).find(n => n !== step.item && (poss?.holds?.(n)?.banked ?? 0) > 0);
        if (other) return getFrom({ ...step, item: other }, poss, rules);
    }
    if (poss?.bankSource === "unknown" || (poss?.bankSource === "partial" && !((poss?.holds?.(step.item)?.banked ?? 0) > 0))) {
        const want = step.count ?? 1;
        return { do: "withdraw", from: "bank", items: [step.item], amounts: { [step.item]: want }, look: true, forMethod: "questing", quest: step.quest, questName: step.questName, skill: "questing",
            why: "looks in the bank it has never looked in for " + want + " x " + step.item + " for " + step.questName };
    }
    const banked = poss?.holds?.(step.item)?.banked ?? 0;
    const take = Math.min(banked, step.count ?? 1);
    if (take <= 0) return null;
    return { do: "withdraw", from: "bank", items: [step.item], amounts: { [step.item]: take }, forMethod: "questing", quest: step.quest, questName: step.questName, skill: "questing",
        why: "takes " + take + " x " + step.item + " out of the bank for " + step.questName };
}

/**
 * What the guide's quest needs, for the bag rules (Inventory `questItems`): lower-case name -> how many, every kind of each item its
 * overview and its step list, coins apart. `stepOnly`: only what the step it shows now uses.
 */
function holding(result, { nameOf = () => null, stepOnly = false, quest = null } = {}) {
    const out = new Map(), seen = new Map();
    // "Food", any of it and uncounted, is no item of the quest: a full bag of fish could make no room (While Guthix Sleeps' weights).
    const anyFood = r => /\bfood\b/i.test(r?.name ?? "") && (r.ids ?? []).length > 3 && !(Number(r.quantity) > 1);
    for (const r of [...(stepOnly ? [] : (result?.overview?.itemRequirements ?? []).filter(r => !anyFood(r))), ...((result?.activeStep ?? result?.step)?.requirements ?? [])]) {
        if (!r || !(r.ids ?? []).length) continue;
        const n = need(r);
        if (/coins$/i.test(n.name)) continue;
        for (const name of new Set([n.name, ...r.ids.map(id => nameOf(id))].filter(Boolean).map(lower))) {
            // Another item of the same name (no id in common) is kept as well; the same item listed again is not.
            const others = seen.get(name) ?? [], same = others.find(o => o.ids.some(id => r.ids.includes(id)));
            if (same) same.count = Math.max(same.count, n.count ?? 1); else others.push({ ids: r.ids, count: n.count ?? 1 });
            seen.set(name, others);
            out.set(name, others.reduce((t, o) => t + o.count, 0));
        }
    }
    // What this quest's own rows fetch, which the guide does not name (LEFT_OUT's `get`: the runes of Enakhra's temple).
    for (const { get } of LEFT_OUT[quest] ?? []) if (get?.name && !/^coins$/i.test(get.name)) out.set(lower(get.name), Math.max(out.get(lower(get.name)) ?? 0, get.count ?? 1));
    return out;
}

const PREP_SPARE = 2;
// Quests a guide's own list leaves out though a step cannot be done without them: the memorial over the experiments' cave.
const UNLISTED = { rag_and_bone_man_ii: ["Creature of Fenkenstrain"] };

// The altar that changes to each book and back (Pray): the Jaldraocht Pyramid's, Lunar Isle's, and the Dark Altar.
const BOOK_ALTARS = { ancient: { ids: [6552], at: { x: 3232, y: 9311, z: 0 }, text: "Pray at the altar in the Jaldraocht Pyramid" }, lunar: { ids: [34771], at: { x: 2157, y: 3863, z: 0 }, text: "Pray at the Astral altar on Lunar Isle" },
    arceuus: { ids: [27979], at: { x: 1715, y: 3882, z: 0 }, text: "Venerate the Dark Altar in Arceuus" } };
const bookWanted = r => (r && r.met === false && /^You must be on the (\w+) spellbook/i.exec(clean(r.name))?.[1]?.toLowerCase()) || null;

/** The altar that gives the book `want` to one on `book`; null when it is on it, or none is known. Back to the normal book: where it changed. */
const altarFor = (want, book) => (!want || !book || want === book ? null : BOOK_ALTARS[want === "normal" ? book : want] ?? null);

/** The walk to an altar for the spellbook (`book`: the one it is on) the step, or a quest not yet started, asks for. Null when none is, or it is on it. */
function forBook(result, { questKey, questName = questKey, book = null } = {}) {
    const started = (result?.questProgress ?? []).find(q => q?.questKey === questKey)?.status !== "NOT_STARTED";
    const want = [...((result?.activeStep ?? result?.step)?.requirements ?? []), ...(started ? [] : result?.overview?.generalRequirements ?? [])].map(bookWanted).find(Boolean);
    const altar = altarFor(want, book);
    return altar ? { quest: questKey, questName, skill: "questing", helperQuest: true, do: "qh-loc", ...altar, why: altar.text + ": " + questName + " needs the " + want + " spellbook" } : null;
}

/**
 * Getting ready before a quest starts, as a player reads the panel's overview first: a skill, quest or other requirement it does not
 * meet blocks the quest (idle, `blocked: "requirements"`, `needs`); else the first listed item it lacks is fetched (qh-get, `prep`),
 * skipping the names in `skip` (items it found no way to get: many are handed over during the quest). Null once started, or ready, or
 * once it has `made` something of what it brought (the log's `made`): the list still names what went into it.
 */
function prep(result, { questKey, questName = questKey, has = () => false, count = null, skip = () => false, nameOf = () => null, slotOf = () => null, stacks = () => true, room = null, made = null, countId = null, done = () => true, book = null } = {}) {
    // Of any of its kinds, as stepFor counts.
    const alike = countId ? twins(result?.overview?.itemRequirements, nameOf) : new Set();
    const held = n => n.ids.some(id => alike.has(id)) ? n.ids.reduce((t, id) => t + countId(id), 0) : [...new Set([n.name, ...n.ids.map(id => nameOf(id)).filter(Boolean)])].reduce((t, name) => t + (count ? Math.max(0, count(name)) : has(name) ? n.count : 0), 0);
    const progress = (result?.questProgress ?? []).find(q => q?.questKey === questKey);
    const o = result?.overview ?? {};
    // Something not on the list: one of the listed items it picked up on the way is not a thing made of them.
    const listed = new Set((o.itemRequirements ?? []).flatMap(r => [r?.name, ...(r?.ids ?? []).map(id => nameOf(id))]).filter(Boolean).map(lower));
    if (!progress || progress.status !== "NOT_STARTED" || made?.some(n => !listed.has(lower(n)))) return null;
    const base = { quest: questKey, questName, skill: "questing", helperQuest: true };
    const unmet = (o.generalRequirements ?? []).filter(r => r && r.met === false && !(r.ids ?? []).length).map(r => clean(r.name)).filter(Boolean)
        .concat((UNLISTED[questKey] ?? []).filter(n => !done(n)).map(n => "Finished " + n));
    const pray = unmet.length && unmet.every(n => bookWanted({ name: n, met: false })) ? forBook(result, { questKey, questName, book }) : null;
    if (pray) return pray;
    if (unmet.length) return { ...base, do: "idle", qh: "requirements", blocked: "requirements", needs: unmet, why: questName + " needs " + unmet.slice(0, 3).join(", ") };
    // What takes one slot first, the last one kept for its coins; a load of one thing leaves PREP_SPARE slots free. With no room left the quest starts with what it has.
    const slots = n => (n.ids.every(id => stacks(id)) ? 1 : n.count);
    const lacksOf = n => { const lacks = lacking(n, held(n), null, stacks); return !lacks || room === null ? lacks : slots(n) === 1 ? (room > 1 || held(n) > 0 ? lacks : 0) : Math.min(lacks, Math.max(0, room - PREP_SPARE)); };
    const item = (o.itemRequirements ?? []).filter(r => r && r.met === false && (r.ids ?? []).length && !/coins$/i.test(need(r).name)).flatMap(r => pieces(r, nameOf, slotOf))
        .map(r => wanted(r, { nameOf, stacks })).sort((a, b) => slots(a) - slots(b)).find(n => lacksOf(n) > 0 && !skip(n.name));
    const lacks = item ? lacksOf(item) : 0;
    return item ? { ...base, do: "qh-get", item: item.item, ...(item.label ? { label: item.label } : {}), ids: item.ids, count: lacks, want: item.count + (item.spare ?? 0), prep: true, why: "gets ready for " + questName + ": " + lacks + " x " + item.name } : null;
}

/**
 * The NPC or object the step's words name, among those in view near where it points, when none has the step's ids (Quest Helper's ids
 * are RuneLite's, one version of an NPC; the game may spawn another: Archmage Sedridor for "Bring the notes to Sedridor", live
 * 2026-12-20). Its whole name or a distinctive word of it (4+ letters) in the words; the one named first wins, as the words name who
 * before where ("Sedridor in the Wizard Tower's basement": not a Wizard), then the nearest to `at` within `radius`.
 */
function named(list = [], text = "", at = null, radius = 12) {
    const words = " " + lower(clean(text)).replace(/[^a-z0-9' ]+/g, " ") + " ";
    const pos = w => Math.min(...[" " + w + " ", " " + w + "'s "].map(s => words.indexOf(s)).filter(i => i >= 0), Infinity);
    const nameOf = e => lower(clean(e?.name)).replace(/[^a-z0-9' ]+/g, " ").trim();
    const whole = e => (nameOf(e) ? pos(nameOf(e)) : Infinity);
    const first = e => Math.min(whole(e), ...nameOf(e).split(/\s+/).filter(w => w.length >= 4).map(pos));
    const far = e => (at ? Math.max(Math.abs(e.x - at.x), Math.abs(e.y - at.y)) : (e.distance ?? 0));
    const fits = list.filter(e => (!at || far(e) <= radius) && first(e) < Infinity);
    // The one on the very tile it points at, by its whole name: another quest changed its id (Defender of Varrock's trapdoor by the ditch).
    const there = at ? fits.find(e => far(e) === 0 && (e.z ?? 0) === (at.z ?? 0) && whole(e) < Infinity) : null;
    if (there) return there;
    // A whole name of two words or more beats one word of another's (Pirate's Treasure: the Customs officer, not Port Sarim's "Port" master).
    const full = fits.filter(e => nameOf(e).includes(" ") && whole(e) < Infinity);
    return (full.length ? full : fits).sort((a, b) => first(a) - first(b) || far(a) - far(b))[0] ?? null;
}

/**
 * The NPC in view a step means: the nearest to where it points with one of its ids; when that one does not offer the click, another the
 * words name that does (Prince Ali Rescue points at a Jail guard, who only fights, for Joe); else one the words name. A fight keeps its ids.
 * Of several alike (Gertrude's Cat's Crates, an NPC each), another each try (`tries`).
 */
function npcFor(list, step, tries = 0, me = null) {
    // Any shipwright will do (Questing.lostBoat): the nearest who offers it.
    if (step.option === "Recover-boat") return list.filter(e => (e.options ?? []).includes(step.option)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0] ?? null;
    // A fight somebody else has begun is theirs ("Someone else is fighting that."): one that is free first (`me`: its own index).
    if (me !== null && /^attack$/i.test(step.option ?? "")) {
        const free = list.filter(e => !(e.interactingIndex >= 0 && e.interactingIndex !== null) || e.interactingIndex === me);
        if (free.length < list.length && free.some(e => showsAs(e, step.ids))) return npcFor(free, step, tries);
    }
    const at = step.at ?? null, far = e => (at ? Math.max(Math.abs(e.x - at.x), Math.abs(e.y - at.y)) : (e.distance ?? 0));
    const own = list.filter(e => showsAs(e, step.ids)).sort((a, b) => far(a) - far(b))[0] ?? null;
    const words = step.why ?? step.helper?.text ?? "", offers = e => Boolean(npcOption(step.option, e.options, words, step.prefer));
    // Something to give, its own one off the guide's tile and a namesake on it: that one is the quest's (My Arm at his patch).
    // With neither told apart so, each in turn: the one it was held out to did nothing.
    const namesakes = step.do === "qh-use" && own && at ? list.filter(e => e.name === own.name && e.id !== own.id).sort((a, b) => far(a) - far(b)) : [];
    const placed = far(own ?? {}) >= 3 && namesakes.find(e => far(e) === 0) || (tries % 2 === 1 && namesakes[0]) || null;
    if (placed) return placed;
    if (own && (!step.option || /^attack$/i.test(step.option) || offers(own))) {
        const alike = list.filter(e => e.id === own.id && e.name === own.name && (!step.option || offers(e) === offers(own)) && Math.max(Math.abs(e.x - own.x), Math.abs(e.y - own.y)) <= 15);
        return nthOf(alike.sort((a, b) => far(a) - far(b)), /^push\b/i.test(words) ? 0 : tries) ?? own; // one pushed out of place is a puzzle spoilt
    }
    return named(list.filter(offers), words, at) ?? own ?? named(list, words, at);
}

/** The NPC of a talk step among those in view, by its id or the name in the words (a multi-NPC shows another id), if it offers a click; else null. */
function npcSeen(list, step) {
    const npc = npcFor(list ?? [], step);
    return npc && (npc.options ?? []).length && npcOption(step.option, npc.options, step.why ?? "", step.prefer) ? npc : null;
}

/** With none of the step's ids in view: the object on its very tile (or beside it) that offers what the words ask, or null. */
function standingAt(list, text, at) {
    if (!at) return null;
    const off = e => Math.max(Math.abs(e.x - at.x), Math.abs(e.y - at.y));
    return list.filter(e => off(e) <= 1 && (e.z ?? 0) === (at.z ?? 0) && optionFor(text, e.options ?? [], { strict: true })).sort((a, b) => off(a) - off(b))[0] ?? null;
}

/** What stands open on the step's own tile (a trapdoor somebody opened, with another id by now): it can be shut, and something else be done with it. */
const openedAt = (list, at) => !at ? null : list.find(e => { const real = (e.options ?? []).filter(Boolean); return e.x === at.x && e.y === at.y && (e.z ?? 0) === (at.z ?? 0) && real.includes("Close") && real.length > 1; }) ?? null;

/** `first`, the nearest of the step's ids, or what stands on the step's own tile with its name and a click of its when that one is further off: it has another id by now. */
function onSpot(list, first, at) {
    const off = e => Math.max(Math.abs(e.x - at.x), Math.abs(e.y - at.y)), real = e => (e.options ?? []).filter(Boolean);
    if (!first || !at || off(first) < 5) return first;
    return list.filter(e => off(e) <= 1 && (e.z ?? 0) === (at.z ?? 0) && e.name === first.name && real(e).some(o => real(first).includes(o))).sort((a, b) => off(a) - off(b))[0] ?? first;
}

/** Somebody "on the first floor", and the stairs the guide points at have another id by now: what goes up there, beside its tile, or null. */
function upThere(list, text, at) {
    if (!at || !/\bon the (?:first|second|third|top|upper) floor\b|\bupstairs\b/i.test(text ?? "")) return null;
    const off = e => Math.max(Math.abs(e.x - at.x), Math.abs(e.y - at.y));
    return list.filter(e => off(e) <= 3 && (e.z ?? 0) === (at.z ?? 0) && (e.options ?? []).some(o => /^climb-up$/i.test(o ?? ""))).sort((a, b) => off(a) - off(b))[0] ?? null;
}

/**
 * Every other try, another object than the one it points at (`first`): one the words name, when they do not name that one (Quest Helper
 * points at Mountain Daughter's Roots for "dig some mud", and only the Mud beside them gives any). Null to click `first`.
 */
function saidInstead(list, first, text, at, tries = 0) {
    if (!first || !(tries % 2) || named([first], text)) return null;
    // A word inside a longer name of capitals is that place's, not a thing's ("the Tree Gnome Village": no tree; The Path of Glouphrie).
    const inName = (clean(text).match(/(?<=[a-z,] )[A-Z][a-z]+(?: [A-Z][a-z]+)+/g) ?? []).map(lower);
    const free = " " + inName.reduce((t, n) => t.split(n).join(" "), lower(clean(text))).replace(/[^a-z0-9' ]+/g, " ") + " ";
    const ofPlace = e => { const name = lower(clean(e.name)); return !name.includes(" ") && inName.some(n => n.split(" ").includes(name)) && !free.includes(" " + name + " "); };
    const others = list.filter(e => e.name !== first.name && !ofPlace(e) && (e.options ?? []).some(o => o && !/^examine$/i.test(o)));
    // One that offers what the words ask ("dig": Dig-up) before one they only name on the way (Hamal's Tent door).
    const said = new Set(lower(clean(text)).split(/[^a-z]+/));
    return named(others.filter(e => e.options.some(o => said.has(lower(o ?? "").split(/[^a-z]/)[0]))), text, at, 6) ?? named(others, text, at, 6);
}

/** The nearest object offering the step's first word as an option, when only one kind in view does; else null: with two it would be a guess. */
function byVerb(list, text) {
    const verb = lower(String(text ?? "").trim().split(/\s+/)[0] ?? "");
    const offer = verb ? list.filter(e => (e.options ?? []).some(o => lower(o) === verb)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)) : [];
    return new Set(offer.map(e => e.name)).size === 1 ? offer[0] : null;
}

// Verbs a step opens with that mean something other than clicking the NPC it points at.
const UNPLAYED = /^(follow|hide|sneak|escort|lure|lead|chase|tail|trail|spy on|watch|wait for|avoid|protect)\b/;

// A fingerprint of what the step executor plays (stepFor and the steps it leaves): a quest held for a step it could not play is tried
// again once this changes, that is once a new bundle plays more (Questing.questHeld).
const PLAYS = (() => { let h = 5381; for (const c of stepFor.toString() + UNPLAYED.source + Words.together + Words.inView + Words.itemClick) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); })();


/** The NPC a follow step says to go back to when the one followed is not there ("If she isn't there, return to the guard ..."), or null. */
function returnTo(text = "") {
    const m = /\bif (?:she|he|it|they) (?:isn't|is not|aren't|are not) there, (?:return|go back|head back) to (?:the )?([a-z' -]+?)(?= just| in | at | near | by |,|\.|$)/i.exec(String(text));
    return m ? m[1].trim().toLowerCase() : null;
}

/** Whether a scene entry is one of a step's ids: its own id, or the variant the player sees (an object's displayId, an NPC's shownId), as Quest Helper matches an impostor. */
// One the client draws nothing for (no name, no option: a multi-NPC or object at another stage) is not there for a player.
const undrawn = e => Array.isArray(e?.options) && !e.options.some(Boolean) && (e.name == null || e.name === "" || e.name === "null");
const showsAs = (entry, ids = []) => !undrawn(entry) && [entry?.id, entry?.displayId, entry?.shownId].some(id => id != null && ids.includes(id));

/**
 * The NPC a follow step means: one of its ids, nearest first; by the step's words only when it names no ids. A namesake is another
 * NPC (Varrock's own stray dog, id 2922, is not A Ruff Situation's).
 */
const followTarget = (all = [], ids = [], why = "") => ids?.length
    ? all.filter(e => showsAs(e, ids)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0] ?? null
    : named(all, why, null);

/**
 * Where to look for a followed NPC out of view: where it was last seen, then rings 16 tiles apart around where Quest Helper points,
 * out to how far it says the NPC roams (its target's `roam`; the near ring alone without one). A view is about 20 tiles, so each
 * ring's eight spots see the band between it and the next.
 */
/** The names a Quest Helper item may be got under: each of its ids' own item names (a shop stocks "Needle", never "Needle or costume
 *  needle"), then the requirement's name. `nameOf(id)`: the item's name from the cache. */
const itemNames = (step, nameOf = () => null) => {
    // The kinds its words name before the others it lets pass (Quest Helper's antipoisons begin with anti-venom).
    const words = lower(step?.item), said = n => { const kind = lower(n).replace(/\s*\(\d+\)$/, ""); return words.includes(kind) || kind.includes(words); };
    const kinds = (step?.ids ?? []).map(id => nameOf(id)).filter(Boolean);
    return [...new Set([...kinds.filter(said), ...kinds, step?.item].filter(Boolean))];
};

const FOLLOW_RING = [[0, -1], [1, 0], [0, 1], [-1, 0], [0.75, -0.75], [0.75, 0.75], [-0.75, 0.75], [-0.75, -0.75]];
/** Where to look for an NPC a follow step names when it is not in view: where it was last seen, then `prior` (where the quest's last
 *  step was: A Ruff Situation's dog waits at the den while Quest Helper points at the end of its walk), then rings around `at` out to
 *  `roam`, at most 48 tiles (seen live: rings to 100 tiles took bots at stage 35 to Edgeville for two hours). */
const FOLLOW_ROAM = 48;
const followSearch = (seen, at, roam = 0, prior = null) => {
    const spots = seen ? [{ x: seen.x, y: seen.y, z: seen.z ?? 0 }] : [];
    if (prior && !spots.some(s => s.x === prior.x && s.y === prior.y)) spots.push({ x: prior.x, y: prior.y, z: prior.z ?? 0 });
    for (let r = 16; r === 16 || r <= Math.min(roam, FOLLOW_ROAM); r += 16)
        for (const [dx, dy] of FOLLOW_RING) spots.push({ x: at.x + Math.round(dx * r), y: at.y + Math.round(dy * r), z: at.z ?? 0 });
    return spots;
};
/** Where it last acted for quest `key`: its own note (helperAtAfter), else the tile its quest log's last step names ("Name@x,y"), or null. */
const lastAt = (life, key) => {
    const at = life?.helperAt?.[key];
    if (at) return { x: at.x, y: at.y, z: at.z ?? 0 };
    const m = /@(\d+),(\d+)/.exec(String(life?.questLog?.[key]?.last?.why ?? ""));
    return m ? { x: +m[1], y: +m[2], z: 0 } : null;
};
/** Each Quest Helper step's spot, by quest; a follow step's point is where the NPC ends up, not where it was, so it is not kept. */
const helperAtAfter = (notes, step) => {
    const out = { ...(notes ?? {}) };
    if (step?.quest && step.at && /^qh-/.test(String(step.do)) && step.do !== "qh-follow") out[step.quest] = { x: step.at.x, y: step.at.y, z: step.at.z ?? 0 };
    return out;
};

// Where each follow objective last saw its NPC, by quest and words, the latest FOLLOW_KEEP: kept in the character's note, so it is there on
// the next step and after a logout, and one quest's NPC is never looked for where another's was. A save from before holds one, by its words.
const FOLLOW_KEEP = 12;
const followKey = step => String(step?.quest ?? "") + "|" + String(step?.why ?? "");
const followSeenAt = (notes, step) => {
    const s = notes?.why != null ? (notes.why === step?.why ? notes : null) : notes?.[followKey(step)];
    return s ? { x: s.x, y: s.y, z: s.z ?? 0 } : null;
};
/** The notes after a step: this sighting under its own objective (none this time keeps the last), and a finished quest's forgotten. */
const followSeenAfter = (notes, result, now = Date.now()) => {
    const step = result?.step, old = notes?.why != null ? {} : { ...(notes ?? {}) };
    if (result?.followSeen) { const { x, y, z } = result.followSeen; old[followKey(step)] = { x, y, z: z ?? 0, at: now }; }
    const done = result?.questDone && step?.quest ? step.quest + "|" : null;
    return Object.fromEntries(Object.entries(old).filter(([k]) => !done || !k.startsWith(done)).sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)).slice(0, FOLLOW_KEEP));
};

/**
 * After a step was played: whether Quest Helper (`result`, asked again) now shows another one. Compared as if every item were held, so
 * the item the step used up is not read as a new step to get it (seen live: Clock Tower's trough "moved on" 146 times). An
 * object's place counts too (Dwarf Cannon's railings have no words); an NPC walks about. A step of our own (`LEFT_OUT`) that found nobody
 * (`target`), or an item it was to pick up, has not moved on while the guide's words are those it stood in for. `{ moved, done, next }`.
 */
function movedOn(step, result, ctx = {}, target = null) {
    const next = stepFor(result, { ...ctx, has: () => true, count: null }), from = step.real ?? step.at; // `real`: the guide's tile of a step played in a copy
    const elsewhere = next.at && from && next.do === step.do && (step.do === "qh-loc" || step.kind === "loc") && (next.at.x !== from.x || next.at.y !== from.y || next.at.z !== from.z);
    const same = next.helper && next.helper.text === step.helper?.text && next.helper.kind === (step.helper.kind ?? next.helper.kind);
    const unmet = step.helper?.guide && step.helper.guide === next.helper?.text && (step.do === "qh-take" || /^no .* in view/i.test(String(target ?? "")));
    return { moved: Boolean(next.questDone || (!unmet && (!same || elsewhere))), done: Boolean(next.questDone), next: next.helper?.text ?? next.why ?? null };
}

module.exports = { overFirst, goesWithout, altarFor, openedAt, uncounted, onSpot, wanted, tellsOn, tellsWhich, askGiver, litItem, toldOn, TOLD, alikes, standingAt, upThere, saidInstead, onTheWay, npcSeen, holding, movedOn, stacksBy, canBuy, byVerb, BAG_MOST, npcFor, nthOf, BUYING, coinsFor, followSeenAt, followSeenAfter, itemNames, showsAs, followTarget, followSearch, lastAt, helperAtAfter, returnTo, PLAYS, UNPLAYED, npcOption, unnamed, prep, forBook, getFrom, kindOf, keyFor, optionFor, need, stepFor, named, VERBS };
