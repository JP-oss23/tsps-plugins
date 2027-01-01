"use strict";

// The words of a quest step, read as a player reads them: what to do (the verb), with which items, on whom or what. Quest Helper gives
// most steps a target; the rest (680 of its 9,974, counted 2026-12-22) are words, the items they need and what is highlighted.
// Pure: no SDK. A click is only named when the thing the words name is there and offers what they ask; otherwise null, never a guess.

const lower = s => String(s ?? "").toLowerCase();
const plain = s => " " + lower(s).replace(/<[^>]*>/g, "").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim() + " ";

const TAKE = /^(?:pick up|pickup|pick|take|grab|collect|retrieve|obtain|steal)\b/;
const COMBINE = /^(?:use|add|put|place|combine|mix|join|attach|pour|dye|light|grind|cut|crush|string|fill|soak|empty|insert|apply|rub|make|create|craft|assemble|tie|wrap|dip|carve|chisel|slice)\b/;
const WATCH = /^(?:watch|(?:you (?:now )?(?:need|have) to )?wait|let(?!\b.*\bknow\b)|finish the cutscene|allow)\b/;
const FIGHT = /\b(?:kill|defeat|slay|attack|fight)\b/;
const BUY = /\b(?:buy|purchase)\b/;
// The verb a step opens with, and the inventory options that carry it out, in the order a player looks for them.
const ITEM_VERBS = { bury: ["bury"], recite: ["recite", "recite-prayer"],
    read: ["read", "open", "look-at", "view", "study", "inspect", "check"], inspect: ["inspect", "examine", "look-at", "look at", "check", "study", "read", "view"], study: ["study", "read", "inspect", "look-at"],
    check: ["check", "inspect", "look-at", "read"], search: ["search", "open", "inspect", "look-in"], view: ["view", "look-at", "read"],
    open: ["open", "read", "unlock", "search"], drink: ["drink", "quaff", "drain"], eat: ["eat"], empty: ["empty", "empty-out"],
    equip: ["wear", "wield", "equip"], wear: ["wear", "wield", "equip"], wield: ["wield", "wear", "equip"], rub: ["rub"], dig: ["dig"],
    swing: ["swing", "spin"], play: ["play", "blow"], blow: ["blow", "play"], ring: ["ring"], activate: ["activate", "commune", "operate", "rub"],
    destroy: ["destroy", "break"], break: ["break", "destroy"], drop: ["drop"], release: ["release"], light: ["light"], wind: ["wind"], click: [],
};
const VERB_RE = new RegExp("^(?:right click |right-click )?(" + Object.keys(ITEM_VERBS).join("|") + ")\\b");
// Never the option clicked when the words did not ask for it.
const LOSES = /^(drop|destroy|release|use|examine|empty)$/i;

/** The step's sentences, each lower-case and trimmed; the first says what to do now. */
const sentences = text => lower(String(text ?? "").replace(/<[^>]*>/g, "")).split(/(?<=[.!?])\s+|\n/).map(s => s.trim()).filter(Boolean);

/** A sentence, then what follows each "and" that opens with a verb of its own ("Go through the door and pick up the red cog"). */
const clauses = sentence => [sentence, ...sentence.split(/,? and (?:then )?(?=(?:pick up|take|grab|collect|search|talk to|speak to|open|kill)\b)/).slice(1)];

/** Whether the words send the player to find something and then read it ("Search the bookcase for a book, then read it."). */
const thenRead = text => /\w.*\b(?:then|and) read (?:it|them|the)\b/i.test(sentences(text)[0] ?? "");

/** "..., then use the magnet on the mouse which emerges" -> { item: "magnet", on: "mouse" }: the second half of a step, else null. */
function thenUse(text) {
    const m = /\bthen use (?:the |your |an? )?(.+?) on (?:the |an? )?(.+?)(?: (?:which|that|who|when|in|to)\b.*)?[.!]?$/i.exec(sentences(text)[0] ?? "");
    return m ? { item: m[1], on: m[2] } : null;
}

/** "Use a tinderbox on the strange object then use it on the nearby pipe" -> { item: "tinderbox", on: "strange object" }: what is done in the bag first, else null. */
function readyFirst(text) {
    const m = /\buse (?:the |your |an? )?(.+?) on (?:the |your |an? )?(.+?),? (?:and )?then use it on\b/i.exec(sentences(text)[0] ?? "");
    return m ? { item: m[1], on: m[2] } : null;
}

/** The word a letter lock is set to: "the solution 'KURT'", "The password is 'KURT'". Null when the words give none. */
const lockWord = text => /\b(?:solution|combination|code|password)\b[^'"]*['"]([A-Z]{3,8})['"]/.exec(String(text ?? ""))?.[1] ?? /\bcombination lock with solution ([A-Z]{3,8})\b/.exec(String(text ?? ""))?.[1] ?? null;

/** "Cast the Telekinetic Grab spell on the ancestral key on the table.", "Take the Right boot from outside his window ... using Telekinetic Grab." -> { spell, on }, else null. */
function castOn(text) {
    const by = /^(?:take|grab|get|pick up) the (.+?)(?: (?:from|on|in|at|when|by)\b.*)? (?:using|with) (?:the )?(telekinetic grab)\b/i.exec(String(text ?? "").replace(/<[^>]*>/g, ""));
    if (by) return { spell: "Telekinetic Grab", on: by[1] };
    const grab = /^telegrab (?:the |an? )?(.+?)[.!]?$/i.exec(String(text ?? "").replace(/<[^>]*>/g, "").split(/(?<=[.!?])\s+/)[0]);
    if (grab) return { spell: "Telekinetic Grab", on: grab[1] };
    const m = /^cast (?:one of )?(?:the )?(.+?)(?: spells?)? on (?:the |an? )?(.+?)(?: (?:on|in|at|from|to) .*)?[.!]?$/i.exec(String(text ?? "").replace(/<[^>]*>/g, "").split(/(?<=[.!?])\s+/)[0]);
    return m ? { spell: m[1], on: m[2] } : null;
}

/** Who carries a player there, when the words say: "You can travel to him by talking to Veos in Port Sarim." -> { npc, town }, else null. */
function carrier(text) {
    const m = /\btravel(?: (?:there|to [\w' ]+?))? by (?:talking|speaking) to ([A-Z][\w']*(?: [A-Z][\w']*)*) in ([A-Z][\w']*(?: [A-Z][\w']*)*)/.exec(String(text ?? ""));
    return m ? { npc: m[1], town: m[2] } : null;
}

/** Where the words name `name`: the index of the whole name, or of its last telling word (4+ letters, a plural either way), else -1. */
function mention(text, name) {
    const words = plain(text), full = plain(name).trim();
    if (!full) return -1;
    const at = w => { for (const form of [w, w + "s", w + "es", w.replace(/s$/, "")]) { const i = words.indexOf(" " + form + " "); if (i >= 0 && form) return i; } return -1; };
    const whole = at(full);
    if (whole >= 0) return whole;
    const parts = full.split(" ").filter(w => w.length >= 3 && !/^(the|and|for|any|with|unf)$/.test(w));
    const found = parts.map(at).filter(i => i >= 0);
    return found.length ? Math.min(...found) : -1;
}

/** The longest of `names` (lower case) the words have in full, or null: who a step means when it gives no place. */
function namedIn(text, names = []) {
    const words = plain(text);
    return names.filter(n => n && words.includes(plain(n))).sort((a, b) => b.length - a.length)[0] ?? null;
}

/** "... you can retrieve it from the Lady of the Lake in Taverley for 500 coins.": who hands a lost item out again (lower case), or null. */
const givenBackBy = text => /\byou can retrieve it from ([a-z][a-z' ]*?)(?: (?:in|at|on|for|near) [^.]*)?\./i.exec(String(text ?? ""))?.[1].toLowerCase() ?? null;

/** The item verb the step opens with ("Right-click study ..." is study), or null. */
const itemVerb = text => VERB_RE.exec(sentences(text)[0] ?? "")?.[1] ?? null;

/** Whether the words' first sentence tells the player to pick `name` up: the verb (or "... and pick up"), then the item before any "with", "from" or "to". */
function takes(text, name) {
    const first = sentences(text)[0] ?? "";
    const m = TAKE.exec(first) ?? /\band pick up\b/.exec(first);
    if (!m) return false;
    const what = first.slice(m.index + m[0].length).split(/\b(?:with|from|to|in|on|near|by|using|and use)\b/)[0];
    return mention(what, name) >= 0;
}

/** Whether the words say to search something for `name` ("Search the repair locker for 4 ropes", "for repair items", "until you have 20 ice arrows"): it is in there. */
function searchedFor(text, name) {
    const what = /^(?:search|open|check|loot) .*? (?:for|until you have) (.+)/.exec(sentences(text)[0] ?? "")?.[1];
    return Boolean(what) && (/\bitems\b/.test(what) || mention(what, name) >= 0);
}

/** Whether the words say to ask somebody for `name` ("Ask Ivan Strom for a pickaxe"): they hand it over. */
function askedFor(text, name) {
    const what = /^ask .*? for (.+)/i.exec(sentences(text)[0] ?? "")?.[1];
    return Boolean(what) && mention(what, name) >= 0;
}

/** "While looking north, use the hammer on ...": the way to look (`LOOK`), and the words after it. */
const LOOK = /^while (?:looking|facing) (north|south|east|west), */i;
const afterLook = text => String(text ?? "").replace(LOOK, "");

/** The empty thing the words fill to make `name` ("Fill the bucket with water ...": the bucket of a Bucket of water), or null. */
function fills(text, name) {
    const m = /^fill (?:up )?(?:the |your |an? )?(?:empty )?([a-z]+?)s?(?: with ([a-z]+))?\b/.exec(sentences(text)[0] ?? "");
    const full = m && /^(\S+) of (.+)$/.exec(lower(name));
    return full && full[1] === m[1] && (!m[2] || full[2].split(" ").includes(m[2])) ? m[1] : null;
}

/** What the words say to wait for the coming of ("..., and wait for a chompy to come"), or null. */
const waitsFor = text => /\bwait for (?:an? |the )?([a-z]+)(?: [a-z]+)? to (?:come|appear|arrive|show up)\b/.exec(lower(String(text ?? "")))?.[1] ?? null;

/** What is moved to turn something back ("move the mirror to reflect the knives the murderer throws"), else null. */
const reflects = text => /\b(?:move|push|turn) the ([a-z]+) to reflect\b/.exec(lower(String(text ?? "")))?.[1] ?? null;

// Its weapons and armour are to be put away (the monks search whoever boards for Entrana).
const DISARM = /\b(?:bank|deposit|store) (?:all |any )?(?:of )?(?:your )?(?:weapons|armou?r|combat (?:gear|equipment))\b/i;
// Something worn is to come off: said as an order, not as what may happen ("It is safe to unequip ...", "he'll unequip your weapon").
const TAKE_OFF = /(?:^|[.,;] ?|\band )(?:unequip|take off|remove) (?:all |any |the |your |of )*(.+?)(?=[.,;]|$| and (?!weapons?\b|armou?r\b|shield\b)[a-z]| to )/i;
// An animal carried in the shield's or weapon's place is let go by taking it off (Recruitment Drive's chicken).
const BARE = /\b(?:and|with|wearing) no (weapons?)\/shields?\b/i; // "... a desert robe, and no weapon/shield." (A Tail of Two Cats)
const LET_GO = /^drop (?:the )?(\w+)\b.*\bequipped items\b/i;
// Hopespear's Will: whatever else is worn when the priest is struck, or strikes, breaks the ritual, a cape and other jewellery too.
const UNARMED = /\bwithout using weapons, armou?r\b|\bunequip all weapons and armou?r \(/i, RITUAL_WEAR = /^(?:ghostspeak amulet|ring of (?:visibility|shadows))\b/i;
const WITHOUT = /\bwith (?:your |the )?(.+?) unequipped\b/i;
const JEWELLERY = new Set([2, 12, 13]), ARMS = new Set([3, 5]); // amulet, ring, ammunition; weapon and shield
/**
 * What it wears that the words say to take off ("UNEQUIP ALL COMBAT GEAR and enter the camp", "Unequip cape and weapons", "Take off your
 * jester outfit"), but for what the step asks for (`keep`).
 */
function takesOff(text, worn = [], keep = []) {
    if (UNARMED.test(String(text ?? ""))) return worn.filter(i => i?.id > 0 && !RITUAL_WEAR.test(i.name ?? ""));
    const what = lower(TAKE_OFF.exec(String(text ?? ""))?.[1] ?? WITHOUT.exec(String(text ?? ""))?.[1] ?? LET_GO.exec(String(text ?? ""))?.[1] ?? BARE.exec(String(text ?? ""))?.[1] ?? "");
    if (!what) return [];
    const all = /\b(?:combat (?:gear|equipment)|gear|equipment|armou?r|items)$/.test(what);
    return worn.filter(i => i?.id > 0 && !keep.includes(i.name) && (all ? !JEWELLERY.has(i.slot)
        : (/\bcape\b/.test(what) && i.slot === 1) || (/\bweapons?\b/.test(what) && ARMS.has(i.slot))
            || (/\b(?:clothes|outfit|costume|robes)$/.test(what) ? (" " + lower(i.name)).includes(" " + what.split(" ")[0]) : lower(i.name).includes(what))));
}
/** Whom a step that is no kill itself starts a fight with ("Open the bull pen gate ... to fight the Bull (level 30)"): { name, level }, or null. */
const startsFight = text => {
    const m = /^(?!kill|fight|defeat|attack).*\bto (?:fight|kill|defeat) (?:the |an? )?([^.(]+?) \(level (\d+)\)/i.exec(String(text ?? ""))
        ?? /\bto fight the monsters\b[^.]*\bstarting with (?:the |an? )?([^.(]+?) \(level (\d+)\)/i.exec(String(text ?? ""));
    return m ? { name: m[1], level: Number(m[2]) } : null;
};
/** Whom a step has it kill now ("Kill the Ogre", "Talk to Sammy, then fight the ogre"), with the level its words or the guide's list of the quest's fights (`combat`) give: { name, level }, or null. */
const killsNow = (text, combat = []) => {
    const m = /(?:^|\bthen )(?:kill|fight|defeat|attack) (?:the |an? )?([^.,(]+?)(?: \(level (\d+)\)| (?:with|using|in|on|by|to|for|and|until)\b|[.,(]|$)/i.exec(String(text ?? ""));
    if (!m) return null;
    if (m[2]) return { name: m[1], level: Number(m[2]) };
    const listed = combat.map(c => /\(optional\)/i.test(c) || /^able to\b/i.test(c) ? null : /^([^(]+?) \(level (\d+)/i.exec(c)).find(l => l && (" " + lower(l[1])).endsWith(" " + lower(m[1])));
    return listed ? { name: listed[1], level: Number(listed[2]) } : null;
};
/**
 * Whether the words warn of a fight on the way ("Be prepared for ice giants and ice warriors to attack you"), or have a quest with fights
 * (`combat`: the guide's list of them) go on without weapons or armour: food is packed first. So for a way in with what is killed there and its
 * level ("Enter the mine ... and kill the Headless Beast (level 82)").
 */
// The Underground Pass drops who crosses it on spikes, and has no bank.
// Icthlarin's Little Helper: mummies and traps in Klenter's pyramid, no bank in Sophanem, and the cat it needs runs off when its owner dies.
const SPIKES = /\bkoftik outside\b|\benter the underground pass\b|\btalk to the wanderer (?:west|again)\b|\benter sophanem\b|\benter the pyramid in the south of sophanem\b/i;
// "Enter the cave there. Bring combat gear." (never "bank all combat gear"), "Speak to the Kendal, then kill him."
const GEARED = /\b(?:bring|stock up on|some|your) combat gear\b|\bthen kill (?:him|her|it|them)\b/i;
// `recommended`: what the step's panel recommends beside its requirements; food among it is for a fight.
const fightAhead = (text, combat = [], recommended = []) => recommended.some(r => /^(?:good |some |decent |high-healing )?food$/i.test(String(r?.name ?? "").trim())) || SPIKES.test(String(text ?? "")) || /\band (?:kill|fight|defeat) [^.]*\(level \d+\)/i.test(String(text ?? "")) || /\bprepare to (?:fight|kill|defeat)\b/i.test(String(text ?? "")) || GEARED.test(String(text ?? "")) || /\bbe (?:prepared|ready) (?:to (?:fight|kill|tank)\b|for\b|(?:in|with) [^.]*\b(?:armou?r|weapons?|food)\b)/i.test(String(text ?? "")) || (combat.length > 0 && DISARM.test(String(text ?? "")));

/** What a monster is killed for ("Kill a Monk of Zamorak for a golden key", "until one drops an axe"), or "". */
const KILLED_FOR = /^kill\b.*?\b(?:for|to get|drops?|and (?:take|pick up)(?= (?:his|her|its|their|the)\b)) (.+)/i;
const killedFor = text => sentences(text).map(s => KILLED_FOR.exec(s.trim())?.[1]).find(Boolean) ?? "";

/** How many more of them the bag needs when the words give a number to make or catch ("Inflate 3 toads"): 0 when they give none. */
const BAG_SLOTS = 28;
function stillToMake(text, bag = []) {
    const m = /^(?:inflate|catch|fill|make|collect|gather) (\d+) ([a-z ]+?)(?: (?:near|from|in|on|at|with|by|to|and)\b|[.,]|$)/i.exec(String(text ?? "").trim());
    const want = Number(m?.[1] ?? 0);
    if (!want || want > BAG_SLOTS) return 0;
    return Math.max(0, want - bag.filter(i => mention(m[2], i.name) >= 0).reduce((n, i) => n + (i.count ?? 1), 0));
}

/**
 * The items the step uses together, in the order the words name them. `groups`: [{ name, ids, highlighted }], one for each item
 * requirement. Every highlighted one counts (Quest Helper highlights what to click); short of two, the others the words name join.
 */
function together(text, groups = []) {
    const at = g => { const i = mention(sentences(text)[0], g.name); return i < 0 ? Infinity : i; };
    const lit = groups.filter(g => g.highlighted);
    const more = groups.filter(g => !g.highlighted).sort((a, b) => at(a) - at(b));
    const named = more.filter(g => at(g) < Infinity);
    const all = lit.length >= 2 ? lit : [...lit, ...(lit.length + named.length >= 2 ? named : more)].slice(0, 2);
    return all.length < 2 ? [] : [...all].sort((a, b) => at(a) - at(b)).map(({ name, ids }) => ({ name, ids }));
}

/**
 * What the words say goes into something else after a fight ("... kill 5 for intel. Put the intel into the folder Rat gave you."): the item
 * and what it goes into, or []. The words may call the item what its name does not; it is then the only other one the step needs.
 */
function putInto(text, groups = []) {
    const [, what, into] = sentences(text).slice(1).map(s => /^(?:put|place|add) (.+?) (?:in|into) (.+)/.exec(s)).find(Boolean) ?? [];
    const box = into ? groups.find(g => mention(into, g.name) >= 0) : null, rest = groups.filter(g => g !== box);
    const item = box ? rest.find(g => mention(what, g.name) >= 0) ?? (rest.length === 1 ? rest[0] : null) : null;
    return item ? [item, box].map(({ name, ids }) => ({ name, ids })) : [];
}

/** The inventory entries for a step's items, as pairs to use on each other: the first two, then each other two of them. */
function pairs(items = [], inventory = []) {
    const used = new Set();
    const slots = items.map(g => {
        const hit = inventory.find(i => !used.has(i.slot) && (g.ids?.includes(i.id) || (!g.ids?.length && lower(i.name) === lower(g.name))));
        if (hit) used.add(hit.slot);
        return hit ?? null;
    }).filter(Boolean);
    const out = [];
    for (let a = 0; a < slots.length; a++) for (let b = a + 1; b < slots.length; b++) out.push([slots[a], slots[b]]);
    return out;
}

/**
 * The click on an item in the bag for a qh-item step: `{ slot, id, name, option (1-based), label }`, or null. The item is one of the
 * step's ids, else the one its words name; the option is the verb's, else the item's first that loses nothing.
 */
function itemClick(step, inventory = [], optionsOf = i => i.options ?? []) {
    const text = step.why ?? step.helper?.text ?? "";
    const named = () => inventory.map(i => ({ i, at: mention(sentences(text)[0], i.name) })).filter(e => e.at >= 0).sort((a, b) => a.at - b.at)[0]?.i;
    const item = (step.ids?.length ? inventory.find(i => step.ids.includes(i.id)) : null) ?? (step.ids?.length ? null : named());
    if (!item) return null;
    const options = optionsOf(item) ?? [];
    const wanted = ITEM_VERBS[step.verb] ?? (step.verb ? [step.verb] : []);
    let at = -1;
    for (const w of wanted) { at = options.findIndex(o => lower(o) === w); if (at >= 0) break; }
    if (at < 0) at = options.findIndex(o => o && !LOSES.test(o));
    return at < 0 ? null : { slot: item.slot, id: item.id, name: item.name, option: at + 1, label: options[at] };
}

/** The carried items the words say to check ("check both the jugs": each jug, by its last word), those that offer Check. */
function checked(text, inventory = []) {
    const m = /^(?:please )?check (?:both |all )?(?:of )?(?:the |your )?([a-z][a-z' -]*?)(?= to | for | in | on |[.,]|$)/i.exec(sentences(text)[0] ?? "");
    const one = w => lower(w).split(" ").pop().replace(/s$/, "");
    return m ? inventory.filter(i => i?.name && one(i.name) === one(m[1]) && (i.options ?? []).some(o => /^check$/i.test(o ?? ""))) : [];
}

// The object option a step's words ask for, in the order a player reads them: "Enter the basement" is Climb-down or Enter on a trapdoor.
const VERBS = [
    [/^(enter|go (back )?down|climb (back )?down|descend)/, ["enter", "climb-down", "go-down", "open", "go-through", "pass", "use"]],
    [/^(climb (back )?up|go (back )?up|ascend|leave|exit)/, ["climb-up", "exit", "leave", "go-up", "climb", "use"]],
    [/^climb/, ["climb-up", "climb-down", "climb", "climb-over"]],
    [/^(search|check|look in)/, ["search", "investigate", "check"]],
    [/^(read|inspect|examine)/, ["read", "inspect", "investigate", "study"]],
    [/^drink/, ["drink"]],
    [/^open/, ["open", "search"]],
    [/^(pick|take|grab|collect)/, ["pick", "take", "pick-up", "collect"]],
    [/^(pray|bless|activate (the )?\w+ spellbook)/, ["pray", "pray-at"]], // the Astral altar offers Craft-rune first
    [/^step (out|through|into)\b/, ["step-through", "go-through", "exit", "leave", "enter", "climb-through", "open", "break"]], // King's Ransom's window
    [/^(cross|jump|squeeze|crawl)/, ["cross", "jump", "jump-over", "squeeze-through", "crawl-through", "climb-over"]],
    [/^(operate|pull|push|turn)/, ["operate", "pull", "push", "turn"]],
    [/^(right[- ]click )?use (?!.*\b(on|with)\b)/, ["use"]], // the thing itself ("use the winch bucket to send Ana up"), no item on it
];
/**
 * The option to click on an object with `options`, from the step's text: its verb's, else an option the words themselves contain
 * ("Board the rowboat": Board), else the first that is not Examine. `strict`: null instead of that last guess.
 */
function optionFor(text, options = [], { strict = false } = {}) {
    const words = lower(String(text ?? "").replace(/<[^>]*>/g, "")).trim();
    const offered = options.filter(Boolean).map(String);
    for (const [re, wanted] of VERBS) {
        if (!re.test(words)) continue;
        for (const w of wanted) { const hit = offered.find(o => lower(o) === w) ?? offered.find(o => lower(o).startsWith(w + " for ")); if (hit) return hit; }
    }
    // In quotes too ("Right-click 'Investigate' the stairs"); of two it names, the one it names first.
    const all = plain(String(text ?? "").replace(/(^|\s)'|'(?=[\s.,]|$)/g, "$1"));
    // An option of several words may have others between them in the text: "search the lever there for traps" is "Search for traps" (Temple of Ikov's lever).
    const saidAt = o => { const at = all.indexOf(plain(o)), apart = plain(o).split(" ").filter(Boolean).map(w => w.replace(/[^a-z0-9]/g, "\\$&")); return at >= 0 || apart.length < 2 ? at : all.search(new RegExp("\\b" + apart.join("\\b[^.,]{0,30}?\\b") + "\\b")); };
    const said = offered.filter(o => !/^(examine|use|walk here)$/i.test(o) && saidAt(o) >= 0).sort((a, b) => saidAt(a) - saidAt(b))[0];
    if (said || strict) return said ?? null;
    return offered.find(o => !/^examine$/i.test(o)) ?? null;
}

const SEED = /\b(?:seeds?|seedling|sapling|spores?)$/i; // what is planted goes in every try: Inspect plants nothing
/** Whether the item a step lights is used on its object: no option is asked for (an anvil's "Use" is no more than that item's use), and at every other try the object's own option has its turn. A key is for the lock: tried once the option it asks for did nothing. */
const usesOn = ({ asked = null, use = null, options = [], tries = 0 }) => Boolean((asked && !/^use$/i.test(asked) && tries % 2 && /\bkeys?\b/i.test(use?.name ?? "")) || (!asked || /^use$/i.test(asked)) && use && !(tries % 2 && !SEED.test(use.name ?? "") && options.some(o => o && !/^examine$/i.test(o))));

const weaponPairs = text => [...String(text ?? "").matchAll(/\b([a-z]+) - ([a-z]+)\b/gi)].map(m => [lower(m[1]), lower(m[2])]);
const says = (name, word) => lower(name).split(/\s+/).includes(word);

/**
 * A fight whose words pair weapons with creatures ("Sword - Unicorn Spear - Bear"): of the weapons it has (`held`, names), one whose
 * creature is in view, and the nearest of that creature: `{ item, npc }`, or null.
 */
function matchUp(text, held = [], seen = []) {
    for (const [weapon, creature] of weaponPairs(text)) {
        const item = held.find(n => says(n, weapon));
        const npc = item && seen.filter(n => says(n.name ?? "", creature)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0];
        if (npc) return { item, npc };
    }
    return null;
}
/** The nearest creature in view such words name, and the weapon for it: `{ weapon, npc }`, or null. */
function pairedWith(text, seen = []) {
    const fits = weaponPairs(text).flatMap(([weapon, creature]) => seen.filter(n => says(n.name ?? "", creature)).map(npc => ({ weapon, npc })));
    return fits.sort((a, b) => (a.npc.distance ?? 0) - (b.npc.distance ?? 0))[0] ?? null;
}
/**
 * "Use 1 earth, water and air rune on each of the 6 pillars. Afterwards, use the amulet on the statue": the held items its words name,
 * the thing alike they go on, and what follows: `{ items, on, then: { item, on, worn? } | null }` (`worn`: it wears that item now), or null when the words ask for no such round.
 */
function onEach(text, inv = [], worn = []) {
    const m = /\buse (.+?) on each of the (?:\d+ )?([a-z]+?)s?\b(?: in [^.]*)?(?:\.|$)(?:\s*(?:afterwards|then),? use (.+?) on (?:the )?([^.]+))?/i.exec(String(text ?? ""));
    if (!m) {
        // "study the monuments to find which has a key on it. Use the Golden Key on it": which one is not said, so each is tried.
        const which = /\b(?:study|search|check|inspect) the ([a-z]+?)s to find which\b[^.]*\.\s*use (?:the |your |an? )?(.+?) on it\b/i.exec(String(text ?? ""));
        const item = which && inv.find(i => lower(i.name) === lower(which[2]));
        return item ? { items: [item], on: lower(which[1]), then: null } : null;
    }
    // "earth, water and air rune": each word before the last is a kind of the last one.
    const words = lower(m[1]).split(/[^a-z']+/).filter(Boolean), kind = words.at(-1)?.replace(/s$/, "");
    const items = inv.filter((i, n) => { const [a, b] = lower(i.name).split(" "); return b === kind && words.includes(a) && inv.findIndex(o => o.name === i.name) === n; });
    const named = i => i?.name && lower(m[3]).includes(lower(i.name)), held = m[3] ? inv.find(named) : null, last = held ?? (m[3] ? worn.find(named) : null);
    return items.length ? { items, on: lower(m[2]), then: last ? { item: last, on: lower(m[4]).trim(), ...(held ? {} : { worn: true }) } : null } : null;
}
/** "Fill the Crucible with items & bars": the items to use on it, one of each kind the quest gave (`made`, names), never its own; or all those
 * it holds of a list ("use a onion, cabbage, potato, and pet rock on their stew"). */
const toLoad = (text, made = [], inv = []) => {
    const list = /\buse (?!either\b)([^.]+?) on /.exec(lower(text))?.[1].split(/,\s*(?:and\s+)?|\s+and\s+/).filter(Boolean) ?? [];
    if (list.length > 2 && !/\bor\b/.test(list.join(" "))) return inv.filter((i, n) => list.some(l => mention(l, i.name) >= 0) && inv.findIndex(o => o.name === i.name) === n);
    return /^fill\b.*\bwith (?:the )?items\b/i.test(String(text ?? "")) ? inv.filter((i, n) => made.includes(i.name) && inv.findIndex(o => o.name === i.name) === n) : [];
};

/**
 * A step done at any place of a kind ("at any furnace", "using a spinning wheel", "on a fire/range"): the kind, and which of the items it
 * needs (`groups`) go on it: those the words name, else all, the tools aside; `{ place, items }`, or null.
 */
const TOOLS = /\b(hammer|mould|gloves|needle|knife|chisel)\b/i;
function station(text, groups = []) {
    const place = /\b(?:at|on|to|using|with) (?:any|an?) (?:fire\/)?(spinning wheel|furnace|anvil|range)\b/.exec(lower(text))?.[1];
    const goes = place ? groups.filter(g => !TOOLS.test(g.name)) : [], said = goes.filter(g => mention(text, g.name) >= 0);
    const items = (said.length ? said : goes).map(g => ({ name: g.name, ids: g.ids }));
    return items.length ? { place, items } : null;
}

/** Whether the words have whoever it talks to fight it, and be killed ("When he attacks you, kill him"). */
/** The fairy ring codes a step is to dial in order ("to travel to A.I.R., D.L.R., D.J.Q. then A.J.S."): two or more; a single one is only the way there. */
const ringCodes = text => { const all = /fairy ring/i.test(String(text ?? "")) ? [...String(text).matchAll(/\b([A-D])\.([I-L])\.([P-S])\b/g)].map(m => m[1] + m[2] + m[3]) : []; return all.length > 1 || /^(?:travel|go) to [A-D]\.[I-L]\.[P-S]\.? (?:with|using|via) (?:a|the) fairy ring\b/i.test(String(text ?? "").trim()) ? all : []; };
/** The protection prayer a guide names for its fight ("Protect from melee and reactivate prayer after she special attacks."), as the client names it. */
const PRAYS = { melee: "Protect from Melee", magic: "Protect from Magic", mage: "Protect from Magic", range: "Protect from Missiles", ranged: "Protect from Missiles", missiles: "Protect from Missiles" };
const praysFor = text => PRAYS[/\bprotect from (melee|magic|mage|ranged?|missiles)\b/i.exec(String(text ?? ""))?.[1].toLowerCase()] ?? null;
/** Whether the words want that prayer on beforehand, for what comes then ("Put on Protect from Melee, then talk to the Boneguard."). */
const praysFirst = text => /\b(?:put|turn|switch) on protect from\b|\b(?:put|turn|switch|with) protect from \w+ on\b/i.test(String(text ?? ""));
/** Whether the words forbid protection prayers: the one it fights strikes harder through them. */
const praysNone = text => /\bdo not use (?:any )?(?:overhead )?(?:protection )?prayers\b/i.test(String(text ?? ""));
const fightsAfter = text => /\b(?:when|once|if|after) (?:he|she|it|they) attacks? you, (?:kill|defeat) (?:him|her|it|them)\b/i.test(String(text ?? ""));

/** Whether a machine is worked, or something heated or cooled, to a mark on a heat bar: it goes on by itself, and another click spoils it. */
const byHeat = text => /\b(?:heat (?:bar|range|section)|max heat)\b/i.test(String(text ?? ""));

/** What the words say to answer one after the other ("Say the following in order: Gabindo, Aber, ..."), lower case. */
const inOrder = text => (/\b(?:say|answer|choose|pick)\b[^.:]*\bin (?:this |the following )?order: ?([^.]+)/i.exec(String(text ?? ""))?.[1] ?? "").replace(/\s+(?:If|Then|Once|When)\b[\s\S]*$/, "").split(/,\s*(?:and\s+)?|\s+and\s+/).map(w => lower(w).trim()).filter(Boolean);

/** The second click on the same object that the words ask for after `did` ("search the lever for traps, then pull it"), or null. */
function thenOption(text, options = [], did = null) {
    const rest = /^[\s\S]*\bthen ([\s\S]+)$/i.exec(String(text ?? ""))?.[1]; // the last "then": "Go in, then search the lever, then pull it"
    const next = did && rest ? optionFor(rest, options, { strict: true }) : null;
    return next && lower(next) !== lower(did) ? next : null;
}

const asks = (first, options) => {
    // "Go to the tower near gold mine": where to go is no order. What it does there comes after ("... and climb up the staircase").
    const place = /^(?:go|head|walk|run) to\b/.exec(first);
    if (place) {
        const then = /(?:\b(?:and|then|to|by|with)\b|,)\s*(.+)$/.exec(first.slice(place[0].length));
        return then ? asks(then[1], options) : null;
    }
    if (/^(?:talk|speak|chat|return|report)\b/.test(first)) return options.find(o => /^talk/i.test(o)) ?? null;
    if (FIGHT.test(first)) return options.find(o => /^attack$/i.test(o)) ?? null;
    return optionFor(first, options, { strict: true });
};

/**
 * For a step with words and no target: who, what or which item on the ground the words name among what is in view, by the option they
 * ask for. `{ on: "npc" | "loc" | "ground", target, option }`, or null when nothing named is there or none offers it.
 */
const SIDES = [["left", "right"], ["right", "left"]], hasWord = (s, w) => new RegExp("\\b" + w + "\\b", "i").test(s);
/** A name of the other side than the words ("the Left boot", a Right boot). */
const otherSide = (words, name) => SIDES.some(([said, not]) => hasWord(words, said) && !hasWord(words, not) && hasWord(name, not) && !hasWord(name, said));
function inView(text, { npcs = [], locs = [], ground = [] } = {}) {
    for (const first of sentences(text).flatMap(clauses)) {
        const best = (list, on) => list.filter(e => e?.name).map(target => {
            const full = plain(first).indexOf(plain(target.name));
            return { on, target, full: full >= 0, at: mention(first, target.name) };
        }).filter(e => e.at >= 0 && !otherSide(first, e.target.name));
        const near = (a, b) => Number(b.full) - Number(a.full) || a.at - b.at || (a.target.distance ?? 0) - (b.target.distance ?? 0);
        if (TAKE.test(first)) {
            const item = best(ground, "ground").sort(near)[0];
            if (item) return { on: "ground", target: item.target, option: null };
        }
        const hit = [...best(npcs, "npc"), ...best(locs, "loc")].map(e => ({ ...e, option: asks(first, (e.target.options ?? []).filter(Boolean)) }))
            .filter(e => e.option).sort(near)[0];
        if (hit) return { on: hit.on, target: hit.target, option: hit.option };
    }
    return null;
}

/** How many of a shop's item the words say to buy ("buy 8 jugs of vinegar": 8; no number: 1), 0 when they do not name it. */
function toBuy(text, name) {
    const each = plain(name).trim().split(" ").filter(Boolean).map(w => w.replace(/[^\w']/g, ".") + "(?:s|es)?").join(" ");
    const found = each && new RegExp("(?:(\\d+) )?\\b" + each + " (?!of )").exec(plain(text));
    return found ? Number(found[1] ?? 1) : 0;
}

/** Whether the words want a talk before the shop ("Talk to Fortunato ..., and then buy"). */
const talkFirst = text => /^talk to\b.*\bthen (?:buy|purchase)\b/.test(lower(text).trim());

/** Who the words want out of the room before the click ("You'll need Sir Vyvin to be in the other room"), else null. */
const absent = text => /\bneed (.+?) to be in (?:the other|another) room\b/.exec(lower(text))?.[1] ?? null;

/** Who the words ask to locate ("... to locate Bob the Cat"): the name, longest first, lower case, or null. */
function locates(text) {
    const words = /\b(?:locate|look for|find) (?:the )?([A-Z][\w']*(?: [\w']+){0,2})/.exec(String(text ?? ""))?.[1]?.toLowerCase().split(" ");
    return words ? words.map((_, n) => words.slice(0, words.length - n).join(" ")) : null;
}
/** "Buy 3 beers from the bartender and use them on Drunken Ali": how many are used on them, else 0. */
const givenTimes = text => Number(/^(?:buy|get|take|bring) (\d+) [^.]*? and (?:then )?use (?:it|them) on\b/i.exec(String(text ?? "").trim())?.[1] ?? 0);

/** The thing in the bag a fight's words want it won with ("Kill the Black Knight Titan with Excalibur"), if it can be wielded; or null. */
const fightsWith = (text, bag = []) => bag.find(i => (i?.options ?? []).some(o => /^wield$/i.test(o ?? ""))
    && lower(text).replace(/[^a-z0-9' ]+/g, " ").includes(" with " + lower(i.name).replace(/[^a-z0-9' ]+/g, " "))) ?? null;

/** "Use a sapphire on the carved rock. If you have already, search it instead.": the verb of the other click. */
const OR_ELSE = /\bif you (?:already have|have already), (\w+) (?:it|them|the \w+) instead\b/i;
module.exports = { OR_ELSE, UNARMED, ringCodes, praysFor, praysFirst, praysNone, SEED, startsFight, killsNow, fightsWith, givenBackBy, givenTimes, checked, locates, LOOK, afterLook, searchedFor, askedFor, putInto, readyFirst, byHeat, inOrder, fightsAfter, station, DISARM, ARMS, takesOff, fightAhead, reflects, waitsFor, killedFor, onEach, matchUp, pairedWith, toLoad, usesOn, thenOption, stillToMake, toBuy, talkFirst, lockWord, castOn, carrier, absent, namedIn, VERBS, optionFor, TAKE, COMBINE, WATCH, FIGHT, BUY, ITEM_VERBS, LOSES, sentences, mention, itemVerb, takes, fills, together, pairs, itemClick, inView, thenRead, thenUse };
