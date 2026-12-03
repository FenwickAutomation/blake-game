import * as THREE from 'three';
import { settings, keyName, onSettingsChanged } from '../core/settings';

const $ = (id: string) => document.getElementById(id)!;
export interface SlotState { id: string; name: string; ammo: number; reserve: number; mag: number }
export interface HudState {
  slots: SlotState[]; active: number; fireMode: string; tags: string[]; health: number; armour: number; spread: number; ads: number; reloading: boolean; yaw: number;
  courseTime: number; courseRunning: boolean; targetsDown: number; targetsTotal: number; lean: number; crouch: number; sprint: boolean; fov: number; best: number;
  prompt: string; shots: number; hits: number; headshots: number; scoreboard: boolean;
  maxArmour?: number; gadget?: { name: string; count: number; key: string } | null;
  /** Set while playing a match. */
  match?: { label: string; clock: string; left: string; right: string; pipsA: boolean[] | null; pipsB: boolean[] | null; markers: { pos: THREE.Vector3; label: string }[]; progress: { label: string; value: number } | null; sub: string; rows: { name: string; team: number; k: number; d: number; score: number; me: boolean; alive: boolean; ping?: number }[]; ffa: boolean } | null;
  dead: boolean;
}
export const fmtTime = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`; };
const PX_PER_DEG = 4;
const _v = new THREE.Vector3();

const HUD_HTML = `
<div id="fps"></div>
<div id="topbar"><div class="team blue" id="team-a"></div><b class="tscore blue" id="score-a"></b><div class="clock"><span id="mode-label">TRAINING</span><b id="clock">00:00</b></div><b class="tscore orange" id="score-b"></b><div class="team orange" id="team-b"></div></div>
<div id="subline"></div><div id="radio"></div><div id="progress"><span id="progress-label"></span><div><i id="progress-bar"></i></div></div><div id="markers"></div>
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
<div id="scoreboard"><h3 id="sb-title">TRAINING SESSION</h3><div class="sb-grid" id="sb-grid"></div><div id="sb-table"></div></div>
<div id="gadget"></div><div id="killcard"></div><div id="flashbang"></div>
<div id="controls-card"></div>`;

export class Hud {
  private el: Record<string, HTMLElement> = {};
  private last: Record<string, string | number | boolean> = {};
  private fpsT = 0; private frames = 0;
  private dmg: { el: HTMLElement; from: THREE.Vector3; t: number }[] = [];
  iconFor: (id: string) => string = () => '';
  cam: THREE.PerspectiveCamera | null = null;

  constructor() {
    $('hud').innerHTML = HUD_HTML;
    for (const id of ['ammo-mag', 'ammo-res', 'wname', 'hp', 'hp-bar', 'crosshair', 'hitmarker', 'compass-strip', 'course-time', 'course-targets', 'course-best', 'banner', 'banner-title', 'banner-sub', 'hint', 'prompt', 'stance', 'lean-l', 'lean-r', 'reload-tip', 'fps', 'controls-card', 'feed', 'dmg', 'hurt', 'objective', 'obj-label', 'obj-dist', 'armour', 'slots', 'wicon', 'tags', 'fire-mode', 'clock', 'scoreboard', 'sb-grid', 'course', 'mode-label', 'team-a', 'team-b', 'score-a', 'score-b', 'subline', 'radio', 'progress', 'progress-label', 'progress-bar', 'markers', 'sb-title', 'sb-table', 'vitals', 'weapons', 'flashbang', 'killcard', 'gadget']) this.el[id] = $(id);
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
  hitmarker(head: boolean, kill = false) { const e = this.el.hitmarker; e.className = ''; void e.offsetWidth; e.className = (head ? 'hit head' : 'hit') + (kill ? ' kill' : ''); }
  /** White-out from a flashbang (0..1). */
  flash(amount: number) { const f = this.el.flashbang; f.style.transition = 'none'; f.style.opacity = String(Math.min(1, 0.35 + amount)); void f.offsetWidth; f.style.transition = `opacity ${(1 + amount * 3.2).toFixed(1)}s ease-in ${(amount * 1.4).toFixed(1)}s`; f.style.opacity = '0'; }
  /** Card shown while dead: who got you, with what, and how much health they had left. */
  killedBy(name: string, weapon: string, hp: number) { const k = this.el.killcard; if (!name) { k.classList.remove('show'); return; } k.innerHTML = `<span>KILLED BY</span><b>${name}</b><em>${weapon}${hp > 0 ? ` · ${Math.ceil(hp)} HP LEFT` : ''}</em>`; k.classList.add('show'); }
  banner(title: string, sub: string, ms = 0) { this.el['banner-title'].innerHTML = title; this.el['banner-sub'].textContent = sub; this.el.banner.classList.add('show'); if (ms) setTimeout(() => this.el.banner.classList.remove('show'), ms); }
  courseComplete(time: number, best: number, isBest: boolean, acc: number) { this.banner(isBest ? 'NEW <b>BEST</b>' : 'COURSE <b>CLEAR</b>', `${fmtTime(time)}  ·  BEST ${fmtTime(best)}  ·  ACCURACY ${Math.round(acc * 100)}%`); }
  courseReset() { this.el.banner.classList.remove('show'); }
  /** Kill feed line, e.g. YOU [gun] TARGET. */
  feed(who: string, weaponId: string, victim: string, head: boolean, friendly = true, victimFriendly = false) {
    const row = document.createElement('div'); row.className = 'row' + (friendly ? ' mine' : ' foe') + (victimFriendly ? ' vf' : '');
    const icon = this.iconFor(weaponId);
    row.innerHTML = `<b>${who}</b>${icon ? `<img src="${icon}" alt="">` : `<i class="wtxt">${weaponId.toUpperCase()}</i>`}${head ? '<svg viewBox="0 0 24 24" class="hs"><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M12 1v6M12 17v6M1 12h6M17 12h6" stroke="currentColor" stroke-width="2.5"/></svg>' : ''}<span>${victim}</span>`;
    const f = this.el.feed; f.appendChild(row); while (f.children.length > 6) f.firstChild!.remove();
    setTimeout(() => row.classList.add('out'), 5000); setTimeout(() => row.remove(), 5600);
  }
  /** Red arc pointing towards where damage came from (or a plain flash for falls). */
  damage(from: THREE.Vector3 | null) {
    const h = this.el.hurt; h.classList.remove('on'); void h.offsetWidth; h.classList.add('on');
    if (!from) return;
    const el = document.createElement('i'); this.el.dmg.appendChild(el); this.dmg.push({ el, from: from.clone(), t: 1.6 });
  }
  /** Score pop-up under the crosshair ("ENEMY DOWN +100"), and big call-outs ("DOUBLE KILL"). */
  popup(text: string, big = false) {
    let box = document.getElementById('popups'); if (!box) { box = document.createElement('div'); box.id = 'popups'; $('hud').appendChild(box); }
    const row = document.createElement('div'); row.className = big ? 'big' : ''; row.innerHTML = text; box.appendChild(row); while (box.children.length > 4) box.firstChild!.remove();
    setTimeout(() => row.classList.add('out'), big ? 2200 : 1500); setTimeout(() => row.remove(), big ? 2700 : 2000);
  }
  /** Operator ability readout (name, key and cooldown). */
  ability(name: string, key: string, cd: number, on: boolean) {
    let box = document.getElementById('ability'); if (!box) { box = document.createElement('div'); box.id = 'ability'; $('hud').appendChild(box); }
    const html = name ? `<kbd>${key}</kbd>${name}<span>${on ? 'ACTIVE' : cd > 0 ? cd + 's' : 'READY'}</span>` : ''; if (this.last.abil !== html) { this.last.abil = html; box.innerHTML = html; box.className = !name ? '' : 'show' + (cd > 0 && !on ? ' cd' : ''); }
  }
  /** Text chat box. Returns the element so the game can read what was typed. */
  chatBox(open: boolean): HTMLInputElement {
    let inp = document.getElementById('chat-in') as HTMLInputElement | null;
    if (!inp) { inp = document.createElement('input'); inp.id = 'chat-in'; inp.maxLength = 90; inp.placeholder = 'Type a message and press Enter'; inp.autocomplete = 'off'; $('hud').appendChild(inp); }
    inp.classList.toggle('show', open); if (open) { inp.value = ''; inp.focus(); } else inp.blur(); return inp;
  }
  chat(name: string, text: string, mine: boolean) {
    const row = document.createElement('div'); row.className = 'chat ' + (mine ? 'mine' : 'theirs'); const b = document.createElement('b'); b.textContent = name; row.append(b, document.createTextNode(text)); const r = this.el.radio; r.appendChild(row); while (r.children.length > 5) r.firstChild!.remove();
    setTimeout(() => row.classList.add('out'), 7000); setTimeout(() => row.remove(), 7600);
  }
  /** Team radio subtitle. */
  radio(name: string, text: string) {
    const row = document.createElement('div'); row.innerHTML = `<b>${name}</b>${text}`; const r = this.el.radio; r.appendChild(row); while (r.children.length > 4) r.firstChild!.remove();
    setTimeout(() => row.classList.add('out'), 4200); setTimeout(() => row.remove(), 4800);
  }
  static tableHtml(rows: { name: string; team: number; k: number; d: number; score: number; me: boolean; alive?: boolean }[], ffa: boolean) {
    const pg = rows.some((r) => (r as any).ping != null);
    const row = (r: (typeof rows)[0]) => `<tr class="${r.me ? 'me' : ''}${r.alive === false ? ' dead' : ''}"><td>${r.name}</td><td>${r.k}</td><td>${r.d}</td><td>${(r as any).a ?? 0}</td><td>${r.score}</td>${pg ? `<td>${(r as any).ping < 0 ? 'BOT' : (r as any).ping + ' ms'}</td>` : ''}</tr>`;
    const head = `<tr><th>OPERATOR</th><th>K</th><th>D</th><th>A</th><th>SCORE</th>${pg ? '<th>PING</th>' : ''}</tr>`;
    if (ffa) return `<table class="sbt">${head}${rows.map(row).join('')}</table>`;
    return [0, 1].map((t) => `<table class="sbt t${t}"><caption>${t ? 'ORANGE' : 'BLUE'}</caption>${head}${rows.filter((r) => r.team === t).map(row).join('')}</table>`).join('');
  }
  clearFeed() { this.el.feed.innerHTML = ''; this.el.radio.innerHTML = ''; this.el.banner.classList.remove('show'); for (const d of this.dmg) d.el.remove(); this.dmg = []; }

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
    const seg = Math.ceil(s.armour / ((s.maxArmour ?? 100) / 5)); if (this.last.arm !== seg) { this.last.arm = seg; [...e.armour.children].forEach((c, i) => c.classList.toggle('on', i < seg)); }
    const gd = s.gadget ? `<kbd>${s.gadget.key}</kbd><b>${s.gadget.name}</b><span>×${s.gadget.count}</span>` : ''; if (this.last.gd !== gd) { this.last.gd = gd; e.gadget.innerHTML = gd; e.gadget.classList.toggle('show', !!gd && !s.dead); e.gadget.classList.toggle('none', !!s.gadget && s.gadget.count === 0); }
    // crosshair gap follows real bullet spread
    const gap = Math.round(4 + s.spread * (innerHeight / s.fov));
    if (this.last.gap !== gap) { this.last.gap = gap; e.crosshair.style.setProperty('--gap', gap + 'px'); }
    const op = s.ads > 0.5 || s.sprint ? '0' : '1'; if (this.last.cop !== op) { this.last.cop = op; e.crosshair.style.opacity = op; }
    // compass (yaw 0 = north, turning right increases bearing)
    const bearing = ((-s.yaw * 180 / Math.PI) % 360 + 360) % 360;
    e['compass-strip'].style.transform = `translateX(${-bearing * PX_PER_DEG}px)`;
    this.set('ct', e['course-time'], fmtTime(s.courseTime)); this.set('cg', e['course-targets'], `${s.targetsDown}/${s.targetsTotal}`); this.set('cb', e['course-best'], s.best ? fmtTime(s.best) : '--');
    const m = s.match;
    this.cls('crun', e.course, 'run', s.courseRunning); this.cls('chide', e.course, 'hide', !!m);
    this.set('clk', e.clock, m ? m.clock : fmtTime(s.courseTime).slice(0, 5)); this.set('ml', e['mode-label'], m ? m.label : 'TRAINING');
    this.set('sa', e['score-a'], m ? m.left : ''); this.set('sbb', e['score-b'], m ? m.right : '');
    const pips = (key: string, el: HTMLElement, p: boolean[] | null | undefined) => { const v = p ? p.map((x) => (x ? 1 : 0)).join('') : ''; if (this.last[key] !== v) { this.last[key] = v; el.innerHTML = p ? p.map((x) => `<i class="${x ? '' : 'dead'}"></i>`).join('') : ''; } };
    pips('pa', e['team-a'], m?.pipsA); pips('pb', e['team-b'], m?.pipsB);
    const sub = m?.sub ?? ''; if (this.last.sub !== sub) { this.last.sub = sub; e.subline.textContent = sub; e.subline.classList.toggle('show', !!sub); }
    const pr = m?.progress ?? null; this.cls('prs', e.progress, 'show', !!pr); if (pr) { this.set('prl', e['progress-label'], pr.label); e['progress-bar'].style.width = (pr.value * 100).toFixed(1) + '%'; }
    this.cls('deadv', e.vitals, 'hide', s.dead); this.cls('deadw', e.weapons, 'hide', s.dead); this.cls('deadc', e.crosshair, 'hide', s.dead);
    // world markers (bomb sites, planted bomb)
    const mk = m?.markers ?? [], box = e.markers;
    while (box.children.length < mk.length) box.insertAdjacentHTML('beforeend', '<div class="wm"><i></i><span></span><em></em></div>');
    for (let i = 0; i < box.children.length; i++) {
      const el = box.children[i] as HTMLElement; if (i >= mk.length) { el.style.display = 'none'; continue; }
      el.style.display = ''; _v.copy(mk[i].pos).project(this.cam!); let x = _v.x, y = _v.y; if (_v.z > 1) { x = -x; y = -1; }
      const k = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.84, 1); x /= k; y /= k;
      el.style.transform = `translate(${((x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - y) / 2 * innerHeight).toFixed(1)}px)`;
      (el.children[1] as HTMLElement).textContent = mk[i].label; (el.children[2] as HTMLElement).textContent = camPos ? Math.round(camPos.distanceTo(mk[i].pos)) + ' M' : '';
    }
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
      if (m) { const html = Hud.tableHtml(m.rows, m.ffa); if (this.last.sbh !== html) { this.last.sbh = html; e['sb-table'].innerHTML = html; e['sb-grid'].innerHTML = ''; } this.set('sbt', e['sb-title'], m.label); }
      else {
        const acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0, hs = s.hits ? Math.round(s.headshots / s.hits * 100) : 0;
        const html = [['SHOTS FIRED', s.shots], ['HITS', s.hits], ['ACCURACY', acc + '%'], ['HEADSHOTS', hs + '%'], ['TARGETS', `${s.targetsDown}/${s.targetsTotal}`], ['BEST RUN', s.best ? fmtTime(s.best) : '--']].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
        if (this.last.sbh !== html) { this.last.sbh = html; e['sb-grid'].innerHTML = html; e['sb-table'].innerHTML = ''; } this.set('sbt', e['sb-title'], 'TRAINING SESSION');
      }
    }
    this.frames++; const nowMs = performance.now(); // real time, not the game's capped time step
    if (nowMs - this.fpsT >= 500) { e.fps.textContent = settings.showFps ? `${Math.round(this.frames * 1000 / (nowMs - this.fpsT))} FPS` : ''; this.frames = 0; this.fpsT = nowMs; }
  }
}
