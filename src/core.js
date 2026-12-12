// Small shared helpers: vectors, angles, seeded random numbers, formatting.
// Coordinates: metres from the radar/observer site. X east, Y north, Z up. Bearings in degrees clockwise from north.

export const D2R = Math.PI / 180;
export const DT = 0.04; // fixed simulation step, seconds

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = v => { const l = len(v) || 1; return mul(v, 1 / l); };
export const hrange = p => Math.hypot(p[0], p[1]);
export const fromBR = (b, r, z = 0) => [r * Math.sin(b * D2R), r * Math.cos(b * D2R), z];
export const brg = p => (Math.atan2(p[0], p[1]) / D2R + 360) % 360;
export const angD = (a, b) => ((a - b + 540) % 360) - 180;
export const r1 = v => Math.round(v * 10) / 10;

// Seeded generator (mulberry32). Same seed, same sequence, on every machine.
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  const f = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (lo, hi) => lo + f() * (hi - lo);
  f.int = (lo, hi) => Math.floor(f.range(lo, hi + 1));
  f.gauss = () => Math.sqrt(-2 * Math.log(1 - f())) * Math.cos(2 * Math.PI * f());
  return f;
}

export const fd = m => Math.abs(m) >= 2000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m).toLocaleString() + ' m';
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
