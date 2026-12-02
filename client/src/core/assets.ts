import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** Loads and caches textures, models and skies, reporting overall progress. */
export class Assets {
  private manager = new THREE.LoadingManager();
  private texLoader = new THREE.TextureLoader(this.manager);
  private gltfLoader = new GLTFLoader(this.manager).setMeshoptDecoder(MeshoptDecoder);
  private hdrLoader = new HDRLoader(this.manager);
  private tex = new Map<string, THREE.Texture>();
  private models = new Map<string, THREE.Object3D>();
  onProgress: (fraction: number) => void = () => {};
  maxAniso = 4;
  private pending: Promise<void>[] = [];

  constructor() {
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
  async loadModels(names: string[]) {
    await Promise.all(names.filter((n) => !this.models.has(n)).map(async (n) => {
      const g = await this.gltfLoader.loadAsync(`/models/${n}.glb`);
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
