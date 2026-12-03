// Weapon statistics, shared by client and server so both agree on damage and timing.
export type WeaponClass = 'ar' | 'smg' | 'shotgun' | 'dmr' | 'lmg' | 'sniper' | 'pistol' | 'revolver' | 'mp';
export type OpticId = 'iron' | 'reddot' | 'holo' | 'x25' | 'x4';
export type LaserColor = 'red' | 'green' | 'purple' | 'blue' | 'orange' | 'white';

export interface WeaponDef {
  id: string; name: string; cls: WeaponClass; slot: 'primary' | 'secondary'; role: string; desc: string;
  rpm: number; action: 'auto' | 'semi' | 'pump' | 'bolt'; pellets: number; pelletSpread: number;
  mag: number; reserve: number; shellReload?: boolean;
  damage: number; headMult: number; falloffStart: number; falloffEnd: number; minDamageMult: number; penetration: number;
  reloadTime: number; adsTime: number; drawTime: number; moveSpeed: number;
  hipSpread: number; adsSpread: number; moveSpread: number; // degrees
  /** Per-shot view kick in degrees [up, right]. The last entries repeat. */
  recoil: [number, number][];
  optics: OpticId[]; suppressor: boolean; grip: boolean;
  /** Set on signature weapons: the operator who carries it. */
  sig?: string;
}
export interface Attachments { optic: OpticId; suppressor: boolean; grip: boolean; laser: boolean }
export interface Loadout { primary: string; secondary: string; att: Record<string, Attachments>; laserColor: LaserColor; /** chosen attacker and defender operators */ atk: string; def: string; skin: string; uniform: string; /** carry your operator's signature weapon in matches */ useSig: boolean }

export const OPTICS: Record<OpticId, { name: string; zoom: number }> = {
  iron: { name: 'Iron sights', zoom: 1.15 }, reddot: { name: 'Red dot', zoom: 1.3 }, holo: { name: 'Holographic', zoom: 1.3 },
  x25: { name: '2.5x scope', zoom: 2.5 }, x4: { name: '4x scope', zoom: 4 },
};
export const LASER_HEX: Record<LaserColor, number> = { red: 0xff2a2a, green: 0x36ff5a, purple: 0xb04cff, blue: 0x2f8bff, orange: 0xff8a1e, white: 0xf2f6ff };
/** Level needed to use each laser colour. */
export const LASER_LEVEL: Record<LaserColor, number> = { red: 1, green: 3, purple: 5, blue: 7, orange: 9, white: 12 };
/** Weapon finishes, unlocked by levelling up. Colours are for the body (polymer) and the metal parts. */
export interface SkinDef { id: string; name: string; level: number; body: number; metal: number; shine: number }
export const SKINS: Record<string, SkinDef> = {
  standard: { id: 'standard', name: 'Standard Black', level: 1, body: 0x17181a, metal: 0x24272b, shine: 0 },
  tan: { id: 'tan', name: 'Desert Tan', level: 2, body: 0x8a7558, metal: 0x5d5142, shine: 0 },
  olive: { id: 'olive', name: 'Olive Drab', level: 4, body: 0x474d3a, metal: 0x2e3228, shine: 0 },
  arctic: { id: 'arctic', name: 'Arctic', level: 6, body: 0xc9ccd0, metal: 0x8c9198, shine: 0.1 },
  crimson: { id: 'crimson', name: 'Crimson', level: 8, body: 0x6a1216, metal: 0x2a1a1c, shine: 0.15 },
  cobalt: { id: 'cobalt', name: 'Cobalt', level: 10, body: 0x1b2f52, metal: 0x1a2230, shine: 0.2 },
  gold: { id: 'gold', name: 'Gold Plated', level: 15, body: 0x1a1a1c, metal: 0xc79a2e, shine: 1 },
};
/** Uniform colours for your own sleeves. */
export const UNIFORMS: Record<string, { id: string; name: string; level: number; tint: number }> = {
  standard: { id: 'standard', name: 'Woodland', level: 1, tint: 0xffffff },
  black: { id: 'black', name: 'Night Ops', level: 5, tint: 0x3a3c42 },
  desert: { id: 'desert', name: 'Desert', level: 11, tint: 0xf0c890 },
  arctic: { id: 'arctic', name: 'Snow', level: 14, tint: 0xe8eef4 },
};

/** Builds a spray pattern: strong first kicks settling to a steady climb, with a side-to-side weave. */
function pattern(first: number, sustain: number, side: number, period: number, bias = 0, n = 24): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const up = sustain + (first - sustain) * Math.exp(-i / 3.5);
    const s = Math.sin((i / period) * Math.PI * 2 + 0.6) * side * Math.min(1, i / 3) + bias;
    out.push([+up.toFixed(3), +s.toFixed(3)]);
  }
  return out;
}
const ALL: OpticId[] = ['iron', 'reddot', 'holo', 'x25', 'x4'];
const base = { pellets: 1, pelletSpread: 0, headMult: 2.5, minDamageMult: 0.7, drawTime: 0.45, moveSpeed: 1, penetration: 1 };

export const WEAPONS: Record<string, WeaponDef> = {
  ar: { ...base, id: 'ar', name: 'MK-18 CARBINE', cls: 'ar', slot: 'primary', role: 'Assault rifle', desc: 'Balanced and reliable. Good at every range.',
    rpm: 750, action: 'auto', mag: 30, reserve: 150, damage: 34, falloffStart: 22, falloffEnd: 45, reloadTime: 2.35, adsTime: 0.2,
    hipSpread: 1.9, adsSpread: 0.07, moveSpread: 1.6, recoil: pattern(1.25, 0.54, 0.42, 11), optics: ALL, suppressor: true, grip: true },
  smg: { ...base, id: 'smg', name: 'VIPER-9 SMG', cls: 'smg', slot: 'primary', role: 'Submachine gun', desc: 'Very fast fire and easy to control. Weak at long range.',
    rpm: 920, action: 'auto', mag: 30, reserve: 180, damage: 24, falloffStart: 12, falloffEnd: 30, minDamageMult: 0.55, penetration: 0.6, reloadTime: 2.0, adsTime: 0.15, drawTime: 0.38, moveSpeed: 1.04,
    hipSpread: 1.5, adsSpread: 0.1, moveSpread: 1.1, recoil: pattern(0.8, 0.4, 0.34, 8), optics: ['iron', 'reddot', 'holo', 'x25'], suppressor: true, grip: true },
  shotgun: { ...base, id: 'shotgun', name: 'M870 BREACHER', cls: 'shotgun', slot: 'primary', role: 'Pump shotgun', desc: 'Devastating up close. Loads one shell at a time.',
    rpm: 72, action: 'pump', pellets: 8, pelletSpread: 2.7, mag: 6, reserve: 36, shellReload: true, damage: 15, headMult: 1.5, falloffStart: 7, falloffEnd: 18, minDamageMult: 0.25, penetration: 0.4,
    reloadTime: 0.55, adsTime: 0.24, hipSpread: 1.0, adsSpread: 0.5, moveSpread: 0.8, recoil: [[4.6, 0.5], [4.8, -0.6]], optics: ['iron', 'reddot', 'holo'], suppressor: false, grip: false },
  dmr: { ...base, id: 'dmr', name: 'SR-25 MARKSMAN', cls: 'dmr', slot: 'primary', role: 'Marksman rifle', desc: 'Hard-hitting single shots. Rewards careful aim.',
    rpm: 330, action: 'semi', mag: 15, reserve: 75, damage: 58, falloffStart: 40, falloffEnd: 80, minDamageMult: 0.85, penetration: 1.6, reloadTime: 2.7, adsTime: 0.27, moveSpeed: 0.97,
    hipSpread: 2.6, adsSpread: 0.03, moveSpread: 2.2, recoil: pattern(2.3, 1.9, 0.5, 5, 0.1), optics: ALL, suppressor: true, grip: true },
  lmg: { ...base, id: 'lmg', name: 'M249 HAMMER', cls: 'lmg', slot: 'primary', role: 'Light machine gun', desc: '100 rounds of suppressing fire. Heavy and slow to handle.',
    rpm: 720, action: 'auto', mag: 100, reserve: 200, damage: 38, falloffStart: 28, falloffEnd: 55, penetration: 1.4, reloadTime: 5.2, adsTime: 0.36, drawTime: 0.7, moveSpeed: 0.9,
    hipSpread: 2.8, adsSpread: 0.12, moveSpread: 2.4, recoil: pattern(1.0, 0.62, 0.6, 14), optics: ['iron', 'reddot', 'holo', 'x25'], suppressor: false, grip: true },
  sniper: { ...base, id: 'sniper', name: 'L96 LONGBOW', cls: 'sniper', slot: 'primary', role: 'Bolt-action sniper', desc: 'One shot, one kill. Slow bolt and very poor from the hip.',
    rpm: 46, action: 'bolt', mag: 5, reserve: 30, damage: 125, headMult: 3, falloffStart: 80, falloffEnd: 150, minDamageMult: 0.9, penetration: 2.2, reloadTime: 3.3, adsTime: 0.4, drawTime: 0.65, moveSpeed: 0.93,
    hipSpread: 5.5, adsSpread: 0.0, moveSpread: 3, recoil: [[5.5, 0.6], [5.5, -0.5]], optics: ['x4', 'x25', 'holo', 'reddot'], suppressor: true, grip: false },
  pistol: { ...base, id: 'pistol', name: 'P12 SERVICE', cls: 'pistol', slot: 'secondary', role: 'Pistol', desc: 'Dependable sidearm with a 15-round magazine.',
    rpm: 430, action: 'semi', mag: 15, reserve: 60, damage: 32, falloffStart: 14, falloffEnd: 32, minDamageMult: 0.6, penetration: 0.5, reloadTime: 1.6, adsTime: 0.13, drawTime: 0.3, moveSpeed: 1.06,
    hipSpread: 1.3, adsSpread: 0.12, moveSpread: 0.8, recoil: pattern(1.7, 1.4, 0.3, 4), optics: ['iron', 'reddot'], suppressor: true, grip: false },
  revolver: { ...base, id: 'revolver', name: 'R8 MAGNUM', cls: 'revolver', slot: 'secondary', role: 'Revolver', desc: 'Six heavy rounds. Huge kick, huge damage.',
    rpm: 170, action: 'semi', mag: 6, reserve: 30, damage: 72, falloffStart: 18, falloffEnd: 40, minDamageMult: 0.7, penetration: 1.2, reloadTime: 2.9, adsTime: 0.16, drawTime: 0.34, moveSpeed: 1.05,
    hipSpread: 1.5, adsSpread: 0.08, moveSpread: 1, recoil: [[5.2, 0.5], [5.4, -0.6]], optics: ['iron', 'reddot'], suppressor: false, grip: false },
  mp: { ...base, id: 'mp', name: 'MP-17 STINGER', cls: 'mp', slot: 'secondary', role: 'Machine pistol', desc: 'Empties its magazine in a second. Hard to hold on target.',
    rpm: 1100, action: 'auto', mag: 20, reserve: 100, damage: 22, falloffStart: 10, falloffEnd: 24, minDamageMult: 0.5, penetration: 0.5, reloadTime: 1.8, adsTime: 0.14, drawTime: 0.32, moveSpeed: 1.05,
    hipSpread: 1.8, adsSpread: 0.2, moveSpread: 1, recoil: pattern(1.5, 0.95, 0.75, 6), optics: ['iron', 'reddot'], suppressor: true, grip: false },
};
// Signature weapons: one per operator, each a tuned version of a standard weapon.
const sig = (from: string, op: string, id: string, name: string, role: string, desc: string, o: Partial<WeaponDef>) => { WEAPONS[id] = { ...WEAPONS[from], id, name, role, desc, sig: op, ...o }; };
sig('shotgun', 'havoc', 'sg_havoc', 'RAMROD-12', 'Breaching shotgun', 'HAVOC only. Eight shells and a tighter, harder-hitting spread.', { mag: 8, reserve: 40, pellets: 9, damage: 16, pelletSpread: 2.3, rpm: 84 });
sig('smg', 'swift', 'smg_swift', 'WASP-45', 'Sprint SMG', 'SWIFT only. The fastest-firing gun in the game, quick to raise.', { rpm: 1080, damage: 22, mag: 33, adsTime: 0.12, moveSpeed: 1.07 });
sig('ar', 'cinder', 'ar_cinder', 'EMBER AK', 'Heavy assault rifle', 'CINDER only. Slower fire, but every round hits harder.', { rpm: 640, damage: 41, penetration: 1.3, recoil: pattern(1.5, 0.66, 0.5, 10) });
sig('ar', 'patch', 'ar_patch', 'MERCY G36', 'Light assault rifle', 'PATCH only. Very little recoil and a 36-round magazine.', { rpm: 720, damage: 32, mag: 36, reserve: 180, recoil: pattern(0.95, 0.42, 0.3, 11) });
sig('lmg', 'bulwark', 'lmg_bulwark', 'BASTION PKP', 'Heavy machine gun', 'BULWARK only. 120 rounds that punch through cover.', { mag: 120, reserve: 240, damage: 42, rpm: 640, penetration: 1.7 });
sig('smg', 'shade', 'smg_shade', 'WHISPER SD', 'Silenced SMG', 'SHADE only. Hits harder than other SMGs and stays accurate on the move.', { rpm: 800, damage: 28, moveSpread: 0.7, falloffStart: 16, falloffEnd: 34 });
sig('dmr', 'keeper', 'dmr_keeper', 'WARDEN M14', 'Battle rifle', 'KEEPER only. A 20-round marksman rifle that fires faster.', { rpm: 400, mag: 20, reserve: 100, damage: 54 });
sig('ar', 'ironside', 'ar_ironside', 'ANVIL SCAR', 'Battle rifle', 'IRONSIDE only. Slow, heavy rounds that drop targets in three hits.', { rpm: 580, damage: 46, mag: 25, reserve: 175, penetration: 1.5, recoil: pattern(1.6, 0.72, 0.45, 9) });
export const PRIMARIES = Object.values(WEAPONS).filter((w) => w.slot === 'primary' && !w.sig);
export const SECONDARIES = Object.values(WEAPONS).filter((w) => w.slot === 'secondary');

export function defaultAttachments(w: WeaponDef): Attachments {
  return { optic: w.cls === 'sniper' ? 'x4' : w.slot === 'secondary' || w.cls === 'shotgun' ? 'iron' : 'reddot', suppressor: false, grip: w.grip && w.cls === 'ar', laser: false };
}
export function defaultLoadout(): Loadout {
  const att: Record<string, Attachments> = {};
  for (const w of Object.values(WEAPONS)) att[w.id] = defaultAttachments(w);
  return { primary: 'ar', secondary: 'pistol', att, laserColor: 'red', atk: 'cinder', def: 'bulwark', skin: 'standard', uniform: 'standard', useSig: true };
}
/** Make sure a saved loadout only contains things that exist. */
export function sanitizeLoadout(raw: Partial<Loadout> | null | undefined): Loadout {
  const d = defaultLoadout(); if (!raw) return d;
  if (raw.primary && WEAPONS[raw.primary]?.slot === 'primary' && !WEAPONS[raw.primary].sig) d.primary = raw.primary; if (raw.useSig === false) d.useSig = false;
  if (raw.secondary && WEAPONS[raw.secondary]?.slot === 'secondary') d.secondary = raw.secondary;
  if (raw.laserColor && LASER_HEX[raw.laserColor]) d.laserColor = raw.laserColor;
  if (typeof raw.atk === 'string') d.atk = raw.atk; if (typeof raw.def === 'string') d.def = raw.def; if (typeof raw.skin === 'string' && SKINS[raw.skin]) d.skin = raw.skin; if (typeof raw.uniform === 'string' && UNIFORMS[raw.uniform]) d.uniform = raw.uniform;
  for (const w of Object.values(WEAPONS)) {
    const a = raw.att?.[w.id]; if (!a) continue;
    d.att[w.id] = { optic: w.optics.includes(a.optic) ? a.optic : d.att[w.id].optic, suppressor: !!a.suppressor && w.suppressor, grip: !!a.grip && w.grip, laser: !!a.laser };
  }
  return d;
}
/** 0..1 bars for the loadout screen. */
export function statBars(w: WeaponDef) {
  const perShot = w.damage * w.pellets;
  return {
    Damage: Math.min(1, perShot / 125), 'Fire rate': Math.min(1, w.rpm / 1100), Range: Math.min(1, w.falloffEnd / 150),
    Control: Math.max(0.08, 1 - (w.recoil[Math.min(6, w.recoil.length - 1)][0] * Math.min(w.rpm, 900)) / 1500),
    Handling: Math.max(0.08, 1 - (w.adsTime - 0.1) / 0.36), Capacity: Math.min(1, Math.sqrt(w.mag / 100)),
  };
}
