"use strict";

// What a player can tell the companies: by the buttons of the tab, from above with the Orb of command, or on a member itself. An order
// goes to everything that is ticked in the tab.

const Familiars = require("../Game.js").summoning("Familiars");
const FamiliarSpecials = require("../Game.js").summoning("Specials");
const Companies = require("./Companies.Companies.js");
const Specials = require("./Specials.Companies.js");
const Work = require("./Work.Companies.js");
const { nameOf, tileOf, far, LEASH } = Companies;

const FAMILIAR = "familiar";
/** The rows of the tab that are not ticked: WeakMap of player to keys. What is new is ticked. */
const unticked = new WeakMap();
/** The company that an order from its own menu is for, whatever is ticked. */
const alone = new WeakMap();
/** Who each player picked last, as { key, times }. */
const picked = new WeakMap();
let api = null, core = null, gain = null;

const NONE = new Set();
const keyOf = (company) => company?.row.company.key ?? FAMILIAR;
/** The familiar, when it can take orders: not while somebody rides it. */
const familiarOf = (player) => { const familiar = Familiars.of(player); return familiar?.npc && !familiar.away && !familiar.dying ? familiar : null; };
const isTicked = (player, key) => !(unticked.get(player) ?? NONE).has(key);
const keysOf = (player) => [...Companies.of(player).map(keyOf), ...Familiars.of(player) ? [FAMILIAR] : []];

/** The companies that the next order is for. */
function selected(player) {
  const mine = Companies.of(player), one = alone.get(player);
  return mine.includes(one) ? [one] : mine.filter((company) => isTicked(player, keyOf(company)));
}
/** The familiar, when the next order is for it too. */
const listener = (player) => (Companies.of(player).includes(alone.get(player)) || !isTicked(player, FAMILIAR) ? null : familiarOf(player));

const mark = (player, key = null) => { picked.set(player, { key, times: (picked.get(player)?.times ?? 0) + 1 }); };
/** For the client: "goblins#3", or "all" when more were ticked after that. */
const pickedLast = (player) => { const { key, times } = picked.get(player) ?? {}; return key ? `${key}#${times}` : "all"; };

/** Ticks one more, or one less. */
function toggle(player, key) {
  const off = new Set(unticked.get(player));
  if (!off.delete(key)) off.add(key);
  unticked.set(player, off);
  mark(player);
}
const tickAll = (player) => { unticked.delete(player); mark(player); };
const tickNone = (player) => { unticked.set(player, new Set(keysOf(player))); mark(player); };
const isAllTicked = (player) => keysOf(player).every((key) => isTicked(player, key));
/** Ticks this one and nothing else. */
const tickOnly = (player, key) => { unticked.set(player, new Set(keysOf(player).filter((one) => one !== key))); mark(player, key); };
/** One order for one company, whatever is ticked. */
function only(player, company, action) {
  const before = alone.get(player);
  alone.set(player, company);
  action();
  if (before) alone.set(player, before);
  else alone.delete(player);
}

function each(player, action, familiarToo = null) {
  const list = selected(player), familiar = familiarToo && listener(player);
  if (!list.length && !familiar) return player.sendMessage(keysOf(player).length ? "Nobody listens. Select one of your summons first." : "You don't have a company.");
  for (const company of list) action(company);
  if (familiar) familiarToo(familiar);
  return undefined;
}

const cheer = (company, overhead) => Companies.alive(company)[0]?.npc.forceChat(overhead);
/** Whether a familiar goes there: it stays with its owner, a company goes anywhere. */
const inReach = (player, place) => far({ ...place, z: tileOf(player).z }, tileOf(player)) < LEASH;

/** Goes to a spot and stays there. */
function hold(player, given = null, kind = "hold") {
  const place = given ?? tileOf(player);
  return each(player, (company) => {
    const npc = Companies.alive(company)[0]?.npc;
    if (!npc) return;
    // Near their owner it is a tile that can be seen from there; somewhere else any free one.
    const z = tileOf(npc).z, near = inReach(player, place) && z === tileOf(player).z;
    Companies.order(company, { kind, at: near ? Companies.freeNear(npc, tileOf(player), { x: place.x, y: place.y }) ?? tileOf(npc) : { x: place.x, y: place.y, z } });
  }, (familiar) => (inReach(player, place) ? Familiars.stay(player, given ? Companies.freeNear(familiar.npc, tileOf(player), given) : null) : player.sendMessage("Your familiar doesn't go that far without you.")));
}

function attack(player, target) {
  const fights = selected(player).length > 0, joins = Boolean(listener(player)?.row.attack) && Familiars.mayFight(player, target);
  const mayFight = Companies.mayFight(player, target) && target.getDefinition()?.isAttackable();
  if (fights ? !mayFight : listener(player) && !joins) return player.sendMessage(fights ? "They can't fight that." : "Your familiar can't fight that here.");
  if (selected(player).flatMap(Companies.alive).length > 1 && !core.AreaManager.inMulti(target)) player.sendMessage("Only one of them can fight at a time here: this isn't a multicombat area.");
  return each(player, (company) => {
    const { order } = company;
    Companies.order(company, { kind: "attack", target, then: order.kind === "attack" ? order.then : ["guard", "hold", "gather"].includes(order.kind) ? order : undefined });
    cheer(company, "Get it!");
  }, () => { if (joins && inReach(player, tileOf(target))) Familiars.setOn(player, target); });
}

/** What each company that listens says is said once. */
function gather(player, target) {
  const said = new Set();
  return each(player, (company) => {
    const wrong = Work.gather(player, company, target);
    if (wrong && !said.has(wrong)) { said.add(wrong); player.sendMessage(wrong); }
  });
}

/** Who gets what they carry: a player, or a booth, a chest or a banker. Without one: the last one again. */
function bring(player, target = null) {
  if (!target) return each(player, (company) => Work.bring(player, company));
  const bank = target.isPlayer?.() ? null : Work.bankOf(target);
  if (!target.isPlayer?.() && !bank) return player.sendMessage("They can bring things to you, to another player, or to a bank.");
  if (target.isPlayer?.() && target !== player && !Work.takesFrom(target, player)) return player.sendMessage("That player doesn't accept your help.");
  return each(player, (company) => Work.bring(player, company, bank ? { bank } : { player: target }));
}

const ORDERS = {
  call(player) {
    const list = selected(player), familiar = listener(player);
    if (!list.length && !familiar) return each(player, () => {});
    if (list.length) Companies.call(player, list);
    return familiar && Familiars.call(player);
  },
  follow: (player) => each(player, (company) => Companies.callBack(company), () => Familiars.follow(player)),
  hold: (player) => hold(player),
  guard: (player) => hold(player, null, "guard"),
  bring: (player) => bring(player),
  special: (player, target = null) => each(player, (company) => Specials.cast(player, company, gain, target), ({ row }) => {
    const aim = FamiliarSpecials.aimOf(row);
    if (!aim || aim === "fighter") return FamiliarSpecials.cast(player, gain, aim ? target : null);
    // An item or an object is only aimed from its own page.
    return selected(player).length ? undefined : player.sendMessage("Your familiar needs a target for that. Open its page and use the scroll there.");
  }),
  dismiss: (player) => {
    const list = selected(player), familiar = listener(player), names = [...list.map(nameOf), ...familiar ? [familiar.row.name.toLowerCase()] : []];
    if (!names.length) return each(player, () => {});
    const said = names.length > 3 ? `${names.length} groups` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
    return api.sendMultiChatboxPrompt(player, `Send your ${said} away?`, "Yes.", () => {
      for (const company of list) if (Companies.of(player).includes(company)) Companies.dismiss(player, company);
      if (familiar && Familiars.of(player) === familiar) Familiars.dismiss(player);
    }, "No.", () => {});
  },
};

/** The orders with a place or a target, as the client plugin sends them: "move 3200 3200", "gather 1276 3200 3200", "gather npc 12", "bring me". */
function command(player, parts, openPage = () => {}) {
  const [, name, ...rest] = parts, [first, second, third] = rest.map(Number), npc = (index) => core.World.getNpcs().get(index);
  const known = (target) => (target && (player.getLocalNpcs().includes(target) || Companies.around(player).includes(target)) ? target : null);
  // From the list under the orb (List.Companies.js): "open goblins" picks that one, "open all" picks all, and "open" only shows them.
  if (name === "open") {
    if (rest[0] === "all") tickAll(player);
    else if (rest.length && !Companies.of(player).some((company) => keyOf(company) === rest[0])) return undefined;
    else if (rest.length) tickOnly(player, rest[0]);
    return openPage(player, null);
  }
  // From above: "pick goblins", "pick npc 12" and "pick all" choose who listens, and "tick goblins" adds one or takes it away.
  if (name === "pick" || name === "tick") {
    const owned = rest[0] === "npc" ? Companies.memberOf(npc(second)) : null, mine = owned?.player === player ? keyOf(owned.company) : null;
    const key = rest[0] === "npc" ? mine ?? (familiarOf(player) && familiarOf(player).npc === npc(second) ? FAMILIAR : null) : rest[0];
    if (name === "pick" && key === "all") tickAll(player);
    else if (!keysOf(player).includes(key)) return undefined;
    else (name === "tick" ? toggle : tickOnly)(player, key);
    return openPage(player, null);
  }
  if (name === "select") {
    if (rest[0] === "all") return tickAll(player);
    const target = npc(first), owned = Companies.memberOf(target);
    if (owned?.player === player) { tickOnly(player, keyOf(owned.company)); return openPage(player, null); }
    return target && familiarOf(player)?.npc === target ? openPage(player, familiarOf(player)) : undefined;
  }
  if (["move", "hold", "guard"].includes(name) && Number.isInteger(first) && Number.isInteger(second)) return hold(player, { x: first, y: second }, name === "guard" ? "guard" : "hold");
  if ((name === "attack" || name === "special") && Number.isInteger(first)) {
    const target = known(npc(first));
    if (!target) return undefined;
    return name === "attack" ? attack(player, target) : ORDERS.special(player, target);
  }
  if ((name === "gather" || name === "bring") && rest.length) {
    const order = name === "gather" ? gather : bring;
    if (name === "bring" && rest[0] === "me") return bring(player, player);
    if (name === "bring" && rest[0] === "player") {
      const other = core.World.getPlayers().get(second);
      return other && player.getLocalPlayers().includes(other) ? bring(player, other) : undefined;
    }
    if (rest[0] === "npc") { const target = known(npc(second)); return target ? order(player, target) : undefined; }
    if (![first, second, third].every(Number.isInteger)) return undefined;
    const object = core.MapObjects.get(first, new core.Location(second, third, tileOf(player).z), player.getPrivateArea?.() ?? null);
    return object ? order(player, object) : player.sendMessage("That is gone.");
  }
  if (Object.hasOwn(ORDERS, name ?? "")) return ORDERS[name](player);
  return player.sendMessage("Orders: follow, hold, guard, call, bring, special, dismiss, select all.");
}

function start(pluginApi, addExperience) {
  api = pluginApi;
  core = api.core;
  gain = addExperience;
}

module.exports = { start, FAMILIAR, keyOf, familiarOf, selected, listener, isTicked, isAllTicked, pickedLast, toggle, tickAll, tickNone, tickOnly, only, hold, attack, gather, bring, ORDERS, command };
