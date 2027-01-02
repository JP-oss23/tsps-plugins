"use strict";

// One run of a character: its account and persona, step after step until the run is over, and what it keeps of each.
const Objectives = require("./Objectives.LivingPlayer");
const Facts = require("./data/Facts.LivingPlayer");
const { bagItems } = require("./Bag.LivingPlayer");
const { observe } = require("./Observe.LivingPlayer");
const { possessions, remember } = require("./Possessions.LivingPlayer");
const Journal = require("./Journal.LivingPlayer");
const { notebook, store, mergeLife } = require("./Memory.LivingPlayer");
const Refusal = require("./Refusal.LivingPlayer");
const Danger = require("./Danger.LivingPlayer");
const Questing = require("./Questing.LivingPlayer");
const Exchange = require("./Exchange.LivingPlayer");
const Gathering = require("./Gathering.LivingPlayer");
const Helper = require("./Helper.LivingPlayer");
const Slayer = require("./Slayer.LivingPlayer");
const Life = require("./Life.LivingPlayer");
const Farming = require("./Farming.LivingPlayer");
const Construction = require("./Construction.LivingPlayer");
const World = require("./World.LivingPlayer");
const Places = require("./Places.LivingPlayer");
const Fighting = require("./Fighting.LivingPlayer");
const Activity = require("./Activity.LivingPlayer");
const Census = require("./Census.LivingPlayer");
const Settings = require("./Settings.LivingPlayer");
const Guide = require("./Guide.LivingPlayer");
const Routes = require("./Routes.LivingPlayer");
const Onboarding = require("./Onboarding.LivingPlayer");
const Persona = require("./Persona.LivingPlayer");
const { propose } = require("./Decide.LivingPlayer");
const Account = require("./Account.LivingPlayer");
const Agenda = require("./Agenda.LivingPlayer");
const { questCombatAfter, accountOf, playsMembers } = require("./Options.LivingPlayer");
const { openingDelay, turnToDecide, stepGap } = require("./Timing.LivingPlayer");
const { live } = require("./Live.LivingPlayer");
const { inDeathsOffice } = require("./Reaching.LivingPlayer");

// The diary tab's rows (259:2, one per diary, in the order the tab lists them: queries.diaryStates' order) open that diary's journal
// scroll (741: title 2, lines from 4, close 205), as TSPS Journal.AchievementDiaries writes it. The lines are sent before the scroll
// opens; the SDK keeps them (RSPSApp/tsps#8281). Varp 334 is the journal's line count: a shorter journal leaves the longer one's
// later lines in place, so the reader stops at the count, not at the first empty line.
// A journal that did not open leaves the text of the last one read in the widgets, so only an open one with this diary's title counts.
const DIARY_ROWS = (259 << 16) | 2, JOURNAL = 741, JOURNAL_LINES = 334, JOURNAL_CLOSE = 205;
async function readJournals(sdk) {
    const order = [...new Map((sdk.client.queries.diaryStates?.() ?? []).map(s => [s.diary, s.name])).values()];
    const done = [];
    for (const name of new Set(Objectives.DIARY_TASKS.map(r => r.diary))) {
        const slot = order.findIndex(n => Objectives.norm(n) === Objectives.norm(name));
        if (slot < 0) continue;
        sdk.client.write.clickComponentWithOption(DIARY_ROWS, 1, slot, -1);
        const shown = () => Boolean(sdk.client.read.isInterfaceOpen?.(JOURNAL)) && Objectives.norm(sdk.client.read.getWidgetText((JOURNAL << 16) | 2) ?? "").includes(Objectives.norm(name));
        await sdk.client.actions.waitForTicks(2);
        for (let t = 0; t < 4 && !shown(); t++) await sdk.client.actions.waitForTicks(1);
        const mine = shown(), lines = [];
        const count = mine ? Math.min(sdk.client.read.getVarp?.(JOURNAL_LINES) ?? 0, 396) : 0;
        for (let i = 0; i < count; i++) lines.push(sdk.client.read.getWidgetText((JOURNAL << 16) | (4 + i)) ?? "");
        if (sdk.client.read.isInterfaceOpen?.(JOURNAL)) { sdk.client.write.clickComponent((JOURNAL << 16) | JOURNAL_CLOSE, 1); await sdk.client.actions.waitForTicks(1); }
        if (mine) done.push(...Objectives.journalDone(lines, Objectives.DIARY_TASKS.filter(r => r.diary === name)));
    }
    return done;
}
// One bounded, non-moving child call: walk_to the tile the account already stands on.
async function probeChild(ctx) {
    const here = ctx.sdk.client.read.location(ctx.sdk.client.read.self());
    try {
        await ctx.runScript("walk_to", { tile: { x: here.x, y: here.y, z: here.z ?? 0 }, tolerance: 2 }, { forMs: 15000 });
        return { id: "walk_to", status: "ok" };
    } catch (error) {
        return { id: "walk_to", status: "failed", error: String(error?.message ?? error).slice(0, 120) };
    }
}
// One shared budget for the character's coins, then for each slot's buy and dream item the way it would get it, by thrift and patience.
function shop(levels, style, observation, persona) {
    const { combat, economy, knowledge } = Facts;
    const { slots: gear, budget } = combat.equip.shopping(levels, style, { owned: observation.owned, coins: observation.coins, priceOf: economy.priceOf });
    const coins = observation.coins;
    for (const entry of Object.values(gear)) {
        for (const key of ["buy", "dream"]) {
            const item = entry[key];
            if (!item) continue;
            const { route, reason } = economy.acquire.plan(item.id, item.name, { coins: key === "buy" ? item.price : coins, levels, persona, obtain: knowledge.route.obtain });
            item.how = route ? route.via + " (" + reason + ")" : reason;
        }
    }
    return { gear, budget };
}
function afterStep(sdk, life, step, v, account, persona, params, ms, seen = {}) {
    const fresh = observe(sdk), poss = possessions({ ...fresh, lastBank: life?.bank ?? null });
    // The quest tab as the client shows it: finished quests and quest points, kept in the note so the saves carry them.
    const questTab = (() => { try { return { done: (sdk.client.queries.questStates?.({ state: "complete" }) ?? []).map(q => q.name).filter(Boolean), qp: sdk.client.queries.questPoints?.() ?? null }; } catch { return null; } })();
    const { journal, prices } = Journal.record(life ?? {}, { step: step.step, result: step, verdict: v, levels: seen.levels, snaps: seen.snaps, stop: seen.stop, now: Date.now() });
    const wornNow = (sdk.client.read.getEquipment?.() ?? []).map(i => i?.name).filter(Boolean);
    // The old note goes under what this step learned: the journal and prices must not be put back to their old values.
    return mergeLife(life, {
        journal, prices,
        ambition: persona.aspiration, build: params.build && params.build !== "auto" ? params.build : life?.build ?? null,
        shared: step.sharedSnapshot ?? life?.shared ?? null, bank: step.bankSnapshot ?? remember(poss, sdk.client.queries.worldCycle?.()) ?? life?.bank ?? null,
        progress: step.progress ?? life?.progress ?? null,
        // What the game has refused it and what that needs: kept, so the planner works the need out (quest first, level, membership).
        learned: step.refusal && v?.status !== "SUCCESS" ? Refusal.remember(life?.learned, Refusal.learn(step.refusal, { step: step.step, catalogue: Facts.knowledge?.catalogue?.() ?? [], now: Date.now() })) : life?.learned ?? {},
        coinsSeen: fresh.coins, mode: account.modeConfirmed === false ? life?.mode ?? null : account.mode,
        history: account.change ? [...(life?.history ?? []), { ...account.change, at: Date.now() }].slice(-10) : life?.history ?? [],
        last: step.step?.do ?? null, places: step.places ?? life?.places ?? {}, noSpawn: undefined,
        lastAt: seen.at ?? life?.lastAt ?? null,
        questCombat: questCombatAfter(life?.questCombat, step),
        grave: Danger.graveAfter(life, step, Date.now()), door: Danger.doorAfter(life, step),
        wear: Danger.wearAfter(life, step, wornNow, Date.now()), wornLast: step.died || life?.wear ? life?.wornLast ?? null : wornNow, owed: Questing.owedAfter(step, v),
        // The offers it has out on the Exchange and since when (Exchange.rememberOffers): only an offer known to be old is ever taken down.
        offers: (() => { try { return Exchange.rememberOffers(life?.offers, sdk.client.read.getGEState?.(), Date.now()); } catch { return life?.offers ?? null; } })(),
        goal: step.goal ? { milestone: step.goal.milestone, session: step.goal.session, at: Date.now() } : life?.goal ?? null,
        // A batch cook's phase: fishing (banking raw loads) or cooking (taking them out a bag at a time).
        batch: step.step?.batch ?? life?.batch ?? null,
        // A gatherer's haul (Gathering.haulAfter): its target, then the batch kept, stored or sold on the Exchange.
        haul: Gathering.haulAfter(life?.haul ?? null, step.step, step, { persona, rules: account?.policy ?? null, now: Date.now(), poss }),
        // What it chose to do and when: kept for its session (see `kept` in live).
        chosen: step.chosen ?? life?.chosen ?? null,
        // What Quest Helper said its quests need (Questing.helperEntry), by quest key.
        questHelper: step.questHelper ?? life?.questHelper ?? {},
        // Where it last saw the NPC each Quest Helper follow step names, so after a logout it goes back there first (a player remembers).
        followSeen: Helper.followSeenAfter(life?.followSeen, step, Date.now()),
        // The Slayer masters it has asked: the levels a refusal named, who gave a task, who replaced another's (Slayer.mastersAfter).
        slayerMasters: Slayer.mastersAfter(life?.slayerMasters ?? {}, step.step, step),
        // Where each quest's last Quest Helper step was (Helper.helperAtAfter): a follow step looks there for its NPC.
        helperAt: Helper.helperAtAfter(life?.helperAt, step.step),
        // Each quest's outcomes and holds (Questing.questLogAfter): read after a fleet stops by scripts/living-quests.cjs.
        questLog: Questing.questLogAfter(life?.questLog ?? {}, step, v, Date.now(), Helper.PLAYS, questTab?.done ?? [], sdk.client.read.location(sdk.client.read.self())),
        questsDone: questTab?.done ?? life?.questsDone ?? [],
        // NPCs it learned never to shear (the Sheep Shearer Thing), by id: what it saw happen, kept.
        shunNpcs: step.shunNpcs ?? life?.shunNpcs ?? [],
        questPoints: questTab?.qp ?? life?.questPoints ?? null,
        bankLookAt: step.step?.look && !step.bankSnapshot ? Date.now() : life?.bankLookAt ?? null,
        // Quests it has begun, by catalogue key: an interrupted quest is resumed (Choices: "already started it") after a restart.
        questsStarted: step.step?.quest && Questing.QUESTS[step.step.quest]?.key ? { ...(life?.questsStarted ?? {}), [Questing.QUESTS[step.step.quest].key]: life?.questsStarted?.[Questing.QUESTS[step.step.quest].key] ?? Date.now() } : life?.questsStarted ?? {},
        // Shop prices it could not pay, by item (the price the open shop showed): forgotten once it buys the item.
        asks: Exchange.asksAfter(life?.asks, step.step, step.ge, Date.now()),
        unaffordable: { ...Life.unaffordableAfter(life?.unaffordable, step.step, step, Date.now(), v), ...Object.fromEntries((Array.isArray(step.unreachableItems) ? step.unreachableItems : []).map(n => [String(n).toLowerCase(), { price: null, unreachable: true, at: Date.now() }])) },
        // The monsters that attacked or killed it, where and how strong (Danger.remember): walks go around them (walkTile).
        dangers: Danger.beaten(Danger.rememberAfter(life?.dangers, step, Date.now()), step.step, step),
        // The patches it planted (Farming): looked after on later steps.
        farm: step.farm ?? Farming.pruned(life?.farm ?? {}, Date.now()),
        // Its house (Construction.heard): bought or not and in which town, from what the game said this step.
        house: Construction.houseAfter(life?.house ?? {}, step, World.gameSays(sdk, 30).filter(m => (m.serial ?? 0) > (step.chatFrom ?? Infinity)).map(m => m.text), seen.levels?.after?.construction ?? null),
        // Items its trips need (a Shantay pass on the way; waterskins the desert's warnings ask for): bought before it goes back.
        fares: Life.faresAfter(life?.fares, step.fareAsked, Date.now()),
        travelItems: Life.travelItemsAfter(life?.travelItems, { travelItems: [...(step.travelItems ?? []), ...Places.tripNeeds(World.gameSays(sdk, 30).filter(m => (m.serial ?? 0) > (step.chatFrom ?? Infinity)))] }, Date.now(),
            n => (fresh?.inventory ?? []).filter(i => String(i.name).toLowerCase() === String(n).toLowerCase()).reduce((t, i) => t + (i.amount ?? 1), 0)),
        wayKept: Life.wayKeptAfter(life?.wayKept, step, Date.now()),
        // Food a quest's fight sent it to the bank for, until it is taken out (Fighting.provision).
        foodOwed: Fighting.foodOwedAfter(life?.foodOwed, step.step, Date.now()),
        // Items it took out to sell for coins, until a sell step (or 20 minutes): Life.sellingNow.
        selling: Life.sellingAfter(life?.selling, step.step, Date.now()),
        // When it last found no shop or bank it could reach (a Home Teleport next); cleared once it teleports.
        // When Home Teleport can be cast again, after the game refused it for its cooldown (Life.homeCooldownAfter).
        homeCooldown: Life.homeCooldownAfter(life?.homeCooldown, step.step, step, Date.now()),
        stranded: Life.strandedAfter(life?.stranded, step, Date.now()),
        penned: Life.pennedAfter(life?.penned, step, (() => { try { return sdk.client.read.location(sdk.client.read.self()) ?? null; } catch { return null; } })(), Date.now()),
        strandedFrom: Life.strandedFromAfter(life?.strandedFrom, step, (() => { try { return sdk.client.read.location(sdk.client.read.self()) ?? null; } catch { return null; } })()),
        bankMiss: Life.bankMissAfter(life?.bankMiss, step),
        hemmed: Life.hemmedAfter(life?.hemmed, step, (() => { try { return sdk.client.read.location(sdk.client.read.self()) ?? null; } catch { return null; } })(), Date.now()),
        // Watches of a scene that said nothing, in a row (Questing.inInstance leaves after two).
        sceneQuiet: Questing.sceneQuietAfter(life?.sceneQuiet, step.step, step, Date.now()),
        // Quest items it has carried (Rune Mysteries' talisman and package): where it is when it holds none of them now.
        questMarks: step.step?.quest && Questing.QUESTS[step.step.quest]?.marks ? [...new Set([...(life?.questMarks ?? []), ...Questing.QUESTS[step.step.quest].marks.filter(n => fresh.inventory?.some?.(i => i.name === n) ?? bagItems(sdk).some(i => i.name === n))])] : life?.questMarks ?? [],
        // Diary tasks whose first half it did in the place (oak logs cut in Lumbridge): the burn there counts next.
        diaryChopped: step.step?.diary ? { ...(life?.diaryChopped ?? {}), [step.step.diary]: step.step.do === "gather" ? (fresh.inventory ?? bagItems(sdk)).some(i => (step.step.products ?? []).includes(i.name)) || Boolean(life?.diaryChopped?.[step.step.diary])
            : step.step.do === "burn" ? false : Boolean(life?.diaryChopped?.[step.step.diary]) } : life?.diaryChopped ?? {},
        // A diary task's phase: a phase that must carry its product (oak logs cut in the place) moves on once it holds them; a counted
        // task starts over (and is done).
        diaryPhase: step.step?.diary ? (({ [step.step.diary]: _, ...rest }) => step.diary?.counted ? rest : { ...rest, [step.step.diary]: (() => {
            const row = Objectives.DIARY_TASKS.find(r => r.key === step.step.diary), at = step.step.phase ?? 0, carry = row?.steps?.[at]?.carry;
            return carry && (fresh.inventory ?? bagItems(sdk)).some(i => i.name === carry) ? at + 1 : at; })() })(life?.diaryPhase ?? {}) : life?.diaryPhase ?? {},
        // A diary task the tab counted (its done count rose): not played again.
        // A diary task that keeps failing (three cycles) is set aside for a while; a settled cycle (a phase that worked) clears it.
        diaryStuck: step.step?.diary ? Objectives.diaryStuckAfter(life?.diaryStuck ?? {}, step.step.diary, { counted: Boolean(step.diary?.counted), settled: v?.status === "SUCCESS" || v?.status === "IN_PROGRESS" }, Date.now()) : life?.diaryStuck ?? {},
        diaryDone: step.diary?.counted && step.step?.diary ? { ...(life?.diaryDone ?? {}), [step.step.diary]: Date.now() } : life?.diaryDone ?? {},
        stats: Activity.tally(life?.stats ?? {}, step.step, v, ms, Date.now()),
        // Its account history for a population comparison (start and end level and wealth, choices, changes, time stuck, quests, gear).
        census: Census.update(life?.census, { now: Date.now(), skills: fresh.skills, wealth: (poss.coins.carried ?? 0) + (poss.coins.banked ?? 0), step: step.step ?? {}, v,
            chose: step.chose, encounter: step.encounter, died: Boolean(step.died), worn: (sdk.client.read.getEquipment?.() ?? []).map(i => i.name), ms }),
        // What each monster cost it (kills seen, food, retreats, deaths), at the combat level it had then.
        monsters: step.encounter ? Fighting.learn(life?.monsters ?? {}, { ...step.encounter, power: Fighting.power({ levels: Object.fromEntries(fresh.skills.map(s => [String(s.name).toLowerCase(), s.baseLevel])),
            wielded: sdk.client.read.getEquipmentItem?.(3)?.name ?? null, worn: (sdk.client.read.getEquipment?.() ?? []).map(i => i.name), carried: bagItems(sdk).map(i => i.name) }) }, Date.now()) : life?.monsters ?? {},
    });
}
// No more play at once than the owner allows (Settings): the others stand by and look again in a minute.
async function run(context) {
    if (!context.params?.act) return play(context);
    const { sdk } = context, name = observe(sdk).name;
    if (!Settings.enter(name)) { await sdk.client.actions.waitForTicks(100); return { mode: "full", most: Settings.get("maxCharacters") }; }
    try { return await play(context, () => Settings.enter(name), now => Settings.tell(name, now)); } finally { Settings.leave(name); }
}
async function play(context, heard = () => {}, tell = () => {}) {
    const { sdk, state, log } = context, guide = Guide.guide(sdk);
    state.routes ??= Routes.memory();
    const ctx = { ...context, actions: { ...sdk.client.actions, questHelper: guide.ask }, plan: Routes.planner(sdk, state.routes) };
    const params = Settings.params(ctx.params);
    const observation = observe(sdk);
    const { persona, status, life: saved } = notebook(sdk, observation.name, params.remember, params.reroll);
    const account = accountOf(sdk, persona, params, saved);
    // A new character (a plan row with `setup: { onboarded: false }`): its first-login screens first, answered as a player answers them, and the
    // starter kit from Tutorial Island's own exit (Onboarding). Not through them yet: it says why and this run ends; the next one tries again.
    if (params.act && Onboarding.pending(sdk)) {
        const first = await Onboarding.firstLogin(sdk, ctx.actions, { seed: persona.seed ?? Persona.seedFor(observation.name) });
        log(JSON.stringify({ onboarding: first }));
        if (!first?.done) {
            // Not through: a give-up in the journal (the panel's troubleshooting), and a wait that grows each time before the next run tries.
            const retry = Onboarding.afterFailure(saved ?? {}, first, { at: sdk.client.read.location?.(sdk.client.read.self()) ?? null });
            if (params.remember) store(sdk, mergeLife(saved, { journal: retry.journal }));
            await sdk.client.actions.waitForTicks(retry.waitTicks);
            return { mode: "onboarding", persona, status, onboarding: first, waitTicks: retry.waitTicks };
        }
    }
    const choice = propose(observation, persona, params.minutes);
    // The bot host may start another run on completion. Avoid repeated identical logs.
    const preview = { mode: "preview", persona, status, choice };
    if (params.wish) {
        // Read only the quests in the wish's chain, as the quest tab shows them, and base levels already observed.
        const world = Facts.knowledge, done = key => sdk.client.queries.questComplete(sdk.client.read.self(), world.lookup(key).name);
        const levels = new Map(observation.skills.map(skill => [skill.name, skill.baseLevel]));
        preview.wish = world.aspire(params.wish, done, skill => levels.get(skill) ?? null);
    }
    if (params.fight) {
        // Combat advice for one monster at the levels observed: styles by weakness, protection, eligibility, and the gear the levels allow.
        const { combat, knowledge: world } = Facts;
        if (!account.policy.combat) preview.fight = { refused: "a " + account.build + " build does not fight", account: account.mode + "/" + account.build };
        else {
            // A build's caps count as its levels: a pure never wears Defence gear, whatever its real Defence is.
            const levels = Account.capLevels(Object.fromEntries(observation.skills.map(skill => [String(skill.name).toLowerCase(), skill.baseLevel])), account.policy.caps);
            const plan = combat.fight.plan(params.fight, levels, true);
            // Quests and skills the Wiki lists for the boss itself, when the monster is also a world boss entry.
            const bossKey = "bosses/" + String(params.fight).replace(/^monsters\//, "");
            const required = world.lookup(bossKey) ? world.aspire(bossKey, key => sdk.client.queries.questComplete(sdk.client.read.self(), world.lookup(key).name), skill => levels[skill] ?? null) : null;
            const style = plan.bestStyle ?? "melee";
            preview.fight = plan.known ? { ...plan, eligible: plan.eligible && required?.eligible !== "no", world: required ? { eligible: required.eligible, firstStep: required.firstStep, missingQuests: required.missing?.length, skillGaps: required.skillGaps } : null, order: plan.order.slice(0, 3), ...shop(levels, style, observation, persona), upgrades: combat.equip.upgrades(levels, style).slice(0, 3).map(u => u.slot + ": " + u.item.name) } : plan;
        }
    }
    if (params.train) {
        // How to train one skill at its observed level, from the Wiki guides: the methods that fit now and the next ones that open. A guide
        // names quests and gear without saying which are needed, so they are listed as named, and `note` says what was not checked.
        const { skilling, knowledge: world } = Facts;
        if (!account.policy.trains(String(params.train).toLowerCase(), observation.skills.find(s => s.name === String(params.train).toLowerCase())?.baseLevel ?? 1)) preview.train = { refused: "a " + account.build + " build keeps " + String(params.train).toLowerCase() + " at " + account.policy.caps[String(params.train).toLowerCase()] };
        else {
            const skill = String(params.train).toLowerCase();
            const row = observation.skills.find(x => String(x.name).toLowerCase() === skill);
            const level = row?.baseLevel ?? 1;
            const members = playsMembers(sdk, params);
            const finished = key => { const name = world.lookup(key)?.name; return Boolean(name && sdk.client.queries.questComplete?.(sdk.client.read.self(), name)); };
            const brief = m => ({ name: m.n, min: m.min, max: m.max, xph: m.xph?.[1], unfinishedQuests: (m.q ?? []).filter(q => !finished(q)), gear: (m.g ?? []).slice(0, 5) });
            preview.train = { skill, level, members, note: "Matched by level and membership only. The unfinished quests and the gear are the ones the guide names; whether a method needs them was not checked.",
                now: skilling.train.methodsFor(skill, level, { members }).slice(0, 3).map(brief), next: skilling.train.ahead(skill, level, { members }).slice(0, 2).map(brief) };
        }
    }
    if (params.act || params.life) {
        // The character's own life. Preview (life without act) shows the next step only. Acting runs up to `cycles` steps, each judged by
        // what actually changed (Activity.verdict), and stops early when it is not getting anywhere (Activity.shouldStop).
        let { life } = notebook(sdk, observation.name, false);
        // What it finished before it kept notes, or without noticing: the diary journal shows each done task struck through. Read once
        // a run, before choosing, so a done task is not chosen again.
        if (params.act) {
            const delay = openingDelay(observation.name);
            for (let n = 0; n < delay; n++) {
                const p = sdk.client.read.getPlayer?.();
                if (!p || p.inCombat || p.hitpoints < p.maxHitpoints || !sdk.client.actions.waitForTicks) break;
                await sdk.client.actions.waitForTicks(1);
            }
            const seenDone = await readJournals(sdk).catch(() => []);
            const newly = seenDone.filter(k => !life?.diaryDone?.[k]);
            if (newly.length) {
                life = { ...(life ?? {}), diaryDone: { ...(life?.diaryDone ?? {}), ...Object.fromEntries(newly.map(k => [k, Date.now()])) } };
                if (params.remember) store(sdk, life);
                log(JSON.stringify({ journal: { done: newly } }));
            }
        }
        const cycles = params.act ? Math.max(1, Math.min(200, Number(params.cycles) || 1)) : 1;
        const until = Date.now() + Math.max(1, Number(params.minutes) || 30) * 60000;
        const history = [];
        // Its own agenda inside the plan's time: what kind of session, when it gets bored of one activity (Agenda).
        const agenda = Agenda.session({ persona, policy: account.policy, coins: observation.coins });
        const onActivity = {};
        const boredOf = new Set();
        let givenUp = 0;
        preview.agenda = agenda;
        const guided = {}; // each quest's step the guide showed last (Helper.toldOn)
        const synced = {}; // when it last opened each quest's journal for the guide (Questing.resync)
        const transfers = [];
        let gap = 0, lastEnd = Date.now();
        for (let i = 0; i < cycles && Date.now() < until; i++) {
            heard();
            // Attacked, for the verdict: a monster (an NPC with Attack) facing it, as the watchdog reads it (Danger.threats). getPlayer().inCombat
            // is also true when it faces a shopkeeper or a banker, or they face it: every trade read as an attack (seen live: a bot
            // and 1025 "attacked during sell" at the general stores, then withdrew and tried again, over and over).
            const underAttack = () => { try { return Danger.threats({ npcs: sdk.client.read.getNearbyNpcs?.({ radius: 10 }) ?? [], me: sdk.client.read.getPlayer?.() ?? {} }).length > 0; } catch { return false; } };
            if (params.act && !await turnToDecide(sdk, underAttack, { name: observation.name, population: Settings.online(), until })) break;
            const seen = i === 0 && !params.act ? observation : observe(sdk);
            const before = Activity.snapshot({ inventory: bagItems(sdk), skills: sdk.client.read.getSkills(), at: sdk.client.read.location(sdk.client.read.self()), inCombat: underAttack() });
            const started = Date.now();
            const left = (until - Date.now()) / 60000;
            const over = { done: false };
            // This cycle's own reading, for the step and for the note: a Hardcore that fell on an earlier step is an Ironman from here on.
            const current = accountOf(sdk, persona, params, life);
            const acting = {}; // what it set out to do, for a step that throws: its quest counts that failure too
            try { preview.life = await live(ctx, seen, persona, life, current, { acting, bored: boredOf, left, over, transfers, agenda, onActivity, synced, guided, tell }); }
            catch (error) { preview.life = { step: acting.step, error: String(error?.message ?? error).slice(0, 200) }; }
            finally { over.done = true; }
            if (preview.life?.goal?.session !== "questing") guide.close();
            lastEnd = Date.now();
            if (!params.act) break;
            const after = Activity.snapshot({ inventory: bagItems(sdk), skills: sdk.client.read.getSkills(), at: sdk.client.read.location(sdk.client.read.self()), inCombat: underAttack() });
            const v = preview.life.error ? { status: Activity.STATUS.FAILED, why: preview.life.error, gained: { coins: 0, xp: {} } } : Activity.verdict(preview.life.step, before, after, preview.life);
            preview.life.verdict = v;
            const acted = preview.life.step;
            if (["bank", "withdraw"].includes(acted?.do)) {
                transfers.push({ do: acted.do, notes: acted.notes, amounts: acted.amounts, before: before.items, after: after.items });
                if (transfers.length > 2) transfers.shift();
            } else transfers.length = 0;
            history.push(Activity.record(preview.life.step, v));
            const doing = preview.life.goal?.session;
            if (doing) {
                onActivity[doing] = (onActivity[doing] ?? 0) + (Date.now() - started) / 60000;
                if (!params.activity || params.activity === "auto") {
                    if (Agenda.bored(agenda, onActivity[doing]) && !boredOf.has(doing)) { boredOf.add(doing); preview.life.bored = doing; }
                }
            }
            // Acting changes the world between runs, so every acting step logs, even when the preview signature repeats.
            // The time between the previous step's end and this one's start (judging, saving, the pause), logged with this step.
            if (preview.life?.ms) preview.life.ms.before = gap;
            log(JSON.stringify({ cycle: i + 1, life: preview.life }));
            // A persistent character tries the same failing thing longer before it gives up on it (2 to 4 times).
            const stop = Activity.shouldStop(history, 2 + Math.round((persona.persistence ?? 50) / 50));
            const levelsOf = list => Object.fromEntries(list.map(x => [String(x.name).toLowerCase(), x.baseLevel]));
            const at = (() => { try { const l = sdk.client.read.location(sdk.client.read.self()); return inDeathsOffice(sdk) || l.x > 6400 ? null : { x: l.x, y: l.y, z: l.z ?? 0 }; } catch { return null; } })();
            life = afterStep(sdk, life, preview.life, v, current, persona, params, Date.now() - started, { at: preview.life.step?.do === "recover" ? null : at ?? null, snaps: { before, after }, levels: { before: levelsOf(seen.skills), after: levelsOf(observe(sdk).skills) }, stop });
            if (params.remember) store(sdk, life);
            tell({ went: v.status, at, combat: sdk.client.read.getPlayer?.()?.combatLevel ?? null, total: observe(sdk).skills.reduce((sum, s) => sum + (s.baseLevel ?? 0), 0), quests: life?.questsDone?.length ?? null, journal: life?.journal ?? [] });
            if ((i + 1) % 10 === 0) log(JSON.stringify({ cycle: i + 1, census: Census.summary(life.census, life) }));
            // Choosing for itself (auto), a give-up is not the end of its day: it notes it (the journal, and bored of it this session)
            // and reconsiders; three give-ups in a row end the run. An activity the plan asked for stops, questing apart (Activity.afterGiveUp).
            if (stop) {
                preview.stopped = stop;
                const then = Activity.afterGiveUp({ activity: params.activity, givenUp: givenUp + 1, doing });
                if (then === "end") break;
                history.length = 0;
                givenUp += 1;
                if (then === "again") { await sdk.client.actions.waitForTicks(10); continue; }
                // Cornered while fleeing: the activity is not to blame, so it is neither held nor dropped for the session (Journal.record).
                if (preview.life.step?.do !== "flee") {
                    if (!Activity.toolStop(stop)) boredOf.add(doing);
                    // Remembered with a retry time that grows each time it fails again, so a restart does not start the same loop over.
                    const hold = Activity.nextHold(life.holds?.[doing], stop, Date.now());
                    life = { ...life, holds: { ...(life.holds ?? {}), [doing]: hold } };
                    if (params.remember) store(sdk, life);
                }
            } else if (v.status === Activity.STATUS.SUCCESS) { givenUp = 0; if (doing && life.holds?.[doing] && Object.keys(v.gained?.xp ?? {}).length) { const { [doing]: _gone, ...rest } = life.holds; life = { ...life, holds: rest }; } }
            // One tick to the next step, as a player clicks again a tick or so after the last thing ended (RSProx recording 371: next
            // attack 1 to 3 ticks after the chicken died). Only the first step waits a few ticks more, differing by character, so a crowd
            // started together does not act in step.
            await sdk.client.actions.waitForTicks(i === 0 ? 1 + ((persona.attention ?? 0) % 5) : stepGap(persona));
            gap = Date.now() - lastEnd;
        }
        if (params.act) preview.cycles = history;
    }
    if (params.probeChild) preview.child = await probeChild(ctx);
    const signature = JSON.stringify(preview);
    if (state.living?.signature !== signature) log(signature);
    state.living = { signature };
    await sdk.client.actions.waitForTicks(20);
    return preview;
}

module.exports = { readJournals, afterStep, run };
