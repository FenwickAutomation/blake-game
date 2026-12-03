// Multiplayer rooms: a lobby with a 4-digit code, and the match itself running on the server.
// The server owns the truth: it works out every hit, all health, kills, rounds and the bomb.
import * as THREE from 'three';
import type { WebSocket } from 'ws';
import { MAPS } from '../shared/maps';
import { SimWorld } from '../shared/sim/world';
import { Match, type Human, type HumanBody } from '../shared/sim/match';
import { WEAPONS } from '../shared/weapons';
import { DIFFS, type MatchConfig } from '../shared/sim/types';
import { TICK_HZ, SNAP_HZ, type ClientMsg, type LobbyState, type ServerMsg } from '../shared/protocol';
import type { V3 } from '../shared/sim/events';

const V = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);
const num = (v: unknown, lo: number, hi: number, d = 0) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const vec = (a: unknown): a is V3 => Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === 'number' && isFinite(x) && Math.abs(x) < 1e4);
const MAX_SPEED = 9.4;

/** A connected player's body as the server sees it. Movement comes from the player but is checked here. */
class ServerBody implements HumanBody {
  pos = new THREE.Vector3(); eye = new THREE.Vector3(); height = 1.8; health = 0; armour = 100; crouch = 0; lean = 0; yaw = 0; pitch = 0; speed2d = 0;
  epoch = 0; corr: V3 | null = null; lastIn = 0;
  spawn(p: THREE.Vector3, yaw: number) { this.pos.copy(p); this.yaw = yaw; this.pitch = 0; this.health = 100; this.crouch = 0; this.lean = 0; this.speed2d = 0; this.epoch++; this.setEye(); }
  setEye() { this.height = 1.8 - this.crouch * 0.58; this.eye.set(this.pos.x, this.pos.y + this.height - 0.13, this.pos.z); }
  takeDamage(amount: number, _from: THREE.Vector3 | null, ignoreArmour = false) {
    if (this.health <= 0) return;
    if (!ignoreArmour && this.armour > 0) { const soak = Math.min(this.armour, amount * 0.45); this.armour -= soak; amount -= soak; }
    this.health = Math.max(0, this.health - amount);
  }
}
interface Client { ws: WebSocket; id: number; name: string; team: number; ready: boolean; body: ServerBody; human: Human | null; atk?: string; def?: string; ping: number; loaded: boolean; lastShot: number; lastNade: number; lastMsg: number; lastChat: number }

const DEFAULT_CFG: MatchConfig = { mode: 'bomb', difficulty: 'regular', teamSize: 3, map: 'house', bots: true, wins: 4 };
export function cleanCfg(c: Partial<MatchConfig> | undefined): MatchConfig {
  const mode = c && (c.mode === 'tdm' || c.mode === 'ffa' || c.mode === 'bomb') ? c.mode : DEFAULT_CFG.mode;
  return { mode, difficulty: c && DIFFS[c.difficulty!] ? c.difficulty! : 'regular', teamSize: Math.round(num(c?.teamSize, 1, 5, 3)), map: c && MAPS[c.map!] ? c.map! : 'house', bots: c?.bots !== false, wins: Math.round(num(c?.wins, 2, 6, 4)) };
}

export class Room {
  clients: Client[] = []; cfg: MatchConfig = { ...DEFAULT_CFG }; match: Match | null = null; world: SimWorld | null = null; hostId = -1;
  private tick = 0; private endT = 0; private waitUntil = 0; private history: { t: number; pos: Map<number, [number, number, number, number, number]> }[] = [];
  constructor(public code: string) {}
  get empty() { return this.clients.length === 0; }
  private send(c: Client, m: ServerMsg) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); }
  lobbyState(c: Client): LobbyState { return { code: this.code, you: c.id, cfg: this.cfg, state: this.match ? 'match' : 'lobby', players: this.clients.map((p) => ({ id: p.id, name: p.name, team: p.team, ready: p.ready, host: p.id === this.hostId, inGame: !!p.human, ping: p.ping })) }; }
  broadcastLobby() { for (const c of this.clients) this.send(c, { t: 'lobby', lobby: this.lobbyState(c) }); }

  add(ws: WebSocket, id: number, name: string, atk?: string, def?: string): Client | string {
    if (this.clients.length >= 10) return 'That lobby is full (10 players).';
    const count = [0, 0]; for (const p of this.clients) count[p.team]++;
    const c: Client = { ws, id, name, team: count[0] <= count[1] ? 0 : 1, ready: false, body: new ServerBody(), human: null, atk, def, ping: 0, loaded: false, lastShot: 0, lastNade: 0, lastMsg: Date.now(), lastChat: 0 };
    this.clients.push(c); if (this.hostId < 0) this.hostId = id;
    this.broadcastLobby();
    if (this.match && !this.match.ended) this.enter(c); // join a match already in progress
    return c;
  }
  remove(c: Client) {
    const i = this.clients.indexOf(c); if (i < 0) return; this.clients.splice(i, 1);
    if (c.human && this.match) this.match.leave(c.human.id);
    if (this.hostId === c.id) this.hostId = this.clients[0]?.id ?? -1;
    if (this.match && !this.clients.some((p) => p.human)) { this.match = null; this.world = null; } // nobody left playing
    this.broadcastLobby();
  }
  private startMatch() {
    const cfg = this.cfg; this.world = new SimWorld(MAPS[cfg.map]); this.history = []; this.endT = 0; this.waitUntil = Date.now() + 30000;
    for (const c of this.clients) { c.body = new ServerBody(); c.loaded = false; }
    this.match = new Match(cfg, this.world, this.clients.map((c) => ({ body: c.body, name: c.name, atk: c.atk, def: c.def, team: c.team })));
    this.clients.forEach((c, i) => { c.human = this.match!.humans[i]; });
    for (const c of this.clients) this.send(c, { t: 'start', cfg, you: c.human!.id, dyn: this.world.dynState() });
    this.broadcastLobby();
  }
  private enter(c: Client) {
    if (!this.match || !this.world) return;
    c.body = new ServerBody(); c.loaded = false; c.human = this.match.join({ body: c.body, name: c.name, atk: c.atk, def: c.def });
    c.team = c.human.team < 2 ? c.human.team : c.team;
    this.send(c, { t: 'start', cfg: this.cfg, you: c.human.id, dyn: this.world.dynState() }); this.broadcastLobby();
  }

  handle(c: Client, m: ClientMsg) {
    c.lastMsg = Date.now();
    const match = this.match, h = c.human;
    switch (m.t) {
      case 'chat': { const now = Date.now(), text = String(m.text ?? '').replace(/[<>&\n\r]/g, '').trim().slice(0, 90); if (!text || now - c.lastChat < 700) break; c.lastChat = now; for (const o of this.clients) this.send(o, { t: 'chat', from: c.name, team: c.human ? c.human.team : c.team, text }); break; }
      case 'ready': c.ready = !!m.ready; this.broadcastLobby(); break;
      case 'team': if (!match) { c.team = m.team === 1 ? 1 : 0; this.broadcastLobby(); } break;
      case 'ops': c.atk = String(m.atk).slice(0, 20); c.def = String(m.def).slice(0, 20); if (h) { h.atk = c.atk; h.def = c.def; } break;
      case 'cfg': if (c.id === this.hostId && !match) { this.cfg = cleanCfg(m.cfg); this.broadcastLobby(); } break;
      case 'start': if (c.id === this.hostId && !match && this.clients.every((p) => p.ready || p.id === this.hostId)) this.startMatch(); break;
      case 'loaded': c.loaded = true; break;
      case 'in': {
        if (!match || !h || !h.alive || m.e !== c.body.epoch || !vec(m.p)) break;
        const b = c.body, now = Date.now(), dt = Math.min(0.5, (now - (b.lastIn || now)) / 1000); b.lastIn = now;
        const to = V(m.p), dist = Math.hypot(to.x - b.pos.x, to.z - b.pos.z), dy = to.y - b.pos.y;
        // movement checks: not too fast, not through a wall, not flying
        let ok = dist <= MAX_SPEED * dt + 0.6 && dy < 1.6 * Math.max(dt, 0.1) + 0.9;
        if (ok && dist > 0.05) { const a = new THREE.Vector3(b.pos.x, b.pos.y + 1.0, b.pos.z), d = new THREE.Vector3(to.x - b.pos.x, 0, to.z - b.pos.z).normalize(); if (this.world!.rayStatic(a, d, dist)) ok = Math.abs(dy) > 0.25; } // stairs and vaults change height
        if (ok && !match.frozen) { b.speed2d = dt > 0 ? Math.min(MAX_SPEED, dist / Math.max(dt, 0.03)) : 0; b.pos.copy(to); } else if (!ok) b.corr = [b.pos.x, b.pos.y, b.pos.z];
        b.yaw = num(m.yaw, -1e3, 1e3); b.pitch = num(m.pitch, -1.6, 1.6); b.crouch = num(m.cr, 0, 1); b.lean = num(m.ln, -1, 1); b.setEye();
        if (typeof m.w === 'string' && WEAPONS[m.w]) h.weaponId = m.w; h.lightOn = !!m.l;
        if (b.speed2d > 0.5 && m.sp > 0) { /* footstep noise for bots */ const loud = num(m.sp, 0, 1.4); if (Math.random() < dt * 2.4) match.footstep(h, loud); }
        break;
      }
      case 'shoot': {
        const def = WEAPONS[m.w]; if (!match || !h || !h.alive || match.frozen || !def || !vec(m.o) || !vec(m.m) || !Array.isArray(m.dirs)) break;
        const now = Date.now(); if (now - c.lastShot < 60000 / def.rpm * 0.7) break; c.lastShot = now;
        const o = V(m.o); if (o.distanceTo(c.body.eye) > 1.6) o.copy(c.body.eye);
        const dirs = m.dirs.slice(0, def.pellets).filter(vec).map((d) => V(d).normalize()); if (!dirs.length) break;
        const mz = V(m.m); if (mz.distanceTo(o) > 2.5) mz.copy(o);
        this.rewind(c, () => match.shoot(h, o, dirs, def, mz, !!m.sup));
        break;
      }
      case 'melee': if (match && h && h.alive && !match.frozen && vec(m.o) && vec(m.d)) { const o = V(m.o); if (o.distanceTo(c.body.eye) > 1.6) o.copy(c.body.eye); match.melee(h, o, V(m.d).normalize()); } break;
      case 'act': if (match && h && (m.a === 'plant' || m.a === 'defuse')) match.interact(h, m.a); else if (match && h && m.a === 'barricade') match.barricade(h); break;
      case 'abil': if (match && h && h.alive && vec(m.o) && vec(m.d)) { const o = V(m.o); if (o.distanceTo(c.body.eye) > 1.6) o.copy(c.body.eye); match.ability(h, o, V(m.d).normalize()); } break;
      case 'door': if (match && h && h.alive && !match.frozen) match.useDoor(h); break;
      case 'nade': { const now = Date.now(); if (match && h && h.alive && vec(m.o) && vec(m.d) && now - c.lastNade > 500) { c.lastNade = now; const o = V(m.o); if (o.distanceTo(c.body.eye) > 1.6) o.copy(c.body.eye); match.throwNade(h, m.kind, o, V(m.d).normalize()); } break; }
      case 'mark': if (match && h && h.alive && vec(m.p)) match.ping(h, V(m.p), m.kind === 'enemy' ? 'enemy' : 'here'); break;
    }
  }
  /** Lag compensation: put everyone back where the shooter saw them, test the shot, then restore. */
  private rewind(c: Client, fn: () => void) {
    const match = this.match!, back = Math.min(350, c.ping / 2 + 1000 / SNAP_HZ + 70), want = Date.now() - back;
    let snap = this.history[0]; for (const s of this.history) { if (s.t <= want) snap = s; else break; }
    if (!snap) { fn(); return; }
    const saved: [THREE.Vector3, number, number, number][] = [];
    for (const o of match.all) { if (o === c.human) continue; const p = snap.pos.get(o.id); if (!p) continue; saved.push([o.pos, o.pos.x, o.pos.y, o.pos.z]); o.pos.set(p[0], p[1], p[2]); }
    try { fn(); } finally { for (const [v, x, y, z] of saved) v.set(x, y, z); }
  }
  update() {
    const match = this.match; if (!match) return;
    this.tick++;
    // give everyone a moment to finish loading the map before the first round begins
    const waiting = Date.now() < this.waitUntil && this.clients.some((c) => c.human && !c.loaded);
    if (!waiting) this.waitUntil = 0;
    try { if (!waiting) match.update(1 / TICK_HZ); } catch (e) { console.error('match error', e); this.match = null; for (const c of this.clients) { c.human = null; this.send(c, { t: 'end' }); } this.broadcastLobby(); return; }
    const pos = new Map<number, [number, number, number, number, number]>(); for (const o of match.all) pos.set(o.id, [o.pos.x, o.pos.y, o.pos.z, o.yaw, o.crouch]);
    this.history.push({ t: Date.now(), pos }); if (this.history.length > 20) this.history.shift();
    for (const c of this.clients) if (c.human) c.human.ping = c.ping;
    if (this.tick % Math.round(TICK_HZ / SNAP_HZ) === 0) {
      const s = match.state(), r2 = (v: number) => Math.round(v * 100) / 100;
      for (const a of s.actors) { a.x = r2(a.x); a.y = r2(a.y); a.z = r2(a.z); a.yaw = r2(a.yaw); a.pitch = r2(a.pitch); a.crouch = r2(a.crouch); a.lean = r2(a.lean); a.speed = r2(a.speed); a.alert = r2(a.alert); a.hp = Math.ceil(a.hp); a.armour = Math.ceil(a.armour); }
      s.time = r2(s.time); s.clock = r2(s.clock); s.phaseT = r2(s.phaseT); s.bomb.timer = r2(s.bomb.timer); s.bomb.progress = r2(s.bomb.progress);
      const ev = match.out; match.out = [];
      for (const c of this.clients) { if (!c.human) continue; const b = c.body; this.send(c, { t: 'snap', s, ev, you: { hp: Math.ceil(b.health), armour: Math.ceil(b.armour), gadgets: c.human.gadgets, corr: b.corr, epoch: b.epoch } }); b.corr = null; }
    }
    if (match.ended) { this.endT += 1 / TICK_HZ; if (this.endT > 12) { this.match = null; this.world = null; for (const c of this.clients) { c.human = null; c.ready = false; this.send(c, { t: 'end' }); } this.broadcastLobby(); } }
  }
}

export class Lobby {
  rooms = new Map<string, Room>(); private where = new Map<WebSocket, { room: Room; client: Client }>(); private nextId = 1;
  constructor() { setInterval(() => { for (const [code, r] of this.rooms) { r.update(); if (r.empty) this.rooms.delete(code); } }, 1000 / TICK_HZ); }
  get players() { return this.where.size; }
  message(ws: WebSocket, m: ClientMsg, ping: number) {
    const at = this.where.get(ws);
    if (m.t === 'join') {
      if (at) this.leave(ws);
      let code = String(m.code ?? '').replace(/\D/g, '').slice(0, 4);
      if (m.how === 'random') { const open = [...this.rooms.values()].filter((r) => r.clients.length < 10).sort((a, b) => b.clients.length - a.clients.length)[0]; code = open ? open.code : ''; }
      if (m.how === 'create' || (m.how === 'random' && !code)) { do code = String(1000 + Math.floor(Math.random() * 9000)); while (this.rooms.has(code)); }
      else if (!m.how && code.length === 4 && !this.rooms.has(code)) { ws.send(JSON.stringify({ t: 'error', msg: `No lobby with the code ${code}. Check the number and try again.` })); return; }
      if (code.length !== 4) { ws.send(JSON.stringify({ t: 'error', msg: 'Lobby codes are 4 digits.' })); return; }
      const name = String(m.name ?? '').replace(/[^\w \-]/g, '').trim().slice(0, 14).toUpperCase() || 'PLAYER';
      let room = this.rooms.get(code); if (!room) { room = new Room(code); this.rooms.set(code, room); }
      const c = room.add(ws, this.nextId++, name, m.atk, m.def);
      if (typeof c === 'string') { ws.send(JSON.stringify({ t: 'error', msg: c })); return; }
      this.where.set(ws, { room, client: c }); room.broadcastLobby(); return;
    }
    if (!at) return;
    at.client.ping = ping;
    if (m.t === 'leave') { this.leave(ws); ws.send(JSON.stringify({ t: 'lobby', lobby: null })); return; }
    at.room.handle(at.client, m);
  }
  leave(ws: WebSocket) { const at = this.where.get(ws); if (!at) return; at.room.remove(at.client); this.where.delete(ws); if (at.room.empty) this.rooms.delete(at.room.code); }
}
