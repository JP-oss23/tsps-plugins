"use strict";

/** There and back. A player goes back to where they came from, or to the server's own start when that is not known or not there any more. */
const BACK = "tsps-studio:back";

function attach(api, world, open) {
  const { core } = api;
  const regions = new Set([...world.squares, ...world.below, ...world.buried]);
  const inside = (at) => regions.has(((at.getX() >> 6) << 8) | (at.getY() >> 6));
  const spot = ({ x, y, z }) => new core.Location(x, y, z);
  const home = () => core.WorldDefinition.WORLD_SPAWN.clone();
  const kept = (player) => { const at = player.getAttribute?.(BACK); return at && Number.isInteger(at.x) && !inside(spot(at)) ? spot(at) : home(); };

  api.persistAttribute(BACK, null);
  /** Somebody aboard stands on a deck that lies elsewhere: what counts is where the boat is. */
  const placeOf = (player) => core.BoatManager?.rootLocation?.(player) ?? player.getLocation();
  /** A house, an arena or a boat is gone once they leave, and nobody is put back into the Wilderness: they come out at the server's start. */
  const lasts = (player) => !player.getPrivateArea?.() && !(player.getWildernessLevel?.() > 0);
  const travel = ({ player }) => {
    const here = placeOf(player);
    const there = inside(here);
    if (!there && !open) { player.sendMessage(`The way to ${world.name} is closed.`); return; }
    const to = there ? kept(player) : spot(world.start);
    if (!core.TeleportHandler.checkReqs(player, to)) return;
    if (!there) player.setAttribute(BACK, lasts(player) ? { x: here.getX(), y: here.getY(), z: here.getZ() } : null);
    core.TeleportHandler.teleport(player, to, core.TeleportType.NORMAL, false);
  };
  for (const name of ["world", "worlds"]) api.registerCommand(name, travel, undefined, `Travel to ${world.name}, or back.`);

  // Whoever logged out in caves that are shut now comes up again.
  const buried = new Set(world.buried);
  if (open && buried.size) api.onPlayerLogin(({ player }) => { const at = player.getLocation(); if (buried.has(((at.getX() >> 6) << 8) | (at.getY() >> 6))) player.moveTo(spot(world.start)); });
  // Closed: nobody is left on land that is about to go.
  if (!open) api.onPlayerLogin(({ player }) => { if (inside(player.getLocation())) player.moveTo(kept(player)); });
}

module.exports = { attach, BACK };
