// One play session on a map: owns the player, weapon, targets and the training course rules.
import * as THREE from 'three';
import type { Gfx } from '../gfx/renderer';
import type { Input } from '../core/input';
import type { AudioEngine } from '../core/audio';
import type { Level } from '../world/level';
import { settings, store } from '../core/settings';
import { WEAPONS } from '../../../shared/weapons';
import { Player } from './player';
import { Weapon } from './weapon';
import { Fx } from './fx';
import { Target } from './targets';
import type { Hud } from '../ui/hud';

export class Game {
  player = new Player(); weapon: Weapon; fx: Fx; targets: Target[] = [];
  private course = { running: false, time: 0, done: false, doneTimer: 0 };
  shots = 0; hits = 0;

  constructor(private gfx: Gfx, private input: Input, private audio: AudioEngine, private level: Level, private hud: Hud) {
    this.fx = new Fx(gfx.scene, audio);
    this.weapon = new Weapon(WEAPONS.ar, gfx.camera, audio, gfx.quality.flashShadow);
    for (const s of level.data.targets) { const t = new Target(s, s.group === 'range' ? 3.5 : 0); this.targets.push(t); gfx.scene.add(t.root); }
    this.weapon.onShot = (s) => this.shoot(s.origin, s.dir, s.muzzle);
    this.weapon.onCasing = (p, v) => this.fx.casing(p, v, level);
    this.respawn();
  }
  respawn() {
    this.player.spawn(this.level.data.spawn.pos, this.level.data.spawn.yaw);
    this.weapon.refill(); this.resetCourse(); this.fx.clear(); this.shots = this.hits = 0;
  }
  private resetCourse() { this.course = { running: false, time: 0, done: false, doneTimer: 0 }; for (const t of this.targets) t.reset(); }

  private shoot(origin: THREE.Vector3, dir: THREE.Vector3, muzzle: THREE.Vector3) {
    this.shots++;
    const wall = this.level.raycast(origin, dir, 300);
    let best = null as ReturnType<Target['raycast']>;
    const max = wall ? wall.dist : 300;
    for (const t of this.targets) { const h = t.raycast(origin, dir, max); if (h && (!best || h.dist < best.dist)) best = h; }
    const end = best ? best.point : wall ? wall.point : origin.clone().addScaledVector(dir, 200);
    this.fx.muzzle(muzzle); this.fx.tracer(muzzle, end);
    if (best) {
      this.hits++;
      best.target.hit(); this.fx.steelHit(best.point, best.normal); this.audio.steel(best.point, best.head); this.audio.hitmarker(best.head);
      this.hud.hitmarker(best.head);
      if (best.target.group === 'course') {
        if (!this.course.running && !this.course.done) { this.course.running = true; this.course.time = 0; }
        const left = this.targets.filter((t) => t.group === 'course' && !t.down).length;
        if (left === 0 && this.course.running) {
          this.course.running = false; this.course.done = true; this.course.doneTimer = 7;
          const best0 = store.get<number>('best:compound', 0); const time = this.course.time;
          const isBest = !best0 || time < best0; if (isBest) store.set('best:compound', time);
          this.hud.courseComplete(time, isBest ? time : best0, isBest, this.shots ? this.hits / this.shots : 0);
          this.audio.ui('complete');
        }
      }
    } else if (wall) this.fx.impact(wall.point, wall.normal, wall.surf);
  }

  update(dt: number, time: number, active: boolean, menuCam = false) {
    const p = this.player;
    for (const t of this.targets) t.update(dt);
    this.fx.update(dt);
    if (menuCam) return;
    if (active) p.update(dt, this.input, this.level, this.audio);
    this.weapon.update(dt, this.input, p, active);
    p.applyCamera(this.gfx.camera, time);
    const fov = settings.fov / THREE.MathUtils.lerp(1, p.adsZoom, p.adsAmount) + (p.sprinting ? 3 * p.moveAmount : 0);
    if (Math.abs(this.gfx.camera.fov - fov) > 0.01) { this.gfx.camera.fov += (fov - this.gfx.camera.fov) * Math.min(1, dt * 18); this.gfx.camera.updateProjectionMatrix(); this.fx.resize(innerHeight, this.gfx.camera.fov); }
    if (this.course.running) this.course.time += dt;
    if (this.course.done) { this.course.doneTimer -= dt; if (this.course.doneTimer <= 0) { this.resetCourse(); this.hud.courseReset(); } }
    const total = this.targets.filter((t) => t.group === 'course').length;
    const down = this.targets.filter((t) => t.group === 'course' && t.down).length;
    this.hud.update(dt, { ammo: this.weapon.ammo, reserve: this.weapon.reserve, weapon: this.weapon.def.name, health: p.health, spread: this.weapon.currentSpread + p.moveAmount * 1.2,
      ads: p.adsAmount, reloading: this.weapon.reloading, yaw: p.yaw, courseTime: this.course.time, courseRunning: this.course.running, targetsDown: down, targetsTotal: total,
      lean: p.lean, crouch: p.crouch, sprint: p.sprinting, fov: this.gfx.camera.fov, best: store.get<number>('best:compound', 0) });
  }
  dispose() {
    this.weapon.dispose();
    for (const t of this.targets) this.gfx.scene.remove(t.root);
  }
}
