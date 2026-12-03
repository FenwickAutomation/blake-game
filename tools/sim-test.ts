// Runs the shared simulation without any graphics: checks every map can be walked and plays bot-only matches.
// Usage: npx tsx tools/sim-test.ts [seconds]
import * as THREE from 'three';
import { MAPS, MAP_ORDER } from '../shared/maps';
import { SimWorld } from '../shared/sim/world';
import { Match } from '../shared/sim/match';
const secs = Number(process.argv[2] ?? 120); let bad = 0;
for (const id of MAP_ORDER) {
  const t0 = Date.now(), w = new SimWorld(MAPS[id]), d = w.data;
  console.log(`\n== ${id}: nav ${w.nav.count} nodes, cover ${w.nav.edge.length}, doors ${w.doors.length}, breakables ${w.brks.length}, glass ${w.panes.length}, built in ${Date.now() - t0}ms`);
  const pts: [string, THREE.Vector3][] = [...d.spawns.t0.map((p, i) => ['t0#' + i, p] as [string, THREE.Vector3]), ...d.spawns.t1.map((p, i) => ['t1#' + i, p] as [string, THREE.Vector3]), ...d.spawns.def.map((p, i) => ['def#' + i, p] as [string, THREE.Vector3]), ...d.spawns.ffa.map((p, i) => ['ffa#' + i, p] as [string, THREE.Vector3]), ...d.sites.map((s) => ['site ' + s.name, s.center] as [string, THREE.Vector3])];
  for (const [name, p] of pts) { const n = w.nav.nearest(p, 2); if (n < 0 || Math.abs(w.nav.y[n] - p.y) > 0.5) { console.log('  NOT WALKABLE:', name, p.toArray().map((v) => v.toFixed(1)).join(',')); bad++; continue; } const path = w.nav.findPath(d.spawns.t0[0], p); if (!path) { console.log('  NO PATH from t0#0 to', name); bad++; } }
  for (const mode of ['bomb', 'tdm', 'ffa'] as const) {
    const m = new Match({ mode, difficulty: 'veteran', teamSize: 4, map: id, bots: true }, w, []); let evs = 0, kills = 0, nades = 0, plants = 0; const t1 = Date.now();
    try { for (let t = 0; t < secs * 30 && !m.ended; t++) { m.update(1 / 30); for (const e of m.out) { evs++; if (e.t === 'kill') kills++; if (e.t === 'nade') nades++; if (e.t === 'banner' && e.k === 'planted') plants++; } m.out = []; } }
    catch (e) { console.log('  CRASH in', mode, e); bad++; }
    console.log(`  ${mode}: ${m.time.toFixed(0)}s simulated in ${Date.now() - t1}ms, kills ${kills}, grenade events ${nades}, plants ${plants}, score ${m.teamScore}, round ${m.round}, doors opened ${w.doors.filter((x) => x.target > 0).length}, smashed ${w.brks.filter((x) => !x.alive).length}${m.ended ? ', ended: ' + m.ended.sub : ''}`);
  }
}
console.log(bad ? `\n${bad} PROBLEM(S)` : '\nALL OK'); process.exit(bad ? 1 : 0);
