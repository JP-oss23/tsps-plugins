"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const repo = path.resolve(__dirname, "../..");
const wt = require(path.join(repo, "scripts/wikitext.cjs"));

test("templates parse with named and positional parameters, nesting and piped links intact", () => {
    const [t] = wt.templates("a {{Quest details|start = Talk to [[Jamila|the spy]] at {{x|1|2}}.|length = Medium|x}} b", "Quest details");
    assert.equal(t.name, "Quest details");
    assert.equal(t.params.start, "Talk to [[Jamila|the spy]] at {{x|1|2}}.");
    assert.equal(t.params.length, "Medium");
    assert.deepEqual(t.positional, ["x"]);
});

test("only the named template is returned, in page order, including repeats", () => {
    const out = wt.templates("{{A|1}}{{B|2}}{{A|3}}", "A");
    assert.deepEqual(out.map(t => t.positional[0]), ["1", "3"]);
    assert.deepEqual(wt.templates("no templates", "A"), []);
});

test("an unclosed template is ignored rather than swallowing the page", () => {
    assert.deepEqual(wt.templates("{{A|1 and more text", "A"), []);
});

test("a bullet list becomes a tree by asterisk depth, keeping the text of each line", () => {
    const tree = wt.bullets("*Completion of the following quests:\n**[[Contact!]]\n***[[Prince Ali Rescue]]\n***[[Icthlarin's Little Helper]]\n****[[Gertrude's Cat]]\n*{{SCP|Agility|62|link=yes}} {{Boostable|no}}");
    assert.equal(tree.length, 2);
    assert.equal(tree[0].children[0].text, "[[Contact!]]");
    assert.deepEqual(tree[0].children[0].children.map(c => c.text), ["[[Prince Ali Rescue]]", "[[Icthlarin's Little Helper]]"]);
    assert.equal(tree[0].children[0].children[1].children[0].text, "[[Gertrude's Cat]]");
    assert.match(tree[1].text, /SCP\|Agility\|62/);
});

test("a skill requirement keeps its level and whether a boost counts or it is needed to start", () => {
    assert.deepEqual(wt.skillReq("{{SCP|Agility|62|link=yes}} {{Boostable|no}} {{Questreqstart|yes}}"), { skill: "agility", level: 62, boostable: false, atStart: true });
    assert.deepEqual(wt.skillReq("{{SCP|Cooking|30}} {{Boostable|yes}}"), { skill: "cooking", level: 30, boostable: true, atStart: false });
    assert.equal(wt.skillReq("[[Contact!]]"), null);
});

test("links resolve to their target page, ignoring files and section anchors", () => {
    assert.deepEqual(wt.links("[[Contact!]] and [[Coal|lumps of coal]], [[File:x.png]], [[Mage Arena#Rewards|rewards]]"), ["Contact!", "Coal", "Mage Arena"]);
});
