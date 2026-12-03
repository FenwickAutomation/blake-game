import * as THREE from 'three';
export type HitPart = 'head' | 'body' | 'legs';
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

/** Ray vs capsule (segment a-b, radius r), approximate but accurate enough for hit zones. Returns distance or -1. */
export function raySegment(o: THREE.Vector3, d: THREE.Vector3, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): number {
  const ux = bx - ax, uy = by - ay, uz = bz - az, wx = o.x - ax, wy = o.y - ay, wz = o.z - az;
  const b = d.x * ux + d.y * uy + d.z * uz, c = ux * ux + uy * uy + uz * uz, dd = d.x * wx + d.y * wy + d.z * wz, e = ux * wx + uy * wy + uz * wz;
  const den = c - b * b; let s = c < 1e-8 || den < 1e-8 ? 0 : THREE.MathUtils.clamp((e - b * dd) / den, 0, 1);
  const t = b * s - dd; if (t < 0) return -1;
  s = c < 1e-8 ? 0 : THREE.MathUtils.clamp((e + t * b) / c, 0, 1);
  const px = o.x + d.x * t - (ax + ux * s), py = o.y + d.y * t - (ay + uy * s), pz = o.z + d.z * t - (az + uz * s), dist2 = px * px + py * py + pz * pz;
  if (dist2 > r * r) return -1;
  return Math.max(0, t - Math.sqrt(r * r - dist2));
}
/** Where a bullet hits a standing / crouching / leaning person. `pos` is at their feet. */
export function hitZones(pos: THREE.Vector3, yaw: number, crouch: number, lean: number, origin: THREE.Vector3, dir: THREE.Vector3, max: number): { dist: number; part: HitPart } | null {
  _o.copy(origin).sub(pos).applyAxisAngle(UP, -yaw); _d.copy(dir).applyAxisAngle(UP, -yaw);
  const c = crouch, hipY = 0.95 - c * 0.36, lx = lean * 0.12, tilt = lean * 0.19, fwd = c * 0.12;
  let best: { dist: number; part: HitPart } | null = null;
  const test = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, rad: number, part: HitPart) => { const t = raySegment(_o, _d, ax, ay, az, bx, by, bz, rad); if (t >= 0 && t <= max && (!best || t < best.dist)) best = { dist: t, part }; };
  test(lx + tilt * 1.2, hipY + 0.66 - c * 0.04, -fwd * 1.6, lx + tilt * 1.2, hipY + 0.66 - c * 0.04, -fwd * 1.6, 0.125, 'head');
  test(lx, hipY + 0.05, 0, lx + tilt, hipY + 0.46, -fwd, 0.2, 'body');
  test(-0.1 + lx, 0.12, c * -0.1, -0.1 + lx, hipY - 0.08, c * -0.2, 0.11, 'legs'); test(0.1 + lx, 0.12, c * 0.05, 0.1 + lx, hipY - 0.08, c * -0.3, 0.11, 'legs');
  return best;
}
