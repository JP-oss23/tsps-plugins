"use strict";

// Combat styles: which of melee, Ranged and Magic a character trains, and the kit each needs. Pure. Every fact about an item or a
// spell comes from TSPS through the SDK (`sdk.data.db.item`: bonuses, weapon tab, the ammunition a bow fires; `read.skillMethods`:
// combat spells with their level and runes; `queries.canCast`), never from a table here.

const lower = s => String(s ?? "").toLowerCase();
// Equipment bonus positions in sdk.data.db.item(id).bonuses (stab, slash, crush, magic, ranged attack; five defences; melee, ranged,
// magic strength; prayer).
const B = { magic: 3, ranged: 4, rangedStrength: 11, magicDamage: 12 };
const STYLES = ["melee", "ranged", "magic"];

/** The level a style trains at: melee by the lower of Attack and Strength, Ranged and Magic by their own. */
function levelOf(style, levels = {}) {
    const l = k => levels[k] ?? 1;
    return style === "melee" ? Math.min(l("attack"), l("strength")) : l(style);
}

/**
 * The style to train: the one furthest behind, as a balanced player trains, with the character's taste (persona.likes.melee/ranged/
 * magic, each -1..1, worth five levels) and a sticky current style (it keeps the style it fights with until another is three levels
 * further behind). `can(style)`: false when the account may not train it or it has no way to get the kit. Melee is always possible.
 */
function choose({ levels = {}, persona = {}, rules = {}, current = null, can = () => true }) {
    const allowed = STYLES.filter(s => s === "melee" || (rules.trains?.(s) !== false && can(s)));
    const score = s => levelOf(s, levels) - 5 * (persona.likes?.[s] ?? 0) - (s === current ? 3 : 0);
    return allowed.sort((a, b) => score(a) - score(b) || STYLES.indexOf(a) - STYLES.indexOf(b))[0];
}

/** The style a wielded weapon fights with, from its weapon tab and ranged record (sdk.data.db.item). */
function styleOf(def) {
    if (!def) return "melee";
    if (def.ranged) return "ranged";
    if (/STAFF|WAND|TRIDENT/i.test(def.weaponInterface ?? "")) return "magic";
    return "melee";
}

/**
 * The ranged kit to fight with: the best weapon it may wield (`canWear(id)`) with ammunition that weapon fires, from `owned` items
 * (`{ id, name, where: "worn"|"carried"|"bank", count }`) and `sold` items (`{ id, name, price }`, shops it can reach). A bow needs
 * arrows it fires; a thrown weapon is its own ammunition. Each choice says where it comes from. Null when no weapon can be had.
 * `item(id)` is sdk.data.db.item. Ammunition from a shop counts only when the coins left after a bought weapon pay for a trip's worth
 * (`ammoMin`), less what it owns of it (audit 2026-12-20: five coins and arrows at two each made a kit, and a request for 200). It buys the
 * best a tenth of those coins pay for, else the cheapest (seen live: 82,216 coins for 43 rune arrows at Ranged 40).
 */
function rangedKit({ owned = [], sold = [], item, canWear = () => true, coins = 0, ammoMin = 30 }) {
    const pool = [...owned.map(o => ({ ...o, owned: true })), ...sold.filter(s => (s.price ?? Infinity) <= coins).map(s => ({ ...s, where: "shop" }))];
    const ownedOf = id => owned.filter(o => o.id === id).reduce((t, o) => t + (o.count ?? 1), 0);
    const def = id => item(id) ?? null;
    const weapons = pool.filter(p => def(p.id)?.ranged && canWear(p.id));
    const kits = [];
    for (const w of weapons) {
        const r = def(w.id).ranged;
        if (r.selfAmmo) { kits.push({ weapon: w, ammo: null, power: (def(w.id).bonuses[B.ranged] ?? 0) + (def(w.id).bonuses[B.rangedStrength] ?? 0) }); continue; }
        const left = coins - (w.owned ? 0 : w.price ?? 0);
        const trip = a => a.owned ? 0 : (a.price ?? Infinity) * Math.max(1, ammoMin - ownedOf(a.id));
        const pays = pool.filter(a => r.ammo.includes(a.id) && (a.owned || trip(a) <= left));
        const fair = pays.filter(a => trip(a) <= left / 10);
        const ammo = (fair.length ? fair : pays.sort((a, b) => trip(a) - trip(b)).slice(0, 1)).sort((a, b) => (def(b.id).bonuses[B.rangedStrength] ?? 0) - (def(a.id).bonuses[B.rangedStrength] ?? 0)
            || Number(b.owned ?? false) - Number(a.owned ?? false))[0];
        if (ammo) kits.push({ weapon: w, ammo, power: (def(w.id).bonuses[B.ranged] ?? 0) + (def(ammo.id).bonuses[B.rangedStrength] ?? 0) });
    }
    // The strongest kit; among equals, what it owns (no trip to a shop).
    return kits.sort((a, b) => b.power - a.power || Number(Boolean(b.weapon.owned)) - Number(Boolean(a.weapon.owned)))[0] ?? null;
}

/**
 * The combat spell to train with: the strongest of TSPS's combat spells (`spells`: read.skillMethods rows of kind "cast" with
 * `at.spell`, no teleport) its Magic level allows whose runes it has (`runes(name)` carried, worn staves counted by the game's own
 * canCast: `castable(name)`) or can buy (`sold(name)` a price or null) with `coins`. Returns `{ spell, need }`: `need` the runes it
 * must still get for `casts` casts (empty when it can cast now). Null when no spell is within its level. `runes(name)` is what it
 * has to hand (carried, or worn as a staff gives them); `banked(name)` what its bank holds: those are taken out, not bought, so only
 * the rest is priced (audit 2026-12-20: 150 casts of banked runes counted as held, so nothing was withdrawn and nothing could be cast).
 */
function magicKit({ spells = [], level = 1, castable = () => false, runes = () => 0, banked = () => 0, sold = () => null, coins = 0, casts = 100, wields = null, book = "normal" }) {
    // The hardest hit first, of those any target takes and no staff it lacks is needed for (skillMethods `maxHit`, `limitedTargets`, `staff`:
    // seen live, Curse, Crumble Undead and Saradomin Strike were "the strongest"). An SDK without `maxHit`: by level, as before.
    const known = spells.some(s => s.maxHit > 0);
    const usable = spells.filter(s => s.kind === "cast" && s.at?.spell && !/teleport/i.test(s.name) && (s.level ?? 99) <= level && (s.inputs ?? []).length)
        .filter(s => (!known || s.maxHit > 0) && !s.limitedTargets && (s.at.spellbook ?? book) === book && (!s.staff || lower(s.staff) === lower(wields)))
        .sort((a, b) => (b.maxHit ?? 0) - (a.maxHit ?? 0) || (b.level ?? 0) - (a.level ?? 0));
    for (const s of usable) {
        if (castable(s.name)) return { spell: s.name, need: [] };
        const need = (s.inputs ?? []).map(i => ({ name: i.name, count: Math.max(0, i.count * casts - runes(i.name)) })).filter(n => n.count > 0);
        const cost = need.reduce((t, n) => { const buy = Math.max(0, n.count - Math.max(0, banked(n.name))); return t + (buy > 0 ? (sold(n.name) ?? Infinity) * buy : 0); }, 0);
        if (cost <= coins) return { spell: s.name, need };
    }
    return null;
}

/**
 * The step that gets a style's kit ready, or null when it is ready. `buy(name, amount)`: a shop step for it, or null (no shop it can
 * use). Ranged: the weapon in hand (equip a carried one, take a banked one out, buy one), then its ammunition (`ammo`: how many it
 * has worn and carried, `ammoBanked` in the bank): at least `ammoMin` ready, else taken out or `ammoWant` bought. Magic: the
 * runes the kit still needs, taken out of the bank (`banked(name)`) or bought. Melee: null (Fighting arms it). Ammunition is bought
 * for what the coins pay (`coins`, `priceOf(name)`): up to `ammoWant` less what it has, never a lot it cannot afford, and past a trip's
 * worth only for a quarter of them.
 */
function prepare({ style, kit, ammo = 0, ammoBanked = 0, ammoMin = 30, ammoWant = 200, banked = () => 0, carried = () => 0, buy = () => null, coins = Infinity, priceOf = () => null }) {
    if (style === "ranged" && kit) {
        const w = kit.weapon;
        if (w.where === "carried") return { do: "equip", item: w.name, why: "wields its " + lower(w.name) + " to train Ranged" };
        if (w.where === "bank") return { do: "withdraw", from: "bank", items: [w.name], forMethod: "combat", why: "takes its " + lower(w.name) + " out to train Ranged" };
        if (w.where === "shop") return buy(w.name, 1) ?? null;
        if (!kit.ammo) return null;
        const a = kit.ammo.name;
        if (carried(a) > 0) return { do: "equip", item: a, why: "puts its " + lower(a) + "s in the quiver" };
        if (ammo >= ammoMin) return null;
        if (ammoBanked > 0) return { do: "withdraw", from: "bank", items: [a], amounts: { [a]: ammoBanked }, forMethod: "combat", why: "takes its " + lower(a) + "s out" };
        const price = priceOf(a) ?? kit.ammo.price ?? null;
        const amount = Math.min(Math.max(1, ammoWant - ammo), price > 0 && Number.isFinite(coins) ? Math.min(Math.floor(coins / price), Math.max(ammoMin, Math.floor(coins / 4 / price))) : ammoWant);
        return amount > 0 ? buy(a, amount) ?? null : null;
    }
    if (style === "magic" && kit) {
        for (const n of kit.need ?? []) {
            const inBank = banked(n.name);
            if (inBank > 0) return { do: "withdraw", from: "bank", items: [n.name], amounts: { [n.name]: inBank }, forMethod: "combat", why: "takes its " + lower(n.name) + "s out for " + kit.spell };
            const step = buy(n.name, n.count);
            if (step) return step;
        }
    }
    return null;
}

/** What a kit uses up (`combat`: { style, kit }; `spells`: magicKit's): its spell's runes, its bow's ammunition. It stays in the bag. */
const uses = (combat, spells = []) => combat?.style === "magic" ? (spells.find(s => s.name === combat.kit?.spell)?.inputs ?? []).map(i => i.name)
    : combat?.style === "ranged" && combat.kit?.ammo?.name ? [combat.kit.ammo.name] : [];

module.exports = { uses, STYLES, B, levelOf, choose, styleOf, rangedKit, magicKit, prepare, lower };
