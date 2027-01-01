"use strict";

// What every part of questing uses: small reads, limits and the tables of quests a character plays for itself.
const { bagItems } = require("./Bag.LivingPlayer");
const Words = require("./Words.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");

const lower = s => String(s ?? "").toLowerCase();
const QUESTS = {
    cooks_assistant: {
        name: "Cook's Assistant",
        key: "quests/cooks-assistant", // the catalogue entry this plays (Choices: a playable quest)
        talk: { npc: "Cook", at: { x: 3208, y: 3214, z: 0 }, prefer: ["what's wrong", "i'll get right on it", "yes", "i've got", "i have"] },
        needs: ["Egg", "Bucket of milk", "Pot of flour"],
    },
    // Sheep Shearer (Wiki; TSPS SheepShearer.Quest.js): Fred the Farmer starts it and hands over shears to anyone without; shear his
    // sheep, spin the wool into balls on the Lumbridge Castle wheel (first floor), give him 20 (he takes part loads too).
    sheep_shearer: {
        name: "Sheep Shearer",
        key: "quests/sheep-shearer",
        talk: { npc: "Fred the Farmer", at: { x: 3189, y: 3273, z: 0 }, prefer: ["i'm looking for a quest", "i need to talk to you about shearing", "yes.", "yeah, i think so", "yes, i know how to spin wool", "give 'em here"] },
        needs: ["Ball of wool"],
        wool: 20,
    },
    // Doric's Quest (Wiki; TSPS DoricsQuest.Quest.js): Doric, north of Falador, starts it and hands a bronze pickaxe over; bring him
    // 6 clay, 4 copper ore and 2 iron ore (iron needs Mining 15). Options from TSPS's dialogue table (Doric's Quest, starting-off).
    dorics_quest: {
        name: "Doric's Quest",
        key: "quests/dorics-quest",
        talk: { npc: "Doric", at: { x: 2951, y: 3450, z: 0 }, prefer: ["i wanted to use your anvils", "yes, i will get you materials", "certainly, i'll be right back", "yes."] },
        needs: ["Clay", "Copper ore", "Iron ore"],
        materials: [{ item: "Clay", ore: "clay", amount: 6, id: 434 }, { item: "Copper ore", ore: "copper", amount: 4, id: 436 }, { item: "Iron ore", ore: "iron", amount: 2, id: 440, mining: 15 }],
    },
    // Rune Mysteries (Wiki; TSPS RuneMysteries.Quest.js): Duke Horacio (Lumbridge Castle, first floor) gives an air talisman for Sedridor
    // (Wizards' Tower basement), who gives a research package for Aubury (Varrock rune shop), who gives notes back to Sedridor. Where it
    // is comes from what it carries; with nothing (Aubury still reading the package) from what it carried before (`held`). Tiles from
    // TSPS's own quest bot (Quests.BotScripts.js); options from its dialogue table. Never the essence-mine teleport or Aubury's shop.
    rune_mysteries: {
        name: "Rune Mysteries",
        key: "quests/rune-mysteries",
        talk: { npc: "Duke Horacio", at: { x: 3212, y: 3220, z: 1 }, prefer: ["have you any quests for me", "what did you want me to do again", "yes."] },
        // The planner has no way into the tower basement (probe, 2026-12-17: "no-route" from Draynor); a player walks to the tower's ladder
        // (3104,3162) and climbs down, then walks to him. Out again, the planner routes up the ladder itself.
        sedridor: { npc: "Archmage Sedridor", at: { x: 3103, y: 9571, z: 0 }, via: { ladder: { x: 3104, y: 3162, z: 0 }, option: "Climb-down", below: 9000 }, prefer: ["i'm looking for the head wizard", "okay, here you are", "go ahead", "yes, certainly", "i'd better get going", "thanks for the information"] },
        aubury: { npc: "Aubury", at: { x: 3253, y: 3402, z: 0 }, prefer: ["i've been sent here with a package", "anything useful in that package", "no thank you."] },
        needs: [],
        marks: ["Air talisman", "Research package", "Research notes"],
    },
    // Druidic Ritual (Wiki; TSPS DruidicRitual.Quest.js): Kaqemeex at the stone circle north of Taverley starts it and sends the player to
    // Sanfew in Taverley, who wants four raw meats (beef, rat, bear, chicken) each dipped in the Cauldron of Thunder in Taverley Dungeon;
    // Sanfew takes the enchanted meats and Kaqemeex finishes it (Herblore). The quest's own varp (80) is the stage the client was sent:
    // 1 started, 2 gathering the meats, 3 back to Kaqemeex. Where Kaqemeex, Sanfew, the cauldron and the monsters are is the map's
    // (`where`, `site`), and the fights are planned by Fighting with the monster's level and hitpoints from TSPS (`fight`).
    druidic_ritual: {
        name: "Druidic Ritual",
        key: "quests/druidic-ritual",
        talk: { npc: "Kaqemeex", prefer: ["in search of a quest", "yes."] },
        sanfew: { npc: "Sanfew", prefer: ["purify", "cauldron", "i'll do that", "yes."] },
        varp: 80,
        cauldron: "Cauldron of Thunder",
        // The enchanted meats as the game names them (items 522-525: Enchanted beef, rat, bear, chicken; seen live: "Enchanted rat
        // meat" never matched, so bots holding all four went on fighting for rat and bear meat, one to Entrana).
        meats: [
            { raw: "Raw beef", enchanted: "Enchanted beef", monsters: ["Cow"] },
            { raw: "Raw rat meat", enchanted: "Enchanted rat", monsters: ["Giant rat"] },
            { raw: "Raw bear meat", enchanted: "Enchanted bear", monsters: ["Black bear", "Grizzly bear"] },
            { raw: "Raw chicken", enchanted: "Enchanted chicken", monsters: ["Chicken"] },
        ],
        needs: ["Raw beef", "Raw rat meat", "Raw bear meat", "Raw chicken"],
        marks: ["Enchanted beef", "Enchanted rat", "Enchanted bear", "Enchanted chicken"],
    },
    // The Restless Ghost (TSPS RestlessGhost.Quest.js; its varp 107 is the stage the client is sent: 1 started, 2 amulet given, 3 the
    // ghost told it about the skull, 4 skull taken, 5 done). Guided live on 2026-12-18 (a new account, Ghosty, every link observed):
    // Father Aereck starts it; Father Urhney in the swamp shack (its door shut: open it) gives the Ghostspeak amulet; worn, the coffin
    // opened, the ghost rises and asks for its skull; the skull is on the altar in the Wizards' Tower basement (Search; a skeleton wakes,
    // so it leaves at once, up the ladder); searched with the skull, the open coffin takes it. The coffin and altar tiles are TSPS's own
    // (the plugin's coffin check; the altar is a varbit loc the map index does not list, seen in view at 3120,9566).
    restless_ghost: {
        name: "The Restless Ghost",
        key: "quests/the-restless-ghost",
        varp: 107,
        talk: { npc: "Father Aereck", prefer: ["i'm looking for a quest", "yes."] },
        urhney: { npc: "Father Urhney", prefer: ["father aereck sent me", "he's got a ghost haunting", "i've lost the amulet of ghostspeak"] },
        ghost: { npc: "Restless ghost", prefer: ["yep, now tell me what the problem is"] },
        coffin: { loc: "Coffin", at: { x: 3249, y: 3192, z: 0 } },
        altar: { loc: "Altar", at: { x: 3120, y: 9566, z: 0 }, via: { ladder: { x: 3104, y: 3162, z: 0 }, option: "Climb-down", below: 9000 } },
        amulet: "Ghostspeak amulet",
        skull: "Ghost's skull",
        needs: [],
        marks: ["Ghostspeak amulet", "Ghost's skull"],
    },
    // Romeo & Juliet (TSPS RomeoAndJuliet.Quest.js; its varp 144: 10 started, 20 Juliet's message carried, 30 delivered, 40 Father
    // Lawrence's plan, 50 the Cadava potion made, 60 Juliet drank it, 100 done). Guided live on 2026-12-18 (a new account, Rosaline,
    // every link observed; options as the game offered them): Romeo in Varrock Square; Juliet upstairs in the house west of Varrock,
    // behind two doors the walk planner stops at (she is a multi-NPC the map's NPC index does not list: her tile is where she was seen);
    // Romeo again; Father Lawrence in the north-east church; berries picked from a Cadava bush south-east of Varrock; the Apothecary
    // makes the potion; Juliet drinks it; Romeo ends it in a cutscene. "Ok, thanks." closes Romeo's menu, which otherwise repeats.
    romeo_and_juliet: {
        name: "Romeo & Juliet",
        key: "quests/romeo-juliet",
        varp: 144,
        talk: { npc: "Romeo", prefer: ["yes, i have seen her actually", "yes.", "ok, thanks."] },
        juliet: { npc: "Juliet", at: { x: 3159, y: 3426, z: 1 }, prefer: ["ok, thanks", "yes."] },
        lawrence: { npc: "Father Lawrence", prefer: ["ok, thanks"] },
        apothecary: { npc: "Apothecary", prefer: ["talk about something else", "talk about romeo & juliet"] },
        bush: { loc: "Cadava bush", option: "Pick-from", at: { x: 3270, y: 3369, z: 0 } },
        berries: "Cadava berries",
        potion: "Cadava potion",
        needs: [],
        marks: ["Message", "Cadava berries", "Cadava potion"],
    },
};
const PLACES = {
    dairyCow: "Dairy cow",
    wheat: { x: 3161, y: 3293, z: 0 },
    hopper: { x: 3166, y: 3307, z: 2 },
    flourBin: { x: 3166, y: 3306, z: 0 },
    // Fred's sheep field, beside his farmhouse; the spinning wheel on Lumbridge Castle's first floor (Fred: "The nearest Spinning Wheel
    // can be found on the first floor of Lumbridge Castle"). Approximate centres, confirmed by what is in view.
    sheepField: { x: 3201, y: 3268, z: 0 },
    spinningWheel: { x: 3209, y: 3213, z: 1 },
};
const ID = { Egg: 1944, Bucket: 1925, Pot: 1931, Shears: 1735, BronzePickaxe: 1265 };
/**
 * The next step of the first unfinished quest, or null when all are done. `has(name)`: carried; `getItem(name, id)`: the shared
 * tool step (spawn, shop or bank) for an item, or null; `milled`: the mill's bin has flour waiting (the game said so).
 */
function next({ quest: wanted = null, skip = () => false, done = () => false, has, count = n => (has(n) ? 1 : 0), getItem: getAny, stored = () => 0, milled = false, started = () => false,
    mining = 1, hasPickaxe = () => has("Bronze pickaxe"), mine = () => null, held = () => false,
    varp = () => 0, where = () => null, site = () => null, fight = () => null, worn = () => false }) {
    // The quest it chose (Choices), else the first it has not done.
    // A quest it learned it is too weak for (questCombat: an errand there killed it) waits until it is stronger.
    const quest = Object.entries(QUESTS).find(([id, q]) => id === wanted && !done(q.name) && !skip(id, q)) ?? Object.entries(QUESTS).find(([id, q]) => !done(q.name) && !skip(id, q));
    if (!quest) return null;
    const [id, q] = quest;
    const base = { quest: id, questName: q.name, skill: "questing" };
    // How an item is got (the plugin: the bank first, then spawns and shops), told which quest it is for.
    const getItem = (name, itemId) => getAny(name, itemId, base);
    const talk = { ...base, do: "talk", npc: q.talk.npc, at: q.talk.at, prefer: q.talk.prefer };
    if (id === "sheep_shearer") {
        const balls = count("Ball of wool"), wool = count("Wool");
        // Fred starts it only if his shears fit in the bag (TSPS SheepShearer.Quest.js: a full bag does not commit the start).
        if (!started(q.key) || balls >= q.wool) return has("Shears") || balls >= q.wool ? talk : { ...talk, room: 1 };
        if (wool + balls < q.wool) {
            // Fred hands shears out only as the quest starts; once started, a player without them buys a pair (a general store, 1 coin),
            // and with no coins earns them first (seen live: a bot, 2 coins, talked to Fred 34 times for shears he never gave).
            if (!has("Shears")) return getItem("Shears", ID.Shears) ?? { ...base, do: "idle", why: "no way found to obtain Shears", item: "Shears" };
            return { ...base, do: "shear", npc: "Sheep", option: "Shear", at: PLACES.sheepField, want: q.wool - balls - wool, products: ["Wool"] };
        }
        return { ...base, do: "spin", at: PLACES.spinningWheel, products: ["Ball of wool"] };
    }
    if (id === "rune_mysteries") {
        const to = who => ({ ...base, do: "talk", npc: q[who].npc, at: q[who].at, prefer: q[who].prefer, ...(q[who].via ? { via: q[who].via } : {}) });
        if (!started(q.key)) return { ...talk, room: 1 };                   // the Duke hands over the talisman
        if (has("Research notes") || has("Air talisman")) return to("sedridor");
        if (has("Research package") || held("Research package")) return to("aubury");
        return held("Air talisman") ? to("sedridor") : { ...talk, room: 1 };                // lost or never given the talisman: the Duke again
    }
    if (id === "druidic_ritual") {
        // `where(npc)` / `site(loc)`: the map's nearest { x, y, z }; `fight(monsters, item)`: a fight step for the first of the monsters it
        // may fight that drops the item, or a step that trains toward it, or null.
        const speak = who => { const at = where(who.npc); return at ? { ...base, do: "talk", npc: who.npc, at, prefer: who.prefer } : { ...base, do: "idle", why: "no " + who.npc + " known on the map" }; };
        const stage = varp(q.varp);
        if (stage >= 3) return speak(q.talk);                                    // Kaqemeex teaches Herblore
        if (stage < 1) return { ...speak(q.talk), room: 1 };
        if (stage < 2) return speak(q.sanfew);                                   // Sanfew says what the ritual needs
        if (q.meats.every(m => has(m.enchanted))) return speak(q.sanfew);       // he takes the four enchanted meats
        // All four raw meats first, then one trip: the cauldron is behind a prison door whose suits of armour wake as it is opened, so a
        // player gathers everything, clicks the door until it opens (each click wakes a suit; the third opens it) and dips them all at once.
        const raws = q.meats.filter(m => !has(m.enchanted) && has(m.raw));
        if (raws.length && q.meats.every(m => has(m.enchanted) || has(m.raw))) {
            const at = site(q.cauldron);
            const [raw, ...rest] = raws;
            return at ? { ...base, do: "use-on-loc", item: raw.raw, loc: q.cauldron, at, products: [raw.enchanted], more: rest.map(m => ({ item: m.raw, product: m.enchanted })), dash: true }
                : { ...base, do: "idle", why: "no " + q.cauldron + " known on the map" };
        }
        const missing = q.meats.find(m => !has(m.enchanted) && !has(m.raw));
        const step = fight(missing.monsters, missing.raw);
        return step ? { ...step, ...base, skill: step.skill ?? "combat", questNeeds: [missing.raw], why: step.why ?? "kills for " + missing.raw.toLowerCase() }
            : { ...base, do: "idle", why: "no " + missing.monsters.join(" or ").toLowerCase() + " it may fight for " + missing.raw.toLowerCase() };
    }
    if (id === "restless_ghost") {
        const speak = who => { const at = where(who.npc); return at ? { ...base, do: "talk", npc: who.npc, at, prefer: who.prefer } : { ...base, do: "idle", why: "no " + who.npc + " known on the map" }; };
        const stage = varp(q.varp);
        if (stage < 1) return speak(q.talk);
        // The amulet first (Urhney gives another to one who lost it), worn: without it the ghost's words are nonsense.
        // A free slot first: with a full bag he keeps it ("You need some free inventory space", seen live: a bot), and once it was
        // given, a lost one (it died: LpFight 2138) is asked for again, "I've lost the Amulet of Ghostspeak." (his only menu after stage 2).
        // One in the bank is fetched: Urhney only says "you've got it stored somewhere" (seen live: 23 bots asked him on a loop).
        // At stage 1 he has not handed it over yet, so his talk comes first even with one stored (it moves the quest on).
        const fetched = stage >= 2 && !has(q.amulet) && !worn(q.amulet) && stored(q.amulet) > 0 ? getItem(q.amulet, 552) : null;
        if (fetched) return fetched;
        if (!has(q.amulet) && !worn(q.amulet)) return { ...speak(q.urhney), room: 1 };
        if (!worn(q.amulet)) return { ...base, do: "equip", item: q.amulet, slot: "amulet" };
        // The ghost rises only from its opened coffin; it is talked to there.
        if (stage < 3) return { ...base, do: "talk", npc: q.ghost.npc, at: q.coffin.at, prefer: q.ghost.prefer, opens: { loc: q.coffin.loc, option: "Open", already: "Search" } };
        if (!has(q.skull)) return { ...base, do: "loc", loc: q.altar.loc, option: ["Search"], at: q.altar.at, via: q.altar.via, products: [q.skull], leave: true };
        return { ...base, do: "loc", loc: q.coffin.loc, option: ["Open", "Search"], at: q.coffin.at, finishes: true };
    }
    if (id === "romeo_and_juliet") {
        // Where each NPC stands is the map's; Juliet, whom it does not list, where she was seen.
        const speak = (who, extra = {}) => { const at = where(who.npc) ?? who.at; return at ? { ...base, do: "talk", npc: who.npc, at, prefer: who.prefer, ...extra } : { ...base, do: "idle", why: "no " + who.npc + " known on the map" }; };
        const berries = () => { const at = site(q.bush.loc) ?? q.bush.at; return has(q.berries) ? speak(q.apothecary) : { ...base, do: "loc", loc: q.bush.loc, option: [q.bush.option], at, products: [q.berries] }; };
        const stage = varp(q.varp);
        if (stage < 10) return speak(q.talk);
        if (stage < 20) return speak(q.juliet, { room: 1 });                    // she hands over the message
        if (stage < 30) return speak(q.talk);
        if (stage < 40) return speak(q.lawrence);
        if (stage < 50) return berries();                                       // the bush, then the Apothecary
        if (stage < 60) return has(q.potion) ? speak(q.juliet) : berries();     // a lost potion: berries for another
        return speak(q.talk);
    }
    if (id === "dorics_quest") {
        const short = q.materials.filter(m => count(m.item) < m.amount);
        const dig = (ore, amount, why) => { const s = mine(ore, amount, why); return s ? { ...s, quest: id, questName: q.name } : null; };
        if (!short.length) return talk;                                  // all of it goes to him
        if (!started(q.key)) return { ...talk, room: 1 };                   // Doric starts it and gives a pickaxe (on the floor if full)
        if (!hasPickaxe()) return getItem("Bronze pickaxe", ID.BronzePickaxe) ?? { ...base, do: "idle", why: "no way found to get a pickaxe" };
        // What it can mine now first; iron below Mining 15 comes off the Grand Exchange (a quest item), else it mines copper to train.
        const now = short.find(m => !(m.mining > mining));
        if (now) return dig(now.ore, now.amount - count(now.item)) ?? { ...base, do: "idle", why: "no way found to get " + now.item.toLowerCase() };
        const iron = short[0];
        return getItem(iron.item, iron.id) ?? dig("copper", 28, "trains Mining to " + iron.mining + " for " + iron.item.toLowerCase())
            ?? { ...base, do: "idle", why: "no way found to get " + iron.item.toLowerCase() };
    }
    if (!has("Egg")) return getItem("Egg", ID.Egg) ?? { ...base, do: "idle", why: "no way found to get an egg" };
    if (!has("Bucket of milk")) {
        // Banked already (a stocked account, a second try): taken out rather than made again.
        if (stored("Bucket of milk") > 0) { const out = getItem("Bucket of milk", 1927); if (out) return out; }
        if (!has("Bucket")) return getItem("Bucket", ID.Bucket) ?? { ...base, do: "idle", why: "no way found to get a bucket" };
        return { ...base, do: "milk", npc: PLACES.dairyCow, option: "Milk", products: ["Bucket of milk"] };
    }
    if (!has("Pot of flour")) {
        if (stored("Pot of flour") > 0) { const out = getItem("Pot of flour", 1933); if (out) return out; }
        if (!has("Pot")) return getItem("Pot", ID.Pot) ?? { ...base, do: "idle", why: "no way found to get a pot" };
        if (milled) return { ...base, do: "flour", at: PLACES.flourBin, products: ["Pot of flour"] };
        if (!has("Grain")) return { ...base, do: "pick", target: "Wheat", option: "Pick", at: PLACES.wheat, products: ["Grain"] };
        return { ...base, do: "mill", at: PLACES.hopper, bin: PLACES.flourBin, products: ["Pot of flour"] };
    }
    return { ...base, do: "talk", npc: q.talk.npc, at: q.talk.at, prefer: q.talk.prefer };
}
const GUIDE_TRIES = 3, SAME_MENU_MOST = 3;
const shows = (sdk, id) => { try { return (sdk.client.read.getVarbit?.(id) ?? 0) > 0; } catch { return false; } };
// The combat check before a kill (owner, 2026-12-23): may it engage this target now, from what the client shows? sdk.canAttack answers for
// players only. In single combat a target facing another player is theirs, and nobody starts a second fight; in multi neither matters. One that
// faces an NPC (`interactingPlayer` false; the two are numbered apart) is nobody's: the Tower of Magic's souls on its mages.
const FREE_WAIT = 30, HUNT_AWAY = 15, HUNT_PLACES = 3, TAKEN = /someone else is fighting|already under attack/i;
const attackableNpc = n => (n.options ?? []).some(o => /^attack$/i.test(o ?? "")) && (n.hitpoints ?? 1) > 0;
/**
 * Beside a fight until the NPC (its `index`) is gone, or words come: whoever breaks in is heard. At most `most` ticks. It gives way to a big
 * attack (`sidestep`, Fighting.sidestep) and then clicks the NPC again (`again`).
 */
/**
 * Keeps a friend who fights beside it on his feet, where the words have bandages in the area (The Heart of Darkness' second trial is lost when
 * the prince falls): below FRIEND_HURT of his health he is healed, with bandages out of a box first when it holds none. True when it did
 * something, so the fight is taken up again. A box that gave nothing is not tried again.
 */
const FRIEND_HURT = 0.7, BANDAGES = /^bandages$/i, BANDAGES_AT_ONCE = 5, BANDAGES_AHEAD = 10, READY = /\bready to fight\b/i;
const bandagesHeld = sdk => (bagItems(sdk) ?? []).filter(i => BANDAGES.test(i.name ?? "")).length;
/** Nothing to attack on it, where its options are seen at all (a brawler at his post before his turn, or kneeling there beaten). */
const shut = n => Array.isArray(n.options) && !n.options.some(o => /^attack$/i.test(o ?? ""));
/**
 * Somebody who follows, led to a place (Twilight's Promise's drunk knight, lost past ten tiles): walked, never run, waiting while they are
 * LEAD_FAR behind; one who has stood still for LEAD_RESTS ticks is told to come on (`talk(npc)`). Until they are gone from view (a scene
 * takes over there), a line opens, or it gets nowhere. `{ end, talks }`, or null when nobody follows.
 */
const LEAD_FAR = 4, LEAD_RESTS = 4, LEAD_TALKS = 12;
async function lead({ sdk, to, talk, most = 400 }) {
    const off = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)), me = () => sdk.client.read.location(sdk.client.read.self()), mine = sdk.client.read.getPlayer?.()?.index;
    // The follower the client is told of (varp 447, follower_npc: id << 16 | index), else whoever faces this player.
    const told = sdk.client.read.getVarp?.(447) ?? -1, near = sdk.client.read.getNearbyNpcs?.({ radius: 10 }) ?? [];
    const who = (told > 0 && near.find(n => n.index === (told & 0xffff))) || near.filter(n => mine != null && n.interactingIndex === mine).sort((a, b) => off(a, me()) - off(b, me()))[0];
    if (!who) return null;
    let still = 0, held = 0, talks = 0, last = who, was = me();
    for (let t = 0; t < most; t++) {
        if (sdk.client.read.getDialog?.()) return { end: "talk", talks };
        const them = (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).find(n => n.index === who.index), here = me();
        if (!them) return { end: "gone", talks };
        still = off(them, last) ? 0 : still + 1; held = off(here, was) ? 0 : held + 1; last = them; was = here;
        const far = off(them, here);
        if (still >= LEAD_RESTS && far > 1) {
            if (++talks > LEAD_TALKS) return { end: "stopped", talks };
            await talk(them); still = 0; continue;
        }
        if (far > LEAD_FAR) sdk.client.write.walk(here.x, here.y, false);
        else if (off(here, to)) sdk.client.write.walk(to.x, to.y, false);
        if (held >= 20) return { end: "stuck", talks };
        await sdk.client.actions.waitForTicks(1);
    }
    return { end: "stuck", talks };
}
/** An item the step needs (`ids`) that lies in view: picked up. Null when none does, or three tries at the step have failed (out of reach). */
function lying({ step, ground = [], fails = 0 }) {
    const it = fails < 3 ? ground.filter(i => step.ids?.includes(i.id)).sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0))[0] : null;
    return it ? { ...step, do: "qh-take", at: { x: it.x, y: it.y, z: it.z ?? 0 } } : null;
}
/**
 * "Cast the druidic spell next to a rotten log ... to grow a mushroom. Pick it.": what it points at grows only then, so it was looked for
 * where the bot stood (seen live). The spell's own Cast, beside the nearest such log the map has (under ground: above it), then what
 * grew (`then`, the step's ids). Null once it is cast (the spell is used up by it), or when the words or the map say nothing of it.
 */
const rotting = name => [name, name.replace(/\brotten\b/i, "rotting")].map(n => n[0].toUpperCase() + n.slice(1).toLowerCase()); // the words' "rotten log" is the map's "Rotting log"
const UNDER_MAP = 6400, MADE_MOST = 16;
// A click that put it this far from where it stood led somewhere else (a cave, a quest's own copy of a place): one of the last WAYS_MOST such.
const JUMP = 64, WAYS_MOST = 12;
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const HOPS_MOST = 8, HOP_ENDS = 15, HOP_JOINS = 8, HOP_ON = 3;
const PLACE = "((?:[A-Z][\\w'-]+ ?)+)", SENT_TO = new RegExp("\\b(?:to|into|[Ee]nter) the " + PLACE), BACK_TO = new RegExp("^(?:Re-?enter|Enter|Return to|Go (?:back )?to|Travel (?:back )?to) the " + PLACE);
/** It fought back in place of this very click, on an object or a thing on the ground, and the guide still says it: its own click now (Defender of Varrock's zombies never end). */
const foughtFor = (step, log) => /^qh-(?:loc|take|use)$/.test(step?.do ?? "") && Boolean(step.why) && ["did some of it: ", "Quest Helper moved on: "].some(w => (log?.trail?.at(-1) ?? "").startsWith("qh-npc IN_PROGRESS: " + w + String(step.why).slice(0, 30)));
/** Names the map gives each kind of place a step may be done at (Words.station). */
const STATIONS = { "spinning wheel": /^spinning wheel$/i, furnace: /^(small )?furnace$/i, anvil: /^anvil$/i, range: /^(range|cooking range|stove)$/i, fire: /^(fire|range|cooking range|stove)$/i };
const NO_ROOM = /\bnot have the (?:space|room) to carry\b|(?:\bnot|n't have|n't) enough (?:inventory )?(?:room|space)\b|\bmore inventory (?:space|room)\b|\binventory is (?:too )?full\b|\bneed (?:(?:at least )?(?:an?|one|\d+)|some) (?:empty|free|spare) inventory (?:slots?|spaces?)\b|^make (?:some )?(?:room|space) (?:for|before|in your)\b|\bneed (?:(?:some|more|one|two|three|four|five|a|an) )?(?:free |empty )?(?:inventory )?(?:slots?|spaces?|space) (?:for|to|before)\b|\bneed (?:one|two|three|four|five|six) (?:free|empty) inventory (?:slots?|spaces?)\b/i, ROOM_MOST = 5;
/**
 * In an instance copy (x 6400 and beyond, not Death's office), from what a client sees. Not every instance is a cutscene: a quest may
 * play in one (the audit's Rosaline at 8192,1600), and a scene that has gone silent is not being shown to anyone.
 * - a dialogue is up: watch (Continue);
 * - the step is a quest's own and it plays here (its tile is in instance space, or its NPC or object is in view): the step itself;
 * - silent for fewer than QUIET_SCENES watches: watch;
 * - else leave: an exit in view (`{ do: "leave-scene", exit }`), or Home Teleport. The errand it had chosen is never tried from in here.
 */
const INSTANCE_X = 6400, QUIET_SCENES = 2, QUIET_MS = 10 * 60000;
/**
 * "You can only damage the Golem with the stab attack style": the held weapon best at it (`bonuses(item)`: stab, slash, crush first), wielded and set to
 * that style by the combat tab's own names. Its name, or null for other words: then a tool still in its hand gives way to a better weapon (`worth(item)`).
 */
const TOOL = /\b(?:pick)?axe\b/i, STYLE_NAMES = { stab: /STAB|LUNGE|SPIKE|IMPALE/, slash: /SLASH|CHOP|HACK|SLICE|FLICK|LASH|SWIPE|REAP/, crush: /SMASH|POUND|PUMMEL|CRUSH|BASH/ };
// Each quest's outcomes, kept in its notes (`questLog`: questKey -> { name, tries, fails, at, last, hold, done }), so a fleet's quest
// losses can be read from the saves after it stops (scripts/living-quests.cjs). QUEST_LOG_MOST quests are kept, the latest.
const QUEST_LOG_MOST = 40, HOLD_MS = 24 * 3600000;
const stepWords = step => String(step?.helper?.text ?? step?.why ?? step?.do).slice(0, 160);
// The same step failed this often in a row: the quest is put down for STUCK_HOLD, twice as long each time after, at most a day, and
// another is played (seen live: Sea Slug's one step 3,759 times, A Porcine of Interest's 3,010). A quest that left it stranded
// STRANDS_MOST times (no way out but Home Teleport, then straight back in) is put down for longer: the spell takes 30 minutes to come back.
const STUCK_MOST = 6, STUCK_HOLD = 30 * 60000, STRANDS_MOST = 2, STRAND_HOLD = 6 * 3600000;
/** What it wears that has to come off for the step: by its words (Words.takesOff), what it hands over, or what the guide wants empty (Helper's `empty`). */
function comesOff(step, worn = []) {
    const hands = /\bweapons?\b/.test(step?.empty ?? ""), on = worn.filter(i => i?.id > 0);
    if (/\bequipped\b/.test(step?.empty ?? "")) return on;
    if (hands) return on.filter(i => Words.ARMS.has(i.slot));
    const off = Words.takesOff(step?.why, worn, step?.keep), given = /^(?:bring|give|hand)\b/i.test(step?.why ?? "") && !/\b(?:wear|worn|equip)/i.test(step.why) ? on.filter(i => !off.includes(i) && Words.mention(step.why, i.name) >= 0) : [];
    return given.length ? [...off, ...given] : off;
}
/** Takes one thing off, a full bag's spare food dropped for it. */
async function takeOff({ sdk, actions, item }) {
    if ((bagItems(sdk) ?? []).length >= 28) await Danger.dropFood({ sdk });
    return Boolean((await actions.unequipItem(item))?.success);
}
/** The protection prayer against what `attacker` hits with, by the wiki's facts (`monsters`: sdk.data.db.monsters): null for one that hardly
 *  hurts, one it knows nothing of, or before the Prayer level (`prayer`) for it. */
const PROTECTS = { "Protect from Magic": [/^mag/i, 37], "Protect from Missiles": [/^rang/i, 40], "Protect from Melee": [/^(?:stab|slash|crush|melee)$/i, 43] };
// Its own points last a minute or five: a sip when under a quarter (drunk beside food, on its own clock), and two bottles for a fight it fell in.
const RESTORES = /^(?:prayer potion|super restore|sanfew serum)\(\d\)$/i, SIP_UNDER = 0.25, SIP_EVERY = 3, SIPS = "Prayer potion(4)", SIP_SHARE = 0.1;
// Steps that point at one of several who may be the one, picked by the game for each player: the guide's words name them all
// ("Talk to the Cook, Hans, Father Aereck, and Bob in Lumbridge until one tells you about seeing a goblin"), its step only the first.
const ROUND = { fairytale_i_growing_pains: { step: /^talk to 5 farmers\b/i, npcs: ["Frizzy Skernip", "Elstan", "Heskel", "Treznor", "Dreven", "Fayeth", "Dantaera"], prefer: [] }, the_lost_tribe: { step: /^talk to (?:hans|bob)\b|until one tells you about seeing/i, npcs: ["Bob", "Father Aereck", "Cook", "Hans"], prefer: ["do you know what happened in the castle cellar?", "do you know what happened in the cellar?"] } };
/** "Have your cat catch 8 rats.": its own cat, let out of the bag if it is in there, is sent after them until the guide's step changes. Null when the step asks for no such thing. */
const ownCat = sdk => { const me = sdk.client.read.getPlayer?.()?.index; return (sdk.client.read.getNearbyNpcs?.({ radius: 10 }) ?? []).find(n => n.interactingIndex === me && (n.options ?? []).includes("Chase")) ?? null; };
const bagCats = sdk => bagItems(sdk).filter(i => CAT.test(i.name) && (i.options ?? i.actions ?? ["Drop"]).includes("Drop"));
/** Its cat (a grown one before a kitten), out of the bag to walk along behind it; its name, or null when one is out already or the bag holds none. */
async function letOut(sdk) {
    const inBag = ownCat(sdk) ? null : bagCats(sdk).sort((a, b) => KITTEN.test(a.name) - KITTEN.test(b.name))[0];
    if (!inBag) return null;
    sdk.client.write.useItem(inBag.slot, "Drop"); for (let t = 0; t < 5 && !ownCat(sdk); t++) await sdk.client.actions.waitForTicks(1);
    return inBag.name;
}
const CAT = /\b(?:cat|kitten|hellcat|hell-kitten)$/i, KITTEN = /kitten$/i, CHASES_MOST = 16, CHASE_WAIT = 8;
/** Whole numbers as a client's script writes them for its server: signed, seven bits a byte, the low ones first. */
const scriptArgs = numbers => Buffer.from(numbers.flatMap(n => { const bytes = []; let v = ((n << 1) ^ (n >> 31)) >>> 0; for (; v > 127; v >>>= 7) bytes.push((v & 127) | 128); return [...bytes, v]; }));

module.exports = {
    lower, QUESTS, PLACES, ID, next, GUIDE_TRIES, SAME_MENU_MOST, shows, FREE_WAIT, HUNT_AWAY, HUNT_PLACES, TAKEN, attackableNpc,
    FRIEND_HURT, BANDAGES, BANDAGES_AT_ONCE, BANDAGES_AHEAD, READY, bandagesHeld, shut, LEAD_FAR, LEAD_RESTS, LEAD_TALKS, lead, lying,
    rotting, UNDER_MAP, MADE_MOST, JUMP, WAYS_MOST, apart, HOPS_MOST, HOP_ENDS, HOP_JOINS, HOP_ON, PLACE, SENT_TO, BACK_TO, foughtFor,
    STATIONS, NO_ROOM, ROOM_MOST, INSTANCE_X, QUIET_SCENES, QUIET_MS, TOOL, STYLE_NAMES, QUEST_LOG_MOST, HOLD_MS, stepWords, STUCK_MOST,
    STUCK_HOLD, STRANDS_MOST, STRAND_HOLD, comesOff, takeOff, PROTECTS, RESTORES, SIP_UNDER, SIP_EVERY, SIPS, SIP_SHARE, ROUND, ownCat,
    bagCats, letOut, CAT, KITTEN, CHASES_MOST, CHASE_WAIT, scriptArgs,
};
