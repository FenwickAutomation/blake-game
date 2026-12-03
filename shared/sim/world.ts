// The physical world of a map: solid scenery (fast ray tests), plus the things that can change during
// a match - doors, breakable barricades and window glass. Shared by the game and the server.
import * as THREE from 'three';
import type { LevelData } from './builder';
import { LevelBuilder, type BuilderHost } from './builder';
import { SURFACES, type Surface } from './mats';
import { NavGrid } from './nav';
import type { MapDef } from '../maps';
import type { Ev } from './events';

export interface RayHit { point: THREE.Vector3; normal: THREE.Vector3; dist: number; surf: Surface; /** the ray started inside something */ back: boolean; /** set when a door / barricade was hit: which one and how thick it is along the ray */ dyn?: { kind: 'door' | 'brk'; i: number; thin: number } }
export interface Door { hinge: THREE.Vector3; width: number; height: number; rotY: number; swing: number; open: number; target: number; speed: number; broken: boolean; /** hits left before a barricaded door gives way (0 = not barricaded) */ bar: number }
export interface Breakable { pos: THREE.Vector3; half: THREE.Vector3; rotY: number; hp: number; max: number; alive: boolean }
interface Pane { pos: THREE.Vector3; n: THREE.Vector3; r: THREE.Vector3; w: number; h: number; broken: boolean }
const _ray = new THREE.Ray(), _v = new THREE.Vector3(), _o = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3();
const DOOR_T = 0.05, OPEN = 1.65;

export class SimWorld {
  data: LevelData; nav!: NavGrid;
  doors: Door[] = []; brks: Breakable[] = []; panes: Pane[] = [];
  /** World changes are reported here (glass broke, door moved, barricade damaged). */
  emit: (e: Ev) => void = () => {};

  constructor(public info: MapDef, host: BuilderHost | null = null) {
    const b = new LevelBuilder(host); info.build(b); this.data = b.build();
    for (const g of this.data.glass) this.panes.push({ pos: g.pos, n: new THREE.Vector3(Math.sin(g.rotY), 0, Math.cos(g.rotY)), r: new THREE.Vector3(Math.cos(g.rotY), 0, -Math.sin(g.rotY)), w: g.w, h: g.h, broken: false });
    for (const d of this.data.doors) this.doors.push({ ...d, open: 0, target: 0, speed: 4, broken: false, bar: 0 });
    for (const k of this.data.breakables) this.brks.push({ pos: k.pos, half: k.size.clone().multiplyScalar(0.5), rotY: k.rotY, hp: k.hp, max: k.hp, alive: true });
    this.nav = new NavGrid(this, this.data.spawn.pos);
  }
  /** Put doors, barricades and glass back the way they started (new round). */
  reset() { for (const d of this.doors) { d.open = d.target = 0; d.broken = false; d.bar = 0; } for (const k of this.brks) { k.hp = k.max; k.alive = true; } for (const p of this.panes) p.broken = false; this.lit = []; }

  // ------------------------------------------------------------------ rays
  /** First solid scenery a ray hits (ignores doors and barricades). */
  rayStatic(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 500): RayHit | null {
    _ray.origin.copy(origin); _ray.direction.copy(dir);
    const h = this.data.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, maxDist);
    if (!h || !h.face) return null;
    const idx = this.data.collider.geometry.index!;
    const surf = SURFACES[this.data.surfAttr[idx.getX(h.faceIndex! * 3)]] ?? 'concrete';
    const normal = h.face.normal.clone(); const back = normal.dot(dir) > 0; if (back) normal.negate();
    return { point: h.point.clone(), normal, dist: h.distance, surf, back };
  }
  /** Centre, half-size and rotation of a door leaf as it currently stands. */
  private doorBox(d: Door, c: THREE.Vector3): number { const a = d.rotY + d.open * d.swing; c.set(d.hinge.x + Math.cos(a) * d.width / 2, d.hinge.y + d.height / 2, d.hinge.z - Math.sin(a) * d.width / 2); return a; }
  /** Ray vs a box turned about the vertical axis. Returns [enter, exit] distances or null. */
  private rayBox(o: THREE.Vector3, dir: THREE.Vector3, c: THREE.Vector3, hx: number, hy: number, hz: number, rot: number, max: number, out: { n: THREE.Vector3 }): [number, number] | null {
    const cs = Math.cos(rot), sn = Math.sin(rot), ox = o.x - c.x, oz = o.z - c.z;
    const lx = ox * cs - oz * sn, lz = ox * sn + oz * cs, ly = o.y - c.y, dx = dir.x * cs - dir.z * sn, dz = dir.x * sn + dir.z * cs, dy = dir.y;
    let t0 = 0, t1 = max, axis = -1, sign = 1;
    const slab = (p: number, d: number, h: number, ax: number) => { if (Math.abs(d) < 1e-7) return Math.abs(p) <= h; let a = (-h - p) / d, b = (h - p) / d, s = -1; if (a > b) { const t = a; a = b; b = t; s = 1; } if (a > t0) { t0 = a; axis = ax; sign = s; } if (b < t1) t1 = b; return t0 <= t1; };
    if (!slab(lx, dx, hx, 0) || !slab(ly, dy, hy, 1) || !slab(lz, dz, hz, 2) || axis < 0) return null;
    if (axis === 1) out.n.set(0, sign, 0); else if (axis === 0) out.n.set(sign * cs, 0, -sign * sn); else out.n.set(sign * sn, 0, sign * cs);
    return [t0, t1];
  }
  private tmp = { n: new THREE.Vector3() };
  /** First thing a ray hits: scenery, a door or a barricade. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 500): RayHit | null {
    let best = this.rayStatic(origin, dir, maxDist), lim = best ? best.dist : maxDist;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i]; if (d.broken) continue; if (Math.abs(d.hinge.x - origin.x) > lim + 2 || Math.abs(d.hinge.z - origin.z) > lim + 2) continue;
      const rot = this.doorBox(d, _c), r = this.rayBox(origin, dir, _c, d.width / 2, d.height / 2, DOOR_T / 2, rot, lim, this.tmp);
      if (r) { lim = r[0]; best = { point: origin.clone().addScaledVector(dir, r[0]), normal: this.tmp.n.clone(), dist: r[0], surf: 'wood', back: false, dyn: { kind: 'door', i, thin: r[1] - r[0] } }; }
    }
    for (let i = 0; i < this.brks.length; i++) {
      const k = this.brks[i]; if (!k.alive) continue; if (Math.abs(k.pos.x - origin.x) > lim + 3 || Math.abs(k.pos.z - origin.z) > lim + 3) continue;
      const r = this.rayBox(origin, dir, k.pos, k.half.x, k.half.y, k.half.z, k.rotY, lim, this.tmp);
      if (r) { lim = r[0]; best = { point: origin.clone().addScaledVector(dir, r[0]), normal: this.tmp.n.clone(), dist: r[0], surf: 'wood', back: false, dyn: { kind: 'brk', i, thin: r[1] - r[0] } }; }
    }
    return best;
  }
  /** Quick yes/no: is there a clear line between two points? */
  clear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _d.copy(b).sub(a); const d = _d.length(); if (d < 1e-4) return true; _d.divideScalar(d);
    _ray.origin.copy(a); _ray.direction.copy(_d);
    if (this.data.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, d - 0.05)) return false;
    return !this.dynBetween(a, _d, d - 0.05);
  }
  /** A door or barricade crossed by the segment from a along dir, if any. */
  private dynBetween(a: THREE.Vector3, dir: THREE.Vector3, d: number): { kind: 'door' | 'brk'; i: number } | null {
    for (let i = 0; i < this.doors.length; i++) { const dr = this.doors[i]; if (dr.broken || Math.abs(dr.hinge.x - a.x) > d + 2 || Math.abs(dr.hinge.z - a.z) > d + 2) continue; const rot = this.doorBox(dr, _c); if (this.rayBox(a, dir, _c, dr.width / 2, dr.height / 2, DOOR_T / 2, rot, d, this.tmp)) return { kind: 'door', i }; }
    for (let i = 0; i < this.brks.length; i++) { const k = this.brks[i]; if (!k.alive || Math.abs(k.pos.x - a.x) > d + 3 || Math.abs(k.pos.z - a.z) > d + 3) continue; if (this.rayBox(a, dir, k.pos, k.half.x, k.half.y, k.half.z, k.rotY, d, this.tmp)) return { kind: 'brk', i }; }
    return null;
  }
  /** Is a door or barricade in the way when walking from a to b (checked at waist height)? */
  blocker(a: THREE.Vector3, b: THREE.Vector3) { _o.set(a.x, a.y + 0.9, a.z); _d.set(b.x - a.x, 0, b.z - a.z); const d = _d.length(); if (d < 1e-4) return null; _d.divideScalar(d); return this.dynBetween(_o, _d, d + 0.35); }
  /** Keeps a standing person (circle of the given radius at feet position p) out of doors and barricades. */
  pushOut(p: THREE.Vector3, radius: number, height: number) {
    const push = (c: THREE.Vector3, hx: number, hy: number, hz: number, rot: number) => {
      if (p.y > c.y + hy || p.y + height < c.y - hy) return;
      const cs = Math.cos(rot), sn = Math.sin(rot), ox = p.x - c.x, oz = p.z - c.z, lx = ox * cs - oz * sn, lz = ox * sn + oz * cs;
      const qx = THREE.MathUtils.clamp(lx, -hx, hx), qz = THREE.MathUtils.clamp(lz, -hz, hz); let dx = lx - qx, dz = lz - qz; const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) return;
      let d = Math.sqrt(d2); if (d < 1e-5) { dx = 0; dz = lz >= 0 ? 1 : -1; d = 1; } // centre is inside the box: leave through the nearer face
      const k = (radius - (d2 < 1e-10 ? -Math.min(hz - Math.abs(lz), hx - Math.abs(lx)) : d)) / d, wx = dx * k, wz = dz * k;
      p.x += wx * cs + wz * sn; p.z += -wx * sn + wz * cs;
    };
    for (const d of this.doors) { if (d.broken || Math.abs(d.hinge.x - p.x) > 2 || Math.abs(d.hinge.z - p.z) > 2) continue; const rot = this.doorBox(d, _c); push(_c, d.width / 2, d.height / 2, DOOR_T / 2, rot); }
    for (const k of this.brks) { if (!k.alive || Math.abs(k.pos.x - p.x) > 4 || Math.abs(k.pos.z - p.z) > 4) continue; push(k.pos, k.half.x, k.half.y, k.half.z, k.rotY); }
  }

  // ------------------------------------------------------------------ doors, barricades, glass
  /** Nearest door within reach of someone standing at p. */
  doorNear(p: THREE.Vector3, reach = 1.7): number { let best = -1, bd = reach * reach; for (let i = 0; i < this.doors.length; i++) { const d = this.doors[i]; if (d.broken) continue; this.doorBox(d, _c); const dd = (_c.x - p.x) ** 2 + (_c.z - p.z) ** 2; if (dd < bd && Math.abs(d.hinge.y - p.y) < 1.5) { bd = dd; best = i; } } return best; }
  /** Open / close a door. It swings away from whoever uses it. */
  useDoor(i: number, from: THREE.Vector3, kick = false, force?: boolean) {
    const d = this.doors[i]; if (!d || d.broken) return;
    if (d.bar > 0) { if (!kick) return; d.bar--; this.emit({ t: 'door', i, open: d.target, kick: true, sw: d.swing, bar: d.bar }); if (d.bar > 0) return; } // barricaded: takes three kicks
    const open = force ?? (d.target === 0);
    if (open) { const nx = Math.sin(d.rotY), nz = Math.cos(d.rotY); const side = (from.x - d.hinge.x) * nx + (from.z - d.hinge.z) * nz; d.swing = side > 0 ? -1 : 1; d.open = Math.abs(d.open); d.target = OPEN; } else d.target = 0;
    d.speed = kick ? 13 : 4.2; this.emit({ t: 'door', i, open: d.target, kick, sw: d.swing, bar: 0 });
  }
  /** Nail a closed door shut. */
  barDoor(i: number) { const d = this.doors[i]; if (!d || d.broken || d.bar > 0 || d.target !== 0) return false; d.bar = 3; this.emit({ t: 'door', i, open: 0, kick: false, sw: d.swing, bar: 3 }); return true; }
  breakDoor(i: number) { const d = this.doors[i]; if (!d || d.broken) return; d.broken = true; this.emit({ t: 'door', i, open: -1, kick: true }); }
  damageBreakable(i: number, dmg: number, at: THREE.Vector3 | null) {
    const k = this.brks[i]; if (!k || !k.alive) return; k.hp -= dmg; if (k.hp <= 0) { k.hp = 0; k.alive = false; }
    this.emit({ t: 'brk', i, hp: k.hp, p: at ? [at.x, at.y, at.z] : null });
  }
  /** Which flammable thing (if any) a bullet landing here has hit. */
  fuelAt(p: THREE.Vector3, slack = 0.12): number { const f = this.data.fuel; for (let i = 0; i < f.length; i++) { const s = f[i]; if (!this.lit[i] && Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < s.r + slack && Math.abs(p.y - s.pos.y) < 0.75) return i; } return -1; }
  /** Set it alight. Returns how big the fire is and how long it burns, or null if it has already burnt. */
  ignite(i: number): { pos: THREE.Vector3; r: number; dur: number; kind: string } | null {
    const s = this.data.fuel[i]; if (!s || this.lit[i]) return null; this.lit[i] = true;
    const r = s.kind === 'can' ? 2.3 : s.kind === 'barrel' ? 2.0 : 1.4, dur = s.kind === 'can' ? 10 : s.kind === 'barrel' ? 8 : 2.4;
    this.emit({ t: 'fire', i, p: [s.pos.x, s.pos.y, s.pos.z], r, dur }); return { pos: s.pos, r, dur, kind: s.kind };
  }
  lit: boolean[] = [];
  repairBreakable(i: number) { const k = this.brks[i]; if (!k || k.alive) return; k.hp = k.max; k.alive = true; this.emit({ t: 'brk', i, hp: k.hp, p: null }); }
  /** Explosion: destroys barricades and blows doors open nearby. */
  blast(p: THREE.Vector3, radius: number) {
    for (let i = 0; i < this.brks.length; i++) { const k = this.brks[i]; if (k.alive && k.pos.distanceTo(p) < radius + Math.max(k.half.x, k.half.z)) this.damageBreakable(i, 9999, null); }
    for (let i = 0; i < this.doors.length; i++) { const d = this.doors[i]; if (d.broken) continue; this.doorBox(d, _c); const dist = _c.distanceTo(p); if (dist < radius * 0.6) this.breakDoor(i); else if (dist < radius && d.target === 0) this.useDoor(i, p, true, true); }
    for (let i = 0; i < this.panes.length; i++) { const g = this.panes[i]; if (!g.broken && g.pos.distanceTo(p) < radius * 1.6) this.breakPane(i, _v.copy(g.pos).sub(p).normalize()); }
  }
  /** Break any window panes a bullet (or body) passes through within maxDist. */
  shootGlass(o: THREE.Vector3, dir: THREE.Vector3, maxDist: number) {
    for (let i = 0; i < this.panes.length; i++) {
      const p = this.panes[i]; if (p.broken) continue; const dn = dir.dot(p.n); if (Math.abs(dn) < 1e-4) continue;
      const t = _v.copy(p.pos).sub(o).dot(p.n) / dn; if (t < 0 || t > maxDist) continue;
      _v.copy(o).addScaledVector(dir, t).sub(p.pos); if (Math.abs(_v.dot(p.r)) > p.w / 2 || Math.abs(_v.y) > p.h / 2) continue;
      this.breakPane(i, dn > 0 ? p.n : _v.copy(p.n).negate());
    }
  }
  breakPane(i: number, n: THREE.Vector3) { const p = this.panes[i]; if (!p || p.broken) return; p.broken = true; this.emit({ t: 'glass', i, n: [n.x, n.y, n.z] }); }
  /** Swing doors towards where they should be. */
  update(dt: number) { for (const d of this.doors) if (d.open !== d.target) { const step = d.speed * dt; d.open = Math.abs(d.target - d.open) <= step ? d.target : d.open + Math.sign(d.target - d.open) * step; } }
  /** How bright a spot is (the game works this out properly; the server treats everywhere as lit). */
  light(_p: THREE.Vector3): number { return 1; }
  /** Online play: copy a change the server reported into this copy of the world (without reporting it again). */
  applyEv(e: Ev) {
    if (e.t === 'door') { const d = this.doors[e.i]; if (!d) return; if (e.bar != null) d.bar = e.bar; if (e.open < 0) d.broken = true; else { if (e.sw) d.swing = e.sw; if (e.open > 0) d.open = Math.abs(d.open); d.target = e.open; d.speed = e.kick ? 13 : 4.2; } }
    else if (e.t === 'brk') { const k = this.brks[e.i]; if (k) { k.hp = e.hp; k.alive = e.hp > 0; } }
    else if (e.t === 'glass') { const g = this.panes[e.i]; if (g) g.broken = true; }
    else if (e.t === 'fire') this.lit[e.i] = true;
  }
  /** Compact description of everything that has changed, for players who join part-way through. */
  dynState() { return { doors: this.doors.map((d) => [d.broken ? -1 : d.target, d.swing, d.bar]), brks: this.brks.map((k) => k.hp), glass: this.panes.map((p) => (p.broken ? 1 : 0)) }; }
  applyDynState(s: { doors: number[][]; brks: number[]; glass: number[] }) {
    s.doors.forEach(([t, sw, bar], i) => { const d = this.doors[i]; if (!d) return; d.bar = bar ?? 0; d.broken = t < 0; d.target = d.open = Math.max(0, t); d.swing = sw; });
    s.brks.forEach((hp, i) => { const k = this.brks[i]; if (k) { k.hp = hp; k.alive = hp > 0; } }); s.glass.forEach((g, i) => { if (this.panes[i]) this.panes[i].broken = !!g; });
  }
}
