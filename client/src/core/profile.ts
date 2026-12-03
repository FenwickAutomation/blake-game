// Your career: XP, level, lifetime stats and what you have unlocked. Saved on this device.
import { store } from './settings';
import { SKINS, LASER_LEVEL, UNIFORMS, WEAPONS } from '../../../shared/weapons';

export interface Profile { xp: number; matches: number; wins: number; kills: number; deaths: number; shots: number; hits: number; headshots: number; plants: number; seconds: number; bestKills: number; weaponKills: Record<string, number> }
const BLANK: Profile = { xp: 0, matches: 0, wins: 0, kills: 0, deaths: 0, shots: 0, hits: 0, headshots: 0, plants: 0, seconds: 0, bestKills: 0, weaponKills: {} };
export const profile: Profile = { ...BLANK, ...store.get<Partial<Profile>>('profile', {}) };
export const MAX_LEVEL = 50;
/** Level for an XP total, plus progress towards the next one. */
export function levelFor(xp: number) { let level = 1, need = 600; while (xp >= need && level < MAX_LEVEL) { xp -= need; level++; need = 600 + (level - 1) * 150; } return { level, into: xp, need }; }
export const myLevel = () => levelFor(profile.xp).level;
export const RANKS = ['RECRUIT', 'PRIVATE', 'CORPORAL', 'SERGEANT', 'LIEUTENANT', 'CAPTAIN', 'MAJOR', 'COLONEL', 'COMMANDER', 'LEGEND'];
export const rankFor = (level: number) => RANKS[Math.min(RANKS.length - 1, Math.floor((level - 1) / 5))];
/** Everything that unlocks at exactly this level. */
export function unlocksAt(level: number): string[] {
  const out: string[] = [];
  for (const s of Object.values(SKINS)) if (s.level === level) out.push(`${s.name} weapon finish`);
  for (const [c, l] of Object.entries(LASER_LEVEL)) if (l === level) out.push(`${c[0].toUpperCase() + c.slice(1)} laser`);
  for (const u of Object.values(UNIFORMS)) if (u.level === level) out.push(`${u.name} uniform`);
  return out;
}
export interface MatchSummary { kills: number; deaths: number; headshots: number; shots: number; hits: number; win: boolean; mode: string; score: number; seconds: number; weaponKills: Record<string, number>; online: boolean }
export interface Award { total: number; parts: [string, number][]; before: number; after: number; unlocked: string[]; into: number; need: number }
/** Bank a finished match: adds to your lifetime stats and returns the XP breakdown for the results screen. */
export function award(m: MatchSummary): Award {
  const parts: [string, number][] = [];
  const add = (label: string, n: number) => { if (n > 0) parts.push([label, Math.round(n)]); };
  add('MATCH COMPLETED', 150); add(`${m.kills} KILL${m.kills === 1 ? '' : 'S'}`, m.kills * 100); add(`${m.headshots} HEADSHOT${m.headshots === 1 ? '' : 'S'}`, m.headshots * 40);
  add('VICTORY', m.win ? 400 : 0); add('OBJECTIVE PLAY', Math.max(0, m.score - m.kills * 100) * 0.5); add('ONLINE BONUS', m.online ? 150 : 0);
  const total = parts.reduce((a, p) => a + p[1], 0), before = levelFor(profile.xp).level;
  profile.xp += total; profile.matches++; if (m.win) profile.wins++; profile.kills += m.kills; profile.deaths += m.deaths; profile.shots += m.shots; profile.hits += Math.min(m.hits, m.shots); profile.headshots += m.headshots; profile.seconds += m.seconds; profile.bestKills = Math.max(profile.bestKills, m.kills);
  for (const [w, n] of Object.entries(m.weaponKills)) profile.weaponKills[w] = (profile.weaponKills[w] ?? 0) + n;
  store.set('profile', profile);
  const now = levelFor(profile.xp), unlocked: string[] = []; for (let l = before + 1; l <= now.level; l++) unlocked.push(...unlocksAt(l));
  return { total, parts, before, after: now.level, unlocked, into: now.into, need: now.need };
}
export function favouriteWeapon() { let best = '', n = 0; for (const [w, k] of Object.entries(profile.weaponKills)) if (k > n) { n = k; best = w; } return best ? `${WEAPONS[best]?.name ?? best} · ${n} kills` : '—'; }
export function resetProfile() { Object.assign(profile, BLANK, { weaponKills: {} }); store.set('profile', profile); }
