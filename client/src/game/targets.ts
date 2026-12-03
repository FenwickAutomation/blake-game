// Steel pop-down silhouette targets.
import * as THREE from 'three';
import type { TargetSpot } from '../../../shared/sim/builder';

export interface TargetHit { target: Target; point: THREE.Vector3; normal: THREE.Vector3; dist: number; head: boolean }
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _inv = new THREE.Matrix4();

function plateTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d')!;
  g.fillStyle = '#d9d6cc'; g.fillRect(0, 0, 256, 512);
  g.strokeStyle = 'rgba(40,40,40,0.55)'; g.lineWidth = 3;
  for (const r of [34, 64, 96]) { g.beginPath(); g.ellipse(128, 330, r, r * 1.25, 0, 0, 6.28); g.stroke(); }
  g.fillStyle = '#e8641c'; g.beginPath(); g.ellipse(128, 330, 16, 20, 0, 0, 6.28); g.fill();
  g.beginPath(); g.ellipse(128, 86, 13, 13, 0, 0, 6.28); g.fill();
  g.strokeStyle = 'rgba(40,40,40,0.55)'; g.beginPath(); g.ellipse(128, 86, 34, 38, 0, 0, 6.28); g.stroke();
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${60 + Math.random() * 60},${55 + Math.random() * 50},${50 + Math.random() * 40},${Math.random() * 0.5})`; const s = 1 + Math.random() * 5; g.fillRect(Math.random() * 256, Math.random() * 512, s, s * (0.5 + Math.random())); }
  for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(70,72,75,0.9)'; g.beginPath(); g.arc(Math.random() * 256, Math.random() * 512, 3 + Math.random() * 5, 0, 6.28); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

let shared: { plate: THREE.BufferGeometry; plateMat: THREE.Material[]; steel: THREE.Material; post: THREE.BufferGeometry; base: THREE.BufferGeometry } | null = null;
function assetsOnce() {
  if (shared) return shared;
  // Silhouette outline (x: -0.24..0.24, y: 0..1.1 above the hinge)
  const s = new THREE.Shape();
  s.moveTo(-0.24, 0); s.lineTo(0.24, 0); s.lineTo(0.24, 0.62); s.lineTo(0.13, 0.78); s.lineTo(0.105, 0.82);
  s.lineTo(0.105, 1.0); s.quadraticCurveTo(0.105, 1.1, 0, 1.1); s.quadraticCurveTo(-0.105, 1.1, -0.105, 1.0);
  s.lineTo(-0.105, 0.82); s.lineTo(-0.13, 0.78); s.lineTo(-0.24, 0.62); s.closePath();
  const plate = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: false }); plate.translate(0, 0, -0.006);
  // Map face UVs (shape coords) onto the texture.
  const uv = plate.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 0.24) / 0.48, uv.getY(i) / 1.1);
  const tex = plateTexture();
  const face = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.35, roughness: 0.6 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x2b2e32, metalness: 0.9, roughness: 0.5 });
  shared = { plate, plateMat: [face, steel], steel, post: new THREE.BoxGeometry(0.05, 0.56, 0.05).translate(0, 0.28, 0.04), base: new THREE.BoxGeometry(0.5, 0.04, 0.4).translate(0, 0.02, 0.05) };
  return shared;
}

export class Target {
  root = new THREE.Group(); private hinge = new THREE.Group();
  down = false; private angle = 0; private vel = 0; private timer = 0;
  group: string;
  constructor(spot: TargetSpot, private autoReset: number) {
    const a = assetsOnce(); this.group = spot.group;
    this.root.position.copy(spot.pos); this.root.rotation.y = spot.rotY;
    const post = new THREE.Mesh(a.post, a.steel), base = new THREE.Mesh(a.base, a.steel), plate = new THREE.Mesh(a.plate, a.plateMat);
    this.hinge.position.y = 0.56; this.hinge.add(plate);
    for (const m of [post, base, plate]) { m.castShadow = true; m.receiveShadow = true; }
    this.root.add(post, base, this.hinge); this.root.updateMatrixWorld(true);
  }
  /** Ray vs plate. The plate faces local +Z. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): TargetHit | null {
    if (this.down) return null;
    _inv.copy(this.root.matrixWorld).invert();
    _o.copy(origin).applyMatrix4(_inv); _d.copy(dir).transformDirection(_inv);
    if (Math.abs(_d.z) < 1e-5) return null;
    const t = -_o.z / _d.z; if (t < 0 || t > maxDist) return null;
    const x = _o.x + _d.x * t, y = _o.y + _d.y * t - 0.56;
    if (y < 0 || y > 1.1) return null;
    const head = y > 0.8;
    const half = head ? 0.105 : y > 0.62 ? 0.24 - (y - 0.62) / 0.16 * 0.11 : 0.24;
    if (Math.abs(x) > half) return null;
    const point = new THREE.Vector3(x, y + 0.56, 0).applyMatrix4(this.root.matrixWorld);
    const normal = new THREE.Vector3(0, 0, _o.z > 0 ? 1 : -1).transformDirection(this.root.matrixWorld);
    return { target: this, point, normal, dist: t, head };
  }
  hit() { this.down = true; this.vel = -9; this.timer = this.autoReset; }
  reset() { this.down = false; this.timer = 0; }
  update(dt: number) {
    if (this.down) {
      // fall back with a little bounce
      this.vel -= 30 * dt; this.angle += this.vel * dt;
      if (this.angle < -1.5) { this.angle = -1.5; this.vel = Math.abs(this.vel) > 1.5 ? -this.vel * 0.3 : 0; }
      if (this.autoReset > 0) { this.timer -= dt; if (this.timer <= 0) this.down = false; }
    } else if (this.angle < 0) { this.angle = Math.min(0, this.angle + dt * 4.5); this.vel = 0; }
    this.hinge.rotation.x = this.angle;
  }
}
