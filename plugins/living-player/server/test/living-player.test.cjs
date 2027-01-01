"use strict";
// What `yarn plugin:test living-player` runs: every test in dev/tests/living-player/, each file in its own process, against the TSPS
// checkout the Hub's command uses (TSPS_ROOT), or TSPS_CHECKOUT. Its server must be built. dev/tests/reproducibility/ is not run here:
// it needs the exact TSPS commit in dev/tsps-baseline.json.
const { test } = require("node:test");
const { execFile } = require("node:child_process");
const fs = require("node:fs"), path = require("node:path");

const folder = path.join(__dirname, "../dev/tests/living-player");
const env = { ...process.env, TSPS_CHECKOUT: process.env.TSPS_CHECKOUT || process.env.TSPS_ROOT || "" };
delete env.NODE_TEST_CONTEXT; // set by the run this file is in: a run inside it would report to nobody

test("Living Player", { concurrency: 2 }, async t => {
    await Promise.all(fs.readdirSync(folder).filter(file => file.endsWith(".test.cjs")).map(file => t.test(file, () => new Promise((resolve, reject) => {
        execFile(process.execPath, ["--test", "--test-reporter=spec", path.join(folder, file)], { env, maxBuffer: 1 << 26 }, (error, out, err) => (error ? reject(new Error(out + err)) : resolve()));
    }))));
});
