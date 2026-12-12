// First-person observer view: sky, terrain, clouds and targets, drawn with Canvas 2D.
// Display only; nothing here feeds the data.
import { D2R, add, sub, mul, dot, len, brg, angD, fd, rng } from './core.js';

const rnd = rng(42);
const reedsB = Array.from({ length: 90 }, () => ({ x: rnd(), h: rnd.range(0.25, 1), c: rnd.int(0, 2), w: rnd.range(-0.04, 0.04) }));
const reedsT = Array.from({ length: 70 }, () => ({ x: rnd(), h: rnd.range(0.2, 1) }));
const decoyOff = Array.from({ length: 11 }, () => [rnd.range(-9, 9), rnd.range(-7, 7), 0.05]);
const hx = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const A = hx(a), B = hx(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };
const treeH = b => { const a = b * D2R; let h = 15 + 7 * Math.sin(a * 3) + 5 * Math.sin(a * 7 + 1) + 3 * Math.sin(a * 19 + 2); if (Math.sin(a * 2 + 0.5) > 0.88) h = 3; return Math.max(2, h); };
const shapeOf = p => p.shape || (p.formation === 'v' ? 'goose' : p.formation === 'single' ? 'plane' : 'duck');

export function drawView(x, W_, H_, G) {
  const V = G.view, env = G.scn.environment, world = G.W, air = env.scene === 'airfield';
  const y = V.yaw * D2R, p = V.pitch * D2R;
  const C = {
    f: [Math.sin(y) * Math.cos(p), Math.cos(y) * Math.cos(p), Math.sin(p)], r: [Math.cos(y), -Math.sin(y), 0],
    u: [-Math.sin(y) * Math.sin(p), -Math.cos(y) * Math.sin(p), Math.cos(p)], foc: (W_ / 2) / Math.tan(V.fov * D2R / 2), e: [0, 0, env.observer_height_m],
  };
  const camS = P => { const d = sub(P, C.e); return [dot(d, C.r), dot(d, C.u), dot(d, C.f)]; };
  const toScr = q => ({ x: W_ / 2 + q[0] / q[2] * C.foc, y: H_ / 2 - q[1] / q[2] * C.foc, z: q[2] });
  const proj = P => { const q = camS(P); return q[2] < 1 ? null : toScr(q); };
  const poly = (pts, fill) => {
    const q = pts.map(camS), out = [], N = 2;
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length];
      if (a[2] >= N) out.push(a);
      if ((a[2] >= N) !== (b[2] >= N)) { const t = (N - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, N]); }
    }
    if (out.length < 3) return;
    x.beginPath(); out.forEach((v, i) => { const s = toScr(v); i ? x.lineTo(s.x, s.y) : x.moveTo(s.x, s.y); }); x.closePath(); x.fillStyle = fill; x.fill();
  };

  // sky and ground
  const hy = H_ / 2 + Math.tan(p) * C.foc, cc = env.cloud_cover * 0.55;
  const g = x.createLinearGradient(0, hy - C.foc * 1.4, 0, hy);
  g.addColorStop(0, mix('#244370', '#5d6672', cc)); g.addColorStop(0.55, mix('#7d9ab4', '#9aa1a8', cc)); g.addColorStop(0.9, mix('#eac196', '#c9c2b6', cc)); g.addColorStop(1, mix('#f6d7a6', '#d8d0c0', cc));
  x.fillStyle = g; x.fillRect(0, 0, W_, Math.max(0, Math.min(H_, hy)));
  if (hy < H_) {
    const w = x.createLinearGradient(0, hy, 0, H_);
    if (air) { w.addColorStop(0, mix('#9a9c8a', '#8d8d84', cc)); w.addColorStop(0.1, '#6b7256'); w.addColorStop(1, '#3b4231'); }
    else { w.addColorStop(0, mix('#a49a7c', '#8d897c', cc)); w.addColorStop(0.08, '#5e5944'); w.addColorStop(1, '#25231a'); }
    x.fillStyle = w; x.fillRect(0, hy, W_, H_ - hy);
  }
  const far = air ? 6000 : 900, hk = air ? 1.8 : 1;
  x.beginPath(); x.moveTo(0, hy + 1);
  for (let sx = 0; sx <= W_ + 3; sx += 3) { const b = V.yaw + Math.atan((sx - W_ / 2) / C.foc) / D2R; x.lineTo(sx, hy - treeH(b) * hk / far * C.foc); }
  x.lineTo(W_, hy + 1); x.closePath(); x.fillStyle = '#1c2116'; x.fill();

  if (air && env.runway) {
    const rw = env.runway, T = [rw.threshold[0], rw.threshold[1], 0], h = (rw.heading || 0) * D2R, ux = Math.sin(h), uy = Math.cos(h), hw = rw.width / 2;
    const P = (a, l) => [T[0] + uy * a + ux * l, T[1] - ux * a + uy * l, 0];
    poly([P(-hw, 0), P(hw, 0), P(hw, rw.length), P(-hw, rw.length)], '#3a3b3d');
    for (let l = 60; l < rw.length - 60; l += 60) poly([P(-0.5, l), P(0.5, l), P(0.5, l + 30), P(-0.5, l + 30)], '#e8e6df');
    for (let i = -6; i <= 6; i++) if (i) poly([P(i * 3 - 0.9, 6), P(i * 3 + 0.9, 6), P(i * 3 + 0.9, 50), P(i * 3 - 0.9, 50)], '#e8e6df');
    for (let d = 60; d <= 900; d += 60) { const q = proj([T[0] - ux * d, T[1] - uy * d, 4]); if (q) { x.fillStyle = 'rgba(255,244,214,.9)'; x.beginPath(); x.arc(q.x, q.y, Math.max(1, 2.5 * C.foc / q.z), 0, 7); x.fill(); } }
  } else if (env.decoys_center) {
    const DC = [env.decoys_center[0], env.decoys_center[1], 0];
    for (const o of decoyOff) {
      const q = proj(add(DC, o)); if (!q) continue; const w = 0.6 / q.z * C.foc;
      x.fillStyle = '#1d1b14'; x.beginPath(); x.ellipse(q.x, q.y, w / 2, w * 0.16, 0, 0, 7); x.fill();
      x.fillStyle = '#3d5a3a'; x.beginPath(); x.arc(q.x + w * 0.32, q.y - w * 0.12, w * 0.09, 0, 7); x.fill();
    }
  }

  // clouds and targets, far to near
  const items = [];
  const cloudScr = [];
  for (const c of world.clouds) {
    const pc = proj(c.pos); if (!pc) continue; const R = c.r / pc.z * C.foc;
    cloudScr.push({ pc, R, c });
    items.push({ z: pc.z, f: () => drawCloud(x, c, pc, R, W_, H_) });
  }
  const occluded = pb => cloudScr.some(({ pc, R, c }) => pc.z < pb.z && c.puffs.some(f => Math.hypot(pb.x - (pc.x + f.dx * R), pb.y - (pc.y + f.dy * R * 0.5)) < f.s * R * 0.6));
  for (const b of world.targets) {
    const pb = proj(b.pos);
    b.scr = null;
    if (!pb || pb.x < -20 || pb.x > W_ + 20 || pb.y < -20 || pb.y > H_ + 20) { b.status = 'Out of view'; b.off = true; continue; }
    b.off = false; b.scr = pb; b.status = occluded(pb) ? 'In cloud' : 'Visible';
    items.push({ z: pb.z, f: () => drawTarget(x, b, pb, C, proj) });
  }
  items.sort((a, b) => b.z - a.z).forEach(i => i.f());

  // selection and off-screen pointers
  const top = Math.max(34, H_ * 0.08);
  for (const b of world.targets) {
    const sel = b === V.sel;
    if (b.scr && sel) {
      const pb = b.scr, s = Math.max(16, b.pr.wingspan / pb.z * C.foc + 10), h = s / 2;
      x.strokeStyle = '#ff6a1f'; x.lineWidth = 2; x.setLineDash(b.status === 'In cloud' ? [4, 4] : []);
      x.beginPath(); for (const [ax, ay] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { x.moveTo(pb.x + ax * h, pb.y + ay * h * 0.6); x.lineTo(pb.x + ax * h, pb.y + ay * h); x.lineTo(pb.x + ax * h * 0.6, pb.y + ay * h); } x.stroke(); x.setLineDash([]);
      x.font = '600 13px system-ui,Segoe UI,Arial,sans-serif'; x.textAlign = 'center';
      const t = `#${b.id} ${b.pr.name.split(' (')[0]} · ${fd(len(sub(b.pos, C.e)))} · alt ${fd(b.pos[2])}${b.status === 'In cloud' ? ' · in cloud' : ''}`;
      const tw = x.measureText(t).width + 12, ty = Math.max(top + 22, pb.y - h - 10);
      x.fillStyle = 'rgba(22,20,13,.75)'; x.fillRect(pb.x - tw / 2, ty - 15, tw, 20); x.fillStyle = '#ffd9c2'; x.fillText(t, pb.x, ty);
    }
    if (b.off && (sel || !b.lead)) {
      const d = angD(brg(b.pos), V.yaw), el = Math.atan2(b.pos[2] - C.e[2], Math.hypot(b.pos[0], b.pos[1])) / D2R, right = d > 0, sx = right ? W_ - 22 : 22;
      const sy = Math.min(H_ * 0.84, Math.max(H_ * 0.1 + 10, H_ / 2 - Math.tan(Math.max(-60, Math.min(60, el - V.pitch)) * D2R) * C.foc * 0.5));
      x.fillStyle = sel ? '#ff6a1f' : 'rgba(240,230,205,.8)'; x.beginPath(); const k = right ? 1 : -1;
      x.moveTo(sx + k * 9, sy); x.lineTo(sx - k * 5, sy - 8); x.lineTo(sx - k * 5, sy + 8); x.fill();
    }
  }
  drawFrame(x, W_, H_, C, V, env, air);
}

function drawCloud(x, c, pc, R, W_, H_) {
  if (pc.x + R * 2 < 0 || pc.x - R * 2 > W_ || pc.y + R < 0 || pc.y - R > H_) return;
  for (const f of c.puffs) {
    const cx = pc.x + f.dx * R, cy = pc.y + f.dy * R * 0.5, r = f.s * R, g = x.createRadialGradient(cx, cy - r * 0.2, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,251,244,.97)'); g.addColorStop(0.55, 'rgba(236,233,228,.88)'); g.addColorStop(1, 'rgba(220,220,222,0)');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
  }
}

function drawTarget(x, b, pb, C, proj) {
  const pr = b.pr, sh = shapeOf(pr), s = pr.wingspan / pb.z * C.foc;
  if (sh === 'plane') { const lr = Math.max(1.3, Math.min(3, 2.5 * C.foc / pb.z + 1)); x.fillStyle = 'rgba(255,248,225,.95)'; x.beginPath(); x.arc(pb.x, pb.y + Math.min(2, s * 0.05), lr, 0, 7); x.fill(); }
  x.fillStyle = pr.color || '#222';
  if (s < 2.4) { if (sh !== 'plane') { x.beginPath(); x.arc(pb.x, pb.y, Math.max(1, s * 0.55), 0, 7); x.fill(); } return; }
  const ah = proj(add(b.pos, mul(b.dir, Math.max(3, pr.wingspan)))), ang = ah ? Math.atan2(ah.y - pb.y, ah.x - pb.x) : 0, h = s / 2;
  x.save(); x.translate(pb.x, pb.y); x.rotate(ang); x.beginPath();
  if (sh === 'plane') {
    const L = (pr.length || pr.wingspan) / pr.wingspan * s;
    x.ellipse(0, 0, L / 2, s * 0.045, 0, 0, 7); x.fill(); x.beginPath();
    for (const d of [1, -1]) {
      x.moveTo(L * 0.1, 0); x.lineTo(-L * 0.12, d * h); x.lineTo(-L * 0.2, d * h); x.lineTo(-L * 0.08, 0);
      x.moveTo(-L * 0.36, 0); x.lineTo(-L * 0.47, d * h * 0.32); x.lineTo(-L * 0.5, d * h * 0.32); x.lineTo(-L * 0.44, 0);
    }
    x.fill(); x.restore(); return;
  }
  const sf = 0.55 + 0.45 * Math.cos(b.flap), tx = -s * 0.06 + s * 0.05 * Math.sin(b.flap);
  for (const d of [1, -1]) { x.moveTo(s * 0.07, 0); x.quadraticCurveTo(s * 0.03, d * h * 0.5, tx, d * h * sf); x.quadraticCurveTo(-s * 0.05, d * h * 0.45, -s * 0.09, 0); }
  x.fill();
  x.beginPath(); x.ellipse(-s * 0.02, 0, s * 0.17, s * 0.045, 0, 0, 7); x.fill();
  if (sh === 'goose') { x.fillRect(s * 0.12, -s * 0.015, s * 0.2, s * 0.03); x.beginPath(); x.ellipse(s * 0.34, 0, s * 0.045, s * 0.03, 0, 0, 7); x.fill(); }
  else { x.beginPath(); x.arc(s * 0.17, 0, s * 0.04, 0, 7); x.fill(); }
  x.beginPath(); x.moveTo(-s * 0.17, 0); x.lineTo(-s * 0.25, s * 0.04); x.lineTo(-s * 0.25, -s * 0.04); x.fill();
  x.restore();
}

function drawFrame(x, W_, H_, C, V, env, air) {
  const top = Math.max(34, H_ * 0.08), bot = air ? H_ * 0.07 : H_ * 0.12, ink = air ? '#1a1c1f' : '#16140d';
  if (!air) { x.strokeStyle = '#4a4026'; x.lineWidth = 2; for (const r of reedsT) { const sx = r.x * W_; x.beginPath(); x.moveTo(sx, top - 2); x.lineTo(sx + r.h * 4, top + r.h * H_ * 0.05); x.stroke(); } }
  x.fillStyle = ink; x.fillRect(0, 0, W_, top); x.fillRect(0, 0, 10, H_); x.fillRect(W_ - 10, 0, 10, H_);
  if (!air) {
    const cols = ['#3a3320', '#5a4a2a', '#7a6638'];
    for (const r of reedsB) { x.strokeStyle = cols[r.c]; x.lineWidth = 2.2; const sx = r.x * W_; x.beginPath(); x.moveTo(sx, H_); x.quadraticCurveTo(sx, H_ - bot - r.h * H_ * 0.08, sx + r.w * W_, H_ - bot - r.h * H_ * 0.16); x.stroke(); }
    x.fillStyle = ink; x.fillRect(0, H_ - bot * 0.55, W_, bot * 0.55);
  } else { x.fillStyle = ink; x.fillRect(0, H_ - bot, W_, bot); }
  const base = Math.min(H_ - 6, air ? H_ - bot + 20 : H_ - bot * 0.55 + 20);
  x.font = '600 13px system-ui,Segoe UI,Arial,sans-serif'; x.textAlign = 'center'; x.fillStyle = '#d9cfb2'; x.strokeStyle = '#d9cfb2'; x.lineWidth = 1;
  const card = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }, stp = V.fov < 20 ? 1 : 5;
  for (let b = 0; b < 360; b += stp) {
    const d = angD(b, V.yaw); if (Math.abs(d) > V.fov / 2 + 3) continue; const sx = W_ / 2 + Math.tan(d * D2R) * C.foc;
    x.beginPath(); x.moveTo(sx, top - 4); x.lineTo(sx, top - (b % 15 ? 8 : 13)); x.stroke();
    if (b % 45 === 0) x.fillText(card[b], sx, top - 16); else if (V.fov < 20 && b % 5 === 0) x.fillText(b, sx, top - 16);
  }
  x.fillStyle = '#ff6a1f'; x.beginPath(); x.moveTo(W_ / 2, top + 1); x.lineTo(W_ / 2 - 6, top + 9); x.lineTo(W_ / 2 + 6, top + 9); x.fill();
  x.textAlign = 'left'; x.fillStyle = '#d9cfb2';
  x.fillText(`Looking ${Math.round((V.yaw + 360) % 360)}° · up ${Math.round(V.pitch)}° · view ${Math.round(V.fov)}° · eye ${env.observer_height_m} m`, 18, base);
}
