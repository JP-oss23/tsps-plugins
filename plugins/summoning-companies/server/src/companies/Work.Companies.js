"use strict";

// The jobs of a company: gather from trees, rocks, fishing spots or crops, pick up loot, and bring what it carries to somebody or a bank.

const Companies = require("./Companies.Companies.js");
const { alive, roomFor, stacks, nameOf, tileOf, far, across, go, at, beside, statsOf, lookOf, JOBS, DOES } = Companies;

/** A member tries once in this many ticks, which is slower than any player. */
const TRY_TICKS = 10;
/** The chance of a try at the level that it needs, and what each level more adds; a company's own talent multiplies it. */
const CHANCE = 0.16, CHANCE_PER_LEVEL = 0.003, BEST_CHANCE = 0.6;
/** The part of the experience that the owner gets. */
const XP_SHARE = 0.2;
/** How long they wait when everything near is gone. */
const PATIENCE = 120;
const LOOT_REACH = 12;
/** They also work at the same kind of thing this near to what was pointed at, look again after so many ticks, and go to another after so many items. */
const SOURCE_REACH = 10, LOOK_TICKS = 15, ITEMS_EACH = 4;
/** With a full receiver they wait beside them, try again after so many ticks, and give up after so many when it was an order. */
const AGAIN_TICKS = 8, WAIT_TICKS = 200;
const RED = "<col=ff0000>";
const SKILLS = { woodcutting: "Woodcutting", mining: "Mining", fishing: "Fishing" };
const VERBS = { woodcutting: "chop trees", mining: "mine rocks", fishing: "fish", picking: "pick crops" };
/** How people work: with an axe, a pickaxe, or both hands. The others use the movement of their attack. */
const SWINGS = { woodcutting: 867, mining: 626, picking: 827 };
/** What a spot gives by its option, and how people do that: [item, Fishing level, experience]. */
const FISH = {
  net: { swing: 621, fish: [[317, 1, 10], [321, 15, 40]] }, "small net": { swing: 621, fish: [[317, 1, 10], [321, 15, 40]] }, bait: { swing: 622, fish: [[327, 5, 20], [345, 10, 30]] },
  lure: { swing: 622, fish: [[335, 20, 50], [331, 30, 70]] }, "big net": { swing: 620, fish: [[353, 16, 20], [341, 23, 45], [363, 46, 100]] },
  cage: { swing: 619, fish: [[377, 40, 90]] }, harpoon: { swing: 618, fish: [[359, 35, 80], [371, 50, 100]] },
};
/** The things in the fields that are picked from beside them; nettles sting and grain is picked from its own tile. */
const CROPS = new Map(require("../Game.js").main().pickables()
  .filter(({ stepOnto, needsGloves }) => !stepOnto && !needsGloves).map(({ name, item }) => [name, item]));
/** A banana tree with bananas in it. */
const BANANA = 1963, BANANA_TREES = [2073, 2077];

let core = null;

const defined = (npc) => core.CacheDefinitions.getNpc(npc.getId());
const optionsOf = (npc) => (defined(npc)?.actions ?? []).filter(Boolean).map((option) => option.toLowerCase());

/** What an object gives a company: { skill, item, level, xp }. */
function yieldOf(object) {
  const name = object.getDefinition?.()?.getName?.() ?? "", services = require("../Game.js").main(), number = object.getId();
  const tree = services.tree(number, name);
  if (tree?.logId) return { skill: "woodcutting", item: tree.logId, level: tree.requiredLevel, xp: tree.xpReward };
  const rock = services.rock(name);
  if (rock?.oreId) return { skill: "mining", item: rock.oreId, level: rock.level, xp: rock.xp };
  const crop = number >= BANANA_TREES[0] && number <= BANANA_TREES[1] ? BANANA : CROPS.get(name);
  return crop ? { skill: "picking", item: crop, level: 1, xp: 0 } : null;
}

/** What a fishing spot gives somebody of this level: the option with the best fish, and what bites. */
function fishOf(npc, level = 99) {
  if (!/fishing spot/i.test(defined(npc)?.name ?? "")) return null;
  const ways = optionsOf(npc).filter((option) => FISH[option]).map((option) => ({ option, fish: FISH[option].fish.filter(([, needed]) => needed <= level) }));
  if (!ways.length) return null;
  const best = ways.filter(({ fish }) => fish.length).sort((a, b) => b.fish.at(-1)[1] - a.fish.at(-1)[1])[0];
  if (!best) return { skill: "fishing", level: Math.min(...ways.map(({ option }) => FISH[option].fish[0][1])) };
  const [item, needed, xp] = best.fish.at(-1);
  return { skill: "fishing", option: best.option, fish: best.fish, item, level: needed, xp };
}

const levelOf = (player, skill) => (SKILLS[skill] ? player.getSkillManager().getCurrentLevel(core.Skill[skill.toUpperCase()]) : 1);

/** Somewhere to work or to bring things: { key, at, wide, high, npc or object }. */
function placeOf(thing) {
  const { x, y, z } = tileOf(thing);
  if (thing.isNpc?.()) return { key: `n${thing.getIndex()}:${x},${y}`, npc: thing, at: { x, y, z }, wide: thing.getSize(), high: thing.getSize() };
  const definition = thing.getDefinition(), turned = thing.getFace() % 2 === 1, sizes = [definition.getSizeX(), definition.getSizeY()];
  return { key: `o${thing.getId()}:${x},${y}`, object: thing.getId(), at: { x, y, z }, wide: sizes[turned ? 1 : 0], high: sizes[turned ? 0 : 1] };
}
const isThere = ({ npc, object, at: { x, y, z } }, area) => (npc ? npc.isRegistered() && tileOf(npc).x === x && tileOf(npc).y === y : core.MapObjects.get(object, new core.Location(x, y, z), area) !== null);
const middleOf = ({ at: { x, y, z }, wide, high }) => new core.Location(x + Math.floor((wide - 1) / 2), y + Math.floor((high - 1) / 2), z);

/** Everything of the same kind near the thing that was pointed at. */
function sourcesOf({ centre, skill, item, option, area }) {
  if (skill === "fishing") return core.World.getNpcsNear(new core.Location(centre.x, centre.y, centre.z), SOURCE_REACH, area).filter((npc) => fishOf(npc) && optionsOf(npc).includes(option)).map(placeOf);
  const found = new Map();
  for (let dx = -SOURCE_REACH; dx <= SOURCE_REACH; dx++) for (let dy = -SOURCE_REACH; dy <= SOURCE_REACH; dy++) {
    for (const object of core.MapObjects.getObjectsAt(new core.Location(centre.x + dx, centre.y + dy, centre.z), area)) {
      const what = yieldOf(object);
      if (what?.skill !== skill || what.item !== item) continue;
      const place = placeOf(object);
      found.set(place.key, place);
    }
  }
  return [...found.values()];
}

/** What a company says about work that isn't theirs, or nothing. */
function refusal(company, what) {
  const { work, grows } = company.row.company, trades = Object.keys(work);
  if (work[what.skill]) return null;
  if (!trades.length) return `Your ${nameOf(company)} don't gather. ${grows.what}: ask them to bring it.`;
  return `Your ${nameOf(company)} only ${trades.map((trade) => VERBS[trade]).join(" and ")}.`;
}

/** Sends a company to work at an object or a fishing spot, and at what is like it nearby. Says what is wrong, or nothing. */
function gather(player, company, target) {
  const what = target.isNpc?.() ? fishOf(target, levelOf(player, "fishing")) : yieldOf(target);
  if (!what) return "There is nothing to gather there.";
  const wrong = refusal(company, what);
  if (wrong) return wrong;
  if (levelOf(player, what.skill) < what.level) return `You need a ${SKILLS[what.skill]} level of ${what.level} for that.`;
  Companies.order(company, { kind: "gather", ...what, talent: company.row.company.work[what.skill] * statsOf(company.row, company.level).talent, centre: tileOf(target), area: Companies.areaOf(player), waited: 0, looked: -Infinity, sources: [] });
  return null;
}

/** The tiles where the members of a player work. */
const workplaces = (player, but) => new Set(Companies.of(player).flatMap(({ members }) => members).filter((member) => member !== but && member.job?.place).map(({ job: { place } }) => `${place.x},${place.y}`));

/** Somewhere to work for a member: near, with nobody at it if that can be, and with a free tile against it. */
function findJob(player, company, member, but = null) {
  const { sources } = company.order, here = tileOf(member.npc), taken = workplaces(player, member);
  const crowd = (source) => alive(company).filter((other) => other !== member && other.job?.source.key === source.key).length;
  const ranked = sources.filter((source) => source.key !== but && !member.bad?.has(source.key)).map((source) => [crowd(source) * 6 + far(source.at, here), source]).sort((a, b) => a[0] - b[0]);
  for (const [, source] of ranked) {
    const place = beside(member.npc, source.at, source.wide, taken, source.high);
    if (place) return { source, place, left: 1 + core.Misc.getRandom(ITEMS_EACH) };
  }
  return null;
}

/** One try. True when the company got something. */
function tryIt(player, company, member) {
  const { order } = company, { Animation, Misc } = core, { tools } = company.row.company;
  member.nextWork = Companies.cycle() + TRY_TICKS;
  const swing = tools ? FISH[order.option]?.swing ?? SWINGS[order.skill] : null;
  member.npc.performAnimation(new Animation(swing ?? lookOf(company, member).animation));
  const chance = Math.min(BEST_CHANCE, (CHANCE + CHANCE_PER_LEVEL * (levelOf(player, order.skill) - order.level)) * order.talent);
  if (Misc.getRandom(9999) >= chance * 10000) return false;
  const [item, , xp] = order.fish ? order.fish[Misc.getRandom(order.fish.length - 1)] : [order.item, 0, order.xp];
  if (!Companies.give(company, item, 1)) return false;
  if (xp) player.getSkillManager().addExperiences(core.Skill[order.skill.toUpperCase()], xp * (company.row.company.trait?.share ?? XP_SHARE));
  return true;
}

function gatherStep(player, company) {
  const { order } = company, now = Companies.cycle();
  if (now - order.looked >= LOOK_TICKS) Object.assign(order, { looked: now, sources: sourcesOf(order) });
  const full = roomFor(company, order.item) <= 0;
  if (full) {
    // One of them carries it away, and the others wait at their work.
    order.carrier = alive(company).includes(order.carrier) ? order.carrier : alive(company)[0];
    if (deliver(player, company, [order.carrier]) === "lost") return false;
    if (Companies.held(company) === 0) Object.assign(order.carrier, { job: null, bad: null, goal: null, still: 0 });
  } else order.carrier = null;
  let works = 0;
  for (const member of alive(company)) {
    if (member === order.carrier) continue;
    const { npc } = member;
    if (npc.getInteractingMobile()) npc.setMobileInteraction(null);
    if (member.job && !isThere(member.job.source, order.area)) member.job = null;
    if (member.job?.left <= 0) member.job = findJob(player, company, member, member.job.source.key) ?? { ...member.job, left: ITEMS_EACH };
    member.job ??= findJob(player, company, member);
    if (!member.job) {
      // No place for this one: it waits on dry ground, and doesn't act as if it works.
      member.spot = Companies.freeNear(npc, tileOf(npc), tileOf(npc), workplaces(player, member)) ?? tileOf(npc);
      go(company, member, member.spot);
      continue;
    }
    works++;
    const { source, place } = member.job;
    if (!at(member, place)) {
      go(company, member, place);
      // No way to it: another one.
      if (member.still >= Companies.STUCK_TICKS) { (member.bad ??= new Set()).add(source.key); Object.assign(member, { job: null, goal: null, still: 0 }); }
      continue;
    }
    member.still = 0;
    npc.setPositionToFace(middleOf(source));
    if (!full && now >= member.nextWork && tryIt(player, company, member)) member.job.left--;
  }
  order.waited = works || full ? 0 : order.waited + 1;
  if (order.waited === 1 && order.looked === now) for (const member of alive(company)) member.bad = null;
  if (order.waited <= PATIENCE) return true;
  return say(player, `Your ${nameOf(company)} have nothing left to work at.`);
}

function say(player, message) {
  player.sendMessage(`${RED}${message}`);
  return false;
}

// ---- Loot ----

/** The loot of this player that lies near, nearest to the company first. */
const lootOf = (player) => core.ItemOnGroundManager.ownedBy(player.getUsername()).filter((stack) => core.ItemOnGroundManager.canInteract(player, stack) && far(tileOf({ getLocation: () => stack.getPosition() }), tileOf(player)) <= LOOT_REACH);

/** Into the player's inventory, else on the company's back. False when neither has room. */
function pickUp(player, company, stack) {
  const { ItemOnGroundManager } = core, item = stack.getItem(), id = item.getId();
  if (ItemOnGroundManager.inventoryCapacity(player, item) > 0) return ItemOnGroundManager.transferToInventory(player, stack) > 0;
  // An item with something of its own on it, such as charges, only goes to its owner.
  if (item.getMeta?.() || roomFor(company, id) < item.getAmount()) return false;
  ItemOnGroundManager.deregister(stack);
  Companies.give(company, id, item.getAmount());
  Companies.save(player);
  return true;
}

function lootStep(player, company) {
  const { order } = company, left = lootOf(player).filter((stack) => !order.skipped.has(stack));
  if (!left.length) return false;
  const taken = new Set();
  for (const member of alive(company)) {
    const here = tileOf(member.npc);
    const stack = left.filter((one) => !taken.has(one)).sort((a, b) => far(tileOf({ getLocation: () => a.getPosition() }), here) - far(tileOf({ getLocation: () => b.getPosition() }), here))[0] ?? left[0];
    taken.add(stack);
    if (member.npc.getInteractingMobile()) member.npc.setMobileInteraction(null);
    if (stack.isPendingRemoval() || !go(company, member, tileOf({ getLocation: () => stack.getPosition() }), true)) continue;
    if (member.npc.getSize() === 1 && company.row.company.tools) member.npc.performAnimation(new core.Animation(SWINGS.picking));
    if (!pickUp(player, company, stack)) order.skipped.add(stack);
  }
  return true;
}

// ---- Bringing ----

/** Whom or where a company brings its things: { player } or { bank: place }. Its owner, until told otherwise and when the other one left. */
function receiverOf(player, company) {
  const { to } = company;
  if (to?.player && !to.player.isRegistered()) company.to = null;
  return company.to ?? { player };
}
const whoGets = (player, { player: receiver, bank }) => (bank ? "the bank" : receiver === player ? "you" : receiver.getUsername());

const take = (company, item, amount) => { company.items[item] -= amount; if (company.items[item] <= 0) delete company.items[item]; };

/** Gives somebody what fits. */
function handOver(company, receiver, owner) {
  let given = 0;
  for (const [key, amount] of Object.entries(company.items)) {
    const item = Number(key), stack = new core.Item(item, amount);
    // A delivery cannot perform special exchanges that require the trade window.
    if (receiver !== owner && !stack.isPlayerTradeable()) continue;
    const fits = Math.min(amount, core.ItemOnGroundManager.inventoryCapacity(receiver, stack));
    if (fits <= 0) continue;
    receiver.getInventory().adds(item, fits);
    take(company, item, fits);
    given += fits;
  }
  return given;
}

/** Puts in the bank of the owner what fits. */
function bankIt(player, company) {
  const { Bank, Item, PluginManager } = core;
  let given = 0;
  for (const [key, amount] of Object.entries(company.items)) {
    const item = Number(key), bank = player.getBank(Bank.getTabForItem(player, item));
    if (PluginManager.emitCanBankItem(player, new Item(item, amount)) === false || !bank.contains(item) && Bank.freeSlots(player) <= 0) continue;
    bank.adds(item, amount);
    if (Bank.isOpen(player)) bank.refreshItems();
    take(company, item, amount);
    given += amount;
  }
  return given;
}

/** Walks to who gets it and hands it over. "going", "done", "waiting" for room, or "lost" when there is no way. */
function deliver(player, company, carriers) {
  const to = receiverOf(player, company), { order } = company, now = Companies.cycle();
  if (to.player && across(tileOf(to.player), tileOf(carriers[0].npc)) > Companies.WORK_LEASH) {
    if (!order.told) say(player, `Your ${nameOf(company)} carry all they can, and ${to.player === player ? "you are" : `${whoGets(player, to)} is`} too far away. Call them, or tell them which bank to bring it to.`);
    order.told = true;
    return "waiting";
  }
  for (const member of carriers) {
    const { npc } = member;
    if (to.player) npc.setMobileInteraction(to.player);
    else if (npc.getInteractingMobile()) npc.setMobileInteraction(null);
    const target = to.player ? tileOf(to.player) : to.bank.at;
    let there = false;
    if (to.player) {
      there = far(tileOf(npc), target) <= 1;
      if (!there) go(company, member, member.spot = Companies.freeNear(npc, target, { x: target.x - 1, y: target.y }) ?? tileOf(npc), true);
    } else {
      // The side of a counter that nobody can get to is tried only once.
      const taken = new Set([...member.bad ?? [], ...company.members.filter((other) => other !== member && other.bankSide).map(({ bankSide: { x, y } }) => `${x},${y}`)]);
      const place = member.bankSide ?? beside(npc, target, to.bank.wide, taken, to.bank.high);
      member.bankSide = place;
      // One of them at the bank is enough. The others wait behind it.
      if (!place && company.members.some((other) => other !== member && other.bankSide)) {
        if (!member.spot || far(member.spot, target) > 3) member.spot = Companies.freeNear(npc, target, { x: target.x, y: target.y }, new Set(company.members.filter((other) => other !== member).map((other) => other.bankSide ?? other.spot).filter(Boolean).map(({ x, y }) => `${x},${y}`))) ?? tileOf(npc);
        go(company, member, member.spot, true);
        continue;
      }
      if (!place) { member.bad = null; member.still = Companies.STUCK_TICKS; }
      there = Boolean(place) && (at(member, place) || far(tileOf(npc), target) <= 1 && member.still >= 2);
      if (!there) { if (place) go(company, member, place, true); }
      else npc.setPositionToFace(middleOf(to.bank));
    }
    if (!there) {
      if (member.still < Companies.STUCK_TICKS) continue;
      (member.bad ??= new Set()).add(`${member.bankSide?.x},${member.bankSide?.y}`);
      Object.assign(member, { bankSide: null, still: 0, goal: null });
      order.tries = (order.tries ?? 0) + 1;
      if (order.tries <= 6) continue;
      order.tries = 0;
      company.to = null;
      say(player, to.bank || to.player !== player ? `Your ${nameOf(company)} can't get to ${whoGets(player, to)}. From now on they bring it to you.` : `Your ${nameOf(company)} can't get to you.`);
      return to.player === player ? "lost" : "going";
    }
    order.tries = 0;
    if (now < (order.again ?? 0)) return "waiting";
    const other = to.player && to.player !== player;
    if (other && !takesFrom(to.player, player)) {
      company.to = null;
      say(player, `${whoGets(player, to)} can't accept your help. Your ${nameOf(company)} will bring the items back to you.`);
      return "going";
    }
    const given = to.bank ? bankIt(player, company) : handOver(company, to.player, player), rest = Companies.held(company);
    if (given) {
      Companies.save(player);
      if (company.row.company.tools) npc.performAnimation(new core.Animation(SWINGS.picking));
      const what = `${given} ${given === 1 ? "item" : "items"}`;
      player.sendMessage(`Your ${nameOf(company)} bring ${what} to ${whoGets(player, to)}.`);
      if (to.player && to.player !== player) to.player.sendMessage(`The ${nameOf(company)} of ${player.getUsername()} bring you ${what}.`);
    }
    if (!rest) { member.bankSide = null; order.told = false; return "done"; }
    if (other && !Object.keys(company.items).some(id => new core.Item(Number(id)).isPlayerTradeable())) {
      company.to = null;
      say(player, `Your ${nameOf(company)} will bring the untradeable items back to you.`);
      return "going";
    }
    order.again = now + AGAIN_TICKS;
    if (!order.told) {
      order.told = true;
      npc.forceChat(to.bank ? "The bank is full!" : "Your bag is full!");
      say(player, `${to.bank ? "Your bank has" : to.player === player ? "You have" : `${whoGets(player, to)} has`} no room for the rest. Your ${nameOf(company)} wait with ${rest} ${rest === 1 ? "item" : "items"}.`);
    }
    return "waiting";
  }
  return "going";
}

function bringStep(player, company) {
  const { order } = company, state = deliver(player, company, alive(company));
  if (state === "done" || state === "lost") return false;
  if (state !== "waiting") return true;
  order.since ??= Companies.cycle();
  // Who has nothing else to do goes on waiting a while, and then follows with what it has.
  return Companies.cycle() - order.since < WAIT_TICKS;
}

/** Whether somebody takes things from the company of another player: a setting of the game itself, and what the server says of trading. */
function takesFrom(receiver, player) {
  if (receiver.getAttribute("accept-aid") === false || Companies.areaOf(player) !== Companies.areaOf(receiver)) return false;
  for (const area of new Set([player.getArea(), receiver.getArea()])) {
    if (area && core.PluginManager.callArea(area, "canTrade", player, receiver) === false) return false;
  }
  return core.PluginManager.emitCanTrade(player, receiver) !== false;
}
/** The place of a bank booth, chest, deposit box or banker. */
function bankOf(thing) {
  const options = thing.isNpc?.() ? optionsOf(thing) : (core.CacheDefinitions.getObject(thing.getId())?.actions ?? []).filter(Boolean).map((option) => option.toLowerCase());
  const name = thing.isNpc?.() ? "" : thing.getDefinition?.()?.getName?.() ?? "";
  return options.includes("bank") || /^bank (booth|chest|deposit)|deposit box/i.test(name) ? placeOf(thing) : null;
}

/** Tells a company to bring what it carries, `to` somebody or somewhere else from now on. It goes on with its work after that. */
function bring(player, company, to = undefined) {
  if (to) company.to = to.player === player ? null : to;
  // You can always have them at your side at once.
  const first = alive(company)[0], getter = receiverOf(player, company);
  if (getter.player === player && first && across(tileOf(first.npc), tileOf(player)) > Companies.WORK_LEASH) Companies.call(player, [company]);
  for (const member of company.members) Object.assign(member, { bankSide: null, bad: null });
  const { order } = company, gets = whoGets(player, receiverOf(player, company));
  if (!Companies.held(company)) return player.sendMessage(to ? `Your ${nameOf(company)} carry nothing yet. From now on they bring it to ${gets}.` : `Your ${nameOf(company)} aren't carrying anything.`);
  return Companies.order(company, { kind: "bring", then: ["gather", "guard", "hold"].includes(order.kind) ? { ...order, carrier: null } : undefined });
}

/** What they make by themselves. When they can't carry more they bring it. */
function grow(player, company) {
  const { items, ticks } = company.row.company.grows, item = items[core.Misc.getRandom(items.length - 1)], now = Companies.cycle();
  if (roomFor(company, item) <= 0) {
    if (company.order.kind !== "follow" || Companies.victimOf(player, company) || now < (company.nextBring ?? 0)) return;
    company.nextBring = now + WAIT_TICKS * 2;
    bring(player, company);
    return;
  }
  const chance = alive(company).length * statsOf(company.row, company.level).talent / ticks;
  if (Math.random() < chance) Companies.give(company, item, 1);
}

function start(pluginApi) {
  core = pluginApi.core;
  Object.assign(JOBS, { gather: gatherStep, loot: lootStep, bring: bringStep, grow });
  Object.assign(DOES, { gather: ({ skill, carrier }) => (carrier ? "Bringing it" : { woodcutting: "Chopping", mining: "Mining", fishing: "Fishing", picking: "Picking" }[skill]), loot: "Picking up loot", bring: "Bringing it" });
}

/** What a company does for a living, for its page. */
function tradeOf({ row: { company: { work, grows } } }) {
  const trades = Object.keys(work);
  return grows ? grows.does : trades.length > 2 ? "Gathers everything" : `Can ${trades.map((trade) => VERBS[trade]).join(" and ")}`;
}

module.exports = { start, gather, bring, bankOf, takesFrom, tradeOf, refusal, lootOf, yieldOf, fishOf, grow, handOver, FISH, XP_SHARE, TRY_TICKS, stacks };
