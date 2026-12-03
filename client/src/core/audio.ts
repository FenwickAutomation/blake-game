// All sound is synthesised live with the Web Audio API (no audio files needed).
import * as THREE from 'three';
import { settings } from './settings';

import type { Surface } from '../../../shared/sim/mats';
export type { Surface };

export class AudioEngine {
  ctx!: AudioContext;
  private master!: GainNode; private sfx!: GainNode; private music!: GainNode;
  private reverb!: ConvolverNode; private reverbGain!: GainNode; private room!: ConvolverNode;
  private noise!: AudioBuffer;
  private started = false;
  private ambience: { stop: () => void } | null = null;
  private musicNodes: { stop: () => void } | null = null;
  private fwd = new THREE.Vector3(); private up = new THREE.Vector3();

  /** Must be called from a user gesture (click / key). Safe to call repeatedly. */
  start() {
    if (this.started) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    this.started = true;
    const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.18;
    this.master = ctx.createGain(); this.sfx = ctx.createGain(); this.music = ctx.createGain();
    this.sfx.connect(this.master); this.music.connect(this.master); this.master.connect(comp); comp.connect(ctx.destination);
    // Noise buffer reused by most sounds.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Synthetic reverb impulse (outdoor yard slap + tail).
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const b = ir.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        b[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.2) * (i < 600 ? i / 600 : 1);
      }
      for (const e of [0.061, 0.113, 0.19]) { const k = Math.floor((e + c * 0.007) * ctx.sampleRate); if (k < len) b[k] += 0.7; }
    }
    this.reverb = ctx.createConvolver(); this.reverb.buffer = ir;
    this.reverbGain = ctx.createGain(); this.reverbGain.gain.value = 0.55;
    this.reverb.connect(this.reverbGain); this.reverbGain.connect(this.sfx);
    // Small-room reverb used indoors: short and dense.
    const rl = Math.floor(ctx.sampleRate * 0.55), rir = ctx.createBuffer(2, rl, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const bb = rir.getChannelData(c); for (let i = 0; i < rl; i++) bb[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / rl, 5) * (i < 200 ? i / 200 : 1); for (const e of [0.011, 0.019, 0.031, 0.043]) bb[Math.floor((e + c * 0.003) * ctx.sampleRate)] += 0.8; }
    const room = ctx.createConvolver(); room.buffer = rir; this.roomGain = ctx.createGain(); this.roomGain.gain.value = 0; room.connect(this.roomGain); this.roomGain.connect(this.sfx); this.room = room;
    this.applyVolumes();
  }
  get ready() { return this.started; }
  applyVolumes() {
    if (!this.started) return;
    this.master.gain.value = settings.master; this.sfx.gain.value = settings.sfx; this.music.gain.value = settings.music;
  }
  updateListener(cam: THREE.Camera) {
    if (!this.started) return;
    const l = this.ctx.listener; const p = cam.getWorldPosition(new THREE.Vector3());
    cam.getWorldDirection(this.fwd); this.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(p.x, t); l.positionY.setValueAtTime(p.y, t); l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(this.fwd.x, t); l.forwardY.setValueAtTime(this.fwd.y, t); l.forwardZ.setValueAtTime(this.fwd.z, t);
      l.upX.setValueAtTime(this.up.x, t); l.upY.setValueAtTime(this.up.y, t); l.upZ.setValueAtTime(this.up.z, t);
    } else { (l as any).setPosition(p.x, p.y, p.z); (l as any).setOrientation(this.fwd.x, this.fwd.y, this.fwd.z, this.up.x, this.up.y, this.up.z); }
  }

  // ---- building blocks -------------------------------------------------
  /** Output node for a sound: positional if a world position is given. */
  private out(pos?: THREE.Vector3, wet = 0, occluded = false): AudioNode {
    const g = this.ctx.createGain();
    let tail: AudioNode = g;
    if (occluded) { // muffled through walls
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650; lp.Q.value = 0.5; const att = this.ctx.createGain(); att.gain.value = 0.6;
      tail.connect(lp); lp.connect(att); tail = att;
    }
    if (pos) {
      const p = this.ctx.createPanner();
      p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 2.5; p.rolloffFactor = 1.1; p.maxDistance = 80;
      p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
      tail.connect(p); tail = p;
    }
    tail.connect(this.sfx);
    if (wet > 0) { const w = this.ctx.createGain(); w.gain.value = wet; tail.connect(w); w.connect(this.reverb); w.connect(this.room); }
    return g;
  }
  private burst(dest: AudioNode, o: { t?: number; dur: number; gain: number; type?: BiquadFilterType; f0: number; f1?: number; q?: number; attack?: number; rate?: number }) {
    const ctx = this.ctx, t = ctx.currentTime + (o.t ?? 0);
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = o.rate ?? 1;
    const f = ctx.createBiquadFilter(); f.type = o.type ?? 'lowpass'; f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.f0, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 1.2, o.dur + 0.05);
  }
  private tone(dest: AudioNode, o: { t?: number; dur: number; gain: number; f0: number; f1?: number; type?: OscillatorType; attack?: number }) {
    const ctx = this.ctx, t = ctx.currentTime + (o.t ?? 0);
    const osc = ctx.createOscillator(); osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f0, t); if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.002));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g); g.connect(dest); osc.start(t); osc.stop(t + o.dur + 0.05);
  }

  // ---- game sounds -----------------------------------------------------
  /** Layered gunshot: crack + body + tail + low thump, tuned per weapon class. */
  gunshot(cls: string, suppressed = false, pos?: THREE.Vector3, occluded = false) {
    if (!this.started) return;
    //            pitch  body   tail  thump  thumpHz tailLen crack
    const P: Record<string, number[]> = {
      ar: [1, 1.1, 0.5, 0.95, 165, 0.42, 1], smg: [1.25, 0.9, 0.35, 0.6, 190, 0.3, 0.9], shotgun: [0.62, 1.5, 0.9, 1.4, 105, 0.7, 0.9],
      dmr: [0.82, 1.3, 0.7, 1.15, 140, 0.6, 1.1], lmg: [0.88, 1.25, 0.6, 1.1, 150, 0.5, 1], sniper: [0.55, 1.6, 1.0, 1.5, 95, 0.95, 1.2],
      pistol: [1.35, 0.85, 0.3, 0.6, 210, 0.26, 0.9], revolver: [0.8, 1.35, 0.7, 1.2, 130, 0.6, 1.1], mp: [1.5, 0.75, 0.28, 0.5, 230, 0.22, 0.85],
    };
    const [pitch, body, tail, thump, thumpHz, tailLen, crack] = P[cls] ?? P.ar;
    const r = (0.94 + Math.random() * 0.12) * pitch;
    if (suppressed) {
      const o = this.out(pos, 0.12, occluded);
      this.burst(o, { dur: 0.09, gain: 0.5 * body, type: 'bandpass', f0: 1500 * r, f1: 500, q: 0.9 });
      this.burst(o, { dur: 0.16, gain: 0.22, f0: 900 * r, f1: 200 });
      this.tone(o, { dur: 0.07, gain: 0.3 * thump, f0: thumpHz * 0.8, f1: 50, type: 'triangle' });
      this.burst(o, { t: 0.012, dur: 0.04, gain: 0.3, type: 'bandpass', f0: 3200, q: 5 });
      return;
    }
    const o = this.out(pos, 0.5 + tail * 0.25, occluded);
    this.burst(o, { dur: 0.05, gain: crack, type: 'highpass', f0: 2200 * r, q: 0.5 });
    this.burst(o, { dur: 0.16 + tailLen * 0.1, gain: body, f0: 5200 * r, f1: 500 * pitch, q: 0.8 });
    this.burst(o, { dur: tailLen, gain: tail, f0: 1300 * r, f1: 160 });
    this.tone(o, { dur: 0.13 + tailLen * 0.08, gain: Math.min(1.4, thump), f0: thumpHz * (0.95 + Math.random() * 0.1), f1: 48, type: 'triangle' });
    this.burst(o, { t: 0.012, dur: 0.035, gain: 0.25, type: 'bandpass', f0: 3400, q: 5 });
  }
  dryFire() { if (!this.started) return; const o = this.out(); this.burst(o, { dur: 0.03, gain: 0.3, type: 'bandpass', f0: 2600, q: 6 }); this.tone(o, { dur: 0.03, gain: 0.08, f0: 900, f1: 500, type: 'square' }); }
  /** Reload foley: 'out' = mag release, 'in' = mag seat, 'bolt' = bolt release. */
  reload(part: 'out' | 'in' | 'bolt' | 'rustle' | 'shell' | 'pump') {
    if (!this.started) return;
    const o = this.out();
    if (part === 'out') { this.burst(o, { dur: 0.05, gain: 0.35, type: 'bandpass', f0: 1900, q: 4 }); this.burst(o, { t: 0.05, dur: 0.12, gain: 0.16, type: 'bandpass', f0: 700, f1: 380, q: 2 }); }
    else if (part === 'in') { this.burst(o, { dur: 0.07, gain: 0.3, type: 'bandpass', f0: 900, q: 2 }); this.burst(o, { t: 0.07, dur: 0.045, gain: 0.5, type: 'bandpass', f0: 2300, q: 5 }); this.tone(o, { t: 0.07, dur: 0.05, gain: 0.12, f0: 320, f1: 140 }); }
    else if (part === 'bolt') { this.burst(o, { dur: 0.04, gain: 0.55, type: 'bandpass', f0: 3100, q: 5 }); this.burst(o, { t: 0.03, dur: 0.09, gain: 0.35, type: 'bandpass', f0: 1400, q: 3 }); this.tone(o, { dur: 0.08, gain: 0.16, f0: 520, f1: 210, type: 'triangle' }); }
    else if (part === 'shell') { this.burst(o, { dur: 0.05, gain: 0.3, type: 'bandpass', f0: 1300, q: 3 }); this.burst(o, { t: 0.06, dur: 0.04, gain: 0.4, type: 'bandpass', f0: 2500, q: 5 }); this.tone(o, { t: 0.06, dur: 0.05, gain: 0.1, f0: 260, f1: 150 }); }
    else if (part === 'pump') { this.burst(o, { dur: 0.07, gain: 0.5, type: 'bandpass', f0: 1100, q: 2.5 }); this.burst(o, { t: 0.02, dur: 0.05, gain: 0.4, type: 'bandpass', f0: 2600, q: 4 }); this.tone(o, { dur: 0.07, gain: 0.14, f0: 300, f1: 170, type: 'triangle' }); }
    else this.burst(o, { dur: 0.22, gain: 0.07, type: 'bandpass', f0: 1100, f1: 2400, q: 0.8, attack: 0.08 });
  }
  footstep(surf: Surface, loud: number, pos?: THREE.Vector3, occluded = false) {
    if (!this.started || loud <= 0.01) return;
    const o = this.out(pos, 0, occluded); const r = 0.85 + Math.random() * 0.3; const g = 0.2 * loud;
    switch (surf) {
      case 'wood': this.burst(o, { dur: 0.09, gain: g * 1.3, f0: 900 * r, f1: 200 }); this.tone(o, { dur: 0.09, gain: g * 0.9, f0: 150 * r, f1: 80 }); break;
      case 'metal': this.burst(o, { dur: 0.07, gain: g, type: 'bandpass', f0: 1800 * r, q: 2 }); this.tone(o, { dur: 0.22, gain: g * 0.5, f0: 420 * r, type: 'triangle' }); this.tone(o, { dur: 0.16, gain: g * 0.3, f0: 987 * r }); break;
      case 'rubber': this.burst(o, { dur: 0.08, gain: g * 0.8, f0: 500 * r, f1: 150 }); break;
      case 'carpet': this.burst(o, { dur: 0.09, gain: g * 0.7, f0: 420 * r, f1: 120 }); this.tone(o, { dur: 0.06, gain: g * 0.35, f0: 90 * r, f1: 55 }); break;
      case 'tile': this.burst(o, { dur: 0.035, gain: g * 1.2, type: 'bandpass', f0: 2600 * r, q: 2 }); this.burst(o, { dur: 0.05, gain: g * 0.8, f0: 1400 * r, f1: 500 }); break;
      case 'grass': case 'dirt': this.burst(o, { dur: 0.12, gain: g * 0.75, type: 'bandpass', f0: 1900 * r, f1: 900, q: 0.6, attack: 0.02 }); this.burst(o, { dur: 0.06, gain: g * 0.5, f0: 300 * r, f1: 120 }); break;
      case 'asphalt': this.burst(o, { dur: 0.07, gain: g * 1.1, f0: 2400 * r, f1: 500 }); this.burst(o, { t: 0.02, dur: 0.06, gain: g * 0.4, type: 'highpass', f0: 3800 }); break;
      default: this.burst(o, { dur: 0.06, gain: g * 1.2, f0: 1500 * r, f1: 350 }); this.tone(o, { dur: 0.05, gain: g * 0.5, f0: 110 * r, f1: 60 });
    }
  }
  land(surf: Surface, hard: number) { this.footstep(surf, 1.2 + hard); if (this.started) this.tone(this.out(), { dur: 0.12, gain: 0.2 * Math.min(1.5, hard + 0.4), f0: 90, f1: 40 }); }
  impact(surf: Surface, pos: THREE.Vector3) {
    if (!this.started) return;
    const o = this.out(pos, 0.15); const r = 0.8 + Math.random() * 0.4;
    if (surf === 'metal') { this.burst(o, { dur: 0.04, gain: 0.6, type: 'highpass', f0: 3000 }); for (const f of [1320, 2210, 3470]) this.tone(o, { dur: 0.25, gain: 0.16, f0: f * r }); }
    else if (surf === 'wood') { this.burst(o, { dur: 0.07, gain: 0.7, type: 'bandpass', f0: 800 * r, q: 1.5 }); this.tone(o, { dur: 0.06, gain: 0.3, f0: 240 * r, f1: 120 }); }
    else { this.burst(o, { dur: 0.09, gain: 0.7, f0: 3200 * r, f1: 600 }); this.burst(o, { t: 0.03, dur: 0.2, gain: 0.12, type: 'highpass', f0: 2500 }); }
  }
  /** Window breaking. */
  glass(pos: THREE.Vector3) {
    if (!this.started) return; const o = this.out(pos, 0.3);
    this.burst(o, { dur: 0.09, gain: 0.9, type: 'highpass', f0: 3200 }); this.burst(o, { t: 0.05, dur: 0.5, gain: 0.35, type: 'highpass', f0: 5000 });
    for (let i = 0; i < 9; i++) this.tone(o, { t: Math.random() * 0.35, dur: 0.05 + Math.random() * 0.12, gain: 0.07 + Math.random() * 0.08, f0: 2500 + Math.random() * 5500 });
  }
  door(pos: THREE.Vector3, kick: boolean, smashed = false) {
    if (!this.started) return; const o = this.out(pos, 0.25);
    if (kick || smashed) { this.burst(o, { dur: 0.12, gain: 1.3, f0: 900, f1: 120 }); this.tone(o, { dur: 0.18, gain: 1.0, f0: 120, f1: 45, type: 'triangle' }); this.burst(o, { t: 0.04, dur: 0.2, gain: 0.5, type: 'bandpass', f0: 1800, q: 1 }); }
    else { this.burst(o, { dur: 0.06, gain: 0.3, type: 'bandpass', f0: 1500, q: 4 }); this.tone(o, { t: 0.02, dur: 0.35, gain: 0.07, f0: 190, f1: 260, type: 'sawtooth', attack: 0.1 }); this.burst(o, { t: 0.3, dur: 0.07, gain: 0.25, f0: 500, f1: 150 }); }
  }
  crash(pos: THREE.Vector3) { if (!this.started) return; const o = this.out(pos, 0.3); this.burst(o, { dur: 0.3, gain: 1.2, type: 'bandpass', f0: 1100, f1: 400, q: 0.8 }); this.burst(o, { t: 0.05, dur: 0.4, gain: 0.5, f0: 2500, f1: 300 }); this.tone(o, { dur: 0.16, gain: 0.6, f0: 140, f1: 60, type: 'triangle' }); }
  crackle(pos: THREE.Vector3, amount = 1) { if (!this.started) return; const o = this.out(pos, 0.1); this.burst(o, { dur: 0.05 + Math.random() * 0.06, gain: (0.25 + Math.random() * 0.35) * amount, type: 'bandpass', f0: 900 + Math.random() * 2600, q: 1.2 }); if (Math.random() < 0.5) this.burst(o, { dur: 0.3, gain: 0.16 * amount, type: 'lowpass', f0: 260, attack: 0.08 }); }
  hiss(pos: THREE.Vector3) { if (!this.started) return; const o = this.out(pos, 0.1); this.burst(o, { dur: 0.06, gain: 0.7, f0: 2000, f1: 400 }); this.burst(o, { t: 0.05, dur: 3.5, gain: 0.3, type: 'highpass', f0: 3500, attack: 0.2 }); }
  bang(pos: THREE.Vector3) { if (!this.started) return; const o = this.out(pos, 0.7); this.burst(o, { dur: 0.08, gain: 2.2, type: 'highpass', f0: 1500 }); this.burst(o, { dur: 0.5, gain: 1.4, f0: 6000, f1: 300 }); this.tone(o, { dur: 0.25, gain: 1.2, f0: 220, f1: 60, type: 'triangle' }); }
  /** Ears ringing after a flashbang. */
  ringing(amount: number) { if (!this.started) return; const o = this.ctx.createGain(); o.connect(this.sfx); this.tone(o, { dur: 1.5 + amount * 3, gain: 0.18 * amount, f0: 5200, attack: 0.05 }); this.tone(o, { dur: 1.2 + amount * 2.5, gain: 0.1 * amount, f0: 7400, attack: 0.05 }); }
  /** Steel target ring. */
  steel(pos: THREE.Vector3, head: boolean) {
    if (!this.started) return;
    const o = this.out(pos, 0.35); const base = head ? 1480 : 890;
    this.burst(o, { dur: 0.03, gain: 0.7, type: 'highpass', f0: 2500 });
    for (const [m, g, d] of [[1, 0.4, 0.9], [2.32, 0.25, 0.6], [3.87, 0.16, 0.4], [5.1, 0.08, 0.25]]) this.tone(o, { dur: d, gain: g, f0: base * m * (0.99 + Math.random() * 0.02) });
  }
  casing(pos: THREE.Vector3, surf: Surface) {
    if (!this.started) return;
    const o = this.out(pos); const f = (surf === 'metal' ? 5200 : 4300) * (0.9 + Math.random() * 0.25);
    for (const [t, g] of [[0, 0.07], [0.09, 0.04], [0.15, 0.02]]) { this.tone(o, { t, dur: 0.07, gain: g, f0: f }); this.tone(o, { t, dur: 0.05, gain: g * 0.6, f0: f * 1.47 }); }
  }
  hitmarker(head: boolean) { if (!this.started) return; const o = this.out(); this.tone(o, { dur: 0.05, gain: 0.16, f0: head ? 2100 : 1500, type: 'triangle' }); if (head) this.tone(o, { t: 0.04, dur: 0.07, gain: 0.14, f0: 2800, type: 'triangle' }); }
  melee(hit: boolean) { if (!this.started) return; const o = this.out(); this.burst(o, { dur: 0.14, gain: 0.16, type: 'bandpass', f0: 500, f1: 1800, q: 0.8, attack: 0.05 }); if (hit) { this.burst(o, { t: 0.02, dur: 0.07, gain: 0.6, f0: 900, f1: 200 }); this.tone(o, { t: 0.02, dur: 0.1, gain: 0.4, f0: 130, f1: 60 }); } }
  heartbeat() { if (!this.started) return; const o = this.out(); this.tone(o, { dur: 0.11, gain: 0.34, f0: 62, f1: 40, type: 'sine' }); setTimeout(() => { if (this.started) this.tone(this.out(), { dur: 0.13, gain: 0.26, f0: 54, f1: 36, type: 'sine' }); }, 190); }
  hurt(amount: number) { if (!this.started) return; const o = this.out(); const g = Math.min(0.5, 0.2 + amount / 120); this.tone(o, { dur: 0.16, gain: g, f0: 150, f1: 60, type: 'triangle' }); this.burst(o, { dur: 0.1, gain: g * 0.8, f0: 700, f1: 200 }); }
  vault() { if (!this.started) return; const o = this.out(); this.burst(o, { dur: 0.25, gain: 0.1, type: 'bandpass', f0: 700, f1: 1700, q: 0.7, attack: 0.1 }); this.burst(o, { t: 0.12, dur: 0.06, gain: 0.2, f0: 600, f1: 200 }); }
  kill() { if (!this.started) return; const o = this.ctx.createGain(); o.connect(this.sfx); this.tone(o, { dur: 0.09, gain: 0.16, f0: 880, type: 'triangle' }); this.tone(o, { t: 0.07, dur: 0.16, gain: 0.16, f0: 1320, type: 'triangle' }); }
  /** Team radio blip (uses the Voice volume). */
  radio() { if (!this.started) return; const o = this.ctx.createGain(); o.gain.value = settings.voice; o.connect(this.sfx); this.burst(o, { dur: 0.05, gain: 0.12, type: 'bandpass', f0: 2400, q: 3 }); this.tone(o, { t: 0.04, dur: 0.05, gain: 0.06, f0: 1700, type: 'square' }); this.burst(o, { t: 0.1, dur: 0.12, gain: 0.05, type: 'bandpass', f0: 1800, q: 1 }); }
  beep(pos: THREE.Vector3) { if (!this.started) return; const o = this.out(pos); this.tone(o, { dur: 0.07, gain: 0.5, f0: 2300, type: 'square' }); }
  explosion(pos: THREE.Vector3) { if (!this.started) return; const o = this.out(pos, 0.9); this.burst(o, { dur: 1.6, gain: 2.2, f0: 2600, f1: 60, q: 0.6 }); this.burst(o, { dur: 0.25, gain: 1.6, type: 'highpass', f0: 900 }); this.tone(o, { dur: 1.2, gain: 1.8, f0: 90, f1: 28, type: 'triangle' }); this.burst(o, { t: 0.3, dur: 2.2, gain: 0.5, f0: 500, f1: 80 }); }
  flashlight() { if (!this.started) return; this.burst(this.out(), { dur: 0.025, gain: 0.3, type: 'bandpass', f0: 2800, q: 6 }); }
  cloth() { if (!this.started) return; this.burst(this.out(), { dur: 0.18, gain: 0.05, type: 'bandpass', f0: 900, f1: 1800, q: 0.7, attack: 0.06 }); }
  ui(kind: 'hover' | 'click' | 'back' | 'start' | 'complete') {
    if (!this.started) return;
    const o = this.ctx.createGain(); o.connect(this.sfx);
    if (kind === 'hover') this.tone(o, { dur: 0.04, gain: 0.05, f0: 1250, type: 'sine' });
    else if (kind === 'click') { this.tone(o, { dur: 0.07, gain: 0.13, f0: 660, f1: 990, type: 'triangle' }); this.burst(o, { dur: 0.02, gain: 0.1, type: 'highpass', f0: 4000 }); }
    else if (kind === 'back') this.tone(o, { dur: 0.09, gain: 0.12, f0: 700, f1: 420, type: 'triangle' });
    else if (kind === 'start') { this.tone(o, { dur: 0.5, gain: 0.16, f0: 110, f1: 55, type: 'sawtooth' }); this.tone(o, { dur: 0.25, gain: 0.12, f0: 440, f1: 880, type: 'triangle' }); this.burst(o, { dur: 0.5, gain: 0.1, f0: 400, f1: 4000, attack: 0.3 }); }
    else for (const [t, f] of [[0, 523], [0.11, 659], [0.22, 784], [0.36, 1047]]) this.tone(o, { t, dur: 0.3, gain: 0.12, f0: f, type: 'triangle' });
  }

  // ---- loops -----------------------------------------------------------
  /** No birdsong at night or in the rain. */
  quietBirds = false;
  private indoor = 0; private ambGain: GainNode | null = null; private ambFilter: BiquadFilterNode | null = null; private roomGain!: GainNode;
  /** 0 = out in the open, 1 = deep inside a building. Changes reverb and how the outdoors sounds. */
  setIndoor(v: number) {
    if (!this.started || Math.abs(v - this.indoor) < 0.02) return; this.indoor = v; const t = this.ctx.currentTime;
    this.reverbGain.gain.setTargetAtTime(0.55 * (1 - v * 0.8), t, 0.3); this.roomGain.gain.setTargetAtTime(0.9 * v, t, 0.3);
    if (this.ambFilter) this.ambFilter.frequency.setTargetAtTime(420 - v * 250, t, 0.4); if (this.ambGain) this.ambGain.gain.setTargetAtTime(0.085 * (1 - v * 0.55), t, 0.4);
  }
  private rainNodes: { stop: () => void; g: GainNode; f: BiquadFilterNode } | null = null;
  /** Steady rain. Sounds full outside and dull through the roof indoors. */
  setRain(on: boolean) {
    if (!this.started) return;
    if (!on) { this.rainNodes?.stop(); this.rainNodes = null; return; }
    if (this.rainNodes) { this.rainNodes.g.gain.setTargetAtTime(0.16 * (1 - this.indoor * 0.6), this.ctx.currentTime, 0.4); this.rainNodes.f.frequency.setTargetAtTime(5200 - this.indoor * 4200, this.ctx.currentTime, 0.4); return; }
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 5200; const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 2);
    src.connect(hp); hp.connect(f); f.connect(g); g.connect(this.sfx); src.start();
    this.rainNodes = { g, f, stop: () => { g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3); setTimeout(() => src.stop(), 1500); } };
  }
  /** Outdoor wind bed with occasional birdsong (muffled indoors). */
  setAmbience(on: boolean) {
    if (!this.started) return;
    if (!on) { this.ambience?.stop(); this.ambience = null; return; }
    if (this.ambience) return;
    const ctx = this.ctx; const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = this.ambFilter = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.4;
    const g = this.ambGain = ctx.createGain(); g.gain.value = 0.0001; g.gain.linearRampToValueAtTime(0.085, ctx.currentTime + 2);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09; const lg = ctx.createGain(); lg.gain.value = 150; lfo.connect(lg); lg.connect(f.frequency);
    src.connect(f); f.connect(g); g.connect(this.sfx); src.start(); lfo.start();
    const birds = setInterval(() => {
      if (ctx.state !== 'running' || Math.random() < 0.45 || this.quietBirds) return;
      const out = this.out(new THREE.Vector3((Math.random() - 0.5) * 60, 8 + Math.random() * 6, (Math.random() - 0.5) * 60), 0.2, this.indoor > 0.5); const base = 2600 + Math.random() * 2600, n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) this.tone(out, { t: i * (0.09 + Math.random() * 0.05), dur: 0.07, gain: 0.5 * (1 - this.indoor * 0.6), f0: base * (1 + Math.random() * 0.25), f1: base * (0.8 + Math.random() * 0.5) });
    }, 1700);
    this.ambience = { stop: () => { clearInterval(birds); g.gain.cancelScheduledValues(ctx.currentTime); g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.3); setTimeout(() => { src.stop(); lfo.stop(); }, 1500); this.ambGain = null; this.ambFilter = null; } };
  }
  /** Slow, dark menu pad. */
  setMusic(on: boolean) {
    if (!this.started) return;
    if (!on) { this.musicNodes?.stop(); this.musicNodes = null; return; }
    if (this.musicNodes) return;
    const ctx = this.ctx; const out = ctx.createGain(); out.gain.value = 0.0001; out.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 4);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 1.2;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05; const lg = ctx.createGain(); lg.gain.value = 260; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    lp.connect(out); out.connect(this.music);
    const wet = ctx.createGain(); wet.gain.value = 0.5; lp.connect(wet); const rv = ctx.createConvolver(); rv.buffer = this.reverb.buffer; wet.connect(rv); rv.connect(out);
    const oscs: OscillatorNode[] = [lfo];
    // D minor add9 drone, slowly beating.
    for (const [f, g, type] of [[36.71, 0.3, 'sine'], [73.42, 0.16, 'sawtooth'], [73.9, 0.14, 'sawtooth'], [110, 0.1, 'sawtooth'], [174.6, 0.06, 'triangle'], [220.4, 0.05, 'triangle'], [329.6, 0.03, 'sine']] as [number, number, OscillatorType][]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const gg = ctx.createGain(); gg.gain.value = g;
      const trem = ctx.createOscillator(); trem.frequency.value = 0.03 + Math.random() * 0.08; const tg = ctx.createGain(); tg.gain.value = g * 0.5; trem.connect(tg); tg.connect(gg.gain); trem.start();
      o.connect(gg); gg.connect(lp); o.start(); oscs.push(o, trem);
    }
    // Sparse distant pulse.
    const pulse = setInterval(() => { if (ctx.state === 'running') this.tone(lp, { dur: 1.8, gain: 0.22, f0: 55, f1: 36.7, attack: 0.02 }); }, 4800);
    this.musicNodes = { stop: () => { clearInterval(pulse); out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.5); setTimeout(() => oscs.forEach((o) => o.stop()), 2500); } };
  }
}
