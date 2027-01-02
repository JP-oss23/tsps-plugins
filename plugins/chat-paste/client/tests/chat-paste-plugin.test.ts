import { strict as assert } from "node:assert";
import { InputManager } from "../game/InputManager";
import { processConstructionKeyboardInput, processWidgetKeyboardInput } from "../game/widgets/input/widgetKeyboardInput";
import { Opcodes } from "../rs/cs2/Opcodes";
import { LoginIndex } from "../game/login/GameState";
import { handleKeyInput as loginKey } from "../game/login/renderer/input/keyboard";
import { ChatPastePlugin, MAX_PASTE_LENGTH, isPasteShortcut, pasteText } from "../game/plugins/chatpaste/ChatPastePlugin";

const key = (code: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey", boolean>> = {}) =>
    ({ code, key: code.replace("Key", "").toLowerCase(), ctrlKey: false, metaKey: false, altKey: false, ...mods }) as KeyboardEvent;

assert.ok(isPasteShortcut(key("KeyV", { ctrlKey: true })));
assert.ok(isPasteShortcut(key("KeyV", { metaKey: true })), "Cmd+V");
assert.ok(!isPasteShortcut(key("KeyV")), "a plain v is typed");
assert.ok(!isPasteShortcut(key("KeyC", { ctrlKey: true })));
assert.ok(!isPasteShortcut(key("KeyV", { ctrlKey: true, altKey: true })));

assert.equal(pasteText("::tele 3222\r\n3218\t0"), "::tele 3222 3218 0", "one line");
assert.equal(pasteText("café \u{1F600}!"), "café !", "Latin-1 stays, emoji go");
assert.equal(pasteText("x".repeat(200)).length, MAX_PASTE_LENGTH);

// The plugin: lets the shortcut through to the browser, then types the paste.
type Keys = { keyTyped: number; keyPressed: number; code: string };
/** A client with only the method the current client has (`enqueueEdit`) or only the older one. */
function standIn(kind: "edit" | "typedChar") {
    let filter: ((type: string, event: any) => boolean) | undefined;
    const typed: number[] = [];
    const calls: string[] = [];
    const input: Record<string, unknown> = {
        addInputFilter: (f: (type: string, event: any) => boolean) => ((filter = f), () => (filter = undefined)),
    };
    if (kind === "edit") {
        input.enqueueEdit = (edit: () => Iterable<Keys>) => {
            calls.push("edit");
            for (const k of edit()) {
                assert.equal(k.keyTyped, -1, "a typed character, not a key press");
                typed.push(k.keyPressed);
            }
        };
    } else {
        input.enqueueTypedChar = (c: number) => void (calls.push("char"), typed.push(c));
    }
    return { input, typed, calls, filter: () => filter };
}

for (const kind of ["edit", "typedChar"] as const) {
    const client = standIn(kind);
    const { input, typed, calls } = client;
    const listeners = new Map<string, (e: Event) => void>();
    const target = {
        addEventListener: (type: string, fn: any) => void listeners.set(type, fn),
        removeEventListener: (type: string) => void listeners.delete(type),
    };
    const plugin = new ChatPastePlugin(input as any, target as any);
    void plugin.start();
    assert.equal(client.filter()?.("keyPressed", key("KeyV", { ctrlKey: true })), true, "the game skips Ctrl+V");
    assert.equal(client.filter()?.("keyPressed", key("KeyA")), false);
    assert.equal(client.filter()?.("mousePressed", {}), false);

    let prevented = false;
    const paste = (text: string, tagName = "CANVAS") =>
        listeners.get("paste")!({
            clipboardData: { getData: () => text },
            target: { tagName, isContentEditable: false },
            preventDefault: () => (prevented = true),
        } as unknown as Event);
    paste("hi all");
    assert.equal(String.fromCharCode(...typed), "hi all", kind + ": in order, once");
    assert.equal(calls.length, kind === "edit" ? 1 : 6, kind + ": one edit for the paste, or one call a character");
    assert.ok(prevented);
    typed.length = 0;
    paste("into a panel field", "INPUT");
    assert.deepEqual(typed, [], "pastes into the page's own inputs are theirs");
    paste("é\u0001\u{1F600}x");
    assert.equal(String.fromCharCode(...typed), "éx", kind + ": only characters the game can draw");
    typed.length = 0;
    paste("y".repeat(200));
    assert.equal(typed.length, MAX_PASTE_LENGTH, kind + ": an 80-character line, no more");

    void plugin.stop();
    assert.equal(client.filter(), undefined);
    assert.equal(listeners.size, 0);
}

// A client with neither method types nothing, and a paste does not throw.
{
    const input = { addInputFilter: () => () => undefined };
    const listeners = new Map<string, (e: Event) => void>();
    const plugin = new ChatPastePlugin(input as any, {
        addEventListener: (type: string, fn: any) => void listeners.set(type, fn),
        removeEventListener: () => undefined,
    } as any);
    void plugin.start();
    listeners.get("paste")!({
        clipboardData: { getData: () => "hello" }, target: { tagName: "CANVAS" }, preventDefault: () => undefined,
    } as unknown as Event);
}

// The client's own input manager and its widget keyboard code, whichever client this runs on:
// the paste reaches an open prompt in order and once, and counts as keyboard activity.
{
    let ms = 0;
    const input = new InputManager();
    (input as any).nowMs = () => ms;
    const listeners = new Map<string, (e: Event) => void>();
    const plugin = new ChatPastePlugin(input, {
        addEventListener: (type: string, fn: any) => void listeners.set(type, fn),
        removeEventListener: (type: string) => void listeners.delete(type),
    } as any);
    void plugin.start();
    const vm = { inputDialogType: 3, inputDialogString: "" };
    const varcs = new Map<number, string>();
    const deps: any = {
        getCs2Vm: () => vm,
        getVarManager: () => ({ setVarcString: (id: number, v: string) => void varcs.set(id, v), getVarcInt: () => 0 }),
        getPendingInputDialogAction: () => null,
        getPendingTradeQuantityAction: () => null,
        getCustomInterfaces: () => ({ handleSearchKeyEvents: () => false }),
    };
    const widgetManager: any = { rootInterface: -1, interfaceParents: new Map() };
    const frame: any = { input, mx: 0, my: 0 };
    ms = 700;
    input.noteActivity();
    ms = 900;
    listeners.get("paste")!({
        clipboardData: { getData: () => "::tele 3222 3218 0" },
        target: { tagName: "CANVAS" },
        preventDefault: () => undefined,
    } as unknown as Event);
    assert.equal(input.lastInputTimeMs, 900, "a paste is activity");
    assert.equal(input.idleTime, 0);
    processWidgetKeyboardInput(deps, frame, widgetManager);
    assert.equal(vm.inputDialogString, "::tele 3222 3218 0", "the open prompt took the paste in order, once");
    assert.equal(varcs.get(335), "::tele 3222 3218 0");
    void plugin.stop();
}

/** The client's own paste target and plugin, for the cases below. */
function pasteInto(input: InputManager, client?: any) {
    const listeners = new Map<string, (e: Event) => void>();
    const plugin = new ChatPastePlugin(input, {
        addEventListener: (type: string, fn: any) => void listeners.set(type, fn),
        removeEventListener: (type: string) => void listeners.delete(type),
    } as any, client);
    void plugin.start();
    return (text: string) => listeners.get("paste")!({
        clipboardData: { getData: () => text }, target: { tagName: "CANVAS" }, preventDefault: () => undefined,
    } as unknown as Event);
}
// Current clients have the edit method; older ones also have no guard for numbered options.
const hasEdit = typeof (InputManager.prototype as any).enqueueEdit === "function";

// The login screen, with the real input manager and the login form's own key handling. Its render
// loop takes letters from readChar (which an older client's typed characters fill) and the plugin
// types them itself on a client whose edits do not reach that queue: once either way.
for (const [loginIndex, field, limit] of [
    [LoginIndex.LOGIN_FORM, 0, 320], [LoginIndex.LOGIN_FORM, 1, 20], [LoginIndex.FORGOT_PASSWORD, 0, 320],
    [LoginIndex.AUTHENTICATOR, 0, 6], [LoginIndex.WELCOME, 0, 0], [LoginIndex.MESSAGE, 0, 0],
] as const) {
    const input = new InputManager();
    const state: any = { loginIndex, currentLoginField: field, username: "", password: "", otp: "", extension: undefined };
    let onLogin = true;
    const client = {
        isOnLoginScreen: () => onLogin,
        handleLoginKeyInput: (key: string, char: string) => onLogin && loginKey({} as any, state, key, char),
    };
    const paste = pasteInto(input, client);
    const drain = () => { // render.ts's login branch
        for (let char = input.readChar(); char !== -1; char = input.readChar()) client.handleLoginKeyInput("", String.fromCharCode(char));
    };
    const text = loginIndex === LoginIndex.AUTHENTICATOR ? "123456789" : "pw" + "x".repeat(400);
    paste(text);
    drain();
    const got = { [LoginIndex.AUTHENTICATOR]: state.otp, [LoginIndex.LOGIN_FORM]: field ? state.password : state.username }[loginIndex]
        ?? (loginIndex === LoginIndex.FORGOT_PASSWORD ? state.username : "");
    const where = "login state " + loginIndex + " field " + field;
    if (limit === 0) assert.equal(got, "", where + ": no text field, nothing typed");
    else assert.equal(got, text.slice(0, MAX_PASTE_LENGTH).slice(0, limit), where + ": once, in the focused field, up to its limit");
    assert.equal(input.readChar(), -1, where + ": nothing left to be typed a second time");
    if (loginIndex === LoginIndex.LOGIN_FORM && field === 0) {
        assert.equal(state.password, "", "the other field is untouched");
        onLogin = false;
        state.username = "";
        paste("in game");
        drain();
        assert.equal(state.username, "", "off the login screen a paste goes to the game's keys");
    }
}

// Numbered options: a digit in a paste is text. A dialogue's key listener and the construction build
// menu take the paste only as text, also for one digit; older clients have no such guard.
{
    const script = (id: number) => id === 2
        ? { instructions: [Opcodes.APPEND_CHAR], intOperands: [0] } : { instructions: [], intOperands: [] };
    const typing = { uid: 1, eventHandlers: { onKey: { scriptId: 2 } }, x: 0, y: 0 };
    const option = { uid: 2, eventHandlers: { onKey: { scriptId: 3 } }, x: 0, y: 0 };
    for (const text of ["sell 2 yew for 1k", "2"]) {
        const input = new InputManager();
        const paste = pasteInto(input);
        const seen: Array<[string, number]> = [];
        const deps: any = {
            getCs2Vm: () => ({
                inputDialogType: 0, widgetKeyInputMode: 0, context: { loadScript: script },
                invokeEventHandler: (w: any, _: string, ctx: any) => void seen.push([w === typing ? "typing" : "option", ctx.keyPressed]),
            }),
            getVarManager: () => ({ getVarcInt: () => 0, getVarbit: () => 0 }),
            getPendingInputDialogAction: () => null,
            getPendingTradeQuantityAction: () => null,
            getCustomInterfaces: () => ({ handleSearchKeyEvents: () => false }),
            executeScriptListener: () => undefined,
        };
        const frame: any = {
            input, mx: 0, my: 0, allRoots: [typing, option], visibleMap: new Map(), hits: [], getStaticChildren: () => [],
            getInterfaceParentRoots: () => [], isInputCaptureWidget: () => false, getWidgetFlags: () => 0,
            collectFromAllRoots: () => [], invalidateHoverCache: () => undefined,
        };
        const widgetManager: any = {
            rootInterface: -1, interfaceParents: new Map(), isEffectivelyHidden: () => false, getActiveShortcutWidgets: () => [],
        };
        paste(text);
        processWidgetKeyboardInput(deps, frame, widgetManager);
        assert.equal(seen.filter(([w]) => w === "typing").map(([, c]) => String.fromCharCode(c)).join(""), text,
            "the text listener gets the paste in order, once: " + text);
        if (hasEdit) assert.deepEqual(seen.filter(([w]) => w === "option"), [], "no option listener picks a digit of: " + text);
    }
    for (const text of ["2 chairs", "2"]) {
        const input = new InputManager();
        const paste = pasteInto(input);
        let line = "";
        const picked: number[] = [];
        const label = { childIndex: 6, text: "2:" };
        const choice = { uid: 5, eventHandlers: { onKey: true }, children: [label] };
        const vars = { getVarcString: () => line, setVarcString: (_: number, v: string) => void (line = v) };
        const deps: any = {
            getVarManager: () => vars,
            getCs2Vm: () => ({
                inputDialogType: 0, context: {}, invokeEventHandler: (_w: any, _e: string, ctx: any) => void picked.push(ctx.keyPressed),
                deferIfClose: () => undefined,
            }),
            setPendingInputDialogAction: () => undefined,
            setPendingTradeQuantityAction: () => undefined,
            executeScriptListener: () => undefined,
        };
        const widgetManager: any = {
            rootInterface: 458, interfaceParents: new Map(), isEffectivelyHidden: () => false, findWidget: () => undefined,
            getGroup: () => ({ widgetsByUid: new Map([[5, choice]]) }),
        };
        paste(text);
        processConstructionKeyboardInput(deps, input, widgetManager);
        if (hasEdit) {
            assert.deepEqual(picked, [], "the build menu picks no entry from a paste: " + text);
            assert.equal(line, text, "and the chat line gets all of it: " + text);
        }
    }
}
console.log("chat-paste-plugin: ok");
