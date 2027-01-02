// Keep the old preview command available from the unified repository root.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { prepare } from "../../scripts/catalogues.mjs";

const client = resolve(process.argv[2] ?? "../tsps/client");
const out = resolve(client, ".plugin-preview");
prepare("client");
for (const script of ["package", "smoke"]) {
    execFileSync(process.execPath, [resolve("client-hub/scripts/" + script + ".mjs"), client, out],
        { cwd: "dist/client-source", stdio: "inherit" });
}
console.log("Refresh the running development client with ?plugin-preview");
