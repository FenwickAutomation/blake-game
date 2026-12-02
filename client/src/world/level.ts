import * as THREE from 'three';
import type { Assets } from '../core/assets';
import type { Gfx } from '../gfx/renderer';
import { LevelBuilder, type LevelData } from './builder';
import { SURFACES, patchBake } from './materials';
import type { Surface } from '../core/audio';
import { NavGrid } from './nav';
import { bakeProbes, bakeStatics } from './bake';
import type { MapDef } from './maps';

export interface RayHit { point: THREE.Vector3; normal: THREE.Vector3; dist: number; surf: Surface; /** true when the ray hit the inside of a surface (it started inside something) */ back: boolean }
interface Pane { mesh: THREE.Mesh; pos: THREE.Vector3; n: THREE.Vector3; r: THREE.Vector3; w: number; h: number; broken: boolean }
const _ray = new THREE.Ray(), _v = new THREE.Vector3();

/** A loaded, playable map: scenery, lighting, sky, glass, atmosphere and collision queries. */
export class Level {
  data!: LevelData;
  sun!: THREE.DirectionalLight;
  nav!: NavGrid; timing = '';
  private lamps: { light: THREE.PointLight; base: number; flicker: boolean; mat: THREE.MeshStandardMaterial | null }[] = [];
  private panes: Pane[] = []; private probes!: { light: Float32Array; lamp: Float32Array; sky: Float32Array };
  private extras: THREE.Object3D[] = []; private dust: THREE.ShaderMaterial | null = null;
  onGlassBreak: (pos: THREE.Vector3, normal: THREE.Vector3, w: number, h: number) => void = () => {};
  private constructor(public info: MapDef, private scene: THREE.Scene) {}

  static async load(info: MapDef, assets: Assets, gfx: Gfx, stage: (label: string) => void = () => {}): Promise<Level> {
    const lv = new Level(info, gfx.scene), scene = gfx.scene;
    const [hdr, sky] = await Promise.all([assets.hdr(info.hdr), assets.textureAsync(info.sky), assets.loadModels(info.models)]);
    const T0 = performance.now(); stage('Building map');
    const b = new LevelBuilder(assets);
    info.build(b);
    lv.data = b.build();
    lv.nav = new NavGrid(lv, lv.data.spawn.pos);
    stage('Baking light');
    await new Promise((r) => setTimeout(r, 30));
    const sunDir = info.sunDir.clone().normalize();
    const T1 = performance.now(); await bakeStatics(lv, sunDir, (f) => stage('Baking light ' + Math.round(f * 100) + '%')); lv.probes = bakeProbes(lv, sunDir);
    lv.timing = `build+nav ${Math.round(T1 - T0)}ms, bake ${Math.round(performance.now() - T1)}ms`;
    // props take the light level of the spot they stand on
    for (const p of lv.data.props) { const u = { value: lv.bakeAt(p.position) }; p.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const mat = (m.material as THREE.Material).clone(); patchBake(mat, u); m.material = mat; } }); }
    await assets.settled();
    scene.add(lv.data.group);

    // sky + image-based lighting
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(gfx.renderer);
    scene.environment = pm.fromEquirectangular(hdr).texture; hdr.dispose(); pm.dispose();
    sky.mapping = THREE.EquirectangularReflectionMapping; sky.colorSpace = THREE.SRGBColorSpace;
    scene.background = sky; scene.backgroundIntensity = 1.0; scene.environmentIntensity = info.envIntensity;
    scene.fog = new THREE.FogExp2(info.fog[0], info.fog[1]);
    // sun
    const sun = lv.sun = new THREE.DirectionalLight(info.sunColor, info.sunIntensity);
    const c = lv.data.bounds.getCenter(new THREE.Vector3()), half = Math.max(lv.data.bounds.max.x - lv.data.bounds.min.x, lv.data.bounds.max.z - lv.data.bounds.min.z) / 2 + 6;
    sun.position.copy(c).addScaledVector(sunDir, 70); sun.target.position.copy(c); sun.castShadow = true;
    const sc = sun.shadow.camera; sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 5; sc.far = 150; sc.updateProjectionMatrix();
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 2.2;
    const fill = new THREE.HemisphereLight(0xcfdcf0, 0x8d8474, info.fill);
    lv.add(sun, sun.target, fill); gfx.registerSun(sun);
    // lamps
    const lampGeo = new THREE.CylinderGeometry(0.17, 0.2, 0.07, 18);
    for (const l of lv.data.lights) {
      let mat: THREE.MeshStandardMaterial | null = null;
      if (l.fixture === 'ceiling') { mat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: l.color, emissiveIntensity: 5, roughness: 0.5 }); const m = new THREE.Mesh(lampGeo, mat); m.position.copy(l.pos); lv.add(m); }
      if (!l.flicker) continue; // steady lamps are baked into the scenery; only flickering ones need a live light
      const pl = new THREE.PointLight(l.color, l.intensity * 1.2, l.range, 1.8); pl.position.copy(l.pos); pl.position.y -= l.fixture === 'ceiling' ? 0.22 : 0; lv.add(pl);
      lv.lamps.push({ light: pl, base: l.intensity * 1.2, flicker: true, mat });
    }
    // breakable glass
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xbfd6e0, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.22, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
    for (const g of lv.data.glass) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.h), glassMat); mesh.position.copy(g.pos); mesh.rotation.y = g.rotY; mesh.renderOrder = 2; lv.add(mesh);
      lv.panes.push({ mesh, pos: g.pos, n: new THREE.Vector3(Math.sin(g.rotY), 0, Math.cos(g.rotY)), r: new THREE.Vector3(Math.cos(g.rotY), 0, -Math.sin(g.rotY)), w: g.w, h: g.h, broken: false });
    }
    lv.buildShafts(sunDir); lv.buildDust();
    return lv;
  }
  private add(...o: THREE.Object3D[]) { for (const x of o) { this.scene.add(x); this.extras.push(x); } }

  /** Faint beams where sunlight pours through windows and doors. */
  private buildShafts(sun: THREE.Vector3) {
    const pos: number[] = [], col: number[] = [], L = sun.clone().negate();
    for (const s of this.data.shafts) {
      const facing = s.normal.dot(sun); if (facing < 0.12 || s.w > 2.6) continue;
      const t = new THREE.Vector3(-s.normal.z, 0, s.normal.x), len = Math.min(5.5, (s.pos.y + s.h / 2 + 0.2) / Math.max(0.2, sun.y)), k = Math.min(1, facing * 1.6);
      const corner = (sx: number, sy: number) => s.pos.clone().addScaledVector(t, sx * s.w / 2).add(new THREE.Vector3(0, sy * s.h / 2, 0));
      const quad = (a: THREE.Vector3, b: THREE.Vector3) => { const a2 = a.clone().addScaledVector(L, len), b2 = b.clone().addScaledVector(L, len); for (const [p, c] of [[a, k], [b, k], [b2, 0], [a, k], [b2, 0], [a2, 0]] as [THREE.Vector3, number][]) { pos.push(p.x, p.y, p.z); col.push(c, c * 0.93, c * 0.8); } };
      quad(corner(-1, 1), corner(1, 1)); quad(corner(-1, -1), corner(1, -1)); quad(corner(-1, -1), corner(-1, 1)); quad(corner(1, -1), corner(1, 1)); quad(corner(0, -1), corner(0, 1)); quad(corner(-1, 0), corner(1, 0));
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(0.04, 0.04, 0.04), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    m.frustumCulled = false; m.renderOrder = 3; this.add(m);
  }
  /** Dust drifting in the air around the camera. */
  private buildDust() {
    const N = 320, S = 12, p = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) p[i] = Math.random() * S;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const mat = this.dust = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uScale: { value: 500 }, uLight: { value: 1 } },
      vertexShader: `uniform vec3 uCam; uniform float uTime; uniform float uScale; varying float vA; void main(){ vec3 p = position + vec3(sin(uTime*0.11+position.y)*0.5, -uTime*0.035, cos(uTime*0.09+position.x)*0.5); p = mod(p - uCam, ${S.toFixed(1)}) - ${(S / 2).toFixed(1)} + uCam; vec4 mv = viewMatrix * vec4(p,1.0); float d = -mv.z; vA = smoothstep(${(S / 2).toFixed(1)}, ${(S / 2 - 2).toFixed(1)}, length(p-uCam)) * smoothstep(0.3, 1.2, d); gl_PointSize = 0.012 * uScale / max(0.3, d); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'uniform float uLight; varying float vA; void main(){ float d = length(gl_PointCoord-0.5)*2.0; float a = smoothstep(1.0,0.0,d)*vA; gl_FragColor = vec4(vec3(1.0,0.96,0.88)*uLight, a*0.5); }' });
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; this.add(pts);
  }

  update(time: number, cam?: THREE.PerspectiveCamera) {
    for (const l of this.lamps) {
      if (!l.flicker) continue;
      const n = Math.sin(time * 31) * Math.sin(time * 7.3) + Math.sin(time * 53.7) * 0.5, k = n > 1.05 ? 0.15 : 1;
      l.light.intensity = l.base * k; if (l.mat) l.mat.emissiveIntensity = 5 * k;
    }
    if (this.dust && cam) { const u = this.dust.uniforms; u.uCam.value.copy(cam.position); u.uTime.value = time; u.uScale.value = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)); u.uLight.value = 0.25 + this.light(cam.position) * 0.75; }
  }
  /** How bright a spot is overall (0 = dark room, 1 = open daylight), counting lamps. */
  light(p: THREE.Vector3): number { const id = this.nav.nearest(p, 3); return id >= 0 ? Math.min(1, this.probes.light[id] + this.probes.lamp[id] * 0.35) : 1; }
  /** Baked light pair for shading a moving object standing at p: (sky + bounce, lamp). */
  bakeAt(p: THREE.Vector3, out = new THREE.Vector2()): THREE.Vector2 { const id = this.nav.nearest(p, 3); return id >= 0 ? out.set(this.probes.light[id], this.probes.lamp[id]) : out.set(1, 0); }
  /** How much open sky a spot can see (0 = fully indoors). */
  skyAt(p: THREE.Vector3): number { const id = this.nav.nearest(p, 3); return id >= 0 ? this.probes.sky[id] : 1; }

  /** First solid thing a ray hits (bullets, line of sight, ground checks). */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 500): RayHit | null {
    _ray.origin.copy(origin); _ray.direction.copy(dir);
    const h = this.data.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, maxDist);
    if (!h || !h.face) return null;
    const idx = this.data.collider.geometry.index!;
    const surf = SURFACES[this.data.surfAttr[idx.getX(h.faceIndex! * 3)]] ?? 'concrete';
    const normal = h.face.normal.clone(); const back = normal.dot(dir) > 0; if (back) normal.negate();
    return { point: h.point.clone(), normal, dist: h.distance, surf, back };
  }
  /** Quick yes/no: is there a clear line between two points? */
  clear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _ray.origin.copy(a); _ray.direction.copy(b).sub(a); const d = _ray.direction.length(); if (d < 1e-4) return true; _ray.direction.divideScalar(d);
    return !this.data.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, d - 0.05);
  }
  /** Break any window panes a bullet (or body) passes through within maxDist. */
  shootGlass(o: THREE.Vector3, dir: THREE.Vector3, maxDist: number) {
    for (const p of this.panes) {
      if (p.broken) continue; const dn = dir.dot(p.n); if (Math.abs(dn) < 1e-4) continue;
      const t = _v.copy(p.pos).sub(o).dot(p.n) / dn; if (t < 0 || t > maxDist) continue;
      _v.copy(o).addScaledVector(dir, t).sub(p.pos); if (Math.abs(_v.dot(p.r)) > p.w / 2 || Math.abs(_v.y) > p.h / 2) continue;
      this.breakPane(p, dn > 0 ? p.n : _v.copy(p.n).negate().clone());
    }
  }
  private breakPane(p: Pane, normal: THREE.Vector3) { p.broken = true; p.mesh.visible = false; this.onGlassBreak(p.pos, normal, p.w, p.h); }
  resetGlass() { for (const p of this.panes) { p.broken = false; p.mesh.visible = true; } }
  dispose() {
    this.scene.remove(this.data.group); for (const x of this.extras) this.scene.remove(x);
    const kill = (o: THREE.Object3D) => o.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh && !m.name.startsWith('static:') === false) m.geometry.dispose(); });
    kill(this.data.group); this.data.collider.geometry.dispose();
    (this.scene.environment as THREE.Texture | null)?.dispose(); (this.scene.background as THREE.Texture | null)?.dispose?.();
  }
}
