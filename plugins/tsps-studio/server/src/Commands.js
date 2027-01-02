"use strict";

/**
 * The commands that a pack names itself: into a fight or an arena, or to watch a cutscene.
 *
 * TSPS keeps one rank for every command, and the last plugin to register one sets it. So a pack that called its fight
 * `item` would open the owner's `::item` to every player. No pack gets a name that is in use: it is asked for when the
 * server starts, when every plugin has its own, and one that is taken becomes `studio-<name>`.
 */
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Somebody who may use every command, so that the list has them all. */
const ANYONE = { getRights: () => ({ getId: () => Number.MAX_SAFE_INTEGER }) };

function commandsOf(api, say) {
  const wanted = [];
  api.onServerStartup(() => {
    const taken = new Set((api.getRegisteredCommands?.(ANYONE) ?? []).map(({ command }) => command));
    for (const { owners, field, run, rights, help } of wanted) {
      const asked = String(owners[0][field] ?? "").trim().toLowerCase();
      const plain = NAME.test(asked) ? asked : asked.replace(/[^a-z0-9-]/g, "").slice(0, 30) || "made";
      let name = plain;
      if (name !== asked || taken.has(name)) {
        name = `studio-${plain}`;
        for (let n = 2; taken.has(name); n++) name = `studio-${plain}-${n}`;
        say(`::${asked} is in use on this server or is no command, so it is ::${name}`);
      }
      taken.add(name);
      for (const owner of owners) owner[field] = name;
      api.registerCommand(name, run, rights, help);
    }
  });
  /** `owners`: everything that says the name under `field`. The first one asks. */
  return (owners, field, run, rights, help) => wanted.push({ owners: owners.filter(Boolean), field, run, rights, help });
}

module.exports = { commandsOf };
