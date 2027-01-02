// Read two clean legacy checkouts. Never edit either input or overwrite an existing destination.
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const [server, client, output] = process.argv.slice(2);
assert(output, "Usage: node scripts/migrate.mjs <old-server> <old-client> <new-plugins-dir>");
const read = file => JSON.parse(readFileSync(file));
const plugins = new Map();
mkdirSync(output);
for (const [side, root] of [["server", server], ["client", client]]) {
    const rows = read(join(root, "catalogue.json")).plugins;
    assert.deepEqual(rows.map(row => row.directory ?? row.id).sort(),
        readdirSync(join(root, "plugins"), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort());
    for (const [order, row] of rows.entries()) {
        const { id, name, version, author, description, ...rest } = row;
        const directory = row.directory ?? id;
        for (const key of [id, directory]) assert.match(key, /^[a-z][a-z0-9-]{0,63}$/);
        const plugin = plugins.get(id) ?? { id, name, version, author, description };
        assert(!plugin[side], "Duplicate " + id);
        const from = join(root, "plugins", directory);
        const to = join(output, id);
        if (side === "server") {
            const manifest = read(join(from, "plugin.json"));
            assert(manifest.id === id && manifest.version === version && manifest.format === 1);
            const { name: runtimeName, description: text, format, id: _, version: __, ...fields } = manifest;
            Object.assign(plugin, rest);
            plugin.server = { order, name: runtimeName, ...(text === description ? {} : { description: text }), ...fields };
            cpSync(from, join(to, side), { recursive: true, filter: f => f !== join(from, "plugin.json") && (!rest.screenshot || f !== join(from, rest.screenshot)) });
            if (rest.screenshot) {
                assert.match(rest.screenshot, /^[\w.-]+\.(png|webp|jpe?g)$/);
                cpSync(join(from, rest.screenshot), join(to, rest.screenshot));
            }
        } else {
            // An existing client sharing an ID was already independently installable.
            const overrides = Object.fromEntries(Object.entries({ name, author, version, description }).filter(([k,v]) => plugin[k] !== v));
            plugin.client = { order, mode: "standalone", ...overrides, ...rest };
            cpSync(from, join(to, side), { recursive: true });
        }
        plugins.set(id, plugin);
    }
}
for (const [id, plugin] of plugins) writeFileSync(join(output, id, "plugin.json"), JSON.stringify(plugin, null, 2) + "\n");
console.log("Migrated", plugins.size, "plugins");
