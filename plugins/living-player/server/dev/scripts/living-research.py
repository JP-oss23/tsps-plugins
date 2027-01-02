"""Offline developer reference. No server access, account data or plugin dependency."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
REV = "6f4c4cbd3e60e2a51502c6497980af5529b19a13"
SOURCE = f"https://raw.githubusercontent.com/RSPSApp/osrsreboxed-db/{REV}/docs/"
CACHE = ROOT / "dist/research" / REV
DB = ROOT / "dist/living-research.sqlite"
HASHES = {
    "ground-item-spawns": "4c5619a145f07a8ca59496c046aac803bcef8c4249d4d842f87795c72eb75546",
    "items-complete": "e36b1ae026bcae69a6fdfac359ee5ce54b05f4bd8984365b34c72afe2284924d",
    "monsters-complete": "7f2098160528930d868cdd15c0470edd7b5a4e49e921e18034057ba439fec1c3",
    "prayers-complete": "7e9ee86bbcd969d603274ab130015c43af6f6599c85aee184602609e4ebe53fa",
    "shops-items-by-shop": "832285129a321fdf2bfc9d3ac24635d588bf892eb0c20f51757b8f7ded4e1499",
    "slayer-tasks": "42eb58f1691c85769156ca2230ab40f42797331afe6279e4fb47ae726dfc078d",
    "weapon-stats": "92b6a0647d5d73eccc9ad5037c0df9a32d84cd4b541cd350ac04b06ee3e73b29",
}


def load(name):
    path = CACHE / (name + ".json")
    if path.exists():
        raw = path.read_bytes()
    else:
        req = urllib.request.Request(SOURCE + path.name, headers={"User-Agent": "LivingPlayerResearch/0.1"})
        with urllib.request.urlopen(req, timeout=90) as response:
            raw = response.read()
    if hashlib.sha256(raw).hexdigest() != HASHES[name]:
        raise ValueError(f"Unexpected data in {path}. Check pinned source before rebuilding.")
    if not path.exists():
        path.write_bytes(raw)
    return json.loads(raw)


def pick(row, fields):
    return {k: row[k] for k in fields.split() if k in row}


def populate(db, checkout):
    db.executescript("""
        CREATE TABLE sources(file TEXT PRIMARY KEY, sha256 TEXT);
        CREATE TABLE reference(kind TEXT, id INTEGER, name TEXT COLLATE NOCASE, facts TEXT);
        CREATE INDEX by_name ON reference(name,kind);
        CREATE INDEX by_id ON reference(kind,id);
        CREATE TABLE acquisition(item_id INTEGER, via TEXT, source TEXT, details TEXT);
        CREATE INDEX by_item ON acquisition(item_id);
    """)
    db.executemany("INSERT INTO sources VALUES (?,?)",
                   [(SOURCE + k + ".json", v) for k, v in HASHES.items()])

    def local(name):
        data = (checkout / "server/data/definitions" / name).read_bytes()
        db.execute("INSERT INTO sources VALUES (?,?)", (name, hashlib.sha256(data).hexdigest()))
        return json.loads(data)

    def record(kind, key, name, facts):
        db.execute("INSERT INTO reference VALUES (?,?,?,?)", (kind, key, name, json.dumps(facts)))

    def source(key, via, name, facts):
        if key is not None:
            db.execute("INSERT INTO acquisition VALUES (?,?,?,?)", (key, via, name, json.dumps(facts)))

    game = {i["id"]: i for i in local("item-gameplay.json")}
    weapons = load("weapon-stats")
    for key, row in load("items-complete").items():
        facts = pick(row, "wiki_url last_updated members incomplete duplicate noted placeholder tradeable_on_ge equipable_by_player equipment weapon")
        if key in weapons:
            facts["weaponStats"] = weapons[key]
        match = game.get(row["id"])
        facts["tspsNameMatch"] = bool(match and match["name"].casefold() == row["name"].casefold())
        if facts["tspsNameMatch"]:
            facts["tsps"] = pick(match, "doubleHanded equipmentType weaponInterface")
        record("item", row["id"], row["name"], facts)

    for row in load("monsters-complete").values():
        facts = {k: v for k, v in row.items() if k.startswith(("defence_", "elemental_"))}
        facts.update(pick(row, "wiki_url members incomplete combat_level hitpoints max_hit attack_type slayer_level slayer_masters"))
        record("monster", row["id"], row["name"], facts)
    for row in load("prayers-complete").values():
        record("prayer", row["id"], row["name"], pick(row, "wiki_url members requirements drain_per_minute bonuses"))
    for key, master in load("slayer-tasks").items():
        for task in master["tasks"]:
            record("task", key, task["name"], {"master": master["name"], **pick(task, "quantity slayer_level combat_level npc_names")})
    for shop, row in load("shops-items-by-shop").items():
        for item in row["items"]:
            source(item["id"], "shop", shop, {"currency": row["shop_info"].get("currency"),
                   "owners": [o["name"] for o in row.get("owners", [])], "listedStock": item.get("stock")})
    for row in load("ground-item-spawns")["rows"]:
        if row.get("id") is not None and row.get("candidate_ids") == [row["id"]]:
            source(row["id"], "spawn", row["page"], pick(row, "x y plane members unresolved_reasons"))
    drops = local("npc-drops.json")
    for npc in drops["npcs"].values():
        for table in npc["tables"]:
            for entry in drops["tables"][table]["entries"]:
                source(entry.get("item_id"), "direct-drop", npc["name"],
                       {"npcId": npc["npc_id"], "table": table, "conditional": bool(entry.get("notes"))})
    for name, url in (("OSRS Wiki contributors", "https://oldschool.runescape.wiki/"),
                      ("OSRSReboxed contributors", f"https://github.com/RSPSApp/osrsreboxed-db/tree/{REV}"),
                      ("Wiki-derived research, CC BY-NC-SA 3.0", "https://creativecommons.org/licenses/by-nc-sa/3.0/")):
        db.execute("INSERT INTO attribution VALUES (?,?)", (name, url))


def build(checkout):
    CACHE.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=DB.parent) as temp:
        dest = Path(temp) / DB.name
        db = sqlite3.connect(dest)
        try:
            db.execute("CREATE TABLE attribution(name TEXT, url TEXT)")
            populate(db, checkout)
            db.commit()
            for group in ("reference", "acquisition"):
                print(group, dict(db.execute(f"SELECT {'kind' if group == 'reference' else 'via'},count(*) FROM {group} GROUP BY 1")))
        finally:
            db.close()
        dest.replace(DB)


def compare(db, guides, group):
    selection = guides["gear"][group]
    rows = []
    for key in selection["items"]:
        name, facts = db.execute("SELECT name,facts FROM reference WHERE kind='item' AND id=?", (key,)).fetchone()
        item = json.loads(facts)
        if not item["tspsNameMatch"]:
            raise ValueError(f"Reconcile item {key} with the target checkout first")
        gear = item["equipment"]
        weapon = item.get("weapon") or {}
        check = guides["extraQuestChecks"].get(str(key))
        rows.append(dict(id=key, name=name, slot=gear["slot"], members=item.get("members"),
                         wiki=item.get("wiki_url"), requirements=gear.get("requirements"),
                         extraCheck=dict(quest=check["quest"], url=guides["sources"][check["guide"]]) if check else None,
                         speed=weapon.get("attack_speed"),
                         training=[s.get("experience") for s in weapon.get("stances") or []],
                         bonuses={k: v for k, v in gear.items() if k not in ("slot", "requirements") and v}))
    return dict(verified=False, guide=guides["sources"][selection["guide"]], check=selection["check"], candidates=rows)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--checkout", type=Path, default=ROOT.parent / "tsps")
    cli.add_argument("kind", choices=["build", "item", "monster", "task", "prayer", "sources", "guide", "gear"])
    cli.add_argument("query", nargs="?")
    args = cli.parse_args()
    if args.kind == "build":
        return build(args.checkout)
    if not args.query:
        cli.error("Supply a name or numeric ID")
    guides = json.loads((ROOT / "data/living-guides.json").read_bytes())
    if args.kind == "guide":
        result = [dict(row, links=[guides["sources"][s] for s in [row["guide"], *row["related"]]])
                  for row in guides["skills"] if row["skill"] == args.query.lower()]
    else:
        db = sqlite3.connect(DB.as_uri() + "?mode=ro", uri=True)
        try:
            field = "id" if args.query.isdecimal() else "name"
            if args.kind == "gear":
                if args.query not in guides["gear"]:
                    cli.error("Choose " + ", ".join(guides["gear"]))
                result = compare(db, guides, args.query)
            elif args.kind == "sources":
                rows = db.execute(f"""SELECT DISTINCT r.id,a.via,a.source,a.details FROM reference r
                    JOIN acquisition a ON a.item_id=r.id WHERE r.kind='item' AND r.{field}=?
                    ORDER BY 1,2,3""", (args.query,))
                result = [dict(itemId=i, via=v, source=n, details=json.loads(d)) for i,v,n,d in rows]
            else:
                rows = db.execute(f"SELECT id,name,facts FROM reference WHERE kind=? AND {field}=? ORDER BY id",
                                  (args.kind, args.query))
                result = [dict(id=i, name=n, facts=json.loads(d)) for i,n,d in rows]
        finally:
            db.close()
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
