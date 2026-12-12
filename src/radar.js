// The sensor. It produces plots: single unlabeled detections with range and bearing noise.
// A plot keeps the id of the target that caused it (origin, 0 for clutter) and the true position,
// but only for scoring and the log. The tracker never reads them.
import { D2R, DT, hrange, brg, angD, rng } from './core.js';

export function createRadar(scn) {
  return { rng: rng(scn.seed.sensor), swA: 0, swPh: 0, dir: 1, look: 0 };
}

// Effective error model after the "conditions" degrade factor (0 clear .. 1 poor).
export function eff(s) {
  const u = s.degrade || 0, m = 1 + 3 * u;
  return {
    sr: s.sigma_range_m * m, saz: s.sigma_az_deg * m, sz: s.sigma_alt_m * m,
    pd: Math.min(1, s.pd * (1 - 0.55 * u)), cl: s.clutter_per_scan + u * u * 7,
    rev: s.scan === 'sector' ? 2 * s.period_s : s.period_s, // worst-case revisit time
    minGap: 0.3 * s.period_s, // plots closer than this on one track count as the same look
  };
}

export function inCover(s, p) {
  if (hrange(p) > s.range_m) return false;
  return s.scan !== 'sector' || Math.abs(angD(brg(p), s.sector_center_deg)) <= s.sector_width_deg / 2;
}

export function radarStep(R, W, s, emit) {
  const e = eff(s);
  let start, width;
  if (s.scan === 'sector') {
    const w = s.sector_width_deg / 2, tri = ph => 1 - 2 * Math.abs((ph % 2) - 1), p0 = R.swPh;
    R.swPh += DT / s.period_s;
    const a = w * tri(p0), b = w * tri(R.swPh);
    R.swA = (s.sector_center_deg + b + 360) % 360; R.dir = Math.sign(b - a) || 1; R.look = Math.floor(R.swPh);
    start = s.sector_center_deg + Math.min(a, b); width = Math.abs(b - a);
  } else {
    const prev = R.swA, stepA = DT * 360 / s.period_s;
    R.swA = (R.swA + stepA) % 360; R.dir = 1; if (R.swA < prev) R.look++;
    start = prev; width = stepA;
  }
  const inSweep = b => ((b - start) % 360 + 360) % 360 < width;

  for (const t of W.targets) {
    if (!inCover(s, t.pos) || !inSweep(brg(t.pos))) continue;
    if (R.rng() >= e.pd) continue; // missed detection
    const r = Math.max(0, hrange(t.pos) + R.rng.gauss() * e.sr), az = brg(t.pos) + R.rng.gauss() * e.saz;
    emit(mkPlot(W.t, R.look, r, az, Math.max(0, t.pos[2] + R.rng.gauss() * e.sz), t.id, t.pos.slice()));
  }

  // clutter: false plots spread over the swept slice, at the configured rate per full scan
  const cover = s.scan === 'sector' ? s.sector_width_deg : 360, expect = e.cl * width / cover;
  let n = Math.floor(expect); if (R.rng() < expect - n) n++;
  for (let i = 0; i < n; i++) {
    const az = start + R.rng() * width, r = s.range_m * Math.sqrt(R.rng()), z = R.rng() * Math.min(600, s.range_m * 0.08);
    emit(mkPlot(W.t, R.look, r, az, z, 0, null));
  }
}

function mkPlot(t, look, r, az, z, origin, truth) {
  az = (az % 360 + 360) % 360;
  return { t, look, r, az, x: r * Math.sin(az * D2R), y: r * Math.cos(az * D2R), z, origin, truth };
}
