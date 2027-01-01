"use strict";

// Who the account is: its game mode (a restriction the game enforces, read from the varbits the client is sent) and its build (a
// goal the character chose: a plan parameter, or its persona). Pure. Restrictions always win over preferences: a policy first
// removes what the mode forbids, then the build and persona choose among what is left.
const MODE_VARBIT = 1777;
// A Hardcore Ironman who died a dangerous death: the client is told with this varbit, and the account plays as a standard Ironman.
const HARDCORE_DEAD_VARBIT = 5403;
// The group storage, the shared bank of a Group Ironman group, as the client is sent it (RuneLite InventoryID.GROUP_STORAGE).
const GROUP_STORAGE_INV = 659;
const MODES = ["none", "ironman", "ultimate", "hardcore", "group", "group-hardcore", "group-unranked"];
const BUILDS = ["main", "wealth", "skiller", "pure", "completionist", "def10", "def20", "void", "zerker", "med", "mauler", "defence-pure", "combat-only", "specialist"];
// The level each build stops a skill at (Wiki "Pure" and build pages; common community definitions where the Wiki has none).
const BUILD_CAPS = {
    pure: { defence: 1 }, def10: { defence: 10 }, def20: { defence: 20 }, void: { defence: 42 }, zerker: { defence: 45 },
    med: { defence: 70 }, mauler: { attack: 1, defence: 1 }, "defence-pure": { attack: 1, strength: 1 },
};
// Builds that train only some skills: the rest stay where they are.
const ONLY = { "combat-only": ["attack", "strength", "defence", "hitpoints", "ranged", "prayer", "magic"] };
const COMBAT_SKILLS = ["attack", "strength", "defence", "ranged", "magic", "prayer", "hitpoints"];

// The mode the account plays now. A fallen Hardcore keeps varbit 3 with the "dead" varbit set: it is a standard Ironman from then on
// (a fallen Hardcore Group Ironman likewise becomes a regular Group Ironman). A value that is not one of the known modes is "unknown",
// never a main: an unread or unexpected varbit must not lift an ironman's restrictions.
function modeOf(varbit, hardcoreDead = 0) {
    const mode = Number.isInteger(varbit) ? MODES[varbit] : undefined;
    if (!mode) return "unknown";
    if (hardcoreDead === 1 && mode === "hardcore") return "ironman";
    if (hardcoreDead === 1 && mode === "group-hardcore") return "group";
    return mode;
}

/**
 * The mode with how sure it is. `raw` is the account-type varbit as read (undefined or null when the read failed). A known value is
 * confirmed. Otherwise the mode remembered from an earlier confirmed read is kept (unconfirmed), else "unknown"; restricted actions
 * (the Exchange, trades, others' drops) are deferred until a read confirms it, and an unconfirmed reading never records a change.
 */
function readMode(raw, dead = 0, previous = null) {
    const mode = modeOf(raw, dead);
    if (mode !== "unknown") return { mode, confirmed: true };
    const kept = MODES.includes(previous) ? previous : "unknown";
    return { mode: kept, confirmed: false, why: raw == null ? "account type not readable" : "unexpected account type " + raw };
}

// What the game allows each mode (OSRS Wiki and the server's own Ironman plugins: Shops, Loot, Duelling, Ultimate, Hardcore).
function restrictions(mode) {
    // Unknown: every restriction any ironman has, and the care of a one-life account, until a read says otherwise. Banking stays on
    // (the game itself refuses an Ultimate, so trying is harmless).
    const iron = mode !== "none";
    const group = mode.startsWith("group");
    return {
        exchange: !iron,                     // no Grand Exchange for any ironman (bonds aside)
        // Who it may trade: anyone, nobody, or (a Group Ironman) its group's members, leavers in their seven days included.
        trade: !iron ? "anyone" : group ? "group" : "none",
        tradePlayers: !iron,
        stake: !iron,                        // no staking in duels
        // Items other players dropped or own (their kills, their drops) are never an ironman's; unowned world spawns are fine.
        othersDrops: !iron,
        // A kill another player helped with gives an ironman no drop: it fights alone, or not at all.
        sharedKills: !iron,
        // An ironman buys only a shop's own stock, never what players sold to it.
        shopPlayerStock: !iron,
        // A Group Ironman group shares a bank: the group storage. Its items are the group's to take and to put back.
        sharedBank: group,
        bank: mode !== "ultimate",           // an Ultimate Ironman has no bank
        dropsAllOnDeath: mode === "ultimate",// and drops everything it carries when it dies
        hardcore: mode === "hardcore" || mode === "group-hardcore" || mode === "unknown", // one life (or not known yet): a dangerous death ends the status
    };
}

// Skill caps a build keeps (a level it never trains past). A skiller stays at combat level 3; a pure never trains Defence.
function capsFor(build) {
    if (build === "skiller") return Object.fromEntries(COMBAT_SKILLS.map(skill => [skill, skill === "hitpoints" ? 10 : 1]));
    return { ...(BUILD_CAPS[build] ?? {}) };
}

// Levels as the build lets it use them: a capped skill counts at its cap, so gear and methods above the cap never qualify.
function capLevels(levels, caps) {
    const out = { ...levels };
    for (const [skill, cap] of Object.entries(caps)) if (out[skill] !== undefined) out[skill] = Math.min(out[skill], cap);
    return out;
}

// The build an account plays, when the plan does not say: wealth seekers are wealth builds, maxers are completionists, others mains.
function buildFor(persona, asked) {
    if (BUILDS.includes(asked)) return asked;
    return persona?.aspiration === "wealth" ? "wealth" : persona?.aspiration === "maxing" ? "completionist" : "main";
}

// The policy one activity follows. `whenFull` says what output is for: money (sell), later use (bank), or nothing (drop).
// `combat` false keeps a skiller out of fights; `safety` raises the bar on where to go and what to risk.
function policy({ mode = "none", build = "main", persona = {} } = {}) {
    const rules = restrictions(mode);
    const iron = mode !== "none";
    let whenFull;
    if (build === "wealth" && !iron) whenFull = "sell";
    else if (rules.sharedBank) whenFull = "bank";                // a group keeps food and supplies for each other
    else if (iron) whenFull = rules.bank ? "bank" : "sell";      // ironmen keep food for cooking and combat; an Ultimate has nowhere to keep it
    else if (build === "skiller" || build === "completionist") whenFull = "bank"; // kept for Cooking later
    else whenFull = persona.thrift >= 60 || persona.aspiration === "wealth" ? "sell" : "bank";
    // One life (Hardcore), or everything carried lost on death (Ultimate): both play safe.
    const careful = rules.hardcore || rules.dropsAllOnDeath;
    const caps = capsFor(build);
    // A single-skill specialist's skill: the gathering or production skill it likes, else Fishing.
    const specialty = persona.specialty ?? Object.entries(persona.likes ?? {}).find(([k, v]) => v > 0 && ["fishing", "cooking", "woodcutting", "mining", "firemaking", "smithing"].includes(k))?.[0] ?? "fishing";
    return {
        specialty,
        mode, build, ...rules,
        whenFull,
        caps,
        combat: build !== "skiller" && build !== "specialist",
        // A skiller leaves when something attacks it rather than gain combat experience by fighting back.
        fleeWhenAttacked: build === "skiller" || careful,
        safety: careful ? "high" : "normal",
        // Destinations a careful account never goes to: the Wilderness, for any reason (spots, shops, spawns).
        wilderness: !careful && build !== "skiller",
        maxSpawnWalk: careful ? 60 : 120,
        routes: route => !(route.via === "ge" && !rules.exchange) && !(route.via === "trade" && rules.trade === "none"),
        // Whether the build may train a skill at this level: never past its cap (a 42 Defence void pure trains Defence to 42 and stops),
        // only its own skills for a combat-only or single-skill build. Without a level, a capped skill counts as not trainable.
        trains: (skill, level = null) => {
            const s = String(skill).toLowerCase();
            if (ONLY[build] && !ONLY[build].includes(s)) return false;
            if (build === "specialist" && s !== specialty) return false;
            if (!(s in caps)) return true;
            return level != null && level < caps[s];
        },
        // XP it cannot take back: a quest reward or lamp is allowed only when every skill it gives XP to may still be trained;
        // unknown rewards (null) are refused whenever the build has caps, until someone verifies them.
        allowsXp: (rewards, levels = {}) => {
            if (rewards == null) return Object.keys(caps).length === 0 && !ONLY[build] && build !== "specialist";
            return Object.keys(rewards).every(skill => {
                const s = String(skill).toLowerCase();
                if (ONLY[build] && !ONLY[build].includes(s)) return false;
                return !(s in caps) || (levels[s] ?? 1) < caps[s];
            });
        },
    };
}

// What changed since the account was last seen: a Hardcore that died, an Ironman that gave up its status. Kept in the note.
function change(previous, mode, confirmed = true) {
    if (!confirmed || mode === "unknown" || !previous || previous === mode) return null;
    const why = previous === "hardcore" && mode === "ironman" ? "fell as a Hardcore Ironman"
        : previous === "group-hardcore" && mode === "group" ? "the group lost its Hardcore status"
        : mode === "none" ? "gave up Ironman status" : "mode changed";
    return { from: previous, to: mode, why };
}

/**
 * What it keeps rather than sells: `name => reason` or null. One rule for a full bag (gathering, fishing) and a fighter's surplus.
 * Kept: what a quest or goal it works on needs (`needs`); what a skill it is keen on uses at its level, as an input or a tool (keen:
 * the build trains it and it does not dislike it, and it likes it or trains everything, skiller and completionist; the methods are
 * read.skillMethods, `world.methods`). Everything else is for sale: live playtest 2026-12-20, a wealth-minded miner sold a bag of
 * essence, and a keen smith's ore or a cook's fish went to a general store the same way.
 */
const KEEP_BAND = 25;
function keeps({ world, levels = {}, rules, persona = {}, needs = [], has = () => false, method = null }) {
    const lower = s => String(s ?? "").toLowerCase();
    const wanted = new Set(needs.map(lower));
    const likes = s => persona?.likes?.[s] ?? 0;
    const keen = s => rules?.trains?.(s, levels[s] ?? 1) !== false && likes(s) >= 0 && (likes(s) > 0 || ["skiller", "completionist"].includes(rules?.build));
    const uses = new Map();
    // What a player can make or gather at all (any skill's method at 99): tin for a smith's copper, a bow string for a fletcher's bows.
    let makeable = null;
    const canGet = n => (makeable ??= new Set(Object.keys(levels).flatMap(s => (world?.methods?.(s, 99) ?? []).flatMap(m => (m.outputs ?? [m.name]).map(lower))))).has(lower(n));
    for (const skill of Object.keys(levels).filter(keen)) {
        // Only what it would still do: methods within KEEP_BAND levels of its own (at 99 Fletching yew bows, 70, are behind it and
        // its yews are for sale; magic, 80-85, are kept), as a player stops saving materials it has outgrown.
        const methods = world?.methods?.(skill, levels[skill] ?? 1) ?? [];
        // An input is kept for a method only when it has the method's other inputs or some skill makes them (an unstrung bow, tin ore):
        // live playtest 2026-12-20, a 99 fletcher kept 488 yews for Greenman carvings (79) that also take Ent branches, a drop it has none of.
        const names = i => [i.name, ...(i.any ?? [])].filter(Boolean);
        const ready = i => names(i).some(n => has(n) || canGet(n));
        for (const m of methods.filter(m => (m.level ?? 1) > (levels[skill] ?? 1) - KEEP_BAND)) {
            for (const i of m.inputs ?? []) if ((m.inputs ?? []).every(o => o === i || ready(o))) for (const n of names(i)) if (!uses.has(lower(n))) uses.set(lower(n), skill);
            for (const g of m.tools ?? []) for (const n of g) if (n && !uses.has(lower(n))) uses.set(lower(n), skill);
        }
    }
    // The method it was asked for or works at (`method`): its own materials and tools are never surplus.
    const own = new Set([...(method?.inputs ?? []).flatMap(i => [i.name, ...(i.any ?? [])]), ...(method?.tools ?? []).flat()].filter(Boolean).map(lower));
    return name => wanted.has(lower(name)) ? "a quest needs it" : own.has(lower(name)) ? "for " + lower(method.name) : uses.has(lower(name)) ? "for " + uses.get(lower(name)) : null;
}

/**
 * A full bag it was going to sell (`how`), split by `keep` (Account.keeps): the rest is sold first, then what it keeps is banked.
 * With no bank it sells all but what a quest needs (an Ultimate has nowhere to keep a bag of ore). `{ how, items, why }`; how "keep"
 * (nothing it may sell or put away) leaves the caller idle.
 */
function splitFull(items, how, keep, rules = {}) {
    const kept = how === "sell" && keep ? items.filter(n => keep(n)) : [];
    if (!kept.length) return { how, items, why: null };
    const why = "keeps its " + kept[0] + " (" + keep(kept[0]) + ")";
    const spare = items.filter(n => !keep(n));
    if (spare.length) return { how: "sell", items: spare, why };
    if (rules.bank) return { how: "bank", items: kept, why };
    const sellable = kept.filter(n => keep(n) !== "a quest needs it");
    return sellable.length ? { how: "sell", items: sellable, why: "nowhere to keep its " + sellable[0] } : { how: "keep", items: [], why };
}

module.exports = { keeps, splitFull, MODE_VARBIT, HARDCORE_DEAD_VARBIT, GROUP_STORAGE_INV, MODES, BUILDS, COMBAT_SKILLS, modeOf, readMode, restrictions, capsFor,
    capLevels, buildFor, policy, change };
