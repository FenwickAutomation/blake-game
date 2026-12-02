// Title screen, pause menu and the settings / credits panels.
import { settings, saveSettings, type Quality } from '../core/settings';
import type { AudioEngine } from '../core/audio';
import { GAME_VERSION } from '../../../shared/protocol';

const $ = (id: string) => document.getElementById(id)!;
export interface MenuActions { play: () => void; resume: () => void; restart: () => void; quitToMenu: () => void; qualityChanged: () => void }

export class Menu {
  private titlePanel = $('panel'); private pausePanel = $('pause-panel');
  private open: string | null = null;

  constructor(private audio: AudioEngine, private act: MenuActions) {
    $('ver').textContent = `v${GAME_VERSION} · Stage 1 build`;
    this.build($('menu'), [
      { id: 'play', label: 'PLAY OFFLINE', primary: true, run: () => act.play() },
      { id: 'mp', label: 'MULTIPLAYER', soon: true }, { id: 'loadout', label: 'LOADOUT', soon: true }, { id: 'ops', label: 'OPERATORS', soon: true },
      { id: 'settings', label: 'SETTINGS', run: () => this.toggle('settings', this.titlePanel) },
      { id: 'stats', label: 'STATS', soon: true },
      { id: 'credits', label: 'CREDITS', run: () => this.toggle('credits', this.titlePanel) },
      { id: 'quit', label: 'QUIT', run: () => this.toggle('quit', this.titlePanel) },
    ]);
    this.build($('pause-menu'), [
      { id: 'resume', label: 'RESUME', primary: true, run: () => act.resume() },
      { id: 'restart', label: 'RESTART', run: () => act.restart() },
      { id: 'psettings', label: 'SETTINGS', run: () => this.toggle('settings', this.pausePanel) },
      { id: 'pcontrols', label: 'CONTROLS', run: () => this.toggle('controls', this.pausePanel) },
      { id: 'pquit', label: 'QUIT TO MENU', run: () => act.quitToMenu() },
    ]);
  }
  private build(nav: HTMLElement, items: { id: string; label: string; primary?: boolean; soon?: boolean; run?: () => void }[]) {
    items.forEach((it, i) => {
      const b = document.createElement('button');
      b.className = 'mi' + (it.primary ? ' primary' : '') + (it.soon ? ' locked' : ''); b.dataset.id = it.id;
      b.style.animationDelay = `${0.25 + i * 0.06}s`;
      b.innerHTML = `<small>${String(i + 1).padStart(2, '0')}</small>${it.label}${it.soon ? '<span class="tag">COMING SOON</span>' : ''}`;
      if (!it.soon) {
        b.addEventListener('mouseenter', () => this.audio.ui('hover'));
        b.addEventListener('click', () => { this.audio.start(); this.audio.ui(it.primary ? 'start' : 'click'); it.run?.(); });
      }
      nav.appendChild(b);
    });
  }
  closePanels() { this.open = null; this.titlePanel.classList.remove('open'); this.pausePanel.classList.remove('open'); document.querySelectorAll('.mi.active').forEach((e) => e.classList.remove('active')); }
  private toggle(kind: string, panel: HTMLElement) {
    const was = this.open; this.closePanels();
    if (was === kind) { this.audio.ui('back'); return; }
    this.open = kind;
    panel.innerHTML = '';
    if (kind === 'settings') this.settingsPanel(panel); else if (kind === 'credits') this.creditsPanel(panel); else if (kind === 'controls') this.controlsPanel(panel); else this.quitPanel(panel);
    panel.classList.add('open'); panel.scrollTop = 0;
    const id = { settings: panel === this.titlePanel ? 'settings' : 'psettings', credits: 'credits', controls: 'pcontrols', quit: 'quit' }[kind]!;
    document.querySelector(`.mi[data-id="${id}"]`)?.classList.add('active');
  }

  private settingsPanel(p: HTMLElement) {
    p.insertAdjacentHTML('beforeend', '<h3>SETTINGS</h3><div class="sub">Saved automatically on this device.</div>');
    const head = (t: string) => p.insertAdjacentHTML('beforeend', `<h4>${t}</h4>`);
    const slider = (label: string, key: 'sensitivity' | 'adsSensitivity' | 'fov' | 'master' | 'sfx' | 'music', min: number, max: number, step: number, fmt: (v: number) => string) => {
      const row = document.createElement('div'); row.className = 'row';
      row.innerHTML = `<label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${settings[key]}"><output>${fmt(settings[key])}</output>`;
      const inp = row.querySelector('input')!, out = row.querySelector('output')!;
      inp.addEventListener('input', () => { settings[key] = Number(inp.value); out.textContent = fmt(settings[key]); saveSettings(); this.audio.applyVolumes(); });
      p.appendChild(row);
    };
    const seg = <T extends string>(label: string, opts: [T, string][], get: () => T, set: (v: T) => void) => {
      const row = document.createElement('div'); row.className = 'row';
      row.innerHTML = `<label>${label}</label><div class="seg"></div>`;
      const box = row.querySelector('.seg')!;
      for (const [v, name] of opts) {
        const b = document.createElement('button'); b.textContent = name; if (get() === v) b.classList.add('on');
        b.addEventListener('click', () => { set(v); saveSettings(); this.audio.ui('click'); box.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); });
        box.appendChild(b);
      }
      p.appendChild(row);
    };
    const pct = (v: number) => Math.round(v * 100) + '%';
    head('MOUSE');
    slider('Sensitivity', 'sensitivity', 1, 20, 0.5, (v) => v.toFixed(1));
    slider('Aiming sensitivity', 'adsSensitivity', 0.2, 1.5, 0.05, (v) => v.toFixed(2) + 'x');
    head('GAMEPLAY');
    slider('Field of view', 'fov', 60, 105, 1, (v) => v + '°');
    seg('Lean', [['hold', 'HOLD'], ['toggle', 'TOGGLE']], () => settings.leanMode, (v) => { settings.leanMode = v; });
    head('GRAPHICS');
    seg<Quality>('Quality', [['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH'], ['ultra', 'ULTRA']], () => settings.quality, (v) => { settings.quality = v; settings.qualityAuto = false; this.act.qualityChanged(); });
    seg('FPS counter', [['off', 'OFF'], ['on', 'ON']], () => (settings.showFps ? 'on' : 'off'), (v) => { settings.showFps = v === 'on'; });
    head('SOUND');
    slider('Master volume', 'master', 0, 1, 0.01, pct); slider('Effects', 'sfx', 0, 1, 0.01, pct); slider('Music', 'music', 0, 1, 0.01, pct);
    p.insertAdjacentHTML('beforeend', '<p style="margin-top:18px;color:#8d949e">Key rebinding, crosshair styles and more graphics options arrive in the next stage.</p>');
  }
  private controlsPanel(p: HTMLElement) {
    const keys = [['Move', 'W A S D'], ['Aim', 'RMB (hold)'], ['Fire', 'LMB'], ['Lean left / right', 'Q / E'], ['Reload', 'R'], ['Crouch', 'C'], ['Sprint', 'Ctrl'], ['Walk quietly', 'Shift'], ['Jump', 'Space'], ['Flashlight', 'F'], ['Pause', 'Esc']];
    p.insertAdjacentHTML('beforeend', `<h3>CONTROLS</h3><div class="sub">Rebinding arrives in the next stage.</div><div class="keys">${keys.map(([a, b]) => `<div><span>${a}</span><kbd>${b}</kbd></div>`).join('')}</div>`);
  }
  private creditsPanel(p: HTMLElement) {
    p.insertAdjacentHTML('beforeend', `<h3>CREDITS</h3><div class="sub">LEWIS SIEGE</div>
      <h4>MADE BY</h4><p style="font-size:22px;color:#fff;font-family:var(--head);letter-spacing:.14em;font-weight:600">BLAKE FENWICK</p>
      <h4>TEXTURES, SKY &amp; 3D PROPS — POLY HAVEN (CC0)</h4>
      <ul><li><b>Textures:</b> Asphalt 02, Concrete Floor Worn 001, Plywood, Painted Concrete, Concrete Wall 008, Corrugated Iron 02, Metal Plate, Brown Planks 05, Rubber Tiles</li>
      <li><b>Sky:</b> Kloofendal 48d Partly Cloudy (Pure Sky)</li>
      <li><b>Models:</b> Wooden Crate 02, Barrel 01, Concrete Road Barrier, Old Tyre, Metal Jerrycan, Wooden Military Crate, Ammo Box</li>
      <li>polyhaven.com — thank you to the Poly Haven team and its artists.</li></ul>
      <h4>FONTS (SIL OPEN FONT LICENSE)</h4><ul><li><b>Rajdhani</b> — Indian Type Foundry</li><li><b>Inter</b> — Rasmus Andersson</li></ul>
      <h4>TECHNOLOGY (MIT LICENSE)</h4><ul><li><b>three.js</b> — 3D engine</li><li><b>three-mesh-bvh</b> — collisions</li><li><b>postprocessing</b> (pmndrs) &amp; <b>N8AO</b> — screen effects</li><li><b>Vite</b>, <b>TypeScript</b>, <b>ws</b></li></ul>
      <h4>SOUND</h4><p>All sound effects and music are generated live by the game's own synthesiser.</p>`);
  }
  private quitPanel(p: HTMLElement) {
    p.insertAdjacentHTML('beforeend', '<h3>QUIT</h3><div class="sub">Thanks for playing LEWIS SIEGE.</div><p>This game runs in your browser, so to quit just close this tab. Your settings and best times are saved automatically.</p>');
  }
  setNet(state: 'on' | 'off' | 'wait', text: string) { const d = document.querySelector('#net .dot')!; d.className = 'dot ' + (state === 'wait' ? '' : state); $('net-text').textContent = text; }
}
