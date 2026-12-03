// Downloads CC0 assets from Poly Haven and prepares them for the game:
// textures -> GPU-compressed KTX2, models -> small meshopt GLB with WebP textures.
// Usage: NODE_USE_ENV_PROXY=1 node tools/fetch-assets.mjs   (needs: npm i --no-save sharp @gltf-transform/cli ktx2-encoder)
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { encodeToKTX2 } from 'ktx2-encoder';

const SRC = 'assets-src', OUT = 'assets';
const TEX = ['asphalt_02', 'concrete_floor_worn_001', 'plywood', 'painted_concrete', 'concrete_wall_008', 'corrugated_iron_02', 'metal_plate', 'brown_planks_05', 'rubber_tiles',
  'wood_floor', 'laminate_floor_02', 'floor_tiles_06', 'dirty_carpet', 'white_plaster_02', 'red_brick_03', 'grey_roof_tiles_02', 'leafy_grass', 'garage_floor', 'wood_cabinet_worn_long', 'kitchen_wood', 'weathered_planks', 'concrete_floor_02', 'wood_floor_deck'];
const HDRI = ['kloofendal_48d_partly_cloudy_puresky', 'qwantani_night_puresky', 'kloofendal_overcast_puresky'];
// name -> [texture size, simplify ratio]
const MODELS = { wooden_crate_02: [1024, 1], Barrel_01: [1024, 1], concrete_road_barrier: [1024, 0.12], old_tyre: [512, 1], metal_jerrycan: [512, 0.3], wooden_military_crate: [1024, 0.3], ammo_box: [512, 1],
  Sofa_01: [1024, 0.5], sofa_02: [1024, 0.5], ArmChair_01: [1024, 0.5], modern_coffee_table_01: [512, 1], Television_01: [512, 1], wooden_bookshelf_worn: [1024, 0.6], steel_frame_shelves_01: [512, 1],
  WoodenTable_01: [1024, 1], painted_wooden_cabinet: [1024, 1], drawer_cabinet: [1024, 0.2], GothicBed_01: [1024, 0.4], ClassicNightstand_01: [512, 1], side_table_01: [512, 1],
  potted_plant_04: [512, 0.5], hanging_picture_frame_01: [512, 1], hanging_picture_frame_02: [512, 1], 
  metal_office_desk: [1024, 0.5], wooden_picnic_table: [1024, 0.4], covered_car: [1024, 0.35], metal_tool_chest: [512, 0.25], cardboard_box_01: [512, 0.12], propane_tank: [512, 0.5], metal_trash_can: [512, 0.25],
  planter_box_01: [512, 0.3], street_lamp_01: [512, 0.15], wall_clock: [512, 1], throw_pillows_01: [512, 0.5], electric_stove: [512, 0.25] };

async function get(url, file) {
  try { await fs.access(file); return; } catch {}
  await fs.mkdir(path.dirname(file), { recursive: true });
  for (let i = 0; i < 4; i++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error(r.status + ' ' + url); await fs.writeFile(file, Buffer.from(await r.arrayBuffer())); return; }
    catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
}
const api = async (id) => { for (let i = 0; ; i++) { try { const r = await fetch('https://api.polyhaven.com/files/' + id); if (!r.ok) throw new Error(String(r.status)); return await r.json(); } catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 1500)); } } };
// flip so the KTX2 (which is not flipped on load) samples the same way a normal image does
const imageDecoder = async (buffer) => { const { data, info } = await sharp(buffer).flip().ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; };
const KOPT = { diff: { isUASTC: false, qualityLevel: 190, generateMipmap: true, isSetKTX2SRGBTransferFunc: true }, nor: { isUASTC: false, qualityLevel: 255, generateMipmap: true, isNormalMap: true, isSetKTX2SRGBTransferFunc: false, isPerceptual: false }, arm: { isUASTC: false, qualityLevel: 160, generateMipmap: true, isSetKTX2SRGBTransferFunc: false, isPerceptual: false } };
const quiet = async (fn) => { const w = process.stdout.write; process.stdout.write = () => true; try { return await fn(); } finally { process.stdout.write = w; } };

await fs.mkdir(`${OUT}/tex`, { recursive: true }); await fs.mkdir(`${OUT}/models`, { recursive: true });
for (const id of TEX) {
  if (fss.existsSync(`${OUT}/tex/${id}_arm.ktx2`)) continue;
  const f = await api(id), maps = { diff: f.Diffuse, nor: f.nor_gl, arm: f.arm };
  for (const [k, m] of Object.entries(maps)) {
    if (!m) { console.log('missing', id, k); continue; }
    const src = `${SRC}/tex/${id}_${k}.jpg`; await get(m['1k'].jpg.url, src);
    const bytes = new Uint8Array(await fs.readFile(src)); const out = await quiet(() => encodeToKTX2(bytes, { ...KOPT[k], imageDecoder }));
    await fs.writeFile(`${OUT}/tex/${id}_${k}.ktx2`, out);
  }
  console.log('tex', id);
}
for (const id of HDRI) {
  if (fss.existsSync(`${OUT}/hdri/${id}_bg.jpg`)) continue;
  const f = await api(id); await get(f.hdri['1k'].hdr.url, `${OUT}/hdri/${id}_1k.hdr`);
  const tm = `${SRC}/hdri/${id}.jpg`; await get(f.tonemapped.url, tm);
  await sharp(tm, { limitInputPixels: false }).resize(4096, 2048).jpeg({ quality: 82, mozjpeg: true }).toFile(`${OUT}/hdri/${id}_bg.jpg`);
  console.log('hdri', id);
}
for (const [id, [size, ratio]] of Object.entries(MODELS)) {
  if (fss.existsSync(`${OUT}/models/${id}.glb`) && !process.argv.includes('--models')) continue;
  try {
    const f = await api(id), g = f.gltf['1k'].gltf, dir = `${SRC}/models/${id}`;
    await get(g.url, `${dir}/${id}.gltf`);
    for (const [rel, inc] of Object.entries(g.include || {})) await get(inc.url, `${dir}/${rel}`);
    const args = ['gltf-transform', 'optimize', `${dir}/${id}.gltf`, `${OUT}/models/${id}.glb`, '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', String(size)];
    if (ratio < 1) args.push('--simplify-ratio', String(ratio), '--simplify-error', '0.02'); else args.push('--simplify', 'false');
    execFileSync('npx', args, { stdio: 'pipe' });
    console.log('model', id, Math.round(fss.statSync(`${OUT}/models/${id}.glb`).size / 1024) + ' KB');
  } catch (e) { console.log('MODEL FAILED', id, String(e.message).slice(0, 200)); }
}
