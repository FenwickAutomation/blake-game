import * as THREE from 'three';
import type { Input } from '../core/input';
import type { Level } from '../world/level';
import type { AudioEngine, Surface } from '../core/audio';
import { settings } from '../core/settings';

const RADIUS = 0.3, STAND_H = 1.8, CROUCH_H = 1.22, EYE_DROP = 0.13;
const SPEED = { run: 4.3, walk: 2.0, sprint: 6.3, crouch: 1.9 };
const GRAVITY = 21, JUMP_V = 5.0;

const _seg = new THREE.Line3(), _box = new THREE.Box3(), _tp = new THREE.Vector3(), _cp = new THREE.Vector3();
const _v = new THREE.Vector3(), _wish = new THREE.Vector3(), _start = new THREE.Vector3(), _down = new THREE.Vector3(0, -1, 0), _side = new THREE.Vector3();

/** First-person body: capsule movement, crouch, lean, camera placement. */
export class Player {
  pos = new THREE.Vector3(); vel = new THREE.Vector3();
  yaw = 0; pitch = 0;
  crouch = 0; crouching = false;
  lean = 0; private leanTarget = 0; private leanOffset = 0;
  onGround = true; sprinting = false; walking = false;
  recoilPitch = 0; recoilYaw = 0; shake = 0;
  bobPhase = 0; moveAmount = 0; landKick = 0;
  health = 100;
  surface: Surface = 'asphalt';
  /** Set by the weapon each frame. */
  adsAmount = 0; adsZoom = 1;
  private stepDist = 0; private airTime = 0;
  eye = new THREE.Vector3();

  get height() { return THREE.MathUtils.lerp(STAND_H, CROUCH_H, this.crouch); }
  get speed2d() { return Math.hypot(this.vel.x, this.vel.z); }

  spawn(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p); this.vel.set(0, 0, 0); this.yaw = yaw; this.pitch = 0; this.crouch = 0; this.crouching = false;
    this.lean = this.leanTarget = 0; this.recoilPitch = this.recoilYaw = 0; this.health = 100; this.onGround = true;
  }

  update(dt: number, input: Input, level: Level, audio: AudioEngine) {
    // ---- look ----
    const zoomSlow = THREE.MathUtils.lerp(1, settings.adsSensitivity / this.adsZoom, this.adsAmount);
    const sens = settings.sensitivity * 0.00038 * zoomSlow;
    this.yaw -= input.mouseDX * sens;
    let dp = -input.mouseDY * sens;
    // Pulling down against recoil "uses up" the recoil instead of dipping the view afterwards.
    if (dp < 0 && this.recoilPitch > 0) { const use = Math.min(this.recoilPitch, -dp); this.recoilPitch -= use; dp += use; }
    this.pitch = THREE.MathUtils.clamp(this.pitch + dp, -1.5, 1.5);
    const rec = Math.exp(-dt * 7);
    this.recoilPitch *= rec; this.recoilYaw *= rec; this.shake *= Math.exp(-dt * 12);

    // ---- stance ----
    if (input.hit('crouch')) this.crouching = !this.crouching;
    const fwd = (input.held('forward') ? 1 : 0) - (input.held('back') ? 1 : 0);
    const str = (input.held('right') ? 1 : 0) - (input.held('left') ? 1 : 0);
    const wantSprint = input.held('sprint') && fwd > 0 && this.onGround && this.adsAmount < 0.3;
    if (wantSprint && this.crouching && this.canStand(level)) this.crouching = false;
    this.sprinting = wantSprint && !this.crouching;
    this.walking = input.held('walk') && !this.sprinting;
    if (!this.crouching && this.crouch > 0.01 && !this.canStand(level)) this.crouching = true;
    const cTarget = this.crouching ? 1 : 0;
    this.crouch += (cTarget - this.crouch) * Math.min(1, dt * 11);

    // ---- lean ----
    if (settings.leanMode === 'hold') this.leanTarget = (input.held('leanRight') ? 1 : 0) - (input.held('leanLeft') ? 1 : 0);
    else {
      if (input.hit('leanLeft')) this.leanTarget = this.leanTarget === -1 ? 0 : -1;
      if (input.hit('leanRight')) this.leanTarget = this.leanTarget === 1 ? 0 : 1;
    }
    if (this.sprinting) this.leanTarget = settings.leanMode === 'hold' ? 0 : 0;
    this.lean += ((this.sprinting ? 0 : this.leanTarget) - this.lean) * Math.min(1, dt * 10);

    // ---- move ----
    const maxSpeed = (this.sprinting ? SPEED.sprint : this.crouch > 0.5 ? SPEED.crouch : this.walking ? SPEED.walk : SPEED.run)
      * THREE.MathUtils.lerp(1, 0.62, this.adsAmount) * (Math.abs(this.lean) > 0.3 ? 0.8 : 1);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    _wish.set(str * cos - fwd * sin, 0, -str * sin - fwd * cos);
    if (_wish.lengthSq() > 1) _wish.normalize();
    _wish.multiplyScalar(maxSpeed);
    const accel = this.onGround ? 14 : 2.2;
    const k = Math.min(1, accel * dt);
    this.vel.x += (_wish.x - this.vel.x) * k; this.vel.z += (_wish.z - this.vel.z) * k;
    let jumped = false;
    if (this.onGround) {
      this.vel.y = 0;
      if (input.hit('jump')) {
        if (this.crouching) { if (this.canStand(level)) this.crouching = false; }
        else { this.vel.y = JUMP_V; this.onGround = false; jumped = true; audio.footstep(this.surface, 0.9); }
      }
    } else this.vel.y -= GRAVITY * dt;

    const wasGround = this.onGround && !jumped;
    const fallSpeed = -this.vel.y;
    _start.copy(this.pos);
    const steps = Math.max(1, Math.min(8, Math.ceil(this.vel.length() * dt / 0.12)));
    let grounded = false;
    for (let i = 0; i < steps; i++) {
      this.pos.addScaledVector(this.vel, dt / steps);
      if (this.collide(level)) grounded = true;
    }
    if (this.vel.y > 0) grounded = false;
    // Stick to the ground when walking down stairs and ramps.
    if (!grounded && wasGround) {
      _v.copy(this.pos).y += 0.3;
      const h = level.raycast(_v, _down, 0.3 + 0.38);
      if (h && h.normal.y > 0.7) { this.pos.y = h.point.y; grounded = true; }
    }
    // Remove velocity lost to walls / ceilings so we don't keep pushing into them.
    const ax = (this.pos.x - _start.x) / dt, az = (this.pos.z - _start.z) / dt;
    if (Math.abs(ax) < Math.abs(this.vel.x)) this.vel.x = ax;
    if (Math.abs(az) < Math.abs(this.vel.z)) this.vel.z = az;
    if (this.vel.y > 0 && (this.pos.y - _start.y) / dt < this.vel.y * 0.5) this.vel.y = 0;
    if (grounded && !this.onGround && this.airTime > 0.15) {
      const hard = THREE.MathUtils.clamp((fallSpeed - 3) / 8, 0, 1.2);
      this.landKick = 0.5 + hard; audio.land(this.surface, hard);
    }
    this.onGround = grounded;
    this.airTime = grounded ? 0 : this.airTime + dt;
    this.landKick *= Math.exp(-dt * 9);
    if (this.pos.y < -20) this.spawn(level.data.spawn.pos, level.data.spawn.yaw);

    // ---- footsteps + bob ----
    const sp = this.speed2d;
    this.moveAmount += (Math.min(1, sp / SPEED.run) * (this.onGround ? 1 : 0) - this.moveAmount) * Math.min(1, dt * 8);
    if (this.onGround && sp > 0.5) {
      const stride = this.sprinting ? 2.5 : this.crouch > 0.5 ? 1.35 : this.walking ? 1.5 : 1.95;
      this.bobPhase += (sp * dt / stride) * Math.PI;
      this.stepDist += sp * dt;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        _v.copy(this.pos).y += 0.4;
        const h = level.raycast(_v, _down, 1);
        if (h) this.surface = h.surf;
        audio.footstep(this.surface, this.sprinting ? 1.35 : this.crouch > 0.5 ? 0.22 : this.walking ? 0.3 : 1);
      }
    } else this.stepDist = Math.min(this.stepDist, 1.2);

    // ---- lean reach (don't push the camera through walls) ----
    const want = this.lean * 0.44;
    this.eye.set(this.pos.x, this.pos.y + this.height - EYE_DROP, this.pos.z);
    if (Math.abs(want) > 0.01) {
      _side.set(Math.cos(this.yaw) * Math.sign(want), 0, -Math.sin(this.yaw) * Math.sign(want));
      const h = level.raycast(this.eye, _side, Math.abs(want) + 0.22);
      const lim = h ? Math.max(0, h.dist - 0.22) : Math.abs(want);
      this.leanOffset = Math.sign(want) * Math.min(Math.abs(want), lim);
    } else this.leanOffset = 0;
  }

  private canStand(level: Level) {
    _v.set(this.pos.x, this.pos.y + CROUCH_H - 0.3, this.pos.z);
    return !level.raycast(_v, _v.clone().set(0, 1, 0), STAND_H - CROUCH_H + 0.32);
  }

  /** Push the capsule out of level geometry. Returns true when standing on walkable ground. */
  private collide(level: Level): boolean {
    const h = this.height, p = this.pos;
    _seg.start.set(p.x, p.y + RADIUS, p.z); _seg.end.set(p.x, p.y + h - RADIUS, p.z);
    _box.makeEmpty(); _box.expandByPoint(_seg.start); _box.expandByPoint(_seg.end);
    _box.min.addScalar(-RADIUS); _box.max.addScalar(RADIUS);
    let ground = false;
    level.data.bvh.shapecast({
      intersectsBounds: (b) => b.intersectsBox(_box),
      intersectsTriangle: (tri) => {
        const d = tri.closestPointToSegment(_seg, _tp, _cp);
        if (d < RADIUS) {
          const depth = RADIUS - d;
          _v.copy(_cp).sub(_tp);
          if (_v.lengthSq() < 1e-10) tri.getNormal(_v); else _v.normalize();
          if (_v.y > 0.7) { const up = depth / _v.y; _seg.start.y += up; _seg.end.y += up; ground = true; }
          else { _seg.start.addScaledVector(_v, depth); _seg.end.addScaledVector(_v, depth); }
        }
        return false;
      },
    });
    p.set(_seg.start.x, _seg.start.y - RADIUS, _seg.start.z);
    return ground;
  }

  /** Place the camera at the eyes, with lean, bob, recoil and landing dip. */
  applyCamera(cam: THREE.PerspectiveCamera, time: number) {
    if (Math.abs(this.leanOffset) < 1e-4) this.eye.set(this.pos.x, this.pos.y + this.height - EYE_DROP, this.pos.z);
    const bobAmp = this.moveAmount * (this.sprinting ? 0.045 : 0.022) * (1 - this.adsAmount * 0.7);
    const bobY = Math.abs(Math.sin(this.bobPhase)) * bobAmp - bobAmp * 0.5;
    const bobX = Math.cos(this.bobPhase) * bobAmp * 0.5;
    const off = this.leanOffset + bobX;
    cam.position.set(
      this.eye.x + Math.cos(this.yaw) * off,
      this.eye.y + bobY - Math.abs(this.leanOffset) * 0.16 - this.landKick * 0.06,
      this.eye.z - Math.sin(this.yaw) * off);
    const sh = this.shake;
    cam.rotation.set(
      this.pitch + this.recoilPitch + Math.sin(time * 91) * sh * 0.004 - this.landKick * 0.02,
      this.yaw + this.recoilYaw + Math.sin(time * 77) * sh * 0.004,
      -(this.leanOffset / 0.44) * 0.24 + Math.sin(this.bobPhase) * bobAmp * 0.12);
  }
}
