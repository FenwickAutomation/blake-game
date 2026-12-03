// Title screen, pause menu, loadout screen and the settings / credits panels.
import { settings, saveSettings, applyPreset, loadout, saveLoadout, keyName, store, ACTIONS, DEFAULT_BINDS, CROSSHAIR_COLORS, type Action, type Quality, type GfxOptions } from '../core/settings';
import type { AudioEngine } from '../core/audio';
import type { Input } from '../core/input';
import type { WeaponPreview } from './preview';
import { GAME_VERSION } from '../../../shared/protocol';
import { MAPS, MAP_ORDER } from '../../../shared/maps';
import { DIFFS, MODES, type Difficulty, type MatchConfig, type ModeId } from '../../../shared/sim/types';
import { Hud } from './hud';
import type { Net } from '../core/net';
import { profile, levelFor, myLevel, rankFor, favouriteWeapon, resetProfile, unlocksAt, MAX_LEVEL, type Award } from '../core/profile';
import type { ResultView as MatchResult } from '../game/view';
import { ATTACKERS, DEFENDERS, OPERATORS, opFor } from '../../../shared/operators';
import { WEAPONS, PRIMARIES, SECONDARIES, OPTICS, SKINS, UNIFORMS, LASER_LEVEL, statBars, type WeaponDef, type OpticId, type LaserColor } from '../../../shared/weapons';

const $ = (id: string) => document.getElementById(id)!;
export interface MenuActions { net: Net; play: (cfg: MatchConfig) => void; resume: () => void; restart: () => void; quitToMenu: () => void; gfxChanged: () => void }
type Tab = 'controls' | 'gameplay' | 'graphics' | 'audio';

export class Menu {
  private titlePanel = $('panel'); private pausePanel = $('pause-panel');
  private open: string | null = null; private tab: Tab = 'controls';
  private loTab: 'primary' | 'secondary' = 'primary';
  loadoutOpen = false;
  cfg: MatchConfig = { mode: 'tdm', difficulty: 'regular', teamSize: 3, map: 'house', ...store.get<Partial<MatchConfig>>('match', {}) };

  constructor(private audio: AudioEngine, private input: Input, private preview: WeaponPreview, private act: MenuActions) {
    $('ver').textContent = `v${GAME_VERSION}`;
    this.build($('menu'), [
      { id: 'play', label: 'PLAY OFFLINE', primary: true, run: () => this.toggle('play', this.titlePanel) },
      { id: 'mp', label: 'MULTIPLAYER', run: () => this.toggle('mp', this.titlePanel) },
      { id: 'loadout', label: 'LOADOUT', run: () => this.showLoadout(true) },
      { id: 'ops', label: 'OPERATORS', run: () => this.showLoadout(true, 'ops') },
      { id: 'settings', label: 'SETTINGS', run: () => this.toggle('settings', this.titlePanel) },
      { id: 'help', label: 'HOW TO PLAY', run: () => this.toggle('help', this.titlePanel) },
      { id: 'stats', label: 'STATS', run: () => this.toggle('stats', this.titlePanel) },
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
    $('lo-att').addEventListener('click', () => {});
    addEventListener('resize', () => this.preview.resize());
    this.refreshCareer();
  }
  /** Level badge on the title screen. */
  refreshCareer() {
    const l = levelFor(profile.xp), name = (store.get<string>('name', '') || 'OPERATOR').toUpperCase();
    $('career').innerHTML = `<div class="lv">${l.level}</div><div class="cz"><b>${name.replace(/[<>&]/g, '')}</b><span>${rankFor(l.level)} · ${l.level >= MAX_LEVEL ? 'MAX LEVEL' : `${l.into} / ${l.need} XP`}</span><div class="xpbar"><i style="width:${l.level >= MAX_LEVEL ? 100 : Math.round((l.into / l.need) * 100)}%"></i></div></div>`;
  }
  private statsPanel(p: HTMLElement) {
    const P = profile, l = levelFor(P.xp), pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—'), hrs = P.seconds / 3600;
    const cell = (label: string, v: string | number) => `<div><b>${v}</b><span>${label}</span></div>`;
    let next = ''; for (let i = l.level + 1; i <= MAX_LEVEL && !next; i++) { const u = unlocksAt(i); if (u.length) next = `Level ${i}: ${u.join(', ')}`; }
    p.insertAdjacentHTML('beforeend', `<h3>STATS</h3><div class="sub">Your career on this device. Play matches to earn XP, level up and unlock new gear.</div>
      <div class="career big"><div class="lv">${l.level}</div><div class="cz"><b>${rankFor(l.level)}</b><span>${l.level >= MAX_LEVEL ? 'MAX LEVEL' : `${l.into} / ${l.need} XP to level ${l.level + 1}`}</span><div class="xpbar"><i style="width:${Math.round((l.into / l.need) * 100)}%"></i></div></div></div>
      <p class="note">${next ? 'NEXT UNLOCK — ' + next : 'Everything is unlocked.'}</p>
      <h4>COMBAT</h4><div class="statgrid">${cell('KILLS', P.kills)}${cell('DEATHS', P.deaths)}${cell('K/D RATIO', P.deaths ? (P.kills / P.deaths).toFixed(2) : P.kills ? P.kills.toFixed(2) : '—')}${cell('ACCURACY', pct(P.hits, P.shots))}${cell('HEADSHOT RATE', pct(P.headshots, P.kills))}${cell('BEST MATCH', P.bestKills ? P.bestKills + ' kills' : '—')}</div>
      <h4>MATCHES</h4><div class="statgrid">${cell('PLAYED', P.matches)}${cell('WINS', P.wins)}${cell('WIN RATE', pct(P.wins, P.matches))}${cell('TIME PLAYED', hrs >= 1 ? hrs.toFixed(1) + ' h' : Math.round(P.seconds / 60) + ' min')}${cell('TOTAL XP', P.xp.toLocaleString())}${cell('SHOTS FIRED', P.shots.toLocaleString())}</div>
      <h4>FAVOURITE WEAPON</h4><p class="fav">${favouriteWeapon()}</p>`);
    const ks = Object.entries(P.weaponKills).sort((a, b) => b[1] - a[1]).slice(0, 5), top = ks[0]?.[1] ?? 1;
    if (ks.length) p.insertAdjacentHTML('beforeend', `<div class="wk">${ks.map(([w, n]) => `<div><span>${WEAPONS[w]?.name ?? w}</span><div><i style="width:${Math.round((n / top) * 100)}%"></i></div><b>${n}</b></div>`).join('')}</div>`);
    const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'RESET STATS'; let armed = false;
    this.click(b, () => { if (!armed) { armed = true; b.textContent = 'CLICK AGAIN TO ERASE EVERYTHING'; return; } resetProfile(); this.refreshCareer(); this.render('stats', p); }, 'back'); p.appendChild(b);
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
    const id = { settings: panel === this.titlePanel ? 'settings' : 'psettings', credits: 'credits', quit: 'quit', play: 'play', mp: 'mp', stats: 'stats', help: 'help' }[kind]!;
    document.querySelector(`.mi[data-id="${id}"]`)?.classList.add('active');
  }
  private render(kind: string, panel: HTMLElement) {
    panel.innerHTML = '';
    if (kind === 'play') this.playPanel(panel); else if (kind === 'mp') this.mpPanel(panel); else if (kind === 'stats') this.statsPanel(panel); else if (kind === 'settings') this.settingsPanel(panel); else if (kind === 'credits') this.creditsPanel(panel); else if (kind === 'help') this.helpPanel(panel); else this.quitPanel(panel);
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
  // ------------------------------------------------------------------ multiplayer lobby
  private mpMsg = '';
  /** The lobby changed (someone joined, readied up…). */
  lobbyChanged() { if (this.open === 'mp') { const top = this.titlePanel.scrollTop; this.render('mp', this.titlePanel); this.titlePanel.scrollTop = top; } }
  mpError(msg: string) { this.mpMsg = msg; this.lobbyChanged(); }
  openMp() { if (this.open !== 'mp') this.toggle('mp', this.titlePanel); }
  private mpPanel(p: HTMLElement) {
    const net = this.act.net, L = net.lobby, esc = (t: string) => t.replace(/[<>&]/g, '');
    const btn = (label: string, fn: () => void, cls = 'btn', sound: 'click' | 'start' | 'back' = 'click') => { const b = document.createElement('button'); b.className = cls; b.textContent = label; this.click(b, fn, sound); return b; };
    if (!L) {
      p.insertAdjacentHTML('beforeend', `<h3>MULTIPLAYER</h3><div class="sub">Play with friends over the internet. One of you creates a lobby and shares its 4-digit code.</div>
        <h4>YOUR NAME</h4><input class="txt" id="mp-name" maxlength="14" placeholder="PLAYER" value="${esc(store.get<string>('name', ''))}">
        <h4>START A LOBBY</h4><div class="mp-row" id="mp-new"></div>
        <h4>JOIN A FRIEND</h4><div class="mp-row" id="mp-join"><input class="txt code" id="mp-code" maxlength="4" inputmode="numeric" placeholder="0000"></div>
        <p class="note mp-msg">${net.connected ? esc(this.mpMsg) : 'Not connected to the server yet. Trying again every few seconds…'}</p>`);
      const name = p.querySelector('#mp-name') as HTMLInputElement, code = p.querySelector('#mp-code') as HTMLInputElement;
      name.addEventListener('input', () => store.set('name', name.value.replace(/[^\w \-]/g, '').slice(0, 14)));
      code.addEventListener('input', () => { code.value = code.value.replace(/\D/g, '').slice(0, 4); });
      const join = (how?: 'create' | 'random') => { this.mpMsg = ''; if (!how && code.value.length !== 4) { this.mpError('Type the 4-digit code your friend gave you.'); return; } net.send({ t: 'join', code: code.value, how, name: store.get<string>('name', '') || 'PLAYER', atk: loadout.atk, def: loadout.def }); };
      code.addEventListener('keydown', (e) => { if (e.code === 'Enter') join(); });
      p.querySelector('#mp-new')!.append(btn('CREATE LOBBY', () => join('create'), 'btn go', 'start'), btn('QUICK PLAY', () => join('random'), 'btn'));
      p.querySelector('#mp-join')!.append(btn('JOIN', () => join(), 'btn'));
      p.insertAdjacentHTML('beforeend', '<p class="note">QUICK PLAY drops you into any open lobby, or makes a new one if none are open. To test on your own, open the game in two browser tabs and join the same code.</p>');
      return;
    }
    const me = L.players.find((x) => x.id === L.you), host = !!me?.host, c = L.cfg, inMatch = L.state === 'match';
    p.insertAdjacentHTML('beforeend', `<h3>LOBBY</h3><div class="sub">Share this code with your friends so they can join.</div><div class="lobby-code">${L.code}</div><div class="teams"></div><div class="mp-row" id="mp-acts"></div>`);
    const teams = p.querySelector('.teams')!;
    for (const t of [0, 1]) { const list = L.players.filter((x) => x.team === t); teams.insertAdjacentHTML('beforeend', `<div class="team t${t}"><h5>${t ? 'ORANGE' : 'BLUE'} TEAM</h5>${list.map((x) => `<div class="pl${x.id === L.you ? ' me' : ''}"><b>${esc(x.name)}</b>${x.host ? '<i>HOST</i>' : ''}<span class="${x.ready || x.host ? 'rd' : ''}">${x.host ? 'READY' : x.ready ? 'READY' : 'NOT READY'}</span></div>`).join('') || '<div class="pl empty">— empty —</div>'}</div>`); }
    const acts = p.querySelector('#mp-acts')!;
    if (!inMatch) { acts.append(btn('SWITCH TEAM', () => net.send({ t: 'team', team: 1 - (me?.team ?? 0) }))); if (!host) acts.append(btn(me?.ready ? 'NOT READY' : 'READY UP', () => net.send({ t: 'ready', ready: !me?.ready }), me?.ready ? 'btn' : 'btn go', 'start')); }
    acts.append(btn('LEAVE', () => { this.mpMsg = ''; net.send({ t: 'leave' }); }, 'btn', 'back'));
    const setCfg = (patch: Partial<MatchConfig>) => net.send({ t: 'cfg', cfg: { ...c, ...patch } });
    const seg = <T extends string | number | boolean>(title: string, opts: [T, string][], cur: T, set: (v: T) => void) => {
      p.insertAdjacentHTML('beforeend', `<h4>${title}</h4>`); const box = document.createElement('div'); box.className = 'seg' + (host && !inMatch ? '' : ' ro'); box.style.display = 'flex';
      for (const [v, name] of opts) { const b = document.createElement('button'); b.textContent = name; if (v === cur) b.classList.add('on'); if (host && !inMatch) this.click(b, () => set(v)); box.appendChild(b); }
      p.appendChild(box);
    };
    seg<ModeId>('MODE', (['bomb', 'tdm', 'ffa'] as ModeId[]).map((m) => [m, MODES[m].name]), c.mode, (v) => setCfg({ mode: v }));
    seg<string>('MAP', MAP_ORDER.filter((m) => !MAPS[m].training).map((m) => [m, MAPS[m].name]), c.map, (v) => setCfg({ map: v }));
    seg<number>(c.mode === 'ffa' ? 'PLAYERS' : 'TEAM SIZE', [1, 2, 3, 4, 5].map((n) => [n, c.mode === 'ffa' ? String(n * 2) : `${n} v ${n}`]), c.teamSize, (v) => setCfg({ teamSize: v }));
    if (c.mode === 'bomb') seg<number>('ROUNDS TO WIN', [2, 3, 4, 5].map((n) => [n, String(n)]), c.wins ?? 4, (v) => setCfg({ wins: v }));
    seg<boolean>('FILL EMPTY SLOTS WITH BOTS', [[true, 'ON'], [false, 'OFF']], c.bots !== false, (v) => setCfg({ bots: v }));
    if (c.bots !== false) seg<Difficulty>('BOT SKILL', (Object.keys(DIFFS) as Difficulty[]).map((d) => [d, DIFFS[d].label]), c.difficulty, (v) => setCfg({ difficulty: v }));
    if (inMatch) p.insertAdjacentHTML('beforeend', '<p class="note" style="margin-top:14px">A match is in progress…</p>');
    else if (host) { const all = L.players.every((x) => x.ready || x.host), go = btn(all ? 'START MATCH' : 'WAITING FOR EVERYONE TO READY UP', () => { if (all) net.send({ t: 'start' }); }, 'btn go' + (all ? '' : ' wait'), 'start'); p.appendChild(go); }
    else p.insertAdjacentHTML('beforeend', '<p class="note" style="margin-top:14px">The host picks the map and mode and starts the match once everyone is ready.</p>');
  }
  showEnd(r: MatchResult | null, ffa = false, online = false, aw: Award | null = null) {
    $('endscreen').classList.toggle('show', !!r); if (!r) return;
    $('end-again').style.display = online ? 'none' : ''; $('end-menu').textContent = online ? 'LEAVE LOBBY' : 'MAIN MENU'; $('end-note').textContent = online ? 'Returning to the lobby in a few seconds…' : '';
    const t = $('end-title'); t.textContent = r.title; t.className = r.win ? 'win' : 'lose'; $('end-sub').textContent = r.sub; $('end-mvp').innerHTML = `MVP  <b>${r.mvp}</b>`;
    $('end-table').innerHTML = Hud.tableHtml(r.rows, ffa);
    $('end-xp').innerHTML = aw ? `<div class="xp-total">+${aw.total} XP</div><div class="xp-parts">${aw.parts.map(([n, v]) => `<span>${n} <b>+${v}</b></span>`).join('')}</div>${aw.after > aw.before ? `<div class="lvup">LEVEL UP — YOU ARE NOW LEVEL ${aw.after}${aw.unlocked.length ? `<small>UNLOCKED: ${aw.unlocked.join(' · ')}</small>` : ''}</div>` : `<div class="xpbar"><i style="width:${Math.round((aw.into / aw.need) * 100)}%"></i></div>`}` : '';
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
      seg('Aim down sights', [['hold', 'HOLD'], ['toggle', 'TOGGLE']], () => S.adsMode, (v) => { S.adsMode = v; });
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
      onoff('Auto performance (keeps the game smooth)', () => S.autoPerf, (v) => { S.autoPerf = v; saveSettings(); this.act.gfxChanged(); });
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
      <li><b>Skies:</b> Kloofendal 48d Partly Cloudy, Kloofendal Overcast, Qwantani Night (Pure Sky)</li>
      <li><b>Models:</b> Sofa 01, Sofa 02, Arm Chair 01, Modern Coffee Table 01, Television 01, Wooden Bookshelf Worn, Steel Frame Shelves 01, Wooden Table 01, Painted Wooden Cabinet, Drawer Cabinet, Gothic Bed 01, Classic Nightstand 01, Side Table 01, Potted Plant 04, Hanging Picture Frame 01 &amp; 02, Metal Office Desk, Wooden Picnic Table, Covered Car, Metal Tool Chest, Cardboard Box 01, Propane Tank, Metal Trash Can, Planter Box 01, Street Lamp 01, Wall Clock, Throw Pillows 01, Electric Stove, Wooden Crate 02, Barrel 01, Concrete Road Barrier, Old Tyre, Metal Jerrycan, Wooden Military Crate, Ammo Box</li>
      <li>polyhaven.com — thank you to the Poly Haven team and its artists.</li></ul>
      <h4>FONTS (SIL OPEN FONT LICENSE)</h4><ul><li><b>Rajdhani</b> — Indian Type Foundry</li><li><b>Inter</b> — Rasmus Andersson</li></ul>
      <h4>TECHNOLOGY (MIT LICENSE)</h4><ul><li><b>three.js</b> — 3D engine</li><li><b>three-mesh-bvh</b> — collisions</li><li><b>postprocessing</b> (pmndrs) &amp; <b>N8AO</b> — screen effects</li><li><b>Basis Universal</b> — texture compression (Apache 2.0)</li><li><b>Vite</b>, <b>TypeScript</b>, <b>ws</b></li></ul>
      <h4>WEAPONS &amp; SOUND</h4><p>All weapons, arms and targets are modelled by the game's own code, and every sound effect and the music are generated live by its built-in synthesiser.</p>`);
  }
  private helpPanel(p: HTMLElement) {
    const k = (id: keyof typeof settings.binds) => `<kbd>${keyName(settings.binds[id])}</kbd>`;
    p.insertAdjacentHTML('beforeend', `<h3>HOW TO PLAY</h3><div class="sub">FIELD MANUAL</div>
      <h4>GAME MODES</h4>
      <ul><li><b>Bomb</b> — Attackers must plant the bomb at site A or B. Defenders start inside and get <b>30 seconds</b> to barricade before the attackers can move. One life per round. Teams swap sides.</li>
      <li><b>Team Deathmatch</b> — Two teams, respawns on, first team to the score limit wins.</li>
      <li><b>Free For All</b> — Everyone for themselves.</li></ul>
      <h4>MOVING &amp; SHOOTING</h4>
      <ul><li>Move with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>. Lean with ${k('leanLeft')} and ${k('leanRight')} to peek round corners.</li>
      <li>Hold right mouse to aim. Fire in short bursts to control recoil.</li>
      <li>Crouch with ${k('crouch')} to steady your aim. Walking is quiet, sprinting is loud.</li>
      <li>Headshots do far more damage. Armour soaks up body shots.</li></ul>
      <h4>DOORS &amp; BARRICADES</h4>
      <ul><li>${k('interact')} opens and closes doors. ${k('melee')} kicks them open.</li>
      <li>Hold ${k('barricade')} at a closed door to nail it shut. It takes three kicks to break down.</li>
      <li>Hold ${k('interact')} beside a smashed window to board it back up.</li></ul>
      <h4>GADGETS &amp; ABILITIES</h4>
      <ul><li>${k('grenade')} throws your gadget, ${k('gadget')} swaps between them.</li>
      <li>${k('ability')} uses your operator's special ability. It recharges over time.</li>
      <li>Shooting fuel cans and barrels starts a fire. Stay out of the flames.</li></ul>
      <h4>TEAMWORK</h4>
      <ul><li>${k('ping')} marks a spot for your team. ${k('chat')} opens text chat online.</li>
      <li>Hold ${k('scoreboard')} to see the scoreboard.</li></ul>
      <p>Every key can be changed in Settings.</p>`);
  }
  private quitPanel(p: HTMLElement) {
    p.insertAdjacentHTML('beforeend', '<h3>QUIT</h3><div class="sub">Thanks for playing LEWIS SIEGE.</div><p>This game runs in your browser, so to quit just close this tab. Your settings, loadout and best times are saved automatically.</p>');
  }
  setNet(state: 'on' | 'off' | 'wait', text: string) { const d = document.querySelector('#net .dot')!; d.className = 'dot ' + (state === 'wait' ? '' : state); $('net-text').textContent = text; }

  // ------------------------------------------------------------------ loadout
  private loKind: 'guns' | 'ops' = 'guns'; private opSide: 'atk' | 'def' = 'atk';
  showLoadout(on: boolean, kind: 'guns' | 'ops' = 'guns') {
    this.loadoutOpen = on; $('loadout').classList.toggle('show', on);
    if (on) { this.loKind = kind; this.closePanels(); $('lo-heading').textContent = kind === 'ops' ? 'OPERATORS' : 'LOADOUT'; if (kind === 'ops') this.renderOperators(); else this.renderLoadout(); this.preview.start($('lo-view')); } else this.preview.stop();
  }
  private renderOperators() {
    const side = this.opSide, cur = opFor(side === 'atk' ? loadout.atk : loadout.def, side);
    const tabs = $('lo-tabs'); tabs.innerHTML = '';
    for (const t of ['atk', 'def'] as const) { const b = document.createElement('button'); b.textContent = t === 'atk' ? 'ATTACKERS' : 'DEFENDERS'; if (t === side) b.classList.add('on'); this.click(b, () => { this.opSide = t; this.renderOperators(); }); tabs.appendChild(b); }
    const list = $('lo-list'); list.innerHTML = '';
    for (const o of side === 'atk' ? ATTACKERS : DEFENDERS) {
      const b = document.createElement('button'); b.className = 'wcard op' + (o.id === cur.id ? ' on' : ''); b.innerHTML = `<i style="background:#${o.look.gear.toString(16).padStart(6, '0')}"></i><div><b>${o.name}</b><span>${o.role}</span></div>`;
      this.click(b, () => { if (side === 'atk') loadout.atk = o.id; else loadout.def = o.id; saveLoadout(); this.renderOperators(); }); list.appendChild(b);
    }
    this.preview.setOperator(cur, WEAPONS[loadout.primary], loadout.att[loadout.primary]);
    $('lo-name').textContent = cur.name; $('lo-role').textContent = `${side === 'atk' ? 'ATTACKER' : 'DEFENDER'} · ${cur.role.toUpperCase()}`; $('lo-desc').textContent = cur.blurb;
    const bars = { Armour: cur.armour / 140, Speed: (cur.speed - 0.9) / 0.18 };
    $('lo-stats').innerHTML = Object.entries(bars).map(([k, v]) => `<div class="stat"><span>${k}</span><div><i style="width:${Math.round(Math.max(0.08, Math.min(1, v)) * 100)}%"></i></div></div>`).join('') + `<div class="nums"><div><b>${cur.armour}</b><span>ARMOUR</span></div><div><b>${Math.round(cur.speed * 100)}%</b><span>SPEED</span></div></div>`;
    const names: Record<string, string> = { frag: 'FRAG GRENADE', flash: 'FLASHBANG', smoke: 'SMOKE GRENADE', breach: 'BREACHING CHARGE' };
    $('lo-att').innerHTML = '<div class="att"><h5>GADGETS</h5>' + Object.entries(cur.gadgets).map(([k, n]) => `<div class="gad"><b>×${n}</b>${names[k]}</div>`).join('') + `</div><div class="att"><h5>SPECIAL ABILITY · PRESS ${keyName(settings.binds.ability).toUpperCase()}</h5><div class="gad"><b>${cur.ability.cooldown}s</b>${cur.ability.name}</div><small style="font-size:13.5px;color:#d5d8dc">${cur.ability.text}</small></div><div class="att"><h5>SIGNATURE WEAPON</h5><div class="gad sigw"><img src="${this.preview.icon(cur.weapon)}" alt=""><span><b style="min-width:0">${WEAPONS[cur.weapon].name}</b><br>${WEAPONS[cur.weapon].desc}</span></div><div class="seg" id="sig-seg"></div></div><div class="att"><h5>PASSIVE</h5><small style="font-size:13.5px;color:#d5d8dc">${cur.perkText}</small></div><div class="att"><small>You play your attacker when attacking and your defender when defending. In Team Deathmatch and Free For All you use your attacker.</small></div>`;
    const sg = $('sig-seg'); for (const [v, name] of [[true, 'CARRY SIGNATURE WEAPON'], [false, 'USE MY LOADOUT']] as [boolean, string][]) { const b = document.createElement('button'); b.textContent = name; if (loadout.useSig === v) b.classList.add('on'); this.click(b, () => { loadout.useSig = v; saveLoadout(); this.renderOperators(); }); sg.appendChild(b); }
    void OPERATORS;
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
    this.preview.setWeapon(def, att, loadout.laserColor, loadout.skin);
    $('lo-name').textContent = def.name; $('lo-role').textContent = def.role.toUpperCase(); $('lo-desc').textContent = def.desc;
    // stats
    const bars = statBars(def);
    $('lo-stats').innerHTML = Object.entries(bars).map(([k, v]) => `<div class="stat"><span>${k}</span><div><i style="width:${Math.round(v * 100)}%"></i></div></div>`).join('')
      + `<div class="nums"><div><b>${def.damage}${def.pellets > 1 ? '×' + def.pellets : ''}</b><span>DAMAGE</span></div><div><b>${def.rpm}</b><span>RPM</span></div><div><b>${def.mag}</b><span>MAGAZINE</span></div><div><b>${def.shellReload ? 'SHELLS' : def.reloadTime.toFixed(1) + 's'}</b><span>RELOAD</span></div></div>`;
    // attachments
    const box = $('lo-att'); box.innerHTML = '';
    const lvl = myLevel();
    const group = <T extends string>(title: string, opts: [T, string][], cur: T, set: (v: T) => void, note = '', need: (v: T) => number = () => 1) => {
      const g = document.createElement('div'); g.className = 'att'; g.innerHTML = `<h5>${title}</h5><div class="seg"></div>${note ? `<small>${note}</small>` : ''}`;
      const sg = g.querySelector('.seg')!;
      for (const [v, name] of opts) { const b = document.createElement('button'), lock = need(v) > lvl; b.innerHTML = lock ? `${name}<em>LVL ${need(v)}</em>` : name; if (v === cur) b.classList.add('on'); if (lock) b.classList.add('lock'); else this.click(b, () => { set(v); saveLoadout(); this.renderLoadout(); }); sg.appendChild(b); }
      box.appendChild(g);
    };
    group<OpticId>('OPTIC', def.optics.map((o) => [o, OPTICS[o].name.toUpperCase()]), att.optic, (v) => { att.optic = v; });
    if (def.suppressor) group('BARREL', [['off', 'STANDARD'], ['on', 'SUPPRESSOR']], att.suppressor ? 'on' : 'off', (v) => { att.suppressor = v === 'on'; }, 'Quieter with no muzzle flash or tracers, slightly less recoil.');
    if (def.grip) group('UNDERBARREL', [['off', 'NONE'], ['on', 'VERTICAL GRIP']], att.grip ? 'on' : 'off', (v) => { att.grip = v === 'on'; }, 'Reduces recoil by 20%.');
    group('LASER SIGHT', [['off', 'NONE'], ['on', 'FITTED']], att.laser ? 'on' : 'off', (v) => { att.laser = v === 'on'; }, 'Tighter hip fire, but enemies can see the beam.');
    if (att.laser) group<LaserColor>('LASER COLOUR', (Object.keys(LASER_LEVEL) as LaserColor[]).map((c) => [c, c.toUpperCase()]), loadout.laserColor, (v) => { loadout.laserColor = v; }, '', (v) => LASER_LEVEL[v]);
    group<string>('WEAPON FINISH', Object.values(SKINS).map((k) => [k.id, k.name.toUpperCase()]), loadout.skin, (v) => { loadout.skin = v; }, 'Finishes are unlocked by levelling up.', (v) => SKINS[v].level);
    group<string>('UNIFORM', Object.values(UNIFORMS).map((k) => [k.id, k.name.toUpperCase()]), loadout.uniform, (v) => { loadout.uniform = v; }, '', (v) => UNIFORMS[v].level);
  }
}
