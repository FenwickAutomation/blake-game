// Operators: who you play as. Each has a look, an armour class and a set of gadgets, plus one small perk.
import type { NadeKind } from './sim/events';
export type Perk = 'none' | 'regen' | 'quiet' | 'ammo' | 'fastplant' | 'steady';
export interface OperatorDef {
  id: string; name: string; side: 'atk' | 'def'; role: string; blurb: string; perkText: string; perk: Perk;
  armour: number; speed: number; gadgets: Partial<Record<NadeKind, number>>;
  /** Colours and kit used by the 3D model. */
  look: { cloth: number; vest: number; helmet: number; gear: number; nvg: boolean; pack: boolean; visor: boolean };
}
export const OPERATORS: Record<string, OperatorDef> = {
  havoc:    { id: 'havoc', name: 'HAVOC', side: 'atk', role: 'Breacher', blurb: 'Opens the way. Carries the most breaching charges.', perkText: 'Plants and defuses 30% faster.', perk: 'fastplant', armour: 120, speed: 0.96, gadgets: { breach: 3, frag: 1 }, look: { cloth: 0x2c3644, vest: 0x191d23, helmet: 0x1f242b, gear: 0x3a4250, nvg: false, pack: true, visor: true } },
  swift:    { id: 'swift', name: 'SWIFT', side: 'atk', role: 'Point man', blurb: 'First through the door. Fast, light and loaded with flashbangs.', perkText: 'Moves 6% faster with lighter armour.', perk: 'none', armour: 70, speed: 1.06, gadgets: { flash: 3, smoke: 1 }, look: { cloth: 0x343b33, vest: 0x20241f, helmet: 0x2a2f29, gear: 0x1a1c1a, nvg: true, pack: false, visor: false } },
  cinder:   { id: 'cinder', name: 'CINDER', side: 'atk', role: 'Grenadier', blurb: 'Clears rooms the loud way.', perkText: 'Carries extra frag grenades.', perk: 'none', armour: 100, speed: 1, gadgets: { frag: 3, flash: 1 }, look: { cloth: 0x3d3a36, vest: 0x26221e, helmet: 0x1c1a18, gear: 0x4a3526, nvg: false, pack: true, visor: false } },
  patch:    { id: 'patch', name: 'PATCH', side: 'atk', role: 'Field medic', blurb: 'Keeps going when others drop. Covers the team with smoke.', perkText: 'Slowly recovers health up to 60.', perk: 'regen', armour: 100, speed: 1, gadgets: { smoke: 2, flash: 2 }, look: { cloth: 0x2f3b45, vest: 0x1d2227, helmet: 0x2b3238, gear: 0x7a2420, nvg: false, pack: true, visor: true } },
  bulwark:  { id: 'bulwark', name: 'BULWARK', side: 'def', role: 'Anchor', blurb: 'Holds the site to the last second in the heaviest armour.', perkText: 'Heavy armour, slower on the move.', perk: 'none', armour: 140, speed: 0.94, gadgets: { frag: 1, smoke: 1 }, look: { cloth: 0x6f6148, vest: 0x3a3a2c, helmet: 0x4b4737, gear: 0x2a2a22, nvg: false, pack: true, visor: true } },
  shade:    { id: 'shade', name: 'SHADE', side: 'def', role: 'Roamer', blurb: 'Hunts attackers away from the site.', perkText: 'Footsteps are much quieter.', perk: 'quiet', armour: 70, speed: 1.06, gadgets: { flash: 2, frag: 1 }, look: { cloth: 0x4a4436, vest: 0x24221c, helmet: 0x1c1b17, gear: 0x15140f, nvg: true, pack: false, visor: false } },
  keeper:   { id: 'keeper', name: 'KEEPER', side: 'def', role: 'Warden', blurb: 'Locks rooms down with smoke and flashbangs.', perkText: 'Steadier aim: 15% less recoil.', perk: 'steady', armour: 100, speed: 1, gadgets: { flash: 2, smoke: 2 }, look: { cloth: 0x645a48, vest: 0x44402f, helmet: 0x5a5540, gear: 0x30301f, nvg: false, pack: false, visor: true } },
  ironside: { id: 'ironside', name: 'IRONSIDE', side: 'def', role: 'Sentinel', blurb: 'Brings the ammunition for a long fight.', perkText: 'Carries 50% more reserve ammo.', perk: 'ammo', armour: 120, speed: 0.97, gadgets: { frag: 2, breach: 1 }, look: { cloth: 0x77664a, vest: 0x2e2c24, helmet: 0x3d3a2c, gear: 0x55482e, nvg: false, pack: true, visor: false } },
};
export const ATTACKERS = Object.values(OPERATORS).filter((o) => o.side === 'atk');
export const DEFENDERS = Object.values(OPERATORS).filter((o) => o.side === 'def');
export const opFor = (id: string | undefined, side: 'atk' | 'def') => (id && OPERATORS[id]?.side === side ? OPERATORS[id] : side === 'atk' ? OPERATORS.cinder : OPERATORS.bulwark);
