import type * as THREE from 'three';
import type { OperatorDef } from '../operators';
import type { NadeKind } from './events';

export type Difficulty = 'recruit' | 'regular' | 'veteran' | 'elite';
export type Personality = 'rusher' | 'anchor' | 'sniper';
export type ModeId = 'training' | 'tdm' | 'ffa' | 'bomb';
export interface MatchConfig { mode: ModeId; difficulty: Difficulty; teamSize: number; map: string; /** fill empty places with bots (multiplayer option; always on offline) */ bots?: boolean; /** rounds needed to win in Bomb */ wins?: number }

/** Anything that can shoot and be shot: a player or a bot. */
export interface Combatant {
  id: number; name: string; team: number; isBot: boolean; op: OperatorDef;
  alive: boolean; pos: THREE.Vector3; health: number; armour: number; yaw: number; pitch: number; lean: number;
  kills: number; deaths: number; assists: number; score: number; headshots: number; damage: number;
  weaponId: string; crouch: number; speed: number; lightOn: boolean; respawnT: number; ping: number;
  gadgets: Partial<Record<NadeKind, number>>; blindUntil: number; lastHurt: number;
  eye(out: THREE.Vector3): THREE.Vector3; chest(out: THREE.Vector3): THREE.Vector3;
}

export interface DifficultyDef {
  label: string; blurb: string;
  react: number;      // seconds before the first shot after spotting someone
  err: number;        // aim error in degrees once settled
  settle: number;     // seconds for aim to settle on a target
  turn: number;       // how fast they can swing their aim (radians / second)
  aware: number;      // how quickly they notice things in view
  hearing: number;    // hearing range multiplier
  recoil: number;     // 0..1 how well they control recoil
  tactic: number;     // 0..1 how often they use cover, flank, grenades and work together
  head: number;       // chance to aim for the head
  burst: [number, number];
}
export const DIFFS: Record<Difficulty, DifficultyDef> = {
  recruit: { label: 'RECRUIT', blurb: 'Slow to react and often misses. Good for learning.', react: 0.9, err: 6.5, settle: 2.0, turn: 4, aware: 0.6, hearing: 0.7, recoil: 0.2, tactic: 0.25, head: 0.03, burst: [2, 4] },
  regular: { label: 'REGULAR', blurb: 'A fair fight. Uses cover and reacts to noise.', react: 0.6, err: 4.2, settle: 1.5, turn: 5.5, aware: 0.9, hearing: 1, recoil: 0.45, tactic: 0.55, head: 0.08, burst: [3, 5] },
  veteran: { label: 'VETERAN', blurb: 'Sharp aim, flanks and pushes as a team.', react: 0.38, err: 2.7, settle: 1.1, turn: 7, aware: 1.25, hearing: 1.2, recoil: 0.65, tactic: 0.85, head: 0.15, burst: [3, 6] },
  elite:   { label: 'ELITE', blurb: 'Fast, accurate and ruthless. Expect to be hunted.', react: 0.25, err: 1.7, settle: 0.8, turn: 9, aware: 1.6, hearing: 1.4, recoil: 0.85, tactic: 1, head: 0.25, burst: [4, 7] },
};
export const CALLSIGNS = ['VIPER', 'GHOST', 'HAWK', 'ONYX', 'DELTA', 'EMBER', 'WRAITH', 'TALON', 'SABLE', 'BISHOP', 'NOVA', 'COBALT', 'RAVEN', 'JUNO', 'ATLAS', 'KITE'];
export const TEAM_NAMES = ['BLUE', 'ORANGE'];
export const MODES: Record<ModeId, { name: string; desc: string }> = {
  training: { name: 'TRAINING', desc: 'Firing range and timed killhouse course. No enemies.' },
  tdm: { name: 'TEAM DEATHMATCH', desc: 'Your squad against theirs. First team to the kill limit wins.' },
  ffa: { name: 'FREE FOR ALL', desc: 'Everyone for themselves. First to the kill limit wins.' },
  bomb: { name: 'BOMB', desc: 'Attack or defend two sites. Plant or defuse. Best of 7, sides swap.' },
};
