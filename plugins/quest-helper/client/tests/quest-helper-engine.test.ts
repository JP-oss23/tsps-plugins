import { strict as assert } from "node:assert";
import { evaluate, progressOf } from "../game/plugins/questhelper/engine/Guide";

for (const [questKey, field, id, end] of [
    ["a_night_at_the_theatre", "varbits", 12276, 86],
    ["a_kingdom_divided", "varbits", 12296, 150],
    ["the_blood_moon_rises", "varbits", 15464, 178],
    ["daddys_home", "varbits", 10570, 13],
    ["a_ruff_situation", "varbits", 15889, 120],
    ["fight_arena", "varps", 17, 14],
    ["in_search_of_the_myreque", "varps", 387, 105],
] as const) {
    const snapshot = { [field]: { [id]: end - 1 } };
    assert.equal(progressOf(snapshot).states[questKey], "IN_PROGRESS");
    snapshot[field][id]++;
    const session = { active: true };
    assert.equal(evaluate({ questKey, snapshot }, session)?.status, "closed");
    assert.equal(evaluate({ questKey, snapshot }, session)?.status, "complete");
}

for (const [gang, varp, stage] of [["PHOENIX", 146, 3], ["BLACK_ARM", 145, 6]] as const) {
    const snapshot = {varbits: {13716: 1}, varps: {[varp]: stage}};
    const result = evaluate({questKey: "shield_of_arrav", helperVariant: "SHIELD_OF_ARRAV_" + gang + "_GANG", snapshot}, {active: true});
    assert.equal(result?.status, "closed");
    assert.equal(progressOf(snapshot).states.shield_of_arrav, "IN_PROGRESS");
}

const demon = {questKey: "demon_slayer", snapshot: {
    varbits: {2561: 1}, varps: {}, inventory: [], equipment: [], widgets: [], localPlayer: {x: 3200, y: 3200, plane: 0},
}};
const session = {};
const section = (locked?: boolean, state = session) =>
    evaluate({...demon, lockSection: {section: 1, locked}}, state)?.sections[1];
assert.equal(section().lockable, true);
assert.equal(section(true).locked, true);
assert.equal(section().locked, true);
assert.equal(section(undefined, {}).locked, false);
assert.equal(section(false).locked, false);
