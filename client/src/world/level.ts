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
const _cl = new THREE.Vector3(), _cf = new THREE.Vector3(), _cv = new THREE.Vector3(), _cray = new THREE.Ray();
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
  private cull: { o: THREE.Object3D; c: THREE.Vector3; r: number; pts: THREE.Vector3[]; seen: number; lod: [THREE.Mesh, THREE.BufferGeometry, THREE.BufferGeometry][]; low: boolean }[] = []; private cullI = 0;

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
    // Furniture is the heaviest thing in the scene. Remember where each piece is so it can be skipped while it is hidden behind walls,
    // and stop indoor pieces casting sun shadows (the sun barely reaches them and the bake already darkens the room).
    for (const p of data.props) {
      p.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(p); if (bb.isEmpty()) continue;
      const c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3()), top = bb.max.y + 0.12, hx = s.x / 2, hz = s.z / 2, pts = [new THREE.Vector3(c.x, top, c.z)];
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) pts.push(new THREE.Vector3(c.x + sx * hx * 0.85, top, c.z + sz * hz * 0.85));
      pts.push(new THREE.Vector3(c.x + hx + 0.15, c.y, c.z), new THREE.Vector3(c.x - hx - 0.15, c.y, c.z), new THREE.Vector3(c.x, c.y, c.z + hz + 0.15), new THREE.Vector3(c.x, c.y, c.z - hz - 0.15));
      if (lv.skyAt(c) < 0.2) p.traverse((o) => { o.castShadow = false; });
      const lod: [THREE.Mesh, THREE.BufferGeometry, THREE.BufferGeometry][] = []; p.traverse((o) => { const m = o as THREE.Mesh, lo = m.isMesh ? assets.lods.get(m.geometry) : undefined; if (lo) lod.push([m, m.geometry, lo]); });
      lv.cull.push({ o: p, c, r: s.length() / 2, pts, seen: -9, lod, low: false });
    }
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
      const bars = new THREE.Group(); bars.visible = false; g.userData.bars = bars; // planks nailed across a barricaded door
      for (const [y, tilt] of [[0.62, 0.07], [1.12, -0.05], [1.6, 0.06]]) for (const z of [-0.045, 0.045]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(d.width + 0.22, 0.13, 0.03), mat); pl.position.set(d.width / 2, y, z); pl.rotation.z = tilt; pl.castShadow = true; bars.add(pl); }
      g.add(bars);
      g.add(leaf); lv.add(g); lv.doorMeshes.push(g);
    }
    // barricades and thin panels that can be smashed
    data.breakables.forEach((k) => { const u = { value: lv.bakeAt(k.pos) }, mesh = new THREE.Mesh(new THREE.BoxGeometry(k.size.x, k.size.y, k.size.z), patchBake(getMaterial(assets, k.mat).clone(), u)); mesh.position.copy(k.pos); mesh.rotation.y = k.rotY; mesh.castShadow = true; mesh.receiveShadow = true; lv.add(mesh); lv.brkMeshes.push(mesh); });
    lv.buildShafts(sunDir); lv.buildDust(); if (info.rain) lv.buildRain(); lv.buildDetail();
    await assets.settled();
    return lv;
  }
  /** Blacken a fuel can or barrel once it has caught fire. */
  char(i: number) { const f = this.data.fuel[i]; if (!f) return; f.obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const mat = m.material as THREE.MeshStandardMaterial; if (!mat.userData.burnt) { mat.userData.burnt = true; mat.userData.col = mat.color.getHex(); mat.color.multiplyScalar(0.16); mat.roughness = 1; } } }); }
  private uncharAll() { for (const f of this.data.fuel) f.obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const mat = m.material as THREE.MeshStandardMaterial; if (mat.userData.burnt) { mat.userData.burnt = false; mat.color.setHex(mat.userData.col); } } }); }
  override reset() { super.reset(); this.uncharAll(); }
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
  /**
   * Small ground detail scattered over the whole map: grass tufts, cracks, stains, fallen leaves, litter and puddles.
   * Each kind is drawn in a single batch, so it adds almost nothing to the work the computer has to do.
   */
  private buildDetail() {
    const nav = this.nav; if (!nav.count) return;
    let seed = 12345 + nav.count; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const tex = (draw: (g: CanvasRenderingContext2D, s: number) => void, s = 128) => { const c = document.createElement('canvas'); c.width = c.height = s; draw(c.getContext('2d')!, s); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    const blob = (g: CanvasRenderingContext2D, s: number, col: string, n: number, spread: number, size: number) => { for (let i = 0; i < n; i++) { const x = s / 2 + (rnd() - 0.5) * s * spread, y = s / 2 + (rnd() - 0.5) * s * spread, r = s * size * (0.4 + rnd()); const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s); } };
    const kinds = {
      stain: tex((g, s) => blob(g, s, 'rgba(18,15,12,.5)', 9, 0.5, 0.2)),
      crack: tex((g, s) => { g.strokeStyle = 'rgba(12,12,12,.8)'; for (let k = 0; k < 3; k++) { g.lineWidth = 1 + rnd() * 1.4; g.beginPath(); let x = s * (0.1 + rnd() * 0.2), y = s * (0.2 + rnd() * 0.6); g.moveTo(x, y); for (let i = 0; i < 9; i++) { x += s * 0.09; y += (rnd() - 0.5) * s * 0.16; g.lineTo(x, y); if (rnd() < 0.3) { g.lineTo(x + (rnd() - 0.5) * 14, y + (rnd() - 0.5) * 22); g.moveTo(x, y); } } g.stroke(); } }),
      leaves: tex((g, s) => { const cols = ['#6b4a1e', '#8a5a22', '#4f5a26', '#7a3f1c', '#93702c']; for (let i = 0; i < 16; i++) { g.save(); g.translate(s * (0.15 + rnd() * 0.7), s * (0.15 + rnd() * 0.7)); g.rotate(rnd() * 6.28); g.fillStyle = cols[i % cols.length]; g.beginPath(); g.ellipse(0, 0, 5 + rnd() * 3, 2 + rnd() * 1.5, 0, 0, 6.28); g.fill(); g.restore(); } }),
      paper: tex((g, s) => { for (let i = 0; i < 3; i++) { g.save(); g.translate(s * (0.3 + rnd() * 0.4), s * (0.3 + rnd() * 0.4)); g.rotate(rnd() * 6.28); g.fillStyle = ['#cfcbc0', '#b9b4a6', '#d8d2c2'][i]; g.fillRect(-13, -17, 26, 34); g.fillStyle = 'rgba(40,40,40,.45)'; for (let l = 0; l < 6; l++) g.fillRect(-9, -12 + l * 4.5, 12 + rnd() * 7, 1.2); g.restore(); } }),
      puddle: tex((g, s) => blob(g, s, 'rgba(255,255,255,.95)', 7, 0.34, 0.26)),
    };
    type Kind = keyof typeof kinds; const mats: Record<Kind, THREE.Matrix4[]> = { stain: [], crack: [], leaves: [], paper: [], puddle: [] }, cols: Record<Kind, number[]> = { stain: [], crack: [], leaves: [], paper: [], puddle: [] };
    const grass: THREE.Matrix4[] = [], grassCol: number[] = [];
    const P = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(), flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), b2 = new THREE.Vector2();
    const night = !!this.info.night, rain = !!this.info.rain, tries = Math.min(5200, nav.count);
    for (let i = 0; i < tries; i++) {
      const id = Math.floor(rnd() * nav.count); P.set(nav.x[id] + (rnd() - 0.5) * 0.5, nav.y[id] + 0.6, nav.z[id] + (rnd() - 0.5) * 0.5);
      const h = this.rayStatic(P, down, 1.2); if (!h || h.normal.y < 0.97) continue;
      const open = this.probes.sky[id] > 0.3, light = Math.max(0.12, Math.min(1, this.bakeAt(h.point, b2).x * 1.15 + b2.y * 0.25));
      if (h.surf === 'grass') { // most grass points grow a tuft
        if (grass.length < 2600) { q.setFromAxisAngle(up, rnd() * 6.28); const k = 0.7 + rnd() * 0.8; grass.push(new THREE.Matrix4().compose(h.point, q, sc.set(k, k * (0.8 + rnd() * 0.5), k))); const g = 1.0 + rnd() * 0.4; grassCol.push(light * g * (0.9 + rnd() * 0.2), light * g, light * g * 0.8); }
        if (!night && rnd() < 0.03) { /* a few leaves on the lawn too */ } else continue;
      }
      const r = rnd(); let kind: Kind | null = null, size = 1;
      if (h.surf === 'grass') { kind = 'leaves'; size = 0.7 + rnd() * 0.5; }
      else if (open && (h.surf === 'asphalt' || h.surf === 'concrete' || h.surf === 'dirt')) { if (rain && r < 0.05) { kind = 'puddle'; size = 1.2 + rnd() * 1.8; } else if (r < 0.075) { kind = 'crack'; size = 1.1 + rnd() * 1.3; } else if (r < 0.105) { kind = 'stain'; size = 1 + rnd() * 1.6; } else if (r < 0.125) { kind = 'leaves'; size = 0.6 + rnd() * 0.6; } else if (r < 0.132) { kind = 'paper'; size = 0.55 + rnd() * 0.25; } }
      else if (!open && (h.surf === 'concrete' || h.surf === 'tile' || h.surf === 'wood' || h.surf === 'metal')) { if (r < 0.022) { kind = 'stain'; size = 0.8 + rnd() * 1.2; } else if (r < 0.03 && h.surf === 'concrete') { kind = 'crack'; size = 0.9 + rnd(); } else if (r < 0.036) { kind = 'paper'; size = 0.5 + rnd() * 0.2; } }
      if (!kind || mats[kind].length >= 140) continue;
      q.setFromAxisAngle(up, rnd() * 6.28).multiply(flat); P.copy(h.point); P.y += 0.012 + mats[kind].length * 0.00004;
      mats[kind].push(new THREE.Matrix4().compose(P, q, sc.set(size, size, 1))); const c = kind === 'puddle' ? 1 : light; cols[kind].push(c, c, c);
    }
    const quad = new THREE.PlaneGeometry(1, 1), col = new THREE.Color();
    const batch = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], cl: number[], shadow = true) => {
      if (!list.length) return; const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((x, i) => { m.setMatrixAt(i, x); m.setColorAt(i, col.setRGB(cl[i * 3], cl[i * 3 + 1], cl[i * 3 + 2])); });
      m.instanceMatrix.needsUpdate = true; m.receiveShadow = shadow; m.frustumCulled = false; m.matrixAutoUpdate = false; this.add(m);
    };
    for (const k of ['stain', 'crack', 'leaves', 'paper'] as Kind[]) batch(quad, new THREE.MeshLambertMaterial({ map: kinds[k], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), mats[k], cols[k]);
    // puddles: dark, mirror-smooth water that picks up the sky and lamps
    batch(quad, new THREE.MeshStandardMaterial({ color: 0x0b0d10, alphaMap: kinds.puddle, transparent: true, opacity: 0.85, roughness: 0.04, metalness: 0.6, envMapIntensity: 2.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), mats.puddle, cols.puddle, false);
    // grass tufts: two crossed cards with painted blades
    // colour and cut-out shape are separate pictures, so the edges of the blades never go dark
    const bladeCol = tex((g, s) => { const gr = g.createLinearGradient(0, s, 0, 0); gr.addColorStop(0, '#3c4a22'); gr.addColorStop(1, '#7d9440'); g.fillStyle = gr; g.fillRect(0, 0, s, s); for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '30,40,14' : '150,170,80'},.25)`; g.fillRect(rnd() * s, 0, 2 + rnd() * 3, s); } }, 64);
    const blades = tex((g, s) => { g.fillStyle = '#000'; g.fillRect(0, 0, s, s); for (let i = 0; i < 40; i++) { const x = s * (0.06 + rnd() * 0.88), hgt = s * (0.35 + rnd() * 0.6), lean = (rnd() - 0.5) * s * 0.3; g.strokeStyle = '#fff'; g.lineWidth = 1.6 + rnd() * 1.8; g.beginPath(); g.moveTo(x, s); g.quadraticCurveTo(x + lean * 0.3, s - hgt * 0.6, x + lean, s - hgt); g.stroke(); } });
    const card = new THREE.PlaneGeometry(0.5, 0.2).translate(0, 0.1, 0), card2 = card.clone().rotateY(Math.PI / 2), tuft = new THREE.BufferGeometry();
    tuft.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...card.attributes.position.array, ...card2.attributes.position.array]), 3)); tuft.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([...card.attributes.uv.array, ...card2.attributes.uv.array]), 2));
    tuft.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(24).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); tuft.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
    batch(tuft, new THREE.MeshBasicMaterial({ map: bladeCol, alphaMap: blades, alphaTest: 0.5, side: THREE.DoubleSide }), grass, grassCol);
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
    if (cam && this.cull.length) { // occlusion culling: a few pieces of furniture are re-checked each frame
      cam.getWorldDirection(_cf); const n = Math.ceil(this.cull.length / 6); // everything is re-checked every six frames
      if (_cl.distanceToSquared(cam.position) > 6) for (const q of this.cull) { q.o.visible = true; q.seen = time; } _cl.copy(cam.position); // camera jumped (respawn, spectating): show everything, then re-check
      for (let k = 0; k < n; k++) {
        const q = this.cull[this.cullI = (this.cullI + 1) % this.cull.length]; _cv.copy(q.c).sub(cam.position); const dist = _cv.length();
        const low = dist > (q.low ? 13 : 16) + q.r * 2; if (low !== q.low) { q.low = low; for (const l of q.lod) l[0].geometry = low ? l[2] : l[1]; } // far away: swap to the low-detail shape
        if (dist < 9 + q.r || _cv.dot(_cf) < -q.r) { q.o.visible = true; q.seen = time; continue; } // close by, or behind the camera (not drawn anyway)
        let vis = false;
        for (const pt of q.pts) { _cray.direction.copy(pt).sub(cam.position); const d = _cray.direction.length(); _cray.direction.divideScalar(d); _cray.origin.copy(cam.position); if (!this.data.bvh.raycastFirst(_cray, THREE.DoubleSide, 0, d - 0.05)) { vis = true; break; } }
        if (vis) { q.seen = time; q.o.visible = true; } else if (time - q.seen > 0.35 || time < q.seen) q.o.visible = false;
      }
    }
    for (let i = 0; i < this.doors.length; i++) { const d = this.doors[i], g = this.doorMeshes[i]; g.visible = !d.broken; g.rotation.y = d.rotY + d.open * d.swing; g.userData.bars.visible = d.bar > 0; }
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
