// Things that happen in a match, described as plain data so they can be played back locally
// or sent over the network to every player.
export type V3 = [number, number, number];
export type NadeKind = 'frag' | 'smoke' | 'flash' | 'breach';
export type Ev =
  | { t: 'shot'; id: number; cls: string; sup: boolean; m: V3; ends: V3[] }
  | { t: 'impact'; p: V3; n: V3; s: number; d: boolean; q: boolean; by?: number }
  | { t: 'blood'; p: V3; d: V3 }
  | { t: 'hit'; by: number; head: boolean; kill: boolean }
  | { t: 'dmg'; id: number; amt: number; from: V3 | null }
  | { t: 'kill'; a: number; v: number; w: string; head: boolean; imp: V3 }
  | { t: 'spawn'; id: number; p: V3; yaw: number }
  | { t: 'radio'; team: number; name: string; text: string }
  | { t: 'banner'; k: 'round' | 'roundEnd' | 'planted' | 'defused' | 'detonated'; a?: number; b?: number; c?: string }
  | { t: 'step'; id: number; loud: number }
  | { t: 'explode'; p: V3; kind: NadeKind }
  | { t: 'beep'; p: V3 }
  | { t: 'glass'; i: number; n: V3 }
  | { t: 'door'; i: number; open: number; kick: boolean; sw?: number; bar?: number }
  | { t: 'brk'; i: number; hp: number; p: V3 | null }
  | { t: 'nade'; id: number; kind: NadeKind; p: V3; v: V3 }
  | { t: 'nadeEnd'; id: number }
  | { t: 'melee'; id: number }
  | { t: 'fire'; i: number; p: V3; r: number; dur: number }
  | { t: 'abil'; id: number; op: string; p: V3 }
  | { t: 'ping'; team: number; by: number; p: V3; kind: string };

export interface ActorState {
  id: number; name: string; team: number; bot: boolean; alive: boolean; op: string; weapon: string;
  x: number; y: number; z: number; yaw: number; pitch: number; crouch: number; lean: number; speed: number; alert: number;
  hp: number; armour: number; k: number; d: number; a: number; score: number; ping: number; light: boolean; prot: boolean; /** seconds until the ability is ready, and whether a speed boost is active */ cd: number; boost: boolean;
}
export interface BombState { planted: boolean; p: V3; timer: number; progress: number; action: '' | 'plant' | 'defuse'; by: number }
export interface MatchState {
  time: number; mode: string; clock: number; limit: number; teamScore: [number, number]; phase: 'prep' | 'live' | 'planted' | 'over'; phaseT: number;
  round: number; attackTeam: number; wins: number; frozen: boolean; bomb: BombState; actors: ActorState[]; ended: MatchResult | null;
}
export interface MatchResult { title: string; sub: string; winTeam: number; ffaWinner: number; rows: { id: number; name: string; team: number; k: number; d: number; a: number; score: number }[]; mvp: string }
export const v3 = (v: { x: number; y: number; z: number }): V3 => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
