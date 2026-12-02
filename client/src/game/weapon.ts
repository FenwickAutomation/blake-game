// First-person weapon: firing, recoil, aiming, reload and all viewmodel animation.
import * as THREE from 'three';
import type { WeaponDef } from '../../../shared/weapons';
import type { Input } from '../core/input';
import type { Player } from './player';
import type { AudioEngine } from '../core/audio';
import { buildRifle, flashTexture, type GunRig } from './gunModels';

/** The viewmodel is drawn tiny and very close to the eye so it can never poke through walls. */
const VM_SCALE = 0.3;
const HIP = new THREE.Vector3(0.118, -0.172, -0.4), SPRINT = new THREE.Vector3(0.06, -0.22, -0.34);
const DEG = Math.PI / 180;
const ease = (t: number) => t * t * (3 - 2 * t);
const seg = (t: number, a: number, b: number) => ease(THREE.MathUtils.clamp((t - a) / (b - a), 0, 1));

export interface ShotInfo { origin: THREE.Vector3; dir: THREE.Vector3; muzzle: THREE.Vector3 }

export class Weapon {
  ammo: number; reserve: number;
  ads = 0; reloading = false; private reloadT = 0; private reloadStage = 0;
  spreadBloom = 0; flashlightOn = false;
  private rig: GunRig; private holder = new THREE.Group(); private anim = new THREE.Group();
  private flash: THREE.Group; private flashT = 0;
  private cooldown = 0; private shotIndex = 0; private sinceShot = 1;
  private kickZ = 0; private kickRot = 0; private kickVel = 0; private kickRotVel = 0;
  private swayX = 0; private swayY = 0; private sprintT = 0; private time = 0; private rollKick = 0;
  private spot: THREE.SpotLight;
  onShot: (s: ShotInfo) => void = () => {};
  onCasing: (pos: THREE.Vector3, vel: THREE.Vector3) => void = () => {};

  constructor(public def: WeaponDef, private camera: THREE.PerspectiveCamera, private audio: AudioEngine, flashShadow: boolean) {
    this.ammo = def.mag; this.reserve = def.reserve;
    this.rig = buildRifle();
    this.holder.scale.setScalar(VM_SCALE); this.holder.add(this.anim); this.anim.add(this.rig.root);
    camera.add(this.holder);
    // muzzle flash
    const tex = flashTexture();
    const fm = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(5, 3.6, 2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Group();
    const f1 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), fm);
    const f2 = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.11), fm); f2.rotation.y = Math.PI / 2; f2.position.z = -0.1;
    const f3 = f2.clone(); f3.rotation.set(0, Math.PI / 2, 0); f3.rotateX(Math.PI / 2);
    this.flash.add(f1, f2, f3); this.flash.visible = false; this.rig.muzzle.add(this.flash);
    // weapon light
    this.spot = new THREE.SpotLight(0xfff1dc, 0, 42, 0.42, 0.55, 1.4);
    this.spot.position.set(0.04, -0.03, 0); this.spot.target.position.set(0.02, -0.03, -1);
    this.spot.castShadow = flashShadow; this.spot.shadow.mapSize.set(1024, 1024); this.spot.shadow.camera.near = 0.3; this.spot.shadow.bias = -0.002;
    camera.add(this.spot, this.spot.target);
  }
  setVisible(v: boolean) { this.holder.visible = v; if (!v) this.spot.intensity = 0; }
  dispose() { this.camera.remove(this.holder, this.spot, this.spot.target); }
  refill() { this.ammo = this.def.mag; this.reserve = this.def.reserve; this.reloading = false; }
  get muzzleWorld() { return this.rig.muzzle.getWorldPosition(new THREE.Vector3()); }

  update(dt: number, input: Input, player: Player, active: boolean) {
    const d = this.def; this.time += dt; this.sinceShot += dt; this.cooldown -= dt;
    const wantFire = active && input.held('fire'), fireHit = active && input.hit('fire');
    // ---- flashlight ----
    if (active && input.hit('flashlight')) { this.flashlightOn = !this.flashlightOn; this.audio.flashlight(); }
    this.spot.intensity = this.flashlightOn ? 190 : 0;
    (this.rig.flashlight.material as THREE.MeshStandardMaterial).emissiveIntensity = this.flashlightOn ? 14 : 0;

    // ---- reload ----
    if (active && input.hit('reload') && !this.reloading && this.ammo < d.mag && this.reserve > 0) this.startReload();
    if (this.reloading) {
      this.reloadT += dt; const t = this.reloadT / d.reloadTime;
      const cues: [number, () => void][] = [[0.04, () => this.audio.reload('rustle')], [0.16, () => this.audio.reload('out')], [0.56, () => this.audio.reload('in')], [0.8, () => this.audio.reload('bolt')]];
      while (this.reloadStage < cues.length && t >= cues[this.reloadStage][0]) cues[this.reloadStage++][1]();
      if (t >= 0.62 && this.ammo < d.mag && this.reloadStage >= 3 && !this.loaded) { const n = Math.min(d.mag - this.ammo, this.reserve); this.ammo += n; this.reserve -= n; this.loaded = true; }
      if (t >= 1) this.reloading = false;
    }
    // ---- aim ----
    const wantAds = active && input.held('ads') && !this.reloading && !player.sprinting;
    this.ads = THREE.MathUtils.clamp(this.ads + (wantAds ? dt : -dt) / d.adsTime, 0, 1);
    const adsE = ease(this.ads);
    player.adsAmount = adsE; player.adsZoom = d.adsZoom;
    this.sprintT += ((player.sprinting ? 1 : 0) - this.sprintT) * Math.min(1, dt * 9);

    // ---- fire ----
    if (this.sinceShot > 0.28) this.shotIndex = 0;
    this.spreadBloom = Math.max(0, this.spreadBloom - dt * 5);
    const canFire = !this.reloading && this.sprintT < 0.35;
    if ((d.auto ? wantFire : fireHit) && canFire && this.cooldown <= 0) {
      if (this.ammo > 0) { this.fire(player); this.cooldown = Math.max(this.cooldown, -dt) + 60 / d.rpm; }
      else if (fireHit) { this.audio.dryFire(); if (this.reserve > 0) this.startReload(); }
    }
    if (this.cooldown < -0.1) this.cooldown = 0;

    // ---- recoil springs ----
    this.kickVel += (-this.kickZ * 320 - this.kickVel * 26) * dt; this.kickZ += this.kickVel * dt;
    this.kickRotVel += (-this.kickRot * 260 - this.kickRotVel * 22) * dt; this.kickRot += this.kickRotVel * dt;
    this.rollKick *= Math.exp(-dt * 12);
    // ---- sway / inertia ----
    const k = Math.min(1, dt * 10);
    this.swayX += (THREE.MathUtils.clamp(-input.mouseDX * 0.0022, -0.07, 0.07) - this.swayX) * k;
    this.swayY += (THREE.MathUtils.clamp(-input.mouseDY * 0.0022, -0.07, 0.07) - this.swayY) * k;

    // ---- compose pose ----
    const hipW = 1 - adsE, mv = player.moveAmount;
    const bobA = mv * (player.sprinting ? 0.016 : 0.0065) * (1 - adsE * 0.85);
    const bobX = Math.cos(player.bobPhase) * bobA, bobY = -Math.abs(Math.sin(player.bobPhase)) * bobA * 1.2;
    const breath = Math.sin(this.time * 1.5) * 0.0016 * (1 - adsE * 0.6), breath2 = Math.sin(this.time * 0.9 + 1) * 0.0012;
    const a = this.anim;
    a.position.set(
      HIP.x * hipW + bobX + this.swayX * 0.06 * hipW + breath2 * hipW,
      THREE.MathUtils.lerp(HIP.y, -this.rig.sightY, adsE) + bobY + breath + player.landKick * -0.02 + player.vel.y * 0.0018 * hipW,
      THREE.MathUtils.lerp(HIP.z, -0.27, adsE) + this.kickZ);
    a.rotation.set(
      this.kickRot + this.swayY * (0.5 + hipW) + player.landKick * -0.05,
      0.035 * hipW + this.swayX * (0.5 + hipW),
      -player.lean * 0.1 * hipW + this.swayX * 1.4 * hipW + this.rollKick + bobX * 2.5);
    // sprint carry
    if (this.sprintT > 0.001) {
      const s = ease(this.sprintT);
      a.position.lerp(_v.copy(SPRINT).add(_v2.set(bobX * 2, bobY * 1.5, 0)), s);
      a.rotation.x += -0.35 * s; a.rotation.y += 0.75 * s; a.rotation.z += 0.25 * s;
    }
    // reload choreography
    const rig = this.rig; rig.mag.position.y = -0.085; rig.mag.visible = true; rig.leftArm.position.copy(rig.leftGrip); rig.leftArm.rotation.set(0.5, -0.5, 0.1);
    if (this.reloading) {
      const t = this.reloadT / d.reloadTime;
      const tilt = seg(t, 0, 0.14) - seg(t, 0.84, 1);
      a.rotation.z += 0.5 * tilt; a.rotation.x += 0.22 * tilt; a.position.y -= 0.03 * tilt; a.position.x -= 0.02 * tilt;
      const reach = seg(t, 0.04, 0.16) - seg(t, 0.66, 0.8);          // left hand to the magazine
      const drop = seg(t, 0.16, 0.3) - seg(t, 0.4, 0.56);            // mag out and back in
      rig.mag.position.y = -0.085 - drop * 0.3; rig.mag.visible = !(t > 0.29 && t < 0.4);
      _v.copy(rig.magPos); _v.y -= drop * 0.3;
      rig.leftArm.position.lerpVectors(rig.leftGrip, _v, reach);
      rig.leftArm.rotation.set(0.5 + 0.25 * reach, -0.5 + 0.2 * reach, 0.1 - 0.5 * reach);
      const slap = seg(t, 0.76, 0.8) - seg(t, 0.8, 0.86);
      a.rotation.z -= 0.08 * slap; a.position.x += 0.004 * slap;
      rig.bolt.position.z = -0.035 + (seg(t, 0.74, 0.79) - seg(t, 0.8, 0.82)) * 0.04;
    } else rig.bolt.position.z = -0.035 + Math.max(0, 0.03 - this.sinceShot) * 1.2;
    rig.stock.visible = this.ads < 0.55;
    // red-dot direction (camera space forward of the gun)
    rig.dotUniforms.uForward.value.set(0, 0, -1).applyQuaternion(_q.setFromEuler(a.rotation));
    // flash
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = false; }
  }
  private loaded = false;
  private startReload() { this.reloading = true; this.reloadT = 0; this.reloadStage = 0; this.loaded = false; }

  private fire(player: Player) {
    const d = this.def; this.ammo--; this.sinceShot = 0;
    const cam = this.camera; cam.updateMatrixWorld();
    // spread cone
    const spread = (THREE.MathUtils.lerp(d.hipSpread, d.adsSpread, ease(this.ads)) + player.moveAmount * d.moveSpread * (1 - this.ads * 0.6) + (player.onGround ? 0 : 3) + this.spreadBloom * (1 - this.ads * 0.75)) * DEG;
    const r = Math.sqrt(Math.random()) * spread, th = Math.random() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(th) * Math.tan(r), Math.sin(th) * Math.tan(r), -1).normalize().transformDirection(cam.matrixWorld);
    const origin = cam.getWorldPosition(new THREE.Vector3());
    // muzzle position at "real" scale, for tracers and light
    const muzzle = this.rig.muzzle.getWorldPosition(new THREE.Vector3()).sub(origin).divideScalar(VM_SCALE).add(origin);
    this.onShot({ origin, dir, muzzle });
    // recoil
    const [up, right] = d.recoil[Math.min(this.shotIndex, d.recoil.length - 1)];
    const stance = (player.crouch > 0.5 ? 0.8 : 1) * (this.ads > 0.5 ? 1 : 1.25);
    player.recoilPitch += up * DEG * stance * (0.9 + Math.random() * 0.2);
    player.recoilYaw += -right * DEG * stance + (Math.random() - 0.5) * 0.3 * DEG;
    player.shake = Math.min(2.5, player.shake + 1);
    this.shotIndex++; this.spreadBloom = Math.min(2.4, this.spreadBloom + 0.5);
    const adsK = 1 - this.ads * 0.55;
    this.kickVel += 1.5 * adsK; this.kickRotVel += 1.6 * adsK; this.rollKick += (Math.random() - 0.5) * 0.035;
    // flash
    this.flash.visible = true; this.flashT = 0.04; this.flash.rotation.z = Math.random() * 6.28; this.flash.scale.setScalar(0.75 + Math.random() * 0.6);
    this.audio.gunshot('rifle');
    // casing ejects right/up/back
    const cp = new THREE.Vector3(0.14, -0.09, -0.42).applyMatrix4(cam.matrixWorld);
    const cv = new THREE.Vector3(2.2 + Math.random() * 1.2, 1.6 + Math.random() * 0.9, 0.6 + Math.random() * 0.6).transformDirection(cam.matrixWorld).multiplyScalar(2.6 + Math.random()).add(_v.set(player.vel.x, 0, player.vel.z));
    this.onCasing(cp, cv);
  }
  /** Crosshair gap in degrees. */
  get currentSpread() { return THREE.MathUtils.lerp(this.def.hipSpread, this.def.adsSpread, this.ads) + this.spreadBloom; }
}
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
