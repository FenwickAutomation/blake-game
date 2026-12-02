// Downloads CC0 assets from Poly Haven and prepares them for the game.
// Usage: node tools/fetch-assets.mjs   (needs: npm i --no-save sharp @gltf-transform/cli)
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const SRC = 'assets-src';
const OUT = 'assets';
const TEX = ['asphalt_02', 'concrete_floor_worn_001', 'plywood', 'painted_concrete', 'concrete_wall_008',
  'corrugated_iron_02', 'metal_plate', 'brown_planks_05', 'rubber_tiles'];
const HDRI = ['kloofendal_48d_partly_cloudy_puresky'];
const MODELS = ['wooden_crate_02', 'Barrel_01', 'concrete_road_barrier', 'old_tyre', 'metal_jerrycan', 'wooden_military_crate', 'ammo_box'];

async function get(url, file) {
  try { await fs.access(file); return; } catch {}
  await fs.mkdir(path.dirname(file), { recursive: true });
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status + ' ' + url);
      await fs.writeFile(file, Buffer.from(await r.arrayBuffer()));
      return;
    } catch (e) { if (i === 3) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
  }
}
const api = async (id) => (await fetch('https://api.polyhaven.com/files/' + id)).json();

for (const id of TEX) {
  const f = await api(id);
  const maps = { diff: f.Diffuse, nor: f.nor_gl, arm: f.arm };
  for (const [k, m] of Object.entries(maps)) {
    if (!m) { console.log('missing', id, k); continue; }
    const src = `${SRC}/tex/${id}_${k}.jpg`;
    await get(m['1k'].jpg.url, src);
    await sharp(src).resize(1024, 1024).jpeg({ quality: k === 'nor' ? 88 : 80, mozjpeg: true }).toFile(`${OUT}/tex/${id}_${k}.jpg`);
  }
  console.log('tex', id);
}
for (const id of HDRI) {
  const f = await api(id);
  await get(f.hdri['1k'].hdr.url, `${OUT}/hdri/${id}_1k.hdr`);
  const tm = `${SRC}/hdri/${id}.jpg`;
  await get(f.tonemapped.url, tm);
  await sharp(tm, { limitInputPixels: false }).resize(4096, 2048).jpeg({ quality: 82, mozjpeg: true }).toFile(`${OUT}/hdri/${id}_bg.jpg`);
  console.log('hdri', id);
}
for (const id of MODELS) {
  const f = await api(id);
  const g = f.gltf['1k'].gltf;
  const dir = `${SRC}/models/${id}`;
  await get(g.url, `${dir}/${id}.gltf`);
  for (const [rel, inc] of Object.entries(g.include || {})) await get(inc.url, `${dir}/${rel}`);
  execFileSync('npx', ['gltf-transform', 'optimize', `${dir}/${id}.gltf`, `${OUT}/models/${id}.glb`,
    '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '1024'], { stdio: 'pipe' });
  console.log('model', id);
}
