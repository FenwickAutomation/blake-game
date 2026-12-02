// Third-person operator: a jointed soldier built from simple shapes, with procedural animation
// (walk, run, crouch, aim, lean, hit flinch, death collapse) and precise hit zones.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WeaponDef, Attachments } from '../../../shared/weapons';
import { buildWeapon, flashTexture } from './gunModels';
import { patchBake } from '../world/materials';

export type HitPart = 'head' | 'body' | 'legs';
export interface OperatorPose { speed: number; crouch: number; aimPitch: number; lean: number; alert: number; moving: boolean }

const PALETTES = [
  { cloth: 0x2c3644, vest: 0x191d23, helmet: 0x1f242b, accent: 0x3d9bff, skin: 0x2a2d31 },
  { cloth: 0x6f6148, vest: 0x3a3a2c, helmet: 0x4b4737, accent: 0xff8a2b, skin: 0x2a2d31 },
];
let LIGHT: { value: THREE.Vector2 } = { value: new THREE.Vector2(1, 0) };
/** Each operator gets its own materials so it can be lit by the room it is standing in. */
function mat(color: number, rough = 0.9, metal = 0, emissive = 0) {
  return patchBake(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive: emissive ? color : 0, emissiveIntensity: emissive }), LIGHT) as THREE.MeshStandardMaterial;
}
const rb = (w: number, h: number, d: number, r = 0.02) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
/** Capsule stretched between two points. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const len = a.distanceTo(b), g = new THREE.CapsuleGeometry(r, Math.max(0.01, len), 3, 10);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return g;
}
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let FLASH: THREE.Texture | null = null;
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _inv = new THREE.Matrix4(), _p = new THREE.Vector3();

class Bone extends THREE.Group {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  put(g: THREE.BufferGeometry, m: THREE.Material) { const n = g.index ? g.toNonIndexed() : g; if (!this.parts.has(m)) this.parts.set(m, []); this.parts.get(m)!.push(n); return this; }
  bake(shadow: boolean) { for (const [m, geos] of this.parts) { const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, m); mesh.castShadow = shadow; mesh.receiveShadow = true; this.add(mesh); } this.parts.clear(); }
}

export class Operator {
  root = new THREE.Group();
  private hips = new Bone(); private spine = new Bone(); private head = new Bone(); private aim = new Bone();
  private thigh = [new Bone(), new Bone()]; private shin = [new Bone(), new Bone()];
  private gun: THREE.Group; muzzle: THREE.Object3D; private flash: THREE.Mesh; private flashT = 0;
  private phase = Math.random() * 6; private flinch = 0; private flinchSide = 0;
  dead = false; private deathT = 0; private fallAxis = new THREE.Vector3(1, 0, 0); private limp = [0, 0, 0, 0, 0, 0].map(() => Math.random() - 0.5);
  private crouch = 0; private lean = 0; private alert = 0; private pitch = 0;
  marker: THREE.Sprite | null = null;
  /** Baked light at this operator's position (set by the owner every so often). */
  light = { value: new THREE.Vector2(1, 0) };

  constructor(team: number, weapon: WeaponDef, att: Attachments, variant = 0) {
    LIGHT = this.light;
    const P = PALETTES[team], cloth = mat(P.cloth), vest = mat(P.vest, 0.85), helm = mat(P.helmet, 0.7, 0.1), accent = mat(P.accent, 0.6, 0, 0.55), glove = mat(P.skin, 0.9), boot = mat(0x131416, 0.8), glass = mat(0x0a0d12, 0.15, 0.6), pad = mat(0x101113, 0.7);
    const { hips, spine, head, aim, thigh, shin } = this;
    this.root.add(hips); hips.position.y = 0.95; hips.add(spine);
    // pelvis + belt
    hips.put(at(rb(0.34, 0.2, 0.22, 0.06), 0, 0.02, 0), cloth).put(at(rb(0.36, 0.06, 0.24, 0.02), 0, 0.1, 0), vest).put(at(rb(0.07, 0.12, 0.1, 0.02), 0.2, 0.0, 0.02), vest).put(at(rb(0.06, 0.1, 0.05, 0.015), -0.19, 0.02, -0.04), vest);
    // legs
    for (const s of [0, 1]) {
      const sx = s ? 0.095 : -0.095, t = thigh[s], sh = shin[s];
      t.position.set(sx, -0.03, 0); hips.add(t); sh.position.set(0, -0.44, 0); t.add(sh);
      t.put(limb(V(0, 0, 0), V(0, -0.42, 0), 0.098), cloth).put(at(rb(0.11, 0.14, 0.05, 0.02), s ? 0.07 : -0.07, -0.16, 0), vest);
      sh.put(limb(V(0, 0, 0), V(0, -0.38, 0.01), 0.078), cloth).put(at(rb(0.12, 0.13, 0.09, 0.035), 0, -0.01, -0.045), pad)
        .put(at(rb(0.11, 0.16, 0.14, 0.03), 0, -0.4, 0), boot).put(at(rb(0.105, 0.075, 0.27, 0.03), 0, -0.465, -0.06), boot);
    }
    // torso: shirt, plate carrier, pouches, radio, pack
    spine.put(at(rb(0.35, 0.5, 0.23, 0.08), 0, 0.26, 0), cloth).put(at(rb(0.37, 0.37, 0.27, 0.05), 0, 0.27, 0), vest)
      .put(at(rb(0.1, 0.12, 0.05, 0.015), -0.11, 0.16, -0.15), vest).put(at(rb(0.1, 0.12, 0.05, 0.015), 0.0, 0.16, -0.15), vest).put(at(rb(0.1, 0.12, 0.05, 0.015), 0.11, 0.16, -0.15), vest)
      .put(at(rb(0.06, 0.13, 0.04, 0.012), 0.14, 0.35, -0.14), pad).put(at(new THREE.CylinderGeometry(0.004, 0.004, 0.16, 6), 0.165, 0.47, -0.13), pad)
      .put(at(rb(0.28, 0.3, 0.09, 0.03), 0, 0.3, 0.16), vest).put(at(rb(0.24, 0.05, 0.012, 0.005), 0, 0.4, -0.137), accent)
      .put(at(rb(0.13, 0.08, 0.11, 0.03), 0, 0.5, 0), cloth);
    // shoulders (fixed to the torso) with team patches
    for (const sx of [-1, 1]) spine.put(at(new THREE.SphereGeometry(0.08, 12, 10), sx * 0.185, 0.44, 0), cloth).put(at(rb(0.012, 0.07, 0.08, 0.004), sx * 0.262, 0.42, 0), accent);
    // head + helmet + goggles + comms
    head.position.set(0, 0.56, 0); spine.add(head);
    head.put(at(new THREE.SphereGeometry(0.105, 16, 12), 0, 0.09, 0), mat(0x1c1d20, 0.95)).put(at(new THREE.SphereGeometry(0.125, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), 0, 0.105, 0.005), helm)
      .put(at(rb(0.2, 0.055, 0.07, 0.025), 0, 0.105, -0.085), glass).put(at(rb(0.262, 0.03, 0.262, 0.012), 0, 0.085, 0.005), pad).put(at(rb(0.255, 0.018, 0.02, 0.006), 0, 0.2, -0.045), accent)
      .put(at(rb(0.05, 0.09, 0.08, 0.02), -0.118, 0.07, 0.01), pad).put(at(rb(0.05, 0.09, 0.08, 0.02), 0.118, 0.07, 0.01), pad).put(at(rb(0.06, 0.05, 0.05, 0.015), 0, 0.225, -0.02), pad);
    if (variant % 2) head.put(at(rb(0.09, 0.05, 0.07, 0.015), 0, 0.2, -0.1), pad); // NVG mount
    // arms + weapon move together when aiming
    aim.position.set(0, 0.44, 0); spine.add(aim);
    const hand = weapon.slot === 'secondary';
    const grip = hand ? V(0.04, -0.03, -0.46) : V(0.13, -0.15, -0.27), fore = hand ? V(0.0, -0.05, -0.45) : V(0.1, -0.11, -0.56);
    aim.put(limb(V(0.185, 0, 0), V(0.22, -0.24, -0.05), 0.06), cloth).put(limb(V(0.22, -0.24, -0.05), grip, 0.05), cloth).put(at(new THREE.SphereGeometry(0.052, 10, 8), grip.x, grip.y, grip.z), glove)
      .put(limb(V(-0.185, 0, 0), V(-0.17, -0.2, -0.2), 0.06), cloth).put(limb(V(-0.17, -0.2, -0.2), fore, 0.05), cloth).put(at(new THREE.SphereGeometry(0.052, 10, 8), fore.x, fore.y, fore.z), glove);
    const rig = buildWeapon(weapon, att, 'red', false); this.gun = rig.root;
    rig.root.position.set(grip.x, grip.y + 0.09, grip.z + (hand ? 0 : 0.06)); aim.add(rig.root); this.muzzle = rig.muzzle;
    rig.root.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.frustumCulled = true; } });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), new THREE.MeshBasicMaterial({ map: FLASH ?? (FLASH = flashTexture()), color: new THREE.Color(5, 3.6, 2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.flash.visible = false; rig.muzzle.add(this.flash);
    for (const b of [hips, spine, head, aim, ...thigh, ...shin]) b.bake(b !== head || true);
  }
  /** Small coloured marker above teammates. */
  addMarker(color: number) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
    g.fillStyle = '#' + color.toString(16).padStart(6, '0'); g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 4; g.beginPath(); g.moveTo(12, 16); g.lineTo(52, 16); g.lineTo(32, 50); g.closePath(); g.stroke(); g.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true, sizeAttenuation: false })); this.marker.scale.setScalar(0.022); this.marker.position.y = 2.05; this.marker.renderOrder = 10; this.root.add(this.marker);
  }
  muzzleWorld(out = new THREE.Vector3()) { return this.muzzle.getWorldPosition(out); }
  fire() { this.flash.visible = true; this.flashT = 0.05; this.flash.rotation.z = Math.random() * 6.28; this.flash.scale.setScalar(0.8 + Math.random() * 0.5); }
  hit(side = 0) { this.flinch = 1; this.flinchSide = side || (Math.random() - 0.5); }
  die(impulse: THREE.Vector3) {
    this.dead = true; this.deathT = 0; if (this.marker) this.marker.visible = false;
    // fall over away from the shot, in the body's own space
    _d.copy(impulse).setY(0); if (_d.lengthSq() < 1e-4) _d.set(0, 0, 1); _d.normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, -this.root.rotation.y);
    this.fallAxis.set(_d.z, 0, -_d.x);
  }
  revive() { this.dead = false; this.deathT = 0; this.hips.quaternion.identity(); this.hips.position.set(0, 0.95, 0); this.root.visible = true; if (this.marker) this.marker.visible = true; this.flinch = 0; }

  update(dt: number, p: OperatorPose) {
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
    const { hips, spine, head, aim, thigh, shin } = this;
    if (this.dead) {
      this.deathT += dt; const t = Math.min(1, this.deathT / 0.55), e = 1 - (1 - t) * (1 - t), bounce = t >= 1 ? Math.exp(-(this.deathT - 0.55) * 9) * Math.sin((this.deathT - 0.55) * 22) * 0.05 : 0;
      hips.quaternion.setFromAxisAngle(this.fallAxis, (Math.PI / 2 - 0.06) * e + bounce);
      hips.position.y = THREE.MathUtils.lerp(0.95 - this.crouch * 0.33, 0.16, e);
      const L = this.limp; spine.rotation.set(L[0] * 0.5 * e, L[1] * 0.4 * e, L[2] * 0.5 * e); head.rotation.set(L[3] * 0.6 * e, L[4] * 0.7 * e, 0);
      aim.rotation.set(-0.5 * e + L[5] * 0.6 * e, L[0] * 0.8 * e, L[1] * 0.6 * e);
      for (const s of [0, 1]) { thigh[s].rotation.set((0.3 + L[s] * 0.9) * e, 0, (s ? 0.25 : -0.25) * e); shin[s].rotation.x = -(0.5 + L[s + 2] * 0.5 + 0.5) * e; }
      return;
    }
    const k = Math.min(1, dt * 10);
    this.crouch += (p.crouch - this.crouch) * k; this.lean += (p.lean - this.lean) * k; this.alert += (p.alert - this.alert) * Math.min(1, dt * 7); this.pitch += (p.aimPitch - this.pitch) * Math.min(1, dt * 12);
    this.flinch *= Math.exp(-dt * 8);
    const c = this.crouch, run = Math.min(1, p.speed / 4.2), amp = p.moving ? 0.25 + run * 0.5 : 0;
    this.phase += dt * (p.moving ? 5 + p.speed * 1.5 : 0);
    const s1 = Math.sin(this.phase), bob = Math.abs(Math.cos(this.phase)) * 0.035 * (amp > 0 ? 1 : 0) * (1 - c * 0.5);
    hips.position.set(this.lean * 0.12, 0.95 - c * 0.36 + bob, 0); hips.quaternion.identity();
    for (const s of [0, 1]) {
      const sw = (s ? s1 : -s1) * amp * (1 - c * 0.45), lift = Math.max(0, s ? -Math.cos(this.phase) : Math.cos(this.phase)) * amp;
      // crouch: one knee forward, one back (a stable kneel-squat)
      thigh[s].rotation.set(sw + c * (s ? 1.25 : 0.55), 0, this.lean * -0.12);
      shin[s].rotation.x = -(lift * 1.1 + c * (s ? 1.5 : 1.75) + Math.max(0, -sw) * 0.3);
    }
    spine.rotation.set(-0.06 - c * 0.22 - run * 0.1 * (p.moving ? 1 : 0) + this.flinch * 0.25, this.flinch * this.flinchSide * 0.5, -this.lean * 0.34);
    head.rotation.set(this.pitch * 0.55 + 0.06 + c * 0.2, 0, this.lean * 0.2);
    const low = 1 - this.alert;
    aim.rotation.set(this.pitch * this.alert - low * 0.55 + c * 0.2 + Math.sin(this.phase * 2) * 0.012 * amp, low * 0.35, 0);
  }

  /** Bullet test in world space. Returns distance along the ray and which zone was hit. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, max: number): { dist: number; part: HitPart } | null {
    if (this.dead) return null;
    const r = this.root; // only position + yaw matter
    _o.copy(origin).sub(r.position).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -r.rotation.y); _d.copy(dir).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -r.rotation.y);
    const c = this.crouch, hipY = 0.95 - c * 0.36, lx = this.lean * 0.12, tilt = this.lean * 0.34 * 0.55, fwd = c * 0.12;
    let best: { dist: number; part: HitPart } | null = null;
    const test = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, rad: number, part: HitPart) => {
      const t = raySegment(_o, _d, ax, ay, az, bx, by, bz, rad); if (t >= 0 && t <= max && (!best || t < best.dist)) best = { dist: t, part };
    };
    test(lx + tilt * 1.2, hipY + 0.66 - c * 0.04, -fwd * 1.6, lx + tilt * 1.2, hipY + 0.66 - c * 0.04, -fwd * 1.6, 0.125, 'head');
    test(lx, hipY + 0.05, 0, lx + tilt, hipY + 0.46, -fwd, 0.2, 'body');
    test(-0.1 + lx, 0.12, c * -0.1, -0.1 + lx, hipY - 0.08, c * -0.2, 0.11, 'legs'); test(0.1 + lx, 0.12, c * 0.05, 0.1 + lx, hipY - 0.08, c * -0.3, 0.11, 'legs');
    return best;
  }
}
/** Ray vs capsule (segment a-b, radius r), approximate but accurate enough for hit zones. Returns distance or -1. */
export function raySegment(o: THREE.Vector3, d: THREE.Vector3, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): number {
  const ux = bx - ax, uy = by - ay, uz = bz - az, wx = o.x - ax, wy = o.y - ay, wz = o.z - az;
  const a = 1, b = d.x * ux + d.y * uy + d.z * uz, c = ux * ux + uy * uy + uz * uz, dd = d.x * wx + d.y * wy + d.z * wz, e = ux * wx + uy * wy + uz * wz;
  const den = a * c - b * b; let s = c < 1e-8 ? 0 : den < 1e-8 ? 0 : THREE.MathUtils.clamp((a * e - b * dd) / den, 0, 1);
  const t = (b * s - dd); if (t < 0) return -1;
  s = c < 1e-8 ? 0 : THREE.MathUtils.clamp((e + t * b) / c, 0, 1);
  const px = o.x + d.x * t - (ax + ux * s), py = o.y + d.y * t - (ay + uy * s), pz = o.z + d.z * t - (az + uz * s), dist2 = px * px + py * py + pz * pz;
  if (dist2 > r * r) return -1;
  return Math.max(0, t - Math.sqrt(r * r - dist2));
}
