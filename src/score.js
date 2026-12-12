// Scores the tracker against truth, using the hidden plot origins.
//   targets        distinct truth targets that produced at least one plot
//   tracked        of those, how many have at least one confirmed track (majority of its plots)
//   falseTracks    confirmed tracks built mostly from clutter
//   breaks         extra confirmed tracks on the same target (track was lost and restarted)
//   swaps          times a confirmed track moved to a different target and stayed there for 3+ plots
//                  (brief alternation inside an unresolved flock is not counted; it shows up in purity)
//   purity         average share of a confirmed track's plots that came from its main target
//   plotsOnTracks  share of real plots that updated a confirmed track
//   rms            root-mean-square distance between track estimate and truth at each update
import { majority } from './tracker.js';

export function score(K, realPlots, seenTargets) {
  const all = [...K.dead, ...K.tracks.filter(t => t.status === 'confirmed')];
  let falseT = 0, swaps = 0, e2 = 0, en = 0, pur = 0;
  const per = new Map();
  for (const tr of all) {
    const m = majority(tr);
    if (m === 0) falseT++; else per.set(m, (per.get(m) || 0) + 1);
    pur += tr.org.filter(o => o === m).length / tr.org.length;
    let owner = null, cand = null, run = 0;
    for (const o of tr.org) {
      if (!o) continue;
      if (owner === null) { owner = o; continue; }
      if (o === owner) { cand = null; run = 0; continue; }
      if (o === cand) run++; else { cand = o; run = 1; }
      if (run >= 3) { swaps++; owner = cand; cand = null; run = 0; }
    }
    e2 += tr.e2; en += tr.en;
  }
  let breaks = 0;
  for (const n of per.values()) breaks += n - 1;
  return {
    targets: seenTargets, tracked: per.size, confirmed: all.length, falseTracks: falseT, breaks, swaps,
    purity: all.length ? pur / all.length : null,
    plotsOnTracks: realPlots ? K.confPlots / realPlots : null, rms: en ? Math.sqrt(e2 / en) : null,
  };
}
