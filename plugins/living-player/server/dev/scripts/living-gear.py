"""Build-time only: write ../src/data/combat/Gear.LivingPlayer.js, a compact gear ladder per slot and combat style.

Reads dist/living-research.sqlite (scripts/living-research.py, osrsreboxed-db). For each slot and style it keeps only the
items that beat every item easier to wield, so the bot can pick the best piece it is able to use. Skill requirements only:
quest and other requirements are not in the source, so a rung is a candidate, not a guarantee.
"""
import json, re, sqlite3, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
DB = ROOT / "dist/living-research.sqlite"
OUT = ROOT / "../src/data/combat/Gear.LivingPlayer.js"

# style -> how to score a piece in that slot
def score(style, e, slot, speed=None):
    # Weapons: a damage-per-tick proxy, (accuracy + 64) * (strength + 64) / attack speed, so a fast whip beats a slow heavy weapon.
    if slot in ("weapon", "2h") and speed and style in ("melee", "ranged"):
        if style == "melee":
            return (max(e["attack_stab"], e["attack_slash"], e["attack_crush"]) + 64) * (e["melee_strength"] + 64) / speed / 100
        return (e["attack_ranged"] + 64) * (e["ranged_strength"] + 64) / speed / 100
    if style == "melee":
        return max(e["attack_stab"], e["attack_slash"], e["attack_crush"]) + 2 * e["melee_strength"] if slot in ("weapon", "2h") else max(e["attack_stab"], e["attack_slash"], e["attack_crush"]) + 3 * e["melee_strength"] + (e["defence_stab"] + e["defence_slash"] + e["defence_crush"]) / 3
    if style == "ranged":
        return e["attack_ranged"] + 3 * e["ranged_strength"] + e["defence_ranged"] / 3
    if style == "magic":
        return e["attack_magic"] + 100 * e["magic_damage"] + e["defence_magic"] / 3
    return sum(e["defence_" + k] for k in ("stab", "slash", "crush", "magic", "ranged")) + 5 * e["prayer"]

def main():
    c = sqlite3.connect(DB)
    obtainable = {r[0] for r in c.execute("select distinct item_id from acquisition")}
    variant = re.compile(r"\((bh|deadman|or|f|perfected|corrupted|inactive|broken|uncharged|e|i|cr|g|t|l|nz|trouver|beta|resprited|degraded|\d+)\)|corrupted|zuriel|deadman|vesta|statius|morrigan|damaged|blackjack|bearhead|cosmetic", re.I)
    suspect = []
    items = []
    for iid, name, facts in c.execute("select id, name, facts from reference where kind='item'"):
        f = json.loads(facts)
        eq = f.get("equipment")
        if not eq or not f.get("equipable_by_player") or f.get("duplicate") or f.get("noted") or f.get("placeholder") or f.get("incomplete"):
            continue
        # Only Grand Exchange items are on the ladder: a character can really buy them. Untradeable gear (fire cape, void, defenders) is left out, and so are event, Deadman and Bounty Hunter variants.
        if variant.search(name) or not f.get("tradeable_on_ge"):
            continue
        items.append((iid, name, f, eq))
    ladders = {}
    for style in ("melee", "ranged", "magic", "tank"):
        for slot in sorted({eq["slot"] for _, _, _, eq in items}):
            pool = []
            for iid, name, f, eq in items:
                if eq["slot"] != slot:
                    continue
                req = eq.get("requirements") or {}
                s = score(style, eq, slot, (f.get("weapon") or {}).get("attack_speed"))
                if s <= 0:
                    continue
                # Strong gear with no recorded requirement means the source is missing it, not that anyone can wear it.
                if not req and s > 40:
                    suspect.append(name)
                    continue
                pool.append((sum(req.values()), -s, iid, name, req, f, eq, s))
            pool.sort(key=lambda p: (p[0], p[1], p[2]))
            best, rungs = 0, []
            for cost, _, iid, name, req, f, eq, s in pool:
                if s <= best + 1e-9:
                    continue
                best = s
                rung = {"id": iid, "name": name, "req": req, "score": round(s, 1)}
                if f.get("members") is False:
                    rung["f2p"] = 1
                if not f.get("tradeable_on_ge"):
                    rung["untradeable"] = 1
                w = f.get("weapon")
                if w:
                    rung["speed"] = w["attack_speed"]
                    rung["type"] = w["weapon_type"]
                rungs.append(rung)
            if rungs:
                ladders.setdefault(slot, {})[style] = rungs
    # Recognition index: every Grand Exchange item and every untradeable item with a requirement, so a character knows what it already
    # owns even when the optimiser left that item off the ladder. [id, slot, melee, ranged, magic, tank, skill, level, skill, level ...]
    slots = sorted({eq["slot"] for _, _, _, eq in items} | {r["equipment"]["slot"] for r in []})
    skills = []
    index = []
    for iid, name, facts in c.execute("select id, name, facts from reference where kind='item'"):
        f = json.loads(facts)
        eq = f.get("equipment")
        if not eq or not f.get("equipable_by_player") or f.get("duplicate") or f.get("noted") or f.get("placeholder") or f.get("incomplete"):
            continue
        req = eq.get("requirements") or {}
        if not (f.get("tradeable_on_ge") or req):
            continue
        if eq["slot"] not in slots:
            slots.append(eq["slot"])
        row = [iid, slots.index(eq["slot"])]
        speed = (f.get("weapon") or {}).get("attack_speed")
        scores = [max(0, round(score(style, eq, eq["slot"], speed))) for style in ("melee", "ranged", "magic", "tank")]
        # Gear with no combat value (cosmetics, skilling outfits) is not worth recognising for fights.
        if max(scores) < 8:
            continue
        row += scores
        for skill, level in req.items():
            if skill not in skills:
                skills.append(skill)
            row += [skills.index(skill), level]
        index.append(row)
    data = {"version": 2, "attribution": "Facts from RSPSApp/osrsreboxed-db (equipment stats and skill requirements); quest requirements are not in the source.", "ladders": ladders, "slots": slots, "skills": skills, "index": index}
    text = '"use strict";\n\n// Generated by scripts/living-gear.py from dist/living-research.sqlite. Do not edit.\nmodule.exports = ' + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n"
    OUT.write_text(text, encoding="utf8", newline="\n")
    print("suspect (no recorded requirement, strong):", len(set(suspect)))
    print({s: {st: len(r) for st, r in v.items()} for s, v in ladders.items()}, len(text))

main()
