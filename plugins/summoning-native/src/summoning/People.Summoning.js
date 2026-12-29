"use strict";

// The people of the skill: Pikkupstix and his cape, the two owners of a pet shop, Bogrog, and the zoo's penguin keeper with his egg.

const { number, summoning } = require("./Data.Summoning.js");
const Items = require("./Items.Summoning.js");
const Headgear = require("./Headgear.Summoning.js");
const Quest = require("./Quest.Summoning.js");
const Creation = require("./Creation.Summoning.js");
const Pets = require("./Pets.Summoning.js");
const { npc, me, run, choose, start: talk } = require("../Talk.js");

const COINS = 995, SHARDS = number("summoning:spirit-shards");
const CAPE_PRICE = 99_000, PUPPY_PRICE = 500, SHARD_PRICE = 25, PENGUIN_LEVEL = 30;
const BREEDS = ["Bulldog", "Dalmatian", "Greyhound", "Terrier", "Sheepdog", "Labrador"];
const CAPE = number("summoning:summoning-cape"), TRIMMED = number("summoning:summoning-cape-t"), HOOD = number("summoning:summoning-hood");

let api = null, core = null, levelOf = null;

const inventory = (player) => player.getInventory();
const shop = (name) => run((player) => core.ShopManager.open(player, number(`summoning:${name}`)));

/** Pays and gives in one go: null when it was done, else what was wrong. */
function sell(player, price, items) {
  if (inventory(player).getAmount(COINS) < price) return "money";
  if (inventory(player).getFreeSlots() < items.length) return "room";
  inventory(player).deleteNumber(COINS, price);
  for (const item of items) inventory(player).adds(item, 1);
  return null;
}

// ---- Pikkupstix ----

function topics(general) {
  return choose(
    general && ["In general.", [
      npc("Effectively, the skill can be broken into two main parts: summoned familiars, and pets."),
      npc("Summoned familiars are spiritual animals that can be called to you from the spirit plane, to serve you for a period of time."),
      npc("These animals can also perform a special move, which is specific to the species. For example, a spirit wolf can perform the Howl special move if you are holding the correct Howl scroll."),
      npc("The last part of Summoning: the pets. The more you practice the skill, the more you will comprehend the natural world around you."),
      npc("This is reflected in your increased ability to raise animals as pets. It takes a skilled summoner to be able to raise some of the world's more exotic animals, such as the lizards of Karamja, or even dragons!"),
      npc("Now that I've given you this overview, do you want to know about anything specific?"),
      run((player) => tell(player, topics(false))),
    ]],
    ["Tell me about summoning familiars.", [npc("Summoned familiars are at the very core of Summoning. Each familiar is different, and the more powerful the summoner, the more powerful the familiar they can summon.")]],
    ["Tell me about special moves.", [npc("Well, if a Summoning pouch is split apart at an obelisk, then the energy it contained will reconstitute itself - transform - into a scroll. This scroll can then be used to make your familiar perform its special move.")]],
    ["Tell me about pets.", [npc("Well, these are not really an element of the skill, as such, but more like a side-effect of training.")]],
  );
}

const PIKKUPSTIX = number("summoning:pikkupstix");
const tell = (player, ...steps) => talk(api, player, PIKKUPSTIX, steps);

function buyCape(player) {
  // Trimmed for who has another skill at 99 as well.
  const skill = summoning(core), other = core.Skill.values().some((one) => one !== skill && player.getSkillManager().getMaxLevel(one) >= 99);
  const wrong = sell(player, CAPE_PRICE, [other ? TRIMMED : CAPE, HOOD]);
  if (!wrong) return tell(player, npc(`Good luck to you, ${player.getUsername()}.`));
  tell(player, npc(wrong === "money" ? "Most certainly, but I must ask for a donation of 99,000 coins to cover the expense of the cape."
    : "Unfortunately all Skillcapes are only available with a free hood; it's part of a skill promotion deal - buy one get one free, you know. So you'll need to free up some inventory space before I can sell you one."));
}

function pikkupstix(player) {
  // Another plugin can give him something more to talk about: [what the player says, [what follows]].
  const more = { player, topics: [] };
  api.emitCustomEvent("summoning:pikkupstix", more);
  tell(player, npc("Welcome to my humble abode. How can I help you?"), choose(
    ["So, what's Summoning all about, then?", [npc("In general? Or did you have a specific topic in mind?"), topics(true)]],
    ["Can I buy some Summoning supplies, please?", [npc("If you like! It's good to see you training."), shop("shop")]],
    levelOf(player) >= 99
      ? ["Can I buy a Summoning skillcape?", [
        npc("It has been a pleasure to watch you grow as a summoner. I am privileged to have been instrumental in your learning, but I must ask for a donation of 99,000 coins to cover the expense of the cape."),
        choose(
          ["I'm afraid that's too much money for me.", [npc("Not at all; there are many other adventurers who would love the opportunity to purchase such a prestigious item. You can find me here if you change your mind.")]],
          ["Okay, here's 99,000 coins.", [run(buyCape)]],
        )]]
      : ["Please tell me about skillcapes.", [
        npc("Of course. Skillcapes are a symbol of achievement. Only people who have mastered a skill and reached level 99 can get their hands on them and gain the benefits they carry."),
        npc("Is there something else I can help you with, perhaps?"), run(pikkupstix)]],
    ...more.topics,
    // Who knew the skill before the quest was there can still do it.
    Quest.isOpen(player) && ["Is something the matter here?", [run((one) => { Quest.talk(one, true); })]],
  ));
}

// ---- The pet shops ----

/** Whether they have a dog of the shop, with them or behind them. */
const hasDog = (player) => Pets.PETS.some((pet) => BREEDS.includes(pet.kind[0].toUpperCase() + pet.kind.slice(1))
  && (Pets.out(player)?.pet === pet || pet.stages.some(({ item }) => inventory(player).contains(number(item)))));

const NO_ROOM = [npc("Where are you going to put it, on your head? You can't buy a puppy unless you have space to hold it."), me("Good point, I'll go bank some items.")];

function owner(player, npcId) {
  const say = (...steps) => talk(api, player, npcId, steps);
  const buyPuppy = (breed) => {
    const looks = Pets.PETS.filter((pet) => pet.kind === breed.toLowerCase()), puppy = number(looks[core.Misc.getRandom(looks.length - 1)].stages[0].item);
    const wrong = sell(player, PUPPY_PRICE, [puppy]);
    if (wrong === "money") say(npc(`You don't seem to have ${PUPPY_PRICE} coins on you. Come back when you do!`));
    else if (wrong) say(...NO_ROOM);
    else say(npc("There you go! I hope you two get on."));
  };
  const steep = (breed) => [
    me(`No, the ${breed.toLowerCase()}.`), npc(`${PUPPY_PRICE} gold.`), me("Isn't that a little steep?"),
    npc(`Well, if we gave them away for free then people would just buy them and dump them without a care. Dogs are a big responsibility and should be cared for. If a person is unwilling to invest ${PUPPY_PRICE} coins, then they don't deserve to have the puppy in the first place. So, do you still want one?`),
    choose([`Okay, I'll take the ${breed.toLowerCase()}.`, [run(() => buyPuppy(breed))]], ["No thanks."]),
  ];
  const puppies = () => {
    if (hasDog(player)) return say(npc("You asked me that when you last picked up a dog, and I can't sell you another."));
    if (inventory(player).isFull()) return say(...NO_ROOM);
    const page = (breeds, more) => choose(...breeds.map((breed) => [breed, steep(breed)]), more);
    say(npc("The one with the waggly tail?"), page(BREEDS.slice(0, 3), ["Another breed.", [page(BREEDS.slice(3))]]));
  };
  say(choose(
    ["Can I see your shop, please?", [npc("Of course!"), shop("pet-shop")]],
    ["How much is that puppy in the window?", [run(puppies)]],
    ["So, what sorts of pets are available?", [
      npc("Well, here we sell dogs, but we also have supplies for any other creatures you might want to raise."), me("Such as?"),
      npc("Well, we sell nuts. Those can be used to feed squirrels. If you want to capture a squirrel, you'll need to use the nuts on the trap you set, as the little scamps won't be fooled by anything else."), me("I'll bear that in mind!"),
      npc("There are also a number of birds that live in the woodlands of the world. If you can find their eggs then you can use the incubator over there to hatch it. So long as you are the first thing they see out of the shell, they will follow you anywhere. After that, you just need to feed the chick ground fishing bait until it's old enough to eat it solid."),
      me("I'll make sure to keep an eye on them if I go anywhere dangerous."),
      npc("There are also a number of fabulous and exotic lizards in Karamja. Some can be caught easily in a box trap, while others will need to be raised from an egg."), me("Will the incubator work for them, too?"),
      npc("Of course! I'll keep an eye on all the eggs you put in there, so they will never end up hard-boiled."), me("Thank goodness!"),
      npc("The geckos of Karamja are quite easy to trap, like raccoons. Both will investigate a trap happily without any special bait. Monkeys are a different story, however!"), me("What do you mean?"),
      npc("Well, they are clever little things and can easily get out of a box trap, unless they are stuck. The easiest way to do that is to put a banana into the workings. They will hang on tight, and never let go, even when the trap closes!"),
      me("Thanks a lot, you've been very helpful!"), npc("It's always a pleasure to help a fellow animal-lover. Come back and visit soon."),
    ]],
    ["Are you interested in buying spirit shards?", [run(() => sellShards(player, npcId))]],
  ));
}

function sellShards(player, npcId) {
  const held = inventory(player).getAmount(SHARDS);
  if (!held) return talk(api, player, npcId, [npc("I certainly am. Lots of them, too!"), me("Thanks, I'll bear that in mind.")]);
  talk(api, player, npcId, [npc("I certainly am. Lots of them, too!"), run(() => {
    player.getPacketSender().sendInterfaceRemoval();
    player.setEnteredAmountAction({ execute(wanted) {
      const amount = Math.min(wanted, inventory(player).getAmount(SHARDS));
      if (!(amount > 0)) return;
      if (!Items.fits(player, [[SHARDS, amount]], COINS, amount * SHARD_PRICE)) return player.sendMessage("You don't have enough inventory space for the coins.");
      inventory(player).deleteNumber(SHARDS, amount);
      inventory(player).adds(COINS, amount * SHARD_PRICE);
      player.sendMessage(`You sell ${amount} spirit shard${amount === 1 ? "" : "s"} for ${amount * SHARD_PRICE} coins.`);
    } });
    player.getPacketSender().sendEnterAmountPrompt(`How many will you sell? (${SHARD_PRICE} coins each, you have ${held})`);
  })]);
}

// ---- Bogrog and the penguin keeper ----

const BOGROG = number("summoning:bogrog");
const bogrog = (player) => talk(api, player, BOGROG, [npc("Hey, yooman, what you wanting?"), choose(
  ["Can I buy some summoning supplies?", [npc("Hur, hur, hur! Yooman's gotta buy lotsa stuff if yooman wants ta train good!"), shop("bogrog-shop")]],
  ["Are you interested in buying pouch pouches or scrolls?", [npc("Des other ogres's stealin' Bogrog's stock. Gimmie pouches and scrolls and yooman gets da shardies."), run((one) => Creation.open(one, "swap-pouches"))]],
  ["Nothing, thanks."],
)]);

const PENGUIN_EGG = number("summoning:penguin-egg");
/** Level 30 is enough for him to trust you with an egg. False when he has none for this player. */
function keeper(player, npcId) {
  const mine = Pets.out(player)?.pet.kind === "penguin" || Pets.PETS.some((pet) => pet.kind === "penguin" && pet.stages.some(({ item }) => inventory(player).contains(number(item))));
  if (levelOf(player) < PENGUIN_LEVEL || mine || inventory(player).contains(PENGUIN_EGG)) return false;
  talk(api, player, npcId, [
    me("Hello there. How are the penguins doing today?"), npc("They are doing fine, thanks. Actually, you might be able to help me with something, if you are interested."), me("What do you mean?"),
    npc("Well, you see, the penguins have been laying so many eggs recently that we can't afford to raise them all ourselves. You seem to know a bit about raising animals. Would you like to raise a penguin for us?"),
    choose(["Yes, of course.", [npc("Wonderful!"), run((one) => {
      if (inventory(one).isFull()) return talk(api, one, npcId, [npc("You'll need some room for the egg first.")]);
      inventory(one).adds(PENGUIN_EGG, 1);
      talk(api, one, npcId, [npc("Here you go. You will need to hatch it in an incubator; the pet shops have one.")]);
    })]], ["No thanks.", [npc("Fair enough. The offer still stands, if you change your mind.")]]),
  ]);
  return true;
}

function start(pluginApi, summoningLevel) {
  api = pluginApi;
  core = api.core;
  levelOf = summoningLevel;
  const owners = ["yanille", "taverley"].map((place) => number(`summoning:pet-shop-owner-${place}`));
  api.onNpcInteraction((event) => {
    const { player, npcId, clickType } = event;
    if (npcId === PIKKUPSTIX && clickType !== 3) {
      event.handled = true;
      if (clickType === 4) return tell(player, npc("Bring me a piece of headwear and I'll enchant it to hold Summoning scrolls, free of charge. Just use the helm on me."));
      if (!Quest.talk(player)) pikkupstix(player);
    } else if (npcId === BOGROG && clickType === 1) {
      event.handled = true;
      bogrog(player);
    } else if (owners.includes(npcId) && clickType !== 3) {
      event.handled = true;
      if (clickType === 4) sellShards(player, npcId);
      else owner(player, npcId);
    } else if (clickType === 1 && String(event.definition?.getName?.() ?? event.definition?.name).toLowerCase() === "penguin keeper" && keeper(player, npcId)) event.handled = true;
  });
  api.onItemOnNpc((event) => {
    if (event.npcId !== PIKKUPSTIX) return;
    event.handled = true;
    if (!Headgear.enchant(event.player, event.itemId)) event.player.sendMessage("Nothing interesting happens.");
  });
  api.onCanEquip((event) => {
    if (![CAPE, TRIMMED, HOOD].includes(event.item?.getId?.()) || levelOf(event.player) >= 99) return;
    event.allow = false;
    if (!event.unprompted) event.player.sendMessage("You need a Summoning level of 99 to wear this.");
  });
}

module.exports = { start, BREEDS };
