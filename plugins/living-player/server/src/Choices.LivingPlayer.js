"use strict";

// Choosing from the whole game (plan: "Choosing from the whole game"). Every catalogue entry the knowledge package knows is classified
// for this account, then goals are compared family by family:
//
//   whole catalogue -> account restrictions -> requirements -> what it can play -> its own priorities -> one goal per family -> choice
//
// - An entry's role comes from its family: a goal (a skill, a quest, a boss, a minigame...), a target (a monster) or reference only.
// - forbidden: the account may never do it (mode, build). blocked: a requirement is missing (kept as a possible ambition). unsupported:
//   known but nothing here can play it yet (also a possible ambition). playable: an adapter offers a way to do it now.
// - Adapters register what can be played. A new playable quest, recipe or monster is one adapter entry; the chooser is never changed.
// - Each family contributes its best goal only, so 1,338 monsters never outvote one quest; ties break by the character's own seed,
//   not by file order.
//
// Pure: no SDK. The plugin hands in the catalogue, the account's rules, levels and done-quest test, and the persona's memory.

const ROLE = {
    skills: "goal", quests: "goal", bosses: "goal", raids: "goal", minigames: "goal", "clues-achievements-collections": "goal", pets: "goal",
    "distractions-diversions": "goal", "holiday-seasonal-events": "goal", leagues: "goal", "social-multiplayer": "goal",
    "economy-trading-banking": "goal", "world-npcs-transport": "goal", "slayer-tasks": "goal", monsters: "target",
    "account-types-game-modes": "reference", "armour-jewellery": "reference", "weapons-equipment": "reference", consumables: "reference",
    "combat-prayers-spellbooks": "reference", prayers: "reference",
};
const COMBAT_FAMILIES = new Set(["bosses", "raids", "monsters", "slayer-tasks"]);
const MELEE = new Set(["attack", "strength", "defence", "hitpoints"]);
// The families each long-term ambition values (Persona.ambitionsFor). A goal in one adds the ambition's priority (the highest only).
const AMBITION_FAMILIES = {
    "quest cape": ["quests"], "max cape": ["skills"], "achievement diaries": ["clues-achievements-collections"],
    "collection log": ["clues-achievements-collections", "bosses", "pets"], "combat achievements": ["bosses", "raids"], "pet hunting": ["pets", "bosses"],
    "boss completion": ["bosses"], "music cape": ["world-npcs-transport"], "every region": ["world-npcs-transport"],
};
// Quest modifiers (owner's initial tuning, 2026-12-17): purpose shapes preference, never an automatic override. The positive part is
// capped so reasons do not stack without limit.
const QUEST = { completionist: 3, likes: 3, unlocksActivity: 5, unlocksEquipment: 4, started: 3, hasItems: 2, manyRecent: -2, frustrated: -3, noTime: -4, cap: 8, minutes: 20 };
const EQUIPMENT = new Set(["weapons-equipment", "armour-jewellery"]);
const skillOf = key => /^skills\/(.+)$/.exec(key)?.[1] ?? null;
// The skill a playable skill entry trains: Cooking is trained by the fishing loop, so its level is Cooking's, not Fishing's.
const trainedBy = c => c.offer?.trains ?? (c.e.family === "skills" ? skillOf(c.e.key) : null) ?? c.offer?.activity;

/**
 * What can be played today, by family. Each adapter: `offers(entry, ctx)` -> { activity, ...details } or null. Data-driven: the
 * gathering skills, melee training, the quests Questing knows and the monsters Fighting knows. Extend these tables, not the chooser.
 */
// Skills trained through another activity: Cooking is the fishing loop's cooking (it cooks what it catches).
const THROUGH = { cooking: "fishing" };
function adapters({ gathering = [], quests = {}, monsters = [] } = {}) {
    const questByKey = Object.fromEntries(Object.entries(quests).filter(([, q]) => q.key).map(([id, q]) => [q.key, id]));
    const monsterByName = new Map(monsters.map(m => [m.name.toLowerCase(), m]));
    return [
        { name: "gathering and production", family: "skills", offers: e => gathering.includes(skillOf(e.key)) ? { activity: skillOf(e.key) }
            : gathering.includes(THROUGH[skillOf(e.key)]) ? { activity: THROUGH[skillOf(e.key)], trains: skillOf(e.key) } : null },
        // Slayer (Slayer.LivingPlayer): a master's task, fought as combat is.
        { name: "slayer", family: "skills", offers: e => skillOf(e.key) === "slayer" ? { activity: "slayer" } : null },
        { name: "melee training", family: "skills", offers: e => MELEE.has(skillOf(e.key)) ? { activity: "combat", trains: skillOf(e.key) } : null },
        { name: "quests", family: "quests", offers: e => questByKey[e.key] ? { activity: "questing", quest: questByKey[e.key] } : null },
        { name: "monsters", family: "monsters", offers: e => monsterByName.has(e.name.toLowerCase()) ? { activity: "combat", target: e.name } : null },
    ];
}

/**
 * Every quest, played from Quest Helper's steps (Helper): what the client's Quest Helper panel lists as
 * supported, eligible, not complete and for this world (`catalog`: read.getQuestHelper().catalog.quests; `keyFor(entryKey, catalog)`:
 * Helper.keyFor). Every quest the bridge supports is a choice, not only Questing's own (owner, 2026-12-20). Registered before the fixed
 * adapters, so Quest Helper plays the quests Questing also walks through; Questing's walkthrough is the fallback when Quest Helper has no
 * step (LivingPlayer.plugin.js) and when its list has not loaded.
 */
/**
 * The quest a character asked to quest (no quest named) plays next from Quest Helper, once its own walkthroughs are done: one already
 * under way first, then the panel list order (or, given a seed, the character's own pick among them); open as helperAdapter has it (supported, eligible, not complete, members only on a members
 * world), and not held (Questing.questHeld). The questKey, or null (seen live: 28 bots idle, "no quest left that it plays").
 */
function helperNext(catalog = [], { members = false, held = () => false, seed = null } = {}) {
    const open = q => q?.supported && !/COMPLETE|FINISHED/i.test(q.status ?? "") && q.eligibility?.eligible !== false && (members || !/^P2P|MEMBERS/i.test(q.questType ?? "")) && !held(q.questKey);
    const usable = catalog.filter(open);
    const started = usable.find(q => /IN_PROGRESS|STARTED/i.test(q.status ?? "") && !/NOT_STARTED/i.test(q.status ?? ""));
    if (started || !usable.length) return started?.questKey ?? null;
    // A seed (the character's): its own pick among them, the same each decision, so a crowd spreads over the list (owner, 2026-12-22).
    if (seed == null) return usable[0].questKey;
    let h = 5381; for (const c of String(seed)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
    return usable[h % usable.length].questKey;
}

/**
 * The quest to open Quest Helper's panel on when its list has not loaded (after a login the client has none until a quest is asked):
 * the one in its quest log it played last and has not finished, else the quest it started last (`started`: life.questsStarted).
 */
function helperOpen(log = {}, started = {}) {
    const latest = entries => entries.sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0))[0]?.[0] ?? null;
    return latest(Object.entries(log ?? {}).filter(([, e]) => e && !e.done).map(([k, e]) => [k, e.at])) ?? latest(Object.entries(started ?? {}));
}

function helperAdapter(catalog = [], keyFor = () => null, { members = false, held = () => false } = {}) {
    const open = q => q?.supported && !/COMPLETE|FINISHED/i.test(q.status ?? "") && q.eligibility?.eligible !== false && (members || !/^P2P|MEMBERS/i.test(q.questType ?? ""));
    return { name: "quest helper", family: "quests", offers: e => {
        const key = keyFor(e.key, catalog);
        // A quest whose step the executor could not play is not offered while held (Questing.questHeld).
        return key && !held(key) && open(catalog.find(q => q.questKey === key)) ? { activity: "questing", helperQuest: e.key } : null;
    } };
}

/** Why the account may never do it (null when allowed). */
function forbidden(e, rules, levels = {}) {
    const skill = skillOf(e.key);
    if (skill && rules.trains && !rules.trains(skill, levels[skill])) return "a " + (rules.build ?? "this") + " build does not train " + skill;
    if ((COMBAT_FAMILIES.has(e.family) || skill === "slayer") && rules.combat === false) return "a " + (rules.build ?? "this") + " build does not fight";
    return null;
}

/** The first requirement it lacks (null when it meets them all, as far as the client shows). */
function missing(e, { levels = {}, done = () => null, combatLevel = 3, learned = null }) {
    const r = e.requires ?? {};
    for (const s of r.skills ?? []) if ((levels[s.skill] ?? 1) < s.level) return s.skill + " " + s.level;
    if (r.combat && combatLevel < r.combat) return "combat level " + r.combat;
    for (const q of r.quests ?? []) if (done(q) === false) return q;
    // Requirements learned from a game refusal (Refusal): quests the thing needs first, though the catalogue does not say so.
    for (const q of learned?.[e.key]?.quests ?? []) if (done(q) !== true) return q;
    if (e.family === "monsters" && Array.isArray(e.combat) && e.combat[0] > combatLevel + 2) return "too strong (level " + e.combat[0] + ")";
    // A Slayer monster needs its Slayer level to be hurt at all (now that every spawned monster is offered, not six).
    if (e.family === "monsters" && (e.slayerLevel ?? 1) > (levels.slayer ?? 1)) return "slayer " + e.slayerLevel;
    return null;
}

/** Every entry's status for this account, with the adapter's offer for the playable ones. */
function classify(catalogue, { rules = {}, levels = {}, done = () => null, combatLevel = 3, registry = [], learned = null }) {
    return catalogue.map(e => {
        const role = ROLE[e.family] ?? "reference";
        if (role === "reference") return { e, role, status: "reference" };
        const no = forbidden(e, rules, levels);
        if (no) return { e, role, status: "forbidden", why: no };
        if (e.family === "quests" && done(e.key) === true) return { e, role, status: "done" };
        const lacks = missing(e, { levels, done, combatLevel, learned });
        const offer = registry.filter(a => a.family === e.family).map(a => a.offers(e)).find(Boolean) ?? null;
        if (lacks) return { e, role, status: "blocked", why: "needs " + lacks, offer };
        if (!offer) return { e, role, status: "unsupported", why: "nothing plays it yet" };
        return { e, role, status: "playable", offer };
    });
}

/** Counts by family: known, playable, blocked, forbidden, unsupported, done (the migration's inventory). */
function inventory(classified) {
    const out = {};
    for (const c of classified) {
        const f = (out[c.e.family] ??= { known: 0, playable: 0, blocked: 0, forbidden: 0, unsupported: 0, done: 0, reference: 0 });
        f.known += 1;
        f[c.status] += 1;
    }
    return out;
}

// A stable number in [0, 1) from the character and the goal: ties fall the character's own way, never the file's.
const KEEP_MARGIN = 4;
// What a step toward a lifetime ambition adds (Progression.plan): enough to beat a mere liking, not a strong dislike plus other reasons.
const GOAL_BONUS = 4;
function tie(seed, key) {
    let h = 2166136261;
    for (const ch of String(seed) + "|" + key) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0) / 4294967296;
}

// A new account with next to nothing: what it can do with its bare hands and starting kit comes first (owner, 2026-12-22: "with no coins or
// tools, start on chickens, cows or Cook's Assistant"). These skills start with a tool or materials it would have to buy.
const PENNILESS = { coins: 100, combatLevel: 15 };
const NEEDS_SUPPLIES = new Set(["smithing", "fletching", "crafting", "herblore", "construction", "farming", "runecrafting", "hunter", "slayer", "magic"]);
const FREE_QUESTS = new Set(["quests/cooks-assistant"]);
/** The poor start's pull on one goal: `[score, why]`, or null (it has money, is no new account, or its coins are not known). */
function poorStart(c, { coins = null, combatLevel = 3 }) {
    if (coins == null || coins >= PENNILESS.coins || combatLevel >= PENNILESS.combatLevel) return null;
    const a = c.offer.activity;
    if (a === "combat" || FREE_QUESTS.has(c.e.key)) return [2.5, "needs no money to start"];
    if (a === "questing") return [-3, "cannot pay for what a quest asks yet"];
    return NEEDS_SUPPLIES.has(a) ? [-5, "has nothing to start it with and no money"] : null;
}

/**
 * How much this character wants one playable goal, and why. The activity-level reasons are the ones Gathering.motives gave
 * (likes, aspiration, competence, temperament, monster memory); a quest adds the questing ones.
 */
function want(c, { persona = {}, rules = {}, levels = {}, stats = {}, last = null, monstersHard = false, abandoned = () => false, weakest = null }) {
    const a = c.offer.activity, t = k => persona[k] ?? 50, why = [];
    let score = a === "combat" ? 0 : 1;
    const like = persona.likes?.[a] ?? 0;
    // A quest's taste is weighed with its purpose (questWant), not here.
    if (a !== "questing") { if (like > 0) { score += 3; why.push("likes " + a); } else if (like < 0) { score -= 4; why.push("dislikes " + a); } }
    if (persona.aspiration === "wealth" && ["fishing", "woodcutting", "mining"].includes(a)) { score += 1.5; why.push("it earns money"); }
    if (persona.aspiration === "maxing" && weakest && trainedBy(c) === weakest) { score += 2; why.push("its weakest skill"); }
    if (persona.aspiration === "specialist" && like > 0) { score += 1; why.push("its favourite"); }
    if (a === "questing") { const q = questWant(c, arguments[1]); score += q.score; why.push(...q.why); }
    // A skill at 99 earns no training credit (simulator baseline: 62 of 100 maxing paths kept choosing one). It may still be done
    // for money or for fun (the wealth and liking reasons above), never as progress toward a cape.
    const maxed = c.e.family === "skills" && (levels[trainedBy(c)] ?? 1) >= 99;
    if (maxed) { score -= 2; why.push(trainedBy(c) + " is 99: nothing left to train"); }
    const amb = maxed ? null : (persona.ambitions ?? []).filter(x => (AMBITION_FAMILIES[x.kind] ?? []).includes(c.e.family)).sort((x, y) => y.priority - x.priority)[0];
    if (amb) { score += amb.priority; why.push("towards its " + amb.kind); }
    if (a === "combat" && t("competitiveness") >= 70) { score += 1.5; why.push("wants to prove itself"); }
    if (a === "combat" && t("risk") >= 70) { score += 1; why.push("not afraid of a fight"); }
    if (a === "combat" && monstersHard) { score -= 2; why.push("every monster it knows beats it"); }
    const rows = Object.entries(stats).filter(([k]) => k === a || k.startsWith(a + ":") || (a === "fishing" && k.startsWith("fish:")) || (a === "combat" && k === "fight")).map(([, r]) => r);
    const tries = rows.reduce((n, r) => n + r.attempts, 0), wins = rows.reduce((n, r) => n + r.success + r.progress, 0);
    if (tries >= 3 && wins / tries >= 0.7) { score += 1; why.push("good at it (" + wins + "/" + tries + ")"); }
    if (tries >= 3 && wins / tries < 0.3) { score -= 1.5; why.push("keeps failing (" + wins + "/" + tries + ")"); }
    if (last === a && t("persistence") >= 60) { score += 1; why.push("carries on with what it started"); }
    if (last === a && (persona.patience ?? 50) < 30) { score -= 1; why.push("wants a change"); }
    if (abandoned(a) && a !== "questing") { score -= 3; why.push("gave it up lately"); }
    const poor = poorStart(c, arguments[1]);
    if (poor) { score += poor[0]; why.push(poor[1]); }
    return { score: Math.round(score * 10) / 10, why };
}

/** Why it wants this quest: its own taste, what the quest leads to, how far along it is, and its circumstances. */
function questWant(c, { persona = {}, rules = {}, unlockedBy = new Map(), started = () => false, has = () => false, recentQuests = 0, abandoned = () => false, minutesLeft = Infinity }) {
    const why = [];
    let plus = 0, minus = 0;
    const like = persona.likes?.questing ?? 0;
    if (rules.build === "completionist" || persona.aspiration === "completionist") { plus += QUEST.completionist; why.push("wants to finish quests"); }
    if (like > 0) { plus += QUEST.likes; why.push("enjoys questing"); } else if (like < 0) { minus -= 4; why.push("dislikes questing"); }
    const leads = unlockedBy.get(c.e.key) ?? [];
    const toActivity = leads.find(x => !EQUIPMENT.has(x.family)), toGear = leads.find(x => EQUIPMENT.has(x.family));
    if (toActivity) { plus += QUEST.unlocksActivity; why.push("opens " + toActivity.name + " it wants"); }
    if (toGear) { plus += QUEST.unlocksEquipment; why.push("leads to " + toGear.name + " it wants"); }
    if (started(c.e.key)) { plus += QUEST.started; why.push("already started it"); }
    const items = c.e.requires?.items ?? [];
    if (items.length && items.every(n => has(n))) { plus += QUEST.hasItems; why.push("has what it needs"); }
    if (recentQuests >= 2) { minus += QUEST.manyRecent; why.push("finished several quests lately"); }
    if (abandoned("questing")) { minus += QUEST.frustrated; why.push("frustrated by questing lately"); }
    if (minutesLeft < QUEST.minutes) { minus += QUEST.noTime; why.push("not enough time left today"); }
    return { score: Math.min(plus, QUEST.cap) + minus, why };
}

/**
 * Which quests lead to something it wants: for each blocked goal it likes or holds an ambition for (and equipment a fighter wants),
 * the quests it still needs. Built once per choice from the catalogue's requirements.
 */
function questLeads(classified, persona = {}) {
    const likes = persona.likes ?? {};
    const ambFamilies = new Set((persona.ambitions ?? []).flatMap(x => AMBITION_FAMILIES[x.kind] ?? []));
    const out = new Map();
    for (const c of classified) {
        const wanted = c.status === "blocked" && ((likes[c.e.family] ?? 0) > 0 || (likes[skillOf(c.e.key)] ?? 0) > 0 || ambFamilies.has(c.e.family));
        const gear = EQUIPMENT.has(c.e.family) && (likes.combat ?? 0) > 0;
        if (!wanted && !gear) continue;
        for (const q of c.e.requires?.quests ?? []) out.set(q, [...(out.get(q) ?? []), { key: c.e.key, name: c.e.name, family: c.e.family }]);
    }
    return out;
}

/**
 * The choice: each family's best playable goal, then the best of those. Returns the chosen goal (activity, key, family, why), the
 * other families' champions (alternatives), counts of what was left out and why, and an ambition it cannot act on yet (the best-liked
 * blocked or unsupported goal), which is kept, not acted on.
 */
function choose(catalogue, ctx) {
    const { persona = {}, rules = {}, levels = {}, registry = [], seed = persona.seed ?? persona.name ?? "" } = ctx;
    const classified = classify(catalogue, { ...ctx, registry });
    // An operator priority is still subject to eligibility. Skip a blocked activity for this decision.
    const playable = classified.filter(c => c.status === "playable" && !ctx.skip?.has(c.offer.activity));
    const gatherLevels = playable.filter(c => c.e.family === "skills").map(c => ({ a: trainedBy(c), l: c.offer.activity === "combat" && !c.offer.trains ? Math.max(levels.attack ?? 1, levels.strength ?? 1, levels.defence ?? 1) : levels[trainedBy(c)] ?? 1 }));
    const weakest = gatherLevels.length ? gatherLevels.reduce((x, y) => (y.l < x.l ? y : x)).a : null;
    const unlockedBy = questLeads(classified, persona);
    const scored = playable.map(c => ({ ...c, ...want(c, { ...ctx, weakest, unlockedBy }), tie: tie(seed, c.e.key) }));
    // A goal-derived preference (Progression.plan): the step toward a lifetime ambition weighs in, it does not override. It ends when
    // the planner retires the step (its measured target is met); a manual priority below still wins over it.
    const goal = ctx.goal?.entry ? scored.find(c => c.e.key === ctx.goal.entry) : null;
    if (goal) { goal.score = Math.round((goal.score + (ctx.goal.bonus ?? GOAL_BONUS)) * 10) / 10; goal.why = [ctx.goal.why ?? "a step toward its ambition", ...goal.why]; goal.goal = true; }
    const better = (x, y) => (y.score > x.score || (y.score === x.score && y.tie > x.tie) ? y : x);
    // One champion per family, then one per activity among them (melee training and monsters are both "combat").
    const champions = Object.values(scored.reduce((m, c) => ({ ...m, [c.e.family]: m[c.e.family] ? better(m[c.e.family], c) : c }), {}));
    let best = champions.length ? champions.reduce(better) : null;
    // Commitment: it keeps to what it chose for its session unless that is no longer playable, it gave it up, or something clearly
    // better came up (KEEP_MARGIN). A restart keeps the goal and validates it again (the committed goal is in its note).
    const { committed = null, now = 0, abandoned = () => false } = ctx;
    const preferred = ctx.priority && scored.filter(c => c.offer.activity === ctx.priority);
    if (preferred?.length) {
        best = preferred.reduce(better);
        best.why = ["operator priority: " + ctx.priority, ...best.why];
    }
    // minutes null: committed for the rest of its session (Agenda.commitment for a grinder with no known end).
    const held = committed && (committed.minutes === null || now - committed.at < (committed.minutes ?? 30) * 60000) ? scored.find(c => c.e.key === committed.key) : null;
    let kept = false;
    if (!preferred?.length && held && !abandoned(held.offer.activity) && best && best.score < held.score + KEEP_MARGIN) {
        kept = held !== best;
        best = { ...held, why: ["keeps to what it chose " + Math.round((now - committed.at) / 60000) + " min ago", ...held.why] };
    }
    const counts = inventory(classified);
    const left = { forbidden: 0, blocked: 0, unsupported: 0 };
    for (const c of classified) if (c.status in left) left[c.status] += 1;
    // An ambition: a goal it would like but cannot do yet (liked family or skill), kept for later rather than walked to.
    const likes = persona.likes ?? {};
    const ambition = classified.filter(c => (c.status === "blocked" || c.status === "unsupported") && c.role === "goal" && (likes[c.e.family] > 0 || likes[skillOf(c.e.key)] > 0))
        .sort((x, y) => tie(seed, y.e.key) - tie(seed, x.e.key))[0] ?? null;
    return {
        kept, goal: Boolean(best?.goal), activity: best?.offer.activity ?? null, key: best?.e.key ?? null, family: best?.e.family ?? null, offer: best?.offer ?? null,
        why: best ? (best.why.length ? best.why : ["nothing pulls it elsewhere"]) : ["nothing it may do can be played yet"], score: best?.score ?? null,
        alternatives: champions.filter(c => c.e.key !== best?.e.key).sort((x, y) => y.score - x.score).slice(0, 4).map(c => ({ key: c.e.key, activity: c.offer.activity, score: c.score })),
        left, playable: playable.length, families: counts,
        ambition: ambition ? { key: ambition.e.key, status: ambition.status, why: ambition.why } : null,
    };
}

/**
 * How it earns its first coins (a tool, a quest item, a net it cannot otherwise get), by the same rules as any choice: the account
 * decides what is allowed (a skiller never fights; a build that does not train a skill does not use it), its taste orders the rest.
 * Selling surplus it already holds comes first (quickest, no risk). Returns the ways in order, each with why.
 */
const EARN = [{ way: "fishing", skill: "fishing" }, { way: "woodcutting", skill: "woodcutting" }, { way: "mining", skill: "mining" }, { way: "produce", likes: "gathering own supplies" }, { way: "chickens", combat: true }];
function earnWays({ rules = {}, persona = {} }) {
    const t = k => persona[k] ?? 50;
    const allowed = EARN.filter(e => e.combat ? rules.combat !== false : !e.skill || !rules.trains || rules.trains(e.skill));
    const score = e => { const like = persona.likes?.[e.combat ? "combat" : e.likes ?? e.skill] ?? 0; return like * 2 + (e.combat && t("risk") >= 70 ? 1 : 0); };
    return [{ way: "surplus", why: "sells what it already holds" }, ...allowed.map((e, i) => ({ ...e, i, s: score(e) })).sort((a, b) => b.s - a.s || a.i - b.i)
        .map(e => ({ way: e.way, why: e.s > 0 ? "likes it" : e.s < 0 ? "dislikes it, but it pays" : "a way it may use" }))];
}

/** Why one entry was not chosen (an on-demand explanation for any unchosen activity). */
function explain(catalogue, key, ctx) {
    const c = classify(catalogue.filter(e => e.key === key), { ...ctx, registry: ctx.registry ?? [] })[0];
    if (!c) return { key, status: "unknown", why: "not in the catalogue" };
    return { key, status: c.status, role: c.role, why: c.why ?? (c.status === "playable" ? "playable; another goal scored higher" : c.status) };
}

/**
 * choose, and when everything it may do is on hold, the activity whose hold ends soonest rather than nothing: a player out of
 * options goes back to what it gave up on longest ago (seen live: 18 fresh bots with no tool held every activity and idled for
 * hours at Draynor). `holds` is the note's { activity: hold }, `until(hold)` its retry time. An operator priority is never overridden.
 */
function reconsider(catalogue, ctx, { holds = {}, until = h => h?.until ?? 0 } = {}) {
    const pick = choose(catalogue, ctx);
    if (pick.activity || ctx.priority) return pick;
    const held = Object.entries(holds).filter(([a]) => ctx.skip?.has(a)).sort((x, y) => until(x[1]) - until(y[1])).map(([a]) => a);
    for (const a of held) {
        const skip = new Set(ctx.skip);
        skip.delete(a);
        const retry = choose(catalogue, { ...ctx, skip });
        if (retry.activity) return { ...retry, why: ["back to " + a + ": everything else is on hold", ...retry.why] };
    }
    return pick;
}

module.exports = { helperOpen, reconsider, helperAdapter, helperNext, GOAL_BONUS, earnWays, QUEST, AMBITION_FAMILIES, KEEP_MARGIN, questWant, ROLE, adapters, classify, inventory, choose, explain, tie };
