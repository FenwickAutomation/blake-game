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

export interface Session {
  online: boolean; myId: number; state: MatchState;
  /** Advance and return what happened. */
  update(dt: number): Ev[];
  shoot(origin: THREE.Vector3, dirs: THREE.Vector3[], def: WeaponDef, muzzle: THREE.Vector3, suppressed: boolean): void;
  melee(origin: THREE.Vector3, dir: THREE.Vector3): void;
  interact(action: 'plant' | 'defuse'): void;
  useDoor(): void;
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
  throwNade(kind: NadeKind, origin: THREE.Vector3, dir: THREE.Vector3) { this.match.throwNade(this.me, kind, origin, dir); }
  ping(p: THREE.Vector3, kind: string) { this.match.ping(this.me, p, kind); }
  setMe(weaponId: string, light: boolean) { this.me.weaponId = weaponId; this.me.lightOn = light; }
  gadgets() { return this.me.gadgets; }
  dispose() { this.match.world.emit = () => {}; }
}
