"use strict";

// What this plugin needs of the server it runs in: the numbers of its own things, and the server's code that it builds on. The numbers are
// only known when the server says "cache:ready", so everything but the entry file loads after that.

/** The packages of the things that the code names in short: "summoning:obelisk". */
const PACKAGES = { summoning: "summoning-native", mounts: "summoning-mounts", companies: "summoning-companies" };
const FOLDERS = { sprites: "sprite", animations: "animation", graphics: "graphic", models: "model" };
let api = null, idOf = null, services = null, others = null;

/** "summoning:obelisk" or "summoning:sprites/orb" as its number. */
function id(name) {
  const [short, thing] = name.split(":"), plugin = PACKAGES[short] ?? short, [folder, alias] = thing.split("/");
  if (alias) return idOf(`${plugin}:${alias}`, FOLDERS[folder]);
  for (const kind of ["item", "npc", "object"]) {
    try { return idOf(`${plugin}:${thing}`, kind); } catch { /* not one of these */ }
  }
  return idOf(`${plugin}:${thing}`);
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

/** Familiars of other plugins: "summoning:familiars" { rows }, asked once, before anything of this plugin loads. */
function familiarsOfOthers() {
  if (!others) {
    const request = { rows: [] };
    api.emitCustomEvent("summoning:familiars", request);
    others = request.rows.filter(({ name, npc, pouch, scroll }) => {
      try { return [npc, pouch, scroll].every((thing) => typeof thing === "number" || id(thing) !== undefined); }
      catch (error) { console.error(`[summoning] ${name} left out: ${error.message}`); return false; }
    });
  }
  return others;
}

module.exports = { familiarsOfOthers, id, start, main, core: () => api.core };
