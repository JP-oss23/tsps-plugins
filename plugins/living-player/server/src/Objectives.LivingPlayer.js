"use strict";

const Agility = require("./Agility.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const { toolOrder } = require("./World.LivingPlayer");

// The objective families beside skill methods, discovered from what the SDK lists: quests (`queries.questStates`), achievement diary
// tiers and their tasks (`queries.diaryStates`) and shops (`read.shops`). Each becomes a record with a stable key, a requirement set and a
// stage (discovered, matched, executable), like a skill method in Registry, so one coverage report, one ranking and one planner see all.
// A quest listing alone is never a walkthrough: it is `executable` only when a walkthrough is registered for that quest.
// A diary task is classified by the mechanics its text names (Mechanics): the report ranks mechanics by the tasks they would open.

const norm = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const key = (...parts) => parts.map(norm).join(":");

// What a diary task's text asks the player to do, by verb, with the registry capability that plays it. A row here is data: a new verb is
// one line; the capability name is Registry's (gather, burn, fletch, smith, make-combine, make-station, npc-interact, fish, cook).
const MECHANICS = [
    { name: "chop", re: /\b(chop|cut)\b.*\b(tree|logs?|oak|willow|yew|maple|magic)\b/i, needs: "gather", skill: "woodcutting" },
    { name: "burn", re: /\b(burn|light)\b.*\b(logs?|oak|willow|yew|maple)\b/i, needs: "burn", skill: "firemaking" },
    { name: "mine", re: /\bmine\b/i, needs: "gather", skill: "mining" },
    { name: "smelt", re: /\bsmelt\b/i, needs: "smith", skill: "smithing" },
    { name: "smith", re: /\bsmith\b/i, needs: "smith", skill: "smithing" },
    { name: "fish", re: /\b(catch|fish)\b/i, needs: "fish", skill: "fishing" },
    { name: "cook", re: /\bcook\b/i, needs: "cook", skill: "cooking" },
    { name: "fletch", re: /\bfletch\b|\bstring (?:a |an )?\w*\s*(?:bow|shortbow|longbow)/i, needs: "fletch", skill: "fletching" },
    { name: "craft", re: /\b(craft|spin|weave|make (?:a|an|some) \w+ (?:pot|glass|ring|amulet))\b/i, needs: "make-station", skill: "crafting" },
    { name: "mix", re: /\b(mix|brew|make (?:a|an|some) .*potion)\b/i, needs: "make-combine", skill: "herblore" },
    { name: "pickpocket", re: /\bpick-?pocket|steal from\b/i, needs: "npc-interact", skill: "thieving" },
    { name: "kill", re: /\b(kill|defeat|slay)\b/i, needs: "combat-target", skill: "combat" },
    { name: "quest", re: /\bcomplete\b.*\bquest\b|\bquest\b.*\bcomplete\b/i, needs: "questing", skill: null },
    { name: "agility", re: /\b(agility|obstacle|shortcut|climb|swing|jump|balance)\b/i, needs: "agility:lap", skill: "agility" },
    { name: "farm", re: /\b(plant|harvest|farm)\b/i, needs: "farming:make", skill: "farming" },
    { name: "buy", re: /\b(buy|purchase)\b/i, needs: "shop", skill: null },
    { name: "teleport", re: /\b(teleport|cast)\b/i, needs: "magic:cast", skill: "magic" },
];

const mechanicsOf = text => MECHANICS.filter(m => m.re.test(String(text ?? "")));

/** Quest records: `{ key, family: "quests", name, requires, stage, needs? }`. `playable`: names (any case) with a registered walkthrough. */
function quests(world, { playable = [] } = {}) {
    const have = new Set(playable.map(norm));
    const list = [...world.quests()].sort((a, b) => (a.name < b.name ? -1 : 1));
    const dependents = new Map();
    for (const q of list) for (const r of q.requirements?.quests ?? []) dependents.set(norm(r), (dependents.get(norm(r)) ?? 0) + 1);
    return list.map(q => ({ key: key("quest", q.name), family: "quests", name: q.name, members: Boolean(q.members), requires: q.requirements ?? {}, start: q.startNpc?.name ?? null,
        unlocks: dependents.get(norm(q.name)) ?? 0, ...(have.has(norm(q.name)) ? { stage: "executable", exact: true } : { stage: "discovered", needs: "walkthrough:" + q.name, why: "no walkthrough registered for " + q.name }) }));
}

/** Diary tiers with their tasks, each task tagged with the mechanics its text names. */
function diaries(world) {
    return [...world.diaries()].map(d => ({ key: key("diary", d.diary, d.tier), family: "diaries", diary: d.diary, tier: d.tier, total: d.total ?? (d.tasks ?? []).length,
        tasks: (d.tasks ?? []).map((text, i) => ({ key: key("diary", d.diary, d.tier) + ":" + (i + 1), text, mechanics: mechanicsOf(text).map(m => m.name) })), stage: "discovered", needs: "diary-journal-verification" }));
}

/** Shops: `{ key, family: "shops", name, keepers, stock }` (the SDK's static list; prices are read in the open shop). */
function shops(world) {
    return world.allShops().map(s => ({ key: key("shop", s.name ?? s.id), family: "shops", name: s.name, keepers: s.keepers ?? [], stock: (s.stock ?? []).length, stage: "discovered", needs: "shop-purchase-planning" }));
}

/**
 * How many diary tasks each mechanic would open, and how many are playable now (its capability is executable in the registry).
 * `executable`: a set of capability names the registry can run. Tasks naming no mechanic are `unclassified`, never guessed.
 */
function taskCoverage(diaryRecords, executable = new Set()) {
    const out = { tasks: 0, unclassified: 0, byMechanic: {}, playableNow: 0, firstGap: null };
    for (const d of diaryRecords) for (const t of d.tasks) {
        out.tasks += 1;
        if (!t.mechanics.length) { out.unclassified += 1; continue; }
        for (const name of t.mechanics) {
            const row = (out.byMechanic[name] ??= { tasks: 0, needs: MECHANICS.find(m => m.name === name).needs, playable: executable.has(MECHANICS.find(m => m.name === name).needs) });
            row.tasks += 1;
        }
        if (t.mechanics.every(n => executable.has(MECHANICS.find(m => m.name === n).needs))) out.playableNow += 1;
    }
    return out;
}

/** Missing walkthroughs ranked by how many other quests start from them. */
const questGaps = records => records.filter(r => r.stage !== "executable").map(r => ({ needs: r.needs, quest: r.name, unlocks: r.unlocks })).sort((a, b) => b.unlocks - a.unlocks || (a.quest < b.quest ? -1 : 1));

// Diary tasks it can play, one data row each: the task text as the diary lists it (queries.diaryStates), the place the game counts it
// in (`box`, from TSPS's own diary code, cited per row; null: anywhere) and its phases, each a reusable action: `gather` (a TSPS
// method, in the place; `carry`: the phase is done once it holds the product cut there), `burn` (logs it carries, lit in the place)
// and `browse` (open a shop TSPS lists); a gather phase's `locs` narrows the method's objects to the ones the task names (the dying tree
// of the normal-tree method). Levels come from the methods. Done: the diary tab's count rises after a phase (diaryCount).
// SDK row: TSPS keeps these areas in its diary plugins only; a read of a task's area would replace the copies.
const DIARY_TASKS = [
    // LumbridgeDraynorDiary.AchievementDiaries.js: an oak chopped, then oak logs burnt, both inside map square 50,50.
    { key: "diary:lumbridge:easy:oak", diary: "Lumbridge & Draynor", tier: "easy", text: /chop and burn some oak logs in lumbridge/i,
        box: { x0: 3200, y0: 3200, x1: 3263, y1: 3263, z: 0 },
        steps: [{ act: "gather", skill: "woodcutting", method: "oak", carry: "Oak logs" }, { act: "burn", skill: "firemaking", logs: "Oak logs" }] },
    // LumbridgeDraynorDiary.AchievementDiaries.js AREAS.alKharidMine: iron ore mined there.
    { key: "diary:lumbridge:easy:iron", diary: "Lumbridge & Draynor", tier: "easy", text: /mine some iron ore at the al kharid mine/i,
        box: { x0: 3284, y0: 3275, x1: 3312, y1: 3330, z: 0 }, steps: [{ act: "gather", skill: "mining", method: "iron rocks" }] },
    // VarrockDiary.AchievementDiaries.js SOUTH_EAST_MINE: iron rocks mined there.
    { key: "diary:varrock:easy:iron", diary: "Varrock", tier: "easy", text: /mine some iron in the south east mining patch/i,
        box: { x0: 3278, y0: 3360, x1: 3296, y1: 3378, z: 0 }, steps: [{ act: "gather", skill: "mining", method: "iron rocks" }] },
    // VarrockDiary.AchievementDiaries.js: Thessalia's shop opened (by Trade or her dialogue).
    { key: "diary:varrock:easy:thessalia", diary: "Varrock", tier: "easy", text: /browse thessalia's store/i, box: null,
        steps: [{ act: "browse", shop: "Thessalia's Fine Clothes." }] },
    // FaladorDiary.AchievementDiaries.js: Sarah's shop opened.
    { key: "diary:falador:easy:sarah", diary: "Falador", tier: "easy", text: /browse sarah's farm shop/i, box: null,
        steps: [{ act: "browse", shop: "Sarah's Farming shop." }] },
    // LumbridgeDraynorDiary.AchievementDiaries.js woodcut: willow logs cut inside map square 48,50 (Draynor Village).
    // A medium task on the tab (seen live: the medium count rose to 1 as the probe chopped; read as easy, it never counted).
    { key: "diary:lumbridge:medium:willow", diary: "Lumbridge & Draynor", tier: "medium", text: /chop some willow logs in draynor village/i,
        box: { x0: 3072, y0: 3200, x1: 3135, y1: 3263, z: 0 }, steps: [{ act: "gather", skill: "woodcutting", method: "willow" }] },
    // VarrockDiary.AchievementDiaries.js chopped: a "Dying tree" (Woodcutting's normal-tree method) chopped inside LUMBER_YARD.
    { key: "diary:varrock:easy:dying-tree", diary: "Varrock", tier: "easy", text: /chop down a dying tree in the lumber yard/i,
        box: { x0: 3290, y0: 3488, x1: 3325, y1: 3520, z: 0 }, steps: [{ act: "gather", skill: "woodcutting", method: "normal tree", locs: ["Dying tree"] }] },
    // FaladorDiary.AchievementDiaries.js onWoodcuttingSuccess / onFiremakingSuccess: willow logs chopped, then burnt within ten minutes,
    // both inside TAVERLEY.
    { key: "diary:falador:medium:willow", diary: "Falador", tier: "medium", text: /chop and burn some willow logs in taverley/i,
        box: { x0: 2860, y0: 3380, x1: 2960, y1: 3480, z: 0 },
        steps: [{ act: "gather", skill: "woodcutting", method: "willow", carry: "Willow logs" }, { act: "burn", skill: "firemaking", logs: "Willow logs" }] },
    // A lap of a course, as each course declares its own diary task (skills/agility/courses/*.Agility.js `diaryTask`; the task's text
    // from achievement-diaries.json). Barbarian Outpost and Canifis are left out: a quest opens them in OSRS, not checked here.
    { key: "diary:lumbridge:easy:draynor-lap", diary: "Lumbridge & Draynor", tier: "easy", text: /complete a lap of the draynor village agility course/i,
        box: null, steps: [{ act: "lap", skill: "agility", course: "draynor" }] },
    { key: "diary:lumbridge:medium:alkharid-lap", diary: "Lumbridge & Draynor", tier: "medium", text: /complete a lap of the al kharid agility course/i,
        box: null, steps: [{ act: "lap", skill: "agility", course: "alkharid" }] },
    { key: "diary:western:easy:gnome-lap", diary: "Western Provinces", tier: "easy", text: /complete a lap of the gnome agility course/i,
        box: null, steps: [{ act: "lap", skill: "agility", course: "gnome" }] },
    { key: "diary:falador:hard:rooftop-lap", diary: "Falador", tier: "hard", text: /complete a lap of the falador rooftop agility course/i,
        box: null, steps: [{ act: "lap", skill: "agility", course: "falador" }] },
];
const inBox = (t, b) => !b || (t && t.x >= b.x0 && t.x <= b.x1 && t.y >= b.y0 && t.y <= b.y1 && (t.z ?? 0) === (b.z ?? 0));
const centreOf = b => ({ x: (b.x0 + b.x1) >> 1, y: (b.y0 + b.y1) >> 1, z: b.z ?? 0 });

// The TSPS method a phase plays (gather: the method by name; burn: the Firemaking row that burns those logs).
const methodOf = (world, st) => st.act === "lap" ? world.methods("agility").find(m => m.at?.course === st.course) : st.act === "gather" ? world.methods(st.skill).find(m => norm(m.name) === norm(st.method))
    : st.act === "burn" ? world.methods(st.skill).find(m => norm(m.name) === norm(st.logs)) : null;

// Every level a diary task needs, from the methods TSPS lists ({skill, level}; the planner's steps toward it).
function diaryNeeds(row, world) {
    return row.steps.map(st => [st.skill, methodOf(world, st)]).filter(([skill, m]) => skill && m).map(([skill, m]) => ({ skill, level: m.level ?? 1 }));
}
// How many of the tier's tasks the diary tab shows done (queries.diaryStates; the client is told the count, not which): a rise after
// the task is how it knows the game counted it.
// Which rows the diary journal shows done. The journal (the diary tab's row opens it) strikes a done task through (<str>), its text
// wrapped over one or more lines: struck lines in a row are joined, then each row's text is looked for in them.
function journalDone(lines, rows = DIARY_TASKS) {
    const struck = []; let run = null;
    for (const line of lines ?? []) {
        const text = typeof line === "string" && line.startsWith("<str>") ? line.slice(5).replace(/<[^>]+>/g, "").trim() : null;
        if (!text) { run = null; continue; }
        if (run) run.push(text); else struck.push(run = [text]);
    }
    const texts = struck.map(r => r.join(" "));
    return rows.filter(r => texts.some(t => r.text.test(t))).map(r => r.key);
}
const diaryCount = (states, row) => (states ?? []).find(s => norm(s.name ?? s.diary) === norm(row.diary) && norm(s.tier) === norm(row.tier))?.done ?? null;

// The first level a pinned diary task still lacks ({skill, level}), so the character trains it as a player would, never granted.
function diaryGap(row, { world, levels = {} }) {
    return diaryNeeds(row, world).find(n => (levels[n.skill] ?? 1) < n.level) ?? null;
}

/**
 * The next step of a diary task: its first phase not yet done (`phase`, remembered by the player entry; `chopped` is phase 1 of a
 * chop-and-burn), with its tool first (`getItem`), in the place. Idle with `why` when a level, a method or a place is missing.
 */
function diaryStep(row, { world, here, levels = {}, has = () => false, hasTool = () => false, getItem = () => null, chopped = false, phase = null, shopKeepers = () => [], nearby = [] }) {
    const base = { diary: row.key };
    const gap = diaryGap(row, { world, levels });
    if (gap) {
        const all = diaryNeeds(row, world);
        return { ...base, do: "idle", why: "needs " + all.map(n => n.skill + " " + n.level).join(" and ") };
    }
    let at = phase ?? (chopped ? 1 : 0);
    // A phase whose product it no longer holds starts over (the logs were banked or dropped).
    while (at > 0 && row.steps[at - 1].carry && !has(row.steps[at - 1].carry)) at -= 1;
    const st = row.steps[Math.min(at, row.steps.length - 1)];
    const m = methodOf(world, st);
    if (st.act !== "browse" && !m) return { ...base, do: "idle", why: "the catalogue has no " + (st.method ?? st.logs) + " any more" };
    const centre = row.box ? centreOf(row.box) : here;
    if (st.act === "burn") {
        if (!hasTool("Tinderbox")) return getItem("Tinderbox") ?? { ...base, do: "idle", why: "no way found to get a tinderbox" };
        return { ...base, skill: st.skill, phase: at, do: "burn", logs: [st.logs], at: inBox(here, row.box) ? null : centre, within: row.box, why: "burns the " + st.logs.toLowerCase() + " it cut in the place" };
    }
    if (st.act === "lap") {
        // One lap of the course counts (Agility: its obstacles in order, from its first one on the map).
        const course = (world.courses?.() ?? []).find(c => c.key === st.course);
        // On its roofs already (logged in mid-lap): the lap goes on from the obstacle in view (seen live: Tamsin idled on Draynor's roof).
        const on = course ? Agility.resumeOn(course, here, nearby) : null;
        if (on) return { ...base, skill: "agility", phase: at, do: "lap", method: m.name, course: course.key, obstacles: on.obstacles, resumeAt: on.at,
            area: { name: course.name, x: here.x, y: here.y, z: here.z }, k: Places.key("course", on.loc.x, on.loc.y, course.key), laps: 1, sessionMinutes: 5,
            why: "carries on along the " + m.name + " for the diary, from obstacle " + (on.at + 1) };
        const start = course ? world.courseStart?.(course) ?? null : null;
        if (!start) return { ...base, do: "idle", why: "no start known for the " + m.name };
        return { ...base, skill: "agility", phase: at, do: "lap", method: m.name, course: course.key, obstacles: Agility.groups(course.obstacles),
            area: { name: course.name, x: start.x, y: start.y, z: start.z ?? 0 }, k: Places.key("course", start.x, start.y, course.key), laps: 1, sessionMinutes: 5,
            why: "runs a lap of the " + m.name + " for the diary" };
    }
    if (st.act === "browse") {
        const keepers = shopKeepers(st.shop);
        if (!keepers.length) return { ...base, do: "idle", why: "no keeper of " + st.shop + " known" };
        return { ...base, phase: at, do: "browse", shop: st.shop, keepers, why: "browses " + st.shop.replace(/\.$/, "") + " for the diary" };
    }
    const tool = (m.tools ?? [])[0] ?? [];
    // The best of the tools TSPS lists that its levels allow and it knows a way to get, working down (World.toolOrder: a Mining-40
    // diarist buys a rune pickaxe, not a bronze one; a felling axe is listed first and sold nowhere).
    if (tool.length && !tool.some(n => hasTool(n))) {
        for (const n of toolOrder(world, tool).order) { const got = getItem(n); if (got) return got; }
        return { ...base, do: "idle", why: "no way found to get a " + tool[0].toLowerCase() };
    }
    const locs = st.locs ?? m.at.locs;
    const re = new RegExp("^(" + locs.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")$", "i");
    const spot = world.sites(re, centre, 12, { anyFloor: true }).find(t => inBox(t, row.box));
    if (!spot) return { ...base, do: "idle", why: "no " + locs[0].toLowerCase() + " inside the place" };
    return { ...base, skill: st.skill, phase: at, do: "gather", method: m.name, target: spot.name, targets: locs, option: m.at.option, products: m.outputs,
        area: { x: spot.x, y: spot.y, z: spot.z ?? 0 }, sessionMinutes: 1, why: (st.carry ? "cuts " : "gathers ") + m.outputs[0].toLowerCase() + " in the place for the diary" };
}

// A diary task that failed three cycles running (its shopkeeper is not on the map, a place it cannot reach) is set aside for six
// hours, as a player gives up on a task for the day: the planner picks the next one (seen live: a bot browsed for a
// Thessalia TSPS does not spawn under her name). `stuck`: life.diaryStuck, { key: { fails, at } }.
const ASIDE_FAILS = 3, ASIDE_MS = 6 * 3600000;
const diaryAside = (stuck, key, now) => (stuck?.[key]?.fails ?? 0) >= ASIDE_FAILS && now - (stuck[key].at ?? 0) < ASIDE_MS;
/** The next diaryStuck after a diary step's verdict: counted or settled clears it, any other outcome adds a failure. */
function diaryStuckAfter(stuck = {}, key, { counted, settled }, now) {
    if (!key) return stuck;
    const { [key]: was, ...rest } = stuck;
    if (counted || settled) return rest;
    return { ...rest, [key]: { fails: (was && now - (was.at ?? 0) < ASIDE_MS ? was.fails : 0) + 1, at: now } };
}

module.exports = { diaryAside, diaryStuckAfter, ASIDE_FAILS, DIARY_TASKS, journalDone, diaryStep, diaryGap, diaryNeeds, diaryCount, inBox, MECHANICS, mechanicsOf, quests, diaries, shops, taskCoverage, questGaps, key, norm };
