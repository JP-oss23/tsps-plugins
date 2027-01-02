"use strict";

const { seedFor, profile } = require("./Persona.LivingPlayer");
const NOTE = "script:living-player";

// `reroll`: a word (the plan's, for a fresh test): a new persona from the name and the word, and an empty memory (journal, places, prices,
// goals), once per word: the note keeps the word, so the same plan run again after a restart changes nothing. The account (levels, items,
// bank) is the game's and stays as it is.
function notebook(sdk, name, remember, reroll = "") {
    const self = sdk.client.read.self();
    const saved = sdk.client.read.attribute(self, NOTE);
    const word = String(reroll ?? "").trim();
    if (saved != null) {
        if (saved.version !== 1 || !Number.isInteger(saved.seed) || (saved.seed >>> 0) !== saved.seed) {
            throw new Error("Unrecognized Living Player notebook. Preserving existing data.");
        }
        if (!word || saved.rerolled === word) return { persona: profile(saved.seed), status: "restored", life: saved.life ?? null };
    }
    const seed = word ? seedFor(name + "#" + word) : seedFor(name);
    if (remember && !sdk.client.read.setAttribute(self, NOTE, { version: 1, seed, ...(word ? { rerolled: word } : {}) })) {
        throw new Error("Could not write Living Player notebook");
    }
    return { persona: profile(seed), status: word && remember ? "rerolled" : remember ? "written" : "temporary" };
}

// What the character remembers of its own life (last bank, ambition, what it was doing). Optional: a note without it is still version 1.
// Merges into the existing note and refuses to touch one it does not recognise.
function store(sdk, life) {
    const self = sdk.client.read.self(), saved = sdk.client.read.attribute(self, NOTE);
    if (!saved || saved.version !== 1 || !Number.isInteger(saved.seed)) throw new Error("No recognised Living Player notebook to extend");
    return sdk.client.read.setAttribute(self, NOTE, { ...saved, life });
}

// The note after a step: what the step learned (journal, prices, places, goal, ...) over what the note held. Every field of `update`
// wins; the rest of the old note is kept.
const mergeLife = (life, update) => ({ ...(life ?? {}), ...update });

module.exports = { NOTE, notebook, store, mergeLife };
