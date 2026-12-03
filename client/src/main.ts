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
import { MAPS } from '../../shared/maps';
import { store } from './core/settings';
import { Game } from './game/game';
import { NetSession } from './game/session';
import { award } from './core/profile';
import type { MatchConfig } from '../../shared/sim/types';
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
  'Every operator has a special ability on X. Check the Operators screen to see what yours does.',
  'Defending the bomb sites? You get 30 seconds before the round to barricade. Hold B at a closed door to nail it shut.',
  'A barricaded door takes three kicks with V to break down, and everyone nearby will hear it.',
  'Shoot a fuel can or barrel to start a fire. Flames block a doorway for a few seconds and hurt anyone who walks through.',
  'Smashed window boards can be rebuilt. Stand next to the frame and hold F.',
  'Press Enter to type a message to everyone in an online match.',
  'Stopped a teammate\'s attacker without getting the kill? You still earn an assist.',
];
type Mode = 'loading' | 'menu' | 'game';

async function boot() {
  const gfx = new Gfx(document.body);
  const assets = new Assets(gfx.renderer); assets.maxAniso = Math.min(8, gfx.renderer.capabilities.getMaxAnisotropy());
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
  assets.onProgress = (f) => setProgress(Math.min(0.85, f * 0.85), 'Loading assets');
  await document.fonts.ready.catch(() => {});
  let level!: Level, game!: Game;
  /** Load (or switch to) a map. Shows progress on the loading screen. */
  async function loadMap(id: string) {
    const def = MAPS[id] ?? MAPS.house; $('load-map').textContent = `${def.name}  ·  ${def.subtitle.toUpperCase()}`;
    if (game) { game.dispose(); level.dispose(); }
    level = await Level.load(def, assets, gfx, (label) => setProgress(label.startsWith('Baking') ? 0.9 + (parseInt(label.slice(13)) || 0) * 0.0008 : 0.88, label));
    gfx.setGrade(def.grade);
    game = new Game(gfx, input, audio, level, hud);
    game.onMatchEnd = (r, sum) => { ended = true; const aw = award(sum); menu.refreshCareer(); setTimeout(() => { if (!ended) return; input.unlock(); show('pause', false); pauseShown = false; menu.showEnd(r, game.cfg.mode === 'ffa', online, aw); if (aw.after > aw.before) audio.ui('complete'); }, 1800); };
    game.setVisible(false);
    game.onChat = (text) => net.send({ t: 'chat', text });
    // Compile shaders + upload textures up front so the first seconds of play don't stutter.
    menuT = 0; placeMenuCamera(0);
    try { await gfx.renderer.compileAsync(gfx.scene, gfx.camera); } catch { /* optional */ }
    gfx.render(0.016);
    (window as any).__dbg = { game, gfx, level, loadout, input, get menu() { return menu; }, net, sim: (sec: number) => { for (let i = 0; i < sec * 60; i++) { time += 1 / 60; game.update(1 / 60, time, true, false); } } };
  }
  let pauseShown = false, grace = 0, ended = false, menuT = 0, time = 0, online = false;
  const net = new Net();
  let menu!: Menu;
  for (const id of Object.keys(WEAPONS)) preview.icon(id); // draw the HUD weapon icons once
  try { await loadMap(store.get<{ map?: string }>('match', {}).map ?? 'house'); }
  catch (e) { console.error(e); $('load-status').textContent = 'Could not load the game. Please refresh the page.'; return; }
  setProgress(1, 'Ready');
  await wait(350);

  // ---- menu ----
  const capture = () => { grace = performance.now() + 900; input.lock(); };
  /** Go from the menu (or a running game) into a match. Online matches pass what the server sent. */
  async function deploy(cfg: MatchConfig, on?: { you: number; dyn: { doors: number[][]; brks: number[]; glass: number[] } }) {
    if (mode === 'loading') { if (on) setTimeout(() => deploy(cfg, on), 800); return; }
    mode = 'loading'; ended = false; menu.showEnd(null);
    fade(true); await wait(500);
    if (cfg.map !== level.info.id) { shown = 0; setProgress(0.05, 'Loading map'); show('loading', true); await wait(350); try { await loadMap(cfg.map); } catch (e) { console.error(e); } setProgress(1, 'Ready'); await wait(250); show('loading', false); }
    if (on) { for (let i = 0; i < 100 && !net.snap; i++) await wait(100); if (!net.snap || !net.lobby) { mode = 'menu'; fade(false); menu.mpError('Could not join the match. Please try again.'); return; } }
    menu.closePanels(); menu.showLoadout(false); show('title', false); audio.setMusic(false); audio.setAmbience(true);
    show('pause', false); pauseShown = false; game.setVisible(true); online = !!on;
    if (on) { game.start(cfg, new NetSession(net, on.you, level, game.player)); level.applyDynState(on.dyn); net.send({ t: 'ops', atk: loadout.atk, def: loadout.def }); net.send({ t: 'loaded' }); } else game.start(cfg);
    gfx.baseVignette = 0.5; (document.querySelector('.mi[data-id="restart"]') as HTMLElement).style.display = online ? 'none' : '';
    show('hud', true); grace = performance.now() + (on ? 2500 : 900); mode = 'game'; fade(false); hud.showControls();
    if (on && !input.locked) input.lock();
  }
  async function toMenu(leave: boolean) {
    if (mode !== 'game') return; mode = 'loading'; ended = false; menu.showEnd(null);
    if (online && leave) net.send({ t: 'leave' }); const wasOnline = online; online = false;
    fade(true); await wait(450); input.unlock(); game.start({ mode: 'training', difficulty: 'regular', teamSize: 1, map: level.info.id });
    show('pause', false); pauseShown = false; show('hud', false); menu.closePanels(); menu.showLoadout(false); game.setVisible(false);
    audio.setAmbience(false); audio.setRain(false); audio.setMusic(true); gfx.baseVignette = 0.7; menuT = 0;
    mode = 'menu'; show('title', true); fade(false);
    if (wasOnline && !leave && net.lobby) menu.openMp();
  }
  menu = new Menu(audio, input, preview, {
    net,
    play: (cfg) => { if (mode === 'loading') return; capture(); void deploy(cfg); },
    resume: () => { menu.showLoadout(false); capture(); },
    restart: () => { menu.showLoadout(false); game.start(game.cfg); capture(); },
    quitToMenu: () => void toMenu(true),
    gfxChanged: () => gfx.applyQuality(),
  });
  // Clicking the game view while the mouse is free captures it again.
  gfx.renderer.domElement.addEventListener('click', () => { if (mode === 'game' && !input.locked) capture(); });
  const startAudio = () => { audio.start(); if (mode === 'menu') audio.setMusic(true); };
  addEventListener('pointerdown', startAudio); addEventListener('keydown', startAudio);

  net.onLobby = () => menu.lobbyChanged(); net.onError = (m) => menu.mpError(m);
  net.onStart = (m) => void deploy(m.cfg, { you: m.you, dyn: m.dyn });
  net.onChat = (from, team, text) => { if (mode !== 'game' || !online) return; const s = game.session, me = s?.state.actors.find((a) => a.id === s.myId); hud.chat(from, text, !me || me.team === team); audio.ui('hover'); };
  net.onEnd = () => { if (online) void toMenu(false); };
  net.onDrop = () => { if (online) { void toMenu(false); menu.mpError('Lost connection to the server.'); } };
  net.onStatus = (ok) => menu.setNet(ok ? 'on' : 'off', ok ? `Server online · ${net.ping} ms` : 'Server offline · retrying');
  net.connect();

  mode = 'menu'; gfx.baseVignette = 0.7;
  show('loading', false); show('title', true);

  // ---- menu camera: slow cinematic shots around the map ----
  function placeMenuCamera(t: number) {
    const SHOTS = level.info.menuShots;
    const DUR = 11, i = Math.floor(t / DUR) % SHOTS.length, k = (t % DUR) / DUR;
    const [a, b, look] = SHOTS[i];
    gfx.camera.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
    gfx.camera.rotation.set(0, 0, 0); gfx.camera.lookAt(look[0], look[1], look[2]);
    if (gfx.camera.fov !== 55) { gfx.camera.fov = 55; gfx.camera.updateProjectionMatrix(); }
    const edge = Math.min(k, 1 - k) * DUR; // dip to black between shots
    $('shotfade').style.opacity = edge < 0.7 ? String(1 - edge / 0.7) : '0';
  }

  // ---- main loop ----
  let last = performance.now();
  function frame() {
    requestAnimationFrame(frame);
    const now = performance.now(); const dt = Math.min((now - last) / 1000, 0.05); last = now; time += dt;
    level.tick(time, gfx.camera);
    if (mode === 'menu') { menuT += dt; placeMenuCamera(menuT); game.update(dt, time, false, true); gfx.exposureTarget = 1.05; }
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
  addEventListener('beforeunload', () => saveSettings());
}
boot();
