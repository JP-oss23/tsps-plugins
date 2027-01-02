"use strict";
// Written by TSPS Studio (npm run world -- loader), from engine/changes.ts. Change it there.
function changeOf(CHANGE) {
  const module = { exports: {} };

  module.exports = {
    name: "Studio change: " + CHANGE.was,
    description: "Changes " + CHANGE.was + " (" + CHANGE.kind + " " + CHANGE.ids.join(", ") + ").",
    register(api) {
      const { core } = api, { CacheDefinitions } = core;
      if (CHANGE.definitions.length) {
        // At once: the map and the creatures on it are read before onServerStartup.
        try { CacheDefinitions.registerCustomDefinitions(CHANGE.definitions, CHANGE.source); }
        catch (error) { console.error("[studio] " + CHANGE.was + " stays as it was: " + error.message + ". This TSPS may be too old to change its own definitions, or something else changes the same one."); return; }
      }
      api.onServerStartup(() => {
        const own = new Set(CHANGE.models.map((m) => m.id)), s = CHANGE.server;
        if (own.size) CacheDefinitions.setCustomModels([...CacheDefinitions.getCustomModels().filter((m) => !own.has(m.id)), ...CHANGE.models]);
        for (const id of CHANGE.ids) {
          if (CHANGE.kind === "loc") {
            if (s.examine !== undefined) { core.ObjectDefinition.examineText(id); core.ObjectDefinition.examines[id] = s.examine; }
            continue;
          }
          const definition = (CHANGE.kind === "npc" ? core.NpcDefinition : core.ItemDefinition).forId(id), { stats, ...rest } = s;
          if (!definition) continue;
          Object.assign(definition, rest);
          if (CHANGE.kind === "item" && rest.tradeable !== undefined) { definition.untradeable = !rest.tradeable; definition.playerTradeable = rest.tradeable; }
          if (stats) {
            const levels = Array.isArray(definition.stats) ? definition.stats.slice() : [];
            ["attack", "strength", "defence", "ranged", "magic"].forEach((k, i) => { if (stats[k] !== undefined) levels[i] = stats[k]; });
            for (let i = 0; i < 18; i++) levels[i] = levels[i] || 0;
            definition.stats = levels;
            for (const k of ["hitpoints", "combatLevel"]) if (stats[k] !== undefined) definition[k] = stats[k];
          }
        }
      });
    },
  };

  return module.exports;
}

module.exports = { changeOf };
