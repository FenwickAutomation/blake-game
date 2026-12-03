// TRAINING COMPOUND - walled yard with a firing range, a plywood killhouse and a catwalk.
import * as THREE from 'three';
import type { LevelBuilder } from '../sim/builder';
import type { MatName } from '../sim/mats';
import type { MapDef } from './index';

function sign(text: string, w: number, h: number, bg = '#1d2126', fg = '#f2efe6', stripe = '#ffb238') {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
  const g = c.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = stripe; g.fillRect(0, 0, c.width, 14); g.fillRect(0, c.height - 14, c.width, 14);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = c.height * 0.5; g.font = `700 ${size}px Rajdhani, Arial, sans-serif`;
  while (g.measureText(text).width > c.width * 0.86) { size -= 4; g.font = `700 ${size}px Rajdhani, Arial, sans-serif`; }
  g.fillText(text, c.width / 2, c.height / 2 + 4);
  // light grime
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.fillRect(Math.random() * c.width, Math.random() * c.height, 3, 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0.3 }));
  m.receiveShadow = true;
  return m;
}

export function buildKillhouse(b: LevelBuilder) {
  const WALL_H = 2.8, T = 0.12;
  // ---- ground + perimeter ------------------------------------------------
  b.slab('asphalt', -30, -0.5, -24, 30, 0, 24);
  const P = 4.4;
  b.wall('concreteWall', -22, -16, 22, -16, 0, P, 0.5);
  b.wall('concreteWall', -22, 16, 22, 16, 0, P, 0.5);
  b.wall('concreteWall', -22, -16, -22, 16, 0, P, 0.5);
  b.wall('concreteWall', 22, -16, 22, 16, 0, P, 0.5);
  // coping + buttresses for silhouette
  for (const z of [-16, 16]) b.box('steelDark', 0, P + 0.06, z, 44.6, 0.12, 0.62, { collide: false });
  for (const x of [-22, 22]) b.box('steelDark', x, P + 0.06, 0, 0.62, 0.12, 32.6, { collide: false });
  for (let x = -18; x <= 18; x += 6) { b.box('concreteWall', x, P / 2, -15.6, 0.6, P, 0.5); b.box('concreteWall', x, P / 2, 15.6, 0.6, P, 0.5); }
  for (let z = -12; z <= 12; z += 6) { b.box('concreteWall', -21.6, P / 2, z, 0.5, P, 0.6); b.box('concreteWall', 21.6, P / 2, z, 0.5, P, 0.6); }

  // ---- firing range (west strip) ----------------------------------------
  b.slab('concreteFloor', -21.7, -0.2, 8.2, -11, 0.03, 13.2);                 // firing line pad
  b.wall('paintedWhite', -10.6, -15.7, -10.6, 7, 0, 1.25, 0.3);                // lane divider
  b.box('hazard', -10.6, 1.29, -4.35, 0.34, 0.06, 22.7, { collide: false });
  b.slab('rubber', -21.7, 0, -15.7, -10.8, 3.4, -15.2);                         // backstop
  // bench with posts and canopy
  for (const x of [-19.5, -16.2, -12.9]) {
    b.box('planks', x, 0.98, 8.6, 2.3, 0.07, 0.7);
    b.box('plywoodDark', x, 0.48, 8.35, 2.2, 0.95, 0.08);
    b.box('steelDark', x - 1.1, 0.48, 8.7, 0.07, 0.96, 0.5); b.box('steelDark', x + 1.1, 0.48, 8.7, 0.07, 0.96, 0.5);
  }
  for (const x of [-21.2, -17.85, -14.55, -11.2]) { b.box('steelDark', x, 1.5, 8.3, 0.12, 3.0, 0.12); b.box('steelDark', x, 1.5, 12.9, 0.12, 3.0, 0.12); b.box('steelDark', x, 3.02, 10.6, 0.1, 0.14, 4.9, { collide: false }); }
  b.box('corrugated', -16.2, 3.14, 10.6, 10.9, 0.06, 5.4);
  // lane distance markers
  const laneSigns: [string, number][] = [['10 M', -1.4], ['20 M', -8], ['25 M', -13.5]];
  for (const [txt, z] of laneSigns) b.decor(() => { const s = sign(txt, 0.9, 0.36); s.position.set(-10.76, 0.8, z); s.rotation.y = -Math.PI / 2; return s; });
  for (const x of [-19.5, -16.2, -12.9]) { b.target(x, 0, -1.4, 0, 'range'); b.target(x + 0.9, 0, -8, 0, 'range'); b.target(x - 0.6, 0, -13.5, 0, 'range'); }
  b.decor(() => { const s = sign('FIRING RANGE', 3.2, 0.6); s.position.set(-16.2, 3.6, 8.22); return s; });

  // ---- killhouse ----------------------------------------------------------
  const X0 = -6, X1 = 14, Z0 = -12, Z1 = 6;
  b.slab('concreteFloor', X0 - 0.3, -0.2, Z0 - 0.3, X1 + 0.3, 0.03, Z1 + 0.3);
  const W: MatName = 'plywood';
  // outer walls (door = 1.2 wide x 2.1; window = sill 1.0 to 2.0)
  b.wall(W, X0, Z1, X1, Z1, 0, WALL_H, T, [{ at: 4, width: 1.2 }, { at: 16.6, width: 1.8, bottom: 0.95, top: 2.1 }]);
  b.wall(W, X0, Z0, X1, Z0, 0, WALL_H, T, [{ at: 16, width: 1.2 }]);
  b.wall(W, X0, Z1, X0, Z0, 0, WALL_H, T, [{ at: 9, width: 1.6, bottom: 1.0, top: 2.0 }]);
  b.wall(W, X1, Z1, X1, Z0, 0, WALL_H, T, [{ at: 6, width: 1.2 }]);
  // inner walls
  b.wall('plywoodDark', 2, Z1, 2, Z0, 0, WALL_H, T, [{ at: 4, width: 1.2 }, { at: 14, width: 1.2 }]);
  b.wall(W, X0, -3, 2, -3, 0, WALL_H, T, [{ at: 4, width: 1.2 }]);
  b.wall(W, 2, -4, X1, -4, 0, WALL_H, T, [{ at: 4, width: 1.2 }, { at: 9, width: 1.4, bottom: 1.0, top: 2.0 }]);
  b.wall('paintedBlue', 8, Z1, 8, 0, 0, WALL_H, 0.2);
  b.wall('paintedWhite', -2, -12, -2, -8.2, 0, WALL_H, 0.2);
  // timber studs + top plates (make the plywood read as built walls)
  for (let x = X0; x <= X1; x += 2) { b.box('planks', x, WALL_H / 2, Z1 + 0.1, 0.09, WALL_H, 0.09, { collide: false }); b.box('planks', x, WALL_H / 2, Z0 - 0.1, 0.09, WALL_H, 0.09, { collide: false }); }
  for (let z = Z0; z <= Z1; z += 2) { b.box('planks', X0 - 0.1, WALL_H / 2, z, 0.09, WALL_H, 0.09, { collide: false }); b.box('planks', X1 + 0.1, WALL_H / 2, z, 0.09, WALL_H, 0.09, { collide: false }); }
  b.box('planks', 4, WALL_H + 0.04, Z1, 20.3, 0.08, 0.2, { collide: false }); b.box('planks', 4, WALL_H + 0.04, Z0, 20.3, 0.08, 0.2, { collide: false });
  b.box('planks', X0, WALL_H + 0.04, -3, 0.2, 0.08, 18.3, { collide: false }); b.box('planks', X1, WALL_H + 0.04, -3, 0.2, 0.08, 18.3, { collide: false });
  // rafters over the open southern rooms (cast striped shadows)
  for (let x = X0 + 1; x < X1; x += 2) if (Math.abs(x - 2) > 1.2) b.box('planks', x, WALL_H + 0.16, 1.2, 0.07, 0.16, 9.8, { collide: false });
  // roof over the northern rooms
  b.box('corrugated', 4, WALL_H + 0.3, -8, 20.6, 0.06, 8.6);
  for (let x = X0; x <= X1; x += 2.5) b.box('planks', x, WALL_H + 0.18, -8, 0.09, 0.18, 8.4, { collide: false });
  // room furniture / cover
  b.box('plywoodDark', -3.5, 0.55, 2.2, 1.6, 1.1, 0.5);                 // low cover SW room
  b.box('plywoodDark', 5, 0.55, 3.2, 0.5, 1.1, 1.8);
  b.box('plywoodDark', 11.2, 0.55, -8.6, 2.0, 1.1, 0.5);
  b.box('planks', -4.2, 0.45, -9.5, 1.4, 0.9, 0.8);
  b.prop('wooden_military_crate', 11, 0.03, 3.4, 0.5); b.prop('wooden_military_crate', 11.1, 0.49, 3.45, 0.62);
  b.prop('wooden_crate_02', -0.2, 0.03, -10.6, 1.2); b.prop('Barrel_01', 3.1, 0.03, -11.1, 0.4, { surf: 'metal' });
  b.prop('Barrel_01', 12.9, 0.03, -5, 2, { surf: 'metal' }); b.prop('ammo_box', -3.5, 1.1, 2.2, 0.5, { collide: false });
  // course targets
  b.target(-4.6, 0, -1.6, Math.PI * 0.75); b.target(0.9, 0, 4.9, Math.PI * 1.25);
  b.target(-5, 0, -11, Math.PI * 0.8); b.target(-3, 0, -6.4, Math.PI * 0.5); b.target(0.8, 0, -4, Math.PI * 1.4);
  b.target(4.2, 0, -11, Math.PI * 0.9); b.target(12.6, 0, -10.4, Math.PI * 1.25); b.target(8, 0, -6.2, Math.PI);
  b.target(12.8, 0, 4.8, Math.PI * 1.3); b.target(9.4, 0, 0.4, Math.PI * 0.9); b.target(6.6, 0, -2.6, Math.PI * 0.6); b.target(3.3, 0, 5, Math.PI * 1.1);
  // signs
  b.decor(() => { const s = sign('KILLHOUSE · ENTRY', 2.4, 0.5); s.position.set(-2, 2.48, Z1 + 0.075); return s; });
  b.decor(() => { const s = sign('EXIT', 1.1, 0.4, '#1e3a2a'); s.position.set(X1 + 0.075, 2.4, 0); s.rotation.y = Math.PI / 2; return s; });
  const rooms: [string, number, number, number][] = [['A1', -5.93, -0.5, Math.PI / 2], ['A2', -5.93, -10.5, Math.PI / 2], ['B1', 13.93, 4, -Math.PI / 2], ['B2', 13.93, -10, -Math.PI / 2]];
  for (const [t, x, z, r] of rooms) b.decor(() => { const s = sign(t, 0.6, 0.4); s.position.set(x, 2.3, z); s.rotation.y = r; return s; });

  // ---- catwalk over the centre wall --------------------------------------
  const CY = 3.25;
  b.box('metalPlate', 2, CY - 0.05, 1.2, 2.2, 0.1, 9.8);
  b.stairs('metalPlate', 2, 0, 11.6, 1.5, CY, 5.5, 'z', -1);
  for (const x of [0.95, 3.05]) {
    b.box('steelDark', x, CY + 1.05, 1.2, 0.06, 0.06, 9.8); b.box('steelDark', x, CY + 0.55, 1.2, 0.04, 0.04, 9.8, { collide: false });
    for (let z = -3.6; z <= 6.1; z += 1.62) b.box('steelDark', x, CY + 0.52, z, 0.06, 1.06, 0.06, { collide: false });
    for (const z of [-3.5, 6.3]) b.box('steelDark', x, CY / 2, z, 0.12, CY, 0.12);
    // stair stringers + handrail
    const g = new THREE.Vector3(x, 0, 11.6), len = Math.hypot(CY, 5.5), ang = Math.atan2(CY, 5.5);
    for (const [off, th] of [[1.0, 0.06], [-0.1, 0.16]] as [number, number][]) b.box('steelDark', g.x, CY / 2 + off, 11.6 - 5.5 / 2, 0.06, th, len, { rot: new THREE.Euler(ang, 0, 0), collide: false });
  }
  b.box('steelDark', 2, CY + 1.05, -3.7, 2.2, 0.06, 0.06); b.box('steelDark', 2, CY + 0.55, -3.7, 2.2, 0.04, 0.04, { collide: false });
  b.box('hazard', 2, 0.035, 11.9, 1.6, 0.012, 0.5, { collide: false });

  // ---- yard dressing -------------------------------------------------------
  b.prop('concrete_road_barrier', -4.5, 0, 10.2, 0.1, { surf: 'concrete' }); b.prop('concrete_road_barrier', -2.6, 0, 10.5, -0.12, { surf: 'concrete' });
  b.prop('concrete_road_barrier', 7.5, 0, 9.6, 0.3, { surf: 'concrete' }); b.prop('concrete_road_barrier', 16.5, 0, 2.5, 1.45, { surf: 'concrete' });
  b.prop('concrete_road_barrier', 16.8, 0, -1.2, 1.7, { surf: 'concrete' });
  b.prop('wooden_crate_02', 9.5, 0, 12.4, 0.2, { scale: 1.6 }); b.prop('wooden_crate_02', 9.7, 0.73, 12.5, 1.4, { scale: 1.3 }); b.prop('wooden_crate_02', 11.4, 0, 13.2, 1.7, { scale: 1.6 });
  b.prop('wooden_military_crate', -8.5, 0, 12.6, 0.1, { scale: 1.3 }); b.prop('wooden_military_crate', -8.4, 0.6, 12.6, 0.25, { scale: 1.3 });
  b.prop('Barrel_01', 5.2, 0, 13.8, 0, { surf: 'metal' }); b.prop('Barrel_01', 5.95, 0, 13.5, 1, { surf: 'metal' }); b.prop('Barrel_01', 5.5, 0, 14.5, 2, { surf: 'metal' });
  b.prop('Barrel_01', -9.4, 0, -14.6, 0.6, { surf: 'metal' }); b.prop('Barrel_01', 19.6, 0, 13.6, 2.6, { surf: 'metal' });
  for (let i = 0; i < 4; i++) b.prop('old_tyre', 14.5 + (i % 2) * 0.05, 0.085 + i * 0.165, 12.8, 0, { rot: new THREE.Euler(Math.PI / 2, 0, i * 0.7), surf: 'rubber', scale: 1.15 });
  for (let i = 0; i < 3; i++) b.prop('old_tyre', 15.4, 0.085 + i * 0.165, 13.3, 0, { rot: new THREE.Euler(Math.PI / 2, 0, i * 1.1), surf: 'rubber', scale: 1.15 });
  b.prop('old_tyre', 16.1, 0.34, 12.6, 0, { rot: new THREE.Euler(0.25, 0.5, 0), surf: 'rubber', scale: 1.15 });
  b.prop('metal_jerrycan', -9.1, 0, 11.6, 0.4, { surf: 'metal' }); b.prop('metal_jerrycan', -9.5, 0, 11.4, 1.3, { surf: 'metal' });
  b.prop('ammo_box', -16.2, 1.02, 8.6, 0.3, { collide: false }); b.prop('ammo_box', -19.9, 1.02, 8.7, 1.4, { collide: false });
  // storage containers (east side)
  const container = (x: number, y: number, z: number, rot: number) => {
    b.box('corrugated', x, y + 1.3, z, 2.44, 2.6, 6.06, { rotY: rot });
    b.box('steelDark', x, y + 2.63, z, 2.5, 0.08, 6.1, { rotY: rot, collide: false }); b.box('steelDark', x, y + 0.06, z, 2.5, 0.12, 6.1, { rotY: rot, collide: false });
  };
  container(19.2, 0, -8.5, 0); container(16.4, 0, -12.2, Math.PI / 2 + 0.06); container(19.1, 2.72, -9.1, 0.12);
  // light masts
  for (const [x, z] of [[-20.8, 14.8], [20.8, 14.8], [20.8, -14.8], [-9.9, 14.9]]) {
    b.box('steelDark', x, 3.2, z, 0.14, 6.4, 0.14); b.box('steelDark', x - Math.sign(x) * 0.4, 6.35, z - Math.sign(z) * 0.4, 0.9, 0.1, 0.9, { collide: false, rotY: Math.PI / 4 });
  }
  b.light(-2, 2.8, -7.6, { intensity: 11, range: 9 }); b.light(8, 2.8, -8, { intensity: 11, range: 9, flicker: true }); b.light(-16.2, 2.93, 10.6, { intensity: 9, range: 8 });
  b.spawn.pos.set(-7.5, 0, 12.2); b.spawn.yaw = 0.35;
  b.door(-2.6, 0.03, 6, 0, 1, 1.2); b.door(9.4, 0.03, -12, 0, 1, 1.2); b.door(14, 0.03, -0.6, -Math.PI / 2, 1, 1.2);
  b.breakable('plywood', -2, 1.08, -3, 1.2, 2.1, 0.08, 0, 200);   // boarded doorway between rooms A1 and A2
  // ---- game mode data -------------------------------------------------------
  // the two teams start in opposite corners with the killhouse between them (no line of sight)
  b.spawnAt('t0', [[-19.4, 14.4], [-17.4, 14.6], [-15.4, 14.4], [-13.4, 14.6], [-18.4, 11.2], [-14.4, 11.2]]);
  b.spawnAt('t1', [[5, -14.3], [7, -14.7], [9, -14.3], [11, -14.7], [13, -14.3], [3, -14.7]]);
  b.spawnAt('def', [[-4.4, -8.6], [-3.2, -5.2], [10.6, -6.2], [12.4, -9.4], [5, -9], [0.4, -7]], 0.03);
  b.spawnAt('ffa', [[-7.5, 12.4], [19.2, 8], [-19, 11], [-16.2, -6], [18.4, -3], [8, 13.6], [-8.4, -13.6], [10.8, 2.6], [-3.4, -0.4], [5, -8.6], [-4.2, -6.2], [16.6, 13.4]]);
  b.site('A', -5.8, -11.8, -2.3, -6.6, 0.03); b.site('B', 8.6, -11.8, 13.8, -4.3, 0.03);
}

export const COMPOUND: MapDef = {
  id: 'compound', name: 'TRAINING COMPOUND', subtitle: 'Live-fire killhouse · Daytime', blurb: 'A walled training yard with a firing range and a plywood killhouse. Small and fast.',
  models: ['wooden_crate_02', 'Barrel_01', 'concrete_road_barrier', 'old_tyre', 'metal_jerrycan', 'wooden_military_crate', 'ammo_box'],
  hdr: '/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr', sky: '/hdri/kloofendal_48d_partly_cloudy_puresky_bg.jpg',
  sunDir: new THREE.Vector3(0.553, 0.743, 0.377), sunColor: 0xfff1dc, sunIntensity: 3.6, envIntensity: 0.75, fill: 1.25, fog: [0xaebfd0, 0.006],
  grade: { contrast: 0.08, saturation: -0.08, brightness: -0.01 }, training: true, build: buildKillhouse,
  menuShots: [[[-6.5, 1.6, 14.6], [-3.5, 1.75, 13.6], [2.5, 2.2, 5]], [[2.6, 5.0, 6.5], [2.2, 5.0, 2.5], [9, 0.2, -5]], [[-17.6, 1.45, 12.4], [-15.8, 1.45, 10.4], [-16, 1.1, -12]], [[11.8, 1.5, -6.6], [8.4, 1.5, -7.4], [3, 1.2, -10.5]]],
};
