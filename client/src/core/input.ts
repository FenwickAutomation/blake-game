import { settings, type Action } from './settings';

/** Keyboard + mouse state with rebindable actions and pointer lock handling. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0; mouseDY = 0;
  locked = false; private ignoreUntil = 0;
  /** While set, the next key / mouse button / wheel is reported here instead of the game (used by the key-bind screen). */
  capture: ((code: string) => void) | null = null;
  /** True while the chat box is open: keys go to the text box, not the game. */
  typing = false;

  constructor(private el: HTMLElement) {
    const grab = (code: string, e: Event) => { if (!this.capture) return false; e.preventDefault(); e.stopPropagation(); const c = this.capture; this.capture = null; c(code); return true; };
    addEventListener('keydown', (e) => {
      if (grab(e.code, e)) return;
      if (this.typing) return;
      if (this.locked && (e.code === 'Tab' || e.code === 'Space' || e.ctrlKey || e.code.startsWith('Alt') || e.code.startsWith('F') && e.code.length <= 3 && e.code !== 'F11' && e.code !== 'F12' && e.code !== 'F5')) e.preventDefault();
      if (!e.repeat) { this.down.add(e.code); this.pressed.add(e.code); }
    }, true);
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('mousedown', (e) => { if (grab('Mouse' + e.button, e)) return; if (!this.locked) return; const c = 'Mouse' + e.button; this.down.add(c); this.pressed.add(c); }, true);
    addEventListener('mouseup', (e) => this.down.delete('Mouse' + e.button));
    addEventListener('mousemove', (e) => {
      if (!this.locked || performance.now() < this.ignoreUntil) return;
      // Browsers can report bogus jumps, especially right after capturing the mouse.
      const lim = performance.now() < this.ignoreUntil + 1200 ? 70 : 600;
      if (Math.abs(e.movementX) > lim || Math.abs(e.movementY) > lim) return;
      this.mouseDX += e.movementX; this.mouseDY += e.movementY;
    });
    addEventListener('wheel', (e) => { const code = e.deltaY > 0 ? 'WheelDown' : 'WheelUp'; if (grab(code, e)) return; if (this.locked) this.pressed.add(code); }, { passive: false, capture: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.down.clear());
    // Ctrl+W etc. could close the page while sprinting: ask before leaving mid-game.
    addEventListener('beforeunload', (e) => { if (this.locked) { e.preventDefault(); e.returnValue = ''; } });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      this.ignoreUntil = performance.now() + 180;
      if (!this.locked) this.down.clear();
    });
  }
  setTyping(on: boolean) { this.typing = on; this.down.clear(); this.pressed.clear(); }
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
  endFrame() { this.pressed.clear(); this.mouseDX = 0; this.mouseDY = 0; }
}
