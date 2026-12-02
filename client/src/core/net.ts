import { WS_PATH, type ClientMsg, type ServerMsg } from '../../../shared/protocol';

/** Connection to the game server (same address as the page, so it works on https as wss). */
export class Net {
  private ws: WebSocket | null = null; private pingId = 0; private sent = new Map<number, number>();
  ping = 0; online = 0;
  onStatus: (ok: boolean) => void = () => {};
  connect() {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${WS_PATH}`;
    let ws: WebSocket;
    try { ws = this.ws = new WebSocket(url); } catch { this.retry(); return; }
    ws.onopen = () => this.sendPing();
    ws.onmessage = (e) => {
      let m: ServerMsg; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'pong') { const t = this.sent.get(m.id); if (t) { this.ping = Math.round(performance.now() - t); this.sent.delete(m.id); } this.online = m.online; this.onStatus(true); }
      else if (m.t === 'hello') { this.online = m.online; }
    };
    ws.onclose = () => { this.onStatus(false); this.retry(); };
    ws.onerror = () => { /* onclose follows */ };
  }
  private retry() { this.ws = null; setTimeout(() => this.connect(), 4000); }
  private send(m: ClientMsg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  private sendPing() {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const id = ++this.pingId; this.sent.clear(); this.sent.set(id, performance.now()); this.send({ t: 'ping', id });
    setTimeout(() => this.sendPing(), 5000);
  }
}
