"use strict";

// The generic activity registry (plan: "Generic activity registry"). Every skill method TSPS lists through the player SDK
// (`World.methods`) becomes one record with a stable key, bound to the reusable capability that can play it, or to the first
// missing capability when none can. Pure: the World adapter does the SDK reading; nothing here names a tree, rock or recipe, so a
// method the SDK lists tomorrow flows through discovery, binding and coverage with no edit here (a new *mechanic* is one HANDLERS row).
//
//   discover (World.methods per skill) -> identify (stable key, duplicates folded) -> bind (a handler, else the missing capability)
//
// Unknown stays unknown: a method with no handler is `unsupported` (discoverable, never executed); a skill the SDK cannot list is a gap.

const SKILLS = ["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic", "cooking", "woodcutting", "fletching", "fishing",
    "firemaking", "crafting", "smithing", "mining", "herblore", "agility", "thieving", "slayer", "farming", "runecrafting", "hunter", "construction", "sailing", "combat"];

const lower = s => String(s ?? "").toLowerCase();
const has = (m, tool) => (m.tools ?? []).some(group => group.some(t => lower(t).includes(tool)));

// What each reusable capability can play. `plays(method)` is a shape test over what the SDK says (never a name list); `handler` is
// the module that executes it. A missing row is how a gap shows up: `needs` names it for the ranking.
// `plays` matches the SDK's shape (matched); `runs` says the plugin executes it today (executable). A matched handler that does not run
// is a ranked gap by its own name, so the next reusable capability is one entry flipped to runs: true plus its executor.
// Every capability with an executor is in the chooser (owner's call, 2026-12-20: autonomous first, bugs fixed as the fleet finds them).
// `autonomous: false` would keep one out of the chooser's activities until a live run proves it (data/registry-evidence.json): it still
// runs when asked for by an exact method. `plays(m, ctx)` is the exact-method test, mirroring what the executor does with a row (tests/living-player/registry-audit.test.cjs runs the
// real executors over every record to keep the two equal). `exact: false` means the executor plays the activity by its own table
// (fishing and cooking come from the skilling package), so the family is playable but a pinned method is not promised.
const lc = s => String(s ?? "").toLowerCase();
// A bar used on a furnace with a mould (TSPS cannonballs: at.use) is not smelting: Production's station path makes it.
const furnace = m => m.kind === "make" && (m.at?.locs ?? []).includes("Furnace") && m.inputs?.length > 0 && !m.at?.use;
const anvil = m => m.kind === "make" && (m.at?.locs ?? []).includes("Anvil") && m.inputs?.length === 1;
// Production by the make menu (the SDK's useItemOnItem / useItemOnLoc / interactLoc, then makeFromMenu): items combined in the bag
// (a knife on logs, a pestle on herbs, herb on vial) or used at a station (a potter's wheel, a spinning wheel). One mechanic, every skill.
const items = m => [...((m.tools ?? [])[0] ? [m.tools[0][0]] : []), ...(m.inputs ?? []).map(i => i.name)];
// A row that names no place, only its line in the menu (dragonhide armour: at.menu), is made in the bag as well.
const inBag = at => !at || (Boolean(at.menu) && Object.entries(at).every(([k, v]) => k === "menu" || (Array.isArray(v) ? !v.length : v == null)));
const combine = m => m.kind === "make" && inBag(m.at) && m.outputs?.length > 0 && new Set(items(m).map(lc)).size >= 2 && m.inputs?.length > 0;
const station = m => m.kind === "make" && (m.at?.locs?.length > 0) && (Boolean(m.at.use) || Boolean(m.at.option)) && m.inputs?.length > 0 && m.outputs?.length > 0 && (!["smithing", "cooking", "runecrafting"].includes(m.skill) || (m.skill === "smithing" && Boolean(m.at.use) && m.at.locs.includes("Furnace")));
// Cooking where the row says (a range, a fire only, Camdozaal's preparation table), but not a food that cooks only during a quest (TSPS's cooking rows: one raw input used on a Range or Cooking range, the make menu, its product). The Wiki's F2P guide
// starts with meat from the Lumbridge cow field; Production supplies the input as any other (a drop it fights for, a shop, the bank).
const cookAt = m => m.skill === "cooking" && m.kind === "make" && m.at?.locs?.length > 0 && !m.duringQuest && Boolean(m.at?.use) && m.inputs?.length === 1 && m.outputs?.length > 0;
// An offering: one input used on an altar, no product (TSPS's offer rows: bones on the Chaos altar), one click per item (Production).
const offerAt = m => m.kind === "offer" && (m.at?.locs?.length > 0) && Boolean(m.at?.use) && m.inputs?.length === 1;
// Runes at an altar in the open (no ruins: the Astral altar, Kourend's Blood and Soul altars): Craft-rune on that altar (by its id).
const openAltar = m => m.skill === "runecrafting" && m.kind === "make" && !m.at?.entry && m.at?.locId != null && Boolean(m.at?.option) && m.inputs?.length === 1 && m.outputs?.length > 0;
const HANDLERS = [
    { name: "gather", handler: "Gathering", runs: true, exact: true, plays: m => m.kind === "gather" && m.at?.locs?.length > 0 && Boolean(m.at.option) && !m.at.trap },
    { name: "fish", handler: "Life", runs: true, exact: true, plays: m => m.skill === "fishing" && m.kind === "gather" && m.at?.npcs?.length > 0 && !m.at?.locs?.length },
    { name: "npc-interact", handler: "Interaction", runs: true, exact: true, plays: m => m.kind === "gather" && m.at?.npcs?.length > 0 && !m.at?.locs?.length && Boolean(m.at.option) },
    // Burn what a gatherer brings: one input some gather method yields, lit with a tinderbox.
    { name: "burn", handler: "Gathering", runs: true, exact: true, plays: (m, c) => m.skill === "firemaking" && m.kind === "use" && m.inputs?.length === 1 && has(m, "tinderbox") && c.made.has(lc(m.inputs[0].name)) },
    // One that no gatherer brings (kindling, from a raid): lit from the bag when asked for by name, one at a time (Production).
    { name: "burn-held", handler: "Production", runs: true, exact: true, autonomous: false, plays: (m, c) => m.skill === "firemaking" && m.kind === "use" && !m.at && m.inputs?.length === 1 && has(m, "tinderbox") && !c.made.has(lc(m.inputs[0].name)) },
    // Fletch one log with a knife into a product, from logs a gatherer brings.
    { name: "fletch", handler: "Gathering", runs: true, exact: true, plays: (m, c) => m.skill === "fletching" && m.kind === "make" && m.inputs?.length === 1 && / logs$|^logs$/i.test(m.inputs[0].name) && has(m, "knife") && m.outputs?.length > 0 && c.made.has(lc(m.inputs[0].name)) },
    // One item's own option makes another (TSPS's Clean rows: a grimy herb cleaned). Autonomous: Herblore is chosen through it.
    // An item clicked where it lies (`at.ground`: bull bones, too big for the backpack) is neither: no ground-item executor yet.
    { name: "item-option", handler: "Production", runs: true, exact: true, plays: m => m.kind === "use" && !m.at?.ground && Boolean(m.option) && m.inputs?.length === 1 && !(m.tools ?? []).length && m.outputs?.length > 0 },
    // One item's own option uses it up with no product (TSPS's Bury rows: bones buried for Prayer). Out of the chooser until a live run.
    { name: "item-consume", handler: "Production", runs: true, exact: true, plays: m => m.kind === "use" && !m.at?.ground && Boolean(m.option) && m.inputs?.length === 1 && !(m.tools ?? []).length && !(m.outputs ?? []).length },
    { name: "make-combine", handler: "Production", runs: true, exact: true, plays: combine },
    { name: "make-station", handler: "Production", runs: true, exact: true, plays: station },
    // Runes at an altar behind Mysterious ruins (read.skillMethods `at.entry`): essence carried in, the ruins entered with the talisman
    // used on them or the tiara worn, Craft-rune on the altar, out through the portal (Production; TSPS's Runecrafting.plugin). Altars in
    // the open (Kourend's dark essence) and the Astral altar have no entry and no executor yet.
    // A crop in a patch the map shows (allotment, hops, flower, herb; the SDK row's at.locs): raked, planted, left, harvested (Farming).
    // Out of the chooser until a live run (autonomous: false). The shape test is Farming.isCrop.
    { name: "farm", handler: "Farming", runs: true, exact: true, autonomous: false, plays: m => require("./Farming.LivingPlayer").isCrop(m) },
    // Furniture in its own house (read.skillMethods at.house, at.spaces): the house bought, entered in building mode, a piece built on
    // its space and removed, again (Construction). Out of the chooser until a live run. The shape test is Construction.isFurniture.
    // A room for the house and a sawmill's planks: no XP, done by Construction when its furniture needs them (never chosen for themselves).
    { name: "room", handler: "Construction", runs: true, exact: true, autonomous: false, plays: m => require("./Construction.LivingPlayer").isRoom(m) },
    { name: "sawmill", handler: "Construction", runs: true, exact: true, autonomous: false, plays: m => require("./Construction.LivingPlayer").isSawmill(m) },
    { name: "build", handler: "Construction", runs: true, exact: true, autonomous: false, plays: m => require("./Construction.LivingPlayer").isFurniture(m) },
    { name: "open-altar", handler: "Production", runs: true, exact: true, plays: openAltar },
    { name: "offer", handler: "Production", runs: true, exact: true, plays: offerAt },
    { name: "runecraft", handler: "Production", runs: true, exact: true, plays: m => m.skill === "runecrafting" && m.kind === "make" && Boolean(m.at?.entry?.tile) && m.at?.locId != null },
    { name: "smith", handler: "Smithing", runs: true, exact: true, plays: m => m.skill === "smithing" && (furnace(m) || anvil(m)) },
    // Cook what the fishing loop catches: the raw fish it brings is the one input (a live probe of barley malt ran the fishing loop and
    // caught nothing to make it from). Pies, wine and malt have no executor yet.
    { name: "cook", handler: "Cooking", runs: true, exact: false, via: "fishing", plays: (m, c) => m.skill === "cooking" && m.kind === "make" && (m.inputs ?? []).some(i => (c.fished ?? new Set()).has(lc(i.name))) },
    // Anything else cooked at a range (meat, bread, pies, the fish the fishing loop does not catch): Production's station path. Out of the
    // chooser until a live run.
    { name: "cook-range", handler: "Production", runs: true, exact: true, plays: cookAt },
    // A lap of an Agility course: its obstacles clicked in order (Agility). Live 2026-12-18 (data/registry-evidence.json): in the chooser.
    // A spell cast for Magic XP: its runes are inputs, bought or banked as any input (Production), then cast on a weak monster in view
    // (combat spells) or on itself (a teleport, only when asked for: a diary task). Runes need TSPS #8315. Live 2026-12-18
    // (data/registry-evidence.json): Mage cast Wind Strike at the Lumbridge chickens, Magic 1 -> 2; in the chooser.
    { name: "magic:cast", handler: "Production", runs: true, exact: true, plays: m => m.skill === "magic" && m.kind === "cast" && m.inputs?.length > 0 && Boolean(m.at?.spell) },
    // A spell that is not cast at a monster (kind "spell": alchemy, enchanting, the Lunar and Arceuus utility spells): on an item, on itself,
    // on a loc or on something lying about (Production.castSpell). One for another player or an NPC goes to whoever is in view; one for a farming patch has no executor yet.
    { name: "magic:spell", handler: "Production", runs: true, exact: true, autonomous: false, plays: m => m.skill === "magic" && m.kind === "spell" && ["self", "item", "loc", "ground", "npc", "player"].includes(m.at?.cast) },
    // A Hunter trap laid from the bag (bird snare, box trap: read.skillMethods `at.trap`), checked when it catches (Hunter.LivingPlayer).
    // Out of the chooser until a live run (autonomous: false); it runs when asked for by an exact method. The shape test is Hunter.isTrap.
    { name: "trap", handler: "Hunter", runs: true, exact: true, autonomous: false, plays: m => m.skill === "hunter" && m.kind === "gather" && ["bird", "box"].includes(m.at?.trap) && Boolean(m.tools?.[0]?.[0]) && (m.at?.npcs ?? []).length > 0 },
    // A trap set on a loc the map places (deadfall, net trap, monkey: at.locIds, at.option) with what it takes (Hunter.isSiteTrap). Pitfalls
    // (at.tease, a chase) are not. Out of the chooser until a live run.
    { name: "trap-site", handler: "Hunter", runs: true, exact: true, autonomous: false, plays: m => require("./Hunter.LivingPlayer").isSiteTrap(m) },
    // A Slayer master's task (read.skillMethods kind "task"): Slayer.next asks the master its combat suits, then fights the task as combat does.
    // The chooser already offers it (Choices: activity "slayer"); this row only stops coverage reporting it missing. The master is chosen
    // by Slayer.next, so a pinned master is not promised (exact: false).
    { name: "slayer:task", handler: "Slayer", runs: true, exact: false, plays: m => m.skill === "slayer" && m.kind === "task" && (m.at?.npcs ?? []).length > 0 },
    // `blocked`: a lap whose course read.agilityCourses leaves out (the Agility Pyramid: floors in any order) cannot be run (live sweep 2026-12-19).
    { name: "agility:lap", handler: "Agility", runs: true, exact: true, plays: m => m.skill === "agility" && m.kind === "lap" && Boolean(m.at?.course),
        blocked: (m, c) => (c.courses && !c.courses.has(m.at.course) ? "no runnable course: read.agilityCourses does not list " + m.at.course : null) },
];

/** The stable key of a method: `skill:kind:name` in lower case. Distinct methods never merge on a display name alone (the kind and skill are part of it). */
const keyOf = m => [m.skill, m.kind ?? "method", m.name].map(lower).join(":");

/** The capability that plays this method, or the one it lacks (`needs`, ranked by `coverage`). */
function bind(m, ctx = { made: new Set(), fished: new Set() }) {
    const h = HANDLERS.find(x => x.plays(m, ctx));
    const blocked = h?.blocked?.(m, ctx) ?? null;
    if (blocked) return { stage: "matched", matched: true, capability: h.name, needs: h.name, why: blocked };
    // A method that gives no XP (a net trap from rope and a net, soft clay) supplies another; it is never chosen for its own sake.
    if (h?.runs) return { stage: "executable", matched: true, exact: h.exact === true, chooses: h.autonomous !== false && m.xp !== 0, capability: h.name, handler: h.handler, activity: h.via ?? m.skill,
        // A fish is cooked by the fishing loop; one asked for by name goes on the range as any food does (seen live: eleven fish, every bot went fishing).
        // A Slayer master asked for by name is the one it goes to (Slayer.next `pin`).
        ...((h.name === "cook" && cookAt(m)) || h.name === "slayer:task" ? { asked: m.skill } : {}) };
    const needs = h ? h.name : m.skill + ":" + (m.kind ?? "method");
    return { stage: h ? "matched" : "discovered", matched: Boolean(h), capability: h?.name ?? null, needs, why: h ? "the " + h.name + " capability has no executor yet" : "no capability plays a " + (m.kind ?? "method") + " method of " + m.skill + " yet" };
}

/**
 * Every method of every skill the world lists, once, in a deterministic order (duplicates and reordered rows give the same registry).
 * `gaps`: skills the SDK could not enumerate (a missing call or an error): recorded, never guessed.
 */
function build(world, { skills = SKILLS, level = 99 } = {}) {
    const byKey = new Map(), gaps = [], all = [];
    for (const skill of skills) {
        let rows;
        try { rows = world.methods(skill, level); } catch (error) { gaps.push({ skill, why: String(error?.message ?? error).slice(0, 120) }); continue; }
        if (!Array.isArray(rows) || !rows.length) { gaps.push({ skill, why: NO_METHODS }); continue; }
        for (const row of rows) {
            const m = { ...row, skill: row.skill ?? skill };
            const key = keyOf(m);
            // Several ways to one name (a seeking arrow from tips, or from finished arrows for no XP): the one that trains stands. Live 2026-12-24:
            // the SDK lists the lowest level first, and eight bots holding the tips went to buy 150 arrows' worth of shafts.
            const had = byKey.get(key);
            if (!had || (!had.xp && m.xp > 0)) { byKey.set(key, { key, skill: m.skill, kind: m.kind ?? "method", name: m.name, level: m.level ?? 1, xp: m.xp ?? 0, members: Boolean(m.members), method: m }); all.push(m); }
        }
    }
    // What gatherers bring (every output of a gather method with a loc and option), so a production method binds only to inputs obtainable.
    const made = new Set(all.filter(m => HANDLERS[0].plays(m)).flatMap(m => (m.outputs ?? []).map(lc)));
    // What the fishing loop catches, so cooking binds only to its fish.
    const fished = new Set(all.filter(m => HANDLERS[1].plays(m)).flatMap(m => (m.outputs ?? []).map(lc)));
    // The courses a lap can be run on; a world that lists none (a fixture, an older SDK) is not checked against.
    const listed = typeof world.courses === "function" ? world.courses() ?? [] : [];
    const courses = listed.length ? new Set(listed.map(c => c.key)) : null;
    for (const r of byKey.values()) Object.assign(r, bind(r.method, { made, fished, courses }));
    return { methods: [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : 1)), gaps };
}

/** Counts per skill (known, executable, unsupported) and the missing capabilities ranked by how many methods each would unlock. */
function coverage(registry, evidence = {}) {
    const bySkill = {}, needs = new Map();
    for (const r of registry.methods) {
        const s = (bySkill[r.skill] ??= { discovered: 0, matched: 0, executable: 0, exact: 0, liveVerified: 0, autonomous: 0, first: null });
        s.discovered += 1;
        if (r.matched) s.matched += 1;
        if (r.stage === "executable") s.executable += 1;
        if (r.exact) s.exact += 1;
        if (evidence.liveVerified?.includes(r.key)) s.liveVerified += 1;
        if (evidence.autonomous?.includes(r.key)) s.autonomous += 1;
        if (r.stage !== "executable") { s.first ??= r.key + ": " + r.why; needs.set(r.needs, (needs.get(r.needs) ?? 0) + 1); }
    }
    return { bySkill, gaps: registry.gaps, ranked: [...needs].map(([needs, unlocks]) => ({ needs, unlocks })).sort((a, b) => b.unlocks - a.unlocks || (a.needs < b.needs ? -1 : 1)) };
}

/**
 * Whether one saved method is playable by this account now: the registry record, the level, the build and (via `rules.trains`) the
 * mode. Returns `{ ok, why }`; an absent record means the saved method no longer exists and the caller reconsiders (never replays it).
 */
function eligible(registry, key, { levels = {}, rules = null, account = {} } = {}) {
    const r = registry.methods.find(x => x.key === key);
    if (!r) return { ok: false, gone: true, why: "no method " + key + " in the catalogue any more" };
    if (r.stage !== "executable") return { ok: false, record: r, why: r.why };
    if (!r.exact && !r.asked) return { ok: false, record: r, why: "the " + r.capability + " capability plays the " + r.activity + " activity by its own table, not this exact method" };
    if (rules?.trains && !rules.trains(r.skill, levels[r.skill])) return { ok: false, record: r, why: "a " + (rules.build ?? "this") + " build does not train " + r.skill };
    if ((levels[r.skill] ?? 1) < r.level) return { ok: false, record: r, why: "needs " + r.skill + " " + r.level };
    if (r.members && account.members === false) return { ok: false, record: r, why: "members only, and this world is free-to-play" };
    if (r.method.combatLevel && account.combatLevel != null && account.combatLevel < r.method.combatLevel) return { ok: false, record: r, why: "needs combat level " + r.method.combatLevel };
    // Quest, skill and item requirements of the objective that uses the method (a diary task, a quest): the SDK's own check.
    const unmet = account.unmet && account.requires ? account.unmet(account.requires) : [];
    if (unmet.length) return { ok: false, record: r, why: "unmet: " + unmet.join("; ") };
    return { ok: true, record: r, unverified: r.members && account.members == null ? "membership unknown" : null };
}

/** The activities the registry can play today (a skill with an executable method): what the chooser's adapters offer. */
function activities(registry, { capabilities = null } = {}) {
    const order = a => { const i = SKILLS.indexOf(a); return i < 0 ? SKILLS.length : i; };
    return [...new Set(registry.methods.filter(m => m.stage === "executable" && m.chooses && (!capabilities || capabilities.includes(m.capability))).map(m => m.activity))].sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1));
}

/**
 * The gathering skill that feeds a production skill, read from the methods: the skill whose gather outputs are what the production
 * skill's methods take as inputs (logs feed Firemaking and Fletching, ore feeds Smithing). No table of pairs.
 */
function feeds(registry) {
    const made = new Map();
    for (const m of registry.methods) if (m.capability === "gather") for (const o of m.method.outputs ?? []) if (!made.has(lower(o))) made.set(lower(o), m.skill);
    const out = {};
    for (const m of registry.methods) {
        if (m.stage !== "executable" || !["burn", "fletch", "smith"].includes(m.capability)) continue;
        const from = (m.method.inputs ?? []).map(i => made.get(lower(i.name))).find(Boolean);
        if (from && from !== m.skill && !out[m.skill]) out[m.skill] = from;
    }
    return out;
}

const cache = new WeakMap(), NO_METHODS = "the SDK lists no methods";
/** One registry per World adapter, or per server (the catalogue is static for a session): built once, never per tick. */
function forWorld(world, options) {
    const known = cache.get(world) ?? cache.get(world.shared);
    if (known) return known;
    const made = build(world, options);
    // One for every character on a server (`shared`, World.of), unless a skill could not be read just now: that one is this character's own.
    cache.set(world.shared && !made.gaps.some(g => g.why !== NO_METHODS) ? world.shared : world, made);
    return made;
}

/**
 * Which executor plays a step: "produce" (Production), "interact" (Interaction) or null (the rest: Gathering, Agility, fighting). A pinned
 * method goes by its own capability. An activity chosen without a pin goes to Production or Interaction when no gatherer feeds it and that
 * executor has methods for it. A skill with both kinds of rows, like Thieving with its stalls (gather) and pickpockets (npc-interact), is
 * played by what was pinned (live probe 2026-12-19: a pinned Bakery stall went to Interaction, "no thieving method called Bakery stall").
 */
function executorFor(pinned, { fed = false, makes = 0, interacts = 0, produceCaps = [] } = {}) {
    if (produceCaps.includes(pinned?.capability) || (pinned?.asked && pinned.capability === "cook")) return "produce";
    if (pinned?.capability === "npc-interact") return "interact";
    // One with an executor of its own is never Production's for the one thing its skill makes (Hunter's net trap, method check 2026-12-24).
    if (["gather", "fish", "trap", "trap-site", "build", "room", "sawmill", "farm", "agility:lap", "slayer:task"].includes(pinned?.capability)) return null;
    // Any other pin (smith, fletch, burn, cook) is played as its activity is, as before.
    if (fed) return null;
    return makes > 0 ? "produce" : interacts > 0 ? "interact" : null;
}

module.exports = { executorFor, combine, station, cookAt, offerAt, openAltar, items, SKILLS, HANDLERS, keyOf, bind, build, coverage, eligible, activities, feeds, forWorld };
