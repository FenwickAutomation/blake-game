// Building blocks shared by the maps: walls with trimmed doors and windows, floors, simple furniture.
import * as THREE from 'three';
import type { LevelBuilder } from '../sim/builder';
import type { MatName } from '../sim/mats';

export interface Op { c: number; w: number; bottom?: number; top?: number; kind?: 'win' | 'door' | 'open'; glass?: boolean; /** hang a working door in the opening */ leaf?: boolean }
const PI = Math.PI;
export function kit(b: LevelBuilder, o: { outer?: MatName; frame?: MatName } = {}) {
  const OUT: MatName = o.outer ?? 'brick', TRIM: MatName = o.frame ?? 'trim';
  const trimOpening = (alongX: boolean, c: number, line: number, y0: number, o: Op, depth: number, out: number) => {
    const bot = o.bottom ?? 0, top = o.top ?? 2.1, mid = y0 + (bot + top) / 2, hh = top - bot, win = o.kind === 'win';
    const put = (du: number, y: number, su: number, sy: number, d = depth) => { if (alongX) b.box(TRIM, c + du, y, line, su, sy, d, { collide: false }); else b.box(TRIM, line, y, c + du, d, sy, su, { collide: false }); };
    put(-(o.w / 2 + 0.035), mid, 0.07, hh + 0.14); put(o.w / 2 + 0.035, mid, 0.07, hh + 0.14); put(0, y0 + top + 0.035, o.w + 0.14, 0.07);
    if (win) {
      put(0, y0 + bot - 0.03, o.w + 0.2, 0.06, depth + 0.1); if (o.w > 1.3) put(0, mid, 0.045, hh, 0.06); put(0, mid, o.w, 0.04, 0.06);
      if (o.glass !== false) b.glass(alongX ? c : line, mid, alongX ? line : c, o.w, hh, alongX ? 0 : PI / 2);
    }
    if (o.leaf) { if (alongX) b.door(c - o.w / 2, y0, line, 0, 1, o.w, top - 0.04); else b.door(line, y0, c - o.w / 2, -PI / 2, 1, o.w, top - 0.04); }
    if (out !== 0 && o.kind !== 'open') b.shaft(alongX ? c : line + out * 0.1, mid, alongX ? line + out * 0.1 : c, o.w, hh, alongX ? 0 : out, alongX ? out : 0);
  };
  /** Wall running along X at depth z. out = +1/-1 when one side faces outdoors (brick outside, plaster inside), 0 for an inside wall. */
  const wallX = (inner: MatName, z: number, x0: number, x1: number, y0: number, h: number, out: number, ops: Op[] = []) => {
    const o2 = ops.map((o) => ({ at: o.c - x0, width: o.w, bottom: o.bottom ?? 0, top: o.top ?? 2.1 }));
    if (out) { b.wall(OUT, x0, z + out * 0.07, x1, z + out * 0.07, y0, h, 0.14, o2); b.wall(inner, x0, z - out * 0.05, x1, z - out * 0.05, y0, h, 0.1, o2); }
    else b.wall(inner, x0, z, x1, z, y0, h, 0.14, o2);
    for (const o of ops) trimOpening(true, o.c, z + out * 0.01, y0, o, out ? 0.3 : 0.2, out);
  };
  const wallZ = (inner: MatName, x: number, z0: number, z1: number, y0: number, h: number, out: number, ops: Op[] = []) => {
    const o2 = ops.map((o) => ({ at: o.c - z0, width: o.w, bottom: o.bottom ?? 0, top: o.top ?? 2.1 }));
    if (out) { b.wall(OUT, x + out * 0.07, z0, x + out * 0.07, z1, y0, h, 0.14, o2); b.wall(inner, x - out * 0.05, z0, x - out * 0.05, z1, y0, h, 0.1, o2); }
    else b.wall(inner, x, z0, x, z1, y0, h, 0.14, o2);
    for (const o of ops) trimOpening(false, o.c, x + out * 0.01, y0, o, out ? 0.3 : 0.2, out);
  };
  const win = (c: number, w: number, bottom = 0.85, top = 2.15): Op => ({ c, w, bottom, top, kind: 'win' });
  const door = (c: number, w = 1.1, top = 2.08): Op => ({ c, w: Math.max(1.1, w), top, kind: 'door' });
  const arch = (c: number, w: number, top = 2.25): Op => ({ c, w, top, kind: 'open' });
  /** Doorway with a working door in it. */
  const doorL = (c: number, w = 1.1, top = 2.08): Op => ({ c, w: Math.max(1.1, w), top, kind: 'door', leaf: true });
  const floor = (m: MatName, x0: number, z0: number, x1: number, z1: number, top: number, thick = 0.2) => b.slab(m, x0, top - thick, z0, x1, top, z1);
  const chair = (x: number, z: number, rot: number, y = 0) => {
    const c = Math.cos(rot), s = Math.sin(rot), at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
    b.box('cabinet', x, y + 0.45, z, 0.44, 0.05, 0.44, { rotY: rot, collide: false });
    const [bx, bz] = at(0, 0.2); b.box('cabinet', bx, y + 0.75, bz, 0.44, 0.5, 0.04, { rotY: rot, collide: false });
    for (const [lx, lz] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]]) { const [px, pz] = at(lx, lz); b.box('cabinet', px, y + 0.22, pz, 0.04, 0.44, 0.04, { rotY: rot, collide: false }); }
    b.box('cabinet', x, y + 0.24, z, 0.4, 0.48, 0.4, { rotY: rot, visual: false });
  };

  /** Waist-high railing along a straight line. */
  const rail = (x0: number, z0: number, x1: number, z1: number, y: number, mat: MatName = 'steelDark') => {
    const len = Math.hypot(x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    b.box(mat, cx, y + 1.05, cz, alongX ? len : 0.06, 0.06, alongX ? 0.06 : len); b.box(mat, cx, y + 0.55, cz, alongX ? len : 0.04, 0.04, alongX ? 0.04 : len, { collide: false });
    for (let d = 0; d <= len + 0.01; d += Math.max(1.2, len / Math.max(1, Math.round(len / 1.6)))) b.box(mat, x0 + (x1 - x0) * d / len, y + 0.52, z0 + (z1 - z0) * d / len, 0.06, 1.06, 0.06, { collide: false });
    b.box(mat, cx, y + 0.5, cz, alongX ? len : 0.05, 1.0, alongX ? 0.05 : len, { visual: false });
  };
  /** Office desk with a chair. */
  const desk = (x: number, z: number, rot: number, y = 0) => { b.prop('metal_office_desk', x, y, z, rot, { surf: 'metal' }); chair(x - Math.sin(rot) * 0.75, z - Math.cos(rot) * 0.75, rot, y); };
  /** Shipping container. */
  const container = (x: number, y: number, z: number, rot: number, mat: MatName = 'corrugated') => { b.box(mat, x, y + 1.3, z, 2.44, 2.6, 6.06, { rotY: rot }); b.box('steelDark', x, y + 2.63, z, 2.5, 0.08, 6.1, { rotY: rot, collide: false }); b.box('steelDark', x, y + 0.06, z, 2.5, 0.12, 6.1, { rotY: rot, collide: false }); };
  /** Tall storage rack loaded with crates. */
  const rack = (x: number, z: number, len: number, alongX: boolean, y = 0) => {
    const sx = alongX ? len : 1.1, sz = alongX ? 1.1 : len;
    for (const h of [0.1, 1.5, 2.9]) b.box('metalPlate', x, y + h, z, sx, 0.08, sz);
    for (const e of [-1, 1]) for (const f of [-1, 1]) b.box('hazard', x + (alongX ? e * (len / 2 - 0.05) : f * 0.5), y + 1.7, z + (alongX ? f * 0.5 : e * (len / 2 - 0.05)), 0.09, 3.4, 0.09, { collide: false });
    for (let d = -len / 2 + 0.9; d < len / 2 - 0.5; d += 1.7) for (const h of [0.14, 1.54]) { if ((Math.round(d * 7 + h * 3 + x) & 3) === 0) continue; b.box((Math.round(d + x + z) & 1) ? 'plywood' : 'planks', x + (alongX ? d : 0), y + h + 0.5, z + (alongX ? 0 : d), alongX ? 1.3 : 0.9, 1.0, alongX ? 0.9 : 1.3); }
  };
  return { wallX, wallZ, win, door, doorL, arch, floor, chair, rail, desk, container, rack, trimOpening };
}
void THREE; void PI;
