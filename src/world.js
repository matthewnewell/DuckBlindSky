// The truth world: targets flying their paths, clouds, auto traffic, and the truth log.
// Three seeded streams keep runs repeatable:
//   paths   rng(seed.traffic)          turns generate-specs into waypoints at load
//   runtime rng(seed.traffic ^ K)      per-target jitter and auto traffic
//   clouds  rng(seed.traffic + 7777)   visuals only, never touches data
import { DT, add, sub, mul, norm, rng, r1 } from './core.js';
import { mkPath, at, generate } from './paths.js';

export const SCENE = {
  marsh: { cloud: { box: 2500, z: [180, 800], r: [120, 320] } },
  airfield: { cloud: { box: 25000, z: [700, 3000], r: [500, 1400] } },
};

export function createWorld(scn) {
  const W = {
    scn, n: 0, t: 0, targets: [], pending: [], resolved: [], nextId: 1,
    trng: rng((scn.seed.traffic ^ 0x5bd1e995) >>> 0), truth: [], lastTruth: -1e9, since: 0, idle: 0, clouds: [],
  };
  const g = rng(scn.seed.traffic);
  for (const td of scn.targets) {
    const d = { profile: td.profile, count: td.count || 1, start_s: td.start_s || 0, waypoints: td.waypoints || generate(td.generate, g, scn.environment) };
    W.resolved.push(d);
    W.pending.push(d);
  }
  W.pending.sort((a, b) => a.start_s - b.start_s);
  makeClouds(W);
  return W;
}

export function makeClouds(W) {
  const env = W.scn.environment, c = SCENE[env.scene].cloud, R = rng(W.scn.seed.traffic + 7777), n = Math.round(env.cloud_cover * 42);
  W.clouds = Array.from({ length: n }, () => ({
    pos: [R.range(-c.box, c.box), R.range(-c.box, c.box), R.range(c.z[0], c.z[1])], r: R.range(c.r[0], c.r[1]),
    puffs: Array.from({ length: 6 }, () => ({ dx: R.range(-0.9, 0.9), dy: R.range(-0.5, 0.5), s: R.range(0.45, 0.8) })),
  }));
}

function spawn(W, d) {
  const P = W.scn.profiles, pr = P[d.profile] || Object.values(P)[0], R = W.trng, path = mkPath(d.waypoints);
  let lead = null;
  for (let i = 0; i < d.count; i++) {
    const b = { id: W.nextId++, type: d.profile, pr, path, s: 0, ph: R.range(0, 99), flap: R.range(0, 6), dir: [0, 1, 0], vel: [0, 0, 0], done: false, born: W.t };
    if (pr.formation === 'v' && i > 0) { b.lead = lead; b.slot = i; }
    else if (i > 0) {
      const o = [R.range(-12, 12), R.range(-12, 12), R.range(-5, 5)];
      b.path = mkPath(d.waypoints.map(p => { const q = add(p, o); if (p.length > 3) q[3] = p[3]; return q; }));
      b.s = -R.range(0, 25);
    }
    if (i === 0) lead = b;
    b.pos = at(b.path, 0).p;
    W.targets.push(b);
  }
}

// A target added by the operator mid-run. It goes into the scenario so a saved file replays it.
export function addTargets(W, d) {
  d.start_s = (W.n + 1) * DT;
  W.resolved.push(d);
  W.pending.push(d);
  W.pending.sort((a, b) => a.start_s - b.start_s);
}

// only: fly this profile key (the object editor's "Save and fly one now"); otherwise pick from the traffic pool.
export function randomDef(W, R, start, only) {
  const scn = W.scn, env = scn.environment, P = scn.profiles;
  let pool = only && P[only] ? [only] : (scn.traffic.profiles || []).filter(k => P[k]);
  if (!pool.length) pool = Object.keys(P);
  const k = pool[R.int(0, pool.length - 1)], pr = P[k];
  let g;
  if (env.scene === 'airfield') g = { type: 'approach', offset: r1(R.range(-18, 18)), alt: Math.round(R.range(pr.alt[0], pr.alt[1])) };
  else if (pr.formation === 'bunch' && R() < 0.4) {
    const a = R.range(pr.alt[0], pr.alt[1]);
    g = { type: 'circle', bearing: Math.round(R.range(0, 360)), radius: Math.round(R.range(50, 90)), alt: [a, Math.max(15, pr.alt[0] * 0.8), R.range(pr.alt[0], pr.alt[1])].map(Math.round) };
  } else {
    const a = R.range(pr.alt[0], pr.alt[1]);
    g = { type: 'pass', bearing: Math.round(R.range(0, 360)), offset: Math.round(R.range(0, 200)), alt: [a * R.range(1, 1.3), a, a * R.range(0.9, 1.3)].map(Math.round) };
  }
  return { profile: k, count: R.int(Math.max(1, pr.flock[0]), Math.max(1, pr.flock[1])), start_s: start, waypoints: generate(g, R, env) };
}

export function worldStep(W) {
  W.n++; W.t = W.n * DT; W.since += DT;
  const scn = W.scn, env = scn.environment;
  while (W.pending.length && W.pending[0].start_s <= W.t + 1e-9) spawn(W, W.pending.shift());

  const box = SCENE[env.scene].cloud.box, wind = env.wind_mps || [4, 0];
  for (const c of W.clouds) {
    c.pos[0] += wind[0] * DT; c.pos[1] += wind[1] * DT;
    if (c.pos[0] > box) c.pos[0] -= 2 * box; if (c.pos[0] < -box) c.pos[0] += 2 * box;
    if (c.pos[1] > box) c.pos[1] -= 2 * box; if (c.pos[1] < -box) c.pos[1] += 2 * box;
  }

  for (const b of W.targets) {
    const old = b.pos;
    if (b.lead) {
      const L = b.lead, hd = norm([L.dir[0], L.dir[1], 0]), pp = [-hd[1], hd[0], 0], k = Math.ceil(b.slot / 2), side = b.slot % 2 ? 1 : -1, sp = 4.5;
      b.pos = add(add(L.pos, mul(hd, -sp * k)), add(mul(pp, side * sp * k * 0.8), [0, 0, Math.sin(W.t * 1.1 + b.ph) * 0.4]));
      b.dir = L.dir; b.done = L.done;
    } else {
      const pr = b.pr, f0 = at(b.path, b.s).f, v = pr.cruise * f0 * (1 + pr.speedVar * Math.sin(W.t * 0.7 + b.ph));
      b.s += v * DT;
      const r = at(b.path, b.s), pp = [-r.d[1], r.d[0], 0], wv = pr.weave * Math.min(1, r.p[2] / 20);
      b.pos = add(r.p, add(mul(pp, wv * Math.sin(W.t * 2 * Math.PI / (4 + b.ph % 3) + b.ph)), [0, 0, wv * 0.3 * Math.sin(W.t * 1.3 + b.ph)]));
      b.dir = r.d; b.done = b.s >= b.path.len;
    }
    b.vel = mul(sub(b.pos, old), 1 / DT);
    b.flap += 2 * Math.PI * b.pr.wingbeat * DT;
  }

  const tdt = Math.min(1, Math.max(0.25, scn.sensor.period_s / 4));
  if (W.t - W.lastTruth >= tdt - 1e-9) {
    W.lastTruth = W.t;
    if (W.truth.length < 300000) for (const b of W.targets) W.truth.push([W.t, b.id, b.type, b.pos[0], b.pos[1], b.pos[2], b.vel[0], b.vel[1], b.vel[2]]);
  }
  W.targets = W.targets.filter(b => !b.done);

  const tr = scn.traffic;
  if (tr.mode === 'interval') {
    if (W.since >= tr.every_s && W.targets.length < 14) { W.since = 0; spawn(W, randomDef(W, W.trng, W.t)); }
  } else if (tr.mode === 'when_clear') {
    if (!W.targets.length && !W.pending.length) { W.idle += DT; if (W.idle > 2.5) { W.idle = 0; spawn(W, randomDef(W, W.trng, W.t)); } }
  }
}
