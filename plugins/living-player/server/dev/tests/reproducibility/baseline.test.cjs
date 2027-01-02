"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { verify, BASELINE } = require("../../scripts/tsps-baseline.cjs");

// Every other test reads TSPS from this checkout. Drift means the results describe a different TSPS than the one pinned.
test("the TSPS checkout is at the pinned baseline commit", () => {
    const result = verify();
    assert.ok(result.at, "no git checkout at " + result.dir + " (set TSPS_CHECKOUT or fix tsps-baseline.json)");
    assert.ok(result.ok, "TSPS checkout " + result.dir + " is at " + result.at.slice(0, 10) + ", the baseline is " + BASELINE.commit
        + ": run the suite with TSPS_CHECKOUT pointing at the baseline, or move the pin after it passes on the new commit");
});
