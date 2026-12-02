// Weapon statistics, shared by client and server so both agree on damage and timing.
export interface WeaponDef {
  id: string; name: string; kind: 'rifle';
  rpm: number; auto: boolean; mag: number; reserve: number;
  damage: number; headMult: number; falloffStart: number; falloffEnd: number; minDamageMult: number;
  reloadTime: number; adsTime: number; adsZoom: number;
  hipSpread: number; adsSpread: number; moveSpread: number; // degrees
  /** Per-shot view kick in degrees [up, right]. The last entries repeat. */
  recoil: [number, number][];
}

export const WEAPONS: Record<string, WeaponDef> = {
  ar: {
    id: 'ar', name: 'MK-18 CARBINE', kind: 'rifle',
    rpm: 750, auto: true, mag: 30, reserve: 150,
    damage: 34, headMult: 2.5, falloffStart: 22, falloffEnd: 45, minDamageMult: 0.7,
    reloadTime: 2.35, adsTime: 0.2, adsZoom: 1.3,
    hipSpread: 1.9, adsSpread: 0.07, moveSpread: 1.6,
    recoil: [[1.25, 0.1], [0.95, -0.12], [0.9, 0.18], [0.85, 0.3], [0.8, 0.34], [0.72, 0.2], [0.66, -0.15], [0.62, -0.38], [0.6, -0.46],
      [0.58, -0.4], [0.56, -0.2], [0.55, 0.15], [0.55, 0.4], [0.55, 0.45], [0.54, 0.3], [0.54, -0.1], [0.54, -0.35], [0.54, -0.3], [0.54, 0.2], [0.54, 0.3]],
  },
};
