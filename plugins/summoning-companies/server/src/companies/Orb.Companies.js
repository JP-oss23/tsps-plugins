"use strict";

// The Orb of command: its holder looks at the companies from above, and can walk and act as always meanwhile. The Summoning client plugin moves the camera and
// sends the orders; this file says who is looking, shows it to everyone, and ends it.

const { id } = require("../Game.js");
const Eyes = require("../Game.js").core().RemoteView;
const { npc, me, run, choose } = require("../Talk.js");
const Familiars = require("../Game.js").summoning("Familiars");
const Details = require("../Game.js").summoning("Details");
const Companion = require("../Game.js").summoning("Companion");
const Companies = require("./Companies.Companies.js");

const ORB = id("summoning-companies:orb-of-command"), PRICE = 5_000, COINS = 995;
/** The holder looks into the orb: a movement of the player and what floats over their hand, again after so many ticks. The movement goes
 *  on by itself: sent again it is for who comes by later. */
const LOOK = { animation: id("summoning-companies:animations/look-into-orb"), graphic: id("summoning-companies:graphics/orb"), ticks: 8 };
/** Ticks that the holder does nothing before they look into the orb again. */
const IDLE = 3;

const views = new Map();
let core = null, levelOf = null;

/** Whether a familiar carries this player through the air. They need their hands to hold on, so they keep sitting as they sit, and the orb
 *  shows only for them. The familiar flies on. */
const flies = (player) => Boolean(Familiars.of(player)?.away);
const isOpen = (player) => views.has(player);

function show(player, view) {
  view.next = core.World.getProcessCycle() + LOOK.ticks;
  if (flies(player)) return;
  view.looking = true;
  player.performAnimation(new core.Animation(LOOK.animation));
  player.performGraphic(new core.Graphic(LOOK.graphic));
  view.animations = player.getAnimationGeneration();
}

/** They put the orb away for what they do now: a walk, or anything with a movement of its own, which then goes on. */
function lower(player, view, own) {
  if (!view.looking) return;
  view.looking = false;
  if (!own) player.performAnimation(new core.Animation(-1));
  player.performGraphic(new core.Graphic(-1));
}

/** Whether they do something else than look into the orb. */
function acts(player, view) {
  const at = player.getLocation(), walks = !view.at.equals(at), animations = player.getAnimationGeneration(), own = animations !== view.animations;
  if (walks) view.at = at.clone();
  if (walks || own) lower(player, view, own);
  view.animations = player.getAnimationGeneration();
  return walks || own || Boolean(player.getCombat().getTarget());
}

function open(player) {
  if (isOpen(player)) return close(player);
  if (!Companies.of(player).length) return player.sendMessage("The orb stays dark. You have no company to command.");
  // Without it they would look at themselves, with an orb in their hand.
  const no = Companion.refusal(player);
  if (no) return player.sendMessage(no);
  if (player.getCombat().getTarget()) player.getCombat().reset();
  player.getMovementQueue().reset();
  const view = { flies: flies(player), at: player.getLocation().clone(), looking: false, animations: 0, next: 0, looks: Companies.tileOf(player) };
  views.set(player, view);
  show(player, view);
  Details.openTab(player);
  return player.sendMessage("You look into the orb and see your companies from above. Click one to pick it. Without an order, your clicks are your own. Esc stops.");
}

/** The client says where its camera is: anywhere in the world. The land is always there to see, but NPCs and players only near the player or one of their members. */
function look(player, x, y, z) {
  const view = views.get(player);
  if (view && [x, y, z].every(Number.isInteger) && x > 0 && y > 0 && x < 16384 && y < 16384 && z >= 0 && z < 4) view.looks = { x, y, z };
}
function see(player, view) {
  const familiar = Familiars.of(player)?.npc;
  Eyes.look(player, view.looks, [Companies.tileOf(player), ...Companies.eyesOf(player), ...familiar?.isRegistered?.() ? [Companies.tileOf(familiar)] : []]);
}

function close(player) {
  Eyes.stopLooking(player);
  const view = views.get(player);
  if (!views.delete(player) || !player.isRegistered() || view.flies) return;
  lower(player, view, player.getAnimationGeneration() !== view.animations);
}

function tick(player) {
  const view = views.get(player);
  if (!view) return;
  // Getting on or off ends it.
  if (view.flies !== flies(player) || player.getHitpoints() <= 0 || !Companies.of(player).length || !player.getInventory().contains(ORB)) return close(player);
  see(player, view);
  if (!view.flies && acts(player, view)) view.next = core.World.getProcessCycle() + IDLE;
  else if (core.World.getProcessCycle() >= view.next) show(player, view);
}

function buy(player) {
  const inventory = player.getInventory();
  if (inventory.getAmount(COINS) < PRICE) return player.sendMessage("You don't have enough coins.");
  if (!inventory.getFreeSlots() && inventory.getAmount(COINS) > PRICE) return player.sendMessage("You don't have enough inventory space.");
  inventory.deleteNumber(COINS, PRICE);
  inventory.adds(ORB, 1);
  return player.sendMessage("Pikkupstix hands you an Orb of command.");
}

/** What Pikkupstix has to say about it, for who can lead a company. */
const topic = () => ["Can I lead more than one creature?", [
  npc("You are ready for that, yes. A pouch can hold a whole company: goblins first, and greater ones as you learn."),
  npc("They listen to the orders in your summoning tab. But to see them from above, and to point, you need an Orb of command."),
  choose(
    [`I'd like an orb. (${PRICE.toLocaleString("en-US")} coins)`, [run(buy)]],
    ["Maybe later.", [me("Maybe later."), npc("They will wait. The goblins won't, but the others will.")]],
  ),
]];

function start(api, level) {
  core = api.core;
  levelOf = level;
  const first = Math.min(...Companies.COMPANIES.map((row) => row.level));
  api.onCustomEvent("summoning:pikkupstix", ({ player, topics }) => { if (levelOf(player) >= first) topics.push(topic()); });
  api.onItemAction((event) => {
    if (event.itemId !== ORB || event.option !== "Command") return;
    event.handled = true;
    open(event.player);
  });
  api.onPlayerProcess(({ player }) => tick(player));
  api.onCustomEvent("summoning:companion-gone", ({ player }) => close(player));
  api.onPlayerLogout(({ player }) => { views.delete(player); Eyes.stopLooking(player); });
}

module.exports = { start, isOpen, open, close, look, ORB, PRICE };
