// Procedural first-person weapon + arms. Units are metres, -Z is forward.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface GunRig {
  root: THREE.Group; muzzle: THREE.Object3D; mag: THREE.Group; bolt: THREE.Object3D;
  leftArm: THREE.Group; rightArm: THREE.Group; leftGrip: THREE.Vector3; magPos: THREE.Vector3;
  sightY: number; stock: THREE.Group; flashlight: THREE.Mesh; dotUniforms: { uForward: { value: THREE.Vector3 } };
}

function noiseTex(base: number, vary: number, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const v = base + (Math.random() - 0.5) * vary; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  g.globalAlpha = 0.25; for (let i = 0; i < 40; i++) { g.strokeStyle = Math.random() > 0.5 ? '#fff' : '#000'; g.lineWidth = Math.random() * 1.2; g.beginPath(); const x = Math.random() * size, y = Math.random() * size; g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 50, y + (Math.random() - 0.5) * 12); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); return t;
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

export function buildRifle(): GunRig {
  const rough = noiseTex(150, 70);
  const M = {
    metal: new THREE.MeshStandardMaterial({ color: 0x24272b, metalness: 0.55, roughness: 1.0, roughnessMap: rough, envMapIntensity: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x101113, metalness: 0.5, roughness: 0.95, roughnessMap: rough, envMapIntensity: 0.6 }),
    poly: new THREE.MeshStandardMaterial({ color: 0x17181a, metalness: 0.0, roughness: 1.0, roughnessMap: noiseTex(190, 60) }),
    fde: new THREE.MeshStandardMaterial({ color: 0x8a7558, metalness: 0.0, roughness: 0.95, roughnessMap: noiseTex(190, 60) }),
    steel: new THREE.MeshStandardMaterial({ color: 0x55585b, metalness: 0.8, roughness: 0.8, roughnessMap: rough, envMapIntensity: 0.7 }),
    glove: new THREE.MeshStandardMaterial({ color: 0x1b1c1e, metalness: 0, roughness: 0.92 }),
    pad: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, metalness: 0.1, roughness: 0.55 }),
    sleeve: new THREE.MeshStandardMaterial({ map: camoTex(), metalness: 0, roughness: 0.95 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x223040, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.28, envMapIntensity: 2 }),
  };
  const root = new THREE.Group();
  let parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const bodyParts = parts, stockParts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    if (!parts.has(m)) parts.set(m, []); parts.get(m)!.push(g.index ? g.toNonIndexed() : g);
  };
  const rb = (w: number, h: number, d: number, r = 0.004) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
  const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r0: number, r1: number, len: number, seg = 20, open = false) => new THREE.CylinderGeometry(r0, r1, len, seg, 1, open).rotateX(Math.PI / 2); // along Z

  // --- receiver ---
  put(rb(0.044, 0.05, 0.2, 0.006), M.metal, 0, 0.02, -0.02);
  put(rb(0.04, 0.046, 0.175, 0.005), M.metal, 0, -0.022, 0.0);
  put(rb(0.038, 0.062, 0.066, 0.004), M.metal, 0, -0.058, -0.066);                  // magwell
  put(bx(0.0015, 0.02, 0.055), M.dark, 0.0222, 0.024, -0.035);                        // ejection port
  put(rb(0.006, 0.012, 0.016, 0.002), M.metal, 0.024, 0.02, 0.0);                     // brass deflector
  put(cyl(0.0055, 0.0055, 0.02, 10), M.steel, 0.022, 0.03, 0.03, 0, 0.5, 0);           // forward assist
  put(rb(0.052, 0.012, 0.022, 0.003), M.dark, 0, 0.04, 0.086);                        // charging handle
  for (const [y, z] of [[-0.012, 0.035], [-0.03, -0.02], [-0.01, -0.095]]) { const p = new THREE.CylinderGeometry(0.0035, 0.0035, 0.046, 10).rotateZ(Math.PI / 2); put(p, M.steel, 0, y, z); }
  put(rb(0.006, 0.008, 0.024, 0.002), M.dark, -0.0225, -0.008, 0.045);                // fire selector
  put(rb(0.005, 0.02, 0.012, 0.002), M.dark, -0.0225, 0.004, -0.045);                 // bolt catch
  // trigger group
  put(bx(0.008, 0.005, 0.062), M.metal, 0, -0.07, 0.005); put(bx(0.008, 0.028, 0.005), M.metal, 0, -0.057, -0.026);
  put(rb(0.006, 0.022, 0.007, 0.002), M.steel, 0, -0.054, 0.012, 0.25);
  // pistol grip
  put(rb(0.03, 0.1, 0.046, 0.008), M.poly, 0, -0.088, 0.062, -0.3);
  // buffer tube + stock (separate so it can be hidden while aiming)
  parts = stockParts;
  put(cyl(0.0145, 0.0145, 0.2, 16), M.metal, 0, 0.012, 0.18);
  put(rb(0.036, 0.052, 0.14, 0.008), M.poly, 0, 0.008, 0.2);
  put(rb(0.04, 0.115, 0.07, 0.01), M.poly, 0, -0.022, 0.262);
  put(rb(0.042, 0.125, 0.014, 0.004), M.pad, 0, -0.02, 0.3);
  parts = bodyParts;
  // --- handguard + rail ---
  put(cyl(0.0275, 0.0275, 0.275, 8).rotateZ(Math.PI / 8), M.metal, 0, 0.02, -0.2575);
  put(cyl(0.029, 0.029, 0.018, 8).rotateZ(Math.PI / 8), M.dark, 0, 0.02, -0.125);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
    put(bx(0.002, 0.011, 0.034), M.dark, s * 0.0262, 0.02, -0.16 - i * 0.05);
    put(bx(0.011, 0.002, 0.034), M.dark, s * 0.0185, 0.0385 * 0 + 0.02 - 0.0185 * 1.0 - 0.0005, -0.16 - i * 0.05, 0, 0, s * Math.PI / 4);
  }
  put(bx(0.021, 0.007, 0.47), M.metal, 0, 0.0475, -0.155);
  for (let i = 0; i < 44; i++) put(bx(0.021, 0.0045, 0.0055), M.dark, 0, 0.053, 0.072 - i * 0.0105);
  // --- barrel + muzzle ---
  put(cyl(0.0085, 0.0085, 0.13, 14), M.dark, 0, 0.02, -0.45);
  put(cyl(0.0125, 0.0115, 0.055, 14), M.steel, 0, 0.02, -0.525);
  put(cyl(0.0135, 0.0135, 0.008, 14), M.dark, 0, 0.02, -0.5);
  for (const s of [-1, 1]) for (const z of [-0.518, -0.534]) put(bx(0.004, 0.006, 0.009), M.dark, s * 0.0115, 0.02, z);
  // --- folded back-up sights ---
  put(rb(0.02, 0.008, 0.03, 0.002), M.dark, 0, 0.06, 0.06); put(rb(0.02, 0.008, 0.03, 0.002), M.dark, 0, 0.06, -0.35);
  // --- red dot optic ---
  const SY = 0.102;
  put(rb(0.03, 0.022, 0.05, 0.003), M.dark, 0, 0.066, -0.03);
  put(cyl(0.0265, 0.0265, 0.07, 32, true), M.dark, 0, SY, -0.03);
  put(cyl(0.0235, 0.0235, 0.07, 32, true), M.dark, 0, SY, -0.03);
  put(new THREE.RingGeometry(0.0235, 0.0265, 32), M.dark, 0, SY, 0.005); put(new THREE.RingGeometry(0.0235, 0.0265, 32).rotateY(Math.PI), M.dark, 0, SY, -0.065);
  put(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 12), M.dark, 0, SY + 0.03, -0.03);
  put(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 12).rotateZ(Math.PI / 2), M.dark, 0.03, SY, -0.03);
  put(rb(0.012, 0.014, 0.02, 0.002), M.dark, -0.031, SY - 0.006, -0.03);
  // --- vertical foregrip + light ---
  put(rb(0.028, 0.085, 0.03, 0.008), M.poly, 0, -0.05, -0.27, 0.08);
  put(rb(0.03, 0.012, 0.045, 0.003), M.dark, 0, -0.009, -0.27);
  put(cyl(0.0135, 0.012, 0.075, 16), M.dark, 0.041, 0.02, -0.335); put(cyl(0.0155, 0.0155, 0.02, 16), M.dark, 0.041, 0.02, -0.375);
  put(rb(0.012, 0.016, 0.03, 0.002), M.dark, 0.031, 0.02, -0.33);

  const stock = new THREE.Group(); root.add(stock);
  for (const [set, parent] of [[bodyParts, root], [stockParts, stock]] as [typeof parts, THREE.Object3D][]) for (const [m, geos] of set) {
    for (const g of geos) { if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); }
    const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, m);
    (m as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    parent.add(mesh);
  }
  // Light lens (glows when the flashlight is on)
  const flashlight = new THREE.Mesh(new THREE.CircleGeometry(0.0135, 16).rotateY(Math.PI), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff3d6, emissiveIntensity: 0, roughness: 0.2 }));
  flashlight.position.set(0.041, 0.02, -0.3855); root.add(flashlight);
  // Optic lenses: tinted front glass, and a collimated red dot that stays on target as the gun moves.
  const front = new THREE.Mesh(new THREE.CircleGeometry(0.0235, 32), M.glass); front.position.set(0, SY, -0.06); root.add(front);
  const dotUniforms = { uForward: { value: new THREE.Vector3(0, 0, -1) } };
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0235, 32), new THREE.ShaderMaterial({
    uniforms: dotUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vView; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vView = mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 uForward; varying vec3 vView; void main(){ vec3 d = normalize(vView); float a = length(cross(d, uForward)); float dotI = 1.0 - smoothstep(0.0012, 0.0026, a); float halo = (1.0 - smoothstep(0.0, 0.008, a)) * 0.22; gl_FragColor = vec4(vec3(9.0, 0.45, 0.25) * (dotI + halo) + vec3(0.03,0.05,0.07), dotI + halo + 0.05); }',
  }));
  dot.position.set(0, SY, -0.012); root.add(dot);

  // --- magazine (separate so it can drop during reload) ---
  const mag = new THREE.Group(); mag.position.set(0, -0.085, -0.066); root.add(mag);
  const magGeo = [rb(0.027, 0.17, 0.058, 0.005).translate(0, -0.07, 0), bx(0.029, 0.004, 0.06).translate(0, -0.1, 0), bx(0.029, 0.004, 0.06).translate(0, -0.125, 0), rb(0.031, 0.012, 0.064, 0.003).translate(0, -0.157, 0)];
  const magMesh = new THREE.Mesh(mergeGeometries(magGeo.map((g) => (g.index ? g.toNonIndexed() : g)), false)!, M.fde); magMesh.rotation.x = 0.13; mag.add(magMesh);
  const bolt = new THREE.Mesh(bx(0.0018, 0.016, 0.05), M.steel); bolt.position.set(0.0224, 0.024, -0.035); root.add(bolt);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.02, -0.555); root.add(muzzle);

  // --- arms ---
  const makeArm = (side: 1 | -1) => {
    const arm = new THREE.Group();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { const k = new THREE.Mesh(g, m); k.position.set(x * side, y, z); k.rotation.set(rx, ry * side, rz * side); arm.add(k); return k; };
    add(rb(0.058, 0.09, 0.082, 0.02), M.glove, 0.014, -0.005, 0.004);                              // fist
    add(rb(0.02, 0.07, 0.06, 0.008), M.pad, 0.04, 0.0, -0.008);                                    // knuckle guard
    for (let i = 0; i < 3; i++) add(new THREE.CapsuleGeometry(0.0098, 0.03, 4, 10).rotateX(Math.PI / 2), M.glove, -0.02, -0.004 - i * 0.021, -0.018 + i * 0.002); // wrapped fingers
    add(new THREE.CapsuleGeometry(0.0098, 0.036, 4, 10).rotateX(Math.PI / 2), M.glove, -0.019, 0.026, -0.03);     // index
    add(new THREE.CapsuleGeometry(0.0115, 0.034, 4, 10).rotateX(Math.PI / 2), M.glove, -0.02, 0.04, 0.012, 0.2);  // thumb
    add(new THREE.CylinderGeometry(0.036, 0.034, 0.03, 16).rotateX(Math.PI / 2), M.pad, 0.016, -0.004, 0.062);    // cuff
    // forearm sleeve with soft cloth folds
    const fg = new THREE.CylinderGeometry(0.031, 0.045, 0.44, 18, 10).rotateX(Math.PI / 2);
    const fp = fg.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      const z = fp.getZ(i), a = Math.atan2(fp.getY(i), fp.getX(i));
      const k = 1 + Math.sin(z * 95 + Math.sin(a * 2) * 1.3) * 0.035 + Math.sin(a * 3 + z * 30) * 0.02;
      fp.setXY(i, fp.getX(i) * k, fp.getY(i) * k);
    }
    fg.computeVertexNormals();
    add(fg, M.sleeve, 0.016, -0.004, 0.285);
    add(new THREE.CylinderGeometry(0.0335, 0.0335, 0.02, 16).rotateX(Math.PI / 2), M.glove, 0.016, -0.004, 0.09);   // wrist strap
    return arm;
  };
  const rightArm = makeArm(1); rightArm.position.set(0, -0.09, 0.064); rightArm.rotation.set(0.62, 0.3, -0.15); root.add(rightArm);
  const leftArm = makeArm(-1);
  const leftGrip = new THREE.Vector3(0, -0.055, -0.268), magPos = new THREE.Vector3(0, -0.2, -0.05);
  leftArm.position.copy(leftGrip); leftArm.rotation.set(0.5, -0.5, 0.1); root.add(leftArm);

  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false; } });
  return { root, muzzle, mag, bolt, leftArm, rightArm, leftGrip, magPos, sightY: SY, stock, flashlight, dotUniforms };
}

/** Star-shaped muzzle flash texture. */
export function flashTexture() {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d')!;
  g.translate(s / 2, s / 2);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, s / 2); grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.25, 'rgba(255,220,150,0.9)'); grad.addColorStop(0.6, 'rgba(255,140,40,0.35)'); grad.addColorStop(1, 'rgba(255,100,0,0)');
  g.fillStyle = grad;
  g.beginPath();
  const spikes = 7;
  for (let i = 0; i < spikes * 2; i++) { const r = i % 2 ? s * 0.14 : s * (0.3 + Math.random() * 0.2); const a = (i / (spikes * 2)) * Math.PI * 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  g.closePath(); g.fill();
  g.beginPath(); g.arc(0, 0, s * 0.2, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
