"use strict";

// When the game refuses an action it says why in the chat. Classify that reason generally (a quest it must finish, a level, a tool or
// item, membership, no room), remember it as a learned requirement of the thing refused, and let the planner treat it like any other
// requirement: the quest becomes a step toward the goal, a level a skill target, membership a block. Pure; no skill or quest is named.
// Rules are data (RULES), checked in order; the first that matches wins. Unknown text is `other` and teaches nothing.

const RULES = [
    // "You must complete the Druidic Ritual quest to unlock the Herblore skill."
    { kind: "quest", re: /you (?:must|need to) (?:have )?(?:complete[d]?|finish(?:ed)?) (?:the )?(.+?) quest(?: to (?:unlock|use|do|start|continue|learn|access|enter) (?:the )?(.+?)(?: skill)?)?[.!]?$/i, take: m => ({ quest: m[1].trim(), what: m[2]?.trim() ?? null }) },
    // Mort Myre's gate says who to see, not for what (Wiki, Mort Myre Swamp: Nature Spirit begun opens it).
    { kind: "quest", re: /all persons wishing to enter must see drezel/i, take: () => ({ quest: "Nature Spirit", what: null }) },
    { kind: "skill", re: /you need (?:a |an )?(\w[\w ]*?) (?:level )?(?:of )?(\d+)(?: (\w+))? to /i, take: m => (/^\d+$/.test(m[2]) && m[3] ? { skill: m[3].toLowerCase(), level: Number(m[2]) } : null) },
    { kind: "skill", re: /you (?:need|require) (?:at least )?(?:level )?(\d+) (\w+)(?: (?:to|in)\b|[.!])/i, take: m => ({ skill: m[2].toLowerCase(), level: Number(m[1]) }) },
    { kind: "skill", re: /you (?:need|require) (?:a |an )?(\w+) level of (\d+)/i, take: m => ({ skill: m[1].toLowerCase(), level: Number(m[2]) }) },
    { kind: "members", re: /(?:members only|only (?:available )?(?:to|for) members|members'? (?:content|item|area)|pay-to-play|requires? (?:a )?members)/i, take: () => ({}) },
    { kind: "item", re: /you (?:will )?need (?:a |an |some )?([\w' -]+?) to (?:do|make|use|cut|light|mine|craft|fletch|smith|cook|catch)\b/i, take: m => ({ item: m[1].trim() }) },
    { kind: "space", re: /(?:inventory|backpack) is (?:too )?full|not enough (?:inventory )?space/i, take: () => ({}) },
    { kind: "reach", re: /can't reach that|cannot reach that/i, take: () => ({}) },
];

/** What one game message says about why an action failed: `{ kind, ...detail, text }`, or `{ kind: "other" }`. */
function classify(text) {
    const t = String(text ?? "").trim();
    for (const r of RULES) { const m = r.re.exec(t); if (m) { const got = r.take(m); if (got) return { kind: r.kind, ...got, text: t.slice(0, 120) }; } }
    return { kind: "other", text: t.slice(0, 120) };
}

/** The first refusal among messages (newest last), skipping `other`. */
const firstRefusal = messages => (messages ?? []).map(classify).find(r => r.kind !== "other") ?? null;

const norm = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Turn a refusal of a step into a learned requirement. `catalogue`: world entries `{ key, name, family }` to resolve names to keys.
 * The refused thing is the skill's entry when the refusal names a skill (or the step's skill), else the step's method key.
 * Returns `{ for, quests, skills, why, kind }` or null when the text teaches nothing resolvable.
 */
function learn(refusal, { step = {}, catalogue = [], now = 0 } = {}) {
    if (!refusal) return null;
    const entry = (family, name) => catalogue.find(e => e.family === family && norm(e.name) === norm(name))?.key ?? null;
    const base = { kind: refusal.kind, why: refusal.text, at: now, method: step.key ?? null };
    const skill = norm(refusal.what ?? refusal.skill ?? step.skill ?? "").replace(/ skill$/, "");
    const target = skill && catalogue.some(e => e.key === "skills/" + skill) ? "skills/" + skill : null;
    if (refusal.kind === "quest") {
        const q = entry("quests", refusal.quest);
        return { ...base, for: target ?? step.key ?? step.entry ?? null, quests: q ? [q] : [], unknownQuest: q ? null : refusal.quest };
    }
    if (refusal.kind === "skill") return { ...base, for: step.key ?? null, skills: [{ skill: refusal.skill, level: refusal.level }] };
    if (refusal.kind === "members") return { ...base, for: target ?? step.key ?? null, members: true };
    if (refusal.kind === "item") return { ...base, for: step.key ?? null, items: [refusal.item] };
    return null;
}

/** Merge a learned requirement into the note's `learned` map (by refused key), keeping what is already known. */
function remember(learned, l) {
    if (!l?.for) return learned ?? {};
    const old = learned?.[l.for] ?? {};
    return { ...(learned ?? {}), [l.for]: { ...old, ...l, quests: [...new Set([...(old.quests ?? []), ...(l.quests ?? [])])], skills: [...(old.skills ?? []), ...(l.skills ?? [])].slice(0, 6), unknownQuest: l.unknownQuest ?? old.unknownQuest ?? null } };
}

/** Quest keys a learned map requires of an entry key (what the planner and chooser add to the catalogue's own). */
const questsFor = (learned, key) => learned?.[key]?.quests ?? [];

module.exports = { RULES, classify, firstRefusal, learn, remember, questsFor };
