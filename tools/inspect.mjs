// Prints size, triangle count and file size of each model (helps when placing props).
import fs from 'node:fs';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of fs.readdirSync('assets/models')) {
  const doc = await io.read('assets/models/' + f), bb = getBounds(doc.getRoot().listScenes()[0]);
  let tris = 0; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
  console.log(f.replace('.glb', '').padEnd(26), 'min', bb.min.map((x) => x.toFixed(2)).join(','), 'max', bb.max.map((x) => x.toFixed(2)).join(','), 'tris', Math.round(tris), Math.round(fs.statSync('assets/models/' + f).size / 1024) + 'KB', 'mats', doc.getRoot().listMaterials().length);
}
