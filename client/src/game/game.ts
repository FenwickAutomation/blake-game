// One play session on a map: owns the player, weapons and effects, and plays back whatever the match reports.
import * as THREE from 'three';
import type { Gfx } from '../gfx/renderer';
import type { Input } from '../core/input';
import type { AudioEngine } from '../core/audio';
import type { Level } from '../world/level';
import { settings, store, loadout, keyName } from '../core/settings';
import { WEAPONS, LASER_HEX } from '../../../shared/weapons';
import { OPERATORS, opFor } from '../../../shared/operators';
import { SURFACES } from '../../../shared/sim/mats';
import type { ActorState, Ev, NadeKind } from '../../../shared/sim/events';
import type { MatchConfig } from '../../../shared/sim/types';
import { Player } from './player';
import { Weapon, type ShotInfo } from './weapon';
import { Fx } from './fx';
import { Target, type TargetHit } from './targets';
import { Actors } from './actors';
import { OfflineSession, type Session } from './session';
import { actionFor, bannerText, hostile, hudView, isFfa, resultFor, type ResultView } from './view';
import { VIEW_LIGHT } from './gunModels';
import type { Hud } from '../ui/hud';

const OBJECTIVE = new THREE.Vector3(-2, 1.3, 6.3), _bake = new THREE.Vector2(), _fwd = new THREE.Vector3(), _v = new THREE.Vector3();
const V = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const NADE_NAMES: Record<NadeKind, string> = { frag: 'FRAG', flash: 'FLASHBANG', smoke: 'SMOKE', breach: 'BREACH CHARGE' };
const NADE_ORDER: NadeKind[] = ['frag', 'flash', 'smoke', 'breach'];
import type { MatchSummary } from '../core/profile';

export class Game {
  player = new Player(); weapons: Weapon[] = []; cur = 0; private pending = -1; fx: Fx; targets: Target[] = []; actors: Actors;
  private course = { running: false, time: 0, done: false, doneTimer: 0 };
  shots = 0; hits = 0; headshots = 0; kills = 0; private weaponKills: Record<string, number> = {}; private matchShots = 0; private matchHits = 0; private matchHead = 0; private startT = 0;
  private visible = false; private deadTimer = 0;
  session: Session | null = null; cfg: MatchConfig = { mode: 'training', difficulty: 'regular', teamSize: 3, map: 'compound' };
  onMatchEnd: (r: ResultView, sum: MatchSummary) => void = () => {};
  /** Called when the player sends a chat message (online only). */
  onChat: (text: string) => void = () => {};
  private buildT = 0; private multi = 0; private lastKillT = -99; private clutch = false; private beatT = 0; private lastTick = -1; private chatOpen = false;
  private endShown = false; private killerId = -1; private deathEye = new THREE.Vector3(); private deathT = 0; private wasDead = false;
  private queue: Ev[] = []; private gadget: NadeKind = 'frag'; private throwT = 0;
  private nades = new Map<number, { mesh: THREE.Mesh; vel: THREE.Vector3 }>(); private bombMesh: THREE.Group | null = null;
  private pings: { pos: THREE.Vector3; label: string; until: number }[] = []; private time = 0; private built = '';

  constructor(private gfx: Gfx, private input: Input, private audio: AudioEngine, private level: Level, private hud: Hud) {
    this.fx = new Fx(gfx.scene, audio); this.actors = new Actors(gfx.scene, level);
    for (const s of level.data.targets) { const t = new Target(s, s.group === 'range' ? 3.5 : 0); this.targets.push(t); gfx.scene.add(t.root); }
    this.player.onDamage = (amount, from) => { hud.damage(from); gfx.hurt(amount); audio.hurt(amount); };
    this.player.onStep = (loud) => { const s = this.session; if (s instanceof OfflineSession) s.match.footstep(s.match.humans[0], loud); };
    hud.cam = gfx.camera;
    level.emit = (e) => this.queue.push(e);
    this.buildWeapons();
    this.respawn();
  }
  get weapon() { return this.weapons[this.cur]; }
  private me(): ActorState | null { const s = this.session; return s ? s.state.actors.find((a) => a.id === s.myId) ?? null : null; }

  /** In a match you carry your operator's signature weapon (unless switched off on the Operators screen). */
  private primaryId() { const op = this.session ? this.opDef() : null; return op && loadout.useSig && WEAPONS[op.weapon] ? op.weapon : loadout.primary; }
  private wantKey() { const pr = this.primaryId(); return `${pr}|${loadout.secondary}|${JSON.stringify(loadout.att[pr])}|${JSON.stringify(loadout.att[loadout.secondary])}|${loadout.laserColor}|${loadout.skin}|${loadout.uniform}`; }
  /** (Re)create both weapons from the saved loadout. */
  buildWeapons() {
    for (const w of this.weapons) w.dispose();
    this.weapons = [this.primaryId(), loadout.secondary].map((id) => {
      const w = new Weapon(WEAPONS[id], loadout.att[id], loadout.laserColor, this.gfx.camera, this.audio, this.gfx.flashShadow, loadout.skin, loadout.uniform);
      w.onShot = (s) => this.shoot(w, s);
      w.onCasing = (p, v, kind) => this.fx.casing(p, v, this.level, kind);
      w.onMelee = () => this.melee();
      return w;
    });
    this.cur = 0; this.pending = -1;
    if (this.visible) this.weapon.draw();
  }
  /** Begin a session: training (targets), a match against bots, or an online match (pass the network session). */
  start(cfg: MatchConfig, online?: Session) {
    this.cfg = cfg; this.endSession(); this.endShown = false; this.killerId = -1; this.wasDead = false; this.kills = 0; this.weaponKills = {}; this.matchShots = this.matchHits = this.matchHead = 0; this.startT = this.time;
    for (const t of this.targets) t.root.visible = cfg.mode === 'training';
    this.level.reset(); this.level.emit = (e) => this.queue.push(e); this.queue = [];
    this.respawn();
    if (online) this.session = online; else if (cfg.mode !== 'training') this.session = new OfflineSession(cfg, this.level, this.player);
    if (this.session && !online) this.readyPlayer();
  }
  private endSession() { this.session?.dispose(); this.session = null; this.actors.dispose(); for (const n of this.nades.values()) this.gfx.scene.remove(n.mesh); this.nades.clear(); if (this.bombMesh) this.bombMesh.visible = false; this.pings = []; this.fx.clearSmoke(); }
  dispose() { this.endSession(); for (const w of this.weapons) w.dispose(); this.weapons = []; for (const t of this.targets) this.gfx.scene.remove(t.root); this.fx.dispose(); this.level.emit = () => {}; if (this.bombMesh) this.gfx.scene.remove(this.bombMesh); }
  setVisible(v: boolean) { this.visible = v; for (const w of this.weapons) w.setVisible(false); if (v) this.weapon.draw(); else this.fx.laser(null); }
  respawn() {
    this.player.spawn(this.level.data.spawn.pos, this.level.data.spawn.yaw);
    const want = this.wantKey();
    if (want !== this.built) { this.built = want; this.buildWeapons(); } else this.readyWeapons();
    this.resetCourse(); this.fx.clear(); this.hud.clearFeed(); this.shots = this.hits = this.headshots = 0; this.deadTimer = 0;
  }
  private readyWeapons() { for (const w of this.weapons) w.refill(this.opDef().perk === 'ammo' ? 1.5 : 1); if (this.cur !== 0) { this.weapons[this.cur].setVisible(false); this.cur = 0; } this.pending = -1; if (this.visible) this.weapon.draw(); }
  /** Operator the local player is currently playing as. */
  private opDef() { const me = this.me(); return me ? OPERATORS[me.op] ?? OPERATORS.cinder : opFor(loadout.atk, 'atk'); }
  /** Called whenever the local player (re)spawns in a match. */
  private readyPlayer() {
    const op = this.opDef(); this.player.opSpeed = op.speed; this.player.recoilMult = op.perk === 'steady' ? 0.85 : 1; this.killerId = -1;
    const want = this.wantKey(); if (want !== this.built) { this.built = want; this.buildWeapons(); } this.readyWeapons();
    const g = this.session?.gadgets() ?? {}; this.gadget = NADE_ORDER.find((k) => (g[k] ?? 0) > 0) ?? 'frag';
  }
  private resetCourse() { this.course = { running: false, time: 0, done: false, doneTimer: 0 }; for (const t of this.targets) t.reset(); }
  private switchTo(i: number) { if (i === this.cur || this.pending >= 0 || i >= this.weapons.length) return; this.pending = i; this.weapon.holster(); }

  // ------------------------------------------------------------------ training targets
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
    this.shots++; this.matchShots++;
    this.fx.muzzle(s.muzzle, s.suppressed ? 0.25 : 1);
    if (this.session) { this.session.shoot(s.origin, s.dirs, w.def, s.muzzle, s.suppressed); return; }
    let counted = false;
    s.dirs.forEach((dir, i) => {
      const wall = this.level.raycast(s.origin, dir, 300); this.level.shootGlass(s.origin, dir, wall ? wall.dist : 300);
      const best = this.hitTargets(s.origin, dir, wall ? wall.dist : 300);
      const end = best ? best.point : wall ? wall.point : s.origin.clone().addScaledVector(dir, 200);
      if (!s.suppressed && (s.dirs.length === 1 || i % 2 === 0)) this.fx.tracer(s.muzzle, end);
      if (best) { this.dropTarget(best, w); if (counted) this.hits--; counted = true; }
      else if (wall) { this.fx.impact(wall.point, wall.normal, wall.surf, !wall.dyn, i < 2); if (!wall.dyn) { const fi = this.level.fuelAt(wall.point); if (fi >= 0) this.level.ignite(fi); } if (wall.dyn?.kind === 'brk') this.level.damageBreakable(wall.dyn.i, w.def.damage * 0.6, wall.point); }
    });
  }
  private melee() {
    const cam = this.gfx.camera, o = cam.getWorldPosition(new THREE.Vector3()), d = cam.getWorldDirection(new THREE.Vector3());
    this.player.shake = Math.min(3, this.player.shake + 1);
    if (this.session) { this.session.melee(o, d); return; }
    const wall = this.level.raycast(o, d, 1.8), t = this.hitTargets(o, d, wall ? wall.dist : 1.7);
    if (t) { this.dropTarget(t, this.weapon); this.audio.melee(true); }
    else if (wall) { if (wall.dyn?.kind === 'door') this.level.useDoor(wall.dyn.i, this.player.pos, true, true); else if (wall.dyn?.kind === 'brk') this.level.damageBreakable(wall.dyn.i, 90, wall.point); this.fx.impact(wall.point, wall.normal, wall.surf, false, true); this.audio.melee(true); }
    else this.audio.melee(false);
  }

  // ------------------------------------------------------------------ playing back match events
  private apply(e: Ev) {
    const s = this.session, myId = s ? s.myId : -1, fx = this.fx, audio = this.audio, hud = this.hud, cam = this.gfx.camera, st = s?.state;
    switch (e.t) {
      case 'shot': {
        const m = V(e.m);
        if (e.id !== myId) { if (cam.position.distanceTo(m) < 90) audio.gunshot(e.cls, e.sup, m, !this.level.clear(cam.position, m)); fx.muzzle(m, 0.7); this.actors.fire(e.id); }
        for (const end of e.ends) fx.tracer(m, V(end)); break;
      }
      case 'impact': fx.impact(V(e.p), V(e.n), SURFACES[e.s] ?? 'concrete', e.d, e.q); break;
      case 'blood': fx.blood(V(e.p), V(e.d)); break;
      case 'hit': if (e.by === myId) { this.hits++; this.matchHits++; if (e.head) { this.headshots++; this.matchHead++; } hud.hitmarker(e.head, e.kill); audio.hitmarker(e.head); if (e.kill) { audio.kill(); this.kills++; hud.popup(`${e.head ? 'HEADSHOT' : 'ENEMY DOWN'} <b>+${e.head ? 140 : 100}</b>`); this.multi = this.time - this.lastKillT < 4.5 ? this.multi + 1 : 1; this.lastKillT = this.time; if (this.multi >= 2) hud.popup(['', '', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'RAMPAGE'][Math.min(5, this.multi)], true); const w = this.weapon.def.id; this.weaponKills[w] = (this.weaponKills[w] ?? 0) + 1; } } break;
      case 'dmg': if (e.id === myId) { if (s!.online) { hud.damage(e.from ? V(e.from) : null); this.gfx.hurt(e.amt); audio.hurt(e.amt); this.player.shake = Math.min(4, this.player.shake + 1.5 + e.amt / 20); } } else this.actors.flinch(e.id); break;
      case 'kill': {
        if (!st) break; const a = st.actors.find((x) => x.id === e.a), v = st.actors.find((x) => x.id === e.v), me = this.me(); if (!v || !me) break;
        const ffa = isFfa(st), mineA = a ? (a.id === myId || (!ffa && a.team === me.team)) : false, mineV = v.id === myId || (!ffa && v.team === me.team);
        hud.feed(a ? a.name : '', e.w, v.name, e.head, mineA, mineV);
        if (e.v === myId) { this.killerId = e.a; this.deathEye.copy(cam.position); this.deathT = 0; for (const w of this.weapons) w.setVisible(false); fx.laser(null); hud.killedBy(a ? a.name : '', a ? WEAPONS[e.w]?.name ?? e.w.toUpperCase() : '', a ? a.hp : 0); }
        else this.actors.die(e.v, V(e.imp));
        break;
      }
      case 'spawn': if (e.id === myId) { if (s!.online) this.player.spawn(V(e.p), e.yaw); this.pendingSpawn = true; } break;
      case 'radio': { const me = this.me(); if (me && e.team === me.team) { hud.radio(e.name, e.text); audio.radio(); } break; }
      case 'banner': { const me = this.me(); if (!st || !me) break; const b = bannerText(e, st, me); if (b) { hud.banner(b.title, b.sub, b.ms); audio.ui(e.k === 'roundEnd' ? (b.good ? 'complete' : 'back') : 'start'); } if (e.k === 'round') { fx.clear(); fx.clearSmoke(); this.pings = []; this.clutch = false; this.level.reset(); } break; }
      case 'step': { const p = this.actors.pos(e.id); if (p && cam.position.distanceTo(p) < 26) audio.footstep(this.level.light(p) < 2 && p.y > 1 ? 'wood' : 'concrete', e.loud * 1.5, p, !this.level.clear(cam.position, _v.copy(p).setY(p.y + 1.2))); break; }
      case 'explode': this.explode(V(e.p), e.kind); break;
      case 'beep': audio.beep(V(e.p)); break;
      case 'glass': { const g = this.level.data.glass[e.i]; if (g) { fx.glassBreak(g.pos, V(e.n), g.w, g.h); audio.glass(g.pos); } break; }
      case 'door': { const d = this.level.doors[e.i]; if (d) audio.door(d.hinge, e.kick || !!e.bar, e.open < 0); if (d && e.open < 0) for (let i = 0; i < 4; i++) fx.impact(_v.copy(d.hinge).setY(d.hinge.y + 0.4 + i * 0.4).clone(), new THREE.Vector3(0, 0.3, 1), 'wood', false, false); break; }
      case 'brk': { const k = this.level.brks[e.i]; if (!k) break; if (e.hp > 0 && e.p === null) { audio.door(k.pos, true, false); break; } if (e.hp <= 0) { audio.crash(k.pos); for (let i = 0; i < 10; i++) fx.impact(new THREE.Vector3(k.pos.x + (Math.random() - 0.5) * k.half.x * 2, k.pos.y + (Math.random() - 0.5) * k.half.y * 2, k.pos.z + (Math.random() - 0.5) * k.half.z * 2), new THREE.Vector3(Math.random() - 0.5, 0.4, Math.random() - 0.5).normalize(), 'wood', false, false); } break; }
      case 'nade': {
        let n = this.nades.get(e.id);
        if (!n) { const mesh = new THREE.Mesh(e.kind === 'breach' ? new THREE.BoxGeometry(0.16, 0.05, 0.11) : new THREE.CylinderGeometry(0.03, 0.03, e.kind === 'frag' ? 0.09 : 0.12, 10), new THREE.MeshStandardMaterial({ color: e.kind === 'frag' ? 0x39422f : e.kind === 'breach' ? 0x2a2620 : 0x5d6066, roughness: 0.6, metalness: 0.4 })); mesh.castShadow = true; this.gfx.scene.add(mesh); n = { mesh, vel: new THREE.Vector3() }; this.nades.set(e.id, n); }
        else audio.impact('metal', V(e.p));
        n.mesh.position.set(e.p[0], e.p[1], e.p[2]); n.vel.set(e.v[0], e.v[1], e.v[2]); break;
      }
      case 'nadeEnd': { const n = this.nades.get(e.id); if (n) { this.gfx.scene.remove(n.mesh); this.nades.delete(e.id); } break; }
      case 'melee': if (e.id !== myId) { const p = this.actors.pos(e.id); if (p && cam.position.distanceTo(p) < 12) audio.melee(true); } else audio.melee(true); break;
      case 'fire': fx.fire(V(e.p), e.r, e.dur); this.level.char(e.i); break;
      case 'abil': { const od = OPERATORS[e.op]; if (!od) break; if (e.id === myId) { hud.popup(od.ability.name, true); audio.ui('start'); if (e.op === 'ironside') for (const w of this.weapons) w.refill(1.5); } else { const p = V(e.p); if (cam.position.distanceTo(p) < 14) audio.cloth(); } break; }
      case 'ping': { const me = this.me(); if (me && e.team === me.team) { this.pings.push({ pos: V(e.p), label: e.kind === 'enemy' ? 'ENEMY' : 'PING', until: this.time + 7 }); audio.ui('hover'); } break; }
    }
  }
  private pendingSpawn = false;
  private explode(p: THREE.Vector3, kind: NadeKind) {
    const cam = this.gfx.camera, d = cam.position.distanceTo(p), audio = this.audio;
    if (kind === 'smoke') { this.fx.smoke(p, 16); audio.hiss(p); return; }
    if (kind === 'flash') {
      this.fx.flashBurst(p); audio.bang(p);
      if (d < 18 && this.level.clear(cam.position, _v.copy(p).setY(p.y + 0.15))) { const facing = cam.getWorldDirection(_fwd).dot(_v.copy(p).sub(cam.position).normalize()); const amt = (1 - d / 20) * (0.3 + 0.7 * Math.max(0, facing)); if (amt > 0.12) { this.hud.flash(amt); audio.ringing(amt); } }
      return;
    }
    this.fx.explosion(p, kind === 'breach' ? 0.55 : 1); audio.explosion(p); this.player.shake = Math.min(6, this.player.shake + Math.max(0, 5 - d * 0.35));
  }

  // ------------------------------------------------------------------ per-frame
  update(dt: number, time: number, active: boolean, menuCam = false) {
    const p = this.player, cam = this.gfx.camera, s = this.session; this.time = time;
    for (const t of this.targets) t.update(dt);
    this.fx.update(dt);
    if (!s) { this.level.update(dt); }
    if (menuCam) { this.queue.length = 0; return; }
    let dead = p.health <= 0, frozen = false, noFire = false, me: ActorState | null = null;
    if (s) {
      s.setMe(this.weapon.def.id, this.weapon.flashlightOn || (this.weapon.att.laser && this.weapon.laserOn));
      const evs = s.update(dt); me = this.me(); const st = s.state;
      for (const e of evs) this.apply(e);
      if (this.pendingSpawn) { this.pendingSpawn = false; this.readyPlayer(); }
      this.actors.sync(st.actors, s.myId, me ? me.team : 0, isFfa(st), dt, s.online ? 14 : 0, cam.position);
      if (st.ended && !this.endShown && me) { this.endShown = true; const r = resultFor(st, me); this.onMatchEnd(r, { kills: me.k, deaths: me.d, headshots: this.matchHead, shots: this.matchShots, hits: this.matchHits, win: r.win, mode: st.mode, score: me.score, seconds: Math.round(time - this.startT), weaponKills: this.weaponKills, online: s.online }); }
      const setup = st.phase === 'prep' && st.mode === 'bomb' && !!me && me.team !== st.attackTeam; // defenders are free to move and fortify
      frozen = (st.frozen && !setup) || !!st.ended; noFire = st.frozen; dead = me ? !me.alive : true;
      // bomb model
      if (st.bomb.planted && st.phase !== 'over') { if (!this.bombMesh) this.bombMesh = makeBomb(this.gfx.scene); this.bombMesh.visible = true; this.bombMesh.position.set(st.bomb.p[0], st.bomb.p[1], st.bomb.p[2]); } else if (this.bombMesh) this.bombMesh.visible = false;
    }
    for (const e of this.queue) this.apply(e); this.queue.length = 0;
    for (const n of this.nades.values()) { if (n.vel.lengthSq() > 0.01) { n.vel.y -= 14 * dt; n.mesh.position.addScaledVector(n.vel, dt); n.mesh.rotation.x += dt * 9; n.mesh.rotation.z += dt * 6; } }
    if (dead && !s) { this.deadTimer += dt; if (this.deadTimer > 1.6) { this.respawn(); this.hud.courseReset(); } }
    if (dead && !this.wasDead && s) { for (const w of this.weapons) w.setVisible(false); this.deathEye.copy(cam.position); this.deathT = 0; }
    if (!dead && this.wasDead) this.hud.killedBy('', '', 0);
    this.wasDead = dead;
    if (s && me) { const od = OPERATORS[me.op]; if (od) { p.opSpeed = od.speed * (me.boost ? 1.3 : 1); this.hud.ability(od.ability.name, keyName(settings.binds.ability), me.cd, me.boost); } } else this.hud.ability('', '', 0, false);
    if (this.chatOpen) active = false;
    else if (s?.online && this.input.locked && this.input.hit('chat')) this.openChat();
    // feedback: heartbeat and drained colour when badly hurt, last-seconds ticking, last player standing
    const hpNow = s && me ? me.hp : p.health; this.gfx.lowHealth = !dead && hpNow < 40 ? 1 - hpNow / 40 : 0;
    if (!dead && hpNow < 35) { this.beatT -= dt; if (this.beatT <= 0) { this.beatT = 0.75 + hpNow / 90; this.audio.heartbeat(); } }
    if (s && me) {
      const st = s.state, c = Math.ceil(st.phase === 'planted' ? 99 : st.clock); if (st.phase !== 'over' && !st.ended && c <= 10 && c > 0 && c !== this.lastTick) { this.lastTick = c; this.audio.ui('hover'); }
      if (st.mode === 'bomb' && !dead && !this.clutch && (st.phase === 'live' || st.phase === 'planted')) { let mates = 0, team = 0, foes = 0; for (const a of st.actors) { if (a.team === me.team) { team++; if (a.alive && a.id !== me.id) mates++; } else if (a.alive) foes++; } if (team > 1 && mates === 0 && foes > 0) { this.clutch = true; this.hud.popup(`LAST ONE STANDING · 1 V ${foes}`, true); this.audio.ui('start'); } }
    }
    if (dead || frozen) active = false;
    const lookOnly = frozen && !dead && this.input.locked; // during the countdown you can still look around
    const act = s && me && active ? actionFor(s.state, me, this.level.data.sites) : null, doorNear = active ? this.level.doorNear(p.pos) : -1;
    let brkNear = -1; if (active && doorNear < 0) { let bd = 2.1; this.level.brks.forEach((k, i) => { if (k.alive) return; const d = Math.hypot(k.pos.x - p.pos.x, k.pos.z - p.pos.z); if (d < bd && d > 0.8 && Math.abs(k.pos.y - p.pos.y) < 2.2) { bd = d; brkNear = i; } }); }
    const dn = doorNear >= 0 ? this.level.doors[doorNear] : null, canBar = !!dn && dn.target === 0 && dn.bar === 0 && dn.open < 0.05;
    if (active) {
      if (this.input.hit('primary')) this.switchTo(0); else if (this.input.hit('secondary')) this.switchTo(1);
      else if (this.input.hit('swap') || this.input.keyHit(settings.binds.swap === 'WheelDown' ? 'WheelUp' : '')) this.switchTo(1 - this.cur);
      p.update(dt, this.input, this.level, this.audio);
      if (act && this.input.held('interact')) s!.interact(act);
      else if (!act && doorNear >= 0 && this.input.hit('interact')) { if (s) s.useDoor(); else this.level.useDoor(doorNear, p.pos); }
      else if (!act && doorNear < 0 && brkNear >= 0 && this.input.held('interact')) { this.buildT += dt; if (this.buildT >= 1.4) { this.buildT = -1.2; if (s) s.barricade(); else this.level.repairBreakable(brkNear); } }
      else if (!act && canBar && this.input.held('barricade')) { this.buildT += dt; if (this.buildT >= 1.4) { this.buildT = -1.2; if (s) s.barricade(); else this.level.barDoor(doorNear); } }
      else if (this.buildT > 0 || !(this.input.held('interact') || this.input.held('barricade'))) this.buildT = 0;
      this.gadgets(dt, s);
      if (s && me && this.input.hit('ability')) { if (me.cd > 0) this.audio.ui('back'); else { const o = cam.getWorldPosition(new THREE.Vector3()), d = cam.getWorldDirection(new THREE.Vector3()); s.ability(o, d); } }
      if (s && this.input.hit('ping')) this.doPing(s);
    } else if (lookOnly) p.lookOnly(this.input);
    if (this.pending >= 0 && this.weapon.raise <= 0) { this.weapon.setVisible(false); this.cur = this.pending; this.pending = -1; this.weapon.draw(); }
    const w = this.weapon; w.blockLight = !!act || doorNear >= 0 || brkNear >= 0;
    w.update(dt, this.input, p, active && !(act && this.input.held('interact')) && this.throwT <= 0 && !noFire && !(this.buildT > 0));
    if (!dead) p.applyCamera(cam, time); else this.deathCam(dt);
    // the room you are in lights your weapon, adapts your eyes and changes how things sound
    const lv = this.level, bake = lv.bakeAt(dead ? cam.position : p.pos, _bake), k = Math.min(1, dt * 5);
    VIEW_LIGHT.value.x += (Math.max(bake.x, 0.2) - VIEW_LIGHT.value.x) * k; // never let your own weapon go fully black VIEW_LIGHT.value.y += (bake.y - VIEW_LIGHT.value.y) * k;
    this.gfx.exposureTarget = THREE.MathUtils.lerp(lv.info.night ? 2.3 : 1.7, 1.0, Math.min(1, VIEW_LIGHT.value.x * 1.3 + VIEW_LIGHT.value.y * 0.08));
    this.audio.setIndoor(1 - lv.skyAt(dead ? cam.position : p.pos)); this.audio.quietBirds = !!lv.info.night || !!lv.info.rain; if (this.visible) this.audio.setRain(!!lv.info.rain);
    if (p.vaulting) lv.shootGlass(p.eye, _fwd.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)), 1.3);
    const fov = settings.fov / THREE.MathUtils.lerp(1, p.adsZoom, p.adsAmount) + (p.sprinting ? 3 * p.moveAmount : 0);
    if (!dead && Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 18); cam.updateProjectionMatrix(); this.fx.resize(innerHeight, cam.fov); }
    // laser sight
    if (w.att.laser && w.laserOn && this.visible && w.raise > 0.9 && !dead) {
      cam.updateMatrixWorld(); const o = cam.getWorldPosition(new THREE.Vector3());
      const wall = this.level.raycast(o, w.aimDir, 120), t = s ? null : this.hitTargets(o, w.aimDir, wall ? wall.dist : 120);
      const dist = t ? t.dist : wall ? wall.dist : 120;
      this.fx.laser(t ? t.point : wall ? wall.point.addScaledVector(wall.normal, 0.005) : null, LASER_HEX[loadout.laserColor], dist); w.setLaser(dist);
    } else { this.fx.laser(null); w.setLaser(1); }

    if (this.course.running) this.course.time += dt;
    if (this.course.done) { this.course.doneTimer -= dt; if (this.course.doneTimer <= 0) { this.resetCourse(); this.hud.courseReset(); } }
    const total = this.targets.filter((t) => t.group === 'course').length, down = this.targets.filter((t) => t.group === 'course' && t.down).length;
    const tags: string[] = []; if (w.att.suppressor) tags.push('SUPP'); if (w.att.laser) tags.push(w.laserOn ? 'LASER' : 'LASER OFF'); if (w.flashlightOn) tags.push('LIGHT');
    const inside = !this.level.info.training || (p.pos.x > -6 && p.pos.x < 14 && p.pos.z > -12 && p.pos.z < 6);
    this.hud.objective(cam, !s && !this.course.running && !this.course.done && !inside && down === 0 ? OBJECTIVE : null, 'KILLHOUSE', p.pos);
    const sb = (active || dead || frozen) && this.input.held('scoreboard');
    let mh = null as ReturnType<typeof hudView> | null;
    if (s && me) {
      mh = hudView(s.state, me, this.level.data.sites);
      this.pings = this.pings.filter((x) => x.until > time); for (const pg of this.pings) mh.markers.push({ pos: pg.pos, label: pg.label });
      if (dead && !s.state.ended) mh.sub = s.state.mode === 'bomb' ? 'ELIMINATED · WATCHING TEAMMATE' : 'RESPAWNING…';
      else if (me.prot && !frozen) mh.sub = 'SPAWN PROTECTION';
    }
    const g = s?.gadgets() ?? {};
    const lowAmmo = !dead && !w.reloading && w.reserve > 0 && w.ammo <= Math.max(1, Math.floor(w.def.mag * 0.2));
    const prompt = act ? `HOLD <kbd>${keyName(settings.binds.interact)}</kbd> TO ${act === 'plant' ? 'PLANT BOMB' : 'DEFUSE'}` : dn && dn.bar > 0 ? `BARRICADED · <kbd>${keyName(settings.binds.melee)}</kbd> TO BREAK DOWN` : dn && this.buildT > 0 ? `BARRICADING… ${Math.round(Math.min(1, this.buildT / 1.4) * 100)}%` : dn ? `<kbd>${keyName(settings.binds.interact)}</kbd> ${dn.target ? 'CLOSE' : 'OPEN'} DOOR${canBar ? ` · HOLD <kbd>${keyName(settings.binds.barricade)}</kbd> TO BARRICADE` : ''}` : brkNear >= 0 ? (this.buildT > 0 ? `BARRICADING… ${Math.round(Math.min(1, this.buildT / 1.4) * 100)}%` : `HOLD <kbd>${keyName(settings.binds.interact)}</kbd> TO BARRICADE`) : p.canVault && !p.vaulting && !dead ? `<kbd>${keyName(settings.binds.jump)}</kbd> VAULT` : lowAmmo ? `<kbd>${keyName(settings.binds.reload)}</kbd> RELOAD` : !dead && w.ammo === 0 && w.reserve === 0 ? 'NO AMMO · SWAP WEAPON' : '';
    this.hud.update(dt, {
      slots: this.weapons.map((x) => ({ id: x.def.id, name: x.def.name, ammo: x.ammo, reserve: x.reserve, mag: x.def.mag })), active: this.pending >= 0 ? this.pending : this.cur,
      fireMode: w.fireMode, tags, health: s && me ? me.hp : p.health, armour: s && me ? me.armour : p.armour, maxArmour: s && me ? OPERATORS[me.op]?.armour ?? 100 : 100, spread: w.currentSpread + p.moveAmount * 1.2, ads: p.adsAmount, reloading: w.reloading, yaw: p.yaw,
      courseTime: this.course.time, courseRunning: this.course.running, targetsDown: down, targetsTotal: total, lean: p.lean, crouch: p.crouch, sprint: p.sprinting, fov: cam.fov,
      best: store.get<number>('best:compound', 0), prompt, shots: this.shots, hits: this.hits, headshots: this.headshots, scoreboard: sb, dead,
      gadget: s ? { name: NADE_NAMES[this.gadget], count: g[this.gadget] ?? 0, key: keyName(settings.binds.grenade) } : null,
      match: mh && s ? { ...mh, rows: sb ? s.state.actors.map((a) => ({ name: a.name, team: isFfa(s.state) ? (a.id === s.myId ? 0 : 1) : a.team, k: a.k, d: a.d, a: a.a, score: a.score, me: a.id === s.myId, alive: a.alive, ping: a.bot ? -1 : a.ping })).sort((a, b) => b.score - a.score) : [], ffa: isFfa(s.state) } : null,
    }, cam.position);
  }
  private openChat() {
    this.chatOpen = true; this.input.setTyping(true); const inp = this.hud.chatBox(true);
    const close = () => { inp.removeEventListener('keydown', key); inp.removeEventListener('blur', close); this.hud.chatBox(false); this.input.setTyping(false); this.chatOpen = false; };
    const key = (e: KeyboardEvent) => { e.stopPropagation(); if (e.code === 'Enter' || e.code === 'NumpadEnter') { const t = inp.value.trim(); if (t) this.onChat(t); close(); } else if (e.code === 'Escape') close(); };
    inp.addEventListener('keydown', key); inp.addEventListener('blur', close);
  }
  /** Throwing and cycling gadgets. */
  private gadgets(dt: number, s: Session | null) {
    this.throwT -= dt; if (!s) return;
    const g = s.gadgets();
    if (this.input.hit('gadget')) { const have = NADE_ORDER.filter((k) => (g[k] ?? 0) > 0); if (have.length) { this.gadget = have[(have.indexOf(this.gadget) + 1) % have.length]; this.audio.ui('hover'); } }
    if ((g[this.gadget] ?? 0) <= 0) { const next = NADE_ORDER.find((k) => (g[k] ?? 0) > 0); if (next) this.gadget = next; }
    if (this.input.hit('grenade') && this.throwT <= 0 && (g[this.gadget] ?? 0) > 0 && !this.player.sprinting) {
      const cam = this.gfx.camera, o = cam.getWorldPosition(new THREE.Vector3()), d = cam.getWorldDirection(new THREE.Vector3());
      s.throwNade(this.gadget, o, d); this.throwT = 0.7; this.audio.cloth(); this.weapon.bump();
    }
  }
  private doPing(s: Session) {
    const cam = this.gfx.camera, o = cam.getWorldPosition(new THREE.Vector3()), d = cam.getWorldDirection(new THREE.Vector3()), me = this.me(); if (!me) return;
    const wall = this.level.raycast(o, d, 150), max = wall ? wall.dist : 150; let enemy: ActorState | null = null, best = 0.985;
    for (const a of s.state.actors) { if (!a.alive || !hostile(s.state, me, a)) continue; _v.set(a.x - o.x, a.y + 1.2 - o.y, a.z - o.z); const dist = _v.length(); if (dist > max + 1) continue; const dot = _v.normalize().dot(d); if (dot > best) { best = dot; enemy = a; } }
    if (enemy) s.ping(new THREE.Vector3(enemy.x, enemy.y + 1.9, enemy.z), 'enemy'); else if (wall) s.ping(wall.point.clone().setY(wall.point.y + 0.3), 'here');
  }
  /** Camera while dead: slump where you fell and look at the killer, or follow a teammate in round modes. */
  private deathCam(dt: number) {
    const cam = this.gfx.camera, s = this.session; this.deathT += dt; const me = this.me();
    const mate = s && me && this.cfg.mode === 'bomb' && this.deathT > 2.2 ? s.state.actors.find((a) => a.alive && a.team === me.team && a.id !== me.id) : null;
    if (mate) {
      const head = new THREE.Vector3(mate.x, mate.y + 1.6 - mate.crouch * 0.4, mate.z), back = new THREE.Vector3(Math.sin(mate.yaw), 0.25, Math.cos(mate.yaw)).normalize();
      const h = this.level.raycast(head, back, 2.6), d = h ? Math.max(0.4, h.dist - 0.25) : 2.4;
      cam.position.lerp(head.clone().addScaledVector(back, d), Math.min(1, dt * 8)); cam.rotation.set(-0.12 + mate.pitch * 0.5, mate.yaw, 0);
    } else {
      const floor = this.player.pos.y + 0.35; this.deathEye.y += (floor - this.deathEye.y) * Math.min(1, dt * 5); cam.position.copy(this.deathEye);
      const k = s?.state.actors.find((a) => a.id === this.killerId);
      if (k) { const yaw = Math.atan2(-(k.x - cam.position.x), -(k.z - cam.position.z)); let dy = yaw - cam.rotation.y; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2; cam.rotation.y += dy * Math.min(1, dt * 3); }
      cam.rotation.x += (0.1 - cam.rotation.x) * Math.min(1, dt * 3); cam.rotation.z += (0.45 - cam.rotation.z) * Math.min(1, dt * 4);
    }
    const fov = settings.fov; if (Math.abs(cam.fov - fov) > 0.01) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 10); cam.updateProjectionMatrix(); }
    this.player.adsAmount = 0;
  }
}
function makeBomb(scene: THREE.Scene) {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.24), new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.6, metalness: 0.4 })); box.position.y = 0.07; box.castShadow = true;
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.05), new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2010, emissiveIntensity: 6 })); led.position.set(0, 0.145, 0);
  const light = new THREE.PointLight(0xff3020, 2.5, 5, 2); light.position.y = 0.4; g.add(box, led, light); scene.add(g); return g;
}
