import assert from "node:assert/strict";
import { GameState } from "@runelite/api/GameState";
import { GameStateChanged, PluginMessage } from "@runelite/api/events";
import { test } from "node:test";
import { DEFAULT_ENVIRONMENT } from "../game/plugins/hd/HdEnvironment";
import { sharedCycleHour, WeatherAtmosphere } from "../game/plugins/realweather/WeatherAtmosphere";
import { regionAllowsWeather } from "../game/plugins/realweather/WeatherClimate";
import { defaultWeatherOptions, Weather, weatherPresetEnabled, type WeatherOptions } from "../game/plugins/realweather/WeatherConfig";
import { applyWorldWeather, readWorldWeather, SHARED_KEYS, WorldWeatherSync } from "../game/plugins/realweather/WorldWeather";

const defaults = defaultWeatherOptions();
const mine: WeatherOptions = {
    ...defaults, season: "Winter", weatherChangeMinutes: defaults.weatherChangeMinutes + 7, timeMode: "Local time",
    previewWeather: "Storm", quality: "Low", weatherAudio: false, reducedEffects: true,
};
const forecast = { shared: true, preset: "Automatic" };

test("a world that leaves the weather alone changes nothing", () => {
    assert.equal(readWorldWeather(undefined), undefined);
    assert.equal(readWorldWeather({ shared: false, preset: "Blizzard" }), undefined);
    assert.equal(applyWorldWeather(mine, undefined), mine);
});

test("a shared world sets the forecast and keeps how the weather looks", () => {
    const options = applyWorldWeather(mine, readWorldWeather(forecast));
    for (const key of SHARED_KEYS) assert.equal(options[key], defaults[key], key);
    assert.equal(options.previewWeather, "Automatic");
    assert.equal(options.sharedClock, true);
    assert.equal(options.quality, "Low");
    assert.equal(options.weatherAudio, false);
    assert.equal(options.reducedEffects, true);
});

test("two players with different settings get the same forecast settings", () => {
    const world = readWorldWeather(forecast);
    const a = applyWorldWeather(mine, world), b = applyWorldWeather({ ...defaults, season: "Summer", weatherVolatility: "True random" }, world);
    for (const key of [...SHARED_KEYS, "previewWeather", "sharedClock"] as const) assert.equal(a[key], b[key], key);
});

test("a world weather is shown in every region, whatever the player's toggles say", () => {
    // The atmosphere draws a preset when weatherPresetEnabled passes and, with regional logic on,
    // regionAllowsWeather does too. A desert refuses snow and a snowfield refuses a sandstorm.
    const closed: WeatherOptions = { ...mine, sunShowers: false, hailstorms: false, fantasyWeather: false, extremeWeather: false, regionalLogic: true };
    const climates = ["temperate", "marsh", "coastal", "cold", "desert", "tropical"] as const;
    for (const preset of Object.values(Weather)) {
        if (preset === "Automatic") continue;
        const options = applyWorldWeather(closed, readWorldWeather({ shared: true, preset }));
        assert.equal(options.previewWeather, preset);
        assert.equal(weatherPresetEnabled(preset, options), true, `${preset} passes the pattern toggles`);
        for (const climate of climates) {
            assert.equal(!options.regionalLogic || regionAllowsWeather(climate, preset), true, `${preset} is drawn in ${climate}`);
        }
    }
});

test("the forecast keeps the regional filter", () => {
    assert.equal(applyWorldWeather(mine, readWorldWeather(forecast)).regionalLogic, defaults.regionalLogic);
});

test("an unknown preset falls back to the forecast", () => {
    assert.equal(readWorldWeather({ shared: true, preset: "Frogs" })?.preset, "Automatic");
    assert.equal(readWorldWeather({ shared: true })?.preset, "Automatic");
    assert.equal(readWorldWeather({ shared: true, preset: 7 })?.preset, "Automatic");
});

test("a world's preset is matched whatever its case or padding", () => {
    // The world's setting is typed on the host panel: "rain" is Rain, not the forecast.
    assert.equal(readWorldWeather({ shared: true, preset: "rain" })?.preset, "Rain");
    assert.equal(readWorldWeather({ shared: true, preset: "  BLIZZARD " })?.preset, "Blizzard");
    assert.equal(readWorldWeather({ shared: true, preset: "extreme FOG" })?.preset, "Extreme fog");
    assert.equal(readWorldWeather({ shared: true, preset: "automatic" })?.preset, "Automatic");
});

test("two clocks started at different times agree on the hour", () => {
    const cycle = defaults.dayNightCycleMinutes;
    const now = Date.UTC(2026, 11, 19, 16, 51, 32);
    // The wall clock is all the hour depends on: not when a client started, nor its time zone.
    const start = sharedCycleHour(now, cycle);
    assert.ok(start >= 0 && start < 24);
    // A quarter of a cycle later the hour has moved six hours, and a whole cycle later it is back.
    const quarter = sharedCycleHour(now + cycle * 60_000 / 4, cycle);
    assert.ok(Math.abs(((quarter - start + 24) % 24) - 6) < 1e-6);
    assert.ok(Math.abs(sharedCycleHour(now + cycle * 60_000, cycle) - start) < 1e-6);
    assert.equal(sharedCycleHour(0, cycle), 0);
});

test("two clients that logged in at different times draw the same hour", () => {
    const host = {
        playerPosUni: [3220, 3220],
        getPlayerRawPlane: () => 0,
        mapManager: { visibleMaps: [{ getRenderBaseWorldX: () => 3200, getRenderBaseWorldY: () => 3200, getTileRenderFlag: () => 0 }] },
    };
    const options = applyWorldWeather(mine, readWorldWeather(forecast));
    const start = Date.UTC(2026, 11, 19, 3, 7, 0), later = start + 47 * 60_000;
    // One client has been in for 47 minutes, a frame a second; the other logs in now.
    const early = new WeatherAtmosphere();
    let frame = early.update(host as never, DEFAULT_ENVIRONMENT, options, 0, start);
    for (let ms = 1000; ms <= later - start; ms += 1000) frame = early.update(host as never, DEFAULT_ENVIRONMENT, options, ms, start + ms);
    const fresh = new WeatherAtmosphere().update(host as never, DEFAULT_ENVIRONMENT, options, 0, later);
    const apart = Math.abs(frame.hour - fresh.hour);
    assert.ok(Math.min(apart, 24 - apart) < 0.05, `hours ${frame.hour} and ${fresh.hour}`);
    assert.ok(Math.abs(fresh.hour - sharedCycleHour(later, options.dayNightCycleMinutes)) < 1e-6);
});

test("the plugin's options follow the world as it is set, changed and cleared", () => {
    const saved = { ...mine };
    let message: unknown;
    const sync = new WorldWeatherSync(mine);
    // No world: the player's own options, the same object every frame.
    assert.equal(sync.sync(message), mine);
    assert.equal(sync.sync(message), mine);
    assert.equal(sync.world, undefined);
    // The world starts sharing: applied once, then the same object every frame.
    message = { shared: true, preset: "Automatic" };
    const first = sync.sync(message);
    assert.notEqual(first, mine);
    assert.equal(first.season, defaults.season);
    assert.equal(sync.sync(message), first);
    assert.equal(sync.options, first);
    assert.equal(sync.world?.preset, "Automatic");
    // The world sets a weather mid-session: the server sends a new message, so a new object.
    message = { shared: true, preset: "Blizzard" };
    const storm = sync.sync(message);
    assert.notEqual(storm, first);
    assert.equal(storm.previewWeather, "Blizzard");
    assert.equal(sync.sync(message), storm);
    // The player changes a look setting meanwhile: kept; a forecast setting: still the world's.
    const changed = sync.setOwn({ ...mine, quality: "High", season: "Summer" });
    assert.equal(changed.quality, "High");
    assert.equal(changed.season, defaults.season);
    assert.equal(changed.previewWeather, "Blizzard");
    // Sharing stops: what the player saved is what is drawn again.
    message = undefined;
    const back = sync.sync(message);
    assert.equal(back.season, "Summer");
    assert.equal(back.previewWeather, "Storm");
    assert.equal(back.sharedClock, undefined);
    assert.equal(sync.world, undefined);
    // The player's own options were never written to.
    assert.deepEqual(mine, saved);
});

test("weather messages stay scoped to the active world", () => {
    Object.assign(globalThis, { self: globalThis });
    const { RealWeatherPlugin } = require("../game/plugins/realweather/RealWeatherPlugin");
    const shared = new WorldWeatherSync(mine);
    const plugin = Object.assign(Object.create(RealWeatherPlugin.prototype), {
        shared, options: mine, client: { isLoggedIn: () => true },
    });
    const rain = { shared: true, preset: "Rain" };
    plugin.onPluginMessage(new PluginMessage("unrelated", rain));
    assert.equal(plugin.options, mine);
    for (const state of [GameState.HOPPING, GameState.LOGIN_SCREEN]) {
        plugin.onPluginMessage(new PluginMessage("real-weather", rain));
        assert.equal(plugin.options.previewWeather, "Rain");
        plugin.onGameStateChanged(new GameStateChanged(GameState.LOADING));
        assert.equal(plugin.options.previewWeather, "Rain");
        plugin.onGameStateChanged(new GameStateChanged(state));
        assert.equal(plugin.options, mine);
    }
});
