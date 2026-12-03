// Draws every other soldier in the match (bots and other players) from the match state,
// smoothing their movement and playing their animations.
import * as THREE from 'three';
import { Operator } from './operator';
import { WEAPONS, defaultAttachments } from '../../../shared/weapons';
import { OPERATORS } from '../../../shared/operators';
import type { ActorState } from '../../../shared/sim/events';
import type { Level } from '../world/level';

interface View { op: Operator; key: string; s: ActorState; pos: THREE.Vector3; yaw: number; pitch: number; lightT: number; seen: boolean; shadow: boolean }
const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export class Actors {
  private views = new Map<number, View>();
  constructor(private scene: THREE.Scene, private level: Level) {}
  /** smooth = 0 snaps to the state (offline); higher values glide towards it (online, between network updates). */
  sync(actors: ActorState[], myId: number, myTeam: number, ffa: boolean, dt: number, smooth: number, cam?: THREE.Vector3) {
    for (const v of this.views.values()) v.seen = false;
    for (const a of actors) {
      if (a.id === myId) continue;
      const key = `${a.op}|${a.weapon}|${a.team}`; let v = this.views.get(a.id);
      if (!v || v.key !== key) {
        if (v) this.remove(a.id);
        const def = WEAPONS[a.weapon] ?? WEAPONS.ar, op = new Operator(ffa ? 1 : a.team, def, { ...defaultAttachments(def), grip: false }, OPERATORS[a.op] ?? OPERATORS.cinder);
        if (!ffa && a.team === myTeam) op.addMarker(0x3d9bff);
        v = { op, key, s: a, pos: new THREE.Vector3(a.x, a.y, a.z), yaw: a.yaw, pitch: a.pitch, lightT: 0, seen: true, shadow: true }; this.views.set(a.id, v); this.scene.add(op.root);
        if (!a.alive) op.root.visible = false;
      }
      v.seen = true; const was = v.s.alive; v.s = a;
      if (a.alive && (!was || v.op.dead)) { v.op.revive(); v.pos.set(a.x, a.y, a.z); v.yaw = a.yaw; }
      const k = smooth > 0 ? Math.min(1, dt * smooth) : 1, far = (a.x - v.pos.x) ** 2 + (a.z - v.pos.z) ** 2 > 16;
      if (a.alive) { if (far) v.pos.set(a.x, a.y, a.z); else { v.pos.x += (a.x - v.pos.x) * k; v.pos.y += (a.y - v.pos.y) * k; v.pos.z += (a.z - v.pos.z) * k; } v.yaw = wrap(v.yaw + wrap(a.yaw - v.yaw) * k); v.pitch += (a.pitch - v.pitch) * k; }
      v.op.root.position.copy(v.pos); v.op.root.rotation.y = v.yaw;
      if (cam) { const d2 = (v.pos.x - cam.x) ** 2 + (v.pos.z - cam.z) ** 2; if (d2 > 17 * 17) v.op.setLow(true); else if (d2 < 14 * 14) v.op.setLow(false); }
      { const near = cam ? (v.pos.x - cam.x) ** 2 + (v.pos.z - cam.z) ** 2 < 30 * 30 && this.level.skyAt(v.pos) > 0.12 : true; if (near !== v.shadow) { v.shadow = near; v.op.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.cs !== false) { if (o.userData.cs === undefined) o.userData.cs = o.castShadow; o.castShadow = near && o.userData.cs; } }); } }
      v.lightT -= dt; if (v.lightT <= 0) { v.lightT = 0.3 + Math.random() * 0.2; this.level.bakeAt(v.pos, v.op.light.value); }
      v.op.update(dt, { speed: a.speed, crouch: a.crouch > 0.5 ? 1 : 0, aimPitch: v.pitch, lean: a.lean, alert: a.alert, moving: a.speed > 0.4 });
    }
    for (const [id, v] of this.views) if (!v.seen) this.remove(id);
  }
  private remove(id: number) { const v = this.views.get(id); if (!v) return; this.scene.remove(v.op.root); v.op.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); this.views.delete(id); }
  fire(id: number) { this.views.get(id)?.op.fire(); }
  flinch(id: number) { this.views.get(id)?.op.hit(); }
  die(id: number, impulse: THREE.Vector3) { const v = this.views.get(id); if (v && !v.op.dead) v.op.die(impulse); }
  pos(id: number) { return this.views.get(id)?.pos ?? null; }
  dispose() { for (const id of [...this.views.keys()]) this.remove(id); }
}
