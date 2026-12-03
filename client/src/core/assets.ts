import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/** Loads and caches textures, models and skies, reporting overall progress. */
export class Assets {
  private manager = new THREE.LoadingManager();
  private texLoader = new THREE.TextureLoader(this.manager);
  private gltfLoader = new GLTFLoader(this.manager).setMeshoptDecoder(MeshoptDecoder);
  private hdrLoader = new HDRLoader(this.manager);
  private ktx = new KTX2Loader(this.manager).setTranscoderPath('/basis/');
  private ktxCache = new Map<string, Promise<THREE.Texture>>();
  private tex = new Map<string, THREE.Texture>();
  private models = new Map<string, THREE.Object3D>();
  onProgress: (fraction: number) => void = () => {};
  maxAniso = 4;
  private pending: Promise<void>[] = [];

  constructor(renderer: THREE.WebGLRenderer) {
    this.ktx.detectSupport(renderer);
    // ?rawtex=1 decodes textures to plain RGBA (slower to load, but needed for software renderers used in testing)
    if (new URLSearchParams(location.search).has('rawtex')) (this.ktx as any).workerConfig = { astcSupported: false, astcHDRSupported: false, etc1Supported: false, etc2Supported: false, dxtSupported: false, bptcSupported: false, pvrtcSupported: false };
    this.manager.onProgress = (_u, loaded, total) => this.onProgress(total ? loaded / total : 1);
  }
  texture(url: string, srgb: boolean): THREE.Texture {
    const key = url + (srgb ? ':s' : ':l');
    let t = this.tex.get(key);
    if (!t) {
      let done!: () => void;
      this.pending.push(new Promise<void>((r) => { done = r; }));
      t = this.texLoader.load(url, done, undefined, () => { console.warn('Texture failed', url); done(); });
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = this.maxAniso;
      this.tex.set(key, t);
    }
    return t;
  }
  /** GPU-compressed texture (KTX2). Resolves when ready; tracked by settled(). */
  compressed(url: string): Promise<THREE.Texture> {
    let p = this.ktxCache.get(url);
    if (!p) {
      p = this.ktx.loadAsync(url).then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.maxAniso; t.needsUpdate = true; return t as THREE.Texture; });
      this.ktxCache.set(url, p); this.pending.push(p.then(() => {}, (e) => console.warn('Texture failed', url, e)));
    }
    return p;
  }
  /** full-detail geometry -> low-detail stand-in */
  lods = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
  async loadModels(names: string[]) {
    await Promise.all(names.filter((n) => !this.models.has(n)).map(async (n) => {
      const [g, low] = await Promise.all([this.gltfLoader.loadAsync(`/models/${n}.glb`), this.gltfLoader.loadAsync(`/models/lod/${n}.glb`).catch(() => null)]);
      if (low) { // pair every mesh with its low-detail shape, used when the model is far away
        const a: THREE.Mesh[] = [], b: THREE.Mesh[] = []; g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) a.push(o as THREE.Mesh); }); low.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) b.push(o as THREE.Mesh); });
        if (a.length === b.length) a.forEach((m, i) => { if (b[i].geometry.attributes.uv || !m.geometry.attributes.uv) this.lods.set(m.geometry, b[i].geometry); });
      }
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = m.receiveShadow = true;
          const mat = m.material as THREE.MeshStandardMaterial;
          for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = this.maxAniso;
        }
      });
      this.models.set(n, g.scene);
    }));
  }
  model(name: string): THREE.Object3D {
    const m = this.models.get(name);
    if (!m) throw new Error('Model not loaded: ' + name);
    return m;
  }
  hdr(url: string) { return this.hdrLoader.loadAsync(url); }
  textureAsync(url: string) { return this.texLoader.loadAsync(url); }
  /** Resolves when every texture requested so far has finished loading. */
  async settled(): Promise<void> {
    while (this.pending.length) { const p = this.pending; this.pending = []; await Promise.all(p); }
  }
}
