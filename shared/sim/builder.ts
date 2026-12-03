// Builds a level from simple instructions (boxes, walls with openings, stairs, props, doors)
// and produces: geometry to draw, one fast collision mesh (BVH), and gameplay markers.
// Runs in the browser and on the server, so both agree exactly on where the walls are.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { MATS, SURFACES, type MatDef, type MatName, type Surface } from './mats';
import BOUNDS from '../modelBounds.json';

/** What the builder needs from the game to make things visible. On the server there is none, and only collision is built. */
export interface BuilderHost { model(name: string): THREE.Object3D }
export interface DoorSpot { hinge: THREE.Vector3; width: number; height: number; rotY: number; swing: number }
export interface BreakSpot { pos: THREE.Vector3; size: THREE.Vector3; rotY: number; hp: number; mat: MatName }
export interface VisualBatch { mat: MatName; geo: THREE.BufferGeometry; shadow: boolean }

export interface Opening { at: number; width: number; bottom?: number; top?: number }
export interface BoxOpts { collide?: boolean; visual?: boolean; rotY?: number; shadow?: boolean; surf?: Surface; rot?: THREE.Euler }
export interface GlassSpot { pos: THREE.Vector3; w: number; h: number; rotY: number }
export interface LightSpot { pos: THREE.Vector3; color: number; intensity: number; range: number; flicker: boolean; fixture: 'ceiling' | 'none' | 'wall' }
export interface ShaftSpot { pos: THREE.Vector3; w: number; h: number; normal: THREE.Vector3 }
export interface TargetSpot { pos: THREE.Vector3; rotY: number; group: string }
export interface Site { name: string; min: THREE.Vector3; max: THREE.Vector3; center: THREE.Vector3 }
/** Things that catch fire when shot: petrol cans burn, barrels burn longer, gas bottles burn then explode. */
export interface FuelSpot { pos: THREE.Vector3; kind: 'can' | 'barrel' | 'tank'; r: number; obj: THREE.Object3D }
const FUEL: Record<string, { kind: FuelSpot['kind']; h: number; r: number }> = { metal_jerrycan: { kind: 'can', h: 0.24, r: 0.42 }, Barrel_01: { kind: 'barrel', h: 0.45, r: 0.55 }, propane_tank: { kind: 'tank', h: 0.35, r: 0.42 } };
export interface LevelData {
  /** Spawn points: team 0 (blue / attackers), team 1 (orange / defenders in the open), def (defenders inside for bomb mode), ffa (anywhere). */
  spawns: { t0: THREE.Vector3[]; t1: THREE.Vector3[]; def: THREE.Vector3[]; ffa: THREE.Vector3[] }; sites: Site[];
  glass: GlassSpot[]; lights: LightSpot[]; shafts: ShaftSpot[]; statics: THREE.Mesh[]; props: THREE.Object3D[];
  fuel: FuelSpot[]; doors: DoorSpot[]; breakables: BreakSpot[]; visuals: VisualBatch[]; decor: (() => THREE.Object3D)[];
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
  /** Scenery outside the playable area still counts for map bounds; this limits where the AI grid is built. */
  playArea: THREE.Box3 | null = null;
  site(name: string, x0: number, z0: number, x1: number, z1: number, y = 0) { const min = new THREE.Vector3(Math.min(x0, x1), y, Math.min(z0, z1)), max = new THREE.Vector3(Math.max(x0, x1), y + 2.5, Math.max(z0, z1)); this.sites.push({ name, min, max, center: min.clone().add(max).multiplyScalar(0.5).setY(y) }); }
  private visual = new Map<MatName, THREE.BufferGeometry[]>();
  private visualNoShadow = new Map<MatName, THREE.BufferGeometry[]>();
  private col: THREE.BufferGeometry[] = [];
  glassSpots: GlassSpot[] = []; lights: LightSpot[] = []; shafts: ShaftSpot[] = []; props: THREE.Object3D[] = []; fuel: FuelSpot[] = [];
  /** Extra vertices on big surfaces so baked light can vary smoothly across them. */
  tess = 0.9;

  doors: DoorSpot[] = []; breakables: BreakSpot[] = []; private decorFns: (() => THREE.Object3D)[] = [];
  constructor(private host: BuilderHost | null) {}
  get headless() { return !this.host; }

  /** Axis-aligned (optionally Y-rotated) box given by centre + size. UVs follow world size so textures never stretch. */
  box(mat: MatName, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, o: BoxOpts = {}) {
    const rot = o.rotY ?? 0;
    if (o.rot) _m.compose(_p.set(cx, cy, cz), _q.setFromEuler(o.rot), _s); else _m.compose(_p.set(cx, cy, cz), _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rot), _s);
    if (o.visual !== false && this.host) {
      const seg = (v: number) => (v > 1.2 ? Math.min(28, Math.ceil(v / this.tess)) : 1);
      const g = new THREE.BoxGeometry(sx, sy, sz, seg(sx), seg(sy), seg(sz));
      const scale = (MATS[mat] as MatDef).scale;
      const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
      // Offsets keep neighbouring boxes aligned when unrotated.
      const free = rot !== 0 || !!o.rot, ox = free ? 0 : cx, oy = o.rot ? 0 : cy, oz = free ? 0 : cz;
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

  /** Place a 3D model. Collision is a box fitted to the model's known size (or none). */
  prop(name: string, x: number, y: number, z: number, rotY = 0, o: { scale?: number; collide?: boolean; surf?: Surface; rot?: THREE.Euler } = {}) {
    const obj = this.host ? this.host.model(name).clone(true) : new THREE.Object3D();
    const s = o.scale ?? 1;
    obj.position.set(x, y, z); obj.scale.setScalar(s);
    if (o.rot) obj.rotation.copy(o.rot); else obj.rotation.y = rotY;
    obj.updateMatrixWorld(true);
    if (this.host) { this.group.add(obj); this.props.push(obj); }
    const fk = FUEL[name]; if (fk) this.fuel.push({ pos: new THREE.Vector3(x, y + fk.h * s, z), kind: fk.kind, r: fk.r * s, obj });
    const bb = (BOUNDS as unknown as Record<string, number[]>)[name];
    if (o.collide !== false && bb) {
      const m = new THREE.Matrix4().multiplyMatrices(obj.matrixWorld, new THREE.Matrix4().makeTranslation((bb[0] + bb[3]) / 2, (bb[1] + bb[4]) / 2, (bb[2] + bb[5]) / 2));
      // collideBox takes sizes in the prop's own space; the matrix carries rotation and scale
      this.collideBox(o.surf ?? 'wood', m, bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2]);
    }
    return obj;
  }
  /** Any custom shape (e.g. gable ends). UVs must already be set. */
  geom(mat: MatName, g: THREE.BufferGeometry, collide = true) {
    const vis = g.index ? g.toNonIndexed() : g; if (this.host) { if (!this.visual.has(mat)) this.visual.set(mat, []); this.visual.get(mat)!.push(vis); }
    if (collide) { const c = vis.clone(); c.deleteAttribute('uv'); c.deleteAttribute('normal'); this.tagSurf(c, (MATS[mat] as MatDef).surf); this.col.push(c); }
  }
  /** Breakable window pane. rotY 0 = pane faces along Z (wall runs along X). */
  glass(x: number, y: number, z: number, w: number, h: number, rotY = 0) { this.glassSpots.push({ pos: new THREE.Vector3(x, y, z), w, h, rotY }); }
  /** Indoor lamp. */
  light(x: number, y: number, z: number, o: { color?: number; intensity?: number; range?: number; flicker?: boolean; fixture?: 'ceiling' | 'none' | 'wall' } = {}) { this.lights.push({ pos: new THREE.Vector3(x, y, z), color: o.color ?? 0xffe2b8, intensity: o.intensity ?? 9, range: o.range ?? 8, flicker: !!o.flicker, fixture: o.fixture ?? 'ceiling' }); }
  /** Opening that sunlight can pour through (for visible light shafts). `normal` points outdoors. */
  shaft(x: number, y: number, z: number, w: number, h: number, nx: number, nz: number) { this.shafts.push({ pos: new THREE.Vector3(x, y, z), w, h, normal: new THREE.Vector3(nx, 0, nz) }); }
  target(x: number, y: number, z: number, rotY: number, group = 'course') { this.targets.push({ pos: new THREE.Vector3(x, y, z), rotY, group }); }
  /** Something purely decorative, only created where the game is actually drawn. */
  decor(fn: () => THREE.Object3D) { if (this.host) this.decorFns.push(fn); }
  /** A door that can be opened, closed and kicked. The leaf runs from the hinge along rotY; swing = +1 / -1 picks which way it opens. */
  door(hx: number, y: number, hz: number, rotY: number, swing = 1, width = 0.9, height = 2.04) { this.doors.push({ hinge: new THREE.Vector3(hx, y, hz), width, height, rotY, swing }); }
  /** Something that can be shot, bashed or blown apart (barricades, thin partition walls). */
  breakable(mat: MatName, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rotY = 0, hp = 220) { this.breakables.push({ pos: new THREE.Vector3(cx, cy, cz), size: new THREE.Vector3(sx, sy, sz), rotY, hp, mat }); }

  build(): LevelData {
    const visuals: VisualBatch[] = [];
    const mk = (map: Map<MatName, THREE.BufferGeometry[]>, shadow: boolean) => {
      for (const [name, geos] of map) { const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)), false)!; geos.forEach((g) => g.dispose()); visuals.push({ mat: name, geo: merged, shadow }); }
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
      targets: this.targets, spawn: this.spawn, spawns: this.spawns, sites: this.sites, glass: this.glassSpots, lights: this.lights, shafts: this.shafts, statics: [], props: this.props, bounds: colGeo.boundingBox!.clone(),
      fuel: this.fuel, doors: this.doors, breakables: this.breakables, visuals, decor: this.decorFns,
    };
  }
}
