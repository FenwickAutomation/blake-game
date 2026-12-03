// Turns the raw match state into what one particular player should see on their HUD.
import * as THREE from 'three';
import type { ActorState, Ev, MatchState } from '../../../shared/sim/events';
import type { Site } from '../../../shared/sim/builder';
import { TEAM_NAMES } from '../../../shared/sim/types';

export interface MatchHud { label: string; clock: string; left: string; right: string; pipsA: boolean[] | null; pipsB: boolean[] | null; markers: { pos: THREE.Vector3; label: string }[]; progress: { label: string; value: number } | null; sub: string }
const fmt = (t: number) => { t = Math.max(0, Math.ceil(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
export const isFfa = (s: MatchState) => s.mode === 'ffa';
export const hostile = (s: MatchState, me: ActorState, o: ActorState) => o.id !== me.id && (isFfa(s) || o.team !== me.team);

export function hudView(s: MatchState, me: ActorState, sites: Site[]): MatchHud {
  const b = s.bomb, h: MatchHud = { label: '', clock: fmt(s.clock), left: '', right: '', pipsA: null, pipsB: null, markers: [], progress: null, sub: '' };
  if (s.mode === 'tdm') { h.label = `TEAM DEATHMATCH · FIRST TO ${s.limit}`; h.left = String(s.teamScore[0]); h.right = String(s.teamScore[1]); }
  else if (s.mode === 'ffa') { h.label = `FREE FOR ALL · FIRST TO ${s.limit}`; h.left = String(me.k); h.right = String(Math.max(0, ...s.actors.filter((a) => a.id !== me.id).map((a) => a.k))); }
  else {
    h.label = `ROUND ${s.round} · ${s.attackTeam === me.team ? 'ATTACK' : 'DEFEND'}`; h.left = String(s.teamScore[0]); h.right = String(s.teamScore[1]);
    h.pipsA = s.actors.filter((c) => c.team === 0).map((c) => c.alive); h.pipsB = s.actors.filter((c) => c.team === 1).map((c) => c.alive);
    if (b.planted) { h.clock = fmt(b.timer); h.markers.push({ pos: new THREE.Vector3(b.p[0], b.p[1] + 0.6, b.p[2]), label: 'BOMB' }); h.sub = 'BOMB PLANTED'; }
    else for (const site of sites) h.markers.push({ pos: site.center.clone().setY(site.min.y + 1.4), label: site.name });
    const by = s.actors.find((a) => a.id === b.by);
    if (by && b.progress > 0 && (by.id === me.id || by.team === me.team || b.action === 'plant')) h.progress = { label: (by.id === me.id ? '' : by.name + ' ') + (b.action === 'plant' ? 'PLANTING' : 'DEFUSING'), value: b.progress };
    if (s.phase === 'prep') h.sub = s.phaseT > 5.5 ? (me.team === s.attackTeam ? `DEFENDERS ARE FORTIFYING · ${Math.ceil(s.phaseT)}` : `SETUP PHASE · BARRICADE THE SITE · ${Math.ceil(s.phaseT)}`) : `GET READY · ${Math.ceil(s.phaseT)}`;
  }
  return h;
}
/** What the interact key would do for this player right now. */
export function actionFor(s: MatchState, me: ActorState, sites: Site[]): 'plant' | 'defuse' | null {
  if (s.mode !== 'bomb' || !me.alive || (s.phase !== 'live' && s.phase !== 'planted')) return null;
  const b = s.bomb;
  if (!b.planted && me.team === s.attackTeam) { for (const t of sites) if (me.x > t.min.x && me.x < t.max.x && me.z > t.min.z && me.z < t.max.z && Math.abs(me.y - t.min.y) < 1.2) return 'plant'; }
  if (b.planted && me.team !== s.attackTeam && Math.hypot(me.x - b.p[0], me.z - b.p[2]) < 1.8 && Math.abs(me.y - b.p[1]) < 1.5) return 'defuse';
  return null;
}
export function bannerText(e: Extract<Ev, { t: 'banner' }>, s: MatchState, me: ActorState): { title: string; sub: string; ms: number; good: boolean } | null {
  if (e.k === 'round') { const atk = e.b === me.team; return { title: `ROUND <b>${e.a}</b>`, sub: (s.teamScore[0] === s.wins - 1 || s.teamScore[1] === s.wins - 1 ? 'MATCH POINT  ·  ' : '') + (e.c === 'swap' ? 'SIDES SWAPPED  ·  ' : '') + (atk ? 'ATTACK  ·  PLANT THE BOMB AT A OR B' : 'DEFEND  ·  STOP THE BOMB BEING PLANTED'), ms: 4200, good: true }; }
  if (e.k === 'roundEnd') { const won = e.a === me.team; return { title: won ? 'ROUND <b>WON</b>' : 'ROUND <b>LOST</b>', sub: e.c ?? '', ms: 4500, good: won }; }
  if (e.k === 'planted') return { title: 'BOMB <b>PLANTED</b>', sub: '40 SECONDS', ms: 2500, good: s.attackTeam === me.team };
  return null;
}
export function resultFor(s: MatchState, me: ActorState) {
  const r = s.ended!; const ffa = isFfa(s), win = ffa ? r.ffaWinner === me.id : r.winTeam === me.team, draw = !ffa && r.winTeam < 0;
  return { title: draw ? 'DRAW' : win ? 'VICTORY' : 'DEFEAT', win, sub: r.sub, mvp: r.mvp, rows: r.rows.map((x) => ({ name: x.name, team: ffa ? (x.id === me.id ? 0 : 1) : x.team, k: x.k, d: x.d, a: x.a, score: x.score, me: x.id === me.id })) };
}
export type ResultView = ReturnType<typeof resultFor>;
export { TEAM_NAMES };
