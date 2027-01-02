"use strict";

// Talks with NPCs, on the server's quest dialogues.

const { main } = require("./Game.js");

/** What fits in one dialogue box. */
const BOX = 200;

/** A long line as several boxes, cut after a sentence where that is possible, else after a comma, else between words. */
function boxes(text) {
  const parts = [];
  let left = text;
  while (left.length > BOX) {
    const cut = left.slice(0, BOX), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    const at = end > BOX / 3 ? end + 1 : cut.lastIndexOf(", ") > BOX / 3 ? cut.lastIndexOf(", ") + 1 : cut.lastIndexOf(" ");
    parts.push(left.slice(0, at).trim());
    left = left.slice(at).trim();
  }
  return [...parts, left];
}

const npc = (text, expression) => ({ npc: boxes(text), ...expression && { expression } });
const me = (text) => ({ player: boxes(text) });
/** What happens, in a box without a speaker. */
const note = (text) => ({ note: text });
const run = (exec, stopOnFalse = false) => ({ exec, stopOnFalse });
/** Options as [text, steps after it]. */
const choose = (...options) => ({ options: options.filter(Boolean).map(([text, next = []]) => ({ text, next })) });

/** The server's quest dialogues have no such box, so a talk with one goes on in a talk of its own. */
function start(api, player, npcId, steps) {
  const at = steps.findIndex((step) => step.note), before = at < 0 ? steps : steps.slice(0, at);
  const talk = (list) => main().quests.startDialogue(api, player, { npcId }, list);
  if (at < 0) return talk(before);
  talk([...before, run(() => {
    const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, steps[at].note),
      new ActionDialogue(1, { execute: () => start(api, player, npcId, steps.slice(at + 1)) })));
  })]);
}

module.exports = { boxes, npc, me, note, run, choose, start };
