// From shared/fight.ts of TSPS Studio (npm run world -- loader): the part of it that runs in the game. Change it there.
import { flight } from "./steps.ts";


export interface PlayerSeen { id: string; x: number; y: number }
export interface BossSeen { x: number; y: number; size: number; hitpoints: number; most: number }
export interface SpellEvent { cycle: number; type: string; [k: string]: any }
/** What the fight asks of the world it is in: the preview's own, or a TSPS server. Times are ticks, but `cycles` are 20 ms. */
export interface Host {
  size: Tile;
  blocked(x: number, y: number): boolean;
  players(): PlayerSeen[];
  boss(): BossSeen;
  anim(id: number): void;
  /** Turns the boss to a player or a tile. */
  face(at: string | Tile): void;
  say(text: string): void;
  tell(text: string): void;
  /** A graphic on the boss, a player or a creature of the fight ("boss" or an id), or on a tile. */
  graphic(on: string | Tile, id: number, height?: number, cycles?: number): void;
  /** From the boss to a player: when it leaves and lands, in client cycles, and how high (steps.ts, flight). */
  shoot(to: string, id: number, way: { start: number; end: number; up: number; down: number }): void;
  /** Whether the boss can hit a player from where it stands. */
  reach(player: string, tiles: number, style: Style): boolean;
  /** The boss goes after a player from now on, as any creature does, until it is told otherwise. */
  chase(player: string | null, tiles: number, style: Style): void;
  sound(id: number, at?: Tile): void;
  /** How much of each kind of damage the boss takes from now on, in percent, and the prayer over its head. The host tells `Fight.struck` of every hit on it. */
  protect(takes: Record<Style, number>, icon: Style | null): void;
  /** Lays another floor over tiles, which nobody can walk on when it is `shut`, and nobody can run on when it is `slow`. Gives an id for `unfloor`. */
  floor(tiles: Tile[], look: string, shut: boolean, slow?: boolean): string;
  unfloor(id: string): void;
  /** The map's own lava or water: nobody can walk there until another floor lies over it. */
  pool(x: number, y: number): boolean;
  /** Damage in `delay` ticks. With a style it is rolled as a creature's attack and prayer helps; without, it always lands. */
  hurt(player: string, most: number, delay: number, how?: { style: Style; through: number }, /** The attack it comes from, for hosts that say what it did. */ by?: string): void;
  /** "wander" heads straight for the tile and slides along what is in the way; "walk" finds the way round. */
  moveBoss(to: Tile, how: "walk" | "wander" | "leap" | "appear" | "charge"): void;
  /** Whether a shot from the boss would reach a tile. */
  sees(x: number, y: number): boolean;
  /** Hurts the boss itself, whatever it is safe from. */
  hurtBoss(amount: number, /** Nothing holds this back. Otherwise the host asks `Fight.spare` when it lands. */ ends?: boolean): void;
  /** Puts a player somewhere at once. */
  warp(player: string, to: Tile): void;
  /** The boss is not there: it cannot be seen, hit or walked to. */
  hide(on: boolean): void;
  /** Frozen players cannot walk, stunned ones do nothing, slowed ones do not run. */
  hold(player: string, how: "freeze" | "stun" | "slow", ticks: number): void;
  /** Takes a share of their prayer points or run energy, or weakens them for some ticks. */
  drain(player: string, what: "prayer" | "run" | "stats", percent: number, ticks: number): void;
  guard(on: boolean): void;
  heal(amount: number): void;
  /** A creature of the fight, by a new id. `hitpoints` 0: it cannot be fought. One that "stands" never moves or attacks, one that "chases" only runs after players. */
  spawn(npc: number | string, at: Tile, hitpoints: number, does?: "fights" | "stands" | "chases"): string | null;
  where(id: string): Tile | null;
  alive(id: string): boolean;
  move(id: string, to: Tile): void;
  remove(id: string): void;
  place(loc: number | string, at: Tile, shape: number, turn: number, /** People can stand on its tiles, whatever it is. */ open?: boolean): string | null;
  clear(id: string): void;
  shake(force: number, ticks: number): void;
  prayersOff(player: string): void;
  push(player: string, to: Tile): void;
  /** Whether a player could step from one tile to the next, for hosts that know walls between tiles. */
  passes?(from: Tile, to: Tile): boolean;
  /** Takes away the arena's own object on a tile, for good. Gives the tiles it stood on, or null when there is none. */
  breaks?(at: Tile): Tile[] | null;
  /** Takes down what has no floor left once these tiles are gone, and gives back the tiles it stood on. */
  falls?(holes: Tile[]): Tile[];
  /** Every player does something at the boss, and throws something at it. Gives the ticks until it lands. */
  strikes?(anim: number, shot: number): number;
  /** Something streams from a tile into the boss. */
  flows?(from: Tile, id: number): void;
  /** A graphic on the boss that points one way and turns to another during this tick: degrees, 0 east and 90 north. It ends at the first thing it meets, with `flash` there. */
  ray?(id: number, from: number, to: number, flash: number): void;
  /** Plays a cutscene for everyone. Gives the ticks it lasts, or 0 when it cannot. Until it ends players are frozen, moving only where the scene moves them, and nobody on either side is hurt: hits on their way are dropped. */
  scene(id: string): number;
  /** Another arena under everyone's feet: standing where they stood, or on its own spots. Players are frozen and nobody is hurt meanwhile. Gives the ticks it takes and where the boss belongs now. */
  arena(id: string, stand: boolean, fade: boolean, npc?: number | string): { ticks: number; home: Tile } | null;
  become(npc: number | string): void;
  /** Plays a spell's events: animations, graphics, shots and sounds. */
  cast(spell: string, to: string): { land: number } | null;
}

/** The tiles from one to another in a straight line, both ends too. */
export function lineOf(a: Tile, b: Tile): Tile[] { const n = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])); return Array.from({ length: n + 1 }, (_, i) => [Math.round(a[0] + ((b[0] - a[0]) * i) / (n || 1)), Math.round(a[1] + ((b[1] - a[1]) * i) / (n || 1))] as Tile); }
const STYLES: Style[] = ["melee", "ranged", "magic"];
const NEAR: Tile[] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
interface Sick { player: string; what: string; most: number; every: number; since: number; until: number; times: number }
interface Mark { /** Whether standing behind something spares a player. */ cover?: boolean; /** The block it comes from. */ by?: string; also?: string; tiles: Tile[]; due: number; until: number; most: number; hit: number; pool: number; sound: number; /** A warning on the tiles, on this tick. */ warn?: number; warnAt?: number }
/** A player tied to a place. */
export interface Tether { player: string; at: Tile; far: number; most: number; every: number; since: number; until: number; link: number; up: number; back: number }
/** A floor that was changed: it hurts, or it is gone. */
export interface Patch { tiles: Tile[]; look: string; hole: boolean; due: number; until: number; phase: boolean; most: number; every: number; dies: boolean; hit: number; also?: string; id: string | null; /** Players only walk on it; or it only puts back the floor. */ slow?: boolean; back?: boolean }
interface Storm { id: string | null; graphic: number; x: number; y: number; dx: number; dy: number; turn: number; until: number; speed: number; moves: string; most: number; sound: number; touched: Map<string, number> }
interface Trail { player: string; until: number; block: Block }
interface Beam { /** The step to mark next. */ next: number; block: Block; from: number; way: number; at: number; end: number }
interface Run { rule: Rule; steps: Generator<number>; wake: number }

/** Ticks of only the usual attacks between two big things. */
const CALM = 9;
/** Ticks between two small things that come by time or health, and before the usual attacks go on after something big. */
const GAP = 6, BREATH = 3;
/** One room's fight. Call `tick` once a game tick while the boss lives. */
export class Fight {
  tickCount = 0;
  phase = -1;
  /** Tiles that hurt, or will: for drawing. */
  marks: Mark[] = [];
  /** Floors that hurt or are gone, or soon will be. */
  patches: Patch[] = [];
  private trails: Trail[] = [];
  private beams: Beam[] = [];
  /** The prayer it holds now. */
  prayer: Style | null = null;
  private guards: { pray: (Pick<Shield, "after" | "through"> & { until: number; phase: boolean }) | null; takes: (Record<Style, number> & { until: number; phase: boolean }) | null } = { pray: null, takes: null };
  private others = 0;
  private told = "";
  minions: string[] = [];
  /** The blocks at work now. */
  readonly active = new Set<string>();
  private storms: Storm[] = [];
  tethers: Tether[] = [];
  /** A shield that takes the damage: what is left of it. */
  barrier: { left: number; until: number; then: string; power: number; burst: number; graphic: number; acts?: string } | null = null;
  /** What players have to do now. */
  puzzle: { b: Block; spots: Array<{ at: Tile; done: boolean; held: number; thing: string | null; floor: string | null; sign?: string | null }>; next: number; until: number; from: number } | null = null;
  private outcome: "solved" | "failed" | null = null;
  private skip = false;
  /** The boss is under the floor. */
  under = false;
  private sick: Sick[] = [];
  private fury: { speed: number; damage: number; until: number; phase: boolean } | null = null;
  private skin: { cap: number; reflect: number } = { cap: 0, reflect: 0 };
  private jobs = new Map<string, { job: string; power: number; burst: number; since: number }>();
  private soon: Array<{ at: number; run: () => void }> = [];
  private runs: Run[] = [];
  private things: Array<{ id: string; until: number; loc: unknown; at: Tile }> = [];
  private done = new Set<string>();
  private last = new Map<string, number>();
  private guarded: { until: number; minions: boolean; acts?: string } | null = null;
  private had = false;
  /** Ticks the fight still stands still, for a cutscene or a new arena. */
  rest = 0;
  /** The list that asked for it: what follows a cutscene or a new arena in that list happens before anyone can move. */
  private resting: Run | null = null;
  private home: Tile;

  constructor(private readonly room: Room, private readonly host: Host, private readonly random: () => number = Math.random) { this.home = [room.at[0], room.at[1]]; }

  tick(): void {
    // At its last hitpoint it is at the end, however few it has: `spare` keeps that one until its ending takes it.
    const h = this.host, boss = h.boss(), share = boss.most > 0 && boss.hitpoints > 1 ? (boss.hitpoints / boss.most) * 100 : 0;
    if (this.rest > 0 && --this.rest > 0) return;
    this.tickCount++;
    if (this.resting) { const run = this.resting; this.resting = null; if (this.runs.includes(run)) this.go(run); if (this.rest) return; }
    this.dangers();
    if (boss.hitpoints <= 0) return;
    // The last phase whose mark has been passed; it never goes back.
    let next = this.phase;
    this.room.phases.forEach((p, i) => { if (i > next && (i === 0 || share <= p.below)) next = i; });
    const skipped = this.skip;
    if (this.skip) { this.skip = false; if (next === this.phase && next < this.room.phases.length - 1) next++; }
    // A move that has begun is seen through before the next phase; a puzzle is not waited for.
    if (next !== this.phase && !skipped && !this.puzzle && this.runs.some((r) => r.rule.alone && r.rule.when !== "always")) next = this.phase;
    if (next !== this.phase) { /* Its creatures go with the phase that called them. */ for (const id of this.minions) this.host.remove(id); this.minions = []; this.had = false; this.phase = next; this.calm = this.eased = 0; this.runs = []; this.done.clear(); this.last.clear(); this.active.clear(); this.stop(); this.lower(); this.enter(); for (const r of this.rules()) this.last.set(r.id, this.tickCount); }
    this.minions = this.minions.filter((id) => h.alive(id));
    this.shield(); if (this.guarded && (this.guarded.minions ? !this.minions.length : this.tickCount >= this.guarded.until)) this.lower();
    if (!h.players().length) return;
    this.work();
    const gone = this.had && !this.minions.length;
    this.had = this.minions.length > 0;
    // The end comes the moment its last share of health is reached: what it was doing is cut short, and nothing else starts.
    const end = this.rules().find((r) => r.alone && r.when === "health" && r.n <= 1 && r.blocks.length && share <= r.n && !this.done.has(r.id));
    if (end) { this.stop(); this.barrier = null; this.lower(); this.runs = []; this.active.clear(); for (const r of this.rules()) if (r.when === "health") this.done.add(r.id); this.finale = true; this.runs.push({ rule: end, steps: this.play(end.blocks), wake: this.tickCount }); }
    if (this.finale) { for (const run of [...this.runs]) { this.go(run); if (this.rest) return; } if (!this.runs.length) this.finale = false; return; }
    // One big thing at a time: the next waits for the one before it, and for a moment after.
    const big = (r: Rule) => r.alone && (r.when === "every" || r.when === "health"), on = () => this.runs.some((r) => r.rule.alone && r.rule.when !== "always") || !!this.puzzle || !!this.barrier || !!this.guarded?.minions;
    if (on()) this.calm = this.tickCount + CALM;
    // What a share of its health brings comes before what only time brings.
    const waits = this.rules().filter((r) => r.when === "health" && r.alone && r.blocks.length && share <= r.n && !this.done.has(r.id)), owed = waits.length > 0;
    // Small things wait too: for something big to be over, and for one another. During a puzzle they go on, like the usual attacks.
    const small = (r: Rule) => !r.alone && (r.when === "every" || r.when === "health") && r.n > 1, busy = !this.puzzle && this.runs.some((r) => big(r.rule));
    for (const rule of this.rules()) if (rule.blocks.length && !(small(rule) && (busy || this.tickCount < this.eased)) && !(big(rule) && (on() || (owed && rule.when === "every") || (this.tickCount < this.calm && (rule.n > 1 || waits.some((r) => r.n > 1))))) && this.due(rule, share, gone)) { if (small(rule)) this.eased = this.tickCount + GAP; this.runs.push({ rule, steps: this.play(rule.blocks), wake: this.tickCount }); }
    this.outcome = null;
    // A puzzle holds up its own list, not the usual attacks: those go on unless it says otherwise.
    const held = this.kept === "idle" || !this.puzzle && this.runs.some((r) => r.rule.alone && r.rule.when !== "always");
    for (const run of [...this.runs]) {
      if (run.rule.when === "always" && held) { run.wake = Math.max(run.wake, this.tickCount + BREATH); continue; }
      this.go(run);
      if (this.rest) return;
    }
  }
  private calm = 0;
  private finale = false;
  private eased = 0;
  private go(run: Run): void {
    while (run.wake <= this.tickCount) {
      const step = run.steps.next();
      if (step.done) {
        if (run.rule.when !== "always") { this.runs.splice(this.runs.indexOf(run), 1); return; }
        // The usual attacks start over on the very tick the last one is done, so five ticks between them stays five. A list that took no time waits one.
        run.steps = this.play(run.rule.blocks); if (!step.value) run.wake = this.tickCount + 1;
        continue;
      }
      run.wake += step.value;
      if (this.rest) { run.wake = Math.max(run.wake, this.tickCount + 1); this.resting = run; return; }
    }
  }
  /** What it does for now instead of what its phase says: nothing at all counts before standing still. */
  private get kept(): "still" | "idle" | null { const l = [this.guarded?.acts, this.puzzle?.b.acts, this.barrier?.acts]; return l.includes("idle") ? "idle" : l.includes("still") ? "still" : null; }
  /** It stops on the spot. */
  private freeze(): void { if (this.kept) this.host.chase(null, 0, "melee"); }
  private get stance(): Stance { return this.kept ? "stays" : this.room.phases[this.phase]?.stance ?? "hunts"; }
  /** A phase begins: what belonged to the last one goes, and its own prayer and weaknesses start. */
  private enter(): void {
    this.patches = this.patches.filter((x) => { if (!x.phase) return true; if (x.id) this.host.unfloor(x.id); return false; });
    const s = this.room.phases[this.phase]?.shield, g = this.guards;
    if (!g.pray || g.pray.phase) this.pray(s?.pray || "none", { after: s?.after ?? 0, through: s?.through ?? 0, until: Infinity, phase: true });
    if (this.fury?.phase) this.fury = null;
    if (!g.takes || g.takes.phase) this.skin = { cap: 0, reflect: 0 };
    if (!g.takes || g.takes.phase) g.takes = s ? { melee: s.melee, ranged: s.ranged, magic: s.magic, until: Infinity, phase: true } : null;
    if (this.stance === "stays") this.host.chase(null, 0, "melee");
    this.shield();
  }
  private pray(style: string, how: NonNullable<Fight["guards"]["pray"]>): void {
    this.prayer = style === "none" ? null : style === "random" ? STYLES[Math.floor(this.random() * 3)] : (style as Style); this.guards.pray = how; this.others = 0;
  }
  /** Tells the host what the boss is safe from, when that has changed. */
  private shield(): void {
    const g = this.guards, own = this.room.phases[this.phase]?.shield, t = this.tickCount;
    if (g.pray && t >= g.pray.until) this.pray(own?.pray || "none", { after: own?.after ?? 0, through: own?.through ?? 0, until: Infinity, phase: true });
    if (g.takes && t >= g.takes.until) this.skin = { cap: 0, reflect: 0 };
    if (g.takes && t >= g.takes.until) g.takes = own ? { melee: own.melee, ranged: own.ranged, magic: own.magic, until: Infinity, phase: true } : null;
    const takes = Object.fromEntries(STYLES.map((s) => [s, Math.round(((g.takes?.[s] ?? 100) * (this.prayer === s ? g.pray?.through ?? 0 : 100)) / 100)])) as Record<Style, number>, say = JSON.stringify([takes, this.prayer]);
    if (say === (this.told || '[{"melee":100,"ranged":100,"magic":100},null]')) return;
    this.told = say; this.host.protect(takes, this.prayer);
  }
  /** A hit on the boss, whatever it did: one it does not pray against may make it change its prayer. */
  struck(style: Style): void {
    const p = this.guards.pray;
    if (!this.prayer || !p?.after || style === this.prayer || this.rest) return;
    if (++this.others >= p.after) { this.others = 0; this.prayer = style; this.shield(); }
  }
  /** What gets through of a hit on the boss, for the host to take off: a limit, a shield, and what goes back to who hit it. */
  absorb(amount: number, by: string): number {
    if (this.under) return 0;
    let d = this.skin.cap ? Math.min(this.skin.cap, amount) : amount; if (d <= 0) return 0;
    if (this.skin.reflect) { const back = Math.floor((d * this.skin.reflect) / 100); if (back > 0) this.host.hurt(by, back, 0); }
    const s = this.barrier; if (s) { const took = Math.min(s.left, d); s.left -= took; d = 0; if (!s.left) { this.barrier = null; this.host.tell("The shield breaks!"); } }
    // An ending of its own, which finishes the boss itself: no hit may skip it.
    return this.spare(d);
  }
  /** What is left of damage to the boss when it lands: while an ending is still to come or still playing, in this phase or a later one, it keeps its last hitpoint. */
  spare(d: number): number {
    return this.room.phases.slice(Math.max(0, this.phase)).some((p) => p.rules.some((r) => r.when === "health" && r.n <= 1 && (!this.done.has(r.id) || this.runs.some((x) => x.rule === r)) && r.blocks.some((b) => b.kind === "blast" && b.percent >= 100))) ? Math.min(d, Math.max(0, this.host.boss().hitpoints - 1)) : d;
  }
  /** Players at their puzzle: a tile or an object counts once somebody has stayed there for a moment. */
  private work(): void {
    const z = this.puzzle, h = this.host, t = this.tickCount; if (!z) return;
    const b = z.b, use = b.what === "use", paint = (s: { at: Tile; floor: string | null }, look: string) => { if (s.floor) h.unfloor(s.floor); s.floor = look ? h.floor([s.at], look, false) : null; }, sign = (s: { at: Tile; sign?: string | null }, on: boolean) => { if (!on === !s.sign || (b.sign ?? -1) === -1) return; if (s.sign) h.clear(s.sign); s.sign = on ? h.place(b.sign, s.at, 22, 0, true) : null; };
    // An order is shown first, one tile every two ticks.
    if (b.what === "order" && t < z.from) { z.spots.forEach((s, i) => { const lit = t >= z.from - 2 * (z.spots.length - i) && t < z.from - 2 * (z.spots.length - i) + 2; if (lit !== !!s.floor) { paint(s, lit ? b.colour : ""); sign(s, lit); } }); return; }
    if (b.what === "order" && t === z.from) { for (const s of z.spots) paint(s, b.colour); h.tell("Now step on them in that order."); }
    for (const [i, s] of z.spots.entries()) {
      if (s.done) continue;
      const here = h.players().some((p) => (use ? Math.max(Math.abs(p.x - s.at[0]), Math.abs(p.y - s.at[1])) <= 1 : p.x === s.at[0] && p.y === s.at[1]));
      s.held = here ? s.held + 1 : 0; if (s.held < b.hold) continue;
      if (b.what === "order" && i !== z.next) { h.tell("That is the wrong one. Start again."); for (const p of h.players()) if (p.x === s.at[0] && p.y === s.at[1]) h.hurt(p.id, 10, 0); z.next = 0; for (const x of z.spots) { x.held = 0; if (x.done) { x.done = false; paint(x, b.colour); } } break; }
      s.done = true; z.next = i + 1; if (b.graphic >= 0) h.graphic(s.at, b.graphic); if (!use) paint(s, b.done); else if (s.thing) { h.clear(s.thing); s.thing = null; paint(s, b.done); }
    }
    for (const s of z.spots) sign(s, !s.done);
    // What is still to do feeds the boss: that is why players hurry.
    if ((t - z.from) % 3 === 0) { const left = z.spots.filter((s) => !s.done); if ((b.feed ?? -1) !== -1) for (const s of left) h.flows?.(s.at, b.feed); if (b.gain > 0 && left.length) h.heal(b.gain * left.length); }
    if (z.spots.every((s) => s.done)) { this.stop(); this.outcome = "solved"; h.tell("It is done!"); }
    else if (t >= z.until) { this.stop(); this.outcome = "failed"; h.tell("You were too slow."); if (b.fail === "heal") h.heal(b.power); else if (b.fail === "hurt") for (const p of h.players()) h.hurt(p.id, b.power, 0); }
  }
  private stop(): void { const z = this.puzzle; if (!z) return; this.puzzle = null; for (const s of z.spots) { if (s.floor) this.host.unfloor(s.floor); if (s.thing) this.host.clear(s.thing); if (s.sign) this.host.clear(s.sign); } if (z.b.safe) this.host.guard(!!this.guarded); }
  /** The tiles somebody should go to now. */
  wants(): Tile[] { const z = this.puzzle; if (!z || this.tickCount < z.from) return []; return z.b.what === "order" ? [z.spots[z.next].at] : z.spots.filter((s) => !s.done).map((s) => s.at); }
  /** Damage, with the boss's fury in it. */
  private strong(most: number): number { return this.fury || this.jobs.size ? Math.round(most * (1 + (this.fury?.damage ?? 0) / 100 + [...this.jobs].reduce((n, [id, j]) => n + (j.job === "feeds" && this.host.alive(id) ? j.power / 100 : 0), 0))) : most; }
  private quick(ticks: number): number { return this.fury?.speed && ticks > 0 ? Math.max(1, Math.round((ticks * 100) / (100 + this.fury.speed))) : ticks; }
  /** Leaves something on a player. */
  private ill(player: string, what: string, how: { most?: number; every?: number; last?: number; amount?: number } = {}): void {
    const h = this.host, last = how.last ?? { freeze: 8, stun: 4, slow: 15, stats: 30 }[what] ?? 25;
    if (what === "freeze" || what === "stun" || what === "slow") h.hold(player, what, last);
    else if (what === "prayer" || what === "run" || what === "stats") h.drain(player, what, how.amount ?? 20, last);
    else if (what) { this.sick = this.sick.filter((s) => s.player !== player || s.what !== what); this.sick.push({ player, what, most: how.most ?? 6, every: Math.max(1, how.every ?? 5), since: this.tickCount, until: this.tickCount + last, times: 0 }); }
  }
  private hid = new Map<string, Tile[]>();
  /** What stands between each player and the boss now. */
  private hides(): void {
    const h = this.host, boss = h.boss(), half = boss.size >> 1;
    for (const p of h.players()) if (!h.sees(p.x, p.y)) { const by = lineOf([p.x, p.y], [boss.x + half, boss.y + half]).filter(([x, y]) => h.blocked(x, y) && (x < boss.x || y < boss.y || x >= boss.x + boss.size || y >= boss.y + boss.size)); if (by.length) this.hid.set(p.id, by); }
  }
  /** Takes away what is dangerous. */
  private sweep(): void { this.hid.clear(); for (const s of this.storms) if (s.id) this.host.remove(s.id); this.storms = []; this.trails = []; this.beams = []; this.marks = []; this.tethers = []; this.sick = []; }
  /** Takes everything of the fight out of the room. */
  end(): void {
    this.stop(); this.outcome = null; this.skip = false; this.sweep(); this.rest = 0; this.resting = null; this.barrier = null; this.fury = null; this.skin = { cap: 0, reflect: 0 }; this.jobs.clear(); this.soon = []; if (this.under) { this.under = false; this.host.hide(false); }
    for (const id of this.minions) this.host.remove(id);
    for (const x of this.things) this.host.clear(x.id);
    for (const x of this.patches) if (x.id) this.host.unfloor(x.id);
    this.patches = []; this.guards = { pray: null, takes: null }; this.prayer = null; if (this.told) { this.told = ""; this.host.protect({ melee: 100, ranged: 100, magic: 100 }, null); }
    this.lower(); this.minions = []; this.things = []; this.runs = []; this.active.clear();
  }

  private rules(): Rule[] { return this.room.phases[this.phase]?.rules ?? []; }
  private lower(): void { if (this.guarded) { this.guarded = null; this.host.guard(!!this.puzzle?.b.safe); } }
  private due(rule: Rule, share: number, gone: boolean): boolean {
    if (this.runs.some((r) => r.rule === rule)) return false;
    const since = this.tickCount - (this.last.get(rule.id) ?? 0), once = () => { if (this.done.has(rule.id)) return false; this.done.add(rule.id); return true; }, again = (ok: boolean, rest: number) => { if (!ok || since < rest) return false; this.last.set(rule.id, this.tickCount); return true; };
    switch (rule.when) {
      case "start": return once();
      case "always": return true;
      case "every": return again(true, Math.max(1, rule.n));
      case "health": return share <= rule.n && once();
      case "minions": return gone;
      case "solved": case "failed": return this.outcome === rule.when;
      case "near": return again(this.host.players().some((p) => this.away(p) <= rule.n), 8);
      case "far": return again(this.host.players().every((p) => this.away(p) > rule.n), 8);
    }
  }
  /** Does the blocks in turn, giving the ticks to wait between them; says at the end how many that were. */
  private *play(blocks: Block[]): Generator<number, number> {
    let spent = 0;
    for (const [i, b] of blocks.entries()) {
      if (b.kind === "repeat") { for (let i = 0; i < b.times; i++) { if (!b.blocks?.length) break; let n = yield* this.play(b.blocks); if (!n) yield n = 1; spent += n; } }
      else if (b.kind === "pick") { if (b.blocks?.length) spent += yield* this.play([b.blocks[Math.floor(this.random() * b.blocks.length)]]); }
      else if (b.kind === "first") {
        // Its favourite comes first: it goes for that one a while, then takes whichever can hit.
        const list = b.blocks ?? []; if (!list.length) continue;
        this.active.add(b.id);
        if (this.stance === "hunts") for (let i = 0; i < b.walk && !this.kept && !this.anyone(list[0]); i++) { this.after(list[0]); spent++; yield 1; }
        const can = list.find((x) => this.anyone(x));
        if (can) spent += yield* this.play([can]);
        this.active.delete(b.id);
      }
      else {
        this.active.add(b.id);
        // It walks until it can hit, and hits on the tick it gets there. Whom it cannot get to is left alone; one that stays in its place does not walk at all.
        if (b.kind === "attack" || b.kind === "spell") {
          let near = this.anyone(b);
          if (this.stance === "hunts") { this.after(b); for (let i = 0; i < 10 && !near && !this.kept; i++) { spent++; yield 1; this.after(b); near = this.anyone(b); } }
          if (!near) { this.active.delete(b.id); continue; }
        }
        if (b.kind !== "wait") this.act(b, blocks[i + 1]);
        if (b.kind === "task") while (this.puzzle?.b === b) { spent++; yield 1; }
        // Behind a cutscene or a fade nobody sees it change, so it holds nothing up and the fight is not shown in between.
        const unseen = b.kind === "form" && (blocks[i - 1]?.kind === "scene" || blocks[i + 1]?.kind === "arena"), time = this.rest ? b.takes + 1 : unseen ? 0 : b.kind === "wait" ? b.ticks : this.quick(b.takes);
        if (time > 0) { spent += time; yield time; }
        this.active.delete(b.id);
      }
    }
    return spent;
  }

  private reachOf(b: Block): number { return b.kind === "attack" && b.style === "melee" ? b.reach : b.range ?? 15; }
  private can(p: PlayerSeen, b: Block): boolean { return b.kind !== "attack" && b.kind !== "spell" ? true : b.walls && b.style !== "melee" ? this.away(p) <= this.reachOf(b) : this.host.reach(p.id, this.reachOf(b), b.style); }
  /** Whether an attack can hit anybody from where the boss stands. */
  private anyone(b: Block): boolean { return b.kind !== "attack" && b.kind !== "spell" ? true : this.host.players().some((p) => this.can(p, b)); }
  private after(b: Block): void { if (this.kept) return; const [p] = this.whom("nearest"); if (p && (b.kind === "attack" || b.kind === "spell")) this.host.chase(p.id, this.reachOf(b), b.style); }
  /** Whom it hits: those it is aimed at, or else one that can be hit. */
  private hits(b: Block): PlayerSeen[] { const l = this.whom(b.target).filter((p) => this.can(p, b)); return l.length ? l : this.host.players().filter((p) => this.can(p, b)).slice(0, 1); }

  /** Tiles between a place and the boss's edge; 0 is under it. */
  private away(p: { x: number; y: number }): number { const b = this.host.boss(), dx = Math.max(b.x - p.x, p.x - (b.x + b.size - 1), 0), dy = Math.max(b.y - p.y, p.y - (b.y + b.size - 1), 0); return Math.max(dx, dy); }
  private whom(target: string): PlayerSeen[] {
    const all = this.host.players();
    if (target === "everyone" || !all.length) return all;
    if (target === "one") return [all[Math.floor(this.random() * all.length)]];
    const sorted = [...all].sort((a, b) => this.away(a) - this.away(b));
    return [target === "farthest" ? sorted[sorted.length - 1] : sorted[0]];
  }
  private free(x: number, y: number): boolean { const [w, d] = this.host.size; return x >= 0 && y >= 0 && x < w && y < d && !this.host.blocked(x, y); }
  /** The free tile closest to one. */
  private nearest([x, y]: Tile): Tile { for (let r = 0; r < 12; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r && this.free(x + i, y + j)) return [x + i, y + j]; return [x, y]; }
  /** Where somebody lands who is thrown off a tile: the closest free one without a wall in between, so nobody leaves the room. */
  private clear(from: Tile): Tile {
    const gone = new Set(this.patches.filter((z) => z.hole).flatMap((z) => z.tiles.map(String))), seen = new Set([String(from)]), next: Tile[] = [from];
    for (let i = 0; i < next.length && i < 900; i++) { const [x, y] = next[i]; if (i && this.free(x, y)) return [x, y]; for (const [dx, dy] of NEAR) { const to: Tile = [x + dx, y + dy], k = String(to); if (seen.has(k)) continue; seen.add(k); if (this.free(...to) || gone.has(k)) next.push(to); } }
    return this.nearest(from);
  }
  /** A free tile someone in the fight could walk to, near enough to matter: never behind a wall or out at sea. */
  private anywhere(): Tile {
    const [w, d] = this.host.size, boss = this.host.boss(), from = this.host.players().map(({ x, y }): Tile => [x, y]), seen = new Set<number>(), list: Tile[] = [], next: Tile[] = [...(from.length ? from : [this.room.enter])];
    for (let i = 0; i < next.length; i++) { const [x, y] = next[i], k = y * w + x; if (x < 0 || y < 0 || x >= w || y >= d || seen.has(k)) continue; seen.add(k); if (i >= from.length && !this.free(x, y)) continue; if (Math.max(Math.abs(x - boss.x - (boss.size >> 1)), Math.abs(y - boss.y - (boss.size >> 1))) <= 14 && this.free(x, y)) list.push([x, y]); next.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); }
    return list.length ? list[Math.floor(this.random() * list.length)] : this.nearest([w >> 1, d >> 1]);
  }

  private act(b: Block, next?: Block): void {
    const h = this.host, boss = h.boss(), middle: Tile = [boss.x + ((boss.size - 1) >> 1), boss.y + ((boss.size - 1) >> 1)];
    if (b.anim >= 0) h.anim(b.anim);
    if (b.sound >= 0) h.sound(b.sound, middle);
    switch (b.kind) {
      case "attack": {
        const near = b.style === "melee" && b.shot < 0, targets = this.hits(b);
        for (const p of targets) {
          h.face(p.id);
          const way = near ? null : flight(boss, { x: p.x, y: p.y, size: 1 }, b.style), land = way?.land ?? 0;
          if (way && b.shot >= 0) h.shoot(p.id, b.shot, way);
          if (b.impact >= 0) h.graphic(p.id, b.impact, 0, way?.end ?? 0);
          h.hurt(p.id, this.strong(b.max), land, { style: b.style, through: b.through });
          if (b.also) this.soon.push({ at: this.tickCount + land, run: () => this.ill(p.id, b.also) });
        }
        break;
      }
      case "spell": for (const p of this.hits(b)) { if (!b.spell) break; h.face(p.id); const cast = h.cast(b.spell, p.id); h.hurt(p.id, this.strong(b.max), Math.ceil((cast?.land ?? 60) / 30), { style: b.style, through: b.through }); } break;
      case "floor": {
        const tiles = this.tiles(b, boss);
        if (b.warn >= 0) for (const at of tiles) h.graphic(at, b.warn);
        this.marks.push({ tiles, due: this.tickCount + b.delay, until: this.tickCount + b.delay + b.stay, also: b.also, most: this.strong(b.max), hit: b.hit, pool: b.pool, sound: -1, by: b.id });
        break;
      }
      case "wave": {
        const [w, d] = h.size, cx = boss.x + (boss.size - 1) / 2, cy = boss.y + (boss.size - 1) / 2, rings: Tile[][] = Array.from({ length: b.reach + 1 }, () => []);
        for (let x = 0; x < w; x++) for (let y = 0; y < d; y++) { const r = this.away({ x, y }); if (r > 0 && r <= b.reach && this.free(x, y) && (!b.cover || h.sees(x, y))) rings[r].push([x, y]); else if (!r && b.cover) rings[1]?.push([x, y]); }
        // Under the boss is no cover from it.
        for (let i = 0; i < b.count; i++) {
          const first = this.random() * Math.PI * 2, open = ([x, y]: Tile) => { for (let k = 0; k < b.gaps; k++) { const turn = Math.atan2(y - cy, x - cx) - first - (k / b.gaps) * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * Math.hypot(x - cx, y - cy) < 1.6) return true; } return false; };
          for (let r = 1; r <= b.reach; r++) { const tiles = b.gaps ? rings[r].filter((q) => !open(q)) : rings[r], due = this.tickCount + b.delay + i * b.apart + (r - 1) * b.pace; if (tiles.length) this.marks.push({ tiles, due, until: due, also: b.also, most: this.strong(b.max), hit: b.hit, pool: -1, sound: -1, warn: b.warn, by: b.id, cover: b.cover, warnAt: Math.max(this.tickCount + 1, due - 2) }); }
        }
        break;
      }
      case "beam": {
        const [p] = this.whom("nearest"), to = p ? Math.atan2(p.y - (boss.y + (boss.size - 1) / 2), p.x - (boss.x + (boss.size - 1) / 2)) * (180 / Math.PI) : -90, way = this.random() < 0.5 ? 1 : -1;
        // It starts well to one side of the nearest player and comes over them.
        this.beams.push({ next: 0, block: b, from: to - way * Math.min(90, b.arc / 2), way, at: this.tickCount + b.delay, end: this.tickCount + b.delay + Math.ceil(b.arc / b.speed) });
      } break;
      case "trail": for (const p of this.whom(b.target)) this.trails.push({ player: p.id, until: this.tickCount + b.last, block: b }); break;
      case "break": {
        if (b.what !== "tiles") this.hides();
        // A missing tile on the way shelters nobody, so it goes on until something breaks.
        const at: Tile[][] = b.what === "tiles" ? (b.tiles ?? []).map((q: Tile) => [q]) : [...this.hid.values()]; this.hid.clear(); let any = false;
        for (const line of at) for (const q of line) { const went = h.breaks?.(q); if (!went) continue; any = true; for (const t of went) if (b.graphic >= 0) h.graphic(t, b.graphic); break; }
        if (any && b.text) h.tell(b.text);
      } break;
      case "tether": for (const p of this.whom(b.target)) {
        const near = (l: Tile[]) => [...l].sort((q, r) => Math.hypot(q[0] - p.x, q[1] - p.y) - Math.hypot(r[0] - p.x, r[1] - p.y))[0], at = b.from === "boss" ? middle : b.from === "tiles" && b.tiles?.length ? near(b.tiles) : this.nearest([p.x + Math.floor(this.random() * 5) - 2, p.y + Math.floor(this.random() * 5) - 2]);
        this.tethers = this.tethers.filter((x) => x.player !== p.id);
        this.tethers.push({ player: p.id, at, far: b.far, most: b.max, every: Math.max(1, b.every), since: this.tickCount, until: this.tickCount + b.last, link: b.link, up: b.up, back: b.back });
      } break;
      case "zone": case "hole": {
        const hole = b.kind === "hole", under = (x: number, y: number) => x >= boss.x && y >= boss.y && x < boss.x + boss.size && y < boss.y + boss.size, tiles = this.tiles(b, boss).filter(([x, y]) => !hole || !under(x, y)), due = this.tickCount + b.delay;
        if (!tiles.length) break;
        if (hole && b.warn >= 0) for (const at of tiles) h.graphic(at, b.warn);
        this.patches.push({ tiles, look: b.look, hole, due, until: b.until === "time" ? due + b.last : Infinity, phase: b.until === "phase", most: b.max, every: Math.max(1, b.every ?? 1), also: hole ? "" : b.also, dies: hole && b.falls === "dies", hit: hole ? -1 : b.hit, id: null });
        break;
      }
      case "turn": {
        const tiles = this.tiles(b, boss, true), due = this.tickCount + b.delay; if (!tiles.length) break;
        if (b.warn >= 0) for (const at of tiles) h.graphic(at, b.warn);
        this.patches.push({ tiles, look: b.look === "own" ? b.own : b.look, hole: b.does === "shut", due, until: b.until === "time" ? due + b.last : Infinity, phase: b.until === "phase", most: b.does === "hurts" ? b.max : 0, every: Math.max(1, b.every), dies: false, hit: b.does === "hurts" ? b.hit : -1, id: null, slow: b.does === "slow", back: b.does === "back" });
        break;
      }
      case "pray": this.pray(b.style, { after: b.after, through: b.through, until: b.until === "time" ? this.tickCount + b.last : Infinity, phase: b.until === "phase" }); this.shield(); if (b.graphic >= 0) h.graphic("boss", b.graphic); break;
      case "afflict": for (const p of this.whom(b.target)) { if (b.graphic >= 0) h.graphic(p.id, b.graphic); this.ill(p.id, b.what, { most: b.max, every: b.every, last: b.last, amount: b.amount }); } break;
      case "warp": for (const p of this.whom(b.target)) {
        const far = (): Tile => { let best = this.anywhere(); for (let i = 0; i < 12; i++) { const q = this.anywhere(); if (this.away({ x: q[0], y: q[1] }) > this.away({ x: best[0], y: best[1] })) best = q; } return best; };
        const to = b.to === "tile" ? this.nearest(b.at) : b.to === "random" ? this.anywhere() : b.to === "away" ? far() : b.to === "enter" ? this.nearest(this.room.enter) : this.nearest([boss.x + (boss.size >> 1), boss.y - 1]);
        if (b.graphic >= 0) h.graphic([p.x, p.y], b.graphic); h.warp(p.id, to); if (b.graphic >= 0) h.graphic(p.id, b.graphic);
      } break;
      case "next": this.skip = true; break;
      case "task": {
        this.stop(); const at: Tile[] = [];
        // An object that already lies there is the one to use, so it is gone once it has been.
        const lies = (q: Tile) => { const i = this.things.findIndex((x) => x.loc === b.loc && x.at[0] === q[0] && x.at[1] === q[1]); return i < 0 ? null : this.things.splice(i, 1)[0].id; };
        if (b.from === "tiles") at.push(...(b.tiles ?? []).slice(0, 12)); else for (let i = 0; i < b.count * 20 && at.length < b.count; i++) { const q = this.anywhere(); if (this.away({ x: q[0], y: q[1] }) > 1 && at.every((r) => Math.max(Math.abs(r[0] - q[0]), Math.abs(r[1] - q[1])) > 2)) at.push(q); }
        if (!at.length) break;
        const from = this.tickCount + (b.what === "order" ? 2 * at.length + 1 : 1);
        this.puzzle = { b, next: 0, from, until: from + b.last, spots: at.map((q) => ({ at: q, done: false, held: 0, thing: b.what === "use" ? lies(q) ?? h.place(b.loc, q, 10, 0) : null, floor: b.what === "stand" ? h.floor([q], b.colour, false) : null })) };
        this.freeze(); if (b.safe) h.guard(true); h.tell(b.hint || { stand: "Stand on every marked tile!", order: "Watch the tiles light up.", use: "Work on every one of them!" }[b.what as "stand"]);
        break;
      }
      case "barrier": this.barrier = { left: b.amount, until: this.tickCount + b.last, then: b.then, power: b.power, burst: b.burst, graphic: b.graphic, acts: b.acts }; this.freeze(); if (b.graphic >= 0) h.graphic("boss", b.graphic); h.tell("A shield closes round the boss. Break it!"); break;
      case "rage": this.fury = { speed: b.speed, damage: b.damage, until: b.until === "time" ? this.tickCount + b.last : Infinity, phase: b.until === "phase" }; if (b.graphic >= 0) h.graphic("boss", b.graphic); break;
      case "resist": this.skin = { cap: b.cap ?? 0, reflect: b.reflect ?? 0 }; this.guards.takes = { melee: b.melee, ranged: b.ranged, magic: b.magic, until: b.until === "time" ? this.tickCount + b.last : Infinity, phase: b.until === "phase" }; this.shield(); if (b.graphic >= 0) h.graphic("boss", b.graphic); break;
      case "storm": for (let i = 0; i < b.count; i++) {
        const [w, d] = h.size, turn = (i / b.count) * Math.PI * 2, r = 2 + boss.size;
        const at = b.moves === "circle" ? this.nearest([Math.round(middle[0] + Math.cos(turn) * r), Math.round(middle[1] + Math.sin(turn) * r)]) : b.moves === "sweep" ? this.nearest([0, Math.floor(((i + 0.5) / b.count) * d)]) : this.anywhere();
        const dir = NEAR[1 + Math.floor(this.random() * 8)];
        this.storms.push({ id: b.look === "npc" ? h.spawn(b.npc, at, 0) : null, graphic: b.look === "graphic" ? b.graphic : -1, x: at[0], y: at[1], dx: b.moves === "sweep" ? 1 : dir[0], dy: b.moves === "sweep" ? 0 : dir[1], turn, until: this.tickCount + b.last, speed: b.speed, moves: b.moves, most: b.max, sound: b.sound, touched: new Map() });
        void w;
      } break;
      case "summon": for (let i = 0; i < (b.where === "tiles" ? b.tiles.length : b.count) && this.minions.length < b.most; i++) {
        const players = h.players(), p = players[i % Math.max(1, players.length)], at = b.where === "tiles" ? this.nearest(b.tiles[i]) : b.where === "random" ? this.anywhere() : b.where === "players" && p ? this.nearest([p.x + (i % 2 ? 2 : -2), p.y + (i % 3) - 1]) : this.nearest([boss.x + (i % 2 ? boss.size + 1 : -2), boss.y + (i >> 1) * 2]);
        const job = b.job ?? "fights", id = h.spawn(b.npc, at, b.hitpoints, job === "fights" ? "fights" : job === "explodes" ? "chases" : "stands");
        if (id) { this.minions.push(id); if (job !== "fights" && job !== "stands") this.jobs.set(id, { job, power: b.power ?? 10, burst: b.burst ?? -1, since: this.tickCount }); }
      } break;
      case "move": {
        const [p] = this.whom("nearest"), room = (at: Tile): Tile => this.fits(at, boss.size), to = b.to === "home" ? this.home : b.to === "random" ? room(this.anywhere()) : b.to === "tile" ? room(b.at) : p ? this.beside(p, boss.size) : this.home;
        if (b.how === "charge" || b.how === "burrow") {
          h.chase(null, 0, "melee"); const under: Tile[] = [], most = this.strong(b.max);
          if (b.graphic >= 0) h.graphic("boss", b.graphic);
          if (b.how === "charge") {
            // The way is marked for two ticks, then it goes down it.
            const seen = new Set<string>(); for (const [x, y] of lineOf([boss.x, boss.y], to)) for (let i = 0; i < boss.size; i++) for (let j = 0; j < boss.size; j++) { const k = `${x + i},${y + j}`; if (!seen.has(k)) { seen.add(k); if (this.free(x + i, y + j)) under.push([x + i, y + j]); } }
            h.face([to[0] + (boss.size >> 1), to[1] + (boss.size >> 1)]);
            if (most > 0) this.marks.push({ tiles: under, due: this.tickCount + 2, until: 0, most, hit: -1, pool: -1, sound: -1 });
            this.soon.push({ at: this.tickCount + 2, run: () => h.moveBoss(to, "charge") });
          } else {
            this.under = true; h.hide(true);
            this.soon.push({ at: this.tickCount + Math.max(1, b.under - 3), run: () => {
              const [q] = this.whom("nearest"), up = b.to === "player" && q ? this.fits([q.x - (boss.size >> 1), q.y - (boss.size >> 1)], boss.size) : to, land: Tile[] = []; for (let x = 0; x < boss.size; x++) for (let y = 0; y < boss.size; y++) land.push([up[0] + x, up[1] + y]);
              if (b.graphic >= 0) for (const at of land) h.graphic(at, b.graphic);
              if (most > 0) this.marks.push({ tiles: land, due: this.tickCount + 3, until: 0, most, hit: -1, pool: -1, sound: -1 });
              this.soon.push({ at: this.tickCount + 3, run: () => { h.moveBoss(up, "appear"); this.under = false; h.hide(false); if (b.anim >= 0) h.anim(b.anim); } });
            } });
          }
          break;
        }
        if (b.graphic >= 0) h.graphic(b.how === "walk" ? "boss" : [to[0] + ((boss.size - 1) >> 1), to[1] + ((boss.size - 1) >> 1)], b.graphic);
        // Whoever stands where it comes down has a tick to leave.
        if (b.max > 0 && b.how !== "walk") { const under: Tile[] = []; for (let x = 0; x < boss.size; x++) for (let y = 0; y < boss.size; y++) under.push([to[0] + x, to[1] + y]); this.marks.push({ tiles: under, due: this.tickCount + 2, until: 0, most: b.max, hit: -1, pool: -1, sound: -1 }); }
        h.chase(null, 0, "melee");
        h.moveBoss(to, b.how);
        break;
      }
      case "guard": this.guarded = { until: this.tickCount + b.last, minions: b.until === "minions", acts: b.acts }; this.freeze(); h.guard(true); if (b.graphic >= 0) h.graphic("boss", b.graphic); break;
      case "blast": {
        const wait = (b.swing ?? -1) >= 0 || (b.shot ?? -1) >= 0 ? h.strikes?.(b.swing ?? -1, b.shot ?? -1) ?? 0 : 0, run = () => { const d = Math.round((h.boss().most * b.percent) / 100); h.hurtBoss(b.percent >= 100 ? d : this.spare(d), b.percent >= 100); if (b.graphic >= 0) h.graphic("boss", b.graphic); };
        if (wait > 0) this.soon.push({ at: this.tickCount + wait, run }); else run();
      } break;
      case "heal": h.heal(Math.round((boss.most * b.percent) / 100)); if (b.graphic >= 0) h.graphic("boss", b.graphic); break;
      case "act": if (b.graphic >= 0) h.graphic("boss", b.graphic); break;
      case "say": if (b.text) h.say(b.text); break;
      case "tell": if (b.text) h.tell(b.text); break;
      case "push": for (const p of this.whom(b.target)) {
        const dx = p.x - (boss.x + (boss.size - 1) / 2), dy = p.y - (boss.y + (boss.size - 1) / 2), long = Math.max(Math.abs(dx), Math.abs(dy)) || 1, step: Tile = [Math.round(dx / long), Math.round(dy / long) || (dx ? 0 : -1)];
        let at: Tile = [p.x, p.y];
        for (let i = 0; i < b.tiles; i++) { const to: Tile = [at[0] + step[0], at[1] + step[1]]; if (!this.free(...to) || h.passes?.(at, to) === false) break; at = to; }
        h.push(p.id, at); if (b.max > 0) h.hurt(p.id, b.max, 1);
      } break;
      case "prayers": for (const p of this.whom(b.target)) { h.prayersOff(p.id); if (b.graphic >= 0) h.graphic(p.id, b.graphic); } break;
      case "object": { const id = h.place(b.loc, b.at, b.shape ?? 10, Number(b.turn) & 3); if (id) this.things.push({ id, until: b.last > 0 ? this.tickCount + b.last : Infinity, loc: b.loc, at: b.at }); break; }
      case "shake": h.shake(b.force, b.last); break;
      case "scene": { const ticks = b.scene ? h.scene(b.scene) : 0; if (ticks > 0) { this.sweep(); this.rest = ticks; } break; }
      case "arena": {
        if (!b.arena) break;
        for (const x of this.things) h.clear(x.id);
        this.things = [];
        for (const x of this.patches) if (x.id) h.unfloor(x.id);
        this.patches = [];
        const to = h.arena(b.arena, b.keep !== "spots", !!b.fade, next?.kind === "form" ? next.npc : undefined);
        if (to) { this.sweep(); this.home = to.home; this.rest = Math.max(1, to.ticks); }
        break;
      }
      case "form": h.become(b.npc); if (b.graphic >= 0) h.graphic("boss", b.graphic); break;
    }
  }
  /** A place the whole boss fits, as near as there is. */
  private fits([x, y]: Tile, size: number): Tile {
    const ok = (a: number, b: number) => { for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) if (!this.free(a + i, b + j)) return false; return true; };
    for (let r = 0; r < 24; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r && ok(x + i, y + j)) return [x + i, y + j];
    return this.home;
  }
  private beside(p: { x: number; y: number }, size: number): Tile {
    const b = this.host.boss(), sides: Tile[] = [[p.x + 1, p.y], [p.x - size, p.y], [p.x, p.y + 1], [p.x, p.y - size]];
    sides.sort((q, r) => Math.hypot(q[0] - b.x, q[1] - b.y) - Math.hypot(r[0] - b.x, r[1] - b.y));
    return this.fits(sides[0], size);
  }
  /** The tiles a block means. With `gone`, those that fell away count too. */
  private tiles(b: Block, boss: BossSeen, gone = false): Tile[] {
    const lost = new Set(gone ? this.patches.filter((z) => z.hole && z.id).flatMap((z) => z.tiles.map(String)) : []);
    const [w, d] = this.host.size, out: Tile[] = [], add = (x: number, y: number) => { if (this.free(x, y) || lost.has(`${x},${y}`) || (gone && (b.where === "tiles" || b.where === "pools") && this.host.pool(x, y))) out.push([x, y]); }, block = (x: number, y: number, r: number) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) add(x + i, y + j); }, all = (keep: (x: number, y: number) => boolean) => { for (let x = 0; x < w; x++) for (let y = 0; y < d; y++) if (keep(x, y)) add(x, y); };
    const cx = boss.x + (boss.size - 1) / 2, cy = boss.y + (boss.size - 1) / 2;
    switch (b.where) {
      case "under": for (const p of this.host.players()) block(p.x, p.y, Math.max(0, b.size - 1)); break;
      case "random": for (let i = 0; i < b.count; i++) { const [x, y] = this.anywhere(); block(x, y, Math.max(0, b.size - 1)); } break;
      case "ring": all((x, y) => this.away({ x, y }) === Math.max(1, b.size)); break;
      case "around": all((x, y) => { const a = this.away({ x, y }); return a > 0 && a <= b.size; }); break;
      case "cross": { const half = (boss.size - 1) / 2 + Math.max(0, b.size - 1); all((x, y) => (Math.abs(x - cx) <= half || Math.abs(y - cy) <= half) && this.away({ x, y }) > 0); break; }
      case "lines": { const across = this.random() < 0.5, gap = Math.max(2, Math.floor((across ? d : w) / Math.max(1, b.count))), from = Math.floor(this.random() * gap), thick = Math.max(1, b.size); all((x, y) => (((across ? y : x) + from) % gap) < Math.min(gap - 1, thick)); break; }
      case "half": { const side = Math.floor(this.random() * 4); all((x, y) => (side === 0 ? x < cx : side === 1 ? x > cx : side === 2 ? y < cy : y > cy)); break; }
      case "cone": case "beam": {
        const [p] = this.whom("nearest"); if (!p) break;
        const long = b.where === "cone" ? Math.max(2, b.size + 2) : 40, turn = Math.atan2(p.y - cy, p.x - cx), wide = Math.max(1, b.size) / 2 + 0.2;
        all((x, y) => { const a = this.away({ x, y }), far = Math.hypot(x - cx, y - cy), off = Math.atan2(Math.sin(Math.atan2(y - cy, x - cx) - turn), Math.cos(Math.atan2(y - cy, x - cx) - turn)); return a > 0 && a <= long && (b.where === "cone" ? Math.abs(off) < 0.9 : Math.abs(off) < 1.4 && Math.abs(Math.sin(off) * far) < wide); });
        break;
      }
      case "sight": all((x, y) => this.away({ x, y }) > 0 && this.host.sees(x, y)); break;
      case "checks": { const odd = this.random() < 0.5 ? 0 : 1; all((x, y) => (x + y) % 2 === odd); break; }
      case "safe": { const safe = Array.from({ length: b.count }, () => this.anywhere()), r = Math.max(0, b.size - 1); all((x, y) => !safe.some(([i, j]) => Math.max(Math.abs(x - i), Math.abs(y - j)) <= r)); break; }
    }
    if (b.where === "tiles") for (const [x, y] of b.tiles ?? []) add(x, y);
    if (b.where === "pools") all((x, y) => this.host.pool(x, y));
    if (b.where === "edge") { const r = Math.max(1, b.size); all((x, y) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (!this.free(x + i, y + j)) return true; return false; }); }
    const seen = new Set<string>();
    return out.filter(([x, y]) => { const k = `${x},${y}`; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  /** Floors that burst, pools that burn, storms that move. */
  private dangers(): void {
    const h = this.host, t = this.tickCount, players = h.players(), on = (tiles: Tile[], p: PlayerSeen) => tiles.some(([x, y]) => x === p.x && y === p.y), some = (most: number) => Math.max(1, Math.ceil(most * (0.5 + this.random() / 2)));
    for (const x of this.soon.filter((q) => q.at <= t)) { this.soon.splice(this.soon.indexOf(x), 1); x.run(); }
    if (this.fury && t >= this.fury.until) this.fury = null;
    this.sick = this.sick.filter((s) => {
      if (t > s.until || !players.some((p) => p.id === s.player)) return false;
      if (t > s.since && (t - s.since) % s.every === 0) { h.hurt(s.player, s.what === "bleed" ? s.most : s.what === "venom" ? s.most + 2 * s.times : Math.max(1, s.most - (s.times >> 1)), 0); s.times++; }
      return true;
    });
    if (this.barrier && t >= this.barrier.until) { const s = this.barrier; this.barrier = null; if (s.then === "heal") h.heal(s.power); else if (s.then === "burst") { h.tell("The shield bursts!"); for (const p of players) { if (s.burst >= 0) h.graphic(p.id, s.burst); h.hurt(p.id, some(s.power), 0); } } }
    else if (this.barrier && this.barrier.graphic >= 0 && t % 4 === 0) h.graphic("boss", this.barrier.graphic);
    for (const [id, j] of this.jobs) {
      if (!h.alive(id)) { this.jobs.delete(id); continue; }
      if (j.job === "heals" && (t - j.since) % 5 === 4) h.heal(j.power);
      const at = j.job === "explodes" ? h.where(id) : null;
      if (at && t - j.since > 2 && players.some((p) => Math.max(Math.abs(p.x - at[0]), Math.abs(p.y - at[1])) <= 1)) {
        // It swells for two ticks first, so there is time to step away.
        this.jobs.delete(id); const tiles: Tile[] = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) if (this.free(at[0] + x, at[1] + y)) tiles.push([at[0] + x, at[1] + y]);
        this.marks.push({ tiles, due: t + 2, until: 0, most: j.power, hit: j.burst, pool: -1, sound: -1 }); this.soon.push({ at: t + 2, run: () => h.remove(id) });
      }
    }
    // Whoever has cover while it counts is remembered: they have often left it again by the time it breaks.
    if (this.marks.some((m) => m.cover)) this.hides();
    this.trails = this.trails.filter((s) => {
      const p = players.find((x) => x.id === s.player); if (!p || t > s.until) return false;
      const b = s.block; if (this.free(p.x, p.y) && !this.patches.some((z) => z.hole && on(z.tiles, p))) { if (b.warn >= 0) h.graphic([p.x, p.y], b.warn); this.patches.push({ tiles: [[p.x, p.y]], look: b.look, hole: true, due: t + b.delay, until: b.until === "time" ? t + b.delay + (b.back ?? 40) : Infinity, phase: b.until === "phase", most: b.max, every: 1, dies: false, hit: -1, id: null }); }
      return true;
    });
    this.beams = this.beams.filter((s) => {
      // Marked two ticks ahead, so that players can see where it goes next.
      const b = s.block, seat = h.boss(), cx = seat.x + (seat.size - 1) / 2, cy = seat.y + (seat.size - 1) / 2, turn = (i: number) => ((s.from + s.way * b.speed * i) * Math.PI) / 180;
      // With little warning the first steps are due before that, so they are marked at once.
      for (; s.next <= t + 2 - s.at; s.next++) if (s.at + s.next <= s.end) {
        const i = s.next;
        const a = turn(i), tiles: Tile[] = [], [w, d] = h.size;
        for (let x = 0; x < w; x++) for (let y = 0; y < d; y++) { const far = (x - cx) * Math.cos(a) + (y - cy) * Math.sin(a); if (far > 0 && far < 24 && Math.abs((y - cy) * Math.cos(a) - (x - cx) * Math.sin(a)) <= b.wide / 2 && this.away({ x, y }) > 0 && this.free(x, y) && (!b.cover || h.sees(x, y))) tiles.push([x, y]); }
        if (tiles.length) this.marks.push({ tiles, due: s.at + i, until: 0, most: this.strong(b.max), hit: b.hit, pool: -1, sound: -1, warn: b.warn, warnAt: s.at + i - 1, by: b.id, cover: b.cover });
      }
      if (t >= s.at) { const a = turn(t - s.at), deg = s.from + s.way * b.speed * (t - s.at); if ((b.ray ?? -1) !== -1) h.ray?.(b.ray, deg, deg + s.way * b.speed, b.hit); h.face([Math.round(cx + Math.cos(a) * 12), Math.round(cy + Math.sin(a) * 12)]); }
      return t < s.end;
    });
    this.marks = this.marks.filter((m) => {
      if (t === m.warnAt && m.warn! >= 0) for (const at of m.tiles) h.graphic(at, m.warn!);
      if (t < m.due) return true;
      const burst = t === m.due;
      if (burst && m.hit >= 0) for (const at of m.tiles) h.graphic(at, m.hit);
      if (!burst && m.pool >= 0 && (t - m.due) % 2 === 1) for (const at of m.tiles) h.graphic(at, m.pool);
      if (m.most > 0 && (burst || (t - m.due) % 2 === 0)) for (const p of players) if (on(m.tiles, p)) { if (m.also) this.ill(p.id, m.also); h.hurt(p.id, burst ? some(m.most) : Math.max(1, Math.round(some(m.most) / 3)), 0); }
      return t < m.until;
    });
    this.patches = this.patches.filter((z) => {
      if (t < z.due) return true;
      if (t >= z.until || z.id === "") { if (z.id) h.unfloor(z.id); return false; }
      if (z.id === null) {
        // The newest change on a tile counts.
        const mine = new Set(z.tiles.map(String));
        for (const o of this.patches) if (o !== z && o.id && o.tiles.some((q) => mine.has(String(q)))) { h.unfloor(o.id); o.tiles = o.tiles.filter((q) => !mine.has(String(q))); o.id = o.tiles.length ? h.floor(o.tiles, o.look, o.hole, o.slow) : ""; }
        if (z.back) return false;
        // The boss is not dropped into its own hole.
        if (z.hole) { const b = h.boss(); z.tiles = z.tiles.filter(([x, y]) => x < b.x || y < b.y || x >= b.x + b.size || y >= b.y + b.size); z.tiles.push(...(h.falls?.(z.tiles) ?? [])); }
        z.id = h.floor(z.tiles, z.look, z.hole, z.slow);
        if (z.hole) for (const p of players) if (on(z.tiles, p)) { if (z.dies) h.hurt(p.id, 9999, 0); else { h.push(p.id, this.clear([p.x, p.y])); if (z.most > 0) h.hurt(p.id, some(z.most), 0); } }
      }
      if (!z.hole && z.most > 0 && (t - z.due) % z.every === 0) for (const p of players) if (on(z.tiles, p)) { h.hurt(p.id, some(this.strong(z.most)), 0); if (z.also) this.ill(p.id, z.also); if (z.hit >= 0) h.graphic(p.id, z.hit); }
      return true;
    });
    // Whoever stands where ice over a pool or a hole has gone is thrown clear.
    for (const p of h.players()) if (h.pool(p.x, p.y) && h.blocked(p.x, p.y)) h.push(p.id, this.clear([p.x, p.y]));
    this.storms = this.storms.filter((s) => {
      if (t >= s.until) { if (s.id) h.remove(s.id); return false; }
      for (let i = 0; i < s.speed; i++) {
        let to: Tile = [s.x, s.y];
        if (s.moves === "chase" && players.length) { const p = players.reduce((a, b) => (Math.hypot(a.x - s.x, a.y - s.y) <= Math.hypot(b.x - s.x, b.y - s.y) ? a : b)); to = [s.x + Math.sign(p.x - s.x), s.y + Math.sign(p.y - s.y)]; if (!this.free(...to)) to = this.free(to[0], s.y) ? [to[0], s.y] : [s.x, to[1]]; }
        else if (s.moves === "circle") { const b = h.boss(), r = 2 + b.size; s.turn += 0.9 / r; to = [Math.round(b.x + (b.size - 1) / 2 + Math.cos(s.turn) * r), Math.round(b.y + (b.size - 1) / 2 + Math.sin(s.turn) * r)]; }
        else { to = [s.x + s.dx, s.y + s.dy]; if (!this.free(...to)) { if (s.moves === "sweep") { s.dx = -s.dx; } else [s.dx, s.dy] = NEAR[1 + Math.floor(this.random() * 8)]; to = [s.x + s.dx, s.y + s.dy]; } }
        if (this.free(...to)) [s.x, s.y] = to;
        for (const p of players) if (p.x === s.x && p.y === s.y && t - (s.touched.get(p.id) ?? -9) > 1) { s.touched.set(p.id, t); h.hurt(p.id, some(s.most), 0); if (s.sound >= 0) h.sound(s.sound, [s.x, s.y]); }
      }
      if (s.id) h.move(s.id, [s.x, s.y]); else if (s.graphic >= 0) h.graphic([s.x, s.y], s.graphic);
      return true;
    });
    this.tethers = this.tethers.filter((c) => {
      const p = players.find((x) => x.id === c.player); if (!p || t >= c.until) return false;
      const line = lineOf(c.at, [p.x, p.y]);
      if (Math.max(Math.abs(p.x - c.at[0]), Math.abs(p.y - c.at[1])) >= c.far) {
        const b = h.boss(), through = line.some(([x, y]) => x >= b.x && y >= b.y && x < b.x + b.size && y < b.y + b.size);
        h.tell(through ? "The chain snaps through the boss!" : "The chain snaps."); if (through && c.back > 0) h.hurtBoss(this.spare(c.back)); return false;
      }
      if (c.link >= 0) for (const at of line) h.graphic(at, c.link, c.up);
      if (c.most > 0 && t > c.since && (t - c.since) % c.every === 0) h.hurt(p.id, some(c.most), 0);
      return true;
    });
    this.things = this.things.filter((x) => { if (t < x.until) return true; h.clear(x.id); return false; });
  }
}
