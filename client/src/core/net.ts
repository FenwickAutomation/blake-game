import { WS_PATH, type ClientMsg, type LobbyState, type ServerMsg, type YouState } from '../../../shared/protocol';
import type { Ev, MatchState } from '../../../shared/sim/events';

type StartMsg = Extract<ServerMsg, { t: 'start' }>;
/** Connection to the game server (same address as the page, so it works on https as wss). */
export class Net {
  private ws: WebSocket | null = null; private pingId = 0; private sent = new Map<number, number>();
  ping = 0; online = 0; connected = false;
  lobby: LobbyState | null = null;
  /** Latest picture of the match from the server, and everything that has happened since we last looked. */
  snap: { s: MatchState; you: YouState } | null = null; evs: Ev[] = [];
  onStatus: (ok: boolean) => void = () => {};
  onLobby: () => void = () => {}; onError: (msg: string) => void = () => {};
  onChat: (from: string, team: number, text: string) => void = () => {};
  onStart: (m: StartMsg) => void = () => {}; onEnd: () => void = () => {}; onDrop: () => void = () => {};
  connect() {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
    let ws: WebSocket;
    try { ws = this.ws = new WebSocket(url); } catch { this.retry(); return; }
    ws.onopen = () => { this.connected = true; this.sendPing(); };
    ws.onmessage = (e) => {
      let m: ServerMsg; try { m = JSON.parse(e.data); } catch { return; }
      switch (m.t) {
        case 'pong': { const t = this.sent.get(m.id); if (t) { this.ping = Math.round(performance.now() - t); this.sent.delete(m.id); } this.online = m.online; this.onStatus(true); break; }
        case 'hello': this.online = m.online; break;
        case 'lobby': this.lobby = m.lobby; this.onLobby(); break;
        case 'error': this.onError(m.msg); break;
        case 'start': this.snap = null; this.evs = []; this.onStart(m); break;
        case 'snap': this.snap = { s: m.s, you: m.you }; if (m.ev.length) { for (const x of m.ev) this.evs.push(x); if (this.evs.length > 4000) this.evs.splice(0, this.evs.length - 4000); } break;
        case 'chat': this.onChat(m.from, m.team, m.text); break;
        case 'end': this.onEnd(); break;
      }
    };
    ws.onclose = () => { const was = this.connected; this.connected = false; this.onStatus(false); if (this.lobby) { this.lobby = null; this.onLobby(); } if (was) this.onDrop(); this.retry(); };
    ws.onerror = () => { /* onclose follows */ };
  }
  private retry() { this.ws = null; setTimeout(() => this.connect(), 4000); }
  send(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  private sendPing() {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const id = ++this.pingId; this.sent.clear(); this.sent.set(id, performance.now()); this.send({ t: 'ping', id });
    setTimeout(() => this.sendPing(), 3000);
  }
}
