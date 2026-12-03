// Shared between client and server. Network message shapes live here.
import type { Ev, MatchState, NadeKind, V3 } from './sim/events';
import type { MatchConfig } from './sim/types';
export const GAME_VERSION = '0.9.3';
export const WS_PATH = '/ws';
export const SNAP_HZ = 15, TICK_HZ = 30;

export interface LobbyPlayer { id: number; name: string; team: number; ready: boolean; host: boolean; inGame: boolean; ping: number }
export interface LobbyState { code: string; you: number; players: LobbyPlayer[]; cfg: MatchConfig; state: 'lobby' | 'match' }
export interface YouState { hp: number; armour: number; gadgets: Partial<Record<NadeKind, number>>; corr: V3 | null; epoch: number }

export type ClientMsg =
  | { t: 'ping'; id: number }
  | { t: 'join'; code: string; how?: 'create' | 'random'; name: string; atk?: string; def?: string }
  | { t: 'leave' }
  | { t: 'ready'; ready: boolean }
  | { t: 'team'; team: number }
  | { t: 'cfg'; cfg: MatchConfig }
  | { t: 'ops'; atk: string; def: string }
  | { t: 'start' }
  | { t: 'loaded' }
  | { t: 'in'; e: number; p: V3; yaw: number; pitch: number; cr: number; ln: number; sp: number; w: string; l: boolean }
  | { t: 'shoot'; o: V3; dirs: V3[]; w: string; m: V3; sup: boolean }
  | { t: 'melee'; o: V3; d: V3 }
  | { t: 'act'; a: 'plant' | 'defuse' | 'barricade' }
  | { t: 'door' }
  | { t: 'nade'; kind: NadeKind; o: V3; d: V3 }
  | { t: 'mark'; p: V3; kind: string }
  | { t: 'chat'; text: string }
  | { t: 'abil'; o: V3; d: V3 };

export type ServerMsg =
  | { t: 'hello'; version: string; online: number }
  | { t: 'pong'; id: number; online: number }
  | { t: 'error'; msg: string }
  | { t: 'lobby'; lobby: LobbyState | null }
  | { t: 'start'; cfg: MatchConfig; you: number; dyn: { doors: number[][]; brks: number[]; glass: number[] } }
  | { t: 'snap'; s: MatchState; ev: Ev[]; you: YouState }
  | { t: 'chat'; from: string; team: number; text: string }
  | { t: 'end' };
