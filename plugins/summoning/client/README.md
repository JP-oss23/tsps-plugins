# Summoning client companion

By JP-oss23. Ported from the original Summoning client plugin into the unified Plugin Hub.

Install [Summoning](../README.md) and either Summoning Mounts or Summoning Companies on the server. Each extension lists `summoning` in `requiredClientPlugins`. The stock client loads this companion when joining a world with either extension. Base Summoning works on its own.

## Features

- Mounts places riders on their familiars, follows flights with the camera and draws projectiles from the familiar's head or claws.
- Companies shows pouch levels, the Orb of command view, the minimap and targeting for Move, Attack, Gather, Bring and Special.

The plugin uses the client's existing actor, camera, projectile and view hooks. The server sends asset IDs and state over the `summoning` plugin channel and validates player orders. No external service receives data. Flight and the Orb of command wait for the client to signal readiness.

## Verification

Run `yarn plugin:test summoning` in the Hub checkout with `TSPS_ROOT` pointing to a compatible TSPS checkout.

1. Join a world with Mounts on a clean client profile. Summon a Spirit eagle and select **Fly**.
2. Fly over a house, shoot a target and select **Land**.
3. On a world with Companies, summon two companies, buy the Orb of command from Pikkupstix and select **Command**. Press Escape to leave the view.
4. Switch to a world with only base Summoning. Check that the camera, controls and overlays return to normal.

## Licence

See the [client plugin licence](../../../client-hub/LICENSE).
