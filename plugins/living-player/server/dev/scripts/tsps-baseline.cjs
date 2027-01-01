"use strict";

// The pinned TSPS checkout for generators, bundles and tests (tsps-baseline.json). TSPS_CHECKOUT overrides the path; the commit
// is still checked, so an unrelated upstream change shows up as "drift from the baseline" instead of as a broken test.
const path = require("path");
const { execFileSync } = require("child_process");
const repo = path.resolve(__dirname, "..");
const BASELINE = require(path.join(repo, "tsps-baseline.json"));

const checkout = () => path.resolve(repo, process.env.TSPS_CHECKOUT || BASELINE.checkout);

function head(dir = checkout()) {
    try { return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; }
}

// Is the checkout at the pinned commit? `pinned` is a prefix of the full hash.
function verify(dir = checkout()) {
    const at = head(dir);
    return { dir, at, expected: BASELINE.commit, ok: Boolean(at && at.startsWith(BASELINE.commit)) };
}

module.exports = { BASELINE, checkout, head, verify };

if (require.main === module) {
    const args = process.argv.slice(2);
    if (args[0] === "--path") { process.stdout.write(checkout()); return; }
    const result = verify(args[0] === "--check" && args[1] ? path.resolve(args[1]) : checkout());
    console.log(JSON.stringify(result));
    process.exitCode = result.ok ? 0 : 1;
}
