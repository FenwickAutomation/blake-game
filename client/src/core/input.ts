import { settings, type Action } from './settings';

/** Keyboard + mouse state with rebindable actions and pointer lock handling. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0; mouseDY = 0; wheel = 0;
  locked = false; private ignoreUntil = 0;
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (this.locked && (e.code === 'Tab' || e.code === 'Space' || e.ctrlKey || e.code.startsWith('Alt'))) e.preventDefault();
      if (!e.repeat) { this.down.add(e.code); this.pressed.add(e.code); }
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('mousedown', (e) => { if (!this.locked) return; const c = 'Mouse' + e.button; this.down.add(c); this.pressed.add(c); });
    addEventListener('mouseup', (e) => this.down.delete('Mouse' + e.button));
    addEventListener('mousemove', (e) => {
      if (!this.locked || performance.now() < this.ignoreUntil) return;
      // Ignore the rare huge spikes some browsers report on pointer lock.
      const lim = performance.now() < this.ignoreUntil + 1200 ? 70 : 600;
      if (Math.abs(e.movementX) > lim || Math.abs(e.movementY) > lim) return;
      this.mouseDX += e.movementX; this.mouseDY += e.movementY;
    });
    addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.down.clear());
    // Ctrl+W / Ctrl+S etc. would close or save the page while sprinting: warn before leaving mid-game.
    addEventListener('beforeunload', (e) => { if (this.locked) { e.preventDefault(); e.returnValue = ''; } });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      this.ignoreUntil = performance.now() + 180; // browsers can report a bogus jump right after capture
      if (!this.locked) this.down.clear();
      this.onLockChange(this.locked);
    });
  }
  lock() {
    if (this.locked) return;
    try {
      const p = (this.el as any).requestPointerLock({ unadjustedMovement: true });
      if (p && p.catch) p.catch(() => { try { const q = this.el.requestPointerLock() as any; q?.catch?.(() => {}); } catch { /* ignore */ } });
    } catch { /* ignore */ }
  }
  unlock() { if (this.locked) document.exitPointerLock(); }
  held(a: Action) { return this.down.has(settings.binds[a]); }
  hit(a: Action) { return this.pressed.has(settings.binds[a]); }
  keyHit(code: string) { return this.pressed.has(code); }
  endFrame() { this.pressed.clear(); this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0; }
}
