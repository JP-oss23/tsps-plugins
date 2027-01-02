import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { cancel, confirm, intro, isCancel, outro, select, text } from "@clack/prompts";
import { allowedTags } from "../client-hub/scripts/tags.mjs";
import { catalogues, categories, idPattern, readPlugins, writeIndexes } from "./catalogues.mjs";

async function ask(prompt) {
    const value = await prompt;
    if (isCancel(value)) {
        cancel("Cancelled. No files created.");
        process.exit(130);
    }
    return typeof value === "string" ? value.trim() : value;
}
const required = value => value?.trim() ? undefined : "Enter a value.";
const choose = (message, values, initialValue) => ask(select({
    message, initialValue, options: values.map(value => ({ value, label: value })),
}));

async function main() {
    const [, , suppliedId, side, titleArg, authorArg, modeArg] = process.argv;
    const interactive = !suppliedId || !side || !titleArg || !authorArg || (side === "both" && !modeArg);
    if (interactive) intro("Create a TSPS plugin");
    const id = suppliedId ?? await ask(text({
        message: "Plugin ID", placeholder: "frost-king",
        validate(value) {
            const id = value?.trim() ?? "";
            if (!idPattern.test(id) || /--|-$/.test(id)) return "Use lowercase letters, numbers and single hyphens. Start with a letter and use up to 64 characters.";
            if (existsSync(join("plugins", id))) return "This plugin ID is already in use.";
        },
    }));
    assert.match(id, idPattern);
    const dir = join("plugins", id);
    assert(!existsSync(dir), "Already exists: " + id);
    const type = side ?? await ask(select({
        message: "Where does the plugin run?",
        options: [
            { value: "both", label: "Server and client" },
            { value: "server", label: "Server only" },
            { value: "client", label: "Client only" },
        ],
    }));
    assert(["client", "server", "both"].includes(type), "Use client, server or both");
    const title = id.replace(/(^|-)([a-z0-9])/g, (_, sep, ch) => (sep ? " " : "") + ch.toUpperCase());
    const name = titleArg ?? await ask(text({ message: "Name", initialValue: title, validate: required }));
    const author = authorArg ?? await ask(text({ message: "Author", validate: required }));
    const description = interactive ? await ask(text({ message: "Description", validate: required })) : name + " plugin";
    const base = title.replaceAll(" ", "");
    const p = { id, name, author, version: "1.0.0", description };
    if (type !== "client") {
        p.category = interactive ? await choose("Server category", categories, "Community") : "Community";
        p.server = { name: base };
    }
    if (type !== "server") {
        const mode = type === "client" ? "standalone" : modeArg ?? await ask(select({
            message: "How do players get the client plugin?",
            options: [
                { value: "required", label: "Required — loads automatically on worlds running this plugin" },
                { value: "optional", label: "Optional — hidden from browsing, other plugins can require it" },
                { value: "standalone", label: "Standalone — players install it from the Hub" },
            ],
        }));
        const tag = interactive ? await choose("Client tag", [...allowedTags], allowedTags.has(p.category) ? p.category : "Utilities") : "Utilities";
        const entry = base + "Plugin";
        assert.match(entry, /^[A-Z][a-zA-Z0-9]*Plugin$/, "Use single hyphens between words in a client plugin ID");
        p.client = { mode, entry, configKey: base.toLowerCase() + "plugin", tags: [tag], icon: false, hasConfig: false };
    }
    if (interactive && p.server && await ask(confirm({
        message: "Include custom cache assets? This adds an example item and registers the cache.",
        initialValue: false,
    }))) {
        p.cache = { items: { example: "items/example.json" } };
    }
    catalogues([p]);
    const existing = readPlugins();
    if (p.client) assert(!existing.clients.plugins.some(c => c.directory === id || c.configKey === p.client.configKey), "Client directory or key already in use");
    if (p.server) assert(![...existing.manifests.values()].some(m => m.name.toLowerCase() === base.toLowerCase()), "Server name already in use");
    if (p.server) p.server.order = existing.servers.plugins.length;
    mkdirSync(dir);
    const save = (file, text) => writeFileSync(join(dir, file), text + "\n", { flag: "wx" });
    save("plugin.json", JSON.stringify(p, null, 2));
    if (p.cache) {
        mkdirSync(join(dir, "cache/items"), { recursive: true });
        save("cache/items/example.json", JSON.stringify({ copyFrom: 983, fields: { name: "Example key" } }, null, 2));
    }
    if (p.server) {
        mkdirSync(join(dir, "server"));
        save("server/" + base + ".plugin.js", `module.exports = {
    name: "${base}",${p.cache ? '\n    dependsOn: ["PluginCache"],' : ""}
    register(api) {
        ${p.cache ? `api.onCustomEvent("cache:collect", ({ bundles }) => bundles.push({ namespace: "${id}", directory: __dirname }));` : "// Register server events here."}
    },
};`);
    }
    if (p.client) {
        mkdirSync(join(dir, "client"));
        save("client/README.md", "# " + name);
        save("client/" + p.client.entry + ".ts", `import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";

export class ${p.client.entry} extends Plugin {
    static descriptor: PluginDescriptor = {
        name: ${JSON.stringify(name)},
        configKey: "${p.client.configKey}",
        enabledByDefault: false,
    };
}`);
    }
    writeIndexes(readPlugins());
    if (interactive) outro(`Created ${dir}. Run yarn plugin:build ${id} to test the build.`);
    else console.log("Created " + dir);
}

await main();
