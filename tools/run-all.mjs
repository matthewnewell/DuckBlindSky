// Runs every bundled scenario headless and prints the tracker score.
// Usage: node tools/run-all.mjs            (from the repo root)
//        node tools/run-all.mjs 5          (same traffic, 5 different sensor seeds each)
import fs from 'fs';
import { DT } from '../src/core.js';
import { createWorld, worldStep } from '../src/world.js';
import { createRadar, radarStep, eff } from '../src/radar.js';
import { createTracker, trackPlot, trackMaintain } from '../src/tracker.js';
import { score } from '../src/score.js';

const root = new URL('../data/', import.meta.url);
const LIB = JSON.parse(fs.readFileSync(new URL('profiles.json', root)));
const index = JSON.parse(fs.readFileSync(new URL('scenarios/index.json', root)));
const runs = Math.max(1, +process.argv[2] || 1);

for (const entry of index) {
  const base = JSON.parse(fs.readFileSync(new URL('scenarios/' + entry.file, root)));
  for (let k = 0; k < runs; k++) {
    const s = structuredClone(base);
    s.profiles = { ...LIB, ...(s.profiles || {}) };
    s.seed.sensor += k;
    const W = createWorld(s), R = createRadar(s), K = createTracker();
    let real = 0; const seen = new Set();
    const steps = Math.round(s.duration_s / DT);
    for (let i = 0; i < steps; i++) {
      worldStep(W);
      const e = eff(s.sensor);
      radarStep(R, W, s.sensor, p => { if (p.origin) { real++; seen.add(p.origin); } trackPlot(K, p, s.tracker, e); });
      trackMaintain(K, W.t, s.tracker, e);
    }
    const sc = score(K, real, seen.size), pc = v => v == null ? '  -' : String(Math.round(v * 100)).padStart(3) + '%';
    console.log(
      entry.name.padEnd(30), `sensor seed ${String(s.seed.sensor).padEnd(5)}`,
      `tracked ${sc.tracked}/${sc.targets}`.padEnd(14), `false ${sc.falseTracks}`.padEnd(9), `breaks ${sc.breaks}`.padEnd(10),
      `swaps ${sc.swaps}`.padEnd(9), `purity ${pc(sc.purity)}`, ` rms ${sc.rms == null ? '-' : sc.rms.toFixed(1) + ' m'}`,
    );
  }
}
