// Player settings, saved in the browser (localStorage).
import { sanitizeLoadout, type Loadout } from '../../../shared/weapons';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Level4 = 'off' | 'low' | 'medium' | 'high';
export const ACTIONS = {
  forward: 'Move forward', back: 'Move back', left: 'Strafe left', right: 'Strafe right',
  leanLeft: 'Lean left', leanRight: 'Lean right', jump: 'Jump / vault', crouch: 'Crouch', sprint: 'Sprint', walk: 'Walk quietly',
  fire: 'Fire', ads: 'Aim down sights', reload: 'Reload', primary: 'Primary weapon', secondary: 'Secondary weapon', swap: 'Swap weapon',
  melee: 'Melee / kick door', inspect: 'Inspect weapon', interact: 'Use door · plant · defuse', grenade: 'Throw gadget', gadget: 'Next gadget', ability: 'Operator ability', barricade: 'Barricade door (hold)', ping: 'Ping for team', chat: 'Text chat (online)', flashlight: 'Flashlight', laser: 'Laser sight', scoreboard: 'Scoreboard',
} as const;
export type Action = keyof typeof ACTIONS;

export interface GfxOptions { renderScale: number; shadows: Level4; ao: Level4; bloom: boolean; aa: boolean; dof: boolean; motionBlur: boolean; textures: 'low' | 'high'; flashShadow: boolean }
export const PRESETS: Record<Quality, GfxOptions> = {
  low:    { renderScale: 0.8, shadows: 'low',    ao: 'off',    bloom: false, aa: false, dof: false, motionBlur: false, textures: 'low',  flashShadow: false },
  medium: { renderScale: 1.0, shadows: 'medium', ao: 'low',    bloom: true,  aa: true,  dof: false, motionBlur: false, textures: 'high', flashShadow: false },
  high:   { renderScale: 1.0, shadows: 'medium', ao: 'medium', bloom: true,  aa: true,  dof: true,  motionBlur: false, textures: 'high', flashShadow: true },
  ultra:  { renderScale: 1.0, shadows: 'high',   ao: 'high',   bloom: true,  aa: true,  dof: true,  motionBlur: false, textures: 'high', flashShadow: true },
};
export type CrosshairStyle = 'cross' | 'dot' | 'circle' | 'tee' | 'none';
export type Colourblind = 'off' | 'protan' | 'deutan' | 'tritan';

export interface Settings {
  sensitivity: number; adsSensitivity: number; invertY: boolean; fov: number;
  master: number; sfx: number; music: number; voice: number;
  quality: Quality | 'custom'; qualityAuto: boolean; gfx: GfxOptions;
  leanMode: 'hold' | 'toggle'; crouchMode: 'toggle' | 'hold'; adsMode: 'hold' | 'toggle'; showFps: boolean; autoPerf: boolean;
  crosshair: CrosshairStyle; crosshairColor: string; colourblind: Colourblind;
  binds: Record<Action, string>;
}
export const DEFAULT_BINDS: Record<Action, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', leanLeft: 'KeyQ', leanRight: 'KeyE', jump: 'Space', crouch: 'KeyC',
  sprint: 'ControlLeft', walk: 'ShiftLeft', fire: 'Mouse0', ads: 'Mouse2', reload: 'KeyR', primary: 'Digit1', secondary: 'Digit2', swap: 'WheelDown',
  melee: 'KeyV', inspect: 'KeyT', interact: 'KeyF', grenade: 'KeyG', gadget: 'Digit3', ability: 'KeyX', barricade: 'KeyB', ping: 'Mouse1', chat: 'Enter', flashlight: 'KeyF', laser: 'KeyL', scoreboard: 'Tab',
};
export const CROSSHAIR_COLORS: Record<string, string> = { White: '#ffffff', Green: '#35ff6b', Cyan: '#3df0ff', Yellow: '#ffe14a', Magenta: '#ff4adf', Red: '#ff4a4a' };

const DEFAULTS: Settings = {
  sensitivity: 6, adsSensitivity: 0.75, invertY: false, fov: 80, master: 0.8, sfx: 1, music: 0.6, voice: 0.8,
  quality: 'medium', qualityAuto: true, gfx: { ...PRESETS.medium }, leanMode: 'hold', crouchMode: 'toggle', adsMode: 'hold', showFps: false, autoPerf: true,
  crosshair: 'cross', crosshairColor: '#ffffff', colourblind: 'off', binds: { ...DEFAULT_BINDS },
};
const KEY = 'lewis-siege:settings:v1';
function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    const q: Quality = PRESETS[raw.quality as Quality] ? raw.quality : 'medium';
    return { ...DEFAULTS, ...raw, gfx: { ...PRESETS[q], ...(raw.quality === 'custom' ? raw.gfx : {}) }, binds: { ...DEFAULT_BINDS, ...(raw.binds || {}) } };
  } catch { return { ...DEFAULTS, gfx: { ...PRESETS.medium }, binds: { ...DEFAULT_BINDS } }; }
}
export const settings: Settings = load();
const listeners = new Set<() => void>();
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ } listeners.forEach((f) => f()); }
export function onSettingsChanged(f: () => void) { listeners.add(f); }
export function applyPreset(q: Quality) { settings.quality = q; settings.gfx = { ...PRESETS[q] }; }

/** Simple local storage helper for other saved data (best times, loadout). */
export const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('lewis-siege:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('lewis-siege:' + k, JSON.stringify(v)); } catch { /* ignore */ } },
};
export const loadout: Loadout = sanitizeLoadout(store.get<Loadout | null>('loadout', null));
export function saveLoadout() { store.set('loadout', loadout); }

/** Friendly name for a key or mouse button code. */
export function keyName(code: string): string {
  const map: Record<string, string> = { Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', WheelUp: 'Wheel up', WheelDown: 'Wheel down', Space: 'Space', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', AltLeft: 'Alt', AltRight: 'Right Alt', Escape: 'Esc', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Backquote: '`', CapsLock: 'Caps' };
  return map[code] ?? code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}
