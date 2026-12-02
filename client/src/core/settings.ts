// Player settings, saved in the browser (localStorage).
export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'leanLeft' | 'leanRight' | 'reload' | 'walk' | 'sprint'
  | 'crouch' | 'jump' | 'flashlight' | 'fire' | 'ads';

export interface Settings {
  sensitivity: number;      // 1..20
  adsSensitivity: number;   // multiplier 0.2..1.5
  fov: number;              // 60..110
  master: number; sfx: number; music: number; // 0..1
  quality: Quality;
  qualityAuto: boolean;
  leanMode: 'hold' | 'toggle';
  showFps: boolean;
  binds: Record<Action, string>;
}

export const DEFAULT_BINDS: Record<Action, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', leanLeft: 'KeyQ', leanRight: 'KeyE',
  reload: 'KeyR', walk: 'ShiftLeft', sprint: 'ControlLeft', crouch: 'KeyC', jump: 'Space',
  flashlight: 'KeyF', fire: 'Mouse0', ads: 'Mouse2',
};

const DEFAULTS: Settings = {
  sensitivity: 6, adsSensitivity: 0.75, fov: 80, master: 0.8, sfx: 1, music: 0.6,
  quality: 'medium', qualityAuto: true, leanMode: 'hold', showFps: false, binds: { ...DEFAULT_BINDS },
};
const KEY = 'lewis-siege:settings:v1';

function load(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULTS, ...raw, binds: { ...DEFAULT_BINDS, ...(raw.binds || {}) } };
  } catch { return { ...DEFAULTS, binds: { ...DEFAULT_BINDS } }; }
}

export const settings: Settings = load();
const listeners = new Set<() => void>();
export function saveSettings() {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
  listeners.forEach((f) => f());
}
export function onSettingsChanged(f: () => void) { listeners.add(f); }

/** Simple local storage helper for other saved data (best times etc.). */
export const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem('lewis-siege:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem('lewis-siege:' + k, JSON.stringify(v)); } catch { /* ignore */ } },
};
