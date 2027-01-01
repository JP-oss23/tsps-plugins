"use strict";

// The people of the lobby: Fiara explains the game, Reggie trades and the druids talk.

const { id, api } = require("./Game.js");
const { npc, me, choose, run, start: open } = require("./Talk.js");
const { CHARGE, HOUSE } = require("./Data.js");
const { MET, rating, settings } = require("./Lobby.js");
const Rewards = require("./Rewards.js");

const talk = (player, who, steps) => open(api(), player, id(who), steps);

function fiara(player) {
  const first = player.getAttribute(MET) !== true;
  player.setAttribute(MET, true);
  const again = () => choose(
    ["How do I play?", [
      me("How do I play?"),
      npc(`Go through the passageway to the waiting room. A minute after ${settings.some} people are waiting, or straight away once there are ${settings.least}, everyone is paired against an opponent.`),
      npc("Each match has two rounds. In one you are the hunted: take a stone from a dispenser and wield it to gather charge. The nearer the centre, the faster it charges, and the more it hurts."),
      npc(`In the other you are the hunter and must kill your opponent before they gather ${CHARGE.most} charges or ten minutes pass. Whoever gathers more charge wins; a tie is a loss for both of you.`),
      npc(`The hunted may hide in the houses, but they hurt to stay in, and you must wait before entering another. The portal inside costs ${HOUSE.cost} charges and may not take you where you hoped.`)]],
    ["What may I bring?", [
      me("What may I bring?"),
      npc("Your own weapons and armour. You won't lose them if you die here. Food, potions and runes aren't allowed in, and neither are notes."),
      npc("You'll be given five bandages, 300 catalytic runes, 1,000 elemental runes and a tele-orb. They must last you both rounds.")]],
    ["What's my rating?", [npc(`Your rating is ${rating(player)}. It rises when you win and falls when you lose. Tokens for Reggie's shop are earned separately.`)]],
    ["What is this place?", [
      me("What is this place?"),
      npc("Long ago, Guthix struck the ground here with his fist. The energy of that blow still seeps from the rock, and it must be gathered before it does harm."),
      npc("The stones of power draw it in. We have found that people gather it best when somebody is chasing them.")]],
    ["Goodbye.", [me("Goodbye.")]]);
  talk(player, "fiara", [
    ...first ? [me("Wh-what are you?"), npc("I am Fiara, a servant of Guthix. Do not be afraid.")] : [],
    npc("Welcome to the Fist of Guthix. Here the energy of Guthix's fist still seeps from the ground, and those brave enough gather it."), again()]);
}

const coins = (amount) => `${amount.toLocaleString("en-US")} token${amount === 1 ? "" : "s"}`;
function repair(player) {
  const list = Rewards.repairs(player), cost = list.reduce((sum, [, , price]) => sum + price, 0);
  if (!list.length) return talk(player, "reggie", [npc("You don't have anything of mine that needs recharging. Bring the items in your pack, not on your body.")]);
  talk(player, "reggie", [npc(`Recharging ${list.length === 1 ? "that item" : `those ${list.length} items`} will cost ${coins(cost)}.`), choose(
    ["Yes, please.", [me("Yes, please."), run(() => talk(player, "reggie", [Rewards.recharge(player) ? npc("There you go, as good as new.") : npc("You don't have enough tokens for that.")]))]],
    ["No, thanks.", [me("No, thanks.")]])]);
}
function reggie(player) {
  talk(player, "reggie", [npc("Hello! I trade Fist of Guthix tokens for rewards, and I'll recharge any of my goods that have run low."), choose(
    ["What have you got?", [run(() => Rewards.open(player))]],
    ["Can you recharge my things?", [run(() => repair(player))]],
    ["Can I trade your goods with others?", [npc("Only once their charge has gone. Use one on me and I can take the charge out for you, free of charge. Ha!")]],
    ["Goodbye.", [me("Goodbye.")]])]);
}
/** One thing used on Reggie: he fills it or takes its charge out. */
function handOver(player, itemId, slot) {
  const list = Rewards.repairs(player).filter(([at]) => at === slot), cost = list[0]?.[2];
  if (!Rewards.canRecharge(itemId) && !Rewards.canEmpty(itemId)) return false;
  const same = (work) => run(() => { if (player.getInventory().getItems()[slot]?.getId() === itemId) work(); });
  talk(player, "reggie", [npc("One of mine! What can I do with it?"), choose(
    list.length && [`Recharge it for ${coins(cost)}.`, [same(() => talk(player, "reggie", [Rewards.recharge(player, [slot]) ? npc("There you go, as good as new.") : npc("You don't have enough tokens for that.")]))]],
    Rewards.canEmpty(itemId) && ["Take all its charge out.", [npc("It will be worth trading, but it won't do much until you pay to have it charged again. Are you sure?"), choose(["Yes.", [same(() => { Rewards.empty(player, slot); })]], ["No."])]],
    ["Nothing.", []])]);
  return true;
}

const DRUIDS = {
  getorix: [npc("We druids watch over the fist. Gather its energy wisely: the closer you stand to its heart, the more it gives and the more it takes from you.")],
  pontimer: [npc("Keep an eye on the houses. Nobody can follow you in there, but the walls drink your life away."), npc("And don't trust the portals. Most of the time they take you to another house. Most of the time.")],
  alran: [npc("If you gather charge, run! A hunter who can't reach you can't hurt you, unless they brought a bow."), npc("If you hunt, don't waste your bandages in the first round. You'll want them when it's your turn to run.")],
};
const bank = (player) => player.getBank(player.getCurrentBankTab()).open();
function banker(player) {
  talk(player, "banker", [npc("Good day. How may I help you?"), choose(
    ["I'd like to access my bank account, please.", [run(() => bank(player))]],
    ["Isn't that heavy?", [me("Isn't that heavy?"), npc("You get used to it. Somebody has to carry the bank down here.")]],
    ["Goodbye.", [me("Goodbye.")]])]);
}
const druid = (player, who) => talk(player, who, DRUIDS[who]);

module.exports = { fiara, banker, reggie, repair, handOver, druid, DRUIDS };
