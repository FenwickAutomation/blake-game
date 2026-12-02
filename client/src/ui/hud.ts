import { settings } from '../core/settings';

const $ = (id: string) => document.getElementById(id)!;
export interface HudState {
  ammo: number; reserve: number; weapon: string; health: number; spread: number; ads: number; reloading: boolean; yaw: number;
  courseTime: number; courseRunning: boolean; targetsDown: number; targetsTotal: number; lean: number; crouch: number; sprint: boolean; fov: number; best: number;
}
export const fmtTime = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const PX_PER_DEG = 4;

export class Hud {
  private el = { mag: $('ammo-mag'), res: $('ammo-res'), wname: $('wname'), hp: $('hp'), hpBar: $('hp-bar'), cross: $('crosshair'), hm: $('hitmarker'), strip: $('compass-strip'),
    cTime: $('course-time'), cTargets: $('course-targets'), cBest: $('course-best'), banner: $('banner'), bTitle: $('banner-title'), bSub: $('banner-sub'), hint: $('hint'),
    stance: $('stance'), leanL: $('lean-l'), leanR: $('lean-r'), reloadTip: $('reload-tip'), fps: $('fps'), card: $('controls-card') };
  private last: Record<string, string | number> = {};
  private fpsT = 0; private frames = 0;

  constructor() {
    // compass strip: 3 copies of 360 degrees so it can scroll seamlessly
    const names: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    let html = '';
    for (let d = -360; d < 720; d += 15) {
      const n = ((d % 360) + 360) % 360, x = d * PX_PER_DEG;
      html += names[n] ? `<span class="${n % 90 === 0 ? 'maj' : ''}" style="left:${x}px">${names[n]}</span>` : `<span style="left:${x}px">${n}</span>`;
      html += `<span class="tick" style="left:${x}px"></span>`;
    }
    this.el.strip.innerHTML = html;
    this.el.card.innerHTML = '<h5>CONTROLS</h5>' + [['Move', 'W A S D'], ['Lean', 'Q / E'], ['Aim', 'Right mouse'], ['Fire', 'Left mouse'], ['Reload', 'R'], ['Crouch', 'C'], ['Sprint', 'Ctrl'], ['Walk quietly', 'Shift'], ['Jump', 'Space'], ['Flashlight', 'F'], ['Pause', 'Esc']].map(([a, b]) => `<div><span>${a}</span><kbd>${b}</kbd></div>`).join('');
  }
  private set(key: string, el: HTMLElement, v: string | number) { if (this.last[key] !== v) { this.last[key] = v; el.textContent = String(v); } }

  showControls() { this.el.card.classList.add('show'); setTimeout(() => this.el.card.classList.remove('show'), 9000); }
  hitmarker(head: boolean) { const e = this.el.hm; e.className = ''; void e.offsetWidth; e.className = head ? 'hit head' : 'hit'; }
  courseComplete(time: number, best: number, isBest: boolean, acc: number) {
    this.el.bTitle.innerHTML = isBest ? 'NEW <b>BEST</b>' : 'COURSE <b>CLEAR</b>';
    this.el.bSub.textContent = `${fmtTime(time)}  ·  BEST ${fmtTime(best)}  ·  ACCURACY ${Math.round(acc * 100)}%`;
    this.el.banner.classList.add('show');
  }
  courseReset() { this.el.banner.classList.remove('show'); }

  update(dt: number, s: HudState) {
    const e = this.el;
    this.set('mag', e.mag, s.ammo); this.set('res', e.res, s.reserve); this.set('wn', e.wname, s.weapon);
    e.mag.classList.toggle('low', s.ammo <= 8);
    e.reloadTip.classList.toggle('show', s.ammo <= 8 && !s.reloading && s.reserve > 0);
    this.set('hp', e.hp, Math.ceil(s.health));
    const hpw = Math.max(0, s.health) + '%'; if (this.last.hpw !== hpw) { this.last.hpw = hpw; e.hpBar.style.width = hpw; }
    // crosshair gap follows real bullet spread
    const pxPerDeg = innerHeight / s.fov;
    const gap = Math.round(4 + s.spread * pxPerDeg);
    if (this.last.gap !== gap) { this.last.gap = gap; e.cross.style.setProperty('--gap', gap + 'px'); }
    const op = s.ads > 0.5 || s.sprint ? '0' : '1'; if (this.last.cop !== op) { this.last.cop = op; e.cross.style.opacity = op; }
    // compass (yaw 0 = north, turning right increases bearing)
    const bearing = ((-s.yaw * 180 / Math.PI) % 360 + 360) % 360;
    e.strip.style.transform = `translateX(${-bearing * PX_PER_DEG}px)`;
    this.set('ct', e.cTime, fmtTime(s.courseTime)); this.set('cg', e.cTargets, `${s.targetsDown}/${s.targetsTotal}`); this.set('cb', e.cBest, s.best ? fmtTime(s.best) : '--');
    this.set('st', e.stance, s.sprint ? 'SPRINTING' : s.crouch > 0.5 ? 'CROUCHED' : 'STANDING');
    e.leanL.classList.toggle('on', s.lean < -0.3); e.leanR.classList.toggle('on', s.lean > 0.3);
    const hint = s.reloading ? 'RELOADING' : s.ammo === 0 && s.reserve === 0 ? 'OUT OF AMMO' : '';
    if (this.last.hint !== hint) { this.last.hint = hint; e.hint.textContent = hint; e.hint.classList.toggle('show', !!hint); }
    // fps
    this.frames++; this.fpsT += dt;
    if (this.fpsT >= 0.5) { e.fps.textContent = settings.showFps ? `${Math.round(this.frames / this.fpsT)} FPS` : ''; this.frames = 0; this.fpsT = 0; }
  }
}
