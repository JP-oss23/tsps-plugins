"use strict";
// Written by TSPS Studio (npm run world -- loader), from engine/npcs.ts and shared/npc.ts. Change it there.
const brainOf = function npcBrain(attacks, fights, random) {
  const usual = attacks.filter((a) => a.when === "usual"), styles = usual.map((a) => a.style).filter((s, i, l) => l.indexOf(s) === i), all = ["melee", "ranged", "magic"];
  const one = (list) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  let style = styles.length ? one(styles) : attacks[0]?.style ?? "melee", missed = 0, hits = 0, prayer = fights.pray === "random" ? one(all) : fights.pray || null;
  const once = [], since = {};
  let lucky = [];
  const roll = () => {
    lucky = attacks.filter((a) => a.when === "chance" && random() * 100 < a.n).map((a) => a.id);
  };
  roll();
  const pool = () => fights.mix === "style" ? usual.filter((a) => a.style === style) : usual;
  return {
    get style() {
      return style;
    },
    get prayer() {
      return prayer;
    },
    reach() {
      const list = pool(), from = list.length ? list : attacks, far = from.reduce((a, b) => b.range > a.range ? b : a, from[0]);
      return far ? { tiles: far.range, style: far.style } : { tiles: 1, style: "melee" };
    },
    next(share, can) {
      const due = (a) => a.when === "start" ? !once.includes(a.id) : a.when === "health" ? share <= a.n && !once.includes(a.id) : a.when === "every" ? (since[a.id] ?? 0) >= a.n : a.when === "chance" && lucky.includes(a.id);
      for (const when of ["start", "health", "every", "chance"]) {
        const list2 = attacks.filter((a) => a.when === when && due(a) && can(a));
        if (list2.length) return one(list2);
      }
      const list = pool().filter(can);
      return list.length ? one(list) : null;
    },
    used(a) {
      if (!once.includes(a.id)) once.push(a.id);
      for (const x of attacks) since[x.id] = x === a ? 0 : (since[x.id] ?? 0) + 1;
      roll();
    },
    landed(a, damage) {
      if (fights.mix !== "style" || !fights.misses || a.when !== "usual" || a.style !== style) return false;
      if (damage > 0) {
        missed = 0;
        return false;
      }
      const others = styles.filter((s) => s !== style);
      if (++missed < fights.misses || !others.length) return false;
      missed = 0;
      style = one(others);
      return true;
    },
    struck(by) {
      if (!fights.hits || by === prayer) return false;
      if (++hits < fights.hits) return false;
      hits = 0;
      prayer = by;
      return true;
    }
  };
};

function creatureOf(NPC) {
  const module = { exports: {} };

  const minds = new WeakMap(), ICON = { melee: 0, ranged: 1, magic: 2 }, FACES = [6, 3, 1, 4], REST = 34;

  module.exports = {
    name: "Studio: " + NPC.name,
    description: NPC.examine || NPC.name,
    register(api) {
      const core = api.core, { CombatType, CombatMethod, PendingHit, HitDamage, HitMask, Projectile, Graphic, Animation, Task, TaskManager, World } = core;
      const TYPE = { melee: CombatType.MELEE, ranged: CombatType.RANGED, magic: CombatType.MAGIC };
      // At once: the server places the creatures saved in its map before it calls onServerStartup, and leaves out those it does not know.
      core.CacheDefinitions.registerCustomDefinitions([NPC.definition], NPC.source);
      const styleOf = (type) => Object.keys(TYPE).find((k) => TYPE[k] === type) || null;
      const mine = (npc) => !!npc && !!npc.isNpc && npc.isNpc() && !npc.studioBoss && npc.getId() === NPC.id;
      const later = (ticks, run) => TaskManager.submit(new (class extends Task { constructor() { super(Math.max(1, ticks), false); } execute() { this.stop(); run(); } })());
      const now = () => World.getProcessCycle();

      const pray = (npc, mind) => npc.setHeadIcon(mind.brain.prayer ? ICON[mind.brain.prayer] : -1);
      /** What it has in mind. After a while without a fight it starts afresh. */
      function mindOf(npc) {
        let mind = minds.get(npc);
        if (!mind || now() - mind.seen > REST) { mind = { brain: brainOf(NPC.attacks, NPC.fights, Math.random), seen: now() }; minds.set(npc, mind); pray(npc, mind); }
        return mind;
      }

      if (NPC.attacks.length && NPC.fights.temper !== "never") {
        const reaches = (npc, target, a) => core.CombatRange.canReach(npc, Object.assign(Object.create(CombatMethod.prototype), { type: () => TYPE[a.style], attackDistance: () => a.range }), target);
        class Fights extends CombatMethod {
          constructor(npc) { super(); this.npc = npc; this.attack = null; }
          /** The server asks for the speed before it starts the attack, so that is when it is chosen. */
          choose(npc, target) {
            if (!this.attack) {
              const brain = mindOf(npc).brain, share = (npc.getHitpoints() / Math.max(1, NPC.stats.hitpoints)) * 100;
              this.attack = brain.next(share, (a) => !target || reaches(npc, target, a)) || NPC.attacks.find((a) => a.when === "usual" && a.style === brain.style) || NPC.attacks[0];
            }
            return this.attack;
          }
          type() { return TYPE[this.attack ? this.attack.style : this.npc ? mindOf(this.npc).brain.reach().style : NPC.attacks[0].style]; }
          attackDistance(npc) { return this.attack ? this.attack.range : mindOf(npc).brain.reach().tiles; }
          attackSpeed(npc) { return Math.max(1, this.choose(npc, npc.getCombat().getTarget()).speed); }
          start(npc, target) {
            const a = this.choose(npc, target), mind = mindOf(npc);
            mind.seen = now(); mind.brain.used(a);
            npc.setCombatOverride({ maxHit: a.maxHit });
            if (a.anim >= 0) npc.performAnimation(new Animation(a.anim));
            if (a.say) npc.forceChat(a.say);
            if (a.cast >= 0) npc.performGraphic(new Graphic(a.cast));
            if (a.also === "heal" && a.power) npc.heal(Math.round((NPC.stats.hitpoints * a.power) / 100));
            if (a.lands === "ground") { this.ground(npc, target, a); return; }
            this.lands = 0; this.end = 0;
            if (a.style !== "melee" || a.shot >= 0) {
              const magic = a.style === "magic", from = Projectile.centreOf(npc), to = Projectile.centreOf(target), far = Math.max(1, Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()))), leaves = magic ? 51 : 41;
              this.end = Math.max(leaves + 1, 46 + far * (magic ? 10 : 5)); this.lands = Projectile.ticksToLand(this.end);
              if (a.shot >= 0) new Projectile(from, to, target, a.shot, leaves, this.end, magic ? 43 : 41, magic ? 31 : 36, npc.getPrivateArea()).sendProjectile();
            }
            if (a.impact >= 0) target.performGraphic(Graphic.delayed(a.impact, this.end));
          }
          ground(npc, target, a) {
            const tile = target.getLocation().clone(), area = npc.getPrivateArea(), show = (id) => { if (id >= 0 && target.isPlayer()) target.getAsPlayer().getPacketSender().sendGlobalGraphic(new Graphic(id), tile); };
            show(a.shot);
            later(a.delay, () => {
              show(a.impact);
              for (const player of [...World.getPlayers()]) {
                if (!player || player.getPrivateArea() !== area || player.getHitpoints() <= 0) continue;
                const at = player.getLocation();
                if (at.getZ() !== tile.getZ() || Math.abs(at.getX() - tile.getX()) > a.size || Math.abs(at.getY() - tile.getY()) > a.size) continue;
                const damage = a.maxHit > 0 ? Math.max(1, Math.ceil(a.maxHit * (0.5 + Math.random() / 2))) : 0;
                player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE).markAttack()]);
                if (mine(npc)) hurt(npc, player, a, damage);
              }
            });
          }
          hits(npc, target) {
            const a = this.choose(npc, target);
            if (a.lands === "ground") return [];
            const hit = new PendingHit(npc, target, this, this.lands || 0);
            if (a.through) hit.setProtectionShare(a.through / 100);
            return [hit];
          }
          handleAfterHitEffects(hit) { if (this.attack) hurt(hit.getAttacker(), hit.getTarget(), this.attack, hit.getTotalDamage()); }
        }
        /** What an attack does beside its damage, and what it learns from it. */
        function hurt(npc, target, a, damage) {
          if (damage > 0 && a.power && target.isPlayer()) {
            const player = target.getAsPlayer();
            if (a.also === "poison") core.CombatFactory.poisonEntity(player, a.power * 5);
            if (a.also === "freeze") core.CombatFactory.freezeTicks(player, a.power, "You have been frozen!", npc);
            if (a.also === "prayer") player.getSkillManager().decreaseCurrentLevel(core.Skill.PRAYER, a.power, 0);
          }
          if (mindOf(npc).brain.landed(a, damage) && NPC.fights.shout) npc.forceChat(NPC.fights.shout);
        }
        api.registerNpcCombatMethodProvider([NPC.id], Fights, { singleton: false });

        if (NPC.fights.pray) {
          const stops = (npc, hit) => { const style = styleOf(hit.getCombatType && hit.getCombatType()); return style !== null && style === mindOf(npc).brain.prayer && !(hit.bypassesProtectionPrayer && hit.bypassesProtectionPrayer()); };
          const nothing = (hit) => { for (const part of hit.getHits()) part.setDamage(0); hit.updateTotalDamage(); };
          // As it is queued, so that a stopped hit gives no experience, and again as it lands: it may pray otherwise by then.
          api.onPlayerDealtDamage(({ target, hit }) => { if (mine(target) && stops(target, hit)) nothing(hit); });
          api.onNpcHitModify(({ npc, hit }) => {
            if (!mine(npc)) return;
            const mind = mindOf(npc); mind.seen = now();
            if (stops(npc, hit)) { nothing(hit); return; }
            const style = styleOf(hit.getCombatType && hit.getCombatType());
            if (style && hit.getTotalDamage() > 0 && mind.brain.struck(style)) pray(npc, mind);
          });
        }
      }

      // ---------------------------------------------------------------- talk, shop and drops
      /** The chat goes first: left open behind the shop, its next click would close the shop. */
      const openShop = (player) => { if (!NPC.shop) return; player.getDialogueManager().reset(); player.getPacketSender().sendInterfaceRemoval(); core.ShopManager.open(player, NPC.id); };
      /** Says lines until somebody has to choose; the answer's own lines come before what is left. */
      function say(player, lines) {
        if (!lines.length) { player.getPacketSender().sendInterfaceRemoval(); return; }
        if (lines[0].who === "shop") { openShop(player); return; }
        const chain = new core.DialogueChainBuilder(); let n = 0;
        for (let i = 0; i < lines.length; i++) {
          const l = lines[i];
          if (l.who === "npc") chain.add(new core.NpcDialogue(n++, NPC.id, l.text, NPC.name));
          else if (l.who === "player") chain.add(new core.PlayerDialogue(n++, l.text));
          else if (l.who === "shop") { chain.add(new core.ActionDialogue(n++, { execute: () => openShop(player) })); break; }
          else {
            const rest = lines.slice(i + 1), ask = new core.OptionDialogue(n++, { executeOption: (option) => { const answer = l.answers[Number(option) - 1]; if (answer) say(player, [...answer.then, ...rest]); } }, ...l.answers.map((x) => x.text.split("|").join("/")));
            if (l.text) ask.setTitle(l.text);
            chain.add(ask); break;
          }
        }
        player.getDialogueManager().startDialogues(chain);
      }
      const does = (run) => ({ player, npc }) => { if (!mine(npc)) return false; run(player); };
      if (NPC.options.some((o) => o !== "Attack")) api.onNpcInteraction(NPC.name, { ...(NPC.talk.length ? { "Talk-to": does((player) => say(player, NPC.talk)) } : {}), ...(NPC.shop ? { Trade: does(openShop) } : {}) });
      // Handed to the game's own drops, which know who earned the kill, where it lands and what else has to hear of it.
      if (NPC.drops.length) api.onCustomEvent("npc-drops:add", ({ npcId, drops }) => {
        if (npcId !== NPC.id) return;
        for (const d of NPC.drops) {
          if (Math.random() * d.oneIn >= 1) continue;
          const amount = d.least + Math.floor(Math.random() * (d.most - d.least + 1));
          drops.push({ itemId: d.id, amount: new core.Item(d.id, 1).getDefinition().isStackable() ? amount : Math.min(28, amount) });
        }
      });

      // ---------------------------------------------------------------- its place in the world
      api.onServerStartup(() => {
        const { CacheDefinitions, NpcDefinition } = core, own = new Set(NPC.models.map((m) => m.id));
        CacheDefinitions.setCustomModels([...CacheDefinitions.getCustomModels().filter((m) => !own.has(m.id)), ...NPC.models]);
        const definition = NpcDefinition.forId(NPC.id), s = NPC.stats, stats = Array.isArray(definition.stats) ? definition.stats.slice() : [];
        [s.attack, s.strength, s.defence, s.ranged, s.magic].forEach((n, i) => { stats[i] = n; });
        for (let i = 0; i < 18; i++) stats[i] = stats[i] || 0;
        Object.assign(definition, {
          stats, hitpoints: s.hitpoints, combatLevel: s.combatLevel, examine: NPC.examine, attackable: NPC.options.includes("Attack"), aggressive: NPC.fights.temper === "first",
          maxHit: Math.max(0, ...NPC.attacks.map((a) => a.maxHit)), attackSpeed: NPC.attacks.length ? NPC.attacks[0].speed : 4, attackAnim: NPC.anims.attack, defenceAnim: NPC.anims.block, deathAnim: NPC.anims.death,
        });
        definition.setRespawn(NPC.fights.respawn);
        if (NPC.fights.temper === "first") definition.setHuntRange(NPC.fights.sight);
        if (NPC.shop) core.ShopManager.registerShop(new core.ShopDefinition(NPC.id, NPC.shop.name, "COINS", NPC.shop.stock.map((x) => ({ id: x.id, amount: x.amount, restockTicks: 100, price: x.price })), 100, 100, 100, NPC.source));
        for (const at of NPC.spawns) { const npc = api.spawnNpc({ id: NPC.id, x: at.x, y: at.y, z: at.plane, wanderRadius: at.wander, face: FACES[at.face] }); if (npc && NPC.fights.pray) mindOf(npc); }
      });
      // One that comes back shows its prayer again before anybody hits it.
      if (NPC.fights.pray) api.onNpcDeath(({ npcId }) => { if (npcId === NPC.id) later(NPC.fights.respawn + 2, () => { for (const npc of [...World.getNpcs()]) if (mine(npc)) mindOf(npc); }); });
    },
  };

  return module.exports;
}

module.exports = { creatureOf };
