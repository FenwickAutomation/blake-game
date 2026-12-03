// A "session" is the thing the game talks to for match rules. Offline it runs the match right here;
// online it relays to the server. The rest of the game does not need to know which.
import * as THREE from 'three';
import type { WeaponDef } from '../../../shared/weapons';
import type { Ev, MatchState, NadeKind } from '../../../shared/sim/events';
import type { MatchConfig } from '../../../shared/sim/types';
import { Match, type Human } from '../../../shared/sim/match';
import type { Level } from '../world/level';
import type { Player } from './player';
import { loadout, store } from '../core/settings';
import type { Net } from '../core/net';

export interface Session {
  online: boolean; myId: number; state: MatchState;
  /** Advance and return what happened. */
  update(dt: number): Ev[];
  shoot(origin: THREE.Vector3, dirs: THREE.Vector3[], def: WeaponDef, muzzle: THREE.Vector3, suppressed: boolean): void;
  melee(origin: THREE.Vector3, dir: THREE.Vector3): void;
  interact(action: 'plant' | 'defuse'): void;
  useDoor(): void;
  barricade(): void;
  ability(origin: THREE.Vector3, dir: THREE.Vector3): void;
  throwNade(kind: NadeKind, origin: THREE.Vector3, dir: THREE.Vector3): void;
  ping(p: THREE.Vector3, kind: string): void;
  setMe(weaponId: string, light: boolean): void;
  gadgets(): Partial<Record<NadeKind, number>>;
  dispose(): void;
}
export const playerName = () => (store.get<string>('name', '') || 'YOU').slice(0, 14).toUpperCase();

export class OfflineSession implements Session {
  online = false; myId: number; state: MatchState; match: Match; private me: Human;
  constructor(cfg: MatchConfig, level: Level, player: Player) {
    this.match = new Match({ ...cfg, bots: true }, level, [{ body: player, name: playerName(), atk: loadout.atk, def: loadout.def, team: 0 }]);
    this.me = this.match.humans[0]; this.myId = this.me.id; this.state = this.match.state();
  }
  update(dt: number) { const m = this.match; m.update(dt); this.state = m.state(); const out = m.out; m.out = []; return out; }
  shoot(origin: THREE.Vector3, dirs: THREE.Vector3[], def: WeaponDef, muzzle: THREE.Vector3, sup: boolean) { this.match.shoot(this.me, origin, dirs, def, muzzle, sup); }
  melee(origin: THREE.Vector3, dir: THREE.Vector3) { this.match.melee(this.me, origin, dir); }
  interact(a: 'plant' | 'defuse') { this.match.interact(this.me, a); }
  useDoor() { this.match.useDoor(this.me); }
  barricade() { this.match.barricade(this.me); }
  ability(origin: THREE.Vector3, dir: THREE.Vector3) { this.match.ability(this.me, origin, dir); }
  throwNade(kind: NadeKind, origin: THREE.Vector3, dir: THREE.Vector3) { this.match.throwNade(this.me, kind, origin, dir); }
  ping(p: THREE.Vector3, kind: string) { this.match.ping(this.me, p, kind); }
  setMe(weaponId: string, light: boolean) { this.me.weaponId = weaponId; this.me.lightOn = light; }
  gadgets() { return this.me.gadgets; }
  dispose() { this.match.world.emit = () => {}; }
}

const a3 = (v: THREE.Vector3): [number, number, number] => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
/** Online: the server runs the match. We send what we do and play back what it tells us. */
export class NetSession implements Session {
  online = true; state: MatchState; private sendT = 0; private epoch = -1; private started = false; private weaponId = 'ar'; private light = false; private gad: Partial<Record<NadeKind, number>> = {};
  constructor(private net: Net, public myId: number, private level: Level, private player: Player) { this.state = net.snap!.s; }
  update(dt: number) {
    const net = this.net, snap = net.snap!, p = this.player, you = snap.you; this.state = snap.s; this.gad = you.gadgets;
    const evs = net.evs; net.evs = [];
    if (!this.started) { this.started = true; const me = this.state.actors.find((a) => a.id === this.myId); if (me && me.alive && !evs.some((e) => e.t === 'spawn' && e.id === this.myId)) evs.unshift({ t: 'spawn', id: this.myId, p: [me.x, me.y, me.z], yaw: me.yaw }); }
    for (const e of evs) { this.level.applyEv(e); if (e.t === 'spawn' && e.id === this.myId) p.spawn(new THREE.Vector3(e.p[0], e.p[1], e.p[2]), e.yaw); }
    this.level.update(dt);
    p.health = you.hp; p.armour = you.armour;
    if (you.corr && you.epoch === this.epoch) p.pos.set(you.corr[0], you.corr[1], you.corr[2]); // the server disagreed with where we said we were
    this.epoch = you.epoch;
    this.sendT += dt;
    if (this.sendT >= 1 / 30) {
      this.sendT = 0;
      const loud = !p.onGround || p.speed2d < 0.5 ? 0 : p.sprinting ? 1.35 : p.crouch > 0.5 ? 0.22 : p.walking ? 0.3 : 1;
      net.send({ t: 'in', e: this.epoch, p: a3(p.pos), yaw: +p.yaw.toFixed(3), pitch: +p.pitch.toFixed(3), cr: +p.crouch.toFixed(2), ln: +p.lean.toFixed(2), sp: loud, w: this.weaponId, l: this.light });
    }
    return evs;
  }
  shoot(origin: THREE.Vector3, dirs: THREE.Vector3[], def: WeaponDef, muzzle: THREE.Vector3, sup: boolean) { this.net.send({ t: 'shoot', o: a3(origin), dirs: dirs.map(a3), w: def.id, m: a3(muzzle), sup }); }
  melee(origin: THREE.Vector3, dir: THREE.Vector3) { this.net.send({ t: 'melee', o: a3(origin), d: a3(dir) }); }
  interact(a: 'plant' | 'defuse') { this.net.send({ t: 'act', a }); }
  useDoor() { this.net.send({ t: 'door' }); }
  barricade() { this.net.send({ t: 'act', a: 'barricade' }); }
  ability(origin: THREE.Vector3, dir: THREE.Vector3) { this.net.send({ t: 'abil', o: a3(origin), d: a3(dir) }); }
  throwNade(kind: NadeKind, origin: THREE.Vector3, dir: THREE.Vector3) { this.net.send({ t: 'nade', kind, o: a3(origin), d: a3(dir) }); }
  ping(p: THREE.Vector3, kind: string) { this.net.send({ t: 'mark', p: a3(p), kind }); }
  setMe(weaponId: string, light: boolean) { this.weaponId = weaponId; this.light = light; }
  gadgets() { return this.gad; }
  dispose() {}
}
