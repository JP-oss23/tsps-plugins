import type { PlayerSnapshot, RoutingSettings } from "./requirement/Requirements";

// Remember exactly the reads the gate chain made, including failed gates. If a
// short-circuit changes, the next pass records the newly reachable reads too.
function tracked<K, V>(read: (key: K) => V) {
    const values = new Map<K, V>();
    return {
        get(key: K): V {
            if (!values.has(key)) values.set(key, read(key));
            return values.get(key)!;
        },
        matches(current: (key: K) => V): boolean {
            for (const [key, value] of values) if (current(key) !== value) return false;
            return true;
        },
    };
}

function sameItems(a: PlayerSnapshot["bank"], b: PlayerSnapshot["bank"]): boolean {
    if (!a || !b) return a === b;
    if (a.size !== b.size) return false;
    for (const [id, quantity] of a) if (b.get(id) !== quantity) return false;
    return true;
}

/** One immutable routing snapshot per plugin, independent of start and target. */
export function routingInputs(player: PlayerSnapshot, settings: RoutingSettings) {
    const quests = tracked(player.questState), bits = tracked(player.varbit), vars = tracked(player.varp);
    const enabled = tracked(settings.enabled), cost = tracked(settings.cost);
    const levels = [...player.levels], carried = new Map(player.carried);
    const bank = player.bank && new Map(player.bank);
    const unlocks = new Set(settings.declaredUnlocks);
    const { currentTimeMinutes } = player;
    return {
        player: { ...player, levels, carried, bank, questState: quests.get, varbit: bits.get, varp: vars.get },
        settings: { ...settings, declaredUnlocks: unlocks, enabled: enabled.get, cost: cost.get },
        matches(p: PlayerSnapshot, s: RoutingSettings): boolean {
            return p.currentTimeMinutes === currentTimeMinutes && p.levels.length === levels.length
                && levels.every((v, i) => p.levels[i] === v)
                && sameItems(carried, p.carried) && sameItems(bank, p.bank)
                && settings.respawnPoint === s.respawnPoint && settings.currencyThreshold === s.currencyThreshold
                && settings.teleportationItem === s.teleportationItem && unlocks.size === s.declaredUnlocks.size
                && [...unlocks].every(u => s.declaredUnlocks.has(u))
                && enabled.matches(s.enabled) && cost.matches(s.cost)
                && bits.matches(p.varbit) && vars.matches(p.varp) && quests.matches(p.questState);
        },
    };
}
