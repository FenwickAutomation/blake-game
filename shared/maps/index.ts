import type * as THREE from 'three';
import type { LevelBuilder } from '../sim/builder';
import { COMPOUND } from './killhouse';
import { HOUSE } from './house';
import { OFFICE } from './office';
import { WAREHOUSE } from './warehouse';

export interface MapDef {
  id: string; name: string; subtitle: string; blurb: string;
  models: string[]; hdr: string; sky: string;
  sunDir: THREE.Vector3; sunColor: number; sunIntensity: number; envIntensity: number; fill: number; fog: [number, number];
  /** How bright the sky is as a light source (1 = day, about 0.1 = night). */
  skyLight?: number; skyBrightness?: number; fillSky?: number; fillGround?: number; rain?: boolean; night?: boolean;
  /** Colour grade for this map's mood. */
  grade: { contrast: number; saturation: number; brightness: number };
  /** Has shooting targets for Training mode. */
  training: boolean;
  build: (b: LevelBuilder) => void;
  /** Title-screen camera moves: [from, to, lookAt]. */
  menuShots: [number[], number[], number[]][];
}
export const MAPS: Record<string, MapDef> = { house: HOUSE, office: OFFICE, warehouse: WAREHOUSE, compound: COMPOUND };
export const MAP_ORDER = ['house', 'office', 'warehouse', 'compound'];
