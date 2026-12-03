// Surface materials: what each one looks like (texture) and what it is made of (for sound, bullets and footsteps).
export type Surface = 'concrete' | 'wood' | 'metal' | 'asphalt' | 'rubber' | 'dirt' | 'carpet' | 'tile' | 'grass';
export interface MatDef { tex: string; surf: Surface; scale: number; color?: number; rough?: number; metal?: number; normal?: number; /** 'paint' = flat colour with only the surface bumps from the texture; 'plain' = no textures at all */ look?: 'paint' | 'plain' }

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
  // ---- house ----
  woodFloor:      { tex: 'wood_floor', surf: 'wood', scale: 2.4 },
  laminate:       { tex: 'laminate_floor_02', surf: 'wood', scale: 2.4 },
  tiles:          { tex: 'floor_tiles_06', surf: 'tile', scale: 1.6 },
  carpet:         { tex: 'dirty_carpet', surf: 'carpet', scale: 1.4, color: 0x9a8f80, look: 'paint', rough: 1, normal: 1.2 },
  plaster:        { tex: 'white_plaster_02', surf: 'concrete', scale: 2.5, color: 0xe9e4d8, look: 'paint', rough: 0.92, normal: 0.6 },
  plasterSage:    { tex: 'white_plaster_02', surf: 'concrete', scale: 2.5, color: 0xb9c4ae, look: 'paint', rough: 0.92, normal: 0.6 },
  plasterBlue:    { tex: 'white_plaster_02', surf: 'concrete', scale: 2.5, color: 0xa9bccb, look: 'paint', rough: 0.92, normal: 0.6 },
  plasterWarm:    { tex: 'white_plaster_02', surf: 'concrete', scale: 2.5, color: 0xdcc6a2, look: 'paint', rough: 0.92, normal: 0.6 },
  ceiling:        { tex: 'white_plaster_02', surf: 'concrete', scale: 3, color: 0xf2f0ea, look: 'paint', rough: 0.92, normal: 0.6 },
  trim:           { tex: 'white_plaster_02', surf: 'wood', scale: 2, color: 0xf1efe9, look: 'plain', rough: 0.55, metal: 0 },
  brick:          { tex: 'red_brick_03', surf: 'concrete', scale: 1.6 },
  roof:           { tex: 'grey_roof_tiles_02', surf: 'concrete', scale: 1.8 },
  grass:          { tex: 'leafy_grass', surf: 'grass', scale: 3.2, color: 0xa9b598 },
  garageFloor:    { tex: 'garage_floor', surf: 'concrete', scale: 3 },
  cabinet:        { tex: 'wood_cabinet_worn_long', surf: 'wood', scale: 1.4 },
  kitchenWood:    { tex: 'kitchen_wood', surf: 'wood', scale: 1.6 },
  counter:        { tex: 'concrete_floor_02', surf: 'concrete', scale: 1.8, color: 0x3a3c3f, rough: 0.5 },
  fence:          { tex: 'weathered_planks', surf: 'wood', scale: 2 },
  paving:         { tex: 'concrete_floor_02', surf: 'concrete', scale: 2.6 },
  deck:           { tex: 'wood_floor_deck', surf: 'wood', scale: 2.2 },
  doorWood:       { tex: 'wood_cabinet_worn_long', surf: 'wood', scale: 1.8, color: 0xd9d2c4 },
  appliance:      { tex: 'metal_plate', surf: 'metal', scale: 3, color: 0xe4e6e8, look: 'plain', rough: 0.35, metal: 0.15 },
  porcelain:      { tex: 'white_plaster_02', surf: 'tile', scale: 3, color: 0xf7f7f5, look: 'plain', rough: 0.2, metal: 0 },
} satisfies Record<string, MatDef>;
export type MatName = keyof typeof MATS;

export const SURFACES: Surface[] = ['concrete', 'wood', 'metal', 'asphalt', 'rubber', 'dirt', 'carpet', 'tile', 'grass'];

