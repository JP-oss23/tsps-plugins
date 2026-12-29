"use strict";

// What this plugin needs of the server it runs in: the numbers of its own things, and the server's code that it builds on. The numbers are
// only known when the server says "cache:ready", so everything but the entry file loads after that.

/** The packages of the things that the code names in short: "summoning:obelisk". */
const PACKAGES = { summoning: "summoning-native", mounts: "summoning-mounts", companies: "summoning-companies" };
const FOLDERS = { sprites: "sprite", animations: "animation", graphics: "graphic", models: "model" };
/** Interfaces, shops and the like have no place in the plugin cache, so their numbers are fixed. */
const FIXED = {
  "companies:tab": 31010,
  "companies:upgrade": 31011,
  "companies:list": 31012,
};
let api = null, idOf = null, services = null;

/** "summoning:obelisk" or "summoning:sprites/orb" as its number. */
function id(name) {
  if (Object.hasOwn(FIXED, name)) return FIXED[name];
  const [short, thing] = name.split(":"), plugin = PACKAGES[short], [folder, alias] = thing.split("/");
  if (alias) return idOf(`${plugin}:${alias}`, FOLDERS[folder]);
  for (const kind of ["item", "npc", "object"]) {
    try { return idOf(`${plugin}:${thing}`, kind); } catch { /* not one of these */ }
  }
  throw new Error(`Unknown name ${name}`);
}

function start(pluginApi, ready) {
  api = pluginApi;
  idOf = ready.idOf;
}

/** The parts of the server's own plugins (content:services). */
function main() {
  if (!services) {
    const request = { services: null };
    api.emitCustomEvent("content:services", request);
    services = request.services;
    if (!services) throw new Error("This server is too old for this plugin: it has no content:services");
  }
  return services;
}

let familiars = null;
/** A file of the Summoning plugin, which this one adds familiars to: "Familiars", "Data", "Details" and so on. */
function summoning(name) {
  if (!familiars) {
    const request = { files: null };
    api.emitCustomEvent("summoning:services", request);
    familiars = request.files;
    if (!familiars) throw new Error("This plugin needs the Summoning plugin");
  }
  return familiars[name];
}

module.exports = { FIXED, id, start, main, core: () => api.core, summoning };
