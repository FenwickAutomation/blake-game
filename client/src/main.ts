import '@fontsource/rajdhani/400.css'; import '@fontsource/rajdhani/500.css'; import '@fontsource/rajdhani/600.css'; import '@fontsource/rajdhani/700.css';
import '@fontsource/inter/400.css'; import '@fontsource/inter/600.css';
import './styles.css';
import { Gfx } from './gfx/renderer';
import { Assets } from './core/assets';
import { Input } from './core/input';
import { AudioEngine } from './core/audio';
import { Net } from './core/net';
import { saveSettings, loadout } from './core/settings';
import { Level } from './world/level';
import { Game } from './game/game';
import { Hud } from './ui/hud';
import { Menu } from './ui/menu';
import { WeaponPreview } from './ui/preview';
import { WEAPONS } from '../../shared/weapons';

const $ = (id: string) => document.getElementById(id)!;
const TIPS = [
  'Lean with Q and E to peek around corners while keeping most of your body behind cover.',
  'Hold Shift to walk quietly. Sprinting with Ctrl is fast but loud, and you cannot shoot while sprinting.',
  'Aim down sights with the right mouse button for a much tighter, more controllable shot.',
  'Fire in short bursts. The longer you hold the trigger, the harder the rifle kicks.',
  'Crouching with C steadies your aim and makes you a smaller target.',
  'Press F to switch on your weapon light in dark rooms.',
];
type Mode = 'loading' | 'menu' | 'game';

async function boot() {
  const gfx = new Gfx(document.body);
  const assets = new Assets(); assets.maxAniso = Math.min(8, gfx.renderer.capabilities.getMaxAnisotropy());
  const input = new Input(gfx.renderer.domElement);
  const audio = new AudioEngine();
  const hud = new Hud();
  const preview = new WeaponPreview();
  hud.iconFor = (id) => preview.icon(id);
  let mode: Mode = 'loading';
  const show = (id: string, on: boolean) => $(id).classList.toggle('show', on);
  const fade = (on: boolean) => $('fade').classList.toggle('on', on);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // ---- loading screen ----
  $('load-tip').innerHTML = `<b>TIP</b>${TIPS[Math.floor(Math.random() * TIPS.length)]}`;
  let shown = 0;
  const setProgress = (f: number, label?: string) => { shown = Math.max(shown, f); $('load-bar').style.width = `${shown * 100}%`; $('load-pct').textContent = `${Math.round(shown * 100)}%`; if (label) $('load-status').textContent = label; };
  assets.onProgress = (f) => setProgress(f * 0.9, 'Loading assets');
  await document.fonts.ready.catch(() => {});
  let level: Level;
  try { level = await Level.load(assets, gfx); }
  catch (e) { console.error(e); $('load-status').textContent = 'Could not load the game. Please refresh the page.'; return; }
  setProgress(0.95, 'Preparing');
  for (const id of Object.keys(WEAPONS)) preview.icon(id); // draw the HUD weapon icons once
  const game = new Game(gfx, input, audio, level, hud);
  game.setVisible(false);
  // Compile shaders + upload textures up front so the first seconds of play don't stutter.
  placeMenuCamera(0);
  try { await gfx.renderer.compileAsync(gfx.scene, gfx.camera); } catch { /* optional */ }
  gfx.render(0.016);
  setProgress(1, 'Ready');
  await wait(350);

  // ---- menu ----
  let pauseShown = false, grace = 0, ended = false;
  const capture = () => { grace = performance.now() + 900; input.lock(); };
  const menu = new Menu(audio, input, preview, {
    play: async (cfg) => {
      if (mode === 'loading') return; const fromGame = mode === 'game'; mode = 'loading'; ended = false; menu.showEnd(null);
      capture(); // must happen right inside the click
      fade(true); await wait(500);
      menu.closePanels(); show('title', false); audio.setMusic(false); audio.setAmbience(true);
      show('pause', false); pauseShown = false; game.setVisible(true); game.start(cfg); gfx.baseVignette = 0.5; void fromGame;
      show('hud', true); grace = performance.now() + 900; mode = 'game'; fade(false); hud.showControls();
    },
    resume: () => { menu.showLoadout(false); capture(); },
    restart: () => { menu.showLoadout(false); game.start(game.cfg); capture(); },
    quitToMenu: async () => {
      if (mode !== 'game') return; mode = 'loading'; ended = false; menu.showEnd(null);
      fade(true); await wait(450); game.start({ mode: 'training', difficulty: 'regular', teamSize: 1 });
      show('pause', false); pauseShown = false; show('hud', false); menu.closePanels(); menu.showLoadout(false); game.setVisible(false);
      audio.setAmbience(false); audio.setMusic(true); gfx.baseVignette = 0.7; menuT = 0;
      mode = 'menu'; show('title', true); fade(false);
    },
    gfxChanged: () => gfx.applyQuality(),
  });
  // Clicking the game view while the mouse is free captures it again.
  gfx.renderer.domElement.addEventListener('click', () => { if (mode === 'game' && !input.locked) capture(); });
  game.onMatchEnd = (r) => { ended = true; setTimeout(() => { if (!ended) return; input.unlock(); show('pause', false); pauseShown = false; menu.showEnd(r, game.cfg.mode === 'ffa'); }, 1800); };
  const startAudio = () => { audio.start(); if (mode === 'menu') audio.setMusic(true); };
  addEventListener('pointerdown', startAudio); addEventListener('keydown', startAudio);

  const net = new Net();
  net.onStatus = (ok) => menu.setNet(ok ? 'on' : 'off', ok ? `Server online · ${net.ping} ms` : 'Server offline · retrying');
  net.connect();

  mode = 'menu'; gfx.baseVignette = 0.7;
  show('loading', false); show('title', true);

  // ---- menu camera: slow cinematic shots around the map ----
  let menuT = 0;
  function placeMenuCamera(t: number) {
    const SHOTS: [number[], number[], number[]][] = [
      [[-6.5, 1.6, 14.6], [-3.5, 1.75, 13.6], [2.5, 2.2, 5]],
      [[2.6, 5.0, 6.5], [2.2, 5.0, 2.5], [9, 0.2, -5]],
      [[-17.6, 1.45, 12.4], [-15.8, 1.45, 10.4], [-16, 1.1, -12]],
      [[11.8, 1.5, -6.6], [8.4, 1.5, -7.4], [3, 1.2, -10.5]],
    ];
    const DUR = 11, i = Math.floor(t / DUR) % SHOTS.length, k = (t % DUR) / DUR;
    const [a, b, look] = SHOTS[i];
    gfx.camera.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
    gfx.camera.rotation.set(0, 0, 0); gfx.camera.lookAt(look[0], look[1], look[2]);
    if (gfx.camera.fov !== 55) { gfx.camera.fov = 55; gfx.camera.updateProjectionMatrix(); }
    const edge = Math.min(k, 1 - k) * DUR; // dip to black between shots
    $('shotfade').style.opacity = edge < 0.7 ? String(1 - edge / 0.7) : '0';
  }

  // ---- main loop ----
  let last = performance.now(), time = 0;
  function frame() {
    requestAnimationFrame(frame);
    const now = performance.now(); const dt = Math.min((now - last) / 1000, 0.05); last = now; time += dt;
    level.update(time);
    if (mode === 'menu') { menuT += dt; placeMenuCamera(menuT); game.update(dt, time, false, true); }
    else if (mode === 'game') {
      // The pause menu simply follows the mouse capture state (Esc releases the mouse).
      const paused = !input.locked && now > grace && !ended;
      if (paused !== pauseShown) { pauseShown = paused; show('pause', paused); if (paused) audio.ui('back'); else { menu.closePanels(); menu.showLoadout(false); } }
      game.update(dt, time, input.locked, false);
    }
    audio.updateListener(gfx.camera);
    gfx.update(dt, mode === 'game' && !game.weapon.rig.scoped ? game.player.adsAmount : 0, mode === 'game');
    gfx.render(dt);
    input.endFrame();
  }
  frame();
  (window as any).__dbg = { game, gfx, level, loadout, input, menu, sim: (sec: number) => { for (let i = 0; i < sec * 60; i++) { time += 1 / 60; game.update(1 / 60, time, true, false); } } };
  addEventListener('beforeunload', () => saveSettings());
}
boot();
