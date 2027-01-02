"use strict";

// One result vocabulary for every activity step, judged from what changed in the game, never from whether a click was sent.
// Pure: the plugin takes a snapshot before and after a step (inventory, coins, XP, where it stands) and asks for the verdict.

const { bagItems } = require("./Bag.LivingPlayer");
const STATUS = Object.freeze({
    SUCCESS: "SUCCESS", IN_PROGRESS: "IN_PROGRESS", MISSING_REQUIREMENTS: "MISSING_REQUIREMENTS", MISSING_SUPPLIES: "MISSING_SUPPLIES",
    UNAFFORDABLE: "UNAFFORDABLE", UNREACHABLE: "UNREACHABLE", UNSAFE: "UNSAFE", INTERRUPTED: "INTERRUPTED", UNSUPPORTED: "UNSUPPORTED", FAILED: "FAILED",
});

const lower = s => String(s ?? "").toLowerCase();
const Food = require("./Food.LivingPlayer");
const World = require("./World.LivingPlayer");

/** What a step can be judged by: item counts by name, coins, XP by skill, position. Built from client reads only. */
function snapshot({ inventory = [], skills = [], at = null, inCombat = false }) {
    const items = {};
    let coins = 0;
    for (const item of inventory) {
        const n = item.amount ?? item.count ?? 1;
        if (/^coins$/i.test(item.name)) coins += n;
        else items[lower(item.name)] = (items[lower(item.name)] ?? 0) + n;
    }
    const xp = {};
    for (const s of skills) xp[lower(s.name)] = s.experience ?? s.xp ?? 0;
    return { items, coins, xp, at, inCombat, free: 28 - inventory.length };
}

const count = (snap, re) => Object.entries(snap.items).filter(([name]) => re.test(name)).reduce((t, [, n]) => t + n, 0);
const named = names => new RegExp("^(" + names.map(n => lower(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")$");
/** One literal name (an item, an NPC, an object), whole and in any case: "Potion (3)" is that potion, never a pattern. */
const exactly = name => new RegExp("^" + String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
const LEG = 30; // tiles from where it set out: a leg of a journey, not a walk that is stuck
const walkFailed = r => typeof r?.walk === "string" && r.walk.startsWith("failed");

/**
 * The verdict for one step: `{ status, why, gained }`. `result` is what the plugin recorded (walk, open, messages);
 * the status comes from the before/after difference, so a click that changed nothing is never SUCCESS.
 */
function verdict(step, before, after, result = {}) {
    const gainedXp = Object.fromEntries(Object.entries(after.xp).map(([k, v]) => [k, v - (before.xp[k] ?? 0)]).filter(([, d]) => d > 0));
    const out = (status, why) => ({ status, why, gained: { coins: after.coins - before.coins, xp: gainedXp } });
    if (result.restock) return out(STATUS.MISSING_SUPPLIES, result.restock);
    // It died on the way: what the walk said next is about the respawn.
    if (result.died && walkFailed(result)) return out(STATUS.UNSAFE, "died on the way at " + result.died.x + "," + result.died.y + (result.killer?.name ? " (" + result.killer.name + (result.killer.level ? ", level " + result.killer.level : "") + ")" : ""));
    // A walk its time limit cut short well along: the next step goes on from here (seen live: Varrock to Ardougne takes over three
    // minutes, and every quest there was held as unreachable after six such legs).
    const moved = before.at && after.at ? Math.max(Math.abs(after.at.x - before.at.x), Math.abs(after.at.y - before.at.y)) : 0;
    if (walkFailed(result) && /timed out|ran out of time/i.test(result.walk) && moved >= LEG) return out(STATUS.IN_PROGRESS, "on the way: " + moved + " tiles so far");
    // A diary task the tab counted is done, whatever attacked it on the way out (live: a bot at Sarah's, the count rose 0 to 1).
    if (step?.diary && result?.diary?.counted) return out(STATUS.SUCCESS, "the diary counted " + step.diary);
    // A quest the journal now shows complete is done too (seen live: a bot finished Sheep Shearer, Crafting +150, as a monster
    // attacked it at Fred's).
    if (step?.quest && result?.questDone) return out(STATUS.SUCCESS, (result.quest ?? step.questName ?? "the quest") + " complete");
    // A cast at a monster is a fight: the monster hitting back is no interruption (seen live: Mage, +90 Magic XP at the Lumbridge
    // chickens, judged "attacked during cast").
    if (step?.do !== "flee" && step?.do !== "fight" && !(step?.do === "cast" && !step.teleport) && !before.inCombat && after.inCombat) return out(STATUS.INTERRUPTED, "attacked during " + step?.do);
    switch (step?.do) {
        case "fish": {
            const raw = { test: n => /^raw /.test(n) || mine.test(n) }, mine = named(step.catches?.length ? step.catches : ["raw shrimps"]);
            const own = step.spotTool || step.asked ? count(after, mine) - count(before, mine) : 0; // a method asked for: its own catch, by name
            if (!result.spot) return out(STATUS.UNREACHABLE, "no fishing spot known nearby");
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (!result.shown) return out(STATUS.MISSING_REQUIREMENTS, "no reachable spot for " + step.option + " and " + (step.tools ?? []).join(", "));
            const caught = count(after, raw) - count(before, raw);
            if (caught > 0 && after.free <= 0) return out(STATUS.SUCCESS, "caught " + caught + ", inventory full");
            if (caught > 0) return out(STATUS.IN_PROGRESS, own > 0 ? "got " + own + " " + step.catches.join(", ") + ", " + caught + " caught" : "caught " + caught);
            return out(STATUS.FAILED, "nothing caught");
        }
        case "gather": {
            const made = count(after, named(step.products ?? [])) - count(before, named(step.products ?? []));
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (made > 0 && after.free <= 0) return out(STATUS.SUCCESS, "got " + made + ", inventory full");
            if (made > 0) return out(STATUS.IN_PROGRESS, "got " + made);
            // It left for its safety (a Jail guard on the way from Draynor, seen live): unsafe, not a rock that gives nothing.
            if (/^left: /.test(String(result.gathered ?? ""))) return out(STATUS.UNSAFE, result.gathered);
            return out(STATUS.FAILED, "nothing gathered at " + (step.area?.name ?? "the area"));
        }
        case "fetch":
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            return count(after, named([step.item])) > count(before, named([step.item])) ? out(STATUS.SUCCESS, "got " + step.item) : out(STATUS.FAILED, "the spawn was empty");
        case "buy": {
            if (step.implemented === false) return out(STATUS.UNSUPPORTED, "Grand Exchange buying is disabled outside quests");
            if (result.ge?.reconciled && result.ge.got > 0) return out(STATUS.SUCCESS, "collected " + result.ge.got + " from an earlier offer");
            // What a shop showed comes first: "not stocked" with no coins on it is still not stocked, and is remembered as that.
            if (before.coins <= 0 && !result.shop) return out(STATUS.UNAFFORDABLE, "no coins");
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            const got = count(after, named([step.item])) - count(before, named([step.item]));
            if ((got > 0 || result.purchased > 0) && after.coins < before.coins) return out(STATUS.SUCCESS, "bought " + Math.max(got, result.purchased ?? 0) + " for " + (before.coins - after.coins));
            if (/afford|coins|price/i.test(result.shop ?? "")) return out(STATUS.UNAFFORDABLE, result.shop);
            return out(STATUS.FAILED, result.shop ?? "nothing bought");
        }
        case "sell": {
            const sold = count(before, named(step.items ?? [])) - count(after, named(step.items ?? []));
            if (sold > 0 && after.coins > before.coins) return out(STATUS.SUCCESS, "sold " + sold + " for " + (after.coins - before.coins));
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            return out(STATUS.FAILED, result.shop ?? "nothing sold");
        }
        case "leave":
            // Out of a teleport-only mine (Gathering.leaveFirst): judged by where it stands after the portal.
            return /^out at /.test(String(result.left ?? "")) ? out(STATUS.SUCCESS, "left by the portal, " + result.left) : out(STATUS.FAILED, result.left ?? "did not leave");
        case "ge-sell": {
            // A haul on the Exchange: coins that arrived, or an offer left out to fill (collected next time).
            if ((result.sold ?? 0) > 0 && after.coins > before.coins) return out(STATUS.SUCCESS, "sold " + result.sold + " on the Exchange for " + (after.coins - before.coins));
            if (result.pending) return out(STATUS.SUCCESS, "offered on the Exchange, waiting to fill");
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            return out(STATUS.FAILED, (result.offers ?? []).join("; ").slice(0, 120) || "nothing sold");
        }
        case "haul-done":
            return out(STATUS.SUCCESS, step.why ?? "haul decided");
        case "bank": {
            if (step.look) return result.bankSeen != null ? out(STATUS.SUCCESS, "looked in its bank (" + result.bankSeen + " items)") : walkFailed(result) || !result.bankAt ? out(STATUS.UNREACHABLE, result.walk ?? "no bank known nearby") : out(STATUS.FAILED, result.bank ?? "did not see the bank");
            const kept = count(before, named(step.items ?? [])) - count(after, named(step.items ?? []));
            if (kept > 0) return out(STATUS.SUCCESS, "banked " + kept);
            if (result.cashBanked > 0) return out(STATUS.SUCCESS, "banked " + result.cashBanked + " coins");
            if (walkFailed(result) || !result.bankAt) return out(STATUS.UNREACHABLE, result.walk ?? "no bank known nearby");
            return out(STATUS.FAILED, result.bank ?? "nothing banked");
        }
        case "withdraw": {
            if (step.from === "group storage") return out(STATUS.UNSUPPORTED, "group storage clicks are not in the SDK");
            const got = count(after, named(step.items ?? [step.item])) - count(before, named(step.items ?? [step.item]));
            if (got > 0 || result.withdrawn > 0) return out(STATUS.SUCCESS, "withdrew " + Math.max(got, result.withdrawn ?? 0));
            // Coins are counted apart from the items (snapshot): a withdrawal of coins is judged by the coins it carries (live
            // 2026-12-20: Mid 7 took 17405 coins out, judged FAILED "Coins: ok" 11 times in 18 steps).
            const coinsAsked = (step.items ?? [step.item]).some(n => /^coins$/i.test(String(n ?? "")));
            if (coinsAsked && after.coins > before.coins) return out(STATUS.SUCCESS, "withdrew " + (after.coins - before.coins) + " coins");
            if (walkFailed(result) || !result.bankAt) return out(STATUS.UNREACHABLE, result.walk ?? "no bank known nearby");
            // The look was the step (Helper.getFrom): it knows its bank now.
            if (step.look && [result.withdraw ?? []].flat().some(w => / in the bank$/.test(w))) return out(STATUS.SUCCESS, "looked in its bank: no " + (step.items ?? [step.item]).join(", "));
            return out(STATUS.FAILED, result.withdraw ?? "nothing withdrawn");
        }
        case "drop": {
            const dropped = count(before, named(step.items ?? [])) - count(after, named(step.items ?? []));
            return dropped > 0 ? out(STATUS.SUCCESS, "dropped " + dropped) : out(STATUS.FAILED, "nothing dropped");
        }
        case "cook": {
            const cooked = count(after, named(step.products ?? [])) - count(before, named(step.products ?? []));
            // Burnt food is dropped at the range, so the step reports how much burnt before it dropped it.
            const burnt = result.burnt ?? (count(after, /^burnt /) - count(before, /^burnt /));
            // Ranges it searched and why each was left out (LivingPlayer byRoute `dropped`): a toll it cannot pay, no route, a search cut short.
            if (!result.cookAt && result.rangeSearch?.dropped?.length) return out(STATUS.UNREACHABLE, "no range it can reach: " + result.rangeSearch.dropped.map(d => d.name + " " + d.x + "," + d.y + " " + d.why).join(", "));
            if (!result.cookAt) return out(STATUS.UNREACHABLE, "no range or fire known nearby");
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (cooked + burnt > 0 && gainedXp.cooking > 0) return out(STATUS.SUCCESS, "cooked " + cooked + ", burnt " + burnt);
            if (cooked + burnt > 0) return out(STATUS.IN_PROGRESS, "cooked " + cooked + ", burnt " + burnt + " (no XP seen yet)");
            return out(STATUS.FAILED, result.cook ?? "nothing cooked");
        }
        case "milk":
        case "pick":
        case "produce":
        case "shear":
        case "spin":
        case "mill":
        case "flour": {
            const got = count(after, named(step.products ?? [])) - count(before, named(step.products ?? []));
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (got > 0) return out(STATUS.SUCCESS, result.errand ?? "got " + (step.products ?? []).join(", "));
            return out(STATUS.FAILED, result.errand ?? "nothing got");
        }
        case "home":
            return result.home === "teleported" ? out(STATUS.SUCCESS, "teleported home") : out(STATUS.FAILED, result.home ?? "did not teleport");
        case "use-on-loc": {
            // An item used on a placed loc (Druidic Ritual's meat in the Cauldron of Thunder): judged by the product in the bag (live
            // 2026-12-18: this step had no verdict, so a walk that found no route was "UNSUPPORTED" and nothing fell back).
            const made = count(after, named(step.products ?? [])) - count(before, named(step.products ?? []));
            if (made > 0) return out(STATUS.SUCCESS, "made " + made + " " + (step.products ?? []).join(", "));
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            return out(STATUS.FAILED, result.used ?? "nothing made");
        }
        case "loc": {
            // A quest loc's options (The Restless Ghost): judged by what it brought (the skull) or the quest tab (the coffin finishes it).
            if (result.questDone) return out(STATUS.SUCCESS, (result.quest ?? "the quest") + " complete");
            const got = count(after, named(step.products ?? [])) - count(before, named(step.products ?? []));
            if (got > 0) return out(STATUS.SUCCESS, "got " + (step.products ?? []).join(", "));
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (result.clicked?.length) return out(STATUS.IN_PROGRESS, step.loc + ": " + result.clicked.join(" / "));
            return out(STATUS.FAILED, "no " + step.loc + " offering " + [step.option].flat().join(" or ") + " in view");
        }
        // A Quest Helper step (Helper.stepFor): progress is the helper's step moving on, as a player sees the panel change.
        case "qh-npc": case "qh-loc": case "qh-use": case "qh-take": case "qh-walk": case "qh-follow": case "qh-herd": case "qh-shoot": case "qh-swap":
        case "qh-combine": case "qh-item": case "qh-widget": case "qh-words": case "qh-watch": case "qh-emote": case "qh-sail":
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (result.questDone) return out(STATUS.SUCCESS, (step.questName ?? "the quest") + " complete");
            if (result.qhMoved) return out(STATUS.IN_PROGRESS, "Quest Helper moved on: " + String(result.qhNext ?? "").slice(0, 80));
            // A cutscene or crops to wait for: watched, and looked at again; Questing.WATCH_MOST bounds it.
            if (step.do === "qh-watch") return out(STATUS.IN_PROGRESS, "watches: " + String(step.helper?.text ?? "").slice(0, 80));
            if (step.do === "qh-swap" && !result.click?.success) return out(STATUS.IN_PROGRESS, "waits for another player: " + String(step.why ?? "").slice(0, 80));
            if (step.again === "hop" && result.hopped) return out(STATUS.IN_PROGRESS, "across again: " + String(step.why ?? "").slice(0, 80));
            if (step.again === "way" && result.jumped) return out(STATUS.IN_PROGRESS, "back in: " + String(step.why ?? "").slice(0, 80));
            if (result.learnt) return out(STATUS.IN_PROGRESS, "crosses the grid: " + result.learnt);
            if (result.led) return out(STATUS.IN_PROGRESS, "follows its talisman: " + result.led);
            // Bait laid ("Drop another bloated toad ... and wait for a chompy to come"): it went, whatever came to it.
            if (step.verb === "drop" && result.came && result.used?.length) return out(STATUS.IN_PROGRESS, "laid " + result.used.join(", ") + ": " + result.came);
            // Fed ("Feed Cyrisus 6 food"): the meal went in, and the guide moves on at the last of them.
            if (step.do === "qh-use" && step.kind === "npc" && /^feed\b/i.test(String(step.why ?? "")) && count(after, named([step.item])) < count(before, named([step.item]))) return out(STATUS.IN_PROGRESS, "fed them " + step.item);
            if (result.puzzling != null) return out(STATUS.IN_PROGRESS, "works at the puzzle, " + result.puzzling + " placed");
            // Part of it done ("kill 5 for intel"): experience came in.
            if (Object.values(gainedXp).some(x => x > 0)) return out(STATUS.IN_PROGRESS, "did some of it: " + String(step.helper?.text ?? step.do).slice(0, 80));
            // One of the things it is for ("Get 4 Valve wheels").
            { const got = Object.entries(after.items ?? {}).find(([n, c]) => c > (before.items?.[n] ?? 0))?.[0]; if (got) return out(STATUS.IN_PROGRESS, "got " + got + ": " + String(step.helper?.text ?? step.do).slice(0, 80)); }
            // Its foe in another's fight: it waits its turn (Life's bound on the same steps over again still holds).
            if (step.do === "qh-npc" && (result.qhTaken || /^someone else is fighting that/i.test(String(result.qhWhy ?? "")))) return out(STATUS.IN_PROGRESS, "waits its turn: " + String(step.helper?.text ?? step.do).slice(0, 80));
            // Handed over, one each talk (Lazim's sandstone): not what it ate, drank, cast or paid.
            if (step.do === "qh-npc" && !result.fought) { const gave = Object.entries(before.items ?? {}).find(([n, c]) => c > (after.items?.[n] ?? 0) && !Food.isFood(n) && !/^coins$|\brunes?$|\((?:[0-9])\)$|\b(?:arrow|bolt|dart)s?\b/i.test(n))?.[0]; if (gave) return out(STATUS.IN_PROGRESS, "handed over " + gave + ": " + String(step.helper?.text ?? step.do).slice(0, 80)); }
            // A lock picked by luck ("Keep trying until you succeed"): what broke on it was a try.
            if (/\bkeep trying\b/i.test(String(step.why ?? ""))) { const gone = Object.entries(before.items ?? {}).find(([n, c]) => c > (after.items?.[n] ?? 0))?.[0]; if (gone) return out(STATUS.IN_PROGRESS, "tries again: " + gone + " used"); }
            // A game played out, one of the four wins Robin's signature takes or not (Questing.playRunedraw).
            if (/^(?:won|lost) a game of /.test(result.click?.message ?? "")) return out(STATUS.IN_PROGRESS, result.click.message);
            // What it saw, so a stuck quest says why in the journal: the lines read, the menus answered (* the pick), the walk up, a ladder.
            return out(STATUS.FAILED, [(result.qhWhy ?? result.target ?? "the step did not move on") + " (" + String(step.helper?.text ?? step.do).slice(0, 60) + ")",
                result.lines ? result.lines + " lines" : null, result.said ? "last said: " + result.said : null, result.bought ? "bought: " + result.bought : null, result.noRoom ? "no room in the bag" : null, result.choices?.length ? "menus: " + result.choices.join(" / ").slice(0, 160) : null,
                result.approach ? "approach " + result.approach : null, result.climbed ? "climbed " + result.climbed : null].filter(Boolean).join("; "));
        // Its weapons and armour put away for a quest (Questing.disarmStep).
        case "qh-disarm":
            return result.disarmed ? out(STATUS.SUCCESS, "banked its weapons and armour") : walkFailed(result) ? out(STATUS.UNREACHABLE, result.walk) : out(STATUS.FAILED, result.bank ?? "still has weapons or armour");
        // An experience lamp or book: the skill the game took it for, and the XP or the lamp gone from the bag to show for it. A refusal is
        // never a success, whatever XP came in meanwhile.
        case "rub": {
            const used = count(before, named([step.item])) - count(after, named([step.item]));
            if (result.rewarded && (gainedXp[lower(result.rewarded)] > 0 || used > 0)) return out(STATUS.SUCCESS, "used its " + step.item + " for " + result.rewarded);
            return out(STATUS.FAILED, result.rewarded ? "no experience seen from its " + step.item : result.rub ?? "the reward was not taken");
        }
        // Waiting for a cooldown (Life.homeOrWait): going on as meant, however often; shouldStop bounds the whole wait.
        case "wait":
            return result.waited > 0 ? out(STATUS.IN_PROGRESS, step.why ?? "waited " + result.waited + " ticks") : out(STATUS.FAILED, "did not wait");
        // A Slayer master's Assignment (Slayer): a task the overlay shows that it did not have is the success.
        case "slayer-assign":
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (result.newTask) return out(STATUS.SUCCESS, "task: " + result.slayerTask);
            return out(STATUS.FAILED, "no task from " + step.master + " (" + (result.asked ?? "not asked") + ", " + (result.lines ?? 0) + " lines)");
        case "talk":
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (result.questDone) return out(STATUS.SUCCESS, (result.quest ?? "the quest") + " complete");
            if (result.said?.length) return out(STATUS.IN_PROGRESS, "talked to " + step.npc + ": " + result.said.join(" / "));
            if (result.lines > 0) return out(STATUS.IN_PROGRESS, "talked to " + step.npc + ": " + result.lines + " lines");
            if (result.watched > 0) return out(STATUS.IN_PROGRESS, "watched a scene: " + result.watched + " lines");
            return out(STATUS.FAILED, result.errand ?? "no dialogue");
        // A cutscene watched (Continue only): the quest it ends, or lines read, or the scene over, is progress; a scene that never speaks
        // again is not, so a stuck one is seen in the journal.
        case "watch":
            if (result.questDone) return out(STATUS.SUCCESS, (result.quest ?? step.questName ?? "the quest") + " complete");
            if (result.watched > 0 || result.sceneOver) return out(STATUS.IN_PROGRESS, "watched a scene: " + (result.watched ?? 0) + " lines" + (result.sceneOver ? ", back in the world" : ""));
            return out(STATUS.FAILED, "a scene with no line to continue");
        case "open-pouches":
            // Coin pouches opened from the bag (a pickpocket's): judged by how many it opened.
            return /^opened [1-9]/.test(String(result.pouches ?? "")) ? out(STATUS.SUCCESS, result.pouches) : out(STATUS.FAILED, result.pouches ?? "no pouch opened");
        case "leave-scene":
            return result.sceneOver ? out(STATUS.SUCCESS, "left the instance") : out(STATUS.FAILED, result.left ?? "still in the instance");
        case "fight": {
            const xp = ["attack", "strength", "defence", "hitpoints", "ranged", "magic"].reduce((t, k) => t + (gainedXp[k] ?? 0), 0);
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (result.left && !xp) return out(STATUS.UNSAFE, result.left);
            const e = result.encounter ?? {};
            const said = (result.kills ?? 0) + " " + (step.target ?? "") + " killed (seen die)" + (e.probable ? " + " + e.probable + " probable" : "") + ", " + xp + " combat XP" + (e.unfinished ? ", " + e.unfinished + " unfinished" : "") + (e.damage ? ", " + e.damage + " damage" : "") + (e.food ? ", ate " + e.food : "") + (result.left ? "; left: " + result.left : "");
            if (e.died) return out(STATUS.UNSAFE, "died; " + said);
            if (xp > 0 || (result.kills ?? 0) > 0) return out(result.left ? STATUS.INTERRUPTED : (result.kills ?? 0) > 0 ? STATUS.SUCCESS : STATUS.IN_PROGRESS, said);
            return out(STATUS.FAILED, result.fight ?? "no kill");
        }
        case "equip":
            return result.equipped ? out(STATUS.SUCCESS, "wields " + step.item) : out(STATUS.FAILED, result.equip ?? "could not wield " + step.item);
        case "smelt":
        case "smith": {
            const made = count(after, named(step.products ?? [])) - count(before, named(step.products ?? []));
            const where = step.do === "smelt" ? result.furnaceAt : result.anvilAt;
            if (!where) return out(STATUS.UNREACHABLE, "no " + (step.do === "smelt" ? "furnace" : "anvil") + " known nearby");
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (made > 0 && gainedXp.smithing > 0) return out(STATUS.SUCCESS, (step.do === "smelt" ? "smelted " : "smithed ") + made + " " + (step.products?.[0] ?? ""));
            if (made > 0) return out(STATUS.IN_PROGRESS, "made " + made + " (no XP seen yet)");
            return out(STATUS.FAILED, result[step.do] ?? "nothing made");
        }
        case "interact": {
            // By the skill's XP: a click that stuns or fails trains nothing, whatever the click returned.
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (gainedXp[step.skill] > 0) return out(result.left ? STATUS.INTERRUPTED : STATUS.SUCCESS, (result.interacted ?? 0) + " " + step.option + " on " + step.method);
            return out(STATUS.FAILED, (result.interact ?? []).join("; ") || "no XP from " + step.option);
        }
        case "farm": {
            // Farming XP (a harvest, a cleared patch), or a seed seen going into the patch: TSPS pays planting XP later (Farming.md).
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            // Raising a sapling (Farming.raiseStep): the next item of the chain in the bag is the progress; no XP comes until it is planted.
            if (step.action === "raise") return /^(filled|sowed|watered) /.test(String(result.raised ?? "")) ? out(STATUS.IN_PROGRESS, result.raised) : out(STATUS.FAILED, result.raised ?? "nothing raised");
            if (gainedXp.farming > 0 || result.planted) return out(STATUS.SUCCESS, (result.farmed ?? []).join(", ") || "farmed");
            if (result.waiting) return out(STATUS.IN_PROGRESS, "the patch is " + result.waiting);
            return out(STATUS.FAILED, (result.farmed ?? []).join("; ") || "nothing done at the patch");
        }
        case "construct": {
            // Construction (Construction.LivingPlayer): a house bought, out of the house, or Construction XP from pieces built.
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            const said = (result.construct ?? []).join("; ");
            if (step.action === "visit") return said ? out(STATUS.FAILED, said) : out(STATUS.SUCCESS, "home");
            if (step.action === "buy-house") return result.bought ? out(STATUS.SUCCESS, "bought a house") : out(STATUS.FAILED, said || "no house bought");
            if (step.action === "build-stairs") return result.stairsBuilt ? out(STATUS.SUCCESS, "built the way down: " + result.stairsBuilt) : out(STATUS.FAILED, said || "no " + step.method + " built");
            if (step.action === "build-room" || step.action === "dig") return result.roomBuilt ? out(STATUS.SUCCESS, "built a " + result.roomBuilt) : out(STATUS.FAILED, said || "no " + (step.room?.name ?? "room") + " built");
            if (step.action === "sawmill") return (result.planks ?? 0) > 0 ? out(STATUS.SUCCESS, result.planks + " " + step.plank + " from the sawmill") : out(STATUS.FAILED, said || "no planks made");
            if (step.action === "leave") return result.outOfHouse ? out(STATUS.SUCCESS, "left the house") : out(STATUS.FAILED, said || "still in the house");
            if (gainedXp.construction > 0 || (step.xp === 0 && result.built > 0)) return out(STATUS.SUCCESS, "built " + (result.built ?? 0) + " " + step.method + (said ? " (" + said + ")" : ""));
            if (result.noHouse) return out(STATUS.FAILED, "no house to build in");
            return out(STATUS.FAILED, said || "no Construction XP from " + step.method);
        }
        case "trap": {
            // By Hunter XP (Hunter.LivingPlayer): a trap laid or clicked that caught nothing trains nothing.
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (gainedXp.hunter > 0) return out(result.left ? STATUS.INTERRUPTED : STATUS.SUCCESS, (result.caught ?? 0) + " caught, " + (result.laid ?? 0) + " laid, " + step.method);
            return out(STATUS.FAILED, "no Hunter XP from " + (result.laid ?? 0) + " " + (step.tool ?? step.trap + " trap") + (result.laid === 1 ? "" : "s") + ((result.trap ?? []).length ? ": " + result.trap.join("; ") : ""));
        }
        case "book":
            if (result.bookNow === step.book) return out(STATUS.SUCCESS, "on the " + step.book + " spellbook");
            return walkFailed(result) ? out(STATUS.UNREACHABLE, result.walk) : out(STATUS.FAILED, "still on the " + (result.bookNow ?? "old") + " spellbook");
        case "spell":
        case "cast": {
            // By the Magic XP it gave (a splash gives XP too, as in game); a teleport also by where it landed.
            if ((gainedXp.magic ?? 0) > 0 || result.magicXp > 0) return out(STATUS.SUCCESS, "cast " + step.spell + " x" + (result.casts || 1) + (result.target ? " at a " + result.target : "") + (result.landed ? " to " + result.landed.x + "," + result.landed.y : ""));
            if (step.do === "spell" && walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (result.noTarget) return out(STATUS.UNREACHABLE, "no monster in view to cast " + step.spell + " at");
            return out(STATUS.FAILED, result.stuck ?? "the cast gave no Magic XP");
        }
        case "make": {
            // By what it did: the products came into the bag and the skill's XP rose; the click alone proves nothing.
            const made = count(after, named(step.products ?? [])) - count(before, named(step.products ?? []));
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            // A method with no product (bones buried): by what left the bag, with the skill's XP.
            if (!(step.products ?? []).length) {
                const used = count(before, named((step.inputs ?? []).map(i => i.name))) - count(after, named((step.inputs ?? []).map(i => i.name)));
                if (used > 0 && gainedXp[step.skill] > 0) return out(STATUS.SUCCESS, (step.option ?? "used") + " " + used + " " + step.method);
                return out(STATUS.FAILED, (result.make ?? []).join("; ") || "nothing used");
            }
            // A method that gives no XP (an unfinished potion, live probe 2026-12-18) is judged by its products alone.
            if (made > 0 && (gainedXp[step.skill] > 0 || step.xp === 0)) return out(STATUS.SUCCESS, "made " + made + " " + step.product);
            if (made > 0) return out(STATUS.IN_PROGRESS, "made " + made + " (no XP seen yet)");
            return out(STATUS.FAILED, (result.make ?? []).join("; ") || "nothing made");
        }
        case "fletch": {
            const used = count(before, named([step.log])) - count(after, named([step.log]));
            if (used > 0 && gainedXp.fletching > 0) return out(STATUS.SUCCESS, "cut " + used + " " + step.log + " into " + step.product);
            if (used > 0) return out(STATUS.IN_PROGRESS, "cut " + used + " " + step.log + " (no XP seen yet)");
            return out(STATUS.FAILED, result.fletch ?? "nothing cut");
        }
        case "burn": {
            const burnt = count(before, named(step.logs ?? [])) - count(after, named(step.logs ?? []));
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (burnt > 0 && gainedXp.firemaking > 0) return out(STATUS.SUCCESS, "burnt " + burnt + " logs");
            if (burnt > 0) return out(STATUS.IN_PROGRESS, "burnt " + burnt + " logs (no XP seen yet)");
            return out(STATUS.FAILED, result.burn ?? "nothing lit");
        }
        case "recover":
            if (step.from === "death") return result.left ? out(STATUS.SUCCESS, "left Death's Office") : out(STATUS.FAILED, "still in Death's Office");
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            // Its items back: the bag grew, coins came back, or the loot click reported what it took (live: a bot "looted 5" judged failed).
            return Object.values(after.items).reduce((a, b) => a + b, 0) > Object.values(before.items).reduce((a, b) => a + b, 0) || after.coins > before.coins || /^looted/.test(String(result.loot ?? ""))
                ? out(STATUS.SUCCESS, "took items back from the gravestone") : out(STATUS.FAILED, result.graveSeen ? (result.loot ?? "nothing taken") : "no gravestone found where it died");
        case "browse":
            // Counted by the diary tab, not by the shop opening: a browse the tab did not count is no success.
            if (result.diary?.counted) return out(STATUS.SUCCESS, "the diary counted " + (step.shop ?? "the shop"));
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if (!(result.keepers ?? []).length) return out(STATUS.MISSING_REQUIREMENTS, "no keeper of " + (step.shop ?? "the shop") + " on the map");
            return out(STATUS.FAILED, result.shop ?? "the shop did not open");
        case "lap": {
            // Laps of an Agility course: by the laps it finished and the Agility XP it gained.
            if (walkFailed(result)) return out(STATUS.UNREACHABLE, result.walk);
            if ((result.laps ?? 0) > 0 && gainedXp.agility > 0) return out(STATUS.SUCCESS, result.laps + " lap(s) of " + step.method);
            if (gainedXp.agility > 0) return out(STATUS.IN_PROGRESS, "no full lap yet" + ((result.lap ?? []).length ? ": " + result.lap.join("; ") : ""));
            if (result.walk === "ok" && result.lapMisses === 0 && !(result.lap ?? []).length) return out(STATUS.IN_PROGRESS, "at the course; no time left for a lap");
            return out(STATUS.FAILED, (result.lap ?? []).join("; ") || "no Agility XP");
        }
        case "flee":
            return after.inCombat ? out(STATUS.UNSAFE, "still under attack") : out(STATUS.SUCCESS, "got away");
        case "idle":
            return out(STATUS.MISSING_REQUIREMENTS, step.why ?? "nothing to do");
        default:
            return out(STATUS.UNSUPPORTED, "no verdict for " + (step?.do ?? "no step"));
    }
}

const SETTLED = new Set([STATUS.SUCCESS, STATUS.IN_PROGRESS]);

/**
 * Whether to keep going after a run of verdicts: stops on the same non-progress outcome `limit` times in a row
 * (a loop that is not getting anywhere), or on an outcome that no retry can fix now.
 */
/** One step for the history shouldStop reads: what it did, how it went, and what it gained (coins that left the bag are no gain). */
// Apply the same ceiling to existing notebook entries and new decisions.
const toolStop = why => /no way found to (?:obtain|get) (?:a )?(?:tool|.*(?:net|rod|axe|harpoon|bait|feather))|missing fishing (?:tool|supplies)/i.test(why ?? "");
function holdUntil(h) {
    // Older saves can carry an eight-hour penalty for a transient tool failure.
    if (!h?.until || h.at == null) return h?.until ?? 0;
    return Math.min(h.until, h.at + (toolStop(h.why) ? 5 : 60) * 60000);
}
function nextHold(old, reason, now) {
    if (holdUntil(old) > now) return old;
    const why = String(reason).slice(0, 100);
    const times = toolStop(why) ? 1 : old?.why === why && now - old.at < 2 * 3600000 ? Math.min(2, (old.times ?? 1) + 1) : 1;
    return { at: now, why, times, until: now + (toolStop(why) ? 5 : 30 * times) * 60000 };
}

function record(step, v, now = Date.now()) {
    const coins = v?.gained?.coins ?? 0, xp = Object.values(v?.gained?.xp ?? {}).reduce((a, b) => a + b, 0);
    return { do: step?.do ?? "none", status: v?.status, why: v?.why, coins, xp, gained: coins > 0 || xp > 0, quest: Boolean(step?.quest || step?.questName || step?.qh), preparing: step?.preparing ?? null, ...(step?.do === "equip" ? { puts: step.item ?? null } : {}), at: now };
}
// One errand (the same `preparing` label on every step) going on for PREP_MS and PREP_STEPS steps without the thing it prepares for:
// each step may earn XP (fish, cook, burn, fish again), the objective is never reached. Given up for now; it chooses again.
const PREP_MS = 20 * 60000, PREP_STEPS = 10;
function preparingForever(history) {
    const last = history.at(-1);
    if (!last?.preparing || last.at == null) return null;
    let i = history.length - 1;
    while (i > 0 && history[i - 1].preparing === last.preparing) i -= 1;
    const run = history.length - i;
    return run >= PREP_STEPS && last.at - history[i].at >= PREP_MS ? "preparation not finishing: " + last.preparing + " (" + run + " steps, " + Math.round((last.at - history[i].at) / 60000) + " minutes)" : null;
}
// The same two or three steps going round (six in all) with no XP and no more coins at the end than at the start: each step may look
// like success (coins withdrawn, coins banked; sold, bought again), the cycle gets nowhere.
function cycling(history) {
    const recent = history.slice(-6);
    if (recent.length < 6 || recent.some(h => h.coins == null)) return null;
    for (const period of [2, 3]) {
        const names = recent.slice(0, period).map(h => h.do);
        if (new Set(names).size !== period || !recent.every((h, i) => h.do === names[i % period])) continue;
        if (recent.some(h => h.xp > 0) || recent.reduce((n, h) => n + h.coins, 0) > 0) continue;
        // A quest moves by what is said, not by XP: its steps coming out differently each round are progress.
        if (recent.some((h, i) => h.quest && i >= period && h.why !== recent[i - period].why)) continue;
        // Dressing piece by piece (seen live: platelegs, a scimitar and an amulet bought and put on in turn, and combat was given up).
        const put = recent.filter(h => h.puts).map(h => String(h.puts).toLowerCase());
        if (put.length > 1 && new Set(put).size === put.length) continue;
        return "loop: " + names.slice(0, -1).join(", ") + " and " + names.at(-1) + " with nothing gained over the cycle";
    }
    return null;
}
// The longest cooldown it waits out is Home Teleport's 30 minutes (Wiki), at most a minute a step (Life.homeOrWait); more in a row than
// that is a wait that never ends.
const MOST_WAITS = 35;
/**
 * After a give-up (`givenUp` in a row, with no step that worked between): "hold" the activity and choose another (auto), do the step "again"
 * in the same run (questing on the plan's word: a new run asks Quest Helper under a new session, which forgets what it saw and heard), or
 * "end" the run.
 */
const GIVE_UPS = 3, QUEST_GIVE_UPS = 10;
function afterGiveUp({ activity, givenUp, doing }) {
    if (activity === "questing") return givenUp < QUEST_GIVE_UPS ? "again" : "end";
    return (!activity || activity === "auto") && givenUp < GIVE_UPS && doing ? "hold" : "end";
}
function shouldStop(history, limit = 3) {
    const last = history.at(-1);
    if (!last) return null;
    if (history.length >= MOST_WAITS && history.slice(-MOST_WAITS).every(h => h.do === "wait")) return "waited " + MOST_WAITS + " steps in a row (" + last.why + ")";
    const round = cycling(history) ?? preparingForever(history);
    if (round) return round;
    if ([STATUS.UNSUPPORTED, STATUS.MISSING_REQUIREMENTS].includes(last.status) && history.filter(h => h.do === last.do && h.status === last.status).length >= 2) return "stuck: " + last.do + " " + last.status + " (" + last.why + ")";
    // Two steps trading places with nothing gained (bank, withdraw, bank, withdraw): a loop that looks like success each time.
    const recent = history.slice(-6);
    if (recent.length === 6 && recent.some(h => h.coins == null) && recent.every(h => !h.gained) && new Set(recent.map(h => h.do)).size === 2 && recent.every((h, i) => i === 0 || h.do !== recent[i - 1].do)) return "loop: " + [...new Set(recent.map(h => h.do))].join(" and ") + " with nothing gained";
    const tail = history.slice(-limit);
    if (tail.length === limit && tail.every(h => !SETTLED.has(h.status) && h.do === last.do && h.status === last.status)) return "no progress: " + last.do + " " + last.status + " " + limit + " times (" + last.why + ")";
    return null;
}

/** Per-activity statistics kept in the note: attempts, outcomes, XP, coins, time. Bounded: one row per activity. */
function tally(stats = {}, step, v, ms, now) {
    const key = step?.do === "fish" ? "fish:" + step.method : step?.do === "gather" ? step.skill + ":" + step.method : step?.do ?? "none";
    const row = { attempts: 0, success: 0, progress: 0, failed: 0, xp: 0, coins: 0, ms: 0, ...(stats[key] ?? {}) };
    row.attempts += 1;
    if (v.status === STATUS.SUCCESS) row.success += 1;
    else if (v.status === STATUS.IN_PROGRESS) row.progress += 1;
    else row.failed += 1;
    row.xp += Object.values(v.gained.xp).reduce((a, b) => a + b, 0);
    row.coins += v.gained.coins;
    row.ms += ms;
    row.last = now;
    row.lastStatus = v.status;
    return { ...stats, [key]: row };
}

// The walk_to child walks with the SDK walk's own default, 500 ticks (five minutes), whatever the step allows (seen live:
// Mid 4, Tamsin and a bot ran out at exactly 300 s, a bot halfway from the Wilderness to the Gnome Stronghold).
const WALK_TO_TICKS = 500;
// A walk's budget in ticks: the step's time, never past the session's end, at least 50 ticks. A budget the child would cut short
// takes the SDK's walk with the whole budget instead (child: false).
function walkBudget(ms, leftMs) {
    const ticks = Math.max(50, Math.ceil(Math.min(ms, leftMs) / 600));
    return { ticks, child: ticks <= WALK_TO_TICKS };
}

/**
 * How long a walk may take: a minute, and 2 s a tile of straight-line distance, since roads bend and doors and stairs wait (seen live:
 * Lumbridge castle bank to Taverley Dungeon ran out at 1 s a tile, at Taverley's gate after 377 s). A dungeon is measured from the tile above
 * it (World.surface), the way in, when that is nearer than the raw tiles.
 */
function walkMs(from, to) {
    const above = Math.abs(World.surface(to).y - World.surface(from).y);
    return 60000 + 2000 * Math.max(Math.abs(to.x - from.x), Math.min(Math.abs(to.y - from.y), above));
}
/**
 * Which walk a trip takes: `{ child, teleports, ticks, from, to, distance }`. The walk_to child only on one floor and one side of the
 * ground (it ignores the floor, SDK row 9, and underground is floor 0 too), within its 500 ticks; anything else is the SDK's own walk,
 * whose planner takes stairs and ladders, with the step's whole budget. A trip of TELEPORT_TRIP tiles or more casts a teleport when it has
 * `runes` for one, except out of Death's Office (`office`) or to a tile it goes to whatever is there (`rush`: its grave).
 */
const TELEPORT_TRIP = 45;
function walkChoice({ at, to, ms, leftMs = Infinity, runes = false, rush = false, office = false }) {
    const budget = walkBudget(ms, leftMs), from = at?.z ?? 0, z = to.z ?? 0;
    const distance = at ? Math.max(Math.abs(to.x - at.x), Math.abs(to.y - at.y)) : 0;
    const teleports = distance >= TELEPORT_TRIP && Boolean(runes) && !rush && !office;
    const oneSide = World.underground(to) === World.underground(at ?? to);
    return { child: !teleports && from === z && oneSide && budget.child, teleports, ticks: budget.ticks, from, to: z, distance };
}

/**
 * What a decision knows that an operator asks about, for the journal line the panel reads (no extra reads: all of it is already in
 * hand): the objective and the errand it is on, the loadout, food against its targets, where recovery stands, what is on hold and
 * for how long, what was set aside, and how long since anything last went right. Empty parts are left out.
 */
function diagnostics({ step = {}, chose = {}, parents = [], inventory = [], wielded = null, foodWant = null, life = {}, now = Date.now(), isFood = n => !/^raw /i.test(n) && Food.isFood(n) } = {}) {
    const minutes = ms => Math.max(0, Math.round(ms / 60000));
    const real = inventory.filter(i => i && !i.noted);
    const count = test => real.filter(i => test(String(i.name ?? ""))).reduce((n, i) => n + (i.amount ?? 1), 0);
    const out = {
        objective: { activity: chose.activity ?? null, ...(chose.key ? { key: chose.key } : {}), ...(parents.length ? { parents } : {}), stage: step.preparing ? "preparing: " + step.preparing : step.do ?? "none" },
        loadout: { wielded, ...(step.needsWorn?.length ? { needs: step.needsWorn } : {}) },
        food: { cooked: count(isFood), raw: count(n => /^raw /i.test(n)), ...(foodWant != null ? { want: foodWant } : {}), ...(step.batch?.target ? { batch: step.batch.target } : {}) },
    };
    const recovery = {
        ...(life.stranded && now - life.stranded < 10 * 60000 ? { stranded: minutes(now - life.stranded) } : {}),
        ...((life.homeCooldown ?? 0) > now ? { homeCooldown: minutes(life.homeCooldown - now) } : {}),
        ...(life.sceneQuiet?.n ? { sceneQuiet: life.sceneQuiet.n } : {}),
    };
    if (Object.keys(recovery).length) out.recovery = recovery;
    const cooldowns = Object.entries(life.holds ?? {}).filter(([, h]) => holdUntil(h) > now).map(([what, h]) => ({ what, minutes: minutes(holdUntil(h) - now), why: h.why ?? null, times: h.times ?? 1 }));
    if (cooldowns.length) out.cooldowns = cooldowns.slice(0, 6);
    const aside = Object.entries(life.unaffordable ?? {}).map(([n, e]) => n + (e?.unreachable ? " (unreachable)" : " (unaffordable)"));
    if (aside.length) out.setAside = aside.slice(0, 8);
    const good = Object.values(life.stats ?? {}).filter(r => r?.last && (r.lastStatus === STATUS.SUCCESS || r.lastStatus === STATUS.IN_PROGRESS)).map(r => r.last);
    if (good.length) out.progressAgo = minutes(now - Math.max(...good));
    return out;
}

// Measure immediately around a transaction. Healing earlier in the cycle can hide a withdrawal.
async function received(sdk, name, transact) {
    const count = () => bagItems(sdk).reduce((n, i) => n + (lower(i.name) === lower(name) ? (i.amount ?? i.count ?? 1) : 0), 0);
    const before = count();
    const reply = await transact();
    if (reply?.success && count() <= before) await sdk.client.actions.waitForTicks(1);
    return { reply, gained: Math.max(0, count() - before) };
}

// Stop a third reversal only when the same item returned to its original count.
// Differing quantities, unnoting and ordinary deposit/withdraw trips remain legal.
function reversal(step, changes = []) {
    if (!["withdraw", "bank"].includes(step.do) || step.notes || changes.length < 2) return null;
    const [a, b] = changes.slice(-2);
    if (a.do !== step.do || b.do !== (step.do === "bank" ? "withdraw" : "bank") || a.notes || b.notes) return null;
    const names = step.items ?? [];
    if (!names.length || !names.every(name => {
        const key = lower(name);
        const delta = (a.after[key] ?? 0) - (a.before[key] ?? 0);
        return delta !== 0 && (a.after[key] ?? 0) === (b.before[key] ?? 0)
            && (b.after[key] ?? 0) === (a.before[key] ?? 0)
            && (step.amounts?.[name] ?? null) === (a.amounts?.[name] ?? null);
    })) return null;
    return "repeated bank transfer of " + names.join(", ");
}

// The items the last bank transfers took out (lower-case names): what it is getting ready with, so making room never puts them back
// (audit 2026-12-22: a Plank for Getting Ahead and Spiked boots for a fight were banked to make room right after they were taken out).
function justTaken(transfers = []) {
    const out = new Set();
    for (const t of transfers ?? []) {
        if (t?.do !== "withdraw") continue;
        for (const [name, after] of Object.entries(t.after ?? {})) if ((after ?? 0) > (t.before?.[name] ?? 0)) out.add(name);
    }
    return [...out];
}

module.exports = { exactly, walkMs, walkChoice, TELEPORT_TRIP, justTaken, toolStop, holdUntil, nextHold, reversal, received, STATUS, snapshot, verdict, record, diagnostics, shouldStop, afterGiveUp, tally, walkBudget, WALK_TO_TICKS };
