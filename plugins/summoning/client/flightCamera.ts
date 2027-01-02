import type { CameraTarget } from "../../../content/Hooks";
import { onDeck, standingAt } from "./game";
import { asideOf, BESIDE, flightOf, riderUp, tumbleOf } from "./Flight";

/** The part of the step into or out of the saddle that the camera still has to make after a second. */
const LEFT = 0.03;
let saddle = 0;
let last = 0;
export const resetFlightCamera = (): void => { saddle = 0; };

/**
 * The camera follows the rider in the air. It goes along with a climb, from the tile beside the mount to the saddle or back, so it is
 * already there when the rider stands on that tile.
 */
export function followFlight(host: any, index: number | undefined, view: number): CameraTarget | undefined {
    if (index === undefined) return undefined;
    const client = host.osrsClient, players = client.playerEcs, now = performance.now();
    const left = Math.pow(LEFT, Math.min(0.1, (now - last) / 1000));
    last = now;
    const flight = flightOf(view), falls = flight && tumbleOf(host, index);
    const aside = falls ? falls.aside : flight ? asideOf(players, index) : 0;
    const at = flight && onDeck(host, view, players.getX(index) + aside, players.getY(index));
    const climbed = 1 - aside / BESIDE;
    const wanted = flight && at && !falls ? riderUp(client, index) * climbed : 0;
    saddle = wanted + (saddle - wanted) * left;
    if (!at) {
        // Just landed: the rest of the way down.
        return view < 0 && saddle >= 0.01 ? { x: players.getX(index), y: players.getY(index), level: players.getLevel(index) | 0, up: saddle } : undefined;
    }
    const ground = standingAt(host, at.x / 128, at.y / 128);
    return { x: at.x, y: at.y, level: 0, up: falls ? falls.up - ground : saddle + (flight!.up - ground) * climbed };
}
