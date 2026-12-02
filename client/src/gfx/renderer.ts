import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, VignetteEffect,
  ToneMappingEffect, ToneMappingMode, BrightnessContrastEffect, HueSaturationEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { settings, type Quality } from '../core/settings';

interface QualityDef { pixelRatio: number; shadow: number; ao: boolean; aoHalf: boolean; bloom: boolean; smaa: boolean; aniso: number; flashShadow: boolean }
export const QUALITY: Record<Quality, QualityDef> = {
  low:    { pixelRatio: 0.8, shadow: 1024, ao: false, aoHalf: true,  bloom: false, smaa: false, aniso: 2,  flashShadow: false },
  medium: { pixelRatio: 1.0, shadow: 2048, ao: true,  aoHalf: true,  bloom: true,  smaa: true,  aniso: 4,  flashShadow: false },
  high:   { pixelRatio: 1.5, shadow: 2048, ao: true,  aoHalf: false, bloom: true,  smaa: true,  aniso: 8,  flashShadow: true },
  ultra:  { pixelRatio: 2.0, shadow: 4096, ao: true,  aoHalf: false, bloom: true,  smaa: true,  aniso: 16, flashShadow: true },
};

/** Guess a sensible graphics preset from the graphics card name. */
export function detectQuality(gl: WebGLRenderingContext | WebGL2RenderingContext): Quality {
  let name = '';
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { /* ignore */ }
  const n = name.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(n)) return 'low';
  if (/rtx|rx\s?[67]\d{3}|radeon pro|apple m[1-9]|gtx 1[0-9]{3}|gtx 9[78]0|arc\(tm\) a/.test(n)) return 'high';
  if (/intel/.test(n) && /hd graphics [2-5]\d{3}|hd graphics\)|gma|\buhd graphics 6[0-2]0/.test(n)) return 'low';
  if (/mali|adreno|powervr/.test(n)) return 'low';
  return 'medium';
}

export class Gfx {
  renderer: THREE.WebGLRenderer;
  composer!: EffectComposer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(80, 1, 0.02, 400);
  vignette!: VignetteEffect;
  quality!: QualityDef;
  private renderPass!: RenderPass;
  private sunLights: THREE.DirectionalLight[] = [];

  constructor(canvasParent: HTMLElement) {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping; // done in post (ACES)
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.domElement.id = 'game-canvas';
    canvasParent.prepend(r.domElement);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    if (settings.qualityAuto) { settings.quality = detectQuality(r.getContext()); }
    this.applyQuality();
    addEventListener('resize', () => this.resize());
  }

  /** (Re)build the post-processing chain for the current quality preset. */
  applyQuality() {
    const q = this.quality = QUALITY[settings.quality];
    const r = this.renderer;
    r.setPixelRatio(Math.min(devicePixelRatio || 1, q.pixelRatio));
    this.composer?.dispose();
    const c = this.composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.renderPass = new RenderPass(this.scene, this.camera);
    c.addPass(this.renderPass);
    if (q.ao) {
      const ao = new N8AOPostPass(this.scene, this.camera, innerWidth, innerHeight);
      ao.configuration.aoRadius = 1.1; ao.configuration.distanceFalloff = 1.0; ao.configuration.intensity = 2.6;
      ao.configuration.halfRes = q.aoHalf; ao.configuration.depthAwareUpsampling = true;
      ao.configuration.color = new THREE.Color(0x05070a);
      ao.setQualityMode(q.aoHalf ? 'Low' : 'Medium');
      c.addPass(ao);
    }
    const effects: any[] = [];
    if (q.bloom) effects.push(new BloomEffect({ intensity: 0.55, luminanceThreshold: 1.0, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.7 }));
    effects.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));
    // Colour grade: slightly cool, punchy "tactical" look.
    effects.push(new BrightnessContrastEffect({ brightness: -0.01, contrast: 0.08 }));
    effects.push(new HueSaturationEffect({ saturation: -0.08 }));
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: 0.55 });
    effects.push(this.vignette);
    c.addPass(new EffectPass(this.camera, ...effects));
    if (q.smaa) c.addPass(new EffectPass(this.camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));
    for (const l of this.sunLights) this.configureSun(l);
    this.resize();
  }
  registerSun(l: THREE.DirectionalLight) { this.sunLights = [l]; this.configureSun(l); }
  private configureSun(l: THREE.DirectionalLight) {
    l.shadow.mapSize.set(this.quality.shadow, this.quality.shadow);
    l.shadow.map?.dispose(); (l.shadow as any).map = null;
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h, false);
  }
  render(dt: number) { this.composer.render(dt); }
}
