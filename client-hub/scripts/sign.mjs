import { sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const [, , directory, revision, build] = process.argv;
for (const hash of [revision, build]) assert.match(hash, /^[a-f0-9]{40}$/);
const data = { ...JSON.parse(readFileSync(join(directory, "catalogue.json"))), revision, build };
const signature = sign("sha256", Buffer.from(JSON.stringify(data)), {
    key: process.env.PLUGIN_SIGNING_KEY, dsaEncoding: "ieee-p1363",
}).toString("base64");
writeFileSync(join(directory, "release.json"), JSON.stringify({ data, signature }) + "\n");
