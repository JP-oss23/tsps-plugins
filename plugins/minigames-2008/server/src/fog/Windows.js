"use strict";

const { id, api } = require("./Game.js");
const { FONT, COLOUR, uid, board, well, window, register, open, write, forget, showHud, hideHud } = require("./Board.js");
const { time } = require("./Kit.js");
const { ROUND, CHARGE } = require("./Data.js");

const HUD = id("hud"), WAIT = id("waiting"), RESULT = id("result");
const AT = { role: 10, own: 11, other: 12, time: 13, note: 14, title: 20, text: 21, more: 22, line: 30 };
const LINES = 10;

function start() {
  const hud = board(HUD, 190, 88, { centred: false, x: 6, y: 6 });
  well(hud, 0, 0, 190, 88);
  hud.text("", 4, 4, 182, 14, { component: AT.role, fontId: FONT.bold });
  hud.text("", 4, 22, 182, 14, { component: AT.own, textColor: COLOUR.white });
  hud.text("", 4, 37, 182, 14, { component: AT.other, textColor: COLOUR.white });
  hud.text("", 4, 52, 182, 14, { component: AT.time, textColor: COLOUR.white });
  hud.text("", 4, 68, 182, 14, { component: AT.note, textColor: COLOUR.red });
  register(api(), hud, { overlay: true });

  const wait = board(WAIT, 190, 58, { centred: false, x: 6, y: 6 });
  well(wait, 0, 0, 190, 58);
  wait.text("Fist of Guthix", 4, 4, 182, 14, { component: AT.title, fontId: FONT.bold });
  wait.text("", 4, 22, 182, 14, { component: AT.text, textColor: COLOUR.white });
  wait.text("", 4, 38, 182, 14, { component: AT.more, textColor: COLOUR.white });
  register(api(), wait, { overlay: true });

  const result = window(RESULT, 400, 280);
  well(result, 10, 42, 380, 226);
  result.text("", 16, 48, 368, 24, { component: AT.title, fontId: FONT.bold });
  for (let line = 0; line < LINES; line++) result.text("", 16, 74 + line * 19, 368, 18, { component: AT.line + line, fontId: FONT.normal, textColor: COLOUR.white });
  register(api(), result, { title: "Fist of Guthix" });
}

function drawMatch(player, { hunted, own, other, name, elapsed, note }) {
  showHud(player, HUD);
  write(player, HUD, AT.role, hunted ? "<col=0dc10d>You are the hunted" : "<col=ff4040>You are the hunter");
  write(player, HUD, AT.own, `Your charge: ${own} / ${CHARGE.most}`);
  write(player, HUD, AT.other, `${name}: ${other}`);
  write(player, HUD, AT.time, `Time left: ${time(ROUND.ticks - elapsed)}`);
  write(player, HUD, AT.note, note ?? "");
}
function drawWait(player, text, rating) {
  showHud(player, WAIT);
  write(player, WAIT, AT.text, text);
  write(player, WAIT, AT.more, `Rating: ${rating}`);
}
function page(player, title, lines) {
  forget(player, RESULT);
  open(player, RESULT);
  write(player, RESULT, AT.title, title);
  for (let line = 0; line < LINES; line++) write(player, RESULT, AT.line + line, lines[line] ?? "");
}

module.exports = { ROLE: uid(HUD, AT.role), OTHER: uid(HUD, AT.other), NOTE: uid(HUD, AT.note), RESULT, start, drawMatch, drawWait, page, hide: hideHud, LINES };
