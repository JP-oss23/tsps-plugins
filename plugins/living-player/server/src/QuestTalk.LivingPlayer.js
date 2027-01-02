"use strict";

// Quests: dialogues, menus and windows, and what was said.
const { bagItems } = require("./Bag.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const {
    GUIDE_TRIES, SAME_MENU_MOST, shows, lower, NO_ROOM, ROOM_MOST, apart, FREE_WAIT, HUNT_AWAY, HUNT_PLACES, TAKEN, attackableNpc,
    FRIEND_HURT, BANDAGES, BANDAGES_AT_ONCE, BANDAGES_AHEAD, READY, bandagesHeld, next, stepWords, lying, scriptArgs, INSTANCE_X,
    QUIET_SCENES, QUIET_MS, comesOff, takeOff, ROUND, CAT, KITTEN, CHASES_MOST, CHASE_WAIT, letOut,
} = require("./QuestCore.LivingPlayer");

/**
 * The dialogue option to choose: the first that contains a preferred phrase, in the order preferred; else one the phrase says more of than
 * the menu does ("Climb down the stairs." for "Climb down"), two words at least, marks and curly quotes aside; else -1.
 */
function chooseOption(options, prefer = []) {
    const clean = options.map(o => String(o ?? "").replace(/<[^>]*>/g, "").toLowerCase());
    for (const phrase of prefer) {
        const whole = clean.indexOf(phrase), i = whole >= 0 ? whole : clean.findIndex(o => o.includes(phrase)); // "Molch" before "Molch Island"
        if (i >= 0) return i;
    }
    const bare = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
    const short = clean.map(bare);
    for (const phrase of prefer.map(bare).filter(Boolean)) {
        const i = short.findIndex(o => o.includes(phrase) || (o.includes(" ") && (" " + phrase + " ").includes(" " + o + " ")));
        if (i >= 0) return i;
    }
    return -1;
}
const REFUSAL = /^(no\b|no thanks|nevermind|never mind|leave|bye|goodbye|not now|not right now|i prefer\b|i (?:have to|must|should|need to) (?:go|leave)[.!]?$|i'?m busy|i'?ll come back|maybe later|(?:(?:ok|okay|alright)[,.]? )?i'?(?:ll|d better) (?:get|be) going\b|(?:ok|okay|alright)[,.]? i (?:won['\u2019]?t|will not)\b)/;
// The line that says all has been told, and lets the talk move on.
const ALL_TOLD = /\b(?:that'?s|gone over|told you|asked) everything\b/;
const ACCEPTING = /\b(yes|sure|ok|okay|i'?ll help|i can help|i will|accept|of course|certainly|alright|start|that'?s a deal|it'?s a deal)\b/;
/** Whether a menu with no goodbye in it has come round so often that each line was tried, the guide's first: nothing in it ends the talk, so it is
 *  left standing, as a player walks off. Several of the guide's answers in one menu are a sequence, played on. */
const ROUNDS_EACH = 3;
function goesRound(options, prefer, seen) {
    const clean = options.map(o => String(o ?? "").replace(/<[^>]*>/g, "").trim().toLowerCase()), key = "met|" + clean.join("|"), n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n > SAME_MENU_MOST + ROUNDS_EACH * options.length && !clean.some(o => REFUSAL.test(o) || ALL_TOLD.test(o)) && new Set(prefer.map(p => chooseOption(options, [p])).filter(k => k >= 0)).size < 2;
}
const OPPOSITES = [["left", "right"], ["up", "down"], ["on", "off"], ["open", "close"], ["in", "out"]];
/** Whether `option` is one of the wanted answers with one word turned round ("Turn it to the left." for "Turn it to the right."). */
function undoes(option, prefer = []) {
    const words = s => String(s ?? "").toLowerCase().replace(/<[^>]*>/g, "").replace(/[^a-z0-9 ]+/g, "").trim().split(/\s+/);
    const has = words(option);
    return prefer.some(p => {
        const want = words(p), other = want.map((w, i) => (w === has[i] ? null : [w, has[i]])).filter(Boolean);
        return want.length === has.length && other.length === 1 && OPPOSITES.some(pair => pair.includes(other[0][0]) && pair.includes(other[0][1]) && other[0][0] !== other[0][1]);
    });
}
/**
 * The answer to a dialogue menu: the Quest Helper's choice (`prefer`) when one is offered; else an accepting answer, then any that is
 * not a refusal or a goodbye, a refusal only when nothing else is offered or left to ask (seen live: 16 bots talked to Alina, clicked the first
 * option each time and the step never moved). `seen` (a Map kept for one conversation): the same menu again gets the next answer, so a
 * conversation that loops back is not answered the same way for ever. `vary` ({ n }, one for each conversation): how often the step was
 * tried before (triesOf). Each menu met takes its own digit of it, so the tries go through every combination of answers in turn (live
 * 2026-12-22: Demon Slayer's Captain Rovin was given the same wrong answers at every visit).
 */
function answerFor(options, prefer = [], seen = null, vary = null) {
    const i = chooseOption(options, prefer);
    // Several of the guide's answers in one menu, and the menu comes again: the next of them (Delrith's five magic words).
    // The same phrase twice in it is an order that has it twice (Land of the Goblins: True, False, False).
    const lit = prefer.map((p, n) => [chooseOption(options, [p]), prefer.indexOf(p) < n]).filter(([k, twice], n, all) => k >= 0 && (twice || all.findIndex(a => a[0] === k) === n)).map(([k]) => k);
    if (lit.length > 1 && seen) {
        const key = "lit|" + options.join("|"), n = seen.get(key) ?? 0;
        seen.set(key, n + 1);
        // One a talk (King's Ransom's three proofs): the next try begins with the next. The words of a chant are said in order at every try.
        const from = lit.every(k => /\s/.test(String(options[k]).trim())) ? vary?.tries ?? 0 : 0;
        return lit[(n + from) % lit.length];
    }
    const clean = options.map(o => String(o ?? "").replace(/<[^>]*>/g, "").trim().toLowerCase());
    // The guide's own answer led nowhere time after time: every second try gets another, never a refusal.
    const other = i >= 0 && (vary?.tries ?? 0) >= GUIDE_TRIES && vary.tries % 2 ? clean.findIndex((o, k) => k !== i && !REFUSAL.test(o)) : -1;
    if (i >= 0) {
        // It brings the same menu round again and again (Nature Spirit's ghost): the others in turn, one of which ends the talk.
        const key = "round|" + options.join("|"), n = seen?.get(key) ?? 0, rest = clean.map((_, k) => k).filter(k => k !== i);
        seen?.set(key, n + 1);
        if (n >= SAME_MENU_MOST && rest.length) return rest[(n - SAME_MENU_MOST) % rest.length];
        return other >= 0 ? other : i;
    }
    const idx = clean.map((_, k) => k);
    // Already as the helper wants it: the choice that would undo it is left alone (seen live: Hazeel Cult's valves, turned back and forth).
    if (options.length > 1 && options.some(o => undoes(o, prefer))) return options.findIndex(o => !undoes(o, prefer));
    const closes = k => REFUSAL.test(clean[k]) || ALL_TOLD.test(clean[k]);
    const refusals = idx.filter(closes), others = [...idx.filter(k => !closes(k) && ACCEPTING.test(clean[k])), ...idx.filter(k => !closes(k) && !ACCEPTING.test(clean[k]))];
    const order = others.length ? others : refusals;
    if (!order.length) return 0;
    const key = clean.join("|"), n = seen ? (seen.get(key) ?? 0) : 0;
    if (seen) seen.set(key, n + 1);
    if (vary && n === 0) {
        (vary.digits ??= new Map()).set(key, vary.n % order.length);
        vary.n = Math.floor(vary.n / order.length);
    }
    // Everything asked, more than once, and the same menu again: the goodbye ends it. One that says all is told, as soon as it is
    // (Secrets of the North's guard, seen live: the three findings told again and again for ten minutes).
    const done = refusals.find(k => ALL_TOLD.test(clean[k]));
    if (done !== undefined && others.length && n % (others.length + 1) === others.length) return done;
    const asked = Math.max(SAME_MENU_MOST, 2 * others.length);
    if (others.length && refusals.length && n % (asked + 1) === asked) return refusals[Math.floor(n / (asked + 1)) % refusals.length];
    return order[(n + (vary?.digits?.get(key) ?? 0)) % order.length];
}
// What a client shows of a cutscene: its flag (cutscene_status) and the minimap switched off (minimap_state).
const CUTSCENE_STATUS = 542, MINIMAP_STATE = 6719, SCENE_PAUSE = 28; // ticks: a scene's own pauses run to 25
const flagged = sdk => shows(sdk, CUTSCENE_STATUS), mapHidden = sdk => !flagged(sdk) && shows(sdk, MINIMAP_STATE);
const inCutscene = sdk => flagged(sdk) || shows(sdk, MINIMAP_STATE);
// The most lines kept for Quest Helper (its bridge takes 128 events a request), and looks at message boxes in one step.
const HEARD_MOST = 100, LOOKS_MOST = 6;
/**
 * What Quest Helper would have seen of a conversation had its panel been open, as a player's is: the lines, as the client's own chat
 * messages (`events()`, for actions.questHelper), and a `look` while a message box is open (its steps read the box's text, not a message).
 * Without it a step that waits for a line never moves on (seen live: Hazeel Cult's valves, turned right and left again for an hour).
 */
// Lines the guide waits for in words the game does not use: as the guide has them (Big Chompy Bird Hunting, seen live: half the players,
// those whose Rantz wants an onion, were told to talk to him for good).
const AS_THE_GUIDE_HAS_IT = [[/\bwants Onion\. wiv mine\b/, "wants Onion wiv mine"]];
function listener({ look = async () => {}, chat = () => [], since = 0 } = {}) {
    const said = []; let looks = 0;
    const plainText = text => String(text ?? "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "").trim();
    // The game's own messages after `since` (their serial): a step may wait for one that opens no box (Clock Tower's "The rats swarm
    // towards the poisoned food...", poisoned again and again until held, seen live).
    const told = () => { try {
        return (chat() ?? []).filter(m => (m.serial ?? 0) > since).map(m => ({ type: "chatMessage", chatType: "GAMEMESSAGE", name: "", sender: "", message: plainText(m.text) })).filter(e => e.message);
    } catch { return []; } };
    return {
        events: () => [...told(), ...said].slice(-HEARD_MOST),
        async hear(d) {
            const text = AS_THE_GUIDE_HAS_IT.reduce((t, [said, wanted]) => t.replace(said, wanted), plainText(d?.text));
            if (!text) return;
            const add = (chatType, message) => said.push({ type: "chatMessage", chatType, name: "", sender: "", message });
            add("DIALOG", d.speaker ? d.speaker + "|" + text : text);
            if (d.speaker) return;
            add("MESBOX", text);
            // The client gives the guide a box as the game wrote it, and some look for a word by its colour (The Heart of Darkness' carved walls).
            if (/<col=/i.test(String(d.text))) add("MESBOX", String(d.text).replace(/<br\s*\/?>/gi, " ").trim());
            if (looks < LOOKS_MOST) { looks += 1; await look(); }
        },
    };
}
/**
 * A conversation or scene read to its end: Continue for a line, answerFor for a menu, until nothing has come for `quiet` ticks; while the
 * client shows a cutscene it waits on (its pauses run to 25 ticks: cut off, it starts over). `most`: ticks for one to begin. `full(t)`:
 * the game said the bag is full, so it is over. `ear`: a listener. Returns the lines read; the menus go to `result.choices`.
 */
const WAITS = /^you wait\b/i, WAIT_QUIET = 18; // a line that says it waits (Fishing Contest's Bonzo: nine ticks to his next box)
const LEADS = /\b(?:follow|come with) me\b/i, LEAD_QUIET = 30; // one that takes the player along (Grand Tree's Foreman: 21 ticks to his office)
const SAME_LINE_MOST = 30; // ticks one unchanged line is continued before it is left: some boxes have no Continue
// The mad skavid greets with one of four phrases, each with its own answer (Quest Helper's SkavidChoice, read off the open talk box).
const REPLIES = { "ar cur": "gor.", "bidith ig": "cur.", "cur tanath": "bidith.", "gor nod": "tanath." };
const replyTo = said => REPLIES[String(said ?? "").toLowerCase().replace(/[^a-z ]+/g, "").trim()] ?? null;
/** What somebody asks to be brought, of many it could be, in the words of one who has to think ("Where's my ehm... Oh yesh... ashes."), or null. */
const ERRAND = /\b(?:we need|did you get our) (\d+ (?:pieces of )?[a-z][a-z ]*?)(?: in the next\b|[.,!?]|$)/i; // The Giant Dwarf's companies: ore, then bars
const HANDED_OVER = /\bcompleted your task! Here (?:is|are) your\b/i;
function askedFor(said) {
    const all = [said ?? []].flat().map(l => (ERRAND.exec(String(l)) ?? /\bwhere(?:'|’)s my\b.*\.\.\. ?([^.?!]+)\.?$/i.exec(String(l).trim()) ?? /\bbring me (?:an? |some |the )([^.,!?]+?)(?: and\b|[.,!?]|$)/i.exec(String(l)))?.[1]);
    return all.filter(Boolean).pop()?.trim() ?? null;
}
/** Several things somebody says to gather ("you will also need to gather a mort myre pear, clean avantoe and charcoal"), as names, or null. */
function askedList(said) {
    const list = /\bneed to gather ([^.!?]+)/i.exec(String(said ?? ""))?.[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map(n => n.trim().replace(/^(?:an?|some|the)\s+/i, "")).filter(Boolean) ?? [];
    return list.length > 1 ? list : null;
}
/** How many of it were asked for ("3 pieces of clay"). */
const askedCount = wants => Number(/^(\d+) /.exec(wants ?? "")?.[1] ?? 1);
/** The names an item asked for may go by: as said, without what only describes it ("clean avantoe"), and "a bar of pure gold" turned round ("gold bar"). */
function askedNames(wants) {
    const some = /^\d+ (?:pieces of )?(.+)$/i.exec(wants ?? "")?.[1];
    if (some) return askedNames(some.replace(/^bars of /i, "bar of "));
    const m = /^(\S+) of (.+)$/i.exec(wants ?? "");
    const bare = wants?.replace(/^(?:clean|unopened) /i, "").replace(/\bgemstone\b/i, "gem");
    return [...new Set([wants, bare, ...(m ? [m[2] + " " + m[1], m[2].split(/\s+/).pop() + " " + m[1]] : [])].filter(Boolean))];
}
/**
 * A panel of tricks to do as they are called for: the king of Neitiznot's jester act ("Jester Controls": seven orders over his head, 16
 * ticks apart, each to be answered within 10; TSPS TheFremennikIsles). Null while none is open, else the button for an order not
 * answered yet (`done`: the tick of the last one), or `{}` while it waits for the next.
 */
const ACT_PANEL = /^jester controls$/i, ACT_ENDS = 14; // ticks from the panel's closing to the king's thanks, with a few to spare
const firstWord = text => /[a-z]+/i.exec(String(text ?? "").replace(/<[^>]*>/g, " "))?.[0].toLowerCase() ?? null;
function trickCalled(sdk, done = -1) {
    for (const { groupId } of sdk.client.read.getInterfaces?.() ?? []) {
        const parts = sdk.client.read.interfaceComponents?.(groupId) ?? [];
        if (!parts.some(c => ACT_PANEL.test(String(c.text ?? "").trim()))) continue;
        const tricks = parts.filter(c => firstWord(c.text) && !ACT_PANEL.test(String(c.text).trim()));
        for (const n of sdk.client.read.getNearbyNpcs?.() ?? []) {
            const word = (n.chatTick ?? -1) > done ? firstWord(n.chat) : null, button = word && tricks.find(c => firstWord(c.text) === word);
            if (button) return { uid: button.uid, tick: n.chatTick };
        }
        return {};
    }
    return null;
}
/** The guide's answers for this menu: those marked "not where it says X" (`unless`) are out where an option or the title says it. */
function allowed(prefer, unless, menu) {
    if (!unless.length) return prefer;
    const shown = [menu.title, ...(menu.options ?? []).map(o => o?.text ?? o)].filter(Boolean).map(s => lower(String(s).replace(/<[^>]*>/g, "").trim()));
    return prefer.filter(p => { const marks = unless.filter(u => u.text === p); return !marks.length || marks.some(u => !u.excludes.some(e => shown.some(s => s.includes(e)))); });
}
/**
 * A recipe told in portions ("Four portions of meat, two portions of salad"): the answer for a menu of them ("Adjust meat (currently at one
 * portion)."), the first that is not right yet, then its number in the next menu (`memo.on`), and "perfect" once all are. Null for other menus.
 */
const PORTIONS = /\b(one|two|three|four|five|six) portions? of (\w+)/g;
const tellsPortions = words => (lower(String(words ?? "")).match(PORTIONS) ?? []).length > 1;
function portionFor(words, options, memo) {
    const want = new Map([...lower(String(words ?? "")).matchAll(PORTIONS)].map(m => [m[2], m[1]]));
    if (want.size < 2) return null;
    const shown = options.map(o => lower(String(o).replace(/<[^>]*>/g, "").trim()));
    const rows = shown.map(o => /^adjust (\w+) \(currently at (\w+) portions?\)/.exec(o));
    if (rows.some(Boolean)) {
        const wrong = rows.findIndex(r => r && want.has(r[1]) && want.get(r[1]) !== r[2]);
        memo.on = wrong >= 0 ? rows[wrong][1] : null;
        const i = wrong >= 0 ? wrong : shown.findIndex(o => /\bperfect\b/.test(o));
        return i >= 0 ? i : null;
    }
    const n = memo.on ? shown.findIndex(o => o.startsWith(want.get(memo.on))) : -1;
    memo.on = null;
    return n >= 0 ? n : null;
}
/** The button of an open screen that shows one of the guide's answers (`quiz`), or null: a test's answers are shuffled each time. */
function quizAnswer(sdk, quiz) {
    const plain = s => lower(String(s ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()), right = new Set(quiz.map(plain));
    return right.size ? (sdk.client.read.getInterfaces?.() ?? []).filter(i => i.type !== 1).flatMap(i => sdk.client.read.interfaceComponents?.(i.groupId) ?? []).find(c => right.has(plain(sdk.client.read.getWidgetText?.(c.uid) ?? c.text))) ?? null : null;
}
const NOTICE = 959; // the game's warning_interface: a text and one or two buttons
// A number box, not a menu (the Underground Pass' oily cloth): one does for a step, and it is searched again for the next.
const TAKE_HOW_MANY = /\bhow (?:much|many) would you like to take\b/i;
/** The barge to Fossil Island (Bone Voyage), its gauge drawn by a script of the client's: the bearing it is told, and the rudder (0 straight, 1 left, 2 right). */
const BARGE = { group: 604, script: 1993, north: 33189, step: 391, right: 38, left: 39, near: 1, every: 2 };
/** Keeps the arrow in the middle: the rudder button to press now, 0 for none, or null when it steers nothing. */
function rudder(sdk) {
    if (!sdk.client.read.isInterfaceOpen?.(BARGE.group)) return null;
    const args = (sdk.client.read.getWidgetScripts?.() ?? []).filter(s => s.scriptId === BARGE.script).at(-1)?.args;
    if (!args) return null;
    const off = (args[1] - BARGE.north) / BARGE.step, now = args[7], want = off > BARGE.near ? 2 : off < -BARGE.near ? 1 : 0;
    // Right takes it from left to straight, and from straight to right; left the other way round.
    return want === now ? 0 : (BARGE.group << 16) | (want === 2 || (want === 0 && now === 1) ? BARGE.right : BARGE.left);
}
const SCENE_BEATS = 6; // messages of the game that keep a talk's wait going, at most
const SPOKEN = /^[A-Z][^:]{1,30}: \S/; // the words of somebody out of view: "My Arm: Ow!"
const SCENE_LONG = 300, BABBLE = 30; // ticks into a talk that words spoken over people's heads do so; who spoke within BABBLE ticks before the talk does all day
// An item box may ask with buttons of its own ("Do you wish to take one?" No, Yes), drawn by this script in place of "Click here to continue".
const ITEM_BOX = { group: 193, script: 2868 };
function boxButtons(sdk, d) {
    if (d?.kind !== "item") return null;
    const drawn = (sdk.client.read.getWidgetScripts?.() ?? []).filter(s => s.scriptId === ITEM_BOX.script).at(-1)?.args?.[0];
    return typeof drawn === "string" && drawn.includes("|") ? drawn.split("|") : null;
}
async function readScene({ sdk, actions = null, result = {}, most = 40, quiet = 18, prefer = [], quiz = [], unless = [], heard = null, tries = 0, ear = null, full = () => false, struck = () => false, words = result.recipe ?? "", text = "" }) {
    let lines = 0, still = 0;
    const recipe = { on: null };
    let notices = 0;
    // Menus answered by answerFor: the helper's choice, else an accepting answer, the next one when a menu comes round again.
    const seen = new Map(), vary = { n: tries, tries };
    let last = null, same = 0, spoken = "", trick = -1, acting = false, typed = false, warned = typeof actions?.answerWarning !== "function" ? 2 : 0;
    // Hidden before a word was said, the minimap is the place's doing, not a scene's (Recruitment Drive's rooms): only the flag tells one then.
    const hides = mapHidden(sdk), inScene = () => (hides ? flagged(sdk) : inCutscene(sdk));
    if (hides) quiet = Math.max(quiet, SCENE_PAUSE);
    // What the game says between two lines ("The Fremennik drinks his tankard first.") is the scene going on.
    const told = () => (sdk.client.read.getChat?.({ types: ["game", "typed"], limit: 5 }) ?? []).reduce((a, m) => ((m?.serial ?? 0) > (a?.serial ?? 0) ? m : a), null);
    let toldTo = told()?.serial ?? 0, beats = 0;
    // So is what people about it say over their heads (My Arm in Tai Bwo Wannai), but for those who were at it already.
    const speakers = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).filter(n => n.chatTick != null), began = sdk.client.read.tick?.() ?? 0;
    const babblers = new Set(speakers().filter(n => began - n.chatTick <= BABBLE).map(n => n.index));
    const spokenAt = () => speakers().reduce((n, s) => (babblers.has(s.index) ? n : Math.max(n, s.chatTick)), 0);
    let heardTo = began;
    // The last box may stay up through all of it: the words since the last look (`toldOf`, `heardOf`) tell a scene from a box without a Continue.
    let toldOf = toldTo, heardOf = began;
    const speaksOn = t => {
        const now = told(), at = spokenAt(), on = t < SCENE_LONG && ((now?.serial ?? 0) > toldOf && SPOKEN.test(now.text ?? "") || at > heardOf);
        toldOf = Math.max(toldOf, now?.serial ?? 0); heardOf = Math.max(heardOf, at); return on;
    };
    for (let t = 0; t < 900 && still < (LEADS.test(spoken) ? Math.max(quiet, LEAD_QUIET) : WAITS.test(spoken) ? Math.max(quiet, WAIT_QUIET) : quiet) && (lines > 0 || t < most); t++) {
        const d = sdk.client.read.getDialog?.();
        // "How many would you like to take?": one of what it offers.
        const menu = sdk.client.read.getCreationMenu?.();
        // A cutscene may hold an empty box, without a Continue, for its whole length (Making History's tour: 57 ticks).
        same = d && !(d.options?.length) && d.text === last ? same + (inScene() ? 0 : 1) : 0; last = d?.text ?? null;
        if (same > 0 && speaksOn(t)) same = 1;
        if (same >= SAME_LINE_MOST) break;
        // A warning over the way the step itself takes ("You run past the guard while he's busy."): on, at most twice.
        const warning = d || warned >= 2 ? null : await actions.answerWarning(true);
        if (warning && warning.reason !== "not_open") { warned += 1; lines += 1; still = 0; }
        // A notice in place of the next question (The Blood Moon Rises' suggested settings, then Vampyrium's own): its first button, and the talk goes on.
        else if (!d && notices < 2 && sdk.client.read.isInterfaceOpen?.(NOTICE)) { sdk.client.write.clickComponent((NOTICE << 16) | 1, 1); notices += 1; lines += 1; still = 0; await sdk.client.actions.waitForTicks(1); }
        else if (menu?.items?.length) { sdk.client.write.makeItem((saidRow(menu.items, text) ?? menu.items[0]).index, 1); lines += 1; still = 0; }
        else if (d?.kind === "other" && quizAnswer(sdk, quiz)) { sdk.client.write.clickComponent(quizAnswer(sdk, quiz).uid, 1); lines += 1; still = same = 0; await sdk.client.actions.waitForTicks(1); }
        else if (d && !(d.options?.length)) {
            result.said = String(d.text ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 90) || result.said;
            spoken = String(d.text ?? "").replace(/<[^>]*>/g, " ").trim();
            const wants = askedFor(spoken.replace(/\s+/g, " "));
            if (HANDED_OVER.test(spoken)) { delete result.asked; result.handedOver = true; }
            if (wants) result.asked = wants;
            if (NO_ROOM.test(spoken)) result.noRoom = true;
            const list = askedList(spoken.replace(/\s+/g, " "));
            if (list) result.askedList = list;
            if (heard && heard.length < 12) heard.push(String(d.text ?? "").replace(/<[^>]*>/g, " "));
            if (ear) await ear.hear(d);
            const buttons = boxButtons(sdk, d);
            if (buttons) sdk.client.write.send({ type: "dialogue_continue", widgetId: ITEM_BOX.group << 16, childIndex: answerFor(buttons, allowed(prefer, unless, d), seen, vary) });
            else sdk.client.write.continueDialog();
            lines += 1; still = 0;
        } else if (d) {
            const texts = d.options.map(o => String(o.text ?? o));
            if (goesRound(texts, allowed(prefer, unless, d), seen)) { result.goesRound = true; break; }
            const reply = replyTo(spoken);
            const later = notYet({ sdk, texts, text });
            const i = later >= 0 ? later : portionFor(words, texts, recipe) ?? answerFor(texts, reply ? [reply] : allowed(prefer, unless, d), seen, vary);
            if ((result.choices ??= []).length < 6) result.choices.push(texts.map((o, k) => (k === i ? "*" : "") + o.replace(/<[^>]*>/g, "").slice(0, 30)).join(" | "));
            sdk.client.write.clickDialog(i); lines += 1; still = 0;
        } else if (!typed && sdk.client.read.getPrompt?.()?.kind === "amount" && TAKE_HOW_MANY.test(sdk.client.read.getPrompt().title ?? "")) {
            typed = true; sdk.client.write.countDialog(1); lines += 1; still = 0;
        } else {
            const call = trickCalled(sdk, trick), helm = rudder(sdk);
            if (helm != null) {
                still = 0;
                if (helm && t % BARGE.every === 0) sdk.client.write.clickComponent(helm, 1);
            } else if (call) {
                acting = true; still = 0;
                if (call.uid) { sdk.client.write.clickComponent(call.uid, 1); trick = call.tick; lines += 1; }
            } else {
                // A talk that ends in blows (Beneath Cursed Sands' head guard) is over: its fight is the next step.
                if (lines > 0 && still >= 2 && struck()) break;
                if (acting) { acting = false; quiet = Math.max(quiet, ACT_ENDS); }
                if (!(lines > 0 && inScene())) still += 1;
                const now = lines > 0 ? told() : null, words = SPOKEN.test(now?.text ?? "");
                if ((now?.serial ?? 0) > toldTo) {
                    if (words && t < SCENE_LONG) still = 0; else if (!words && beats < SCENE_BEATS) { still = 0; beats += 1; }
                    toldTo = now.serial;
                }
                const at = lines > 0 && t < SCENE_LONG ? spokenAt() : heardTo;
                if (at > heardTo) { still = 0; heardTo = at; }
            }
        }
        if (t % 3 === 2 && full()) { result.noRoom = true; break; }
        await sdk.client.actions.waitForTicks(1);
    }
    return lines;
}
/** Every one here is taken: the nearest other place they live (`sites`, nearest first) that it can walk to and sees them at, or null. */
async function huntElsewhere({ sdk, step, shows, sites, walk }) {
    const here = sdk.client.read.location(sdk.client.read.self());
    for (const s of sites.filter(s => apart(s, here) > HUNT_AWAY).slice(0, HUNT_PLACES)) {
        const at = { x: s.x, y: s.y, z: s.z ?? 0 };
        if (await walk(at) !== "ok") continue;
        await sdk.client.actions.waitForTicks(2);
        if ((sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).some(n => shows(n, step.ids) && attackableNpc(n))) return at;
    }
    return null;
}
/** None of them where the guide points, twice over: where the map has the name its words give (`sites(name)`, nearest first), as huntElsewhere. */
async function huntNamed({ sdk, step, shows, names = [], sites, walk, fails = 0 }) {
    const who = step?.do === "qh-npc" && step.option === "Attack" && fails > 0 ? Words.namedIn(Words.killsNow(step.why)?.name ?? step.why, names) : null;
    return who ? huntElsewhere({ sdk, step, shows, sites: sites(who) ?? [], walk }) : null;
}
/** Asked by another step's talk (the stairs up to it) whether it is ready, beside boxes of bandages it has not stocked up from: the place of "not yet" in the menu, or -1. */
function notYet({ sdk, texts, text }) {
    if (READY.test(text ?? "") || !texts.some(t => /\bi'm ready\b/i.test(t)) || bandagesHeld(sdk) >= BANDAGES_AHEAD) return -1;
    return (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).some(l => /^medical box$/i.test(l.name ?? "") && (l.options ?? []).includes("Take-many")) ? texts.findIndex(t => /\bnot (?:quite )?ready\b/i.test(t)) : -1;
}
/** Stays at such work (Words.byHeat) until the guide's step changes, at most `most` ticks; how long. */
async function workAt({ sdk, step, again, most = 60 }) {
    if (!Words.byHeat(step.why)) return 0;
    for (let t = 2; ; t += 2) {
        await sdk.client.actions.waitForTicks(2);
        const now = await again();
        if (t >= most || (now?.helper?.text && now.helper.text !== step.helper?.text)) return t;
    }
}
/** "You cannot search the same hole over and over again": after `first`, each other of the step's things once, the nearest next, until the guide's step changes; how many. */
async function eachOnce({ sdk, step, first, again, act }) {
    if (!/\bcannot search the same\b/i.test(String(step.why ?? ""))) return 0;
    const done = new Set([first.id + "@" + first.x + "," + first.y]), key = l => l.id + "@" + l.x + "," + l.y;
    for (let n = 0; ; n++) {
        const now = await again();
        const next = (sdk.client.read.getNearbyLocs?.({ radius: 40 }) ?? []).filter(l => (step.ids ?? []).includes(l.id) && !done.has(key(l))).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
        if (!next || (now?.helper?.text && now.helper.text !== step.helper?.text)) return n;
        done.add(key(next));
        await act(next);
    }
}
/**
 * "This chest has been recently plundered.": each other of the step's things (the crate, the barrel) in turn, the nearest first, until one
 * gives. All of them empty: a wait, as they fill again by themselves. What gave, "all empty", or null when the first was not empty.
 * `act` clicks one, `told` is what the game said since.
 */
const EMPTIED = /\b(?:has|have) (?:already |recently |just )*been (?:already |recently |just )*(?:plundered|looted|ransacked|emptied)\b/i, REFILL_WAIT = 50;
async function otherThan({ sdk, step, loc, messages = [], act, told }) {
    const empty = list => list.some(m => EMPTIED.test(String(m?.text ?? "")));
    if (!empty(messages)) return null;
    const rest = (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => (step.ids ?? []).includes(l.id) && l.id !== loc.id).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    for (const l of rest) {
        await act(l);
        if (!empty(told())) return l.name;
    }
    await sdk.client.actions.waitForTicks(REFILL_WAIT);
    return "all empty";
}
/**
 * Baxtorian's six pillars (Song of the Elves): each names an offering by its place in Ode to eternity, five of them about a pillar beside or
 * across from it. All are read, then each offering goes on its own pillar; a wrong one is lost and the riddle changes, so nothing is given
 * before all six are known and carried (`lacks`: what to fetch). Null for any other step.
 */
const PILLARS = [[2600, 9909, /^i am the (\d)/i, 0], [2600, 9911, /^i am not opposite the (\d)/i, 5], [2600, 9913, /^i am next to the (\d)/i, 1], [2607, 9911, /^i am not next to the (\d)/i, 3], [2607, 9913, /^i am opposite the (\d)/i, 2], [2607, 9909, /^i am not the (\d)/i, 4]];
const OFFERED = [["Nature rune", /^nature rune$/i], ["Irit leaf", /^(?:grimy )?irit leaf$|\bflowers$|^marigolds$/i], ["Black dagger", /^black (?:dagger|knife)\b/i], ["Wine of zamorak", /^wine of zamorak$|^zamorak brew\(4\)$/i], ["Adamant chainbody", /^adamant chainbody$/i], ["Cabbage", /^cabbage$/i]];
async function offerings({ sdk, actions, step }) {
    if (!/^qh-(?:loc|use)$/.test(step?.do ?? "") || !/\bmarked pillar\b/i.test(step.why ?? "") || !PILLARS.some(([x, y]) => x === step.at?.x && y === step.at?.y)) return null;
    const failed = (message, more = {}) => ({ success: false, message, ...more });
    const plain = t => String(t ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const pillar = i => sdk.client.read.getNearbyLoc(PILLARS[i][0], PILLARS[i][1]);
    // What a click on a pillar was answered: a line of chat, or a box.
    const answer = async (act, re) => {
        const since = Math.max(0, ...(sdk.client.read.getChat?.({ limit: 5 }) ?? []).map(m => m.serial ?? 0));
        await act();
        for (let t = 0; t < 6; t++) {
            const box = plain(sdk.client.read.getDialog?.()?.text), said = [box, ...(sdk.client.read.getChat?.({ limit: 8 }) ?? []).filter(m => (m.serial ?? 0) > since).map(m => plain(m.text))].find(x => re.test(x));
            if (said) { if (box === said) sdk.client.write.continueDialog?.(); return said; }
            await sdk.client.actions.waitForTicks(1);
        }
        return "";
    };
    const wants = [];
    for (let i = 0; i < PILLARS.length; i++) {
        const [, , re, about] = PILLARS[i], loc = pillar(i);
        if (!loc) return failed("no pillar at " + PILLARS[i][0] + "," + PILLARS[i][1]);
        const n = Number(re.exec(await answer(() => actions.interactLoc(loc, "Inspect", { timeoutTicks: 25 }), re))?.[1]);
        if (!(n >= 1 && n <= 6)) return failed("could not read the pillar at " + PILLARS[i][0] + "," + PILLARS[i][1]);
        wants[about] = n - 1;
    }
    if (new Set(wants).size !== 6) return failed("the pillars' clues do not add up: " + wants.map(n => n + 1).join(","));
    const held = n => (bagItems(sdk) ?? []).find(i => OFFERED[n][1].test(i.name ?? ""));
    const lacks = OFFERED.map(([name], n) => ({ name, amount: 1, n })).filter(o => !held(o.n));
    if (lacks.length) return failed("lacks an offering: the " + lacks.map(o => ["1st", "2nd", "3rd", "4th", "5th", "6th"][o.n] + ", " + o.name).join("; "), { lacks: lacks.map(({ name, amount }) => ({ name, amount })) });
    const DONE = /disappears into|you place the|already placed/i, ANY = /disappears into|you place the|already placed|rejects the offering|read ode to eternity|not read/i;
    for (let i = 0; i < 6; i++) {
        const give = () => answer(() => actions.useItemOnLoc(held(wants[i]), pillar(i), { timeoutTicks: 25 }), ANY);
        let said = await give();
        const ode = /read ode/i.test(said) && (bagItems(sdk) ?? []).find(b => /^ode to eternity$/i.test(b.name ?? ""));
        if (ode) { sdk.client.write.useItem(ode.slot, "Read"); await sdk.client.actions.waitForTicks(2); said = await give(); }
        if (!DONE.test(said)) return failed(said || "nothing came of the " + OFFERED[wants[i]][0]);
    }
    return { success: true, message: "gave the six pillars their offerings" };
}
/**
 * "Work out the correct order ... through trial and error": the step's things clicked, those that answered first and then another, until
 * they are gone or TRIALS_MOST clicks are made. One that "does not respond" starts it over. Null for other words, or fewer than three.
 */
const TRIALS_MOST = 90, NO_ANSWER = /\bdoes(?: not|n't) respond\b|\bnothing happens\b/i;
async function trialOrder({ sdk, actions, step }) {
    if (!/\btrial and error\b/i.test(String(step.why ?? "")) || (step.ids ?? []).length < 3) return null;
    const things = () => (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).filter(l => step.ids.includes(l.id) || step.ids.includes(l.displayId));
    const serial = () => (sdk.client.read.getChat?.({ limit: 1 }) ?? []).at(-1)?.serial ?? 0;
    const right = []; let wrong = new Set(), clicks = 0;
    const press = async id => {
        const loc = things().find(l => l.id === id); if (!loc) return null;
        const since = serial(); clicks += 1;
        await actions.interactLoc(loc, (loc.options ?? []).find(o => o && !/^examine$/i.test(o)), { timeoutTicks: 20 }); await sdk.client.actions.waitForTicks(1);
        return !(sdk.client.read.getChat?.({ limit: 5 }) ?? []).some(m => (m.serial ?? 0) > since && NO_ANSWER.test(m.text ?? ""));
    };
    while (clicks < TRIALS_MOST && things().length) {
        const next = things().map(l => l.id).find(id => !right.includes(id) && !wrong.has(id));
        if (next === undefined) return { success: false, message: "none of them answers after " + right.length };
        const answer = await press(next);
        if (answer) { right.push(next); wrong = new Set(); continue; }
        wrong.add(next);
        for (const id of right) await press(id); // it starts over: back to where it was
    }
    return { success: !things().length || right.length === step.ids.length, message: right.length + " in order, " + clicks + " clicks" };
}
/**
 * Somebody afflicted ("Afflicted(Razmire)") only babbles: the serum it carries is used on them before the talk, though the guide goes by
 * who was cured once and says to talk (Shades of Mort'ton, seen live: 22 talks to a Razmire who had turned back). Its name, or null.
 */
async function cureFirst({ sdk, actions, npc, option }) {
    const serum = /^talk/i.test(option ?? "") && /^afflicted\b/i.test(npc?.name ?? "") ? (bagItems(sdk) ?? []).find(i => /^serum 20[78]\b/i.test(i.name ?? "")) : null;
    if (!serum) return null;
    await actions.useItemOnNpc(serum, npc, { timeoutTicks: 20 });
    for (let t = 0; t < 5 && (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).some(n => n.index === npc.index && n.name === npc.name); t++) await sdk.client.actions.waitForTicks(1);
    return serum.name;
}
/**
 * A click whose box is read to its end: many a quest acts only as its words are continued (Rantz takes the arrows, the Tribal Totem
 * label goes on the crate: wave 3 of 22 Dec, the same item used 30 times). `act` clicks, `through` tries the doors in the way, `gets`
 * are the ids it should bring: in the bag after the box, the click worked, whatever it said (Clock Tower's black cog).
 */
async function clickAndTalk({ sdk, act, through = async click => click, target = null, talkOn, gets = null }) {
    const held = () => (gets ? (bagItems(sdk) ?? []).filter(i => gets.includes(i.id)).reduce((n, i) => n + (i.count ?? i.amount ?? 1), 0) : 0);
    const had = held();
    const once = async () => {
        const click = await act();
        if (!sdk.client.read.getDialog?.()) return click;
        await talkOn();
        return click?.success === false && (!gets || held() > had) ? { success: true, message: "a box it opened, read on" } : click;
    };
    const click = await through(await once(), once, target);
    // A box may open a tick or two after the click: waited for, except for an item off the ground.
    if (sdk.client.read.getDialog?.() || (!gets && click?.success !== false)) await talkOn();
    return click?.success === false && gets && held() > had ? { success: true, message: "in the bag" } : click;
}
/** An item used on somebody (`give`: one use and the talk it opens), again while the words ask for more of them and the bag has one (Words.givenTimes). */
async function giveEach({ sdk, step, give }) {
    let click = await give();
    for (let n = 1; n < Words.givenTimes(step.why) && click?.success !== false && bagItems(sdk).some(i => lower(i.name) === lower(step.item)); n++) click = await give();
    return click;
}
/** The book the words say to read (or "Translate ..."), opened from the bag when the window the guide lights a part of (`clicks`) is not open; its name, or null. */
async function openBook({ sdk, text, clicks = [] }) {
    const verb = /\bread\b/i.exec(String(text ?? ""))?.[0] ?? /^(?:translate|decipher|open|study|inspect)\b/i.exec(String(text ?? ""))?.[0];
    if (!clicks.length || !verb || (sdk.client.read.getInterfaces?.() ?? []).some(i => i.groupId === clicks[0].id >> 16)) return null;
    const option = i => (i.options ?? []).find(o => lower(o) === lower(verb));
    const book = (bagItems(sdk) ?? []).find(i => Words.mention(text, i.name) >= 0 && option(i));
    if (!book) return null;
    sdk.client.write.useItem(book.slot, option(book)); await sdk.client.actions.waitForTicks(2);
    return book.name;
}
/** Something used on "the fire" where none burns (its own went out, the guide still sees it): another lit first, of the logs in the bag; or null. */
function fireGone(step, { locs = [], inv = [] } = {}) {
    if (step?.do !== "qh-use" || step.at || !/\bon (?:the|a) fire\b/i.test(step.why ?? "") || locs.some(l => (step.ids ?? []).includes(l.id) || /^fire$/i.test(l.name ?? ""))) return null;
    const logs = inv.find(i => /^(?:.+ )?logs$/i.test(i.name ?? "")), box = inv.find(i => /^tinderbox$/i.test(i.name ?? ""));
    return logs && box ? { ...step, do: "qh-combine", items: [logs, box].map(i => ({ name: i.name, ids: [i.id] })), why: "Light a fire for the " + step.item + "." } : null;
}
/**
 * The guide says how it finds its place again: "If you already have, open the quest journal to re-sync your state." It does, and asks again
 * (`ask`) with the journal open, RESYNC_EVERY at the most. Without it the guide asked Nature Spirit's bots for a spell they had used on its
 * stone, and they went back for the journal that buys one, to the tree it once lay in, 60 times over (seen live). The answer to go by.
 */
const RESYNC = /\bopen (?:the|your) quest journal to (?:re-?)?sync\b/i, RESYNC_EVERY = 30000;
async function resync({ sdk, actions, asked, name, ask, synced = {}, now = Date.now() }) {
    const step = asked?.result?.activeStep ?? asked?.result?.step, text = [step?.text ?? []].flat().join(" ");
    if (!asked?.success || !RESYNC.test(text) || typeof actions?.openQuestJournal !== "function" || now - (synced[name] ?? -Infinity) < RESYNC_EVERY) return asked;
    synced[name] = now;
    const open = await actions.openQuestJournal(name).catch(() => null);
    if (!open?.success) return asked;
    const answer = await ask().catch(() => null);
    await actions.closeInterface?.(); await sdk.client.actions.waitForTicks(1);
    return answer?.success ? answer : asked;
}
/**
 * The guide's answer `first`, or a nearer look's: with an NPC in view that faces another player it answers nothing at all (the SDK's
 * snapshot numbers that player as an NPC; SDK row "npc-facing"). Asked again with less in view, which may leave that NPC out.
 */
async function orNearer(actions, key, first, more = {}) {
    let answer = first;
    for (const radius of [8, 2]) {
        const r = answer?.result;
        if (!answer?.success || r?.status !== "unavailable" || !(r.diagnostics ?? []).some(d => d?.method === "interactingIndex")) return answer;
        answer = await actions.questHelper(key, { timeoutTicks: 20, radius, ...more }).catch(() => null) ?? first;
    }
    return answer;
}
/** Where the guide goes by what shows for a moment ("If you have already, search it instead": a gem glowing on its rock), it is asked at once (`ask`). */
const glimpse = async ({ step, ask }) => { if (Words.OR_ELSE.test(String(step?.why ?? ""))) await ask().catch(() => null); };
/** The number the words give as the answer ("the solution to his puzzle is: 11"), typed into what the talk just asked; null when they give none. */
const COUNTED = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
async function sayNumber({ sdk, text }) {
    const said = new RegExp("\\b(?:solution|answer|code|combination)\\b.*? is:? (\\d+|" + COUNTED.join("|") + ")\\b", "i").exec(text ?? "")?.[1] ?? /\bpasscode "(\d+)"/i.exec(text ?? "")?.[1];
    if (!said || !sdk.client.write?.countDialog) return null;
    const number = /^\d/.test(said) ? Number(said) : COUNTED.indexOf(lower(said));
    sdk.client.write.countDialog(number);
    await sdk.client.actions.waitForTicks(2);
    return number;
}
/**
 * "Gamble with Harold (101 coins to immediately bankrupt him).": the stake typed into the prompt the talk opened, the talk before the dice,
 * then the window's Roll and Continue, each clicked while its part shows, and the talk after. "played", "no dice" when no window came, or
 * null when the words ask for no gamble.
 */
async function playDice({ sdk, text, talkOn }) {
    const stake = /^gamble with\b.*?\b(\d+) coins\b/i.exec(text ?? "")?.[1];
    if (!stake || !sdk.client.write?.countDialog) return null;
    sdk.client.write.countDialog(Number(stake));
    await sdk.client.actions.waitForTicks(2);
    await talkOn();
    const button = verb => { for (const { groupId, type } of sdk.client.read.getInterfaces?.() ?? []) {
        if (type === 1) continue;
        const parts = sdk.client.read.interfaceComponents?.(groupId) ?? [], it = parts.find(c => new RegExp("gamble_" + verb + "_button$").test(c.name ?? ""));
        if (it) return { uid: it.uid, shown: ![it, parts.find(c => c.name === it.name.replace(/_button$/, ""))].some(c => c && sdk.client.read.isWidgetHidden?.(c.uid)) };
    } return null; };
    let seen = false;
    for (let t = 0; t < DICE_WAIT; t++) {
        const roll = button("roll"), on = button("continue");
        if (!roll && !on) { if (seen || t > 5) break; } else seen = true;
        const press = [roll, on].find(b => b?.shown);
        if (press) sdk.client.write.clickComponent(press.uid, 1);
        await sdk.client.actions.waitForTicks(press ? 2 : 1);
    }
    if (!seen) return "no dice";
    await talkOn();
    return "played";
}
const DICE_WAIT = 60; // ticks: two throws a side at 3 ticks each, and what the player takes to click
/** The button the words name in the window that is open ("Click the 'Start' button in the interface."): clicked; its name, or null. */
async function pressButton({ sdk, text }) {
    const named = lower(/\bclick the ['"\u2018\u201c]?(\w+)['"\u2019\u201d]? button in the interface\b/i.exec(text ?? "")?.[1]);
    if (!named) return null;
    for (const { groupId, type } of sdk.client.read.getInterfaces?.() ?? []) {
        if (type === 1) continue; // an overlay: on screen all the time
        const button = (sdk.client.read.interfaceComponents?.(groupId) ?? []).find(c => lower(c.name) === named || lower(c.text) === named);
        if (!button) continue;
        sdk.client.write.clickComponent(button.uid, 1);
        await sdk.client.actions.waitForTicks(2);
        return named;
    }
    return null;
}
/**
 * The row the words name in a list an object opened ("Take Fluid 3 from the table.": "Fluid 1 (Far Left)|Fluid 2 ..."): picked as its click
 * does. Its name, or null when no such list is open. The rows are what the server's script for the window drew, in order.
 */
async function pickRow({ sdk, text }) {
    const list = (sdk.client.read.getInterfaces?.() ?? []).filter(i => i.type !== 1).flatMap(i => sdk.client.read.interfaceComponents?.(i.groupId) ?? []).find(c => c.name === "text");
    if (!list) return null;
    const drawn = (sdk.client.read.getWidgetScripts?.() ?? []).flatMap(s => (s.args ?? []).filter(a => typeof a === "string" && a.includes("|"))).pop();
    const rows = (drawn ?? "").split("|").map(r => r.replace(/\s*\(.*\)\s*$/, "").trim());
    const said = " " + lower(text).replace(/[^a-z0-9]+/g, " ") + " ";
    const row = rows.findIndex(r => r && said.includes(" " + lower(r).replace(/[^a-z0-9]+/g, " ").trim() + " "));
    if (row < 0) return null;
    sdk.client.write.send({ type: "dialogue_continue", widgetId: list.uid, childIndex: row });
    await sdk.client.actions.waitForTicks(2);
    return rows[row];
}
/**
 * "Search the repair locker for 4 ropes": its window has a button for each thing in it. Those the words want are pressed, each until the
 * number the words give is there or a press gives no more. What it pressed, or null when no such window is open.
 */
async function fromLocker({ sdk, text }) {
    const bag = () => bagItems(sdk).map(i => i.id + "x" + (i.count ?? i.amount ?? 1)).sort().join(), took = [];
    for (const { groupId, type } of Words.searchedFor(text, "items") || /^(?:search|open) .* for /i.test(text ?? "") ? sdk.client.read.getInterfaces?.() ?? [] : []) {
        if (type === 1) continue;
        const wanted = [];
        for (const button of (sdk.client.read.interfaceComponents?.(groupId) ?? []).filter(c => /_button$/.test(c.name ?? ""))) {
            const name = button.name.replace(/_button$/, "").replace(/_/g, " ");
            // "a ram rod" for its ramrod.
            const spelt = new RegExp("\\b" + [...name.replace(/ /g, "")].join(" ?") + "s?\\b", "i").exec(text)?.[0], thing = spelt ? spelt.replace(/s$/i, "") : name;
            if (!spelt && !Words.searchedFor(text, thing)) continue;
            const count = Number(new RegExp("\\b(\\d+) " + thing, "i").exec(text)?.[1] ?? (new RegExp("\\ban? " + thing + "\\b", "i").test(text) ? 1 : 8));
            const last = name.split(" ").at(-1), held = bagItems(sdk).filter(i => String(i.name ?? "").toLowerCase().split(" ").at(-1) === last).length;
            wanted.push({ button, thing: name, most: count - held });
        }
        // The fewest first: the bag may fill up with the rest.
        for (const { button, thing, most } of wanted.sort((a, b) => a.most - b.most)) {
            for (let n = 0; n < most; n++) {
                const before = bag();
                sdk.client.write.clickComponent(button.uid, 1);
                for (let t = 0; t < 3 && bag() === before; t++) await sdk.client.actions.waitForTicks(1);
                if (bag() === before) break;
                took.push(thing);
            }
        }
    }
    return took.length ? took.join(", ") : null;
}
/** Where a click led, by the map (`from`, `to`; a private copy's tile as the map's), when that is another place; else null. */
/**
 * Tarn's lair: its pillars and ledges are jumped to from exactly two tiles off in a straight line, and the click does not walk there.
 * Goes to such a tile first; null when there is nothing to do.
 */
const LAIR = { x0: 3130, x1: 3205, y0: 4540, y1: 4620 };
async function lineUp({ sdk, loc, option }) {
    if (!/^jump-to$/i.test(option ?? "") || !loc || loc.x < LAIR.x0 || loc.x > LAIR.x1 || loc.y < LAIR.y0 || loc.y > LAIR.y1 || !sdk.client.write?.walk) return null;
    const me = () => sdk.client.read.location(sdk.client.read.self()), off = t => Math.abs(t.x - me().x) + Math.abs(t.y - me().y);
    const spots = [[-2, 0], [2, 0], [0, -2], [0, 2]].map(([dx, dy]) => ({ x: loc.x + dx, y: loc.y + dy, z: loc.z ?? me().z }));
    if (spots.some(t => off(t) === 0)) return null;
    // Up to four steps along a ledge: further is another ledge or pillar, which the quest's own steps jump to.
    for (const t of spots.filter(t => off(t) <= 4 && !sdk.client.queries.tileBlocked?.(sdk.client.read.self(), t)).sort((a, b) => off(a) - off(b))) {
        sdk.client.write.walk(t.x, t.y, false);
        for (let n = 0; n < 6 && off(t); n++) await sdk.client.actions.waitForTicks(1);
        if (!off(t)) return true;
    }
    return false;
}
/** Its own click opened a talk or a question: that is over in a few ticks, and leaving throws the click away (the denture crate). */
const midTalk = ({ sdk, step, hp }) => /^qh-/.test(step?.do ?? "") && hp >= 0.35 && Boolean(sdk.client.read.getDialog?.());
/**
 * No way on foot, and somebody in view lets it by ("Walk-past"): by them, as a player does. Eagles' Peak's eagle is passed again on the way
 * out of the nest (seen live: two bots stood in it, talking to Nickolaus). `npcs`: those in view, with their options. Or null.
 */
const PAST = /^(?:walk|go|sneak|slip|squeeze)[- ]past$/i;
function pastThem({ log, step, npcs = [] }) {
    if (!step?.at || !/No route/.test(log?.last?.why ?? "") || log.last.step !== stepWords(step).slice(0, 160)) return null;
    const by = npcs.map(n => ({ n, option: (n?.options ?? []).find(o => PAST.test(o ?? "")) })).filter(x => x.option).sort((a, b) => (a.n.distance ?? 0) - (b.n.distance ?? 0))[0];
    return by ? { ...step, do: "qh-npc", option: by.option, ids: [by.n.id], at: { x: by.n.x, y: by.n.y, z: by.n.z ?? 0 }, again: "past" } : null;
}
const TALK_QUIET = 8; // ticks without a box after which a quest talk is over
/** The same, after `fails` tries of the step in a row: a talk that led nowhere may have a scene in it (Grand Tree's "Guard!": nine ticks). */
const talkQuiet = (fails = 0) => (fails > 0 ? WAIT_QUIET : TALK_QUIET);
/**
 * What a quest wants from another player (Shield of Arrav: the Phoenix Gang's key, the other gang's half certificate): asked for aloud now and
 * then, and given to whoever asks for what it can spare, as those who cannot trade do it: used on them, "Yes", and it lies there for them.
 * `asks`: "key" or "half". Of its halves the last is kept.
 */
const ARRAV = { phoenix: 11173, "black arm": 11174, key: 759 }, ASK_EVERY = 25;
async function handOver({ sdk, actions, step, talk, most = 300 }) {
    const held = id => (bagItems(sdk) ?? []).filter(i => i.id === id).reduce((n, i) => n + (i.amount ?? i.count ?? 1), 0), mine = held(ARRAV["black arm"]) > held(ARRAV.phoenix) ? "black arm" : "phoenix", theirs = mine === "phoenix" ? "black arm" : "phoenix";
    const wants = step.asks === "key" ? ARRAV.key : ARRAV[theirs], me = sdk.client.read.getPlayer?.()?.name, title = s => s.replace(/\b\w/g, c => c.toUpperCase());
    const line = step.asks === "key" ? "Can a Phoenix member lend me the weapon store key?" : "Swapping a " + title(mine) + " half certificate for a " + title(theirs) + " one";
    const lines = () => (sdk.client.read.getChat?.({ types: ["public"], limit: 30 }) ?? []).filter(m => m.from && m.from !== me);
    // Only what is still being asked for: a line of a while ago is answered, or its speaker is gone.
    let heard = Math.max(0, ...lines().map(m => m.serial ?? 0)), got = held(wants) > 0, gave = [], last = got ? 20 : 60;
    const done = new Set(), queue = [];
    for (let t = 0; t < most && !(got && (step.asks === "key" || gave.includes("half") || last-- <= 0)); t++) {
        const lying = (sdk.client.read.getGroundItems?.({ radius: 8 }) ?? []).find(i => i.id === wants);
        if (!got && lying) got = Boolean((await actions.pickupItem(lying, { timeoutTicks: 20 }))?.success) || held(wants) > 0;
        if (!got && t % ASK_EVERY === 0) sdk.client.write.say(line);
        for (const m of lines().filter(m => (m.serial ?? 0) > heard)) {
            heard = m.serial ?? heard;
            const kind = /\blend me the weapon store key\b/i.test(m.text) ? "key" : new RegExp("\\bhalf certificate for an? " + mine + " one\\b", "i").test(m.text) ? "half" : null;
            if (kind && !done.has(m.from + kind) && !queue.some(q => q.from === m.from && q.kind === kind)) queue.push({ from: m.from, kind });
        }
        const next = queue.find(q => (q.kind === "key" ? held(ARRAV.key) > 0 && step.asks !== "key" : held(ARRAV[mine]) > 1)), to = next && (sdk.client.read.getNearbyPlayers?.({ radius: 15 }) ?? []).find(p => p.name === next.from);
        if (to) {
            const id = next.kind === "key" ? ARRAV.key : ARRAV[mine], had = held(id), at = sdk.client.read.location(sdk.client.read.self());
            if (Math.max(Math.abs(at.x - to.x), Math.abs(at.y - to.y)) > 1) await actions.walkTo(to.x, to.y, 1, { z: to.z ?? 0, timeoutTicks: 30 }).catch(() => null);
            sdk.client.write.useItemOnPlayer(bagItems(sdk).find(i => i.id === id).slot, to.index);
            await sdk.client.actions.waitForTicks(2); await talk();
            if (held(id) < had) { gave.push(next.kind); done.add(next.from + next.kind); queue.splice(queue.indexOf(next), 1); }
        }
        await sdk.client.actions.waitForTicks(1);
    }
    return { success: got, message: got ? "got it from another player" : "nobody to give it yet", gave };
}
/** The row of a make menu the words name, or undefined. "A pot lid" says "Pot", "Plant pot" and "Pot lid" at the same words: the longest name said in full. */
function saidRow(items, text) {
    const full = i => { const name = String(i.name ?? "").replace(/^unfired /i, ""); return Words.namedIn(text, [name]) ? name.length : 0; };
    return items.filter(i => Words.mention(text, i.name) >= 0).sort((a, b) => Words.mention(text, a.name) - Words.mention(text, b.name) || full(b) - full(a))[0];
}
/** A make menu its click opened (Vale Totems: "What animal would you like to carve?"): the one the words name, once. Its name, or null. */
async function fromMenu({ sdk, actions, text }) {
    const it = saidRow(sdk.client.read.getCreationMenu?.()?.items ?? [], text);
    if (!it) return null;
    const made = await actions.makeFromMenu(it.name, 1, { timeoutTicks: 20 });
    return made?.success === false ? null : it.name;
}
/** A talk with somebody who is striking at it (Mountain Daughter's Kendal): Auto Retaliate off until `act` is done, for a blow back breaks the
 *  talk off. `danger.truce`: whom the watch beside it leaves alone meanwhile. */
async function holdFire({ sdk, npc, option, danger, act }) {
    const mine = danger.stand && /^talk-to$/i.test(option ?? "") || /^talk-to$/i.test(option ?? "") && (npc?.options ?? []).some(o => /^attack$/i.test(o ?? "")) && npc.interactingPlayer === true && npc.interactingIndex === sdk.client.read.getPlayer?.()?.index;
    if (!mine) return act();
    const on = sdk.client.read.autoRetaliate?.(sdk.client.read.self()) !== false;
    danger.truce = npc.index;
    if (on) sdk.client.write.setAutoRetaliate(false);
    try { return await act(); } finally { danger.truce = null; if (on) sdk.client.write.setAutoRetaliate(true); }
}
/** Build on a hotspot: the first piece in the window it opens (a quest offers one). A click with no window is all the step wanted. Null: not Build. */
async function buildOn({ sdk, actions, loc, option, step }) {
    if (!/^build$/i.test(option ?? "") || !actions.buildFurniture) return null;
    const did = await actions.buildFurniture({ x: loc.x, y: loc.y, id: loc.id }, 1, { timeoutTicks: 25 });
    if (did?.reason !== "no_menu") return did;
    const built = await buildFacility({ sdk, step }); // a boat's hotspot opens the shipyard's window, not the furniture's
    return { success: true, message: built ? "Built " + built : "no window opened" };
}
/** Whether none of these lit parts is in a window that is open. Side tabs count as shut: asked only once a click changed nothing. */
/** "Use NPC Contact to talk to Cyrisus.": the spell is cast, the one the guide lights in its list (`clicks`) is picked, and they are talked to. Null for other words. */
const CONTACT = /^Use NPC Contact to talk to (\w+)/i, CONTACT_LIST = 75, CONTACT_PICK = (75 << 16) | 4, LIST_TICKS = 12, ANSWER_TICKS = 15;
/** Who the guide calls up, by the id the list's own script sends for them (the client cache's contacts). */
const CONTACT_IDS = { turael: 6, mazchna: 7, duradel: 11, cyrisus: 13 };
async function callUp({ sdk, text, clicks = [], talkOn }) {
    if (!CONTACT.test(text ?? "") || !clicks.length) return null;
    const wait = async (done, most) => { for (let t = 0; t < most && !done(); t++) await sdk.client.actions.waitForTicks(1); return done(); }, shown = () => Boolean(sdk.client.read.isInterfaceOpen?.(CONTACT_LIST));
    // The game calls it Astral Contact now; the guide, and an older cache, NPC Contact.
    if (!shown()) try { sdk.client.write.spellOnTarget("Astral Contact"); } catch { sdk.client.write.spellOnTarget("NPC Contact"); }
    if (!await wait(shown, LIST_TICKS)) return { success: false, message: "NPC Contact did not open its list" };
    const id = CONTACT_IDS[lower(CONTACT.exec(text)[1])];
    if (id) sdk.client.write.localTrigger(CONTACT_PICK, -1, -1, 0, scriptArgs([id, 0])); else for (const c of clicks) sdk.client.write.clickComponent(c.id, 1);
    const answered = await wait(() => Boolean(sdk.client.read.getDialog?.()), ANSWER_TICKS);
    if (answered) await talkOn();
    return { success: answered, message: answered ? "called them with NPC Contact" : "nobody answered NPC Contact" };
}
/**
 * The part of an open window to click for `id`: itself when the client was told it takes clicks (its flags), else the button it is drawn
 * in, one of the three parts before it that does (Quest Helper lights the picture on Misthalin Mystery's diamond switch, not the switch).
 * Told of none, the part named as its button: "confirm" lies on "confirm_button" (Hopespear's Will, seen live).
 */
function buttonOf(sdk, id) {
    const takes = i => (sdk.client.read.getWidgetState?.(i)?.flags ?? []).some(f => (f.flags & 0x7fe) !== 0);
    for (let i = id; i >= id - 3 && (i >> 16) === (id >> 16); i--) if (takes(i)) return i;
    const parts = sdk.client.read.interfaceComponents?.(id >> 16) ?? [], label = parts.find(c => c.uid === id)?.name;
    return (label && parts.find(c => c.name === label + "_button")?.uid) || id;
}
/**
 * "Select the Forte tab" still lit after the click: the tab is open, but its look is the client's own drawing, so the guide cannot tell.
 * The window's other part with a row of things to click is the tab's list: its id, or null.
 */
function listBeside(sdk, text, id) {
    if (!/^select the .+ tab\b/i.test(String(text ?? ""))) return null;
    const rows = i => (sdk.client.read.getWidgetState?.(i)?.flags ?? []).some(f => (f.flags & 0x7fe) !== 0 && f.to > 0);
    for (let n = 0; n < 64; n++) { const i = ((id >> 16) << 16) | n; if (i !== id && rows(i)) return i; }
    return null;
}
/** The game's update of 18 November 2026 took the pot-boiler away, the guide still names it: each bone in vinegar is polished on a range. "Cook the
 * karambwan ..." (Tai Bwo Wannai Trio) points nowhere: the raw one goes on a fire or a range. Null for another step, or with none in the bag. */
function toFire({ step, inv = [] }) {
    const cooked = step?.do === "qh-words" && !step.at && !step.station ? lower(/^cook (?:the|an?|your|some) (.+)/i.exec(String(step.why ?? ""))?.[1]) : "";
    const raw = cooked ? inv.find(i => /^raw /i.test(i.name) && (cooked + " ").startsWith(lower(i.name).slice(4) + " ")) : null;
    if (raw) return { ...step, station: { place: "fire", items: [{ name: raw.name, ids: [raw.id] }] }, at: null };
    const bones = /\bpot-? ?boiler\b/i.test(String(step?.why ?? "")) ? inv.filter(i => / in vinegar$/i.test(i.name)) : [];
    return bones.length ? { ...step, do: "qh-words", ids: [], at: null, station: { place: "range", items: bones.map(i => ({ name: i.name, ids: [i.id] })) }, why: "Polish the bones in vinegar on a range." } : null;
}
/** Whether the game said, after line `since`, that its bag has no room for what it clicked. A person's line (their name and a colon) is not the game's. */
const toldNoRoom = (chat, since = 0) => (chat ?? []).some(m => (m.serial ?? 0) > since && NO_ROOM.test(m.text ?? "") && !/^[^.!?]{1,20}: /.test(m.text));
/** Whether the last try at this quest ended with someone, or the game, saying so (Activity's words for `result.noRoom`). */
const saidNoRoom = (log, step) => /; no room in the bag\b/.test(log?.[step?.quest]?.last?.why ?? "");
const HELPER_TTL = 30 * 60000, HELPER_TRACK = 12;
/** The quest to ask Quest Helper about next: one it may do (supported, eligible, not complete), not asked within HELPER_TTL; those it
 * has begun first, then the easiest and shortest; only the HELPER_TRACK easiest are followed. Null when none is due, or
 * while it is `playing` a quest from the panel: selecting another makes the helper forget what it saw and heard of this one. */
function helperDue(catalog = [], cache = {}, now = 0, members = false, playing = false) {
    if (playing) return null;
    const open = catalog.filter(q => q?.questKey && q.supported && q.status !== "COMPLETE" && q.status !== "FINISHED" && q.eligibility?.eligible !== false && (members || !/^P2P|MEMBERS/i.test(q.questType ?? "")))
        .sort((a, b) => (b.status === "IN_PROGRESS") - (a.status === "IN_PROGRESS") || (a.eligibility?.difficulty ?? 9) - (b.eligibility?.difficulty ?? 9) || (a.eligibility?.length ?? 9) - (b.eligibility?.length ?? 9))
        .slice(0, HELPER_TRACK);
    return open.find(q => !cache[q.questKey] || now - (cache[q.questKey].at ?? 0) > HELPER_TTL)?.questKey ?? null;
}
/**
 * The words ask to locate somebody who is not in view: it goes where the map has one of that name, the next one after a failed try (Two
 * Cats' Bob: Lumbridge has a Bob too, and the amulet that shows where the cat is does nothing on TSPS). The walk's outcome, or null.
 */
async function toSomebody({ sdk, actions, text, npcsNamed, tries = 0 }) {
    for (const name of Words.locates(text) ?? []) {
        const spots = npcsNamed?.([name]) ?? [];
        if (!spots.length) continue;
        const to = spots[tries % spots.length];
        const walk = await actions.walkTo(to.x, to.y, 3, { z: to.z ?? 0, run: true, timeoutTicks: 1500 }).catch(() => null);
        return { success: walk?.success === true, message: "looked for " + name + " at " + to.x + "," + to.y };
    }
    return null;
}
/** The silent watches in a row (`{ n, at }` in its notes): 0 once older than QUIET_MS. */
const sceneQuiet = (known, now = Date.now()) => known && now - (known.at ?? 0) < QUIET_MS ? known.n ?? 0 : 0;
/** After a step: one more for a watch with no line, none after a line, the scene's end, or a way out taken. */
function sceneQuietAfter(known, step, result = {}, now = Date.now()) {
    if (step?.do === "watch") return result.watched > 0 || result.sceneOver || result.questDone ? null : { n: sceneQuiet(known, now) + 1, at: now };
    if (step?.do === "home" || step?.do === "leave-scene") return (result.home === "teleported" || result.sceneOver) ? null : known ?? null;
    return known ?? null;
}
// The Giants' Foundry's heat bar and completion bar, by the varbits its overlay is drawn from (scripts 6119-6121): each tool's stretch of the
// bar round its middle, 333 wide on the easiest sword; the hammer and the wheel cool the preform as they work, the grindstone heats it.
const FORGE = { temperature: 13948, done: 13949, difficulty: 13938, seed: 13940, full: 1000, wide: 333, ticks: 900 };
const FORGE_TOOLS = [{ name: "Trip hammer", middle: 832, warms: false }, { name: "Grindstone", middle: 499, warms: true }, { name: "Polishing wheel", middle: 166, warms: false }];
const FORGE_WORDS = /\b(?:trip hammer|grindstone|polishing wheel|heat (?:bar|section|range))\b/i;
/** The tool the sword needs now and its stretch of the heat bar, as the overlay shows them. */
function forgeNow(bit) {
    const difficulty = bit(FORGE.difficulty), stages = [20, 60, 90, 120].filter(d => difficulty >= d).length + 3;
    const stage = Math.min(stages - 1, Math.floor(bit(FORGE.done) * stages / FORGE.full));
    const tool = FORGE_TOOLS[stage === 0 ? 0 : bit(FORGE.seed + stage - 1)] ?? FORGE_TOOLS[0];
    const range = FORGE.wide - Math.trunc(difficulty * 167 / 130), start = tool.middle - Math.trunc(range / 2);
    return { tool, start, end: start + range };
}
/**
 * The preform in hand is worked until the sword is done: into the tool's stretch of the heat bar first (the lava warms, the waterfall
 * cools), then the tool clicked once and left to work until the heat or the stage asks for another. A second click is "overworking" it.
 * Null when the words are no such step or no preform is held; the guide names one tool, the bar says which it is by then.
 */
async function forge({ sdk, text }) {
    if (!FORGE_WORDS.test(String(text ?? "")) || !(sdk.client.read.getEquipment?.() ?? []).some(i => /^preform$/i.test(i?.name ?? ""))) return null;
    const bit = id => Number(sdk.client.read.getVarbit?.(id) ?? 0), heat = () => bit(FORGE.temperature), done = () => bit(FORGE.done);
    // The bare click: an action waits for the player to be still, and a dip ends only when the preform is as hot or as cold as it gets.
    const click = (name, option) => {
        const at = (sdk.client.read.getNearbyLocs?.({ radius: 25 }) ?? []).find(l => lower(l.name) === lower(name) && (!option || (l.options ?? []).includes(option)));
        if (at) sdk.client.write.interactLoc(at.x, at.y, at.id, option ?? at.options?.find(Boolean));
        return Boolean(at);
    };
    const from = done();
    let left = FORGE.ticks, idle = 0;
    while (left > 0 && done() < FORGE.full && idle < 4) {
        const { tool, start, end } = forgeNow(bit), edge = 40, was = done(), hot = heat();
        // The far end of its stretch, so that it works as long as it can before the next warming.
        const aim = tool.warms ? start + edge : end - edge, off = aim - hot;
        const ok = t => t >= start + (tool.warms ? 5 : 30) && t <= end - (tool.warms ? 20 : 5);
        if (!ok(hot)) {
            const fast = Math.abs(off) > 250, warm = off > 0;
            if (!click(warm ? "Lava pool" : "Waterfall", (warm ? (fast ? "Dunk" : "Heat") : (fast ? "Quench" : "Cool")) + "-preform")) return { success: false, message: "cannot " + (warm ? "warm" : "cool") + " the preform: not in view" };
            // The dips grow the longer it stays: a fast one is left early, the slow one ends it.
            for (let t = 0; t < 40 && left > 0; t++, left--) { const now = heat(); if (warm ? now >= aim - (fast ? 200 : 15) : now <= aim + (fast ? 200 : 15)) break; await sdk.client.actions.waitForTicks(1); }
            idle = heat() === hot ? idle + 1 : idle;
            continue;
        }
        if (!click(tool.name)) return { success: false, message: "cannot use the " + tool.name + ": not in view" };
        for (let t = 0, still = 0, seen = done(); left > 0 && still < 15; t++, left--) {
            await sdk.client.actions.waitForTicks(1);
            still = done() === seen ? still + 1 : 0; seen = done();
            if (seen >= FORGE.full || forgeNow(bit).tool !== tool || !ok(heat())) break;
        }
        idle = done() === was ? idle + 1 : 0;
    }
    return { success: done() > from, message: "worked the preform from " + from + " to " + done() + " of " + FORGE.full };
}
/**
 * A puzzle of pieces with none in hand ("Select pipe pieces on the right side"): each piece, as the open interface names them, is clicked
 * until the helper lights a button for it (a piece already placed lights none). `{ next }`, the step to play on, or `{ click }`, why not.
 * Null when the words do not ask or no such interface is open.
 */
const PIECE = /_piece\d+$/;
async function pickPiece({ sdk, text, again }) {
    if (!/\bselect\b[^.]*\bpieces?\b/i.test(text ?? "")) return null;
    const pieces = (sdk.client.read.getInterfaces?.() ?? []).flatMap(i => sdk.client.read.interfaceComponents?.(i.groupId) ?? []).filter(c => PIECE.test(c.name)).sort((a, b) => (a.name < b.name ? -1 : 1));
    if (!pieces.length) return null;
    for (const piece of pieces) {
        sdk.client.write.clickComponent(piece.uid, 1);
        await sdk.client.actions.waitForTicks(2);
        const next = await again();
        if (next && next.do !== "qh-words") return { next };
    }
    return { click: { success: false, message: "none of the " + pieces.length + " pieces lights a button" } };
}
/**
 * "Once he's agreed to take you, right-click search the wooden cart to escape.": that click, after the talk, on the thing of that name in
 * view (The Tourist Trap: the driver agreed fifteen times over and nobody got in, seen live). Its name, or null.
 */
async function onceAgreed({ sdk, actions, text }) {
    const m = /\bonce (?:he|she|they)(?:'s|'ve| has| have)? agreed\b[^,.]*, (?:right-click )?([a-z-]+) the (.+?)(?: to [a-z ]+)?[.]?$/i.exec(String(text ?? "").trim());
    const loc = m && (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).filter(l => lower(l.name) === lower(m[2])).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
    const option = (loc?.options ?? []).find(o => lower(o) === lower(m[1]));
    return option && (await actions.interactLoc(loc, option, { timeoutTicks: 30 }))?.success ? loc.name : null;
}
/**
 * "Use the hunter's talisman to hunt down the Draugen" (The Fremennik Trials): Locate says which way it is ("The talisman guides you
 * north-east."), never how far. It goes a stretch that way, half as far on an axis once the way back is told on it, and longer again while
 * the same way is told, until "The Draugen is here!". `walk(tile, near)`: "ok" or why not. { here, said }, or null when the words or the
 * bag are of no such hunt.
 */
const LOCATES = 24, STRETCH = 32;
async function talismanHunt({ sdk, text, walk }) {
    if (!/\buse (?:the |your )?\S+ talisman to hunt down\b/i.test(String(text ?? ""))) return null;
    const it = (bagItems(sdk) ?? []).find(i => /\btalisman$/i.test(i?.name ?? ""));
    if (!it) return null;
    const lines = since => (sdk.client.read.getChat?.({ limit: 10 }) ?? []).filter(m => (m.serial ?? 0) > since).map(m => String(m.text ?? ""));
    const newest = () => (sdk.client.read.getChat?.({ limit: 1 }) ?? []).at(-1)?.serial ?? 0;
    const way = { x: { by: STRETCH, went: 0, same: 0 }, y: { by: STRETCH, went: 0, same: 0 } };
    const turn = (axis, sign) => {
        if (!sign) return 0;
        if (axis.went && sign !== axis.went) { axis.by = Math.max(2, axis.by >> 1); axis.same = 0; }
        else if (++axis.same > 2) axis.by = Math.min(STRETCH, axis.by * 2);
        axis.went = sign;
        return sign * axis.by;
    };
    let said = "no word from its " + it.name;
    for (let n = 0; n < LOCATES; n++) {
        const since = newest();
        sdk.client.write.useItem(it.slot, "Locate");
        let told = [];
        for (let t = 0; t < 4 && !told.length; t++) { told = lines(since).filter(l => /\bis here\b|guides you|already captured/i.test(l)); if (!told.length) await sdk.client.actions.waitForTicks(1); }
        if (!told.length) return { here: false, said };
        said = told.at(-1);
        if (/\bis here\b/i.test(said)) { await sdk.client.actions.waitForTicks(2); return { here: true, said }; }
        const to = /guides you ([a-z-]+)/i.exec(said)?.[1]?.toLowerCase();
        if (!to) return { here: false, said };
        if (lines(since).some(l => /moved elsewhere/i.test(l))) for (const a of [way.x, way.y]) Object.assign(a, { by: STRETCH, went: 0, same: 0 });
        const dx = turn(way.x, to.includes("east") ? 1 : to.includes("west") ? -1 : 0), dy = turn(way.y, to.includes("north") ? 1 : to.includes("south") ? -1 : 0);
        const from = sdk.client.read.location(sdk.client.read.self()), near = Math.min(3, Math.max(Math.abs(dx), Math.abs(dy)) >> 2);
        let went = false;
        // Straight that way, else along one axis, else a shorter or a longer stretch: water, cliffs and walls lie between.
        for (const [x, y] of [[dx, dy], [dx, 0], [0, dy], [dx >> 1, dy >> 1], [dx + (dx >> 1), dy + (dy >> 1)]].filter(([x, y]) => x || y)) {
            if (went) break;
            const r = await walk({ x: from.x + x, y: from.y + y, z: from.z ?? 0 }, near), at = sdk.client.read.location(sdk.client.read.self());
            went = r === "ok" || apart(at, from) > 4;
        }
        if (!went) return { here: false, said: said + " No way there." };
    }
    return { here: false, said };
}
/**
 * "Use the talismans to find the correct location" (Perilous Moons): each says which way along its own axis ("The talisman pulls you north."),
 * and where neither says a word is the place. What is told halves the ground left on each axis (`box`); it goes to the middle of it, else to
 * the nearest other part it can reach, on its own floor or the ground's. `walk(tile, near)`: "ok" or why not. { here, said }, or null when
 * the words or the bag are of no such search.
 */
const PULL_FAR = 96, PULL_TRIES = 5;
async function talismansHunt({ sdk, text, walk }) {
    if (!/\buse the talismans to find the (?:correct |right )?(?:location|place|spot)\b/i.test(String(text ?? ""))) return null;
    const them = (bagItems(sdk) ?? []).filter(i => /\btalisman$/i.test(i?.name ?? ""));
    if (them.length < 2) return null;
    const here = () => sdk.client.read.location(sdk.client.read.self()), start = here(), box = { x: [start.x - PULL_FAR, start.x + PULL_FAR], y: [start.y - PULL_FAR, start.y + PULL_FAR] };
    let said = "no word from its talismans";
    for (let n = 0; n < LOCATES; n++) {
        const at = here(); let told = 0;
        for (const it of them) {
            const since = (sdk.client.read.getChat?.({ limit: 1 }) ?? []).at(-1)?.serial ?? 0;
            sdk.client.write.useItem(it.slot, "Locate");
            let way = null;
            for (let t = 0; t < 4 && !way; t++) {
                way = (sdk.client.read.getChat?.({ limit: 10 }) ?? []).filter(m => (m.serial ?? 0) > since).map(m => /pulls you (north|south|east|west)\b/i.exec(m.text ?? "")).filter(Boolean).at(-1) ?? null;
                if (!way) await sdk.client.actions.waitForTicks(1);
            }
            if (!way) break;
            told++; said = way.input;
            const axis = /north|south/i.test(way[1]) ? "y" : "x";
            if (/north|east/i.test(way[1])) box[axis][0] = Math.max(box[axis][0], at[axis]); else box[axis][1] = Math.min(box[axis][1], at[axis] - 1);
        }
        if (told < them.length) return { here: n > 0 || told > 0, said };
        const size = Math.max(box.x[1] - box.x[0], box.y[1] - box.y[0]);
        if (size < 0) return { here: false, said };
        const part = (axis, f) => Math.round(box[axis][0] + (box[axis][1] - box[axis][0]) * f), spots = [[.5, .5], [.5, .75], [.75, .5], [.5, .25], [.25, .5], [.25, .75], [.75, .75], [.25, .25], [.75, .25]];
        let went = false, tries = 0;
        for (const [fx, fy] of spots) for (const z of [...new Set([0, at.z ?? 0])]) {
            const to = { x: part("x", fx), y: part("y", fy), z };
            if (went || tries >= PULL_TRIES * 2 || (to.x === at.x && to.y === at.y && z === (at.z ?? 0))) continue;
            tries++;
            const r = await walk(to, Math.min(6, size >> 3)), now = here();
            went = r === "ok" || apart(now, at) > 4 || (now.z ?? 0) !== (at.z ?? 0);
        }
        if (!went) return { here: false, said: said + " No way there." };
    }
    return { here: false, said };
}
/** The nearest sheep it can shear that is not in `skip` (sheep that got away from it this errand) nor of an NPC id in `shun` (the quest's
 *  Thing in Fred's field, a creature dressed as a sheep that always escapes: learned from its message, see thingGotAway), or null. */
const nextSheep = (npcs, skip, shun = []) => (npcs ?? []).filter(n => /^sheep$/i.test(n?.name ?? "") && (n.options ?? []).some(o => /^shear$/i.test(o)) && !skip.has(n.index) && !shun.includes(n.id))
    .sort((x, y) => (x.distance ?? 99) - (y.distance ?? 99))[0] ?? null;
/** Whether the game said the sheep it sheared was the Thing ("The... whatever it is... manages to get away from you!", SheepShearer.Quest.js). */
const thingGotAway = (messages) => (messages ?? []).some(m => /whatever it is/i.test(String(m)));
/** A step that plants something: only the patch it points at will do, and it wants weeding first. */
const sows = step => Words.SEED.test(step?.use?.name ?? "");
/** The patch `tool` (a seed) goes in, raked while it offers that and a rake is in the bag: the patch as it is then. */
const RAKES = 30;
async function weedFirst({ sdk, actions, loc, tool }) {
    const now = () => (sdk.client.read.getNearbyLocs?.({ radius: 15 }) ?? []).find(l => l.x === loc.x && l.y === loc.y && l.id === loc.id) ?? loc;
    const weedy = l => (l.options ?? []).includes("Rake");
    if (!Words.SEED.test(tool?.name ?? "") || !weedy(loc) || !bagItems(sdk).some(i => i.name === "Rake")) return loc;
    await actions.interactLoc(loc, "Rake", { timeoutTicks: 30 });
    for (let t = 0; t < RAKES && weedy(now()); t++) await sdk.client.actions.waitForTicks(1);
    return now();
}
// "You may not enter the battleground with any armour or weaponry of any kind." since `from`.
const BARS_ARMS = /\b(?:may|can) ?(?:not|'t) (?:enter|go|come|pass|bring|take)\b[^.]*\b(?:armou?r|weapon(?:s|ry)?)\b|\bno weapons or armou?r are permitted\b|\bcannot pick up any cargo as your hands are full\b/i;
const barsArms = (chat, from = 0) => (chat ?? []).some(m => (m.serial ?? 0) > from && BARS_ARMS.test(String(m.text ?? "")));
/** Takes off what the step's words say to (Words.takesOff): the names that came off, or null when they ask for nothing it wears. */
async function undress({ sdk, actions, step }) {
    const off = comesOff(step, sdk.client.read.getEquipment?.() ?? []), done = [];
    for (const item of off) if (await takeOff({ sdk, actions, item })) done.push(item.name);
    return off.length ? done : null;
}
// "You must free your hands so you can hold the preform", "You need both hands free to ride the cart".
const HANDS_FREE = /\b(?:free|empty) your hands\b|\bhands free\b/i;
// "You must unequip all of your items before transforming into a goblin" (Hopespear's Will).
// "You should take your diving helmet off before you try to blow the whistle." (The Great Brain Robbery).
const HEAD_BARE = /\btake your [\w ]*(?:helmet|helm|hat) off\b/i;
const ALL_OFF = /\b(?:unequip|remove|take off) (?:all|everything)\b/i;
/** Told that its hands must be free, it puts its weapon and shield in the bag, or all it wears when told that: their names, or null when not told so or nothing is on. */
async function freeHands({ sdk, actions, said }) {
    const all = ALL_OFF.test(String(said ?? ""));
    const head = HEAD_BARE.test(String(said ?? "")), hands = HANDS_FREE.test(String(said ?? ""));
    if (!all && !hands && !head) return null;
    const done = [];
    for (const item of (sdk.client.read.getEquipment?.() ?? []).filter(i => i?.id > 0 && (all || (hands && Words.ARMS.has(i.slot)) || (head && i.slot === 0)))) if (await takeOff({ sdk, actions, item })) done.push(item.name);
    return done.length ? done : null;
}
/**
 * The way to somebody ("Go upstairs and talk to Merlin." on the stairs and on the door) was tried and the guide still shows it: they are
 * in view, so they are talked to, as a player does (Holy Grail: the guide does not know the Merlin standing there and sent it down again).
 * Not when the way was never clicked (no route to it), nor straight after a talk (`last`, the try before): the man in the nest again and again.
 */
function toThem(step, { npcs = [], tries = 0, last = null } = {}) {
    if (last && (last.do === "qh-npc" || /No route/.test(last.why ?? ""))) return step;
    const words = step?.do === "qh-loc" && tries > 0 ? /\b(?:talk|speak) (?:to|with) (.+)/i.exec(String(step.why ?? ""))?.[1] : null;
    const who = words ? npcs.find(n => (n?.name ?? "").length > 2 && words.toLowerCase().startsWith(n.name.toLowerCase()) && (n.options ?? []).some(o => /^talk-to$/i.test(o ?? ""))) : null;
    return who ? { ...step, do: "qh-npc", option: "Talk-to", ids: [who.id], at: { x: who.x, y: who.y, z: who.z ?? 0 } } : step;
}
/**
 * "Find the Varlamore Envoy. Ask Galana for the approximate location": it is in a library's shelves, not on the ground. Its keeper is asked
 * first; what they say ("Try the top floor, south eastern bay.", in the chat) picks the shelves, one more at each try. The middle the bays
 * are told from is that of the shelves around the keeper (`sites`: the map's, on every floor).
 */
function toShelf(step, { chat = [], tries = 0, where = () => null, sites = () => [] } = {}) {
    const keeper = step?.do === "qh-take" && !step.at ? /^find .*\bask (\w+) for the (?:approximate )?location\b/i.exec(step.why ?? "")?.[1] : null;
    const at = keeper ? where(keeper) : null;
    if (!at) return step;
    const hint = chat.map(m => /\btry the (bottom|middle|top) floor, (north|south) (east|west)ern bay\b/i.exec(m?.text ?? "")).filter(Boolean).pop()?.slice(1).map(lower);
    const talk = { ...step, do: "qh-npc", ids: [], at: { x: at.x, y: at.y, z: at.z ?? 0 }, why: "Talk to " + keeper + "." };
    if (!hint) return talk;
    const all = sites(at).filter(s => Math.max(Math.abs(s.x - at.x), Math.abs(s.y - at.y)) <= 45), middle = k => (Math.min(...all.map(s => s[k])) + Math.max(...all.map(s => s[k]))) / 2;
    const [floor, ns, ew] = hint, [mx, my] = [middle("x"), middle("y")];
    const bay = all.filter(s => (s.z ?? 0) === ["bottom", "middle", "top"].indexOf(floor) && (ns === "north") === (s.y > my) && (ew === "east") === (s.x > mx));
    const s = bay[tries % Math.max(1, bay.length)];
    return s ? { ...step, do: "qh-loc", ids: [s.id], at: { x: s.x, y: s.y, z: s.z ?? 0 }, option: "Search" } : talk; // no shelf there: asked again
}
// The guide's own words for a question it cannot see being asked (its bridge is not shown the chatbox prompt), a tablet's after the other's.
const TYPED = { the_garden_of_death: { asks: /possible translation/i, enough: /translated enough words/i, words: ["Island", "Water", "Time", "Vessel", "North", "West", "Poison", "Body", "Food", "Earth",
    "Make", "Yes", "No", "Move", "Arrive", "East", "South", "Few", "Big", "Sun", "Moon", "Life", "Death", "Mind", "Home", "Air", "Fire"] } };
// The chest room's door under the Barrows: three pictures of a row, and three of which one starts it. In each of the four puzzles that one is the
// model three before the row's first.
const ROW = { group: 25, first: 3, choices: [[13, 12], [15, 14], [17, 16]], before: 3 };
/** Chooses the picture that starts the row, when a door asks; whether it chose. A wrong one shuts other doors, so it never guesses. */
async function answerRow({ sdk }) {
    if (!sdk.client.read.isInterfaceOpen?.(ROW.group)) return false;
    const shown = sdk.client.read.getClientEvents?.({ method: "sendInterfaceRawModel" }) ?? [];
    const model = part => shown.filter(e => e.args?.[0] === ROW.group * 65536 + part).at(-1)?.args[1];
    const button = ROW.choices.find(([picture]) => model(picture) === model(ROW.first) - ROW.before)?.[1];
    if (!button) return false;
    sdk.client.write.clickComponent(ROW.group * 65536 + button, 1);
    await sdk.client.actions.waitForTicks(2);
    return true;
}
// The window of whoever keeps what a death lost (gravestone_retrieval): one button, which asks for the fee and, paid, hands over all that fits.
const KEPT = { group: 602, button: 602 * 65536 + 6, rounds: 34 };
/** That window up: pays and takes everything, eating its food (`edible`) for the room. Null with no such window; its message ends the errand (Helper.TOLD's `over`). */
async function takeBack({ sdk, edible }) {
    if (!sdk.client.read.isInterfaceOpen?.(KEPT.group)) return null;
    const last = () => (sdk.client.read.getChat?.({ limit: 8 }) ?? []).reduce((a, m) => ((m?.serial ?? 0) > (a?.serial ?? 0) ? m : a), null);
    for (let n = 0; n < KEPT.rounds; n++) {
        const from = last()?.serial ?? 0;
        sdk.client.write.clickComponent(KEPT.button, 1); await sdk.client.actions.waitForTicks(2);
        const pay = (sdk.client.read.getDialog?.()?.options ?? []).findIndex(o => /^yes, pay [\d,]+ x coins\.$/i.test(String(o.text ?? o)));
        if (pay >= 0) { sdk.client.write.clickDialog(pay); await sdk.client.actions.waitForTicks(3); continue; }
        const said = last(), text = (said?.serial ?? 0) > from ? String(said.text ?? "") : "";
        if (/nothing to take/i.test(text)) { sdk.client.write.closeModal?.(); return { success: true, message: "It has everything back that was kept for it." }; }
        if (/enough coins/i.test(text)) { sdk.client.write.closeModal?.(); return { success: false, message: text }; }
        const food = /too full/i.test(text) ? (bagItems(sdk) ?? []).find(edible) : null;
        if (/too full/i.test(text) && !food) break;
        if (food) { sdk.client.write.useItem(food.slot, "Eat"); await sdk.client.actions.waitForTicks(3); }
    }
    sdk.client.write.closeModal?.();
    return { success: false, message: "no room for all that was kept for it" };
}
/** The record a search opened: read, closed, and what is said of it heard to its end; no other term is asked for. */
const RECORD = 748;
async function hearRecord(sdk) {
    for (let t = 0, quiet = 0; t < 120 && quiet < 6; t++) {
        const d = sdk.client.read.getDialog?.();
        if (d?.options?.length) sdk.client.write.clickDialog(Math.max(0, d.options.findIndex(o => /^no\b/i.test(String(o.text ?? o)))));
        else if (d) sdk.client.write.continueDialog();
        else if (sdk.client.read.isInterfaceOpen?.(RECORD)) sdk.client.write.closeModal?.();
        quiet = d ? 0 : quiet + 1;
        await sdk.client.actions.waitForTicks(1);
    }
}
/** Types them one by one while the game asks for another; what it did, or null when nothing of the kind is asked. */
async function typeWords({ sdk, step }) {
    const term = /\bsearch for the terms?\s*:?\s*"([^"]+)"/i.exec(String(step?.why ?? ""))?.[1];
    const list = term ? { asks: /\bterm to search\b/i, enough: /(?!)/, words: [term] } : TYPED[step?.quest];
    if (!list) return null;
    let n = 0, enough = false;
    // Whatever stands between two questions is clicked through; false when none comes.
    const asked = async () => {
        for (let t = 0; t < 12; t++) {
            const d = sdk.client.read.getDialog?.();
            if (d) {
                if (list.enough.test(String(d.text ?? ""))) { enough = true; sdk.client.write.continueDialog(); return false; }
                if (d.options?.length) sdk.client.write.clickDialog(Math.max(0, d.options.findIndex(o => /^yes\b/i.test(String(o.text ?? o)))));
                else sdk.client.write.continueDialog();
            } else {
                const p = sdk.client.read.getPrompt?.();
                if (p?.kind === "text" && list.asks.test(p.title ?? "")) return true;
                if (n === 0 && t >= 4) return false;
            }
            await sdk.client.actions.waitForTicks(1);
        }
        return false;
    };
    for (const word of list.words) {
        if (!(await asked())) break;
        sdk.client.write.textDialog(word); n += 1;
        await sdk.client.actions.waitForTicks(1);
    }
    if (n && term) await hearRecord(sdk);
    else if (n && !enough && await asked()) sdk.client.write.closeModal?.();
    return n ? n + " words" + (enough ? ", enough" : "") : null;
}
/** Plays whichever of the two the quest is at, where it is; null for another step or place. */
/**
 * The Blisterwood tree's water (Sins of the Father): its note names the gallons, the northern valve gives seven a turn and the southern four, and the
 * tree can be cut once they add up. The guide reads the note only while it is open and forgets it after: all of it is done here. Null when not at it.
 */
const WATER = { quest: "sins_of_the_father", scroll: 418, menu: 187, rows: 3, most: 5, north: { id: 37997, x: 3621, y: 3364 }, south: { id: 37998, x: 3621, y: 3359 }, tree: { id: 37989, x: 3635, y: 3362 } };
function waterTurns(gallons) {
    for (let north = WATER.most; north >= 0; north--) { const rest = gallons - 7 * north; if (rest >= 0 && rest % 4 === 0 && rest / 4 <= WATER.most) return { north, south: rest / 4 }; }
    return null;
}
async function waterTree({ sdk, actions, step, walk }) {
    if (step?.quest !== WATER.quest || !/^Read the Old Note\b/i.test(step.why ?? "")) return null;
    const note = (sdk.client.read.getWidgetScripts?.() ?? []).filter(s => s.scriptId === WATER.scroll).at(-1)?.args?.join(" ") ?? "";
    const turns = waterTurns(Number(/\d+/.exec(note.replace(/<[^>]*>/g, " "))?.[0] ?? NaN));
    if (!turns) return null;
    const failed = message => ({ success: false, message });
    const until = async (done, ticks = 10) => { for (let t = 0; t < ticks && !done(); t++) await sdk.client.actions.waitForTicks(1); return Boolean(done()); };
    const quiet = async () => { for (let t = 0; t < 6 && sdk.client.read.getDialog?.(); t++) { sdk.client.write.continueDialog(); await sdk.client.actions.waitForTicks(1); } };
    const click = async at => {
        await quiet();
        const way = await walk({ x: at.x, y: at.y, z: 0 }, 2);
        const loc = (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).find(l => l.id === at.id || (l.x === at.x && l.y === at.y && (l.options ?? []).some(Boolean)));
        return loc ? actions.interactLoc(loc, (loc.options ?? []).find(Boolean), { timeoutTicks: 30 }) : failed("not at it: " + way);
    };
    for (const side of ["south", "north"]) {
        let done = false;
        for (let n = 0; n < 3 && !done; n++) {
            const went = await click(WATER[side]);
            if (!await until(() => sdk.client.read.isInterfaceOpen?.(WATER.menu))) { if (n === 2) return failed("the " + side + "ern valve does not turn: " + (went?.message ?? "")); continue; }
            sdk.client.write.send({ type: "dialogue_continue", widgetId: (WATER.menu << 16) | WATER.rows, childIndex: turns[side] });
            done = await until(() => new RegExp("\\bset the valve to " + turns[side] + "\\b").test(sdk.client.read.getDialog?.()?.text ?? ""));
        }
        if (!done) return failed("the " + side + "ern valve is not set");
    }
    const cut = await click(WATER.tree);
    await sdk.client.actions.waitForTicks(4);
    await quiet();
    return cut?.success ? { success: true, message: "watered the tree: " + turns.north + " north, " + turns.south + " south" } : failed("the tree is not cut: " + (cut?.message ?? ""));
}
/** Desert Treasure II's golem (interface 838): eight like cells on a board of 64 squares (varbits), any of them on any of the squares wanted, then the power. */
const GOLEM = { group: 838, cells: (838 << 16) | 35, squares: (838 << 16) | 32, power: (838 << 16) | 4, at: 15165, wanted: [16, 10, 27, 33, 52, 5, 62, 47], most: 3 };
const GOLEM_ASKS = /^(?:drag the charges to the right tiles|click the power-on button)\b/i, golemOpen = (sdk, text) => GOLEM_ASKS.test(String(text ?? "")) && Boolean(sdk.client.read.isInterfaceOpen?.(GOLEM.group));
async function powerGolem({ sdk, actions, step }) {
    // Its panel shut again, and the guide asks for the charges all the same: the golem is inspected again.
    const golem = GOLEM_ASKS.test(String(step?.why ?? "")) && !golemOpen(sdk, step.why) ? (sdk.client.read.getNearbyLocs?.({ radius: 20 }) ?? []).find(l => l.name === "Golem" && (l.options ?? []).includes("Inspect")) : null;
    if (golem) { await actions.interactLoc(golem, "Inspect", { timeoutTicks: 25 }); for (let t = 0; t < 5 && !golemOpen(sdk, step.why); t++) await sdk.client.actions.waitForTicks(1); }
    if (!golemOpen(sdk, step?.why)) return null;
    const at = () => GOLEM.wanted.map((_, i) => sdk.client.read.getVarbit(GOLEM.at + i) ?? 0);
    for (let n = 0; n < GOLEM.wanted.length * GOLEM.most && golemOpen(sdk, step.why); n++) {
        const now = at(), cell = now.findIndex(square => !GOLEM.wanted.includes(square));
        if (cell < 0) break;
        const to = GOLEM.wanted.find(square => !now.includes(square));
        sdk.client.write.widgetDrag(GOLEM.cells, cell, -1, GOLEM.squares, to, -1); await sdk.client.actions.waitForTicks(1);
        if (at()[cell] !== to) await sdk.client.actions.waitForTicks(1);
    }
    if (at().some(square => !GOLEM.wanted.includes(square))) return { success: false, message: "the charges did not go to their squares" };
    sdk.client.write.clickComponent(GOLEM.power, 1); await sdk.client.actions.waitForTicks(3);
    return sdk.client.read.isInterfaceOpen(GOLEM.group) ? { success: false, message: "the golem's panel is still open" } : { success: true, message: "powered the golem" };
}
/** The step's item was used on `loc` and the game said nothing happens (`messages`: since the click): the one option it shows is what a player clicks. { option, click }, or null. */
async function ownOption({ step, loc, messages = [], act }) {
    const own = (loc?.options ?? []).filter(o => o && !/^examine$/i.test(o));
    if (step?.do !== "qh-use" || own.length !== 1 || !messages.some(m => /^nothing interesting happens/i.test(m?.text ?? ""))) return null;
    return { option: own[0], click: await act(own[0]) };
}
/** The next of them to ask, by how often the step was tried; `where(name)`: the nearest of that name; `asked`: who has answered it already
 *  (questLogAfter), left out while another is left. */
function askRound(step, { tries = 0, where = () => null, asked = [] } = {}) {
    const round = step?.do === "qh-npc" ? ROUND[step.quest] : null, itself = /^talk to ([a-z]+) who\b/i.exec(String(step?.why ?? ""))?.[1]; // the step's own one is its turn at 0
    const all = round?.npcs.filter(n => n !== itself) ?? [], left = all.filter(n => !asked.includes(n)), npcs = left.length ? left : all;
    // "If you've never talked to Ignisia before, you'll need to talk to her first." (The Forsaken Tower): every other try.
    const first = step?.do === "qh-npc" && tries % 2 ? /never talked to ([A-Z][\w'-]*(?: [A-Z][\w'-]*)*) before\b[^.]*\bfirst\b/.exec(String(step.why ?? ""))?.[1] : null;
    const name = first ?? (round?.step.test(String(step.why ?? "")) ? npcs[tries % (npcs.length + 1) - 1] : null);
    const at = name ? where(name) : null;
    return at ? { ...step, round: true, ids: [], at: { x: at.x, y: at.y, z: at.z ?? 0 }, prefer: [...(round?.prefer ?? []), ...(step.prefer ?? [])], why: "Talk to " + (name === "Cook" ? "the " : "") + name + "." } : step;
}
/** A light the guide wants lit and the bag has unlit (the same name under another number, and no bank note: `stacks(id)`): the tinderbox used on it, got first when it has none; or null. */
const LIGHTS = /\b(?:light source|lantern|lamp|torch|candle|mining helmet)\b/i;
function lightUp({ step, result, inv = [], nameOf = () => null, stacks = () => false }) {
    const asks = [...(result?.activeStep?.requirements ?? []), ...(result?.overview?.itemRequirements ?? [])].filter(r => r?.met === false && r.ids?.length && LIGHTS.test(r.name ?? ""));
    const dark = inv.find(i => LIGHTS.test(i.name ?? "") && !stacks(i.id) && asks.some(r => !r.ids.includes(i.id) && r.ids.some(id => nameOf(id) === i.name)));
    if (!dark || inv.some(i => asks.some(r => r.ids.includes(i.id)))) return null;
    const box = inv.find(i => i.name === "Tinderbox" && !stacks(i.id)), why = "lights its " + dark.name.toLowerCase() + " for " + (step?.questName ?? "a quest");
    return box ? { ...step, do: "qh-combine", items: [box, dark].map(i => ({ name: i.name, ids: [i.id] })), at: null, prefer: [], why } : { ...step, do: "qh-get", item: "Tinderbox", ids: [590], count: 1, want: 1, why };
}
/**
 * What a step builds on a boat's hotspot, chosen in the shipyard's window as its Build button does: the window's own script sends the
 * component with the facility's row (a zigzag varint). The raft's cargo hold is the one Pandemonium has built; rows are the client cache's.
 */
const SHIPYARD = { group: 939, options: 17 }, FACILITIES = { pandemonium: { step: /^build the cargo hold\b/i, name: "Cargo Hold", row: 8462 } };
async function buildFacility({ sdk, step }) {
    const wanted = FACILITIES[step?.quest];
    if (!wanted?.step.test(String(step.why ?? ""))) return null;
    for (let t = 0; t < 4 && !sdk.client.read.isInterfaceOpen?.(SHIPYARD.group); t++) await sdk.client.actions.waitForTicks(1);
    if (!sdk.client.read.isInterfaceOpen?.(SHIPYARD.group)) return null;
    sdk.client.write.localTrigger((SHIPYARD.group << 16) | SHIPYARD.options, -1, -1, 0, scriptArgs([wanted.row]));
    await sdk.client.actions.waitForTicks(6); // built behind a fade
    return wanted.name;
}
/** Every cat a guide's step asks for (`step.keep`) has to follow its owner: in the bag it does not count. */
const catOut = ({ sdk, step }) => (step.keep ?? []).some(k => CAT.test(k)) ? letOut(sdk) : Promise.resolve(null);
/**
 * The Slug Menace's torn page (460, its buttons 462): each piece the right way round (flip and rotation 1), the second and third laid on the
 * first (Quest Helper's PuzzleStep: the same x, y 1 less and 2 more). A button works every selected piece, so one is selected at a time;
 * a move is 5. Null when it is not open.
 */
const PAGE = { group: 460, buttons: 462, whole: 875, first: 876, selected: [12155, 12157, 12159], boxes: 13, box: 2, down: [0, -1, 2] };
const PAGE_CLICKS = 200;
async function pastePage({ sdk }) {
    const open = () => (sdk.client.read.getInterfaces?.() ?? []).some(i => i.groupId === PAGE.group);
    if (!open()) return null;
    const whole = () => sdk.client.read.getVarp(PAGE.whole) === 1;
    const piece = i => { const [x, y, flip, turn] = [0, 1, 2, 3].map(n => sdk.client.read.getVarp(PAGE.first + 4 * i + n) ?? 0); return { x, y, flip, turn }; };
    const button = i => {
        const it = piece(i), to = piece(0);
        if (it.flip !== 1) return 8;
        if (it.turn !== 1) return 3;
        const x = to.x - it.x, y = i ? to.y + PAGE.down[i] - it.y : 0;
        return Math.abs(x) > 2 ? (x > 0 ? 5 : 6) : Math.abs(y) > 2 ? (y > 0 ? 7 : 4) : null;
    };
    for (let n = 0; n < PAGE_CLICKS && open() && !whole(); n++) {
        const i = [0, 1, 2].find(k => button(k) !== null);
        if (i === undefined) break;
        const box = PAGE.selected.findIndex((v, k) => ((sdk.client.read.getVarbit(v) ?? 0) === 1) !== (k === i));
        sdk.client.write.clickComponentWithOption((PAGE.buttons << 16) | (box >= 0 ? PAGE.boxes + box : button(i)), 1, box >= 0 ? PAGE.box : -1, -1);
        await sdk.client.actions.waitForTicks(1);
    }
    return whole() ? { success: true, message: "pasted the page together" } : { success: false, message: "the page's pieces do not fit" };
}
/**
 * The lock of pins (interface 811: The Final Dawn's chest, Fallen From Grace), open: each guess the one left that tells most, by what the
 * window's own script says of the last (per pin: 2 right, 1 right in another place, 0 neither). Null when none is open.
 */
const PINS = { group: 811, script: 6994, slots: 6, faces: 6, most: 30, wait: 6 };
function pinMarks(guess, code) {
    const left = [0, 0, 0, 0, 0, 0], out = guess.map((g, i) => { if (g === code[i]) return 2; left[code[i]]++; return 0; });
    return out.reduce((t, m, i) => t + (m === 2 ? 2 : left[guess[i]] > 0 ? (left[guess[i]]--, 1) : 0) * 3 ** i, 0);
}
async function pickPins({ sdk }) {
    const open = () => sdk.client.read.isInterfaceOpen?.(PINS.group) === true;
    if (!open() || !sdk.client.write?.countDialog) return null;
    const told = () => (sdk.client.read.getWidgetScripts?.() ?? []).filter(s => s.scriptId === PINS.script).at(-1)?.args.slice(6).map(Number) ?? null;
    const digits = n => Array.from({ length: PINS.slots }, (_, i) => Math.floor(n / PINS.faces ** i) % PINS.faces);
    let state = told();
    if (!state) return null;
    let codes = Array.from({ length: PINS.faces ** state[0] }, (_, n) => n), seen = 0;
    for (let n = 0; n < PINS.most; n++) {
        const [, attempt, last, marks] = state;
        if (attempt > seen) { const g = digits(last); codes = codes.filter(c => pinMarks(g, digits(c)) === marks); seen = attempt; }
        if (!codes.length) return { success: false, message: "no combination fits what the lock says" };
        // Of some that may be it, the one whose answers would part the rest the most.
        const every = Math.max(1, Math.floor(codes.length / 40)), rest = codes.filter((_, i) => i % Math.max(1, Math.floor(codes.length / 400)) === 0).map(digits);
        const best = codes.filter((_, i) => i % every === 0).map(c => ({ c, parts: new Set(rest.map(r => pinMarks(digits(c), r))).size })).reduce((a, b) => (b.parts > a.parts ? b : a)).c;
        sdk.client.write.countDialog(best);
        await sdk.client.actions.waitForTicks(2);
        for (let t = 0; t < PINS.wait && (!open() || (told()?.[1] ?? 0) === attempt); t++) await sdk.client.actions.waitForTicks(1);
        if (!open()) return { success: true, message: "picked the lock in " + (n + 1) + " guesses" };
        state = told();
        if (state[1] === attempt) return { success: false, message: "the lock takes no guess" };
    }
    return { success: false, message: "the lock stays shut" };
}
/** What it is doing, for a danger that is only near (Danger.looming): a quest's talk is short and had in no other place, so it stays for it
 *  as for any talk, with food and until it is attacked. */
const watchedAs = step => (step?.do === "qh-npc" && /^talk-to$/i.test(step.option ?? "") ? "talk" : step?.do);

module.exports = {
    chooseOption, answerFor, listener, SAME_LINE_MOST, askedFor, askedList, askedCount, askedNames, tellsPortions, portionFor, readScene,
    huntElsewhere, huntNamed, workAt, eachOnce, otherThan, offerings, TRIALS_MOST, trialOrder, cureFirst, clickAndTalk, giveEach, openBook,
    fireGone, resync, orNearer, glimpse, sayNumber, playDice, pressButton, pickRow, fromLocker, lineUp, midTalk, pastThem, TALK_QUIET,
    talkQuiet, handOver, fromMenu, holdFire, buildOn, callUp, buttonOf, listBeside, toFire, toldNoRoom, saidNoRoom, HELPER_TTL, helperDue,
    toSomebody, sceneQuiet, sceneQuietAfter, forge, pickPiece, onceAgreed, talismanHunt, talismansHunt, nextSheep, thingGotAway, sows,
    weedFirst, barsArms, undress, freeHands, toThem, toShelf, answerRow, takeBack, typeWords, waterTree, golemOpen, powerGolem, ownOption,
    askRound, lightUp, buildFacility, catOut, pastePage, pickPins, watchedAs,
};
