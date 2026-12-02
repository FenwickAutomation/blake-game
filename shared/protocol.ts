// Shared between client and server. Network message shapes live here.
export const GAME_VERSION = '0.2.0';
export const WS_PATH = '/ws';

export type ClientMsg =
  | { t: 'ping'; id: number };

export type ServerMsg =
  | { t: 'hello'; version: string; online: number }
  | { t: 'pong'; id: number; online: number };
