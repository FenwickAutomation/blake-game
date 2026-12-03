// OFFICE - a two-storey office block at night, in the rain. Lit by fluorescent tubes inside and street lamps outside.
// Bomb site A is the server room (ground floor), site B is the manager's office (upstairs).
import * as THREE from 'three';
import type { LevelBuilder } from '../sim/builder';
import type { MapDef } from './index';
import { kit } from './kit';

const F1 = 3.3, PI = Math.PI;
function build(b: LevelBuilder) {
  const { wallX, wallZ, win, door, doorL, arch, floor, chair, rail, desk } = kit(b, { outer: 'concreteWall' });
  const tube = (x: number, z: number, up = false, o: { flicker?: boolean; intensity?: number; range?: number; color?: number; y?: number } = {}) => b.light(x, o.y ?? (up ? 6.16 : 2.96), z, { color: o.color ?? 0xeaf2ff, intensity: o.intensity ?? 11, range: o.range ?? 8.5, flicker: o.flicker, fixture: 'wall' });
  // ---------------------------------------------------------------- site
  b.slab('asphalt', -28, -0.5, -22, 28, 0, 24);
  b.slab('paving', -15.5, -0.3, 9, 15.5, 0.03, 11.5);                                             // pavement in front
  for (const [x0, z0, x1, z1] of [[-26, -20, 26, -20], [-26, 22, 26, 22], [-26, -20, -26, 22], [26, -20, 26, 22]]) b.wall('concreteWall', x0, z0, x1, z1, 0, 3.2, 0.4);
  for (let x = -18; x <= 18; x += 6) b.box('hazard', x, 0.012, 16.5, 0.14, 0.02, 5, { collide: false });     // parking bays
  // ---------------------------------------------------------------- floors
  floor('carpet', -14, -9, -4, 9, 0); floor('tiles', -4, 2, 4, 9, 0); floor('tiles', -4, -2, 14, 2, 0); floor('paving', -4, -9, 0, -2, 0);
  floor('garageFloor', 0, -9, 14, -2, 0); floor('tiles', 4, 2, 9, 9, 0); floor('laminate', 9, 2, 14, 9, 0);
  // upstairs slab with holes for the lobby atrium (x -4..4, z 2..9) and the stairwell (x -1.9..0, z -8..-2)
  const slab = (x0: number, z0: number, x1: number, z1: number, top: 'carpet' | 'laminate' | 'tiles' | 'paving') => { b.slab('ceiling', x0, 3.0, z0, x1, 3.1, z1); floor(top, x0, z0, x1, z1, F1, 0.2); };
  slab(-14, 2, -4, 9, 'carpet'); slab(4, 2, 14, 9, 'carpet'); slab(-14, -2, 14, 2, 'laminate'); slab(-14, -9, -4, -2, 'laminate'); slab(-4, -9, -1.9, -2, 'paving'); slab(-1.9, -9, 0, -8, 'paving');
  slab(0, -9, 8, -2, 'laminate'); slab(8, -9, 14, -2, 'tiles'); slab(2.4, 2, 4, 3.1, 'laminate');
  b.slab('ceiling', -14, 6.2, -9, 14, 6.32, 9); b.slab('paving', -14.3, 6.32, -9.3, 14.3, 6.5, 9.3);
  for (const [cx, cz, sx, sz] of [[0, 9.3, 28.8, 0.25], [0, -9.3, 28.8, 0.25], [14.3, 0, 0.25, 18.8], [-14.3, 0, 0.25, 18.8]]) b.box('steelDark', cx, 6.75, cz, sx, 0.5, sz);
  // ---------------------------------------------------------------- outside walls
  const G = 3.3, U = 3.05, W = (c: number, w = 2.4) => win(c, w, 0.9, 2.5);
  wallX('plaster', 9, -14, 14, 0, G, 1, [W(-11), W(-7.5), { c: 0, w: 2.2, top: 2.4, kind: 'door' }, W(6.5), W(11.5)]);
  wallX('plaster', -9, -14, 14, 0, G, -1, [W(-11), W(-7.5), doorL(-2.9, 1.0), doorL(3, 1.0)]);
  wallZ('plaster', -14, -9, 9, 0, G, -1, [W(-5), W(0), W(5)]);
  wallZ('plaster', 14, -9, 9, 0, G, 1, [doorL(0, 1.0), W(5.5)]);
  wallX('plasterBlue', 9, -14, 14, F1, U, 1, [W(-11), W(-7.5), win(0, 5, 0.5, 2.6), W(6.5), W(11.5)]);
  wallX('plaster', -9, -14, 14, F1, U, -1, [W(-9), W(4)]);
  wallZ('plasterBlue', -14, -9, 9, F1, U, -1, [W(-5), W(0), W(5)]);
  wallZ('plaster', 14, -9, 9, F1, U, 1, [win(-5.5, 1.0, 1.4, 2.2), W(0, 1.6), W(5.5)]);
  // ---------------------------------------------------------------- inside walls, ground
  const H = 3.0;
  wallZ('plaster', -4, -9, 9, 0, H, 0, [doorL(-5.5, 1.0), arch(0, 1.8), arch(5.5, 2.6)]);
  wallX('plaster', 2, -4, 14, 0, H, 0, [arch(0, 2.6), doorL(6.5), doorL(11.5)]);
  wallX('plaster', -2, -4, 14, 0, H, 0, [arch(-2.9, 1.6), doorL(3), doorL(10, 1.0)]);
  wallZ('plasterSage', 4, 2, 9, 0, H, 0, [{ ...win(5.5, 2.6, 0.9, 2.4) }]); wallZ('plasterSage', 9, 2, 9, 0, H, 0);
  wallZ('plaster', 0, -9, -2, 0, H, 0); wallZ('plaster', 6, -9, -2, 0, H, 0, [arch(-5.5, 1.6)]); b.breakable('plywood', 6, 1.1, -5.5, 1.6, 2.2, 0.1, -PI / 2, 200);
  // stairs A (stairwell, north) and stairs B (lobby, east side)
  b.stairs('paving', -0.95, 0, -3, 1.5, F1, 5, 'z', -1, 18); rail(-1.9, -8, -1.9, -2, F1); rail(-1.9, -2, 0, -2, F1); b.box('plaster', -1.82, 0.9, -5, 0.1, 1.8, 3.6);
  b.stairs('laminate', 3.2, 0, 8.4, 1.3, F1, 5.3, 'z', -1, 18); rail(2.4, 2, 2.4, 3.1, F1); rail(-4, 2, 2.4, 2, F1); b.box('trim', 2.5, 0.9, 6, 0.08, 1.8, 4.6);
  // ---------------------------------------------------------------- inside walls, upstairs
  const HU = 2.9;
  wallX('plaster', 2, -14, -4, F1, HU, 0, [doorL(-6), { ...win(-10.4, 3, 0.9, 2.4) }]);
  wallZ('plaster', -4, 2, 9, F1, HU, 0, [{ ...win(5.5, 4, 0.9, 2.4) }]);
  wallX('plaster', 2, 4, 14, F1, HU, 0, [arch(6, 1.6), doorL(11)]); wallZ('plaster', 4, 3.1, 9, F1, HU, 0, [{ ...win(6.2, 3, 0.9, 2.4) }]);
  wallX('plaster', -2, -14, -4, F1, HU, 0, [doorL(-9)]); wallZ('plaster', -4, -9, -2, F1, HU, 0);
  wallX('plaster', -2, 0, 14, F1, HU, 0, [doorL(4), doorL(11)]); wallZ('plaster', 0, -9, -2, F1, HU, 0); wallZ('plaster', 8, -9, -2, F1, HU, 0, [arch(-5.5, 1.6)]); b.breakable('plywood', 8, F1 + 1.1, -5.5, 1.6, 2.2, 0.1, -PI / 2, 200);
  // ---------------------------------------------------------------- lighting
  for (const x of [-11, -7]) for (const z of [-6, 0, 6]) tube(x, z); tube(0, 5.5, false, { y: 6.1, intensity: 18, range: 12 }); tube(2, 0); tube(8, 0, false, { flicker: true }); tube(12, 0);
  tube(-2.9, -5.5, false, { intensity: 8 }); tube(3, -5.5, false, { intensity: 8 }); tube(10, -5.5, false, { color: 0xbfd4ff, intensity: 10 }); tube(6.5, 5.5); tube(11.5, 5.5);
  tube(-11, 5.5, true); tube(-7, 5.5, true); for (const x of [-10, -2, 6, 12]) tube(x, 0, true, { intensity: 9 }); tube(6.5, 5.5, true); tube(11.5, 5.5, true); tube(-9, -5.5, true); tube(4, -5.5, true); tube(11, -5.5, true, { intensity: 8 }); tube(-2.9, -5.5, true, { intensity: 8 });
  for (const [x, z] of [[-12, 15], [0, 16], [12, 15], [-10, -14], [10, -14]]) { b.light(x, 4.4, z, { color: 0xffd9a0, intensity: 20, range: 13, fixture: 'none' }); b.prop('street_lamp_01', x, 0, z + 1.2, 0, { surf: 'metal', scale: 1.15 }); }
  // ---------------------------------------------------------------- furniture, ground
  for (const [x, z, r] of [[-11.5, -6, PI / 2], [-11.5, -2.5, PI / 2], [-11.5, 3, PI / 2], [-11.5, 6.5, PI / 2], [-6.6, -6, -PI / 2], [-6.6, -2.5, -PI / 2], [-6.6, 4.6, -PI / 2]] as [number, number, number][]) desk(x, z, r);
  b.box('plasterSage', -9, 0.65, 0.4, 3.2, 1.3, 0.1); b.box('plasterSage', -9, 0.65, -4.3, 3.2, 1.3, 0.1); b.prop('steel_frame_shelves_01', -13.6, 0, -8.3, PI / 2, { scale: 0.085, surf: 'metal' }); b.prop('drawer_cabinet', -4.5, 0, -8.2, -PI / 2, { scale: 0.8 });
  b.box('cabinet', 0, 0.55, 4.2, 3.2, 1.1, 0.8); b.box('counter', 0, 1.12, 4.2, 3.4, 0.05, 0.95); b.prop('sofa_02', -3.2, 0, 7.4, PI / 2, { surf: 'carpet' }); b.prop('modern_coffee_table_01', -2, 0, 7.4, 0); b.prop('planter_box_01', -3.4, 0, 2.6, 0); b.prop('planter_box_01', 1.4, 0, 8.5, 0);
  b.box('cabinet', 6.5, 0.45, 8.5, 4.2, 0.9, 0.6); b.box('counter', 6.5, 0.92, 8.5, 4.3, 0.05, 0.68); b.box('appliance', 4.5, 0.92, 2.6, 0.72, 1.84, 0.7); b.prop('WoodenTable_01', 6.6, 0, 4.6, 0, { scale: 1.1 }); chair(6, 5.5, 0); chair(7.2, 5.5, 0); chair(6.6, 3.7, PI);
  b.prop('WoodenTable_01', 11.5, 0, 5.5, PI / 2, { scale: 1.7 }); for (const z of [3.8, 5, 6.2, 7.2]) { chair(10.5, z, PI / 2); chair(12.5, z, -PI / 2); } b.prop('Television_01', 13.7, 1.4, 5.5, -PI / 2, { collide: false, scale: 1.8 });
  for (const [x, z] of [[8, -7.6], [10, -7.6], [12, -7.6], [9, -4.4], [11.6, -4.4]]) { b.box('steelDark', x, 1.05, z, 0.75, 2.1, 1.05); b.box('hazard', x, 1.6, z + 0.535, 0.5, 0.05, 0.02, { collide: false }); }
  b.prop('steel_frame_shelves_01', 0.4, 0, -6.6, PI / 2, { scale: 0.09, surf: 'metal' }); b.prop('cardboard_box_01', 2, 0, -8.2, 0.4, { scale: 1.5 }); b.prop('cardboard_box_01', 4.9, 0, -8.3, 1.2, { scale: 1.3 }); b.prop('wooden_crate_02', 5.2, 0, -3.4, 0.3, { scale: 1.3 }); b.prop('metal_trash_can', 13.4, 0, -1.3, 0, { surf: 'metal', scale: 0.8 });
  // ---------------------------------------------------------------- furniture, upstairs
  b.prop('metal_office_desk', -11, F1, 6.8, 0, { surf: 'metal', scale: 1.15 }); chair(-11, 7.7, PI, F1); b.prop('wooden_bookshelf_worn', -13.65, F1, 4.6, PI / 2); b.prop('wooden_bookshelf_worn', -13.65, F1, 6.2, PI / 2); b.prop('Sofa_01', -5.3, F1, 4.2, -PI / 2, { scale: 1.3, surf: 'carpet' });
  b.prop('modern_coffee_table_01', -6.6, F1, 4.2, 0); b.prop('painted_wooden_cabinet', -8.6, F1, 8.6, PI); b.prop('ArmChair_01', -8.2, F1, 3, 0.4, { surf: 'carpet' }); b.box('carpet', -8.6, F1 + 0.012, 5.4, 4, 0.02, 3, { collide: false });
  for (const [x, z, r] of [[6.4, 7.4, 0], [9.4, 7.4, 0], [12.4, 7.4, 0], [7.2, 4, PI], [11, 4, PI]] as [number, number, number][]) desk(x, z, r, F1); b.box('plasterSage', 8.9, F1 + 0.65, 5.7, 7, 1.3, 0.1);
  for (const x of [-12.5, -10.2, -7.9, -5.6]) b.prop('steel_frame_shelves_01', x, F1, -5.6, 0, { scale: 0.095, surf: 'metal' }); b.prop('cardboard_box_01', -13.3, F1, -2.7, 0.3, { scale: 1.4 });
  desk(2, -7.8, 0, F1); desk(6, -7.8, 0, F1); b.prop('steel_frame_shelves_01', 7.6, F1, -3.4, -PI / 2, { scale: 0.085, surf: 'metal' }); b.prop('drawer_cabinet', 0.5, F1, -3.4, PI / 2, { scale: 0.8 });
  b.box('porcelain', 13.5, F1 + 0.22, -8.3, 0.6, 0.44, 0.4); b.box('porcelain', 13.5, F1 + 0.22, -6.8, 0.6, 0.44, 0.4); b.box('cabinet', 9.2, F1 + 0.42, -8.6, 1.8, 0.84, 0.5); b.box('porcelain', 9.2, F1 + 0.87, -8.6, 1.86, 0.06, 0.56); b.box('plaster', 12.3, F1 + 1.05, -7.55, 2.4, 2.1, 0.08);
  b.prop('side_table_01', -13.5, F1, 0, PI / 2); b.prop('planter_box_01', 13.4, F1, 1.4, PI / 2); b.prop('hanging_picture_frame_02', -8, F1 + 1.6, -1.9, 0, { collide: false }); b.prop('wall_clock', 5, F1 + 2.1, 1.9, PI, { collide: false });
  // ---------------------------------------------------------------- outside
  b.prop('covered_car', -15, 0, 16.5, 0.03, { surf: 'metal' }); b.prop('covered_car', -3, 0, 16.3, -0.05, { surf: 'metal' }); b.prop('covered_car', 9, 0, 16.6, PI, { surf: 'metal' });
  b.prop('concrete_road_barrier', -8.5, 0, 12.6, 0.1, { surf: 'concrete' }); b.prop('concrete_road_barrier', 6.2, 0, 12.8, -0.1, { surf: 'concrete' }); b.prop('concrete_road_barrier', 20.5, 0, 6, 1.5, { surf: 'concrete' }); b.prop('concrete_road_barrier', -20.5, 0, 2, 1.6, { surf: 'concrete' });
  b.box('corrugated', -9, 0.75, -14.2, 3.6, 1.5, 1.6); b.box('corrugated', 14.5, 0.75, -13.6, 3.6, 1.5, 1.6, { rotY: 0.2 }); b.prop('wooden_crate_02', -18, 0, -12, 0.4, { scale: 1.6 }); b.prop('wooden_crate_02', -17.6, 0, -15, 1.2, { scale: 1.6 });
  b.prop('Barrel_01', 3.4, 0, -11, 0, { surf: 'metal' }); b.prop('Barrel_01', 4.1, 0, -10.7, 1, { surf: 'metal' }); b.prop('wooden_military_crate', 19.5, 0, -6, 0.2, { scale: 1.5 }); b.prop('metal_trash_can', -1, 0, -10.4, 0, { surf: 'metal' });
  b.box('concreteWall', -19, 0.6, -4.5, 0.4, 1.2, 6); b.box('concreteWall', 19.5, 0.6, 12, 5, 1.2, 0.4); b.box('trim', 0, 3.15, 10.6, 5, 0.12, 2.6); for (const x of [-2.3, 2.3]) b.box('steelDark', x, 1.55, 11.7, 0.14, 3.1, 0.14);
  // ---------------------------------------------------------------- game data
  b.spawn.pos.set(-12, 0, 19); b.spawn.yaw = -0.5;
  b.spawnAt('t0', [[-18, 19.5], [-16, 20.5], [-20, 20.6], [-14, 19.2], [-21, 18.4], [-12, 20.4]]);
  b.spawnAt('t1', [[18, -16], [20, -17.4], [16, -17.6], [22, -15.2], [14, -16.4], [21, -18.4]]);
  b.spawnAt('def', [[10, -4.6], [3, -4.5], [8, 0]]); b.spawnAt('def', [[-9, 5.4], [-6, 3.6], [6, 0]], F1);
  b.spawnAt('ffa', [[-18, 19.5], [18, -16], [-22, -14], [22, 16], [-9, 0], [10, -5], [6.5, 6], [0, 6.5], [-20, 4], [0, -14]]); b.spawnAt('ffa', [[-9, 5.4], [8, 6], [-9, -5], [4, -6]], F1);
  b.site('A', 6.3, -8.7, 13.7, -2.3, 0); b.site('B', -13.7, 2.3, -4.3, 8.7, F1);
}
export const OFFICE: MapDef = {
  id: 'office', name: 'OFFICE', subtitle: 'Corporate block · Night, rain', blurb: 'A two-storey office in the rain. Glass, long corridors and an atrium. Sites in the server room and the manager\'s office.',
  models: ['metal_office_desk', 'steel_frame_shelves_01', 'drawer_cabinet', 'sofa_02', 'Sofa_01', 'ArmChair_01', 'modern_coffee_table_01', 'planter_box_01', 'WoodenTable_01', 'Television_01', 'cardboard_box_01', 'wooden_crate_02', 'metal_trash_can',
    'wooden_bookshelf_worn', 'painted_wooden_cabinet', 'side_table_01', 'hanging_picture_frame_02', 'wall_clock', 'covered_car', 'concrete_road_barrier', 'Barrel_01', 'wooden_military_crate', 'street_lamp_01'],
  hdr: '/hdri/qwantani_night_puresky_1k.hdr', sky: '/hdri/qwantani_night_puresky_bg.jpg',
  sunDir: new THREE.Vector3(-0.42, 0.68, 0.6), sunColor: 0xa9c4ff, sunIntensity: 0.55, envIntensity: 0.55, fill: 0.5, fillSky: 0x8fa6cc, fillGround: 0x3a3f4a, fog: [0x1b2330, 0.016], skyLight: 0.16, skyBrightness: 0.7, rain: true, night: true,
  grade: { contrast: 0.12, saturation: -0.12, brightness: 0.02 }, training: false, build,
  menuShots: [[[-16, 1.7, 20], [-10, 1.9, 18.5], [0, 3.5, 9]], [[-3.2, 1.6, 8.2], [0.5, 1.7, 7.4], [2, 3.4, 2]], [[-12.5, 4.9, 0.5], [-6, 4.9, 0.3], [6, 4.4, 0]], [[12.8, 1.6, -3], [9.4, 1.6, -3.2], [8, 1.2, -7]], [[17, 1.7, -15], [12, 2, -14], [0, 3, -9]]],
};
