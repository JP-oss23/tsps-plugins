import { Plugin, type PluginDescriptor } from "@runelite/client/plugins/Plugin";
import { CLIENT_TOKEN, inject } from "@runelite/client/plugins/PluginInjector";
import type { InputManager } from "../../InputManager";
import type { OsrsClient } from "../../OsrsClient";
import { typeChars, type TypedKeyInput } from "../typedinput/typedInput";

/** The longest chat line the game sends. */
export const MAX_PASTE_LENGTH = 80;

/** What the login screen offers: its fields take typed characters from here, not from the input manager's key events. */
type LoginScreen = { isOnLoginScreen?(): boolean; handleLoginKeyInput?(key: string, char: string): boolean };

type PasteTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">;
type PasteInput = Pick<InputManager, "addInputFilter"> & Partial<Pick<InputManager, "activeKeyRemapper">> & TypedKeyInput;

/** Whether a key event is the paste shortcut: Ctrl+V, or Cmd+V on a Mac. */
export function isPasteShortcut(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "code" | "key">): boolean {
    return (event.ctrlKey || event.metaKey) && !event.altKey && (event.code === "KeyV" || event.key.toLowerCase() === "v");
}

/**
 * Clipboard text as one chat line: line breaks and tabs become spaces, and characters the game's
 * fonts have no glyph for (controls, anything past Latin-1) go.
 */
export function pasteText(text: string): string {
    return text
        .replace(/[\r\n\t]+/g, " ")
        .replace(/[^ -~ -ÿ]/g, "")
        .slice(0, MAX_PASTE_LENGTH);
}

/**
 * Ctrl+V (Cmd+V on a Mac) in the game types the clipboard's text, as if typed: into the chatbox,
 * or whatever text input (a bank search, an amount) is open. Not a RuneLite plugin.
 *
 * The game swallows key presses, so the paste shortcut is let through to the browser, which
 * then fires a paste event with the text.
 */
export class ChatPastePlugin extends Plugin {
    static descriptor: PluginDescriptor = {
        name: "Chat Paste",
        description: "Paste text into the chatbox with Ctrl+V",
        tags: ["chat", "clipboard", "copy", "paste", "input"],
        enabledByDefault: false,
        configKey: "chatpasteplugin",
    };

    private readonly input: PasteInput;
    private readonly target: PasteTarget | undefined;
    private readonly client: LoginScreen | undefined;
    private removeFilter?: () => void;
    private readonly onPaste = (event: Event) => this.paste(event as ClipboardEvent);

    constructor(input?: PasteInput, target?: PasteTarget, client?: LoginScreen) {
        super();
        this.input = input ?? inject<OsrsClient>(CLIENT_TOKEN).inputManager;
        this.client = client ?? (input ? undefined : inject<OsrsClient>(CLIENT_TOKEN));
        this.target = target ?? (typeof document !== "undefined" ? document : undefined);
    }

    protected async startUp(): Promise<void> {
        // Returning true skips the game's handling, preventDefault included.
        this.removeFilter = this.input.addInputFilter((type, event) =>
            (type === "keyPressed" || type === "keyReleased") && "code" in event && isPasteShortcut(event));
        this.target?.addEventListener("paste", this.onPaste);
    }

    protected async shutDown(): Promise<void> {
        this.removeFilter?.();
        this.removeFilter = undefined;
        this.target?.removeEventListener("paste", this.onPaste);
    }

    paste(event: Pick<ClipboardEvent, "clipboardData" | "target" | "preventDefault">): void {
        // A paste into the page's own fields (the plugin panels, the login form) is theirs.
        if (isEditable(event.target)) return;
        const text = pasteText(event.clipboardData?.getData("text/plain") ?? "");
        if (!text) return;
        event.preventDefault();
        // The login screen reads its letters from the older client's typed-character queue, which an edit does
        // not fill: type them into the focused field as its own keys do. Older clients fill the queue, so
        // typing them as well would put the text in twice.
        if (this.input.enqueueEdit && this.client?.isOnLoginScreen?.()) {
            for (const char of text) this.client.handleLoginKeyInput?.("", char);
            return;
        }
        // WASD camera's locked chat line ("Press Enter to Chat..."): typed keys don't reach it, nor
        // does a paste. A search or prompt that takes text isn't blocked, so a paste still goes there.
        if (this.input.activeKeyRemapper?.()?.isChatInputBlocked()) return;
        // A paste is text: a digit in it picks no dialogue option, even when it is the only character.
        typeChars(this.input, Array.from(text, (char) => char.charCodeAt(0)), undefined, true);
    }
}

function isEditable(target: EventTarget | null): boolean {
    const element = target as HTMLElement | null;
    if (!element || typeof element.tagName !== "string") return false;
    const tag = element.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || element.isContentEditable === true;
}
