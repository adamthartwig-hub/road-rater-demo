/* Road Rater: matches GPS points to planned street segments. Shared by the rating app and the phone capture page.
   A street only takes over once it has been the best match for a few seconds and some tens of meters, and the
   direction of travel has to agree with the street, so crossing an intersection doesn't flip the street. */
(function (g) {
  const R = 6371008.8, K = Math.PI / 180;
  const OPT = { radius: 25, holdS: 4, holdM: 35, offS: 8, offM: 70, stick: 6, cell: 60, minRun: 40 };
  function proj(lat0) { const kx = Math.cos(lat0 * K) * K * R, ky = K * R; return (lat, lon) => [lon * kx, lat * ky]; }
  // segs: [{ id, geo: [[lat, lon], ...] }]
  function prep(segs) {
    const pts = segs.flatMap(s => s.geo || []); if (!pts.length) return null;
    const lat0 = pts.reduce((a, p) => a + p[0], 0) / pts.length, P = proj(lat0), grid = new Map(), C = OPT.cell;
    const edges = [];
    segs.forEach((s, si) => { const xy = (s.geo || []).map(p => P(p[0], p[1]));
      for (let i = 1; i < xy.length; i++) { const a = xy[i - 1], b = xy[i]; if (a[0] === b[0] && a[1] === b[1]) continue;
        const e = { si, a, b, br: (Math.atan2(b[0] - a[0], b[1] - a[1]) / K + 360) % 180 }; const ei = edges.push(e) - 1;
        const x0 = Math.floor(Math.min(a[0], b[0]) / C), x1 = Math.floor(Math.max(a[0], b[0]) / C), y0 = Math.floor(Math.min(a[1], b[1]) / C), y1 = Math.floor(Math.max(a[1], b[1]) / C);
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const k = x + "," + y; let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(ei); } } });
    return { segs, P, grid, edges };
  }
  function segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }
  // Best segment near point xy, scored by distance plus a penalty when the street runs across the direction of travel.
  function near(ix, xy, hdg, radius) {
    const C = OPT.cell, cx = Math.floor(xy[0] / C), cy = Math.floor(xy[1] / C), best = new Map();
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const ei of ix.grid.get(x + "," + y) || []) {
      const e = ix.edges[ei], d = segDist(xy, e.a, e.b); if (d > radius) continue;
      let pen = 0; if (hdg != null) { let df = Math.abs(((hdg % 180) + 180) % 180 - e.br); df = Math.min(df, 180 - df); pen = df > 30 ? 12 + (df - 30) * 0.35 : df * 0.1; }
      const sc = d + pen, o = best.get(e.si); if (o == null || sc < o) best.set(e.si, sc);
    }
    return best;
  }
  // A live matcher. push(t, lat, lon) returns { cur, changed, at } where at is the time the new street began.
  function matcher(ix, opt) {
    const o = { ...OPT, ...(opt || {}) };
    const st = { cur: null, cand: undefined, since: 0, dist: 0, last: null, anchor: null, hdg: null };
    function push(t, lat, lon) {
      const xy = ix.P(lat, lon); let step = 0;
      if (st.last) step = Math.hypot(xy[0] - st.last[0], xy[1] - st.last[1]);
      st.last = xy;
      if (!st.anchor) st.anchor = xy; else { const d = Math.hypot(xy[0] - st.anchor[0], xy[1] - st.anchor[1]); if (d >= 10) { st.hdg = (Math.atan2(xy[0] - st.anchor[0], xy[1] - st.anchor[1]) / K + 360) % 360; st.anchor = xy; } }
      const sc = near(ix, xy, st.hdg, o.radius);
      if (st.cur != null && sc.has(st.cur)) sc.set(st.cur, sc.get(st.cur) - o.stick);
      let best = null, bs = Infinity; for (const [si, v] of sc) if (v < bs) { bs = v; best = si; }
      if (best === st.cur) { st.cand = undefined; return { cur: st.cur, changed: false }; }
      if (st.cand !== best) { st.cand = best; st.since = t; st.dist = 0; return { cur: st.cur, changed: false }; }
      st.dist += step;
      const needS = best == null ? o.offS : o.holdS, needM = best == null ? o.offM : o.holdM;
      if (t - st.since >= needS && st.dist >= needM) { st.cur = best; st.cand = undefined; return { cur: best, changed: true, at: st.since }; }
      return { cur: st.cur, changed: false };
    }
    // The user picked a street by hand: hold it until another street clearly takes over.
    function set(si) { st.cur = si; st.cand = undefined; }
    return { push, set, state: st };
  }
  // After the fact: whole GPS track [[t, lat, lon], ...] to runs of segments.
  function matchTrack(ix, gps, opt) {
    const m = matcher(ix, opt), runs = []; let cur = null;
    const close = t => { if (cur) { cur.end = t; runs.push(cur); cur = null; } };
    for (const p of gps) {
      const r = m.push(p[0], p[1], p[2]);
      if (r.changed) { close(r.at); if (r.cur != null) cur = { si: r.cur, id: ix.segs[r.cur].id, start: r.at, end: null }; }
    }
    if (gps.length) close(gps[gps.length - 1][0]);
    // Length of each run along the track, and drop very short ones.
    const at = t => { let lo = 0, hi = gps.length - 1; while (hi - lo > 1) { const md = (lo + hi) >> 1; if (gps[md][0] <= t) lo = md; else hi = md; } return lo; };
    for (const r of runs) { let m2 = 0; for (let i = at(r.start) + 1; i < gps.length && gps[i][0] <= r.end; i++) m2 += hav(gps[i - 1], gps[i]); r.m = m2; }
    return runs.filter(r => r.m >= (opt?.minRun ?? OPT.minRun));
  }
  function hav(a, b) { const dLa = (b[1] - a[1]) * K, dLo = (b[2] - a[2]) * K, h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * K) * Math.cos(b[1] * K) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
  // Live coverage: sample points every ~20 m along each segment, marked as driven when a GPS point passes within 25 m.
  function coverage(ix) {
    const C = 40, grid = new Map(), segs = ix.segs.map(s => ({ id: s.id, n: 0, hit: 0, pts: [] }));
    ix.segs.forEach((s, si) => { const xy = (s.geo || []).map(p => ix.P(p[0], p[1]));
      for (let i = 1; i < xy.length; i++) { const a = xy[i - 1], b = xy[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 20));
        for (let j = i === 1 ? 0 : 1; j <= n; j++) { const p = [a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n, si, false]; segs[si].pts.push(p); segs[si].n++;
          const k = Math.floor(p[0] / C) + "," + Math.floor(p[1] / C); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(p); } } });
    function add(lat, lon) {
      const xy = ix.P(lat, lon), cx = Math.floor(xy[0] / C), cy = Math.floor(xy[1] / C), touched = new Set();
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (const p of grid.get(x + "," + y) || []) if (!p[3] && Math.hypot(p[0] - xy[0], p[1] - xy[1]) <= 25) { p[3] = true; segs[p[2]].hit++; touched.add(p[2]); }
      return touched;
    }
    const share = si => segs[si].n ? segs[si].hit / segs[si].n : 0;
    return { add, share, segs };
  }
  g.RRM = { prep, matcher, matchTrack, coverage, OPT };
})(typeof window !== "undefined" ? window : globalThis);
