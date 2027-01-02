// Exercise every compiled entry against the pinned client's real classes.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const client = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
const require = createRequire(join(client, "package.json"));
process.chdir(client);
require("tsx/cjs");
for (const ext of [".css", ".glsl", ".png", ".jpg", ".webp"]) {
    require.extensions[ext] = (mod, file) => { mod.exports = file; };
}
globalThis.self = globalThis;
const { Plugin } = require("./runelite/client/plugins/Plugin");
const { plugins } = JSON.parse(readFileSync(join(out, "catalogue.json")));
const modules = new Map();
async function load(id, chain = []) {
    assert(!chain.includes(id), "Circular plugin dependency: " + [...chain, id].join(" -> "));
    if (modules.has(id)) return modules.get(id);
    const p = plugins.find(entry => entry.id === id);
    assert(p, id);
    const refs = new Map();
    for (const dep of p.deps) {
        refs.set(dep, dep.startsWith("plugin:") ? await load(dep.slice(7), [...chain, id])
            : require(["picogl","react","react/jsx-runtime"].includes(dep) ? dep : "./" + dep));
    }
    const factory = (await import(pathToFileURL(join(out, id + ".mjs")))).default;
    const exports = factory(name => { assert(refs.has(name), name); return refs.get(name); }, "");
    const entry = exports[p.entry];
    assert(entry?.prototype instanceof Plugin, id);
    assert.equal(entry.descriptor.configKey, p.configKey, id);
    modules.set(id, exports);
    return exports;
}
for (const {id} of plugins) await load(id);
console.log("Loaded", modules.size, "compiled plugins");
