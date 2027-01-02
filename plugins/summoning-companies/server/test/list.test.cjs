"use strict";

// The list under the orb is a window of the server: the client needs nothing for it.

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

test("nothing of a line is hidden under its own ground", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "src", "companies", "List.Companies.js"), "utf8");
  const PART = eval(`(${source.match(/PART = (\{.*?\});/)[1]})`), NEXT = Number(source.match(/NEXT = (\d+)/)[1]);
  const { row, edge, face, ...on } = PART;
  assert.ok(row < edge && edge < face);
  assert.ok(Object.values(on).every((component) => component > face && component < NEXT));
  // Each fill of a line says its number: one without would be drawn over the text.
  for (const [line] of source.matchAll(/^ {4}(fill|image|text)\(.*inside.*$/gm)) assert.match(line, /component: part\(/);
});
