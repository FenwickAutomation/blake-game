// Baked lighting: works out, for every vertex of the scenery and every spot the AI can stand,
// how much sky light and bounced sunlight reaches it. Rooms end up darker away from windows,
// brighter where the sun pours in - without any extra cost while playing.
import * as THREE from 'three';
import type { Level } from './level';

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
// fixed set of cosine-weighted directions on a hemisphere (z = up)
function hemi(n: number) { const out: number[][] = []; for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, v = (i * 0.61803398875) % 1, r = Math.sqrt(u), a = v * Math.PI * 2; out.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - u)]); } return out; }
const HEMI = hemi(12), SPHERE = (() => { const o: number[][] = []; const n = 18; for (let i = 0; i < n; i++) { const y = 1 - (i + 0.5) / n * 1.3, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996; o.push([r * Math.cos(a), y, r * Math.sin(a)]); } return o; })();

let SKY = 1;
function sample(level: Level, sun: THREE.Vector3, dir: THREE.Vector3): number {
  const h = level.rayStatic(_o, dir, 40);
  if (!h) return (dir.y > -0.1 ? 1 : 0.35) * SKY;             // open sky (or open ground far away)
  if (h.back) return 0;
  // one bounce: is the spot we hit lit by the sun?
  const facing = h.normal.dot(sun); if (facing <= 0.05) return 0.1 * SKY;
  _b.copy(h.point).addScaledVector(h.normal, 0.03);
  const blocked = level.rayStatic(_b, sun, 60);
  return (blocked ? 0.1 : 0.1 + 0.75 * facing) * SKY;
}

/** Direct light arriving from the map's indoor lamps at a point with the given normal (null normal = from any side). */
function lampLight(level: Level, p: THREE.Vector3, n: THREE.Vector3 | null): number {
  let sum = 0;
  for (const l of level.data.lights) {
    if (l.flicker) continue;
    const dx = l.pos.x - p.x, dy = l.pos.y - 0.3 - p.y, dz = l.pos.z - p.z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > l.range * l.range) continue;
    const d = Math.sqrt(d2), nd = n ? (n.x * dx + n.y * dy + n.z * dz) / d : 0.7; if (nd <= 0.02) continue;
    _d.set(dx / d, dy / d, dz / d); _o.copy(p); if (level.rayStatic(_o, _d, d - 0.05)) continue;
    const fade = 1 - d / l.range; sum += l.intensity * 2.1 * nd / (d2 + 1.8) * fade;
  }
  return sum;
}
/** Adds a `bake` attribute to each static mesh: x = sky + bounced sun (0..1), y = lamp light. */
export async function bakeStatics(level: Level, sun: THREE.Vector3, skyLight = 1, tick: (f: number) => void = () => {}) {
  SKY = skyLight;
  const P = new THREE.Vector3(); let done = 0, last = performance.now();
  for (const mesh of level.data.statics) {
    done++; if (performance.now() - last > 60) { tick(done / level.data.statics.length); await new Promise((r) => setTimeout(r, 0)); last = performance.now(); }
    const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal, n = pos.count, out = new Float32Array(n * 2);
    const cache = new Map<string, [number, number]>();
    for (let i = 0; i < n; i++) {
      _n.fromBufferAttribute(nor, i);
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      const key = `${Math.round(px * 20)},${Math.round(py * 20)},${Math.round(pz * 20)},${Math.round(_n.x * 2)},${Math.round(_n.y * 2)},${Math.round(_n.z * 2)}`;
      const c = cache.get(key); if (c !== undefined) { out[i * 2] = c[0]; out[i * 2 + 1] = c[1]; continue; }
      _t.set(Math.abs(_n.y) > 0.9 ? 1 : 0, Math.abs(_n.y) > 0.9 ? 0 : 1, 0).cross(_n).normalize(); _b.crossVectors(_n, _t);
      const tx = _t.x, ty = _t.y, tz = _t.z, bx = _b.x, by = _b.y, bz = _b.z; let sum = 0;
      // sample point sits slightly off the face so shared edge vertices don't start inside a neighbour
      for (const s of HEMI) { _d.set(tx * s[0] + bx * s[1] + _n.x * s[2], ty * s[0] + by * s[1] + _n.y * s[2], tz * s[0] + bz * s[1] + _n.z * s[2]); _o.set(px, py, pz).addScaledVector(_n, 0.04); sum += sample(level, sun, _d); }
      const v = Math.min(1, 0.04 + sum / HEMI.length * 1.25), lamp = lampLight(level, P.set(px, py, pz).addScaledVector(_n, 0.04), _n);
      out[i * 2] = v; out[i * 2 + 1] = lamp; cache.set(key, [v, lamp]);
    }
    g.setAttribute('bake', new THREE.BufferAttribute(out, 2));
  }
}
/** Light at every navigation spot, used for props, characters, the weapon in your hands, AI vision and audio. */
export function bakeProbes(level: Level, sun: THREE.Vector3, skyLight = 1): { light: Float32Array; lamp: Float32Array; sky: Float32Array } {
  SKY = skyLight;
  const nav = level.nav, light = new Float32Array(nav.count), lamp = new Float32Array(nav.count), sky = new Float32Array(nav.count), P = new THREE.Vector3();
  for (let i = 0; i < nav.count; i++) {
    let sum = 0, open = 0;
    for (const s of SPHERE) { _o.set(nav.x[i], nav.y[i] + 1.2, nav.z[i]); _d.set(s[0], s[1], s[2]); const v = sample(level, sun, _d); sum += v; if (v >= SKY * 0.99 && _d.y > -0.1) open++; }
    light[i] = Math.min(1, 0.05 + sum / SPHERE.length * 1.3); sky[i] = open / SPHERE.length; lamp[i] = lampLight(level, P.set(nav.x[i], nav.y[i] + 1.2, nav.z[i]), null);
  }
  return { light, lamp, sky };
}
