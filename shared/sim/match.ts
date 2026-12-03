// A match: teams, spawning, shooting and damage, grenades, scoring, rounds and the bomb objective.
// It knows nothing about graphics or sound - it only changes the world and reports what happened as events,
// so exactly the same code runs offline in the browser and on the multiplayer server.
import * as THREE from 'three';
import { WEAPONS, type WeaponDef } from '../weapons';
import { OPERATORS, ATTACKERS, DEFENDERS, opFor, type OperatorDef } from '../operators';
import type { SimWorld } from './world';
import { Bot, type Objective } from './bot';
import { CALLSIGNS, TEAM_NAMES, type Combatant, type MatchConfig, type Personality } from './types';
import { hitZones } from './hitzones';
import { SURFACES } from './mats';
import { v3, type ActorState, type Ev, type MatchResult, type MatchState, type NadeKind, type V3 } from './events';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const PERSONALITIES: Personality[] = ['anchor', 'rusher', 'anchor', 'sniper', 'rusher'];
export const PREP_TIME = 30;
const PLANT_TIME = 4.5, DEFUSE_TIME = 5.5, FUSE = 40, ROUND_TIME = 150;
const compass = (dx: number, dz: number) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360) / 45) % 8];

/** The moving body of a real player. The game (or the server) owns it; the match reads it and hurts it. */
export interface HumanBody {
  pos: THREE.Vector3; eye: THREE.Vector3; height: number; health: number; armour: number; crouch: number; lean: number; yaw: number; pitch: number; speed2d: number;
  spawn(p: THREE.Vector3, yaw: number): void; takeDamage(amount: number, from: THREE.Vector3 | null, ignoreArmour?: boolean): void;
}
export interface HumanInit { body: HumanBody; name: string; atk?: string; def?: string; team?: number }
export class Human implements Combatant {
  isBot = false; kills = 0; deaths = 0; assists = 0; score = 0; headshots = 0; damage = 0; weaponId = 'ar'; lightOn = false; respawnT = 0; dead = false; ping = 0;
  gadgets: Partial<Record<NadeKind, number>> = {}; blindUntil = 0; lastHurt = -99; op: OperatorDef = OPERATORS.cinder; left = false;
  constructor(public id: number, public name: string, public team: number, public body: HumanBody, public atk?: string, public def?: string) {}
  get alive() { return !this.dead && !this.left && this.body.health > 0; }
  get pos() { return this.body.pos; } get health() { return this.body.health; } set health(v: number) { this.body.health = v; } get armour() { return this.body.armour; } set armour(v: number) { this.body.armour = v; }
  get crouch() { return this.body.crouch; } get speed() { return this.body.speed2d; } get yaw() { return this.body.yaw; } get pitch() { return this.body.pitch; } get lean() { return this.body.lean; }
  eye(out: THREE.Vector3) { return out.copy(this.body.eye); } chest(out: THREE.Vector3) { return out.set(this.body.pos.x, this.body.pos.y + this.body.height * 0.68, this.body.pos.z); }
}
interface Nade { id: number; kind: NadeKind; pos: THREE.Vector3; vel: THREE.Vector3; fuse: number; owner: Combatant; stuck: boolean }

export class Match {
  time = 0; all: Combatant[] = []; bots: Bot[] = []; humans: Human[] = [];
  teamScore: [number, number] = [0, 0]; frozen = false; ended: MatchResult | null = null;
  /** Everything that happened since the last time this list was emptied. */
  out: Ev[] = [];
  private contacts: ({ pos: THREE.Vector3; time: number } | null)[] = [null, null];
  /** Brief protection after (re)spawning: can't be hurt or targeted until it runs out or they shoot. */
  private shield = new Map<number, number>();
  clock = 0; limit = 20; wins = 4;
  round = 0; phase: 'prep' | 'live' | 'planted' | 'over' = 'live'; phaseT = 0; attackTeam = 0; attackSite = 0;
  bomb = { planted: false, pos: new THREE.Vector3(), timer: 0, progress: 0, action: '' as '' | 'plant' | 'defuse', lastT: -9, by: null as Combatant | null, beepT: 0 };
  private pushPoint: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()]; private pushT = -99; private roam = new Map<number, THREE.Vector3>(); private guard = new Map<number, THREE.Vector3>();
  private nades: Nade[] = []; private nadeId = 1; smokes: { pos: THREE.Vector3; until: number; r: number }[] = [];
  private byIdMap = new Map<number, Combatant>(); private nextId = 0;

  constructor(public cfg: MatchConfig, public world: SimWorld, humans: HumanInit[]) {
    world.emit = (e) => this.out.push(e); world.reset();
    const n = cfg.teamSize, ffa = cfg.mode === 'ffa', names = [...CALLSIGNS].sort(() => Math.random() - 0.5);
    const count = [0, 0];
    for (const h of humans) { const team = ffa ? 0 : h.team ?? (count[0] <= count[1] ? 0 : 1); count[team]++; this.addHuman(h, team); }
    if (cfg.bots !== false) {
      let bi = 0;
      const add = (team: number, i: number) => { const id = this.nextId++; const b = new Bot(id, names[bi++ % names.length], ffa ? 100 + id : team, PERSONALITIES[(i + team * 2) % PERSONALITIES.length], cfg.difficulty, world, this, i); this.bots.push(b); this.all.push(b); this.byIdMap.set(id, b); };
      if (ffa) for (let i = humans.length; i < n * 2; i++) add(i % 2, i); else for (const t of [0, 1]) for (let i = count[t]; i < n; i++) add(t, i);
    }
    this.limit = ffa ? 15 : n >= 4 ? 30 : n >= 2 ? 20 : 10; this.clock = cfg.mode === 'bomb' ? ROUND_TIME : 480; this.wins = cfg.wins ?? 4;
    if (cfg.mode === 'bomb') this.startRound(); else this.spawnAll();
  }
  private addHuman(h: HumanInit, team: number) { const id = this.nextId++, c = new Human(id, h.name, this.cfg.mode === 'ffa' ? 100 + id : team, h.body, h.atk, h.def); this.humans.push(c); this.all.push(c); this.byIdMap.set(id, c); return c; }
  /** A player joining part-way through takes over a bot's place if there is one. */
  join(h: HumanInit): Human {
    const ffa = this.cfg.mode === 'ffa', count = [0, 0]; for (const c of this.all) if (!c.isBot && !(c as Human).left && c.team < 2) count[c.team]++;
    const team = ffa ? 0 : count[0] <= count[1] ? 0 : 1, c = this.addHuman(h, team);
    const bi = this.bots.findIndex((b) => (ffa ? true : b.team === team)); if (bi >= 0) { const b = this.bots[bi]; b.alive = false; b.gone = true; this.bots.splice(bi, 1); this.all.splice(this.all.indexOf(b), 1); this.byIdMap.delete(b.id); }
    this.setOperator(c); c.dead = true; c.body.health = 0;
    if (this.cfg.mode !== 'bomb') c.respawnT = 1.5; // in Bomb they come in next round
    return c;
  }
  /** A player left: a bot takes their place (if bots are enabled) so the teams stay even. */
  leave(id: number) {
    const c = this.byIdMap.get(id) as Human | undefined; if (!c || c.isBot) return; c.left = true; c.dead = true;
    this.all.splice(this.all.indexOf(c), 1); this.humans.splice(this.humans.indexOf(c), 1); this.byIdMap.delete(id); if (this.bomb.by === c) { this.bomb.by = null; this.bomb.progress = 0; }
    if (this.cfg.bots !== false && !this.ended) { const nid = this.nextId++, b = new Bot(nid, CALLSIGNS[nid % CALLSIGNS.length], c.team, PERSONALITIES[nid % 5], this.cfg.difficulty, this.world, this, nid); b.alive = false; b.kills = c.kills; b.deaths = c.deaths; b.score = c.score; this.bots.push(b); this.all.push(b); this.byIdMap.set(nid, b); if (this.cfg.mode !== 'bomb') b.respawnT = 2; }
  }
  enemies(a: Combatant, b: Combatant) { return a !== b && a.team !== b.team; }
  byId(id: number) { return this.byIdMap.get(id) ?? null; }
  isProtected(c: Combatant) { return (this.shield.get(c.id) ?? 0) > this.time; }
  private ffa() { return this.cfg.mode === 'ffa'; }
  private sideOf(c: Combatant): 'atk' | 'def' { return this.cfg.mode === 'bomb' ? (c.team === this.attackTeam ? 'atk' : 'def') : c.team % 2 === 0 ? 'atk' : 'def'; }
  private setOperator(c: Combatant) {
    const side = this.sideOf(c);
    if (c.isBot) { const list = side === 'atk' ? ATTACKERS : DEFENDERS; c.op = list[(c.id * 7 + this.round) % list.length]; } else { const h = c as Human; c.op = opFor(side === 'atk' ? h.atk : h.def, side); }
    c.gadgets = { ...c.op.gadgets }; this.abilReady.set(c.id, this.time + 4); this.boost.delete(c.id);
    if (c.isBot && Math.random() < 0.6 && WEAPONS[c.op.weapon]) (c as Bot).setWeapon(c.op.weapon);
  }

  // ------------------------------------------------------------------ spawning
  private spawnList(c: Combatant) {
    const s = this.world.data.spawns;
    if (this.ffa()) return s.ffa;
    if (this.cfg.mode === 'bomb') return c.team === this.attackTeam ? s.t0 : s.def;
    return c.team === 0 ? s.t0 : s.t1;
  }
  private spawnPoint(c: Combatant, used: THREE.Vector3[]) {
    const list = this.spawnList(c); let best = list[0], bs = -1e9;
    for (const p of list) {
      let near = 1e9; for (const o of this.all) if (o.alive && o !== c && this.enemies(c, o)) near = Math.min(near, o.pos.distanceTo(p));
      let score = Math.min(near, 30) + Math.random() * 4; for (const u of used) if (u.distanceToSquared(p) < 1) score -= 100;
      const head = _b.set(p.x, p.y + 1.5, p.z); for (const o of this.all) if (o.alive && o !== c && this.enemies(c, o) && o.pos.distanceTo(p) < 45 && this.world.clear(head, o.eye(_a))) { score -= 18; break; } // never appear in an enemy's sights
      if (score > bs) { bs = score; best = p; }
    }
    used.push(best); return best;
  }
  private spawn(c: Combatant, used: THREE.Vector3[]) {
    const p = this.spawnPoint(c, used), face = this.cfg.mode === 'bomb' ? this.world.data.sites[this.attackSite].center : _a.copy(this.world.data.bounds.getCenter(_c)).setY(0);
    const yaw = Math.atan2(-(face.x - p.x), -(face.z - p.z));
    this.setOperator(c); this.shield.set(c.id, this.time + (this.cfg.mode === 'bomb' ? 0 : 3.5)); c.blindUntil = 0;
    if (c.isBot) (c as Bot).spawn(p, face); else { const h = c as Human; h.dead = false; h.body.spawn(p, yaw); }
    c.armour = c.op.armour;
    this.out.push({ t: 'spawn', id: c.id, p: v3(p), yaw });
  }
  private spawnAll() { const used: THREE.Vector3[] = []; for (const c of this.all) c.respawnT = 0; for (const c of this.all) this.spawn(c, used); this.contacts = [null, null]; }

  // ------------------------------------------------------------------ rounds (bomb)
  private startRound() {
    this.round++; if (this.round === this.wins) this.attackTeam = 1;
    const b = this.bomb; b.planted = false; b.progress = 0; b.action = ''; b.by = null;
    this.attackSite = Math.random() < 0.5 ? 0 : 1; this.guard.clear(); this.roam.clear(); this.nades = []; this.smokes = []; this.world.reset();
    this.fires = []; this.spawnAll(); this.phase = 'prep'; this.clock = ROUND_TIME; this.frozen = true; this.botBarred = false;
    // setup phase: defenders get 30 seconds to move about and fortify while attackers wait outside
    this.phaseT = this.humans.some((h) => h.team !== this.attackTeam) ? PREP_TIME : 10;
    for (const c of this.all) if (c.team === this.attackTeam) this.shield.set(c.id, this.time + this.phaseT + 1.5);
    this.out.push({ t: 'banner', k: 'round', a: this.round, b: this.attackTeam, c: this.round === this.wins ? 'swap' : '' });
  }
  private endRound(winner: number, why: string) {
    if (this.phase === 'over') return;
    this.phase = 'over'; this.phaseT = 5; this.teamScore[winner]++;
    this.out.push({ t: 'banner', k: 'roundEnd', a: winner, c: why });
  }
  private aliveCount(team: number) { let n = 0; for (const c of this.all) if (c.team === team && c.alive) n++; return n; }

  // ------------------------------------------------------------------ shooting + damage
  /** Fire one or more bullets. Handles walls, doors, penetration and hits, and reports the effects. */
  shoot(shooter: Combatant, origin: THREE.Vector3, dirs: THREE.Vector3[], def: WeaponDef, muzzle: THREE.Vector3, suppressed: boolean) {
    if (this.frozen) return; // no firing during the countdown or setup phase
    const world = this.world; this.shield.delete(shooter.id);
    this.sound(origin, suppressed ? 14 : 60, shooter);
    const ends: V3[] = [];
    dirs.forEach((dir, i) => {
      let o = origin.clone(), travelled = 0, power = 1, first: THREE.Vector3 | null = null;
      for (let pass = 0; pass < 4; pass++) {
        const wall = world.raycast(o, dir, 300), max = wall ? wall.dist : 300; world.shootGlass(o, dir, max);
        let hit: Combatant | null = null, hd = max, part = 'body';
        for (const c of this.all) {
          if (!c.alive || c === shooter || !this.enemies(shooter, c)) continue;
          const r = hitZones(c.pos, c.yaw, c.crouch, c.lean, o, dir, hd);
          if (r && r.dist < hd) { hd = r.dist; hit = c; part = r.part; }
        }
        if (hit) {
          const pt = o.clone().addScaledVector(dir, hd); first ??= pt; const dist = travelled + hd;
          const fall = dist <= def.falloffStart ? 1 : dist >= def.falloffEnd ? def.minDamageMult : 1 - (1 - def.minDamageMult) * (dist - def.falloffStart) / (def.falloffEnd - def.falloffStart);
          const head = part === 'head', dmg = def.damage * fall * power * (head ? def.headMult : part === 'legs' ? 0.75 : 1) * (suppressed ? 0.92 : 1);
          this.out.push({ t: 'blood', p: v3(pt), d: v3(dir) });
          const killed = this.hurt(hit, dmg, shooter, head, origin, def.id);
          this.out.push({ t: 'hit', by: shooter.id, head, kill: killed });
          break;
        }
        if (!wall) { first ??= o.clone().addScaledVector(dir, 200); break; }
        first ??= wall.point; if (!wall.dyn) { const fi = world.fuelAt(wall.point); if (fi >= 0) this.ignite(fi, shooter); } this.out.push({ t: 'impact', p: v3(wall.point), n: v3(wall.normal), s: SURFACES.indexOf(wall.surf), d: !wall.dyn, q: i < 2 && pass === 0, by: shooter.id });
        // doors, barricades and thin walls can be shot through
        let thick: number, exit: THREE.Vector3;
        if (wall.dyn) { thick = wall.dyn.thin; exit = wall.point.clone().addScaledVector(dir, thick + 0.01); if (wall.dyn.kind === 'brk') world.damageBreakable(wall.dyn.i, def.damage * power * 0.6, wall.point); }
        else { const inner = world.rayStatic(_a.copy(wall.point).addScaledVector(dir, 0.02), dir, 1.2); if (!inner || !inner.back) break; thick = inner.dist + 0.02; exit = inner.point.clone().addScaledVector(dir, 0.01); }
        const limit = 0.3 * def.penetration * (wall.surf === 'wood' ? 1.7 : wall.surf === 'metal' ? 0.55 : wall.surf === 'rubber' ? 1 : 0.5);
        if (thick > limit) break;
        travelled += wall.dist + thick + 0.01; power *= Math.max(0.3, 0.8 - thick * 1.5); o = exit;
      }
      if (first && !suppressed && (dirs.length === 1 || i % 2 === 0)) ends.push(v3(first));
    });
    this.out.push({ t: 'shot', id: shooter.id, cls: def.cls, sup: suppressed, m: v3(muzzle), ends });
  }
  /** Apply damage to anyone, from anyone. Returns true if it killed them. */
  hurt(victim: Combatant, amount: number, attacker: Combatant | null, head: boolean, from: THREE.Vector3 | null, weaponId: string): boolean {
    if (!victim.alive || this.phase === 'over' && this.cfg.mode === 'bomb' || this.isProtected(victim)) return false;
    let dead: boolean; victim.lastHurt = this.time;
    if (!victim.isBot) { const b = (victim as Human).body, before = b.health; b.takeDamage(amount, from); amount = before - b.health; dead = b.health <= 0; this.out.push({ t: 'dmg', id: victim.id, amt: amount, from: from ? v3(from) : null }); }
    else { const b = victim as Bot, before = b.health; dead = b.takeDamage(amount); amount = before - b.health; b.onDamaged(attacker, from, amount); this.out.push({ t: 'dmg', id: victim.id, amt: amount, from: null }); }
    if (attacker && attacker !== victim) { attacker.damage += amount; let m = this.dealt.get(victim.id); if (!m) this.dealt.set(victim.id, m = new Map()); const r = m.get(attacker.id); if (r && this.time - r.t < 12) { r.amt += amount; r.t = this.time; } else m.set(attacker.id, { amt: amount, t: this.time }); }
    if (dead) this.kill(victim, attacker, head, from, weaponId);
    return dead;
  }
  private dealt = new Map<number, Map<number, { amt: number; t: number }>>(); private lastBuild = new Map<number, number>();
  /** Put a smashed barricade back up (like barricading a doorway). */
  barricade(c: Combatant) {
    if (!c.alive || this.held(c) || this.time - (this.lastBuild.get(c.id) ?? -9) < 2.5) return false;
    const w = this.world; let best = -1, bd = 2.3;
    for (let i = 0; i < w.brks.length; i++) { const k = w.brks[i]; if (k.alive) continue; const d = Math.hypot(k.pos.x - c.pos.x, k.pos.z - c.pos.z); if (d < bd && Math.abs(k.pos.y - c.pos.y) < 2.2) { bd = d; best = i; } }
    if (best < 0) { // no smashed barricade here: nail the nearest closed door shut instead
      const di = w.doorNear(c.pos, 2); if (di < 0 || !w.barDoor(di)) return false; this.lastBuild.set(c.id, this.time); c.score += 10; this.sound(c.pos, 14, c); return true;
    }
    const k = w.brks[best];
    for (const o of this.all) if (o.alive && Math.hypot(o.pos.x - k.pos.x, o.pos.z - k.pos.z) < 0.75 && Math.abs(o.pos.y - k.pos.y) < 2.2) return false; // someone is standing in the way
    this.lastBuild.set(c.id, this.time); w.repairBreakable(best); c.score += 10; this.sound(k.pos, 14, c); return true;
  }
  private kill(victim: Combatant, attacker: Combatant | null, head: boolean, from: THREE.Vector3 | null, weaponId: string) {
    victim.deaths++;
    // anyone else who did real damage shortly before gets an assist
    const m = this.dealt.get(victim.id); if (m) { for (const [id, r] of m) { const o = this.byIdMap.get(id); if (o && o !== attacker && o !== victim && r.amt >= 20 && this.time - r.t < 12 && this.enemies(o, victim)) { o.assists++; o.score += 50; } } this.dealt.delete(victim.id); }
    if (attacker && attacker !== victim) { attacker.kills++; attacker.score += 100 + (head ? 25 : 0); if (head) attacker.headshots++; if (this.cfg.mode === 'tdm') this.teamScore[attacker.team]++; }
    const imp = from ? _a.copy(victim.pos).sub(from) : _a.set(0, 0, 1);
    this.out.push({ t: 'kill', a: attacker ? attacker.id : -1, v: victim.id, w: weaponId, head, imp: v3(imp) });
    if (!victim.isBot) (victim as Human).dead = true;
    else if (!this.ffa() && this.cfg.mode === 'bomb') this.out.push({ t: 'radio', team: victim.team, name: 'COMMAND', text: `${victim.name} is down!` });
    if (this.cfg.mode !== 'bomb') victim.respawnT = this.ffa() ? 3 : 4.5;
    if (this.bomb.by === victim) { this.bomb.progress = 0; this.bomb.by = null; }
  }
  /** Melee strike from a player or bot: hits people, doors (kicks them open) and barricades. */
  melee(c: Combatant, origin: THREE.Vector3, dir: THREE.Vector3): 'person' | 'world' | 'none' {
    this.out.push({ t: 'melee', id: c.id });
    const wall = this.world.raycast(origin, dir, 1.8), max = wall ? wall.dist : 1.9;
    for (const o of this.all) { if (!o.alive || !this.enemies(c, o)) continue; const r = hitZones(o.pos, o.yaw, o.crouch, o.lean, origin, dir, max); if (r) { this.out.push({ t: 'blood', p: v3(_a.copy(origin).addScaledVector(dir, r.dist)), d: v3(dir) }); const k = this.hurt(o, 120, c, false, origin, c.weaponId); this.out.push({ t: 'hit', by: c.id, head: false, kill: k }); return 'person'; } }
    if (!wall) return 'none';
    if (wall.dyn?.kind === 'door') { this.world.useDoor(wall.dyn.i, c.pos, true, true); this.sound(wall.point, 22, c); }
    else if (wall.dyn?.kind === 'brk') { this.world.damageBreakable(wall.dyn.i, 90, wall.point); this.sound(wall.point, 18, c); }
    else this.world.shootGlass(origin, dir, 1.8);
    this.out.push({ t: 'impact', p: v3(wall.point), n: v3(wall.normal), s: SURFACES.indexOf(wall.surf), d: false, q: true });
    return 'world';
  }
  /** Use whatever is in front: currently doors. */
  useDoor(c: Combatant): boolean { if (this.held(c)) return false; const i = this.world.doorNear(c.pos); if (i < 0) return false; this.world.useDoor(i, c.pos); this.sound(c.pos, 8, c); return true; }

  private botBarred = false;
  /** True while this soldier may not move or act (round countdown). Defenders are free during the setup phase. */
  held(c: Combatant) { return this.frozen && !(this.phase === 'prep' && this.cfg.mode === 'bomb' && c.team !== this.attackTeam); }
  /** The fire (if any) burning at this spot. */
  fireAt(p: THREE.Vector3, pad = 0) { for (const f of this.fires) if (Math.hypot(p.x - f.pos.x, p.z - f.pos.z) < f.r + pad && Math.abs(p.y - f.pos.y) < 2.2) return f; return null; }
  /** Defending bots nail a couple of doors shut near each site before the round starts. */
  private botFortify() {
    if (this.botBarred || this.phaseT > 6 || !this.bots.some((b) => b.alive && b.team !== this.attackTeam)) return; this.botBarred = true;
    const w = this.world; for (const s of w.data.sites) { const near = w.doors.map((d, i) => ({ i, d: Math.hypot(d.hinge.x - s.center.x, d.hinge.z - s.center.z) })).filter((x) => x.d < 9 && w.doors[x.i].bar === 0 && w.doors[x.i].target === 0 && !w.doors[x.i].broken).sort((a, b) => a.d - b.d); if (near[0]) w.barDoor(near[0].i); }
  }
  // ------------------------------------------------------------------ fire
  private fires: { pos: THREE.Vector3; r: number; until: number; owner: Combatant | null; boom: boolean; tick: number }[] = [];
  /** A bullet or blast reached something flammable. */
  ignite(i: number, by: Combatant | null) { const f = this.world.ignite(i); if (!f) return; this.fires.push({ pos: f.pos.clone(), r: f.r, until: this.time + f.dur, owner: by, boom: f.kind === 'tank', tick: 0 }); this.sound(f.pos, 30, by); }
  private igniteNear(p: THREE.Vector3, radius: number, by: Combatant | null) { const fu = this.world.data.fuel; for (let i = 0; i < fu.length; i++) if (!this.world.lit[i] && fu[i].pos.distanceTo(p) < radius) this.ignite(i, by); }
  private updateFires(dt: number) {
    for (const f of this.fires) {
      f.tick -= dt;
      if (f.tick <= 0) { f.tick = 0.25; for (const c of this.all) if (c.alive && Math.hypot(c.pos.x - f.pos.x, c.pos.z - f.pos.z) < f.r && Math.abs(c.pos.y - f.pos.y) < 2) this.hurt(c, 6, f.owner && f.owner !== c && !this.enemies(f.owner, c) ? null : f.owner, false, f.pos, 'fire'); }
      if (f.until <= this.time && f.boom) { // gas bottle: goes up after burning for a moment
        f.boom = false; this.out.push({ t: 'explode', p: v3(f.pos), kind: 'frag' }); this.sound(f.pos, 70, f.owner); this.world.blast(f.pos, 2.6);
        for (const c of this.all) { if (!c.alive) continue; const d = c.chest(_a).distanceTo(f.pos); if (d < 6.5 && (d < 1.2 || this.world.clear(_a, _b.copy(f.pos).setY(f.pos.y + 0.3)))) this.hurt(c, 170 * Math.pow(1 - d / 6.5, 1.4), f.owner, false, f.pos, 'fire'); }
        this.igniteNear(f.pos, 4, f.owner);
      }
    }
    if (this.fires.length) this.fires = this.fires.filter((f) => f.until > this.time || f.boom);
  }
  // ------------------------------------------------------------------ operator abilities
  private abilReady = new Map<number, number>(); private boost = new Map<number, number>(); private botAbilT = 0;
  cooldown(c: Combatant) { return Math.max(0, (this.abilReady.get(c.id) ?? 0) - this.time); }
  boosted(c: Combatant) { return (this.boost.get(c.id) ?? 0) > this.time; }
  /** Use the operator's special ability. Returns true if it went off. */
  ability(c: Combatant, origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    if (!c.alive || this.frozen || this.phase === 'over' || this.cooldown(c) > 0) return false;
    const id = c.op.id, mates = this.all.filter((o) => o.alive && o.team === c.team && o.pos.distanceTo(c.pos) < 7.5);
    switch (id) {
      case 'havoc': { const h = this.world.raycast(origin, dir, 4.5); if (!h) return false; this.world.blast(h.point, 2.4); this.out.push({ t: 'explode', p: v3(h.point), kind: 'breach' }); this.sound(h.point, 60, c);
        for (const o of this.all) if (o.alive && this.enemies(c, o) && o.pos.distanceTo(h.point) < 5) { if (o.isBot) { o.blindUntil = Math.max(o.blindUntil, this.time + 2.5); (o as Bot).onBlinded(); } this.hurt(o, 15, c, false, h.point, 'breach'); } break; }
      case 'swift': this.boost.set(c.id, this.time + 6); break;
      case 'cinder': { const g = c.gadgets.frag ?? 0; c.gadgets.frag = g + 3; const right = new THREE.Vector3(-dir.z, 0, dir.x).normalize(); for (const k of [-0.16, 0, 0.16]) this.throwNade(c, 'frag', origin, dir.clone().addScaledVector(right, k).normalize()); c.gadgets.frag = g; break; }
      case 'patch': for (const o of mates) { if (o === c) o.health = Math.min(100, o.health + 60); else o.health = Math.min(100, o.health + 40); } break;
      case 'bulwark': for (const o of mates) o.armour = Math.min(o.op.armour + 40, o.armour + 60); break;
      case 'shade': this.boost.set(c.id, this.time + 8); this.smokes.push({ pos: c.pos.clone().setY(c.pos.y + 1), until: this.time + 12, r: 4.4 }); this.out.push({ t: 'explode', p: v3(c.pos), kind: 'smoke' }); break;
      case 'keeper': { let n = 0; for (const o of this.all) if (o.alive && this.enemies(c, o) && o.pos.distanceTo(c.pos) < 22) { n++; this.out.push({ t: 'ping', team: c.team, by: c.id, p: [o.pos.x, o.pos.y + 1.9, o.pos.z], kind: 'enemy' }); for (const b of this.bots) if (b.alive && b.team === c.team) b.hear(o.pos, 0.6, o); } this.radio(c, n ? `Scan: ${n} hostile${n > 1 ? 's' : ''} close.` : 'Scan clear.', c.team); break; }
      case 'ironside': for (const o of mates) o.gadgets = { ...o.op.gadgets }; break;
      default: return false;
    }
    this.abilReady.set(c.id, this.time + c.op.ability.cooldown); this.shield.delete(c.id);
    this.out.push({ t: 'abil', id: c.id, op: id, p: v3(c.pos) });
    return true;
  }
  /** Bots use their abilities when it makes sense. */
  private botAbilities(dt: number) {
    this.botAbilT -= dt; if (this.botAbilT > 0) return; this.botAbilT = 1;
    for (const b of this.bots) {
      if (!b.alive || this.cooldown(b) > 0) continue; const id = b.op.id, hot = b.alert > 0.7;
      const go = id === 'patch' ? b.health < 55 : id === 'bulwark' ? b.armour < b.op.armour * 0.4 : id === 'keeper' || id === 'swift' ? hot && Math.random() < 0.12 : id === 'shade' ? b.health < 45 && hot : id === 'ironside' ? Object.values(b.gadgets).every((n) => !n) && Math.random() < 0.1 : false;
      if (go) this.ability(b, b.eye(_a).clone(), new THREE.Vector3(-Math.sin(b.yaw), 0, -Math.cos(b.yaw)));
    }
  }
  // ------------------------------------------------------------------ grenades
  /** Throw a grenade if they have one left. */
  throwNade(c: Combatant, kind: NadeKind, origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    if (!c.alive || (c.gadgets[kind] ?? 0) <= 0 || this.frozen) return false;
    c.gadgets[kind]!--; this.shield.delete(c.id);
    const speed = kind === 'breach' ? 6.5 : 15.5, vel = dir.clone().multiplyScalar(speed); vel.y += kind === 'breach' ? 1 : 2.4;
    const n: Nade = { id: this.nadeId++, kind, pos: origin.clone().addScaledVector(dir, 0.4), vel, fuse: kind === 'frag' ? 3.2 : kind === 'breach' ? 99 : 2.2, owner: c, stuck: false };
    this.nades.push(n); this.out.push({ t: 'nade', id: n.id, kind, p: v3(n.pos), v: v3(n.vel) });
    return true;
  }
  private updateNades(dt: number) {
    for (const n of this.nades) {
      n.fuse -= dt;
      if (!n.stuck) {
        n.vel.y -= 14 * dt; const step = n.vel.length() * dt; if (step > 1e-5) {
          _a.copy(n.vel).normalize(); const h = this.world.raycast(n.pos, _a, step + 0.06);
          if (h) {
            this.world.shootGlass(n.pos, _a, h.dist);
            n.pos.copy(h.point).addScaledVector(h.normal, 0.06);
            if (n.kind === 'breach') { n.stuck = true; n.fuse = 2.6; n.vel.set(0, 0, 0); }
            else { n.vel.reflect(h.normal).multiplyScalar(0.36); if (h.normal.y > 0.6) { n.vel.x *= 0.7; n.vel.z *= 0.7; if (n.vel.lengthSq() < 0.5) { n.stuck = true; n.vel.set(0, 0, 0); } } this.sound(n.pos, 9, null); }
            this.out.push({ t: 'nade', id: n.id, kind: n.kind, p: v3(n.pos), v: v3(n.vel) });
          } else n.pos.addScaledVector(n.vel, dt);
        }
        if (n.pos.y < -30) n.fuse = 0;
      }
      if (n.fuse <= 0) this.detonate(n);
    }
    this.nades = this.nades.filter((n) => n.fuse > 0);
    if (this.smokes.length && this.smokes[0].until < this.time) this.smokes.shift();
  }
  private detonate(n: Nade) {
    const p = n.pos; this.out.push({ t: 'nadeEnd', id: n.id }, { t: 'explode', p: v3(p), kind: n.kind });
    this.sound(p, n.kind === 'smoke' ? 16 : 70, n.owner);
    if (n.kind === 'smoke') { this.smokes.push({ pos: p.clone().setY(p.y + 1), until: this.time + 16, r: 4.4 }); return; }
    if (n.kind === 'flash') {
      for (const c of this.all) { if (!c.alive) continue; const d = c.eye(_a).distanceTo(p); if (d > 16 || !this.world.clear(_a, _b.copy(p).setY(p.y + 0.15))) continue; if (c.isBot) { c.blindUntil = Math.max(c.blindUntil, this.time + 3.4 * (1 - d / 18)); (c as Bot).onBlinded(); } }
      return;
    }
    const radius = n.kind === 'frag' ? 7.5 : 3.6, peak = n.kind === 'frag' ? 190 : 90;
    this.world.blast(p, n.kind === 'frag' ? 2.6 : 2.4); this.igniteNear(p, n.kind === 'frag' ? 3.2 : 2, n.owner);
    for (const c of this.all) {
      if (!c.alive) continue; if (c !== n.owner && !this.enemies(n.owner, c)) continue; // no team damage, but you can hurt yourself
      const d = c.chest(_a).distanceTo(p); if (d > radius) continue; if (!this.world.clear(_a, _b.copy(p).setY(p.y + 0.25)) && d > 1.2) continue;
      this.hurt(c, peak * Math.pow(1 - d / radius, 1.4), n.owner, false, p, n.kind === 'frag' ? 'frag' : 'breach');
    }
  }
  /** Does smoke block the view between two points? */
  smoked(a: THREE.Vector3, b: THREE.Vector3): boolean {
    for (const s of this.smokes) { _c.copy(b).sub(a); const len2 = _c.lengthSq(); if (len2 < 1e-6) continue; const t = THREE.MathUtils.clamp(_b.copy(s.pos).sub(a).dot(_c) / len2, 0, 1); if (_b.copy(a).addScaledVector(_c, t).distanceToSquared(s.pos) < s.r * s.r) return true; }
    return false;
  }

  // ------------------------------------------------------------------ sound, light, teamwork
  /** Something made a noise: let every bot within earshot know. */
  sound(pos: THREE.Vector3, radius: number, source: Combatant | null) { if (source && source.op.perk === 'quiet' && radius < 30) radius *= 0.55; if (source && this.boosted(source) && radius < 30) radius *= 0.15; for (const b of this.bots) { if (!b.alive || b === source) continue; const r = radius * b.D.hearing, d = b.pos.distanceTo(pos); if (d < r) b.hear(pos, 1 - d / r, source); } }
  footstep(b: Combatant, loud: number) { this.sound(b.pos, 3 + loud * 13, b); this.out.push({ t: 'step', id: b.id, loud }); }
  lightAt(p: THREE.Vector3) { return 0.45 + this.world.light(p) * 0.55; }
  share(b: Bot, e: Combatant) { if (!this.ffa()) this.contacts[b.team] = { pos: e.pos.clone(), time: this.time }; }
  sharedContact(b: Bot) { return this.ffa() ? null : this.contacts[b.team]; }
  clearContact(b: Bot) { if (!this.ffa()) this.contacts[b.team] = null; }
  callout(b: Bot, e: Combatant) { if (this.ffa()) return; const mates = this.humans.filter((h) => h.team === b.team); const ref = mates[0]?.pos ?? b.pos; this.radio(b, `Contact ${compass(e.pos.x - ref.x, e.pos.z - ref.z)}${e.pos.y > ref.y + 1.5 ? ', up high' : e.pos.y < ref.y - 1.5 ? ', below' : ''}!`); }
  radio(b: Combatant | null, text: string, team = b ? b.team : 0) { if (this.ffa()) return; this.out.push({ t: 'radio', team, name: b ? b.name : 'COMMAND', text }); }
  /** Player placed a marker for the team; bots treat it as a reported contact. */
  ping(c: Combatant, p: THREE.Vector3, kind: string) { this.out.push({ t: 'ping', team: c.team, by: c.id, p: v3(p), kind }); if (!this.ffa() && kind === 'enemy') this.contacts[c.team] = { pos: p.clone(), time: this.time }; }
  coverTaken(b: Bot, p: THREE.Vector3) { for (const o of this.bots) if (o !== b && o.alive && o.team === b.team && o.coverPos && o.coverPos.distanceToSquared(p) < 1.6) return true; return false; }

  // ------------------------------------------------------------------ objectives
  private spot(around: THREE.Vector3, r: number, out = new THREE.Vector3()) { const nav = this.world.nav; for (let i = 0; i < 6; i++) { out.set(around.x + (Math.random() - 0.5) * 2 * r, around.y, around.z + (Math.random() - 0.5) * 2 * r); const id = nav.nearest(out, 3); if (id >= 0) return nav.pos(id, out); } return out.copy(around); }
  objectiveFor(b: Bot): Objective | null {
    const lv = this.world.data, mode = this.cfg.mode;
    if (mode === 'ffa') { let r = this.roam.get(b.id); if (!r || r.distanceTo(b.pos) < 2) { r = this.spot(lv.spawns.ffa[Math.floor(Math.random() * lv.spawns.ffa.length)], 3); this.roam.set(b.id, r); } return { pos: r, hold: false }; }
    if (mode === 'tdm') {
      if (this.time - this.pushT > 22) { this.pushT = this.time; const pts = [...lv.sites.map((s) => s.center), ...lv.spawns.ffa]; for (const t of [0, 1]) this.pushPoint[t].copy(pts[Math.floor(Math.random() * pts.length)]); this.roam.clear(); }
      let r = this.roam.get(b.id); if (!r || r.distanceTo(b.pos) < 1.5) { r = this.spot(this.pushPoint[b.team], b.personality === 'sniper' ? 7 : 3.5); this.roam.set(b.id, r); }
      return { pos: r, hold: b.personality !== 'rusher', look: this.pushPoint[1 - b.team] };
    }
    const bomb = this.bomb, site = lv.sites[this.attackSite], attacking = b.team === this.attackTeam;
    if (bomb.planted) {
      if (!attacking) { let near: Bot | null = null, nd = 1e9; for (const o of this.bots) if (o.alive && o.team === b.team) { const dd = o.pos.distanceTo(bomb.pos); if (dd < nd) { nd = dd; near = o; } } const humanOnIt = bomb.action === 'defuse' && bomb.by && !bomb.by.isBot; if (near === b && !humanOnIt) return { pos: bomb.pos, hold: false, action: 'defuse' }; return { pos: this.guardSpot(b, bomb.pos, 3), hold: false, look: bomb.pos }; }
      return { pos: this.guardSpot(b, bomb.pos, 5), hold: true, look: bomb.pos };
    }
    if (attacking) {
      let planter: Bot | null = null, nd = 1e9; for (const o of this.bots) if (o.alive && o.team === b.team) { const dd = o.pos.distanceTo(site.center) + (o.personality === 'sniper' ? 12 : 0); if (dd < nd) { nd = dd; planter = o; } }
      const dS = b.pos.distanceTo(site.center);
      if (planter === b) return { pos: this.guardSpot(b, site.center, 1.2), hold: false, action: dS < 3.2 ? 'plant' : undefined, quiet: dS < 16 && dS > 3.2 };
      return { pos: this.guardSpot(b, site.center, 4.5), hold: dS < 6, look: site.center, quiet: dS < 16 };
    }
    const mySite = lv.sites[b.id % lv.sites.length];
    if (b.personality === 'rusher') { let r = this.roam.get(b.id); if (!r || r.distanceTo(b.pos) < 1.5) { r = this.spot(lv.sites[Math.floor(Math.random() * lv.sites.length)].center, 5); this.roam.set(b.id, r); } return { pos: r, hold: false, quiet: true, leash: 20 }; }
    return { pos: this.guardSpot(b, mySite.center, 3), hold: true, look: lv.spawns.t0[0], leash: 11 };
  }
  private guardSpot(b: Bot, around: THREE.Vector3, r: number) { const k = b.id; let g = this.guard.get(k); if (!g || g.distanceTo(around) > r * 1.8 + 1) { g = this.spot(around, r); this.guard.set(k, g); } return g; }
  /** Called while someone is busy planting or defusing. */
  interact(c: Combatant, action: 'plant' | 'defuse') {
    const b = this.bomb; if (this.phase === 'over' || this.phase === 'prep' || !c.alive) return;
    if (action === 'plant' && (b.planted || c.team !== this.attackTeam || !this.inSite(c.pos))) return; if (action === 'defuse' && (!b.planted || c.team === this.attackTeam || c.pos.distanceTo(b.pos) > 1.9)) return;
    if (b.by && b.by !== c && this.time - b.lastT < 0.3) return;
    if (b.by !== c || b.action !== action) { b.by = c; b.action = action; b.progress = 0; }
    b.lastT = this.time;
  }
  inSite(p: THREE.Vector3) { for (const s of this.world.data.sites) if (p.x > s.min.x - 0.3 && p.x < s.max.x + 0.3 && p.z > s.min.z - 0.3 && p.z < s.max.z + 0.3 && Math.abs(p.y - s.min.y) < 1.2) return true; return false; }
  spectateTarget(team: number): Combatant | null { for (const b of this.all) if (b.alive && b.team === team) return b; return null; }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    this.time += dt; const mode = this.cfg.mode;
    if (this.ended) return;
    this.world.update(dt); this.updateNades(dt);
    for (const b of this.bots) if (!this.held(b)) b.update(dt, false); if (!this.frozen) this.botAbilities(dt); else if (this.phase === 'prep') this.botFortify();
    this.updateFires(dt);
    // field medic perk: slowly recover to 60
    for (const c of this.all) if (c.alive && c.op.perk === 'regen' && c.health < 60 && this.time - c.lastHurt > 5) c.health = Math.min(60, c.health + dt * 4);
    if (mode !== 'bomb') {
      this.clock -= dt; const used: THREE.Vector3[] = [];
      for (const c of this.all) if (!c.alive && c.respawnT > 0) { c.respawnT -= dt; if (c.respawnT <= 0) this.spawn(c, used); }
      const top = this.ffa() ? Math.max(0, ...this.all.map((c) => c.kills)) : Math.max(...this.teamScore);
      if (top >= this.limit || this.clock <= 0) this.finish();
      return;
    }
    const b = this.bomb; this.phaseT -= dt;
    if (this.phase === 'prep') { if (this.phaseT <= 0) { this.phase = 'live'; this.frozen = false; this.radio(null, 'Move in. Plant at either site.', this.attackTeam); this.radio(null, 'Hold the sites. They are coming.', 1 - this.attackTeam); } return; }
    if (this.phase === 'over') { if (this.phaseT <= 0) { if (Math.max(...this.teamScore) >= this.wins) this.finish(); else this.startRound(); } return; }
    if (b.by && this.time - b.lastT < 0.25 && b.by.alive) {
      b.progress += dt / ((b.action === 'plant' ? PLANT_TIME : DEFUSE_TIME) * (b.by.op.perk === 'fastplant' ? 0.7 : 1));
      if (b.progress >= 1) {
        b.by.score += 150;
        if (b.action === 'plant') { b.planted = true; b.pos.copy(b.by.pos); b.timer = FUSE; this.phase = 'planted'; this.guard.clear(); this.out.push({ t: 'banner', k: 'planted' }); this.radio(null, 'Bomb is down. Protect it!', this.attackTeam); this.radio(null, 'Bomb planted! Get to it and defuse!', 1 - this.attackTeam); }
        else { this.out.push({ t: 'banner', k: 'defused' }); this.endRound(1 - this.attackTeam, 'BOMB DEFUSED'); }
        b.progress = 0; b.by = null; b.action = '';
      }
    } else if (b.by) { b.by = null; b.progress = 0; b.action = ''; }
    if (b.planted && this.phase === 'planted') {
      b.timer -= dt; b.beepT -= dt;
      if (b.beepT <= 0) { b.beepT = b.timer < 5 ? 0.12 : b.timer < 12 ? 0.3 : 0.9; this.out.push({ t: 'beep', p: v3(b.pos) }); }
      if (b.timer <= 0) { this.out.push({ t: 'explode', p: v3(b.pos), kind: 'frag' }, { t: 'banner', k: 'detonated' }); this.world.blast(b.pos, 5); for (const c of this.all) if (c.alive && c.pos.distanceTo(b.pos) < 8) this.hurt(c, 300 * (1 - c.pos.distanceTo(b.pos) / 9), null, false, b.pos, 'bomb'); this.endRound(this.attackTeam, 'BOMB DETONATED'); return; }
      if (this.aliveCount(1 - this.attackTeam) === 0) this.endRound(this.attackTeam, 'DEFENDERS ELIMINATED');
    } else if (this.phase === 'live') {
      this.clock -= dt;
      if (this.aliveCount(this.attackTeam) === 0) this.endRound(1 - this.attackTeam, 'ATTACKERS ELIMINATED');
      else if (this.aliveCount(1 - this.attackTeam) === 0) this.endRound(this.attackTeam, 'DEFENDERS ELIMINATED');
      else if (this.clock <= 0) this.endRound(1 - this.attackTeam, 'TIME EXPIRED');
    }
  }
  private finish() {
    const ffa = this.ffa(), sorted = [...this.all].sort((a, b) => b.score - a.score || b.kills - a.kills);
    const winTeam = ffa ? -1 : this.teamScore[0] === this.teamScore[1] ? -1 : this.teamScore[0] > this.teamScore[1] ? 0 : 1;
    this.ended = { title: '', winTeam, ffaWinner: ffa && sorted[0] ? sorted[0].id : -1, sub: ffa ? `${sorted[0]?.name ?? ''} WINS WITH ${sorted[0]?.kills ?? 0} KILLS` : `${TEAM_NAMES[0]} ${this.teamScore[0]}  —  ${this.teamScore[1]} ${TEAM_NAMES[1]}`,
      rows: sorted.map((c) => ({ id: c.id, name: c.name, team: c.team, k: c.kills, d: c.deaths, a: c.assists, score: c.score })), mvp: sorted[0]?.name ?? '' };
  }
  /** Everything a screen needs to draw the match right now. */
  state(): MatchState {
    const b = this.bomb, actors: ActorState[] = [];
    for (const c of this.all) actors.push({ id: c.id, name: c.name, team: c.team, bot: c.isBot, alive: c.alive, op: c.op.id, weapon: c.weaponId, x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw, pitch: c.pitch, crouch: c.crouch, lean: c.lean, speed: c.speed,
      alert: c.isBot ? (c as Bot).alert : 1, hp: c.health, armour: c.armour, k: c.kills, d: c.deaths, a: c.assists, score: c.score, ping: c.ping, light: c.lightOn, prot: this.isProtected(c), cd: Math.ceil(this.cooldown(c)), boost: this.boosted(c) });
    return { time: this.time, mode: this.cfg.mode, clock: this.clock, limit: this.limit, teamScore: [this.teamScore[0], this.teamScore[1]], phase: this.phase, phaseT: this.phaseT, round: this.round, attackTeam: this.attackTeam, wins: this.wins, frozen: this.frozen,
      bomb: { planted: b.planted, p: v3(b.pos), timer: b.timer, progress: b.progress, action: b.action, by: b.by ? b.by.id : -1 }, actors, ended: this.ended };
  }
}
export { WEAPONS };
