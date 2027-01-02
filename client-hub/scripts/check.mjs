import { allowedTags } from "./tags.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const catalogue = JSON.parse(readFileSync("catalogue.json", "utf8"));
assert.equal(catalogue.format, 1);
assert.ok(Array.isArray(catalogue.plugins) && catalogue.plugins.length);
const ids = new Set();
const keys = new Set();
const directories = new Set();
for (const plugin of catalogue.plugins) {
    for (const key of ["id", "name", "author", "description", "version", "directory", "configKey"]) {
        assert.ok(typeof plugin[key] === "string" && plugin[key].trim(), "Missing " + key);
    }
    assert.ok(Array.isArray(plugin.tags) && plugin.tags.length && plugin.tags.every(tag => allowedTags.has(tag)),
        "Invalid tags for " + plugin.id);
    assert.ok(plugin.keywords === undefined || (Array.isArray(plugin.keywords)
        && plugin.keywords.every(word => typeof word === "string" && word.trim())), "Invalid keywords for " + plugin.id);
    assert.equal(new Set(plugin.tags).size, plugin.tags.length, "Duplicate tags for " + plugin.id);
    assert.match(plugin.id, /^[a-z][a-z0-9-]{0,63}$/);
    assert.match(plugin.directory, /^[a-z][a-z0-9-]*$/);
    assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
    for (const [seen, value] of [[ids, plugin.id], [keys, plugin.configKey], [directories, plugin.directory]]) {
        assert.ok(!seen.has(value), "Duplicate " + value);
        seen.add(value);
    }
    const files = readdirSync("plugins/" + plugin.directory);
    assert.ok(files.includes("README.md"), plugin.id);
    assert.match(plugin.entry, /^[A-Z][a-zA-Z0-9]*Plugin$/);
    assert.ok(files.includes(plugin.entry + ".ts") || files.includes(plugin.entry + ".tsx"), plugin.id);
    assert.equal(files.includes("icon.png"), plugin.icon, plugin.id);
    if (plugin.icon) {
        const png = readFileSync("plugins/" + plugin.directory + "/icon.png");
        assert.equal(png.toString("hex", 0, 8), "89504e470d0a1a0a");
        assert.ok(png.readUInt32BE(16) <= 48 && png.readUInt32BE(20) <= 72);
        assert.ok(files.includes("ICON.md"), plugin.id);
    }
}
assert.deepEqual(new Set(readdirSync("plugins")), directories);
assert.equal(readFileSync("missingicon.png").toString("hex", 0, 8), "89504e470d0a1a0a");
console.log("Checked " + ids.size + " client plugins");
