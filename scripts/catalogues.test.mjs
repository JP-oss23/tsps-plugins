import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { catalogues, readPlugins } from "./catalogues.mjs";

const base = { name: "Example", version: "1.0.0", author: "Tester", description: "Demo", category: "Community" };
const server = { name: "Example" };
const ids = catalogue => catalogue.plugins.map(row => row.id);

test("only standalone clients appear in browse, all companions remain downloadable", () => {
    const data = catalogues([
        { ...base, id: "camera", client: {} },
        { ...base, id: "quests", server: { name: "Quests" } },
        { ...base, id: "mounts", server: { ...server, requiredClientPlugins: ["camera", "mounts"] }, client: {} },
        { ...base, id: "boss", server: { name: "Boss" }, client: { mode: "optional" } },
    ]);
    assert.deepEqual(ids(data.website), ["camera", "quests", "mounts", "boss"]);
    assert.deepEqual(ids(data.clients), ["camera", "mounts", "boss"]);
    assert.deepEqual(ids(data.browse), ["camera"]);
    assert.deepEqual(ids(data.servers), ["quests", "mounts", "boss"]);
    assert.deepEqual(data.manifests.get("mounts").requiredClientPlugins, ["camera", "mounts"]);
    assert.equal(data.manifests.get("boss").requiredClientPlugins, undefined);
    assert.equal(data.clients.plugins[1].mode, "required");
});

test("asset-only clients need no class, install or browse listing", () => {
    const cache = { models: { wand: "wand.dat" } };
    const p = { ...base, id: "magic", cache: { items: { wand: "wand.json" }, ...cache } };
    const data = catalogues([p]);
    assert.deepEqual(ids(data.clients), []);
    assert.equal(data.website.plugins[0].assets, true);
    assert.equal(data.manifests.get("magic").requiredClientPlugins, undefined);
    assert.deepEqual(data.manifests.get("magic").cache, p.cache);
    assert.throws(() => catalogues([{ ...p, cache: { ...cache, animations: {} } }]), /empty cache group animations/);
    const definitions = catalogues([{ ...p, cache: { items: p.cache.items } }]);
    assert.equal(definitions.website.plugins[0].assets, undefined);
    assert.deepEqual(definitions.clients.plugins, []);
    assert.throws(() => catalogues([{ ...p, server: { ...server, cache } }]));
    assert.throws(() => catalogues([{ ...p, client: { cache } }]));
});

test("reject conflicting IDs, aliases, versions and unsafe directories", () => {
    const p = { ...base, id: "demo", server, client: { directory: "demo" } };
    for (const rows of [[p, p], [p, { ...p, id: "other" }], ...[
        { directory: "../escape" }, { version: "2.0.0" }, { mode: "unknown" }, { id: "swap" },
    ].map(client => [{ ...p, client }])]) assert.throws(() => catalogues(rows));
});

test("only supported categories reach the Hub and server ZIP", () => {
    const p = { ...base, id: "demo", category: "NPCs", server };
    assert.equal(catalogues([p]).manifests.get("demo").category, "NPCs");
    for (const category of ["Ghost", "@ Ghost Plugins @", "", undefined, "NPCs "]) {
        assert.throws(() => catalogues([{ ...p, category }]), /category/);
    }
    assert.throws(() => catalogues([{ ...p, server: { ...server, category: "Ghost" } }]), /category/);
    assert.throws(() => catalogues([{ ...p, client: { category: "Ghost" } }]), /category/);
    assert.throws(() => catalogues([{ ...base, id: "demo", client: {}, category: "Ghost" }]), /category/);
});

test("both published catalogues are generated from the current manifests", () => {
    assert.deepEqual(readPlugins().website, JSON.parse(readFileSync("hub.json")));
    assert.deepEqual(readPlugins().servers, JSON.parse(readFileSync("catalogue.json")));
});

test("new client, server and paired templates stage independently without leaking code", t => {
    const cwd = mkdtempSync(join(tmpdir(), "unified-hub-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    mkdirSync(join(cwd, "plugins"));
    for (const name of ["shared", "tests", "missingicon.png"]) cpSync(join("client-hub", name), join(cwd, "client-hub", name), { recursive: true });
    const run = (file, ...args) => execFileSync(process.execPath, [resolve(file), ...args], { cwd, stdio: "pipe" });
    for (const id of ["demo-", "demo--client"]) {
        assert.throws(() => run("scripts/new.mjs", id, "client", "Demo", "Tester"), /single hyphens/);
        assert.deepEqual(readdirSync(join(cwd, "plugins")), []);
        assert(!readdirSync(cwd).includes("hub.json"));
    }
    for (const type of ["client", "server", "both"]) run("scripts/new.mjs", "demo-" + type, type, "Demo", "Tester", "required");
    assert.throws(() => run("scripts/new.mjs", "demo-both", "client", "Duplicate", "Tester"));
    run("scripts/catalogues.mjs", "both");
    const dist = join(cwd, "dist");
    assert.deepEqual(readdirSync(join(dist, "server-source/plugins/demo-both")).sort(), ["DemoBoth.plugin.js", "plugin.json"]);
    assert.deepEqual(readdirSync(join(dist, "client-source/plugins/demo-both")).sort(), ["DemoBothPlugin.ts", "README.md"]);
    assert.deepEqual(JSON.parse(readFileSync(join(dist, "server-source/plugins/demo-both/plugin.json"))).requiredClientPlugins, ["demo-both"]);
    writeFileSync(join(cwd, "plugins/demo-both/server/plugin.json"), "{}");
    assert.throws(() => run("scripts/catalogues.mjs", "server"));
});
