// Procedural first-person weapons, attachments and arms. Units are metres, -Z is forward.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchBake } from '../world/materials';
import { LASER_HEX, SKINS, UNIFORMS, type SkinDef, type Attachments, type LaserColor, type OpticId, type WeaponDef } from '../../../shared/weapons';

export interface ReticleUniforms { uRight: { value: THREE.Vector3 }; uUp: { value: THREE.Vector3 }; uFwd: { value: THREE.Vector3 }; uType: { value: number }; uScale: { value: number }; uColor: { value: THREE.Color } }
export interface GunRig {
  root: THREE.Group; muzzle: THREE.Object3D; mag: THREE.Group; bolt: THREE.Group; pump: THREE.Group; cyl: THREE.Group; stock: THREE.Group; scopeBody: THREE.Group;
  leftArm: THREE.Group; rightArm: THREE.Group; leftGrip: THREE.Vector3; leftRot: THREE.Euler; magPos: THREE.Vector3;
  sightY: number; eyeZ: number; hip: THREE.Vector3; handgun: boolean; scoped: boolean;
  flashlight: THREE.Mesh | null; laser: THREE.Object3D | null; laserBeam: THREE.Mesh | null; reticle: ReticleUniforms | null; length: number; center: number;
}

// ---------- textures + materials (created once) ----------
function noiseTex(base: number, vary: number, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const v = base + (Math.random() - 0.5) * vary; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  g.globalAlpha = 0.25; for (let i = 0; i < 40; i++) { g.strokeStyle = Math.random() > 0.5 ? '#fff' : '#000'; g.lineWidth = Math.random() * 1.2; g.beginPath(); const x = Math.random() * size, y = Math.random() * size; g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 50, y + (Math.random() - 0.5) * 12); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); return t;
}
/** Woven cloth pattern used as a bump map so gloves and sleeves catch the light like fabric. */
function weaveTex(repeat: number) {
  const s = 64, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d')!; const img = g.createImageData(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const over = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0, v = 128 + (over ? Math.sin((x % 4) / 4 * Math.PI) : Math.sin((y % 4) / 4 * Math.PI)) * 90 + (Math.random() - 0.5) * 30; const i = (y * s + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); return t;
}
function camoTex() {
  const s = 256, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d')!;
  g.fillStyle = '#3d4336'; g.fillRect(0, 0, s, s);
  const cols = ['#2c3127', '#4a4f3c', '#353a2e', '#55563f', '#262a22'];
  for (let i = 0; i < 70; i++) { g.fillStyle = cols[i % cols.length]; g.globalAlpha = 0.75; g.beginPath(); const x = Math.random() * s, y = Math.random() * s; for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28, r = 8 + Math.random() * 22; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7); } g.fill(); }
  g.globalAlpha = 1; const img = g.getImageData(0, 0, s, s);
  for (let i = 0; i < s * s; i++) { const weave = ((i % s) % 3 === 0 || Math.floor(i / s) % 3 === 0 ? -9 : 0) + (Math.random() - 0.5) * 16; img.data[i * 4] += weave; img.data[i * 4 + 1] += weave; img.data[i * 4 + 2] += weave; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); return t;
}
/** Light level where the player is standing: (sky + bounce, lamp). Shared by every first-person weapon material. */
export const VIEW_LIGHT = { value: new THREE.Vector2(1, 0) };
type Mats = ReturnType<typeof makeMats>;
const MATS = new Map<string, Mats>();
function makeMats(skin: SkinDef, tint: number) {
  const rough = noiseTex(150, 70), prough = noiseTex(190, 60), weave = weaveTex(9), weave2 = weaveTex(14);
  const std = (o: THREE.MeshStandardMaterialParameters) => patchBake(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o }), VIEW_LIGHT) as THREE.MeshStandardMaterial;
  return {
    metal: std({ color: skin.metal, metalness: 0.55 + skin.shine * 0.45, roughness: 1.0 - skin.shine * 0.65, roughnessMap: rough, envMapIntensity: 0.6 + skin.shine * 1.2 }),
    dark: std({ color: 0x101113, metalness: 0.5, roughness: 0.95, roughnessMap: rough, envMapIntensity: 0.6 }),
    steel: std({ color: 0x5c5f63, metalness: 0.85, roughness: 0.75, roughnessMap: rough, envMapIntensity: 0.8 }),
    poly: std({ color: skin.body, metalness: 0, roughness: 1 - skin.shine * 0.3, roughnessMap: prough }),
    fde: std({ color: 0x8a7558, metalness: 0, roughness: 0.95, roughnessMap: prough }),
    od: std({ color: 0x474d3a, metalness: 0, roughness: 0.95, roughnessMap: prough }),
    wood: std({ color: 0x5a3a22, metalness: 0, roughness: 0.6, roughnessMap: prough }),
    glove: std({ color: 0x24262a, metalness: 0, roughness: 0.9, bumpMap: weave, bumpScale: 1.4 }), pad: std({ color: 0x0b0b0c, metalness: 0.15, roughness: 0.42 }),
    leather: std({ color: 0x141312, metalness: 0, roughness: 0.6, roughnessMap: prough }), strap: std({ color: 0x1d1f1e, metalness: 0, roughness: 1, bumpMap: weave2, bumpScale: 2 }),
    watch: new THREE.MeshStandardMaterial({ color: 0x050607, emissive: 0x1c3a2a, emissiveIntensity: 0.25, roughness: 0.12 }),
    sleeve: std({ map: camoTex(), color: tint, metalness: 0, roughness: 0.95, bumpMap: weave2, bumpScale: 1.6 }),
    black: new THREE.MeshBasicMaterial({ color: 0x000000 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x223040, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.25, envMapIntensity: 2 }),
  };
}

// ---------- geometry kit ----------
const rb = (w: number, h: number, d: number, r = 0.004) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cz = (r0: number, r1: number, len: number, seg = 18, open = false) => new THREE.CylinderGeometry(r0, r1, len, seg, 1, open).rotateX(Math.PI / 2);
const cx = (r: number, len: number, seg = 10) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2);
const cyY = (r: number, len: number, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg);
type GroupName = 'body' | 'stock' | 'mag' | 'bolt' | 'pump' | 'cyl' | 'scopeBody';

class Kit {
  private sets = new Map<GroupName, Map<THREE.Material, THREE.BufferGeometry[]>>();
  g: GroupName = 'body';
  /** Offsets applied to parts of the current group, so moving groups pivot around their own origin. */
  origin = new THREE.Vector3();
  put(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x - this.origin.x, y - this.origin.y, z - this.origin.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!this.sets.has(this.g)) this.sets.set(this.g, new Map());
    const s = this.sets.get(this.g)!; if (!s.has(m)) s.set(m, []); s.get(m)!.push(g);
  }
  group(name: GroupName, origin?: THREE.Vector3) { this.g = name; this.origin.copy(origin ?? ZERO); }
  build(name: GroupName): THREE.Group {
    const out = new THREE.Group();
    for (const [m, geos] of this.sets.get(name) ?? []) out.add(new THREE.Mesh(mergeGeometries(geos, false)!, m));
    return out;
  }
}
const ZERO = new THREE.Vector3();

function rail(k: Kit, M: Mats, zBack: number, zFront: number, y: number, w = 0.021) {
  const len = zBack - zFront;
  k.put(bx(w, 0.007, len), M.metal, 0, y, (zBack + zFront) / 2);
  for (let z = zBack - 0.008; z > zFront + 0.004; z -= 0.0105) k.put(bx(w, 0.0045, 0.0055), M.dark, 0, y + 0.0055, z);
}
function muzzleDevice(k: Kit, M: Mats, att: Attachments, z: number, y: number, r: number): number {
  if (att.suppressor) {
    k.put(cz(r * 2.1, r * 2.1, 0.17, 20), M.dark, 0, y, z - 0.085); k.put(cz(r * 2.25, r * 2.25, 0.012, 20), M.metal, 0, y, z - 0.012);
    k.put(cz(r * 2.25, r * 2.25, 0.012, 20), M.metal, 0, y, z - 0.16); for (let i = 0; i < 5; i++) k.put(cz(r * 2.15, r * 2.15, 0.003, 20), M.metal, 0, y, z - 0.04 - i * 0.022);
    return z - 0.172;
  }
  k.put(cz(r * 1.45, r * 1.35, 0.05, 14), M.steel, 0, y, z - 0.025); k.put(cz(r * 1.6, r * 1.6, 0.008, 14), M.dark, 0, y, z - 0.004);
  for (const s of [-1, 1]) for (const dz of [0.02, 0.036]) k.put(bx(0.004, r * 0.7, 0.009), M.dark, s * r * 1.35, y, z - dz);
  return z - 0.052;
}

const RETICLE_FRAG = `uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFwd; uniform float uType; uniform float uScale; uniform vec3 uColor; varying vec3 vView;
float seg(vec2 p, vec2 a, vec2 b, float w){ vec2 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.0,1.0); return 1.0-smoothstep(w*0.6,w*1.4,length(pa-ba*h)); }
void main(){ vec3 d=normalize(vView); vec2 p=vec2(dot(d,uRight),dot(d,uUp))/max(0.2,dot(d,uFwd))/uScale; float r=length(p); float a=0.0; vec3 col=uColor;
 if(uType<0.5){ a=1.0-smoothstep(0.0013,0.0028,r); a+=(1.0-smoothstep(0.0,0.009,r))*0.2; }
 else if(uType<1.5){ a=1.0-smoothstep(0.0009,0.002,r); a+=(1.0-smoothstep(0.0012,0.0024,abs(r-0.021))); for(int i=0;i<4;i++){ float an=float(i)*1.5708; vec2 dir=vec2(cos(an),sin(an)); a+=seg(p,dir*0.021,dir*0.027,0.0012);} }
 else if(uType<2.5){ a=seg(p,vec2(0.0,0.0),vec2(-0.011,-0.02),0.0016)+seg(p,vec2(0.0,0.0),vec2(0.011,-0.02),0.0016); a+=seg(p,vec2(0.0,-0.03),vec2(0.0,-0.085),0.001); for(int i=1;i<4;i++){ float y=-0.03-float(i)*0.014; a+=seg(p,vec2(-0.008,y),vec2(0.008,y),0.001);} }
 else { col=vec3(0.02); a=seg(p,vec2(-0.5,0.0),vec2(-0.03,0.0),0.0018)+seg(p,vec2(0.03,0.0),vec2(0.5,0.0),0.0018)+seg(p,vec2(0.0,-0.5),vec2(0.0,-0.03),0.0018)+seg(p,vec2(0.0,0.03),vec2(0.0,0.5),0.0009); a+=seg(p,vec2(-0.03,0.0),vec2(0.03,0.0),0.0006)+seg(p,vec2(0.0,-0.03),vec2(0.0,0.03),0.0006); for(int i=1;i<5;i++){ float x=float(i)*0.012; a+=seg(p,vec2(x,-0.003),vec2(x,0.003),0.0006)+seg(p,vec2(-x,-0.003),vec2(-x,0.003),0.0006)+seg(p,vec2(-0.003,-x),vec2(0.003,-x),0.0006);} }
 a=clamp(a,0.0,1.0); gl_FragColor=vec4(col, a); }`;
function reticleMesh(radiusOrW: number, h: number | null, type: number, scale: number): { mesh: THREE.Mesh; uniforms: ReticleUniforms } {
  const uniforms: ReticleUniforms = { uRight: { value: new THREE.Vector3(1, 0, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uFwd: { value: new THREE.Vector3(0, 0, -1) }, uType: { value: type }, uScale: { value: scale }, uColor: { value: new THREE.Color(type === 2 ? 0xff3010 : 0xff2a1a).multiplyScalar(type === 3 ? 1 : 7) } };
  const geo = h == null ? new THREE.CircleGeometry(radiusOrW, 36) : new THREE.PlaneGeometry(radiusOrW, h);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: uniforms as any, transparent: true, depthWrite: false, blending: type === 3 ? THREE.NormalBlending : THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vView; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vView = mv.xyz; gl_Position = projectionMatrix * mv; }', fragmentShader: RETICLE_FRAG }));
  return { mesh, uniforms };
}

interface OpticOut { sightY: number; eyeZ: number; reticle: ReticleUniforms | null; scoped: boolean; extra: THREE.Object3D[] }
/** Adds an optic sitting on a rail whose top is at height y, centred at z. zFront = where the front iron sight goes. */
function optic(k: Kit, M: Mats, type: OpticId, y: number, z: number, zFront: number): OpticOut {
  const extra: THREE.Object3D[] = [];
  if (type === 'iron') {
    const sy = y + 0.03;
    k.put(rb(0.022, 0.012, 0.03, 0.002), M.dark, 0, y + 0.006, z + 0.06); k.put(new THREE.TorusGeometry(0.0085, 0.0028, 8, 20), M.dark, 0, sy, z + 0.06);
    k.put(bx(0.006, 0.014, 0.006), M.dark, 0, y + 0.017, z + 0.06);
    k.put(rb(0.022, 0.012, 0.03, 0.002), M.dark, 0, y + 0.006, zFront); k.put(bx(0.003, 0.03, 0.004), M.dark, 0, y + 0.015, zFront);
    for (const s of [-1, 1]) k.put(bx(0.003, 0.03, 0.02), M.dark, s * 0.0095, y + 0.02, zFront, 0, 0, s * -0.18);
    return { sightY: sy, eyeZ: z + 0.06 + 0.2, reticle: null, scoped: false, extra };
  }
  if (type === 'reddot') {
    const sy = y + 0.049;
    k.put(rb(0.03, 0.022, 0.05, 0.003), M.dark, 0, y + 0.012, z);
    k.put(cz(0.0265, 0.0265, 0.07, 32, true), M.dark, 0, sy, z); k.put(cz(0.0235, 0.0235, 0.07, 32, true), M.dark, 0, sy, z);
    k.put(new THREE.RingGeometry(0.0235, 0.0265, 32), M.dark, 0, sy, z + 0.035); k.put(new THREE.RingGeometry(0.0235, 0.0265, 32).rotateY(Math.PI), M.dark, 0, sy, z - 0.035);
    k.put(cyY(0.007, 0.012), M.dark, 0, sy + 0.03, z); k.put(cx(0.007, 0.012, 12), M.dark, 0.03, sy, z); k.put(rb(0.012, 0.014, 0.02, 0.002), M.dark, -0.031, sy - 0.006, z);
    const front = new THREE.Mesh(new THREE.CircleGeometry(0.0235, 32), M.glass); front.position.set(0, sy, z - 0.03); extra.push(front);
    const r = reticleMesh(0.0235, null, 0, 1); r.mesh.position.set(0, sy, z + 0.018); extra.push(r.mesh);
    return { sightY: sy, eyeZ: z + 0.035 + 0.235, reticle: r.uniforms, scoped: false, extra };
  }
  if (type === 'holo') {
    const sy = y + 0.04, w = 0.042, h = 0.034;
    k.put(rb(0.044, 0.02, 0.085, 0.003), M.dark, 0, y + 0.011, z); k.put(rb(0.03, 0.014, 0.03, 0.002), M.metal, 0, y + 0.012, z + 0.05);
    for (const s of [-1, 1]) k.put(rb(0.004, h + 0.01, 0.04, 0.0015), M.dark, s * (w / 2 + 0.002), sy, z - 0.01);
    k.put(rb(w + 0.008, 0.004, 0.04, 0.0015), M.dark, 0, sy + h / 2 + 0.004, z - 0.01);
    for (const s of [-1, 1]) k.put(cx(0.004, 0.006, 8), M.steel, s * (w / 2 + 0.006), sy - 0.006, z - 0.01);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.glass); front.position.set(0, sy, z - 0.026); extra.push(front);
    const r = reticleMesh(w, h, 1, 1); r.mesh.position.set(0, sy, z + 0.006); extra.push(r.mesh);
    return { sightY: sy, eyeZ: z + 0.01 + 0.22, reticle: r.uniforms, scoped: false, extra };
  }
  // magnified scopes: a housing that hides while aiming, leaving the eyepiece ring + reticle
  const x4 = type === 'x4', sy = y + (x4 ? 0.046 : 0.044), ocR = x4 ? 0.02 : 0.019, zoom = x4 ? 4 : 2.5;
  const zl = z + (x4 ? 0.115 : 0.06);
  k.put(rb(0.026, 0.02, x4 ? 0.14 : 0.07, 0.003), M.dark, 0, y + 0.012, z);
  const prev = k.g; k.group('scopeBody');
  if (x4) {
    k.put(cz(0.016, 0.016, 0.2, 20), M.dark, 0, sy, z); k.put(cz(0.025, 0.018, 0.06, 24), M.dark, 0, sy, z - 0.125); k.put(cz(0.026, 0.026, 0.012, 24), M.metal, 0, sy, z - 0.152);
    k.put(cz(0.021, 0.017, 0.045, 24), M.dark, 0, sy, z + 0.09); k.put(cyY(0.009, 0.02), M.metal, 0, sy + 0.022, z); k.put(cx(0.009, 0.02, 12), M.metal, 0.022, sy, z);
    for (const dz of [-0.045, 0.045]) k.put(rb(0.04, 0.042, 0.016, 0.003), M.metal, 0, sy - 0.006, z + dz);
  } else {
    k.put(rb(0.04, 0.04, 0.085, 0.006), M.dark, 0, sy, z - 0.005); k.put(cz(0.024, 0.021, 0.04, 24), M.dark, 0, sy, z - 0.06); k.put(cz(0.0205, 0.0205, 0.03, 24), M.dark, 0, sy, z + 0.045);
    k.put(rb(0.012, 0.01, 0.06, 0.002), M.fde, 0, sy + 0.024, z - 0.005); k.put(cyY(0.008, 0.012), M.metal, 0.012, sy + 0.022, z + 0.01);
  }
  k.group(prev);
  // eyepiece: wide black ring = scope shadow
  const ring = new THREE.Mesh(new THREE.RingGeometry(ocR, ocR * 5, 48), M.black); ring.position.set(0, sy, zl); ring.userData.fp = true; extra.push(ring);
  const lip = new THREE.Mesh(cz(ocR * 1.12, ocR * 1.12, 0.02, 32, true), M.dark); lip.position.set(0, sy, zl - 0.01); extra.push(lip);
  const r = reticleMesh(ocR, null, x4 ? 3 : 2, 1 / zoom); r.mesh.position.set(0, sy, zl - 0.002); extra.push(r.mesh);
  return { sightY: sy, eyeZ: zl + (x4 ? 0.155 : 0.125), reticle: r.uniforms, scoped: true, extra };
}

function makeArm(M: Mats, side: 1 | -1) {
  const arm = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { const k = new THREE.Mesh(g, m); k.position.set(x * side, y, z); k.rotation.set(rx, ry * side, rz * side); arm.add(k); return k; };
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 5, 12).rotateX(Math.PI / 2);
  // palm and the padded back of the hand
  add(rb(0.058, 0.09, 0.082, 0.022), M.glove, 0.014, -0.005, 0.004);
  add(rb(0.012, 0.064, 0.056, 0.005), M.leather, 0.041, -0.006, 0.008);
  for (let i = 0; i < 4; i++) add(rb(0.017, 0.0165, 0.022, 0.007), M.pad, 0.043, 0.03 - i * 0.0205, -0.03); // hard knuckle guard
  add(rb(0.008, 0.074, 0.006, 0.002), M.leather, 0.044, -0.002, -0.016);
  // three fingers wrapped round the grip: knuckle, first joint, then the tip curling back
  for (let i = 0; i < 3; i++) {
    const r = [0.0098, 0.0095, 0.0086][i], y = -0.004 - i * 0.021, z = -0.018 + i * 0.002;
    add(cap(r, 0.03), M.glove, -0.02, y, z); add(new THREE.SphereGeometry(r * 1.08, 12, 10), M.glove, -0.0275, y, z - 0.021);
    add(cap(r * 0.94, 0.02), M.glove, -0.0345, y, z - 0.004); add(rb(0.004, r * 1.5, 0.014, 0.0015), M.leather, -0.0105, y, z - 0.004);
  }
  // trigger finger and thumb
  add(cap(0.0096, 0.036), M.glove, -0.019, 0.026, -0.03); add(cap(0.0088, 0.014), M.glove, -0.0215, 0.0235, -0.058, 0.25, 0.3);
  add(new THREE.SphereGeometry(0.0165, 14, 10), M.glove, -0.006, 0.036, 0.03); add(cap(0.0115, 0.034), M.glove, -0.02, 0.04, 0.012, 0.2); add(cap(0.0102, 0.012), M.glove, -0.0215, 0.0445, -0.016, 0.1);
  // wrist strap with a velcro tab, then the cuff of the sleeve
  add(cz(0.0362, 0.0348, 0.03, 20), M.strap, 0.016, -0.004, 0.062); add(rb(0.014, 0.024, 0.024, 0.003), M.pad, 0.05, 0.002, 0.062);
  add(cz(0.0335, 0.0335, 0.02, 18), M.glove, 0.016, -0.004, 0.09);
  // forearm: cloth with folds that bunch up towards the wrist and elbow
  const fg = new THREE.CylinderGeometry(0.0315, 0.046, 0.44, 26, 22).rotateX(Math.PI / 2); const fp = fg.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const z = fp.getZ(i), a = Math.atan2(fp.getY(i), fp.getX(i)), ends = Math.pow(Math.abs(z) / 0.22, 2);
    const kk = 1 + Math.sin(z * 120 + Math.sin(a * 2) * 1.6) * (0.018 + ends * 0.035) + Math.sin(a * 3 + z * 30) * 0.022 + Math.sin(a * 7 + z * 55) * 0.008;
    fp.setXY(i, fp.getX(i) * kk, fp.getY(i) * kk * 0.94);
  }
  fg.computeVertexNormals(); add(fg, M.sleeve, 0.016, -0.004, 0.285);
  add(cz(0.0352, 0.0345, 0.014, 20), M.sleeve, 0.016, -0.004, 0.104); // rolled cuff
  if (side === -1) { // wrist watch on the support arm
    add(cz(0.0368, 0.0368, 0.016, 20), M.strap, 0.016, -0.004, 0.128); add(cz(0.014, 0.014, 0.009, 18).rotateX(Math.PI / 2), M.pad, 0.016, 0.036, 0.128); add(cz(0.011, 0.011, 0.002, 18).rotateX(Math.PI / 2), M.watch, 0.016, 0.0412, 0.128);
  }
  return arm;
}

interface Built { muzzleZ: number; muzzleY: number; railY: number; opticZ: number; frontSightZ: number; leftGrip: THREE.Vector3; leftRot: THREE.Euler; rightGrip: THREE.Vector3; magOrigin: THREE.Vector3; magPos: THREE.Vector3; boltOrigin?: THREE.Vector3; pumpOrigin?: THREE.Vector3; cylOrigin?: THREE.Vector3; lightPos?: THREE.Vector3; laserPos: THREE.Vector3; hip: THREE.Vector3; handgun?: boolean; back: number }
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** AR-pattern rifle used for the carbine and the marksman rifle. */
function rifle(k: Kit, M: Mats, a: Attachments, o: { hg: number; barrel: number; dmr: boolean }): Built {
  const BY = 0.02;
  k.put(rb(0.044, 0.05, 0.2, 0.006), M.metal, 0, 0.02, -0.02); k.put(rb(0.04, 0.046, 0.175, 0.005), M.metal, 0, -0.022, 0);
  k.put(rb(0.038, 0.062, 0.066, 0.004), M.metal, 0, -0.058, -0.066);
  k.put(bx(0.0015, 0.02, 0.055), M.dark, 0.0222, 0.024, -0.035); k.put(rb(0.006, 0.012, 0.016, 0.002), M.metal, 0.024, 0.02, 0);
  k.put(cz(0.0055, 0.0055, 0.02, 10), M.steel, 0.022, 0.03, 0.03, 0, 0.5, 0); k.put(rb(0.052, 0.012, 0.022, 0.003), M.dark, 0, 0.04, 0.086);
  for (const [y, z] of [[-0.012, 0.035], [-0.03, -0.02], [-0.01, -0.095]]) k.put(cx(0.0035, 0.046), M.steel, 0, y, z);
  k.put(rb(0.006, 0.008, 0.024, 0.002), M.dark, -0.0225, -0.008, 0.045); k.put(rb(0.005, 0.02, 0.012, 0.002), M.dark, -0.0225, 0.004, -0.045);
  k.put(bx(0.008, 0.005, 0.062), M.metal, 0, -0.07, 0.005); k.put(bx(0.008, 0.028, 0.005), M.metal, 0, -0.057, -0.026); k.put(rb(0.006, 0.022, 0.007, 0.002), M.steel, 0, -0.054, 0.012, 0.25);
  k.put(rb(0.03, 0.1, 0.046, 0.008), M.poly, 0, -0.088, 0.062, -0.3);
  k.group('stock');
  k.put(cz(0.0145, 0.0145, 0.2, 16), M.metal, 0, 0.012, 0.18);
  if (o.dmr) { k.put(rb(0.04, 0.06, 0.2, 0.01), M.poly, 0, 0.0, 0.22); k.put(rb(0.036, 0.03, 0.1, 0.008), M.fde, 0, 0.04, 0.2); k.put(rb(0.042, 0.12, 0.05, 0.01), M.poly, 0, -0.025, 0.305); k.put(rb(0.044, 0.13, 0.014, 0.004), M.pad, 0, -0.025, 0.335); }
  else { k.put(rb(0.036, 0.052, 0.14, 0.008), M.poly, 0, 0.008, 0.2); k.put(rb(0.04, 0.115, 0.07, 0.01), M.poly, 0, -0.022, 0.262); k.put(rb(0.042, 0.125, 0.014, 0.004), M.pad, 0, -0.02, 0.3); }
  k.group('body');
  const hgF = -0.12 - o.hg;
  k.put(cz(0.0275, 0.0275, o.hg, 8).rotateZ(Math.PI / 8), M.metal, 0, BY, -0.12 - o.hg / 2); k.put(cz(0.029, 0.029, 0.018, 8).rotateZ(Math.PI / 8), M.dark, 0, BY, -0.125);
  for (let z = -0.16; z > hgF + 0.03; z -= 0.05) for (const s of [-1, 1]) { k.put(bx(0.002, 0.011, 0.034), M.dark, s * 0.0262, BY, z); k.put(bx(0.011, 0.002, 0.034), M.dark, s * 0.0185, 0.001, z, 0, 0, s * Math.PI / 4); }
  rail(k, M, 0.08, hgF, 0.0475);
  const bEnd = hgF - o.barrel;
  k.put(cz(0.0085, 0.0085, o.barrel + 0.02, 14), M.dark, 0, BY, hgF - o.barrel / 2 + 0.01);
  const muzzleZ = muzzleDevice(k, M, a, bEnd, BY, 0.0085);
  let leftGrip = V(0, -0.02, -0.25), leftRot = new THREE.Euler(0.5, -0.5, 1.2);
  if (a.grip) { k.put(rb(0.028, 0.085, 0.03, 0.008), M.poly, 0, -0.05, -0.27, 0.08); k.put(rb(0.03, 0.012, 0.045, 0.003), M.dark, 0, -0.009, -0.27); leftGrip = V(0, -0.055, -0.268); leftRot = new THREE.Euler(0.5, -0.5, 0.1); }
  if (o.dmr) { for (const s of [-1, 1]) k.put(cz(0.004, 0.004, 0.16, 8), M.dark, s * 0.012, -0.014, hgF + 0.1); k.put(rb(0.03, 0.014, 0.03, 0.003), M.dark, 0, -0.008, hgF + 0.03); }
  const lz = hgF + 0.06;
  k.put(cz(0.0135, 0.012, 0.075, 16), M.dark, 0.041, BY, lz); k.put(cz(0.0155, 0.0155, 0.02, 16), M.dark, 0.041, BY, lz - 0.04); k.put(rb(0.012, 0.016, 0.03, 0.002), M.dark, 0.031, BY, lz + 0.005);
  k.group('mag', V(0, -0.085, -0.066));
  if (o.dmr) { k.put(rb(0.027, 0.115, 0.068, 0.005), M.metal, 0, -0.13, -0.066); k.put(rb(0.031, 0.012, 0.072, 0.003), M.dark, 0, -0.19, -0.066); }
  else { k.put(rb(0.027, 0.17, 0.058, 0.005), M.fde, 0, -0.155, -0.075, 0.13); for (const dy of [0.1, 0.125]) k.put(bx(0.029, 0.004, 0.06), M.fde, 0, -0.085 - dy, -0.066 - dy * 0.13, 0.13); k.put(rb(0.031, 0.012, 0.064, 0.003), M.fde, 0, -0.24, -0.087, 0.13); }
  k.group('bolt', V(0.0224, 0.024, -0.035)); k.put(bx(0.0018, 0.016, 0.05), M.steel, 0.0224, 0.024, -0.035);
  k.group('body');
  return { muzzleZ, muzzleY: BY, railY: 0.053, opticZ: -0.03, frontSightZ: hgF + 0.03, leftGrip, leftRot, rightGrip: V(0, -0.09, 0.064), magOrigin: V(0, -0.085, -0.066), magPos: V(0, -0.2, -0.05),
    boltOrigin: V(0.0224, 0.024, -0.035), lightPos: V(0.041, BY, lz - 0.0505), laserPos: V(-0.036, 0.03, hgF + 0.05), hip: V(0.118, -0.172, -0.4), back: o.dmr ? 0.34 : 0.3 };
}
function smg(k: Kit, M: Mats, a: Attachments): Built {
  const BY = 0.022;
  k.put(rb(0.042, 0.062, 0.27, 0.008), M.metal, 0, 0.014, -0.05); k.put(rb(0.036, 0.03, 0.12, 0.005), M.poly, 0, -0.03, 0.02);
  k.put(rb(0.03, 0.1, 0.044, 0.008), M.poly, 0, -0.085, 0.06, -0.26); k.put(bx(0.008, 0.005, 0.06), M.metal, 0, -0.064, 0.0); k.put(rb(0.006, 0.02, 0.007, 0.002), M.steel, 0, -0.05, 0.012, 0.25);
  k.put(rb(0.036, 0.05, 0.05, 0.004), M.metal, 0, -0.04, -0.085); k.put(bx(0.0015, 0.018, 0.045), M.dark, 0.0212, 0.02, -0.04);
  k.put(rb(0.01, 0.012, 0.03, 0.003), M.steel, -0.026, 0.03, -0.12); k.put(rb(0.046, 0.052, 0.13, 0.008), M.poly, 0, 0.012, -0.245);
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) k.put(bx(0.002, 0.012, 0.025), M.dark, s * 0.0235, 0.014, -0.21 - i * 0.035);
  rail(k, M, 0.075, -0.3, 0.0475);
  k.put(cz(0.008, 0.008, 0.07, 14), M.dark, 0, BY, -0.335);
  const muzzleZ = muzzleDevice(k, M, a, -0.36, BY, 0.008);
  let leftGrip = V(0, -0.026, -0.245), leftRot = new THREE.Euler(0.5, -0.5, 1.2);
  if (a.grip) { k.put(rb(0.026, 0.075, 0.028, 0.008), M.poly, 0, -0.05, -0.25, 0.08); leftGrip = V(0, -0.055, -0.248); leftRot = new THREE.Euler(0.5, -0.5, 0.1); }
  k.put(cz(0.012, 0.011, 0.06, 14), M.dark, 0.036, BY, -0.27); k.put(cz(0.014, 0.014, 0.016, 14), M.dark, 0.036, BY, -0.3);
  k.group('stock'); for (const s of [-1, 1]) k.put(bx(0.005, 0.008, 0.2), M.metal, s * 0.019, 0.02, 0.18); k.put(rb(0.046, 0.11, 0.016, 0.005), M.pad, 0, -0.01, 0.285); k.put(rb(0.04, 0.02, 0.03, 0.004), M.metal, 0, 0.02, 0.09);
  k.group('mag', V(0, -0.06, -0.085)); k.put(rb(0.024, 0.2, 0.038, 0.004), M.metal, 0, -0.15, -0.092, 0.06); k.put(rb(0.027, 0.01, 0.042, 0.003), M.dark, 0, -0.252, -0.098, 0.06);
  k.group('bolt', V(0.0214, 0.02, -0.04)); k.put(bx(0.0018, 0.014, 0.04), M.steel, 0.0214, 0.02, -0.04); k.group('body');
  return { muzzleZ, muzzleY: BY, railY: 0.053, opticZ: -0.05, frontSightZ: -0.27, leftGrip, leftRot, rightGrip: V(0, -0.088, 0.062), magOrigin: V(0, -0.06, -0.085), magPos: V(0, -0.2, -0.07),
    boltOrigin: V(0.0214, 0.02, -0.04), lightPos: V(0.036, BY, -0.3085), laserPos: V(-0.03, 0.03, -0.26), hip: V(0.112, -0.165, -0.36), back: 0.3 };
}
function shotgun(k: Kit, M: Mats, a: Attachments): Built {
  const BY = 0.03;
  k.put(rb(0.044, 0.06, 0.21, 0.008), M.metal, 0, 0.012, -0.03); k.put(bx(0.0015, 0.02, 0.07), M.dark, 0.0222, 0.02, -0.05); k.put(bx(0.03, 0.002, 0.08), M.dark, 0, -0.0185, -0.06);
  k.put(bx(0.008, 0.005, 0.06), M.metal, 0, -0.045, 0.045); k.put(rb(0.006, 0.02, 0.007, 0.002), M.steel, 0, -0.032, 0.05, 0.25);
  k.put(cz(0.0105, 0.0105, 0.5, 16), M.dark, 0, BY, -0.38); k.put(cz(0.0118, 0.0118, 0.4, 16), M.metal, 0, 0.003, -0.33); k.put(cz(0.013, 0.013, 0.02, 16), M.steel, 0, 0.003, -0.535);
  k.put(rb(0.016, 0.04, 0.014, 0.003), M.metal, 0, 0.016, -0.5); k.put(new THREE.SphereGeometry(0.003, 8, 6), M.steel, 0, BY + 0.0125, -0.62);
  rail(k, M, 0.06, -0.12, 0.0445);
  k.group('stock'); k.put(rb(0.034, 0.11, 0.05, 0.01), M.poly, 0, -0.06, 0.1, -0.35); k.put(rb(0.04, 0.06, 0.24, 0.012), M.poly, 0, -0.012, 0.2, 0.12); k.put(rb(0.042, 0.12, 0.016, 0.005), M.pad, 0, -0.03, 0.325);
  k.group('pump', V(0, 0.0, -0.31)); k.put(rb(0.05, 0.046, 0.17, 0.012), M.poly, 0, 0.004, -0.31); for (let i = 0; i < 7; i++) k.put(bx(0.052, 0.03, 0.006), M.dark, 0, 0.0, -0.25 - i * 0.02);
  for (const s of [-1, 1]) k.put(bx(0.003, 0.006, 0.2), M.steel, s * 0.018, 0.018, -0.2);
  k.group('bolt', V(0.0224, 0.02, -0.05)); k.put(bx(0.0018, 0.016, 0.06), M.steel, 0.0224, 0.02, -0.05); k.group('body');
  return { muzzleZ: -0.63, muzzleY: BY, railY: 0.05, opticZ: -0.03, frontSightZ: -0.6, leftGrip: V(0, -0.02, -0.31), leftRot: new THREE.Euler(0.5, -0.5, 1.2), rightGrip: V(0, -0.07, 0.1), magOrigin: V(0, 0, 0), magPos: V(0, -0.05, -0.06),
    boltOrigin: V(0.0224, 0.02, -0.05), pumpOrigin: V(0, 0, -0.31), laserPos: V(-0.016, 0.003, -0.5), hip: V(0.118, -0.17, -0.4), back: 0.33 };
}
function lmg(k: Kit, M: Mats, a: Attachments): Built {
  const BY = 0.022;
  k.put(rb(0.056, 0.078, 0.32, 0.008), M.metal, 0, 0.012, -0.06); k.put(rb(0.058, 0.02, 0.22, 0.006), M.dark, 0, 0.055, -0.07); k.put(bx(0.0015, 0.024, 0.07), M.dark, 0.0282, 0.02, -0.06);
  k.put(rb(0.03, 0.1, 0.046, 0.008), M.poly, 0, -0.085, 0.07, -0.28); k.put(bx(0.008, 0.005, 0.06), M.metal, 0, -0.066, 0.01); k.put(rb(0.006, 0.02, 0.007, 0.002), M.steel, 0, -0.05, 0.02, 0.25);
  k.put(rb(0.058, 0.058, 0.2, 0.01), M.poly, 0, 0.004, -0.32); for (let i = 0; i < 4; i++) for (const s of [-1, 1]) k.put(bx(0.002, 0.014, 0.028), M.dark, s * 0.0295, 0.012, -0.25 - i * 0.045);
  rail(k, M, 0.04, -0.18, 0.068);
  k.put(cz(0.012, 0.012, 0.3, 16), M.dark, 0, BY, -0.55); k.put(cz(0.007, 0.007, 0.26, 10), M.metal, 0, -0.006, -0.5); k.put(rb(0.022, 0.04, 0.02, 0.003), M.metal, 0, 0.008, -0.62);
  k.put(rb(0.01, 0.012, 0.11, 0.004), M.dark, 0, 0.066, -0.34); for (const z of [-0.29, -0.39]) k.put(bx(0.008, 0.03, 0.008), M.dark, 0, 0.05, z);
  const muzzleZ = muzzleDevice(k, M, a, -0.7, BY, 0.011);
  for (const s of [-1, 1]) { k.put(cz(0.005, 0.005, 0.24, 8), M.dark, s * 0.02, -0.03, -0.5); k.put(bx(0.012, 0.006, 0.03), M.dark, s * 0.02, -0.03, -0.38); }
  let leftGrip = V(0, -0.03, -0.32), leftRot = new THREE.Euler(0.5, -0.5, 1.2);
  if (a.grip) { k.put(rb(0.028, 0.085, 0.03, 0.008), M.poly, 0, -0.068, -0.3, 0.08); leftGrip = V(0, -0.075, -0.298); leftRot = new THREE.Euler(0.5, -0.5, 0.1); }
  k.group('stock'); k.put(cz(0.015, 0.015, 0.22, 14), M.metal, 0, 0.02, 0.2); k.put(rb(0.03, 0.008, 0.2, 0.003), M.metal, 0, -0.04, 0.2, 0.18); k.put(rb(0.044, 0.13, 0.03, 0.008), M.poly, 0, -0.01, 0.31); k.put(rb(0.046, 0.14, 0.012, 0.004), M.pad, 0, -0.01, 0.33);
  k.group('mag', V(-0.012, -0.03, -0.1)); k.put(rb(0.1, 0.11, 0.1, 0.012), M.od, -0.012, -0.085, -0.1); k.put(rb(0.104, 0.012, 0.104, 0.004), M.dark, -0.012, -0.028, -0.1); k.put(rb(0.03, 0.02, 0.05, 0.004), M.steel, -0.03, 0.058, -0.1);
  k.group('bolt', V(0.0284, 0.02, -0.06)); k.put(bx(0.0018, 0.018, 0.05), M.steel, 0.0284, 0.02, -0.06); k.group('body');
  return { muzzleZ, muzzleY: BY, railY: 0.0735, opticZ: -0.07, frontSightZ: -0.61, leftGrip, leftRot, rightGrip: V(0, -0.088, 0.072), magOrigin: V(-0.012, -0.03, -0.1), magPos: V(-0.02, -0.16, -0.1),
    boltOrigin: V(0.0284, 0.02, -0.06), laserPos: V(-0.034, 0.02, -0.4), hip: V(0.125, -0.185, -0.4), back: 0.34 };
}
function sniper(k: Kit, M: Mats, a: Attachments): Built {
  const BY = 0.026;
  k.put(rb(0.046, 0.058, 0.5, 0.012), M.od, 0, -0.008, -0.14); k.put(cz(0.017, 0.017, 0.26, 16), M.metal, 0, BY, -0.02); k.put(bx(0.0015, 0.016, 0.07), M.dark, 0.0172, BY, -0.04);
  k.put(cz(0.0115, 0.0105, 0.5, 16), M.dark, 0, BY, -0.4); for (let i = 0; i < 6; i++) k.put(cz(0.0125, 0.0125, 0.012, 12), M.metal, 0, BY, -0.2 - i * 0.05);
  const muzzleZ = muzzleDevice(k, M, a, -0.65, BY, 0.011);
  rail(k, M, 0.1, -0.16, 0.0445);
  k.put(bx(0.008, 0.005, 0.055), M.metal, 0, -0.058, 0.07); k.put(rb(0.006, 0.02, 0.007, 0.002), M.steel, 0, -0.044, 0.075, 0.25);
  for (const s of [-1, 1]) { k.put(cz(0.005, 0.005, 0.2, 8), M.dark, s * 0.016, -0.042, -0.3); k.put(bx(0.01, 0.006, 0.03), M.dark, s * 0.016, -0.042, -0.2); }
  k.group('stock'); k.put(rb(0.036, 0.11, 0.05, 0.012), M.od, 0, -0.075, 0.13, -0.3); k.put(rb(0.042, 0.05, 0.22, 0.012), M.od, 0, 0.012, 0.24); k.put(rb(0.036, 0.022, 0.12, 0.008), M.poly, 0, 0.046, 0.23);
  k.put(rb(0.04, 0.1, 0.07, 0.012), M.od, 0, -0.05, 0.32); k.put(rb(0.044, 0.15, 0.016, 0.005), M.pad, 0, -0.03, 0.362);
  k.group('mag', V(0, -0.04, -0.06)); k.put(rb(0.03, 0.07, 0.075, 0.006), M.metal, 0, -0.065, -0.06); k.put(rb(0.033, 0.01, 0.08, 0.003), M.dark, 0, -0.103, -0.06);
  k.group('bolt', V(0.012, BY, 0.07)); k.put(cz(0.009, 0.009, 0.09, 12), M.steel, 0, BY, 0.09); k.put(cx(0.005, 0.045, 8), M.steel, 0.03, BY - 0.006, 0.075, 0, 0, -0.5); k.put(new THREE.SphereGeometry(0.011, 12, 8), M.dark, 0.052, BY - 0.018, 0.075);
  k.group('body');
  return { muzzleZ, muzzleY: BY, railY: 0.05, opticZ: -0.03, frontSightZ: -0.14, leftGrip: V(0, -0.045, -0.25), leftRot: new THREE.Euler(0.5, -0.5, 1.2), rightGrip: V(0, -0.078, 0.132), magOrigin: V(0, -0.04, -0.06), magPos: V(0, -0.13, -0.06),
    boltOrigin: V(0.012, BY, 0.07), laserPos: V(-0.028, 0.0, -0.36), hip: V(0.122, -0.178, -0.42), back: 0.37 };
}
function handgun(k: Kit, M: Mats, a: Attachments, kind: 'pistol' | 'mp'): Built {
  const mp = kind === 'mp', SL = mp ? 0.2 : 0.185, SY = 0.026;
  k.put(rb(0.027, 0.024, 0.15, 0.004), M.poly, 0, -0.002, -0.055); k.put(rb(0.029, 0.105, 0.048, 0.008), M.poly, 0, -0.062, 0.028, -0.24);
  k.put(bx(0.007, 0.004, 0.05), M.poly, 0, -0.04, -0.03); k.put(bx(0.007, 0.03, 0.004), M.poly, 0, -0.027, -0.055); k.put(rb(0.005, 0.018, 0.006, 0.002), M.steel, 0, -0.026, -0.02, 0.25);
  k.put(rb(0.022, 0.012, 0.05, 0.002), M.dark, 0, -0.016, -0.1); k.put(rb(0.004, 0.006, 0.02, 0.001), M.dark, -0.0145, 0.002, -0.01);
  if (mp) { k.put(rb(0.022, 0.05, 0.022, 0.006), M.poly, 0, -0.045, -0.105, 0.1); }
  k.group('bolt', V(0, SY, -0.045));
  k.put(rb(0.0275, 0.03, SL, 0.004), M.metal, 0, SY, -0.045 - (SL - 0.185) / 2); for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.put(bx(0.001, 0.018, 0.003), M.dark, s * 0.0139, SY, 0.03 - i * 0.007);
  k.put(bx(0.0015, 0.012, 0.035), M.steel, 0.0138, SY + 0.004, -0.04);
  if (a.optic !== 'reddot') { for (const s of [-1, 1]) k.put(bx(0.005, 0.006, 0.006), M.dark, s * 0.006, SY + 0.018, 0.04); k.put(bx(0.004, 0.006, 0.006), M.dark, 0, SY + 0.018, -0.045 - SL / 2 + 0.012); }
  k.group('body');
  const front = -0.045 - (mp ? SL - 0.0925 : SL / 2);
  k.put(cz(0.0065, 0.0065, 0.03, 12), M.steel, 0, SY, front - 0.008);
  const muzzleZ = a.suppressor ? muzzleDevice(k, M, a, front - 0.02, SY, 0.0075) : front - 0.022;
  k.group('mag', V(0, -0.04, 0.022));
  const ml = mp ? 0.2 : 0.11; k.put(rb(0.022, ml, 0.034, 0.004), M.metal, 0, -0.045 - ml / 2 + 0.03, 0.022 + (ml / 2 - 0.03) * 0.24, -0.24); k.put(rb(0.03, 0.012, 0.046, 0.004), M.dark, 0, -0.045 - ml + 0.03, 0.022 + (ml - 0.03) * 0.245, -0.24);
  k.group('body');
  return { muzzleZ, muzzleY: SY, railY: SY + 0.0155, opticZ: 0.005, frontSightZ: 0, leftGrip: V(-0.012, -0.075, 0.02), leftRot: new THREE.Euler(0.45, -0.62, -0.35), rightGrip: V(0.004, -0.066, 0.036), magOrigin: V(0, -0.04, 0.022), magPos: V(0, -0.15, 0.05),
    boltOrigin: V(0, SY, -0.045), laserPos: V(0, -0.016, -0.115), hip: V(0.1, -0.135, -0.38), handgun: true, back: 0.06 };
}
function revolver(k: Kit, M: Mats, _a: Attachments): Built {
  const BY = 0.03;
  k.put(rb(0.026, 0.05, 0.085, 0.006), M.steel, 0, 0.012, -0.015); k.put(rb(0.024, 0.012, 0.06, 0.003), M.steel, 0, 0.04, -0.02); k.put(rb(0.022, 0.04, 0.15, 0.006), M.steel, 0, 0.022, -0.135); k.put(cz(0.0072, 0.0072, 0.15, 12), M.dark, 0, BY, -0.136);
  k.put(rb(0.004, 0.006, 0.12, 0.001), M.dark, 0, 0.044, -0.13); k.put(bx(0.004, 0.008, 0.008), M.dark, 0, 0.05, -0.2); for (const s of [-1, 1]) k.put(bx(0.004, 0.006, 0.006), M.dark, s * 0.006, 0.049, 0.02);
  k.put(rb(0.03, 0.105, 0.046, 0.012), M.wood, 0, -0.058, 0.04, -0.3); k.put(bx(0.007, 0.004, 0.045), M.steel, 0, -0.036, -0.015); k.put(bx(0.007, 0.026, 0.004), M.steel, 0, -0.024, -0.038); k.put(rb(0.005, 0.016, 0.006, 0.002), M.dark, 0, -0.024, -0.008, 0.25);
  k.put(rb(0.008, 0.018, 0.012, 0.002), M.dark, 0, 0.044, 0.03, -0.5);
  k.group('cyl', V(0, 0.012, -0.03)); k.put(cz(0.0215, 0.0215, 0.044, 24), M.metal, 0, 0.012, -0.03);
  for (let i = 0; i < 6; i++) { const an = i / 6 * Math.PI * 2; k.put(cz(0.0045, 0.0045, 0.03, 8), M.dark, Math.cos(an) * 0.0205, 0.012 + Math.sin(an) * 0.0205, -0.036); }
  k.group('body');
  return { muzzleZ: -0.215, muzzleY: BY, railY: 0.0465, opticZ: -0.02, frontSightZ: 0, leftGrip: V(-0.012, -0.07, 0.03), leftRot: new THREE.Euler(0.45, -0.62, -0.35), rightGrip: V(0.004, -0.062, 0.048), magOrigin: V(0, 0, 0), magPos: V(-0.04, -0.02, -0.03),
    cylOrigin: V(0, 0.012, -0.03), laserPos: V(0, 0.0, -0.17), hip: V(0.1, -0.135, -0.38), handgun: true, back: 0.07 };
}

/** Build a complete weapon. `arms: false` gives a clean model for menus and icons. */
export function buildWeapon(def: WeaponDef, a: Attachments, laserColor: LaserColor = 'red', arms = true, skin = 'standard', uniform = 'standard'): GunRig {
  const key = `${SKINS[skin] ? skin : 'standard'}|${UNIFORMS[uniform] ? uniform : 'standard'}`; let M = MATS.get(key)!;
  if (!M) { M = makeMats(SKINS[skin] ?? SKINS.standard, (UNIFORMS[uniform] ?? UNIFORMS.standard).tint); MATS.set(key, M); }
  const k = new Kit();
  const b = def.cls === 'ar' ? rifle(k, M, a, { hg: 0.275, barrel: 0.11, dmr: false }) : def.cls === 'dmr' ? rifle(k, M, a, { hg: 0.37, barrel: 0.17, dmr: true })
    : def.cls === 'smg' ? smg(k, M, a) : def.cls === 'shotgun' ? shotgun(k, M, a) : def.cls === 'lmg' ? lmg(k, M, a) : def.cls === 'sniper' ? sniper(k, M, a)
    : def.cls === 'revolver' ? revolver(k, M, a) : handgun(k, M, a, def.cls === 'mp' ? 'mp' : 'pistol');
  // optic
  let o: OpticOut;
  if (b.handgun) {
    if (a.optic === 'reddot') { // mini reflex on the slide / top strap
      const y = b.railY, z = b.opticZ + 0.02, prev = def.cls === 'revolver' ? 'body' : 'bolt';
      k.group(prev, def.cls === 'revolver' ? undefined : b.boltOrigin);
      k.put(rb(0.026, 0.008, 0.04, 0.002), M.dark, 0, y + 0.004, z); for (const s of [-1, 1]) k.put(rb(0.003, 0.026, 0.008, 0.001), M.dark, s * 0.0125, y + 0.02, z - 0.012); k.put(rb(0.028, 0.003, 0.008, 0.001), M.dark, 0, y + 0.0335, z - 0.012);
      k.group('body');
      const r = reticleMesh(0.022, 0.024, 0, 1); r.mesh.position.set(0, y + 0.02, z - 0.012);
      o = { sightY: y + 0.02, eyeZ: 0.36, reticle: r.uniforms, scoped: false, extra: [r.mesh] };
      (r.mesh as any).userData.slide = def.cls !== 'revolver';
    } else o = { sightY: b.railY + 0.0055, eyeZ: 0.36, reticle: null, scoped: false, extra: [] };
  } else o = optic(k, M, a.optic, b.railY, b.opticZ, b.frontSightZ);
  // laser module
  let laser: THREE.Object3D | null = null, laserBeam: THREE.Mesh | null = null;
  if (a.laser) {
    k.put(rb(0.018, 0.02, 0.05, 0.003), M.dark, b.laserPos.x, b.laserPos.y, b.laserPos.z); k.put(cz(0.004, 0.004, 0.006, 10), M.steel, b.laserPos.x, b.laserPos.y, b.laserPos.z - 0.027);
  }
  const root = new THREE.Group();
  const body = k.build('body'); root.add(body);
  const mk = (name: GroupName, origin?: THREE.Vector3) => { const g = k.build(name); if (origin) g.position.copy(origin); root.add(g); return g; };
  const stock = mk('stock'), mag = mk('mag', b.magOrigin), bolt = mk('bolt', b.boltOrigin), pump = mk('pump', b.pumpOrigin), cyl = mk('cyl', b.cylOrigin), scopeBody = mk('scopeBody');
  for (const e of o.extra) { if (e.userData.fp && !arms) continue; e.userData.keep = true; if (e.userData.slide) { e.position.sub(b.boltOrigin!); bolt.add(e); } else root.add(e); }
  if (a.laser) {
    laser = new THREE.Object3D(); laser.position.set(b.laserPos.x, b.laserPos.y, b.laserPos.z - 0.03); root.add(laser);
    const col = new THREE.Color(LASER_HEX[laserColor]);
    laserBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.0007, 0.0007, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.5), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(3), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    laser.add(laserBeam); laserBeam.visible = false;
  }
  let flashlight: THREE.Mesh | null = null;
  if (b.lightPos) { flashlight = new THREE.Mesh(new THREE.CircleGeometry(0.0135, 16).rotateY(Math.PI), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff3d6, emissiveIntensity: 0, roughness: 0.2 })); flashlight.position.copy(b.lightPos); root.add(flashlight); }
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, b.muzzleY, b.muzzleZ - 0.004); root.add(muzzle);
  const leftArm = makeArm(M, -1), rightArm = makeArm(M, 1);
  if (arms) {
    rightArm.position.copy(b.rightGrip); rightArm.rotation.set(b.handgun ? 0.5 : 0.62, b.handgun ? 0.22 : 0.3, -0.15); root.add(rightArm);
    leftArm.position.copy(b.leftGrip); leftArm.rotation.copy(b.leftRot); (b.pumpOrigin ? pump : root).add(leftArm);
    if (b.pumpOrigin) leftArm.position.sub(b.pumpOrigin);
  }
  root.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.receiveShadow = arms; m.frustumCulled = false; } });
  const leftGrip = b.pumpOrigin ? b.leftGrip.clone().sub(b.pumpOrigin) : b.leftGrip;
  return { root, muzzle, mag, bolt, pump, cyl, stock, scopeBody, leftArm, rightArm, leftGrip, leftRot: b.leftRot, magPos: b.pumpOrigin ? b.magPos.clone().sub(b.pumpOrigin) : b.magPos,
    sightY: o.sightY, eyeZ: o.eyeZ, hip: b.hip, handgun: !!b.handgun, scoped: o.scoped, flashlight, laser, laserBeam, reticle: o.reticle, length: b.back - b.muzzleZ, center: (b.back + b.muzzleZ) / 2 };
}

/** Star-shaped muzzle flash texture. */
export function flashTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d')!;
  g.translate(s / 2, s / 2);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, s / 2); grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.25, 'rgba(255,220,150,0.9)'); grad.addColorStop(0.6, 'rgba(255,140,40,0.35)'); grad.addColorStop(1, 'rgba(255,100,0,0)');
  g.fillStyle = grad; g.beginPath();
  const spikes = 7;
  for (let i = 0; i < spikes * 2; i++) { const r = i % 2 ? s * 0.14 : s * (0.3 + Math.random() * 0.2); const a = (i / (spikes * 2)) * Math.PI * 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  g.closePath(); g.fill(); g.beginPath(); g.arc(0, 0, s * 0.2, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
