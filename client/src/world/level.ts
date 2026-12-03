import * as THREE from 'three';
import type { Assets } from '../core/assets';
import type { Gfx } from '../gfx/renderer';
import { getMaterial, patchBake } from './materials';
import { SimWorld, type RayHit } from '../../../shared/sim/world';
import { bakeProbes, bakeStatics } from './bake';
import { GAME_VERSION } from '../../../shared/protocol';

// Tiny browser database helper (used to remember baked lighting between visits).
function idb(): Promise<IDBDatabase | null> { return new Promise((res) => { try { const r = indexedDB.open('lewis-siege', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } }); }
async function idbGet<T>(key: string): Promise<T | null> { const db = await idb(); if (!db) return null; return new Promise((res) => { try { const r = db.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => res((r.result as T) ?? null); r.onerror = () => res(null); } catch { res(null); } }); }
async function idbSet(key: string, v: unknown) { const db = await idb(); if (!db) return; try { const st = db.transaction('kv', 'readwrite').objectStore('kv'); const all = st.getAllKeys(); all.onsuccess = () => { for (const k of all.result) if (String(k).startsWith(key.split(':').slice(0, 2).join(':') + ':') && k !== key) st.delete(k); st.put(v, key); }; } catch { /* storage full or blocked */ } }
import type { MapDef } from '../../../shared/maps';
export type { RayHit };

/** A loaded, playable map: the shared physical world plus everything you can see - scenery, lighting, sky, glass, doors, atmosphere. */
export class Level extends SimWorld {
  sun!: THREE.DirectionalLight; timing = '';
  private lamps: { light: THREE.PointLight; base: number; mat: THREE.MeshStandardMaterial | null }[] = [];
  private paneMeshes: THREE.Mesh[] = []; private doorMeshes: THREE.Group[] = []; private brkMeshes: THREE.Mesh[] = [];
  private probes!: { light: Float32Array; lamp: Float32Array; sky: Float32Array };
  private extras: THREE.Object3D[] = []; private dust: THREE.ShaderMaterial | null = null; private rain: THREE.ShaderMaterial | null = null;
  private scene!: THREE.Scene;

  static async load(info: MapDef, assets: Assets, gfx: Gfx, stage: (label: string) => void = () => {}): Promise<Level> {
    const [hdr, sky] = await Promise.all([assets.hdr(info.hdr), assets.textureAsync(info.sky), assets.loadModels(info.models)]);
    stage('Building map'); const T0 = performance.now();
    const lv = new Level(info, { model: (n) => assets.model(n) }), scene = lv.scene = gfx.scene, data = lv.data;
    for (const v of data.visuals) { const mesh = new THREE.Mesh(v.geo, getMaterial(assets, v.mat)); mesh.castShadow = v.shadow; mesh.receiveShadow = true; mesh.name = 'static:' + v.mat; mesh.matrixAutoUpdate = false; data.group.add(mesh); data.statics.push(mesh); }
    for (const fn of data.decor) data.group.add(fn());
    stage('Baking light');
    await new Promise((r) => setTimeout(r, 30));
    const sunDir = info.sunDir.clone().normalize();
    const T1 = performance.now(); {
      // The light bake is slow, so remember the result on this device and reuse it next time.
      let verts = 0; for (const m of data.statics) verts += m.geometry.attributes.position.count;
      const key = `bake:${info.id}:${GAME_VERSION}:${verts}:${lv.nav.count}:${data.lights.length}`, saved = await idbGet<{ statics: Float32Array[]; probes: Level['probes'] }>(key);
      if (saved && saved.statics.length === data.statics.length && saved.statics.every((a, i) => a.length === data.statics[i].geometry.attributes.position.count * 2)) { data.statics.forEach((m, i) => m.geometry.setAttribute('bake', new THREE.BufferAttribute(saved.statics[i], 2))); lv.probes = saved.probes; }
      else { await bakeStatics(lv, sunDir, info.skyLight, (f) => stage('Baking light ' + Math.round(f * 100) + '%')); lv.probes = bakeProbes(lv, sunDir, info.skyLight); void idbSet(key, { statics: data.statics.map((m) => m.geometry.attributes.bake.array as Float32Array), probes: lv.probes }); }
    }
    lv.timing = `build+nav ${Math.round(T1 - T0)}ms, bake ${Math.round(performance.now() - T1)}ms`;
    // props take the light level of the spot they stand on
    for (const p of data.props) { const u = { value: lv.bakeAt(p.position) }; p.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const mat = (m.material as THREE.Material).clone(); patchBake(mat, u); m.material = mat; } }); }
    scene.add(data.group);

    // sky + image-based lighting
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(gfx.renderer);
    scene.environment = pm.fromEquirectangular(hdr).texture; hdr.dispose(); pm.dispose();
    sky.mapping = THREE.EquirectangularReflectionMapping; sky.colorSpace = THREE.SRGBColorSpace;
    scene.background = sky; scene.backgroundIntensity = info.skyBrightness ?? 1; scene.environmentIntensity = info.envIntensity;
    scene.fog = new THREE.FogExp2(info.fog[0], info.fog[1]);
    // sun (or moon)
    const sun = lv.sun = new THREE.DirectionalLight(info.sunColor, info.sunIntensity);
    const c = data.bounds.getCenter(new THREE.Vector3()), half = Math.max(data.bounds.max.x - data.bounds.min.x, data.bounds.max.z - data.bounds.min.z) / 2 + 6;
    sun.position.copy(c).addScaledVector(sunDir, 70); sun.target.position.copy(c); sun.castShadow = true;
    const sc = sun.shadow.camera; sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 5; sc.far = 150; sc.updateProjectionMatrix();
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 2.2;
    lv.add(sun, sun.target, new THREE.HemisphereLight(info.fillSky ?? 0xcfdcf0, info.fillGround ?? 0x8d8474, info.fill)); gfx.registerSun(sun);
    // lamps: steady ones are baked into the scenery; flickering ones are live
    const lampGeo = new THREE.CylinderGeometry(0.17, 0.2, 0.07, 18), tubeGeo = new THREE.BoxGeometry(1.2, 0.05, 0.16);
    for (const l of data.lights) {
      let mat: THREE.MeshStandardMaterial | null = null;
      if (l.fixture !== 'none') { mat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: l.color, emissiveIntensity: 5, roughness: 0.5 }); const m = new THREE.Mesh(l.fixture === 'wall' ? tubeGeo : lampGeo, mat); m.position.copy(l.pos); lv.add(m); }
      if (!l.flicker) continue;
      const pl = new THREE.PointLight(l.color, l.intensity * 1.2, l.range, 1.8); pl.position.copy(l.pos); pl.position.y -= 0.22; lv.add(pl);
      lv.lamps.push({ light: pl, base: l.intensity * 1.2, mat });
    }
    // breakable glass
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xbfd6e0, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.22, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
    for (const g of data.glass) { const mesh = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.h), glassMat); mesh.position.copy(g.pos); mesh.rotation.y = g.rotY; mesh.renderOrder = 2; lv.add(mesh); lv.paneMeshes.push(mesh); }
    // doors
    const knob = new THREE.MeshStandardMaterial({ color: 0x8a8d90, metalness: 0.9, roughness: 0.4 });
    for (const d of lv.doors) {
      const g = new THREE.Group(); g.position.copy(d.hinge); const u = { value: lv.bakeAt(d.hinge) }, mat = patchBake(getMaterial(assets, 'doorWood').clone(), u);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(d.width - 0.02, d.height, 0.045), mat); leaf.position.set(d.width / 2, d.height / 2, 0); leaf.castShadow = true; leaf.receiveShadow = true;
      for (const z of [-0.04, 0.04]) { const k = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), knob); k.position.set(d.width - 0.1, 1.0, z); g.add(k); }
      g.add(leaf); lv.add(g); lv.doorMeshes.push(g);
    }
    // barricades and thin panels that can be smashed
    data.breakables.forEach((k) => { const u = { value: lv.bakeAt(k.pos) }, mesh = new THREE.Mesh(new THREE.BoxGeometry(k.size.x, k.size.y, k.size.z), patchBake(getMaterial(assets, k.mat).clone(), u)); mesh.position.copy(k.pos); mesh.rotation.y = k.rotY; mesh.castShadow = true; mesh.receiveShadow = true; lv.add(mesh); lv.brkMeshes.push(mesh); });
    lv.buildShafts(sunDir); lv.buildDust(); if (info.rain) lv.buildRain();
    await assets.settled();
    return lv;
  }
  private add(...o: THREE.Object3D[]) { for (const x of o) { this.scene.add(x); this.extras.push(x); } }

  /** Faint beams where sunlight pours through windows and doors. */
  private buildShafts(sun: THREE.Vector3) {
    if (this.info.sunIntensity < 1.5) return;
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
  /** Falling rain around the camera (only drawn where the sky is open above). */
  private buildRain() {
    const N = 2600, S = 26, H = 16, pos = new Float32Array(N * 6), seed = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) { const x = Math.random() * S, y = Math.random() * H, z = Math.random() * S; pos.set([x, y, z, x, y, z], i * 6); seed[i * 2] = 0; seed[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('end', new THREE.BufferAttribute(seed, 1));
    const mat = this.rain = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uOpen: { value: 1 } },
      vertexShader: `attribute float end; uniform vec3 uCam; uniform float uTime; varying float vA; void main(){ vec3 p = position; p.y -= uTime * (15.0 + fract(position.x * 7.31) * 6.0); p.x += uTime * 1.2; p.xz = mod(p.xz - uCam.xz, ${S.toFixed(1)}) - ${(S / 2).toFixed(1)} + uCam.xz; p.y = mod(p.y - uCam.y, ${H.toFixed(1)}) - ${(H / 2).toFixed(1)} + uCam.y; p.y += end * 0.55; p.x += end * 0.04; vA = (1.0 - end * 0.6) * smoothstep(${(S / 2).toFixed(1)}, ${(S / 2 - 4).toFixed(1)}, length(p.xz - uCam.xz)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: 'uniform float uOpen; varying float vA; void main(){ gl_FragColor = vec4(0.72, 0.78, 0.86, 0.34 * vA * uOpen); }' });
    const lines = new THREE.LineSegments(g, mat); lines.frustumCulled = false; lines.renderOrder = 4; this.add(lines);
  }

  /** Per-frame visuals: flicker, dust, rain, door leaves. */
  tick(time: number, cam?: THREE.PerspectiveCamera) {
    for (const l of this.lamps) { const n = Math.sin(time * 31) * Math.sin(time * 7.3) + Math.sin(time * 53.7) * 0.5, k = n > 1.05 ? 0.15 : 1; l.light.intensity = l.base * k; if (l.mat) l.mat.emissiveIntensity = 5 * k; }
    if (cam) {
      if (this.dust) { const u = this.dust.uniforms; u.uCam.value.copy(cam.position); u.uTime.value = time; u.uScale.value = innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)); u.uLight.value = 0.25 + this.light(cam.position) * 0.75; }
      if (this.rain) { const u = this.rain.uniforms; u.uCam.value.copy(cam.position); u.uTime.value = time; u.uOpen.value += ((this.skyAt(cam.position) > 0.25 ? 1 : 0) - u.uOpen.value) * 0.1; }
    }
    for (let i = 0; i < this.doors.length; i++) { const d = this.doors[i], g = this.doorMeshes[i]; g.visible = !d.broken; g.rotation.y = d.rotY + d.open * d.swing; }
    for (let i = 0; i < this.brks.length; i++) this.brkMeshes[i].visible = this.brks[i].alive;
    for (let i = 0; i < this.panes.length; i++) this.paneMeshes[i].visible = !this.panes[i].broken;
  }
  /** How bright a spot is overall (0 = dark room, 1 = open daylight), counting lamps. */
  light(p: THREE.Vector3): number { const id = this.nav.nearest(p, 3); return id >= 0 ? Math.min(1, this.probes.light[id] + this.probes.lamp[id] * 0.35) : 1; }
  /** Baked light pair for shading a moving object standing at p: (sky + bounce, lamp). */
  bakeAt(p: THREE.Vector3, out = new THREE.Vector2()): THREE.Vector2 { const id = this.probes ? this.nav.nearest(p, 3) : -1; return id >= 0 ? out.set(this.probes.light[id], this.probes.lamp[id]) : out.set(1, 0); }
  /** How much open sky a spot can see (0 = fully indoors). */
  skyAt(p: THREE.Vector3): number { const id = this.nav.nearest(p, 3); return id >= 0 ? this.probes.sky[id] : 1; }
  dispose() {
    this.scene.remove(this.data.group); for (const x of this.extras) this.scene.remove(x);
    this.data.group.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh && m.name.startsWith('static:')) m.geometry.dispose(); });
    this.data.collider.geometry.dispose();
    (this.scene.environment as THREE.Texture | null)?.dispose(); (this.scene.background as THREE.Texture | null)?.dispose?.();
  }
}
