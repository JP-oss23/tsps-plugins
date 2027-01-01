import { openClientUrl } from "../../../common/openUrl";
import { CA_TASKS, STATS } from "@runelite/api/gameval/InterfaceID";
import { MenuAction } from "@runelite/api/MenuAction";
import type { ConfigChanged, MenuEntryAdded, MenuOptionClicked, ScriptPostFired } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { ChatboxPanelManager } from "@runelite/client/game/chatbox/ChatboxPanelManager";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { ClientImpl } from "../../../runelite/impl/ClientImpl";
import { CANCEL_SELECTION_HANDLER } from "../../../widgets/gl/widgetsGl/constants";
import { setHidden } from "../../../widgets/custom/dynamicWidgets";
import { ClientState } from "../../ClientState";
import type { OsrsClient } from "../../OsrsClient";
import { canonicalItemId } from "../inventorytags/inventoryTags";
import { removeTags } from "../banktags/bankTagText";
import { WikiConfig } from "./WikiConfig";

export const WIKI_BASE = "https://oldschool.runescape.wiki";
const MENUOP_WIKI = "Wiki";
/** InterfaceID.Orbs.WIKI_ICON and InterfaceID.OrbsNomap.WIKI_ICON: the game's wiki button. */
export const WIKI_ICONS = [(160 << 16) | 52, (895 << 16) | 56];
/** ScriptID.WIKI_ICON_UPDATE: positions the wiki button and shows or hides it. */
const WIKI_ICON_UPDATE = 3306;
/** InterfaceID.Stats.UNIVERSE and InterfaceID.CaTasks.TASKS_BACKGROUND. */
const STATS_UNIVERSE = (STATS << 16) | 0;
const CA_TASKS_BACKGROUND = (CA_TASKS << 16) | 9;

/** A Special:Lookup request (WikiPlugin.onMenuOptionClicked's url). */
export type WikiLookup = {
    type: "item" | "npc" | "object";
    id: number;
    name: string;
    location?: { x: number; y: number; plane: number };
};

/** The Special:Lookup page for a thing the wiki button was used on. */
export function lookupUrl(lookup: WikiLookup): string {
    const url = new URL("/w/Special:Lookup", WIKI_BASE);
    url.searchParams.set("type", lookup.type);
    url.searchParams.set("id", String(lookup.id));
    url.searchParams.set("name", lookup.name);
    if (lookup.location) {
        url.searchParams.set("x", String(lookup.location.x));
        url.searchParams.set("y", String(lookup.location.y));
        url.searchParams.set("plane", String(lookup.location.plane));
    }
    return url.toString();
}

/** A wiki page by title (the skill guide and combat achievement entries). */
export function pageUrl(title: string): string {
    return new URL(`/w/${encodeURIComponent(removeTags(title).replace(/ /g, "_"))}`, WIKI_BASE).toString();
}

/** A wiki search for the text (the button's Search). */
export function searchUrl(text: string): string {
    const url = new URL("/", WIKI_BASE);
    url.searchParams.set("search", text);
    return url.toString();
}

/** What a click on something in the world is while the button is selected. */
const WORLD_TARGETS: ReadonlySet<MenuAction> = new Set([MenuAction.WIDGET_TARGET_ON_GAME_OBJECT, MenuAction.WIDGET_TARGET_ON_NPC,
    MenuAction.WIDGET_TARGET_ON_PLAYER, MenuAction.WIDGET_TARGET_ON_GROUND_ITEM]);

/**
 * RuneLite 1.13.5 Wiki: the wiki button under the minimap looks up what it is used on (an NPC,
 * object, ground item or item) on the OSRS Wiki, and skills and combat achievement tasks get a
 * "Wiki" option. The button is the game's own: RuneLite replaces it with its own widget, which
 * this client doesn't need, as the lookup is handled where the target is clicked.
 */
export class WikiPlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Wiki",
        description: "Adds a Wiki button that takes you to the OSRS Wiki",
        configKey: "wikiplugin",
    };

    static config = WikiConfig;

    static subscribe = { onScriptPostFired: {}, onMenuEntryAdded: {}, onMenuOptionClicked: {} };

    readonly config = inject(ConfigManager).getConfig(WikiConfig);
    private readonly client: OsrsClient;
    private readonly runeLite: ClientImpl;
    private readonly chatbox?: ChatboxPanelManager;
    /** LinkBrowser.browse. */
    browse: (url: string) => void = (url) => {
        openClientUrl(url);
    };

    constructor(client?: OsrsClient, chatbox?: ChatboxPanelManager) {
        super();
        this.client = client ?? inject<OsrsClient>(CLIENT_TOKEN);
        this.runeLite = new ClientImpl(this.client);
        this.chatbox = chatbox ?? (client ? undefined : inject(ChatboxPanelManager));
    }

    protected async startUp(): Promise<void> {
        this.updateButton();
    }

    protected async shutDown(): Promise<void> {
        this.updateButton();
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() === WikiConfig.group) this.updateButton();
    }

    onScriptPostFired(event: ScriptPostFired): void {
        if (event.getScriptId() === WIKI_ICON_UPDATE) this.updateButton();
    }

    /** Hides the game's button when "Show wiki button under minimap" is off. */
    private updateButton(): void {
        const manager = this.client.widgetManager;
        if (!manager) return;
        const hide = this.isStarted() && this.config.showWikiMinimapButton() !== true;
        for (const uid of WIKI_ICONS) {
            const widget: any = manager.getWidgetByUid(uid);
            if (!widget) continue;
            if (hide && !widget.hidden) {
                widget.__wikiHidden = true;
                setHidden(manager, widget, true);
            } else if (!hide && widget.__wikiHidden) {
                // Back to what the game's script last left it.
                widget.__wikiHidden = false;
                setHidden(manager, widget, false);
            }
        }
    }

    /** The wiki button is selected (its "Lookup" target cursor is up). */
    isWikiSelected(): boolean {
        if (!ClientState.isSpellSelected) return false;
        const source = ClientState.selectedSpellSourceWidget;
        const uid = typeof source?.uid === "number" ? source.uid : ClientState.selectedSpellWidget;
        return WIKI_ICONS.includes(uid);
    }

    /** RuneLite's "Wiki" option on the skills of the Stats tab and on combat achievement tasks. */
    onMenuEntryAdded(event: MenuEntryAdded): void {
        const group = event.getActionParam1() >>> 16;
        if (event.getType() !== MenuAction.CC_OP || (group !== STATS && group !== CA_TASKS)) return;
        const widget = event.getMenuEntry().getWidget();
        const actions = widget?.getActions();
        if (!widget || !actions || widget.getParentId() !== (group === STATS ? STATS_UNIVERSE : CA_TASKS_BACKGROUND)) return;
        const target = group === STATS
            ? actions.find((action) => action)?.replace("View ", "").replace(" guide", "")
            : widget.getName();
        if (!target) return;
        this.runeLite.getMenu().createMenuEntry(-1)
            .setOption(MENUOP_WIKI)
            .setTarget(target)
            .setType(MenuAction.RUNELITE)
            .onClick(() => this.browse(pageUrl(target)));
    }

    /**
     * What a target click looks up (RuneLite's switch on the menu action), null for nothing. A
     * world target's id is the NPC's server index, or the object's or ground item's id, and its
     * params are the scene tile.
     */
    private lookupFor(event: MenuOptionClicked): WikiLookup | null {
        switch (event.getMenuAction()) {
            case MenuAction.WIDGET_TARGET_ON_NPC:
                return this.npcLookup(event.getId());
            case MenuAction.WIDGET_TARGET_ON_GAME_OBJECT:
                return this.locLookup(event.getId(), event.getParam0(), event.getParam1());
            case MenuAction.WIDGET_TARGET_ON_GROUND_ITEM:
                return this.itemLookup(event.getId());
            case MenuAction.WIDGET_TARGET:
            case MenuAction.WIDGET_TARGET_ON_WIDGET:
                return event.getItemId() >= 0 ? this.itemLookup(event.getItemId()) : null;
            default:
                return null;
        }
    }

    private itemLookup(itemId: number): WikiLookup | null {
        const loader = this.client.objTypeLoader;
        const id = canonicalItemId(itemId, (i) => loader?.load(i) as any);
        const name = loader?.load(id)?.name;
        // may be a dummy item for the UI without a name
        if (!name || name === "null") return null;
        return { type: "item", id, name: removeTags(name) };
    }

    private npcLookup(npcServerId: number): WikiLookup | null {
        const client = this.client;
        const ecsId = client.npcEcs?.getEcsIdForServer(npcServerId);
        let type = ecsId !== undefined ? client.npcTypeLoader?.load(client.npcEcs.getNpcTypeId(ecsId) | 0) : undefined;
        if (type?.transforms) type = type.transform(client.varManager, client.npcTypeLoader) ?? type;
        if (!type) return null;
        const location = ecsId !== undefined ? this.npcLocation(ecsId) : undefined;
        return { type: "npc", id: type.id, name: removeTags(type.name), location };
    }

    private npcLocation(ecsId: number): WikiLookup["location"] {
        // World fine coordinates: the NPC's map square plus its position in it, 128 per tile.
        const npcs = this.client.npcEcs;
        if (!npcs) return undefined;
        return { x: npcs.getWorldX(ecsId) >> 7, y: npcs.getWorldY(ecsId) >> 7, plane: this.plane() };
    }

    /** WorldPoint.fromScene: the scene tile plus the scene's base. */
    private locLookup(locId: number, sceneX: number, sceneY: number): WikiLookup | null {
        const client = this.client;
        let type = client.locTypeLoader?.load(locId);
        if (type?.transforms) type = type.transform(client.varManager, client.locTypeLoader) ?? type;
        if (!type) return null;
        const location = { x: ClientState.baseX + sceneX, y: ClientState.baseY + sceneY, plane: this.plane() };
        return { type: "object", id: type.id, name: removeTags(type.name), location };
    }

    private plane(): number {
        const players: any = this.client.playerEcs;
        const index = players?.getIndexForServerId?.(this.client.controlledPlayerServerId);
        return index === undefined || index < 0 ? 0 : (players.getLevel(index) | 0);
    }

    /**
     * RuneLite's onMenuOptionClicked. While the button is selected every target click is the
     * plugin's: what it was used on is looked up, and nothing goes to the server. The button's
     * own Search op opens the search input.
     */
    onMenuOptionClicked(event: MenuOptionClicked): void {
        // Web clients before 0.1.322 call their own hook of this name, with a plain object.
        if (!("getMenuEntry" in event)) return;
        const type = event.getMenuAction();
        const isButton = WIKI_ICONS.includes(event.getParam1());
        if (this.isWikiSelected()) {
            // Clicking the button again is the game's: it deselects.
            const onInterface = !isButton && (type === MenuAction.WIDGET_TARGET_ON_WIDGET
                || (type === MenuAction.WIDGET_TARGET && event.getItemId() >= 0));
            if (!onInterface && !WORLD_TARGETS.has(type)) return;
            const lookup = this.lookupFor(event);
            event.consume();
            CANCEL_SELECTION_HANDLER();
            if (lookup) this.browse(lookupUrl(lookup));
        } else if (isButton && (type === MenuAction.CC_OP || type === MenuAction.CC_OP_LOW_PRIORITY)
            && removeTags(event.getMenuOption()) === "Search") {
            event.consume();
            this.openSearchInput();
        }
    }

    /** WikiSearchChatboxTextInput, without its search suggestions: the wiki's search for the text. */
    openSearchInput(): void {
        this.chatbox
            ?.openTextInput("OSRS Wiki Search")
            .onDone((value: string) => {
                if (value && value.length > 0) this.browse(searchUrl(value));
            })
            .build();
    }
}
