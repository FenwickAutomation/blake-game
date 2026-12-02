import * as THREE from 'three';
import type { Assets } from '../core/assets';
import type { Gfx } from '../gfx/renderer';
import { LevelBuilder, type LevelData } from './builder';
import { SURFACES } from './materials';
import type { Surface } from '../core/audio';
import { KILLHOUSE_INFO, buildKillhouse } from './maps/killhouse';
import { NavGrid } from './nav';

export interface RayHit { point: THREE.Vector3; normal: THREE.Vector3; dist: number; surf: Surface; /** true when the ray hit the inside of a surface (it started inside something) */ back: boolean }
const _ray = new THREE.Ray();

/** A loaded, playable map: scenery, lighting, sky and collision queries. */
export class Level {
  data!: LevelData;
  sun!: THREE.DirectionalLight;
  nav!: NavGrid;
  info = KILLHOUSE_INFO;
  private lamps: { light: THREE.PointLight; base: number; flicker: boolean }[] = [];

  static async load(assets: Assets, gfx: Gfx): Promise<Level> {
    const lv = new Level();
    const info = lv.info;
    const [hdr, sky] = await Promise.all([assets.hdr(info.hdr), assets.textureAsync(info.sky), assets.loadModels(info.models)]);
    const b = new LevelBuilder(assets);
    buildKillhouse(b);
    lv.data = b.build();
    lv.nav = new NavGrid(lv, lv.data.spawn.pos);
    await assets.settled();
    const scene = gfx.scene;
    scene.add(lv.data.group);

    // Sky + image-based lighting
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(gfx.renderer);
    scene.environment = pm.fromEquirectangular(hdr).texture;
    hdr.dispose(); pm.dispose();
    sky.mapping = THREE.EquirectangularReflectionMapping; sky.colorSpace = THREE.SRGBColorSpace;
    scene.background = sky; scene.backgroundIntensity = 1.0;
    scene.environmentIntensity = 0.75;
    scene.fog = new THREE.FogExp2(0xaebfd0, 0.006);

    // Sun
    const sun = lv.sun = new THREE.DirectionalLight(0xfff1dc, 3.6);
    sun.position.copy(info.sunDir).multiplyScalar(60);
    sun.castShadow = true;
    const sc = sun.shadow.camera; sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 5; sc.far = 130;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035; sun.shadow.radius = 2.2;
    scene.add(sun, sun.target);
    // Soft fill standing in for light bouncing off the ground and walls.
    const fill = new THREE.HemisphereLight(0xcfdcf0, 0x8d8474, 1.25);
    scene.add(fill);
    gfx.registerSun(sun);

    // Work lamps under the killhouse roof
    const lampGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.1, 16);
    for (const [x, z, flicker] of [[-2, -7.6, false], [8, -8, true], [-16.2, 10.6, false]] as [number, number, boolean][]) {
      const y = x < -10 ? 2.95 : 2.82;
      const mat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 5, roughness: 0.5 });
      const m = new THREE.Mesh(lampGeo, mat); m.position.set(x, y, z); scene.add(m); lv.data.group.add(m);
      const l = new THREE.PointLight(0xffd3a0, 9, 9, 1.8); l.position.set(x, y - 0.25, z); lv.data.group.add(l);
      lv.lamps.push({ light: l, base: 9, flicker });
      (l as any).userData.mat = mat;
    }
    return lv;
  }

  /** Quick yes/no: is there a clear line between two points? */
  clear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _ray.origin.copy(a); _ray.direction.copy(b).sub(a); const d = _ray.direction.length(); if (d < 1e-4) return true; _ray.direction.divideScalar(d);
    return !this.data.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, d - 0.05);
  }
  update(time: number) {
    for (const l of this.lamps) {
      if (!l.flicker) continue;
      const n = Math.sin(time * 31) * Math.sin(time * 7.3) + Math.sin(time * 53.7) * 0.5;
      const k = n > 1.05 ? 0.15 : 1;
      l.light.intensity = l.base * k; (l.light.userData.mat as THREE.MeshStandardMaterial).emissiveIntensity = 5 * k;
    }
  }

  /** First solid thing a ray hits (bullets, line of sight, ground checks). */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 500): RayHit | null {
    _ray.origin.copy(origin); _ray.direction.copy(dir);
    const h = this.data.bvh.raycastFirst(_ray, THREE.DoubleSide, 0, maxDist);
    if (!h || !h.face) return null;
    const idx = this.data.collider.geometry.index!;
    const surf = SURFACES[this.data.surfAttr[idx.getX(h.faceIndex! * 3)]] ?? 'concrete';
    const normal = h.face.normal.clone();
    const back = normal.dot(dir) > 0; if (back) normal.negate();
    return { point: h.point.clone(), normal, dist: h.distance, surf, back };
  }
}
