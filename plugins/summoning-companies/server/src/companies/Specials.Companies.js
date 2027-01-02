"use strict";

// The special moves of the companies. The scroll, the points and the arms of the summoner are Summoning's (mayCast, spend).

const Familiars = require("../Game.js").summoning("Familiars");
const Specials = require("../Game.js").summoning("Specials");
const Companies = require("./Companies.Companies.js");
const { graphic } = require("../Game.js").summoning("Data");
const Work = require("./Work.Companies.js");
const { alive, nameOf, tileOf, far, mayFight } = Companies;

/** How long the moves work that last, in ticks. */
const LASTS = 50;
/** The most targets of one move. */
const MOST = 12;

let core = null;

const cheer = (company, overhead) => alive(company).forEach(({ npc }, index) => { if (!index) npc.forceChat(overhead); });
const swing = (company) => alive(company).forEach(({ npc, ...member }) => npc.performAnimation(new core.Animation(Companies.lookOf(company, member).animation)));

/** The one that is aimed at, or else the one the company, its owner or a monster at them fights. */
const mainTarget = (player, company, aimed) => [aimed, Companies.victimOf(player, company), player.getCombat().getTarget(), ...Companies.attackers(player)].find((npc) => npc && mayFight(player, npc) && Companies.alive(company).some((member) => far(tileOf(npc), tileOf(member.npc)) <= Companies.SIGHT)) ?? null;

/** Everyone within `reach` tiles of the target; only the target itself where one fights one. */
function around(player, target, reach) {
  if (!core.AreaManager.inMulti(target)) return [target];
  const middle = tileOf(target);
  return [target, ...Companies.around(player).filter((npc) => npc !== target && far(tileOf(npc), middle) <= reach && mayFight(player, npc))].slice(0, MOST);
}

/** Needs a target, and says so when there is none. */
const aimed = (move) => (player, company, how, target) => {
  const main = mainTarget(player, company, target);
  if (!main) return player.sendMessage("There is no enemy near."), false;
  move(player, company, how, main);
  return true;
};

const show = (npc, number) => { if (number && npc.isRegistered()) npc.performGraphic(new core.Graphic(number)); };
/** A part of the owner's own level in a skill. */
const part = (player, name, share) => Math.max(1, Math.floor(player.getSkillManager().getMaxLevel(core.Skill[name]) * share));
function pray(player, share) {
  const manager = player.getSkillManager(), { PRAYER } = core.Skill;
  manager.increaseCurrentLevel(PRAYER, part(player, "PRAYER", share), manager.getMaxLevel(PRAYER));
}

/** What the special moves are made of. A row (special.move in companies.familiars.json) has the type and the numbers. */
const MOVES = {
  /** They pick up what is yours. */
  loot(player, company) {
    if (!Work.lootOf(player).length) return player.sendMessage("None of your loot is near."), false;
    Companies.order(company, { kind: "loot", skipped: new Set(), then: ["loot", "attack"].includes(company.order.kind) ? undefined : company.order });
    cheer(company, "Shiny!");
    return true;
  },
  /** Everything that the player summoned hits harder. */
  rally(player, company, { factor, overhead }) {
    Familiars.strengthen(player, factor, LASTS);
    cheer(company, overhead);
    for (const one of Companies.of(player)) for (const { npc } of alive(one)) show(npc, graphic(1316));
    return true;
  },
  /** Something that lasts: `taken`, `given` and `faster` say what it does (Companies.effectOf). */
  lasting(_player, company, { effect, overhead, graphic: glow, ...how }) {
    company.effect = { kind: effect, ...how, until: core.World.getProcessCycle() + LASTS };
    cheer(company, overhead);
    for (const { npc } of alive(company)) show(npc, glow);
    return true;
  },
  /** Good for you: hitpoints, run energy, and a part of the health of all your companies. */
  restore(player, company, { heal, energy, company: share, graphic: glow, overhead }) {
    cheer(company, overhead);
    swing(company);
    if (heal) player.heal(heal);
    if (energy) { player.addRunEnergyUnits(energy * 100); player.getPacketSender().sendRunEnergy(); }
    show(player, glow);
    for (const one of Companies.of(player)) for (const { npc } of alive(one)) { npc.heal(Math.ceil(npc.getMaxHitpoints() * share)); show(npc, glow); }
    return true;
  },
  /** On a target and everything within `reach` tiles: `hits` hits up to `max`, `times` rounds, and what else the row says. */
  burst: aimed((player, company, how, target) => {
    const { reach, hits, max, times = 1, projectile, graphic: glow, overhead } = how, victims = around(player, target, reach), stats = Companies.statsOf(company.row, company.level);
    const strong = Math.round(max * stats.max / company.row.attack.max), count = hits === "members" ? alive(company).length : hits;
    if (overhead) cheer(company, overhead);
    let done = 0;
    for (let time = 0; time < times; time++) Familiars.later(1 + time * 2, () => {
      swing(company);
      const ready = victims.filter((npc) => mayFight(player, npc));
      if (projectile) for (const { npc } of alive(company)) for (const victim of ready) Familiars.shoot(npc, victim, projectile);
      for (const victim of ready) {
        Familiars.later(projectile ? 2 : 1, () => show(victim, glow));
        for (let i = 0; i < count; i++) Familiars.hit(player, victim, strong, 2, (damage) => { done += damage; });
        if (!time) afflict(player, company, victim, how);
      }
    });
    if (how.heal || how.prayer) Familiars.later(times * 2 + 3, () => {
      if (how.heal && done) player.heal(Math.max(1, Math.floor(done * how.heal)));
      if (how.prayer) pray(player, how.prayer);
      show(player, 436);
    });
  }),
};

/** What a burst does besides its damage. */
function afflict(player, company, victim, { freeze, stun, poison, lower, by, steal }) {
  const { CombatFactory, Misc, Skill } = core;
  if (freeze) CombatFactory.freezeTicks(victim, freeze, null, player, "bind");
  if (stun) CombatFactory.stunTicks(victim, stun, true);
  if (poison) CombatFactory.poisonEntity(victim, poison);
  if (lower) victim.setCurrentLevels(Skill[lower], Math.max(0, victim.getCurrentLevel(Skill[lower]) - by));
  if (steal) Companies.give(company, 995, 1 + Misc.getRandom(steal * company.level - 1));
}

const moveOf = ({ special: { move } }) => (player, company, target) => MOVES[move.type](player, company, move, target);

/** Does the special move of a company, on `target` when the player aimed it. */
function cast(player, company, gain, target = null) {
  if (!Specials.mayCast(player, company, `Your company of ${nameOf(company)}`)) return;
  if (!moveOf(company.row)(player, company, target)) return;
  Specials.spend(player, gain, company);
  Companies.save(player);
}

const start = (api) => { core = api.core; };

module.exports = { start, cast, moveOf, MOVES, LASTS };
