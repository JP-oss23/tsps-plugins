"use strict";
// The player as one text and one set of functions, for the tests that ask how a step is decided and played. The code is in several files
// (Live decides, the Do modules play a step, Reaching and Nearest find the way); a Do module's function is put back where Live calls it.
const fs = require("node:fs");
const path = require("node:path");

const SRC = path.join(__dirname, "../../../../src");
const read = name => fs.readFileSync(path.join(SRC, name), "utf8").replace(/\r\n/g, "\n");
const DO = fs.readdirSync(SRC).filter(f => /^Do[A-Z]\w+\.LivingPlayer\.js$/.test(f));
const FILES = ["Options", "Nearest", "Reaching", "Timing", "QuestWords"].map(n => n + ".LivingPlayer.js");

function source() {
    const played = new Map();
    for (const file of DO) for (const [, name, body] of read(file).matchAll(/^async function (\w+)\(during\) \{\n([\s\S]*?)\n\}$/gm))
        played.set(file.split(".")[0] + "." + name, body.replace(/^    const \{[^}]*\} = during;\n?/, "").replace(/\bduring\./g, "").replace(/\n(?=[^\n])/g, "\n    "));
    const live = read("Live.LivingPlayer.js").replace(/(?:\{\n\s+const over = )?await (Do\w+\.\w+)\(during\);(?:\n\s+if \(over\) return over;\n\s+\})?/g, (_, name) => "{\n    " + played.get(name) + "\n    }");
    return [...FILES.map(read), live, read("Play.LivingPlayer.js"), read("LivingPlayer.plugin.js")].join("\n");
}

/** Every function the pieces give each other, beside what the plugin itself exports. */
const player = () => Object.assign({}, ...[...FILES, "Play.LivingPlayer.js", "LivingPlayer.plugin.js"].map(f => require(path.join(SRC, f))));

module.exports = { source, player };
