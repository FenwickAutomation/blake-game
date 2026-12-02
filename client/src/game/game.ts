// One play session on a map: owns the player, weapons, targets and the training course rules.
import * as THREE from 'three';
import type { Gfx } from '../gfx/renderer';
import type { Input } from '../core/input';
import type { AudioEngine } from '../core/audio';
import type { Level } from '../world/level';
import { settings, store, loadout, keyName } from '../core/settings';
import { WEAPONS, LASER_HEX } from '../../../shared/weapons';
import { Player } from './player';
import { Weapon, type ShotInfo } from './weapon';
import { Fx } from './fx';
import { Target, type TargetHit } from './targets';
import type { Hud } from '../ui/hud';

const OBJECTIVE = new THREE.Vector3(-2, 1.3, 6.3);

export class Game {
  player = new Player(); weapons: Weapon[] = []; cur = 0; private pending = -1; fx: Fx; targets: Target[] = [];
  private course = { running: false, time: 0, done: false, doneTimer: 0 };
  shots = 0; hits = 0; headshots = 0;
  private visible = false; private deadTimer = 0;

  constructor(private gfx: Gfx, private input: Input, private audio: AudioEngine, private level: Level, private hud: Hud) {
    this.fx = new Fx(gfx.scene, audio);
    for (const s of level.data.targets) { const t = new Target(s, s.group === 'range' ? 3.5 : 0); this.targets.push(t); gfx.scene.add(t.root); }
    this.player.onDamage = (amount, from) => { hud.damage(from); gfx.hurt(amount); audio.hurt(amount); };
    this.buildWeapons();
    this.respawn();
  }
  get weapon() { return this.weapons[this.cur]; }

  /** (Re)create both weapons from the saved loadout. */
  buildWeapons() {
    for (const w of this.weapons) w.dispose();
    this.weapons = [loadout.primary, loadout.secondary].map((id) => {
      const w = new Weapon(WEAPONS[id], loadout.att[id], loadout.laserColor, this.gfx.camera, this.audio, this.gfx.flashShadow);
      w.onShot = (s) => this.shoot(w, s);
      w.onCasing = (p, v, kind) => this.fx.casing(p, v, this.level, kind);
      w.onMelee = () => this.melee();
      return w;
    });
    this.cur = 0; this.pending = -1;
    if (this.visible) this.weapon.draw();
  }
  setVisible(v: boolean) { this.visible = v; for (const w of this.weapons) w.setVisible(false); if (v) this.weapon.draw(); else this.fx.laser(null); }
  respawn() {
    this.player.spawn(this.level.data.spawn.pos, this.level.data.spawn.yaw);
    const want = `${loadout.primary}|${loadout.secondary}|${JSON.stringify(loadout.att[loadout.primary])}|${JSON.stringify(loadout.att[loadout.secondary])}|${loadout.laserColor}`;
    if (want !== this.built) { this.built = want; this.buildWeapons(); } else { for (const w of this.weapons) w.refill(); if (this.cur !== 0) { this.weapons[this.cur].setVisible(false); this.cur = 0; } this.pending = -1; if (this.visible) this.weapon.draw(); }
    this.resetCourse(); this.fx.clear(); this.hud.clearFeed(); this.shots = this.hits = this.headshots = 0; this.deadTimer = 0;
  }
  private built = '';
  private resetCourse() { this.course = { running: false, time: 0, done: false, doneTimer: 0 }; for (const t of this.targets) t.reset(); }

  private switchTo(i: number) { if (i === this.cur || this.pending >= 0 || i >= this.weapons.length) return; this.pending = i; this.weapon.holster(); }

  private hitTargets(origin: THREE.Vector3, dir: THREE.Vector3, max: number) {
    let best: TargetHit | null = null;
    for (const t of this.targets) { const h = t.raycast(origin, dir, max); if (h && (!best || h.dist < best.dist)) best = h; }
    return best;
  }
  private dropTarget(h: TargetHit, w: Weapon) {
    this.hits++; if (h.head) this.headshots++;
    h.target.hit(); this.fx.steelHit(h.point, h.normal); this.audio.steel(h.point, h.head); this.audio.hitmarker(h.head);
    this.hud.hitmarker(h.head); this.hud.feed('YOU', w.def.id, h.target.group === 'range' ? 'RANGE TARGET' : 'TARGET', h.head);
    if (h.target.group !== 'course') return;
    if (!this.course.running && !this.course.done) { this.course.running = true; this.course.time = 0; }
    const left = this.targets.filter((t) => t.group === 'course' && !t.down).length;
    if (left === 0 && this.course.running) {
      this.course.running = false; this.course.done = true; this.course.doneTimer = 7;
      const best0 = store.get<number>('best:compound', 0), time = this.course.time, isBest = !best0 || time < best0;
      if (isBest) store.set('best:compound', time);
      this.hud.courseComplete(time, isBest ? time : best0, isBest, this.shots ? this.hits / this.shots : 0); this.audio.ui('complete');
    }
  }
  private shoot(w: Weapon, s: ShotInfo) {
    this.shots++;
    this.fx.muzzle(s.muzzle, s.suppressed ? 0.25 : 1);
    let counted = false;
    s.dirs.forEach((dir, i) => {
      const wall = this.level.raycast(s.origin, dir, 300);
      const best = this.hitTargets(s.origin, dir, wall ? wall.dist : 300);
      const end = best ? best.point : wall ? wall.point : s.origin.clone().addScaledVector(dir, 200);
      if (!s.suppressed && (s.dirs.length === 1 || i % 2 === 0)) this.fx.tracer(s.muzzle, end);
      if (best) { this.dropTarget(best, w); if (counted) this.hits--; counted = true; }
      else if (wall) this.fx.impact(wall.point, wall.normal, wall.surf, true, i < 2);
    });
  }
  private melee() {
    const cam = this.gfx.camera, o = cam.getWorldPosition(new THREE.Vector3()), d = cam.getWorldDirection(new THREE.Vector3());
    const wall = this.level.raycast(o, d, 1.7), t = this.hitTargets(o, d, wall ? wall.dist : 1.7);
    if (t) { this.dropTarget(t, this.weapon); this.audio.melee(true); }
    else if (wall) { this.fx.impact(wall.point, wall.normal, wall.surf, false, false); this.audio.melee(true); this.audio.impact(wall.surf, wall.point); }
    else this.audio.melee(false);
    this.player.shake = Math.min(3, this.player.shake + 1);
  }

  update(dt: number, time: number, active: boolean, menuCam = false) {
    const p = this.player, cam = this.gfx.camera;
    for (const t of this.targets) t.update(dt);
    this.fx.update(dt);
    if (menuCam) return;
    if (p.health <= 0) { // training: get back up after a moment
      this.deadTimer += dt; if (this.deadTimer > 1.6) { this.respawn(); this.hud.courseReset(); }
      active = false;
    }
    if (active) {
      if (this.input.hit('primary')) this.switchTo(0); else if (this.input.hit('secondary')) this.switchTo(1);
      else if (this.input.hit('swap') || this.input.keyHit(settings.binds.swap === 'WheelDown' ? 'WheelUp' : '')) this.switchTo(1 - this.cur);
      p.update(dt, this.input, this.level, this.audio);
    }
    if (this.pending >= 0 && this.weapon.raise <= 0) { this.weapon.setVisible(false); this.cur = this.pending; this.pending = -1; this.weapon.draw(); }
    const w = this.weapon;
    w.update(dt, this.input, p, active);
    p.applyCamera(cam, time);
    const fov = settings.fov / THREE.MathUtils.lerp(1, p.adsZoom, p.adsAmount) + (p.sprinting ? 3 * p.moveAmount : 0);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 18); cam.updateProjectionMatrix(); this.fx.resize(innerHeight, cam.fov); }
    // laser sight
    if (w.att.laser && w.laserOn && this.visible && w.raise > 0.9) {
      cam.updateMatrixWorld(); const o = cam.getWorldPosition(new THREE.Vector3());
      const wall = this.level.raycast(o, w.aimDir, 120), t = this.hitTargets(o, w.aimDir, wall ? wall.dist : 120);
      const dist = t ? t.dist : wall ? wall.dist : 120;
      this.fx.laser(t ? t.point : wall ? wall.point.addScaledVector(wall.normal, 0.005) : null, LASER_HEX[loadout.laserColor], dist); w.setLaser(dist);
    } else { this.fx.laser(null); w.setLaser(1); }

    if (this.course.running) this.course.time += dt;
    if (this.course.done) { this.course.doneTimer -= dt; if (this.course.doneTimer <= 0) { this.resetCourse(); this.hud.courseReset(); } }
    const total = this.targets.filter((t) => t.group === 'course').length, down = this.targets.filter((t) => t.group === 'course' && t.down).length;
    const tags: string[] = []; if (w.att.suppressor) tags.push('SUPP'); if (w.att.laser) tags.push(w.laserOn ? 'LASER' : 'LASER OFF'); if (w.flashlightOn) tags.push('LIGHT');
    const inside = p.pos.x > -6 && p.pos.x < 14 && p.pos.z > -12 && p.pos.z < 6;
    this.hud.objective(cam, !this.course.running && !this.course.done && !inside && down === 0 ? OBJECTIVE : null, 'KILLHOUSE', p.pos);
    this.hud.update(dt, {
      slots: this.weapons.map((x) => ({ id: x.def.id, name: x.def.name, ammo: x.ammo, reserve: x.reserve, mag: x.def.mag })), active: this.pending >= 0 ? this.pending : this.cur,
      fireMode: w.fireMode, tags, health: p.health, armour: p.armour, spread: w.currentSpread + p.moveAmount * 1.2, ads: p.adsAmount, reloading: w.reloading, yaw: p.yaw,
      courseTime: this.course.time, courseRunning: this.course.running, targetsDown: down, targetsTotal: total, lean: p.lean, crouch: p.crouch, sprint: p.sprinting, fov: cam.fov,
      best: store.get<number>('best:compound', 0), prompt: p.canVault && !p.vaulting ? `<kbd>${keyName(settings.binds.jump)}</kbd> VAULT` : '',
      shots: this.shots, hits: this.hits, headshots: this.headshots, scoreboard: active && this.input.held('scoreboard'),
    }, cam.position);
  }
}
