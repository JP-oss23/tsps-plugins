import { strict as assert } from "node:assert";
import type { Client } from "@runelite/api/Client";
import { ChatMessage, ConfigChanged } from "@runelite/api/events";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { inject } from "@runelite/client/plugins/PluginInjector";
import { ChatNotificationsConfig } from "../game/plugins/chatnotifications/ChatNotificationsConfig";
import { ChatNotificationsPlugin, getLastColor, stripColor } from "../game/plugins/chatnotifications/ChatNotificationsPlugin";
import { OPTION_CHAT_COLOUR_PUBLIC_OPAQUE } from "@runelite/api/gameval/VarPlayerID";
import { ChatHistoryStore } from "../rs/cs2/ChatHistory";
import { bindChatEvents } from "../runelite/impl/ChatEventSource";

assert.equal(ChatNotificationsConfig.group, "chatnotification");
assert.equal(ChatNotificationsConfig.items.highlightOwnName.default, true);
assert.equal(ChatNotificationsPlugin.descriptor.enabledByDefault, false, "off by default, as RuneLite");
assert.equal(getLastColor("a <col=ff00ff>b"), "<col=ff00ff>");
assert.equal(getLastColor("a <col=ff00ff>b</col> c"), "</col>", "back to the line colour");
assert.equal(getLastColor("plain"), null);
assert.equal(stripColor("<col=ff0000>x</col>"), "x");

let publicColourSetting = 0;
const client = {
    getLocalPlayer: () => ({ getName: () => "Cool Guy" }),
    isResized: () => false,
    getVarbitValue: () => 0,
    getVarpValue: (id: number) => (id === OPTION_CHAT_COLOUR_PUBLIC_OPAQUE ? publicColourSetting : 0),
} as unknown as Client;
const history = new ChatHistoryStore();
const config = inject(ConfigManager);
const sent: string[] = [];
// The Notifier writes its message into chat; it must not be matched again.
const notifier = { notify: (m: string) => { sent.push(m); history.addMessage(0, `<col=ff0000>${m}</col>`); } };
const plugin = new ChatNotificationsPlugin(client, notifier);
const bus = new EventBus();
bindChatEvents(history, (event) => bus.post(event));
void plugin.start();
bus.register(plugin);
const shown = (type: number, text: string, from = "", prefix = "") => {
    const uid = history.addMessage(type, text, from, prefix);
    const message = history.getByUid(uid)!;
    return message.runeLiteFormatMessage ?? message.text;
};

// Your name is underlined in the highlight colour wherever it appears, in any case. In public chat
// (opaque chatbox) RuneLite's default highlight is black, and the line goes back to public blue.
assert.equal(shown(2, "hi cool guy, trade?", "Bob"), "hi <col=000000><u>Cool Guy</u><col=0000ff>, trade?");
assert.equal(shown(0, "Welcome, Cool\u00a0Guy."), "Welcome, <col=ef1020><u>Cool Guy</u></col>.",
    "nbsp too; game messages highlight red and close the tag");
assert.equal(shown(2, "<col=00ff00>hey cool guy</col>", "Bob"), "<col=00ff00>hey <col=000000><u>Cool Guy</u><col=00ff00></col>",
    "the colour in force is restored after the name");
assert.equal(shown(2, "i am cool guy", "Cool Guy"), "i am cool guy", "your own lines are left alone");
{
    // The chatbox reads lines by uid (the text) as well as by line (the RuneLite format).
    const uid = history.addMessage(2, "cool guy?", "Bob");
    assert.equal(history.getByUid(uid)!.text, "<col=000000><u>Cool Guy</u><col=0000ff>?");
    assert.equal(history.getExByTypeAndLine(2, 0)[4], "<col=000000><u>Cool Guy</u><col=0000ff>?");
}
assert.deepEqual(sent, [], "no notifications by default");

// Words and regexes.
config.setConfigValue(ChatNotificationsConfig, "highlightWordsString", "dragon, abyssal whip");
config.setConfigValue(ChatNotificationsConfig, "highlightRegexString", "\\d+k\n(unclosed");
plugin.onConfigChanged(new ConfigChanged("chatnotification", "highlightWordsString", undefined, undefined));
assert.equal(shown(2, "selling Dragon bones and an abyssal whip", "Bob"),
    "selling <col=000000>Dragon<col=0000ff> bones and an <col=000000>abyssal whip<col=0000ff>");
assert.equal(shown(2, "dragonhide", "Bob"), "dragonhide", "whole words only");
assert.equal(shown(2, "buying for 500k ea", "Bob"), "buying for <col=000000>500k<col=0000ff> ea", "regex lines; a bad one is skipped");
publicColourSetting = 0x123456 + 1;
assert.equal(shown(2, "500k", "Bob"), "<col=000000>500k<col=123456>", "the in-game chat colour setting wins");
publicColourSetting = 0;

// Notifications.
config.setConfigValue(ChatNotificationsConfig, "notifyOnHighlight", true);
config.setConfigValue(ChatNotificationsConfig, "notifyOnOwnName", true);
config.setConfigValue(ChatNotificationsConfig, "notifyOnPM", true);
config.setConfigValue(ChatNotificationsConfig, "notifyOnTrade", true);
config.setConfigValue(ChatNotificationsConfig, "notifyOnBroadcast", true);
shown(2, "dragon spear?", "Bob");
assert.deepEqual(sent, ["Bob: dragon spear?"]);
sent.length = 0;
shown(41, "anyone seen cool guy", "Alice", "Clan");
assert.deepEqual(sent, ["[Clan] Alice: anyone seen cool guy"], "own name in clan chat, with the channel");
sent.length = 0;
shown(3, "hello <lt>3", "Alice");
assert.deepEqual(sent, ["Alice: hello <3"], "private messages, unescaped");
sent.length = 0;
shown(101, "Sending trade offer...", "Bob");
assert.deepEqual(sent, [], "TRADEREQ text must contain the phrase");
shown(101, "Bob wishes to trade with you.", "Bob");
assert.deepEqual(sent, ["Bob wishes to trade with you."]);
sent.length = 0;
shown(14, "<col=ff0000>News:</col> drop party|12");
assert.deepEqual(sent, ["News: drop party"], "the link token and tags go");
sent.length = 0;
shown(6, "dragon", "Bob");
assert.deepEqual(sent, [], "your own outgoing PMs never notify");

assert.equal(shown(43, "|a dragon was slain", "", "Group"), "|a <col=ef1020>dragon<col=000000> was slain", "a Group Ironman broadcast");
sent.length = 0;
// Group Ironman chat is clan chat with a mark before the text; the mark stays on the line.
assert.equal(shown(41, "|hi cool guy", "Alice", "Group"), "|hi <col=000000><u>Cool Guy</u><col=7f0000>", "in clan chat's colours");
assert.deepEqual(sent, ["[Group] Alice: hi cool guy"], "the notification is without the mark");
sent.length = 0;

// A notification from the client's own Notifier.
assert.equal(shown(99, "a dragon", "RuneLite"), "a dragon", "not matched again");
assert.deepEqual(sent, []);

// A line another plugin changed first: the highlight goes into that text, the notification has the text as it came.
for (const format of [false, true]) {
    const changing = bus.subscribe(ChatMessage, (event) => {
        event.getMessageNode().setValue("[x] dragon");
        if (format) event.getMessageNode().setRuneLiteFormatMessage("[x] dragon");
    }, 1);
    assert.equal(shown(2, "dragon", "Bob"), "[x] <col=000000>dragon<col=0000ff>");
    assert.deepEqual(sent, ["Bob: dragon"]);
    sent.length = 0;
    changing();
}

// A client from before 0.1.328 sends the event without the line.
bus.post(Object.assign(new ChatMessage(101, "Bob", "Bob wishes to trade with you.", null, null as never, 0), { getMessageNode: undefined }));
assert.deepEqual(sent, []);

// Disabling stops it.
bus.unregister(plugin);
void plugin.stop();
assert.equal(shown(2, "dragon", "Bob"), "dragon");
assert.deepEqual(sent, []);

console.log("chat-notifications-plugin: ok");
