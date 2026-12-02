import * as THREE from 'three';
import { settings, keyName, onSettingsChanged } from '../core/settings';

const $ = (id: string) => document.getElementById(id)!;
export interface SlotState { id: string; name: string; ammo: number; reserve: number; mag: number }
export interface HudState {
  slots: SlotState[]; active: number; fireMode: string; tags: string[]; health: number; armour: number; spread: number; ads: number; reloading: boolean; yaw: number;
  courseTime: number; courseRunning: boolean; targetsDown: number; targetsTotal: number; lean: number; crouch: number; sprint: boolean; fov: number; best: number;
  prompt: string; shots: number; hits: number; headshots: number; scoreboard: boolean;
}
export const fmtTime = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const PX_PER_DEG = 4;
const _v = new THREE.Vector3();

const HUD_HTML = `
<div id="fps"></div>
<div id="topbar"><div class="team blue" id="team-a"></div><div class="clock"><span id="mode-label">TRAINING</span><b id="clock">00:00</b></div><div class="team orange" id="team-b"></div></div>
<div id="compass"><div id="compass-strip"></div><i></i></div>
<div id="course"><span class="lbl">KILLHOUSE</span><b id="course-time">00:00.00</b><span class="sep"></span><span class="lbl">TARGETS</span><b id="course-targets">0/12</b><span class="sep"></span><span class="lbl">BEST</span><b id="course-best">--</b></div>
<div id="feed"></div>
<div id="dmg"></div><div id="hurt"></div>
<div id="objective"><i></i><span id="obj-label"></span><em id="obj-dist"></em></div>
<div id="crosshair"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="c"></i><i class="o"></i></div>
<div id="hitmarker"><i></i><i></i><i></i><i></i></div>
<div id="banner"><h2 id="banner-title"></h2><p id="banner-sub"></p></div>
<div id="hint"></div><div id="prompt"></div>
<div id="vitals">
  <div class="stance"><span id="lean-l">◀</span><span id="stance">STANDING</span><span id="lean-r">▶</span></div>
  <div class="armour"><svg viewBox="0 0 24 24"><path d="M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.700 8-6 8-11V5z" fill="currentColor"/></svg><div class="segs" id="armour"></div></div>
  <div class="hp"><svg viewBox="0 0 24 24"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z" fill="currentColor"/></svg><b id="hp">100</b><div class="hpbar"><i id="hp-bar"></i></div></div>
</div>
<div id="weapons">
  <div class="slots" id="slots"></div>
  <div class="active">
    <div class="wicon" id="wicon"></div>
    <div class="wname" id="wname"></div>
    <div class="count"><b id="ammo-mag">30</b><span>/</span><span id="ammo-res">150</span></div>
    <div class="mode"><span id="tags"></span><span id="fire-mode">AUTO</span><span id="reload-tip"></span></div>
  </div>
</div>
<div id="scoreboard"><h3>TRAINING SESSION</h3><div class="sb-grid" id="sb-grid"></div><p>Full team scoreboard arrives with bots and multiplayer.</p></div>
<div id="controls-card"></div>`;

export class Hud {
  private el: Record<string, HTMLElement> = {};
  private last: Record<string, string | number | boolean> = {};
  private fpsT = 0; private frames = 0;
  private dmg: { el: HTMLElement; from: THREE.Vector3; t: number }[] = [];
  iconFor: (id: string) => string = () => '';

  constructor() {
    $('hud').innerHTML = HUD_HTML;
    for (const id of ['ammo-mag', 'ammo-res', 'wname', 'hp', 'hp-bar', 'crosshair', 'hitmarker', 'compass-strip', 'course-time', 'course-targets', 'course-best', 'banner', 'banner-title', 'banner-sub', 'hint', 'prompt', 'stance', 'lean-l', 'lean-r', 'reload-tip', 'fps', 'controls-card', 'feed', 'dmg', 'hurt', 'objective', 'obj-label', 'obj-dist', 'armour', 'slots', 'wicon', 'tags', 'fire-mode', 'clock', 'scoreboard', 'sb-grid', 'course']) this.el[id] = $(id);
    const names: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    let html = '';
    for (let d = -360; d < 720; d += 15) {
      const n = ((d % 360) + 360) % 360, x = d * PX_PER_DEG;
      html += names[n] ? `<span class="${n % 90 === 0 ? 'maj' : ''}" style="left:${x}px">${names[n]}</span>` : `<span style="left:${x}px">${n}</span>`;
      html += `<span class="tick" style="left:${x}px"></span>`;
    }
    this.el['compass-strip'].innerHTML = html;
    this.el.armour.innerHTML = '<i></i>'.repeat(5);
    this.applySettings(); onSettingsChanged(() => this.applySettings());
  }
  /** Things that only change when the player edits settings. */
  applySettings() {
    const c = this.el.crosshair; c.className = 'ch-' + settings.crosshair; c.style.setProperty('--ch', settings.crosshairColor);
    document.documentElement.dataset.cb = settings.colourblind;
    const b = settings.binds, k = (a: keyof typeof b) => keyName(b[a]) || '—';
    this.el['controls-card'].innerHTML = '<h5>CONTROLS</h5>' + [['Move', `${k('forward')} ${k('left')} ${k('back')} ${k('right')}`], ['Lean', `${k('leanLeft')} / ${k('leanRight')}`], ['Aim', k('ads')], ['Fire', k('fire')], ['Reload', k('reload')], ['Weapons', `${k('primary')} / ${k('secondary')}`], ['Crouch', k('crouch')], ['Sprint', k('sprint')], ['Jump / vault', k('jump')], ['Melee', k('melee')], ['Light / laser', `${k('flashlight')} / ${k('laser')}`], ['Pause', 'Esc']].map(([a, v]) => `<div><span>${a}</span><kbd>${v}</kbd></div>`).join('');
    this.last = {};
  }
  private set(key: string, el: HTMLElement, v: string | number) { if (this.last[key] !== v) { this.last[key] = v; el.textContent = String(v); } }
  private cls(key: string, el: HTMLElement, name: string, on: boolean) { if (this.last[key] !== on) { this.last[key] = on; el.classList.toggle(name, on); } }

  showControls() { this.el['controls-card'].classList.add('show'); setTimeout(() => this.el['controls-card'].classList.remove('show'), 10000); }
  hitmarker(head: boolean) { const e = this.el.hitmarker; e.className = ''; void e.offsetWidth; e.className = head ? 'hit head' : 'hit'; }
  banner(title: string, sub: string, ms = 0) { this.el['banner-title'].innerHTML = title; this.el['banner-sub'].textContent = sub; this.el.banner.classList.add('show'); if (ms) setTimeout(() => this.el.banner.classList.remove('show'), ms); }
  courseComplete(time: number, best: number, isBest: boolean, acc: number) { this.banner(isBest ? 'NEW <b>BEST</b>' : 'COURSE <b>CLEAR</b>', `${fmtTime(time)}  ·  BEST ${fmtTime(best)}  ·  ACCURACY ${Math.round(acc * 100)}%`); }
  courseReset() { this.el.banner.classList.remove('show'); }
  /** Kill feed line, e.g. YOU [gun] TARGET. */
  feed(who: string, weaponId: string, victim: string, head: boolean, friendly = true) {
    const row = document.createElement('div'); row.className = 'row' + (friendly ? ' mine' : '');
    row.innerHTML = `<b>${who}</b><img src="${this.iconFor(weaponId)}" alt="">${head ? '<svg viewBox="0 0 24 24" class="hs"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M12 1v6M12 17v6M1 12h6M17 12h6" stroke="currentColor" stroke-width="2.5"/></svg>' : ''}<span>${victim}</span>`;
    const f = this.el.feed; f.appendChild(row); while (f.children.length > 6) f.firstChild!.remove();
    setTimeout(() => row.classList.add('out'), 5000); setTimeout(() => row.remove(), 5600);
  }
  /** Red arc pointing towards where damage came from (or a plain flash for falls). */
  damage(from: THREE.Vector3 | null) {
    const h = this.el.hurt; h.classList.remove('on'); void h.offsetWidth; h.classList.add('on');
    if (!from) return;
    const el = document.createElement('i'); this.el.dmg.appendChild(el); this.dmg.push({ el, from: from.clone(), t: 1.6 });
  }
  clearFeed() { this.el.feed.innerHTML = ''; for (const d of this.dmg) d.el.remove(); this.dmg = []; }

  /** Screen marker for a world position; clamps to the screen edge when off-screen. */
  objective(cam: THREE.PerspectiveCamera, world: THREE.Vector3 | null, label = '', playerPos?: THREE.Vector3) {
    const e = this.el.objective;
    if (!world) { this.cls('obj', e, 'show', false); return; }
    this.cls('obj', e, 'show', true);
    _v.copy(world).project(cam);
    const behind = _v.z > 1; let x = _v.x, y = _v.y;
    if (behind) { x = -x; y = -1; }
    const m = Math.max(Math.abs(x) / 0.9, Math.abs(y) / 0.82, 1); x /= m; y /= m;
    e.style.transform = `translate(${((x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - y) / 2 * innerHeight).toFixed(1)}px)`;
    this.set('objl', this.el['obj-label'], label);
    if (playerPos) this.set('objd', this.el['obj-dist'], Math.round(playerPos.distanceTo(world)) + ' M');
  }

  update(dt: number, s: HudState, camPos?: THREE.Vector3) {
    const e = this.el, w = s.slots[s.active];
    // weapon slots
    const slotKey = s.slots.map((x) => x.id).join(',') + s.active;
    if (this.last.slotKey !== slotKey) {
      this.last.slotKey = slotKey;
      e.slots.innerHTML = s.slots.map((x, i) => `<div class="slot${i === s.active ? ' on' : ''}"><kbd>${i + 1}</kbd><img src="${this.iconFor(x.id)}" alt=""><b data-i="${i}"></b></div>`).join('');
      e.wicon.style.backgroundImage = `url(${this.iconFor(w.id)})`;
    }
    s.slots.forEach((x, i) => { const k = 'slot' + i, v = `${x.ammo}/${x.reserve}`; if (this.last[k] !== v) { this.last[k] = v; const b = e.slots.querySelector(`b[data-i="${i}"]`); if (b) b.textContent = String(x.ammo + x.reserve); } });
    this.set('mag', e['ammo-mag'], w.ammo); this.set('res', e['ammo-res'], w.reserve); this.set('wn', e.wname, w.name); this.set('fm', e['fire-mode'], s.fireMode);
    const tags = s.tags.join(' · '); if (this.last.tags !== tags) { this.last.tags = tags; e.tags.textContent = tags; }
    const low = w.ammo <= Math.max(1, Math.floor(w.mag * 0.27));
    this.cls('low', e['ammo-mag'], 'low', low);
    const tip = low && !s.reloading && w.reserve > 0; this.cls('rt', e['reload-tip'], 'show', tip); if (tip) this.set('rtt', e['reload-tip'], `[${keyName(settings.binds.reload)}] RELOAD`);
    // vitals
    this.set('hp', e.hp, Math.ceil(s.health));
    const hpw = Math.max(0, s.health) + '%'; if (this.last.hpw !== hpw) { this.last.hpw = hpw; e['hp-bar'].style.width = hpw; }
    this.cls('hplow', e.hp, 'low', s.health <= 30);
    const seg = Math.ceil(s.armour / 20); if (this.last.arm !== seg) { this.last.arm = seg; [...e.armour.children].forEach((c, i) => c.classList.toggle('on', i < seg)); }
    // crosshair gap follows real bullet spread
    const gap = Math.round(4 + s.spread * (innerHeight / s.fov));
    if (this.last.gap !== gap) { this.last.gap = gap; e.crosshair.style.setProperty('--gap', gap + 'px'); }
    const op = s.ads > 0.5 || s.sprint ? '0' : '1'; if (this.last.cop !== op) { this.last.cop = op; e.crosshair.style.opacity = op; }
    // compass (yaw 0 = north, turning right increases bearing)
    const bearing = ((-s.yaw * 180 / Math.PI) % 360 + 360) % 360;
    e['compass-strip'].style.transform = `translateX(${-bearing * PX_PER_DEG}px)`;
    this.set('ct', e['course-time'], fmtTime(s.courseTime)); this.set('cg', e['course-targets'], `${s.targetsDown}/${s.targetsTotal}`); this.set('cb', e['course-best'], s.best ? fmtTime(s.best) : '--');
    this.set('clk', e.clock, fmtTime(s.courseTime).slice(0, 5)); this.cls('crun', e.course, 'run', s.courseRunning);
    this.set('st', e.stance, s.sprint ? 'SPRINTING' : s.crouch > 0.5 ? 'CROUCHED' : 'STANDING');
    this.cls('ll', e['lean-l'], 'on', s.lean < -0.3); this.cls('lr', e['lean-r'], 'on', s.lean > 0.3);
    const hint = s.reloading ? 'RELOADING' : w.ammo === 0 && w.reserve === 0 ? 'OUT OF AMMO' : '';
    if (this.last.hint !== hint) { this.last.hint = hint; e.hint.textContent = hint; e.hint.classList.toggle('show', !!hint); }
    if (this.last.prompt !== s.prompt) { this.last.prompt = s.prompt; e.prompt.innerHTML = s.prompt; e.prompt.classList.toggle('show', !!s.prompt); }
    // damage direction arcs
    if (this.dmg.length && camPos) {
      for (const d of this.dmg) {
        d.t -= dt;
        const ang = Math.atan2(d.from.x - camPos.x, -(d.from.z - camPos.z)) + s.yaw; // 0 = straight ahead
        d.el.style.transform = `rotate(${ang}rad)`; d.el.style.opacity = String(Math.min(1, d.t));
        if (d.t <= 0) d.el.remove();
      }
      this.dmg = this.dmg.filter((d) => d.t > 0);
    }
    // scoreboard (held)
    this.cls('sb', e.scoreboard, 'show', s.scoreboard);
    if (s.scoreboard) {
      const acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0, hs = s.hits ? Math.round(s.headshots / s.hits * 100) : 0;
      const html = [['SHOTS FIRED', s.shots], ['HITS', s.hits], ['ACCURACY', acc + '%'], ['HEADSHOTS', hs + '%'], ['TARGETS', `${s.targetsDown}/${s.targetsTotal}`], ['BEST RUN', s.best ? fmtTime(s.best) : '--']].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
      if (this.last.sbh !== html) { this.last.sbh = html; e['sb-grid'].innerHTML = html; }
    }
    this.frames++; this.fpsT += dt;
    if (this.fpsT >= 0.5) { e.fps.textContent = settings.showFps ? `${Math.round(this.frames / this.fpsT)} FPS` : ''; this.frames = 0; this.fpsT = 0; }
  }
}
