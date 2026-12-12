// Flight paths. A path is a list of waypoints [x, y, z] or [x, y, z, speedFactor].
// Generators turn a short spec into waypoints, rounded to 0.1 m so saved files replay exactly.
import { add, sub, mul, len, norm, fromBR, r1 } from './core.js';

export function mkPath(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + len(sub(pts[i], pts[i - 1])));
  return { pts, c, len: c[c.length - 1] };
}

// Position, direction and speed factor at distance s along the path.
export function at(p, s) {
  const n = p.pts.length, fa = q => q[3] ?? 1;
  if (s <= 0) return { p: p.pts[0], d: norm(sub(p.pts[1], p.pts[0])), f: fa(p.pts[0]) };
  if (s >= p.len) return { p: p.pts[n - 1], d: norm(sub(p.pts[n - 1], p.pts[n - 2])), f: fa(p.pts[n - 1]) };
  let i = 0;
  while (p.c[i + 1] < s) i++;
  const f = (s - p.c[i]) / (p.c[i + 1] - p.c[i]), a = p.pts[i], b = p.pts[i + 1];
  return { p: add(a, mul(sub(b, a), f)), d: norm(sub(b, a)), f: fa(a) + (fa(b) - fa(a)) * f };
}

const wp = (v, f) => { const q = [r1(v[0]), r1(v[1]), r1(v[2])]; if (f != null) q.push(f); return q; };

// spec types: pass, circle, approach
export function generate(g, R, env) {
  if (!g || !g.type) throw new Error('A target needs waypoints or a generate block with a type');
  if (g.type === 'pass') {
    const [aIn, aPass, aOut] = g.alt, inB = g.bearing, off = g.offset || 0, D = g.range || 650;
    const o = fromBR(inB + 90, off), j = [R.range(-25, 25), R.range(-25, 25), 0];
    return [
      wp(add(fromBR(inB, D, aIn), o)),
      wp(add(add(fromBR(inB, D * 0.45, (aIn + aPass) / 2), o), j)),
      wp([o[0], o[1], aPass]),
      wp(add(fromBR(inB + 180, D, aOut), o)),
    ];
  }
  if (g.type === 'circle') {
    const C = [...(env.decoys_center || [0, 0]), 0], [aIn, low, aOut] = g.alt, inB = g.bearing, r = g.radius || 70, N = 24;
    const pts = [wp(add(C, fromBR(inB, 650, aIn)))];
    for (let i = 0; i <= N; i++) pts.push(wp(add(C, fromBR(inB + i * 450 / N, r, aIn * 0.6 + (low - aIn * 0.6) * i / N))));
    pts.push(wp(add(C, fromBR(inB + 520, 650, aOut))));
    return pts;
  }
  if (g.type === 'approach') {
    const rw = env.runway, T = [rw.threshold[0], rw.threshold[1], 0], h = rw.heading || 0, back = h + 180, off = g.offset || 0;
    const gs = Math.tan(3 * Math.PI / 180), faf = 10000;
    const pt = (b, d, z) => { const q = add(T, fromBR(b, d)); q[2] = z; return q; };
    return [
      wp(pt(back + off, 18500, g.alt), 1.35),
      wp(pt(back + off * 0.35, 14500, Math.max(faf * gs + 120, g.alt * 0.75)), 1.2),
      wp(pt(back, faf, faf * gs), 1.05),
      wp([T[0], T[1], 15], 1),
      wp(pt(h, 400, 0), 0.95),
      wp(pt(h, 2300, 0), 0.12),
    ];
  }
  throw new Error('Unknown path type "' + g.type + '"');
}
