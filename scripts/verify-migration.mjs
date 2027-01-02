// Run before cutover against clean copies of the two original source trees.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const [oldServer, oldClient, target] = process.argv.slice(2);
assert(target, "Usage: node scripts/verify-migration.mjs <legacy-server> <legacy-client> <tsps/client>");
const client = resolve(target);
const run = (cwd, cmd, ...args) => execFileSync(cmd, args, { cwd, stdio: "inherit" });
const rows = root => JSON.parse(readFileSync(join(root, "catalogue.json"))).plugins;
const python = process.platform === "win32" ? "python" : "python3";
const compare = (a, b) => assert(readFileSync(a).equals(readFileSync(b)), "Changed output: " + b);
run(".", process.execPath, "scripts/catalogues.mjs", "both");
assert.deepEqual(rows("dist/client-source"), rows(oldClient));
assert.deepEqual(rows("dist/server-source"), rows(oldServer));
for (const root of [oldServer, "."]) run(root, python, "scripts/package-plugin.py", "--catalogue");
for (const { id, version } of rows(oldServer)) {
    const file = join("dist", id + "-" + version + ".zip");
    compare(join(oldServer, file), file);
}
const temp = mkdtempSync(resolve("dist/parity-"));
try {
    const before = join(temp, "before"), after = join(temp, "after");
    run(oldClient, process.execPath, "scripts/package.mjs", client, before);
    run("dist/client-source", process.execPath, resolve("client-hub/scripts/package.mjs"), client, after);
    const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name).slice(dir.length + 1)).sort();
    assert.deepEqual(files(before), files(after));
    for (const file of files(before)) compare(join(before, file), join(after, file));
    run(".", process.execPath, "client-hub/scripts/smoke.mjs", client, after);
    console.log("Identical catalogues and package bytes for", rows(oldServer).length, "server and", rows(oldClient).length, "client plugins.");
} finally {
    rmSync(temp, { recursive: true, force: true });
}
