"use strict";

// Woodcutting and Mining through the same steps as Fishing: a method the level allows, the tool it needs (from the bank, a spawn or a
// shop, by Life.toolStep), a place to work, and what to do with a full load. Pure. The methods, their levels, tools, targets and
// products, the logs it can burn or fletch and what it can make of them: TSPS's own skill tables through the SDK (`world.methods`,
// World.LivingPlayer.js). Where the trees and rocks stand: the map (`world.sites`).
const Places = require("./Places.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const { toolStep, routesLeft, shopFirst } = require("./Life.LivingPlayer");
const Account = require("./Account.LivingPlayer");
const Smithing = require("./Smithing.LivingPlayer");

const Registry = require("./Registry.LivingPlayer");
// The skills Gathering plays and the production skills they feed: read from what TSPS lists (Registry), never named here. Fishing is Life's.
const skills = world => Registry.forWorld(world).methods.filter(m => m.capability === "gather" && m.handler === "Gathering").map(m => m.skill).filter((s, i, a) => a.indexOf(s) === i);
const feeds = world => Registry.feeds(Registry.forWorld(world));
const TINDERBOX = "Tinderbox";
const KNIFE = "Knife";

const lower = s => String(s ?? "").toLowerCase();

// What must be worn at the rocks (TSPS Mining, Wiki Sulphur mine): got like a tool, put on before the first click (toWear). The skill rows do not say it.
const WORN = { "Volcanic sulphur": ["Facemask", "Slayer helmet", "Slayer helmet (i)", "Gas mask"] };
/** What the step asks to have on, and carries but does not wear: its name, or null. */
const toWear = (step, equipment, inventory) => !step.wear?.length || (equipment ?? []).some(e => e && step.wear.includes(e.name)) ? null : (inventory ?? []).find(i => i && step.wear.includes(i.name))?.name ?? null;

/** A skill's gathering methods at a level, best first (XP, then level): `{ name, target: [loc names], option, min, products, tools, xp }`. */
function gatherMethods(world, skill, level = 99) {
    return world.methods(skill, level).filter(m => m.kind === "gather" && m.at?.locs?.length && m.at.option)
        .map(m => ({ name: m.name, target: m.at.locs, option: m.at.option, min: m.level ?? 1, products: m.outputs ?? [], tools: WORN[m.name] ? [...(m.tools ?? []), WORN[m.name]] : m.tools ?? [], xp: m.xp ?? 0,
            ...(WORN[m.name] ? { wear: WORN[m.name] } : {}), ...(m.at.locIds?.length ? { locIds: m.at.locIds } : {}), ...(m.at.watch ? { watch: m.at.watch } : {}),
            // Rune essence: no path reaches the mine, a wizard's Teleport does (`at.via`), and only after the quests the row names (Rune Mysteries).
            ...(m.at.via?.npcs?.length ? { via: m.at.via } : {}), ...(m.quests?.length ? { quests: m.quests } : {}) }))
        .sort((a, b) => b.xp - a.xp || b.min - a.min);
}
/** Logs it can light at this Firemaking level: `{ name, min, xp }`. */
const burnable = (world, level) => world.methods("firemaking", level).filter(m => m.inputs?.length === 1 && (m.tools ?? []).some(g => g.includes(TINDERBOX)))
    .map(m => ({ name: m.inputs[0].name, min: m.level ?? 1, xp: m.xp ?? 0 }));
/** What a knife makes of one log at this Fletching level, best first: `{ log, product, min }`. */
const fletchable = (world, level) => world.methods("fletching", level)
    .filter(m => m.inputs?.length === 1 && / logs$|^logs$/i.test(m.inputs[0].name) && (m.tools ?? []).some(g => g.includes(KNIFE)) && m.outputs?.length)
    .map(m => ({ log: m.inputs[0].name, product: m.outputs[0], min: m.level ?? 1, count: m.inputs[0].count ?? 1 })).sort((a, b) => b.min - a.min);

const keen = (skill, { rules, persona, level = 1 }) => rules.trains(skill, level) && (persona?.likes?.[skill] ?? 0) >= 0
    && ((persona?.likes?.[skill] ?? 0) > 0 || ["skiller", "completionist"].includes(rules.build));

/**
 * Whether a woodcutter burns its logs rather than banking or selling them: its build trains Firemaking at this level and it does not
 * dislike it; and it likes Firemaking, or it trains everything (skiller, completionist). Others keep logs for the bank or the shop.
 */
function wantsToBurn({ rules, persona, level = 1 }) {
    return keen("firemaking", { rules, persona, level });
}
const atHand = (poss, t) => { const h = poss.holds?.(t); return h ? h.worn + h.carried > 0 : poss.has(t); };
const banked = (poss, t) => (poss.holds?.(t)?.banked ?? 0) > 0;
// What a full load is made of: logs, ore, bars and smithed items, never a tool it works with (a smithed bronze axe is its own axe).
const toolNames = world => new Set([...skills(world).flatMap(s => gatherMethods(world, s).flatMap(m => m.tools.flat())), TINDERBOX, KNIFE, Smithing.HAMMER].map(lower));
const isProduct = (world, name) => !toolNames(world).has(lower(name))
    && (skills(world).some(s => gatherMethods(world, s).some(m => m.products.some(p => lower(p) === lower(name)))) || Smithing.isProduct(world, name)
        || fletchable(world).some(f => lower(f.product) === lower(name)));

/**
 * The method to use at this level: the best one; mining balances the ores of equal worth (copper and tin for bronze). With `here`, only
 * methods whose tree or rock the map has within reach and it has not learned to avoid (a quest-gated mine far away is not a choice).
 */
function methodFor(world, skill, level, poss, { focus = null, levels = {}, here = null, places = {}, now = 0, questDone = () => true } = {}) {
    let usable = gatherMethods(world, skill, level);
    if (here) usable = nearFirst(reach => usable.filter(m => placeFor(world, m, here, places, now, questDone, reach)));
    // Cutting for Firemaking or Fletching: only trees whose logs it can use at its level there (else it would bank them all).
    const uses = { firemaking: p => burnable(world, levels.firemaking ?? 1).some(l => l.name === p), fletching: p => fletchable(world, levels.fletching ?? 1).some(f => f.log === p) }[focus];
    if (uses && usable.some(m => m.products.some(uses))) usable = usable.filter(m => m.products.some(uses));
    if (skill === "mining" && usable.length) {
        const n = name => poss?.holds?.(name)?.total ?? 0;
        const top = usable.filter(m => m.xp === usable[0].xp);
        return top.sort((a, b) => n(a.products[0]) - n(b.products[0]))[0];
    }
    return usable[0];
}

const { nearFirst, byFloor, toolOrder, floorCost } = require("./World.LivingPlayer");
/**
 * The nearest place with this method's target it has not learned to avoid: a tree or rock as the map places it, keyed by its 8x8 block.
 * A site the game refuses until a quest is done (`quests`, sdk.client.read.objectSites) is skipped until `questDone` says each is done.
 * `reach`: how far a place may be (nearFirst: near ones first, else wherever its rock is, live probe 2026-12-19:
 * "no Blurite rocks known that it may use" from Lumbridge, the rocks being in the Asgarnian Ice Dungeon).
 */
function placeFor(world, method, here, places, now, questDone = () => true, reach = Infinity, { banks = [], combat = null } = {}) {
    // A row that says which locs it is (read.skillMethods `at.locIds`: Port Roberts' "Silver stall" is not the mainland one, 80 XP not 205)
    // takes only those; the map lists every loc of the name, so more are asked for.
    if (!(method.quests ?? []).every(q => questDone(q))) return null;
    // Reached through an NPC (`via`): the place is the nearest of those NPCs, the mine is where its Teleport puts it.
    if (method.via) {
        const npc = (world.npcsNamedOffering ? world.npcsNamedOffering(method.via.npcs, method.via.option, here) : world.npcsNamed(method.via.npcs, here))
            .map(a => ({ name: method.target[0], x: a.x, y: a.y, z: a.z ?? 0, k: Places.key("area", a.x >> 3, a.y >> 3, method.name), d: Math.max(Math.abs(a.x - here.x), Math.abs(a.y - here.y)) }))
            .filter(a => a.d <= reach && !Places.unsafeApproach(places, here, a, now) && !Places.avoid(places, a.k, now) && !Places.gatedNear(places, a.x, a.y, now));
        // The nearest of them: from Ardougne Wizard Cromperty, from Varrock Aubury (each Teleport lands in the same mine).
        return npc.sort((a, b) => Places.rank(places, a.k, now) - Places.rank(places, b.k, now) || floorCost(a, here) - floorCost(b, here) || a.d - b.d)[0] ?? null;
    }
    const ids = method.locIds ? new Set(method.locIds) : null;
    // A `variant` only looks like it at times (a farming patch with a grown maple in it): used when there is nothing else.
    const named = world.sitesNamed(method.target, here, ids ? 50 : 30, { anyFloor: true, ...(ids ? { ids: method.locIds } : {}) }).filter(a => (a.quests ?? []).every(q => questDone(q)) && (!ids || ids.has(a.id)));
    const sites = byFloor(named.some(a => !a.variant) ? named.filter(a => !a.variant) : named, here);
    // A group of trees or rocks beats a lone one a little nearer, as a player walks on to the spot with four yews: less waiting for a
    // stump to grow back (live playtest 2026-12-20: a lone Varrock yew chosen over a group). Each other one within GROUP tiles counts
    // GROUP_WORTH tiles closer.
    const group = a => sites.filter(b => (b.z ?? 0) === (a.z ?? 0) && Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) <= GROUP).length;
    // One who banks its loads counts the walk to the nearest banker too, as a player picks the yews beside the Grand Exchange over a
    // lone one with no bank near (live playtest 2026-12-20). `banks`: banker groups (npcClusters "options" bank), nearest first.
    const toBank = a => banks.length ? Math.min(...banks.map(b => floorCost(b, a))) : 0;
    // Where something stronger hunts a player of its level, a safe place this much further off is better (seen live: new accounts
    // walked to the Lumbridge Swamp's copper four or five times each, and left it to the rats each time).
    const risk = a => combat != null && world.hunted?.(a, combat) ? HUNTED_WORTH : 0;
    return sites
        .map(a => ({ name: a.name, risk: risk(a), x: a.x, y: a.y, z: a.z ?? 0, k: Places.key("area", a.x >> 3, a.y >> 3, method.name), d: Math.max(Math.abs(a.x - here.x), Math.abs(a.y - here.y)), n: group(a) }))
        .filter(a => a.d <= reach && !Places.unsafeApproach(places, here, a, now) && !Places.avoid(places, a.k, now) && !Places.avoid(places, Places.cutKey(a.x, a.y), now) && !Places.gatedNear(places, a.x, a.y, now) && !Danger.dangerNear(places, a, Places, now))
        // Another floor counts as further (World.floorCost), as for an NPC group (Interaction.whereFor).
        .sort((a, b) => Places.rank(places, a.k, now) - Places.rank(places, b.k, now)
            || (a.risk + floorCost(a, here) + toBank(a) - GROUP_WORTH * (a.n - 1)) - (b.risk + floorCost(b, here) + toBank(b) - GROUP_WORTH * (b.n - 1)))[0] ?? null;
}
const GROUP = 16, GROUP_WORTH = 15, HUNTED_WORTH = 250;

/** The first tool group it lacks (none of its names at hand), and the name to get: one its bank holds, else the first it can obtain. */
function missingTool(world, method, poss) {
    const group = method.tools.find(g => !g.some(t => atHand(poss, t)));
    if (!group) return null;
    return { group, inBank: group.find(t => banked(poss, t)) ?? null };
}

/** What the item is worth in a shop, by name (World.shopValue); 0 when unknown. */
const shopValue = (world, name) => { const id = world.itemId(name); return world.shopValue?.(id) ?? world.item?.(id)?.value ?? 0; };
/** A coin shop that stocks the tool, by the game's shop list (`read.shops`); only when it carries coins and the item's value is within
 * what it may spend. A buy step, or null. */
function shopFor({ world, poss, name, forMethod }) {
    // Coins in the bag or the bank: a buy step with them banked takes them out first (Supplies.cashFor, the plugin).
    if (!((poss.coins?.carried ?? 0) + (poss.coins?.banked ?? 0) > 0) || !world.shops) return null;
    const value = shopValue(world, name);
    if (value > (poss.coins.spendable ?? poss.coins.carried)) return null;
    const keepers = [...new Set((world.shops({ item: name }) ?? []).filter(s => !s.currency || /^coins?$/i.test(s.currency)).flatMap(s => (s.keepers ?? []).map(k => k.name ?? k)))];
    return keepers.length ? { do: "buy", item: name, amount: 1, via: "shop", keepers, forMethod } : null;
}

/**
 * The next step for a gathering skill, in the same shape as fishing's: flee, deal with a full load (bank or sell; never drop a sellable),
 * gather, take the tool from the bank, or get the tool. `items`: the products carried.
 */
function next({ world, skill, pin = null, focus = null, level = 1, levels = {}, poss, persona, acquire, obtain, here, places = {}, now = 0, full = false, items = [], policy = null, attacked = false, free = 28, forCoins = false, questDone = () => true, enough = false, failed = () => false, keep = null, haul = null, combat = null }) {
    const known = skills(world).includes(skill) && gatherMethods(world, skill).length > 0;
    const getTool = (names, forMethod) => {
        // The best tool its levels allow first, working down (World.toolOrder); the first it knows a way to obtain: the economy's
        // routes, else a shop the game lists (`read.shops`) that sells it for coins it carries.
        const { order, best, kind } = toolOrder(world, names);
        // Not one it lately failed to buy (no keeper it could reach, a price it could not pay): the next one down instead.
        for (const name of order) {
            const route = toolStep({ tool: name, id: world.itemId(name), forMethod, poss, rules: routesLeft(rules, name, failed), acquire, persona, obtain, places, now, here });
            const step = orShop(route && route.implemented !== false ? route : null, name, forMethod);
            // What TSPS said is the best it can use, and the order tried: shown with the step (the panel), so a wrong pick can be traced.
            if (step) return kind ? { ...step, best, tried: order.slice(0, order.indexOf(name) + 1) } : step;
        }
        return null;
    };
    const shopStep = (name, forMethod) => shopFor({ world, poss, name, forMethod });
    const orShop = (step, name, forMethod) => shopFirst(step, () => (failed(name) ? null : shopStep(name, forMethod)), acquire?.tooFar); // not one that failed lately
    // A better axe or pickaxe than the one it holds, its levels allowing, comes before the next load (the owner, 2026-12-20: "they should
    // prioritize upgrading their tools, especially if they are still using level 1 stuff"; Mid bots chopped with bronze axes at 41):
    // from its bank, else bought with what it may spend down to its last 100 coins, the best it can afford. Null: none better within reach.
    const upgradeTool = method => {
        const budget = Math.max(poss.coins?.spendable ?? 0, (poss.coins?.carried ?? 0) + (poss.coins?.banked ?? 0) - Math.min(100, poss.coins?.emergency ?? 0));
        for (const group of method.tools) {
            const { order, kind } = toolOrder(world, group);
            const held = kind ? order.findIndex(n => atHand(poss, n)) : -1;
            if (held <= 0) continue;
            const better = order.slice(0, held), why = "upgrades its " + order[held] + " for " + skill;
            const inBank = rules.bank ? better.find(n => banked(poss, n)) : null;
            if (inBank) return { do: "withdraw", from: "bank", items: [inBank], forMethod: skill, upgrade: true, why };
            for (const n of better.filter(n => !failed(n) || !failed(n, "ge"))) {
                if (shopValue(world, n) > budget) continue; // an unknown price is the shop's to judge (a refusal is remembered: failed)
                const step = orShop(toolStep({ tool: n, id: world.itemId(n), forMethod: skill, poss, rules: routesLeft(rules, n, failed), acquire, persona, obtain, places, now, here }), n, skill);
                if (step && (step.do === "fetch" || step.via === "shop" || (step.via === "ge" && (step.price ?? 0) <= budget))) return { ...step, upgrade: true, why };
            }
        }
        return null;
    };
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    // Gathering to earn the coins for a tool it cannot otherwise get (forCoins): it sells every load, never burns, fletches or smiths it.
    if (forCoins) {
        const method = known ? methodFor(world, skill, level, poss) : null;
        if (!method || !rules.trains(skill) || missingTool(world, method, poss)) return { do: "idle", why: "cannot earn coins by " + skill };
        if (full && items.length) return { do: "sell", items, keepers: [], general: true, why: "earns coins" };
    }
    if (!known) return { do: "idle", why: "no gathering activity called " + skill };
    if (attacked && rules.fleeWhenAttacked) return { do: "flee", why: rules.mode + "/" + rules.build };
    if (!rules.trains(skill)) return { do: "idle", why: "a " + rules.build + " build does not train " + skill };
    // A haul (life.haul, haulAfter): this skill's target reached, or its Exchange offer still out, decides the whole batch at once.
    const keepFn = keep ?? Account.keeps({ world, levels, rules, persona });
    const mine = haul && String(haul.key).startsWith(skill + ":") && hauls(rules) ? haul : null;
    if (mine && (mine.phase === "selling" || haulTotal(mine, poss) >= mine.target)) return haulEnd(mine, poss, keepFn, rules);
    if (skill === "mining" && !forCoins) {
        // A miner who likes Smithing smelts its ore into bars and smiths them (Smithing.next), else goes on mining.
        const smith = Smithing.next({
            world, pin: focus === "smithing" ? pin : null, level: levels.smithing ?? 1, rules, persona, focus, here, places, now, free, questDone,
            count: n => poss.holds?.(n)?.carried ?? 0, banked: n => poss.holds?.(n)?.banked ?? 0, atHand: n => atHand(poss, n),
            getTool: name => getTool([name], "smithing") ?? { do: "idle", why: "no way found to obtain a " + name },
            // It can mine on (room in the bag and a pickaxe for a rock at its level): ore is then smelted by the batch.
            more: !full && free > 0 && (() => { const m = methodFor(world, skill, level, poss); return Boolean(m) && !missingTool(world, m, poss); })(),
        });
        if (smith) return smith;
        // A pinned smithing method with nothing to smith or smelt: mine the ore for it (the pin names no rock).
        if (focus === "smithing") pin = null;
    }
    // A pinned Firemaking or Fletching method names logs or a product, not a tree: chop the lowest tree at its level whose logs that method
    // uses (live probe 2026-12-18: "no woodcutting method called Achey tree logs"). Unknown, it stays as named and reads as gone below.
    // The product a pinned Fletching method names (javelin shafts), cut rather than the best its level allows.
    const fletchPin = pin && focus === "fletching" ? pin : null;
    if (pin && (focus === "firemaking" || focus === "fletching")) {
        const logs = new Set((world.methods?.(focus, 99) ?? []).filter(m => lower(m.name) === lower(pin)).flatMap(m => (m.inputs ?? []).map(i => lower(i.name))).filter(n => / logs$|^logs$/.test(n)));
        const trees = gatherMethods(world, skill).filter(m => m.products.some(p => logs.has(lower(p)))).sort((a, b) => a.min - b.min);
        pin = (trees.find(m => m.min <= level) ?? trees[0])?.name ?? pin;
    }
    // Chopping to train Firemaking or Fletching: the tinderbox or knife first, while the bag has room for it (seen live: a bot
    // filled its bag with logs, had no room to buy a tinderbox, banked the logs and chopped again).
    if (skill === "woodcutting" && (focus === "firemaking" || focus === "fletching")) {
        const tool = focus === "firemaking" ? TINDERBOX : KNIFE;
        if (!atHand(poss, tool)) {
            if (rules.bank && banked(poss, tool)) return { do: "withdraw", from: "bank", items: [tool], forMethod: focus };
            const get = getTool([tool], focus);
            if (get) return get;
        }
    }
    // Trained for Firemaking or Fletching with logs in the bag but no axe to chop more: use the logs it has before fetching an axe (live
    // probe 2026-12-18: 26 Achey logs and a tinderbox, and it went to earn coins for an axe). With an axe it fills the bag first.
    const focused = focus === "firemaking" || focus === "fletching";
    const cannotChop = focused && items.length && !full && Boolean(missingTool(world, gatherMethods(world, skill, level)[0] ?? { tools: [] }, poss));
    // `enough`: the logs it carries already cover what another method needs (one log, 15 javelin shafts): use them now.
    if ((full || cannotChop || enough) && items.length && skill === "woodcutting") {
        // Burn the logs it may light where it stands, with a tinderbox it holds or gets first (bank, spawn or shop, like any tool).
        const fm = levels.firemaking ?? 1, fl = levels.fletching ?? 1;
        const burnableHere = items.filter(name => burnable(world, fm).some(l => lower(l.name) === lower(name)));
        // Only what the logs it carries can make: an oak shield takes two oak logs, and the game's menu leaves it out with one (live
        // 2026-12-20: Fresh 1 and LpFish1 asked for a shield with a single log left, and the step threw every cycle).
        const logsOf = log => Math.max(poss.holds?.(log)?.carried ?? 0, items.filter(n => lower(n) === lower(log)).length);
        const cuttable = fletchable(world, fl).filter(f => items.some(n => lower(n) === lower(f.log)) && logsOf(f.log) >= f.count);
        const cut = (fletchPin && cuttable.find(f => lower(f.product) === lower(fletchPin))) || cuttable[0];
        // Chosen for its own sake (focus): it does that one; otherwise as it likes.
        const burn = burnableHere.length && (focus === "firemaking" ? rules.trains("firemaking", fm) : focus !== "fletching" && wantsToBurn({ rules, persona, level: fm }));
        const fletch = cut && (focus === "fletching" ? rules.trains("fletching", fl) : focus !== "firemaking" && keen("fletching", { rules, persona, level: fl }));
        // Both wanted: the one it likes more; equally liked, the skill it is lower in.
        const likes = k => persona?.likes?.[k] ?? 0;
        const preferFletch = fletch && (!burn || likes("fletching") > likes("firemaking") || (likes("fletching") === likes("firemaking") && fl <= fm));
        if (preferFletch) {
            if (atHand(poss, KNIFE)) return { do: "fletch", skill: "fletching", log: cut.log, product: cut.product, products: [cut.product], per: cut.count, why: "likes Fletching (" + rules.build + ")" };
            if (rules.bank && banked(poss, KNIFE)) return { do: "withdraw", from: "bank", items: [KNIFE], forMethod: "fletching" };
            const get = getTool([KNIFE], "fletching");
            if (get) return get;
            // Chosen for Fletching itself: without a knife it earns the coins for one (the plugin's fallback), not bank its logs.
            if (focus === "fletching") return { do: "idle", why: "no way found to obtain a " + KNIFE };
        }
        if (burn) {
            if (atHand(poss, TINDERBOX)) return { do: "burn", skill: "firemaking", logs: burnableHere, why: "likes Firemaking (" + rules.build + ")" };
            if (rules.bank && banked(poss, TINDERBOX)) return { do: "withdraw", from: "bank", items: [TINDERBOX], forMethod: "firemaking" };
            const get = getTool([TINDERBOX], "firemaking");
            if (get) return get;
            if (focus === "firemaking") return { do: "idle", why: "no way found to obtain a " + TINDERBOX };
        }
    }
    // Bird's nests it picked up go to the bank with every load, never sold or dropped: opened later for seeds and rings, or crushed for
    // Herblore (owner, 2026-12-20). With no bank they stay in the bag.
    const nestsHeld = rules.bank ? [...(poss?.carried?.keys?.() ?? [])].filter(n => NEST.test(n)) : [];
    // On a haul: every full load is banked until the target is reached (the batch is decided then, not load by load).
    if (full && items.length && mine && items.some(n => mine.products.some(p => lower(p) === lower(n))))
        return { do: "bank", items: [...items, ...nestsHeld], keepers: [], why: "haul: " + haulTotal(mine, poss) + "/" + mine.target + " " + mine.products[0] };
    if (full && items.length) {
        // Logs and ore: a thrifty or wealth-minded main sells them at a general store; everyone else keeps them (for Firemaking, Smithing).
        let how = rules.whenFull === "bank" && !rules.bank ? "sell" : rules.whenFull;
        if (how === "drop") how = rules.bank ? "bank" : "sell";
        // What a skill it is keen on uses, or a quest needs, is kept, not sold (Account.keeps): essence for a keen runecrafter, ore for a smith.
        const split = Account.splitFull(items, how, keep ?? Account.keeps({ world, levels, rules, persona }), rules);
        if (split.how === "keep") return { do: "idle", keep: true, why: split.why };
        if (nestsHeld.length && split.how === "bank") return { do: "bank", items: [...split.items, ...nestsHeld], keepers: [], why: rules.mode + "/" + rules.build + "; banks its bird's nests too" };
        // A seller banks its nests first; the logs are sold on the next step.
        if (nestsHeld.length) return { do: "bank", items: nestsHeld, keepers: [], why: "banks its bird's nests (to open or crush later)" };
        return { do: split.how, items: split.items, keepers: [], general: split.how === "sell", why: rules.mode + "/" + rules.build + (split.why ? "; " + split.why : "") };
    }
    // A pinned method (an objective's exact method, Registry key part) is that one or nothing: never another tree or rock in its place.
    if (pin) {
        const exact = gatherMethods(world, skill).find(m => lower(m.name) === lower(pin));
        if (!exact) return { do: "idle", gone: true, why: "no " + skill + " method called " + pin + " in the catalogue any more" };
        if (exact.min > level) return { do: "idle", blocked: "level", why: "needs " + skill + " " + exact.min + " for " + pin };
        const owed = (exact.quests ?? []).filter(q => !questDone(q));
        if (owed.length) return { do: "idle", blocked: "quest", quests: owed, why: "needs " + owed.join(", ") + " for " + pin };
    }
    const method = pin ? gatherMethods(world, skill, level).find(m => lower(m.name) === lower(pin)) : methodFor(world, skill, level, poss, { ...(forCoins ? {} : { focus, levels }), here, places, now, questDone });
    if (!method) return { do: "idle", why: "no " + skill + " place known within reach at level " + level };
    const tool = missingTool(world, method, poss);
    const up = !tool && !forCoins ? upgradeTool(method) : null;
    if (up) return up;
    if (!tool) {
        // Banking its loads (a haul, or a habit of banking): the bankers matter to where it chops.
        const banks = rules.bank && (hauls(rules) || rules.whenFull === "bank") ? (world.npcsOffering?.("bank", here) ?? []).slice(0, 8) : [];
        const area = placeFor(world, method, here, places, now, questDone, Infinity, { banks, combat });
        if (!area) return { do: "idle", why: "no " + method.target.join(" or ") + " known that it may use" };
        // The same rocks can give another method's product (Rune Essence gives pure essence at Mining 30 on a members world, live playtest
        // 2026-12-20: a bag of pure essence counted as nothing gathered): every product of the methods worked on these rocks counts.
        const same = gatherMethods(world, skill).filter(m => m.target.length === method.target.length && m.target.every(t => method.target.some(u => lower(u) === lower(t))));
        const products = [...new Set([...method.products, ...same.flatMap(m => m.products)])];
        // Logs are burnt or fletched where they are cut (above): the tinderbox and the knife stay in the bag with the axe, or the bag check
        // before the trip banks them and the next step takes them out again (seen live: Mid 4 banked and withdrew its Tinderbox in turn).
        const using = skill === "woodcutting" ? [...method.tools.flat(), TINDERBOX, KNIFE] : undefined;
        return { do: "gather", skill, method: method.name, key: skill + ":gather:" + lower(method.name), target: area.name, targets: method.target, option: method.option, products, tools: method.tools.flat(), ...(using ? { using } : {}), ...(method.wear ? { wear: method.wear } : {}), area: { name: area.name, x: area.x, y: area.y, z: area.z }, k: area.k, ...(method.watch ? { watch: method.watch } : {}), ...(method.via ? { via: method.via } : {}) };
    }
    if (rules.bank && tool.inBank) return { do: "withdraw", from: "bank", items: [tool.inBank], forMethod: skill };
    return getTool(tool.group, skill) ?? { do: "idle", why: "no way found to obtain a " + tool.group[0] };
}

/**
 * A short mining trip for something asked of it (a quest's ore or clay): the nearest rock that gives it, which it has not found useless
 * lately, at its level, for about `minutes`, then it looks again. `ore`: the ore's name or its first word ("clay", "iron"). Null when it
 * lacks the level or knows no such rock.
 */
function mineFor({ world, ore, level = 1, here, places = {}, now = 0, minutes = 2, why = null }) {
    const want = lower(ore);
    const method = gatherMethods(world, "mining").find(m => m.products.some(p => lower(p) === want || lower(p).split(" ")[0] === want));
    if (!method || method.min > level) return null;
    const area = placeFor(world, method, here, places, now);
    if (!area) return null;
    return { do: "gather", skill: "mining", method: method.name, target: area.name, targets: method.target, option: method.option, products: method.products, tools: method.tools.flat(),
        area: { name: area.name, x: area.x, y: area.y, z: area.z }, k: area.k, sessionMinutes: minutes, errand: true, ...(why ? { why } : {}) };
}

/**
 * Which activity a character takes up when nobody asks: the gathering skill it likes most among those its build allows; with no
 * strong liking, fishing (the first loop, so existing characters keep doing what they did). A recent give-up moves it to the next.
 */
function choose({ persona = {}, policy = null, abandoned = () => null, activities = ["fishing"] }) {
    // The skills it takes up when nobody asks are the ones it gathers by (Registry capabilities gather and fish), in the registry's order.
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    // Combat is one of the choices for a build that fights, taken up only by a character who likes it (nobody fights by default).
    const options = [...activities, "combat"].filter(s => (s === "combat" ? rules.combat : rules.trains(s)) && !abandoned(s));
    const liked = options.filter(s => (persona.likes?.[s] ?? 0) > 0);
    const notDisliked = options.filter(s => s !== "combat" && (persona.likes?.[s] ?? 0) >= 0);
    return liked[0] ?? (notDisliked.includes("fishing") ? "fishing" : notDisliked[0] ?? options[0] ?? "fishing");
}

/**
 * Why it does what it does: every activity its account allows is weighed by this character's own reasons, and the best is chosen,
 * with the reasons kept for the log. Pure and deterministic (same character, same memories: same choice).
 *   likes and dislikes; its aspiration (wealth: activities that earn; maxing: its weakest skill; specialist: its favourite);
 *   competence (it keeps succeeding, or keeps failing, at it); temperament (a competitive or bold character wants to fight; a
 *   persistent one carries on with what it did last, a restless one changes); combat memory (every monster it knows is too hard).
 * `levels` by lower-case skill, `stats` the note's per-activity tally, `monstersHard` true when every monster it fought is too hard,
 * `last` the activity of its last session.
 */
function motives({ activities = ["fishing"], persona = {}, policy = null, abandoned = () => null, levels = {}, stats = {}, monstersHard = false, last = null }) {
    const rules = policy ?? Account.policy({ persona, build: Account.buildFor(persona) });
    const all = [...activities, "combat"];
    const allowed = all.filter(s => (s === "combat" ? rules.combat : rules.trains(s)));
    let options = allowed.filter(s => !abandoned(s));
    // Everything it may do was given up lately: it tries again rather than stand idle (the one given up on is still scored lower).
    const retry = !options.length && allowed.length > 0;
    if (retry) options = allowed;
    if (!options.length) return { activity: "fishing", why: ["nothing else its account allows (" + all.map(s => s + (s === "combat" ? ":" + Boolean(rules.combat) : ":" + rules.trains(s))).join(" ") + ")"], scores: {} };
    const t = name => persona[name] ?? 50;
    const earns = { fishing: 1.5, woodcutting: 1.5, mining: 1.5 };
    const level = s => s === "combat" ? Math.max(levels.attack ?? 1, levels.strength ?? 1, levels.defence ?? 1) : levels[s] ?? 1;
    const weakest = options.reduce((a, b) => (level(b) < level(a) ? b : a));
    const rowsFor = s => Object.entries(stats).filter(([k]) => k === s || k.startsWith(s + ":") || (s === "fishing" && k.startsWith("fish:")) || (s === "combat" && k === "fight")).map(([, r]) => r);
    const scored = options.map(s => {
        const why = [];
        let score = s === "combat" ? 0 : 1;
        const like = persona.likes?.[s] ?? 0;
        if (like > 0) { score += 3; why.push("likes " + s); } else if (like < 0) { score -= 4; why.push("dislikes " + s); }
        if (persona.aspiration === "wealth" && earns[s]) { score += earns[s]; why.push("it earns money"); }
        if (persona.aspiration === "maxing" && s === weakest) { score += 2; why.push("its weakest skill"); }
        if (persona.aspiration === "specialist" && like > 0) { score += 1; why.push("its favourite"); }
        if (s === "combat" && t("competitiveness") >= 70) { score += 1.5; why.push("wants to prove itself"); }
        if (s === "combat" && t("risk") >= 70) { score += 1; why.push("not afraid of a fight"); }
        if (s === "combat" && monstersHard) { score -= 2; why.push("every monster it knows beats it"); }
        const rows = rowsFor(s), tries = rows.reduce((a, r) => a + r.attempts, 0), wins = rows.reduce((a, r) => a + r.success + r.progress, 0);
        if (tries >= 3 && wins / tries >= 0.7) { score += 1; why.push("good at it (" + wins + "/" + tries + ")"); }
        if (tries >= 3 && wins / tries < 0.3) { score -= 1.5; why.push("keeps failing (" + wins + "/" + tries + ")"); }
        if (last === s && t("persistence") >= 60) { score += 1; why.push("carries on with what it started"); }
        if (last === s && (persona.patience ?? 50) < 30) { score -= 1; why.push("wants a change"); }
        return { s, score: Math.round(score * 10) / 10, why };
    });
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    const why = best.why.length ? best.why : ["nothing pulls it elsewhere"];
    return { activity: best.s, why: retry ? ["gave up on everything lately; tries again", ...why] : why, scores: Object.fromEntries(scored.map(x => [x.s, x.score])), excluded: allowed.filter(s => abandoned(s)) };
}

// Produce anyone may pick with no tool and sell (a skiller's first coins). An onion is worth 3 (a general store pays about 1); cabbages
// and potatoes are worth 1 and pay nothing (TSPS ShopManager: value x buy rate, rounded down). F2P fields from the Wiki (Onion: Fred's
// farm north-west of Lumbridge, 12; Rimmington, 15; fields regrow in 50 ticks). Where they are: the map read first (sdk.objectSites),
// else these field centres, approximate and confirmed on arrival by what is in view (a field not found is remembered).
const PRODUCE = [{ item: "Onion", target: "Onion", option: "Pick", fields: [{ name: "Fred's farm", x: 3188, y: 3266, z: 0 }, { name: "Rimmington", x: 2950, y: 3252, z: 0 }] }];
function produceStep({ here, places = {}, now = 0, sites = null }) {
    for (const p of PRODUCE) {
        const seen = (sites?.[p.item] ?? []).map(s => ({ name: p.target, x: s.x, y: s.y, z: s.z ?? 0 }));
        const fields = (seen.length ? seen : p.fields).map(f => ({ ...f, k: Places.key("produce", f.x >> 3, f.y >> 3, p.item), d: here ? Math.abs(f.x - here.x) + Math.abs(f.y - here.y) : 0 }))
            .filter(f => !Places.avoid(places, f.k, now)).sort((a, b) => Places.rank(places, a.k, now) - Places.rank(places, b.k, now) || a.d - b.d);
        if (fields[0]) return { do: "produce", item: p.item, target: p.target, option: p.option, at: { x: fields[0].x, y: fields[0].y, z: fields[0].z }, k: fields[0].k, products: [p.item], from: seen.length ? "map" : "wiki" };
    }
    return { do: "idle", why: "no field it may pick known" };
}


// Where to light a fire: the nearest tile, within FIRE_SEARCH tiles, that the client sees free of a fire, an object or a bank floor
// (sdk.fireTileClear), as a player looks for an empty patch of ground instead of trying the occupied one. Its own tile first; then
// ring by ring, east and west before north and south (a line of fires runs west, and the game steps the player west after each).
const FIRE_SEARCH = 4;
function fireSpot(here, clear, { skip = () => false, radius = FIRE_SEARCH } = {}) {
    if (!here) return null;
    const z = here.z ?? 0;
    for (let r = 0; r <= radius; r += 1) {
        const ring = [];
        for (let dx = -r; dx <= r; dx += 1) for (let dy = -r; dy <= r; dy += 1) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            ring.push({ x: here.x + dx, y: here.y + dy, z, cost: Math.abs(dy) * 2 + Math.abs(dx) });
        }
        ring.sort((a, b) => a.cost - b.cost);
        for (const t of ring) if (!skip(t) && clear(t)) return { x: t.x, y: t.y, z };
    }
    return null;
}

/**
 * Who would catch it stealing now (read.skillMethods `at.watch`, the game's own rule in Stalls.Thieving caughtStealing): a guard or an
 * owner it can see in the client scene (`npcs`: read.getNearbyNpcs), alive, within `radius`, with a clear line to it (`clear(from, to)`:
 * read.projectileClear). Anyone standing on its own tile hides it from the guards, and on a `safeUnderOwner` stall (the baker's) the
 * owner on its tile does not count. A guard busy with someone else is not looking. Null when nobody watches.
 * Live probes 2026-12-19: Keldagrim's Bakery stall and Ardougne's Baker's stall, stolen from in plain view, a guard attacked every time.
 * `margin` tiles past the radius count for guards too: the game checks when the theft lands, a tick or so after the click, and a guard
 * on patrol walks a tile a tick (live probe 2026-12-20: Ardougne's Silk stall, a guard 4 tiles off with a clear line attacked on the
 * steal; the probe bot had been caught on its first theft). Owners stand behind their stalls: only the radius.
 */
function watcherOf(watch, npcs, me, clear = () => true, margin = 0) {
    if (!watch || !me) return null;
    const guards = new Set((watch.guards ?? []).map(lower)), owners = new Set((watch.owners ?? []).map(lower));
    const alive = n => (n.hitpoints ?? 1) > 0 && (n.z ?? me.z ?? 0) === (me.z ?? 0);
    const onMe = n => n.x === me.x && n.y === me.y;
    const near = (n, extra = 0) => Math.max(Math.abs(n.x - me.x), Math.abs(n.y - me.y)) <= (watch.radius ?? 5) + extra;
    const sees = (n, extra = 0) => near(n, extra) && clear({ x: n.x, y: n.y, z: n.z ?? me.z ?? 0 }, me);
    const hidden = npcs.some(n => alive(n) && onMe(n));
    const busy = n => n.interactingIndex != null && n.interactingIndex >= 0 && n.interactingIndex !== me.index;
    const guard = hidden ? null : npcs.find(n => alive(n) && guards.has(lower(n.name)) && !onMe(n) && !busy(n) && sees(n, Math.max(0, margin)));
    return guard ?? npcs.find(n => alive(n) && owners.has(lower(n.name)) && !(watch.safeUnderOwner && onMe(n)) && sees(n)) ?? null;
}

/** A tile round the stall (its loc's own tile and up to two wide) that nobody sees (`watcherAt(tile)`), the nearest to where it stands; null when every one is watched. */
function quietSide({ stall, me, watcherAt, blocked = () => false }) {
    if (!stall || !me) return null;
    const out = [];
    for (let x = stall.x - 1; x <= stall.x + 2; x++) for (let y = stall.y - 1; y <= stall.y + 2; y++) out.push({ x, y, z: me.z ?? 0 });
    const far = t => Math.max(Math.abs(t.x - me.x), Math.abs(t.y - me.y));
    return out.filter(t => far(t) > 0 && !(t.x === stall.x && t.y === stall.y) && !blocked(t)).sort((a, b) => far(a) - far(b)).find(t => !watcherAt(t)) ?? null;
}

/**
 * Beside a stall until nobody sees it, as a thief waits: `watcher(margin)` (watcherOf), a wide berth (`margin`) for the first
 * 30 ticks, then the game's own radius for up to `most`: a square full of guards (Ardougne) is never empty for seven tiles round
 * (method check 2026-12-24: nine stalls, "watched: Guard", nothing stolen). Null when the way is clear, else who still looks.
 */
async function untilUnseen({ watcher, wait, stop = () => false, margin = 0, berth = 30, most = 150 }) {
    let waited = 0, w = watcher(Math.max(1, margin));
    while (w && waited < most && !stop()) { await wait(2); waited += 2; w = watcher(waited < berth ? Math.max(1, margin) : 0); }
    return w ?? null;
}

/**
 * Inside a place only an NPC's teleport reaches (the Rune Essence mine: its rocks in view, read.skillMethods `at.via`), anything but
 * working those rocks starts with leaving by its portal: no path leaves it (live playtest 2026-12-20: a full bag of pure essence, a
 * sell step tried from inside the mine every cycle until the run ended). `nearby`: the locs in view. A leave step, or null.
 */
function leaveFirst(world, step, nearby = []) {
    const seen = new Set(nearby.map(o => lower(o.name)));
    const inside = skills(world).flatMap(s => gatherMethods(world, s)).find(m => m.via && m.target.some(t => seen.has(lower(t))));
    if (!inside || !seen.has("portal")) return null; // rune essence lies under Lunar Isle too, in a mine with stairs (seen live)
    if (step?.do === "gather" && step.via && (step.targets ?? []).some(t => inside.target.some(u => lower(u) === lower(t)))) return null;
    return { do: "leave", via: "portal", from: inside.name, why: "inside the " + inside.name + " mine: out by its portal first" + (step?.do ? " (then " + step.do + ")" : "") };
}

/**
 * Hauls: a gatherer that may bank and trade on the Exchange sets itself a target (600 yew logs), banks every load until it has them, and
 * then decides the batch once: kept (a skill it is keen on uses them, a quest needs them: Account.keeps), stored (one who keeps its
 * output, whenFull "bank"), or sold on the Grand Exchange a little under the quote. The session timer still ends a session; the haul
 * lives in the life note and is resumed the next time it chooses that gathering. Others (no bank, no Exchange) handle each load.
 */
const hauls = rules => Boolean(rules?.bank) && Boolean(rules?.exchange);
/** How many it gathers before deciding: loads of 27 (the bag less its tool), 2 for the impatient up to 22 (594) for the most patient. */
function haulTarget(persona = {}) {
    return 27 * Math.max(2, Math.min(22, Math.round(2 + (persona.patience ?? 50) / 5)));
}
/** What it holds of a haul's products: bag, bank and worn (Possessions), a player's own bank tab. */
const holding = (products, poss) => products.reduce((n, p) => n + (poss?.holds?.(p)?.total ?? (poss?.has?.(p) ? 1 : 0)), 0);
/** What of a haul's products is in the bag now. */
const carrying = (products, poss) => products.reduce((n, p) => n + (poss?.holds?.(p)?.carried ?? 0), 0);
/** What it has gathered on this haul: what went into the bag (`gathered`, counted step by step, plus the bag since), "270 more", not
 * "270 in all". Not what it holds less what it held: a bank not yet seen at the start counts as empty (live playtest 2026-12-20, a
 * restart before banking began a haul from 28, and the first look in a bank of 460 yews met the target). A haul saved before keeps `from`. */
function haulTotal(haul, poss) {
    if (haul.gathered !== undefined) return haul.gathered + Math.max(0, carrying(haul.products, poss) - (haul.bag ?? 0));
    return Math.max(0, holding(haul.products, poss) - (haul.from ?? 0));
}
/** The haul after a step while it gathers: what the bag gained is counted; a bank or a drop only lowers the bag. */
function counted(haul, poss) {
    if (!poss || haul.phase !== "gather" || haul.gathered === undefined) return haul;
    const bag = carrying(haul.products, poss);
    return { ...haul, gathered: haul.gathered + Math.max(0, bag - (haul.bag ?? bag)), bag };
}
/** The batch decided: a GE sale, or done (kept, stored). */
function haulEnd(haul, poss, keep, rules) {
    const held = haul.products.filter(p => (poss?.holds?.(p)?.total ?? 0) > 0);
    const total = haulTotal(haul, poss);
    const sell = held.filter(p => !keep?.(p));
    if (haul.phase === "selling") return { do: "ge-sell", items: sell.length ? sell : held, haul: haul.key, why: "collects its Exchange offer for " + (held[0] ?? haul.products[0]) };
    if (!sell.length) return { do: "haul-done", outcome: "keep", haul: haul.key, why: "hauled " + total + " " + (held[0] ?? haul.products[0]) + ": keeps them (" + (keep?.(held[0]) ?? "kept") + ")" };
    if (rules.whenFull === "bank") return { do: "haul-done", outcome: "store", haul: haul.key, why: "hauled " + total + " " + sell[0] + ": stores them for later" };
    return { do: "ge-sell", items: sell, haul: haul.key, why: "hauled " + total + " " + sell[0] + ": sells them on the Grand Exchange" };
}
/**
 * The life note's haul after a step: a gather step for a method starts one (or keeps the one under way); a sale that finished or a
 * decided batch ends it; an offer still out keeps it, phase "selling"; three sales that came to nothing give it up (back to load by load).
 */
function haulAfter(haul, step, result = {}, { persona = {}, rules = null, now = Date.now(), poss = null } = {}) {
    if (!step) return haul ?? null;
    if (step.do === "gather" && step.key && hauls(rules)) {
        if (haul?.key === step.key) return counted({ ...haul, products: [...new Set([...haul.products, ...(step.products ?? [])])] }, poss);
        return { key: step.key, products: [...(step.products ?? [])], target: haulTarget(persona), phase: "gather", since: now, gathered: 0, bag: carrying(step.products ?? [], poss) };
    }
    if (step.do === "haul-done" && haul?.key === step.haul) return null; // kept, stored, or banked into its stock for a selling trip
    if (step.do === "ge-sell" && !step.stockTrip && haul?.key != null && haul.key === step.haul) {
        if (result.pending) return { ...haul, phase: "selling" };
        if ((result.sold ?? 0) > 0) return null;
        const tries = (haul.tries ?? 0) + 1;
        return tries >= 3 ? null : { ...haul, tries };
    }
    return haul ? counted(haul, poss) : null;
}

// A bird's nest that falls out of the tree (TSPS ClueNests.Woodcutting: "A bird's nest falls out of the tree.", left on the ground at
// its feet; seed, ring and egg nests, a clue nest, a scroll box) is picked up, as a player does: with a full bag one of its logs is dropped
// for it, a nest being worth more than a log. Nothing else on the ground is its business here.
const NEST = /^(bird nest|clue nest|scroll box)/i;
/** `{ take, drop }`: the nests in view to pick up (nearest first, up to three) and, with a full bag, the product to drop for the first. */
function nests(ground = [], inventory = [], products = [], here = null) {
    const d = i => (here ? Math.max(Math.abs(i.x - here.x), Math.abs(i.y - here.y)) : 0);
    const take = ground.filter(i => NEST.test(String(i?.name ?? ""))).sort((a, b) => d(a) - d(b)).slice(0, 3);
    const full = inventory.length >= 28;
    const drop = take.length && full ? inventory.find(i => products.some(p => String(p).toLowerCase() === String(i?.name ?? "").toLowerCase()))?.name ?? null : null;
    return { take: full && !drop ? [] : take, drop };
}

// Resolve one visible, usable target. Fishing spots with identical menus can use different tools.
const plain = s => lower(s).replace(/[-\s]+/g, " ");
/** The option as this thing's own menu writes it ("Steal from" for the row's "Steal-from"), or null when it has none. */
const labelOf = (o, option) => (o?.options ?? o?.actions ?? []).find(v => v && plain(v) === plain(option)) ?? null;
function usableTarget(sdk, pattern, option, npc, tool = null) {
    const me = sdk.client.read.self(), origin = sdk.client.read.location(me);
    const list = npc ? sdk.client.read.getNearbyNpcs({ radius: 15 }) : sdk.client.read.getNearbyLocs({ radius: 15 });
    const candidates = list.filter(o => pattern.test(o.name ?? "") && (o.z ?? 0) === (origin.z ?? 0) && labelOf(o, option))
        .sort((a, b) => a.distance - b.distance).slice(0, 8);
    if (!npc) return candidates.find(o => sdk.client.queries.canReachObject(me, o)) ?? null;
    if (!candidates.length) return null;
    const handles = new Map(sdk.client.read.npcsNear(me, 16).map(h => [sdk.client.read.index(h), h]));
    return candidates.find(o => {
        const h = handles.get(o.index);
        return h != null && (!tool || sdk.client.queries.fishingOption(h, tool) > 0) && sdk.client.queries.canReachEntity(me, h);
    }) ?? null;
}

/** How many looks four ticks apart it gives a spot with nothing to take: a diary's own tree is the only one there is, felled by everybody. */
const patience = step => step?.diary ? 30 : 5;

module.exports = { labelOf, toWear, untilUnseen, quietSide, patience, usableTarget, NEST, nests, haulTarget, haulTotal, haulEnd, haulAfter, hauls, leaveFirst, watcherOf, shopFor, placeFor, fireSpot, FIRE_SEARCH, mineFor, PRODUCE, produceStep, feeds, skills, motives, TINDERBOX, KNIFE, gatherMethods, burnable, fletchable, next, choose, methodFor, isProduct, wantsToBurn };
