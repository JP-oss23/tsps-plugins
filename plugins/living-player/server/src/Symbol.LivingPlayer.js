"use strict";
/**
 * Mage Arena II's Enchanted symbol: how warm it is says how far off a god's follower is (Wiki, Enchanted symbol). Each reading leaves the
 * tiles it allows, as a person draws circles on a map; the next is taken in the middle of what is left, until it shakes and the follower is
 * there. No list of where they come up: only what the symbol has said.
 */
// Below so many tiles: the words, hottest first.
const { bagItems } = require("./Bag.LivingPlayer");
const BANDS = [[15, "visibly shaking"], [30, "incredibly hot"], [70, "very hot"], [100, "hot"], [150, "warm"], [200, "cold"], [500, "very cold"], [Infinity, "ice cold"]];
const WILD = { x: [2944, 3391], y: [3525, 3966] };
const TEXT = /\blocate the (Saradomin|Guthix|Zamorak) boss\b/i, SAYS = /^The enchanted symbol is ([a-z ]+?)(?: and burns to the touch)?(?:, (?:and|but) (warmer|colder|the same)\b.*)?\.?$/i;
/** Each god's follower, his staff, his spell and what one cast takes: only that spell hurts him. */
const GODS = {
    saradomin: { name: "Justiciar Zachariah", staff: "Saradomin staff", spell: "Saradomin Strike", runes: { "Air rune": 4, "Fire rune": 2, "Blood rune": 2 } },
    guthix: { name: "Derwen", staff: "Guthix staff", spell: "Claws of Guthix", runes: { "Air rune": 4, "Fire rune": 1, "Blood rune": 2 } },
    zamorak: { name: "Porazdir", staff: "Zamorak staff", spell: "Flames of Zamorak", runes: { "Air rune": 1, "Fire rune": 4, "Blood rune": 2 } },
};
const REMAINS = /^(?:justiciar's hand|ent's roots|demon's heart)$/i, HEALER = /^energy ball$/i, CHARGE = { spell: "Charge", level: 80, lasts: 600, runes: { "Air rune": 3, "Fire rune": 3, "Blood rune": 3 } };
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const inWild = at => Boolean(at) && at.x >= WILD.x[0] && at.x <= WILD.x[1] && at.y >= WILD.y[0] && at.y <= WILD.y[1];
/** What a line says: from `min` to under `max` tiles, and `change` ("warmer", "colder", "the same") against the last one; null for another line. */
function reading(text) {
    const m = SAYS.exec(String(text ?? "").trim()), i = m ? BANDS.findIndex(([, words]) => words === m[1].toLowerCase()) : -1;
    return i < 0 ? null : { min: i ? BANDS[i - 1][0] : 0, max: BANDS[i][0], change: m[2]?.toLowerCase() ?? null };
}
/** The tiles a reading at `at` leaves, of `left` (null: the whole Wilderness); `last`: where the one before was taken, for the same follower. */
function narrow(left, at, read, last = null) {
    const fits = t => {
        const d = apart(t, at);
        if (d < read.min || d >= read.max) return false;
        if (!last || !read.change) return true;
        const was = apart(t, last);
        return read.change === "warmer" ? d < was : read.change === "colder" ? d > was : d === was;
    };
    if (left) return left.filter(fits);
    const out = [];
    for (let x = WILD.x[0]; x <= WILD.x[1]; x++) for (let y = WILD.y[0]; y <= WILD.y[1]; y++) if (fits({ x, y })) out.push({ x, y });
    return out;
}
/** Where to read next: of what is left, the tile nearest its middle, none of those no way led to (`barred`). Null when nothing is left. */
function middle(left, barred = []) {
    const open = left.filter(t => !barred.some(b => apart(b, t) <= 4));
    if (!open.length) return null;
    const mean = { x: left.reduce((n, t) => n + t.x, 0) / left.length, y: left.reduce((n, t) => n + t.y, 0) / left.length };
    return open.reduce((best, t) => (apart(t, mean) < apart(best, mean) ? t : best));
}
/** Activates the symbol for `god` and hears it out: `{ read }`, `{ moved: true }` once they have moved, or `{ why }`. */
async function ask({ sdk, god }) {
    const item = (bagItems(sdk) ?? []).find(i => /^enchanted symbol$/i.test(i.name ?? ""));
    if (!item) return { why: "no Enchanted symbol in the bag" };
    const since = Math.max(0, ...(sdk.client.read.getChat?.({ limit: 5 }) ?? []).map(m => m.serial ?? 0));
    let moved = false;
    sdk.client.write.useItem(item.slot, "Activate");
    for (let t = 0; t < 15; t++) {
        await sdk.client.actions.waitForTicks(1);
        const lines = (sdk.client.read.getChat?.({ limit: 10 }) ?? []).filter(m => (m.serial ?? 0) > since).map(m => String(m.text ?? ""));
        if (lines.some(l => /creatures have moved locations/i.test(l))) moved = true;
        const read = lines.map(reading).find(Boolean);
        if (read) return { read, moved };
        if (lines.some(l => /doesn't seem to work here/i.test(l))) return { why: "it only works in the Wilderness" };
        const d = sdk.client.read.getDialog?.();
        if (!d) continue;
        const i = (d.options ?? []).findIndex(o => String(o?.text ?? o).trim().toLowerCase() === god);
        if (i >= 0) sdk.client.write.clickDialog(i); else if (!d.options?.length) sdk.client.write.continueDialog?.();
    }
    return { why: "the symbol said nothing" };
}
/**
 * One turn at it: to the middle of what is left, a reading there, and the fight once it shakes. `state` is kept between turns; `walk(at, near)`
 * says "ok"; `fight(options)` is Questing.castOut. Null when the words are about something else; else `{ success, message, learnt }`.
 */
async function hunt({ sdk, actions, text, state, walk, fight, level = 1 }) {
    const god = TEXT.exec(String(text ?? ""))?.[1]?.toLowerCase();
    if (!god) return null;
    const { name, staff, spell, runes } = GODS[god], here = () => sdk.client.read.location(sdk.client.read.self());
    const lying = () => (sdk.client.read.getGroundItems?.({ radius: 15 }) ?? []).find(i => REMAINS.test(i.name ?? ""));
    const take = async () => { const it = lying(); return Boolean(it && (await actions.pickupItem(it, { timeoutTicks: 20 }))?.success); };
    if (await take()) return { success: true, message: "picks up what " + name + " left", learnt: "has what " + name + " left" };
    const there = () => (sdk.client.read.getNearbyNpcs?.({ radius: 20 }) ?? []).some(n => n.name === name);
    if (state.god !== god) Object.assign(state, { god, left: null, last: null, barred: [] });
    if (!there()) {
        if (!inWild(here()) || state.left) {
            const to = state.left ? middle(state.left, state.barred) : { x: 3110, y: 3956 }; // out of the Mage Arena's lever hut first
            if (!to) { state.left = null; state.barred = []; return { success: false, message: "no tile left that fits what the symbol said" }; }
            if (apart(here(), to) > 6) {
                const way = await walk({ ...to, z: 0 }, 4);
                if (!inWild(here()) || (way !== "ok" && apart(here(), to) > 12)) {
                    if (/No route/i.test(String(way))) (state.barred ??= []).push(to);
                    return { success: false, message: String(way) };
                }
            } else if (state.last && apart(state.last, here()) <= 2) state.barred.push(to); // read here already: elsewhere next
        }
        const at = here(), said = await ask({ sdk, god });
        if (said.moved) Object.assign(state, { left: null, last: null, barred: [] });
        if (!said.read) return { success: false, message: said.why };
        state.left = narrow(state.left, at, said.read, state.last);
        state.last = { x: at.x, y: at.y };
        if (!state.left.length) Object.assign(state, { left: null, barred: [] });
        if (said.read.min > 0) return { success: true, message: "the symbol leaves " + (state.left?.length ?? "all") + " tiles", learnt: "the symbol at " + at.x + "," + at.y + " leaves " + (state.left?.length ?? "all") + " tiles" };
        for (let t = 0; t < 12 && !there(); t++) await sdk.client.actions.waitForTicks(1);
        if (!there()) return { success: false, message: name + " did not come" };
    }
    if (!(sdk.client.read.getEquipment?.() ?? []).some(i => i?.name === staff)) await actions.equipItem?.((bagItems(sdk) ?? []).find(i => i.name === staff) ?? staff);
    const pray = async () => {
        const points = sdk.client.read.getPlayer?.()?.prayerPoints ?? 0, sip = points < 15 && (bagItems(sdk) ?? []).find(i => /^(?:prayer potion|super restore)\(\d\)$/i.test(i.name ?? ""));
        if (sip) { sdk.client.write.useItem(sip.slot, "Drink"); await sdk.client.actions.waitForTicks(1); }
        if ((points > 0 || sip) && !sdk.client.read.isPrayerActive?.("Protect from Magic")) await actions.activatePrayer?.("Protect from Magic");
    };
    const has = need => Object.entries(need).every(([rune, n]) => (bagItems(sdk) ?? []).some(i => i.name === rune && (i.amount ?? i.count ?? 1) >= n));
    let charged = -CHARGE.lasts;
    const before = async () => {
        await pray();
        if (level >= CHARGE.level && sdk.client.read.tick() - charged >= CHARGE.lasts && has(CHARGE.runes)) { charged = sdk.client.read.tick(); sdk.client.write?.spellOnTarget?.(CHARGE.spell); await sdk.client.actions.waitForTicks(2); }
    };
    const end = await fight({ name, spell, costs: runes, first: HEALER, before });
    if (end === "gone") {
        for (let t = 0; t < 6 && !lying(); t++) await sdk.client.actions.waitForTicks(1);
        const got = await take();
        return { success: got, message: got ? "beat " + name : name + " is gone, and left nothing", ...(got ? { learnt: "beat " + name } : {}) };
    }
    return { success: false, message: name + ": " + end };
}
module.exports = { reading, narrow, middle, hunt, inWild, GODS };
