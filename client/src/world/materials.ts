import * as THREE from 'three';
import type { Assets } from '../core/assets';

import { MATS, SURFACES, type MatDef, type MatName } from '../../../shared/sim/mats';
export { MATS, SURFACES, type MatDef, type MatName };
const cache = new Map<string, THREE.MeshStandardMaterial>();
/**
 * Adds "baked light" support to a material: a per-vertex value (attribute `bake`) or a single value (uniform)
 * that scales how much sky / bounced light reaches the surface, so interiors are properly darker than outdoors.
 */
export function patchBake(m: THREE.Material, uniform?: { value: THREE.Vector2 }) {
  const apply = (B: string) => `#include <aomap_fragment>\nreflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * ${B}.x + ${B}.y * vec3(1.0, 0.9, 0.76) * BRDF_Lambert( material.diffuseColor ); reflectedLight.indirectSpecular *= ${B}.x;`;
  m.onBeforeCompile = (sh) => {
    if (uniform) { sh.uniforms.uBake = uniform; sh.fragmentShader = 'uniform vec2 uBake;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', apply('uBake')); }
    else {
      sh.vertexShader = 'attribute vec2 bake; varying vec2 vBake;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBake = bake;');
      sh.fragmentShader = 'varying vec2 vBake;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', apply('vBake'));
    }
  };
  m.customProgramCacheKey = () => (uniform ? 'bakeU' : 'bakeV');
  return m;
}
export function getMaterial(assets: Assets, name: MatName): THREE.MeshStandardMaterial {
  let m = cache.get(name);
  if (!m) {
    const d = MATS[name] as MatDef, base = `/tex/${d.tex}`;
    const tex = !d.look, mat = m = new THREE.MeshStandardMaterial({ color: d.color ?? 0xffffff, roughness: d.rough ?? 1, metalness: tex ? d.metal ?? 1 : d.metal ?? 0 });
    if (tex) assets.compressed(`${base}_diff.ktx2`).then((t) => { mat.map = t; mat.needsUpdate = true; });
    if (d.look !== 'plain') assets.compressed(`${base}_nor.ktx2`).then((t) => { mat.normalMap = t; mat.needsUpdate = true; });
    if (tex) assets.compressed(`${base}_arm.ktx2`).then((t) => { mat.aoMap = t; mat.roughnessMap = t; mat.metalnessMap = t; mat.needsUpdate = true; });
    m.normalScale.setScalar(d.normal ?? 1);
    m.name = name; patchBake(m);
    cache.set(name, m);
  }
  return m;
}
