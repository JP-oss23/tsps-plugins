"use strict";

// Cooking the catch: what each raw fish becomes, where the free-to-play ranges are, and whether this character wants to cook. Pure.
// Levels: the Wiki's Cooking pages. Ranges: the Wiki's "Range" page names the free-to-play ranges near banks; their tiles were read
// from the game's own scene on the test server (observe, 2026-12-17), each a loc with a "Cook" option.
const Places = require("./Places.LivingPlayer");
const World = require("./World.LivingPlayer");

const FOOD = [
    { raw: "Raw shrimps", cooked: "Shrimps", burnt: "Burnt shrimp", min: 1 },
    { raw: "Raw anchovies", cooked: "Anchovies", burnt: "Burnt fish", min: 1 },
    { raw: "Raw sardine", cooked: "Sardine", burnt: "Burnt fish", min: 1 },
    { raw: "Raw herring", cooked: "Herring", burnt: "Burnt fish", min: 5 },
    { raw: "Raw trout", cooked: "Trout", burnt: "Burnt fish", min: 15 },
    { raw: "Raw salmon", cooked: "Salmon", burnt: "Burnt fish", min: 25 },
    { raw: "Raw tuna", cooked: "Tuna", burnt: "Burnt fish", min: 30 },
    { raw: "Raw lobster", cooked: "Lobster", burnt: "Burnt lobster", min: 40 },
    { raw: "Raw swordfish", cooked: "Swordfish", burnt: "Burnt swordfish", min: 45 },
];

// Ranges and stoves as the map places them (sdk.client.read.objectSites, a RegExp: only clickable ones). There was a table of six here; one had
// no option on TSPS (Falador's 40297), so a bot walked to it and failed (seen live: Hazel failed three ranges with 25 raw shrimps).
const RANGE_NAMES = /^(range|cooking range|stove)$/i;

const lower = s => String(s ?? "").toLowerCase();
const byRaw = new Map(FOOD.map(f => [lower(f.raw), f]));
const isCooked = name => FOOD.some(f => lower(f.cooked) === lower(name));
const isBurnt = name => /^burnt /i.test(name);

/** The raw fish carried that this Cooking level can cook, best (highest level) first. */
function cookable(rawNames, level) {
    return [...new Set(rawNames.map(lower))].map(n => byRaw.get(n)).filter(f => f && f.min <= level).sort((a, b) => b.min - a.min);
}

/**
 * Whether this character cooks its catch rather than selling or banking it raw: `{ cook, why }`.
 * Self-sufficient accounts (ironmen) and broad builds (skiller, completionist) cook; a wealth-minded main sells raw, unless it is a patient
 * sort who enjoys the slower routine; otherwise a character with a liking for cooking does. Different people, different choices.
 */
function wantsToCook({ persona = {}, policy = {}, level = 1, likes = {} }) {
    if (policy.mode && /ironman|ultimate|hardcore|group/.test(policy.mode)) return { cook: true, why: "self-sufficient: cooks its own food" };
    if (["skiller", "completionist"].includes(policy.build)) return { cook: true, why: policy.build + ": trains every skill it can" };
    if ((likes.cooking ?? 0) < 0) return { cook: false, why: "dislikes cooking" };
    if ((likes.cooking ?? 0) > 0) return { cook: true, why: "likes cooking" };
    if (persona.aspiration === "wealth" && (persona.patience ?? 50) < 60) return { cook: false, why: "wealth: sells the catch raw, no time spent" };
    return (persona.patience ?? 50) >= 50 ? { cook: true, why: "patient: cooks its catch" } : { cook: false, why: "impatient: skips cooking" };
}

/**
 * How a cook handles its catch: "each" cooks every full load, banks the cooked fish and fishes again; "batch" banks raw loads for a
 * while, then takes them out a bag at a time to cook (a patient sort, or one who likes repetition, and only with a bank to keep them).
 */
const BATCH_START = 100;
function cookingStyle({ persona = {}, policy = {} }) {
    if (!policy.bank) return "each";
    return (persona.patience ?? 50) >= 70 || (persona.likes?.repetition ?? 0) > 0 ? "batch" : "each";
}

const FLOOR_COST = World.FLOOR_TILES;
/** Ranges to try, nearest first, leaving out ones behind an unfinished quest and ones that recently failed. */
function rangesToTry({ here, questDone = () => false, places = {}, now = 0, radius = 300, sites = [] }) {
    const z0 = here.z ?? 0;
    // Any floor: a character upstairs walks down through the SDK's floor-aware walk; a floor counts as FLOOR_COST tiles (as Banks.PLANE_COST).
    // A site the game refuses until a quest is done (`quests`) waits for those quests.
    return sites.filter(r => RANGE_NAMES.test(r.name ?? "") && (r.quests ?? []).every(q => questDone(q)))
        .map(r => ({ ...r, d: Math.max(Math.abs(r.x - here.x), Math.abs(r.y - here.y)) + FLOOR_COST * Math.abs((r.z ?? 0) - z0), k: Places.key("range", r.x, r.y) }))
        .filter(r => r.d <= radius && !Places.avoid(places, r.k, now))
        .sort((a, b) => Places.rank(places, a.k, now) - Places.rank(places, b.k, now) || a.d - b.d);
}

// A player with a tinderbox and logs lights a fire where it stands rather than walk far to a range (Wiki, Fire: any raw food that cooks
// on a range cooks on a fire, with the fire's burn chance). "Far": more than FIRE_RATHER_THAN tiles away, or no range known at all.
const FIRE_RATHER_THAN = 30;
function useFire({ here, range, carried = [] }) {
    const has = re => carried.some(n => re.test(String(n)));
    if (!has(/^tinderbox$/i) || !has(/^(logs|oak logs|willow logs)$/i)) return false;
    if (!range) return true;
    return Math.max(Math.abs(range.x - here.x), Math.abs(range.y - here.y)) > FIRE_RATHER_THAN;
}

module.exports = { BATCH_START, cookingStyle, FOOD, RANGE_NAMES, cookable, wantsToCook, rangesToTry, isCooked, isBurnt, useFire, FIRE_RATHER_THAN };
