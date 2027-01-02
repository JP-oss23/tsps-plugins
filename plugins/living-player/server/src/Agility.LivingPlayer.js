"use strict";

// Agility laps for every course TSPS lists (`read.agilityCourses`, the skill catalogue's `lap` rows): pick the best course its level
// allows that it can get to, walk to its first obstacle (where the map places it: `World.courseStart`), then click each obstacle
// in turn as it comes into view. Pure, like Interaction: the plugin runs the clicks and the waits. Nothing here names a course.
//
// Learned live (2026-12-18, Draynor Village Rooftop, a probe at Agility 1): the rooftop obstacles are not in the map's object index, only
// in view once on the roof; the XP of the rough wall shows before the player has moved, and one tightrope gives none, so an obstacle is
// over when the player has moved and stood still, not on XP alone.
const Places = require("./Places.LivingPlayer");
const Account = require("./Account.LivingPlayer");
const { nearFirst, FLOOR_TILES = 30 } = require("./World.LivingPlayer");

const lower = s => String(s ?? "").toLowerCase();
const far = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

const methodsOf = registry => registry.methods.filter(m => m.skill === "agility" && m.stage === "executable" && m.capability === "agility:lap");

/** The obstacles in the order they are run: one list of loc ids per index (alternatives share an index). */
const groups = (obstacles = []) => [...new Set(obstacles.map(o => o.index))].sort((a, b) => a - b)
    .map(i => [...new Set(obstacles.filter(o => o.index === i).flatMap(o => o.objects ?? []))]);

/** The nearest loc in view that is one of `ids`, on its own floor: `{ id, x, y, z }` or null. */
const obstacleIn = (locs = [], ids = [], here) => locs.filter(l => ids.includes(l.id) && (l.z ?? here.z ?? 0) === (here.z ?? 0))
    .sort((a, b) => far(a, here) - far(b, here))[0] ?? null;

/** An obstacle is over once the player has moved and stands still: two ticks after XP, four without (an obstacle with no XP). */
const obstacleDone = ({ moved, still, xp }) => moved && (xp > 0 ? still >= 2 : still >= 4);

// A course in the Wilderness is for a player who goes there.
const WILD = c => /wilderness/i.test(c.name ?? "") || (c.start && c.start.y >= 3520 && c.start.y < 4000 && c.start.x > 2940 && c.start.x < 3400);

/**
 * The next step for Agility: a `lap` step on the best course it can reach, or idle with the reason. `pin`: an exact method name.
 * `courses`: the SDK's courses; `startOf(course)`: where its first obstacle stands (the map's object index), or null.
 */
/**
 * Where a player standing on a course (above the ground: a roof) carries on: the nearest of its obstacles in view is the next one
 * (those behind it are further back along the roofs). `{ obstacles, at, loc }`, or null on the ground or with none in view.
 */
function resumeOn(course, here, nearby = []) {
    if (!((here?.z ?? 0) > 0) || !nearby.length || !course?.obstacles?.length) return null;
    const obstacles = groups(course.obstacles);
    const seen = obstacles.map((ids, i) => ({ i, loc: obstacleIn(nearby, ids, here) })).filter(o => o.loc).sort((x, y) => far(x.loc, here) - far(y.loc, here));
    return seen.length ? { obstacles, at: seen[0].i, loc: seen[0].loc } : null;
}

/**
 * After an obstacle it could not do: the next obstacle's loc when that one is in view, else null. Resumed beside an obstacle it had
 * just crossed, the nearest is the one behind it (seen live: Tamsin at 3210,3414 on Varrock's roofs, the clothes line 3 tiles
 * east, "I can't reach that!" from its far end, for an hour): a player clicks the gap ahead instead.
 */
function skipAhead(obstacles, i, nearby, here) {
    const ids = obstacles?.[i + 1];
    return ids && here ? obstacleIn(nearby, ids, here) : null;
}

function next({ registry, courses = [], startOf, pin = null, level = 1, here, places = {}, now = 0, policy = null, persona = {}, attacked = false, hp = null, maxHp = null, nearby = [] }) {
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    if (attacked && rules.fleeWhenAttacked) return { do: "flee", why: rules.mode + "/" + rules.build };
    if (!rules.trains("agility", level)) return { do: "idle", why: "a " + rules.build + " build does not train agility" };
    // A fall off a roof hurts: not with little health left.
    if (hp != null && maxHp && hp < 0.5 * maxHp) return { do: "idle", why: "too hurt to risk a fall (" + hp + "/" + maxHp + ")" };
    const all = methodsOf(registry);
    if (!all.length) return { do: "idle", why: "no agility course this package can run" };
    let usable = all.filter(m => m.level <= level);
    if (pin) {
        const exact = all.find(m => lower(m.name) === lower(pin));
        if (!exact) return { do: "idle", gone: true, why: "no agility course called " + pin + " in the catalogue any more" };
        if (exact.level > level) return { do: "idle", blocked: "level", why: "needs agility " + exact.level + " for " + pin };
        usable = [exact];
    }
    const byKey = new Map(courses.map(c => [c.key, c]));
    // Standing on a course (logged in on a roof mid-lap, seen live: Lapper idled on Draynor's roof with "no start on the map",
    // as the start is on the ground): carry on from the obstacle in view; a roof has no way down but the course.
    if ((here?.z ?? 0) > 0 && nearby.length) {
        for (const m of usable) {
            const course = byKey.get(m.method.at?.course);
            if (!course?.obstacles?.length) continue;
            const on = resumeOn(course, here, nearby);
            if (!on) continue;
            const { obstacles, at, loc } = on;
            return { do: "lap", skill: "agility", method: m.name, key: m.key, course: course.key, obstacles, resumeAt: at, area: { name: course.name, x: here.x, y: here.y, z: here.z },
                k: Places.key("course", loc.x, loc.y, course.key), why: "carries on along the " + course.name + " from obstacle " + (at + 1) };
        }
    }
    // A course does not run out as a tree or rock does: one lap that went wrong (a fall, a lost step) after good ones is no reason to
    // leave its only course for half an hour (seen live: Lapper, 4 laps then 1 failure, idled at the start); two in a row are.
    const skipped = [];
    const open = usable.map(m => {
        const course = byKey.get(m.method.at?.course);
        if (!course?.obstacles?.length) { skipped.push(m.name + ": not in the course list"); return null; }
        const start = startOf?.(course) ?? null;
        if (!start) { skipped.push(m.name + ": no start on the map"); return null; }
        const k = Places.key("course", start.x, start.y, course.key);
        return { m, course, start, k, d: far(start, here) + FLOOR_TILES * Math.abs((start.z ?? 0) - (here.z ?? 0)) };
    }).filter(x => {
        if (!x) return false;
        const why = !rules.wilderness && WILD({ ...x.course, start: x.start }) ? "in the Wilderness" : Places.unsafeApproach(places, here, x.start, now) || (Places.avoid(places, x.k, now) && (places[x.k]?.streak ?? 1) >= 2) ? "failed there lately" : null;
        if (why) skipped.push(x.m.name + ": " + why);
        return !why;
    });
    // The hardest course it may run (more XP a lap), then the nearest; those near before those far.
    const placed = nearFirst(reach => open.filter(x => x.d <= reach), { near: 400 }).sort((a, b) => b.m.level - a.m.level || Places.rank(places, a.k, now) - Places.rank(places, b.k, now) || a.d - b.d);
    if (!placed.length) return { do: "idle", why: "no agility course known within reach at level " + level + (skipped.length ? " (" + skipped.slice(0, 4).join("; ") + ")" : "") };
    const { m, course, start, k } = placed[0];
    return { do: "lap", skill: "agility", method: m.name, key: m.key, course: course.key, obstacles: groups(course.obstacles), area: { name: course.name, x: start.x, y: start.y, z: start.z ?? 0 }, k };
}

/**
 * On a course's roofs, whatever it wants next waits until the lap is finished: a roof has no way down but the course (seen live:
 * Fresh 4 left Draynor's rooftop mid-lap for the bank, and every step after it failed "No route from (3094, 3255, 3)" for hours).
 * Returns one lap from the obstacle in view, ending on the ground, or null when it is not on a course (or the step is a lap of that very
 * course; one of another course waits like anything else).
 */
const SAME_ROOF = 20;
function finishFirst(step, { courses = [], here, nearby = [] }) {
    if (!((here?.z ?? 0) > 0) || !nearby.length) return null;
    // What a quest wants on this very roof (the weather vane at Seers', seen live) is done there.
    if (/^qh-/.test(step?.do ?? "") && step.at && (step.at.z ?? 0) === here.z && Math.max(Math.abs(step.at.x - here.x), Math.abs(step.at.y - here.y)) <= SAME_ROOF) return null;
    for (const course of courses) {
        const on = resumeOn(course, here, nearby);
        if (!on) continue;
        if (step?.do === "lap" && step.course === course.key) return null;
        return { do: "lap", skill: "agility", course: course.key, obstacles: on.obstacles, resumeAt: on.at, laps: 1, sessionMinutes: 5,
            area: { name: course.name, x: here.x, y: here.y, z: here.z }, k: Places.key("course", on.loc.x, on.loc.y, course.key), then: step?.do ?? null,
            why: "finishes the " + course.name + " from obstacle " + (on.at + 1) + " before it " + (step?.do ?? "goes on") + ": the course is the only way down" };
    }
    return null;
}

/** Whether this floor has stairs down it can walk to: a house's own floor beside a roof (The Feud, seen live), which is left by them. */
async function stairsDown({ sdk, here, nearby = [] }) {
    for (const l of nearby) {
        if ((l.z ?? here.z) !== here.z || !(l.options ?? []).some(o => /^climb-down$/i.test(o)) || !/^(stair|ladder)/i.test(l.name ?? "")) continue;
        const way = await sdk.client.actions.planRoute(l.x, l.y, l.z ?? here.z, { teleports: false, reach: 2 });
        if (way?.result === "planned" && way.legs.every(leg => leg.kind === "walk")) return true;
    }
    return false;
}

function rememberCourse(places, key, now, walk, laps, lost, misses) {
    if (walk && / needs: /.test(walk)) return Places.never(places, key, now);
    if (laps > 0 || lost + misses > 0 || /^failed: (No route|Stuck|danger)/i.test(walk ?? "")) return Places.note(places, key, laps > 0, now);
    return places;
}

/**
 * Laps of a course, clicked through `io`, until `laps` are done, `io.stop()` says so, or it lost the way or got stuck four times:
 * `{ laps, lost, misses, walk, notes }`. Each obstacle is clicked as it comes into view (obstacleIn) and waited out (obstacleDone). One not
 * in view means it fell or lost the way: back to the start. `resumeAt`: it stands on the course already, at that obstacle.
 * `io`: pos(), near(), xp(), click(loc), wait() (a tick), moving(), walk(margin) (to the start), serial() and said(since) (the game's lines).
 */
async function runLaps({ obstacles, resumeAt = 0, laps: wanted = null }, io) {
    const out = { laps: 0, lost: 0, misses: 0, walk: undefined, notes: [] };
    const note = text => { if (out.notes.length < 4) out.notes.push(text); };
    let from0 = resumeAt ?? 0;
    // Down the ladder on its floor (the Barbarian Outpost's, after the ledge): whether it got down.
    const down = async () => {
        const floor = io.pos()?.z ?? 0, way = floor > 0 && io.near().find(l => (l.z ?? floor) === floor && /^(?:stair|ladder)/i.test(l.name ?? "") && /^climb-down$/i.test(l.options?.[0] ?? ""));
        if (!way) return false;
        io.click(way);
        for (let t = 0; t < 12 && (io.pos()?.z ?? 0) === floor; t++) await io.wait();
        return (io.pos()?.z ?? 0) < floor;
    };
    if (!from0) out.walk = await io.walk(3);
    lapping: while ((!out.walk || out.walk === "ok") && !io.stop() && out.lost < 4 && out.misses < 4 && !(wanted && out.laps >= wanted)) {
        for (let i = from0; i < obstacles.length; i++) {
            let here = io.pos(), loc = here ? obstacleIn(io.near(), obstacles[i], here) : null;
            if (!loc && i > 0 && await down()) { here = io.pos(); loc = obstacleIn(io.near(), obstacles[i], here); }
            if (!loc) {
                if (from0) { from0 = 0; out.misses += 1; break lapping; }
                if (i > 0) { out.lost += 1; note("lost at obstacle " + (i + 1) + " " + here?.x + "," + here?.y + "," + here?.z); } else out.misses += 1;
                await io.walk(3);
                continue lapping;
            }
            const xp0 = io.xp(), from = JSON.stringify(here), since = io.serial();
            io.click(loc);
            let still = 0, last = from, done = false, refused = false;
            for (let t = 0; t < 40 && !done && !refused; t++) {
                await io.wait();
                const p = JSON.stringify(io.pos());
                still = p === last ? still + 1 : 0; last = p;
                refused = io.said(since).some(m => /can.t reach/i.test(m));
                done = !refused && obstacleDone({ moved: p !== from, still, xp: io.xp() - xp0 }) && !io.moving();
            }
            if (done) continue;
            out.misses += 1;
            // Near the start is not always on the course: three tiles from the Barbarian Outpost's rope is the far side of its fence (live
            // 2026-12-24, a walk round the fence taken for the obstacle done). It goes to the start itself, by the course's own way in.
            if (refused && obstacles[i + 1] && await down()) { from0 = i + 1; continue lapping; }
            if (refused) { note("can't reach obstacle " + (i + 1) + " from " + here.x + "," + here.y + "," + here.z); from0 = 0; if (!(here.z > 0)) await io.walk(0); continue lapping; }
            note("stuck at obstacle " + (i + 1));
            // Already past it (the next obstacle is in view): on from that one (skipAhead).
            if (skipAhead(obstacles, i, io.near(), io.pos())) { from0 = i + 1; note("on to obstacle " + (i + 2)); }
            continue lapping;
        }
        out.laps += 1; out.misses = 0; from0 = 0;
    }
    return out;
}

/** Whether the time for laps is over: `ms` from when it is first asked (at the course, not when the walk there began), never past `sessionEnd()`. */
function lapClock(ms, now, sessionEnd) {
    let end = null;
    return () => { end ??= Math.min(now() + ms, sessionEnd()); return now() >= end; };
}

module.exports = { lapClock, runLaps, rememberCourse, methodsOf, groups, obstacleIn, obstacleDone, resumeOn, finishFirst, stairsDown, skipAhead, next };
