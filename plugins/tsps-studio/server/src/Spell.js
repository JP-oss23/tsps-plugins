"use strict";
const { TICK } = require("./Screen");

/**
 * Shows the Studio's spells: who moves, what flies and what lights up where, each at its own client cycle. Its damage is
 * whoever casts it to say. The Studio worked it out for every distance, from the caster to somebody due east; here it is
 * turned to where they really are.
 */
const middle = (one) => { const at = one.getLocation(), half = (one.getSize() - 1) / 2; return [at.getX() + half, at.getY() + half]; };

function spellsOf(api, screen) {
  const { core } = api;
  const { Animation, Graphic, Location, Projectile, World } = core;

  /** Plays `spell` from one to the other. Answers in how many client cycles it lands. */
  function cast(spell, from, to) {
    const area = from.getPrivateArea(), plane = from.getLocation().getZ(), a = middle(from), b = middle(to), d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const { events, end } = spell.far[Math.max(1, Math.min(spell.far.length, Math.round(d))) - 1];
    const ux = d ? (b[0] - a[0]) / d : 1, uy = d ? (b[1] - a[1]) / d : 0, slots = new Map();
    const near = () => [...World.getPlayers()].filter((player) => player && player.getPrivateArea() === area && player.getLocation().getZ() === plane && player.getLocation().isWithinDistance(from.getLocation(), 40));
    const alive = (one) => one.isRegistered() && one.getHitpoints() > 0;
    let land = 0;
    from.setMobileInteraction(to);
    for (const event of events) {
      const one = event.actor === "caster" ? from : to;
      if (event.type === "anim") {
        if (event.anim < 0) continue;
        const play = () => { if (alive(one)) one.performAnimation(new Animation(event.anim)); };
        if (event.cycle < TICK) play(); else screen.later(Math.floor(event.cycle / TICK), play);
      } else if (event.type === "graphic") {
        if (event.graphic < 0) continue;
        const slot = slots.get(one) ?? 0; slots.set(one, slot + 1);
        one.performGraphicInSlot(slot, Graphic.delayed(event.graphic, event.cycle, event.height));
      } else if (event.type === "floor") {
        if (event.graphic < 0) continue;
        const spot = new Location(Math.round(a[0] + ux * event.x - uy * event.y), Math.round(a[1] + uy * event.x + ux * event.y), plane);
        for (const player of near()) player.getPacketSender().sendGraphic(Graphic.delayed(event.graphic, event.cycle, event.height), spot);
      } else if (event.type === "projectile") {
        const s = event.segment; land = Math.max(land, s.endCycle);
        if (s.graphic >= 0) new Projectile(Projectile.centreOf(from), Projectile.centreOf(to), to, s.graphic, s.startCycle, Math.max(s.startCycle + 1, s.endCycle), Math.round(s.startHeight), Math.round(s.endHeight), area).withAngle(s.arc).sendProjectile();
      }
    }
    return { land: land || end };
  }
  return { cast };
}

module.exports = { spellsOf };
