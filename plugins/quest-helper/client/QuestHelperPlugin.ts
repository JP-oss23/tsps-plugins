import { subscribeSpot } from "../../../network/serverConnection/subscriptions/audio";
import { attribution, evaluate, guideFor, guides, progressOf, progressVarbits, sourceCommit, type Session } from "./engine/Guide";
import { parseHelperCatalog, type HelperCatalog } from "./QuestHelperProtocol";
import { createElement, type ReactNode } from "react";
import { ChatMessage, ConfigChanged, GameStateChanged, PluginChanged, PluginMessage } from "@runelite/api/events";
import { GameState } from "@runelite/api/GameState";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { ClientToolbar } from "@runelite/client/ui/ClientToolbar";
import type { NavigationButton } from "@runelite/client/ui/NavigationButton";
import * as connection from "../../../network/serverConnection/connection/send";
import { encodeChunkedPluginMessage, ChunkedPluginMessageAssembler } from "../../../common/network/ChunkedPluginMessages";
import { getLatestSkills, getLatestRunEnergy, subscribeBank } from "../../../network/ServerConnection";
import type { OsrsClient } from "../../OsrsClient";
import { ClientState } from "../../ClientState";
import type { HelperPluginMessage, OrderedClientEvent, ReadonlyClientSnapshot, WorldTile } from "./QuestHelperProtocol";
import { ENGINE_CONFIG_KEYS, LEGACY_CONFIG_KEYS, QuestHelperConfig } from "./QuestHelperConfig";
import type { LocOutline, NpcOutline, ScriptCallbackEvent, WidgetOverlay, WorldMapOverlayContext } from "../ClientPluginManager";
import type { Cs2Vm } from "../../../rs/cs2/Cs2Vm";
import type { WidgetActionEvent } from "../../widgets/widgetActionPayload";
import { osrsBankTagsClient } from "../banktags/bankClient";
import { QuestHelperBankTab } from "./QuestHelperBankTab";
import { QuestHelperGrandExchange, SEARCHBOX_LOADED } from "./QuestHelperGrandExchange";
import { MESLAYERINPUT } from "@runelite/api/gameval/VarClientID";
import type { SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import type { MenuTransformContext } from "../../../ui/menu/menuTransforms";
import { applyChoiceRules, QuestHelperItemOverlay, QuestHelperPanelOverlay, QuestHelperSceneOverlay, questLocOutlines, questNpcOutlines, type OverlaySettings, type OverlaySource, QuestHelperWidgetHintOverlay } from "./QuestHelperOverlays";
import { questListMenuEntries, QUEST_LIST_GROUP } from "./QuestHelperMenus";
import { QuestHelperMapImages, QuestHelperWorldMapPoint, worldMapArrowRotation, trimToSubImage } from "./QuestHelperWorldMapPoint";
import { WorldMapPointManager } from "@runelite/client/ui/overlay/worldmap/WorldMapPointManager";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { IndexType } from "../../../rs/cache/IndexType";
import { SpriteLoader } from "../../../rs/sprite/SpriteLoader";
import { spriteToCanvas } from "../../../ui/item/ItemIcon";
import { ASSISTANCE_LEVELS, FILTER_SKILLS, type AssistanceLevel } from "./QuestHelperOrdering";
import { QuestHelperSession } from "./QuestHelperSession";
import { QuestHelperEvents } from "./QuestHelperEvents";
import { QuestHelperWait, collectHelperNpc, collectQuestHelperSnapshot } from "./QuestHelperSnapshot";
import { OwnedTileHighlights, resolveTargetTiles, setQuestLocSizes } from "./QuestHelperHighlights";
import { createQuestHelperNavigationButton, QuestHelperOverlay } from "./QuestHelperPanel";
import { collectQuestHelperDefinitions } from "./QuestHelperDefinitions";
import { collectQuestHelperGeometry, type HelperTerrain } from "./QuestHelperGeometry";
import { QuestHelperSceneCache } from "./QuestHelperSceneCache";
import { SnapshotReuse } from "./QuestHelperReuse";
import {questDirection} from "./QuestHelperNavigation";
import {drawQuestMapRoute,MAX_RENDER_SIZE,QuestHelperMinimapArrowOverlay,QuestHelperWorldArrowOverlay} from "./QuestHelperArrows";
/** QuestHelperConfig.QUEST_BACKGROUND_GROUP: per-profile state the sidebar keeps. */
const BACKGROUND_GROUP = "questhelpervars";
/** SpriteID.SideiconsInterface.QUESTS. */
const SIDEICONS_INTERFACE_QUESTS = 776;
export type QuestHelperSettings = OverlaySettings & {
    autoStartQuests: boolean; autoOpenSidebar: boolean; stewBoosts: boolean; showFullRequirements: boolean; hideQuestRewards: boolean;
    outlineFeathering: number; showMiniMapArrow: boolean; haveMinimapArrowFlash: boolean; showWorldLines: boolean; showWidgetHints: boolean;
    solvePuzzles: boolean; showWorldMapPoint: boolean; useShortestPath: boolean; passColour: number; failColour: number; partialSuccessColour: number; boostColour: number;
    orderListBy: string; filterListBy: string; difficulty: string; showCompletedQuests: boolean;
};
export class QuestHelperPlugin extends Plugin {
    static readonly attribution = attribution;
    static descriptor: PluginDescriptor = { name: "Quest Helper", description: "Read-only guided quest steps, requirements and highlights from the local Quest Helper engine.", tags: ["quests", "guide", "offline"], enabledByDefault: false, configKey: "questhelperplugin" };
    static config = QuestHelperConfig;
    private readonly client = inject<OsrsClient>(CLIENT_TOKEN);
    private readonly configManager = inject(ConfigManager);
    private readonly eventBus = inject(EventBus);
    private readonly toolbar = inject(ClientToolbar);
    private readonly worldMapPointManager = inject(WorldMapPointManager);
    /** DetailedQuestStep.mapPoint: the started step's marker on the world map. */
    private mapPoint?: QuestHelperWorldMapPoint;
    private questImage: HTMLCanvasElement | null = null;
    private readonly mapImages = new QuestHelperMapImages(() => this.questImage ??= this.loadQuestImage());
    /** Whether the engine last asked Shortest Path for a route (so stopping can clear it). */
    /** The route last shown, replayed when Shortest Path starts after the step posted it. */
    private lastRoute?: HelperPluginMessage;
    /** QuestBankTab: the "quest-helper" bank tab. */
    private readonly bankTab = new QuestHelperBankTab(osrsBankTagsClient(this.client), {
        selectedQuestName: () => this.bankTabQuestName(),
        bankTab: () => this.getState().result?.bankTab,
        sendChatMessage: message => this.client.addGameMessage?.(message),
    });
    private lastBankTab = "";
    /** QuestGrandExchangeInterface: "View missing items" by the Grand Exchange's item search. */
    private readonly grandExchange = new QuestHelperGrandExchange(osrsBankTagsClient(this.client), {
        selectedQuestName: () => this.bankTabQuestName(),
        solvePuzzles: () => this.getConfig().solvePuzzles,
        stepItems: () => this.getState().result?.activeStep?.geItems,
        missingItems: () => this.getState().result?.bankTab?.missingItems,
        playerLocation: () => {
            const tile = this.client.getControlledPlayerMovementTile?.();
            return tile ? { x: tile.tileX, y: tile.tileY, plane: ClientState.plane } : undefined;
        },
    });
    private readonly onItemSearch = () => (this.isStarted() && this.isEnabled() ? this.guardBankTab(() => this.grandExchangeSearched()) ?? false : false);
    private scriptVm?: Cs2Vm;
    private readonly onScriptPre = (id: number) => { if (this.isStarted() && this.isEnabled()) this.guardBankTab(() => this.bankTab.onScriptPreFired(id)); };
    private local: Session = {};
    private remoteCatalog?: HelperCatalog;
    private readonly session = new QuestHelperSession(data => this.signal(data));
    private readonly assembly = new ChunkedPluginMessageAssembler();
    /** Large, rarely changing snapshot sections the server already holds (sent by digest). */
    private readonly reuse = new SnapshotReuse();
    private readonly sceneCache = new QuestHelperSceneCache();
    private readonly events = new QuestHelperEvents();
    private readonly highlights = new OwnedTileHighlights(this.client.tileHighlightManager, 60001);
    /** DetailedQuestStep.currentRender: game ticks modulo MAX_RENDER_SIZE, for the flashing arrows. */
    private arrowRender = 0;
    private nav?: NavigationButton;
    private cleanup: (() => void)[] = [];
    private tick = 0;
    private lastSent = 0;
    private pendingSince = 0;
    private snapshot?: ReadonlyClientSnapshot;
    private account = "";
    private knownBank = false;
    private faulted = false;
    private readonly requiredVarbits = new Set<number>();
    private readonly itemDefinitionIds = new Set<number>();
    private readonly objectDefinitionIds = new Set<number>();
    private readonly npcDefinitionIds = new Set<number>();
    private geometryRequested = false;
    private readonly overlaySource: OverlaySource = {
        active: () => this.isStarted() && this.isEnabled() && this.getState().result?.status === "active" && !!this.snapshot,
        step: () => this.getState().result?.activeStep,
        snapshot: () => this.snapshot,
        settings: () => this.getConfig(),
        client: () => this.client,
        overlayPanel: () => this.getState().result?.overlayPanel,
        questBankTabOpen: () => this.bankTab.questTabActive,
    };
    private readonly overlays: WidgetOverlay[] = [new QuestHelperSceneOverlay(this.overlaySource), new QuestHelperItemOverlay(this.overlaySource), new QuestHelperWidgetHintOverlay(this.overlaySource), new QuestHelperPanelOverlay(this.overlaySource), new QuestHelperWorldArrowOverlay(this.overlaySource, () => this.getConfig(), () => this.arrowRender), new QuestHelperMinimapArrowOverlay(this.overlaySource, () => this.getConfig(), () => this.arrowRender)];
    subscribe = this.session.subscribe;
    getState = this.session.getState;
    getSnapshot(): ReadonlyClientSnapshot | undefined { return this.snapshot; }
    getDirection() {
        if(!this.getConfig().showMiniMapArrow || this.getState().result?.status!=="active" || !this.snapshot)return null;
        const tile=this.client.getControlledPlayerMovementTile();
        if(!tile)return null;
        const targets=this.getState().result?.activeStep?.targets??[];
        const npcs=this.snapshot.npcs.map(npc=>{
            if(!targets.some(t=>t.kind==='npc'&&(t.id===(npc.transformedId??npc.id)||t.ids?.includes(npc.transformedId??npc.id))))return npc;
            try{return collectHelperNpc(this.client,npc.ecsIndex);}catch{return npc;}
        });
        return questDirection(this.getState().result?.activeStep,{...this.snapshot,npcs,localPlayer:{...this.snapshot.localPlayer,x:tile.tileX,y:tile.tileY,plane:ClientState.plane}});
    }
    private lastChoice?: object;
    onPostClientTick():void {
        // Mouse and keyboard selections both set this marker until the server replies.
        const choice = this.client.widgetManager?.meslayerContinueWidget;
        if (choice && choice !== this.lastChoice && choice.parentUid === ((219 << 16) | 1) && choice.text && this.localGuide())
            this.record({ type: "dialogueChoice", tick: this.tick, text: choice.text.replace(/<[^>]*>/g, "") });
        this.lastChoice = choice ?? undefined;
        this.listenForScripts();
        const config=this.getConfig();
        const step=this.overlaySource.active()?this.getState().result?.activeStep:undefined;
        const mouse=this.client.inputManager?{x:this.client.inputManager.mouseX,y:this.client.inputManager.mouseY}:undefined;
        if(config.showTextHighlight&&step?.choiceRules?.length)applyChoiceRules(this.client.widgetManager,step.choiceRules,config.textHighlightColor,mouse);
        this.setMapPoint(config.showWorldMapPoint?step?.mapPoint:undefined);
    }
    /** DetailedQuestStep.startUp/shutDown: one marker at the started step's defined point. */
    private setMapPoint(tile: WorldTile | undefined): void {
        const current = this.mapPoint?.getWorldPoint();
        if (tile && current && current.x === tile.x && current.y === tile.y && current.plane === tile.plane) return;
        if (!tile && !this.mapPoint) return;
        if (this.mapPoint) this.worldMapPointManager.remove(this.mapPoint);
        this.mapPoint = tile ? new QuestHelperWorldMapPoint(new WorldPoint(tile.x, tile.y, tile.plane), this.mapImages) : undefined;
        if (this.mapPoint) this.worldMapPointManager.add(this.mapPoint);
    }
    /** DetailedQuestStep.renderMapArrows: with the minimap arrow on, the edge arrow points at the step. */
    drawWorldMap(context: WorldMapOverlayContext): void {
        if (this.overlaySource.active() && this.getConfig().showWorldLines)
            drawQuestMapRoute(context, this.overlaySource.step(), this.getConfig().targetOverlayColor);
        if (!this.mapPoint || !this.getConfig().showMiniMapArrow) return;
        const point = this.mapPoint.getWorldPoint();
        const rotation = worldMapArrowRotation(context.bounds, context.worldToScreen(point.x, point.y, point.plane));
        if (rotation !== null) this.mapPoint.rotateArrow(rotation);
    }
    /** QuestStep.getQuestImage: spriteManager.getSprite(SpriteID.SideiconsInterface.QUESTS, 0). */
    private loadQuestImage(): HTMLCanvasElement | null {
        if (typeof document === "undefined") return null;
        try {
            const index = this.client.cacheSystem?.getIndex(IndexType.DAT2.sprites);
            const frame = index ? SpriteLoader.loadIntoIndexedSprites(index, SIDEICONS_INTERFACE_QUESTS)?.[0] : undefined;
            return frame ? spriteToCanvas(trimToSubImage(frame)) : null;
        } catch {
            return null;
        }
    }
    widgetOverlays(): WidgetOverlay[] { return this.isStarted() && this.isEnabled() ? this.overlays : []; }
    npcOutlines(): NpcOutline[] { return questNpcOutlines(this.overlaySource); }
    locOutlines(): LocOutline[] { return questLocOutlines(this.overlaySource); }
    /** QuestMenuHandler: Start/Stop Quest Helper on a quest of the quest list. */
    transformMenuEntries(entries: SimpleMenuEntry[], context: MenuTransformContext): SimpleMenuEntry[] {
        if (!this.isStarted() || !this.isEnabled() || context.surface !== "widget" || !context.menu || (context.widgetId >>> 16) !== QUEST_LIST_GROUP) return entries;
        const state = this.getState();
        return questListMenuEntries(entries, state.catalog?.quests ?? [], state.selected, state.variant, (key, variant) => this.selectQuest(key, variant));
    }
    /** Marks a sidebar section complete or incomplete (QuestStepPanel's lock box). */
    lockSection(section: number, locked: boolean): void { this.session.lockSection(section, locked); }
    getConfig(): QuestHelperSettings {
        const c = this.configManager.getConfig(QuestHelperConfig);
        return {
            autoStartQuests: c.autoStartQuests(), autoOpenSidebar: c.autoOpenSidebar(), showOverlay: c.showOverlay(), stewBoosts: c.stewBoosts(),
            showFullRequirements: c.showFullRequirements(), hideQuestRewards: c.hideQuestRewards(), showTextHighlight: c.showTextHighlight(),
            showSymbolOverlay: c.showSymbolOverlay(), highlightStyleNpcs: String(c.highlightStyleNpcs()), highlightStyleObjects: String(c.highlightStyleObjects()),
            highlightStyleGroundItems: String(c.highlightStyleGroundItems()), highlightStyleInventoryItems: String(c.highlightStyleInventoryItems()),
            outlineThickness: Number(c.outlineThickness()), outlineFeathering: Number(c.outlineFeathering()), showMiniMapArrow: c.showMiniMapArrow(),
            haveMinimapArrowFlash: c.haveMinimapArrowFlash(), showWorldLines: c.showWorldLines(), showWidgetHints: c.showWidgetHints(), solvePuzzles: c.solvePuzzles(),
            showWorldMapPoint: c.showWorldMapPoint(), useShortestPath: c.useShortestPath(), textHighlightColor: c.textHighlightColor() >>> 0, targetOverlayColor: c.targetOverlayColor() >>> 0,
            passColour: c.passColour() >>> 0, failColour: c.failColour() >>> 0, partialSuccessColour: c.partialSuccessColour() >>> 0, boostColour: c.boostColour() >>> 0,
            orderListBy: String(c.orderListBy()), filterListBy: String(c.filterListBy()), difficulty: String(c.difficulty()), showCompletedQuests: c.showCompletedQuests(),
        };
    }
    /** Writes one setting through the config manager (the sidebar's dropdowns and presets). */
    setConfig(key: keyof QuestHelperSettings, value: string | number | boolean): void {
        if (QuestHelperConfig.items[key]) this.configManager.setConfigValue(QuestHelperConfig, key, value);
    }
    /** AssistanceLevel.setTo*Assistance: writes a preset and remembers which one was chosen. */
    applyAssistance(level: AssistanceLevel): void {
        for (const [key, value] of Object.entries(ASSISTANCE_LEVELS[level])) this.setConfig(key as keyof QuestHelperSettings, value);
        this.configManager.setConfiguration(QuestHelperConfig.group, "assistanceLevel", level);
        this.configManager.setConfiguration(BACKGROUND_GROUP, "selected-assist-level", "true");
    }
    assistanceLevel(): string | undefined { return this.configManager.getConfiguration(QuestHelperConfig.group, "assistanceLevel"); }
    /** Upstream asks for an assistance level the first time a quest is opened. */
    assistanceChosen(): boolean { return this.configManager.getConfiguration(BACKGROUND_GROUP, "selected-assist-level") === "true"; }
    /** SkillIconButton: skills whose quests the list hides ("skillfilter<Skill>"). */
    filteredSkills(): Set<string> {
        return new Set(FILTER_SKILLS.filter(skill => this.configManager.getConfiguration(BACKGROUND_GROUP, `skillfilter${skill}`) === "true"));
    }
    setSkillFiltered(skill: string, filtered: boolean): void {
        this.configManager.setConfiguration(BACKGROUND_GROUP, `skillfilter${skill}`, filtered ? "true" : "false");
        this.session.touch();
    }
    /** QuestHelperConfig values the engine reads, by their upstream key names. */
    private engineConfig(): Record<string, boolean | number> {
        const settings = this.getConfig() as unknown as Record<string, boolean | number>;
        const out: Record<string, boolean | number> = {};
        for (const key of ENGINE_CONFIG_KEYS) out[QuestHelperConfig.items[key]?.keyName ?? key] = settings[key];
        return out;
    }
    /** One-shot copy of the earlier port's keys onto their upstream replacements. */
    private migrateLegacyConfig(): void {
        const group = QuestHelperConfig.group;
        for (const [legacy, current] of Object.entries(LEGACY_CONFIG_KEYS)) {
            const value = this.configManager.getConfiguration(group, legacy);
            if (value === undefined) continue;
            const item = QuestHelperConfig.items[current];
            const key = item?.keyName ?? current;
            if (this.configManager.getConfiguration(group, key) === undefined)
                this.configManager.setConfiguration(group, key, item?.color && /^#[0-9a-f]{6}$/i.test(value) ? `#ff${value.slice(1)}` : value);
            this.configManager.unsetConfiguration(group, legacy);
        }
        if (this.configManager.getConfiguration(group, "highlightTiles") === "false") {
            for (const key of ["highlightStyleNpcs", "highlightStyleObjects", "highlightStyleGroundItems"])
                if (this.configManager.getConfiguration(group, key) === undefined) this.configManager.setConfiguration(group, key, "NONE");
        }
        this.configManager.unsetConfiguration(group, "highlightTiles");
    }
    protected async startUp(): Promise<void> {
        this.migrateLegacyConfig();
        setQuestLocSizes(id => { const loc = this.client.locTypeLoader?.load(id); return loc ? [loc.sizeX, loc.sizeY] : [1, 1]; });
        this.session.engineConfig = () => this.engineConfig();
        // The quest bank tab (and its missing items) is evaluated while the bank is open, or by the
        // Grand Exchange for its item search.
        this.session.wantsBankTab = () => !this.bankTab.isHidden() || !this.grandExchange.notAtGE();
        const config = this.configManager.getConfig(QuestHelperConfig);
        this.session.select(config.selectedQuest(), config.helperVariant() || undefined);
        if (this.localGuide()) this.updateLocalRoute();
        this.nav = createQuestHelperNavigationButton(this);
        this.toolbar.addNavigation(this.nav);
        this.cleanup.push(this.session.subscribe(() => {this.refreshHighlights();}));
        this.faulted = false;
    }
    protected async shutDown(): Promise<void> {
        this.clearRoute();
        this.bankTab.destroy();
        this.grandExchange.destroy();
        this.scriptVm?.scriptPreListeners.delete(this.onScriptPre);
        this.scriptVm?.itemSearchListeners.delete(this.onItemSearch);
        this.scriptVm = undefined;
        this.session.close();
        this.clearRuntime();
        for (const cleanup of this.cleanup)
            cleanup();
        this.cleanup = [];
        if (this.nav)
            this.toolbar.removeNavigation(this.nav);
        this.nav = undefined;
    }
    selectQuest(key: string, variant?: string): void {
        this.configManager.setConfiguration(QuestHelperConfig.group, "selectedQuest", key);
        this.configManager.setConfiguration(QuestHelperConfig.group, "helperVariant", variant ?? "");
        this.events.clear();
        this.assembly.clear();
        this.requiredVarbits.clear();
        this.faulted = false;
        this.lastSent = 0;
        this.itemDefinitionIds.clear();
        this.objectDefinitionIds.clear();
        this.npcDefinitionIds.clear();
        this.geometryRequested = false;
        // The old quest's steps shut down: DetailedQuestStep.removeShortestPath.
        this.clearRoute();
        this.session.select(key, variant);
        this.refreshHighlights();
        // QuestBankTab.shutDown, then startUp for the new quest.
        this.lastBankTab = "";
        this.bankTab.destroy();
        this.bankTab.init();
        this.grandExchange.destroy();
    }
    /** QuestHelperPlugin.getSelectedQuest().getQuest().getName(), or null with no quest selected. */
    private bankTabQuestName(): string | null {
        const state = this.getState();
        if (!state.selected) return null;
        return state.result?.overview?.name ?? state.catalog?.quests.find(q => q.questKey === state.selected)?.name ?? state.selected;
    }
    /** QuestBankTab.onGrandExchangeSearched: "quest-helper" searches list the quest's items. */
    private grandExchangeSearched(): boolean {
        const vm = this.scriptVm;
        if (!vm) return false;
        const input = String(this.client.varManager.getVarcString?.(MESLAYERINPUT) ?? "");
        const results = this.grandExchange.searchResults(input, id => this.client.objTypeLoader?.load?.(id)?.isTradable === true);
        if (!results) return false;
        vm.itemSearchIndex = 0;
        vm.itemSearchCount = results.length;
        vm.itemSearchResults = results;
        return true;
    }
    /** ScriptPreFired on the client's current VM (it builds its VM after plugins start). */
    private listenForScripts(): void {
        const vm = (this.client as any).cs2Vm as Cs2Vm | undefined;
        if (!vm || vm === this.scriptVm) return;
        this.scriptVm?.scriptPreListeners.delete(this.onScriptPre);
        this.scriptVm?.itemSearchListeners.delete(this.onItemSearch);
        vm.scriptPreListeners.add(this.onScriptPre);
        vm.itemSearchListeners.add(this.onItemSearch);
        this.scriptVm = vm;
    }
    onScriptFinished(scriptId: number): void {
        if (!this.isStarted() || !this.isEnabled()) return;
        this.guardBankTab(() => this.bankTab.onScriptPostFired(scriptId));
        if (scriptId === SEARCHBOX_LOADED) this.guardBankTab(() => this.grandExchange.init());
    }
    onScriptCallback(event: ScriptCallbackEvent): void {
        if (this.isStarted() && this.isEnabled()) this.guardBankTab(() => this.bankTab.onScriptCallback(event.eventName));
    }
    handleWidgetAction(event: WidgetActionEvent): boolean {
        if (!this.isStarted() || !this.isEnabled()) return false;
        return this.guardBankTab(() => this.bankTab.onMenuOptionClicked(event)) ?? false;
    }
    /** QuestHelperPlugin.refreshBank: the tab is laid out again when the quest's items change. */
    private refreshBankTab(): void {
        const tab = this.getState().result?.bankTab;
        if (!tab) return;
        const json = JSON.stringify(tab);
        if (json === this.lastBankTab) return;
        this.lastBankTab = json;
        this.guardBankTab(() => this.bankTab.refreshTab());
    }
    /** The bank tab never breaks the bank's own scripts. */
    private guardBankTab<T>(fn: () => T): T | undefined {
        try {
            return fn();
        } catch (error) {
            console.warn("[questhelper] bank tab failed", error);
            return undefined;
        }
    }
    private updateLocalRoute(): void {
        const step = this.getState().result?.activeStep;
        const target = step?.mapPoint;
        const player = this.snapshot?.localPlayer;
        // A puzzle with its own route must not be replaced by a walk to its final tile.
        if (!this.getConfig().useShortestPath || !target || !player || step?.linePoints?.length) {
            this.clearRoute();
            return;
        }
        const last = this.lastRoute?.data.target;
        if (last && last.x === target.x && last.y === target.y && last.plane === target.plane) return;
        const { x, y, plane } = player;
        this.postRoute({ namespace: "shortestpath", name: "path", data: { start: { x, y, plane }, target } });
    }
    private postRoute(message: HelperPluginMessage): void {
        this.eventBus.post(new PluginMessage(message.namespace, message.name, message.data));
        this.lastRoute = message.name === "path" ? message : undefined;
    }
    private forwardPluginMessages(): void {
        for (const message of this.getState().result?.pluginMessages ?? []) this.postRoute(message);
    }
    /** Shortest Path starts (or restarts) after a route was posted: the plugin message was delivered to nobody, so replay it. */
    onPluginChanged(event: PluginChanged): void {
        if (!event.isEnabled() || !this.lastRoute) return;
        if (event.getPlugin()?.getName?.() !== "Shortest Path") return;
        this.eventBus.post(new PluginMessage(this.lastRoute.namespace, this.lastRoute.name, this.lastRoute.data));
    }
    /** A route this helper asked for, cleared when its quest is closed (the engine isn't asked again). */
    private clearRoute(): void {
        if (!this.lastRoute) return;
        this.lastRoute = undefined;
        this.eventBus.post(new PluginMessage("shortestpath", "clear"));
    }
    retry(): void { this.faulted = false; this.events.clear(); this.assembly.clear(); this.lastSent = 0; this.session.restart("Reconnecting to Quest Helper…"); }
    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() !== QuestHelperConfig.group)
            return;
        const config = this.configManager.getConfig(QuestHelperConfig);
        this.session.select(config.selectedQuest(), config.helperVariant() || undefined);
        if (this.localGuide()) this.updateLocalRoute();
        this.refreshHighlights();
        this.session.touch();
    }
    onGameStateChanged(event: GameStateChanged): void {
        if ([GameState.LOGIN_SCREEN, GameState.LOGGING_IN, GameState.CONNECTION_LOST, GameState.HOPPING].includes(event.getGameState())) {
            this.session.update(null);
            this.clearRuntime();
        }
    }
    onChatMessage(event: ChatMessage): void { this.record({ type: "chatMessage", tick: this.tick, typeId: event.getType(), name: event.getName(), message: event.getMessage(), sender: event.getSender() }); }
    onPluginMessage(event: PluginMessage): void {
        if (event.channel !== "quest-helper" || !this.isStarted())
            return;
        if (!this.session.isCurrentMessage(event.data))
            return;
        try {
            const data = this.assembly.accept(event.data);
            if (!data)
                return;
            if (data.type === "catalog") {
                const previous = this.getState().selected;
                const catalog = parseHelperCatalog(data);
                if (!catalog) return;
                this.remoteCatalog = catalog;
                if (this.refreshCatalog() && !previous && this.getState().selected === "learning_the_ropes" && this.nav)
                    this.toolbar.openPanel(this.nav);
                this.autoStart();
            }
            else if (data.type === "result") {
                if(!this.session.accept(data))return;
                this.reuse.accept(this.session.currentSession(), data.cached);
                this.forwardPluginMessages();
                // QuestManager.shutDownQuest: the quest just finished, so the sidebar goes back to the quest list.
                if (this.getState().result?.status === "closed") { this.selectQuest(""); this.autoStart(); return; }
                this.refreshBankTab();
                this.autoStart();
                this.pendingSince = 0;
                for (const request of this.getState().result?.requests ?? []) {
                    const kind = request.kind.split(".")[0];
                    if (kind === "varbit" || kind === "varbitDefinition")
                        this.requiredVarbits.add(request.id);
                    else if (kind === "itemDefinitions")
                        this.itemDefinitionIds.add(request.id);
                    else if (kind === "objectDefinitions")
                        this.objectDefinitionIds.add(request.id);
                    else if (kind === "npcDefinitions")
                        this.npcDefinitionIds.add(request.id);
                    else if (kind === "geometry")
                        this.geometryRequested = true;
                }
            }
            else if (data.type === "error") {
                // Whatever the server held may be gone (a stale reuse, a restart): send full sections next.
                this.reuse.reset();
                if (this.session.acceptError(data)) this.encoder?.close();
            }
        }
        catch (error) {
            this.encoder?.close();
            this.session.fail(error instanceof Error ? error.message : "Invalid Quest Helper response.");
        }
    }
    onGameTick(): void {
        if (!this.isStarted() || !this.isEnabled() || this.client.stateMachine.getState() !== 30)
            return;
        this.tick++;
        this.arrowRender = (this.arrowRender + 1) % MAX_RENDER_SIZE;
        const account = this.client.localPlayerName;
        if (!account)
            return;
        if (account !== this.account) {
            this.detachSources();
            this.events.clear();
            this.requiredVarbits.clear();
            this.itemDefinitionIds.clear();
            this.objectDefinitionIds.clear();
            this.npcDefinitionIds.clear();
            this.geometryRequested = false;
            this.knownBank = false;
            this.remoteCatalog = undefined;
            this.account = account;
            this.faulted = false;
            this.lastSent = 0;
            this.snapshot = undefined;
            this.session.update(account);
        }
        if (!this.cleanupSources.length)
            this.attachSources();
        if (this.faulted) {
            // The event queue overflowed (an evaluation pending a long time, or snapshots failing tick
            // after tick), so what it held is gone: a fresh session, whose first evaluation is sent in full.
            this.faulted = false;
            this.events.clear();
            this.session.restart("Quest Helper fell behind. Resynchronizing...");
        }
        const now = Date.now();
        if (this.session.hasPendingEvaluation()) {
            if (now - this.pendingSince > 15000) {
                this.session.restart("Quest Helper timed out. Retrying…");
                this.events.clear();
            }
            else
                return;
        }
        // Like RuneLite's onGameTick, every tick evaluates; only one evaluation is ever in flight.
        if (!this.getState().selected) {
            // No quest: the session only polls the catalog by tick (QuestHelperSession); the scene isn't read.
            this.events.clear();
            this.session.update(account, { tick: this.tick } as ReadonlyClientSnapshot);
            this.autoStart();
            this.refreshHighlights();
            return;
        }
        try {
            const selected = this.getState().catalog?.quests.find(quest => quest.questKey === this.getState().selected && quest.helperVariant === this.getState().variant);
            if (this.localGuide()) {
                for (const id of progressVarbits) this.requiredVarbits.add(id);
                const route = guides.find(g => g.questKey === this.getState().selected && (!this.getState().variant || g.helperVariant === this.getState().variant));
                for (const id of route?.requiredVarbits ?? []) this.requiredVarbits.add(id);
            }
            for (const id of selected?.requiredVarbits ?? [])
                this.requiredVarbits.add(id);
            const skills = getLatestSkills();
            if (!skills)
                throw new QuestHelperWait("Waiting for server skill state.");
            let terrain: HelperTerrain | undefined;
            const snapshot = collectQuestHelperSnapshot(this.client, this.tick, ClientState, skills.skills, this.requiredVarbits, (client, scene) => {
                const data = this.sceneCache.read(client, scene, this.geometryRequested);
                if (this.geometryRequested) terrain = data.terrain;
                return data.objects;
            });
            for (const item of [...snapshot.inventory, ...snapshot.equipment])
                this.itemDefinitionIds.add(item.id);
            const definitions = collectQuestHelperDefinitions(this.client, { items: this.itemDefinitionIds, objects: this.objectDefinitionIds, npcs: this.npcDefinitionIds });
            const weight=getLatestRunEnergy()?.weight;
            const mouse=this.client.inputManager?{x:this.client.inputManager.mouseX,y:this.client.inputManager.mouseY}:undefined;
            this.snapshot = { ...snapshot, ...definitions, mouse, weight, combatLevel:skills.combatLevel, bank: this.knownBank ? snapshot.bank : undefined, containers: { 93: snapshot.inventory, 94: snapshot.equipment, ...(this.knownBank ? { 95: snapshot.bank ?? [] } : {}) }, localPlayer: { ...snapshot.localPlayer, weight, combatLevel: skills.combatLevel }, geometry: this.geometryRequested ? collectQuestHelperGeometry(this.client, ClientState, false) : { x: 0, y: 0, mouse, width: this.client.renderer.canvas.width, height: this.client.renderer.canvas.height } };
            const events = this.events.drain();
            events.push({ type: "gameTick", tick: this.tick });
            this.lastSent = now;
            this.pendingSince = now;
            // The session may open on this call; sections are then sent in full for it.
            this.session.update(account);
            this.session.update(account, this.localGuide() ? this.snapshot : this.reuse.prepare(this.session.currentSession(), this.snapshot, terrain), events);
            this.refreshHighlights();
        }
        catch (error) {
            if (error instanceof QuestHelperWait) this.session.wait(error.message);
            else this.session.fail(error instanceof Error ? error.message : "Quest Helper snapshot is unavailable.");
            this.highlights.clear();
        }
    }
    /** QuestHelperPlugin.onChatMessage's autostart: a quest just started in game becomes the guide, if none is selected. */
    private autoStart(): void {
        const started = this.session.takeStartedQuests();
        const config = this.getConfig();
        if (!config.autoStartQuests || !started.length) return;
        const state = this.getState();
        if (state.selected) return;
        const quest = state.catalog?.quests.find(q => q.questKey === started[0] && q.supported);
        if (!quest) return;
        this.selectQuest(quest.questKey, quest.helperVariant);
        if (config.autoOpenSidebar && this.nav) this.toolbar.openPanel(this.nav);
    }
    renderHud(): ReactNode { return createElement(QuestHelperOverlay, { plugin: this }); }
    private readonly sendFrame = (frame: Record<string, unknown>) =>
        connection.send({ type: "plugin_message", payload: { channel: "quest-helper", data: frame } });

    // Older hosts expose only the synchronous codec. Keep the hub package usable there.
    private readonly encoder = (() => {
        const { PluginMessageEncoder } = connection as typeof connection & {
            PluginMessageEncoder?: new (send: (frame: Record<string, unknown>) => void, fail: (message: string) => void) => {
                encode(data: Record<string, unknown>): void;
                close(): void;
            };
        };
        return PluginMessageEncoder && new PluginMessageEncoder(this.sendFrame, (message): void => {
            this.encoder?.close();
            this.session.fail(message);
        });
    })();

    private localGuide() {
        const { selected, variant } = this.getState();
        return guideFor(selected, variant);
    }

    private refreshCatalog(): boolean {
        const vars = this.client.varManager;
        const varbits: Record<number, number> = {};
        for (const id of progressVarbits) {
            if (vars.customVarbits.get(id) || vars.varbitLoader.load(id)) varbits[id] = vars.getVarbit(id);
        }
        const { rows } = progressOf({ varbits, varps: vars.values });
        const progress = new Map(rows.map(row => [row.questKey, row]));
        const remote = this.remoteCatalog?.quests ?? [];
        const quests = guides.map(g => {
            const existing = remote.find(q => q.questKey === g.questKey && (!q.helperVariant || q.helperVariant === g.helperVariant));
            return { ...existing, ...g, ...progress.get(g.questKey) };
        });
        const extra = remote.filter(q => !guideFor(q.questKey, q.helperVariant));
        return this.session.acceptCatalog({ protocol: 1, session: this.session.currentSession(), sourceCommit,
            diagnostics: [], quests: [...quests, ...extra].map(q => ({ ...q, variants: undefined })) });
    }

    private signal(data: unknown): void {
        const request = data as Record<string, unknown>;
        if (request.type === "catalog") {
            this.refreshCatalog();
            // The world can add guides with custom renderers. A local selection never needs a reply.
            if (this.localGuide()) return;
        }
        if (request.type === "close") {
            this.local = {};
            this.sceneCache.clear();
            this.encoder?.close();
        }
        if (this.localGuide()) {
            if (request.type !== "evaluate") return;
            // Read the eight visible combination-lock dials locally. They are never sent to a world.
            const varcInts = Object.fromEntries(Array.from({length: 8}, (_, i) => {
                const id = 1113 + i;
                return [id, this.client.varManager.getVarcInt(id)];
            }));
            const result = evaluate({ ...request, snapshot: { ...(request.snapshot as ReadonlyClientSnapshot), varcInts } }, this.local);
            if (!this.session.accept(result)) throw new Error("Invalid local Quest Helper result");
            this.pendingSince = 0;
            this.updateLocalRoute();
            if (result?.status === "closed") this.selectQuest("");
            else this.refreshBankTab();
            this.autoStart();
            return;
        }
        if (request.type === "evaluate" && this.encoder) return this.encoder.encode(request);
        for (const frame of encodeChunkedPluginMessage(request)) this.sendFrame(frame);
    }
    private record(event: OrderedClientEvent): void {
        if (!this.account || this.faulted)
            return;
        try {
            this.events.push(event);
        }
        catch (error) {
            this.faulted = true;
            this.encoder?.close();
            this.session.fail((error as Error).message);
            this.highlights.clear();
        }
    }
    private cleanupSources: (() => void)[] = [];
    private listen<T>(listeners: Set<T>, listener: T): void { listeners.add(listener); this.cleanupSources.push(() => listeners.delete(listener)); }
    private attachSources(): void {
        this.cleanupSources.push(subscribeSpot(({spotId, tile}) => {
            if (tile && this.localGuide()) this.record({type: "graphicsObjectCreated", tick: this.tick,
                id: spotId, x: tile.x, y: tile.y, plane: tile.level ?? ClientState.plane});
        }));
        this.listen(this.client.varManager.varpChangeListeners, (id: number, oldValue: number, value: number) => this.record({ type: "varbitChanged", tick: this.tick, varpId: id, oldValue, value }));
        this.cleanupSources.push(this.client.inventory.subscribe(() => this.record({ type: "itemContainerChanged", tick: this.tick, containerId: 93 })));
        this.cleanupSources.push(this.client.equipment.subscribe(() => this.record({ type: "itemContainerChanged", tick: this.tick, containerId: 94 })));
        this.cleanupSources.push(subscribeBank(() => { this.knownBank = true; this.record({ type: "itemContainerChanged", tick: this.tick, containerId: 95 }); }));
        this.listen(this.client.npcEcs.mutationListeners, event => {
            const names = { spawn: "npcSpawned", despawn: "npcDespawned", composition: "npcChanged", animation: "animationChanged", interacting: "interactingChanged", overhead: "overheadTextChanged", appearance: "npcChanged" };
            try {
                const npc=collectHelperNpc(this.client, event.index);
                this.record({ type: names[event.kind], tick: this.tick, index:npc.index, ecsIndex:event.index, npc, oldId: event.kind === "appearance" ? npc.id : event.oldId, text: event.text });
            }
            catch {
                this.record({ type: names[event.kind], tick: this.tick, ecsIndex: event.index });
            }
        });
        this.listen(this.client.groundItems.mutationListeners, event => this.record({ type: event.kind === "spawn" ? "itemSpawned" : event.kind === "despawn" ? "itemDespawned" : "itemQuantityChanged", tick: this.tick, oldQuantity: event.oldQuantity, item: { id: event.stack.itemId, quantity: event.stack.quantity, x: event.stack.tile.x, y: event.stack.tile.y, plane: event.stack.tile.level } }));
        this.listen(this.client.widgetManager.groupLoadedListeners, (groupId: number) => {
            this.record({ type: "widgetLoaded", tick: this.tick, groupId });
            if (groupId === 12) this.guardBankTab(() => this.bankTab.init());
        });
        this.listen(this.client.widgetManager.interfaceClosedListeners, (groupId: number, _modal: number, unload: boolean) => {
            this.record({ type: "widgetClosed", tick: this.tick, groupId });
            if (groupId === 12 && unload) this.bankTab.onBankClosed();
        });
    }
    private detachSources(): void { for (const cleanup of this.cleanupSources)
        cleanup(); this.cleanupSources = []; }
    private clearRuntime(): void { this.lastChoice = undefined; this.local = {}; this.remoteCatalog = undefined; this.clearRoute(); this.setMapPoint(undefined); this.detachSources(); this.events.clear(); this.assembly.clear(); this.highlights.clear(); this.snapshot = undefined; this.account = ""; this.knownBank = false; this.pendingSince = 0; this.lastSent = 0; this.requiredVarbits.clear(); this.itemDefinitionIds.clear(); this.objectDefinitionIds.clear(); this.npcDefinitionIds.clear(); }
    private refreshHighlights(): void {
        const state = this.getState();
        const config = this.getConfig();
        if (!this.isStarted() || !this.isEnabled() || state.result?.status !== "active" || !this.snapshot) {
            this.highlights.clear();
            return;
        }
        // DetailedQuestStep's tile highlights; NPC and ground-item tiles follow their style.
        const targets = (state.result.activeStep?.targets ?? []).filter(target =>
            target.kind === "tile" || (target.kind === "npc" && config.highlightStyleNpcs === "TILE") || (target.kind === "item" && config.highlightStyleGroundItems !== "NONE"));
        this.highlights.replace(resolveTargetTiles(targets, this.snapshot, this.snapshot.plane), config.targetOverlayColor & 0xffffff);
    }
}
