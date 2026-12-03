// Small separate 3D view used for the loadout weapon preview and for drawing HUD weapon icons.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { WEAPONS, defaultAttachments, type Attachments, type LaserColor, type WeaponDef } from '../../../shared/weapons';
import { buildWeapon } from '../game/gunModels';
import { Operator } from '../game/operator';
import type { OperatorDef } from '../../../shared/operators';

export class WeaponPreview {
  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(28, 2, 0.05, 20);
  private pivot = new THREE.Group(); private model: THREE.Object3D | null = null;
  private yaw = -0.6; private pitch = 0.12; private targetYaw = -0.6; private dragging = false; private idle = 0; private raf = 0; private last = 0;
  private icons = new Map<string, string>();
  canvas: HTMLCanvasElement;

  constructor() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.25;
    this.canvas = r.domElement; this.canvas.className = 'preview-canvas';
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; pm.dispose();
    const key = new THREE.DirectionalLight(0xfff0dd, 2.6); key.position.set(2, 3, 2.5); const rim = new THREE.DirectionalLight(0x8fb4ff, 1.8); rim.position.set(-3, 1.5, -2.5);
    this.scene.add(key, rim, this.pivot); this.cam.position.set(0, 0.05, 2.1); this.cam.lookAt(0, 0, 0);
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => { this.dragging = true; this.idle = 0; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointerup', (e) => { this.dragging = false; c.releasePointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => { if (!this.dragging) return; this.targetYaw += e.movementX * 0.01; this.pitch = THREE.MathUtils.clamp(this.pitch + e.movementY * 0.006, -0.7, 0.7); });
  }
  private dispose(o: THREE.Object3D) { o.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); }
  private place(def: WeaponDef, att: Attachments, laser: LaserColor, skin = 'standard') {
    const rig = buildWeapon(def, att, laser, false, skin);
    rig.root.position.set(0, 0.035, -rig.center); // centre the gun on the turntable
    return rig;
  }
  setWeapon(def: WeaponDef, att: Attachments, laser: LaserColor, skin = 'standard') {
    if (this.model) { this.pivot.remove(this.model); this.dispose(this.model); }
    const rig = this.place(def, att, laser, skin); this.model = rig.root; this.pivot.add(rig.root);
    this.len = rig.length; this.fit();
  }
  private len = 0.8;
  /** Pull the camera back just far enough that the whole weapon fits the view at any rotation. */
  private fit() { const half = this.len / 2 * 1.12, t = Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)); this.cam.position.z = Math.max(0.7, half / (t * Math.min(this.cam.aspect, 2.2))); this.cam.lookAt(0, 0, 0); }
  /** Show an operator standing with their weapon. */
  setOperator(od: OperatorDef, weapon: WeaponDef, att: Attachments) {
    if (this.model) { this.pivot.remove(this.model); this.dispose(this.model); }
    const op = new Operator(od.side === 'atk' ? 0 : 1, weapon, att, od); op.update(0.016, { speed: 0, crouch: 0, aimPitch: 0, lean: 0, alert: 0.35, moving: false });
    op.root.position.y = -0.95; op.root.rotation.y = Math.PI / 2; this.model = op.root; this.pivot.add(op.root); this.len = 2.3; this.pitch = 0.05; this.fit();
  }
  start(host: HTMLElement) {
    host.appendChild(this.canvas); this.resize(); cancelAnimationFrame(this.raf); this.last = performance.now();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
      if (!this.dragging) { this.idle += dt; if (this.idle > 2.5) this.targetYaw += dt * 0.35; }
      this.yaw += (this.targetYaw - this.yaw) * Math.min(1, dt * 10);
      this.pivot.rotation.set(this.pitch, this.yaw + Math.PI / 2, 0, 'YXZ');
      this.renderer.render(this.scene, this.cam);
    };
    loop();
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  resize() { const p = this.canvas.parentElement; if (!p) return; const w = p.clientWidth || 600, h = p.clientHeight || 300; this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.fit(); }

  /** White side-on silhouette of a weapon as an image URL (cached). */
  icon(id: string): string {
    const hit = this.icons.get(id); if (hit) return hit;
    if (!WEAPONS[id]) return '';
    const def = WEAPONS[id], W = 320, H = 110;
    const rig = buildWeapon(def, defaultAttachments(def), 'red', false);
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    rig.root.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) { m.material = white; m.visible = !(m.geometry.type === 'CircleGeometry' || m.geometry.type === 'PlaneGeometry' || m.geometry.type === 'RingGeometry'); } });
    const scene = new THREE.Scene(); scene.add(rig.root);
    const half = Math.max(rig.length / 2 + 0.02, 0.2), hh = half * H / W;
    const cam = new THREE.OrthographicCamera(-half, half, hh, -hh, 0.01, 10); cam.position.set(2, 0.0, rig.center); cam.lookAt(0, 0.0, rig.center);
    cam.position.y = cam.position.y - 0.03; cam.updateMatrixWorld();
    const r = this.renderer, size = r.getSize(new THREE.Vector2()), pr = r.getPixelRatio(), tm = r.toneMapping;
    r.setPixelRatio(1); r.setSize(W, H, false); r.toneMapping = THREE.NoToneMapping; r.setClearColor(0x000000, 0); r.clear(); r.render(scene, cam);
    const url = this.canvas.toDataURL('image/png');
    r.setPixelRatio(pr); r.setSize(size.x || 300, size.y || 150, false); r.toneMapping = tm;
    this.dispose(rig.root); white.dispose(); this.icons.set(id, url);
    return url;
  }
}
