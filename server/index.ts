// LEWIS SIEGE server: serves the built game and hosts the multiplayer WebSocket.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { GAME_VERSION, WS_PATH, type ClientMsg, type ServerMsg } from '../shared/protocol';
import { Lobby } from './rooms';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const here = path.dirname(fileURLToPath(import.meta.url));
// Works both from dist/server (production) and server/ (dev with tsx).
const CLIENT_DIR = [path.resolve(here, '../client'), path.resolve(here, '../dist/client')]
  .find((p) => fs.existsSync(path.join(p, 'index.html'))) ?? path.resolve(here, '../client');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.ktx2': 'image/ktx2',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
};
const startedAt = Date.now();
let wss: WebSocketServer;

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ ok: true, version: GAME_VERSION, uptime: Math.round((Date.now() - startedAt) / 1000), players: wss?.clients.size ?? 0, rooms: lobby?.rooms.size ?? 0 }));
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  let rel: string;
  try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); res.end(); return; }
  let file = path.normalize(path.join(CLIENT_DIR, rel));
  if (!file.startsWith(CLIENT_DIR)) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (err || st.isDirectory()) {
      // Unknown path without a file extension -> the game page. Missing files -> 404.
      if (path.extname(rel) && rel !== '/') { res.writeHead(404); res.end('Not found'); return; }
      file = path.join(CLIENT_DIR, 'index.html');
    }
    const ext = path.extname(file).toLowerCase();
    const hashed = /[\\/](assets|tex|hdri|models)[\\/]/.test(file);
    res.writeHead(200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-cache' : hashed ? 'public, max-age=604800' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).on('error', () => res.end()).pipe(res);
  });
});

wss = new WebSocketServer({ server, path: WS_PATH, maxPayload: 64 * 1024, perMessageDeflate: true });
const send = (ws: WebSocket, m: ServerMsg) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

const lobby = new Lobby();
wss.on('connection', (ws) => {
  send(ws, { t: 'hello', version: GAME_VERSION, online: wss.clients.size });
  let ping = 0, sent = 0, pid = 0;
  // measure each player's ping from the server side too (used for lag compensation)
  const timer = setInterval(() => { if (ws.readyState === WebSocket.OPEN) { sent = Date.now(); pid++; ws.ping(String(pid)); } }, 2000);
  ws.on('pong', () => { ping = Date.now() - sent; });
  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    if (msg.t === 'ping') { if (typeof msg.id === 'number') send(ws, { t: 'pong', id: msg.id, online: wss.clients.size }); return; }
    try { lobby.message(ws, msg, ping); } catch (e) { console.error('message error', e); }
  });
  ws.on('close', () => { clearInterval(timer); lobby.leave(ws); });
  ws.on('error', () => {});
});

server.listen(PORT, HOST, () => console.log(`LEWIS SIEGE server v${GAME_VERSION} listening on http://${HOST}:${PORT}`));
process.on('SIGTERM', () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
