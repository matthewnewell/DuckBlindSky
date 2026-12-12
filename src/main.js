// App wiring: load scenarios, run the fixed-step loop, panels, save/load and exports.
import { DT, add, sub, mul, len, hrange, brg, rng, fd, esc, r1 } from './core.js';
import { createWorld, makeClouds, addTargets, randomDef, worldStep } from './world.js';
import { createRadar, radarStep, eff, inCover } from './radar.js';
import { createTracker, trackPlot, trackMaintain, majority } from './tracker.js';
import { score } from './score.js';
import { drawView } from './view.js';
import { drawScope, scopeGeom } from './scope.js';

const $ = id => document.getElementById(id);
const FORMAT = 'duckblind-scenario/1', VERSION = '0.3.0';

// Defaults fill anything a scenario file leaves out.
const DEF = {
  marsh: {
    environment: { scene: 'marsh', cloud_cover: 0.35, wind_mps: [4, 0], observer_height_m: 1.5, decoys_center: [-7.5, -20.7], view: { yaw: 205, pitch: 10, fov: 55 } },
    sensor: { range_m: 800, scan: 'full', sector_width_deg: 90, sector_center_deg: 200, period_s: 2, sigma_range_m: 3, sigma_az_deg: 0.5, sigma_alt_m: 3, pd: 0.95, clutter_per_scan: 0.5, degrade: 0.3 },
    tracker: { alpha: 0.6, beta: 0.3, confirm_hits: 3, coast_scans: 3, gate_sigma: 4, max_speed_mps: 40, max_accel_mps2: 8 },
    traffic: { mode: 'off', every_s: 60, profiles: ['mallard', 'canada_goose'] },
  },
  airfield: {
    environment: { scene: 'airfield', cloud_cover: 0.35, wind_mps: [4, 0], observer_height_m: 20, runway: { threshold: [900, -1200], heading: 0, length: 3000, width: 45 }, view: { yaw: 178, pitch: 3, fov: 30 } },
    sensor: { range_m: 20000, scan: 'sector', sector_width_deg: 45, sector_center_deg: 180, period_s: 4, sigma_range_m: 60, sigma_az_deg: 0.15, sigma_alt_m: 30, pd: 0.95, clutter_per_scan: 1, degrade: 0.3 },
    tracker: { alpha: 0.5, beta: 0.2, confirm_hits: 4, coast_scans: 3, gate_sigma: 4, max_speed_mps: 150, max_accel_mps2: 3 },
    traffic: { mode: 'off', every_s: 60, profiles: ['narrowbody', 'widebody', 'regional'] },
  },
};
const sceneOf = p => (p.shape === 'plane' || p.formation === 'single') ? 'airfield' : 'marsh';
const validProfile = p => p && typeof p.name === 'string' && [p.wingspan, p.cruise, p.speedVar, p.wingbeat, p.weave].every(Number.isFinite) && p.cruise > 0 && Array.isArray(p.alt) && p.alt.length === 2 && Array.isArray(p.flock) && p.flock.length === 2;

let LIB = {}, ENTRIES = []; // ENTRIES: {name, scene, file?, data?, group}
const G = {
  scn: null, W: null, R: null, K: null, plots: [], plotLog: [], real: 0, seen: new Set(),
  edited: false, ended: false, run: !matchMedia('(prefers-reduced-motion: reduce)').matches, speed: 1, acc: 0, entry: 0,
  view: { yaw: 0, pitch: 0, fov: 55, follow: true, truth: true, sel: null, selTrack: null },
};

/* ---------- scenarios ---------- */
function normalize(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('That isn’t a scenario object.');
  const sc = o.environment?.scene === 'airfield' ? 'airfield' : 'marsh', d = DEF[sc];
  const n = {
    format: FORMAT, name: String(o.name || 'Untitled scenario'), description: String(o.description || ''),
    seed: { traffic: (Number(o.seed?.traffic) || 1) >>> 0, sensor: (Number(o.seed?.sensor) || 2) >>> 0 },
    duration_s: Number(o.duration_s) > 0 ? Number(o.duration_s) : 300,
    environment: { ...d.environment, ...o.environment, view: { ...d.environment.view, ...(o.environment?.view || {}) } },
    sensor: { ...d.sensor, ...o.sensor }, tracker: { ...d.tracker, ...o.tracker }, traffic: { ...d.traffic, ...o.traffic },
    targets: Array.isArray(o.targets) ? o.targets : [],
  };
  // Strict typing: every numeric setting must be a finite number, every option must be from a fixed list.
  // A scenario file is untrusted input, so nothing from it reaches the page as markup or code.
  const nums = (obj, def, where) => {
    for (const k of Object.keys(def)) if (typeof def[k] === 'number') {
      const v = Number(obj[k]); if (!Number.isFinite(v)) throw new Error(`${where}.${k} must be a number.`); obj[k] = v;
    }
  };
  const numArr = (a, nmin, nmax, where) => {
    if (!Array.isArray(a) || a.length < nmin || a.length > nmax || !a.every(v => typeof v === 'number' && Number.isFinite(v))) throw new Error(`${where} must be a list of ${nmin}–${nmax} numbers.`);
  };
  const oneOf = (v, list, where) => { if (!list.includes(v)) throw new Error(`${where} must be one of: ${list.join(', ')}.`); };
  nums(n.sensor, d.sensor, 'sensor'); nums(n.tracker, d.tracker, 'tracker'); nums(n.traffic, d.traffic, 'traffic');
  nums(n.environment, d.environment, 'environment'); nums(n.environment.view, d.environment.view, 'environment.view');
  oneOf(n.sensor.scan, ['full', 'sector'], 'sensor.scan'); oneOf(n.traffic.mode, ['off', 'when_clear', 'interval'], 'traffic.mode');
  numArr(n.environment.wind_mps, 2, 2, 'environment.wind_mps');
  if (n.environment.decoys_center) numArr(n.environment.decoys_center, 2, 2, 'environment.decoys_center');
  if (sc === 'airfield') { const rw = n.environment.runway; if (!rw) throw new Error('An airfield scenario needs environment.runway.'); numArr(rw.threshold, 2, 2, 'runway.threshold'); for (const k of ['heading', 'length', 'width']) if (!Number.isFinite(rw[k])) throw new Error(`runway.${k} must be a number.`); }
  if (!(n.sensor.range_m > 0 && n.sensor.range_m <= 200000) || !(n.sensor.period_s > 0)) throw new Error('sensor.range_m must be 1–200,000 and sensor.period_s positive.');
  if (n.duration_s > 7200) throw new Error('duration_s is limited to 7,200 s (2 hours).');
  if (!Array.isArray(n.traffic.profiles) || !n.traffic.profiles.every(k => typeof k === 'string')) throw new Error('traffic.profiles must be a list of profile names.');
  if (n.targets.length > 500) throw new Error('A scenario is limited to 500 target entries.');

  n.profiles = {};
  for (const [k, p] of Object.entries(LIB)) if (sceneOf(p) === sc) n.profiles[k] = p;
  for (const [k, p] of Object.entries(o.profiles || {})) { checkProfile(k, p); n.profiles[k] = p; }
  const need = [...n.targets.map(t => t.profile), ...(n.traffic.mode !== 'off' ? n.traffic.profiles : [])];
  for (const k of need) if (!n.profiles[k]) { if (LIB[k]) n.profiles[k] = LIB[k]; else throw new Error(`Unknown profile "${String(k).slice(0, 40)}".`); }
  n.targets.forEach((t, i) => {
    const w = `Target ${i + 1}`;
    if (!t || typeof t.profile !== 'string') throw new Error(`${w} needs a profile name.`);
    if (t.count != null && !(Number.isInteger(t.count) && t.count >= 1 && t.count <= 50)) throw new Error(`${w}: count must be a whole number 1–50.`);
    if (t.start_s != null && !(typeof t.start_s === 'number' && t.start_s >= 0)) throw new Error(`${w}: start_s must be a number of seconds.`);
    if (t.waypoints) {
      if (!Array.isArray(t.waypoints) || t.waypoints.length < 2 || t.waypoints.length > 2000) throw new Error(`${w}: waypoints must be a list of 2–2,000 points.`);
      t.waypoints.forEach((p, j) => numArr(p, 3, 4, `${w}, waypoint ${j + 1}`));
    } else if (t.generate && typeof t.generate === 'object') {
      oneOf(t.generate.type, ['pass', 'circle', 'approach'], `${w}: generate.type`);
      for (const [k, v] of Object.entries(t.generate)) if (k !== 'type') { if (Array.isArray(v)) numArr(v, 1, 3, `${w}: generate.${k}`); else if (!Number.isFinite(v)) throw new Error(`${w}: generate.${k} must be a number.`); }
      if (t.generate.type !== 'approach') numArr(t.generate.alt, 3, 3, `${w}: generate.alt`);
      else if (!Number.isFinite(t.generate.alt)) throw new Error(`${w}: generate.alt must be a number.`);
    } else throw new Error(`${w} needs waypoints (two or more) or a generate block.`);
  });
  if (n.traffic.mode !== 'off' && !n.traffic.profiles.length) throw new Error('traffic.profiles is empty.');
  return n;
}
function checkProfile(k, p) {
  if (!validProfile(p)) throw new Error(`Profile "${String(k).slice(0, 40)}" is missing a field or has a non-number value.`);
  if (![...p.alt, ...p.flock].every(v => typeof v === 'number' && Number.isFinite(v))) throw new Error(`Profile "${k}": alt and flock must be numbers.`);
  if (p.flock[1] > 50) throw new Error(`Profile "${k}": flock size is limited to 50.`);
  if (p.formation != null && !['bunch', 'v', 'single'].includes(p.formation)) throw new Error(`Profile "${k}": formation must be bunch, v or single.`);
  if (p.shape != null && !['duck', 'goose', 'plane'].includes(p.shape)) throw new Error(`Profile "${k}": shape must be duck, goose or plane.`);
  if (p.color != null && !/^#[0-9a-fA-F]{3,8}$/.test(p.color)) throw new Error(`Profile "${k}": color must be a hex colour like #2a281f.`);
  if (p.length != null && !Number.isFinite(p.length)) throw new Error(`Profile "${k}": length must be a number.`);
}
function serialize() {
  const s = G.scn;
  return {
    format: FORMAT, name: s.name, description: s.description, seed: { ...s.seed }, duration_s: s.duration_s,
    environment: { ...s.environment }, sensor: { ...s.sensor }, tracker: { ...s.tracker }, traffic: { ...s.traffic },
    profiles: s.profiles,
    targets: G.W.resolved.map(d => ({ profile: d.profile, count: d.count, start_s: d.start_s, waypoints: d.waypoints })),
  };
}
const pretty = o => JSON.stringify(o, null, 2).replace(/\[\s+([-\d.,\s]+?)\s+\]/g, (m, a) => '[' + a.replace(/\s+/g, ' ') + ']').replace(/\[\s+("[^"\]]*"(?:,\s+"[^"\]]*")*)\s+\]/g, (m, a) => '[' + a.replace(/\s+/g, ' ') + ']');

/* ---------- runs ---------- */
function startRun(keepView) {
  const s = G.scn;
  G.W = createWorld(s); G.R = createRadar(s); G.K = createTracker();
  G.plots = []; G.plotLog = []; G.real = 0; G.seen = new Set(); G.edited = false; G.ended = false; G.acc = 0;
  G.view.sel = null; G.view.selTrack = null;
  if (!keepView) { const v = s.environment.view; G.view.yaw = v.yaw; G.view.pitch = v.pitch; setFov(v.fov); }
  $('runend').hidden = true;
}
function simStep() {
  const s = G.scn.sensor, e = eff(s);
  worldStep(G.W);
  radarStep(G.R, G.W, s, p => {
    G.plots.push(p);
    if (p.origin) { G.real++; G.seen.add(p.origin); }
    if (G.plotLog.length < 300000) G.plotLog.push([p.t, p.look, p.x, p.y, p.z, p.r, p.az, p.origin]);
    trackPlot(G.K, p, G.scn.tracker, e);
  });
  trackMaintain(G.K, G.W.t, G.scn.tracker, e);
  if (G.plots.length && G.W.t - G.plots[0].t > 3 * e.rev) G.plots = G.plots.filter(p => G.W.t - p.t <= 3 * e.rev);
  if (G.W.t >= G.scn.duration_s - 1e-9) { G.ended = true; setRun(false); $('runend').hidden = false; }
}
function runToEnd() {
  const t0 = performance.now();
  while (!G.ended) simStep();
  pickSel(); refresh();
  G.computeMs = Math.round(performance.now() - t0); refresh();
}
function markEdited() { if (G.W && G.W.n > 0) G.edited = true; }
function setRun(v) { G.run = v; $('play').textContent = v ? 'Pause' : 'Play'; $('play').setAttribute('aria-pressed', v); }

async function loadEntry(i, preroll) {
  const en = ENTRIES[i];
  try {
    if (!en.data) { const r = await fetch(en.file); if (!r.ok) throw new Error('Could not load ' + en.file); en.data = await r.json(); }
    G.scn = normalize(en.data); G.entry = i; G.computeMs = null; $('scen').value = i;
    startRun(false); showAll(); setRun(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    for (let k = 0; k < (preroll || 0) && !G.ended; k++) simStep();
    pickSel(); refresh();
  } catch (err) { banner(err.message); }
}
function banner(msg) { const b = $('banner'); b.textContent = msg; b.hidden = !msg; }

/* ---------- selection ---------- */
function assoc(b) {
  let best = null;
  for (const tr of G.K.tracks) if (tr.org[tr.org.length - 1] === b.id && (!best || tr.status === 'confirmed' && best.status !== 'confirmed')) best = tr;
  return best;
}
function pickSel() {
  if (!G.W.targets.includes(G.view.sel)) { G.view.sel = G.W.targets.find(b => !b.lead) || G.W.targets[0] || null; }
  G.view.selTrack = G.view.sel ? assoc(G.view.sel) : null;
}
function select(b) { G.view.sel = b; G.view.selTrack = b ? assoc(b) : null; setFollow(true); refresh(); }

/* ---------- canvases ---------- */
const sky = $('sky'), sx = sky.getContext('2d'), rad = $('radar'), rx = rad.getContext('2d');
let VW = 800, VH = 500, RW = 320, RH = 320;
function fit() {
  const d = devicePixelRatio || 1;
  VW = sky.clientWidth; VH = sky.clientHeight; sky.width = VW * d; sky.height = VH * d; sx.setTransform(d, 0, 0, d, 0, 0);
  RW = rad.clientWidth; RH = rad.clientHeight; rad.width = RW * d; rad.height = RH * d; rx.setTransform(d, 0, 0, d, 0, 0);
  G.scopeReserve = $('p-radar').classList.contains('main') ? $('p-sky').offsetWidth + 24 : 0;
}
const ro = new ResizeObserver(fit); ro.observe(sky); ro.observe(rad);

let last = performance.now(), tick = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (G.scn) {
    if (G.run && !G.ended) { G.acc += dt * G.speed; let n = 0; while (G.acc >= DT && n < 4000 && !G.ended) { simStep(); G.acc -= DT; n++; } }
    const V = G.view;
    if (V.follow && V.sel && G.W.targets.includes(V.sel)) {
      const p = V.sel.pos, tb = brg(p), te = Math.atan2(p[2] - G.scn.environment.observer_height_m, hrange(p)) * 180 / Math.PI, k = Math.min(1, dt * 3);
      V.yaw = (V.yaw + (((tb - V.yaw + 540) % 360) - 180) * k + 360) % 360; V.pitch += (Math.max(-5, Math.min(80, te)) - V.pitch) * k;
    }
    if (mode === 'run' && VW > 0) { drawView(sx, VW, VH, G); drawScope(rx, RW, RH, G); }
    tick += dt; if (tick > 0.25) { tick = 0; pickSel(); refresh(); }
  }
  requestAnimationFrame(frame);
}

/* ---------- readouts ---------- */
const kt = v => v > 40 ? ` (${Math.round(v * 1.944)} kt)` : '';
function refresh() {
  const s = G.scn, W = G.W, V = G.view, E = [0, 0, s.environment.observer_height_m];
  $('runinfo').textContent = `${W.t.toFixed(1)} / ${s.duration_s} s`;
  const st = $('runstate');
  st.textContent = G.ended ? 'Complete' : G.edited ? 'Edited mid-run' : 'Clean run';
  st.className = 'chip' + (G.ended ? ' done' : G.edited ? ' warn' : '');
  st.title = G.edited ? 'A sensor or tracker setting changed during this run. Press Reset for a clean, repeatable run.' : 'Seeds and settings unchanged since the run started: this run repeats exactly.';

  const b = V.sel, el = $('readout');
  if (!b || !W.targets.includes(b)) el.innerHTML = '<h3>Nothing selected</h3><p class="note">Tap a target in the view or a row in the tables.</p>';
  else {
    const tr = V.selTrack, est = tr ? add(tr.x, mul(tr.v, W.t - tr.tu)) : null, ts = tr ? Math.hypot(tr.v[0], tr.v[1]) : 0, bs = Math.hypot(b.vel[0], b.vel[1]);
    const row = (l, a, c) => `<b>${l}</b><span>${a}</span><span>${c}</span>`;
    el.innerHTML = `<h3>#${b.id} ${esc(b.pr.name)} · ${esc(b.status || '')}</h3>
      <div class="rd"><span></span><span class="h">Truth</span><span class="h">${tr ? `Track T${tr.id}${tr.status === 'tentative' ? ' (tentative)' : ''}` : 'No track'}</span>
      ${row('X east', fd(b.pos[0]), est ? fd(est[0]) : '—')}${row('Y north', fd(b.pos[1]), est ? fd(est[1]) : '—')}${row('Z up', fd(b.pos[2]), est ? fd(est[2]) : '—')}
      ${row('Range', fd(len(sub(b.pos, E))), est ? fd(len(sub(est, E))) : '—')}${row('Bearing', Math.round(brg(b.pos)) + '°', est ? Math.round(brg(est)) + '°' : '—')}
      ${row('Speed', bs.toFixed(1) + ' m/s' + kt(bs), tr && tr.hits > 1 ? ts.toFixed(1) + ' m/s' + kt(ts) : '—')}${row('Heading', Math.round(brg(b.vel)) + '°', tr && tr.hits > 1 ? Math.round(brg(tr.v)) + '°' : '—')}</div>
      ${est ? `<p class="note">Track error now <span class="err">${fd(len(sub(est, b.pos)))}</span> · last plot ${(W.t - tr.tu).toFixed(1)} s ago</p>` : ''}
      ${inCover(s.sensor, b.pos) ? '' : '<p class="note">Outside radar coverage: no plots</p>'}`;
  }

  const sc = score(G.K, G.real, G.seen.size), pc = v => v == null ? '—' : Math.round(v * 100) + '%';
  const figs = [['Targets detected', sc.targets], ['Targets tracked', sc.tracked], ['Confirmed tracks', sc.confirmed], ['False tracks', sc.falseTracks, sc.falseTracks > 0],
    ['Track breaks', sc.breaks, sc.breaks > 0], ['ID swaps', sc.swaps, sc.swaps > 0], ['Track purity', pc(sc.purity)], ['Plots on tracks', pc(sc.plotsOnTracks)], ['RMS track error', sc.rms == null ? '—' : fd(sc.rms)]];
  const sh = figs.map(([l, v, bad]) => `<div><strong class="${bad ? 'err' : ''}">${v}</strong><span>${l}</span></div>`).join('');
  $('score').innerHTML = sh; $('score2').innerHTML = sh;
  $('rundetail').textContent = `${s.name} · ${W.t.toFixed(1)} of ${s.duration_s} s · traffic seed ${s.seed.traffic} · sensor seed ${s.seed.sensor} · ${G.ended ? 'run complete' : G.edited ? 'settings changed mid-run, so press Reset for a clean, repeatable run' : 'clean run'}${G.computeMs != null ? ` · last Run to end took ${G.computeMs} ms` : ''}`;
  if (mode === 'analyze') drawErr();

  $('tgts').innerHTML = W.targets.filter(t => !t.lead || t === V.sel).concat(W.targets.filter(t => t.lead && t !== V.sel)).map(t => {
    const tr = assoc(t);
    return `<tr data-id="${t.id}" tabindex="0" class="${t === V.sel ? 'on' : ''}"><td>${t.id}</td><td>${esc(t.pr.name.split(' (')[0])}</td><td>${fd(len(sub(t.pos, E)))}</td><td>${fd(t.pos[2])}</td><td>${tr ? 'T' + tr.id + (tr.status === 'tentative' ? '?' : '') : '—'}</td></tr>`;
  }).join('') || '<tr><td colspan="5" class="note">No targets in the air</td></tr>';
  $('trks').innerHTML = G.K.tracks.filter(t => t.status === 'confirmed').map(tr => {
    const m = majority(tr), sp = Math.hypot(tr.v[0], tr.v[1]);
    return `<tr data-tr="${tr.id}" tabindex="0" class="${tr === V.selTrack ? 'on' : ''}"><td>T${tr.id}</td><td>${fd(len(sub(tr.x, E)))}</td><td>${fd(tr.x[2])}</td><td>${sp.toFixed(0)} m/s</td><td>${Math.round(brg(tr.v))}°</td><td>${m ? '#' + m : 'clutter'}</td></tr>`;
  }).join('') || '<tr><td colspan="6" class="note">No confirmed tracks</td></tr>';
  $('tentn').textContent = `${G.K.tracks.filter(t => t.status === 'tentative').length} tentative`;
  $('logmsg').textContent = `${W.truth.length.toLocaleString()} truth rows · ${G.plotLog.length.toLocaleString()} plots · ${G.K.log.length.toLocaleString()} track updates`;
}

/* ---------- input ---------- */
let drag = null;
sky.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, yaw: G.view.yaw, pitch: G.view.pitch, moved: false }; sky.setPointerCapture(e.pointerId); });
sky.addEventListener('pointermove', e => {
  if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 5) { drag.moved = true; setFollow(false); }
  if (drag.moved) { const dpp = G.view.fov / VW; G.view.yaw = (drag.yaw - dx * dpp + 360) % 360; G.view.pitch = Math.max(-10, Math.min(85, drag.pitch + dy * dpp)); }
});
sky.addEventListener('pointerup', e => {
  if (drag && !drag.moved) {
    const r = sky.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, bd = 34;
    for (const b of G.W.targets) { if (!b.scr) continue; const d = Math.hypot(b.scr.x - x, b.scr.y - y); if (d < bd) { bd = d; best = b; } }
    if (best) select(best);
  }
  drag = null;
});
sky.addEventListener('wheel', e => { e.preventDefault(); setFov(G.view.fov * (e.deltaY > 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
sky.addEventListener('keydown', e => {
  const k = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] }[e.key]; if (!k) return;
  e.preventDefault(); setFollow(false); G.view.yaw = (G.view.yaw + k[0] + 360) % 360; G.view.pitch = Math.max(-10, Math.min(85, G.view.pitch + k[1]));
});
rad.addEventListener('click', e => {
  const r = rad.getBoundingClientRect(), g = scopeGeom(RW, RH, G.scn.sensor.range_m, G.scopeReserve || 0), k = g.k, x = (e.clientX - r.left - g.cx) / k, y = -(e.clientY - r.top - g.cy) / k;
  let best = null, bd = 14 / k;
  for (const tr of G.K.tracks) { const d = Math.hypot(tr.x[0] - x, tr.x[1] - y); if (d < bd) { bd = d; best = tr; } }
  if (best) { const t = G.W.targets.find(b => b.id === best.org[best.org.length - 1]); if (t) { select(t); G.view.selTrack = best; return; } }
  setFollow(false); G.view.yaw = brg([x, y, 0]);
});
$('tgts').addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if (tr) select(G.W.targets.find(b => b.id == tr.dataset.id)); });
$('trks').addEventListener('click', e => {
  const row = e.target.closest('tr[data-tr]'); if (!row) return;
  const tr = G.K.tracks.find(t => t.id == row.dataset.tr), t = tr && G.W.targets.find(b => b.id === tr.org[tr.org.length - 1]);
  if (t) select(t); if (tr) G.view.selTrack = tr; refresh();
});
for (const id of ['tgts', 'trks']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') e.target.click(); });

function setFollow(v) { G.view.follow = v; $('follow').checked = v; }
function setFov(v) { G.view.fov = Math.max(3, Math.min(80, v)); $('fov').value = Math.round(G.view.fov); $('fovv').textContent = Math.round(G.view.fov) + '°'; }
const pressSeg = (id, v) => [...$(id).children].forEach(x => x.setAttribute('aria-pressed', x.dataset.v == String(v)));

$('play').onclick = () => { if (G.ended) { startRun(true); } setRun(!G.run || G.ended); };
const setSpeed = v => { G.speed = +v; pressSeg('speed', v); $('speedSel').value = String(v); };
$('speed').onclick = e => { const b = e.target.closest('button'); if (b) setSpeed(b.dataset.v); };
$('speedSel').onchange = e => setSpeed(e.target.value);
$('scen').onchange = e => loadEntry(+e.target.value, 0);
$('reset').onclick = () => { startRun(true); pickSel(); refresh(); setRun(true); };
$('renoise').onclick = () => { G.scn.seed.sensor = (Math.random() * 1e9) >>> 0; showAll(); startRun(true); pickSel(); refresh(); setRun(true); };
$('toend').onclick = () => runToEnd();
$('rand').onclick = () => {
  const R = rng((Math.random() * 1e9) >>> 0), d = randomDef(G.W, R, 0); addTargets(G.W, d);
  for (let k = 0; k < 2; k++) simStep(); // let it spawn
  const t = [...G.W.targets].reverse().find(b => !b.lead); if (t) select(t);
  G.edited = true;
};
$('follow').onchange = e => G.view.follow = e.target.checked;
$('truth').onchange = e => G.view.truth = e.target.checked;
$('fov').oninput = e => setFov(+e.target.value);
$('degrade').oninput = e => { G.scn.sensor.degrade = e.target.value / 100; markEdited(); showAll(); };
$('cloud').oninput = e => { G.scn.environment.cloud_cover = e.target.value / 100; $('cloudv').textContent = e.target.value + '%'; makeClouds(G.W); };
$('seedT').onchange = e => { G.scn.seed.traffic = (+e.target.value || 1) >>> 0; markEdited(); refresh(); };
$('seedS').onchange = e => { G.scn.seed.sensor = (+e.target.value || 1) >>> 0; markEdited(); refresh(); };
$('dur').onchange = e => { G.scn.duration_s = Math.max(10, +e.target.value || 60); refresh(); };

/* ---------- options ---------- */
const NUM = [
  ['sensor', 'sigma_range_m', 'Range error σ', 'm', 0, 2000, 1],
  ['sensor', 'sigma_az_deg', 'Bearing error σ', '°', 0, 10, 0.05],
  ['sensor', 'sigma_alt_m', 'Altitude error σ', 'm', 0, 1000, 1],
  ['sensor', 'pd', 'Detection probability', '0–1', 0, 1, 0.01],
  ['sensor', 'clutter_per_scan', 'Clutter per scan', 'plots', 0, 50, 0.5],
  ['tracker', 'alpha', 'Alpha, position gain', '0–1', 0, 1, 0.05],
  ['tracker', 'beta', 'Beta, velocity gain', '0–1', 0, 1, 0.05],
  ['tracker', 'confirm_hits', 'Plots to confirm', '', 1, 10, 1],
  ['tracker', 'coast_scans', 'Coast before drop', 'revisits', 1, 10, 1],
  ['tracker', 'gate_sigma', 'Gate size', 'σ', 1, 10, 0.5],
  ['tracker', 'max_speed_mps', 'Max target speed', 'm/s', 1, 400, 1],
  ['tracker', 'max_accel_mps2', 'Max manoeuvre', 'm/s²', 0, 30, 0.5],
];
const numHTML = g => NUM.filter(f => f[0] === g).map(([gr, k, l, u, mi, ma, st]) => `<label class="nf"><span>${l}${u ? ` <small>${u}</small>` : ''}</span><input type="number" id="n-${k}" data-g="${gr}" data-k="${k}" min="${mi}" max="${ma}" step="${st}" inputmode="decimal"></label>`).join('');
$('nsensor').innerHTML = numHTML('sensor'); $('ntracker').innerHTML = numHTML('tracker');
document.querySelectorAll('input[data-g]').forEach(i => i.onchange = () => {
  const v = Math.min(+i.max, Math.max(+i.min, +i.value)); if (!Number.isFinite(v)) return;
  G.scn[i.dataset.g][i.dataset.k] = v; i.value = v; markEdited(); showAll();
});
$('range').onchange = e => { G.scn.sensor.range_m = +e.target.value; G.plots = []; markEdited(); showAll(); };
$('scan').onclick = e => { const b = e.target.closest('button'); if (!b) return; G.scn.sensor.scan = b.dataset.v; G.plots = []; markEdited(); showAll(); };
$('secw').oninput = e => { G.scn.sensor.sector_width_deg = +e.target.value; markEdited(); showAll(); };
$('secc').oninput = e => { G.scn.sensor.sector_center_deg = +e.target.value; markEdited(); showAll(); };
$('period').oninput = e => { G.scn.sensor.period_s = +e.target.value; markEdited(); showAll(); };
$('eye').oninput = e => { G.scn.environment.observer_height_m = +e.target.value; showAll(); };
$('tmode').onchange = e => { G.scn.traffic.mode = e.target.value; markEdited(); showAll(); };
$('tevery').onchange = e => { G.scn.traffic.every_s = Math.max(5, +e.target.value || 60); markEdited(); showAll(); };

function showAll() {
  const s = G.scn, o = s.sensor, e = eff(o);
  $('scen').value = G.entry; $('scen').title = 'Scenario: ' + s.name; $('sub').textContent = s.description || ''; $('seedT').value = s.seed.traffic; $('seedS').value = s.seed.sensor; $('dur').value = s.duration_s;
  $('degrade').value = Math.round(o.degrade * 100); $('degv').textContent = Math.round(o.degrade * 100) + '%';
  $('cloud').value = Math.round(s.environment.cloud_cover * 100); $('cloudv').textContent = Math.round(s.environment.cloud_cover * 100) + '%';
  $('degnote').textContent = `Now: range σ ${fd(e.sr)}, bearing σ ${e.saz.toFixed(2)}°, detection ${Math.round(e.pd * 100)}%, ${e.cl.toFixed(1)} clutter plots per scan.`;
  const rs = $('range'); if (![...rs.options].some(x => +x.value === o.range_m)) rs.insertAdjacentHTML('beforeend', `<option value="${o.range_m}">${fd(o.range_m)}</option>`);
  rs.value = o.range_m; pressSeg('scan', o.scan);
  $('secw').value = o.sector_width_deg; $('secwv').textContent = o.sector_width_deg + '°'; $('secc').value = o.sector_center_deg; $('seccv').textContent = o.sector_center_deg + '°';
  $('secw').disabled = $('secc').disabled = o.scan !== 'sector';
  $('period').value = o.period_s; $('periodv').textContent = o.period_s + ' s';
  $('eye').value = s.environment.observer_height_m; $('eyev').textContent = s.environment.observer_height_m + ' m';
  $('tmode').value = s.traffic.mode; $('tevery').value = s.traffic.every_s; $('tevery').disabled = s.traffic.mode !== 'interval';
  document.querySelectorAll('input[data-g]').forEach(i => { i.value = s[i.dataset.g][i.dataset.k]; });
  $('scopenote').textContent = `${o.scan === 'sector' ? o.sector_width_deg + '° sector on ' + o.sector_center_deg + '°' : 'Full circle'} · ${o.period_s} s sweep · rings every ${fd(o.range_m / 4)}`;
  renderProfiles();
}

/* ---------- profiles ---------- */
function renderProfiles() {
  const P = G.scn.profiles, air = G.scn.environment.scene === 'airfield', bm = air ? { cruise: 100, alt: 3000 } : { cruise: 30, alt: 800 };
  const bar = (l, v, max, t) => `<div class="bar"><span>${l}</span><i><b style="width:${Math.max(3, Math.min(100, v / max * 100))}%"></b></i><em>${t}</em></div>`;
  const form = p => p.formation === 'v' ? 'Flies in a V' : p.formation === 'single' ? 'Flies alone' : 'Flies in a loose bunch';
  $('pcards').innerHTML = Object.values(P).map(p => `<div class="pc"><h4>${esc(p.name)}</h4><small>${form(p)}${p.flock[1] > 1 ? ' · groups of ' + esc(p.flock[0]) + '–' + esc(p.flock[1]) : ''} · wingspan ${esc(p.wingspan)} m</small>
    ${bar('Speed', p.cruise, bm.cruise, esc(p.cruise) + ' m/s')}${p.wingbeat > 0 ? bar('Wingbeat', p.wingbeat, 6, esc(p.wingbeat) + ' Hz') : ''}${bar('Typical height', p.alt[1], bm.alt, fd(p.alt[0]) + '–' + fd(p.alt[1]))}${bar('Steadiness', Math.max(0, 10 - p.weave), 10, p.weave < 3 ? 'straight' : p.weave < 7 ? 'some weave' : 'erratic')}</div>`).join('');
  if (document.activeElement !== $('pjson')) $('pjson').value = pretty(P);
}
$('papply').onclick = () => {
  try {
    const o = JSON.parse($('pjson').value);
    if (!o || typeof o !== 'object' || !Object.keys(o).length) throw 0;
    for (const [k, p] of Object.entries(o)) checkProfile(k, p);
    G.scn.profiles = o; markEdited(); renderProfiles(); $('pmsg').textContent = 'Applied. New targets use them; Reset to rerun cleanly.';
  } catch (e) { $('pmsg').textContent = (e && e.message) || 'That JSON has a typo. Nothing changed.'; }
};

/* ---------- save, load, export ---------- */
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scenario';
async function copyOut(text, msgEl, box) {
  try { await navigator.clipboard.writeText(text); $(msgEl).textContent = `Copied ${text.length.toLocaleString()} characters.`; $(box).hidden = true; }
  catch (e) { const t = $(box); t.hidden = false; t.value = text; t.select(); $(msgEl).textContent = 'Copy was blocked here. The text is in the box below, selected.'; }
}
function download(text, name, type, msgEl) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  $(msgEl).textContent = `Saving ${name}. If nothing downloads (the hosted page blocks downloads), use Copy.`;
}
$('saveCopy').onclick = () => copyOut(pretty(serialize()), 'scnmsg', 'scntxt');
$('saveDl').onclick = () => download(pretty(serialize()), slug(G.scn.name) + '.json', 'application/json', 'scnmsg');
function addLoaded(obj) {
  const n = normalize(obj);
  ENTRIES.push({ name: n.name, scene: n.environment.scene, data: obj, group: 'Loaded' });
  buildSelect(); loadEntry(ENTRIES.length - 1, 0); $('scnmsg').textContent = `Loaded "${n.name}".`;
}
$('loadFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { addLoaded(JSON.parse(await f.text())); } catch (err) { $('scnmsg').textContent = 'Could not load: ' + err.message; }
  e.target.value = '';
};
$('pasteLoad').onclick = () => { try { addLoaded(JSON.parse($('pasteTxt').value)); } catch (err) { $('scnmsg').textContent = 'Could not load: ' + err.message; } };

const n1 = v => Math.round(v * 10) / 10, n2 = v => Math.round(v * 100) / 100;
function dataset(k) {
  if (k === 'truth') return ['t_s,target_id,type,x_m,y_m,z_m,vx_mps,vy_mps,vz_mps', ...G.W.truth.map(r => [n2(r[0]), r[1], r[2], n1(r[3]), n1(r[4]), n1(r[5]), n2(r[6]), n2(r[7]), n2(r[8])].join(','))].join('\n');
  if (k === 'plots') return ['t_s,look,x_m,y_m,z_m,range_m,bearing_deg,origin_target_id', ...G.plotLog.map(r => [n2(r[0]), r[1], n1(r[2]), n1(r[3]), n1(r[4]), n1(r[5]), Math.round(r[6] * 1000) / 1000, r[7]].join(','))].join('\n');
  if (k === 'tracks') return ['t_s,track_id,x_m,y_m,z_m,vx_mps,vy_mps,vz_mps', ...G.K.log.map(r => [n2(r[0]), r[1], n1(r[2]), n1(r[3]), n1(r[4]), n2(r[5]), n2(r[6]), n2(r[7])].join(','))].join('\n');
  return pretty({ tool: 'Duck Blind Sky', version: VERSION, run: { t_end_s: n2(G.W.t), completed: G.ended, settings_changed_mid_run: G.edited }, score: score(G.K, G.real, G.seen.size), scenario: serialize() });
}
const dname = k => slug(G.scn.name) + '-' + (k === 'run' ? 'run.json' : k + '.csv');
$('dCopy').onclick = () => copyOut(dataset($('dset').value), 'dmsg', 'dtxt');
$('dDl').onclick = () => { const k = $('dset').value; download(dataset(k), dname(k), k === 'run' ? 'application/json' : 'text/csv', 'dmsg'); };

/* ---------- modes, swap, dock, shortcuts ---------- */
let mode = 'run';
const MODES = ['run', 'setup', 'analyze', 'about'];
function setMode(m) {
  mode = MODES.includes(m) ? m : 'run';
  for (const k of MODES) $('m-' + k).hidden = k !== mode;
  document.querySelectorAll('.modes a').forEach(a => { if (a.dataset.mode === mode) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const br = document.querySelector('.brand'); if (mode === 'about') br.setAttribute('aria-current', 'page'); else br.removeAttribute('aria-current');
  if (mode !== 'run') $('m-' + mode).scrollTop = 0;
  document.body.classList.toggle('on-about', mode === 'about');
  if (mode === 'run') requestAnimationFrame(fit);
  if (G.scn) refresh();
}
// From the About page, using a run control (or picking a scenario) jumps to Run and then does what was asked.
const toRunFromAbout = e => {
  if (mode !== 'about') return;
  goMode('run');
  // Play/Pause from About means "take me to it": arrive with the run playing rather than toggle it off.
  if (e && e.type === 'click' && e.target.closest('#play') && G.run && !G.ended) { e.stopPropagation(); e.preventDefault(); }
};
document.querySelector('.transport').addEventListener('click', toRunFromAbout, true);
document.querySelector('.transport').addEventListener('change', toRunFromAbout, true);
$('scen').addEventListener('change', toRunFromAbout, true);
addEventListener('hashchange', () => setMode(location.hash.slice(1)));
const goMode = m => { if (location.hash !== '#' + m) location.hash = m; else setMode(m); };

function swapViews() {
  const a = $('p-radar'), b = $('p-sky'), radarMain = a.classList.contains('main');
  a.classList.toggle('main', !radarMain); a.classList.toggle('pip', radarMain);
  b.classList.toggle('main', radarMain); b.classList.toggle('pip', !radarMain);
  requestAnimationFrame(fit);
}
document.querySelectorAll('[data-swap]').forEach(btn => btn.onclick = swapViews);

document.querySelectorAll('.dock-bar [data-tab]').forEach(btn => btn.onclick = () => {
  document.querySelectorAll('.dock-bar [data-tab]').forEach(b => b.setAttribute('aria-selected', b === btn));
  document.querySelectorAll('.dock-body [data-panel]').forEach(p => p.hidden = p.dataset.panel !== btn.dataset.tab);
  if ($('dock').classList.contains('closed')) $('dockToggle').click();
});
$('dockToggle').onclick = () => {
  const closed = $('dock').classList.toggle('closed');
  $('dockToggle').textContent = closed ? 'Show' : 'Hide'; $('dockToggle').setAttribute('aria-expanded', !closed);
};

addEventListener('keydown', e => {
  const t = e.target, tag = t && t.tagName;
  if (e.ctrlKey || e.metaKey || e.altKey || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
  if (!G.scn) return;
  const k = e.key.toLowerCase();
  if (k === ' ' && tag !== 'BUTTON') { e.preventDefault(); $('play').click(); }
  else if (k === 'r') $('reset').click();
  else if (k === 'e') $('toend').click();
  else if (k === 's' && mode === 'run') swapViews();
  else if (k === '1' || k === '2' || k === '3') goMode(MODES[+k - 1]);
  else if (e.key === '?' || k === 'h') goMode(mode === 'about' ? 'run' : 'about');
});

/* ---------- error-over-time chart (Analyze) ---------- */
function drawErr() {
  const cv = $('errc'), d = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  if (cv.width !== w * d || cv.height !== h * d) { cv.width = w * d; cv.height = h * d; }
  const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h);
  const css = getComputedStyle(document.body), ink = css.getPropertyValue('color'), mute = getComputedStyle($('errnote')).color;
  const rows = G.K.errLog, byT = new Map();
  for (const r of rows) { if (!byT.has(r[1])) byT.set(r[1], []); byT.get(r[1]).push(r); }
  const T = Math.max(10, G.W.t), sorted = rows.map(r => r[3]).sort((a, b) => a - b);
  const top = sorted.length ? Math.max(1, sorted[Math.floor(sorted.length * 0.98)] * 1.15) : 10;
  const L = 56, Rm = 12, Tp = 10, B = 28, px = t => L + (t / T) * (w - L - Rm), py = v => Tp + (1 - Math.min(v, top) / top) * (h - Tp - B);
  x.font = '12px system-ui,Segoe UI,Arial,sans-serif'; x.fillStyle = mute; x.strokeStyle = 'rgba(128,128,128,.25)'; x.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const v = top * i / 4, y = py(v); x.beginPath(); x.moveTo(L, y); x.lineTo(w - Rm, y); x.stroke(); x.textAlign = 'right'; x.fillText(fd(v), L - 6, y + 4); }
  x.textAlign = 'center';
  for (let i = 0; i <= 5; i++) { const t = T * i / 5; x.fillText(Math.round(t) + ' s', px(t), h - 8); }
  const sel = G.view.selTrack;
  for (const [id, pts] of byT) {
    if (sel && id === sel.id) continue;
    x.strokeStyle = 'rgba(70,190,130,.55)'; x.lineWidth = 1.2; x.beginPath();
    pts.forEach((r, i) => { const X = px(r[0]), Y = py(r[3]); i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.stroke();
  }
  let note = `${byT.size} confirmed track${byT.size === 1 ? '' : 's'}, one line each: distance from the true target at every update. The scale is capped at the 98th percentile.`;
  if (sel && byT.has(sel.id)) {
    const pts = byT.get(sel.id); x.strokeStyle = '#ff6a1f'; x.lineWidth = 2.2; x.beginPath();
    pts.forEach((r, i) => { const X = px(r[0]), Y = py(r[3]); i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.stroke();
    const med = pts.map(r => r[3]).sort((a, b) => a - b)[Math.floor(pts.length / 2)];
    note += ` Orange is track T${sel.id}: median error ${fd(med)} over ${pts.length} updates.`;
  } else note += ' Select a target in Run to highlight its track in orange.';
  if (!rows.length) note = 'No confirmed tracks yet. Run the scenario (or press Run to end) to see how track error settles over time.';
  $('errnote').textContent = note;
  x.fillStyle = ink;
}

/* ---------- start ---------- */
function buildSelect() {
  const groups = { 'Duck blind': [], 'Airport arrivals': [], 'Loaded': [] };
  ENTRIES.forEach((e, i) => groups[e.group || (e.scene === 'airfield' ? 'Airport arrivals' : 'Duck blind')].push(`<option value="${i}">${esc(e.name)}</option>`));
  $('scen').innerHTML = Object.entries(groups).filter(([, v]) => v.length).map(([k, v]) => `<optgroup label="${k}">${v.join('')}</optgroup>`).join('');
}
async function boot() {
  try {
    const [p, idx] = await Promise.all([fetch('data/profiles.json').then(r => r.json()), fetch('data/scenarios/index.json').then(r => r.json())]);
    LIB = p; ENTRIES = idx.map(e => ({ name: e.name, scene: e.scene, file: 'data/scenarios/' + e.file }));
  } catch (e) {
    banner('Could not read the data folder. Open this page through a local web server (see README, Install and run), not by double-clicking the file.');
    return;
  }
  buildSelect(); setMode(location.hash.slice(1)); fit();
  const start = 0;
  setRun(G.run);
  await loadEntry(start, 150);
  requestAnimationFrame(frame);
}
boot();
