"use strict";

// Where a player SDK module lives in the selected TSPS checkout (tsps-baseline.cjs: the pin's checkout, or TSPS_CHECKOUT). The SDK
// kept its files flat under player-sdk/ (the release pin 16e6c629c6) and moved its cores to player-sdk/runtime/ later: tests and
// tools ask here for a module by name instead of each writing the path. The file is found first and required after, so an error
// inside the module (a dependency that is missing, server/dist not built) is reported as itself, never as "not found".
const fs = require("node:fs");
const path = require("node:path");
const baseline = require("./tsps-baseline.cjs");

const LAYOUTS = ["runtime", ""];

/** The full path of `<name>.PlayerSdk.js`; throws naming every place it looked. */
function sdkFile(name, dir = baseline.checkout()) {
    const root = path.join(dir, "server/plugins/player-sdk");
    const tried = LAYOUTS.map(at => path.join(root, at, name + ".PlayerSdk.js"));
    const found = tried.find(file => fs.existsSync(file));
    if (!found) throw new Error("No player SDK module " + name + " in the TSPS checkout; looked at " + tried.join(", "));
    return found;
}

const sdkModule = (name, dir) => require(sdkFile(name, dir));

module.exports = { sdkFile, sdkModule };
