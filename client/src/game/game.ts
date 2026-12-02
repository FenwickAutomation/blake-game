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
import { Match, type MatchResult } from './match';
import type { Combatant, MatchConfig } from '../ai/types';
import type { Bot } from '../ai/bot';
import { VIEW_LIGHT } from './gunModels';

const OBJECTIVE = new THREE.Vector3(-2, 1.3, 6.3), _bake = new THREE.Vector2(), _fwd = new THREE.Vector3();

export class Game {
  player = new Player(); weapons: Weapon[] = []; cur = 0; private pending = -1; fx: Fx; targets: Target[] = [];
  private course = { running: false, time: 0, done: false, doneTimer: 0 };
  shots = 0; hits = 0; headshots = 0;
  private visible = false; private deadTimer = 0;
  match: Match | null = null; cfg: MatchConfig = { mode: 'training', difficulty: 'regular', teamSize: 3, map: 'compound' };
  onMatchEnd: (r: MatchResult) => void = () => {};
  private endShown = false; private killer: Combatant | null = null; private deathEye = new THREE.Vector3(); private deathT = 0;

  constructor(private gfx: Gfx, private input: Input, private audio: AudioEngine, private level: Level, private hud: Hud) {
    this.fx = new Fx(gfx.scene, audio);
    for (const s of level.data.targets) { const t = new Target(s, s.group === 'range' ? 3.5 : 0); this.targets.push(t); gfx.scene.add(t.root); }
    this.player.onDamage = (amount, from) => { hud.damage(from); gfx.hurt(amount); audio.hurt(amount); };
    this.player.onStep = (loud) => { if (this.match) this.match.sound(this.player.pos, 3 + loud * 13, this.match.me); };
    hud.cam = gfx.camera;
    level.onGlassBreak = (pos, n, w, h) => { this.fx.glassBreak(pos, n, w, h); audio.glass(pos); this.match?.sound(pos, 26, null); };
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
  /** Begin a session: training (targets) or a match against bots. */
  start(cfg: MatchConfig) {
    this.cfg = cfg; this.match?.dispose(); this.match = null; this.endShown = false; this.killer = null;
    for (const t of this.targets) t.root.visible = cfg.mode === 'training';
    this.level.resetGlass(); this.respawn();
    if (cfg.mode !== 'training') {
      this.match = new Match(cfg, { level: this.level, fx: this.fx, audio: this.audio, hud: this.hud, player: this.player, scene: this.gfx.scene, camera: this.gfx.camera,
        onPlayerSpawn: () => { for (const w of this.weapons) w.refill(); if (this.cur !== 0) { this.weapons[this.cur].setVisible(false); this.cur = 0; } this.pending = -1; if (this.visible) this.weapon.draw(); this.killer = null; },
        onPlayerDeath: (k) => { this.killer = k; this.deathEye.copy(this.gfx.camera.position); this.deathT = 0; for (const w of this.weapons) w.setVisible(false); this.fx.laser(null); } });
    }
  }
  dispose() { this.match?.dispose(); this.match = null; for (const w of this.weapons) w.dispose(); this.weapons = []; for (const t of this.targets) this.gfx.scene.remove(t.root); this.fx.dispose(); this.level.onGlassBreak = () => {}; }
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
    if (this.match) { this.fx.muzzle(s.muzzle, s.suppressed ? 0.25 : 1); this.match.shoot(this.match.me, s.origin, s.dirs, w.def, s.muzzle, s.suppressed); return; }
    this.fx.muzzle(s.muzzle, s.suppressed ? 0.25 : 1);
    let counted = false;
    s.dirs.forEach((dir, i) => {
      const wall = this.level.raycast(s.origin, dir, 300); this.level.shootGlass(s.origin, dir, wall ? wall.dist : 300);
      const best = this.hitTargets(s.origin, dir, wall ? wall.dist : 300);
      const end = best ? best.point : wall ? wall.point : s.origin.clone().addScaledVector(dir, 200);
      if (!s.suppressed && (s.dirs.length === 1 || i % 2 === 0)) this.fx.tracer(s.muzzle, end);
      if (best) { this.dropTarget(best, w); if (counted) this.hits--; counted = true; }
      else if (wall) this.fx.impact(wall.point, wall.normal, wall.surf, true, i < 2);
    });
  }
  /** Camera while dead: slump where you fell and look at the killer, or follow a teammate in round modes. */
  private deathCam(dt: number) {
    const cam = this.gfx.camera, m = this.match; this.deathT += dt;
    const mate = m && this.cfg.mode === 'bomb' && this.deathT > 1.8 ? m.spectateTarget() : null;
    if (mate) {
      const head = mate.eye(new THREE.Vector3()), back = new THREE.Vector3(Math.sin(mate.aimYaw), 0.25, Math.cos(mate.aimYaw)).normalize();
      const h = this.level.raycast(head, back, 2.6), d = h ? Math.max(0.4, h.dist - 0.25) : 2.4;
      cam.position.lerp(head.clone().addScaledVector(back, d), Math.min(1, dt * 8)); cam.rotation.set(-0.12 + mate.aimPitch * 0.5, mate.aimYaw, 0);
    } else {
      const floor = this.player.pos.y + 0.35; this.deathEye.y += (floor - this.deathEye.y) * Math.min(1, dt * 5); cam.position.copy(this.deathEye);
      if (this.killer) { const k = this.killer.pos, yaw = Math.atan2(-(k.x - cam.position.x), -(k.z - cam.position.z)); let dy = yaw - cam.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; cam.rotation.y += dy * Math.min(1, dt * 3); }
      cam.rotation.x += (0.1 - cam.rotation.x) * Math.min(1, dt * 3); cam.rotation.z += (0.45 - cam.rotation.z) * Math.min(1, dt * 4);
    }
    const fov = settings.fov; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 10); cam.updateProjectionMatrix(); }
    this.player.adsAmount = 0;
  }
  private melee() {
    const cam = this.gfx.camera, o = cam.getWorldPosition(new THREE.Vector3()), d = cam.getWorldDirection(new THREE.Vector3());
    const wall = this.level.raycast(o, d, 1.7), t = this.match ? null : this.hitTargets(o, d, wall ? wall.dist : 1.7);
    if (this.match) for (const c of this.match.all) { if (c.isPlayer || !c.alive || !this.match.enemies(this.match.me, c)) continue; const r = (c as Bot).op.raycast(o, d, wall ? wall.dist : 1.9); if (r) { this.match.hurt(c, 120, this.match.me, false, o, this.weapon.def.id); this.hud.hitmarker(false); this.audio.melee(true); this.fx.blood(o.clone().addScaledVector(d, r.dist), d); return; } }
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
    const m = this.match;
    if (m) {
      m.update(dt); m.me.weaponId = this.weapon.def.id; m.me.lightOn = this.weapon.flashlightOn || (this.weapon.att.laser && this.weapon.laserOn);
      if (m.ended && !this.endShown) { this.endShown = true; this.onMatchEnd(m.ended); }
      if (m.frozen || m.ended) active = false;
    }
    const dead = m ? !m.me.alive : p.health <= 0;
    if (dead && !m) { // training: get back up after a moment
      this.deadTimer += dt; if (this.deadTimer > 1.6) { this.respawn(); this.hud.courseReset(); }
    }
    if (dead) active = false;
    if (active) {
      if (this.input.hit('primary')) this.switchTo(0); else if (this.input.hit('secondary')) this.switchTo(1);
      else if (this.input.hit('swap') || this.input.keyHit(settings.binds.swap === 'WheelDown' ? 'WheelUp' : '')) this.switchTo(1 - this.cur);
      p.update(dt, this.input, this.level, this.audio);
    }
    if (this.pending >= 0 && this.weapon.raise <= 0) { this.weapon.setVisible(false); this.cur = this.pending; this.pending = -1; this.weapon.draw(); }
    const w = this.weapon;
    const act = m && active ? m.playerAction() : null; w.blockLight = !!act;
    if (act && this.input.held('interact')) m!.interact(m!.me, act);
    w.update(dt, this.input, p, active && !(act && this.input.held('interact')));
    if (!dead) p.applyCamera(cam, time); else this.deathCam(dt);
    // the room you are in lights your weapon, adapts your eyes and changes how things sound
    const lv = this.level, bake = lv.bakeAt(dead ? cam.position : p.pos, _bake), k = Math.min(1, dt * 5);
    VIEW_LIGHT.value.x += (bake.x - VIEW_LIGHT.value.x) * k; VIEW_LIGHT.value.y += (bake.y - VIEW_LIGHT.value.y) * k;
    this.gfx.exposureTarget = THREE.MathUtils.lerp(1.7, 1.0, Math.min(1, VIEW_LIGHT.value.x * 1.3 + VIEW_LIGHT.value.y * 0.08));
    this.audio.setIndoor(1 - lv.skyAt(dead ? cam.position : p.pos));
    if (p.vaulting) lv.shootGlass(p.eye, _fwd.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)), 1.3);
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
    const inside = !this.level.info.training || (p.pos.x > -6 && p.pos.x < 14 && p.pos.z > -12 && p.pos.z < 6);
    this.hud.objective(cam, !m && !this.course.running && !this.course.done && !inside && down === 0 ? OBJECTIVE : null, 'KILLHOUSE', p.pos);
    const mh = m ? m.hudState() : null, sb = (active || dead) && this.input.held('scoreboard');
    this.hud.update(dt, {
      slots: this.weapons.map((x) => ({ id: x.def.id, name: x.def.name, ammo: x.ammo, reserve: x.reserve, mag: x.def.mag })), active: this.pending >= 0 ? this.pending : this.cur,
      fireMode: w.fireMode, tags, health: p.health, armour: p.armour, spread: w.currentSpread + p.moveAmount * 1.2, ads: p.adsAmount, reloading: w.reloading, yaw: p.yaw,
      courseTime: this.course.time, courseRunning: this.course.running, targetsDown: down, targetsTotal: total, lean: p.lean, crouch: p.crouch, sprint: p.sprinting, fov: cam.fov,
      best: store.get<number>('best:compound', 0),
      prompt: act ? `HOLD <kbd>${keyName(settings.binds.interact)}</kbd> TO ${act === 'plant' ? 'PLANT BOMB' : 'DEFUSE'}` : p.canVault && !p.vaulting && !dead ? `<kbd>${keyName(settings.binds.jump)}</kbd> VAULT` : '',
      shots: this.shots, hits: this.hits, headshots: this.headshots, scoreboard: sb, dead,
      match: mh ? { ...mh, rows: sb ? m!.rows() : [], ffa: this.cfg.mode === 'ffa' } : null,
    }, cam.position);
  }
}
