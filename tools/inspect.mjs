import fs from 'node:fs';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/core';
import { MeshoptDecoder } from 'meshoptimizer';
const b = fs.readFileSync('client/public/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr');
const r = new HDRLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
let best = 0, bi = 0; const d = r.data, w = r.width, h = r.height;
for (let i = 0; i < w * h; i++) { const l = d[i*4] + d[i*4+1] + d[i*4+2]; if (l > best) { best = l; bi = i; } }
const u = (bi % w + .5) / w, v = (Math.floor(bi / w) + .5) / h;
const phi = v * Math.PI, theta = u * 2 * Math.PI; // three equirect: dir = (-sin(phi)cos(theta)...)
// three.js equirectUv: u = atan(dir.z, dir.x)/(2pi)+0.5 ; v = asin(dir.y)/pi+0.5 (v flipped: texture flipY)
const lat = (0.5 - v) * Math.PI, lon = (u - 0.5) * 2 * Math.PI;
console.log('sun uv', u, v, 'dir', [Math.cos(lat)*Math.cos(lon), Math.sin(lat), Math.cos(lat)*Math.sin(lon)].map(x=>+x.toFixed(3)), 'type', r.type, w, h);
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const f of fs.readdirSync('assets/models')) {
  const doc = await io.read('client/public/models/' + f);
  const bb = getBounds(doc.getRoot().listScenes()[0]);
  console.log(f, bb.min.map(x=>+x.toFixed(2)), bb.max.map(x=>+x.toFixed(2)), 'meshes', doc.getRoot().listMeshes().length, 'mats', doc.getRoot().listMaterials().length);
}
