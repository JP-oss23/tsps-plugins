import type { Client, NPC } from "@runelite/api/Client";
import { GameState } from "@runelite/api/GameState";
import type { GameStateChanged, GraphicChanged, HitsplatApplied, ItemSpawned, MenuOptionClicked } from "@runelite/api/events";
import { MenuAction } from "@runelite/api/MenuAction";
import type { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { INV, WORN } from "@runelite/api/gameval/InventoryID";
import { SA_ENERGY } from "@runelite/api/gameval/VarPlayerID";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import type { ProjectileLaunch } from "../../../common/projectiles/ProjectileLaunch";
import { subscribeProjectiles } from "../../../network/ServerConnection";
import { getCurrentTick } from "../../../network/serverConnection/timing";
import { SkillId } from "../../../rs/skill/skills";
import type { OsrsClient } from "../../OsrsClient";
import { ClientImpl } from "../../../runelite/impl/ClientImpl";
import { ShaderFxConfig } from "./ShaderFxConfig";
import { PRAYER_AURA_COLORS, type PlayerScreen, type ShaderFxRuntime, type ShaderFxSettings, ShaderFxState } from "./ShaderFxState";

/** The varp that holds poison and venom: positive while poisoned (over a million for venom), negative while an antipoison protects. */
const POISON_VARP = 102;
/**
 * The varbit holding the equipped weapon's category (the combat tab's weapon type): 3 bow,
 * 5 crossbow, 6 salamander, 7 chinchompa, 8 gun, 19 thrown.
 */
const WEAPON_TYPE_VARBIT = 357;
const RANGED_WEAPON_TYPES: ReadonlySet<number> = new Set([3, 5, 6, 7, 8, 19]);
/**
 * A ranged shot and a spell both send a projectile and a graphic on the player a few
 * milliseconds apart, in either order. With a ranged weapon the graphic is the draw-back, so it
 * is not a spell; anything else is a cast.
 */
const PROJECTILE_GRAPHIC_WINDOW_MS = 300;
/**
 * How long a clicked cast waits for its projectile. A spell with none (Ice Barrage) or a cast the server refused
 * leaves nothing to clear the click, and an auto-retaliated shot after it is no spell.
 */
const MANUAL_CAST_WAIT_MS = 10_000;
/** Clicks that start a new action in the world (loc, NPC, player and ground item ops, Walk here), ending a cast on its way. */
const WORLD_ACTIONS: ReadonlySet<number> = new Set([
    ...Array.from({ length: MenuAction.WALK }, (_, i) => i + 1),
    MenuAction.GAME_OBJECT_FIFTH_OPTION,
    MenuAction.PLAYER_FIRST_OPTION, MenuAction.PLAYER_SECOND_OPTION, MenuAction.PLAYER_THIRD_OPTION, MenuAction.PLAYER_FOURTH_OPTION,
    MenuAction.PLAYER_FIFTH_OPTION, MenuAction.PLAYER_SIXTH_OPTION, MenuAction.PLAYER_SEVENTH_OPTION, MenuAction.PLAYER_EIGHTH_OPTION,
]);

/** Ice spell graphics (Rush, Burst, Blitz, Barrage) that play on a frozen target. */
const ICE_GRAPHICS: ReadonlySet<number> = new Set([361, 363, 367, 369]);
/** Bind, Snare and Entangle graphics that play on a rooted target. */
const ENTANGLE_GRAPHICS: ReadonlySet<number> = new Set([181, 180, 179]);
/**
 * The graphics a teleport plays on the caster (standard 111, ancient 392, lunar 747, arceuus 1296,
 * tablet 678, scroll 1039). Animations are not used: the ancient teleport shares 1979 with the
 * ancient combat spells.
 */
const TELEPORT_GRAPHICS: ReadonlySet<number> = new Set([111, 392, 747, 1296, 678, 1039]);
/** A move this far in one game tick is a teleport: running covers two tiles. */
const TELEPORT_TILES = 6;
/** Ground item ownership values for a drop that is yours (TileItem.OWNERSHIP_SELF, OWNERSHIP_GROUP). */
const OWNERSHIP_SELF = 1;
const OWNERSHIP_GROUP = 3;
/**
 * A stack older than this when it comes into the scene was not just dropped: you walked up to one
 * you left, or the scene was loaded again.
 */
const FRESH_DROP_TICKS = 3;
/**
 * Game ticks a new stack waits before it is judged, so the inventory change that goes with your own
 * drop (or your death pile) has arrived, and how many ticks of inventory counts are remembered.
 */
const LOOT_SETTLE_TICKS = 2;
const INVENTORY_HISTORY_TICKS = 3;

/** A new stack of yours waiting to be told apart from your own drops. */
interface PendingLoot {
    itemId: number;
    quantity: number;
    value: number;
    ticks: number;
}

/** Reused for every frame's answer, so the haze's lookup makes no object of its own. */
const PLAYER_SCREEN: PlayerScreen = { u: 0.5, v: 0.5, radius: 0.1 };

/** Where the local player is on screen: the middle of their body, and half their height. */
function playerScreenOf(osrs: OsrsClient): PlayerScreen | undefined {
    const geometry = osrs.sceneGeometry;
    const canvas = (osrs.renderer as { canvas?: { width: number; height: number } } | undefined)?.canvas;
    const index = osrs.playerEcs.getIndexForServerId(osrs.controlledPlayerServerId | 0);
    if (!geometry || !canvas || !(canvas.width > 0) || !(canvas.height > 0) || index === undefined) return undefined;
    const x = osrs.playerEcs.getX(index) / 128;
    const y = osrs.playerEcs.getY(index) / 128;
    const ground = geometry.tileHeight(x, y, osrs.playerEcs.getLevel(index) | 0);
    // Heights are negative upwards; a player stands about a tile and a bit tall.
    const feet = geometry.worldToScreen(x, ground, y);
    const head = geometry.worldToScreen(x, ground - 1.35, y);
    if (!feet || !head) return undefined;
    PLAYER_SCREEN.u = (feet[0] + head[0]) / 2 / canvas.width;
    PLAYER_SCREEN.v = (feet[1] + head[1]) / 2 / canvas.height;
    PLAYER_SCREEN.radius = Math.abs(feet[1] - head[1]) / 2 / canvas.height;
    return PLAYER_SCREEN;
}

/** What the plugin reads from the game; tests replace it. */
export interface ShaderFxDeps {
    client: Client;
    /** The local player's server index, or -1 before login. */
    localPlayerId(): number;
    /** Milliseconds on a monotonic clock. */
    now(): number;
    /** Where the local player is on screen right now, if the scene can say. */
    playerScreen?(): PlayerScreen | undefined;
    /** The server tick the client is on, to tell a fresh drop from an old stack. Absent: ages are not checked. */
    currentTick?(): number;
    /** The server tick the newest stack of an item on a tile was made on. */
    createdTick?(tile: WorldPoint, itemId: number): number | undefined;
}

/**
 * Shader Effects: optional screen shaders for combat, magic and ranged. The plugin only watches
 * the game (hits, graphics, projectiles, stats) and keeps a few decaying impulses; each renderer
 * (117 HD, core WebGPU, WebGL) asks for them every frame through `shaderFx()` and draws the shader.
 */
export class ShaderFxPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Shader Effects",
        description: "Optional screen shaders for hits, magic, ranged and more. Works on every renderer.",
        tags: ["shader", "effects", "combat", "magic", "ranged", "bloom", "vignette", "post", "graphics", "hd"],
        enabledByDefault: false,
        configKey: "shaderfxplugin",
    };

    static config = ShaderFxConfig;
    static subscribe = { onGraphicChanged: {}, onHitsplatApplied: {}, onItemSpawned: {}, onMenuOptionClicked: {} };

    private readonly config = inject(ConfigManager).getConfig(ShaderFxConfig);
    private readonly deps: ShaderFxDeps;
    private readonly state = new ShaderFxState();
    private settings: ShaderFxSettings;
    private stopProjectiles?: () => void;
    /** The graphics playing on the local player at the last change, each by its id and the cycle it starts. */
    private graphics = new Set<string>();
    private lastProjectileAt = -1e9;
    /** When a spell cast on an NPC or player was clicked whose projectile has not left yet. */
    private manualCastAt = -1e9;
    /** When the last manually cast spell's projectile left. */
    private lastSpellProjectileAt = -1e9;
    private lastSpec = -1;
    private levelTotal = -1;
    private lastX = -1;
    private pendingLoot: PendingLoot[] = [];
    /** How many of each item the inventory and worn items held at each of the last few ticks, newest first. */
    private readonly inventoryHistory: Map<number, number>[] = Array.from({ length: INVENTORY_HISTORY_TICKS }, () => new Map());
    private lastY = -1;

    private readonly runtime: ShaderFxRuntime = {
        fill: (out) => {
            // The haze follows the player, so its screen spot is read every frame it shows.
            if (this.settings.prayerAura && this.state.hasPrayerAura()) this.state.setPlayerScreen(this.deps.playerScreen?.());
            return this.state.fill(out, this.settings, this.deps.now());
        },
        // With the intensity at 0 nothing is drawn, so there is no silhouette to draw either.
        wantsPlayerMask: () => this.settings.intensity > 0 && this.settings.prayerAura && this.state.hasPrayerAura(),
    };

    constructor(deps?: ShaderFxDeps) {
        super();
        if (deps) {
            this.deps = deps;
        } else {
            const osrs = inject<OsrsClient>(CLIENT_TOKEN);
            this.deps = {
                client: new ClientImpl(osrs),
                localPlayerId: () => osrs.controlledPlayerServerId | 0,
                now: () => performance.now(),
                playerScreen: () => playerScreenOf(osrs),
                currentTick: () => getCurrentTick(),
                createdTick: (tile, itemId) => osrs.groundItems?.getStacksAt(tile.getX(), tile.getY(), tile.getPlane())
                    .filter((stack) => stack.itemId === itemId)
                    .reduce<number | undefined>((newest, { createdTick }) => Math.max(newest ?? -1, createdTick ?? -1), undefined),
            };
        }
        this.settings = this.readConfig();
    }

    protected override async startUp(): Promise<void> {
        this.settings = this.readConfig();
        this.state.reset();
        this.resetBaselines();
        // A baseline for the first drop, so dropping an item the moment the plugin turns on is not loot.
        this.recordInventory();
        this.newGraphics();
        // ProjectileMoved only comes once a projectile flies, too late to tell its shooter's graphic from a spell's.
        this.stopProjectiles = subscribeProjectiles((launch) => this.onProjectile(launch));
    }

    protected override async shutDown(): Promise<void> {
        this.stopProjectiles?.();
        this.stopProjectiles = undefined;
        this.pendingLoot.length = 0;
        for (const counts of this.inventoryHistory) counts.clear();
        this.state.reset();
    }

    /** The post chain's handle, only while the plugin is on. */
    shaderFx(): ShaderFxRuntime | undefined {
        return this.isEnabled() ? this.runtime : undefined;
    }

    onConfigChanged(): void {
        this.settings = this.readConfig();
    }

    onGameStateChanged(event: GameStateChanged): void {
        const state = event.getGameState();
        if (state === GameState.LOGGED_IN) return;
        this.state.reset();
        this.resetBaselines();
    }

    onHitsplatApplied(event: HitsplatApplied): void {
        const actor = event.getActor();
        const damage = event.getHitsplat().getAmount();
        const now = this.deps.now();
        if (actor === this.deps.client.getLocalPlayer()) this.state.hitTaken(damage, this.settings.bigHitDamage, now);
        // Any hit on an NPC counts as one you landed.
        else if (typeof (actor as NPC).getComposition === "function") this.state.hitDealt(damage, this.settings.dealMinDamage, now);
    }

    /** Polls what has no event: hitpoints, special energy, poison and levels. */
    onGameTick(): void {
        if (!this.isEnabled()) return;
        const client = this.deps.client;
        const now = this.deps.now();
        this.state.setHealth(client.getBoostedSkillLevel(SkillId.Hitpoints), client.getRealSkillLevel(SkillId.Hitpoints));
        // Positive while poisoned; negative is the antipoison's immunity timer, not poison.
        this.state.setPoisoned(client.getVarpValue(POISON_VARP) > 0);

        const spec = client.getVarpValue(SA_ENERGY);
        if (this.lastSpec >= 0 && spec < this.lastSpec) this.state.specUsed(now);
        this.lastSpec = spec;

        let total = 0;
        for (let skill = 0; skill <= SkillId.Sailing; skill++) total += client.getRealSkillLevel(skill as SkillId);
        if (this.levelTotal >= 0 && total > this.levelTotal) this.state.levelUp(now);
        this.levelTotal = total;

        this.state.setPrayerAura(this.prayerAura());
        this.watchTeleport(now);
        this.settleLoot(now);
    }

    /** The colour of the active prayers with an aura, blended; undefined when none is on. */
    private prayerAura(): [number, number, number] | undefined {
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (const [varbit, cr, cg, cb] of PRAYER_AURA_COLORS) {
            if (this.deps.client.getVarbitValue(varbit) <= 0) continue;
            r += cr;
            g += cg;
            b += cb;
            count++;
        }
        return count > 0 ? [r / count, g / count, b / count] : undefined;
    }

    /**
     * A teleport has no event of its own, so a long jump between two ticks is its landing, but only
     * while a teleport graphic has started one: ladders, trapdoors, instances and boats also jump.
     */
    private watchTeleport(now: number): void {
        const point = this.deps.client.getLocalPlayer()?.getWorldLocation();
        if (!point) return;
        const x = point.getX();
        const y = point.getY();
        if (this.lastX >= 0 && Math.max(Math.abs(x - this.lastX), Math.abs(y - this.lastY)) >= TELEPORT_TILES) {
            if (this.state.teleportWinding(now)) this.state.teleported(now);
        }
        this.lastX = x;
        this.lastY = y;
    }

    /** A new stack of yours worth the threshold starts the loot flash. */
    onItemSpawned(event: ItemSpawned): void {
        const item = event.getItem();
        if (item.getOwnership() !== OWNERSHIP_SELF && item.getOwnership() !== OWNERSHIP_GROUP) return;
        // The tick is 0 until the first tick message arrives, and the login's stacks come before it, so
        // nothing that arrives then can be told from a drop and none of it counts.
        const tick = this.deps.currentTick?.();
        if (tick !== undefined && !(tick > 0)) return;
        const created = this.deps.createdTick?.(event.getTile().getWorldLocation(), item.getId()) ?? -1;
        if (tick !== undefined && created >= 0 && tick - created > FRESH_DROP_TICKS) return;
        const quantity = item.getQuantity();
        const price = this.deps.client.getItemDefinition(item.getId())?.getPrice() ?? 0;
        if (this.pendingLoot.length < 32) this.pendingLoot.push({ itemId: item.getId(), quantity, value: price * quantity, ticks: 0 });
    }

    /**
     * Judges the new stacks of yours a couple of ticks after they appear: one whose item just left
     * your inventory or worn items is a drop of your own or your death pile, not loot. Then
     * remembers this tick's counts for the next ones.
     */
    private settleLoot(now: number): void {
        const client = this.deps.client;
        if (!this.settings.lootFlash) {
            this.pendingLoot.length = 0;
            return;
        }
        for (let i = this.pendingLoot.length - 1; i >= 0; i--) {
            const loot = this.pendingLoot[i];
            if (++loot.ticks < LOOT_SETTLE_TICKS) continue;
            this.pendingLoot.splice(i, 1);
            let before = 0;
            for (const counts of this.inventoryHistory) before = Math.max(before, counts.get(loot.itemId) ?? 0);
            const held = (client.getItemContainer?.(INV)?.count(loot.itemId) ?? 0)
                + (client.getItemContainer?.(WORN)?.count(loot.itemId) ?? 0);
            if (before - held >= loot.quantity) continue;
            this.state.lootDropped(loot.value, this.settings.lootFlashValue, now);
        }
        this.recordInventory();
    }

    /** Remembers what the inventory and worn items hold now: the oldest history map is refilled. */
    private recordInventory(): void {
        const client = this.deps.client;
        const newest = this.inventoryHistory.pop()!;
        this.inventoryHistory.unshift(newest);
        newest.clear();
        for (const id of [INV, WORN]) {
            const items = client.getItemContainer?.(id)?.getItems();
            if (!items) continue;
            for (const item of items) {
                if (item.getId() >= 0) newest.set(item.getId(), (newest.get(item.getId()) ?? 0) + item.getQuantity());
            }
        }
    }

    /** The graphics that came onto the local player since the last call. */
    private newGraphics(): number[] {
        // Web clients before 0.1.322 have no getSpotAnims.
        const playing = this.deps.client.getLocalPlayer()?.getSpotAnims?.() ?? [];
        const key = (graphic: (typeof playing)[number]) => `${graphic.getId()}:${graphic.getStartCycle()}`;
        const fresh = playing.filter((graphic) => !this.graphics.has(key(graphic)));
        this.graphics = new Set(playing.map(key));
        return fresh.map((graphic) => graphic.getId());
    }

    onGraphicChanged(event: GraphicChanged): void {
        if (event.getActor() === this.deps.client.getLocalPlayer()) for (const graphic of this.newGraphics()) this.graphicStarted(graphic);
    }

    private graphicStarted(graphic: number): void {
        const now = this.deps.now();
        // The target-side graphics of freezing and rooting spells are statuses, not casts.
        if (ICE_GRAPHICS.has(graphic)) return this.state.frozen(now);
        if (ENTANGLE_GRAPHICS.has(graphic)) return this.state.entangled(now);
        if (TELEPORT_GRAPHICS.has(graphic)) return this.state.teleportStarted(now);
        // A ranged weapon's draw-back plays right with its projectile: not a spell, unless that was a manual cast's.
        if (this.rangedWeapon() && !this.manualCast(now) && now - this.lastProjectileAt < PROJECTILE_GRAPHIC_WINDOW_MS) return;
        this.state.cast(graphic, now, this.settings);
    }

    private onProjectile({ source, target }: ProjectileLaunch): void {
        // The server only names a shooter that is an NPC or seated: a standing player's shot starts on their tile.
        // So does a spell that falls on them, a Barrage say.
        const id = this.deps.localPlayerId();
        const point = this.deps.client.getLocalPlayer()?.getWorldLocation();
        const isMine = source.actor
            ? source.actor.kind === "player" && source.actor.serverId === id
            : source.tileX === point?.getX() && source.tileY === point.getY() && source.plane === point.getPlane()
                && !(target.actor?.kind === "player" && target.actor.serverId === id);
        if (!isMine) return;
        const now = this.deps.now();
        // A spell cast by hand while wielding a bow sends the spell's projectile, not a shot.
        if (this.manualCastPending(now)) {
            this.manualCastAt = -1e9;
            this.lastSpellProjectileAt = now;
            return;
        }
        this.lastProjectileAt = now;
        // Only a ranged weapon's shot is ranged focus; a spell's projectile is a cast.
        if (!this.rangedWeapon()) return;
        this.state.cancelCast();
        this.state.rangedFired(now);
    }

    /**
     * "Cast" on an NPC or player marks the next projectile, within MANUAL_CAST_WAIT_MS, as the spell's;
     * any other click in the world gives the cast up.
     */
    onMenuOptionClicked(event: MenuOptionClicked): void {
        // Web clients before 0.1.322 call their own hook of this name, with a plain object.
        if (!("getMenuEntry" in event)) return;
        const action = event.getMenuAction();
        if (action === MenuAction.WIDGET_TARGET_ON_NPC || action === MenuAction.WIDGET_TARGET_ON_PLAYER) this.manualCastAt = this.deps.now();
        else if (WORLD_ACTIONS.has(action)) this.manualCastAt = -1e9;
    }

    /** Whether a graphic now belongs to a manual cast: one is on its way, or its projectile just left. */
    private manualCast(now: number): boolean {
        return this.manualCastPending(now) || now - this.lastSpellProjectileAt < PROJECTILE_GRAPHIC_WINDOW_MS;
    }

    private manualCastPending(now: number): boolean {
        return now - this.manualCastAt < MANUAL_CAST_WAIT_MS;
    }

    private rangedWeapon(): boolean {
        return RANGED_WEAPON_TYPES.has(this.deps.client.getVarbitValue(WEAPON_TYPE_VARBIT));
    }

    private resetBaselines(): void {
        this.lastSpec = -1;
        this.levelTotal = -1;
        this.lastX = this.lastY = -1;
        this.manualCastAt = -1e9;
        this.pendingLoot.length = 0;
        for (const counts of this.inventoryHistory) counts.clear();
    }

    private readConfig(): ShaderFxSettings {
        const c = this.config;
        return {
            intensity: Math.max(0, Math.min(200, c.intensity() | 0)) / 100,
            damageVignette: c.damageVignette(),
            damageColor: c.damageColor() >>> 0,
            hitChromatic: c.hitChromatic(),
            hitShake: c.hitShake(),
            hitShockwave: c.hitShockwave(),
            hitGlitch: c.hitGlitch(),
            bigHitDamage: c.bigHitDamage(),
            lowHealth: c.lowHealth(),
            lowHealthPercent: c.lowHealthPercent(),
            dealPunch: c.dealPunch(),
            dealMinDamage: c.dealMinDamage(),
            specFlash: c.specFlash(),
            castGlow: c.castGlow(),
            castColor: c.castColor() >>> 0,
            castHueFromGraphic: c.castHueFromGraphic(),
            rangedFocus: c.rangedFocus(),
            levelUpBurst: c.levelUpBurst(),
            poisonTint: c.poisonTint(),
            colorGrade: c.colorGrade(),
            filmGrain: c.filmGrain(),
            scanlines: c.scanlines(),
            staticVignette: c.staticVignette(),
            staticChromatic: c.staticChromatic(),
            sharpen: c.sharpen(),
            tiltShift: c.tiltShift(),
            pixelate: c.pixelate(),
            posterize: c.posterize(),
            inkOutlines: c.inkOutlines(),
            prayerAura: c.prayerAura(),
            freezeEffect: c.freezeEffect(),
            thornsEffect: c.thornsEffect(),
            teleportWarp: c.teleportWarp(),
            lootFlash: c.lootFlash(),
            lootFlashValue: Math.max(1, Number(c.lootFlashValue()) | 0),
        };
    }
}
