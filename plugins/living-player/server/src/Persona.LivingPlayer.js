"use strict";

// Stable first-run defaults. The notebook stores the seed so a rename need not reroll it.
function seedFor(name) {
    if (!name?.trim()) throw new Error("Missing player identity");
    let seed = 2166136261;
    for (const char of name.trim().toLowerCase()) seed = Math.imul(seed ^ char.codePointAt(0), 16777619);
    return seed >>> 0;
}

// One independent number per trait from the same seed (a small integer hash), so adding a trait never changes the others.
function mix(seed, salt) {
    let h = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
}

// 0-100 each. A trait that changes nothing yet is still stable.
const TRAITS = ["ambition", "curiosity", "sociability", "risk", "efficiency", "attention", "persistence", "generosity", "competitiveness", "sentimentality", "adventurousness"];
// Activities a character can like (+1), not mind (0) or dislike (-1). Most are neutral: a strong opinion is the exception.
const ACTIVITIES = ["fishing", "cooking", "woodcutting", "mining", "firemaking", "smithing", "combat", "questing", "money", "spending", "repetition", "exploring", "gathering own supplies", "fletching"];

function likesFor(seed) {
    const likes = {};
    ACTIVITIES.forEach((activity, i) => {
        const roll = mix(seed, 100 + i) % 100;
        likes[activity] = roll < 20 ? -1 : roll >= 75 ? 1 : 0;
    });
    return likes;
}

// Long-term ambitions (owner: completionism has flavours; a character may hold several, each with a priority 1-3). Most characters
// hold one or two; a few hold none. Kept apart from likes: a character can dislike questing and still want a quest cape.
const AMBITIONS = ["quest cape", "max cape", "achievement diaries", "collection log", "combat achievements", "pet hunting", "boss completion", "music cape", "every region"];
function ambitionsFor(seed) {
    const out = [];
    AMBITIONS.forEach((kind, i) => { const roll = mix(seed, 200 + i) % 100; if (roll >= 82) out.push({ kind, priority: roll >= 96 ? 3 : roll >= 89 ? 2 : 1 }); });
    return out.sort((a, b) => b.priority - a.priority).slice(0, 3);
}

function profile(seed) {
    const traits = Object.fromEntries(TRAITS.map((trait, i) => [trait, mix(seed, i) % 101]));
    return {
        // Its own seed: ties between equally good choices fall its way (Choices.tie), and a rename keeps them (the note stores the seed).
        seed,
        // The first three stay exactly as they always were, so saved characters keep their temperament.
        aspiration: ["maxing", "wealth", "specialist"][seed % 3],
        patience: (seed >>> 8) % 101,
        thrift: (seed >>> 16) % 101,
        ...traits,
        likes: likesFor(seed),
        ambitions: ambitionsFor(seed),
    };
}

/** The few words a log line uses for a persona: its aspiration and its strongest opinions. */
function describe(persona) {
    const loves = Object.entries(persona.likes ?? {}).filter(([, v]) => v > 0).map(([k]) => k);
    const hates = Object.entries(persona.likes ?? {}).filter(([, v]) => v < 0).map(([k]) => k);
    return { aspiration: persona.aspiration, likes: loves, dislikes: hates };
}

module.exports = { seedFor, profile, describe, ambitionsFor, AMBITIONS, TRAITS, ACTIVITIES };
