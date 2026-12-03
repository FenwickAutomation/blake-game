// Navigation map for the AI: a fine multi-level grid of walkable spots built automatically from the
// level's collision mesh. Handles stairs, ramps and upper floors. Also knows which spots are next to cover.
import * as THREE from 'three';
import type { SimWorld } from './world';

const CS = 0.4, STEP = 0.36, R = 0.33; // doorways must be at least 1.1 m wide so a grid line always passes through
const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);

export class NavGrid {
  x: Float32Array; y: Float32Array; z: Float32Array;
  /** 8 neighbour ids per node (-1 = none). */
  nb: Int32Array;
  /** Nodes touching an obstacle: candidates for cover. */
  edge: number[] = [];
  count = 0;
  private cells = new Map<number, number[]>();
  private x0: number; private z0: number; private nx: number; private nz: number;
  // A* scratch
  private g!: Float32Array; private f!: Float32Array; private from!: Int32Array; private stamp!: Uint32Array; private closed!: Uint32Array; private run = 0;

  constructor(private level: SimWorld, seed: THREE.Vector3) {
    const bb = level.data.bounds;
    this.x0 = bb.min.x + 0.6; this.z0 = bb.min.z + 0.6;
    this.nx = Math.floor((bb.max.x - 0.6 - this.x0) / CS) + 1; this.nz = Math.floor((bb.max.z - 0.6 - this.z0) / CS) + 1;
    const xs: number[] = [], ys: number[] = [], zs: number[] = [], top = bb.max.y + 0.5;
    const key = (ix: number, iz: number) => ix + iz * this.nx;
    // 1. find every walkable surface under each grid column
    for (let iz = 0; iz < this.nz; iz++) for (let ix = 0; ix < this.nx; ix++) {
      const x = this.x0 + ix * CS, z = this.z0 + iz * CS; let from = top;
      for (let guard = 0; guard < 16 && from > -0.3; guard++) {
        const h = level.rayStatic(_o.set(x, from, z), DOWN, from + 1); if (!h) break;
        from = h.point.y - 0.05;
        if (h.back || h.normal.y < 0.7 || h.point.y < -0.2) continue;
        if (!this.fits(x, h.point.y, z)) continue;
        const id = xs.length; xs.push(x); ys.push(h.point.y); zs.push(z);
        const k = key(ix, iz); const list = this.cells.get(k); if (list) list.push(id); else this.cells.set(k, [id]);
        from = h.point.y - 1.0;
      }
    }
    // 2. link neighbours that are a small step apart in height
    const n = xs.length, nb = new Int32Array(n * 8).fill(-1);
    const at = (ix: number, iz: number, y: number) => { if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return -1; const l = this.cells.get(key(ix, iz)); if (!l) return -1; for (const id of l) if (Math.abs(ys[id] - y) <= STEP) return id; return -1; };
    for (let id = 0; id < n; id++) {
      const ix = Math.round((xs[id] - this.x0) / CS), iz = Math.round((zs[id] - this.z0) / CS);
      for (let d = 0; d < 4; d++) nb[id * 8 + d] = at(ix + DIRS[d][0], iz + DIRS[d][1], ys[id]);
      for (let d = 4; d < 8; d++) { // diagonals only when both straight steps are open (no corner cutting)
        const a = at(ix + DIRS[d][0], iz, ys[id]), b = at(ix, iz + DIRS[d][1], ys[id]);
        if (a >= 0 && b >= 0) nb[id * 8 + d] = at(ix + DIRS[d][0], iz + DIRS[d][1], ys[id]);
      }
    }
    // 3. keep only what can be reached from the spawn (drops roofs, crate tops...)
    const keep = new Uint8Array(n); let start = -1, best = 1e9;
    for (let id = 0; id < n; id++) { const dd = (xs[id] - seed.x) ** 2 + (zs[id] - seed.z) ** 2 + (ys[id] - seed.y) ** 2 * 4; if (dd < best) { best = dd; start = id; } }
    const stack = start >= 0 ? [start] : []; if (start >= 0) keep[start] = 1;
    while (stack.length) { const c = stack.pop()!; for (let d = 0; d < 8; d++) { const m = nb[c * 8 + d]; if (m >= 0 && !keep[m]) { keep[m] = 1; stack.push(m); } } }
    const remap = new Int32Array(n).fill(-1); let cnt = 0; for (let id = 0; id < n; id++) if (keep[id]) remap[id] = cnt++;
    this.count = cnt; this.x = new Float32Array(cnt); this.y = new Float32Array(cnt); this.z = new Float32Array(cnt); this.nb = new Int32Array(cnt * 8);
    for (let id = 0; id < n; id++) { const r = remap[id]; if (r < 0) continue; this.x[r] = xs[id]; this.y[r] = ys[id]; this.z[r] = zs[id]; let open = 0; for (let d = 0; d < 8; d++) { const m = nb[id * 8 + d]; this.nb[r * 8 + d] = m >= 0 ? remap[m] : -1; if (d < 4 && m >= 0) open++; } if (open < 4) this.edge.push(r); }
    for (const [k, l] of this.cells) { const m = l.map((id) => remap[id]).filter((v) => v >= 0); if (m.length) this.cells.set(k, m); else this.cells.delete(k); }
    this.g = new Float32Array(cnt); this.f = new Float32Array(cnt); this.from = new Int32Array(cnt); this.stamp = new Uint32Array(cnt); this.closed = new Uint32Array(cnt);
  }
  /** Could a standing person fit here? */
  private fits(x: number, y: number, z: number) {
    const lv = this.level;
    if (lv.rayStatic(_o.set(x, y + 0.35, z), UP, 1.45)) return false;
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; if (lv.rayStatic(_o.set(x, y + 0.5, z), _d.set(Math.cos(a), 0, Math.sin(a)), R)) return false; }
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; if (lv.rayStatic(_o.set(x, y + 1.25, z), _d.set(Math.cos(a), 0, Math.sin(a)), R)) return false; }
    return true;
  }
  pos(id: number, out = new THREE.Vector3()) { return out.set(this.x[id], this.y[id], this.z[id]); }
  /** Closest node to a position (-1 if nothing within ~1.6 m). */
  nearest(p: THREE.Vector3, reach = 4): number {
    const ix = Math.round((p.x - this.x0) / CS), iz = Math.round((p.z - this.z0) / CS); let best = -1, bd = 1e9;
    for (let r = 0; r <= reach; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const l = this.cells.get(ix + dx + (iz + dz) * this.nx); if (!l || ix + dx < 0 || ix + dx >= this.nx) continue;
        for (const id of l) { const dy = this.y[id] - p.y; if (Math.abs(dy) > 1.3) continue; const dd = (this.x[id] - p.x) ** 2 + (this.z[id] - p.z) ** 2 + dy * dy * 2; if (dd < bd) { bd = dd; best = id; } }
      }
      if (best >= 0 && r >= 1) break;
    }
    return best;
  }
  /** Floor height under a point if it is walkable, else null. */
  floor(p: THREE.Vector3): number | null { const id = this.nearest(p, 1); return id >= 0 && Math.abs(this.x[id] - p.x) < CS && Math.abs(this.z[id] - p.z) < CS ? this.y[id] : null; }
  random(out = new THREE.Vector3()) { return this.pos(Math.floor(Math.random() * this.count), out); }

  /** Shortest walkable route (A*), smoothed into a few straight legs. */
  findPath(from: THREE.Vector3, to: THREE.Vector3, avoid?: (id: number) => number): THREE.Vector3[] | null {
    const s = this.nearest(from), e = this.nearest(to); if (s < 0 || e < 0) return null;
    if (s === e) return [to.clone()];
    const run = ++this.run, heap: number[] = [], g = this.g, f = this.f, st = this.stamp, cl = this.closed, x = this.x, y = this.y, z = this.z;
    const h = (i: number) => Math.hypot(x[i] - x[e], z[i] - z[e]) + Math.abs(y[i] - y[e]) * 1.5;
    const push = (i: number) => { heap.push(i); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (f[heap[p]] <= f[heap[c]]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l; if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    g[s] = 0; f[s] = h(s); st[s] = run; this.from[s] = -1; push(s);
    let found = false, iter = 0;
    while (heap.length && iter++ < 60000) {
      const c = pop(); if (cl[c] === run) continue; cl[c] = run;
      if (c === e) { found = true; break; }
      for (let d = 0; d < 8; d++) {
        const m = this.nb[c * 8 + d]; if (m < 0 || cl[m] === run) continue;
        const cost = g[c] + (d < 4 ? CS : CS * 1.414) + Math.abs(y[m] - y[c]) + (avoid ? avoid(m) : 0);
        if (st[m] !== run || cost < g[m]) { g[m] = cost; f[m] = cost + h(m); st[m] = run; this.from[m] = c; push(m); }
      }
    }
    if (!found) return null;
    const ids: number[] = []; for (let c = e; c >= 0; c = this.from[c]) ids.push(c); ids.reverse();
    // string-pull: skip nodes while the straight line between them stays walkable
    const out: THREE.Vector3[] = []; let i = 0;
    while (i < ids.length - 1) {
      let j = Math.min(ids.length - 1, i + 40);
      for (; j > i + 1; j--) if (this.walkable(ids[i], ids[j])) break;
      out.push(this.pos(ids[j])); i = j;
    }
    if (out.length) out[out.length - 1].set(to.x, y[e], to.z);
    return out;
  }
  /** Can you walk in a straight line between two nodes without leaving the grid? */
  private walkable(a: number, b: number): boolean {
    this.pos(a, _a); this.pos(b, _b); const dist = _a.distanceTo(_b), steps = Math.ceil(dist / (CS * 0.5)); let y = _a.y;
    for (let i = 1; i < steps; i++) {
      const t = i / steps, px = _a.x + (_b.x - _a.x) * t, pz = _a.z + (_b.z - _a.z) * t;
      const l = this.cells.get(Math.round((px - this.x0) / CS) + Math.round((pz - this.z0) / CS) * this.nx); if (!l) return false;
      let ok = false; for (const id of l) if (Math.abs(this.y[id] - y) <= STEP) { y = this.y[id]; ok = true; break; }
      if (!ok) return false;
    }
    return Math.abs(y - _b.y) <= STEP;
  }
  /** Straight-line walk test between two positions. */
  canWalk(a: THREE.Vector3, b: THREE.Vector3) { const i = this.nearest(a, 1), j = this.nearest(b, 1); return i >= 0 && j >= 0 && this.walkable(i, j); }
}
