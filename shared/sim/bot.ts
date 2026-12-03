// AI soldier: senses (sight, hearing), memory, decisions (cover, peek, push, hold, retreat, objectives)
// and human-like aiming (reaction time, settling error, recoil, turn-speed limit).
import * as THREE from 'three';
import { WEAPONS, type WeaponDef } from '../weapons';
import { OPERATORS, type OperatorDef } from '../operators';
import type { SimWorld } from './world';
import { DIFFS, type Combatant, type DifficultyDef, type Personality } from './types';
import type { Match } from './match';
import type { NadeKind } from './events';

interface Memory { aw: number; spotted: boolean; visible: boolean; lastSeen: number; lastPos: THREE.Vector3 }
interface Cover { pos: THREE.Vector3; peek: THREE.Vector3 | null; crouch: boolean; side: number }
export interface Objective { pos: THREE.Vector3; hold: boolean; action?: 'plant' | 'defuse'; look?: THREE.Vector3; quiet?: boolean; /** Defenders stay within this distance of their post instead of chasing across the map. */ leash?: number }

const UP = THREE.Object3D.DEFAULT_UP;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _e = new THREE.Vector3();
const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const LOADOUTS: Record<Personality, string[]> = { rusher: ['smg', 'smg', 'shotgun', 'ar'], anchor: ['ar', 'ar', 'lmg'], sniper: ['dmr', 'dmr', 'sniper'] };

export class Bot implements Combatant {
  alive = true; pos = new THREE.Vector3(); health = 100; armour = 100; kills = 0; deaths = 0; assists = 0; score = 0; headshots = 0; damage = 0;
  setWeapon(id: string) { this.weaponId = id; this.def = WEAPONS[id]; this.ammo = this.def.mag; }
  isBot = true; crouch = 0; speed = 0; lightOn = false; respawnT = 0; weaponId: string; ping = 0; gone = false;
  op: OperatorDef = OPERATORS.cinder; gadgets: Partial<Record<NadeKind, number>> = {}; blindUntil = 0; lastHurt = -99;
  def: WeaponDef; D: DifficultyDef;
  yaw = 0; aimYaw = 0; aimPitch = 0; lean = 0;
  get pitch() { return this.aimPitch; }
  state = 'idle';
  private mem = new Map<number, Memory>(); target: Combatant | null = null;
  private thinkT = Math.random() * 0.2; private path: THREE.Vector3[] | null = null; private pathI = 0; private goal = new THREE.Vector3(); private hasGoal = false; private repathT = 0;
  private moveSpeed = 3.9; private wantCrouch = false;
  private cover: Cover | null = null; private coverT = 0; private peeking = false; private peekT = 0;
  private reactT = 0; private track = 0; private errYaw = 0; private errPitch = 0; private errTX = 0; private errTY = 0; private errT = 0; private recoil = 0;
  private ammo: number; private reloadT = 0; private fireT = 0; private burst = 0; private pauseT = 0;
  private heard: THREE.Vector3 | null = null; private heardT = -99; private lookAt: THREE.Vector3 | null = null;
  private holdT = 0; private strafeT = 0; private stride = 0; private stuckT = 0; private lastPos = new THREE.Vector3(); private calloutT = -99; private hurtT = -99; private objective: Objective | null = null; private objT = 0;
  private flank = false; alert = 0; private startT = 0; private nadeT = 0; private blockT = 0;
  get coverPos() { return this.cover ? this.cover.pos : null; }

  constructor(public id: number, public name: string, public team: number, public personality: Personality, diff: keyof typeof DIFFS, private level: SimWorld, private match: Match, _variant: number) {
    this.D = DIFFS[diff];
    const pick = LOADOUTS[personality]; this.weaponId = pick[Math.floor(Math.random() * pick.length)]; this.def = WEAPONS[this.weaponId]; this.ammo = this.def.mag;
  }
  eye(out: THREE.Vector3) { return out.set(this.pos.x, this.pos.y + 1.6 - this.crouch * 0.42, this.pos.z).addScaledVector(_c.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), this.lean * 0.3); }
  chest(out: THREE.Vector3) { return out.set(this.pos.x, this.pos.y + 1.2 - this.crouch * 0.35, this.pos.z); }

  spawn(p: THREE.Vector3, faceTo: THREE.Vector3) {
    this.pos.copy(p); this.alive = true; this.health = 100; this.armour = 100; this.ammo = this.def.mag; this.reloadT = 0; this.mem.clear(); this.target = null; this.path = null; this.hasGoal = false; this.cover = null;
    this.heard = null; this.lookAt = null; this.objective = null; this.objT = 0; this.crouch = 0; this.lean = 0; this.peeking = false; this.state = 'idle'; this.recoil = 0; this.respawnT = 0;
    this.yaw = this.aimYaw = Math.atan2(-(faceTo.x - p.x), -(faceTo.z - p.z)); this.aimPitch = 0; this.lastPos.copy(p); this.stuckT = 0; this.nadeT = this.match.time + rnd(6, 14); this.blockT = 0;
    this.startT = this.match.time + rnd(0.8, 3.2); this.reactT = 1.2; // take a moment to get moving, like a person would
  }
  // ------------------------------------------------------------------ senses
  hear(pos: THREE.Vector3, loud: number, source: Combatant | null) {
    if (!this.alive || !source || !this.match.enemies(this, source)) return;
    const m = this.memory(source); if (m.visible) return;
    const d = this.pos.distanceTo(pos), fuzz = Math.min(4, d * 0.1) * (1.4 - this.D.tactic * 0.6);
    this.heard = pos.clone().add(_a.set(gauss() * fuzz, 0, gauss() * fuzz)); this.heardT = this.match.time;
    m.aw = Math.min(0.9, m.aw + loud * 0.5);
    if (loud > 0.35 || !this.target) this.lookAt = this.heard;
  }
  onDamaged(attacker: Combatant | null, from: THREE.Vector3 | null, amount: number) {
    this.hurtT = this.match.time; this.errYaw += gauss() * 4; this.errPitch += gauss() * 3;
    if (attacker && this.match.enemies(this, attacker)) { const m = this.memory(attacker); m.aw = Math.max(m.aw, 0.9); if (!m.visible) { m.lastPos.copy(attacker.pos); m.lastSeen = this.match.time; m.spotted = true; this.lookAt = attacker.pos.clone(); } }
    else if (from) this.lookAt = from.clone();
    if (amount > 0 && !this.cover) this.coverT = 0;
  }
  /** Flashbanged: forget who was in view and lose aim for a while. */
  onBlinded() { this.target = null; for (const m of this.mem.values()) m.visible = false; this.errYaw += gauss() * 25; this.errPitch += gauss() * 12; this.reactT = Math.max(this.reactT, 0.6); }
  private memory(c: Combatant) { let m = this.mem.get(c.id); if (!m) { m = { aw: 0, spotted: false, visible: false, lastSeen: -99, lastPos: new THREE.Vector3() }; this.mem.set(c.id, m); } return m; }
  private perceive(dt: number) {
    const now = this.match.time, eye = this.eye(_e), lv = this.level, blind = now < this.blindUntil; let best: Combatant | null = null, bestScore = -1e9;
    for (const e of this.match.all) {
      if (e === this || !e.alive || !this.match.enemies(this, e) || this.match.isProtected(e)) continue;
      const m = this.memory(e), d = this.pos.distanceTo(e.pos);
      let vis = false;
      if (d < 70) {
        const ang = Math.abs(wrap(Math.atan2(-(e.pos.x - this.pos.x), -(e.pos.z - this.pos.z)) - this.aimYaw));
        const fov = (this.alert > 0.5 ? 1.25 : 1.0) + (m.spotted ? 0.5 : 0);
        if (!blind && (ang < fov || d < 2.2)) vis = (lv.clear(eye, e.eye(_a)) || lv.clear(eye, e.chest(_a))) && !this.match.smoked(eye, e.chest(_a));
      }
      if (vis) {
        const light = e.lightOn ? 1.7 : this.match.lightAt(e.pos);
        m.aw += dt * this.D.aware * (2.2 / (0.35 + d / 9)) * light * (e.speed > 2.5 ? 1.35 : 1) * (e.crouch > 0.5 ? 0.75 : 1);
        if (m.aw >= 1) {
          m.aw = 1.6;
          if (!m.spotted || now - m.lastSeen > 2.5) { // fresh contact: reaction time before shooting
            const behind = Math.abs(wrap(Math.atan2(-(e.pos.x - this.pos.x), -(e.pos.z - this.pos.z)) - this.aimYaw)) > 1.2;
            this.reactT = Math.max(this.reactT, this.D.react * rnd(0.85, 1.4) + (behind ? 0.25 : 0) + d * 0.012); this.track = 0;
            if (now - this.calloutT > 7) { this.calloutT = now; this.match.callout(this, e); }
          }
          m.spotted = true; m.visible = true; m.lastSeen = now; m.lastPos.copy(e.pos); this.match.share(this, e);
        } else m.visible = false;
      } else { m.visible = false; m.aw = Math.max(0, m.aw - dt * 0.3); if (m.spotted && now - m.lastSeen > 14) m.spotted = false; }
      if (m.visible) { const sc = -d - (e.health < 40 ? -6 : 0) + (this.target === e ? 4 : 0); if (sc > bestScore) { bestScore = sc; best = e; } }
    }
    if (best !== this.target) { this.target = best; if (best) this.track = 0; }
  }
  /** Most recent enemy position this bot or its team knows about. */
  private lastKnown(): { pos: THREE.Vector3; age: number } | null {
    const now = this.match.time; let pos: THREE.Vector3 | null = null, t = -99;
    for (const [id, m] of this.mem) { const c = this.match.byId(id); if (c && c.alive && m.spotted && m.lastSeen > t) { t = m.lastSeen; pos = m.lastPos; } }
    const shared = this.match.sharedContact(this); if (shared && shared.time > t + 1) { t = shared.time; pos = shared.pos; }
    if (this.heard && this.heardT > t) { t = this.heardT; pos = this.heard; }
    return pos && now - t < 16 ? { pos, age: now - t } : null;
  }
  // ------------------------------------------------------------------ decisions
  private think(dt: number) {
    const now = this.match.time; this.perceive(dt);
    const t = this.target, D = this.D, hurt = this.health < 38, lowAmmo = this.ammo <= 0;
    this.alert += ((t || now - this.heardT < 6 || now - this.hurtT < 6 ? 1 : this.lastKnown() ? 0.8 : 0.25) - this.alert) * 0.5;
    if (this.reloadT <= 0 && (lowAmmo || (!t && this.ammo < this.def.mag * 0.35))) { this.reloadT = this.def.shellReload ? this.def.reloadTime * (this.def.mag - this.ammo) : this.def.reloadTime; this.match.sound(this.pos, 7, this); if (t && now - this.calloutT > 4) { this.calloutT = now; this.match.radio(this, 'Reloading, cover me!'); } }

    this.considerGrenade(now);
    if (t) {
      const threat = t.pos, d = this.pos.distanceTo(threat);
      const wantsCover = this.reloadT > 0 || hurt || (this.personality !== 'rusher' && Math.random() < 0.5 + D.tactic * 0.5) || (this.personality === 'rusher' && d > 14 && D.tactic > 0.5);
      if (wantsCover || this.cover) {
        this.state = hurt ? 'retreat' : 'cover';
        if (!this.cover || (now > this.coverT && this.coverExposed(threat))) { if (now > this.coverT) { this.coverT = now + 1.3; this.cover = this.findCover(threat, hurt || this.reloadT > 0); } }
        if (this.cover) { this.useCover(threat, hurt || this.reloadT > 0); return; }
      }
      // open fight: rushers close in, others strafe
      this.state = 'engage'; this.cover = null; this.wantCrouch = this.personality === 'sniper' && d > 12; this.moveSpeed = 2.9;
      if (this.personality === 'rusher' && d > 7) { this.moveSpeed = 4.2; this.go(threat); }
      else if (this.personality === 'sniper' && d < 9 && D.tactic > 0.4) this.backOff(threat);
      else this.strafe(threat);
      return;
    }
    this.peeking = false; this.lean = 0;
    const known = this.lastKnown();
    // objective actions (plant / defuse) beat hunting when nobody is in sight
    if (now > this.objT) { this.objT = now + rnd(1.5, 3); this.objective = this.match.objectiveFor(this); }
    const obj = this.objective;
    if (obj?.action) { this.state = obj.action; this.cover = null; this.wantCrouch = false; this.moveSpeed = 4.4; this.go(obj.pos); if (this.pos.distanceTo(obj.pos) < 0.9) { this.wantCrouch = true; this.match.interact(this, obj.action); } return; }
    const objFirst = this.match.cfg.mode === 'bomb' && this.team === this.match.attackTeam && !this.match.bomb.planted && (!known || known.age > 3.5) && this.personality !== 'sniper';
    if (known && known.age < 14 && !objFirst) {
      // defenders hold their ground: watch the noise rather than chase it across the map
      const leashed = !!obj?.leash && !obj.action && known.pos.distanceTo(obj.pos) > obj.leash;
      const careful = leashed || (this.personality !== 'rusher' && Math.random() > D.tactic * 0.25);
      this.lookAt = known.pos;
      if (leashed && this.pos.distanceTo(obj!.pos) > obj!.leash!) { this.state = 'guard'; this.moveSpeed = 3.6; this.go(obj!.pos); return; }
      if (this.personality === 'sniper' || leashed || (careful && known.age < this.holdTime())) { // hold the angle from cover
        this.state = 'hold';
        if (!this.cover && now > this.coverT) { this.coverT = now + 2; this.cover = this.findCover(known.pos, false); }
        if (this.cover) { this.moveSpeed = 3.6; this.go(this.cover.pos); this.wantCrouch = this.cover.crouch && this.pos.distanceTo(this.cover.pos) < 0.6; } else this.stop();
        return;
      }
      this.state = 'hunt'; this.cover = null; this.wantCrouch = false;
      this.moveSpeed = known.age < 3 ? 4.3 : this.personality === 'rusher' ? 4.0 : 2.4; // careful bots walk quietly near contact
      if (!this.flank && D.tactic > 0.5 && Math.random() < 0.02 * D.tactic) this.flank = true;
      this.go(known.pos, this.flank ? known.pos : undefined);
      if (this.pos.distanceTo(known.pos) < 2) { this.heard = null; for (const m of this.mem.values()) if (!m.visible) m.spotted = false; this.match.clearContact(this); this.flank = false; }
      return;
    }
    this.flank = false; this.cover = null;
    if (!obj || now < this.startT) { this.stop(); return; }
    this.state = obj.hold ? 'guard' : 'advance';
    this.moveSpeed = obj.quiet ? 2.3 : this.match.cfg.mode === 'bomb' && !obj.hold ? 4.6 : 3.9;
    const dObj = this.pos.distanceTo(obj.pos);
    if (dObj > 0.8) { this.wantCrouch = false; this.go(obj.pos); } else { this.stop(); this.wantCrouch = obj.hold && this.personality !== 'rusher'; }
    if (obj.look && dObj < 3) this.lookAt = obj.look;
  }
  /** Use a grenade when it makes sense: flash or frag an enemy who is out of sight, smoke when hurt or planting. */
  private considerGrenade(now: number) {
    if (now < this.nadeT || now < this.blindUntil || this.reloadT > 0) return;
    const D = this.D, known = this.lastKnown(); let kind: NadeKind | null = null, at: THREE.Vector3 | null = null;
    if (known && known.age < 5 && !this.target) {
      const d = this.pos.distanceTo(known.pos);
      if (d > 6 && d < 19 && (this.gadgets.flash ?? 0) > 0 && Math.random() < 0.5 * D.tactic) { kind = 'flash'; at = known.pos; }
      else if (d > 9 && d < 24 && (this.gadgets.frag ?? 0) > 0 && Math.random() < 0.4 * D.tactic) { kind = 'frag'; at = known.pos; }
    } else if ((this.gadgets.smoke ?? 0) > 0 && (this.state === 'plant' || (this.state === 'retreat' && this.target)) && Math.random() < 0.6 * D.tactic) { kind = 'smoke'; at = this.target ? _a.copy(this.pos).lerp(this.target.pos, 0.35).clone() : this.pos; }
    if (!kind || !at) { this.nadeT = now + 1.5; return; }
    const eye = this.eye(new THREE.Vector3()), to = _b.copy(at).sub(eye), dist = Math.hypot(to.x, to.z);
    const dir = new THREE.Vector3(to.x / (dist || 1), 0, to.z / (dist || 1)); dir.y = THREE.MathUtils.clamp(dist * 0.028 - 0.05 + to.y * 0.05, -0.1, 0.75); dir.normalize();
    if (this.level.raycast(eye, dir, 2.2)) { this.nadeT = now + 2; return; } // would bounce straight back
    if (this.match.throwNade(this, kind, eye, dir)) { this.nadeT = now + rnd(9, 18); if (kind !== 'smoke') this.match.radio(this, kind === 'frag' ? 'Frag out!' : 'Flashbang out!'); else this.match.radio(this, 'Popping smoke!'); }
  }
  private holdTime() { return this.personality === 'anchor' ? 9 : 5; }
  private stop() { this.path = null; this.hasGoal = false; }
  private go(to: THREE.Vector3, avoidNear?: THREE.Vector3) {
    const now = this.match.time;
    if (this.hasGoal && this.goal.distanceToSquared(to) < 1.2 && this.path && now < this.repathT) return;
    this.goal.copy(to); this.hasGoal = true; this.repathT = now + rnd(0.6, 1.1);
    const nav = this.level.nav; let avoid: ((id: number) => number) | undefined;
    if (avoidNear) { // flank: make the direct approach expensive so a side route is chosen
      const mx = (this.pos.x + avoidNear.x) / 2, mz = (this.pos.z + avoidNear.z) / 2, r2 = Math.max(16, this.pos.distanceToSquared(avoidNear) * 0.09);
      avoid = (id) => { const dx = nav.x[id] - mx, dz = nav.z[id] - mz; return dx * dx + dz * dz < r2 ? 2.5 : 0; };
    }
    const p = nav.findPath(this.pos, to, avoid); this.path = p; this.pathI = 0;
  }
  private strafe(threat: THREE.Vector3) {
    const now = this.match.time; if (now < this.strafeT) return; this.strafeT = now + rnd(0.6, 1.5);
    _a.copy(threat).sub(this.pos).setY(0).normalize(); const side = Math.random() < 0.5 ? 1 : -1, len = rnd(1, 2.4);
    _b.set(this.pos.x + _a.z * side * len, this.pos.y, this.pos.z - _a.x * side * len);
    if (this.level.nav.canWalk(this.pos, _b)) { this.goal.copy(_b); this.hasGoal = true; this.path = [_b.clone()]; this.pathI = 0; } else this.stop();
  }
  private backOff(threat: THREE.Vector3) {
    _a.copy(this.pos).sub(threat).setY(0).normalize(); _b.copy(this.pos).addScaledVector(_a, 3);
    if (this.level.nav.canWalk(this.pos, _b)) { this.path = [_b.clone()]; this.pathI = 0; this.hasGoal = true; this.goal.copy(_b); } else this.strafe(threat);
  }
  private coverExposed(threat: THREE.Vector3) { const c = this.cover!; return this.level.clear(_a.copy(c.pos).setY(c.pos.y + 0.95), _b.copy(threat).setY(threat.y + 1.5)); }
  /** Pick the best nearby spot that blocks the threat's view, preferring ones that allow peeking out to shoot. */
  private findCover(threat: THREE.Vector3, hideOnly: boolean): Cover | null {
    const nav = this.level.nav, lv = this.level, te = _e.copy(threat).setY(threat.y + 1.5), pref = this.personality === 'sniper' ? 22 : this.personality === 'anchor' ? 13 : 8;
    const cand: { id: number; d: number }[] = [];
    for (const id of nav.edge) { const dx = nav.x[id] - this.pos.x, dz = nav.z[id] - this.pos.z, d2 = dx * dx + dz * dz; if (d2 < 121 && Math.abs(nav.y[id] - this.pos.y) < 1.5) cand.push({ id, d: Math.sqrt(d2) }); }
    cand.sort((a, b) => a.d - b.d);
    let best: Cover | null = null, bestScore = 1e9; const step = Math.max(1, Math.floor(cand.length / 26));
    for (let i = 0; i < cand.length; i += step) {
      const { id, d } = cand[i], p = nav.pos(id, _a);
      if (lv.clear(_b.copy(p).setY(p.y + 0.95), te)) continue; // crouching here must be hidden
      const dt = p.distanceTo(threat); if (dt < 3.5) continue;
      const standHidden = !lv.clear(_b.copy(p).setY(p.y + 1.58), te);
      let peek: THREE.Vector3 | null = null, side = 0;
      if (standHidden) {
        const dx = threat.x - p.x, dz = threat.z - p.z, l = Math.hypot(dx, dz) || 1, px = dz / l, pz = -dx / l; // perpendicular (to the right of the threat direction)
        for (const s of [1, -1]) { _c.set(p.x + px * s * 0.8, p.y, p.z + pz * s * 0.8); if (nav.floor(_c) != null && nav.canWalk(p, _c) && lv.clear(_b.copy(_c).setY(p.y + 1.5), te)) { peek = _c.clone(); side = s; break; } }
        if (!peek && !hideOnly) continue;
      }
      let score = d + Math.abs(dt - pref) * 0.5 + (peek || !standHidden ? 0 : 5);
      if (this.match.coverTaken(this, p)) score += 12;
      if (score < bestScore) { bestScore = score; best = { pos: p.clone(), peek, crouch: !standHidden, side }; }
    }
    return best;
  }
  private useCover(threat: THREE.Vector3, hide: boolean) {
    const c = this.cover!, now = this.match.time, atCover = this.pos.distanceTo(c.pos) < 0.55, atPeek = c.peek ? this.pos.distanceTo(c.peek) < 0.45 : false;
    this.moveSpeed = 4.0;
    if (hide) { this.peeking = false; this.lean = 0; this.go(c.pos); this.wantCrouch = atCover; return; }
    if (now > this.peekT) { this.peeking = !this.peeking; this.peekT = now + (this.peeking ? rnd(1.1, 2.4) : rnd(0.5, 1.5) * (1.4 - this.D.tactic * 0.5)); }
    if (this.peeking) {
      if (c.peek) { this.go(c.peek); this.wantCrouch = false; this.lean = atPeek || !atCover ? c.side * 0.9 : 0; this.moveSpeed = 2.6; }
      else { this.go(c.pos); this.wantCrouch = false; this.lean = 0; } // stand up from low cover
    } else { this.go(c.pos); this.lean = 0; this.wantCrouch = atCover && c.crouch; }
  }
  // ------------------------------------------------------------------ per-frame
  update(dt: number, lod: boolean) {
    const m = this.match;
    if (!this.alive) return;
    this.thinkT -= dt; if (this.thinkT <= 0) { const iv = (lod ? 0.3 : 0.11) + Math.random() * 0.04; this.thinkT = iv; this.think(iv); }
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.ammo = this.def.mag; }
    // ---- move along the path
    const nav = this.level.nav; let moving = false; const sp = this.moveSpeed * (this.wantCrouch ? 0.45 : 1) * (this.reloadT > 0 ? 0.85 : 1);
    const burning = m.fireAt(this.pos, 0.9);
    if (burning) { // standing in or right next to a fire: get out of it
      _a.set(this.pos.x - burning.pos.x, 0, this.pos.z - burning.pos.z); if (_a.lengthSq() < 0.01) _a.set(Math.sin(this.id), 0, Math.cos(this.id)); _a.normalize().multiplyScalar(this.moveSpeed * 1.15 * dt); _b.copy(this.pos).add(_a);
      const fy = nav.floor(_b); if (fy != null) { this.pos.x = _b.x; this.pos.z = _b.z; this.pos.y += (fy - this.pos.y) * Math.min(1, dt * 14); moving = true; } this.path = null; this.repathT = 0.5; this.cover = null;
    } else if (this.path && this.pathI < this.path.length) {
      const wp = this.path[this.pathI]; _a.set(wp.x - this.pos.x, 0, wp.z - this.pos.z); const d = _a.length();
      if (d < 0.22) this.pathI++;
      else {
        _a.multiplyScalar(Math.min(sp * dt, d) / d); _b.copy(this.pos).add(_a);
        // a closed door or barricade in the way: open the door, or smash through the barricade
        const blk = this.level.blocker(this.pos, _c.copy(this.pos).addScaledVector(_a, 0.5 / Math.max(1e-4, _a.length())));
        if (m.fireAt(_b, 1.1)) { /* the way ahead is burning: wait for it to die down */ if (m.time > this.blockT) { this.blockT = m.time + 1.5; this.path = null; this.repathT = 1.2; } }
        else if (blk) {
          if (blk.kind === 'door' && this.level.doors[blk.i].bar > 0) { if (m.cfg.mode === 'bomb' && this.team !== m.attackTeam) { this.path = null; this.repathT = 2.5; } /* defenders leave their own barricades alone */ else if (m.time > this.blockT) { this.blockT = m.time + 0.6; m.melee(this, this.eye(new THREE.Vector3()), new THREE.Vector3(-Math.sin(this.aimYaw), -0.25, -Math.cos(this.aimYaw)).normalize()); } }
          else if (blk.kind === 'door') { const door = this.level.doors[blk.i]; if (door.target === 0 && m.time > this.blockT) { this.blockT = m.time + 0.9; this.level.useDoor(blk.i, this.pos, this.alert > 0.7 && this.personality === 'rusher', true); m.sound(this.pos, 9, this); } }
          else if (m.time > this.blockT) { this.blockT = m.time + 0.45; m.melee(this, this.eye(new THREE.Vector3()), new THREE.Vector3(-Math.sin(this.aimYaw), -0.25, -Math.cos(this.aimYaw)).normalize()); }
        } else { const fy = nav.floor(_b); if (fy != null) { this.pos.x = _b.x; this.pos.z = _b.z; this.pos.y += (fy - this.pos.y) * Math.min(1, dt * 14); moving = true; } else { this.path = null; this.repathT = 0; } }
      }
    }
    // keep apart from others
    for (const o of m.all) { if (o === this || !o.alive) continue; const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d2 = dx * dx + dz * dz; if (d2 < 0.42 && d2 > 1e-5 && Math.abs(o.pos.y - this.pos.y) < 1.2) { const d = Math.sqrt(d2), push = (0.65 - d) * 0.5; _b.set(this.pos.x + dx / d * push, this.pos.y, this.pos.z + dz / d * push); if (nav.floor(_b) != null) { this.pos.x = _b.x; this.pos.z = _b.z; } } }
    this.speed = moving ? sp : 0;
    this.crouch += ((this.wantCrouch ? 1 : 0) - this.crouch) * Math.min(1, dt * 8);
    // unstick
    this.stuckT += dt; if (this.stuckT > 1.2) { if (this.hasGoal && this.path && this.pos.distanceToSquared(this.lastPos) < 0.04 && this.pos.distanceTo(this.goal) > 1) { this.path = null; this.repathT = 0; this.cover = null; this.strafeT = 0; } this.lastPos.copy(this.pos); this.stuckT = 0; }
    // footsteps (audible to the player and to other bots)
    if (moving) { this.stride += sp * dt; if (this.stride > 1.9) { this.stride = 0; m.footstep(this, sp > 3 ? 1 : this.wantCrouch ? 0.2 : 0.45); } }

    // ---- aim
    const t = this.target, D = this.D; let wantYaw = this.aimYaw, wantPitch = 0, canSee = false;
    const eye = this.eye(_e);
    if (t && t.alive) {
      const head = this.aimHead; (head ? t.eye(_a) : t.chest(_a)); if (head) _a.y -= 0.04;
      _b.copy(_a).sub(eye); const dist = _b.length(); wantYaw = Math.atan2(-_b.x, -_b.z); wantPitch = Math.asin(THREE.MathUtils.clamp(_b.y / dist, -1, 1));
      canSee = this.memory(t).visible; this.track += dt;
      // wandering aim error that tightens the longer the target is tracked
      const mag = D.err * (1 + 2.6 * Math.exp(-this.track / D.settle)) * (1 + Math.min(2, t.speed * 0.16)) * (moving ? 1.4 : 1) * (this.crouch > 0.5 ? 0.85 : 1) * (this.match.time - this.hurtT < 0.6 ? 1.6 : 1);
      this.errT -= dt; if (this.errT <= 0) { this.errT = rnd(0.18, 0.45); this.errTX = gauss() * mag; this.errTY = gauss() * mag * 0.7; }
      const k = Math.min(1, dt * 4); this.errYaw += (this.errTX - this.errYaw) * k; this.errPitch += (this.errTY - this.errPitch) * k;
    } else {
      const look = this.lookAt;
      if (moving && this.path && this.pathI < this.path.length && !(look && this.state === 'hold')) { const wp = this.path[this.pathI]; wantYaw = Math.atan2(-(wp.x - this.pos.x), -(wp.z - this.pos.z)); }
      else if (look) { wantYaw = Math.atan2(-(look.x - this.pos.x), -(look.z - this.pos.z)); wantPitch = Math.atan2(look.y + 1.3 - eye.y, Math.hypot(look.x - this.pos.x, look.z - this.pos.z)); }
      else wantYaw = this.aimYaw + Math.sin(this.match.time * 0.6 + this.id) * 0.004; // idle scan
      this.errYaw *= 0.9; this.errPitch *= 0.9;
    }
    this.recoil *= Math.exp(-dt * (2.5 + D.recoil * 6));
    const maxStep = D.turn * dt * (t ? 1 : 0.6), dy = wrap(wantYaw - this.aimYaw), dp = wantPitch - this.aimPitch;
    this.aimYaw = wrap(this.aimYaw + THREE.MathUtils.clamp(dy * Math.min(1, dt * 9), -maxStep, maxStep)); this.aimPitch += THREE.MathUtils.clamp(dp * Math.min(1, dt * 9), -maxStep, maxStep);
    this.yaw = this.aimYaw;
    // ---- shoot
    this.reactT -= dt; this.fireT -= dt; this.pauseT -= dt;
    if (t && canSee && this.reactT <= 0 && this.reloadT <= 0 && this.ammo > 0 && Math.abs(dy) < 0.09 && Math.abs(dp) < 0.09 && this.fireT <= 0 && this.pauseT <= 0 && (!this.cover || this.peeking || this.state === 'engage' || !this.coverBlocksShot())) {
      this.shoot(); const semi = this.def.action !== 'auto';
      this.fireT = semi ? Math.max(60 / this.def.rpm, rnd(0.22, 0.42) * (1.5 - D.recoil * 0.6)) : 60 / this.def.rpm;
      if (!semi && --this.burst <= 0) { this.burst = Math.round(rnd(D.burst[0], D.burst[1]) * (this.def.cls === 'lmg' ? 1.6 : 1)); this.pauseT = rnd(0.25, 0.7) * (1.3 - D.recoil * 0.5); }
    }
    this.aimHeadT -= dt; if (this.aimHeadT <= 0) { this.aimHeadT = rnd(1.5, 3); this.aimHead = Math.random() < D.head; }
  }
  private aimHead = false; private aimHeadT = 0;
  private coverBlocksShot() { return false; }
  private shoot() {
    this.ammo--; const d = this.def, DEG = Math.PI / 180;
    const yaw = this.aimYaw + (this.errYaw + gauss() * d.adsSpread) * DEG, pitch = this.aimPitch + (this.errPitch + this.recoil) * DEG;
    this.recoil += d.recoil[Math.min(3, d.recoil.length - 1)][0] * (1.15 - this.D.recoil) * 0.9;
    const dirs: THREE.Vector3[] = [];
    for (let i = 0; i < d.pellets; i++) { const py = yaw + gauss() * d.pelletSpread * DEG, pp = pitch + gauss() * d.pelletSpread * DEG, cp = Math.cos(pp); dirs.push(new THREE.Vector3(-Math.sin(py) * cp, Math.sin(pp), -Math.cos(py) * cp)); }
    const eye = this.eye(new THREE.Vector3()), cy = Math.cos(this.aimYaw), sy = Math.sin(this.aimYaw);
    const muzzle = new THREE.Vector3(eye.x - sy * 0.75 + cy * 0.14, eye.y - 0.14, eye.z - cy * 0.75 - sy * 0.14);
    this.match.shoot(this, eye, dirs, d, muzzle, false);
  }
  /** Returns true if this hit killed the bot. */
  takeDamage(amount: number): boolean {
    if (!this.alive) return false;
    if (this.armour > 0) { const soak = Math.min(this.armour, amount * 0.45); this.armour -= soak; amount -= soak; }
    this.health -= amount; if (this.health > 0) return false;
    this.health = 0; this.alive = false; this.target = null; this.path = null; return true;
  }
}
