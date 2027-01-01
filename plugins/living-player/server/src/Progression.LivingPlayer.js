"use strict";

// Persistent progression (plan: "Persistent progression plan"). From a lifetime ambition to one concrete step the chooser can act on:
//
//   ambitions -> parent goals (catalogue keys, kept across sessions) -> requirement tree -> reachable steps (a skill to a level, a quest
//   it can start, a combat level) -> filter (build, method, deferred) -> score (each distinct parent once) -> one step with a stop rule
//
// Pure: no SDK. The plugin hands in the catalogue and its lookups (living-knowledge), the levels and quest states it read, the account's
// rules, the chooser's adapters and the saved progress from its note. The step is a preference for the chooser (Choices.choose `goal`),
// never an order: safety, account rules and a manual priority come first, and an unplayable step leaves the chooser free.

// Old helper (Decide.propose): the skill to raise next for a maxer (lowest first) or a specialist (highest first).
function trainingGoal(skills, aspiration) {
    const unfinished = skills.filter(s => s.baseLevel < 99);
    const direction = aspiration === "specialist" ? -1 : 1;
    unfinished.sort((a, b) => direction * (a.baseLevel - b.baseLevel) || a.name.localeCompare(b.name));
    const target = unfinished[0];
    if (!target) return null;
    return { skill: target.name, nextLevel: target.baseLevel + 1 };
}

const VERSION = 1;
const MELEE = ["attack", "strength", "defence"];
// Ambitions the catalogue can measure, and the families they pick a parent goal from. The rest are kept, reported "no evidence yet".
const FROM_FAMILY = { "boss completion": ["bosses"], "pet hunting": ["bosses"], "combat achievements": ["bosses", "raids"], "collection log": ["raids", "bosses"] };
const UNTRACKED = new Set(["achievement diaries", "music cape", "every region"]);
const SCORE = { likes: 1, dislikes: -1.5, noTimeForQuest: -3, minutesForQuest: 20, abandoned: -3, carriesOn: 1.5, weakest: 1, gapPer10: -0.5, gapCap: -3 };
const DEPTH = 12;

function tie(seed, key) {
    let h = 2166136261;
    for (const ch of String(seed) + "|" + key) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0) / 4294967296;
}

/** The combat level the client shows, from the base levels (OSRS formula). */
function combatLevel(l = {}) {
    const v = k => l[k] ?? (k === "hitpoints" ? 10 : 1);
    const base = 0.25 * (v("defence") + v("hitpoints") + Math.floor(v("prayer") / 2));
    const melee = 0.325 * (v("attack") + v("strength"));
    const range = 0.325 * Math.floor(v("ranged") * 1.5);
    const mage = 0.325 * Math.floor(v("magic") * 1.5);
    return Math.floor(base + Math.max(melee, range, mage));
}

/** Requirement helpers built once from the catalogue (or given by living-knowledge). */
const worlds = new WeakMap(); // one index per catalogue array: the catalogue is shared by every account, the observations are not
function world({ catalogue = [], lookup = null, requirementsOf = null } = {}) {
    // Cached per catalogue and per requirement function: a learned requirement (a refusal) swaps the function, so the world is rebuilt.
    const hit = worlds.get(catalogue);
    if (hit && hit.reqs === requirementsOf) return hit.w;
    const w = buildWorld({ catalogue, lookup, requirementsOf });
    if (catalogue.length) worlds.set(catalogue, { w, reqs: requirementsOf });
    return w;
}
function buildWorld({ catalogue, lookup, requirementsOf }) {
    const byKey = new Map(catalogue.map(e => [e.key, e]));
    const look = lookup ?? (k => byKey.get(k) ?? null);
    const reqs = requirementsOf ?? (k => look(k)?.requires?.quests ?? []);
    // Breakpoints: every level a catalogue entry asks of a skill, so a maxer's next milestone is the next thing that opens.
    const breaks = {};
    for (const e of catalogue) for (const s of e.requires?.skills ?? []) (breaks[s.skill] ??= new Set()).add(s.level);
    for (const k of Object.keys(breaks)) breaks[k] = [...breaks[k]].sort((a, b) => a - b);
    return { catalogue, lookup: look, requirementsOf: reqs, breaks };
}

/** The next useful level of a skill: the next level something asks for, within 10 levels, else 10 on (never past 99). */
function nextBreak(w, skill, level) {
    const next = (w.breaks[skill] ?? []).find(l => l > level && l <= level + 10);
    return Math.min(99, next ?? level + 10);
}

/**
 * What still stands between the character and `key`: unmet skill levels, combat level and quests it could start now (every quest it
 * needs first is done), anywhere in the tree. Circular or too-deep requirements come back as `blocked`. Items, kills and prose
 * requirements are execution's concern and come back as `notes`.
 */
function expand(w, key, { levels = {}, done = () => null, combat = 3 } = {}) {
    const needs = [], blocked = [], notes = [], alternatives = [];
    const visiting = [];
    const walk = (k, depth) => {
        if (visiting.includes(k)) { blocked.push("circular: " + [...visiting, k].join(" -> ")); return false; }
        if (depth > DEPTH) { blocked.push("too deep at " + k); return false; }
        const e = w.lookup(k);
        if (!e) { blocked.push("unknown " + k); return false; }
        visiting.push(k);
        const r = e.requires ?? {};
        let ready = true;
        for (const s of r.skills ?? []) if ((levels[s.skill] ?? 1) < s.level) { needs.push({ kind: "skill", skill: s.skill, level: s.level, via: k }); ready = false; }
        if (r.combat && combat < r.combat) { needs.push({ kind: "combat", level: r.combat, via: k }); ready = false; }
        const quests = w.requirementsOf(k) ?? [];
        for (const q of quests) if (done(q) !== true && !walk(q, depth + 1)) ready = false;
        if (r.anyOf?.length) {
            const unmet = g => (g.quests ?? []).filter(q => done(q) !== true).length + (g.skills ?? []).filter(s => (levels[s.skill] ?? 1) < s.level).length + (g.other?.length ? 100 : 0);
            const groups = r.anyOf.map((g, i) => ({ g, i, n: unmet(g) })).sort((a, b) => a.n - b.n || a.i - b.i);
            if (groups[0].n > 0) {
                ready = false;
                const pick = groups[0].g;
                if (groups[0].n >= 100) notes.push(k + ": an alternative needs " + (pick.other ?? []).join(", "));
                for (const s of pick.skills ?? []) if ((levels[s.skill] ?? 1) < s.level) needs.push({ kind: "skill", skill: s.skill, level: s.level, via: k });
                for (const q of pick.quests ?? []) if (done(q) !== true) walk(q, depth + 1);
                if (groups.length > 1) alternatives.push({ at: k, others: groups.length - 1 });
            }
        }
        if (r.questPoints) notes.push(k + ": " + r.questPoints + " quest points (not read)");
        for (const it of r.items ?? []) notes.push(k + ": item " + it);
        visiting.pop();
        // A quest whose own requirements are met is something it can start now.
        if (ready && e.family === "quests" && done(k) !== true) needs.push({ kind: "quest", key: k, via: k });
        return ready && done(k) === true;
    };
    const root = w.lookup(key);
    if (root?.family === "skills") {
        // A skill has no requirements of its own in the catalogue; a learned one (a game refusal) names quests it needs first.
        for (const q of w.requirementsOf(key) ?? []) if (done(q) !== true) walk(q, 1);
        return { needs, blocked, notes, alternatives };
    }
    const ready = walk(key, 0);
    // A goal that is not a quest (a boss, a raid) with nothing left to meet is ready to attempt.
    if (root && root.family !== "quests" && !blocked.length && !needs.length && !ready) needs.push({ kind: "attempt", key, via: key });
    return { needs, blocked, notes: [...new Set(notes)].slice(0, 12), alternatives };
}

/** Effort left to a goal (to pick a boss or raid parent): skill gaps in tens, quests and combat. */
function effort(w, key, obs) {
    const { needs, blocked } = expand(w, key, obs);
    if (blocked.length) return Infinity;
    return needs.reduce((n, x) => n + (x.kind === "skill" ? (x.level - (obs.levels?.[x.skill] ?? 1)) / 10 : x.kind === "combat" ? (x.level - obs.combat) / 5 : 1), 0);
}

/**
 * Parent goals for this character, kept across sessions: the saved parents still unmet, then one per ambition it holds (the wish of a
 * plan first). A quest cape's parent is the next quest of the optimal guide it can work toward; a max cape is every trainable skill;
 * boss and log hunters pick the nearest boss or raid (its own seed breaks ties) and keep it.
 */
function parents(w, { persona = {}, rules = {}, saved = null, wish = null, guide = [], obs, seed = "", diaries = [] }) {
    const out = [], seen = new Set();
    const add = p => { if (!seen.has(p.key)) { seen.add(p.key); out.push(p); } };
    const finished = k => w.lookup(k)?.family === "quests" && obs.done(k) === true;
    // A wish is a key, or `{ key, target }` for a skill level ("skills/agility" to 60).
    const wished = typeof wish === "string" ? { key: wish } : wish;
    if (wished?.key && w.lookup(wished.key) && !finished(wished.key)) add({ key: wished.key, ...(wished.target ? { target: wished.target } : {}), ambition: "wish", priority: wished.priority ?? 3 });
    for (const o of saved?.parents ?? []) if (o.ambition === "wish" && o.key !== wished?.key && w.lookup(o.key) && !finished(o.key)) add(o);
    const kept = new Map((saved?.parents ?? []).map(p => [p.ambition, p]));
    // A maxing aspiration (Persona: "raise every skill it can") is a max cape in all but name, at the lowest priority, unless it
    // already holds the ambition. This replaces the old four-skill milestone helper (Goals.lowest) for maxers.
    const ambitions = [...(persona.ambitions ?? [])];
    if (persona.aspiration === "maxing" && !ambitions.some(a => a.kind === "max cape")) ambitions.push({ kind: "max cape", priority: 1 });
    for (const a of ambitions) {
        // Achievement diaries: the first diary task it can play (Objectives.DIARY_TASKS) and has not done; none left, untracked as before.
        // The one nearest to ready: the fewest levels still to train (a browse first, then iron at 15, ...); ties keep the list's order.
        const short = d => (d.needs ?? []).reduce((n, x) => n + Math.max(0, x.level - (obs.levels?.[x.skill] ?? 1)), 0);
        const task = a.kind === "achievement diaries" ? diaries.filter(d => !d.done).map((d, i) => [d, short(d), i]).sort((x, y) => x[1] - y[1] || x[2] - y[2])[0]?.[0] ?? null : null;
        if (task) { add({ key: "ambition/achievement diaries", ambition: a.kind, priority: a.priority, diary: task.key, needs: task.needs ?? [] }); continue; }
        if (UNTRACKED.has(a.kind)) { add({ key: "ambition/" + a.kind, ambition: a.kind, priority: a.priority, untracked: true }); continue; }
        if (a.kind === "max cape") { add({ key: "ambition/max cape", ambition: a.kind, priority: a.priority, skills: true }); continue; }
        const old = kept.get(a.kind);
        if (a.kind === "quest cape") {
            // Every quest counts toward the cape: any quest it can start now is a step; the next quest of the optimal guide also
            // pulls in what it still needs (its own skill levels and earlier quests).
            const order = guide.length ? guide.map(g => g.key ?? g) : w.catalogue.filter(e => e.family === "quests").map(e => e.key);
            const next = order.find(k => w.lookup(k) && obs.done(k) !== true && effort(w, k, obs) < Infinity) ?? null;
            add({ key: "ambition/quest cape", ambition: a.kind, priority: a.priority, quests: true, next });
            continue;
        }
        if (old && w.lookup(old.key) && !finished(old.key)) { add({ ...old, priority: a.priority }); continue; }
        const families = FROM_FAMILY[a.kind];
        if (families) {
            const options = w.catalogue.filter(e => families.includes(e.family) && (e.requires || w.requirementsOf(e.key)?.length) && !(rules.combat === false))
                .map(e => ({ key: e.key, cost: effort(w, e.key, obs), t: tie(seed, e.key) })).filter(o => o.cost < Infinity).sort((x, y) => x.cost - y.cost || y.t - x.t);
            if (options[0]) add({ key: options[0].key, ambition: a.kind, priority: a.priority });
            else add({ key: "ambition/" + a.kind, ambition: a.kind, priority: a.priority, untracked: true });
        }
    }
    return out;
}

/** Whether a step's stop rule is met now. */
function met(step, obs) {
    if (!step) return false;
    if (step.kind === "skill") return (obs.levels[step.skill] ?? 1) >= step.target;
    if (step.kind === "combat") return obs.combat >= step.target;
    if (step.kind === "quest") return obs.done(step.key) === true;
    return false;
}

const leafKey = n => n.kind === "skill" ? "skills/" + n.skill : n.kind === "combat" ? "combat" : n.key;

/**
 * The plan for this decision. Returns `{ parents, step, alternatives, missing, forbidden, deferred, blocked, retired, notes }`:
 * `step` is `{ key, kind, skill?, target, activity, entry, parents, score, why, stop }` or null when no reachable step can be played.
 */
function plan(input) {
    const { persona = {}, rules = {}, registry = [], saved = null, minutesLeft = Infinity, now = 0, abandoned = () => false, wish = null, guide = [] } = input;
    const w = input.world ?? world(input);
    const levels = input.levels ?? {};
    const obs = { levels, done: input.done ?? (() => null), combat: input.combatLevel ?? combatLevel(levels) };
    const seed = input.seed ?? persona.seed ?? persona.name ?? "";
    const retired = [];
    if (saved?.step && met(saved.step, obs)) retired.push({ key: saved.step.key, target: saved.step.target, for: saved.step.parents, at: now });
    const ps = parents(w, { persona, rules, saved, wish, guide, obs, seed, diaries: input.diaries ?? [] });
    let diaryReady = null;
    const leaves = new Map(), blocked = [], notes = [], unsupported = [];
    const addLeaf = (n, parent) => {
        const k = leafKey(n);
        const l = leaves.get(k) ?? leaves.set(k, { kind: n.kind, key: k, skill: n.skill, targets: [], parents: new Map() }).get(k);
        l.targets.push({ level: n.level ?? null, parent: parent.key });
        l.parents.set(parent.key, parent);
    };
    for (const p of ps) {
        if (p.diary) {
            // A diary task: the levels it needs are steps; with all of them, the task itself is ready to play (the player entry plays it).
            const short = p.needs.filter(n => (levels[n.skill] ?? 1) < n.level);
            if (!short.length) diaryReady ??= p.diary;
            for (const n of short) addLeaf({ kind: "skill", skill: n.skill, level: n.level, via: p.key }, p);
            continue;
        }
        if (p.untracked) { unsupported.push({ parent: p.key, why: "no client-visible evidence or catalogue entries for " + p.ambition + " yet" }); continue; }
        if (p.skills) {
            for (const e of w.catalogue.filter(e => e.family === "skills")) {
                const s = e.key.slice(7), l = levels[s] ?? 1;
                if (l < 99) addLeaf({ kind: "skill", skill: s, level: nextBreak(w, s, l), via: p.key }, p);
            }
            continue;
        }
        if (p.quests) {
            for (const e of w.catalogue) {
                if (e.family !== "quests" || obs.done(e.key) === true) continue;
                const x = expand(w, e.key, obs);
                if (!x.blocked.length && x.needs.length === 1 && x.needs[0].kind === "quest" && x.needs[0].key === e.key) addLeaf(x.needs[0], p);
            }
            if (p.next) {
                const guideParent = { key: p.next, ambition: p.ambition, priority: p.priority };
                const x = expand(w, p.next, obs);
                for (const n of x.needs) addLeaf(n, guideParent);
                notes.push(...x.notes);
            }
            continue;
        }
        if (w.lookup(p.key)?.family === "skills") {
            // A skill objective (a wish, "Agility 60"): its own target, else the next breakpoint.
            const s = p.key.slice(7), l = levels[s] ?? 1;
            if (l < (p.target ?? 99)) addLeaf({ kind: "skill", skill: s, level: p.target ?? nextBreak(w, s, l), via: p.key }, p);
            else retired.push({ key: p.key, target: p.target, done: true, at: now });
            continue;
        }
        const x = expand(w, p.key, obs);
        if (x.blocked.length) { blocked.push({ parent: p.key, why: x.blocked[0] }); continue; }
        notes.push(...x.notes);
        if (!x.needs.length) { retired.push({ key: p.key, done: true, at: now }); continue; }
        for (const n of x.needs) addLeaf(n, p);
    }
    // A skill the game refused until a quest is done (learned from a refusal): the quest's own steps stand in for it, for the same parents.
    const gated = [];
    for (const l of [...leaves.values()]) {
        if (l.kind !== "skill") continue;
        const need = (w.requirementsOf("skills/" + l.skill) ?? []).filter(k => obs.done(k) !== true);
        if (!need.length) continue;
        l.gated = need;
        gated.push({ key: l.key, quests: need });
        for (const k of need) {
            const x = expand(w, k, obs);
            if (x.blocked.length) { blocked.push({ parent: l.key, why: x.blocked[0] }); continue; }
            notes.push(...x.notes);
            for (const n of x.needs) for (const p of l.parents.values()) addLeaf(n, p);
        }
    }
    // One target per skill: the nearest level any parent asks for; a parent asking more still gains from it.
    for (const l of leaves.values()) {
        const lv = l.targets.map(t => t.level).filter(v => v != null);
        l.target = lv.length ? Math.min(...lv) : null;
        l.then = lv.length ? Math.max(...lv) : null;
    }
    const entryOf = l => {
        if (l.kind === "skill") return w.lookup("skills/" + l.skill) ?? { key: "skills/" + l.skill, name: l.skill, family: "skills" };
        if (l.kind === "combat") {
            const melee = MELEE.filter(s => !rules.trains || rules.trains(s, levels[s] ?? 1)).sort((a, b) => (levels[a] ?? 1) - (levels[b] ?? 1) || a.localeCompare(b))[0];
            return melee ? w.lookup("skills/" + melee) ?? { key: "skills/" + melee, name: melee, family: "skills" } : null;
        }
        return w.lookup(l.key);
    };
    const deferred = [], forbidden = [], missing = [], scored = [];
    const trainable = Object.keys(levels).filter(s => !rules.trains || rules.trains(s, levels[s]));
    const lowest = trainable.length ? Math.min(...trainable.map(s => levels[s])) : null;
    // "Weakest" means something only when few skills share the lowest level (a fresh account's 1s are all equally weak).
    const atLowest = trainable.filter(s => levels[s] === lowest).length;
    const weakestMeans = atLowest > 0 && atLowest * 2 < trainable.length;
    const guideAt = new Map(guide.map((g, i) => [g.key ?? g, i]));
    // The build first: a step it may never take is forbidden, and a goal that needs one (not a whole cape, which simply skips it) is
    // impossible for this build, so nothing else is done in its name.
    const build = "a " + (rules.build ?? "this") + " build";
    const refuse = l => {
        if (!entryOf(l)) return build + " trains no melee skill";
        if (l.kind === "skill" && rules.trains && !rules.trains(l.skill, levels[l.skill] ?? 1)) return build + " does not train " + l.skill;
        if (l.kind === "skill" && rules.caps?.[l.skill] != null && l.target > rules.caps[l.skill]) return build + " keeps " + l.skill + " at " + rules.caps[l.skill];
        if ((l.kind === "combat" || l.kind === "attempt") && rules.combat === false) return build + " does not fight";
        return null;
    };
    const impossible = new Map();
    for (const l of leaves.values()) {
        const no = refuse(l);
        if (!no) continue;
        l.refused = no;
        forbidden.push({ key: l.key, for: [...l.parents.keys()], why: no });
        for (const p of l.parents.values()) if (!p.skills && !p.quests && !impossible.has(p.key)) impossible.set(p.key, no + " (needs " + (l.kind === "skill" ? l.skill + " " + l.target : l.kind === "combat" ? "combat " + l.target : l.key) + ")");
    }
    for (const [parent, why] of impossible) blocked.push({ parent, why });
    for (const l of leaves.values()) {
        if (l.refused || l.gated) continue;
        const entry = entryOf(l);
        const parentsList = [...l.parents.values()].filter(p => !impossible.has(p.key));
        if (!parentsList.length) continue;
        const forWhat = parentsList.map(p => p.key);
        const hold = saved?.blockers?.[l.key];
        if (hold && hold.until > now) { deferred.push({ key: l.key, for: forWhat, why: hold.why, until: hold.until }); continue; }
        const offer = registry.filter(a => a.family === entry.family).map(a => a.offers(entry)).find(Boolean) ?? null;
        if (!offer) { missing.push({ key: l.key, target: l.target, for: forWhat, why: "no supported method for " + (l.kind === "skill" ? l.skill + " " + l.target : entry.name) }); continue; }
        // Each distinct parent counts once, however many of its paths need this step.
        // A whole-cape parent (every skill, every quest) gives each of its many steps half its weight.
        let score = parentsList.reduce((n, p) => n + (p.skills || p.quests ? p.priority * 0.5 : p.priority), 0);
        const why = parentsList.map(p => "towards " + (w.lookup(p.key)?.name ?? p.ambition) + (p.ambition !== "wish" && !p.skills && !p.quests ? " (" + p.ambition + ")" : ""));
        const a = offer.activity, like = persona.likes?.[a] ?? 0;
        if (like > 0) { score += SCORE.likes; why.push("likes " + a); } else if (like < 0) { score += SCORE.dislikes; why.push("dislikes " + a + ", but it leads somewhere"); }
        if (l.kind === "skill") {
            const gap = l.target - (levels[l.skill] ?? 1);
            score += Math.max(SCORE.gapCap, SCORE.gapPer10 * gap / 10);
            if (weakestMeans && parentsList.some(p => p.skills) && (levels[l.skill] ?? 1) === lowest) { score += SCORE.weakest; why.push("its weakest skill"); }
        }
        if (l.kind === "quest" && minutesLeft < SCORE.minutesForQuest) { score += SCORE.noTimeForQuest; why.push("not enough time left for a quest"); }
        if (abandoned(a)) { score += SCORE.abandoned; why.push("gave " + a + " up lately"); }
        if (saved?.step?.key === l.key && !met(saved.step, obs)) { score += SCORE.carriesOn; why.push("carries on toward it"); }
        const stop = l.kind === "skill" ? { skill: l.skill, level: l.target } : l.kind === "combat" ? { combat: l.target } : l.kind === "quest" ? { quest: l.key } : { attempt: l.key };
        scored.push({ key: l.key, kind: l.kind, ...(l.skill ? { skill: l.skill } : {}), target: l.target, then: l.then, activity: a, entry: entry.key, offer,
            parents: forWhat, score: Math.round(score * 100) / 100, why, stop, t: tie(seed, l.key) });
    }
    // A quest cape follows its guide: of the quests it can play now, the earliest in the guide gets the cape's full weight.
    const capeQuests = scored.filter(s => s.kind === "quest" && s.parents.includes("ambition/quest cape")).sort((x, y) => (guideAt.get(x.key) ?? 1e9) - (guideAt.get(y.key) ?? 1e9));
    if (capeQuests[0]) {
        const cape = ps.find(p => p.quests);
        capeQuests[0].score = Math.round((capeQuests[0].score + cape.priority * 0.5) * 100) / 100;
        capeQuests[0].why.push("next in its quest guide");
    }
    scored.sort((x, y) => y.score - x.score || y.t - x.t);
    const step = scored[0] ?? null;
    return {
        parents: ps.map(p => ({ key: p.key, ambition: p.ambition, priority: p.priority, ...(p.target ? { target: p.target } : {}), ...(p.next ? { next: p.next } : {}), ...(p.untracked ? { untracked: true } : {}) })),
        step: step ? (({ t, ...s }) => s)(step) : null,
        alternatives: scored.slice(1, 4).map(s => ({ key: s.key, target: s.target, activity: s.activity, score: s.score })),
        gated, missing: missing.slice(0, 12), forbidden: forbidden.slice(0, 12), deferred, blocked, unsupported, retired,
        notes: [...new Set(notes)].slice(0, 8), diaryReady,
    };
}

/** One line for logs and the goal chain: "firemaking 55 for Tombs of Amascut". */
function label(step, lookup = () => null) {
    if (!step) return null;
    const what = step.kind === "skill" ? step.skill + " " + step.target : step.kind === "combat" ? "combat level " + step.target : lookup(step.key)?.name ?? step.key;
    const why = (step.parents ?? []).map(k => lookup(k)?.name ?? k.replace(/^ambition\//, "")).join(", ");
    return what + (why ? " for " + why : "");
}

/** What the note keeps of a plan: parents, the current step and its stop rule, recent retirements and deferrals. Compact, versioned. */
function remember(prev, result, now) {
    const old = prev?.v === VERSION ? prev : null;
    const step = result.step ? { key: result.step.key, kind: result.step.kind, ...(result.step.skill ? { skill: result.step.skill } : {}), target: result.step.target,
        parents: result.step.parents, since: old?.step?.key === result.step.key && old.step.target === result.step.target ? old.step.since : now } : null;
    const blockers = Object.fromEntries(Object.entries(old?.blockers ?? {}).filter(([, b]) => b.until > now));
    const finished = new Set(result.retired.filter(r => r.done).map(r => r.key));
    const known = new Set((old?.retired ?? []).map(r => r.key + "@" + (r.target ?? "")));
    return {
        v: VERSION,
        parents: result.parents.filter(p => !p.untracked && !finished.has(p.key) && !p.key.startsWith("ambition/")).map(p => ({ key: p.key, ambition: p.ambition, priority: p.priority, ...(p.target ? { target: p.target } : {}) })),
        step, blockers,
        retired: [...(old?.retired ?? []), ...result.retired.filter(r => !known.has(r.key + "@" + (r.target ?? "")))].slice(-20),
    };
}

/** A step that failed: deferred for a while (30 min, 4 h after three failures in a row), with the reason, so another step is tried. */
function defer(progress, key, why, now) {
    const p = progress?.v === VERSION ? progress : { v: VERSION, parents: [], step: null, blockers: {}, retired: [] };
    const count = (p.blockers?.[key]?.count ?? 0) + 1;
    return { ...p, blockers: { ...(p.blockers ?? {}), [key]: { why: String(why).slice(0, 80), count, until: now + (count >= 3 ? 240 : 30) * 60000 } } };
}

module.exports = { label, trainingGoal, VERSION, combatLevel, world, nextBreak, expand, parents, plan, met, remember, defer };
