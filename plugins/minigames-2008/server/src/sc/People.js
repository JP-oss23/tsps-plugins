"use strict";

// The mystics: what they say, inside the game and around it.

const { id, api, core } = require("./Game.js");
const Talk = require("./Talk.js");
const { npc, me, choose, run, start } = Talk;
const { random } = require("./Kit.js");
const Lobby = require("./Lobby.js");
const Rewards = require("./Rewards.js");
const Windows = require("./Windows.js");
const { memberOf } = require("./Island.js");

const talk = (player, who, steps) => start(api(), player, id(who), steps);
const rules = [
  npc("Two teams, blue and red, enter a land made of sacred clay. You take nothing with you; everything you need can be made there."),
  npc("Gather sacred clay from fragments, trees, rocks, pools and swarms. There are five classes of it. Better clay needs a higher level, and goes faster with a tool."),
  npc("Bring the clay to a creation kiln and make it into whatever you like: tools, weapons, armour, food, potions, runes, barriers or a clay familiar."),
  npc("Put clay and items on the deposit table in your base. Gathering, processing, depositing and hurting the other team all add to your score."),
  npc("The game lasts twenty minutes, or ends a minute after the last clay is gone. The team with the highest score wins, and its members get a tenth more."),
  npc("If you fall, you lose what you carry, and return at your base or at the nearest barrier of your team. Leave early and you betray us: then you must wait five minutes."),
];
function head(player) {
  talk(player, "head-mystic", [npc("Welcome to our camp. We have opened a portal to the realm where the gods found their sacred clay, and we need your help to take it."), choose(
    ["How does it work?", [me("How does it work?"), ...rules]],
    ["Who are you?", [me("Who are you?"), npc("We are mystics. We serve the holy ones, the spirits that wander this land since the wars of the gods. With sacred clay we hope to give them bodies again.")]],
    ["How can I join a team?", [me("How can I join a team?"), npc("Climb the stile into the pen of the blue or the red team. You can't bring any items: put them in the bank deposit box first. Each team needs at least five people.")]],
    ["Goodbye."])]);
}
function join(player) {
  talk(player, "head-mystic", [npc("Climb a stile into one of the pens: the western one is for the blue team, the eastern one for the red team.")]);
}
/** A menu shows five things at most, so a longer list goes on behind "More...". */
function recharging(player, list, from = 0) {
  const many = list.length - from > 4, shown = list.slice(from, from + (many ? 3 : 4));
  return [choose(...shown.map((one) => [Windows.title(Rewards.nameOf(one.item.getId())), [run(() => Rewards.recharge(player, one))]]),
    many && ["More...", [run(() => talk(player, "rewards-mystic", recharging(player, list, from + 3)))]], ["Never mind."])];
}
function rewards(player) {
  const list = Rewards.worn(player);
  talk(player, "rewards-mystic", [npc("Have you brought us sacred clay? Then I can share some of it with you."), choose(
    ["What can I get?", [run(() => Rewards.open(player))]],
    list.length > 0 && ["Can you recharge something for me?", [npc(`Of course. That costs ${Rewards.RECHARGE} points for each item, and 200 for a shield.`), ...recharging(player, list)]],
    ["How many points do I have?", [npc(`You have ${Lobby.points(player)} reward ${Lobby.points(player) === 1 ? "point" : "points"}.`)]],
    ["What do these things do?", [npc("The tools let you learn twice as fast as you work, until their charge runs out. You choose what a proto-tool becomes. A volatile tool chooses for itself, but teaches you a little more."), npc("The armour and weapons do the same while you fight, and can take the form of a warrior's, a ranger's or a mage's equipment. A shield only protects you.")]],
    ["Goodbye."])]);
}
const mystic = (player, who) => talk(player, who, [npc(["The holy ones will walk in bodies of clay again.", "May the holy ones guide you.", "The portal is unstable, but it holds. For now."][random(3)])]);
function outside(player) {
  talk(player, "mystic-1", [npc("Our camp lies in this cave. From there we take the sacred clay that the gods left behind. Will you help us?"), choose(["What is Stealing Creation?", [me("What is Stealing Creation?"), ...rules]], ["Maybe later."])]);
}
/** The mystic in each base heals you, shows what clay is left and lets you quit. */
function manager(player, who) {
  const member = memberOf(player);
  if (!member) return;
  player.heal(Math.max(0, player.getSkillManager().getMaxLevel(core().Skill.HITPOINTS) - player.getHitpoints()));
  talk(player, who, [npc(random(4) === 0 ? "It's close. It could be anyone's game." : "Get a move on! Gather some clay before the other team takes it all!"), choose(
    ["Show me the remaining clay.", [run(() => clay(player))]],
    ["I want to quit!", [npc("Are you sure you want to quit? You will not score any points if you leave."), choose(["Yes, I want to quit.", [run(() => { if (memberOf(player) === member) member.game.leave(player); })]], ["No, I want to stay."])]],
    ["Never mind."])]);
}
function clay(player) {
  const { game } = memberOf(player) ?? {};
  if (!game) return;
  const NAMES = { rocks: "rocks", trees: "trees", pools: "pools", swarms: "swarms", fragments: "fragments" };
  const rows = game.survey().map(([key, count]) => { const [kind, type] = key.split(" "); return `Class ${kind} ${NAMES[type]}: ${count} ${count === 1 ? "place" : "places"}`; });
  Windows.page(player, "Sacred clay that is left", rows.length ? rows.slice(0, Windows.LINES) : ["All of the clay has been gathered."]);
}

module.exports = { head, join, rewards, mystic, outside, manager, clay };
