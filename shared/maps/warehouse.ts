// WAREHOUSE - a big industrial hall with storage racks, catwalks, a two-storey site office and a loading yard.
// Bomb site A is the main floor between the racks, site B is the control room upstairs.
import * as THREE from 'three';
import type { LevelBuilder } from '../sim/builder';
import type { MapDef } from './index';
import { kit } from './kit';

const C = 3.4, PI = Math.PI; // catwalk / upper floor height
function build(b: LevelBuilder) {
  const { wallX, wallZ, win, doorL, floor, chair, rail, desk, container, rack } = kit(b, { outer: 'corrugated' });
  const bay = (x: number, z: number, o: { flicker?: boolean; intensity?: number; range?: number; y?: number } = {}) => b.light(x, o.y ?? 7.7, z, { color: 0xfff0d2, intensity: o.intensity ?? 30, range: o.range ?? 15, flicker: o.flicker });
  // ---------------------------------------------------------------- yard
  b.slab('asphalt', -30, -0.5, -26, 30, 0, 28);
  for (const [x0, z0, x1, z1] of [[-28, -24, 28, -24], [-28, 26, 28, 26], [-28, -24, -28, 26], [28, -24, 28, 26]]) b.wall('corrugated', x0, z0, x1, z1, 0, 3.4, 0.2);
  for (let x = -28; x <= 28; x += 4) { b.box('steelDark', x, 1.7, -24.14, 0.14, 3.5, 0.14, { collide: false }); b.box('steelDark', x, 1.7, 26.14, 0.14, 3.5, 0.14, { collide: false }); }
  floor('concreteFloor', -18, -12, 18, 12, 0.02, 0.3);
  b.slab('paving', -12, -0.3, 12, -4, 0.05, 15); b.slab('paving', 2, -0.3, 12, 10, 0.05, 15);                    // loading aprons
  for (const x of [-10, -6, 4, 8]) b.box('hazard', x, 0.06, 13.4, 0.16, 0.02, 2.6, { collide: false });
  // ---------------------------------------------------------------- shell: brick plinth, corrugated above
  const shellX = (z: number, out: number, ops: Parameters<typeof wallX>[7]) => wallX('concreteWall', z, -18, 18, 0, 8, out, ops);
  shellX(12, 1, [{ c: -8, w: 4, top: 4.2, kind: 'door' }, { c: 6, w: 4, top: 4.2, kind: 'door' }, doorL(15.6, 1.0)]);
  shellX(-12, -1, [doorL(-15, 1.0), { c: 8, w: 4, top: 4.2, kind: 'door' }]);
  wallZ('concreteWall', -18, -12, 12, 0, 8, -1, [win(-6, 2.4, 4.4, 6), win(0, 2.4, 4.4, 6), win(6, 2.4, 4.4, 6)]);
  wallZ('concreteWall', 18, -12, 12, 0, 8, 1, [doorL(-6, 1.0), win(0, 2.4, 4.4, 6)]);
  // roof with skylight gaps + trusses
  for (const [z0, z1] of [[-12.4, -7], [-5, -1], [1, 5], [7, 12.4]]) b.slab('corrugated', -18.4, 8, z0, 18.4, 8.12, z1);
  for (const [z0, z1] of [[-7, -5], [-1, 1], [5, 7]]) { b.shaft(0, 8.06, (z0 + z1) / 2, 30, 0.1, 0, 0); for (let x = -18; x <= 18; x += 6) b.box('steelDark', x, 8.06, (z0 + z1) / 2, 0.12, 0.12, 2, { collide: false }); }
  for (let x = -12; x <= 12; x += 6) { b.box('steelDark', x, 7.8, 0, 0.2, 0.3, 24, { collide: false }); b.box('steelDark', x, 7.2, 0, 0.1, 0.1, 24, { collide: false }); for (let z = -10; z <= 10; z += 4) b.box('steelDark', x, 7.5, z, 0.08, 0.6, 0.08, { collide: false }); }
  for (const x of [-17.7, 17.7]) for (let z = -9; z <= 9; z += 6) b.box('steelDark', x, 4, z, 0.25, 8, 0.25, { collide: false });
  // ---------------------------------------------------------------- site office (south-east corner): foreman's office below, control room above
  wallZ('paintedWhite', 10, 4, 12, 0, 3.2, 0, [doorL(8, 1.0), win(5.6, 1.4, 0.9, 2.2)]); wallX('paintedWhite', 4, 10, 18, 0, 3.2, 0, [win(14, 2.4, 0.9, 2.2)]);
  b.slab('ceiling', 10, 3.2, 4, 18, 3.3, 12); floor('metalPlate', 10, 4, 18, 12, C, 0.1);
  wallZ('paintedWhite', 10, 4, 12, C, 2.9, 0, [win(8, 4, 0.9, 2.3)]); wallX('paintedWhite', 4, 10, 18, C, 2.9, 0, [doorL(16.9, 1.0), win(13, 2.6, 0.9, 2.3)]);
  b.slab('ceiling', 9.9, C + 2.9, 3.9, 18, C + 3.05, 12);
  // ---------------------------------------------------------------- catwalks at upper level
  const walk = (x0: number, z0: number, x1: number, z1: number) => { b.slab('metalPlate', x0, C - 0.1, z0, x1, C, z1); };
  walk(-18, -12, 18, -9.8); walk(15.8, -9.8, 18, 4); walk(-18, -9.8, -15.8, 6); walk(-14, -9.8, -12, -8.2); walk(14.1, -4.6, 15.8, -3);
  rail(-12, -9.8, 15.8, -9.8, C); rail(-15.8, -9.8, -14, -9.8, C); rail(15.8, -9.8, 15.8, -4.6, C); rail(15.8, -3, 15.8, 4, C); rail(-15.8, -9.8, -15.8, 6, C); rail(-18, 6, -15.8, 6, C); rail(-14, -8.2, -12, -8.2, C); rail(-14, -9.8, -14, -8.2, C); rail(14.1, -4.6, 14.1, -3, C); rail(14.1, -4.6, 15.8, -4.6, C);
  for (const [x, z] of [[-8, -9.9], [0, -9.9], [8, -9.9], [15.9, -6], [15.9, 0], [-15.9, -4], [-15.9, 2]]) b.box('steelDark', x, C / 2 - 0.05, z, 0.14, C - 0.1, 0.14);
  b.stairs('metalPlate', -6, 0.02, -9, 1.5, C - 0.02, 6, 'x', -1, 19);           // floor -> north catwalk (west end)
  b.stairs('metalPlate', 14.9, 0.02, 3, 1.5, C - 0.02, 6, 'z', -1, 19);          // floor -> east catwalk (by the office)
  // ---------------------------------------------------------------- lighting
  for (const x of [-12, -4, 4, 12]) for (const z of [-6, 6]) bay(x, z, { flicker: x === 4 && z === -6 });
  b.light(14, 3.14, 8, { intensity: 9, range: 7 }); b.light(14, C + 2.84, 8, { intensity: 10, range: 8, color: 0xeaf2ff });
  for (const [x, z] of [[-8, 16], [6, 16], [-20, 0], [0, -17], [20, -8]]) b.light(x, 5, z, { color: 0xfff0d2, intensity: 16, range: 13, fixture: 'none' });
  // ---------------------------------------------------------------- racks, containers and cover on the main floor
  rack(-11, 0, 11, false); rack(-7.4, -1, 9, false); rack(7.2, -3, 9, false); rack(0.5, -7.2, 8, true); rack(3, 8.6, 6, true);
  container(-13.5, 0.02, 8.4, PI / 2); container(-3.2, 0.02, 6.4, 0.1, 'hazard'); container(-3.4, 2.72, 6.2, 0.02); container(11.4, 0.02, -6.4, PI / 2 + 0.05);
  b.prop('wooden_crate_02', -2.6, 0.02, -2.4, 0.3, { scale: 1.7 }); b.prop('wooden_crate_02', 2.9, 0.02, 2.2, 1.2, { scale: 1.7 }); b.prop('wooden_military_crate', 1.2, 0.02, -2.8, 0.2, { scale: 1.6 }); b.prop('wooden_military_crate', 1.3, 0.76, -2.75, 0.5, { scale: 1.4 });
  b.prop('Barrel_01', 4.4, 0.02, -0.6, 0, { surf: 'metal' }); b.prop('Barrel_01', 5, 0.02, 0.1, 1, { surf: 'metal' }); b.prop('Barrel_01', -5.2, 0.02, 3.4, 2, { surf: 'metal' }); b.prop('Barrel_01', -16.6, 0.02, -7, 0, { surf: 'metal' });
  b.prop('concrete_road_barrier', 0.2, 0.02, 3.6, 0.1, { surf: 'concrete' }); b.prop('concrete_road_barrier', -4.6, 0.02, -4.2, 1.5, { surf: 'concrete' }); b.prop('metal_tool_chest', 9.3, 0.02, 3.2, PI / 2, { scale: 1.4, surf: 'metal' }); b.prop('cardboard_box_01', 8.8, 0.02, 9.6, 0.3, { scale: 1.6 });
  for (let i = 0; i < 4; i++) b.prop('old_tyre', -16.9, 0.105 + i * 0.165, 10.6, 0, { rot: new THREE.Euler(PI / 2, 0, i), surf: 'rubber', scale: 1.15 }); b.prop('metal_jerrycan', -16.2, 0.02, 9.8, 0.6, { surf: 'metal' }); b.prop('propane_tank', 16.9, 0.02, -10.9, 0, { surf: 'metal' });
  b.box('plywood', 15, 0.62, -0.4, 1.3, 1.2, 1.3); b.box('plywood', 12.6, 0.62, 1.8, 1.3, 1.2, 1.3, { rotY: 0.4 }); b.box('planks', -14.4, 0.52, -3.6, 1.6, 1.0, 1.2);
  // office furniture
  desk(13.5, 10.6, 0); b.prop('drawer_cabinet', 17.5, 0.02, 6, -PI / 2, { scale: 0.8 }); b.prop('steel_frame_shelves_01', 11, 0.02, 11.5, 0, { scale: 0.085, surf: 'metal' }); b.prop('wall_clock', 14, 2.4, 11.9, PI, { collide: false });
  desk(12, 10.4, 0, C); desk(15.6, 10.4, 0, C); b.box('steelDark', 17.4, C + 0.9, 7, 0.7, 1.8, 1.6); b.box('steelDark', 11, C + 0.45, 5, 1.6, 0.9, 0.7); b.prop('Television_01', 11, C + 0.9, 5, PI, { collide: false, scale: 1.4 }); chair(13.5, 6.4, 0.6, C);
  b.breakable('plywood', -8, 2.1, 12, 4, 4.16, 0.1, 0, 300);                       // boarded-up loading door
  // ---------------------------------------------------------------- outside
  container(-20, 0, 16, 0.2); container(-16.6, 0, 20.5, PI / 2, 'hazard'); container(15.5, 0, 19.5, PI / 2); container(21.5, 0, 14, 0.1); container(15.7, 2.7, 19.7, PI / 2 + 0.08, 'hazard'); container(-22, 0, -17, PI / 2); container(6, 0, -19.5, PI / 2 + 0.1); container(-8, 0, -18, 0.15, 'hazard');
  b.prop('covered_car', 6.2, 0.05, 17.5, 0.02, { surf: 'metal' }); b.prop('covered_car', -7, 0.05, 21.5, PI / 2, { surf: 'metal' }); b.prop('concrete_road_barrier', 0, 0, 19.5, 0.1, { surf: 'concrete' }); b.prop('concrete_road_barrier', 1.8, 0, 19.3, -0.1, { surf: 'concrete' });
  b.prop('concrete_road_barrier', 22, 0, -2, 1.55, { surf: 'concrete' }); b.prop('concrete_road_barrier', -22.5, 0, 4, 1.6, { surf: 'concrete' }); b.prop('wooden_crate_02', 14, 0, -15.5, 0.5, { scale: 1.7 }); b.prop('Barrel_01', 15.4, 0, -15, 0, { surf: 'metal' }); b.prop('Barrel_01', 21.5, 0, 4, 1, { surf: 'metal' });
  b.prop('metal_trash_can', 19.4, 0, 9.5, PI / 2, { surf: 'metal' }); b.box('planks', 12, 0.5, 21, 3, 1.0, 1.2); b.box('planks', -23, 0.5, -6, 1.2, 1.0, 3);
  // ---------------------------------------------------------------- game data
  b.spawn.pos.set(-2, 0.05, 21); b.spawn.yaw = 0.2;
  b.spawnAt('t0', [[-2, 22.4], [0.6, 23.2], [-4.4, 23.4], [3, 22.6], [-12, 23.6], [10.5, 23.4]]);
  b.spawnAt('t1', [[-2, -21], [0.6, -22], [-4.6, -22.2], [2.8, -21.2], [-14, -21.6], [12, -22]]);
  b.spawnAt('def', [[-1, -0.5], [2.4, -5], [-9.2, 1.5], [13, 6.4]], 0.02); b.spawnAt('def', [[13.5, 7], [0, -11]], C);
  b.spawnAt('ffa', [[-2, 22.4], [-2, -21], [-24, 10], [24, -14], [-13.5, 5], [5.2, -1.4], [13, 6.4], [-1.6, 0], [24, 20], [-24, -20]]); b.spawnAt('ffa', [[13.5, 7], [-16.9, 0], [4, -11]], C);
  b.site('A', -5.2, -4.4, 5.6, 4.4, 0.02); b.site('B', 10.3, 4.3, 17.7, 11.7, C);
}
export const WAREHOUSE: MapDef = {
  id: 'warehouse', name: 'WAREHOUSE', subtitle: 'Industrial depot · Overcast', blurb: 'A large hall of racks and containers with catwalks overhead. Sites on the main floor and in the control room.',
  models: ['wooden_crate_02', 'wooden_military_crate', 'Barrel_01', 'concrete_road_barrier', 'metal_tool_chest', 'cardboard_box_01', 'old_tyre', 'metal_jerrycan', 'propane_tank', 'metal_office_desk', 'drawer_cabinet', 'steel_frame_shelves_01', 'wall_clock', 'Television_01', 'covered_car', 'metal_trash_can'],
  hdr: '/hdri/kloofendal_overcast_puresky_1k.hdr', sky: '/hdri/kloofendal_overcast_puresky_bg.jpg',
  sunDir: new THREE.Vector3(0.25, 0.9, 0.36), sunColor: 0xf2f0ea, sunIntensity: 2.0, envIntensity: 0.85, fill: 1.1, fog: [0xa9b0b6, 0.008], skyLight: 0.85,
  grade: { contrast: 0.1, saturation: -0.16, brightness: -0.01 }, training: false, build,
  menuShots: [[[-10, 1.7, 23], [-4, 1.9, 21], [0, 4, 12]], [[-14, 1.6, 9], [-9, 1.7, 5], [2, 2, -2]], [[-10, 5, -10.8], [2, 5, -10.8], [10, 2, 2]], [[13, 5, 6.5], [13.2, 5, 8.5], [11, 4.2, 9]], [[8, 1.6, -18], [4, 1.8, -15], [8, 3, -11]]],
};
