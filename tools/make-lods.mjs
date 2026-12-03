// Makes a low-detail copy of every prop model (geometry only, no textures) in assets/models/lod.
// The game swaps to these for furniture that is far from the camera.
// Usage: node tools/make-lods.mjs   (needs: npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer)
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { simplify, weld, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'; import { readdirSync, mkdirSync, statSync } from 'node:fs';
await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const DIR = 'assets/models', OUT = DIR + '/lod'; mkdirSync(OUT, { recursive: true });
const tris = (d) => { let t = 0; for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) t += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3; return t; };
let a = 0, b = 0;
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.glb'))) {
  const d = await io.read(`${DIR}/${f}`), before = tris(d);
  await d.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.3, error: 0.012, lockBorder: false }));
  for (const m of d.getRoot().listMaterials()) { m.setBaseColorTexture(null).setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null); }
  for (const e of d.getRoot().listExtensionsUsed()) if (/meshopt|texture/i.test(e.extensionName)) e.dispose();
  await d.transform(prune({ keepAttributes: true }));
  await io.write(`${OUT}/${f}`, d); const after = tris(d); a += before; b += after;
  console.log(f.padEnd(34), before, '->', after, Math.round(statSync(`${OUT}/${f}`).size / 1024) + 'KB');
}
console.log('TOTAL', a, '->', b);
