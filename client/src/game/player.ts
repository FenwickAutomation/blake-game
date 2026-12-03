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
  health = 100; armour = 100;
  vaulting = false; weaponSpeed = 1; canVault = false; opSpeed = 1; recoilMult = 1;
  private vault: { from: THREE.Vector3; to: THREE.Vector3; apex: number; t: number; dur: number; crouchAfter: boolean } | null = null;
  private vaultCheck = 0;
  onDamage: (amount: number, from: THREE.Vector3 | null) => void = () => {};
  /** Called on each footstep with how loud it was (0..1.35). */
  onStep: (loud: number) => void = () => {};
  surface: Surface = 'asphalt';
  /** Set by the weapon each frame. */
  adsAmount = 0; adsZoom = 1;
  private stepDist = 0; private airTime = 0;
  eye = new THREE.Vector3();

  get height() { return THREE.MathUtils.lerp(STAND_H, CROUCH_H, this.crouch); }
  get speed2d() { return Math.hypot(this.vel.x, this.vel.z); }

  spawn(p: THREE.Vector3, yaw: number) {
    this.pos.copy(p); this.vel.set(0, 0, 0); this.yaw = yaw; this.pitch = 0; this.crouch = 0; this.crouching = false;
    this.lean = this.leanTarget = 0; this.recoilPitch = this.recoilYaw = 0; this.health = 100; this.armour = 100; this.onGround = true; this.vault = null; this.vaulting = false;
  }

  update(dt: number, input: Input, level: Level, audio: AudioEngine) {
    // ---- look ----
    const zoomSlow = THREE.MathUtils.lerp(1, settings.adsSensitivity / this.adsZoom, this.adsAmount);
    const sens = settings.sensitivity * 0.00038 * zoomSlow;
    this.yaw -= input.mouseDX * sens;
    let dp = -input.mouseDY * sens * (settings.invertY ? -1 : 1);
    // Pulling down against recoil "uses up" the recoil instead of dipping the view afterwards.
    if (dp < 0 && this.recoilPitch > 0) { const use = Math.min(this.recoilPitch, -dp); this.recoilPitch -= use; dp += use; }
    this.pitch = THREE.MathUtils.clamp(this.pitch + dp, -1.5, 1.5);
    const rec = Math.exp(-dt * 7);
    this.recoilPitch *= rec; this.recoilYaw *= rec; this.shake *= Math.exp(-dt * 12);

    if (this.vault) { this.updateVault(dt, level, audio); return; }
    // ---- stance ----
    if (settings.crouchMode === 'hold') this.crouching = input.held('crouch') || (this.crouching && !this.canStand(level));
    else if (input.hit('crouch')) this.crouching = !this.crouching;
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
      * THREE.MathUtils.lerp(1, 0.62, this.adsAmount) * (Math.abs(this.lean) > 0.3 ? 0.8 : 1) * this.weaponSpeed * this.opSpeed;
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
      this.vaultCheck -= dt;
      if (this.vaultCheck <= 0) { this.vaultCheck = 0.12; this.canVault = fwd >= 0 && !!this.findVault(level); }
      if (input.hit('jump')) {
        const v = this.findVault(level);
        if (v) { this.vault = v; this.vaulting = true; this.canVault = false; this.vel.set(0, 0, 0); audio.vault(); this.updateVault(0, level, audio); return; }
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
      if (fallSpeed > 10) this.takeDamage((fallSpeed - 10) * 9, null, true);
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
        const loud = this.sprinting ? 1.35 : this.crouch > 0.5 ? 0.22 : this.walking ? 0.3 : 1;
        audio.footstep(this.surface, loud); this.onStep(loud);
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

  /** Look around without moving (used during the pre-round countdown). */
  lookOnly(input: Input) { const sens = settings.sensitivity * 0.00038; this.yaw -= input.mouseDX * sens; this.pitch = THREE.MathUtils.clamp(this.pitch - input.mouseDY * sens * (settings.invertY ? -1 : 1), -1.5, 1.5); this.vel.set(0, 0, 0); this.moveAmount = 0; this.eye.set(this.pos.x, this.pos.y + this.height - EYE_DROP, this.pos.z); }
  takeDamage(amount: number, from: THREE.Vector3 | null, ignoreArmour = false) {
    if (this.health <= 0) return;
    if (!ignoreArmour && this.armour > 0) { const soak = Math.min(this.armour, amount * 0.45); this.armour -= soak; amount -= soak; }
    this.health = Math.max(0, this.health - amount); this.shake = Math.min(4, this.shake + 1.5 + amount / 20);
    this.onDamage(amount, from);
  }

  /** Looks for low cover or a window sill in front that can be climbed over or onto. */
  private findVault(level: Level) {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), p = this.pos, up = new THREE.Vector3(0, 1, 0), f = new THREE.Vector3(fx, 0, fz);
    const o = new THREE.Vector3();
    let d = Infinity; // nearest thing in front at shin, hip or chest height (table tops overhang their legs)
    for (const hgt of [0.3, 0.65, 1.0]) { const h0 = level.raycast(o.set(p.x, p.y + hgt, p.z), f, 0.95); if (h0 && Math.abs(h0.normal.y) < 0.4 && h0.dist < d) d = h0.dist; }
    if (d === Infinity) return null;
    let topHit = null as ReturnType<Level['raycast']>, in0 = 0.05; // thin walls need a sample just inside the face
    for (const off of [0.05, 0.12, 0.2]) { topHit = level.raycast(o.set(p.x + fx * (d + off), p.y + 1.55, p.z + fz * (d + off)), _down, 1.45); if (topHit) { in0 = off; break; } }
    if (!topHit) return null;
    const ty = topHit.point.y, h = ty - p.y; if (h < 0.4 || h > 1.3 || topHit.normal.y < 0.7) return null;
    if (level.raycast(o.set(p.x + fx * (d + in0), ty + 0.05, p.z + fz * (d + in0)), up, 0.9)) return null;      // headroom over the obstacle
    if (level.raycast(o.set(p.x, ty + 0.45, p.z), f, d + 0.5)) return null;                                           // path to it is clear
    const mk = (dist: number, y: number, dur: number) => {
      const to = new THREE.Vector3(p.x + fx * dist, y, p.z + fz * dist);
      const room = level.raycast(o.set(to.x, y + 0.3, to.z), up, 1.6);
      if (room && room.dist < 0.95) return null;
      return { from: p.clone(), to, apex: ty + 0.08, t: 0, dur, crouchAfter: !!room };
    };
    for (const extra of [0.55, 0.9, 1.25, 1.6]) { // try to land on the far side
      const g = level.raycast(o.set(p.x + fx * (d + extra), ty + 0.6, p.z + fz * (d + extra)), _down, h + 2.6);
      if (!g) continue;
      if (g.point.y < ty - 0.3) { if (level.raycast(o.set(p.x, ty + 0.45, p.z), f, d + extra + 0.3)) return null; if (g.normal.y < 0.7) return null; return mk(d + extra + 0.15, g.point.y, 0.42 + extra * 0.12); }
    }
    return mk(d + 0.45, ty, 0.5); // deep obstacle: climb on top
  }
  private updateVault(dt: number, level: Level, audio: AudioEngine) {
    const v = this.vault!; v.t += dt / v.dur; const t = Math.min(1, v.t), e = t * t * (3 - 2 * t);
    const lift = Math.max(0.1, v.apex - (v.from.y + v.to.y) / 2);
    this.pos.lerpVectors(v.from, v.to, e); this.pos.y = THREE.MathUtils.lerp(v.from.y, v.to.y, e) + Math.sin(Math.PI * t) * lift;
    this.crouch += (1 - this.crouch) * Math.min(1, dt * 14); this.lean *= Math.exp(-dt * 12); this.leanOffset = 0;
    this.sprinting = false; this.moveAmount *= Math.exp(-dt * 6);
    this.eye.set(this.pos.x, this.pos.y + this.height - EYE_DROP - Math.sin(Math.PI * t) * 0.22, this.pos.z);
    if (t >= 1) {
      this.vault = null; this.vaulting = false; this.onGround = true; this.crouching = v.crouchAfter || !this.canStand(level);
      this.vel.set(-Math.sin(this.yaw) * 2.2, 0, -Math.cos(this.yaw) * 2.2); this.landKick = 0.5; audio.land(this.surface, 0);
    }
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
    level.pushOut(p, RADIUS, h); // doors and barricades
    return ground;
  }

  /** Place the camera at the eyes, with lean, bob, recoil and landing dip. */
  applyCamera(cam: THREE.PerspectiveCamera, time: number) {
    if (!this.vault && Math.abs(this.leanOffset) < 1e-4) this.eye.set(this.pos.x, this.pos.y + this.height - EYE_DROP, this.pos.z);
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
      -(this.leanOffset / 0.44) * 0.24 + Math.sin(this.bobPhase) * bobAmp * 0.12 + (this.vault ? Math.sin(Math.PI * Math.min(1, this.vault.t)) * 0.07 : 0));
  }
}
