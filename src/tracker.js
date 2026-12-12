// A basic alpha-beta tracker with nearest-neighbour association.
// It sees only plots (time, x, y, z, range, bearing) and the radar's published error model.
//   1. Predict every track forward to the plot's time.
//   2. Gate: accept the plot only if it lands within gate_sigma measurement-sigmas of the prediction,
//      plus slack for manoeuvre (max_accel) or, for a one-plot track, for any speed up to max_speed.
//   3. Associate with the nearest track in gate; if none, start a new tentative track.
//   4. Update: x = predicted + alpha * residual,  v = v + (beta / dt) * residual.
//   5. Confirm after confirm_hits plots; drop after coast_scans revisits with no plot.
import { D2R, add, sub, mul, len } from './core.js';

export function createTracker() {
  return { tracks: [], dead: [], next: 1, log: [], errLog: [], confPlots: 0 };
}

export function trackPlot(K, p, cfg, e) {
  const sig = Math.hypot(e.sr, p.r * e.saz * D2R) * Math.SQRT2;
  let best = null, bd = Infinity;
  for (const tr of K.tracks) {
    const dt = p.t - tr.tu;
    const pred = tr.hits > 1 ? add(tr.x, mul(tr.v, dt)) : tr.x;
    const gate = cfg.gate_sigma * sig + (tr.hits > 1 ? 0.5 * cfg.max_accel_mps2 * dt * dt : cfg.max_speed_mps * dt);
    const d = Math.hypot(p.x - pred[0], p.y - pred[1]);
    if (d <= gate && d / gate < bd) { bd = d / gate; best = tr; }
  }
  // A sector scan can hit a target twice in quick succession as the beam turns round at the edge.
  // A plot that lands on a track updated moments ago adds nothing: drop it rather than start a duplicate.
  if (best && p.t - best.tu < e.minGap) return;
  const z = [p.x, p.y, p.z];
  let tr = best;
  if (tr) {
    const dt = p.t - tr.tu;
    if (tr.hits === 1) { tr.v = mul(sub(z, tr.x), 1 / dt); tr.x = z; }
    else {
      const pred = add(tr.x, mul(tr.v, dt)), res = sub(z, pred);
      tr.x = add(pred, mul(res, cfg.alpha));
      tr.v = add(tr.v, mul(res, cfg.beta / dt));
    }
    tr.tu = p.t; tr.hits++; tr.org.push(p.origin);
    if (tr.status === 'tentative' && tr.hits >= cfg.confirm_hits) tr.status = 'confirmed';
  } else {
    tr = { id: K.next++, x: z, v: [0, 0, 0], tu: p.t, t0: p.t, hits: 1, org: [p.origin], status: 'tentative', hist: [], e2: 0, en: 0 };
    K.tracks.push(tr);
  }
  tr.hist.push([tr.x[0], tr.x[1]]); if (tr.hist.length > 40) tr.hist.shift();
  if (tr.status === 'confirmed') {
    if (p.origin) { K.confPlots++; if (p.truth) { const er = len(sub(tr.x, p.truth)); tr.e2 += er * er; tr.en++; if (K.errLog.length < 200000) K.errLog.push([p.t, tr.id, p.origin, er]); } }
    if (K.log.length < 300000) K.log.push([p.t, tr.id, tr.x[0], tr.x[1], tr.x[2], tr.v[0], tr.v[1], tr.v[2]]);
  }
}

export function trackMaintain(K, t, cfg, e) {
  K.tracks = K.tracks.filter(tr => {
    // tentative tracks may miss one look; confirmed tracks coast for coast_scans revisits
    const lim = (tr.status === 'confirmed' ? cfg.coast_scans : 2.2) * e.rev + 1e-6;
    if (t - tr.tu > lim) { if (tr.status === 'confirmed') { tr.ended = t; K.dead.push(tr); } return false; }
    return true;
  });
}

// Majority truth target behind a track's plots (0 = clutter).
export function majority(tr) {
  const c = new Map(); let m = 0, mc = -1;
  for (const o of tr.org) c.set(o, (c.get(o) || 0) + 1);
  for (const [k, v] of c) if (v > mc) { mc = v; m = k; }
  return m;
}
