// SUBURBAN HOUSE - a two-storey family home with an attached garage, front and back yards.
// Bomb site A is the garage, bomb site B is the master bedroom upstairs.
import * as THREE from 'three';
import type { LevelBuilder } from '../sim/builder';
import type { MatName } from '../sim/mats';
import type { MapDef } from './index';

interface Op { c: number; w: number; bottom?: number; top?: number; kind?: 'win' | 'door' | 'open'; glass?: boolean }
const F1 = 2.9;           // height of the upstairs floor
const PI = Math.PI;

function build(b: LevelBuilder) {
  const trimOpening = (alongX: boolean, c: number, line: number, y0: number, o: Op, depth: number, out: number) => {
    const bot = o.bottom ?? 0, top = o.top ?? 2.1, mid = y0 + (bot + top) / 2, hh = top - bot, win = o.kind === 'win';
    const put = (du: number, y: number, su: number, sy: number, d = depth) => { if (alongX) b.box('trim', c + du, y, line, su, sy, d, { collide: false }); else b.box('trim', line, y, c + du, d, sy, su, { collide: false }); };
    put(-(o.w / 2 + 0.035), mid, 0.07, hh + 0.14); put(o.w / 2 + 0.035, mid, 0.07, hh + 0.14); put(0, y0 + top + 0.035, o.w + 0.14, 0.07);
    if (win) {
      put(0, y0 + bot - 0.03, o.w + 0.2, 0.06, depth + 0.1); if (o.w > 1.3) put(0, mid, 0.045, hh, 0.06); put(0, mid, o.w, 0.04, 0.06);
      if (o.glass !== false) b.glass(alongX ? c : line, mid, alongX ? line : c, o.w, hh, alongX ? 0 : PI / 2);
    }
    if (out !== 0 && o.kind !== 'open') b.shaft(alongX ? c : line + out * 0.1, mid, alongX ? line + out * 0.1 : c, o.w, hh, alongX ? 0 : out, alongX ? out : 0);
  };
  /** Wall running along X at depth z. out = +1/-1 when one side faces outdoors (brick outside, plaster inside), 0 for an inside wall. */
  const wallX = (inner: MatName, z: number, x0: number, x1: number, y0: number, h: number, out: number, ops: Op[] = []) => {
    const o2 = ops.map((o) => ({ at: o.c - x0, width: o.w, bottom: o.bottom ?? 0, top: o.top ?? 2.1 }));
    if (out) { b.wall('brick', x0, z + out * 0.07, x1, z + out * 0.07, y0, h, 0.14, o2); b.wall(inner, x0, z - out * 0.05, x1, z - out * 0.05, y0, h, 0.1, o2); }
    else b.wall(inner, x0, z, x1, z, y0, h, 0.14, o2);
    for (const o of ops) trimOpening(true, o.c, z + out * 0.01, y0, o, out ? 0.3 : 0.2, out);
  };
  const wallZ = (inner: MatName, x: number, z0: number, z1: number, y0: number, h: number, out: number, ops: Op[] = []) => {
    const o2 = ops.map((o) => ({ at: o.c - z0, width: o.w, bottom: o.bottom ?? 0, top: o.top ?? 2.1 }));
    if (out) { b.wall('brick', x + out * 0.07, z0, x + out * 0.07, z1, y0, h, 0.14, o2); b.wall(inner, x - out * 0.05, z0, x - out * 0.05, z1, y0, h, 0.1, o2); }
    else b.wall(inner, x, z0, x, z1, y0, h, 0.14, o2);
    for (const o of ops) trimOpening(false, o.c, x + out * 0.01, y0, o, out ? 0.3 : 0.2, out);
  };
  const win = (c: number, w: number, bottom = 0.85, top = 2.15): Op => ({ c, w, bottom, top, kind: 'win' });
  const door = (c: number, w = 0.95, top = 2.08): Op => ({ c, w, top, kind: 'door' });
  const arch = (c: number, w: number): Op => ({ c, w, top: 2.25, kind: 'open' });
  const floor = (m: MatName, x0: number, z0: number, x1: number, z1: number, top: number, thick = 0.2) => b.slab(m, x0, top - thick, z0, x1, top, z1);
  const chair = (x: number, z: number, rot: number, y = 0) => {
    const c = Math.cos(rot), s = Math.sin(rot), at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
    b.box('cabinet', x, y + 0.45, z, 0.44, 0.05, 0.44, { rotY: rot, collide: false });
    const [bx, bz] = at(0, 0.2); b.box('cabinet', bx, y + 0.75, bz, 0.44, 0.5, 0.04, { rotY: rot, collide: false });
    for (const [lx, lz] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]]) { const [px, pz] = at(lx, lz); b.box('cabinet', px, y + 0.22, pz, 0.04, 0.44, 0.04, { rotY: rot, collide: false }); }
    b.box('cabinet', x, y + 0.24, z, 0.4, 0.48, 0.4, { rotY: rot, visual: false });
  };
  const lamp = (x: number, z: number, upstairs = false, o: { color?: number; intensity?: number; range?: number; flicker?: boolean } = {}) => b.light(x, upstairs ? 5.46 : 2.66, z, { intensity: 10, range: 7.5, ...o });

  // ---------------------------------------------------------------- ground + lot
  b.slab('grass', -26, -0.5, -24, 26, -0.02, 24);
  b.slab('asphalt', -26, -0.3, 15, 26, 0.0, 20.2, { surf: 'asphalt' });                       // street
  b.slab('paving', -26, -0.3, 13, 26, 0.03, 15);                                                // sidewalk
  b.slab('paving', 9, -0.3, 1, 13.4, 0.0, 13);                                                  // driveway
  b.slab('paving', -1.1, -0.3, 6, 0.4, 0.0, 13);                                                // front path
  b.slab('paving', 4, -0.3, -8.4, 7.4, 0.0, -6);                                                // back step
  // boundary fences (the far side of the street is a neighbour's wall)
  for (const [x0, z0, x1, z1] of [[-22, -20, 22, -20], [-22, -20, -22, 13], [22, -20, 22, 13]]) b.wall('fence', x0, z0, x1, z1, 0, 2.0, 0.1);
  b.wall('brick', -26, 20.2, 26, 20.2, 0, 2.3, 0.3); b.wall('brick', -24, 13, -24, 20.2, 0, 2.3, 0.3); b.wall('brick', 24, 13, 24, 20.2, 0, 2.3, 0.3);
  b.wall('fence', -24, 13, -22, 13, 0, 2.0, 0.1); b.wall('fence', 22, 13, 24, 13, 0, 2.0, 0.1);
  for (let x = -22; x <= 22; x += 2.2) { b.box('fence', x, 1.0, -20.08, 0.12, 2.1, 0.12, { collide: false }); }
  for (let z = -20; z <= 13; z += 2.2) { b.box('fence', -22.08, 1.0, z, 0.12, 2.1, 0.12, { collide: false }); b.box('fence', 22.08, 1.0, z, 0.12, 2.1, 0.12, { collide: false }); }
  // hedges along the front lawn (waist-high cover)
  for (const [x0, x1] of [[-20, -9.5], [-6.6, -1.6], [0.9, 8.4], [14, 20]]) b.box('grass', (x0 + x1) / 2, 0.5, 12.4, x1 - x0, 1.05, 0.7);
  b.box('grass', -15.5, 0.55, 4, 0.8, 1.1, 5); b.box('grass', 17.5, 0.55, -3, 0.8, 1.1, 6);

  // ---------------------------------------------------------------- floors
  floor('woodFloor', -8, 0, -1.5, 6, 0); floor('woodFloor', -8, -6, -1.5, 0, 0);                // living, dining
  floor('tiles', -1.5, -6, 4, -1, 0); floor('tiles', 4, -6, 8, -1, 0);                           // kitchen, laundry
  floor('woodFloor', -1.5, -1, 2, 6, 0); floor('woodFloor', 2, -1, 8, 1, 0);                     // hall, back hall
  floor('laminate', 2, 1, 8, 6, 0); floor('garageFloor', 8, -6, 14, 1, 0);                       // study, garage
  // upstairs: ceiling layer below, floor finish above, with a hole for the stairs (x 0.8..2, z 0..4.6)
  for (const [x0, z0, x1, z1] of [[-8, -6, 0.8, 6], [2, -6, 8, 6], [0.8, -6, 2, 0], [0.8, 4.6, 2, 6]]) b.slab('ceiling', x0, 2.7, z0, x1, 2.79, z1);
  floor('carpet', -8, 0, -1.5, 6, F1, 0.11); floor('carpet', -8, -6, -1.5, 0, F1, 0.11); floor('carpet', 2, 1, 8, 6, F1, 0.11);
  floor('laminate', -1.5, -6, 0.8, 6, F1, 0.11); floor('laminate', 0.8, -6, 2, 0, F1, 0.11); floor('laminate', 0.8, 4.6, 2, 6, F1, 0.11); floor('laminate', 2, -1, 8, 1, F1, 0.11);
  floor('tiles', 2, -6, 8, -1, F1, 0.11);
  b.slab('ceiling', -8, 5.5, -6, 8, 5.62, 6);                                                     // upstairs ceiling
  b.slab('ceiling', 8, 2.7, -6, 14, 2.78, 1); b.slab('paving', 8, 2.78, -6.1, 14.1, 2.9, 1.1);     // garage ceiling + flat roof
  for (const [cx, cz, sx, sz] of [[11.05, 1.1, 6.3, 0.2], [14.1, -2.5, 0.2, 7.4], [11.05, -6.1, 6.3, 0.2]]) b.box('trim', cx, 3.05, cz, sx, 0.3, sz);

  // ---------------------------------------------------------------- outside walls
  const G = 2.9, U = 2.72;
  wallX('plaster', 6, -8, 8, 0, G, 1, [win(-4.75, 2.4, 0.8, 2.2), door(-0.35, 1.05), win(5, 1.8)]);
  wallX('plaster', -6, -8, 8, 0, G, -1, [{ c: -5, w: 2.2, top: 2.2, kind: 'door' }, win(1.2, 1.6, 1.1, 2.1), door(6)]);
  wallZ('plaster', -8, -6, 6, 0, G, -1, [win(-3, 1.6), win(3, 1.6)]);
  wallZ('plaster', 8, 1, 6, 0, G, 1, [win(3.5, 1.4)]);
  wallZ('plaster', 8, -6, 1, 0, 2.7, 0, [arch(-3.5, 1.6), door(0)]);                              // house <-> garage (with a breakable panel)
  wallX('plasterBlue', 6, -8, 8, F1, U, 1, [win(-4.75, 2.0), win(-0.35, 1.0), win(5, 1.6)]);
  wallX('plaster', -6, -8, 8, F1, U, -1, [win(-5, 1.6), win(0.25, 1.2), win(5, 0.9, 1.3, 2.0)]);
  wallZ('plasterBlue', -8, -6, 6, F1, U, -1, [win(-3, 1.4), win(3, 1.4)]);
  wallZ('plaster', 8, -6, 6, F1, U, 1, [win(0, 1.2, 0.9, 2.15), win(3.5, 1.4)]);
  // garage shell
  wallX('plaster', 1, 8, 14, 0, 2.7, 1, [{ c: 11.2, w: 4, top: 2.25, kind: 'door' }]);
  wallZ('plaster', 14, -6, 1, 0, 2.7, 1, [win(-2.5, 1.2, 1.2, 2.0)]);
  wallX('plaster', -6, 8, 14, 0, 2.7, -1, [door(12.5)]);
  // ---------------------------------------------------------------- inside walls, ground floor
  const H = 2.7;
  wallZ('plasterWarm', -1.5, 0, 6, 0, H, 0, [arch(3.5, 1.6)]);                                    // living | hall
  wallX('plasterWarm', 0, -8, -1.5, 0, H, 0, [arch(-5, 1.8)]);                                    // living | dining
  wallZ('plasterSage', -1.5, -6, 0, 0, H, 0, [arch(-3.5, 1.6)]);                                  // dining | kitchen
  wallX('plaster', -1, -1.5, 8, 0, H, 0, [door(-0.4, 1.0), door(6)]);                             // kitchen, laundry | hall
  wallZ('plasterSage', 4, -6, -1, 0, H, 0, [door(-4)]);                                           // kitchen | laundry
  wallX('plaster', 1, 2, 8, 0, H, 0);                                                             // back hall | study
  wallZ('plaster', 2, 1, 6, 0, H, 0, [door(5.3)]);                                                // hall | study
  // stairs up (north) from the hall, with a cupboard underneath
  b.stairs('woodFloor', 1.4, 0, 4.6, 1.2, F1, 4.6, 'z', -1, 16);
  b.box('plaster', 0.8, 1.0, 0.8, 0.12, 2.0, 1.6); b.box('plaster', 0.8, 0.55, 2.3, 0.12, 1.1, 1.4); b.box('plaster', 1.4, 1.0, 1.55, 1.08, 2.0, 0.12);
  b.box('trim', 0.8, 1.55, 3.75, 0.06, 0.06, 2.2, { rot: new THREE.Euler(Math.atan2(F1, 4.6) * 1, 0, 0), collide: false });
  // ---------------------------------------------------------------- inside walls, upstairs
  const HU = 2.6;
  wallZ('plaster', -1.5, -6, 6, F1, HU, 0, [door(-3.5), door(1.5)]);                              // bedrooms | landing
  wallX('plaster', 0, -8, -1.5, F1, HU, 0, [arch(-5, 1.6)]);                                      // master | kids (with a breakable panel)
  wallZ('plaster', 2, 1, 6, F1, HU, 0);                                                           // stairwell | bedroom 3
  wallX('plaster', 1, 2, 8, F1, HU, 0, [door(5)]);                                                // corridor | bedroom 3
  wallX('plaster', -1, 2, 8, F1, HU, 0, [door(3.2, 0.9)]);                                        // corridor | bathroom
  wallZ('plaster', 2, -6, -1, F1, HU, 0);                                                         // upper hall | bathroom
  // balustrade round the stair opening
  b.box('trim', 0.8, F1 + 0.5, 2.3, 0.08, 1.0, 4.68); b.box('trim', 1.4, F1 + 0.5, 4.6, 1.28, 1.0, 0.08); b.box('trim', 2, F1 + 0.5, 0.5, 0.08, 1.0, 1.0);
  for (const [x, z, sx, sz] of [[0.8, 2.3, 0.12, 4.74], [1.4, 4.6, 1.34, 0.12]]) b.box('doorWood', x, F1 + 1.02, z, sx, 0.05, sz, { collide: false });
  // ---------------------------------------------------------------- roof
  const ang = Math.atan2(2.07, 6.6), len = Math.hypot(6.6, 2.07);
  b.box('roof', 0, 6.62, 3.3, 17.4, 0.14, len, { rot: new THREE.Euler(ang, 0, 0) }); b.box('roof', 0, 6.62, -3.3, 17.4, 0.14, len, { rot: new THREE.Euler(-ang, 0, 0) });
  for (const x of [-8, 8]) {
    const sh = new THREE.Shape(); sh.moveTo(-6.14, 5.6); sh.lineTo(6.14, 5.6); sh.lineTo(0, 7.52); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.24, bevelEnabled: false }).translate(0, 0, -0.12).rotateY(PI / 2).translate(x, 0, 0).toNonIndexed();
    const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getZ(i) / 1.6, p.getY(i) / 1.6);
    b.geom('brick', g);
  }
  b.box('brick', 5.6, 7.3, -2.2, 0.9, 2.2, 0.9); b.box('trim', 5.6, 8.44, -2.2, 1.05, 0.1, 1.05, { collide: false });
  for (const z of [6.3, -6.3]) b.box('trim', 0, 5.52, z * 1.045, 17.3, 0.12, 0.14, { collide: false });       // gutters
  b.box('trim', -0.35, 2.55, 6.85, 2.6, 0.1, 1.5); for (const x of [-1.5, 0.8]) b.box('trim', x, 1.25, 7.5, 0.12, 2.5, 0.12);  // porch

  // ---------------------------------------------------------------- doors (open, close, kick) and things that can be smashed
  const Zr = -PI / 2;
  b.door(-0.875, 0, 6, 0, 1, 1.05); b.door(-0.9, 0, -1, 0, 1, 1.0); b.door(5.525, 0, -1, 0, 1, 0.95); b.door(4, 0, -4.475, Zr, 1, 0.95); b.door(2, 0, 4.825, Zr, 1, 0.95); b.door(8, 0, -0.475, Zr, 1, 0.95);
  b.door(12.025, 0, -6, 0, 1, 0.95); b.door(5.525, 0, -6, 0, 1, 0.95);
  b.door(-1.5, F1, -3.975, Zr, 1, 0.95); b.door(-1.5, F1, 1.025, Zr, 1, 0.95); b.door(4.525, F1, 1, 0, 1, 0.95); b.door(2.75, F1, -1, 0, 1, 0.9);
  b.breakable('planks', -5, 1.1, -6, 2.2, 2.2, 0.07, 0, 240);                 // boarded-up patio door
  b.breakable('plywood', 8, 1.1, -3.5, 1.6, 2.2, 0.1, Zr, 200);               // thin panel between laundry and garage
  b.breakable('plywood', -5, F1 + 1.1, 0, 1.6, 2.2, 0.1, 0, 200);             // thin panel between the two bedrooms

  // ---------------------------------------------------------------- lighting
  lamp(-4.75, 3); lamp(-4.75, -3); lamp(1.2, -3.5, false, { color: 0xf4f6ff }); lamp(-0.35, 3.4); lamp(5, 0, false, { flicker: true, intensity: 8 }); lamp(5, 3.5); lamp(6, -3.5, false, { color: 0xf4f6ff, intensity: 7 });
  lamp(11, -1, false, { color: 0xeaf0ff, intensity: 12, range: 9 }); lamp(11, -4.4, false, { color: 0xeaf0ff, intensity: 9, range: 8 });
  lamp(-4.75, 3, true); lamp(-4.75, -3, true); lamp(-0.35, 2.4, true, { intensity: 8 }); lamp(0.25, -3.5, true, { intensity: 8 }); lamp(5, 3.5, true); lamp(5, -3.5, true, { color: 0xf4f6ff, intensity: 8 }); lamp(5, 0, true, { intensity: 6, range: 6 });

  // ---------------------------------------------------------------- furniture: ground floor
  // living room
  b.box('carpet', -4.9, 0.012, 3.2, 3.4, 0.02, 2.4, { collide: false });
  b.prop('Sofa_01', -4.9, 0, 5.0, PI, { scale: 1.35, surf: 'carpet' }); b.prop('sofa_02', -7.2, 0, 3.0, PI / 2, { scale: 1.1, surf: 'carpet' }); b.prop('ArmChair_01', -2.6, 0, 4.9, -2.4, { surf: 'carpet' });
  b.prop('modern_coffee_table_01', -4.9, 0, 3.3, PI / 2, { scale: 1.1 }); b.prop('painted_wooden_cabinet', -4.9, 0, 0.46, 0); b.prop('Television_01', -4.9, 1.18, 0.5, 0, { scale: 1.7, collide: false });
  b.prop('wooden_bookshelf_worn', -2.0, 0, 1.1, -PI / 2); b.prop('side_table_01', -7.45, 0, 5.4, 0);
  b.prop('hanging_picture_frame_01', -7.82, 1.6, 4.6, PI / 2, { collide: false }); b.prop('hanging_picture_frame_02', -2.9, 1.6, 0.1, 0, { collide: false }); b.prop('throw_pillows_01', -4.7, 0.52, 5.0, PI, { collide: false, scale: 0.9 });
  // dining room
  b.prop('WoodenTable_01', -5, 0, -3, 0, { scale: 1.42 });
  for (const [x, z, r] of [[-5.9, -3.75, PI], [-5, -3.75, PI], [-4.1, -3.75, PI], [-5.9, -2.25, 0], [-5, -2.25, 0], [-4.1, -2.25, 0]]) chair(x, z, r);
  b.prop('drawer_cabinet', -7.7, 0, -0.9, PI / 2, { scale: 0.75 }); b.prop('hanging_picture_frame_01', -3.6, 1.55, -0.1, PI, { collide: false }); b.prop('potted_plant_04', -5, 0.79, -3, 0, { collide: false, scale: 1.4 });
  // kitchen: counters along the north wall, an island, fridge and cooker
  b.box('cabinet', 1.4, 0.44, -5.55, 4.6, 0.88, 0.6); b.box('counter', 1.4, 0.9, -5.52, 4.7, 0.05, 0.68); b.box('cabinet', 1.4, 1.85, -5.68, 4.6, 0.7, 0.34);
  b.box('cabinet', 0.9, 0.44, -3.1, 2.2, 0.88, 0.85); b.box('counter', 0.9, 0.905, -3.1, 2.4, 0.05, 1.0);
  b.box('appliance', 3.6, 0.92, -1.42, 0.72, 1.84, 0.7); b.box('trim', 3.6, 0.92, -1.79, 0.03, 1.2, 0.03, { collide: false }); b.prop('electric_stove', -1.1, 0, -5.5, 0, { scale: 1.02, surf: 'metal' });
  b.box('appliance', 2.4, 0.905, -5.5, 0.6, 0.03, 0.42, { collide: false }); b.prop('wall_clock', 3.92, 1.9, -3.2, -PI / 2, { collide: false });
  // laundry
  for (const z of [-5.55, -4.9]) b.box('appliance', 7.6, 0.44, z, 0.62, 0.86, 0.6); b.prop('steel_frame_shelves_01', 4.35, 0, -2.2, PI / 2, { scale: 0.085, surf: 'metal' }); b.prop('cardboard_box_01', 7.5, 0, -1.6, 0.4, { scale: 1.3 });
  // hall
  b.prop('side_table_01', -1.15, 0, 5.3, PI / 2); b.prop('hanging_picture_frame_02', -1.4, 1.6, 1.4, PI / 2, { collide: false }); b.prop('wall_clock', 0.72, 1.9, 0.9, -PI / 2, { collide: false });
  b.prop('painted_wooden_cabinet', 5, 0, 0.62, 0, { scale: 0.9 });
  // study
  b.prop('metal_office_desk', 5, 0, 5.3, 0); chair(5, 4.5, 0); b.prop('wooden_bookshelf_worn', 7.65, 0, 1.9, -PI / 2); b.prop('wooden_bookshelf_worn', 3.2, 0, 1.38, 0);
  b.prop('ArmChair_01', 6.9, 0, 4.2, -1.9, { surf: 'carpet' }); b.prop('hanging_picture_frame_01', 2.1, 1.6, 3.2, PI / 2, { collide: false }); b.box('carpet', 5, 0.012, 3.6, 2.8, 0.02, 2, { collide: false });
  // garage (site A)
  b.prop('covered_car', 10.4, 0, -2.6, 0.04, { surf: 'metal' }); b.prop('steel_frame_shelves_01', 13.65, 0, -4.6, -PI / 2, { scale: 0.09, surf: 'metal' }); b.prop('steel_frame_shelves_01', 13.65, 0, -0.4, -PI / 2, { scale: 0.09, surf: 'metal' });
  b.prop('metal_tool_chest', 12.9, 0, -5.6, 0, { scale: 1.3, surf: 'metal' }); b.box('planks', 9.6, 0.88, -5.6, 2.4, 0.07, 0.7); for (const x of [8.5, 10.7]) b.box('steelDark', x, 0.42, -5.6, 0.06, 0.84, 0.6);
  b.prop('wooden_crate_02', 12.6, 0, -2.2, 0.3, { scale: 1.5 }); b.prop('wooden_military_crate', 12.7, 0, 0.2, 0.1, { scale: 1.2 }); b.prop('cardboard_box_01', 9.0, 0, 0.4, 0.7, { scale: 1.5 }); b.prop('cardboard_box_01', 8.6, 0, -4.4, 0.2, { scale: 1.3 });
  for (let i = 0; i < 3; i++) b.prop('old_tyre', 8.55, 0.085 + i * 0.165, -3.2, 0, { rot: new THREE.Euler(PI / 2, 0, i), surf: 'rubber', scale: 1.15 }); b.prop('metal_jerrycan', 9.5, 0.92, -5.6, 0.5, { collide: false }); b.prop('propane_tank', 13.5, 0, -2.9, 0, { surf: 'metal' });

  // ---------------------------------------------------------------- furniture: upstairs
  // master bedroom (site B)
  b.prop('GothicBed_01', -6.9, F1, 3, PI / 2, { scale: 1.05, surf: 'carpet' }); b.prop('ClassicNightstand_01', -7.6, F1, 1.5, PI / 2); b.prop('ClassicNightstand_01', -7.6, F1, 4.5, PI / 2);
  b.prop('drawer_cabinet', -3.2, F1, 0.4, 0); b.prop('ArmChair_01', -2.3, F1, 5.1, -2.3, { surf: 'carpet' }); b.prop('painted_wooden_cabinet', -5.2, F1, 5.6, PI); b.prop('hanging_picture_frame_02', -7.82, F1 + 1.75, 3, PI / 2, { collide: false });
  b.box('carpet', -4.4, F1 + 0.012, 3, 2.2, 0.02, 3, { collide: false, surf: 'carpet' });
  // kids' room
  b.prop('GothicBed_01', -6.95, F1, -4.2, PI / 2, { scale: 0.9, surf: 'carpet' }); b.prop('wooden_bookshelf_worn', -4.2, F1, -0.4, 0, { scale: 0.85 }); b.prop('WoodenTable_01', -2.1, F1, -4.7, PI / 2, { scale: 0.95 }); chair(-2.8, -4.7, -PI / 2, F1);
  b.prop('cardboard_box_01', -6.9, F1, -1.0, 0.5, { scale: 1.3 }); b.prop('Television_01', -2.1, F1 + 0.53, -4.3, -PI / 2, { collide: false }); b.prop('hanging_picture_frame_01', -5.5, F1 + 1.6, -5.82, 0, { collide: false });
  // landing + upper hall
  b.prop('side_table_01', -1.1, F1, 5.5, PI / 2); b.prop('wooden_bookshelf_worn', 1.6, F1, -3.5, -PI / 2, { scale: 0.9 }); b.prop('ArmChair_01', -0.6, F1, -4.8, 0.5, { surf: 'carpet' });
  // bedroom 3
  b.prop('GothicBed_01', 6.9, F1, 3.8, -PI / 2, { scale: 0.95, surf: 'carpet' }); b.prop('ClassicNightstand_01', 7.6, F1, 2.2, -PI / 2); b.prop('drawer_cabinet', 2.5, F1, 3.4, PI / 2, { scale: 0.9 }); b.prop('painted_wooden_cabinet', 4.2, F1, 5.6, PI);
  // bathroom
  b.box('porcelain', 7.2, F1 + 0.3, -3.3, 0.8, 0.6, 1.75); b.box('ceiling', 7.2, F1 + 0.59, -3.3, 0.62, 0.03, 1.55, { collide: false });
  b.box('cabinet', 4.6, F1 + 0.42, -5.6, 1.2, 0.84, 0.5); b.box('porcelain', 4.6, F1 + 0.87, -5.6, 1.26, 0.06, 0.56); b.box('appliance', 4.6, F1 + 1.55, -5.84, 1.0, 0.8, 0.03, { collide: false });
  b.box('porcelain', 2.5, F1 + 0.22, -5.2, 0.4, 0.44, 0.6); b.box('porcelain', 2.5, F1 + 0.6, -5.55, 0.42, 0.42, 0.18);

  // ---------------------------------------------------------------- yards
  b.slab('deck', -8, -0.1, -10, -1, 0.1, -6.1); b.slab('deck', -8.4, -0.1, -10.4, -0.6, 0.0, -10);
  b.prop('wooden_picnic_table', -4.6, 0.1, -8.1, PI / 2); b.prop('planter_box_01', -7.5, 0.1, -9.6, 0, { scale: 1.2 }); b.prop('planter_box_01', -1.6, 0.1, -9.6, 0, { scale: 1.2 });
  b.box('appliance', 0.2, 0.5, -8.6, 1.1, 1.0, 0.6, { surf: 'metal' }); b.prop('propane_tank', 1.1, 0, -8.6, 0, { surf: 'metal' });
  b.prop('metal_trash_can', 15.2, 0, 0.4, PI / 2, { surf: 'metal' }); b.prop('planter_box_01', -6.4, 0, 6.6, 0, { scale: 1.3 }); b.prop('planter_box_01', -3, 0, 6.6, 0, { scale: 1.3 }); b.prop('planter_box_01', 5, 0, 6.6, 0, { scale: 1.3 });
  b.prop('covered_car', 11.3, 0, 8.2, PI + 0.05, { surf: 'metal' });
  b.prop('street_lamp_01', -11, 0.03, 14.2, PI / 2, { surf: 'metal' }); b.prop('street_lamp_01', 16, 0.03, 14.2, PI / 2, { surf: 'metal' });
  b.box('fence', 1.6, 0.6, 13.6, 0.1, 1.2, 0.1); b.box('appliance', 1.6, 1.25, 13.6, 0.24, 0.2, 0.42, { surf: 'metal' });                 // mailbox
  // garden shed
  b.wall('fence', 15, -17.4, 19.4, -17.4, 0, 2.2, 0.1); b.wall('fence', 15, -13.6, 19.4, -13.6, 0, 2.2, 0.1, [{ at: 1.2, width: 1.1, top: 2.0 }]); b.wall('fence', 15, -17.4, 15, -13.6, 0, 2.2, 0.1); b.wall('fence', 19.4, -17.4, 19.4, -13.6, 0, 2.2, 0.1);
  b.slab('paving', 15, -0.2, -17.4, 19.4, 0.0, -13.6); b.box('corrugated', 17.2, 2.3, -15.5, 4.9, 0.08, 4.3, { rot: new THREE.Euler(0.06, 0, 0) });
  b.prop('wooden_crate_02', 18.6, 0, -16.6, 0.2, { scale: 1.4 }); b.prop('Barrel_01', 18.8, 0, -14.4, 0, { surf: 'metal' });
  // back-yard cover
  b.prop('wooden_military_crate', 9, 0, -11.5, 0.5, { scale: 1.5 }); b.prop('wooden_crate_02', 9.2, 0, -12.6, 1.3, { scale: 1.5 }); b.prop('Barrel_01', -13, 0, -12, 0, { surf: 'metal' }); b.prop('Barrel_01', -13.7, 0, -11.6, 1, { surf: 'metal' });
  b.box('fence', -12, 0.6, -15.5, 4, 1.2, 0.1); b.box('fence', 3, 0.6, -14, 0.1, 1.2, 4);
  b.box('brick', -14, 0.5, 8.5, 2.6, 1.0, 0.5); b.box('trim', -14, 1.03, 8.5, 2.75, 0.06, 0.6, { collide: false });                          // low garden wall

  // ---------------------------------------------------------------- game data
  b.spawn.pos.set(-10, 0.03, 14); b.spawn.yaw = -0.6;
  b.spawnAt('t0', [[-12, 15.6], [-10, 16.8], [-14, 16.8], [-8, 15.6], [-13, 14], [-9.5, 14]], 0.03);
  b.spawnAt('t1', [[14, -14.6], [12, -16], [16.5, -11.5], [10.5, -15], [17.5, -9.5], [13, -11.8]]);
  b.spawnAt('def', [[10.5, 0.2], [13, -4]]); b.spawnAt('def', [[-4, 2], [-5.6, 4.9], [0.2, -3.5], [5, 3]], F1);
  b.spawnAt('ffa', [[-12, 15.6], [14, -14.6], [-17, -15], [18, 9], [-17, 6], [-4.6, -12.6], [11, -3.6], [-4.75, 2.2], [5, 4.2], [16, 15.6]]); b.spawnAt('ffa', [[-4, 2.4], [-4.5, -3], [5, 3.2], [0, -4]], F1);
  b.site('A', 8.3, -5.7, 13.7, 0.7, 0); b.site('B', -7.7, 0.3, -1.8, 5.7, F1);
}

export const HOUSE: MapDef = {
  id: 'house', name: 'SUBURBAN HOUSE', subtitle: 'Family home · Daytime', blurb: 'A two-storey house with a garage and gardens. Bomb sites in the garage and the master bedroom.',
  models: ['Sofa_01', 'sofa_02', 'ArmChair_01', 'modern_coffee_table_01', 'Television_01', 'wooden_bookshelf_worn', 'steel_frame_shelves_01', 'WoodenTable_01', 'painted_wooden_cabinet', 'drawer_cabinet', 'GothicBed_01',
    'ClassicNightstand_01', 'side_table_01', 'potted_plant_04', 'hanging_picture_frame_01', 'hanging_picture_frame_02', 'metal_office_desk', 'wooden_picnic_table', 'covered_car', 'metal_tool_chest',
    'cardboard_box_01', 'propane_tank', 'metal_trash_can', 'planter_box_01', 'street_lamp_01', 'wall_clock', 'throw_pillows_01', 'electric_stove', 'wooden_crate_02', 'wooden_military_crate', 'Barrel_01', 'old_tyre', 'metal_jerrycan'],
  hdr: '/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr', sky: '/hdri/kloofendal_48d_partly_cloudy_puresky_bg.jpg',
  sunDir: new THREE.Vector3(0.553, 0.743, 0.377), sunColor: 0xfff0d8, sunIntensity: 3.9, envIntensity: 0.8, fill: 1.2, fog: [0xb9c8d6, 0.0045],
  grade: { contrast: 0.1, saturation: 0.02, brightness: 0.0 }, training: false, build,
  menuShots: [[[-13, 1.7, 17.5], [-8, 1.9, 16.5], [1, 3, 5]], [[-7.2, 1.5, 5.4], [-6.4, 1.5, 1.6], [-3, 1.1, 3.4]], [[13.2, 1.6, 9], [12.6, 1.6, 4.5], [10.5, 1, -3]], [[-0.8, 4.5, 5.2], [-0.9, 4.5, 1.5], [-5, 3.6, 3]], [[-11, 1.6, -13], [-6, 1.8, -12], [-3, 1.5, -5]]],
};
