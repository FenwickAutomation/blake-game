import * as THREE from 'three';
import type { Assets } from '../core/assets';
import type { Surface } from '../core/audio';

export interface MatDef { tex: string; surf: Surface; scale: number; color?: number; rough?: number; metal?: number; normal?: number }

/** Every surface material in the game. `scale` = metres covered by one texture tile. */
export const MATS = {
  asphalt:        { tex: 'asphalt_02', surf: 'asphalt', scale: 3.2, color: 0xb9bcc0 },
  concreteFloor:  { tex: 'concrete_floor_worn_001', surf: 'concrete', scale: 3 },
  concreteWall:   { tex: 'concrete_wall_008', surf: 'concrete', scale: 3, color: 0xc9c7c2 },
  paintedWhite:   { tex: 'painted_concrete', surf: 'concrete', scale: 2.6, color: 0xd8d6cf },
  paintedBlue:    { tex: 'concrete_wall_008', surf: 'concrete', scale: 3, color: 0x8fa6ba },
  plywood:        { tex: 'plywood', surf: 'wood', scale: 2.2 },
  plywoodDark:    { tex: 'plywood', surf: 'wood', scale: 2.2, color: 0xb3a48f },
  planks:         { tex: 'brown_planks_05', surf: 'wood', scale: 2 },
  corrugated:     { tex: 'corrugated_iron_02', surf: 'metal', scale: 2.4 },
  metalPlate:     { tex: 'metal_plate', surf: 'metal', scale: 1.6, color: 0x9a9da0 },
  steelDark:      { tex: 'metal_plate', surf: 'metal', scale: 1.6, color: 0x2e3236 },
  hazard:         { tex: 'metal_plate', surf: 'metal', scale: 1.6, color: 0xd69a1c },
  rubber:         { tex: 'rubber_tiles', surf: 'rubber', scale: 2 },
} satisfies Record<string, MatDef>;
export type MatName = keyof typeof MATS;

export const SURFACES: Surface[] = ['concrete', 'wood', 'metal', 'asphalt', 'rubber', 'dirt'];

const cache = new Map<string, THREE.MeshStandardMaterial>();
export function getMaterial(assets: Assets, name: MatName): THREE.MeshStandardMaterial {
  let m = cache.get(name);
  if (!m) {
    const d = MATS[name] as MatDef;
    const base = `/tex/${d.tex}`;
    const arm = assets.texture(`${base}_arm.jpg`, false);
    m = new THREE.MeshStandardMaterial({
      map: assets.texture(`${base}_diff.jpg`, true), normalMap: assets.texture(`${base}_nor.jpg`, false),
      aoMap: arm, roughnessMap: arm, metalnessMap: arm,
      color: d.color ?? 0xffffff, roughness: d.rough ?? 1, metalness: d.metal ?? 1,
    });
    m.normalScale.setScalar(d.normal ?? 1);
    m.name = name;
    cache.set(name, m);
  }
  return m;
}
