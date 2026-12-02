// A match against bots: teams, spawning, shooting and damage, scoring, rounds and the bomb objective.
import * as THREE from 'three';
import type { WeaponDef } from '../../../shared/weapons';
import { WEAPONS } from '../../../shared/weapons';
import type { Level } from '../world/level';
import type { Fx } from './fx';
import type { AudioEngine } from '../core/audio';
import type { Hud } from '../ui/hud';
import type { Player } from './player';
import { Bot, type Objective } from '../ai/bot';
import { CALLSIGNS, TEAM_NAMES, type Combatant, type MatchConfig, type Personality } from '../ai/types';
import { raySegment } from './operator';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const PERSONALITIES: Personality[] = ['anchor', 'rusher', 'anchor', 'sniper', 'rusher'];
const PLANT_TIME = 4.5, DEFUSE_TIME = 5.5, FUSE = 40, ROUND_TIME = 150, WINS = 4;
const fmt = (t: number) => { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const compass = (dx: number, dz: number) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360) / 45) % 8];

class PlayerCombatant implements Combatant {
  id = 0; name = 'YOU'; team = 0; isPlayer = true; kills = 0; deaths = 0; score = 0; headshots = 0; damage = 0; weaponId = 'ar'; lightOn = false; respawnT = 0; dead = false;
  constructor(public p: Player) {}
  get alive() { return !this.dead && this.p.health > 0; }
  get pos() { return this.p.pos; } get health() { return this.p.health; } set health(v: number) { this.p.health = v; } get armour() { return this.p.armour; } set armour(v: number) { this.p.armour = v; }
  get crouch() { return this.p.crouch; } get speed() { return this.p.speed2d; }
  eye(out: THREE.Vector3) { return out.copy(this.p.eye); } chest(out: THREE.Vector3) { return out.set(this.p.pos.x, this.p.pos.y + this.p.height * 0.68, this.p.pos.z); }
}
export interface MatchDeps { level: Level; fx: Fx; audio: AudioEngine; hud: Hud; player: Player; scene: THREE.Scene; camera: THREE.PerspectiveCamera; onPlayerSpawn: () => void; onPlayerDeath: (killer: Combatant | null) => void }
export interface MatchHud { label: string; clock: string; left: string; right: string; pipsA: boolean[] | null; pipsB: boolean[] | null; markers: { pos: THREE.Vector3; label: string }[]; progress: { label: string; value: number } | null; prompt: string; sub: string }
export interface MatchResult { title: string; sub: string; win: boolean; rows: { name: string; team: number; k: number; d: number; score: number; me: boolean }[]; mvp: string }

export class Match {
  time = 0; all: Combatant[] = []; bots: Bot[] = []; me: PlayerCombatant;
  teamScore = [0, 0]; frozen = false; ended: MatchResult | null = null;
  private contacts: ({ pos: THREE.Vector3; time: number } | null)[] = [null, null];
  /** Brief protection after (re)spawning: can't be hurt or targeted until it runs out or they shoot. */
  private shield = new Map<number, number>();
  isProtected(c: Combatant) { return (this.shield.get(c.id) ?? 0) > this.time; }
  private clock = 0; private limit = 20;
  // bomb mode
  round = 0; private phase: 'prep' | 'live' | 'planted' | 'over' = 'live'; private phaseT = 0; attackTeam = 0; private attackSite = 0;
  bomb = { planted: false, pos: new THREE.Vector3(), timer: 0, progress: 0, action: '' as '' | 'plant' | 'defuse', lastT: -9, by: null as Combatant | null, beepT: 0 };
  private pushPoint: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()]; private pushT = -99; private roam = new Map<number, THREE.Vector3>(); private guard = new Map<number, THREE.Vector3>();

  constructor(public cfg: MatchConfig, private d: MatchDeps) {
    this.me = new PlayerCombatant(d.player); this.all.push(this.me);
    const n = cfg.teamSize, ffa = cfg.mode === 'ffa', names = [...CALLSIGNS].sort(() => Math.random() - 0.5); let id = 1;
    const add = (team: number, i: number) => {
      const b = new Bot(id, names[(id - 1) % names.length], ffa ? id : team, PERSONALITIES[(i + team * 2) % PERSONALITIES.length], cfg.difficulty, d.level, this, i); id++;
      this.bots.push(b); this.all.push(b); d.scene.add(b.op.root);
      if (!ffa && team === 0) b.op.addMarker(0x3d9bff);
    };
    if (ffa) for (let i = 0; i < n * 2 - 1; i++) add(i % 2, i); else { for (let i = 0; i < n - 1; i++) add(0, i); for (let i = 0; i < n; i++) add(1, i); }
    this.limit = ffa ? 15 : n >= 4 ? 30 : n >= 2 ? 20 : 10; this.clock = cfg.mode === 'bomb' ? ROUND_TIME : 480;
    if (cfg.mode === 'bomb') this.startRound(); else { this.spawnAll(); }
  }
  dispose() { for (const b of this.bots) { this.d.scene.remove(b.op.root); b.op.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); } }
  enemies(a: Combatant, b: Combatant) { return a !== b && a.team !== b.team; }
  byId(id: number) { return this.all[id] ?? null; }

  // ------------------------------------------------------------------ spawning
  private spawnList(c: Combatant) {
    const s = this.d.level.data.spawns;
    if (this.cfg.mode === 'ffa') return s.ffa;
    if (this.cfg.mode === 'bomb') return c.team === this.attackTeam ? s.t0 : s.def;
    return c.team === 0 ? s.t0 : s.t1;
  }
  private spawnPoint(c: Combatant, used: THREE.Vector3[]) {
    const list = this.spawnList(c); let best = list[0], bs = -1e9;
    for (const p of list) {
      let near = 1e9; for (const o of this.all) if (o.alive && o !== c && this.enemies(c, o)) near = Math.min(near, o.pos.distanceTo(p));
      let score = Math.min(near, 30) + Math.random() * 4; for (const u of used) if (u.distanceToSquared(p) < 1) score -= 100;
      const head = _b.set(p.x, p.y + 1.5, p.z); for (const o of this.all) if (o.alive && o !== c && this.enemies(c, o) && o.pos.distanceTo(p) < 45 && this.d.level.clear(head, o.eye(_a))) { score -= 18; break; } // never appear in an enemy's sights
      if (score > bs) { bs = score; best = p; }
    }
    used.push(best); return best;
  }
  private spawn(c: Combatant, used: THREE.Vector3[]) {
    const p = this.spawnPoint(c, used), face = this.cfg.mode === 'bomb' ? this.d.level.data.sites[this.attackSite].center : _a.set(2, 0, -2);
    this.shield.set(c.id, this.time + (this.cfg.mode === 'bomb' ? 0 : 3.5));
    if (c.isPlayer) { this.me.dead = false; this.d.player.spawn(p, Math.atan2(-(face.x - p.x), -(face.z - p.z))); this.d.onPlayerSpawn(); }
    else (c as Bot).spawn(p, face);
  }
  private spawnAll() { const used: THREE.Vector3[] = []; for (const c of this.all) c.respawnT = 0; for (const c of this.all) this.spawn(c, used); this.contacts = [null, null]; }

  // ------------------------------------------------------------------ rounds (bomb)
  private startRound() {
    this.round++; if (this.round === 4) { this.attackTeam = 1; }
    const b = this.bomb; b.planted = false; b.progress = 0; b.action = ''; b.by = null;
    this.attackSite = Math.random() < 0.5 ? 0 : 1; this.guard.clear(); this.roam.clear();
    this.spawnAll(); this.phase = 'prep'; this.phaseT = 4; this.clock = ROUND_TIME; this.frozen = true;
    const attacking = this.attackTeam === this.me.team;
    this.d.hud.banner(`ROUND <b>${this.round}</b>`, (this.round === 4 ? 'SIDES SWAPPED  ·  ' : '') + (attacking ? 'ATTACK  ·  PLANT THE BOMB AT A OR B' : 'DEFEND  ·  STOP THE BOMB BEING PLANTED'), 3800);
    this.d.audio.ui('start');
  }
  private endRound(winner: number, why: string) {
    if (this.phase === 'over') return;
    this.phase = 'over'; this.phaseT = 5; this.teamScore[winner]++;
    const won = winner === this.me.team; this.d.hud.banner(won ? 'ROUND <b>WON</b>' : 'ROUND <b>LOST</b>', why, 4500); this.d.audio.ui(won ? 'complete' : 'back');
  }
  private aliveCount(team: number) { let n = 0; for (const c of this.all) if (c.team === team && c.alive) n++; return n; }

  // ------------------------------------------------------------------ shooting + damage
  /** Fire one or more bullets. Handles walls, penetration, hits, effects and sound. */
  shoot(shooter: Combatant, origin: THREE.Vector3, dirs: THREE.Vector3[], def: WeaponDef, muzzle: THREE.Vector3, suppressed: boolean) {
    const { level, fx, audio, hud } = this.d, isMe = shooter.isPlayer; this.shield.delete(shooter.id);
    this.sound(origin, suppressed ? 14 : 60, shooter);
    if (!isMe) { const cam = this.d.camera.position; if (cam.distanceTo(muzzle) < 90) audio.gunshot(def.cls, suppressed, muzzle, !level.clear(cam, muzzle)); fx.muzzle(muzzle, 0.7); }
    dirs.forEach((dir, i) => {
      let o = origin.clone(), travelled = 0, power = 1, first: THREE.Vector3 | null = null;
      for (let pass = 0; pass < 3; pass++) {
        const wall = level.raycast(o, dir, 300), max = wall ? wall.dist : 300; level.shootGlass(o, dir, max);
        let hit: Combatant | null = null, hd = max, part = 'body';
        for (const c of this.all) {
          if (!c.alive || c === shooter || !this.enemies(shooter, c)) continue;
          const r = c.isPlayer ? this.rayPlayer(o, dir, hd) : (c as Bot).op.raycast(o, dir, hd);
          if (r && r.dist < hd) { hd = r.dist; hit = c; part = r.part; }
        }
        if (hit) {
          const pt = o.clone().addScaledVector(dir, hd); first ??= pt; const dist = travelled + hd;
          const fall = dist <= def.falloffStart ? 1 : dist >= def.falloffEnd ? def.minDamageMult : 1 - (1 - def.minDamageMult) * (dist - def.falloffStart) / (def.falloffEnd - def.falloffStart);
          const head = part === 'head', dmg = def.damage * fall * power * (head ? def.headMult : part === 'legs' ? 0.75 : 1) * (suppressed ? 0.92 : 1);
          fx.blood(pt, dir); this.hurt(hit, dmg, shooter, head, origin, def.id);
          if (isMe) { hud.hitmarker(head); audio.hitmarker(head); }
          break;
        }
        if (!wall) { first ??= o.clone().addScaledVector(dir, 200); break; }
        first ??= wall.point; fx.impact(wall.point, wall.normal, wall.surf, true, i < 2 && pass === 0);
        // thin walls can be shot through
        const inner = level.raycast(_a.copy(wall.point).addScaledVector(dir, 0.02), dir, 1.2);
        const limit = 0.3 * def.penetration * (wall.surf === 'wood' ? 1.7 : wall.surf === 'metal' ? 0.55 : wall.surf === 'rubber' ? 1 : 0.5);
        if (!inner || !inner.back || inner.dist + 0.02 > limit) break;
        travelled += wall.dist + inner.dist + 0.03; power *= Math.max(0.3, 0.8 - (inner.dist + 0.02) * 1.5);
        o = inner.point.clone().addScaledVector(dir, 0.01); fx.impact(inner.point, dir, wall.surf, true, false);
      }
      if (first && !suppressed && (dirs.length === 1 || i % 2 === 0)) fx.tracer(muzzle, first);
    });
  }
  private rayPlayer(o: THREE.Vector3, d: THREE.Vector3, max: number): { dist: number; part: 'head' | 'body' | 'legs' } | null {
    const p = this.d.player, e = p.eye;
    let t = raySegment(o, d, e.x, e.y, e.z, e.x, e.y, e.z, 0.13); if (t >= 0 && t <= max) return { dist: t, part: 'head' };
    t = raySegment(o, d, p.pos.x, p.pos.y + p.height * 0.48, p.pos.z, e.x, e.y - 0.26, e.z, 0.24); if (t >= 0 && t <= max) return { dist: t, part: 'body' };
    t = raySegment(o, d, p.pos.x, p.pos.y + 0.15, p.pos.z, p.pos.x, p.pos.y + p.height * 0.46, p.pos.z, 0.2); if (t >= 0 && t <= max) return { dist: t, part: 'legs' };
    return null;
  }
  /** Apply damage to anyone, from anyone. */
  hurt(victim: Combatant, amount: number, attacker: Combatant | null, head: boolean, from: THREE.Vector3 | null, weaponId: string) {
    if (!victim.alive || this.phase === 'over' && this.cfg.mode === 'bomb' || this.isProtected(victim)) return;
    let dead: boolean;
    if (victim.isPlayer) { const p = this.d.player, before = p.health; p.takeDamage(amount, from); amount = before - p.health; dead = p.health <= 0; }
    else { const b = victim as Bot, before = b.health; dead = b.takeDamage(amount); amount = before - b.health; b.onDamaged(attacker, from, amount); }
    if (attacker) attacker.damage += amount;
    if (dead) this.kill(victim, attacker, head, from, weaponId);
  }
  private kill(victim: Combatant, attacker: Combatant | null, head: boolean, from: THREE.Vector3 | null, weaponId: string) {
    victim.deaths++; const { hud, audio } = this.d, ffa = this.cfg.mode === 'ffa';
    if (attacker && attacker !== victim) { attacker.kills++; attacker.score += 100 + (head ? 25 : 0); if (head) attacker.headshots++; if (this.cfg.mode === 'tdm') this.teamScore[attacker.team]++; }
    hud.feed(attacker ? attacker.name : '', weaponId, victim.name, head, attacker ? (ffa ? attacker.isPlayer : attacker.team === this.me.team) : false, victim.isPlayer || (!ffa && victim.team === this.me.team));
    if (attacker?.isPlayer) audio.kill();
    if (victim.isPlayer) { this.me.dead = true; this.d.onPlayerDeath(attacker); }
    else { const b = victim as Bot; b.op.die(from ? _a.copy(b.pos).sub(from) : _a.set(0, 0, 1)); if (!ffa && victim.team === this.me.team && this.cfg.mode !== 'tdm') this.radio(null, `${victim.name} is down!`); }
    if (this.cfg.mode !== 'bomb') victim.respawnT = this.cfg.mode === 'ffa' ? 3 : 4.5;
    if (this.bomb.by === victim) { this.bomb.progress = 0; this.bomb.by = null; }
  }

  // ------------------------------------------------------------------ sound, light, teamwork
  /** Something made a noise: let every bot within earshot know. */
  sound(pos: THREE.Vector3, radius: number, source: Combatant | null) { for (const b of this.bots) { if (!b.alive || b === source) continue; const r = radius * b.D.hearing, d = b.pos.distanceTo(pos); if (d < r) b.hear(pos, 1 - d / r, source); } }
  footstep(b: Bot, loud: number) {
    this.sound(b.pos, 3 + loud * 13, b);
    const cam = this.d.camera.position, d = cam.distanceTo(b.pos); if (d < 26) this.d.audio.footstep(b.pos.y > 1 ? 'metal' : 'concrete', loud * 1.5, b.pos, !this.d.level.clear(cam, b.chest(_a)));
  }
  /** How well lit a spot is (1 = daylight, lower in dark rooms). */
  lightAt(p: THREE.Vector3) { return 0.45 + this.d.level.light(p) * 0.55; }
  share(b: Bot, e: Combatant) { if (this.cfg.mode !== 'ffa') this.contacts[b.team] = { pos: e.pos.clone(), time: this.time }; }
  sharedContact(b: Bot) { return this.cfg.mode === 'ffa' ? null : this.contacts[b.team]; }
  clearContact(b: Bot) { if (this.cfg.mode !== 'ffa') this.contacts[b.team] = null; }
  callout(b: Bot, e: Combatant) { if (b.team === this.me.team && this.cfg.mode !== 'ffa') this.radio(b, `Contact ${compass(e.pos.x - this.me.pos.x, e.pos.z - this.me.pos.z)}${e.pos.y > this.me.pos.y + 1.5 ? ', up high' : ''}!`); }
  radio(b: Combatant | null, text: string) { if (this.cfg.mode === 'ffa' || (b && b.team !== this.me.team)) return; this.d.hud.radio(b ? b.name : 'COMMAND', text); this.d.audio.radio(); }
  coverTaken(b: Bot, p: THREE.Vector3) { for (const o of this.bots) if (o !== b && o.alive && o.team === b.team && o.coverPos && o.coverPos.distanceToSquared(p) < 1.6) return true; return false; }

  // ------------------------------------------------------------------ objectives
  private spot(around: THREE.Vector3, r: number, out = new THREE.Vector3()) { const nav = this.d.level.nav; for (let i = 0; i < 6; i++) { out.set(around.x + (Math.random() - 0.5) * 2 * r, around.y, around.z + (Math.random() - 0.5) * 2 * r); const id = nav.nearest(out, 3); if (id >= 0) return nav.pos(id, out); } return out.copy(around); }
  objectiveFor(b: Bot): Objective | null {
    const lv = this.d.level.data, mode = this.cfg.mode;
    if (mode === 'ffa') { let r = this.roam.get(b.id); if (!r || r.distanceTo(b.pos) < 2) { r = this.spot(lv.spawns.ffa[Math.floor(Math.random() * lv.spawns.ffa.length)], 3); this.roam.set(b.id, r); } return { pos: r, hold: false }; }
    if (mode === 'tdm') {
      if (this.time - this.pushT > 22) { this.pushT = this.time; const pts = [...lv.sites.map((s) => s.center), ...lv.spawns.ffa]; for (const t of [0, 1]) this.pushPoint[t].copy(pts[Math.floor(Math.random() * pts.length)]); this.roam.clear(); }
      let r = this.roam.get(b.id); if (!r || r.distanceTo(b.pos) < 1.5) { r = this.spot(this.pushPoint[b.team], b.personality === 'sniper' ? 7 : 3.5); this.roam.set(b.id, r); }
      return { pos: r, hold: b.personality !== 'rusher', look: this.pushPoint[1 - b.team] };
    }
    // bomb
    const bomb = this.bomb, site = lv.sites[this.attackSite], attacking = b.team === this.attackTeam;
    if (bomb.planted) {
      if (!attacking) { let near: Bot | null = null, nd = 1e9; for (const o of this.bots) if (o.alive && o.team === b.team) { const dd = o.pos.distanceTo(bomb.pos); if (dd < nd) { nd = dd; near = o; } } if (near === b && !(this.me.alive && this.me.team === b.team && this.me.pos.distanceTo(bomb.pos) < 1.6 && bomb.action === 'defuse')) return { pos: bomb.pos, hold: false, action: 'defuse' }; return { pos: this.guardSpot(b, bomb.pos, 3), hold: false, look: bomb.pos }; }
      return { pos: this.guardSpot(b, bomb.pos, 5), hold: true, look: bomb.pos };
    }
    if (attacking) {
      let planter: Bot | null = null, nd = 1e9; for (const o of this.bots) if (o.alive && o.team === b.team) { const dd = o.pos.distanceTo(site.center) + (o.personality === 'sniper' ? 12 : 0); if (dd < nd) { nd = dd; planter = o; } }
      if (planter === b) return { pos: this.guardSpot(b, site.center, 1.2), hold: false, action: b.pos.distanceTo(site.center) < 3.2 ? 'plant' : undefined, quiet: b.pos.distanceTo(site.center) < 16 && b.pos.distanceTo(site.center) > 3.2 };
      return { pos: this.guardSpot(b, site.center, 4.5), hold: b.pos.distanceTo(site.center) < 6, look: site.center, quiet: b.pos.distanceTo(site.center) < 16 };
    }
    // defenders: anchors split between the two sites, rushers roam between them
    const mySite = lv.sites[b.id % lv.sites.length];
    if (b.personality === 'rusher') { let r = this.roam.get(b.id); if (!r || r.distanceTo(b.pos) < 1.5) { r = this.spot(lv.sites[Math.floor(Math.random() * lv.sites.length)].center, 5); this.roam.set(b.id, r); } return { pos: r, hold: false, quiet: true, leash: 20 }; }
    return { pos: this.guardSpot(b, mySite.center, 3), hold: true, look: lv.spawns.t0[0], leash: 11 };
  }
  private guardSpot(b: Bot, around: THREE.Vector3, r: number) { const k = b.id; let g = this.guard.get(k); if (!g || g.distanceTo(around) > r * 1.8 + 1) { g = this.spot(around, r); this.guard.set(k, g); } return g; }
  /** Called while someone is busy planting or defusing. */
  interact(c: Combatant, action: 'plant' | 'defuse') {
    const b = this.bomb; if (this.phase === 'over' || this.phase === 'prep') return;
    if (action === 'plant' && (b.planted || c.team !== this.attackTeam)) return; if (action === 'defuse' && (!b.planted || c.team === this.attackTeam || c.pos.distanceTo(b.pos) > 1.8)) return;
    if (b.by && b.by !== c && this.time - b.lastT < 0.3) return;
    if (b.by !== c || b.action !== action) { b.by = c; b.action = action; b.progress = 0; }
    b.lastT = this.time;
  }
  /** What the player could do right now with the interact key. */
  playerAction(): 'plant' | 'defuse' | null {
    if (this.cfg.mode !== 'bomb' || !this.me.alive || (this.phase !== 'live' && this.phase !== 'planted')) return null;
    const p = this.me.pos, b = this.bomb;
    if (!b.planted && this.me.team === this.attackTeam) { for (const s of this.d.level.data.sites) if (p.x > s.min.x && p.x < s.max.x && p.z > s.min.z && p.z < s.max.z && Math.abs(p.y - s.min.y) < 1.2) return 'plant'; }
    if (b.planted && this.me.team !== this.attackTeam && p.distanceTo(b.pos) < 1.8) return 'defuse';
    return null;
  }
  spectateTarget(): Bot | null { for (const b of this.bots) if (b.alive && b.team === this.me.team) return b; return null; }

  // ------------------------------------------------------------------ update
  update(dt: number) {
    this.time += dt; const mode = this.cfg.mode, cam = this.d.camera.position, { hud, audio } = this.d;
    if (this.ended) { for (const b of this.bots) b.op.update(dt, { speed: 0, crouch: 0, aimPitch: 0, lean: 0, alert: 0, moving: false }); return; }
    if (!this.frozen) for (const b of this.bots) b.update(dt, b.pos.distanceToSquared(cam) > 900);
    else for (const b of this.bots) { b.op.root.position.copy(b.pos); b.op.root.rotation.y = b.yaw; b.op.update(dt, { speed: 0, crouch: 0, aimPitch: 0, lean: 0, alert: 0.3, moving: false }); }
    // keep the player from walking through bots
    if (this.me.alive) for (const b of this.bots) { if (!b.alive) continue; const dx = this.me.pos.x - b.pos.x, dz = this.me.pos.z - b.pos.z, d2 = dx * dx + dz * dz; if (d2 < 0.3 && d2 > 1e-4 && Math.abs(b.pos.y - this.me.pos.y) < 1.4) { const d = Math.sqrt(d2), push = (0.55 - d); this.me.pos.x += dx / d * push; this.me.pos.z += dz / d * push; } }
    if (mode !== 'bomb') {
      this.clock -= dt; const used: THREE.Vector3[] = [];
      for (const c of this.all) if (!c.alive && c.respawnT > 0) { c.respawnT -= dt; if (c.respawnT <= 0) this.spawn(c, used); }
      const top = mode === 'ffa' ? Math.max(...this.all.map((c) => c.kills)) : Math.max(...this.teamScore);
      if (top >= this.limit || this.clock <= 0) this.finish();
      return;
    }
    // ---- bomb rounds
    const b = this.bomb; this.phaseT -= dt;
    if (this.phase === 'prep') { if (this.phaseT <= 0) { this.phase = 'live'; this.frozen = false; this.radio(null, this.attackTeam === this.me.team ? 'Move in. Plant at either site.' : 'Hold the sites. They are coming.'); } return; }
    if (this.phase === 'over') { if (this.phaseT <= 0) { if (Math.max(...this.teamScore) >= WINS) this.finish(); else this.startRound(); } return; }
    // plant / defuse progress
    if (b.by && this.time - b.lastT < 0.25 && b.by.alive) {
      b.progress += dt / (b.action === 'plant' ? PLANT_TIME : DEFUSE_TIME);
      if (b.progress >= 1) {
        b.by.score += 150;
        if (b.action === 'plant') { b.planted = true; b.pos.copy(b.by.pos); b.timer = FUSE; this.phase = 'planted'; this.guard.clear(); hud.banner('BOMB <b>PLANTED</b>', `${FUSE} SECONDS`, 2500); audio.ui('start'); this.fxBomb(true); this.radio(null, this.attackTeam === this.me.team ? 'Bomb is down. Protect it!' : 'Bomb planted! Get to it and defuse!'); }
        else { this.fxBomb(false); this.endRound(1 - this.attackTeam, 'BOMB DEFUSED'); }
        b.progress = 0; b.by = null; b.action = '';
      }
    } else if (b.by) { b.by = null; b.progress = 0; b.action = ''; }
    if (b.planted) {
      b.timer -= dt; b.beepT -= dt;
      if (b.beepT <= 0) { b.beepT = b.timer < 5 ? 0.12 : b.timer < 12 ? 0.3 : 0.9; audio.beep(b.pos); }
      if (b.timer <= 0) { this.d.fx.explosion(b.pos); audio.explosion(b.pos); for (const c of this.all) if (c.alive && c.pos.distanceTo(b.pos) < 7) this.hurt(c, 300 * (1 - c.pos.distanceTo(b.pos) / 8), null, false, b.pos, 'ar'); this.fxBomb(false); this.endRound(this.attackTeam, 'BOMB DETONATED'); return; }
      if (this.aliveCount(1 - this.attackTeam) === 0) this.endRound(this.attackTeam, 'DEFENDERS ELIMINATED');
    } else {
      this.clock -= dt;
      if (this.aliveCount(this.attackTeam) === 0) this.endRound(1 - this.attackTeam, 'ATTACKERS ELIMINATED');
      else if (this.aliveCount(1 - this.attackTeam) === 0) this.endRound(this.attackTeam, 'DEFENDERS ELIMINATED');
      else if (this.clock <= 0) this.endRound(1 - this.attackTeam, 'TIME EXPIRED');
    }
  }
  private bombMesh: THREE.Group | null = null;
  private fxBomb(show: boolean) {
    if (!this.bombMesh) {
      const g = this.bombMesh = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.24), new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.6, metalness: 0.4 })); box.position.y = 0.07; box.castShadow = true;
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.05), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2010, emissiveIntensity: 6 })); led.position.set(0, 0.145, 0);
      const light = new THREE.PointLight(0xff3020, 2.5, 5, 2); light.position.y = 0.4; g.add(box, led, light); this.d.scene.add(g);
    }
    this.bombMesh.visible = show; if (show) this.bombMesh.position.copy(this.bomb.pos);
  }
  private finish() {
    const ffa = this.cfg.mode === 'ffa', sorted = [...this.all].sort((a, b) => b.score - a.score || b.kills - a.kills);
    const win = ffa ? sorted[0] === this.me : this.teamScore[this.me.team] > this.teamScore[1 - this.me.team], draw = !ffa && this.teamScore[0] === this.teamScore[1];
    this.ended = { title: draw ? 'DRAW' : win ? 'VICTORY' : 'DEFEAT', win, sub: ffa ? `${sorted[0].name} WINS WITH ${sorted[0].kills} KILLS` : `${TEAM_NAMES[0]} ${this.teamScore[0]}  —  ${this.teamScore[1]} ${TEAM_NAMES[1]}`,
      rows: sorted.map((c) => ({ name: c.name, team: ffa ? (c.isPlayer ? 0 : 1) : c.team, k: c.kills, d: c.deaths, score: c.score, me: c.isPlayer })), mvp: sorted[0].name };
    this.fxBomb(false); this.d.audio.ui(win ? 'complete' : 'back');
  }
  rows() { return [...this.all].sort((a, b) => b.score - a.score || b.kills - a.kills).map((c) => ({ name: c.name, team: this.cfg.mode === 'ffa' ? (c.isPlayer ? 0 : 1) : c.team, k: c.kills, d: c.deaths, score: c.score, me: c.isPlayer, alive: c.alive })); }

  hudState(): MatchHud {
    const mode = this.cfg.mode, me = this.me, b = this.bomb, sites = this.d.level.data.sites;
    const h: MatchHud = { label: '', clock: fmt(this.clock), left: '', right: '', pipsA: null, pipsB: null, markers: [], progress: null, prompt: '', sub: '' };
    if (mode === 'tdm') { h.label = `TEAM DEATHMATCH · FIRST TO ${this.limit}`; h.left = String(this.teamScore[0]); h.right = String(this.teamScore[1]); }
    else if (mode === 'ffa') { h.label = `FREE FOR ALL · FIRST TO ${this.limit}`; h.left = String(me.kills); h.right = String(Math.max(...this.bots.map((x) => x.kills))); }
    else {
      h.label = `ROUND ${this.round} · ${this.attackTeam === me.team ? 'ATTACK' : 'DEFEND'}`; h.left = String(this.teamScore[0]); h.right = String(this.teamScore[1]);
      h.pipsA = this.all.filter((c) => c.team === 0).map((c) => c.alive); h.pipsB = this.all.filter((c) => c.team === 1).map((c) => c.alive);
      if (b.planted) { h.clock = fmt(b.timer); h.markers.push({ pos: _a.copy(b.pos).setY(b.pos.y + 0.6).clone(), label: 'BOMB' }); h.sub = 'BOMB PLANTED'; }
      else for (const s of sites) h.markers.push({ pos: s.center.clone().setY(s.min.y + 1.4), label: s.name });
      if (b.by && b.progress > 0 && (b.by === me || b.by.team === me.team || b.action === 'plant' && b.by.pos.distanceTo(me.pos) < 12)) h.progress = { label: b.action === 'plant' ? (b.by === me ? 'PLANTING' : `${b.by.name} PLANTING`) : (b.by === me ? 'DEFUSING' : `${b.by.name} DEFUSING`), value: b.progress };
      if (this.phase === 'prep') h.sub = `STARTING IN ${Math.ceil(this.phaseT)}`;
    }
    if (!me.alive && !this.ended) h.sub = mode === 'bomb' ? 'ELIMINATED · WATCHING TEAMMATE' : `RESPAWN IN ${Math.max(1, Math.ceil(me.respawnT))}`;
    return h;
  }
}
export { WEAPONS };
