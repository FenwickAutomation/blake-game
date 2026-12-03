// Writes shared/modelBounds.json: the size of every prop model, so the server can build the same collision as the game.
import fs from 'node:fs';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const out = {};
for (const f of fs.readdirSync('assets/models').sort()) { const doc = await io.read('assets/models/' + f), bb = getBounds(doc.getRoot().listScenes()[0]); out[f.replace('.glb', '')] = [...bb.min, ...bb.max].map((v) => +v.toFixed(3)); }
fs.writeFileSync('shared/modelBounds.json', JSON.stringify(out, null, 0).replace(/\],/g, '],\n'));
console.log(Object.keys(out).length, 'models');
