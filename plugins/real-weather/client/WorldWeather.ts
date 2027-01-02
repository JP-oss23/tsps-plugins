import { defaultWeatherOptions, isWeatherPreset, Weather, type WeatherOptions, type WeatherPreset } from "./WeatherConfig";

/** Forecast settings received from the server on the real-weather channel. */
export interface WorldWeather {
    /** "Automatic" follows the regional forecast; anything else is the weather everywhere. */
    readonly preset: WeatherPreset;
}

/**
 * The settings that decide which weather a region has and what time it is. On a shared world these
 * come from the defaults, so the forecast (already keyed by region and wall clock) comes out the
 * same on every client. Everything else is how the weather looks, and stays the player's.
 */
export const SHARED_KEYS = [
    "previewTime", "timeMode", "dayNightCycleMinutes", "season", "weatherChangeMinutes", "weatherVolatility",
    "sunShowers", "hailstorms", "fantasyWeather", "extremeWeather", "regionalLogic",
] as const satisfies readonly (keyof WeatherOptions)[];

/** The client's value as a WorldWeather, or undefined on a world that leaves the weather alone. */
export function readWorldWeather(value: unknown): WorldWeather | undefined {
    const row = value as { shared?: unknown; preset?: unknown } | null | undefined;
    if (row?.shared !== true) return undefined;
    return { preset: presetNamed(row.preset) ?? "Automatic" };
}

/** The preset a world named, whatever its case or padding ("rain", " RAIN "); undefined for no preset. */
function presetNamed(value: unknown): WeatherPreset | undefined {
    if (isWeatherPreset(value)) return value;
    if (typeof value !== "string") return undefined;
    const name = value.trim().toLowerCase();
    return Object.values(Weather).find((preset) => preset.toLowerCase() === name);
}

/** The player's options with the world's forecast: the settings in SHARED_KEYS and the preset. */
export function applyWorldWeather(player: WeatherOptions, world: WorldWeather | undefined): WeatherOptions {
    if (!world) return player;
    const defaults = defaultWeatherOptions();
    const options: Record<string, unknown> = { ...player };
    for (const key of SHARED_KEYS) options[key] = defaults[key];
    options.previewWeather = world.preset;
    // One day/night cycle for everyone, read from the wall clock (WeatherAtmosphere.sharedCycleHour).
    options.sharedClock = true;
    if (world.preset !== "Automatic") {
        // A world's weather is the weather everywhere: the pattern toggles and the regional filter
        // (no snow in a desert, sandstorms only in one) would each drop it for some players.
        options.sunShowers = options.hailstorms = options.fantasyWeather = options.extremeWeather = true;
        options.regionalLogic = false;
    }
    return options as unknown as WeatherOptions;
}

/**
 * The plugin's options on any world: the player's own, and what is drawn. It is given the player's
 * options and the server's message and never writes either, so a shared world changes
 * nothing that is saved: when sharing stops, the player's own options are what is drawn again.
 */
export class WorldWeatherSync {
    private own: WeatherOptions;
    private current?: WorldWeather;
    private applied: WeatherOptions;

    constructor(own: WeatherOptions) {
        this.own = own;
        this.applied = own;
    }

    /** The world in charge, if any. */
    get world(): WorldWeather | undefined {
        return this.current;
    }

    /** What is drawn. The same object until the player's options or the world's value change. */
    get options(): WeatherOptions {
        return this.applied;
    }

    /** The player changed a setting (or the plugin started): their options, read from config. */
    setOwn(own: WeatherOptions): WeatherOptions {
        this.own = own;
        this.applied = applyWorldWeather(own, this.current);
        return this.applied;
    }

    sync(source: unknown): WeatherOptions {
        const next = readWorldWeather(source);
        if (next?.preset !== this.current?.preset) {
            this.current = next;
            this.applied = applyWorldWeather(this.own, next);
        }
        return this.applied;
    }
}
