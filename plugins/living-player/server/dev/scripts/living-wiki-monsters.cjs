"use strict";

// Build-time only: read the Infobox Monster of every pinned monster page (scripts/wiki-fetch.cjs) into data/wiki-monsters.json.
// Facts are per version (a page may have several): combat level, members, slayer level and xp, task category, who assigns it,
// hitpoints, max hit, attack styles, aggression, attributes and the cache npc ids. Nothing is guessed: a field the infobox lacks is absent.
const fs = require("node:fs");
const path = require("node:path");
const { templates } = require("./wikitext.cjs");
const repo = path.resolve(__dirname, "..");
const RAW = path.join(repo, "dist/wiki");
const fileOf = title => title.replace(/[^A-Za-z0-9._-]+/g, "_") + ".json";

const clean = v => String(v ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{[^{}]*\}\}/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const num = v => { const n = Number.parseInt(clean(v).replace(/,/g, ""), 10); return Number.isFinite(n) ? n : undefined; };
const list = v => clean(v).split(/[,/]|\band\b/i).map(s => s.trim().toLowerCase()).filter(Boolean);

// The value of a field for version n: "field<n>" if present, else the plain field.
const pick = (p, field, n) => p[field + n] ?? p[field];

function parseMonster(wikitext) {
    const infos = templates(wikitext, "Infobox Monster");
    const out = [];
    for (const info of infos) {
        const p = info.params;
        const count = Math.max(1, ...Object.keys(p).map(k => Number(k.match(/^version(\d+)$/)?.[1] ?? 0)));
        for (let n = 1; n <= count; n++) {
            const v = { version: clean(p["version" + n]) || undefined, name: clean(pick(p, "name", n)) || undefined };
            const set = (key, value) => { if (value !== undefined && value !== "" && !(Array.isArray(value) && !value.length) && !(value && typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length)) v[key] = value; };
            const members = clean(pick(p, "members", n)).toLowerCase();
            if (members) set("members", members === "yes");
            set("combat", num(pick(p, "combat", n)));
            set("hitpoints", num(pick(p, "hitpoints", n)));
            set("maxHit", num(pick(p, "max hit", n)));
            set("slayerLevel", num(pick(p, "slaylvl", n)));
            set("slayerXp", Number.parseFloat(clean(pick(p, "slayxp", n))) || undefined);
            set("taskCategory", clean(pick(p, "cat", n)) || undefined);
            set("assignedBy", list(pick(p, "assignedby", n)));
            set("attackStyles", list(pick(p, "attack style", n)));
            set("attributes", list(pick(p, "attributes", n)));
            set("speed", num(pick(p, "attack speed", n)));
            set("size", num(pick(p, "size", n)));
            set("levels", Object.fromEntries(["att", "str", "def", "mage", "range"].map(k => [k, num(pick(p, k, n))]).filter(([, x]) => x !== undefined)));
            // Defence bonuses (what the monster resists): stab, slash, crush, magic, light, standard, heavy (ranged).
            set("defence", Object.fromEntries(["dstab", "dslash", "dcrush", "dmagic", "dlight", "dstandard", "dheavy"].map(k => [k.slice(1), num(pick(p, k, n))]).filter(([, x]) => x !== undefined)));
            const weak = clean(pick(p, "elementalweaknesstype", n)).toLowerCase();
            if (weak && weak !== "none") set("weakness", { element: weak, percent: num(pick(p, "elementalweaknesspercent", n)) });
            const yes = k => clean(pick(p, k, n)).toLowerCase() === "yes";
            const no = k => clean(pick(p, k, n)).toLowerCase() === "no";
            const imm = ["immunecannon", "immunethrall", "immuneburn"].filter(yes).map(k => k.slice(6));
            if (clean(pick(p, "poisonous", n))) set("poisonous", yes("poisonous"));
            const pr = num(pick(p, "poisonresistance", n)), vr = num(pick(p, "venomresistance", n));
            if (pr >= 100 || /immune/i.test(clean(pick(p, "poisonresistance", n)))) imm.push("poison");
            if (vr >= 100 || /immune/i.test(clean(pick(p, "venomresistance", n)))) imm.push("venom");
            set("immune", imm);
            const aggressive = clean(pick(p, "aggressive", n)).toLowerCase();
            if (aggressive) set("aggressive", aggressive === "yes");
            set("ids", clean(pick(p, "id", n)).split(/[,\s]+/).map(Number).filter(Number.isInteger));
            out.push(JSON.parse(JSON.stringify(v)));
        }
    }
    return out;
}

function build() {
    const e = require(path.join(repo, "../src/data/knowledge/Entities.LivingPlayer.js"));
    const manifest = require(path.join(repo, "data/wiki-revisions.json")).pages;
    const monsters = {};
    const noInfobox = [], notPinned = [];
    for (const m of e.monsters) {
        const title = m.wiki ? decodeURIComponent(m.wiki.split("/w/")[1].split("#")[0]).replace(/_/g, " ") : m.name;
        const pinned = manifest[title];
        const file = path.join(RAW, fileOf(title));
        if (!pinned || !fs.existsSync(file)) { notPinned.push(m.key); continue; }
        const versions = parseMonster(JSON.parse(fs.readFileSync(file, "utf8")).content);
        if (!versions.length) { noInfobox.push(m.key); continue; }
        monsters[m.key] = { page: title, revid: pinned.revid, versions };
    }
    return { source: "OSRS Wiki Infobox Monster via the MediaWiki API", monsters, noInfobox, notPinned };
}

module.exports = { parseMonster, build };

if (require.main === module) {
    const out = build();
    fs.writeFileSync(path.join(repo, "data/wiki-monsters.json"), JSON.stringify(out, null, 1) + "\n");
    console.log(`${Object.keys(out.monsters).length} monsters; ${out.noInfobox.length} without an infobox; ${out.notPinned.length} not pinned`);
}
