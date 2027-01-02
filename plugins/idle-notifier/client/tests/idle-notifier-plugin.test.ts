import { strict as assert } from "node:assert";
import type { Actor, Client, NPC, Player } from "@runelite/api/Client";
import {
    AnimationChanged,
    GameStateChanged,
    GameTick,
    GraphicChanged,
    HitsplatApplied,
    InteractingChanged,
    VarbitChanged,
} from "@runelite/api/events";
import { GameState } from "@runelite/api/GameState";
import { Hitsplat } from "@runelite/api/Hitsplat";
import * as HitsplatID from "@runelite/api/HitsplatID";
import * as AnimationID from "@runelite/api/gameval/AnimationID";
import * as SpotanimID from "@runelite/api/gameval/SpotanimID";
import * as VarPlayerID from "@runelite/api/gameval/VarPlayerID";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { IdleNotifierConfig } from "../game/plugins/idlenotifier/IdleNotifierConfig";
import { IdleNotifierPlugin } from "../game/plugins/idlenotifier/IdleNotifierPlugin";
import { IDLE_NOTIFIER_ANIMATIONS } from "../game/plugins/idlenotifier/idleAnimations";
import { InputManager } from "../game/InputManager";
import { ChatPastePlugin } from "../game/plugins/chatpaste/ChatPastePlugin";
import { typeChars } from "../game/plugins/typedinput/typedInput";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { SkillId } from "../rs/skill/skills";

// --- Config: RuneLite's group and keys ----------------------------------------------------------
assert.equal(IdleNotifierConfig.group, "idlenotifier");
assert.equal(IdleNotifierConfig.items.animationIdle.keyName, "animationidle");
assert.equal(IdleNotifierConfig.items.getIdleNotificationDelay.keyName, "timeout");
assert.equal(IdleNotifierConfig.items.getIdleNotificationDelay.default, 5000);
assert.equal(IdleNotifierConfig.items.movementIdle.default, false);
assert.equal(IdleNotifierPlugin.descriptor.enabledByDefault, false, "off by default, as RuneLite");
assert.ok(IDLE_NOTIFIER_ANIMATIONS.has(AnimationID.HUMAN_WOODCUTTING_RUNE_AXE));
assert.ok(IDLE_NOTIFIER_ANIMATIONS.has(AnimationID.HUMAN_MINING_DRAGON_PICKAXE));
assert.ok(!IDLE_NOTIFIER_ANIMATIONS.has(-1));

// --- A fake client the test drives ---------------------------------------------------------------
type State = {
    gameState: GameState;
    animation: number;
    graphic: number;
    interacting: Actor | null;
    /** Facing somebody the client doesn't have yet. */
    targetOutOfView: boolean;
    gatheringBuff: number;
    x: number;
    hp: number;
    hpMax: number;
    prayer: number;
    prayerMax: number;
    energy: number;
    spec: number;
    lastPressed: number;
    keyboardIdleTicks: number;
};
const state: State = {
    gameState: GameState.LOGGED_IN, animation: -1, graphic: -1, interacting: null, targetOutOfView: false, gatheringBuff: 0, x: 3200, hp: 50, hpMax: 50, prayer: 40, prayerMax: 40,
    energy: 10000, spec: 1000, lastPressed: -1e9, keyboardIdleTicks: 1000,
};
const player = {
    getName: () => "Zezima",
    getCombatLevel: () => 100,
    getAnimation: () => state.animation,
    getGraphic: () => state.graphic,
    getWorldLocation: () => ({ x: state.x, y: 3200, plane: 0 }),
    getInteracting: () => state.interacting,
    isInteracting: () => state.targetOutOfView || state.interacting !== null,
} as unknown as Player;
const someoneElse = { ...player } as Player;
const client = {
    getGameState: () => state.gameState,
    getLocalPlayer: () => player,
    getVarpValue: (id: number) => (id === VarPlayerID.SA_ENERGY ? state.spec : id === VarPlayerID.GROUP_GATHERING_ACTIVE_BUFF ? state.gatheringBuff : 0),
    getVarbitValue: () => 0,
    getRealSkillLevel: (skill: SkillId) => (skill === SkillId.Hitpoints ? state.hpMax : state.prayerMax),
    getBoostedSkillLevel: (skill: SkillId) => (skill === SkillId.Hitpoints ? state.hp : state.prayer),
    getEnergy: () => state.energy,
    getTickCount: () => 0,
    getMouseLastPressedMillis: () => state.lastPressed,
    getKeyboardIdleTicks: () => state.keyboardIdleTicks,
} as unknown as Client;

const npc = (key: number, name: string, actions: string[]) => ({
    getId: () => 1,
    getIndex: () => key,
    getName: () => name,
    getInteractionKey: () => key,
    getComposition: () => ({ getName: () => name, getActions: () => actions }),
}) as unknown as NPC;

const config = inject(ConfigManager);
const sent: string[] = [];
const plugin = new IdleNotifierPlugin(client, { notify: (m) => sent.push(m) });
let clock = 100_000;
plugin.now = () => clock;
void plugin.start(); // startUp runs synchronously up to its first await
const bus = new EventBus();
bus.register(plugin);
const before = { animation: state.animation, interacting: state.interacting };
/** One server update: the events for what changed in it, then its GameTick. */
const tick = (ms = 600) => {
    clock += ms;
    if (state.interacting !== before.interacting) bus.post(new InteractingChanged(player, state.interacting));
    if (state.animation !== before.animation) bus.post(new AnimationChanged(player));
    Object.assign(before, { animation: state.animation, interacting: state.interacting });
    bus.post(new GameTick());
};
const showGraphic = (graphic: number, actor: Actor = player) => {
    state.graphic = graphic;
    bus.post(new GraphicChanged(actor));
};
/** Ticks of a second until the plugin says something, up to 30. */
const secondsUntilNotified = () => {
    for (let i = 1; i <= 30; i++) {
        tick(1000);
        if (sent.length) return i;
    }
    return null;
};

// --- Animation idle: busy with a skilling animation, then 5 s without one -----------------------
state.animation = AnimationID.HUMAN_WOODCUTTING_RUNE_AXE;
tick();
tick();
state.animation = -1;
tick();
for (let i = 0; i < 8; i++) tick();
assert.deepEqual(sent, [], "not before the delay");
tick();
assert.deepEqual(sent, ["You are now idle!"], "after the 5 s delay");
for (let i = 0; i < 20; i++) tick();
assert.equal(sent.length, 1, "once");

// An unknown animation (a weapon swing, say) is not idleness.
sent.length = 0;
state.animation = 422;
tick();
state.animation = -1;
for (let i = 0; i < 20; i++) tick();
assert.deepEqual(sent, [], "unknown animations never notify");

// A click within the last second keeps you active.
state.animation = AnimationID.HUMAN_FIRECOOKING;
tick();
state.animation = -1;
state.lastPressed = clock;
for (let i = 0; i < 20; i++) {
    tick();
    state.lastPressed = clock;
}
assert.deepEqual(sent, [], "clicking resets the timers");
state.lastPressed = -1e9;

// --- Interaction idle: out of combat, and fishing -----------------------------------------------
state.interacting = npc(5, "Goblin", ["Attack", null as unknown as string]);
tick();
state.interacting = null;
for (let i = 0; i < 20; i++) tick();
assert.deepEqual(sent, ["You are now out of combat!"]);

sent.length = 0;
state.interacting = npc(6, "Fishing spot", ["Net", "Bait"]);
tick();
state.interacting = null;
for (let i = 0; i < 20; i++) tick();
assert.deepEqual(sent, ["You are now idle!"], "fishing spots count as interactions");

sent.length = 0;
state.interacting = npc(7, "Banker", ["Talk-to", "Bank"]);
tick();
state.interacting = null;
for (let i = 0; i < 20; i++) tick();
assert.deepEqual(sent, [], "other NPCs don't");

// Combat is over 8 ticks after the last hit or splash on you.
sent.length = 0;
const fight = (during: () => void) => {
    sent.length = 0;
    state.interacting = npc(8, "Goblin", ["Attack"]);
    tick();
    during();
    state.interacting = null;
    return secondsUntilNotified();
};
const hit = (actor: Actor, type: number) => bus.post(new HitsplatApplied(actor, new Hitsplat(type, 1)));
assert.equal(fight(() => {}), 6, "the delay alone");
assert.equal(fight(() => hit(player, HitsplatID.DAMAGE_ME)), 8, "a hit on you");
assert.deepEqual(sent, ["You are now out of combat!"]);
assert.equal(fight(() => hit(player, HitsplatID.BLOCK_ME)), 8, "a blocked one too");
assert.equal(fight(() => hit(player, HitsplatID.POISON)), 6, "poison is no combat");
assert.equal(fight(() => hit(someoneElse, HitsplatID.DAMAGE_ME)), 6, "nor a hit on someone else");
assert.equal(fight(() => showGraphic(SpotanimID.FAILEDSPELL_IMPACT)), 8, "a spell that splashed on you");
assert.equal(fight(() => showGraphic(SpotanimID.FAILEDSPELL_IMPACT, someoneElse)), 6, "on someone else");
assert.equal(fight(() => showGraphic(-1)), 6, "another graphic");

// You face a goblin that comes into view after the news: no second event follows.
sent.length = 0;
state.targetOutOfView = true;
bus.post(new InteractingChanged(player, null));
tick();
state.interacting = before.interacting = npc(10, "Goblin", ["Attack"]);
state.targetOutOfView = false;
tick();
state.interacting = null;
assert.equal(secondsUntilNotified(), 6);
assert.deepEqual(sent, ["You are now out of combat!"]);

// It goes out of view while you face it, and comes back: a fight again, still without an event.
sent.length = 0;
const goblin = npc(11, "Goblin", ["Attack"]);
state.interacting = goblin;
tick();
const inView = (visible: boolean) => {
    state.interacting = before.interacting = visible ? goblin : null;
    state.targetOutOfView = !visible;
};
inView(false);
assert.equal(secondsUntilNotified(), 6);
inView(true);
sent.length = 0;
state.lastPressed = clock + 600;
tick();
state.lastPressed = -1e9;
inView(false);
assert.equal(secondsUntilNotified(), 6, "also when you clicked just before");
inView(true);
sent.length = 0;
tick();
state.interacting = null;
assert.equal(secondsUntilNotified(), 6);
assert.deepEqual(sent, ["You are now out of combat!"], "after the second fight too");

// Other players' animations and targets are theirs.
sent.length = 0;
state.animation = AnimationID.HUMAN_WOODCUTTING_RUNE_AXE;
tick();
state.animation = 422;
bus.post(new AnimationChanged(someoneElse));
bus.post(new InteractingChanged(someoneElse, npc(9, "Goblin", ["Attack"])));
state.animation = -1;
assert.equal(secondsUntilNotified(), 6);
assert.deepEqual(sent, ["You are now idle!"], "still from the woodcutting");

// Summoning is only an activity while it is Bake Pie.
const summon = (graphic: number) => {
    sent.length = 0;
    state.graphic = graphic;
    state.animation = AnimationID.LUNAR_HUMAN_MAGIC_SUMMON2;
    tick();
    state.graphic = state.animation = -1;
    return secondsUntilNotified();
};
assert.equal(summon(-1), null, "another spell");
assert.equal(summon(SpotanimID.QUEST_LUNAR_BAKEPIE_SPOTANIM), 6, "Bake Pie");

// The group gathering buff running out starts the delay.
const gatheringBuff = (value: number) => {
    sent.length = 0;
    bus.post(new VarbitChanged(VarPlayerID.GROUP_GATHERING_ACTIVE_BUFF, -1, value));
    return secondsUntilNotified();
};
assert.equal(gatheringBuff(-1), null, "the -1 after a login");
assert.equal(gatheringBuff(96), null, "while it runs");
assert.equal(gatheringBuff(-1), 5, "when it runs out");

// Turned on while you are busy: no event tells it, so it looks.
{
    const late: string[] = [];
    const turnOn = (gameState: GameState) => {
        late.length = 0;
        state.gameState = gameState;
        state.animation = AnimationID.HUMAN_WOODCUTTING_RUNE_AXE;
        const started = new IdleNotifierPlugin(client, { notify: (m) => late.push(m) });
        started.now = () => clock;
        void started.start();
        state.gameState = GameState.LOGGED_IN;
        state.animation = -1;
        for (let i = 0; i < 20; i++) {
            clock += 600;
            started.onGameTick();
        }
        void started.stop();
        return late;
    };
    assert.deepEqual(turnOn(GameState.LOGGED_IN), ["You are now idle!"]);
    assert.deepEqual(turnOn(GameState.LOGIN_SCREEN), [], "not before you are in");

    late.length = 0;
    state.interacting = goblin;
    const fighting = new IdleNotifierPlugin(client, { notify: (m) => late.push(m) });
    fighting.now = () => clock;
    void fighting.start();
    state.interacting = null;
    fighting.onInteractingChanged(new InteractingChanged(player, null));
    for (let i = 0; i < 10; i++) {
        clock += 600;
        fighting.onGameTick();
    }
    assert.deepEqual(late, ["You are now out of combat!"], "you were already fighting");
    void fighting.stop();

    late.length = 0;
    state.gatheringBuff = 96;
    const started = new IdleNotifierPlugin(client, { notify: (m) => late.push(m) });
    started.now = () => clock;
    void started.start();
    state.gatheringBuff = 0;
    started.onVarbitChanged(new VarbitChanged(VarPlayerID.GROUP_GATHERING_ACTIVE_BUFF, -1, -1));
    for (let i = 0; i < 10; i++) {
        clock += 600;
        started.onGameTick();
    }
    assert.deepEqual(late, ["You are now idle!"], "the buff was already running");
    void started.stop();
}

// --- Movement idle (off by default) ------------------------------------------------------------
sent.length = 0;
config.setConfigValue(IdleNotifierConfig, "movementIdle", true);
state.x = 3201;
tick();
state.x = 3202;
tick();
for (let i = 0; i < 10; i++) tick();
assert.deepEqual(sent, ["You have stopped moving!"]);
config.setConfigValue(IdleNotifierConfig, "movementIdle", false);

// --- Thresholds: hitpoints, prayer, energy, spec -------------------------------------------------
sent.length = 0;
config.setConfigValue(IdleNotifierConfig, "getHitpointsNotification", true);
config.setConfigValue(IdleNotifierConfig, "getHitpointsThreshold", 10);
tick();
state.hp = 10;
tick();
tick();
assert.deepEqual(sent, ["You have low hitpoints!"], "once when it drops to the threshold");
state.hp = 50;
tick();
state.hp = 5;
tick();
assert.deepEqual(sent, ["You have low hitpoints!", "You have low hitpoints!"], "again after recovering");

sent.length = 0;
config.setConfigValue(IdleNotifierConfig, "getPrayerNotification", true);
config.setConfigValue(IdleNotifierConfig, "getPrayerThreshold", 5);
tick();
state.prayer = 4;
tick();
assert.deepEqual(sent, ["You have low prayer!"]);

sent.length = 0;
config.setConfigValue(IdleNotifierConfig, "getLowEnergyNotification", true);
config.setConfigValue(IdleNotifierConfig, "getLowEnergyThreshold", 20);
config.setConfigValue(IdleNotifierConfig, "getHighEnergyNotification", true);
tick();
state.energy = 1900;
tick();
assert.deepEqual(sent, ["You have low run energy!"]);
state.energy = 10000;
tick();
assert.deepEqual(sent, ["You have low run energy!", "You have restored run energy!"]);

sent.length = 0;
config.setConfigValue(IdleNotifierConfig, "getSpecNotification", true);
config.setConfigValue(IdleNotifierConfig, "getSpecEnergyThreshold", 100);
state.spec = 900;
tick();
state.spec = 1000;
tick();
assert.deepEqual(sent, ["You have restored spec energy!"], "regen to the threshold");
state.spec = 0;
tick();
state.spec = 1000;
tick();
assert.equal(sent.length, 1, "a jump (a restore potion) doesn't count");

// Logging out resets the timers.
sent.length = 0;
state.animation = AnimationID.HUMAN_WOODCUTTING_RUNE_AXE;
tick();
state.animation = -1;
bus.post(new GameStateChanged(GameState.LOGIN_SCREEN));
for (let i = 0; i < 20; i++) tick();
assert.ok(!sent.includes("You are now idle!"), "no idle after the login screen");
void plugin.stop();

// --- Injected typing (a paste, the mobile keyboard) counts as keyboard input (#1941 review) ----
{
    let ms = 0;
    const input = new InputManager();
    (input as any).nowMs = () => ms;
    const listeners = new Map<string, (e: Event) => void>();
    const paste = new ChatPastePlugin(input, {
        addEventListener: (type: string, fn: any) => void listeners.set(type, fn),
        removeEventListener: (type: string) => void listeners.delete(type),
    } as any);
    void paste.start();
    const pasteText = (text: string) => listeners.get("paste")!({
        clipboardData: { getData: () => text },
        target: { tagName: "CANVAS" },
        preventDefault: () => {},
    } as unknown as Event);
    const adapter = new ClientImpl({ inputManager: input } as any);
    ms = 500;
    pasteText("hello");
    assert.equal(adapter.getKeyboardIdleTicks(), 0, "a paste resets keyboard idle");
    ms = 1000;
    typeChars(input, ["a".charCodeAt(0)]);
    assert.equal(adapter.getKeyboardIdleTicks(), 0, "mobile keyboard text too");
    ms = 1500;
    input.enqueueOsrsKeyPress(84, "Enter");
    assert.equal(adapter.getKeyboardIdleTicks(), 0, "and injected Enter/Backspace");
    ms = 1700;
    assert.equal(adapter.getKeyboardIdleTicks(), 10, "200 ms later: 10 client ticks");

    // Idle Notifier's gate: while text is being pasted, no idle notification.
    const pasted: string[] = [];
    const typingClient = { ...client, getKeyboardIdleTicks: () => adapter.getKeyboardIdleTicks() } as Client;
    const typing = new IdleNotifierPlugin(typingClient, { notify: (m) => pasted.push(m) });
    typing.now = () => clock;
    void typing.start();
    const typingAnimate = (animation: number) => {
        state.animation = animation;
        typing.onAnimationChanged(new AnimationChanged(player));
    };
    const typingTick = (busy: boolean) => {
        clock += 600;
        ms += 600;
        if (busy) pasteText("gz");
        typing.onGameTick();
    };
    typingAnimate(AnimationID.HUMAN_WOODCUTTING_RUNE_AXE);
    typingTick(false);
    typingAnimate(-1);
    for (let i = 0; i < 20; i++) typingTick(true);
    assert.deepEqual(pasted, [], "pasting every tick keeps you active");
    typingAnimate(AnimationID.HUMAN_WOODCUTTING_RUNE_AXE);
    typingTick(false);
    typingAnimate(-1);
    for (let i = 0; i < 20; i++) typingTick(false);
    assert.deepEqual(pasted, ["You are now idle!"], "and stopping lets it notify");
    void typing.stop();
    void paste.stop();
}

console.log("idle-notifier-plugin: ok");
