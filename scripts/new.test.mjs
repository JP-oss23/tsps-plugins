import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("scripted creation makes one paired plugin and refuses to replace it", t => {
    const cwd = mkdtempSync(join(tmpdir(), "plugin-new-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    mkdirSync(join(cwd, "plugins"));
    const create = () => execFileSync(process.execPath, [
        fileURLToPath(new URL("./new.mjs", import.meta.url)), "frost-king", "both", "Frost King", "Sasha", "required",
    ], { cwd, stdio: "pipe" });
    create();
    const plugin = JSON.parse(readFileSync(join(cwd, "plugins/frost-king/plugin.json")));
    assert.equal(plugin.server.name, "FrostKing");
    assert.equal(plugin.client.mode, "required");
    assert.equal(plugin.cache, undefined);
    assert.throws(create, /already exists/i);
});
