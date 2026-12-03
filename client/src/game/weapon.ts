// First-person weapon: firing, recoil, aiming, reload and all viewmodel animation.
import * as THREE from 'three';
import { settings } from '../core/settings';
import { OPTICS, type Attachments, type LaserColor, type WeaponDef } from '../../../shared/weapons';
import type { Input } from '../core/input';
import type { Player } from './player';
import type { AudioEngine } from '../core/audio';
import { buildWeapon, flashTexture, type GunRig } from './gunModels';

/** The viewmodel is drawn small and close to the eye so it cannot poke through walls. */
export const VM_SCALE = 0.3;
const DEG = Math.PI / 180;
const ease = (t: number) => t * t * (3 - 2 * t);
const seg = (t: number, a: number, b: number) => ease(THREE.MathUtils.clamp((t - a) / (b - a), 0, 1));
const bell = (t: number, a: number, m: number, b: number) => seg(t, a, m) - seg(t, m, b);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
let FLASH_TEX: THREE.Texture | null = null;

export interface ShotInfo { origin: THREE.Vector3; dirs: THREE.Vector3[]; muzzle: THREE.Vector3; suppressed: boolean }
export type CasingKind = 'rifle' | 'pistol' | 'shell';

export class Weapon {
  ammo: number; reserve: number;
  ads = 0; reloading = false; raise = 0; lowering = false;
  spreadBloom = 0; flashlightOn = false; laserOn: boolean; inspecting = 0;
  rig: GunRig; private holder = new THREE.Group(); private anim = new THREE.Group();
  private flash: THREE.Group; private flashT = 0;
  private reloadT = 0; private reloadStage = 0; private loaded = false; private stopShells = false;
  private cooldown = 0; private cycleT = -1; private cycleStage = 0; private shotIndex = 0; private sinceShot = 1; private fireBuffer = 0;
  private kickZ = 0; private kickRot = 0; private kickVel = 0; private kickRotVel = 0;
  private swayX = 0; private swayY = 0; private sprintT = 0; private time = Math.random() * 10; private rollKick = 0; private cylAngle = 0; private cylTarget = 0;
  /** Set while the same key is being used to plant / defuse. */
  blockLight = false;
  private meleeT = -1; private meleeHit = false; private hidden = false;
  private spot: THREE.SpotLight;
  zoom: number;
  /** World-space aim direction of the barrel (for the laser). */
  aimDir = new THREE.Vector3();
  onShot: (s: ShotInfo) => void = () => {};
  onCasing: (pos: THREE.Vector3, vel: THREE.Vector3, kind: CasingKind) => void = () => {};
  onMelee: () => void = () => {}; private adsLatch = false;

  constructor(public def: WeaponDef, public att: Attachments, laserColor: LaserColor, private camera: THREE.PerspectiveCamera, private audio: AudioEngine, flashShadow: boolean, skin = 'standard', uniform = 'standard') {
    this.ammo = def.mag; this.reserve = def.reserve; this.laserOn = att.laser;
    this.zoom = def.slot === 'secondary' ? (att.optic === 'reddot' ? 1.2 : 1.12) : OPTICS[att.optic].zoom;
    this.rig = buildWeapon(def, att, laserColor, true, skin, uniform);
    this.holder.scale.setScalar(VM_SCALE); this.holder.add(this.anim); this.anim.add(this.rig.root); this.holder.visible = false;
    camera.add(this.holder);
    const fm = new THREE.MeshBasicMaterial({ map: FLASH_TEX ?? (FLASH_TEX = flashTexture()), color: new THREE.Color(5, 3.6, 2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Group();
    const big = def.cls === 'shotgun' || def.cls === 'sniper' || def.cls === 'revolver' ? 1.5 : def.slot === 'secondary' ? 0.75 : 1;
    const f1 = new THREE.Mesh(new THREE.PlaneGeometry(0.2 * big, 0.2 * big), fm);
    const f2 = new THREE.Mesh(new THREE.PlaneGeometry(0.34 * big, 0.11 * big), fm); f2.rotation.y = Math.PI / 2; f2.position.z = -0.1 * big;
    const f3 = f2.clone(); f3.rotateX(Math.PI / 2);
    this.flash.add(f1, f2, f3); this.flash.visible = false; this.rig.muzzle.add(this.flash);
    this.spot = new THREE.SpotLight(0xfff1dc, 0, 42, 0.42, 0.55, 1.4);
    this.spot.position.set(0.04, -0.03, 0); this.spot.target.position.set(0.02, -0.03, -1);
    this.spot.castShadow = flashShadow; this.spot.shadow.mapSize.set(1024, 1024); this.spot.shadow.camera.near = 0.3; this.spot.shadow.bias = -0.002;
    camera.add(this.spot, this.spot.target);
  }
  dispose() {
    this.camera.remove(this.holder, this.spot, this.spot.target); this.spot.dispose();
    this.rig.root.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
  }
  setVisible(v: boolean) { this.holder.visible = v; if (!v) this.spot.intensity = 0; }
  refill(reserveMult = 1) { this.ammo = this.def.mag; this.reserve = Math.round(this.def.reserve * reserveMult); this.reloading = false; this.cycleT = -1; }
  /** Small dip of the weapon (e.g. while the off hand throws something). */
  bump() { this.kickVel -= 1.4; this.kickRotVel -= 2.2; }
  /** Start putting the weapon away. `raise` reaches 0 when it is fully lowered. */
  holster() { this.lowering = true; this.reloading = false; this.inspecting = 0; }
  draw() { this.lowering = false; this.raise = 0; this.setVisible(true); this.audio.reload('rustle'); this.cycleT = -1; this.meleeT = -1; }
  get busy() { return this.reloading || this.cycleT >= 0 || this.meleeT >= 0; }
  get fireMode() { return this.def.action === 'auto' ? 'AUTO' : this.def.action === 'semi' ? 'SEMI' : this.def.action === 'pump' ? 'PUMP' : 'BOLT'; }

  update(dt: number, input: Input, player: Player, active: boolean) {
    const d = this.def, rig = this.rig; this.time += dt; this.sinceShot += dt; this.cooldown -= dt;
    this.raise = THREE.MathUtils.clamp(this.raise + (this.lowering ? -dt / 0.2 : dt / d.drawTime), 0, 1);
    const ready = active && this.raise > 0.95 && !this.lowering && !player.vaulting;
    const wantFire = ready && input.held('fire'), fireHit = ready && input.hit('fire');
    if (fireHit) this.fireBuffer = 0.12; else this.fireBuffer -= dt;
    // ---- toggles ----
    if (ready && input.hit('flashlight') && !this.blockLight) { this.flashlightOn = !this.flashlightOn; this.audio.flashlight(); }
    if (ready && input.hit('laser') && this.att.laser) { this.laserOn = !this.laserOn; this.audio.flashlight(); }
    this.spot.intensity = this.flashlightOn && this.holder.visible ? 190 : 0;
    if (rig.flashlight) (rig.flashlight.material as THREE.MeshStandardMaterial).emissiveIntensity = this.flashlightOn ? 14 : 0;
    if (ready && input.hit('inspect') && !this.busy && this.ads < 0.1) this.inspecting = 3.2;
    if (this.inspecting > 0) { this.inspecting -= dt; if (wantFire || input.held('ads') || this.reloading || player.sprinting) this.inspecting = 0; }
    if (ready && input.hit('melee') && !this.busy) { this.meleeT = 0; this.meleeHit = false; this.inspecting = 0; this.audio.cloth(); }
    if (this.meleeT >= 0) { this.meleeT += dt; if (!this.meleeHit && this.meleeT > 0.14) { this.meleeHit = true; this.onMelee(); } if (this.meleeT > 0.5) this.meleeT = -1; }

    // ---- reload ----
    if (ready && input.hit('reload') && !this.reloading && this.cycleT < 0 && this.ammo < d.mag && this.reserve > 0) this.startReload();
    if (this.reloading) {
      this.reloadT += dt; const t = this.reloadT / d.reloadTime;
      if (d.shellReload) {
        if (fireHit && this.ammo > 0) this.stopShells = true;
        if (!this.loaded && t >= 0.55) { this.loaded = true; this.ammo++; this.reserve--; this.audio.reload('shell'); }
        if (t >= 1) { if (this.ammo < d.mag && this.reserve > 0 && !this.stopShells) { this.reloadT = 0; this.loaded = false; } else { this.reloading = false; this.audio.reload('pump'); } }
      } else {
        const cues: [number, () => void][] = [[0.04, () => this.audio.reload('rustle')], [0.16, () => this.audio.reload(d.cls === 'revolver' ? 'bolt' : 'out')], [0.56, () => this.audio.reload('in')], [0.8, () => this.audio.reload('bolt')]];
        while (this.reloadStage < cues.length && t >= cues[this.reloadStage][0]) {
          if (this.reloadStage === 1 && d.cls === 'revolver') for (let i = 0; i < d.mag - this.ammo; i++) this.eject(player, true);
          cues[this.reloadStage++][1]();
        }
        if (t >= 0.62 && !this.loaded) { const n = Math.min(d.mag - this.ammo, this.reserve); this.ammo += n; this.reserve -= n; this.loaded = true; }
        if (t >= 1) this.reloading = false;
      }
    }
    // ---- aim ----
    if (settings.adsMode === 'toggle') { if (input.hit('ads')) this.adsLatch = !this.adsLatch; if (player.sprinting || this.reloading || !ready) this.adsLatch = false; } else this.adsLatch = input.held('ads');
    const wantAds = ready && this.adsLatch && !this.reloading && !player.sprinting && this.meleeT < 0;
    this.ads = THREE.MathUtils.clamp(this.ads + (wantAds ? dt : -dt) / d.adsTime, 0, 1);
    const adsE = ease(this.ads);
    player.adsAmount = adsE; player.adsZoom = this.zoom; player.weaponSpeed = d.moveSpeed;
    this.sprintT += ((player.sprinting || player.vaulting ? 1 : 0) - this.sprintT) * Math.min(1, dt * 9);

    // ---- fire ----
    if (this.sinceShot > 0.3) this.shotIndex = 0;
    this.spreadBloom = Math.max(0, this.spreadBloom - dt * 5);
    const canFire = !this.reloading && this.sprintT < 0.35 && this.cycleT < 0 && this.meleeT < 0;
    const trigger = d.action === 'auto' ? wantFire : this.fireBuffer > 0 && ready;
    if (trigger && canFire && this.cooldown <= 0) {
      this.fireBuffer = 0;
      if (this.ammo > 0) { this.fire(player); this.cooldown = Math.max(this.cooldown, -dt) + 60 / d.rpm; if (d.action === 'pump' || d.action === 'bolt') { this.cycleT = 0; this.cycleStage = 0; } }
      else if (fireHit || d.action !== 'auto') { this.audio.dryFire(); this.cooldown = 0.2; if (this.reserve > 0) this.startReload(); }
    }
    if (this.cooldown < -0.1) this.cooldown = 0;
    // manual action cycle (pump / bolt)
    let cyc = 0;
    if (this.cycleT >= 0) {
      const total = 60 / d.rpm; this.cycleT += dt; cyc = this.cycleT / total;
      const cues: [number, () => void][] = d.action === 'pump' ? [[0.28, () => { this.audio.reload('pump'); this.eject(player); }], [0.55, () => this.audio.reload('pump')]]
        : [[0.2, () => this.audio.reload('out')], [0.38, () => { this.audio.reload('bolt'); this.eject(player); }], [0.66, () => this.audio.reload('in')]];
      while (this.cycleStage < cues.length && cyc >= cues[this.cycleStage][0]) cues[this.cycleStage++][1]();
      if (cyc >= 1) { this.cycleT = -1; cyc = 0; }
    }

    // ---- recoil springs ----
    this.kickVel += (-this.kickZ * 320 - this.kickVel * 26) * dt; this.kickZ += this.kickVel * dt;
    this.kickRotVel += (-this.kickRot * 260 - this.kickRotVel * 22) * dt; this.kickRot += this.kickRotVel * dt;
    this.rollKick *= Math.exp(-dt * 12);
    const k = Math.min(1, dt * 10);
    this.swayX += (THREE.MathUtils.clamp(-input.mouseDX * 0.0022, -0.07, 0.07) - this.swayX) * k;
    this.swayY += (THREE.MathUtils.clamp(-input.mouseDY * 0.0022, -0.07, 0.07) - this.swayY) * k;

    // ---- compose pose ----
    const hipW = 1 - adsE, mv = player.moveAmount, HIP = rig.hip;
    const bobA = mv * (player.sprinting ? 0.016 : 0.0065) * (1 - adsE * 0.85);
    const bobX = Math.cos(player.bobPhase) * bobA, bobY = -Math.abs(Math.sin(player.bobPhase)) * bobA * 1.2;
    const scopeSway = rig.scoped ? adsE * 0.0011 * (player.crouch > 0.5 ? 0.5 : 1) : 0;
    const breath = Math.sin(this.time * 1.5) * (0.0016 * (1 - adsE * 0.6) + scopeSway), breath2 = Math.sin(this.time * 0.9 + 1) * (0.0012 * hipW + scopeSway * 0.8);
    const a = this.anim;
    a.position.set(HIP.x * hipW + bobX + this.swayX * 0.06 * hipW + breath2,
      THREE.MathUtils.lerp(HIP.y, -rig.sightY, adsE) + bobY + breath + player.landKick * -0.02 + player.vel.y * 0.0018 * hipW,
      THREE.MathUtils.lerp(HIP.z, -rig.eyeZ, adsE) + this.kickZ);
    a.rotation.set(this.kickRot + this.swayY * (0.5 + hipW) + player.landKick * -0.05, 0.035 * hipW + this.swayX * (0.5 + hipW),
      -player.lean * 0.1 * hipW + this.swayX * 1.4 * hipW + this.rollKick + bobX * 2.5);
    if (this.sprintT > 0.001) { // sprint carry
      const s = ease(this.sprintT);
      if (rig.handgun) { a.position.y += -0.03 * s; a.rotation.x += 0.5 * s; a.position.x += bobX * 2 * s; }
      else { a.position.lerp(_v.set(0.06, -0.22, -0.34).add(_v2.set(bobX * 2, bobY * 1.5, 0)), s); a.rotation.x += -0.35 * s; a.rotation.y += 0.75 * s; a.rotation.z += 0.25 * s; }
    }
    if (this.raise < 1) { const r = 1 - ease(this.raise); a.position.y -= 0.24 * r; a.position.x += 0.04 * r; a.rotation.x -= 0.9 * r; a.rotation.z += 0.3 * r; }
    if (this.inspecting > 0) { // turn the weapon over to look at both sides
      const t = 1 - this.inspecting / 3.2, i1 = bell(t, 0, 0.12, 0.5), i2 = bell(t, 0.45, 0.6, 1), on = seg(t, 0, 0.1) - seg(t, 0.9, 1);
      a.position.x -= 0.07 * on; a.position.y += 0.04 * on; a.position.z -= 0.02 * on;
      a.rotation.y += 0.9 * i1 - 0.7 * i2; a.rotation.z += 0.5 * i1 - 0.9 * i2; a.rotation.x += 0.25 * on;
    }
    if (this.meleeT >= 0) { const m = bell(this.meleeT / 0.5, 0, 0.3, 1); a.position.z -= 0.16 * m; a.position.x -= 0.06 * m; a.rotation.y += 1.1 * m; a.rotation.x += 0.35 * m; a.rotation.z -= 0.5 * m; }

    // moving parts + reload choreography
    rig.mag.position.y = rig.mag.userData.y0 ?? (rig.mag.userData.y0 = rig.mag.position.y); rig.mag.visible = true;
    rig.leftArm.position.copy(rig.leftGrip); rig.leftArm.rotation.copy(rig.leftRot);
    const boltZ0 = rig.bolt.userData.z0 ?? (rig.bolt.userData.z0 = rig.bolt.position.z); let boltOff = Math.max(0, 0.035 - this.sinceShot) * (rig.handgun ? 1.3 : 1.1);
    if (rig.handgun && this.ammo === 0 && !this.reloading && d.cls !== 'revolver') boltOff = 0.04; // slide locks back when empty
    rig.pump.position.z = rig.pump.userData.z0 ?? (rig.pump.userData.z0 = rig.pump.position.z); rig.bolt.rotation.z = 0;
    if (this.reloading) {
      const t = this.reloadT / d.reloadTime;
      if (d.shellReload) {
        a.rotation.z += 0.35; a.rotation.x += 0.18; a.position.y -= 0.02;
        const reach = bell(t, 0, 0.5, 1);
        rig.leftArm.position.lerpVectors(rig.leftGrip, _v.copy(rig.magPos).add(_v2.set(0, -0.12 * (1 - reach), 0.05)), 0.9);
        rig.leftArm.rotation.set(0.5 + 0.2 * reach, -0.4, 0.6);
      } else if (d.cls === 'revolver') {
        const tilt = seg(t, 0, 0.14) - seg(t, 0.84, 1), open = seg(t, 0.1, 0.2) - seg(t, 0.7, 0.8);
        a.rotation.z += 0.7 * tilt; a.rotation.x += 0.5 * tilt - 0.9 * bell(t, 0.16, 0.24, 0.34); a.position.y -= 0.02 * tilt;
        rig.cyl.position.x = -0.03 * open; rig.cyl.position.y = (rig.cyl.userData.y0 ?? (rig.cyl.userData.y0 = rig.cyl.position.y)) - 0.012 * open;
        const reach = seg(t, 0.34, 0.5) - seg(t, 0.64, 0.76);
        rig.leftArm.position.lerpVectors(rig.leftGrip, rig.magPos, reach); rig.leftArm.rotation.set(0.45 + 0.3 * reach, -0.62 + 0.3 * reach, -0.35);
        this.cylAngle += dt * 14 * bell(t, 0.66, 0.74, 0.82);
      } else {
        const tilt = seg(t, 0, 0.14) - seg(t, 0.84, 1), hg = rig.handgun ? 1 : 0;
        a.rotation.z += (0.5 - hg * 0.15) * tilt; a.rotation.x += (0.22 + hg * 0.25) * tilt; a.position.y -= 0.03 * tilt; a.position.x -= 0.02 * tilt;
        const reach = seg(t, 0.04, 0.16) - seg(t, 0.66, 0.8), drop = seg(t, 0.16, 0.3) - seg(t, 0.4, 0.56);
        rig.mag.position.y = rig.mag.userData.y0 - drop * 0.3; rig.mag.visible = !(t > 0.29 && t < 0.4);
        _v.copy(rig.magPos); _v.y -= drop * 0.3;
        rig.leftArm.position.lerpVectors(rig.leftGrip, _v, reach);
        rig.leftArm.rotation.set(rig.leftRot.x + 0.25 * reach, rig.leftRot.y + 0.2 * reach, THREE.MathUtils.lerp(rig.leftRot.z, -0.4, reach));
        const slap = bell(t, 0.76, 0.8, 0.86); a.rotation.z -= 0.08 * slap; a.position.x += 0.004 * slap;
        boltOff = Math.max(boltOff * (t < 0.78 ? 1 : 0), bell(t, 0.74, 0.79, 0.82) * 0.04);
      }
    }
    if (cyc > 0) {
      if (d.action === 'pump') { rig.pump.position.z = rig.pump.userData.z0 + bell(cyc, 0.12, 0.34, 0.6) * 0.085; a.rotation.x += bell(cyc, 0.1, 0.3, 0.7) * 0.05; boltOff = bell(cyc, 0.12, 0.34, 0.6) * 0.05; }
      else { const lift = bell(cyc, 0.08, 0.3, 0.9); a.rotation.z += 0.16 * lift; a.rotation.x += 0.05 * lift; a.position.y -= 0.006 * lift; boltOff = bell(cyc, 0.2, 0.42, 0.7) * 0.075; rig.bolt.rotation.z = (seg(cyc, 0.1, 0.2) - seg(cyc, 0.7, 0.8)) * 0.9; }
    }
    rig.bolt.position.z = boltZ0 + boltOff;
    this.cylAngle += (this.cylTarget - this.cylAngle) * Math.min(1, dt * 22); rig.cyl.rotation.z = this.cylAngle;
    const hideNear = this.ads > 0.55;
    if (rig.scoped) { if (hideNear || this.hidden !== hideNear || this.time < 11) { this.hidden = hideNear; for (const c of rig.root.children) c.visible = c.userData.fp ? hideNear : !hideNear || !!c.userData.keep; } }
    else rig.stock.visible = !hideNear;
    // reticle + laser direction
    _q.setFromEuler(a.rotation);
    if (rig.reticle) {
      rig.reticle.uRight.value.set(1, 0, 0).applyQuaternion(_q); rig.reticle.uUp.value.set(0, 1, 0).applyQuaternion(_q); rig.reticle.uFwd.value.set(0, 0, -1).applyQuaternion(_q);
      if (rig.scoped) rig.reticle.uScale.value = Math.tan(this.camera.fov * DEG / 2) / 0.84;
    }
    this.aimDir.set(0, 0, -1).applyQuaternion(_q).applyQuaternion(this.camera.getWorldQuaternion(_q2));
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
  }
  /** Stretch the laser beam to the surface it hits (distance in metres). */
  setLaser(dist: number) { const b = this.rig.laserBeam; if (!b) return; b.visible = this.laserOn && this.holder.visible && this.raise > 0.9; b.scale.z = dist / VM_SCALE; }

  private startReload() { this.reloading = true; this.reloadT = 0; this.reloadStage = 0; this.loaded = false; this.stopShells = false; this.inspecting = 0; if (this.def.shellReload) this.audio.reload('rustle'); }

  private eject(player: Player, drop = false) {
    const cam = this.camera, d = this.def;
    const cp = new THREE.Vector3(drop ? 0.02 : 0.14, drop ? -0.2 : -0.09, -0.42).applyMatrix4(cam.matrixWorld);
    const cv = drop ? new THREE.Vector3((Math.random() - 0.5) * 0.6, -0.5, (Math.random() - 0.5) * 0.6)
      : new THREE.Vector3(2.2 + Math.random() * 1.2, 1.6 + Math.random() * 0.9, 0.6 + Math.random() * 0.6).transformDirection(cam.matrixWorld).multiplyScalar(2.6 + Math.random()).add(_v.set(player.vel.x, 0, player.vel.z));
    this.onCasing(cp, cv, d.cls === 'shotgun' ? 'shell' : d.slot === 'secondary' ? 'pistol' : 'rifle');
  }

  private fire(player: Player) {
    const d = this.def; this.ammo--; this.sinceShot = 0; this.inspecting = 0;
    const cam = this.camera; cam.updateMatrixWorld();
    const adsE = ease(this.ads);
    const base = (THREE.MathUtils.lerp(d.hipSpread * (this.laserOn ? 0.7 : 1), d.adsSpread, adsE) + player.moveAmount * d.moveSpread * (1 - this.ads * 0.6) + (player.onGround ? 0 : 3) + this.spreadBloom * (1 - this.ads * 0.75)) * DEG;
    const origin = cam.getWorldPosition(new THREE.Vector3());
    const dirs: THREE.Vector3[] = [];
    const r0 = Math.sqrt(Math.random()) * base, t0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < d.pellets; i++) {
      const pr = Math.sqrt(Math.random()) * d.pelletSpread * DEG, pt = Math.random() * Math.PI * 2;
      const x = Math.cos(t0) * Math.tan(r0) + Math.cos(pt) * Math.tan(pr), y = Math.sin(t0) * Math.tan(r0) + Math.sin(pt) * Math.tan(pr);
      dirs.push(new THREE.Vector3(x, y, -1).normalize().transformDirection(cam.matrixWorld));
    }
    const muzzle = this.rig.muzzle.getWorldPosition(new THREE.Vector3()).sub(origin).divideScalar(VM_SCALE).add(origin);
    this.onShot({ origin, dirs, muzzle, suppressed: this.att.suppressor });
    // recoil
    const [up, right] = d.recoil[Math.min(this.shotIndex, d.recoil.length - 1)];
    const stance = (player.crouch > 0.5 ? 0.8 : 1) * (this.ads > 0.5 ? 1 : 1.25) * (this.att.grip ? 0.8 : 1) * (this.att.suppressor ? 0.93 : 1) * player.recoilMult;
    player.recoilPitch += up * DEG * stance * (0.9 + Math.random() * 0.2);
    player.recoilYaw += -right * DEG * stance + (Math.random() - 0.5) * 0.3 * DEG;
    const heavy = Math.min(3, up / 1.1);
    player.shake = Math.min(3.5, player.shake + heavy);
    this.shotIndex++; this.spreadBloom = Math.min(2.4, this.spreadBloom + 0.5);
    const adsK = 1 - this.ads * 0.55;
    this.kickVel += (1.1 + heavy * 0.5) * adsK; this.kickRotVel += (1.1 + heavy * 0.6) * adsK * (this.rig.handgun ? 1.6 : 1); this.rollKick += (Math.random() - 0.5) * 0.035;
    if (d.cls === 'revolver') this.cylTarget += Math.PI / 3;
    if (!this.att.suppressor) { this.flash.visible = true; this.flashT = 0.04; this.flash.rotation.z = Math.random() * 6.28; this.flash.scale.setScalar(0.75 + Math.random() * 0.6); }
    this.audio.gunshot(d.cls, this.att.suppressor);
    if (d.action === 'auto' || d.action === 'semi') { if (d.cls !== 'revolver') this.eject(player); }
  }
  /** Crosshair gap in degrees. */
  get currentSpread() { return THREE.MathUtils.lerp(this.def.hipSpread * (this.laserOn ? 0.7 : 1), this.def.adsSpread, this.ads) + this.spreadBloom + this.def.pelletSpread * 0.7; }
}
