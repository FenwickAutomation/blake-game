// Title screen, pause menu, loadout screen and the settings / credits panels.
import { settings, saveSettings, applyPreset, loadout, saveLoadout, keyName, store, ACTIONS, DEFAULT_BINDS, CROSSHAIR_COLORS, type Action, type Quality, type GfxOptions } from '../core/settings';
import type { AudioEngine } from '../core/audio';
import type { Input } from '../core/input';
import type { WeaponPreview } from './preview';
import { GAME_VERSION } from '../../../shared/protocol';
import { MAPS, MAP_ORDER } from '../../../shared/maps';
import { DIFFS, MODES, type Difficulty, type MatchConfig, type ModeId } from '../../../shared/sim/types';
import { Hud } from './hud';
import type { ResultView as MatchResult } from '../game/view';
import { WEAPONS, PRIMARIES, SECONDARIES, OPTICS, statBars, type WeaponDef, type OpticId, type LaserColor } from '../../../shared/weapons';

const $ = (id: string) => document.getElementById(id)!;
export interface MenuActions { play: (cfg: MatchConfig) => void; resume: () => void; restart: () => void; quitToMenu: () => void; gfxChanged: () => void }
type Tab = 'controls' | 'gameplay' | 'graphics' | 'audio';

export class Menu {
  private titlePanel = $('panel'); private pausePanel = $('pause-panel');
  private open: string | null = null; private tab: Tab = 'controls';
  private loTab: 'primary' | 'secondary' = 'primary';
  loadoutOpen = false;
  cfg: MatchConfig = { mode: 'tdm', difficulty: 'regular', teamSize: 3, map: 'house', ...store.get<Partial<MatchConfig>>('match', {}) };

  constructor(private audio: AudioEngine, private input: Input, private preview: WeaponPreview, private act: MenuActions) {
    $('ver').textContent = `v${GAME_VERSION} · Stage 4 build`;
    this.build($('menu'), [
      { id: 'play', label: 'PLAY OFFLINE', primary: true, run: () => this.toggle('play', this.titlePanel) },
      { id: 'mp', label: 'MULTIPLAYER', soon: true },
      { id: 'loadout', label: 'LOADOUT', run: () => this.showLoadout(true) },
      { id: 'ops', label: 'OPERATORS', soon: true },
      { id: 'settings', label: 'SETTINGS', run: () => this.toggle('settings', this.titlePanel) },
      { id: 'stats', label: 'STATS', soon: true },
      { id: 'credits', label: 'CREDITS', run: () => this.toggle('credits', this.titlePanel) },
      { id: 'quit', label: 'QUIT', run: () => this.toggle('quit', this.titlePanel) },
    ]);
    this.build($('pause-menu'), [
      { id: 'resume', label: 'RESUME', primary: true, run: () => act.resume() },
      { id: 'restart', label: 'RESTART', run: () => act.restart() },
      { id: 'ploadout', label: 'LOADOUT', run: () => this.showLoadout(true) },
      { id: 'psettings', label: 'SETTINGS', run: () => this.toggle('settings', this.pausePanel) },
      { id: 'pquit', label: 'QUIT TO MENU', run: () => act.quitToMenu() },
    ]);
    this.click($('end-again'), () => act.play(this.cfg), 'start'); this.click($('end-menu'), () => act.quitToMenu());
    $('lo-back').addEventListener('click', () => { this.audio.ui('back'); this.showLoadout(false); });
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.loadoutOpen && !this.input.capture) this.showLoadout(false); });
    addEventListener('resize', () => this.preview.resize());
  }
  private click(el: HTMLElement, fn: () => void, sound: 'click' | 'start' | 'back' = 'click') {
    el.addEventListener('mouseenter', () => this.audio.ui('hover'));
    el.addEventListener('click', () => { this.audio.start(); this.audio.ui(sound); fn(); });
  }
  private build(nav: HTMLElement, items: { id: string; label: string; primary?: boolean; soon?: boolean; run?: () => void }[]) {
    items.forEach((it, i) => {
      const b = document.createElement('button');
      b.className = 'mi' + (it.primary ? ' primary' : '') + (it.soon ? ' locked' : ''); b.dataset.id = it.id;
      b.style.animationDelay = `${0.25 + i * 0.06}s`;
      b.innerHTML = `<small>${String(i + 1).padStart(2, '0')}</small>${it.label}${it.soon ? '<span class="tag">COMING SOON</span>' : ''}`;
      if (!it.soon) this.click(b, () => it.run?.(), it.primary ? 'start' : 'click');
      nav.appendChild(b);
    });
  }
  closePanels() { this.open = null; this.input.capture = null; this.titlePanel.classList.remove('open'); this.pausePanel.classList.remove('open'); document.querySelectorAll('.mi.active').forEach((e) => e.classList.remove('active')); }
  private toggle(kind: string, panel: HTMLElement) {
    const was = this.open; this.closePanels();
    if (was === kind) { this.audio.ui('back'); return; }
    this.open = kind; this.render(kind, panel);
    panel.classList.add('open'); panel.scrollTop = 0;
    const id = { settings: panel === this.titlePanel ? 'settings' : 'psettings', credits: 'credits', quit: 'quit', play: 'play' }[kind]!;
    document.querySelector(`.mi[data-id="${id}"]`)?.classList.add('active');
  }
  private render(kind: string, panel: HTMLElement) {
    panel.innerHTML = '';
    if (kind === 'play') this.playPanel(panel); else if (kind === 'settings') this.settingsPanel(panel); else if (kind === 'credits') this.creditsPanel(panel); else this.quitPanel(panel);
  }

  // ------------------------------------------------------------------ operation setup
  private playPanel(p: HTMLElement) {
    const c = this.cfg, redo = () => { store.set('match', c); this.render('play', p); };
    p.insertAdjacentHTML('beforeend', '<h3>PLAY OFFLINE</h3><div class="sub">You and AI teammates against AI enemies. No internet needed.</div><h4>MODE</h4><div class="modes"></div>');
    const modes = p.querySelector('.modes')!;
    for (const id of ['tdm', 'bomb', 'ffa', 'training'] as ModeId[]) { const b = document.createElement('button'); b.className = 'mcard' + (c.mode === id ? ' on' : ''); b.innerHTML = `<b>${MODES[id].name}</b><span>${MODES[id].desc}</span>`; this.click(b, () => { c.mode = id; redo(); }); modes.appendChild(b); }
    const seg = <T extends string | number>(title: string, opts: [T, string][], cur: T, set: (v: T) => void, note = '') => {
      p.insertAdjacentHTML('beforeend', `<h4>${title}</h4>`); const box = document.createElement('div'); box.className = 'seg'; box.style.display = 'flex';
      for (const [v, name] of opts) { const b = document.createElement('button'); b.textContent = name; if (v === cur) b.classList.add('on'); this.click(b, () => { set(v); redo(); }); box.appendChild(b); }
      p.appendChild(box); if (note) p.insertAdjacentHTML('beforeend', `<p class="note" style="margin-top:8px">${note}</p>`);
    };
    if (c.mode !== 'training') {
      seg<Difficulty>('ENEMY SKILL', (Object.keys(DIFFS) as Difficulty[]).map((d) => [d, DIFFS[d].label]), c.difficulty, (v) => { c.difficulty = v; }, DIFFS[c.difficulty].blurb);
      seg<number>(c.mode === 'ffa' ? 'PLAYERS' : 'TEAM SIZE', [1, 2, 3, 4, 5].map((n) => [n, c.mode === 'ffa' ? String(n * 2) : `${n} v ${n}`]), c.teamSize, (v) => { c.teamSize = v; }, c.mode === 'ffa' ? 'You plus bots, everyone against everyone.' : 'You are on BLUE. The rest of your team are AI.');
    }
    if (!MAPS[c.map]) c.map = 'house';
    p.insertAdjacentHTML('beforeend', '<h4>MAP</h4><div class="modes maps"></div>'); const maps = p.querySelector('.maps')!;
    for (const id of MAP_ORDER) { const m = MAPS[id], locked = c.mode === 'training' && !m.training; const bt = document.createElement('button'); bt.className = 'mcard' + ((c.mode === 'training' ? m.training : c.map === id) ? ' on' : '') + (locked ? ' off' : ''); bt.innerHTML = `<b>${m.name}</b><span>${m.blurb}</span>`; if (!locked) this.click(bt, () => { c.map = id; redo(); }); maps.appendChild(bt); }
    if (c.mode === 'training') p.insertAdjacentHTML('beforeend', '<p class="note" style="margin-top:8px">Training always takes place at the Training Compound.</p>');
    const go = document.createElement('button'); go.className = 'btn go'; go.textContent = 'DEPLOY'; this.click(go, () => this.act.play({ ...c, map: c.mode === 'training' ? 'compound' : c.map }), 'start'); p.appendChild(go);
  }
  showEnd(r: MatchResult | null, ffa = false) {
    $('endscreen').classList.toggle('show', !!r); if (!r) return;
    const t = $('end-title'); t.textContent = r.title; t.className = r.win ? 'win' : 'lose'; $('end-sub').textContent = r.sub; $('end-mvp').innerHTML = `MVP  <b>${r.mvp}</b>`;
    $('end-table').innerHTML = Hud.tableHtml(r.rows, ffa);
  }

  // ------------------------------------------------------------------ settings
  private settingsPanel(p: HTMLElement) {
    p.insertAdjacentHTML('beforeend', '<h3>SETTINGS</h3><div class="sub">Saved automatically on this device.</div><div class="tabs"></div><div class="tabbody"></div>');
    const tabs = p.querySelector('.tabs')!, body = p.querySelector('.tabbody') as HTMLElement;
    for (const t of ['controls', 'gameplay', 'graphics', 'audio'] as Tab[]) {
      const b = document.createElement('button'); b.textContent = t.toUpperCase(); if (t === this.tab) b.classList.add('on');
      this.click(b, () => { this.tab = t; this.input.capture = null; const top = p.scrollTop; this.render('settings', p); p.scrollTop = top; });
      tabs.appendChild(b);
    }
    const head = (t: string) => body.insertAdjacentHTML('beforeend', `<h4>${t}</h4>`);
    const note = (t: string) => body.insertAdjacentHTML('beforeend', `<p class="note">${t}</p>`);
    const slider = (label: string, get: () => number, set: (v: number) => void, min: number, max: number, step: number, fmt: (v: number) => string, after?: () => void) => {
      const row = document.createElement('div'); row.className = 'row';
      row.innerHTML = `<label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${get()}"><output>${fmt(get())}</output>`;
      const inp = row.querySelector('input')!, out = row.querySelector('output')!;
      inp.addEventListener('input', () => { set(Number(inp.value)); out.textContent = fmt(get()); saveSettings(); this.audio.applyVolumes(); });
      if (after) inp.addEventListener('change', after);
      body.appendChild(row);
    };
    const seg = <T extends string>(label: string, opts: [T, string][], get: () => T | null, set: (v: T) => void) => {
      const row = document.createElement('div'); row.className = 'row';
      row.innerHTML = `<label>${label}</label><div class="seg"></div>`;
      const box = row.querySelector('.seg')!;
      for (const [v, name] of opts) {
        const b = document.createElement('button'); b.textContent = name; if (get() === v) b.classList.add('on');
        this.click(b, () => { set(v); saveSettings(); box.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); });
        box.appendChild(b);
      }
      body.appendChild(row);
    };
    const onoff = (label: string, get: () => boolean, set: (v: boolean) => void) => seg(label, [['off', 'OFF'], ['on', 'ON']], () => (get() ? 'on' : 'off'), (v) => set(v === 'on'));
    const pct = (v: number) => Math.round(v * 100) + '%';
    const S = settings;

    if (this.tab === 'controls') {
      head('MOUSE');
      slider('Sensitivity', () => S.sensitivity, (v) => { S.sensitivity = v; }, 1, 20, 0.5, (v) => v.toFixed(1));
      slider('Aiming sensitivity', () => S.adsSensitivity, (v) => { S.adsSensitivity = v; }, 0.2, 1.5, 0.05, (v) => v.toFixed(2) + 'x');
      onoff('Invert up / down', () => S.invertY, (v) => { S.invertY = v; });
      head('KEY BINDS');
      note('Click a button, then press the key, mouse button or wheel direction you want. Esc cancels.');
      const grid = document.createElement('div'); grid.className = 'binds'; body.appendChild(grid);
      const draw = () => {
        grid.innerHTML = '';
        (Object.keys(ACTIONS) as Action[]).forEach((a) => {
          const row = document.createElement('div'); row.innerHTML = `<span>${ACTIONS[a]}</span>`;
          const b = document.createElement('button'); b.textContent = S.binds[a] ? keyName(S.binds[a]) : '—'; if (!S.binds[a]) b.classList.add('unset');
          this.click(b, () => {
            draw(); const btn = grid.querySelector(`button[data-a="${a}"]`) as HTMLElement; btn.textContent = 'PRESS A KEY…'; btn.classList.add('listen');
            this.input.capture = (code) => {
              if (code !== 'Escape') { const share = (x: Action, y: Action) => (x === 'interact' && y === 'flashlight') || (x === 'flashlight' && y === 'interact'); for (const o of Object.keys(S.binds) as Action[]) if (o !== a && S.binds[o] === code && !share(o, a)) S.binds[o] = ''; S.binds[a] = code; saveSettings(); this.audio.ui('click'); }
              draw();
            };
          });
          b.dataset.a = a; row.appendChild(b); grid.appendChild(row);
        });
      };
      draw();
      const reset = document.createElement('button'); reset.className = 'btn'; reset.textContent = 'RESET KEYS TO DEFAULT';
      this.click(reset, () => { S.binds = { ...DEFAULT_BINDS }; saveSettings(); draw(); }); body.appendChild(reset);
    } else if (this.tab === 'gameplay') {
      head('VIEW');
      slider('Field of view', () => S.fov, (v) => { S.fov = v; }, 60, 105, 1, (v) => v + '°');
      head('MOVEMENT');
      seg('Lean', [['hold', 'HOLD'], ['toggle', 'TOGGLE']], () => S.leanMode, (v) => { S.leanMode = v; });
      seg('Crouch', [['toggle', 'TOGGLE'], ['hold', 'HOLD']], () => S.crouchMode, (v) => { S.crouchMode = v; });
      head('CROSSHAIR');
      seg('Style', [['cross', 'CROSS'], ['tee', 'T-SHAPE'], ['dot', 'DOT'], ['circle', 'CIRCLE'], ['none', 'NONE']], () => S.crosshair, (v) => { S.crosshair = v; });
      const row = document.createElement('div'); row.className = 'row'; row.innerHTML = '<label>Colour</label><div class="swatches"></div>';
      const sw = row.querySelector('.swatches')!;
      for (const [name, hex] of Object.entries(CROSSHAIR_COLORS)) {
        const b = document.createElement('button'); b.title = name; b.style.background = hex; if (S.crosshairColor === hex) b.classList.add('on');
        this.click(b, () => { S.crosshairColor = hex; saveSettings(); sw.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); });
        sw.appendChild(b);
      }
      body.appendChild(row);
      head('ACCESSIBILITY');
      seg('Colourblind mode', [['off', 'OFF'], ['protan', 'PROTAN'], ['deutan', 'DEUTAN'], ['tritan', 'TRITAN']], () => S.colourblind, (v) => { S.colourblind = v; });
      note('Changes the warning, enemy and team colours to ones that are easier to tell apart.');
      onoff('FPS counter', () => S.showFps, (v) => { S.showFps = v; });
    } else if (this.tab === 'graphics') {
      const redo = () => { saveSettings(); this.act.gfxChanged(); const top = p.scrollTop; this.render('settings', p); p.scrollTop = top; };
      const g = <K extends keyof GfxOptions>(k: K, v: GfxOptions[K]) => { S.gfx[k] = v; S.quality = 'custom'; S.qualityAuto = false; redo(); };
      head('PRESET');
      seg<Quality>('Quality', [['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH'], ['ultra', 'ULTRA']], () => (S.quality === 'custom' ? null : S.quality), (v) => { applyPreset(v); S.qualityAuto = false; redo(); });
      note(S.quality === 'custom' ? 'Using your own custom mix of options.' : 'Pick a preset, or fine-tune each option below.');
      head('DETAIL');
      slider('Resolution scale', () => S.gfx.renderScale, (v) => { S.gfx.renderScale = v; S.quality = 'custom'; S.qualityAuto = false; }, 0.5, 1, 0.05, pct, redo);
      seg('Shadows', [['off', 'OFF'], ['low', 'LOW'], ['medium', 'MED'], ['high', 'HIGH']], () => S.gfx.shadows, (v) => g('shadows', v));
      seg('Ambient shading', [['off', 'OFF'], ['low', 'LOW'], ['medium', 'MED'], ['high', 'HIGH']], () => S.gfx.ao, (v) => g('ao', v));
      seg('Anti-aliasing', [['off', 'OFF'], ['on', 'ON']], () => (S.gfx.aa ? 'on' : 'off'), (v) => g('aa', v === 'on'));
      seg('Bloom glow', [['off', 'OFF'], ['on', 'ON']], () => (S.gfx.bloom ? 'on' : 'off'), (v) => g('bloom', v === 'on'));
      seg('Aim focus blur', [['off', 'OFF'], ['on', 'ON']], () => (S.gfx.dof ? 'on' : 'off'), (v) => g('dof', v === 'on'));
      seg('Motion blur', [['off', 'OFF'], ['on', 'ON']], () => (S.gfx.motionBlur ? 'on' : 'off'), (v) => g('motionBlur', v === 'on'));
      seg('Flashlight shadows', [['off', 'OFF'], ['on', 'ON']], () => (S.gfx.flashShadow ? 'on' : 'off'), (v) => g('flashShadow', v === 'on'));
      note('If the game feels slow, try Low or Medium, or lower the resolution scale.');
    } else {
      head('VOLUME');
      slider('Master', () => S.master, (v) => { S.master = v; }, 0, 1, 0.01, pct);
      slider('Effects', () => S.sfx, (v) => { S.sfx = v; }, 0, 1, 0.01, pct);
      slider('Music', () => S.music, (v) => { S.music = v; }, 0, 1, 0.01, pct);
      slider('Voice', () => S.voice, (v) => { S.voice = v; }, 0, 1, 0.01, pct);
      note('Voice volume is used for team call-outs, which arrive with the AI bots.');
    }
  }
  private creditsPanel(p: HTMLElement) {
    p.insertAdjacentHTML('beforeend', `<h3>CREDITS</h3><div class="sub">LEWIS SIEGE</div>
      <h4>MADE BY</h4><p style="font-size:22px;color:#fff;font-family:var(--head);letter-spacing:.14em;font-weight:600">BLAKE FENWICK</p>
      <h4>TEXTURES, SKY &amp; 3D PROPS — POLY HAVEN (CC0)</h4>
      <ul><li><b>Textures:</b> Asphalt 02, Concrete Floor Worn 001, Plywood, Painted Concrete, Concrete Wall 008, Corrugated Iron 02, Metal Plate, Brown Planks 05, Rubber Tiles, Wood Floor, Laminate Floor 02, Floor Tiles 06, Dirty Carpet, White Plaster 02, Red Brick 03, Grey Roof Tiles 02, Leafy Grass, Garage Floor, Wood Cabinet Worn Long, Kitchen Wood, Weathered Planks, Concrete Floor 02, Wood Floor Deck</li>
      <li><b>Sky:</b> Kloofendal 48d Partly Cloudy (Pure Sky)</li>
      <li><b>Models:</b> Sofa 01, Sofa 02, Arm Chair 01, Modern Coffee Table 01, Television 01, Wooden Bookshelf Worn, Steel Frame Shelves 01, Wooden Table 01, Painted Wooden Cabinet, Drawer Cabinet, Gothic Bed 01, Classic Nightstand 01, Side Table 01, Potted Plant 04, Hanging Picture Frame 01 &amp; 02, Metal Office Desk, Wooden Picnic Table, Covered Car, Metal Tool Chest, Cardboard Box 01, Propane Tank, Metal Trash Can, Planter Box 01, Street Lamp 01, Wall Clock, Throw Pillows 01, Electric Stove, Wooden Crate 02, Barrel 01, Concrete Road Barrier, Old Tyre, Metal Jerrycan, Wooden Military Crate, Ammo Box</li>
      <li>polyhaven.com — thank you to the Poly Haven team and its artists.</li></ul>
      <h4>FONTS (SIL OPEN FONT LICENSE)</h4><ul><li><b>Rajdhani</b> — Indian Type Foundry</li><li><b>Inter</b> — Rasmus Andersson</li></ul>
      <h4>TECHNOLOGY (MIT LICENSE)</h4><ul><li><b>three.js</b> — 3D engine</li><li><b>three-mesh-bvh</b> — collisions</li><li><b>postprocessing</b> (pmndrs) &amp; <b>N8AO</b> — screen effects</li><li><b>Basis Universal</b> — texture compression (Apache 2.0)</li><li><b>Vite</b>, <b>TypeScript</b>, <b>ws</b></li></ul>
      <h4>WEAPONS &amp; SOUND</h4><p>All weapons, arms and targets are modelled by the game's own code, and every sound effect and the music are generated live by its built-in synthesiser.</p>`);
  }
  private quitPanel(p: HTMLElement) {
    p.insertAdjacentHTML('beforeend', '<h3>QUIT</h3><div class="sub">Thanks for playing LEWIS SIEGE.</div><p>This game runs in your browser, so to quit just close this tab. Your settings, loadout and best times are saved automatically.</p>');
  }
  setNet(state: 'on' | 'off' | 'wait', text: string) { const d = document.querySelector('#net .dot')!; d.className = 'dot ' + (state === 'wait' ? '' : state); $('net-text').textContent = text; }

  // ------------------------------------------------------------------ loadout
  showLoadout(on: boolean) {
    this.loadoutOpen = on; $('loadout').classList.toggle('show', on);
    if (on) { this.closePanels(); this.renderLoadout(); this.preview.start($('lo-view')); } else this.preview.stop();
  }
  private renderLoadout() {
    const def = WEAPONS[this.loTab === 'primary' ? loadout.primary : loadout.secondary], att = loadout.att[def.id];
    // tabs + list
    const tabs = $('lo-tabs'); tabs.innerHTML = '';
    for (const t of ['primary', 'secondary'] as const) { const b = document.createElement('button'); b.textContent = t.toUpperCase(); if (t === this.loTab) b.classList.add('on'); this.click(b, () => { this.loTab = t; this.renderLoadout(); }); tabs.appendChild(b); }
    const list = $('lo-list'); list.innerHTML = '';
    for (const w of this.loTab === 'primary' ? PRIMARIES : SECONDARIES) {
      const b = document.createElement('button'); b.className = 'wcard' + (w.id === def.id ? ' on' : '');
      b.innerHTML = `<img src="${this.preview.icon(w.id)}" alt=""><div><b>${w.name}</b><span>${w.role}</span></div>`;
      this.click(b, () => { if (this.loTab === 'primary') loadout.primary = w.id; else loadout.secondary = w.id; saveLoadout(); this.renderLoadout(); });
      list.appendChild(b);
    }
    this.preview.setWeapon(def, att, loadout.laserColor);
    $('lo-name').textContent = def.name; $('lo-role').textContent = def.role.toUpperCase(); $('lo-desc').textContent = def.desc;
    // stats
    const bars = statBars(def);
    $('lo-stats').innerHTML = Object.entries(bars).map(([k, v]) => `<div class="stat"><span>${k}</span><div><i style="width:${Math.round(v * 100)}%"></i></div></div>`).join('')
      + `<div class="nums"><div><b>${def.damage}${def.pellets > 1 ? '×' + def.pellets : ''}</b><span>DAMAGE</span></div><div><b>${def.rpm}</b><span>RPM</span></div><div><b>${def.mag}</b><span>MAGAZINE</span></div><div><b>${def.shellReload ? 'SHELLS' : def.reloadTime.toFixed(1) + 's'}</b><span>RELOAD</span></div></div>`;
    // attachments
    const box = $('lo-att'); box.innerHTML = '';
    const group = <T extends string>(title: string, opts: [T, string][], cur: T, set: (v: T) => void, note = '') => {
      const g = document.createElement('div'); g.className = 'att'; g.innerHTML = `<h5>${title}</h5><div class="seg"></div>${note ? `<small>${note}</small>` : ''}`;
      const sg = g.querySelector('.seg')!;
      for (const [v, name] of opts) { const b = document.createElement('button'); b.textContent = name; if (v === cur) b.classList.add('on'); this.click(b, () => { set(v); saveLoadout(); this.renderLoadout(); }); sg.appendChild(b); }
      box.appendChild(g);
    };
    group<OpticId>('OPTIC', def.optics.map((o) => [o, OPTICS[o].name.toUpperCase()]), att.optic, (v) => { att.optic = v; });
    if (def.suppressor) group('BARREL', [['off', 'STANDARD'], ['on', 'SUPPRESSOR']], att.suppressor ? 'on' : 'off', (v) => { att.suppressor = v === 'on'; }, 'Quieter with no muzzle flash or tracers, slightly less recoil.');
    if (def.grip) group('UNDERBARREL', [['off', 'NONE'], ['on', 'VERTICAL GRIP']], att.grip ? 'on' : 'off', (v) => { att.grip = v === 'on'; }, 'Reduces recoil by 20%.');
    group('LASER SIGHT', [['off', 'NONE'], ['on', 'FITTED']], att.laser ? 'on' : 'off', (v) => { att.laser = v === 'on'; }, 'Tighter hip fire, but enemies can see the beam.');
    if (att.laser) group<LaserColor>('LASER COLOUR', [['red', 'RED'], ['green', 'GREEN'], ['purple', 'PURPLE']], loadout.laserColor, (v) => { loadout.laserColor = v; });
  }
}
