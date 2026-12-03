import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, VignetteEffect, ToneMappingEffect, ToneMappingMode,
  BrightnessContrastEffect, HueSaturationEffect, NoiseEffect, BlendFunction, ChromaticAberrationEffect, DepthOfFieldEffect, Effect, EffectAttribute,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { settings, applyPreset, onSettingsChanged, store, type GfxOptions, type Quality } from '../core/settings';

/** Guess a sensible graphics preset from the graphics card name. */
export function detectQuality(gl: WebGLRenderingContext | WebGL2RenderingContext): Quality {
  let name = '';
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { /* ignore */ }
  const n = name.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(n)) return 'low';
  if (/rtx|rx\s?[67]\d{3}|radeon pro|apple m[1-9]|gtx 1[0-9]{3}|gtx 9[78]0|arc\(tm\) a/.test(n)) return 'high';
  if (/intel/.test(n) && !/arc|iris\(r\) xe|iris xe/.test(n)) return 'low'; // older built-in laptop graphics
  if (/intel/.test(n) && /hd graphics [2-5]\d{3}|hd graphics\)|gma|\buhd graphics 6[0-2]0/.test(n)) return 'low';
  if (/mali|adreno|powervr/.test(n)) return 'low';
  return 'medium';
}

/** Cheap camera-turn motion blur: smears the picture along the direction the view is turning. */
class MotionBlurEffect extends Effect {
  constructor() {
    super('MotionBlur', 'uniform vec2 velocity; void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){ vec4 c = inputColor; for(int i=1;i<8;i++){ c += texture2D(inputBuffer, uv + velocity * (float(i)/7.0 - 0.5)); } outputColor = c / 8.0; }',
      { attributes: EffectAttribute.CONVOLUTION, uniforms: new Map([['velocity', new THREE.Uniform(new THREE.Vector2())]]) });
  }
  get velocity(): THREE.Vector2 { return this.uniforms.get('velocity')!.value; }
}

/** Brightens or darkens the whole picture before tone mapping (used for eye adaptation). */
class ExposureEffect extends Effect {
  constructor() { super('Exposure', 'uniform float exposure; void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){ outputColor = vec4(inputColor.rgb * exposure, inputColor.a); }', { uniforms: new Map([['exposure', new THREE.Uniform(1)]]) }); }
  set value(v: number) { this.uniforms.get('exposure')!.value = v; }
}

export class Gfx {
  renderer: THREE.WebGLRenderer;
  composer!: EffectComposer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(80, 1, 0.02, 400);
  vignette!: VignetteEffect;
  private ca!: ChromaticAberrationEffect; private dofPass: EffectPass | null = null; private dof: DepthOfFieldEffect | null = null; private blur: MotionBlurEffect | null = null;
  private sun: THREE.DirectionalLight | null = null;
  private damage = 0; private lastYaw = 0; private lastPitch = 0;
  private expo: ExposureEffect | null = null; private bc: BrightnessContrastEffect | null = null; private hs: HueSaturationEffect | null = null;
  /** 0..1: how badly hurt the player is (drains colour from the picture). */
  lowHealth = 0; private lowShown = 0;
  private exposure = 1; exposureTarget = 1; grade = { contrast: 0.08, saturation: -0.08, brightness: -0.01 };
  baseVignette = 0.5;

  constructor(canvasParent: HTMLElement) {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping; // done in post (ACES)
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.domElement.id = 'game-canvas';
    canvasParent.prepend(r.domElement);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    if (settings.qualityAuto) applyPreset(detectQuality(r.getContext()));
    this.tier = Math.min(3, Math.max(0, (Number(store.get('perfTier', 0)) || 0) - 1)); // start one step better than last time, in case last time was a one-off this.gfxKey = JSON.stringify(settings.gfx) + settings.autoPerf;
    onSettingsChanged(() => { const k = JSON.stringify(settings.gfx) + settings.autoPerf; if (k !== this.gfxKey) { this.gfxKey = k; this.tier = 0; store.set('perfTier', 0); } }); // the player changed the graphics options: start again from what they asked for
    this.applyQuality();
    addEventListener('resize', () => this.resize());
  }
  get flashShadow() { return this.eff().flashShadow; }
  /** How far the automatic performance system has had to turn things down (0 = nothing). Remembered between visits. */
  private tier = 0; private gfxKey = '';
  /** The graphics options actually in use: the player's choice, minus whatever this computer could not keep up with. */
  private eff(): GfxOptions {
    const q = { ...settings.gfx }, t = settings.autoPerf ? this.tier : 0;
    if (t >= 1) { q.ao = 'off'; q.dof = false; q.motionBlur = false; q.flashShadow = false; }
    if (t >= 2) { q.bloom = false; if (q.shadows !== 'off') q.shadows = 'low'; }
    if (t >= 3) { q.shadows = 'off'; }
    return q;
  }

  /** (Re)build the post-processing chain for the current graphics options. */
  applyQuality() {
    const q = this.eff(), r = this.renderer, cam = this.camera; this.warm = performance.now() + 5000;
    this.dyn = 1; r.setPixelRatio(this.basePR());
    this.composer?.dispose();
    const c = this.composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    c.addPass(new RenderPass(this.scene, cam));
    if (q.ao !== 'off') {
      const ao = new N8AOPostPass(this.scene, cam, innerWidth, innerHeight);
      ao.configuration.aoRadius = 1.1; ao.configuration.distanceFalloff = 1.0; ao.configuration.intensity = 2.6;
      ao.configuration.halfRes = q.ao === 'low'; ao.configuration.depthAwareUpsampling = true; ao.configuration.color = new THREE.Color(0x05070a);
      ao.setQualityMode(q.ao === 'low' ? 'Low' : q.ao === 'medium' ? 'Medium' : 'High');
      c.addPass(ao);
    }
    this.dof = null; this.dofPass = null;
    if (q.dof) {
      this.dof = new DepthOfFieldEffect(cam, { worldFocusDistance: 200, worldFocusRange: 199.3, bokehScale: 2.2, resolutionScale: 0.5 });
      this.dofPass = new EffectPass(cam, this.dof); this.dofPass.enabled = false; c.addPass(this.dofPass);
    }
    const fx: Effect[] = [this.expo = new ExposureEffect()];
    if (q.bloom) fx.push(new BloomEffect({ intensity: 0.55, luminanceThreshold: 1.0, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.7 }));
    fx.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));
    fx.push(this.bc = new BrightnessContrastEffect({ brightness: this.grade.brightness, contrast: this.grade.contrast }), this.hs = new HueSaturationEffect({ saturation: this.grade.saturation })); // per-map colour grade
    { const grain = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT, premultiply: false }); grain.blendMode.opacity.value = 0.1; fx.push(grain); } // light film grain hides banding and adds texture for almost no cost
    c.addPass(new EffectPass(cam, ...fx));
    this.blur = null;
    if (q.motionBlur) { this.blur = new MotionBlurEffect(); c.addPass(new EffectPass(cam, this.blur)); }
    if (q.aa) c.addPass(new EffectPass(cam, new SMAAEffect({ preset: SMAAPreset.HIGH })));
    this.ca = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0, 0), radialModulation: true, modulationOffset: 0.2 });
    this.vignette = new VignetteEffect({ offset: 0.32, darkness: this.baseVignette });
    c.addPass(new EffectPass(cam, this.ca, this.vignette));
    this.configureSun();
    this.resize();
  }
  setGrade(g: { contrast: number; saturation: number; brightness: number }) { this.grade = g; if (this.bc) { this.bc.contrast = g.contrast; this.bc.brightness = g.brightness; } if (this.hs) this.hs.saturation = g.saturation; }
  registerSun(l: THREE.DirectionalLight) { this.sun = l; this.configureSun(); }
  private configureSun() {
    const l = this.sun; if (!l) return;
    const s = this.eff().shadows; l.castShadow = s !== 'off'; l.shadow.autoUpdate = false; l.shadow.needsUpdate = true;
    const size = s === 'high' ? 4096 : s === 'low' ? 1024 : 2048;
    if (l.shadow.mapSize.x !== size) { l.shadow.mapSize.set(size, size); l.shadow.map?.dispose(); (l.shadow as any).map = null; }
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.max(0.5, this.basePR() * this.dyn)); this.renderer.setSize(w, h, false); this.composer.setSize(w, h, false);
  }
  /** Flash the screen edges red-shifted when hurt. */
  hurt(amount: number) { this.damage = Math.min(1.2, this.damage + 0.35 + amount / 60); }
  /** Per-frame effect animation. `ads` 0..1 drives depth of field. */
  update(dt: number, ads: number, inGame: boolean) {
    this.exposure += (this.exposureTarget - this.exposure) * Math.min(1, dt * 1.6); if (this.expo) this.expo.value = this.exposure;
    this.damage *= Math.exp(-dt * 3.2);
    const d = this.damage; this.ca.offset.set(d * 0.006, d * 0.004);
    this.lowShown += (this.lowHealth - this.lowShown) * Math.min(1, dt * 3);
    this.vignette.darkness = this.baseVignette + d * 0.35 + this.lowShown * 0.22;
    if (this.hs) this.hs.saturation = this.grade.saturation - this.lowShown * 0.55;
    if (this.dofPass) this.dofPass.enabled = inGame && ads > 0.25;
    if (this.dof) this.dof.bokehScale = 2.2 * ads;
    if (this.blur) {
      const cam = this.camera, vf = THREE.MathUtils.degToRad(cam.fov), hf = 2 * Math.atan(Math.tan(vf / 2) * cam.aspect);
      let dy = cam.rotation.y - this.lastYaw; if (dy > Math.PI) dy -= Math.PI * 2; else if (dy < -Math.PI) dy += Math.PI * 2;
      const k = inGame ? 0.55 : 0;
      this.blur.velocity.set(THREE.MathUtils.clamp(dy / hf * k, -0.04, 0.04), THREE.MathUtils.clamp(-(cam.rotation.x - this.lastPitch) / vf * k, -0.04, 0.04));
    }
    this.lastYaw = this.camera.rotation.y; this.lastPitch = this.camera.rotation.x;
  }
  // ---- dynamic resolution: if the frame rate drops, draw fewer pixels until it recovers
  private dyn = 1; private dynCap = 1; private winT = 0; private winN = 0; private bad = 0; private good = 0; private goodNeed = 8; private raisedAt = -99;
  private warm = 0; private frame = 0;
  /** Pixels per screen pixel. Capped by a pixel budget so a 4K or "retina" screen does not quietly quadruple the work. */
  private basePR() {
    const budget = { low: 1.5e6, medium: 2.1e6, high: 2.9e6, ultra: 4.2e6, custom: 2.4e6 }[settings.quality] ?? 2.1e6;
    return Math.min(devicePixelRatio || 1, 2, Math.sqrt(budget / Math.max(1, innerWidth * innerHeight))) * settings.gfx.renderScale;
  }
  private setDyn(v: number) { this.dyn = v; this.renderer.setPixelRatio(Math.max(0.5, this.basePR() * v)); this.composer.setSize(innerWidth, innerHeight, false); }
  private adapt() {
    const now = performance.now(); if (!this.winT || now - this.winT > 4000 || now < this.warm || !document.hasFocus()) { this.winT = now; this.winN = 0; return; } // first frame, or the tab was in the background
    this.winN++; const el = now - this.winT; if (el < 1000) return;
    const fps = this.winN * 1000 / el; this.winT = now; this.winN = 0;
    const floor = this.tier >= 3 ? 0.6 : 0.75;
    if (fps < 40 && this.dyn <= floor + 0.001 && settings.autoPerf && this.tier < 3) { if (++this.slow >= 5) { this.slow = 0; this.bad = 0; this.tier++; store.set('perfTier', this.tier); this.applyQuality(); return; } } else this.slow = 0; // still slow at the lowest resolution: switch off the next most expensive effect
    if (fps < 47) { this.good = 0; if (++this.bad >= 2 && this.dyn > floor) { if (now - this.raisedAt < 6000) this.goodNeed = Math.min(120, this.goodNeed * 2); /* the last step up was too much: wait longer next time */ this.setDyn(Math.max(floor, this.dyn - (fps < 32 ? 0.15 : 0.1))); this.bad = 0; } }
    else { this.bad = 0; if (fps > 56 && this.dyn < 1 && ++this.good >= this.goodNeed) { this.good = 0; this.raisedAt = now; this.setDyn(Math.min(1, this.dyn + 0.1)); } }
  }
  private slow = 0;
  render(dt: number) { if (this.sun && (this.frame++ & 1) === 0) this.sun.shadow.needsUpdate = true; /* sun shadows are redrawn every other frame */ this.composer.render(dt); this.adapt(); }
}
