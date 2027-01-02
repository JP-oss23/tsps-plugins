"use strict";
// A stand-in for the player SDK. A test names only the calls it needs, `fakeSdk({ getInventory: () => [] })`, and the code under test finds
// each only at its full path (sdk.client.read.getInventory) as the pinned checkout's API.md lists it. A call in the wrong group throws.
const fs = require("node:fs");
const path = require("node:path");
const { checkout } = require("../../../scripts/tsps-baseline.cjs");

const GROUPS = { client: ["read", "queries", "write", "actions"], data: ["cache", "db", "server"] };
const api = fs.readFileSync(path.join(checkout(), "server", "plugins", "player-sdk", "API.md"), "utf8");
/** Every documented call, by its full path without `sdk.`: "client.read.getInventory". */
const PATHS = new Set([...api.matchAll(/`(?:async )?sdk\.((?:client\.(?:read|queries|write|actions)|data\.(?:cache|db|server))\.[a-zA-Z]+)/g)].map(m => m[1]));

// What a test does not name: nothing in the bag, no guide, an item and a price nobody knows, and a planner that has nothing to say.
const DEFAULTS = {
    "client.read.getInventory": () => [], "client.read.getQuestHelper": () => null, "data.db.item": () => null, "data.db.itemValue": () => null,
    "client.queries.planTravel": () => null, "client.actions.planRoute": async () => null,
};

function group(flat, own, side, name) {
    return new Proxy({}, {
        get(_, key) {
            if (typeof key !== "string") return undefined;
            const at = side + "." + name + "." + key;
            if (!PATHS.has(at)) throw new Error("sdk." + at + " is not in the SDK's API.md");
            return own?.[name]?.[key] ?? (side === "client" ? flat[name]?.[key] : own?.[key]) ?? (key in flat ? flat[key] : DEFAULTS[at]);
        },
        ownKeys: () => [...PATHS].filter(p => p.startsWith(side + "." + name + ".")).map(p => p.split(".")[2]).filter(k => own?.[name]?.[k] ?? flat[name]?.[k] ?? flat[k]),
        getOwnPropertyDescriptor: (target, key) => ({ configurable: true, enumerable: true, writable: true, value: own?.[name]?.[key] ?? flat[name]?.[key] ?? flat[key] }),
    });
}

/** The same object, with `client` and `data` on it as the SDK groups them; what is set on it later counts too. */
function fakeSdk(flat = {}) {
    for (const [side, names] of Object.entries(GROUPS)) {
        const own = flat[side];
        Object.defineProperty(flat, side, { configurable: true, writable: true, enumerable: false, value: Object.fromEntries(names.map(name => [name, group(flat, own, side, name)])) });
    }
    return flat;
}

module.exports = { fakeSdk, PATHS };
