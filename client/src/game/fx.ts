// Visual effects: tracers, bullet holes, dust/sparks, shell casings, muzzle light.
import * as THREE from 'three';
import type { Surface, AudioEngine } from '../core/audio';
import type { Level } from '../world/level';

const MAX_P = 1400;
class Particles {
  points: THREE.Points; private n = 0;
  private pos = new Float32Array(MAX_P * 3); private col = new Float32Array(MAX_P * 4); private size = new Float32Array(MAX_P);
  private vel = new Float32Array(MAX_P * 3); private life = new Float32Array(MAX_P); private max = new Float32Array(MAX_P);
  private grav = new Float32Array(MAX_P); private drag = new Float32Array(MAX_P); private grow = new Float32Array(MAX_P); private a0 = new Float32Array(MAX_P);
  private geo = new THREE.BufferGeometry();
  constructor(additive: boolean) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 } },
      vertexShader: 'attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vC; void main(){ vC=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uScale/max(0.05,-mv.z); gl_Position=projectionMatrix*mv; }',
      fragmentShader: `varying vec4 vC; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=${additive ? 'smoothstep(1.0,0.2,d)' : 'smoothstep(1.0,0.0,d)'}; if(a<0.01) discard; gl_FragColor=vec4(vC.rgb, vC.a*a); }`,
    });
    this.points = new THREE.Points(this.geo, mat); this.points.frustumCulled = false; this.geo.setDrawRange(0, 0);
  }
  setScale(s: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = s; }
  emit(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, r: number, g: number, b: number, a: number, grav = 0, drag = 0, grow = 0) {
    if (this.n >= MAX_P) return;
    const i = this.n++;
    this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3); this.col.set([r, g, b, a], i * 4);
    this.size[i] = size; this.life[i] = this.max[i] = life; this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow; this.a0[i] = a;
  }
  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { // swap-remove
        const l = --this.n;
        if (i !== l) {
          this.pos.copyWithin(i * 3, l * 3, l * 3 + 3); this.vel.copyWithin(i * 3, l * 3, l * 3 + 3); this.col.copyWithin(i * 4, l * 4, l * 4 + 4);
          for (const a of [this.size, this.life, this.max, this.grav, this.drag, this.grow, this.a0]) a[i] = a[l];
        }
        i--; continue;
      }
      const d = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt; this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.max[i];
      this.col[i * 4 + 3] = this.a0[i] * Math.min(1, t * 2.2);
    }
    this.geo.setDrawRange(0, this.n);
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aColor.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true;
  }
}

function holeTexture() {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d')!;
  g.translate(s / 2, s / 2);
  for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, r = 8 + Math.random() * 15; g.fillStyle = `rgba(${200 + Math.random() * 40},${195 + Math.random() * 40},${185 + Math.random() * 40},${0.25 + Math.random() * 0.3})`; g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, 2 + Math.random() * 4, 0, 6.28); g.fill(); }
  const grad = g.createRadialGradient(0, 0, 2, 0, 0, 15); grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(0.5, 'rgba(12,10,8,0.95)'); grad.addColorStop(1, 'rgba(30,25,20,0)');
  g.fillStyle = grad; g.beginPath(); for (let i = 0; i < 14; i++) { const a = i / 14 * 6.28, r = 10 + Math.random() * 6; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const MAX_DECALS = 220, MAX_CASINGS = 40, MAX_TRACERS = 24;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1), _down = new THREE.Vector3(0, -1, 0);
interface Casing { kind: number; p: THREE.Vector3; v: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; life: number; floor: number; surf: Surface; bounced: number }
interface Tracer { mesh: THREE.Mesh; from: THREE.Vector3; dir: THREE.Vector3; dist: number; t: number }

export class Fx {
  private dust = new Particles(false); private sparks = new Particles(true);
  private decals: THREE.InstancedMesh; private decalI = 0; private decalN = 0;
  private casingMeshes: THREE.InstancedMesh[] = []; private casings: Casing[] = [];
  private laserDot: THREE.Sprite;
  private tracers: Tracer[] = [];
  private muzzleLight = new THREE.PointLight(0xffb060, 0, 14, 1.6); private muzzleT = 0;
  private smokes: { pos: THREE.Vector3; until: number; acc: number }[] = []; private clock = 0;
  private fires: { pos: THREE.Vector3; r: number; until: number; acc: number; snd: number }[] = []; private fireLights: THREE.PointLight[] = [];

  constructor(private scene: THREE.Scene, private audio: AudioEngine) {
    scene.add(this.dust.points, this.sparks.points, this.muzzleLight);
    // two fire lights always exist (switched off) so lighting never has to be rebuilt when a fire starts
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xff7a2a, 0, 13, 1.6); scene.add(l); this.fireLights.push(l); }
    this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, roughness: 0.9 }), MAX_DECALS);
    this.decals.count = 0; this.decals.frustumCulled = false; this.decals.receiveShadow = true; scene.add(this.decals);
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a14a, metalness: 1, roughness: 0.35 }), shell = new THREE.MeshStandardMaterial({ color: 0xa3261c, metalness: 0.1, roughness: 0.6 });
    for (const [geo, mat] of [[new THREE.CylinderGeometry(0.0048, 0.0052, 0.044, 8), brass], [new THREE.CylinderGeometry(0.0048, 0.0048, 0.02, 8), brass], [new THREE.CylinderGeometry(0.0095, 0.0095, 0.062, 10), shell]] as [THREE.BufferGeometry, THREE.Material][]) {
      const m = new THREE.InstancedMesh(geo, mat, MAX_CASINGS); m.count = 0; m.frustumCulled = false; m.castShadow = true; scene.add(m); this.casingMeshes.push(m);
    }
    const dc = document.createElement('canvas'); dc.width = dc.height = 64; const dg = dc.getContext('2d')!; const gr = dg.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.25, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); dg.fillStyle = gr; dg.fillRect(0, 0, 64, 64);
    this.laserDot = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(dc), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true })); this.laserDot.visible = false; scene.add(this.laserDot);
    const tg = new THREE.BoxGeometry(0.014, 0.014, 1).translate(0, 0, 0.5);
    const tm = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5, 1.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < MAX_TRACERS; i++) { const mesh = new THREE.Mesh(tg, tm); mesh.visible = false; mesh.frustumCulled = false; scene.add(mesh); this.tracers.push({ mesh, from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, t: -1 }); }
  }
  resize(h: number, fov: number) { const s = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2)); this.dust.setScale(s); this.sparks.setScale(s); }

  muzzle(pos: THREE.Vector3, power = 1) { this.muzzleLight.position.copy(pos); this.muzzleLight.intensity = 28 * power; this.muzzleLight.distance = 14; this.muzzleT = 0.05; }
  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    const t = this.tracers.find((x) => x.t < 0); if (!t) return;
    t.from.copy(from); t.dir.copy(to).sub(from); t.dist = t.dir.length(); if (t.dist < 3) return; t.dir.divideScalar(t.dist); t.t = 0;
    t.mesh.quaternion.setFromUnitVectors(_z, t.dir);
  }
  impact(point: THREE.Vector3, normal: THREE.Vector3, surf: Surface, decal = true, sound = true) {
    if (decal) {
      _q.setFromUnitVectors(_z, normal); _q2.setFromAxisAngle(_z, Math.random() * 6.28); _q.multiply(_q2);
      const sz = 0.075 + Math.random() * 0.035; _s.set(sz, sz, sz);
      _m.compose(_v.copy(point).addScaledVector(normal, 0.004), _q, _s);
      this.decals.setMatrixAt(this.decalI, _m);
      const tint = surf === 'metal' ? 0.5 : surf === 'wood' ? 0.85 : 1; this.decals.setColorAt(this.decalI, new THREE.Color(tint, tint, tint));
      this.decalI = (this.decalI + 1) % MAX_DECALS; this.decalN = Math.min(MAX_DECALS, this.decalN + 1);
      this.decals.count = this.decalN; this.decals.instanceMatrix.needsUpdate = true; if (this.decals.instanceColor) this.decals.instanceColor.needsUpdate = true;
    }
    const rnd = (k: number) => (Math.random() - 0.5) * k;
    const [r, g, b] = surf === 'grass' ? [0.3, 0.36, 0.2] : surf === 'carpet' ? [0.5, 0.48, 0.45] : surf === 'tile' ? [0.8, 0.8, 0.78] : surf === 'wood' ? [0.62, 0.5, 0.36] : surf === 'asphalt' ? [0.3, 0.3, 0.31] : surf === 'rubber' ? [0.12, 0.12, 0.12] : surf === 'metal' ? [0.5, 0.5, 0.5] : [0.66, 0.64, 0.6];
    // puff
    for (let i = 0; i < (surf === 'metal' ? 2 : 5); i++) { _v.copy(normal).multiplyScalar(0.6 + Math.random() * 1.4); _v.x += rnd(0.9); _v.y += rnd(0.9) + 0.2; _v.z += rnd(0.9); this.dust.emit(point, _v, 0.5 + Math.random() * 0.6, 0.07 + Math.random() * 0.06, r, g, b, 0.33, -0.2, 3.5, 0.35); }
    // chips / splinters
    if (surf !== 'metal') for (let i = 0; i < 7; i++) { _v.copy(normal).multiplyScalar(1.5 + Math.random() * 2.5); _v.x += rnd(2.4); _v.y += rnd(2.4) + 0.6; _v.z += rnd(2.4); this.dust.emit(point, _v, 0.5 + Math.random() * 0.4, 0.012 + Math.random() * 0.014, r * 0.8, g * 0.8, b * 0.8, 1, 9.8, 0.6); }
    // sparks
    const ns = surf === 'metal' ? 12 : surf === 'concrete' || surf === 'asphalt' ? 3 : 0;
    for (let i = 0; i < ns; i++) { _v.copy(normal).multiplyScalar(2 + Math.random() * 5); _v.x += rnd(5); _v.y += rnd(5); _v.z += rnd(5); this.sparks.emit(point, _v, 0.12 + Math.random() * 0.25, 0.012 + Math.random() * 0.012, 6, 3.4, 1, 1, 9.8, 1.5); }
    if (sound) this.audio.impact(surf, point);
  }
  /** Small dark-red puff when a person is hit. */
  blood(point: THREE.Vector3, dir: THREE.Vector3) {
    const rnd = (k: number) => (Math.random() - 0.5) * k;
    for (let i = 0; i < 7; i++) { _v.copy(dir).multiplyScalar(-0.6 + Math.random() * 2.2); _v.x += rnd(1.6); _v.y += rnd(1.6) + 0.3; _v.z += rnd(1.6); this.dust.emit(point, _v, 0.25 + Math.random() * 0.3, 0.02 + Math.random() * 0.035, 0.33, 0.02, 0.02, 0.85, 6, 2.5, 0.1); }
    _v.set(0, 0.3, 0); this.dust.emit(point, _v, 0.35, 0.09, 0.3, 0.03, 0.03, 0.3, 0, 3, 0.5);
  }
  /** A window pane bursting into shards. */
  glassBreak(pos: THREE.Vector3, normal: THREE.Vector3, w: number, h: number) {
    const t = _v2.set(-normal.z, 0, normal.x);
    for (let i = 0; i < 46; i++) {
      const p = pos.clone().addScaledVector(t, (Math.random() - 0.5) * w); p.y += (Math.random() - 0.5) * h;
      _v.copy(normal).multiplyScalar(0.5 + Math.random() * 3.5); _v.x += (Math.random() - 0.5) * 2; _v.y += Math.random() * 1.5; _v.z += (Math.random() - 0.5) * 2;
      this.sparks.emit(p, _v, 0.5 + Math.random() * 0.7, 0.015 + Math.random() * 0.03, 0.75, 0.9, 1.0, 0.9, 9.8, 0.4);
    }
  }
  dispose() { for (const o of [this.dust.points, this.sparks.points, this.muzzleLight, this.decals, this.laserDot, ...this.casingMeshes, ...this.tracers.map((x) => x.mesh)]) this.scene.remove(o); }
  /** A smoke grenade: keeps pouring thick smoke for a while. */
  smoke(point: THREE.Vector3, seconds: number) { this.smokes.push({ pos: point.clone(), until: this.clock + seconds, acc: 0 }); }
  clearSmoke() { this.smokes = []; this.fires = []; }
  /** A burning pool of fuel: flames, embers, black smoke, flickering light and crackle. */
  fire(point: THREE.Vector3, r: number, seconds: number) {
    this.fires.push({ pos: point.clone(), r, until: this.clock + seconds, acc: 0, snd: 0 });
    for (let i = 0; i < 26; i++) { _v.set((Math.random() - 0.5) * 7, 1 + Math.random() * 5, (Math.random() - 0.5) * 7); this.sparks.emit(point, _v, 0.35 + Math.random() * 0.4, 0.5 + Math.random() * 0.6, 8, 3.2, 0.7, 0.9, 0, 3, 2); }
    this.audio.hiss(point);
  }
  private updateFires(dt: number) {
    let li = 0;
    for (const f of this.fires) {
      const left = f.until - this.clock, k = Math.min(1, left / 1.5); f.acc += dt * 34 * k;
      while (f.acc >= 1) {
        f.acc -= 1; const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * f.r * 0.8; _v2.set(f.pos.x + Math.cos(a) * rr, f.pos.y - 0.25 + Math.random() * 0.25, f.pos.z + Math.sin(a) * rr);
        const hot = 1 - rr / f.r; _v.set((Math.random() - 0.5) * 0.5, 1.3 + Math.random() * 1.6 * hot + 0.4, (Math.random() - 0.5) * 0.5);
        this.sparks.emit(_v2, _v, 0.45 + Math.random() * 0.5 * hot, 0.22 + Math.random() * 0.38, 3.4, 1.0 + hot * 0.9, 0.16, 0.8, -0.6, 0.6, 0.9); // flame
        if (Math.random() < 0.16) { _v.set((Math.random() - 0.5) * 2, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 2); this.sparks.emit(_v2, _v, 0.8 + Math.random() * 1.2, 0.025 + Math.random() * 0.03, 10, 5, 1, 1, -1.2, 0.8); } // ember
        if (Math.random() < 0.22) { _v2.y += 1.1; _v.set((Math.random() - 0.5) * 0.4, 1.4 + Math.random(), (Math.random() - 0.5) * 0.4); const g = 0.05 + Math.random() * 0.05; this.dust.emit(_v2, _v, 2.2 + Math.random() * 1.6, 0.7 + Math.random() * 0.6, g, g, g, 0.5, -0.05, 0.4, 0.5); } // smoke
      }
      f.snd -= dt; if (f.snd <= 0) { f.snd = 0.16 + Math.random() * 0.2; this.audio.crackle(f.pos, k); }
      if (li < this.fireLights.length) { const l = this.fireLights[li++]; l.position.set(f.pos.x, f.pos.y + 0.7, f.pos.z); l.intensity = (26 + Math.sin(this.clock * 23) * 6 + Math.random() * 7) * k * (f.r / 2); }
    }
    for (; li < this.fireLights.length; li++) this.fireLights[li].intensity = 0;
    if (this.fires.length) this.fires = this.fires.filter((f) => f.until > this.clock);
  }
  flashBurst(point: THREE.Vector3) { for (let i = 0; i < 14; i++) { _v.set((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5); this.sparks.emit(point, _v, 0.15 + Math.random() * 0.2, 0.5 + Math.random() * 0.6, 9, 9, 8, 0.9, 0, 4, 3); } this.muzzleLight.position.copy(point); this.muzzleLight.intensity = 900; this.muzzleLight.distance = 45; this.muzzleT = 0.12; }
  explosion(point: THREE.Vector3, scale = 1) {
    const rnd = (k: number) => (Math.random() - 0.5) * k * scale; _v2.copy(point); _v2.y += 0.5;
    for (let i = 0; i < 60 * scale; i++) { _v.set(rnd(9), Math.random() * 6, rnd(9)); this.dust.emit(_v2, _v, 1.2 + Math.random() * 1.6, 0.5 + Math.random() * 0.7, 0.16, 0.15, 0.14, 0.55, -0.4, 1.6, 1.2); }
    for (let i = 0; i < 90; i++) { _v.set(rnd(26), Math.random() * 16, rnd(26)); this.sparks.emit(_v2, _v, 0.3 + Math.random() * 0.8, 0.03 + Math.random() * 0.05, 9, 4.5, 1.2, 1, 9.8, 1.2); }
    for (let i = 0; i < 24; i++) { _v.set(rnd(5), 1 + Math.random() * 3, rnd(5)); this.sparks.emit(_v2, _v, 0.25 + Math.random() * 0.25, 0.7 + Math.random() * 0.8, 6, 2.6, 0.6, 0.8, 0, 3, 2); }
    this.muzzleLight.position.copy(_v2); this.muzzleLight.intensity = 600; this.muzzleLight.distance = 40; this.muzzleT = 0.18;
  }
  /** Bright ring of sparks for steel targets. */
  steelHit(point: THREE.Vector3, normal: THREE.Vector3) {
    const rnd = (k: number) => (Math.random() - 0.5) * k;
    for (let i = 0; i < 16; i++) { _v.copy(normal).multiplyScalar(1.5 + Math.random() * 4); _v.x += rnd(6); _v.y += rnd(6); _v.z += rnd(6); this.sparks.emit(point, _v, 0.1 + Math.random() * 0.22, 0.012 + Math.random() * 0.014, 7, 4, 1.2, 1, 9.8, 1.5); }
    _v.copy(normal).multiplyScalar(0.5); this.dust.emit(point, _v, 0.4, 0.08, 0.7, 0.7, 0.7, 0.25, 0, 3, 0.4);
  }
  /** Laser dot on whatever the barrel points at. Pass null to hide. */
  laser(point: THREE.Vector3 | null, color = 0xff2a2a, dist = 1) {
    this.laserDot.visible = !!point; if (!point) return;
    this.laserDot.position.copy(point); this.laserDot.material.color.setHex(color).multiplyScalar(4); this.laserDot.scale.setScalar(0.012 + dist * 0.0045);
  }
  casing(pos: THREE.Vector3, vel: THREE.Vector3, level: Level, kind: 'rifle' | 'pistol' | 'shell' = 'rifle') {
    if (this.casings.length >= MAX_CASINGS) this.casings.shift();
    const h = level.raycast(pos, _down, 6);
    this.casings.push({ kind: kind === 'rifle' ? 0 : kind === 'pistol' ? 1 : 2, p: pos.clone(), v: vel.clone(), rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6), spin: new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30), life: 6, floor: h ? h.point.y : -100, surf: h ? h.surf : 'concrete', bounced: 0 });
  }
  update(dt: number) {
    this.clock += dt;
    for (const s of this.smokes) { s.acc += dt * 26; while (s.acc >= 1) { s.acc -= 1; const a = Math.random() * 6.28, r = Math.random() * 2.6; _v2.set(s.pos.x + Math.cos(a) * r, s.pos.y + 0.3 + Math.random() * 1.6, s.pos.z + Math.sin(a) * r); _v.set(Math.cos(a) * 0.5, 0.25 + Math.random() * 0.3, Math.sin(a) * 0.5); const g = 0.56 + Math.random() * 0.12; this.dust.emit(_v2, _v, 3.6 + Math.random() * 2, 1.5 + Math.random() * 1.2, g, g, g * 1.03, 0.62, -0.03, 0.5, 0.25); } }
    if (this.smokes.length && this.smokes[0].until < this.clock) this.smokes.shift();
    this.updateFires(dt);
    this.dust.update(dt); this.sparks.update(dt);
    if (this.muzzleT > 0) { this.muzzleT -= dt; if (this.muzzleT <= 0) this.muzzleLight.intensity = 0; }
    for (const t of this.tracers) {
      if (t.t < 0) continue;
      const SPEED = 260, LEN = 5;
      t.t += dt; const head = t.t * SPEED + 1.2, tail = Math.max(0, head - LEN);
      if (tail >= t.dist) { t.t = -1; t.mesh.visible = false; continue; }
      t.mesh.visible = true; t.mesh.position.copy(t.from).addScaledVector(t.dir, tail); t.mesh.scale.set(1, 1, Math.min(head, t.dist) - tail);
    }
    const counts = [0, 0, 0];
    for (const c of this.casings) {
      c.life -= dt;
      if (c.bounced < 3) {
        c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt);
        c.rot.x += c.spin.x * dt; c.rot.y += c.spin.y * dt; c.rot.z += c.spin.z * dt;
        if (c.p.y < c.floor + 0.006) {
          c.p.y = c.floor + 0.006; c.bounced++;
          if (c.bounced === 1) this.audio.casing(c.p, c.surf);
          c.v.y *= -0.38; c.v.x *= 0.55; c.v.z *= 0.55; c.spin.multiplyScalar(0.5);
          if (c.bounced >= 3) { c.rot.x = Math.PI / 2; c.rot.z = Math.random() * 6; c.rot.y = 0; }
        }
      }
      const sc = c.life < 0.5 ? Math.max(0.001, c.life * 2) : 1;
      _m.compose(c.p, _q.setFromEuler(c.rot), _s.set(sc, sc, sc)); this.casingMeshes[c.kind].setMatrixAt(counts[c.kind]++, _m);
    }
    this.casings = this.casings.filter((c) => c.life > 0);
    this.casingMeshes.forEach((m, k) => { m.count = counts[k]; m.instanceMatrix.needsUpdate = true; });
  }
  clear() { this.decalN = this.decalI = 0; this.decals.count = 0; this.casings = []; }
}
