// Builds a level from simple instructions (boxes, walls with openings, stairs, props)
// and produces: merged render meshes, one fast collision mesh (BVH), and gameplay markers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import type { Assets } from '../core/assets';
import { MATS, SURFACES, getMaterial, type MatDef, type MatName } from './materials';
import type { Surface } from '../core/audio';

export interface Opening { at: number; width: number; bottom?: number; top?: number }
export interface BoxOpts { collide?: boolean; visual?: boolean; rotY?: number; shadow?: boolean; surf?: Surface }
export interface TargetSpot { pos: THREE.Vector3; rotY: number; group: string }
export interface Site { name: string; min: THREE.Vector3; max: THREE.Vector3; center: THREE.Vector3 }
export interface LevelData {
  /** Spawn points: team 0 (blue / attackers), team 1 (orange / defenders in the open), def (defenders inside for bomb mode), ffa (anywhere). */
  spawns: { t0: THREE.Vector3[]; t1: THREE.Vector3[]; def: THREE.Vector3[]; ffa: THREE.Vector3[] }; sites: Site[];
  group: THREE.Group;
  collider: THREE.Mesh; bvh: MeshBVH; surfAttr: Uint8Array;
  targets: TargetSpot[];
  spawn: { pos: THREE.Vector3; yaw: number };
  bounds: THREE.Box3;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();

export class LevelBuilder {
  group = new THREE.Group();
  targets: TargetSpot[] = [];
  spawn = { pos: new THREE.Vector3(), yaw: 0 };
  spawns = { t0: [] as THREE.Vector3[], t1: [] as THREE.Vector3[], def: [] as THREE.Vector3[], ffa: [] as THREE.Vector3[] }; sites: Site[] = [];
  spawnAt(kind: 't0' | 't1' | 'def' | 'ffa', pts: [number, number][], y = 0) { for (const [x, z] of pts) this.spawns[kind].push(new THREE.Vector3(x, y, z)); }
  site(name: string, x0: number, z0: number, x1: number, z1: number, y = 0) { const min = new THREE.Vector3(Math.min(x0, x1), y, Math.min(z0, z1)), max = new THREE.Vector3(Math.max(x0, x1), y + 2.5, Math.max(z0, z1)); this.sites.push({ name, min, max, center: min.clone().add(max).multiplyScalar(0.5).setY(y) }); }
  private visual = new Map<MatName, THREE.BufferGeometry[]>();
  private visualNoShadow = new Map<MatName, THREE.BufferGeometry[]>();
  private col: THREE.BufferGeometry[] = [];

  constructor(private assets: Assets) {}

  /** Axis-aligned (optionally Y-rotated) box given by centre + size. UVs follow world size so textures never stretch. */
  box(mat: MatName, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, o: BoxOpts = {}) {
    const rot = o.rotY ?? 0;
    _m.compose(_p.set(cx, cy, cz), _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rot), _s);
    if (o.visual !== false) {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      const scale = (MATS[mat] as MatDef).scale;
      const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
      // Offsets keep neighbouring boxes aligned when unrotated.
      const ox = rot ? 0 : cx, oy = cy, oz = rot ? 0 : cz;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + ox, y = pos.getY(i) + oy, z = pos.getZ(i) + oz;
        const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
        if (nx > 0.5) uv.setXY(i, z / scale, y / scale);
        else if (ny > 0.5) uv.setXY(i, x / scale, z / scale);
        else uv.setXY(i, x / scale, y / scale);
      }
      g.applyMatrix4(_m);
      const map = o.shadow === false ? this.visualNoShadow : this.visual;
      if (!map.has(mat)) map.set(mat, []);
      map.get(mat)!.push(g);
    }
    if (o.collide !== false) this.collideBox(o.surf ?? (MATS[mat] as MatDef).surf, _m, sx, sy, sz);
  }
  /** Box from min/max corners. */
  slab(mat: MatName, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: BoxOpts = {}) {
    this.box(mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), o);
  }
  private collideBox(surf: Surface, m: THREE.Matrix4, sx: number, sy: number, sz: number) {
    const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    g.applyMatrix4(m);
    this.tagSurf(g, surf);
    this.col.push(g);
  }
  private tagSurf(g: THREE.BufferGeometry, surf: Surface) {
    const n = g.attributes.position.count;
    g.setAttribute('surf', new THREE.BufferAttribute(new Uint8Array(n).fill(SURFACES.indexOf(surf)), 1));
  }

  /**
   * Straight wall between two points (along X or Z) with door/window openings.
   * `at` = distance of the opening's centre from the first point.
   */
  wall(mat: MatName, x0: number, z0: number, x1: number, z1: number, y0: number, h: number, thick: number, openings: Opening[] = [], o: BoxOpts = {}) {
    const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
    const len = alongX ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
    const dir = alongX ? Math.sign(x1 - x0) : Math.sign(z1 - z0);
    const piece = (a: number, b: number, yb: number, yt: number) => {
      if (b - a < 0.01 || yt - yb < 0.01) return;
      const c = (a + b) / 2, w = b - a;
      if (alongX) this.box(mat, x0 + dir * c, (yb + yt) / 2, z0, w, yt - yb, thick, o);
      else this.box(mat, x0, (yb + yt) / 2, z0 + dir * c, thick, yt - yb, w, o);
    };
    const ops = [...openings].sort((a, b) => a.at - b.at);
    let cur = 0;
    for (const op of ops) {
      const a = op.at - op.width / 2, b = op.at + op.width / 2;
      piece(cur, a, y0, y0 + h);
      const bot = op.bottom ?? 0, top = op.top ?? 2.1;
      piece(a, b, y0, y0 + bot);          // sill under a window
      piece(a, b, y0 + top, y0 + h);      // lintel above
      cur = b;
    }
    piece(cur, len, y0, y0 + h);
  }

  /** Staircase climbing along +X or +Z (dir), with an invisible smooth ramp for walking. */
  stairs(mat: MatName, x: number, y: number, z: number, width: number, rise: number, run: number, axis: 'x' | 'z', dirSign: 1 | -1, steps = Math.round(rise / 0.18)) {
    const sh = rise / steps, sd = run / steps;
    for (let i = 0; i < steps; i++) {
      const c = (i + 0.5) * sd * dirSign, cy = y + (i + 0.5) * sh;
      if (axis === 'x') this.box(mat, x + c, cy, z, sd, sh, width, { collide: false });
      else this.box(mat, x, cy, z + c, width, sh, sd, { collide: false });
    }
    // Ramp collider: a thin box tilted to match the stairs.
    const len = Math.hypot(rise, run), ang = Math.atan2(rise, run);
    const g = new THREE.BoxGeometry(axis === 'x' ? len : width, 0.1, axis === 'x' ? width : len).toNonIndexed();
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    const e = new THREE.Euler(axis === 'z' ? -ang * dirSign : 0, 0, axis === 'x' ? ang * dirSign : 0);
    const mid = run / 2 * dirSign;
    _m.compose(_p.set(axis === 'x' ? x + mid : x, y + rise / 2 - 0.05 * Math.cos(ang), axis === 'z' ? z + mid : z), new THREE.Quaternion().setFromEuler(e), _s);
    g.applyMatrix4(_m);
    this.tagSurf(g, (MATS[mat] as MatDef).surf);
    this.col.push(g);
  }

  /** Place a loaded 3D model. Collision is a box fitted to the model (or none). */
  prop(name: string, x: number, y: number, z: number, rotY = 0, o: { scale?: number; collide?: boolean; surf?: Surface; rot?: THREE.Euler } = {}) {
    const obj = this.assets.model(name).clone(true);
    const s = o.scale ?? 1;
    obj.position.set(x, y, z); obj.scale.setScalar(s);
    if (o.rot) obj.rotation.copy(o.rot); else obj.rotation.y = rotY;
    obj.updateMatrixWorld(true);
    this.group.add(obj);
    if (o.collide !== false) {
      // Fit the collision box in the prop's own space so rotation is respected.
      const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
      const bb = new THREE.Box3();
      obj.traverse((c) => {
        const mesh = c as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.computeBoundingBox();
        const b = mesh.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
        bb.union(b);
      });
      const size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
      const m = new THREE.Matrix4().multiplyMatrices(obj.matrixWorld, new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
      this.collideBox(o.surf ?? 'wood', m, size.x, size.y, size.z);
    }
    return obj;
  }
  target(x: number, y: number, z: number, rotY: number, group = 'course') { this.targets.push({ pos: new THREE.Vector3(x, y, z), rotY, group }); }
  add(o: THREE.Object3D) { this.group.add(o); }
  assetsMat(name: MatName) { return getMaterial(this.assets, name); }

  build(): LevelData {
    const mk = (map: Map<MatName, THREE.BufferGeometry[]>, shadow: boolean) => {
      for (const [name, geos] of map) {
        const merged = mergeGeometries(geos, false)!;
        geos.forEach((g) => g.dispose());
        const mesh = new THREE.Mesh(merged, getMaterial(this.assets, name));
        mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.name = 'static:' + name;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
      }
    };
    mk(this.visual, true); mk(this.visualNoShadow, false);
    const colGeo = mergeGeometries(this.col, false)!;
    this.col.forEach((g) => g.dispose());
    // Give the collision mesh an index so the BVH can reorder triangles while vertices stay put.
    const n = colGeo.attributes.position.count;
    const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i;
    colGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    const bvh = new MeshBVH(colGeo);
    (colGeo as any).boundsTree = bvh;
    const collider = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ visible: false }));
    collider.visible = false;
    colGeo.computeBoundingBox();
    return {
      group: this.group, collider, bvh, surfAttr: colGeo.attributes.surf.array as Uint8Array,
      targets: this.targets, spawn: this.spawn, spawns: this.spawns, sites: this.sites, bounds: colGeo.boundingBox!.clone(),
    };
  }
}
