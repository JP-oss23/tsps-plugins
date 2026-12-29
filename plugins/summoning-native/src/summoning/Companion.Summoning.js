"use strict";

// The Summoning client plugin (Hub ID `summoning`): it draws who flies and what the Orb of command shows. It is downloaded after the login, and that can
// fail, so nothing that needs it starts before the client of that player said that it is there.
//
// Plugins with mounts or companies ask `isReady` or `check`, and listen to "summoning:companion-ready" { player }, "summoning:companion-gone" { player } and
// "summoning:companion-order" { player, parts }. What they say to it goes with `send`.

const CHANNEL = "summoning";
/** The one that the client plugin has in messages.ts. */
const VERSION = 1;
/** An order is a few short words and numbers. */
const MOST_PARTS = 6, LONGEST = 32;

const MISSING = "You need the Summoning client plugin for that. It may still be loading: look under Configuration, Plugin hub.";
const OTHER = "Your Summoning client plugin is of another version than this world. Reload the game to update it.";

const ready = new WeakSet(), other = new WeakSet();
let api = null, core = null;

const isReady = (player) => ready.has(player);

/** Why this player can't do something that needs the client plugin, or null. */
const refusal = (player) => (isReady(player) ? null : other.has(player) ? OTHER : MISSING);

function send(player, data) {
  if (isReady(player)) player.getSession().sendClientPacket(core.encodePluginMessage(CHANNEL, data));
}

function gone(player) {
  other.delete(player);
  if (ready.delete(player)) api.emitCustomEvent("summoning:companion-gone", { player });
}

const isPart = (part) => (typeof part === "string" && part.length <= LONGEST) || Number.isSafeInteger(part);

function receive(event) {
  if (event.channel !== CHANNEL) return;
  event.handled = true;
  const { player, data } = event;
  if (data?.type === "ready") {
    if (data.version !== VERSION) { gone(player); other.add(player); return; }
    other.delete(player);
    // Also again: it starts with nothing each time.
    ready.add(player);
    api.emitCustomEvent("summoning:companion-ready", { player });
  } else if (data?.type === "gone") gone(player);
  else if (data?.type === "order" && isReady(player) && Array.isArray(data.parts) && data.parts.length <= MOST_PARTS && data.parts.every(isPart)) {
    api.emitCustomEvent("summoning:companion-order", { player, parts: data.parts.map(String) });
  }
}

function start(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.onCustomEvent("network:plugin-message", receive);
  api.onPlayerLogout(({ player }) => { ready.delete(player); other.delete(player); });
}

module.exports = { start, isReady, refusal, send, CHANNEL, VERSION };
