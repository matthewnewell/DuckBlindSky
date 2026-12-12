// Radar scope (plan position indicator), north up, centred in whatever rectangle it is given.
// Green dots are raw plots, unlabeled. Squares are confirmed tracks with a velocity leader; open circles are tentative.
// Orange is truth, shown only when the overlay is on.
import { D2R, fd } from './core.js';
import { eff } from './radar.js';

// Geometry shared with click handling in main.js.
// reserve: width (px) kept clear on the right for the inset view, used only when the scope still fits beside it.
export function scopeGeom(W, H, range, reserve = 0) {
  const avail = W - reserve;
  if (reserve && avail >= H * 0.85) { const R = Math.max(10, Math.min(avail, H) / 2 - 16); return { cx: avail / 2, cy: H / 2, R, k: R / range }; }
  const R = Math.max(10, Math.min(W, H) / 2 - 16);
  return { cx: W / 2, cy: H / 2, R, k: R / range };
}

export function drawScope(x, W, H, G) {
  const s = G.scn.sensor, env = G.scn.environment, V = G.view, e = eff(s), RMAX = s.range_m, ring = RMAX / 4;
  const { cx, cy, R, k } = scopeGeom(W, H, RMAX, G.scopeReserve || 0);
  const pt = (px, py) => [cx + px * k, cy - py * k];
  const ray = a => [cx + Math.sin(a) * R, cy - Math.cos(a) * R];
  const wedge = (a1, a2, fill) => { x.fillStyle = fill; x.beginPath(); x.moveTo(cx, cy); for (let a = a1; a <= a2 + 0.001; a += 0.02) x.lineTo(...ray(a)); x.closePath(); x.fill(); };

  x.clearRect(0, 0, W, H);
  x.save(); x.beginPath(); x.arc(cx, cy, R + 2, 0, 7);
  x.fillStyle = s.scan === 'sector' ? '#020906' : '#051a10'; x.fill(); x.clip();
  if (s.scan === 'sector') wedge((s.sector_center_deg - s.sector_width_deg / 2) * D2R, (s.sector_center_deg + s.sector_width_deg / 2) * D2R, '#082215');
  wedge((V.yaw - V.fov / 2) * D2R, (V.yaw + V.fov / 2) * D2R, 'rgba(255,106,31,.12)');

  x.strokeStyle = 'rgba(125,255,176,.2)'; x.lineWidth = 1;
  for (let r = ring; r <= RMAX + 1; r += ring) { x.beginPath(); x.arc(cx, cy, r * k, 0, 7); x.stroke(); }
  x.beginPath(); x.moveTo(cx - R, cy); x.lineTo(cx + R, cy); x.moveTo(cx, cy - R); x.lineTo(cx, cy + R); x.stroke();
  if (s.scan === 'sector') {
    x.strokeStyle = 'rgba(125,255,176,.4)';
    for (const a of [s.sector_center_deg - s.sector_width_deg / 2, s.sector_center_deg + s.sector_width_deg / 2]) { x.beginPath(); x.moveTo(cx, cy); x.lineTo(...ray(a * D2R)); x.stroke(); }
  }
  if (env.runway) {
    const rw = env.runway, h = (rw.heading || 0) * D2R;
    const [x1, y1] = pt(rw.threshold[0], rw.threshold[1]), [x2, y2] = pt(rw.threshold[0] + Math.sin(h) * rw.length, rw.threshold[1] + Math.cos(h) * rw.length);
    x.strokeStyle = '#c9b27a'; x.lineWidth = Math.max(2, rw.width * k); x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke(); x.lineWidth = 1;
  }
  x.fillStyle = 'rgba(125,255,176,.55)'; x.font = '12px system-ui,Segoe UI,Arial,sans-serif'; x.textAlign = 'left';
  for (let r = ring; r <= RMAX + 1; r += ring) x.fillText(fd(r), cx + 4, cy - r * k + 14);

  const sw = G.R.swA * D2R;
  for (let i = 0; i < 28; i++) { const a = sw - G.R.dir * i * 0.022; x.strokeStyle = `rgba(125,255,176,${0.55 * (1 - i / 28)})`; x.beginPath(); x.moveTo(cx, cy); x.lineTo(...ray(a)); x.stroke(); }

  const fade = 3 * e.rev, t = G.W.t;
  for (const p of G.plots) { const a = 1 - (t - p.t) / fade; if (a <= 0) continue; const [px, py] = pt(p.x, p.y); x.fillStyle = `rgba(125,255,176,${a})`; x.beginPath(); x.arc(px, py, 2.6, 0, 7); x.fill(); }

  if (V.truth) for (const b of G.W.targets) { const [px, py] = pt(b.pos[0], b.pos[1]); x.fillStyle = '#ff6a1f'; x.fillRect(px - 2.5, py - 2.5, 5, 5); }

  x.font = '600 12px system-ui,Segoe UI,Arial,sans-serif';
  for (const tr of G.K.tracks) {
    const conf = tr.status === 'confirmed', [px, py] = pt(tr.x[0], tr.x[1]), on = V.selTrack === tr;
    if (conf) {
      if (tr.hist.length > 1) { x.strokeStyle = 'rgba(200,255,225,.3)'; x.beginPath(); tr.hist.forEach((h, i) => { const [hx, hy] = pt(h[0], h[1]); i ? x.lineTo(hx, hy) : x.moveTo(hx, hy); }); x.stroke(); }
      const lead = 4 * e.rev, [lx, ly] = pt(tr.x[0] + tr.v[0] * lead, tr.x[1] + tr.v[1] * lead); // leader: four revisits of travel
      x.strokeStyle = on ? '#ffd9c2' : '#d8ffe8'; x.lineWidth = on ? 2 : 1.3;
      x.strokeRect(px - 4.5, py - 4.5, 9, 9); x.beginPath(); x.moveTo(px, py); x.lineTo(lx, ly); x.stroke(); x.lineWidth = 1;
      x.fillStyle = on ? '#ffd9c2' : '#d8ffe8'; x.fillText('T' + tr.id, px + 8, py - 7);
    } else { x.strokeStyle = 'rgba(200,255,225,.45)'; x.beginPath(); x.arc(px, py, 4, 0, 7); x.stroke(); }
  }
  x.fillStyle = '#c9b27a'; x.fillRect(cx - 3, cy - 3, 6, 6);
  x.restore();
  x.fillStyle = '#9fd9b5'; x.font = '600 13px system-ui,Segoe UI,Arial,sans-serif'; x.textAlign = 'center'; x.fillText('N', cx, cy - R - 3);
}
