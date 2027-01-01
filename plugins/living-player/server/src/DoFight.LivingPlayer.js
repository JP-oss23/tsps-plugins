"use strict";

// Steps with a target: a Slayer task, a fight, a spell cast on something.
const Places = require("./Places.LivingPlayer");
const Fighting = require("./Fighting.LivingPlayer");
const Activity = require("./Activity.LivingPlayer");
const { bagItems, coinsHeld } = require("./Bag.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const World = require("./World.LivingPlayer");
const Production = require("./Production.LivingPlayer");
const { lastSerial } = require("./Reaching.LivingPlayer");
const { sizeOf } = require("./Options.LivingPlayer");
const { nearestBank, WILD } = require("./Nearest.LivingPlayer");

/** `step.do === "slayer-assign"` */
async function doSlayerAssign(during) {
    const { now, result, step, sdk, watchScene, actions, walkMs, walkTile } = during;
    // A Slayer master's Assignment (Slayer): walk to them, ask, read the dialogue through; judged by the task the overlay then shows.
    result.walk = await walkTile(step.at, 4, walkMs(step.at));
    const esc = n => String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp("^(" + step.names.map(esc).join("|") + ")$", "i");
    const before = sdk.client.read.getSlayerTask?.() ?? null;
    let asked = await actions.interactNpc(re, "Assignment", { timeoutTicks: 30 });
    // A master who offers no Assignment option on this form: talk, and pick the assignment in the dialogue.
    if (!asked?.success) asked = await actions.interactNpc(re, "Talk-to", { timeoutTicks: 30 });
    result.asked = asked?.success ? "ok" : String(asked?.message ?? "failed").slice(0, 60);
    // What the master said: a refusal names the levels asked for, kept in its memory (Slayer.mastersAfter).
    result.heard = [];
    result.lines = await watchScene(30, 6, ["i need another assignment", "assignment", "task", "yes"], result.heard);
    const after = sdk.client.read.getSlayerTask?.() ?? null;
    result.slayerTask = after?.task ? after.remaining + " " + after.task + " (" + (after.master ?? step.master) + ")" : null;
    result.newTask = Boolean(after?.task) && (after.task !== before?.task || after.remaining !== before?.remaining || after.master !== before?.master);
    during.places = Places.note(during.places, Places.key("slayer", step.at.x, step.at.y, step.master.toLowerCase()), result.newTask, now);
}

/** `step.do === "fight"` */
async function doFight(during) {
    const { step, result, now, walkMs, walkTile, sdk, plan, world, actions, poss, helperNeeds, persona, policy, guidePrice, economy,
        approach, openBarrier, lvAll, edible, goal, chose, retaliateOn, maxHp, routeFailed, attacked } = during;
    // Walk to the monsters, then fight one at a time: attack the nearest that nobody else is fighting, wait for the fight to end,
    // pick up the loot it values, bury bones when it trains Prayer, eat below `eatBelow` of its hitpoints and leave below `leaveBelow`.
    const departure = Fighting.departure(sdk, step);
    if (departure.restock && !attacked) return { ...result, restock: departure.restock };
    result.walk = departure.walk ? await walkTile(step.area, 6, walkMs(step.area)) : "ok";
    if (!departure.walk) result.heldPosition = true;
    // No way there (a Shantay pass on the way from the Ruins of Unkah, Mid 8 2026-12-20, picking desert monster after desert
    // monster): the item bought or the place gated, as for gathering, and this cluster set aside; no fight from where it stands.
    await routeFailed(step.area, result.walk);
    if (result.cutOff && !result.fareAsked) during.places = Places.note(during.places, step.k, false, now);
    if (!result.cutOff) { const none = Places.noWay(during.places, result.walk, step.area, sdk.client.read.location(sdk.client.read.self()), now); if (none) { during.places = Places.note(none.places, step.k, false, now); result.cutOff = none.cut; } }
    const hp = () => { const p = sdk.client.read.getPlayer?.() ?? {}; return (p.hitpoints ?? maxHp) / maxHp; };
    retaliateOn();
    // Melee: the combat-tab button for the skill it trains (Fighting.meleeStyle), clicked when another is selected.
    if (step.style !== "magic" && step.style !== "ranged") {
        const lvOf = s => sdk.client.read.getSkills().find(k => String(k.name).toLowerCase() === s)?.level ?? 1;
        const focus = /^skills\/(attack|strength|defence)$/.exec(chose?.key ?? "")?.[1] ?? /^(attack|strength|defence) \d+/.exec(goal?.milestone ?? "")?.[1] ?? null;
        const pickStyle = Fighting.meleeStyle({ levels: { attack: lvOf("attack"), strength: lvOf("strength"), defence: lvOf("defence") }, focus, trains: s => policy.trains?.(s) !== false });
        const current = (() => { try { return sdk.client.queries.getCombatStyle?.()?.slot ?? null; } catch { return null; } })();
        if (pickStyle && current !== pickStyle.slot) { try { sdk.client.write.setCombatStyle(pickStyle.slot); await sdk.client.actions.waitForTicks(1); } catch { } }
        if (pickStyle) result.melee = pickStyle.skill;
    }
    const combatXp = () => sdk.client.read.getSkills().filter(s => /^(attack|strength|defence|hitpoints|ranged|magic)$/i.test(s.name)).reduce((t, s) => t + (s.experience ?? 0), 0);
    // Magic (Styles): autocast the kit's spell when it wields a staff (the combat tab's selector), else cast it by hand at each
    // target, as a player without a staff does. Ranged or melee: autocast off, so the bow or weapon fights.
    const me = (() => { try { return sdk.client.read.self(); } catch { return null; } })();
    const autocasting = () => { try { return sdk.client.read.autocastSpell?.(me) ?? null; } catch { return null; } };
    let byHand = false;
    if (step.style === "magic" && step.spell) {
        const staff = (() => { try { return sdk.client.queries.staffEquipped?.(me) === true; } catch { return false; } })();
        if (staff && autocasting() !== step.spell) await actions.setAutocast?.(step.spell);
        byHand = autocasting() !== step.spell;
        result.magic = step.spell + (byHand ? " by hand" : " autocast");
    } else if (autocasting()) await actions.setAutocast?.(null);
    if (step.style === "ranged") result.ranged = (sdk.client.read.getEquipmentItem?.(3)?.name ?? "?") + (step.ammo ? " + " + step.ammo : "");
    const strike = async target => {
        if (byHand && !Fighting.attackable(sdk, [target], true)) return { success: false, reason: "cant_reach", target };
        return byHand ? actions.castSpell(target, step.spell, { timeoutTicks: 15 }) : actions.attack(target, { timeoutTicks: 15 });
    };
    const targetRe = Activity.exactly(step.target);
    // Outcomes from what the client sees: the target's health bar (its hitpoints in the scene), its disappearance, our own health.
    // A kill counts only when the target's bar reached zero, or it vanished right after its bar was nearly empty; XP alone is not a kill.
    const foodCount = () => bagItems(sdk).filter(edible).length;
    const food0 = foodCount();
    let kills = 0, probable = 0, misses = 0, damage = 0, unfinished = 0, gainedXp = 0, futile = 0;
    const failedAt = new Set();
    let intruded = 0;
    const walkedTo = new Set();
    const looked = new Set();
    let searched = 0, letOut = 0, moves = 0;
    const dodge = {};
    result.fight = [];
    for (let round = 0; round < step.kills && misses < 4 && !result.left && !result.cutOff; round++) {
        if (step.eatBelow && hp() < step.eatBelow) await actions.eatFood(Fighting.FOOD);
        if (hp() < step.leaveBelow) { result.left = "health low (" + Math.round(hp() * 100) + "%)" + (step.eatBelow ? "" : ", no food"); break; }
        const xp = combatXp();
        // Something else attacking it (a giant rat at the frogs; the owner, 2026-12-20): it turns on that first when it can beat it,
        // eating as in any fight, and leaves when it cannot (Danger.intruder), instead of walking after frogs while it is bitten.
        const other = intruded < 6 ? Danger.intruder({ attackers: Danger.threats({ npcs: sdk.client.read.getNearbyNpcs?.({ radius: 10 }) ?? [], me: sdk.client.read.getPlayer?.() ?? {} }), isTarget: n => targetRe.test(n.name ?? ""),
            level: Fighting.combatLevel(lvAll), hp: hp(), rules: policy, persona, food: foodCount() }) : null;
        if (other?.do === "flee") { result.left = "attacked by " + (other.npc.name ?? "something") + " (level " + (other.npc.combatLevel ?? "?") + ") it cannot beat"; break; }
        if (other) {
            intruded += 1;
            (result.intruders ??= []).push(other.npc.name ?? "?");
            const hit = await strike(other.npc).catch(() => null);
            const alive = () => (sdk.client.read.getNearbyNpcs?.({ radius: 12 }) ?? []).some(n => n.index === other.npc.index && (n.hitpoints ?? 1) > 0);
            for (let t = 0; hit?.success && t < 60 && alive() && hp() >= step.leaveBelow; t++) {
                if (step.eatBelow && hp() < step.eatBelow && foodCount()) await actions.eatFood(Fighting.FOOD).catch(() => null);
                await sdk.client.actions.waitForTicks(1);
            }
            round -= 1; continue;
        }
        // The nearest one in view that offers Attack, is not facing someone else (a player's fight) and has not failed this trip; a
        // failed attempt says nothing about the next chicken, so each failure is noted with what the client saw and the next is tried.
        const mine = sdk.client.read.getPlayer?.()?.index;
        const visible = () => (sdk.client.read.getNearbyNpcs?.({ radius: 15 }) ?? []).filter(n => targetRe.test(n.name ?? "") && (n.options ?? []).some(o => /^attack$/i.test(o)) && !failedAt.has(n.index)
            && (n.interactingIndex == null || n.interactingIndex === -1 || n.interactingIndex === mine) && (n.hitpoints ?? 1) > 0);
        const candidates = visible();
        // A boss kept in: let out at its gate, or waited for between two kills, a few times at most.
        if (!candidates.length && Fighting.PENNED[step.target.toLowerCase()] && letOut++ < step.kills) { if (await Fighting.letOut({ sdk, actions, name: step.target })) { round--; continue; } misses += 1; result.fight.push(step.target + " did not come"); continue; }
        const reachable = Fighting.attackable(sdk, candidates, byHand);
        if (!reachable && searched < 3) {
            const at = sdk.client.read.location(me);
            const blocked = candidates.find(n => !walkedTo.has(n.index) && (n.z ?? 0) === (at.z ?? 0));
            if (blocked) {
                walkedTo.add(blocked.index);
                const since = lastSerial(sdk);
                const moved = await approach(blocked);
                const ready = moved && Fighting.attackable(sdk, visible(), byHand);
                if (!Places.guildDenial(sdk.client.read.getChat?.({ limit: 10 }) ?? [], since)
                    && (ready || await openBarrier(blocked))) {
                    searched++; round--; continue; // Re-read NPCs and current style after movement.
                }
                failedAt.add(blocked.index);
            }
            const inView = () => Fighting.attackable(sdk, visible(), byHand) != null;
            let seen = false;
            for (let t = 0; t < 8 && !seen; t++) { await sdk.client.actions.waitForTicks(1); seen = inView(); }
            searched += 1;
            if (!seen) {
                const at = (() => { try { const l = sdk.client.read.location(sdk.client.read.self()); return { x: l.x, y: l.y, z: l.z ?? 0 }; } catch { return null; } })();
                looked.add(at ? Math.round(at.x / 8) + "," + Math.round(at.y / 8) : "");
                const next = at ? Fighting.nextSpot(World.clusters(sdk, "names", [String(step.target).toLowerCase()], at) ?? [], at, looked) : null;
                if (next) { looked.add(Math.round(next.x / 8) + "," + Math.round(next.y / 8)); result.fight.push("none here, on to " + next.x + "," + next.y); await walkTile(next, 4, walkMs(next)); }
            }
            round -= 1; continue;
        }
        const chosen = reachable;
        if (!chosen && !step.quest && !kills && moves < 2 && plan) {
            // Behind a fence or a door nobody here opens: where else they live, not the same ones three times more.
            const at = sdk.client.read.location(sdk.client.read.self()); looked.add(Math.round(at.x / 8) + "," + Math.round(at.y / 8));
            const on = await Fighting.moveOn({ clusters: World.clusters(sdk, "names", [String(step.target).toLowerCase()], at) ?? [], at, looked, plan, wild: world.wild });
            if (on) { moves += 1; searched = 0; looked.add(Math.round(on.x / 8) + "," + Math.round(on.y / 8)); result.fight.push("none it can reach, on to " + on.x + "," + on.y); await walkTile(on, 4, walkMs(on)); round -= 1; continue; }
        }
        if (!chosen) { misses += 1; result.fight.push("none it can reach"); await sdk.client.actions.waitForTicks(1); continue; }
        const since = lastSerial(sdk);
        const attacked = await strike(chosen);
        if (!attacked?.success) {
            misses += 1;
            const t = attacked?.target ?? chosen, p = sdk.client.read.getPlayer?.() ?? {};
            let route = null;
            if (t) { failedAt.add(t.index); try { route = (await plan?.(t.x, t.y, t.z ?? 0))?.result ?? null; } catch (error) { route = "threw"; } }
            const said = World.gameSays(sdk, 5).filter(m => (m.serial ?? 0) > since).map(m => m.text).join(" / ");
            result.attackFailures = [...(result.attackFailures ?? []), { reason: attacked?.reason ?? null, name: t?.name ?? null, at: t ? t.x + "," + t.y + "," + (t.z ?? 0) : null,
                d: t?.distance ?? null, facing: t?.interactingIndex ?? null, route, inCombat: Boolean(p.inCombat), said: said.slice(0, 80) || null }].slice(-4);
            result.fight.push(String(attacked?.message ?? "could not attack").slice(0, 60));
            // Seen live (2026-12-17): chickens one or two tiles away, a planned route, no game message: a pen fence between. Walk to
            // that chicken with the SDK's walk (the route planner opens the gates and doors on its way), then attack it again.
            if (t && route === "planned" && !walkedTo.has(t.index)) { walkedTo.add(t.index); if (await approach(t)) failedAt.delete(t.index); }
            await sdk.client.actions.waitForTicks(1); continue;
        }
        // Wait for the fight to end: not in combat for three ticks in a row, eating when low, at most a minute; watch the target's bar.
        const index = attacked.target?.index;
        const max = attacked.target?.maxHitpoints ?? null;
        let low = attacked.target?.hitpoints ?? max, gone = false, calm = 0;
        for (let t = 0; t < 100 && calm < 3; t++) {
            await sdk.client.actions.waitForTicks(1);
            const seen = index != null ? sdk.client.read.getNearbyNpc?.(index) : null;
            if (seen && (seen.id === attacked.target?.id)) low = Math.min(low ?? seen.hitpoints, seen.hitpoints); else if (index != null) gone = true;
            // Eating stops its attack (the game's rule; with Auto Retaliate off nothing starts it again): it clicks the target again,
            // as a player does after a bite (owner, 2026-12-20: "the bots stop attacking", LpAlkh 9481 ate its shrimps one by one while a
            // giant rat hit it, never hitting back).
            if (step.eatBelow && hp() < step.eatBelow) {
                await actions.eatFood(Fighting.FOOD);
                if (hp() >= step.leaveBelow && seen && (seen.hitpoints ?? 1) > 0) { await strike(seen); result.reattacked = (result.reattacked ?? 0) + 1; }
            }
            // Its big attack coming: out of the way, then the click again (Fighting.sidestep).
            if (seen && low !== 0 && await Fighting.sidestep({ sdk, seen, size: sizeOf(world, seen), state: dodge })) { result.dodged = dodge.dodged; if (hp() >= step.leaveBelow) await strike(seen); }
            if (hp() < step.leaveBelow) { result.left = "health low (" + Math.round(hp() * 100) + "%)"; break; }
            if (gone || low === 0) break;
            // By hand: a cast is one attack, so it casts again every five ticks while the target stands.
            if (byHand && t % 5 === 4 && seen) { if (!Fighting.attackable(sdk, [seen], true)) break; const again = await actions.castSpell(seen, step.spell, { timeoutTicks: 3 }); if (again?.success === false) { result.cast = String(again.message ?? "").slice(0, 60); break; } calm = 0; continue; }
            calm = sdk.client.read.getPlayer?.()?.inCombat ? 0 : calm + 1;
        }
        const outcome = Fighting.encounter({ max, low, gone, xp: combatXp() - xp, left: Boolean(result.left) });
        // A whole exchange with the target standing, its bar never down and no XP: its hits do nothing (the game zeroes them).
        if (!gone && !result.left && max != null && low === max && combatXp() === xp && !outcome.damage) futile += 1;
        damage += outcome.damage; gainedXp += Math.max(0, combatXp() - xp);
        if (outcome.confirmed) kills += 1; else if (outcome.probable) probable += 1; else if (outcome.damage > 0 || combatXp() > xp) unfinished += 1; else misses += 1;
        // A kill it is leaving after (health low) is still looted when nothing is fighting it any more (a cow does not chase).
        if (result.left && !(outcome.killed && !sdk.client.read.getPlayer?.()?.inCombat)) break;
        // The drop lands when the death animation ends, a few ticks after the health bar reads 0: wait for something new on the
        // ground before looking (seen live: a bot killed three cows for Druidic Ritual and looked at an empty ground each time).
        if (outcome.killed) {
            const key = i => i.name + "@" + i.x + "," + i.y, seen = new Set((sdk.client.read.getGroundItems?.({ radius: 3 }) ?? []).map(key));
            for (let t = 0; t < 8 && !(sdk.client.read.getGroundItems?.({ radius: 3 }) ?? []).some(i => !seen.has(key(i))); t++) await sdk.client.actions.waitForTicks(1);
        }
        // Loot within a few tiles: what it values, while there is room (coins stack).
        // What it picks up is its own decision (Fighting.wantsLoot: worth, use, quests, its personality); the reason is kept.
        result.looted = result.looted ?? [];
        // Its own arrows, where they fell (under and around the target): picked up, as a player does to keep training.
        if (step.ammo) for (const a of (sdk.client.read.getGroundItems?.({ radius: 8 }) ?? []).filter(i => String(i.name).toLowerCase() === step.ammo.toLowerCase()).slice(0, 3)) await actions.pickupItem(a, { timeoutTicks: 10 });
        const lootPrice = i => economy?.priceOf?.(i.id) ?? guidePrice(i.id);
        for (const item of Fighting.lootOrder(sdk.client.read.getGroundItems?.({ radius: 3 }) ?? [], { needs: [...(step.questNeeds ?? []), ...helperNeeds], price: lootPrice })) {
            const want = Fighting.wantsLoot(item.name, { rules: policy, persona, price: lootPrice(item), free: 28 - bagItems(sdk).length,
                wielded: sdk.client.read.getEquipmentItem?.(3)?.name ?? null, questNeeds: [...(step.questNeeds ?? []), ...helperNeeds], coins: (poss.coins.carried ?? 0) + (poss.coins.banked ?? 0) });
            if (!want.take) { if (result.looted.length < 12) result.looted.push("left " + item.name + ": " + want.why); continue; }
            const got = await actions.pickupItem(item, { timeoutTicks: 10 });
            if (result.looted.length < 12) result.looted.push((got?.success === false ? "missed " : "took ") + item.name + ": " + want.why);
        }
        if (step.bury) for (const bone of bagItems(sdk).filter(i => /^bones$/i.test(i.name))) { sdk.client.write.useItem(bone.slot, 1); await sdk.client.actions.waitForTicks(2); }
        if (bagItems(sdk).length >= 28 || result.left) break;
    }
    result.kills = kills;
    result.encounter = { monster: step.target, kills, probable, unfinished, damage, xp: gainedXp, futile, food: Math.max(0, food0 - foodCount()), retreated: Boolean(result.left), died: Boolean(sdk.client.read.getPlayer?.()?.hitpoints === 0) };
    if (result.left) {
        const safe = await nearestBank(world, plan, sdk.client.read.location(sdk.client.read.self()), { places: during.places, now, radius: 120, coins: coinsHeld(sdk) });
        if (safe) await walkTile(safe, 3, walkMs(safe));
        during.places = Places.note(during.places, step.k, false, now);
    }
    // Not one attack landed (out of reach, behind a fence, or others fighting them all): remember it, so the next step tries
    // another way (another monster, or another way to earn) rather than walk back to the same ones.
    else if (Fighting.unreachableFight({ kills, probable, unfinished, misses, rounds: step.kills })) { during.places = Places.note(during.places, step.k, false, now); result.unreachable = step.target; }
}

/** `step.do === "cast"` */
async function doCast(during) {
    const { result, sdk, step, casting, sessionEnd0, now, walkMs, walkTile, policy, myLevel, world, here } = during;
    // A spell from the spellbook, as a player clicks it: a teleport on itself (it lands far away), a combat spell on a weak monster
    // in view that nobody else fights, one cast at a time until the runes or the casts run out. Judged by Magic XP (Activity.verdict).
    const xpOf = () => sdk.client.read.getSkills().find(s => /^magic$/i.test(s.name))?.experience ?? 0;
    const xp0 = xpOf();
    const runesLeft = () => (step.runes ?? []).every(r => bagItems(sdk).filter(i => i.name === r.name).reduce((a, i) => a + (i.amount ?? i.count ?? 1), 0) >= r.count);
    result.casts = 0;
    if (step.teleport) {
        const from = sdk.client.read.getPlayer?.() ?? here;
        sdk.client.write.spellOnTarget(step.spell);
        for (let t = 0; t < 12 && !result.landed; t++) {
            await sdk.client.actions.waitForTicks(1);
            const sure = Production.sureOf(sdk.client.read.getDialog?.());
            if (sure) { sdk.client.actions.clickDialogByText(sure); continue; }
            const p = sdk.client.read.getPlayer?.() ?? {};
            if (p.x != null && Math.abs(p.x - from.x) + Math.abs(p.y - from.y) > 30) result.landed = { x: p.x, y: p.y, z: p.z ?? 0 };
        }
        if (result.landed) result.casts = 1;
    } else {
        const meIndex = sdk.client.read.getPlayer?.()?.index;
        // The nearest it can reach, not one it cast at for nothing: a man inside a Varrock shop is "I can't reach that!" (seen live:
        // a bot, three casts at the same man, no XP, every cycle).
        const castFailed = new Set();
        const pick = preferred => { const near = (sdk.client.read.getNearbyNpcs?.({ radius: 10 }) ?? [])
            .filter(n => (n.options ?? []).some(o => /^attack$/i.test(o)) && (n.hitpoints ?? 1) > 0 && !castFailed.has(n.index) && (n.interactingIndex == null || n.interactingIndex < 0 || n.interactingIndex === meIndex) && (n.combatLevel ?? 1) <= Math.max(5, myLevel) && (!step.targets || step.targets.includes(n.name)))
            .sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99)).slice(0, 12);
            const current = preferred && near.find(n => n.index === preferred.index && n.name === preferred.name && n.id === preferred.id);
            if (current && Fighting.attackable(sdk, [current], true)) return current;
            return Fighting.attackable(sdk, near, true); };
        let target = null, missed = 0;
        // None in view: walk to the nearest spawn of monsters it may cast at (the wiki's map, World.monstersUpTo), as a player goes
        // to the chickens or the goblins to train; not in the Wilderness (unless the account goes there), not where casting found none
        // lately, not where something attacked it (seen live: Fresh 3 cast Wind Strike four times at nothing by Lumbridge).
        {
            const at = World.surface(sdk.client.read.getPlayer?.() ?? here);
            const mine = step.targets && new Set((world.methods("combat") ?? []).filter(m => m.kind === "fight" && (m.combatLevel ?? 999) <= Math.max(5, myLevel)).map(m => m.name));
            const spots = pick() ? [] : ((step.targets ? world.npcsNamed(step.targets.filter(n => mine.has(n)), at) : world.monstersUpTo?.(at, Math.max(5, myLevel))) ?? [])
                .filter(a => (step.targets || a.distance <= 150) && (policy.wilderness || !WILD(sdk, a)) && !Places.avoid(during.places, Places.key("cast", a.x, a.y), now) && !Danger.dangerNear(during.places, a, Places, now));
            const found = await Production.toTarget({ spots, pick, wait: () => sdk.client.actions.waitForTicks(1), walk: s => walkTile({ x: s.x, y: s.y, z: s.z ?? 0 }, 4, walkMs(s)), none: s => { during.places = Places.note(during.places, Places.key("cast", s.x, s.y), false, now); } });
            if (found.spot) { result.walk = found.walk; result.spot = found.spot.x + "," + found.spot.y; }
        }
        for (let n = 0; n < step.casts && runesLeft() && Date.now() < sessionEnd0; n++) {
            target = pick(target);
            if (!target) { result.noTarget = true; break; }
            casting.target = target.index;
            const before = xpOf();
            sdk.client.write.spellOnNpc(target.index, step.spell);
            for (let t = 0; t < 10 && xpOf() === before; t++) await sdk.client.actions.waitForTicks(1);
            if (xpOf() > before) { result.casts += 1; missed = 0; } else { castFailed.add(target.index); target = null; if (++missed >= 3) { result.stuck = "no XP from 3 casts in a row"; break; } }
            await sdk.client.actions.waitForTicks(2);
        }
        result.target = target?.name ?? null;
    }
    result.magicXp = xpOf() - xp0;
}

module.exports = { doSlayerAssign, doFight, doCast };
