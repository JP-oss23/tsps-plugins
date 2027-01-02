import type { Client } from "@runelite/api/Client";
import type {
    ConfigChanged, GrandExchangeSearched, MenuOptionClicked, PostMenuSort, ScriptCallbackEvent, ScriptPostFired, ScriptPreFired, WidgetClosed, WidgetDrag,
} from "@runelite/api/events";
import type { Menu } from "@runelite/api/Menu";
import { BANK } from "@runelite/api/gameval/InventoryID";
import { MESLAYERINPUT } from "@runelite/api/gameval/VarClientID";
import { ClientThread } from "@runelite/client/callback/ClientThread";
import type { ConfigOf } from "@runelite/client/config/ConfigItem";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { ChatboxPanelManager } from "@runelite/client/game/chatbox/ChatboxPanelManager";
import { getVariations } from "@runelite/client/game/ItemVariationMapping";
import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import { ClientImpl } from "../../../runelite/impl/ClientImpl";
import type { WidgetNode } from "../../../widgets/WidgetNode";
import type { OsrsClient } from "../../OsrsClient";
import { type BankTagsClient, osrsBankTagsClient } from "./bankClient";
import { Bankmain } from "./bankmain";
import { BankWidgets } from "./bankWidgets";
import { BankSearch } from "./BankSearch";
import { BankTagsConfig } from "./BankTagsConfig";
import {
    type BankTag,
    type BankTagsService,
    OPTION_ALLOW_MODIFICATIONS,
    OPTION_NO_LAYOUT,
} from "./BankTagsService";
import { fromCSV, toCSV } from "./bankTagText";
import { CONFIG_GROUP, ITEM_KEY_PREFIX, TagManager } from "./TagManager";
import type { Layout } from "./tabs/Layout";
import { LayoutManager, TAG_LAYOUT_PREFIX } from "./tabs/LayoutManager";
import { TAG_ICON_PREFIX, TAG_TABS_CONFIG, TabManager } from "./tabs/TabManager";
import { TabInterface, TAG_SEARCH, VAR_TAG_SUFFIX, charValidator } from "./tabs/TabInterface";
import { addTabSprites, removeTabSprites } from "./tabs/TabSprites";
import { addAboveExamine, bankMenuContext, isBankItemMenu } from "./bankMenus";

const EDIT_TAGS_MENU_OPTION = "Edit-tags";
const MAX_RESULT_COUNT = 250;
/** client.getMouseCurrentButton() while the left button is held. */
const LEFT_BUTTON = 1;
const SEARCH_BANK_INPUT_TEXT =
    "Show items whose names or tags contain the following text:<br>(To show only tagged items, start your search with 'tag:')";
const searchBankInputTextFound = (n: number) =>
    `Show items whose names or tags contain the following text: (${n} found)<br>` +
    "(To show only tagged items, start your search with 'tag:')";

/** What the plugin itself uses of RuneLite's Client; tests give their own. */
type RuneLiteClient = Pick<Client, "getMenu" | "getMouseCurrentButton" | "setGeSearchResultCount" | "setGeSearchResultIds" | "setGeSearchResultIndex">;

/** The config accessors Bank Tags reads, plus its two hidden setters. */
export type BankTagsConfigAccess = {
    tabs(): boolean;
    rememberTab(): boolean;
    removeSeparators(): boolean;
    preventTagTabDrags(): boolean;
    position(): number;
    tab(): string;
    setPosition(position: number): void;
    setTab(tab: string): void;
};

/**
 * RuneLite 1.13.3 Bank Tags. Tag bank items ("Edit-tags", or drag one onto a tab) and search
 * them with `tag:`; tag tabs down the bank's left side open a tag, and a tab can be laid out
 * freely. Other plugins use it through BankTagsService, TagManager and LayoutManager.
 *
 * RuneLite's patched bank scripts (rs/cs2/runelite/bankScripts.ts) supply the callbacks.
 */
export class BankTagsPlugin extends Plugin implements BankTagsService {
    static descriptor: PluginDescriptor = {
        name: "Bank Tags",
        description: "Enable tagging of bank items and searching of bank tags",
        tags: ["searching", "tagging"],
        configKey: "banktagsplugin",
    };

    static config = BankTagsConfig;

    static subscribe = {
        onScriptPreFired: {},
        onScriptPostFired: {},
        onScriptCallbackEvent: {},
        onPostMenuSort: {},
        // After the plugins that stop or change a click, as in RuneLite.
        onMenuOptionClicked: { priority: -1 },
        onWidgetDrag: {},
        onWidgetClosed: {},
        onGrandExchangeSearched: {},
    };

    private readonly configManager: ConfigManager;
    private readonly chatbox: ChatboxPanelManager;
    private readonly rawConfig: ConfigOf<typeof BankTagsConfig>;
    readonly config: BankTagsConfigAccess = {
        tabs: () => this.rawConfig.tabs(),
        rememberTab: () => this.rawConfig.rememberTab(),
        removeSeparators: () => this.rawConfig.removeSeparators(),
        preventTagTabDrags: () => this.rawConfig.preventTagTabDrags(),
        position: () => Number(this.rawConfig.position()) | 0,
        tab: () => String(this.rawConfig.tab() ?? ""),
        setPosition: (position) => this.configManager.setConfigValue(BankTagsConfig, "position", position),
        setTab: (tab) => this.configManager.setConfigValue(BankTagsConfig, "tab", tab),
    };

    readonly client: BankTagsClient;
    readonly widgets: BankWidgets;
    readonly tagManager: TagManager;
    readonly tabManager: TabManager;
    readonly layoutManager: LayoutManager;
    readonly tabInterface: TabInterface;
    private readonly bankSearch: BankSearch;

    private activeTag: string | null = null;
    private activeBankTag: BankTag | null = null;
    private activeLayout: Layout | null = null;
    private options = 0;
    private readonly runeLite: RuneLiteClient;
    private readonly clientThread = inject(ClientThread);

    constructor(
        osrsClient?: OsrsClient,
        deps?: { client?: BankTagsClient; configManager?: ConfigManager; chatboxPanelManager?: ChatboxPanelManager; runeLite?: RuneLiteClient },
    ) {
        super();
        this.configManager = deps?.configManager ?? inject(ConfigManager);
        this.chatbox = deps?.chatboxPanelManager ?? inject(ChatboxPanelManager);
        this.rawConfig = this.configManager.getConfig(BankTagsConfig);
        this.client = deps?.client ?? osrsBankTagsClient(osrsClient ?? inject<OsrsClient>(CLIENT_TOKEN));
        this.runeLite = deps?.runeLite ?? new ClientImpl(osrsClient ?? inject<OsrsClient>(CLIENT_TOKEN));
        this.widgets = new BankWidgets(() => this.client.widgets);
        this.tagManager = new TagManager(this.configManager, (id) => this.client.canonicalize(id));
        this.tabManager = new TabManager(this.configManager);
        this.bankSearch = new BankSearch(this.client);
        this.layoutManager = new LayoutManager(this.client, this.widgets, this, this.configManager, this.chatbox, this.bankSearch);
        this.tabInterface = new TabInterface(
            this.client,
            this.widgets,
            this,
            this.tagManager,
            this.tabManager,
            this.layoutManager,
            this.chatbox,
            this.config,
            this.bankSearch,
            {
                read: () => navigator.clipboard.readText(),
                write: (text) => navigator.clipboard.writeText(text),
            },
        );
    }

    protected override async startUp(): Promise<void> {
        this.cleanConfig();
        addTabSprites();
        // The plugin hears the bank's scripts only once it has started, so not during this call.
        this.clientThread.invokeLater(() => {
            if (this.isStarted()) this.reinitBank();
        });
    }

    protected override async shutDown(): Promise<void> {
        // The tab interface no longer gets events, so take it down, then build the bank again.
        this.tabInterface.deinit();
        this.reinitBank();
        removeTabSprites();
    }

    /** RuneLite's resetConfiguration: also clears the tags, icons, tabs and layouts. */
    resetConfiguration(): void {
        for (const prefix of [ITEM_KEY_PREFIX, TAG_ICON_PREFIX, TAG_TABS_CONFIG, TAG_LAYOUT_PREFIX]) {
            for (const key of this.configManager.getConfigurationKeys(`${CONFIG_GROUP}.${prefix}`)) {
                this.configManager.unsetConfiguration(CONFIG_GROUP, key.slice(CONFIG_GROUP.length + 1));
            }
        }
        this.reinitBank();
    }

    /** Calls [clientscript,bankmain_init]. */
    private reinitBank(): void {
        const w = this.client.getWidget(Bankmain.UNIVERSE);
        if (w) this.client.runListener(w, "onLoad");
    }

    /** Old releases allowed <, >, : and / in tag names. */
    private cleanConfig(): void {
        this.removeInvalidTags(TAG_TABS_CONFIG);
        for (const key of this.configManager.getConfigurationKeys(`${CONFIG_GROUP}.${ITEM_KEY_PREFIX}`)) {
            this.removeInvalidTags(key.slice(CONFIG_GROUP.length + 1));
        }
        for (const full of this.configManager.getConfigurationKeys(`${CONFIG_GROUP}.${TAG_ICON_PREFIX}`)) {
            const key = full.slice(CONFIG_GROUP.length + 1);
            const replaced = key.replace(/[<>/]/g, "");
            if (key === replaced) continue;
            const value = this.configManager.getConfiguration(CONFIG_GROUP, key);
            this.configManager.unsetConfiguration(CONFIG_GROUP, key);
            if (replaced.length > TAG_ICON_PREFIX.length && value !== undefined) this.configManager.setConfiguration(CONFIG_GROUP, replaced, value);
        }
    }

    private removeInvalidTags(key: string): void {
        const value = this.configManager.getConfiguration(CONFIG_GROUP, key);
        if (value === undefined) return;
        let replaced = value.replace(/[<>:/]/g, "");
        if (value === replaced) return;
        replaced = toCSV(fromCSV(replaced));
        if (!replaced) this.configManager.unsetConfiguration(CONFIG_GROUP, key);
        else this.configManager.setConfiguration(CONFIG_GROUP, key, replaced);
    }

    // ------------------------------------------------------------------ events

    onScriptPreFired(event: ScriptPreFired): void {
        // Web clients before 0.1.322 call their own hook of this name, with a number.
        if (typeof event === "number") return;
        const scriptId = event.getScriptId();
        this.guard(`script ${scriptId}`, () => {
            this.tabInterface.onScriptPreFired(scriptId);
            this.layoutManager.onScriptPreFired(scriptId);
        });
    }

    onScriptPostFired(event: ScriptPostFired): void {
        const scriptId = event.getScriptId();
        this.guard(`script ${scriptId}`, () => this.tabInterface.onScriptPostFired(scriptId));
    }

    /** Posted every cycle while dragging, and once more as the button is let go or another is pressed. */
    onWidgetDrag(_event: WidgetDrag): void {
        this.guard("drag", () => this.tabInterface.onWidgetDrag(this.runeLite.getMouseCurrentButton() !== LEFT_BUTTON));
    }

    onWidgetClosed(event: WidgetClosed): void {
        if (event.getGroupId() === 12 && event.isUnload()) this.tabInterface.onBankClosed();
    }

    /** A `tag:` search lists the tag's tradeable items. */
    onGrandExchangeSearched(event: GrandExchangeSearched): void {
        const input = this.client.getVarcStrValue(MESLAYERINPUT);
        if (!input.startsWith(TAG_SEARCH)) return;
        event.consume();

        const tag = input.substring(TAG_SEARCH.length).trim();
        const ids = new Set<number>();
        for (const item of this.tagManager.getItemsForTag(tag)) {
            for (const id of getVariations(Math.abs(item))) {
                if (this.client.getItemDefinition(id)?.isTradable) ids.add(id);
            }
        }
        const sorted = [...ids].sort((a, b) => a - b).slice(0, MAX_RESULT_COUNT);
        this.runeLite.setGeSearchResultIndex(0);
        this.runeLite.setGeSearchResultCount(sorted.length);
        this.runeLite.setGeSearchResultIds(sorted);
    }

    onScriptCallbackEvent(event: ScriptCallbackEvent): void {
        const vm = this.client.vm;
        if (vm) this.guard(event.getEventName(), () => this.scriptCallback(event.getEventName(), vm));
    }

    private scriptCallback(eventName: string, vm: NonNullable<BankTagsClient["vm"]>): void {
        const intStack = vm.intStack;
        const intStackSize = vm.intStackSize;
        const objectStack = vm.stringStack;
        const objectStackSize = vm.stringStackSize;

        switch (eventName) {
            case "setSearchBankInputText":
                objectStack[objectStackSize - 1] = SEARCH_BANK_INPUT_TEXT;
                break;
            case "setSearchBankInputTextFound":
                objectStack[objectStackSize - 1] = searchBankInputTextFound(intStack[intStackSize - 1]);
                break;
            case "bankSearchFilter": {
                const itemId = intStack[intStackSize - 1];
                let searchfilter = String(objectStack[objectStackSize - 1] ?? "");

                let tag = this.activeBankTag;
                let tagSearch = true;
                // Shared storage uses ~bankmain_filteritem too: tag searches work there, but not
                // the active tab's tag.
                const bankOpen = this.client.getItemContainer(BANK) !== undefined;
                if (tag === null || !bankOpen) {
                    if (!searchfilter) return;
                    tagSearch = searchfilter.startsWith(TAG_SEARCH);
                    if (tagSearch) searchfilter = searchfilter.substring(TAG_SEARCH.length).trim();
                    tag = this.buildSearchFilterBankTag(searchfilter);
                }

                // Item -1 always passes on a laid-out tab, so items can be dragged to it.
                if (itemId === -1 && this.activeLayout !== null) return;

                if (itemId > -1 && tag.contains(itemId)) {
                    intStack[intStackSize - 2] = 1;
                } else if (tagSearch) {
                    // Untagged: no match, even if the name contains the tag.
                    intStack[intStackSize - 2] = 0;
                }
                break;
            }
            case "getSearchingTagTab":
                // The script pushes 0; only set it, so another plugin's tab (Quest Helper's) can too.
                if (this.activeBankTag !== null) intStack[intStackSize - 1] = 1;
                break;
            case "bankBuildTab":
                // The single-tab view hides the separators without repositioning the items.
                if (
                    this.activeBankTag !== null &&
                    (this.tabInterface.isTagTabActive() || this.config.removeSeparators() || this.activeLayout !== null)
                ) {
                    intStack[intStackSize - 1] = 1;
                }
                break;
        }
    }

    /** Adds the bank's options once its menu is built: unlike RuneLite's, it can lack the "Examine" they go by. */
    onPostMenuSort(_event: PostMenuSort): void {
        this.guard("menu", () => {
            const menu = this.runeLite.getMenu();
            const entries = menu.getMenuEntries();
            const context = bankMenuContext(entries);
            if (!context) return;
            const { componentId, itemId } = context;
            if (componentId === Bankmain.ITEMS && itemId >= 0 && isBankItemMenu(entries)) this.addEditTags(menu, itemId);
            this.tabInterface.addMenuEntries(menu, context);
        });
    }

    /** "Edit-tags (n)" just above Examine on a bank item. */
    private addEditTags(menu: Menu, itemId: number): void {
        const tags = this.tagManager.getTags(itemId, false);
        for (const tag of this.tagManager.getTags(itemId, true)) tags.add(tag);
        const tagCount = [...tags].filter((tag) => !this.tagManager.isHidden(tag)).length;
        addAboveExamine(menu, tagCount > 0 ? `${EDIT_TAGS_MENU_OPTION} (${tagCount})` : EDIT_TAGS_MENU_OPTION, () => this.editTags(itemId));
    }

    private editTags(itemId: number): void {
        const name = this.client.getItemDefinition(itemId)?.name ?? "";
        // Tags, then variation tags with a * after them.
        const tags = [...this.tagManager.getTags(itemId, false)].filter((t) => !this.tagManager.isHidden(t));
        for (const t of this.tagManager.getTags(itemId, true)) if (!this.tagManager.isHidden(t)) tags.push(t + VAR_TAG_SUFFIX);

        this.chatbox
            .openTextInput(`${name} tags:<br>(append ${VAR_TAG_SUFFIX} for variation tag)`)
            .addCharValidator(charValidator)
            .value(toCSV(tags))
            .onDone((newValue: string) => {
                // Tags ending in * are variation tags.
                const newTags = fromCSV(newValue.toLowerCase());
                const newVarTags = newTags.filter((s) => s.endsWith(VAR_TAG_SUFFIX)).map((s) => s.slice(0, -VAR_TAG_SUFFIX.length));
                this.tagManager.setTagString(itemId, toCSV(newTags.filter((s) => !s.endsWith(VAR_TAG_SUFFIX))), false);
                this.tagManager.setTagString(itemId, toCSV(newVarTags), true);
                // Rebuild an open tab to show the change.
                this.tabInterface.reloadActiveTab();
            })
            .build();
    }

    onMenuOptionClicked(event: MenuOptionClicked): void {
        // Web clients before 0.1.322 call their own hook of this name, with a plain object.
        if (!("getMenuEntry" in event)) return;
        this.guard("menu click", () => this.tabInterface.onMenuOptionClicked(event));
    }

    /** Runs a hook; a failure is logged and never reaches the bank's scripts or the client. */
    private guard<T>(what: string, fn: () => T): T | undefined {
        try {
            return fn();
        } catch (error) {
            console.warn(`[banktags] ${what} failed`, error);
            return undefined;
        }
    }

    onConfigChanged(event: ConfigChanged): void {
        if (event.getGroup() === CONFIG_GROUP && event.getKey() === "useTabs") this.reinitBank();
    }

    // ------------------------------------------------------------------ BankTagsService

    getActiveTag(): string | null {
        return this.activeTag;
    }

    getActiveBankTag(): BankTag | null {
        return this.activeBankTag;
    }

    getActiveLayout(): Layout | null {
        return this.activeLayout;
    }

    getOptions(): number {
        return this.options;
    }

    openTag(tag: string | null, layout: Layout | null, options: number = OPTION_ALLOW_MODIFICATIONS): void {
        if (tag === null) {
            this.activeTag = null;
            this.activeBankTag = null;
            this.activeLayout = null;
            this.options = 0;
            return;
        }
        this.activeTag = tag;
        this.activeBankTag = this.buildSearchFilterBankTag(tag);
        this.activeLayout = layout;
        this.options = options;
        this.tabInterface.openTag(tag, layout, options, true);
    }

    /** A tag's items, and a plugin's custom tag of that name. */
    private buildSearchFilterBankTag(tag: string): BankTag {
        const custom = this.tagManager.findCustomTag(tag);
        return { contains: (itemId) => this.tagManager.findTag(itemId, tag) || (custom?.contains(itemId) ?? false) };
    }

    openBankTag(name: string, options: number = OPTION_ALLOW_MODIFICATIONS): void {
        const layout = (options & OPTION_NO_LAYOUT) !== 0 ? null : this.layoutManager.loadLayout(name);
        this.openTag(name, layout, options);
    }

    closeBankTag(): void {
        this.tabInterface.closeTag(false);
        this.activeTag = null;
        this.activeBankTag = null;
        this.activeLayout = null;
        this.options = 0;
        this.bankSearch.layoutBank();
    }

    /** For other plugins: the widget of a bank component, as RuneLite's client.getWidget. */
    getWidget(componentId: number): WidgetNode | undefined {
        return this.client.getWidget(componentId);
    }
}
