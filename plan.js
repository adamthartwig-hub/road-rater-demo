/* Road Rater: plan the drives. Builds the street list from the road data (PennDOT and OpenStreetMap), splits roads
   into segments at intersections, groups the chosen streets into compact drive days with a driving order, and
   makes the day sheets, the client project plan, the plan file for the phone and next year's survey. */
const PLAN = { map: null, busy: false, msg: null, pickStart: false, open: {}, openDay: {}, cat: { local: true, added: true }, hl: null, fit: true, mIx: null, draw: null, drawName: "", addOpen: {}, addQ: "" };
const PLAN_COL = ["#1f6feb", "#d9480f", "#2b8a3e", "#ae3ec9", "#e67700", "#0c8599", "#c2255c", "#5c940d", "#364fc7", "#a61e4d", "#087f5b", "#862e9c"];
const PLAN_A = { mph: 15, factor: 1.3, turnMin: 1, setupMin: 30, hours: 6 };
const PLAN_MIN_M = 250, PLAN_CAT = { local: "Local", state: "State", private: "Private or unowned", osm: "OpenStreetMap only", nolf: "Not on Liquid Fuels list", hand: "Added by hand" };
const PLAN_OWNER = { local: "Municipal", state: "PennDOT", private: "Private or unowned", osm: "Not in PennDOT records", nolf: "Municipal, not Liquid Fuels", hand: "Added by hand" };
// With PennDOT records the street list is the Liquid Fuels list. Other roads stay in the data so they can be added by hand.
const planLFMode = R => !!R?.segs?.some(x => x.src === "PennDOT");
const planIsAdded = x => x.cat === "hand" || !!x.added;
function planTidy(R) { if (!planLFMode(R)) return; R.segs.forEach(x => { if (x.cat !== "local" && !planIsAdded(x)) { x.on = false; delete x.added; } }); }
const dayCol = n => PLAN_COL[(n - 1) % PLAN_COL.length];

/* ---------- geometry helpers ---------- */
function plProj(lat0) { const k = Math.PI / 180, kx = Math.cos(lat0 * k) * k * 6371008.8, ky = k * 6371008.8; return { f: (la, lo) => [lo * kx, la * ky], inv: (x, y) => [y / ky, x / kx] }; }
function plSegD(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return [Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), t]; }
function plCross(a, b, c, d) { const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den; return t >= -0.02 && t <= 1.02 && u >= -0.02 && u <= 1.02 ? Math.max(0, Math.min(1, t)) : null; }
function plSimplify(xy, tol) {
  if (xy.length < 3) return xy.map((_, i) => i);
  const keep = new Uint8Array(xy.length); keep[0] = keep[xy.length - 1] = 1; const st = [[0, xy.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let md = 0, mi2 = -1; for (let i = a + 1; i < b; i++) { const d = plSegD(xy[i], xy[a], xy[b])[0]; if (d > md) { md = d; mi2 = i; } } if (md > tol) { keep[mi2] = 1; st.push([a, mi2], [mi2, b]); } }
  return [...keep].map((k, i) => k ? i : -1).filter(i => i >= 0);
}
const plAbbr = s => String(s || "").replace(/\bRoad\b/g, "Rd").replace(/\bStreet\b/g, "St").replace(/\bAvenue\b/g, "Ave").replace(/\bDrive\b/g, "Dr").replace(/\bLane\b/g, "Ln").replace(/\bBoulevard\b/g, "Blvd").replace(/\bCourt\b/g, "Ct").replace(/\bPlace\b/g, "Pl").replace(/\bCircle\b/g, "Cir").replace(/\bHighway\b/g, "Hwy");
const plSlug = s => plAbbr(s).toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "ROAD";

/* ---------- 1. street segments from the road data ---------- */
function planRaw(C) {
  const out = [], bx = bndBox(C.boundary), lat0 = (bx.s + bx.n) / 2, lon0 = (bx.w + bx.e) / 2;
  if (covUsesPD(C)) {
    for (const w of C.pd.local) out.push({ name: w.n || (w.t ? `Township Route ${w.t.slice(2)}` : "Unnamed local road"), ref: w.t || "", cat: w.lf ? "local" : w.pv ? "private" : "nolf", lf: !!w.lf, src: "PennDOT", own: !!w.own, p: w.p });
    for (const w of C.pd.state) out.push({ name: w.n || w.tr || w.sr || "State road", ref: w.sr || "", cat: "state", lf: false, src: "PennDOT", own: false, p: w.p });
    if (C.roads?.length) for (const x of covConfirm(C, C.boundary, lat0, lon0) || []) if (x.src === "OpenStreetMap") for (const l of x.lines) out.push({ name: x.name, ref: x.ref || "", cat: "osm", lf: false, src: "OpenStreetMap", own: false, p: l, uid: x.name === "Unnamed road" ? x.name + x.lines[0][0].join() : "" });
  } else for (const w of (C.roads || []).filter(covCounts)) out.push({ name: covStreetName(w), ref: w.r || "", cat: isStateRoute(w) ? "state" : "local", lf: null, src: "OpenStreetMap", own: false, p: w.p });
  return out;
}
// Keep only the parts of a line inside the boundary (whole line for roads PennDOT lists under this municipality).
function planClip(w, bnd) {
  if (w.own) return [w.p];
  const runs = []; let cur = null;
  for (let i = 1; i < w.p.length; i++) { const a = w.p[i - 1], b = w.p[i], ok = inBoundary([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], bnd);
    if (ok) { if (!cur) runs.push(cur = [a]); cur.push(b); } else cur = null; }
  return runs;
}
// Only public roads split a street into segments; driveways and private lanes do not.
const PLAN_CUT = { local: 1, state: 1, nolf: 1 };
function planSegments(C) {
  const bnd = C.boundary, bx = bndBox(bnd), P = plProj((bx.s + bx.n) / 2);
  // Pieces grouped by street, then chained end to end.
  const groups = new Map();
  for (const w of planRaw(C)) for (const run of planClip(w, bnd)) {
    if (run.length < 2) continue; const key = `${w.cat}|${w.name}|${w.ref}${w.uid ? "|" + w.uid : ""}`;
    let g = groups.get(key); if (!g) groups.set(key, g = { key, name: w.name, ref: w.ref, cat: w.cat, lf: w.lf, src: w.src, pieces: [] });
    if (w.lf) g.lf = true; g.pieces.push(run.map(p => ({ ll: p, xy: P.f(p[0], p[1]) })));
  }
  const chains = [];
  for (const g of groups.values()) {
    const left = g.pieces.slice(), near = (a, b) => Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) < 12;
    while (left.length) {
      let c = left.shift(), grew = true;
      while (grew) { grew = false;
        for (let i = 0; i < left.length; i++) { const q = left[i], h = c[0], t = c[c.length - 1], qh = q[0], qt = q[q.length - 1];
          if (near(t, qh)) c = c.concat(q.slice(1)); else if (near(t, qt)) c = c.concat(q.slice().reverse().slice(1));
          else if (near(h, qt)) c = q.concat(c.slice(1)); else if (near(h, qh)) c = q.slice().reverse().concat(c.slice(1)); else continue;
          left.splice(i, 1); grew = true; break; } }
      const a = c[0].xy, b = c[c.length - 1].xy; if (Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? b[0] < a[0] : b[1] < a[1]) c.reverse();
      const cum = [0]; for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Math.hypot(c[i].xy[0] - c[i - 1].xy[0], c[i].xy[1] - c[i - 1].xy[1]));
      if (cum[cum.length - 1] >= 15) chains.push({ g, pts: c, cum, L: cum[cum.length - 1], ci: 0 });
    }
  }
  // Edge grid for intersections.
  const CELL = 80, grid = new Map(), edges = [];
  chains.forEach((ch, k) => { for (let i = 1; i < ch.pts.length; i++) { const a = ch.pts[i - 1].xy, b = ch.pts[i].xy, e = { k, i, a, b }; const ei = edges.push(e) - 1;
    for (let x = Math.floor(Math.min(a[0], b[0]) / CELL); x <= Math.floor(Math.max(a[0], b[0]) / CELL); x++) for (let y = Math.floor(Math.min(a[1], b[1]) / CELL); y <= Math.floor(Math.max(a[1], b[1]) / CELL); y++) { const kk = x + "," + y; let l = grid.get(kk); if (!l) grid.set(kk, l = []); l.push(ei); } } });
  const rings = bnd.flatMap(poly => poly).map(r => r.map(p => P.f(p[0], p[1])));
  const toLine = xy => { let m = Infinity; for (const r of rings) for (let i = 1; i < r.length; i++) m = Math.min(m, plSegD(xy, r[i - 1], r[i])[0]); return m; };
  const endName = (ch, xy) => toLine(xy) < 45 ? "municipal line" : null;
  const segs = [];
  for (const [k, ch] of chains.entries()) {
    const cuts = [];
    for (let i = 1; i < ch.pts.length; i++) {
      const a = ch.pts[i - 1].xy, b = ch.pts[i].xy, seen = new Set(), len = ch.cum[i] - ch.cum[i - 1];
      for (let x = Math.floor(Math.min(a[0], b[0]) / CELL) - 0; x <= Math.floor(Math.max(a[0], b[0]) / CELL); x++) for (let y = Math.floor(Math.min(a[1], b[1]) / CELL); y <= Math.floor(Math.max(a[1], b[1]) / CELL); y++)
        for (const ei of grid.get(x + "," + y) || []) { if (seen.has(ei)) continue; seen.add(ei); const f = edges[ei]; if (f.k === k || chains[f.k].g === ch.g || !PLAN_CUT[chains[f.k].g.cat]) continue;
          const o = chains[f.k], nm = o.g.name; let t = plCross(a, b, f.a, f.b);
          if (t == null) for (const v of [[f.a, f.i === 1], [f.b, f.i === o.pts.length - 1]]) { if (!v[1]) continue; const [d, tt] = plSegD(v[0], a, b); if (d < 12) { t = tt; break; } }
          if (t == null && i === 1 && plSegD(a, f.a, f.b)[0] < 12) t = 0;
          if (t == null && i === ch.pts.length - 1 && plSegD(b, f.a, f.b)[0] < 12) t = 1;
          if (t != null) cuts.push({ pos: ch.cum[i - 1] + t * len, name: nm }); }
    }
    cuts.sort((p, q) => p.pos - q.pos);
    const uq = []; for (const c of cuts) { const l = uq[uq.length - 1]; if (l && c.pos - l.pos < 25) { if (!l.names.includes(c.name)) l.names.push(c.name); } else uq.push({ pos: c.pos, names: [c.name] }); }
    const nameOf = c => plAbbr(c.names[0]);
    let startN = endName(ch, ch.pts[0].xy), endN = endName(ch, ch.pts[ch.pts.length - 1].xy);
    const inner = uq.filter(c => { if (c.pos < 25) { startN = startN || nameOf(c); return false; } if (ch.L - c.pos < 25) { endN = endN || nameOf(c); return false; } return true; });
    startN = startN || "end of road"; endN = endN || "end of road";
    const parts = []; let s0 = 0, from = startN;
    for (const c of inner) if (c.pos - s0 >= PLAN_MIN_M && ch.L - c.pos >= PLAN_MIN_M * 0.6) { parts.push([s0, c.pos, from, nameOf(c)]); s0 = c.pos; from = nameOf(c); }
    parts.push([s0, ch.L, from, endN]);
    for (const [a, b, f, t] of parts) {
      const xy = [], at = d => { let i = 1; while (i < ch.cum.length - 1 && ch.cum[i] < d) i++; const fr = (d - ch.cum[i - 1]) / ((ch.cum[i] - ch.cum[i - 1]) || 1), p = ch.pts[i - 1].xy, q = ch.pts[i].xy; return [p[0] + (q[0] - p[0]) * fr, p[1] + (q[1] - p[1]) * fr]; };
      xy.push(at(a)); for (let i = 1; i < ch.pts.length - 1; i++) if (ch.cum[i] > a && ch.cum[i] < b) xy.push(ch.pts[i].xy); xy.push(at(b));
      const keep = plSimplify(xy, 3), geo = keep.map(i => { const ll = P.inv(xy[i][0], xy[i][1]); return [Math.round(ll[0] * 1e6) / 1e6, Math.round(ll[1] * 1e6) / 1e6]; });
      segs.push({ g: ch.g, k, a, geo, m: b - a, from: f, to: t });
    }
  }
  // Stable IDs: route number or street name, then the piece number from west to east (or south to north).
  const used = new Map(), byKey = new Map(); for (const s of segs) { let l = byKey.get(s.g.key); if (!l) byKey.set(s.g.key, l = []); l.push(s); }
  const keys = [...byKey.keys()].sort(), out = [];
  for (const key of keys) {
    const list = byKey.get(key), g = list[0].g;
    const rs = g.ref ? g.ref.replace(/\s+/g, "").replace(/^T-/, "T") : "";
    let base = rs || plSlug(g.name); if (used.has(base)) base = rs ? `${rs}-${plSlug(g.name)}` : base; if (used.has(base) && g.cat !== "local") base += g.cat === "state" ? "-SR" : g.cat === "private" ? "-PVT" : g.cat === "nolf" ? "-NLF" : "-OSM";
    let b2 = base, n2 = 2; while (used.has(b2)) b2 = `${base}-${n2++}`; used.set(b2, 1);
    const chainsIn = [...new Set(list.map(s => s.k))].sort((p, q) => chains[p].pts[0].xy[0] - chains[q].pts[0].xy[0]);
    list.sort((p, q) => chainsIn.indexOf(p.k) - chainsIn.indexOf(q.k) || p.a - q.a).forEach((s, i) => {
      out.push({ id: `${b2}-${String(i + 1).padStart(2, "0")}`, road: g.name, ref: g.ref, cat: g.cat, lf: g.cat === "local" || g.cat === "private" || g.cat === "nolf" ? (g.src === "PennDOT" ? !!g.lf : null) : null, src: g.src,
        limits: `${s.from} to ${s.to}`, miles: Math.round(s.m / 1609.344 * 100) / 100, geo: s.geo, key, on: g.cat === "local" });
    });
  }
  return out;
}

/* ---------- 2. drive days ---------- */
function planA() { return { ...PLAN_A, ...(S.route?.a || {}) }; }
function planStart() {
  const R = S.route; if (R?.start) return R.start;
  const hall = S.coverage?.hall; if (hall) return { lat: hall.lat, lon: hall.lon, label: hall.name || "Municipal building", src: "hall" };
  const bnd = areaBoundary() || S.coverage?.boundary; if (!bnd) return null;
  const segs = (R?.segs || []).filter(x => x.on), pts = segs.flatMap(x => x.geo);
  if (pts.length) { // the road point nearest the middle of the selected streets
    const c = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]; let best = pts[0], bd = Infinity;
    for (const p of pts) { const d = (p[0] - c[0]) ** 2 + ((p[1] - c[1]) * Math.cos(c[0] * Math.PI / 180)) ** 2; if (d < bd) { bd = d; best = p; } }
    return { lat: best[0], lon: best[1], label: "Center of the municipality", src: "center" };
  }
  const bx = bndBox(bnd); return { lat: (bx.s + bx.n) / 2, lon: (bx.w + bx.e) / 2, label: "Center of the municipality", src: "center" };
}
function planItems() {
  const R = S.route, st = planStart(); if (!R || !st) return null;
  const P = plProj(st.lat), o = P.f(st.lat, st.lon);
  const items = R.segs.filter(x => x.on).map(x => { const a = P.f(x.geo[0][0], x.geo[0][1]), b = P.f(x.geo[x.geo.length - 1][0], x.geo[x.geo.length - 1][1]);
    let mx = 0, my = 0; x.geo.forEach(p => { const q = P.f(p[0], p[1]); mx += q[0]; my += q[1]; }); return { x, a, b, c: [mx / x.geo.length, my / x.geo.length], w: x.miles + 0.05 }; });
  return { items, o };
}
// Driving order for one day: nearest street end next, starting and ending at the start point.
function planTour(list, o) {
  const left = list.slice(), order = []; let pos = o, dead = 0;
  while (left.length) { let bi = 0, bd = Infinity, rev = false;
    left.forEach((it, i) => { const da = Math.hypot(it.a[0] - pos[0], it.a[1] - pos[1]), db = Math.hypot(it.b[0] - pos[0], it.b[1] - pos[1]); if (da < bd) { bd = da; bi = i; rev = false; } if (db < bd) { bd = db; bi = i; rev = true; } });
    const it = left.splice(bi, 1)[0]; dead += bd; order.push({ it, rev }); pos = rev ? it.a : it.b; }
  dead += Math.hypot(pos[0] - o[0], pos[1] - o[1]);
  return { order, dead: dead / 1609.344 };
}
function planDayStats(list, o, A) {
  const t = planTour(list, o), miles = list.reduce((s, it) => s + it.x.miles, 0), travel = t.dead * A.factor;
  const hours = (miles + travel) / A.mph + list.length * A.turnMin / 60 + (list.length ? A.setupMin / 60 : 0);
  return { order: t.order.map(z => z.it.x.id), miles, travel, hours, cnt: list.length };
}
// Compact zones of about equal size: start from wedges around the start point, then a few rounds of
// balanced nearest-center assignment. Streets the user moved by hand stay on their day.
function planCluster(items, k, o, fixed) {
  if (k <= 1) return items.map(() => 1);
  const tot = items.reduce((s, it) => s + it.w, 0), ang = it => Math.atan2(it.c[1] - o[1], it.c[0] - o[0]);
  const srt = items.map((it, i) => i).sort((p, q) => ang(items[p]) - ang(items[q]));
  // rotate the wedge start to the widest angular gap so a zone doesn't wrap around
  let gapI = 0, gap = -1; for (let j = 0; j < srt.length; j++) { const a1 = ang(items[srt[j]]), a2 = j + 1 < srt.length ? ang(items[srt[j + 1]]) : ang(items[srt[0]]) + 2 * Math.PI; if (a2 - a1 > gap) { gap = a2 - a1; gapI = j + 1; } }
  const rot = srt.slice(gapI).concat(srt.slice(0, gapI)), as = new Array(items.length); let acc = 0;
  rot.forEach(i => { as[i] = Math.min(k, 1 + Math.floor(acc / tot * k)); acc += items[i].w; });
  const cap = tot / k * 1.1;
  for (let round = 0; round < 12; round++) {
    const cen = Array.from({ length: k }, () => [0, 0, 0]);
    items.forEach((it, i) => { const c = cen[as[i] - 1]; c[0] += it.c[0] * it.w; c[1] += it.c[1] * it.w; c[2] += it.w; });
    const C = cen.map(c => c[2] ? [c[0] / c[2], c[1] / c[2]] : [o[0], o[1]]);
    const load = new Array(k).fill(0), next = new Array(items.length), d = (it, j) => Math.hypot(it.c[0] - C[j][0], it.c[1] - C[j][1]);
    items.forEach((it, i) => { const f = fixed[it.x.id]; if (f && f <= k) { next[i] = f; load[f - 1] += it.w; } });
    const free = items.map((it, i) => i).filter(i => next[i] == null).map(i => { const ds = C.map((_, j) => d(items[i], j)).sort((p, q) => p - q); return { i, regret: (ds[1] ?? ds[0]) - ds[0] }; }).sort((p, q) => q.regret - p.regret);
    for (const { i } of free) { const it = items[i], ord = C.map((_, j) => j).sort((p, q) => d(it, p) - d(it, q)); let j = ord.find(j => load[j] + it.w <= cap); if (j == null) j = ord[0]; next[i] = j + 1; load[j] += it.w; }
    let same = true; for (let i = 0; i < items.length; i++) if (next[i] !== as[i]) { same = false; as[i] = next[i]; }
    if (same) break;
  }
  return as;
}
function planDays() {
  const R = S.route, pi = planItems(); if (!R || !pi || !pi.items.length) return null;
  const A = planA(), fixed = R.fixed || {}, { items, o } = pi;
  const run = k => { const as = planCluster(items, k, o, fixed), days = Array.from({ length: k }, () => []); items.forEach((it, i) => days[as[i] - 1].push(it)); return days.map(l => planDayStats(l, o, A)); };
  let days, k;
  if (R.mode === "days") { k = Math.max(1, Math.min(60, Math.round(+R.days || 1))); days = run(k); }
  else {
    const one = planDayStats(items, o, A); k = Math.max(1, Math.ceil(one.hours / A.hours));
    for (; k <= 60; k++) { days = run(k); if (Math.max(...days.map(d => d.hours)) <= A.hours || k >= items.length) break; }
  }
  // Number the days from nearest to farthest from the start point.
  const P = plProj(planStart().lat), cen = days.map(d => { const its = d.order.map(id => items.find(it => it.x.id === id)); const c = its.reduce((a, it) => [a[0] + it.c[0], a[1] + it.c[1]], [0, 0]); return its.length ? Math.hypot(c[0] / its.length - o[0], c[1] / its.length - o[1]) : 1e12; });
  const idx = days.map((_, i) => i).sort((p, q) => cen[p] - cen[q]);
  // Keep the user's moved streets on the day number they picked.
  const out = (Object.keys(fixed).length ? days.map((_, i) => i) : idx).map((i, n) => ({ n: n + 1, ...days[i] }));
  const day = {}; out.forEach(d => d.order.forEach(id => day[id] = d.n));
  return { days: out.filter(d => d.n), day, k: out.length, A, start: planStart(), items };
}
function planDaysCached() {
  const R = S.route; if (!R) return null;
  const key = JSON.stringify([R.built, R.mode, R.days, R.a, R.fixed, R.start, R.segs.filter(x => x.on).map(x => x.id).join(",")]);
  if (PLAN.dk === key) return PLAN.dv;
  PLAN.dk = key; PLAN.dv = planDays(); return PLAN.dv;
}

/* ---------- the project's street list follows the plan ---------- */
function segHasWork(s) { return !!(s.r?.final || s.video || s.notes || s.nr || s.prev); }
function planSeg(x) { return { id: "p" + x.id.replace(/[^a-z0-9]/gi, ""), pid: x.id, code: x.id, road: x.road, limits: x.limits, ref: x.ref || "", lf: x.lf, src: x.src, video: "", vtime: "", distress: "", notes: "", nr: false, miles: x.miles, surface: "asphalt", cls: x.cat === "state" ? "State" : "Local", importance: 1, r: null, photos: [] }; }
// Streets the project already had (typed in, from Excel or from earlier drives) stay as they are; planned segments for those streets are not added twice.
function planOwn() { return new Set(S.segments.filter(s => !s.pid).map(s => normRoad(s.road)).filter(Boolean)); }
function planSync() {
  const R = S.route; if (!R) return;
  const on = new Set(R.segs.filter(x => x.on).map(x => x.id)), own = planOwn();
  S.segments = S.segments.filter(s => !s.pid || on.has(s.pid) || segHasWork(s));
  const have = new Set(S.segments.filter(s => s.pid).map(s => s.pid));
  for (const x of R.segs) if (x.on && !have.has(x.id) && !own.has(normRoad(x.road))) S.segments.push(planSeg(x));
  planShare();
}
// The phone capture page on this device reads the plan from here. A plan file does the same for another phone.
function planFile() {
  const R = S.route, D = planDaysCached(); if (!R) return null;
  const segs = R.segs.map(x => ({ id: x.id, code: x.id, road: x.road, limits: x.limits, ref: x.ref || "", miles: x.miles, on: !!x.on, day: D?.day[x.id] || 0, geo: x.geo }));
  return { type: "road-rater-plan", v: 1, municipality: S.project.municipality, made: new Date().toISOString(), start: D?.start || planStart(),
    days: D ? D.days.map(d => ({ n: d.n, color: dayCol(d.n), miles: Math.round(d.miles * 100) / 100, hours: Math.round(d.hours * 10) / 10, ids: d.order })) : [], segs };
}
function planShare() { try { const f = planFile(); if (f) self["local" + "Storage"].setItem("rrplan", JSON.stringify(f)); } catch (e) { console.warn("plan not shared", e); } }

/* ---------- getting the roads ---------- */
async function planGetRoads() {
  if (!S.area?.boundary?.length) { go("muni"); return; }
  PLAN.busy = true; PLAN.msg = null; rRoute();
  if (!S.coverage) await covLoadRoads({ ...S.area, kind: "boundary" });
  PLAN.busy = false;
  if (!S.coverage) { PLAN.msg = { t: "err", text: COV.msg?.text || "Couldn't get the road list. Try again in a few minutes." }; rRoute(); return; }
  planBuild();
}
function planBuild() {
  const C = S.coverage; if (!C) return;
  const prev = S.route, segs = planSegments(C);
  if (prev?.segs?.length) {
    const was = new Map(prev.segs.map(x => [x.id, x])), ids = new Set(segs.map(x => x.id));
    segs.forEach(x => { const o = was.get(x.id); if (!o) return; x.on = o.on; if (o.added && o.on) x.added = true; });
    // roads added by hand, and picked roads that are no longer in the road data, stay in the plan
    prev.segs.filter(x => planIsAdded(x) && !ids.has(x.id)).forEach(x => segs.push(x));
  }
  S.route = { v: 2, built: new Date().toISOString(), fetched: C.fetched, source: String(covAttr(C) || "").replace(/^Road data:\s*/i, ""), segs, start: prev?.start || null, mode: prev?.mode || "auto", days: prev?.days || 3, a: prev?.a || {}, fixed: {}, price: prev?.price ?? "", rateHrs: prev?.rateHrs ?? "" };
  planTidy(S.route); PLAN.fit = true; PLAN.mIx = null; planSync(); persist(); rRoute();
  toast(planLFMode(S.route) ? `${segs.filter(x => x.on && x.cat === "local").length} Liquid Fuels road segments ready to plan` : `${segs.filter(x => x.on).length} local street segments ready to plan`);
}

/* ---------- numbers for the proposal ---------- */
function planNumbers() {
  const R = S.route; if (!R) return null; const D = planDaysCached();
  const sum = f => Math.round(R.segs.filter(f).reduce((a, x) => a + x.miles, 0) * 100) / 100;
  const on = R.segs.filter(x => x.on), miles = sum(x => x.on);
  const price = R.price === "" || R.price == null ? null : Number(R.price), rateHrs = R.rateHrs === "" || R.rateHrs == null ? null : Number(R.rateHrs);
  const own = planOwn(), dup = on.filter(x => own.has(normRoad(x.road))).length;
  return { dup, segs: on.length, miles, local: sum(x => x.on && x.cat !== "state"), localAll: sum(x => x.cat === "local"), stateOut: sum(x => x.cat === "state" && !x.on), stateIn: sum(x => x.cat === "state" && x.on),
    lf: sum(x => x.on && x.lf), added: sum(x => x.on && planIsAdded(x)), addedN: on.filter(planIsAdded).length, lfm: planLFMode(R), other: sum(x => (x.cat === "private" || x.cat === "osm" || x.cat === "nolf") && !x.on), days: D ? D.days.length : 0, field: D ? Math.round(D.days.reduce((a, d) => a + d.hours, 0) * 10) / 10 : 0,
    rateHrs: Number.isFinite(rateHrs) && rateHrs > 0 ? rateHrs : null, price: Number.isFinite(price) && price > 0 ? price : null, fee: Number.isFinite(price) && price > 0 ? Math.round(price * miles) : null, D };
}
// The road-mile lines of the proposal numbers, the same in the step, the project plan PDF and Excel.
function planNumRows(N) {
  return N.lfm ? [["Liquid Fuels miles to rate", N.lf], ["Roads added (miles)", N.added], ["Total miles to rate", N.miles], ["State road miles left out", N.stateOut]]
    : [["Local road miles", N.local], ["State road miles left out", N.stateOut], ...(N.stateIn ? [["State road miles included", N.stateIn]] : []), ["Liquid Fuels miles", N.lf]];
}
const fmtH = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };
const planMoney = n => "$" + Math.round(n).toLocaleString("en-US");

/* ---------- the step ---------- */
function rRoute() {
  const el = $("#tab-plan"); if (!el) return;
  // keep each road list where it was when the step redraws (ticking a road redraws it)
  const keepTop = {}; el.querySelectorAll("details.pl-cat[data-cat] .pl-roads").forEach(d => { keepTop[d.closest("details").dataset.cat] = d.scrollTop; });
  const fo = document.activeElement, keepFocus = fo && el.contains(fo) && fo.dataset && fo.dataset.road;
  rRouteDraw(el);
  el.querySelectorAll("details.pl-cat[data-cat] .pl-roads").forEach(d => { const t = keepTop[d.closest("details").dataset.cat]; if (t) d.scrollTop = t; });
  if (keepFocus) { const i = [...el.querySelectorAll("input[data-road]")].find(x => x.dataset.road === keepFocus); if (i) i.focus({ preventScroll: true }); }
}
function rRouteDraw(el) {
  const R = S.route, area = S.area?.boundary?.length;
  const head = stepHead("plan", "Plan the drives", R ? "Untick any roads you won't rate, check the drive days, then print the day sheets and send the plan to the phone." : "Get the road list for the municipality. The app splits it into street segments and groups them into drive days. This step is optional.");
  if (!area) { el.innerHTML = `${head}${emptyCard("Find the municipality first", "The plan is built from the roads inside the municipal boundary. Find it on the map in step 1, then come back.", [["muni", "Go to step 1", "teal"]])}<p class="small muted">Already have a street list? You can skip planning and add drives in the next step.</p>${stepFoot("plan")}`; return; }
  if (!R) {
    el.innerHTML = `${head}<div class="card plan-start"><h3>Build the street list from the road data</h3>
      <p>${isPA() ? "In Pennsylvania the list comes from PennDOT records: municipal roads with their township route number and Liquid Fuels status, and state roads. OpenStreetMap is used as a cross-check." : "The list comes from OpenStreetMap."} Long roads are split at intersections into segments of at least about 0.15 miles.</p>
      ${S.segments.length ? `<p class="small">Your project already has ${plural(S.segments.length, "street")}. They stay as they are. Planned segments are added only for streets that are not on your list yet.</p>` : ""}
      ${PLAN.msg ? `<div class="note cov-err" role="alert">${esc(PLAN.msg.text)}</div>` : ""}
      <button type="button" class="btn teal big" id="plGet" ${PLAN.busy || COV.busy ? "disabled" : ""}>${PLAN.busy || COV.busy ? `Getting the roads <span class="spin" aria-hidden="true"></span>` : S.coverage ? "Build the street list" : "Get the road list"}</button>
      ${PLAN.busy ? `<p class="small muted">This can take up to a minute.</p>` : ""}</div>${stepFoot("plan")}`;
    $("#plGet").onclick = () => S.coverage ? planBuild() : planGetRoads();
    return;
  }
  const N = planNumbers(), D = N.D, A = planA(), st = D?.start || planStart();
  const lfm = N.lfm, groups = {}; R.segs.forEach(x => { const g = groups[planIsAdded(x) ? "added" : x.cat] ||= new Map(); let r = g.get(x.key); if (!r) g.set(x.key, r = { key: x.key, road: x.road, ref: x.ref, lf: x.lf, cat: x.cat, segs: [] }); r.segs.push(x); });
  const roadRow = (r, added) => { const on = r.segs.filter(x => x.on).length, miles = r.segs.reduce((a, x) => a + x.miles, 0);
    if (added) return `<div class="pl-road pl-added"><label class="pl-rl"><input type="checkbox" data-road="${esc(r.key)}" ${on === r.segs.length ? "checked" : ""} ${on && on < r.segs.length ? 'data-mixed="1"' : ""}><span class="pl-rn"><b>${esc(r.road)}</b><span class="cs-t">${r.ref ? `<span class="rtag ${r.cat === "state" ? "st" : ""}">${esc(r.ref)}</span>` : ""}<span class="rtag">${esc(planTag(r.segs[0]))}</span>${r.segs.length > 1 ? `<span class="rtag">${r.segs.length} segments</span>` : ""}</span></span><span class="pl-mi">${mi(miles)}</span></label><button type="button" class="linkbtn pl-rm" data-rm="${esc(r.key)}" aria-label="Remove ${esc(r.road)}">Remove</button></div>`;
    return `<label class="pl-road"><input type="checkbox" data-road="${esc(r.key)}" ${on === r.segs.length ? "checked" : ""} ${on && on < r.segs.length ? 'data-mixed="1"' : ""}><span class="pl-rn"><b>${esc(r.road)}</b><span class="cs-t">${r.ref ? `<span class="rtag ${r.cat === "state" ? "st" : ""}">${esc(r.ref)}</span>` : ""}${r.lf ? `<span class="rtag lf">Liquid Fuels</span>` : ""}${r.segs.length > 1 ? `<span class="rtag">${r.segs.length} segments</span>` : ""}</span></span><span class="pl-mi">${mi(miles)}</span></label>`; };
  const catBox = cat => { const g = groups[cat]; if (!g) return cat === "added" && lfm ? `<div class="pl-cat pl-empty small muted">Roads you added show here.</div>` : ""; const rows = [...g.values()].sort((p, q) => p.road.localeCompare(q.road)), on = rows.reduce((a, r) => a + r.segs.filter(x => x.on).length, 0), tot = rows.reduce((a, r) => a + r.segs.length, 0), miles = rows.reduce((a, r) => a + r.segs.reduce((b, x) => b + x.miles, 0), 0);
    if (cat === "added") return `<details class="pl-cat" ${PLAN.cat.added ? "open" : ""} data-cat="added"><summary><b>Roads you added</b> <span class="muted">${on} of ${tot} segments, ${mi(miles)} mi</span></summary>
      <div class="pl-roads">${rows.map(r => roadRow(r, true)).join("")}</div></details>`;
    const hint = { local: lfm ? "PennDOT's Liquid Fuels list for this municipality. All are ticked. Untick any road you won't rate." : "Ticked by default.", state: "PennDOT maintains these. Unticked by default.", private: "In PennDOT records with no owner and no route number. Unticked by default.", osm: "On OpenStreetMap but not in PennDOT records. Unticked by default." }[cat];
    return `<details class="pl-cat" ${PLAN.cat[cat] ? "open" : ""} data-cat="${cat}"><summary><b>${cat === "local" && lfm ? "Liquid Fuels roads (PennDOT)" : PLAN_CAT[cat]}</b> <span class="muted">${on} of ${tot} segments, ${mi(miles)} mi</span></summary>
      <div class="pl-cat-a small muted">${hint} <button type="button" class="linkbtn" data-all="${cat}">Tick all</button> <button type="button" class="linkbtn" data-none="${cat}">Untick all</button></div>
      <div class="pl-roads">${rows.map(r => roadRow(r, false)).join("")}</div></details>`; };
  const segName = id => R.segs.find(x => x.id === id);
  const dayCard = d => { const open = PLAN.openDay[d.n];
    return `<div class="pl-day" style="--dc:${dayCol(d.n)}"><button type="button" class="pl-dh" data-day="${d.n}" aria-expanded="${open ? "true" : "false"}"><span class="pl-sw"></span><b>Day ${d.n}</b><span>${mi(d.miles)} mi · about ${fmtH(d.hours)} · ${plural(d.n2 ?? d.order.length, "segment")}</span><span class="pl-chev" aria-hidden="true">${open ? "&#9652;" : "&#9662;"}</span></button>
      ${open ? `<ol class="pl-dl">${d.order.map(id => { const x = segName(id); return `<li><span class="pl-dn"><b>${esc(x.road)}</b><span class="small muted">${esc(x.limits)} · ${mi(x.miles)} mi</span></span><label class="pl-mv"><span class="sr">Move ${esc(x.road)} to</span><select data-move="${esc(id)}">${D.days.map(o => `<option value="${o.n}" ${o.n === d.n ? "selected" : ""}>Day ${o.n}</option>`).join("")}</select></label></li>`; }).join("")}</ol>` : ""}</div>`; };
  const gUrl = st ? `https://www.google.com/maps/dir/?api=1&destination=${st.lat},${st.lon}` : "", aUrl = st ? `https://maps.apple.com/?daddr=${st.lat},${st.lon}&dirflg=d` : "";
  el.innerHTML = `${head}${noticeHTML()}
  <div class="split plan-split">
    <div class="stack">
      <div class="card"><h3>Roads to rate</h3>
        ${isPA() && !lfm ? `<div class="note cov-err" role="alert" style="margin-bottom:10px"><b>PennDOT's Liquid Fuels list could not be loaded.</b> This list comes from OpenStreetMap for now, so it may include roads the municipality doesn't own. <button type="button" class="btn sec sm" id="plRetryPD">Try PennDOT again</button></div>` : ""}
        ${lfm ? `<div class="statrow"><div><b>${mi(N.lf)}</b><span>Liquid Fuels miles</span></div><div><b>${mi(N.added)}</b><span>miles you added</span></div><div><b>${N.segs}</b><span>segments</span></div></div>`
          : `<div class="statrow"><div><b>${mi(N.miles)}</b><span>miles to rate</span></div><div><b>${N.segs}</b><span>segments</span></div><div><b>${mi(N.lf)}</b><span>Liquid Fuels miles</span></div></div>`}
        ${N.dup ? `<p class="small note" style="margin:8px 0">${plural(N.dup, "ticked segment")} ${N.dup === 1 ? "is" : "are"} on streets your project already had, so ${N.dup === 1 ? "it was" : "they were"} not added to the rating list again. The drive days still include ${N.dup === 1 ? "it" : "them"}.</p>` : ""}<p class="small muted" style="margin:8px 0">${lfm ? `${mi(N.miles)} mi to rate in total. ` : ""}${N.stateOut ? `${mi(N.stateOut)} mi of state roads left out. ` : ""}${N.other ? `${mi(N.other)} mi of ${lfm ? "other roads not on the Liquid Fuels list" : "private or unconfirmed roads"} left out. ` : ""}Road data: ${esc(R.source)}.</p>
        ${(lfm ? ["local", "added"] : ["local", "state", "private", "osm", "added"]).map(catBox).join("")}
        ${planAddHTML(R, lfm)}
        <button type="button" class="linkbtn" id="plRebuild" style="margin-top:8px">Rebuild from the latest road data</button>
      </div>
      <div class="card"><h3>Drive days</h3>
        <div class="seg3 pl-mode" role="group" aria-label="How to set the number of days"><button type="button" data-mode="auto" class="${R.mode !== "days" ? "on" : ""}" aria-pressed="${R.mode !== "days"}">Suggest the days</button><button type="button" data-mode="days" class="${R.mode === "days" ? "on" : ""}" aria-pressed="${R.mode === "days"}">I pick the number</button></div>
        ${R.mode === "days" ? `<label class="f pl-nd">Number of drive days<input type="number" id="plDays" min="1" max="60" step="1" inputmode="numeric" value="${esc(R.days)}"></label>` : `<p class="small" style="margin:8px 0 0">About ${A.hours} hours a day at ${A.mph} mph, plus ${A.turnMin} min per segment for turns. ${D ? `That makes <b>${plural(D.days.length, "day")}</b>.` : ""}</p>`}
        <details class="pl-assume"><summary>Assumptions</summary>
          <div class="grid2 tight">
            <label class="f">Rating speed (mph)<input type="number" data-a="mph" min="5" max="40" step="1" value="${A.mph}"></label>
            <label class="f">Hours of driving a day<input type="number" data-a="hours" min="1" max="12" step="0.5" value="${A.hours}"></label>
            <label class="f">Minutes per segment for turns and marking<input type="number" data-a="turnMin" min="0" max="10" step="0.5" value="${A.turnMin}"></label>
            <label class="f">Minutes a day to set up and for breaks<input type="number" data-a="setupMin" min="0" max="180" step="5" value="${A.setupMin}"></label>
            <label class="f">Road distance between streets, times straight line<input type="number" data-a="factor" min="1" max="3" step="0.1" value="${A.factor}"></label>
          </div>
          <p class="small muted">Hours a day = (miles rated + miles between streets) / speed + minutes per segment + set up time.</p></details>
        <div class="pl-start"><div><b>Start and finish:</b> ${st ? esc(st.label) : "Not set"}<div class="small muted">${st?.src === "hall" ? "From OpenStreetMap." : st?.src === "map" ? "Set on the map." : "No municipal building was found on the map, so the center is used."}</div></div>
          <div class="row"><button type="button" class="btn sec sm" id="plPick">${PLAN.pickStart ? "Tap the map now" : "Set on the map"}</button>${st ? `<a class="btn sec sm" href="${gUrl}" target="_blank" rel="noopener">Open in Google Maps</a><a class="btn sec sm" href="${aUrl}" target="_blank" rel="noopener">Open in Apple Maps</a>` : ""}</div></div>
        ${D ? `<div class="pl-days">${D.days.map(dayCard).join("")}</div>${Object.keys(R.fixed || {}).length ? `<p class="small muted">${plural(Object.keys(R.fixed).length, "segment")} moved by hand. <button type="button" class="linkbtn" id="plUnfix">Undo the moves</button></p>` : ""}` : `<p class="small muted">Tick at least one road to plan the days.</p>`}
        <div class="row" style="margin-top:12px"><button type="button" class="btn big" id="plSheets" ${D ? "" : "disabled"}>Day sheets (PDF)</button><button type="button" class="btn sec big" id="plPhone" ${D ? "" : "disabled"}>Plan file for the phone</button></div>
        <p class="small muted" style="margin:6px 0 0">On this device the phone capture page already has the plan. For another phone, send it the plan file and load it there.</p>
      </div>
      <div class="card"><h3>Proposal numbers</h3>
        <table class="pl-num"><tbody>
          ${planNumRows(N).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${mi(v)}</td></tr>`).join("")}
          <tr><th>Drive days</th><td>${N.days}</td></tr>
          <tr><th>Estimated field hours</th><td>${N.field}</td></tr>
        </tbody></table>
        <div class="grid2 tight"><label class="f">Rating hours <span class="opt">(optional)</span><input type="number" id="plRateHrs" min="0" step="0.5" value="${esc(R.rateHrs ?? "")}" placeholder="e.g. 20"></label>
          <label class="f">Price per mile <span class="opt">(optional)</span><input type="number" id="plPrice" min="0" step="1" value="${esc(R.price ?? "")}" placeholder="Leave blank"></label></div>
        <p class="small" id="plFee">${N.fee != null ? `Estimated fee: <b>${planMoney(N.fee)}</b> (${mi(N.miles)} mi at ${planMoney(N.price)} a mile)` : "Enter a price per mile to see an estimated fee. No price is assumed."}</p>
        <div class="row"><button type="button" class="btn sec" id="plPlanPdf" ${D ? "" : "disabled"}>Project plan for the governing body (PDF)</button></div>
      </div>
    </div>
    <div class="stack"><div class="card pl-mapcard">${PLAN.draw ? `<div class="pl-drawbar" role="status"><div><b>Drawing ${esc(PLAN.draw.name)}</b><span class="small" id="plDrawInfo">${planDrawInfo()}</span></div>
        <div class="row"><button type="button" class="btn sec sm" id="plDrawUndo" ${PLAN.draw.pts.length ? "" : "disabled"}>Undo last point</button><button type="button" class="btn teal sm" id="plDrawDone" ${PLAN.draw.pts.length > 1 ? "" : "disabled"}>Done</button><button type="button" class="linkbtn" id="plDrawCancel">Cancel</button></div></div>` : ""}<div id="planMap" class="plan-map" role="region" aria-label="Map of the drive days"></div>
      <div class="small muted pl-legend">${D ? D.days.map(d => `<span><i style="background:${dayCol(d.n)}"></i>Day ${d.n}</span>`).join("") : ""}<span><i class="off"></i>Not rated</span>${lfm ? `<span><i class="faint"></i>Not on the Liquid Fuels list</span>` : ""}<span><i class="st"></i>Start</span></div></div></div>
  </div>
  ${stepFoot("plan")}`;
  planBind(); planMap();
}
function planTag(x) { return x.cat === "hand" ? "Added by hand" : x.cat === "state" ? "State" : x.cat === "nolf" ? "Not on Liquid Fuels list" : x.cat === "private" ? "Private or unowned" : x.cat === "osm" ? "OpenStreetMap only" : "Local"; }
// Roads in the data that are not on the Liquid Fuels list, one row per road.
function planCandidates(R) {
  const g = new Map(); R.segs.forEach(x => { if (x.cat === "local" || planIsAdded(x)) return; let r = g.get(x.key); if (!r) g.set(x.key, r = { key: x.key, road: x.road, ref: x.ref, cat: x.cat, miles: 0, n: 0 }); r.miles += x.miles; r.n++; });
  return [...g.values()].sort((p, q) => p.road.localeCompare(q.road) || q.miles - p.miles);
}
function planAddHTML(R, lfm) {
  const cand = lfm ? planCandidates(R) : [], tcls = { state: "st", nolf: "nlf", private: "pvt", osm: "osm" };
  return `<div class="pl-add"><h4>Add a road</h4><p class="small muted">Is a road missing because the map is not up to date? Add it here and it is planned and rated like the others.</p>
    ${lfm ? `<details class="pl-addsec" data-sec="pick" ${PLAN.addOpen.pick ? "open" : ""}><summary>Add a road from the map data</summary>
      <p class="small muted">Roads that PennDOT or OpenStreetMap know about but that are not on the Liquid Fuels list. Tap one to add it.</p>
      <input type="search" id="plAddQ" class="pl-addq" placeholder="Search by road name" aria-label="Search roads to add" autocomplete="off" value="${esc(PLAN.addQ)}">
      <div class="pl-pick">${cand.map(c => `<button type="button" class="pl-pk" data-add="${esc(c.key)}" data-q="${esc((c.road + " " + (c.ref || "")).toLowerCase())}"><span class="pl-pn"><b>${esc(c.road)}</b><span class="cs-t">${c.ref ? `<span class="rtag ${c.cat === "state" ? "st" : ""}">${esc(c.ref)}</span>` : ""}<span class="rtag ${tcls[c.cat] || ""}">${esc(planTag(c))}</span></span></span><span class="pl-mi">${mi(c.miles)} mi</span><span class="pl-plus" aria-hidden="true">Add</span></button>`).join("")}</div>
      <p class="small muted pl-none" ${cand.length ? "hidden" : ""}>${cand.length ? "No road matches that name." : "There are no other roads in the map data."}</p></details>` : ""}
    <details class="pl-addsec" data-sec="draw" ${PLAN.addOpen.draw || PLAN.draw ? "open" : ""}><summary>Road not on the map</summary>
      <p class="small muted">Type the road name, then tap points along the road on the map, in order from one end to the other. Tap Done at the end. The miles come from the line you draw.</p>
      <label class="f">Road name<input id="plDrawName" value="${esc(PLAN.draw ? PLAN.draw.name : PLAN.drawName)}" placeholder="e.g. Orchard Lane" autocomplete="off" ${PLAN.draw ? "disabled" : ""}></label>
      <button type="button" class="btn teal" id="plDrawGo" ${PLAN.draw ? "disabled" : ""}>${PLAN.draw ? "Drawing on the map now" : "Draw it on the map"}</button></details></div>`;
}
function planLineM(pts) { let m = 0; for (let i = 1; i < pts.length; i++) m += llDist(pts[i - 1], pts[i]); return m; }
function planDrawInfo() { const d = PLAN.draw; if (!d) return ""; return d.pts.length ? `${plural(d.pts.length, "point")} · ${mi(planLineM(d.pts) / 1609.344)} mi` : "Tap the map at the start of the road."; }
function planDrawShow() {
  const m = PLAN.map, d = PLAN.draw; if (!m) return;
  if (PLAN.drawLayer) { try { PLAN.drawLayer.remove(); } catch (e) {} PLAN.drawLayer = null; }
  if (!d) return;
  const g = PLAN.drawLayer = L.layerGroup().addTo(m);
  if (d.pts.length > 1) L.polyline(d.pts, { color: "#0A2B50", weight: 5, opacity: .9, dashArray: "8 6", interactive: false }).addTo(g);
  d.pts.forEach((p, i) => L.circleMarker(p, { radius: i === d.pts.length - 1 ? 7 : 5, color: "#fff", weight: 2, fillColor: "#0A2B50", fillOpacity: 1, interactive: false }).addTo(g));
  const inf = $("#plDrawInfo"); if (inf) inf.textContent = planDrawInfo();
  const u = $("#plDrawUndo"), dn = $("#plDrawDone"); if (u) u.disabled = !d.pts.length; if (dn) dn.disabled = d.pts.length < 2;
}
function planDrawDone() {
  const R = S.route, d = PLAN.draw; if (!d || d.pts.length < 2) return;
  const base = "ADD-" + plSlug(d.name); let n = 1; while (R.segs.some(x => x.id === `${base}-${String(n).padStart(2, "0")}`)) n++;
  const id = `${base}-${String(n).padStart(2, "0")}`, geo = d.pts.map(p => [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6]);
  R.segs.push({ id, road: d.name, ref: "", cat: "hand", lf: null, src: "Added by hand", limits: "Drawn on the map", miles: Math.max(0.01, Math.round(planLineM(geo) / 1609.344 * 100) / 100), geo, key: `hand|${d.name}|${id}`, on: true, added: true });
  PLAN.draw = null; PLAN.drawName = ""; PLAN.cat.added = true; PLAN.mIx = null; planSync();
  toast(`${d.name} added to Roads you added`);
}
function planBind() {
  const R = S.route, re = () => { PLAN.dk = null; planShare(); persist(); const y = window.scrollY; rRoute(); window.scrollTo(0, y); };
  $$("[data-cat]").forEach(d => d.ontoggle = () => { PLAN.cat[d.dataset.cat] = d.open; });
  $$("input[data-mixed]").forEach(i => i.indeterminate = true);
  $$("[data-road]").forEach(i => i.onchange = () => { R.segs.forEach(x => { if (x.key === i.dataset.road) x.on = i.checked; }); planSync(); re(); });
  $$("[data-all],[data-none]").forEach(b => b.onclick = () => { const cat = b.dataset.all || b.dataset.none, v = !!b.dataset.all; R.segs.forEach(x => { if (x.cat === cat) x.on = v; }); planSync(); re(); });
  $$("[data-sec]").forEach(d => d.ontoggle = () => { PLAN.addOpen[d.dataset.sec] = d.open; });
  $$("[data-add]").forEach(b => b.onclick = () => { let name = ""; R.segs.forEach(x => { if (x.key === b.dataset.add) { x.on = true; x.added = true; name = x.road; } }); PLAN.cat.added = true; PLAN.addQ = ""; PLAN.mIx = null; planSync(); toast(`${name} added to Roads you added`); re(); });
  $$("[data-rm]").forEach(b => b.onclick = () => { const k = b.dataset.rm, x0 = R.segs.find(x => x.key === k);
    R.segs = R.segs.filter(x => !(x.key === k && x.cat === "hand")); R.segs.forEach(x => { if (x.key === k) { x.on = false; delete x.added; } });
    PLAN.mIx = null; planSync(); toast(`${x0 ? x0.road : "Road"} removed`); re(); });
  const q = $("#plAddQ"); if (q) { const f = () => { PLAN.addQ = q.value; const t = q.value.trim().toLowerCase(); let n = 0; $$(".pl-pk").forEach(b => { const ok = !t || b.dataset.q.includes(t); b.hidden = !ok; if (ok) n++; }); const no = $(".pl-none"); if (no && $$(".pl-pk").length) no.hidden = !!n; }; q.oninput = f; if (PLAN.addQ) f(); }
  const dg = $("#plDrawGo"); if (dg) dg.onclick = () => { const nm = $("#plDrawName").value.trim(); if (!nm) { toast("Type the road name first"); $("#plDrawName").focus(); return; }
    PLAN.draw = { name: nm, pts: [] }; PLAN.drawView = null; PLAN.pickStart = false; re(); const mb = $(".pl-mapcard"); if (mb) mb.scrollIntoView({ block: "start", behavior: "smooth" }); toast(`Tap the map along ${nm}`); };
  const dn = $("#plDrawName"); if (dn) dn.oninput = () => { PLAN.drawName = dn.value; };
  const du = $("#plDrawUndo"); if (du) du.onclick = () => { PLAN.draw.pts.pop(); planDrawShow(); };
  const dd = $("#plDrawDone"); if (dd) dd.onclick = () => { planDrawDone(); re(); };
  const dc = $("#plDrawCancel"); if (dc) dc.onclick = () => { PLAN.draw = null; re(); };
  const rp = $("#plRetryPD"); if (rp) rp.onclick = async () => { S.coverage = null; await planGetRoads(); };
  $("#plRebuild").onclick = () => confirmBox("Get the latest road data and rebuild the street segments? Ticks are kept for segments that still exist, and the roads you added stay in the plan. Streets moved between days go back to the suggested days.", async () => { S.coverage = null; S.route.segs.length && (PLAN.keep = true); await planGetRoads(); }, { okText: "Rebuild" });
  $$("[data-mode]").forEach(b => b.onclick = () => { R.mode = b.dataset.mode; R.fixed = {}; re(); });
  const nd = $("#plDays"); if (nd) nd.onchange = () => { const v = Math.round(+nd.value); if (v >= 1 && v <= 60) { R.days = v; R.fixed = {}; re(); } };
  $$("[data-a]").forEach(i => i.onchange = () => { const v = +i.value; if (Number.isFinite(v) && v >= +i.min && v <= +i.max) { R.a = { ...(R.a || {}), [i.dataset.a]: v }; re(); } else i.value = planA()[i.dataset.a]; });
  $$("[data-day]").forEach(b => b.onclick = () => { const n = +b.dataset.day; PLAN.openDay[n] = !PLAN.openDay[n]; PLAN.hl = PLAN.openDay[n] ? n : null; const y = window.scrollY; rRoute(); window.scrollTo(0, y); });
  $$("[data-move]").forEach(s => s.onchange = () => { const D = planDaysCached(); R.fixed = { ...(R.fixed || {}) };
    // freeze every street on its current day so only the moved one changes
    if (!Object.keys(R.fixed).length) for (const d of D.days) for (const id of d.order) R.fixed[id] = d.n;
    R.fixed[s.dataset.move] = +s.value; if (R.mode !== "days") { R.mode = "days"; R.days = D.days.length; }
    PLAN.openDay[+s.value] = true; toast(`Moved to day ${s.value}`); re(); });
  const uf = $("#plUnfix"); if (uf) uf.onclick = () => { R.fixed = {}; re(); };
  $("#plPick").onclick = () => { PLAN.pickStart = !PLAN.pickStart; $("#plPick").textContent = PLAN.pickStart ? "Tap the map now" : "Set on the map"; $("#planMap").classList.toggle("picking", PLAN.pickStart); if (PLAN.pickStart) toast("Tap the map where the drives start and finish"); };
  $("#plSheets").onclick = () => planSheetsPDF();
  $("#plPhone").onclick = () => { const f = planFile(); download(`${fileSafe(S.project.municipality)}_drive_plan.json`, JSON.stringify(f), "application/json"); toast("Plan file saved. Send it to the phone and load it on the capture page."); };
  $("#plPlanPdf").onclick = () => planProjectPDF();
  const num = (id, k) => { const i = $(id); i.onchange = () => { R[k] = i.value === "" ? "" : Math.max(0, +i.value); persist(); const N = planNumbers(); $("#plFee").innerHTML = N.fee != null ? `Estimated fee: <b>${planMoney(N.fee)}</b> (${mi(N.miles)} mi at ${planMoney(N.price)} a mile)` : "Enter a price per mile to see an estimated fee. No price is assumed."; }; };
  num("#plPrice", "price"); num("#plRateHrs", "rateHrs");
}
function planMap() {
  const box = $("#planMap"); if (!box || !window.L) return;
  if (PLAN.map) { try { PLAN.map.stop(); PLAN.map.off(); PLAN.map.remove(); } catch (e) {} PLAN.map = null; }
  const R = S.route, D = planDaysCached(), m = PLAN.map = L.map(box, { zoomSnap: 0.25, scrollWheelZoom: false, tap: true });
  L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTR }).addTo(m);
  const bnd = areaBoundary(); if (bnd) bnd.forEach(poly => L.polygon(poly, { color: "#0A2B50", weight: 2, dashArray: "2 6", fill: false, interactive: false }).addTo(m));
  const hl = PLAN.hl, lfm = planLFMode(R);
  R.segs.forEach(x => { const d = D?.day[x.id];
    if (!x.on && lfm && x.cat !== "local") { L.polyline(x.geo, { color: "#9aa5b1", weight: 2, opacity: .45, interactive: false }).addTo(m); return; }
    if (!x.on) { L.polyline(x.geo, { color: "#7b8794", weight: 2.5, opacity: .7, dashArray: "4 5" }).bindTooltip(`${esc(x.road)} (not rated)`, { sticky: true }).addTo(m); return; }
    L.polyline(x.geo, { color: dayCol(d || 1), weight: hl && hl !== d ? 3 : 5, opacity: hl && hl !== d ? .5 : .95 }).bindTooltip(`Day ${d}: ${esc(x.road)}, ${esc(x.limits)}`, { sticky: true }).addTo(m); });
  const st = D?.start || planStart();
  if (st) L.marker([st.lat, st.lon], { title: "Start and finish", icon: L.divIcon({ className: "pl-star", html: "<span>S</span>", iconSize: [26, 26] }) }).bindTooltip(`Start and finish: ${esc(st.label)}`).addTo(m);
  const pts = R.segs.filter(x => !hl || D?.day[x.id] === hl).flatMap(x => x.geo);
  if (PLAN.draw && PLAN.drawView) { m.setView(PLAN.drawView.c, PLAN.drawView.z, { animate: false }); }
  else if (bnd && !hl) { const bx = bndBox(bnd); m.fitBounds([[bx.s, bx.w], [bx.n, bx.e]], { padding: [10, 10], animate: false }); } else if (pts.length) m.fitBounds(L.latLngBounds(pts).pad(0.1), { animate: false });
  if (PLAN.draw) { box.classList.add("picking"); planDrawShow(); }
  m.on("click", e => { if (PLAN.draw) { PLAN.draw.pts.push([e.latlng.lat, e.latlng.lng]); planDrawShow(); return; } if (!PLAN.pickStart) return; PLAN.pickStart = false; R.start = { lat: Math.round(e.latlng.lat * 1e6) / 1e6, lon: Math.round(e.latlng.lng * 1e6) / 1e6, label: "Point picked on the map", src: "map" }; PLAN.dk = null; planShare(); persist(); const y = window.scrollY; rRoute(); window.scrollTo(0, y); toast("Start point set"); });
  m.on("moveend", () => { if (PLAN.draw) PLAN.drawView = { c: m.getCenter(), z: m.getZoom() }; });
  setTimeout(() => { if (PLAN.map === m) m.invalidateSize(); }, 60);
}

/* ---------- 4. match drives to planned streets after the fact ---------- */
function planIndex() {
  const R = S.route; if (!R?.segs?.length) return null;
  const key = R.built + "#" + R.segs.length + "#" + R.segs.filter(planIsAdded).map(x => x.id).join(",");
  if (PLAN.mIx && PLAN.mIx.key === key) return PLAN.mIx.ix;
  const ix = RRM.prep(R.segs.map(x => ({ id: x.id, geo: x.geo }))); PLAN.mIx = { key, ix }; return ix;
}
function planMatchDrives(quiet) {
  const ix = planIndex(); if (!ix) { if (!quiet) toast("Plan the drives first, so there are mapped streets to match"); return 0; }
  const on = new Set(S.route.segs.filter(x => x.on).map(x => x.id)), best = new Map();
  for (const d of S.drives || []) { if (d.gps.length < 5) continue;
    for (const r of RRM.matchTrack(ix, d.gps)) { if (!on.has(r.id)) continue; const o = best.get(r.id); if (!o || r.m > o.m) best.set(r.id, { ...r, video: d.video }); } }
  // Streets that were on the list before the plan have no plan ID. Match them by name: the drive with the most of that street, from its first to its last planned piece.
  const roadOf = new Map(S.route.segs.map(x => [x.id, normRoad(x.road)])), byName = new Map();
  for (const d of S.drives || []) { if (d.gps.length < 5) continue; const per = new Map();
    // runs of the same street close together in time count as one pass; keep the longest pass
    for (const r of RRM.matchTrack(ix, d.gps)) { const k = roadOf.get(r.id); if (!k) continue; const L = per.get(k) || []; const o = L[L.length - 1];
      if (o && r.start - o.end < 30) { o.end = Math.max(o.end, r.end); o.m += r.m; } else L.push({ start: r.start, end: r.end, m: r.m, video: d.video }); per.set(k, L); }
    for (const [k, L] of per) for (const o of L) { const b = byName.get(k); if (!b || o.m > b.m) byName.set(k, o); } }
  const names = new Map(); S.segments.forEach(s => { if (!s.pid) { const k = normRoad(s.road); names.set(k, (names.get(k) || 0) + 1); } });
  let n = 0;
  for (const s of S.segments) { if (s.pid) continue; const k = normRoad(s.road); if (names.get(k) !== 1) continue; const r = byName.get(k); if (!r) continue; if (s.video && !s.auto) continue;
    s.video = r.video; s.cs = Math.round(r.start * 10) / 10; s.ce = Math.round(r.end * 10) / 10; s.vtime = `${fmtClipTime(s.cs)}-${fmtClipTime(s.ce)}`; s.auto = true; n++; }
  for (const s of S.segments) { if (!s.pid) continue; const r = best.get(s.pid); if (!r) continue; if (s.video && !s.auto) continue;
    s.video = r.video; s.cs = Math.round(r.start * 10) / 10; s.ce = Math.round(r.end * 10) / 10; s.vtime = `${fmtClipTime(s.cs)}-${fmtClipTime(s.ce)}`; s.auto = true; n++; }
  persist(); if (typeof MAP !== "undefined") MAP.fitKey = null;
  if (!quiet) toast(n ? `${plural(n, "street")} found on the drives. They are marked Auto until you confirm them.` : "No planned streets were found on the drive GPS");
  return n;
}

/* ---------- PDFs: day sheets and the client project plan ---------- */
async function planPDF(title) {
  const L2 = await loadPDFLib(), doc = new L2.jsPDF({ unit: "pt", format: "letter", orientation: "portrait", compress: true });
  doc.addFileToVFS("Lato-Regular.ttf", L2.reg); doc.addFont("Lato-Regular.ttf", "Lato", "normal");
  doc.addFileToVFS("Lato-Bold.ttf", L2.bold); doc.addFont("Lato-Bold.ttf", "Lato", "bold");
  doc.addFileToVFS("Lato-Black.ttf", L2.black); doc.addFont("Lato-Black.ttf", "Lato", "black");
  doc.setProperties({ title: pt(title), author: HMC.name, creator: "Road Rater" });
  const font = (style, size, color) => { doc.setFont("Lato", style); doc.setFontSize(size); doc.setTextColor(...(color || INK)); };
  return { doc, font, logo: L2.mark, brand: L2.brand, W: doc.internal.pageSize.getWidth(), H: doc.internal.pageSize.getHeight(), MX: 44 };
}
// A plain vector map: boundary, every road in light gray, the day's streets in color with their order numbers.
function planMapPNG(dayN, wPx, hPx) {
  const R = S.route, D = planDaysCached(), cv = document.createElement("canvas"); cv.width = wPx; cv.height = hPx; const g = cv.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, wPx, hPx);
  const segs = R.segs, mine = dayN ? segs.filter(x => D.day[x.id] === dayN) : segs.filter(x => x.on), st = D.start;
  const pts = (dayN ? mine.flatMap(x => x.geo) : (areaBoundary() || [[segs.flatMap(x => x.geo)]]).flat(2)).concat(st ? [[st.lat, st.lon]] : []);
  let s = 90, n = -90, w = 180, e = -180; pts.forEach(p => { s = Math.min(s, p[0]); n = Math.max(n, p[0]); w = Math.min(w, p[1]); e = Math.max(e, p[1]); });
  const kx = Math.cos((s + n) / 2 * Math.PI / 180), pad = 26, sc = Math.min((wPx - 2 * pad) / (((e - w) * kx) || 1e-6), (hPx - 2 * pad) / ((n - s) || 1e-6));
  const ox = (wPx - (e - w) * kx * sc) / 2, oy = (hPx - (n - s) * sc) / 2, X = p => ox + (p[1] - w) * kx * sc, Y = p => hPx - oy - (p[0] - s) * sc;
  const line = (geo, col, lw, dash) => { g.beginPath(); geo.forEach((p, i) => i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p))); g.strokeStyle = col; g.lineWidth = lw; g.setLineDash(dash || []); g.lineCap = "round"; g.lineJoin = "round"; g.stroke(); g.setLineDash([]); };
  const bnd = areaBoundary(); if (bnd) bnd.forEach(poly => poly.forEach(r => line(r.concat([r[0]]), "#0A2B50", 2, [3, 6])));
  segs.forEach(x => line(x.geo, "#c9d1d9", 2));
  if (dayN) { mine.forEach(x => line(x.geo, "#ffffff", 9)); mine.forEach(x => line(x.geo, dayCol(dayN), 5.5)); }
  else segs.filter(x => x.on).forEach(x => line(x.geo, dayCol(D.day[x.id] || 1), 4));
  if (dayN) { const ord = D.days.find(d => d.n === dayN).order; g.font = "bold 15px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    ord.forEach((id, i) => { const x = segs.find(z => z.id === id), p = x.geo[Math.floor(x.geo.length / 2)], cx = X(p), cy = Y(p); g.beginPath(); g.arc(cx, cy, 12, 0, 7); g.fillStyle = "#0A2B50"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke(); g.fillStyle = "#fff"; g.fillText(String(i + 1), cx, cy + 1); }); }
  if (st) { const cx = X([st.lat, st.lon]), cy = Y([st.lat, st.lon]); g.beginPath(); g.rect(cx - 11, cy - 11, 22, 22); g.fillStyle = "#2b8a3e"; g.fill(); g.lineWidth = 2; g.strokeStyle = "#fff"; g.stroke(); g.fillStyle = "#fff"; g.font = "bold 14px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("S", cx, cy + 1); }
  return cv.toDataURL("image/png");
}
async function planSheetsBlob() {
  const R = S.route, D = planDaysCached(), muni = S.project.municipality || "Municipality";
  const { doc, font, W, H, MX } = await planPDF(`Drive day sheets: ${muni}`);
  D.days.forEach((d, di) => {
    if (di) doc.addPage("letter", "portrait");
    doc.setFillColor(...hex(dayCol(d.n))); doc.rect(0, 0, W, 8, "F");
    font("black", 18, NAVY); doc.text(pt(`Day ${d.n} of ${D.days.length}`), MX, 44);
    font("normal", 10, MUTED); doc.text(pt(`${muni} · ${mi(d.miles)} mi to rate · about ${fmtH(d.hours)} · ${d.order.length} segments`), MX, 60);
    font("normal", 9, MUTED); doc.text(pt(`Date: ____________   Driver: ________________   Start and finish: ${D.start.label} (${D.start.lat.toFixed(5)}, ${D.start.lon.toFixed(5)})`), MX, 74);
    const mw = W - 2 * MX, mh = 300; doc.addImage(planMapPNG(d.n, 1200, Math.round(1200 * mh / mw)), "PNG", MX, 84, mw, mh); doc.setDrawColor(...LINE); doc.setLineWidth(.6); doc.rect(MX, 84, mw, mh);
    doc.autoTable({ startY: 84 + mh + 10, margin: { left: MX, right: MX, top: 40, bottom: 40 },
      head: [["", "#", "Street", "From and to", "Route", "Miles", "Video time"]],
      body: d.order.map((id, i) => { const x = R.segs.find(z => z.id === id); return ["", String(i + 1), pt(x.road), pt(x.limits), pt(x.ref || (planIsAdded(x) ? "Added" : "")), mi(x.miles), ""]; }),
      styles: { font: "Lato", fontSize: 8.6, textColor: INK, cellPadding: 3.2, lineColor: LINE, lineWidth: { bottom: .5 }, valign: "middle" },
      headStyles: { font: "Lato", fontStyle: "bold", fillColor: HEAD, textColor: 255, fontSize: 8 },
      columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 20, halign: "right" }, 2: { cellWidth: 130, fontStyle: "bold" }, 4: { cellWidth: 46 }, 5: { cellWidth: 36, halign: "right" }, 6: { cellWidth: 58 } },
      didDrawCell: c => { if (c.section === "body" && c.column.index === 0) { doc.setDrawColor(...INK); doc.setLineWidth(.8); doc.rect(c.cell.x + 4, c.cell.y + c.cell.height / 2 - 5, 10, 10); } } });
  });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); font("normal", 7.5, MUTED);
    doc.text(doc.splitTextToSize(pt(`Tick each street when it's driven. Road data: ${R.source}. Prepared by ${HMC.name}.`), W - 2 * MX - 50), MX, H - 26);
    doc.text(`${i} / ${pages}`, W - MX, H - 26, { align: "right" }); }
  return doc.output("blob");
}
async function planSheetsPDF() { try { toast("Building the day sheets"); download(`${fileSafe(S.project.municipality)}_drive_day_sheets.pdf`, await planSheetsBlob()); toast("Day sheets downloaded"); } catch (e) { console.error(e); toast("Couldn't build the day sheets"); } }
async function planProjectBlob() {
  const N = planNumbers(), D = N.D, P = S.project, muni = P.municipality || "Municipality";
  const { doc, font, W, H, MX, logo, brand } = await planPDF(`Road condition survey plan: ${muni}`);
  doc.setFillColor(...NAVY); doc.rect(0, 0, W, 8, "F"); doc.setFillColor(...ACC); doc.rect(0, 8, W, 2.5, "F");
  doc.addImage(logo, "PNG", MX, 26, 36 * brand.mark.w / brand.mark.h, 36); font("bold", 8.5, TEAL); doc.setCharSpace(1.2); doc.text(pt(brand.kicker), MX + 42, 42); doc.setCharSpace(0);
  font("black", 19, NAVY); doc.text(pt(`Road condition survey plan`), MX + 42, 62); font("bold", 11, INK); doc.text(pt(muni), MX, 86);
  font("normal", 8.5, MUTED); doc.text(pt(`Prepared ${new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} for the governing body and manager`), MX, 99);
  let y = 112; const colW = (W - 2 * MX - 16) / 2;
  const h = (t, x, yy) => { font("bold", 10.5, NAVY); doc.text(pt(t), x, yy); };
  const para = (t, x, yy, w, size = 8.6) => { font("normal", size, INK); const l = doc.splitTextToSize(pt(t), w); doc.text(l, x, yy); return yy + l.length * size * 1.32; };
  // left column: numbers and schedule; right column: map
  const mw = colW, mh = 200; doc.addImage(planMapPNG(0, 900, Math.round(900 * mh / mw)), "PNG", MX + colW + 16, y, mw, mh); doc.setDrawColor(...LINE); doc.rect(MX + colW + 16, y, mw, mh);
  h("Road miles", MX, y + 10);
  doc.autoTable({ startY: y + 16, margin: { left: MX, right: W - MX - colW }, theme: "plain", styles: { font: "Lato", fontSize: 8.6, cellPadding: 2.2, textColor: INK }, columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
    body: [...planNumRows(N).map(([k, v]) => [k === "State road miles left out" ? "State road miles left out (PennDOT maintains)" : k === "Local road miles" ? "Local road miles to rate" : k, mi(v)]), ["Street segments", String(N.segs)], ["Drive days", String(N.days)], ["Estimated field hours", String(N.field)], ...(N.rateHrs ? [["Rating hours", String(N.rateHrs)]] : []), ...(N.fee != null ? [["Estimated fee", `${planMoney(N.fee)} (${planMoney(N.price)} a mile)`]] : [])] });
  y = Math.max(doc.lastAutoTable.finalY, y) + 10; y = Math.max(y, 112 + mh + 12);
  h("Schedule", MX, y); y += 4;
  doc.autoTable({ startY: y, margin: { left: MX, right: MX }, styles: { font: "Lato", fontSize: 8.2, cellPadding: 2.4, textColor: INK, lineColor: LINE, lineWidth: { bottom: .4 } }, headStyles: { font: "Lato", fontStyle: "bold", fillColor: HEAD, textColor: 255, fontSize: 7.8 },
    head: [["Day", "Date", "Miles", "Hours", "Area"]], columnStyles: { 0: { cellWidth: 34 }, 1: { cellWidth: 90 }, 2: { cellWidth: 44, halign: "right" }, 3: { cellWidth: 44, halign: "right" } },
    body: D.days.map(d => { const roads = [...new Set(d.order.map(id => S.route.segs.find(x => x.id === id).road))]; return [`Day ${d.n}`, "[date]", mi(d.miles), (Math.round(d.hours * 10) / 10).toFixed(1), pt(roads.slice(0, 5).join(", ") + (roads.length > 5 ? ` and ${roads.length - 5} more` : ""))]; }) });
  y = doc.lastAutoTable.finalY + 12;
  h("Method", MX, y); y = para("A slow-moving vehicle drives every planned street with a windshield camera and GPS. Each street segment is rated from the video on a 1 to 5 visual pavement condition scale, where 5 is excellent and 1 is failed. Ratings are windshield-survey estimates, not a formal field inspection.", MX, y + 12, W - 2 * MX);
  h("What you will receive", MX, y + 6); y = para("A PDF report with the condition of every street, a map, a draft paving plan for your budget, an Excel road inventory, and the street videos on request.", MX, y + 18, W - 2 * MX);
  // notice box
  y += 10; const nb = [`Notice: road condition survey`, `On [dates], a slow-moving vehicle ([vehicle description, color and plate]) will drive every street in ${muni} to record road conditions with a dashboard camera. The vehicle will drive below the speed limit and may stop briefly. It is not enforcement and records only the road surface. Questions: [contact name], [phone or email].`];
  font("normal", 8.6, INK); const nl = doc.splitTextToSize(pt(nb[1]), W - 2 * MX - 24), bh = 26 + nl.length * 11.4;
  doc.setFillColor(...SOFT); doc.rect(MX, y, W - 2 * MX, bh, "F"); doc.setFillColor(...TEAL); doc.rect(MX, y, 3, bh, "F");
  font("bold", 9.5, NAVY); doc.text(pt(nb[0]), MX + 12, y + 15); font("normal", 8.6, INK); doc.text(nl, MX + 12, y + 29);
  font("normal", 7, MUTED); doc.text(pt(`For the police department and residents. Road data: ${S.route.source}.`), MX, Math.min(H - 20, y + bh + 12));
  return doc.output("blob");
}
async function planProjectPDF() { try { toast("Building the project plan"); download(`${fileSafe(S.project.municipality)}_survey_plan.pdf`, await planProjectBlob()); toast("Project plan downloaded"); } catch (e) { console.error(e); toast("Couldn't build the project plan"); } }

/* ---------- 8. next year's survey ---------- */
function nextYearSurvey() {
  const year = new Date().getFullYear(), oldSeason = S.project.season || String(year);
  // Keep this year's finished project as a file before anything is cleared.
  download(`${fileSafe(S.project.municipality)}_${fileSafe(oldSeason)}_final_road_ratings.json`, JSON.stringify(S, null, 1), "application/json");
  S.segments = S.segments.map(s => ({ ...s, prev: s.r?.final ? { final: s.r.final, season: oldSeason, date: s.r.date || "" } : s.prev || null, r: null, video: "", vtime: "", cs: null, ce: null, nr: false, notes: "", distress: "", photos: [], auto: false }));
  S.drives = []; S.assets = []; S.steps = { reviewed: false, delivered: "" }; S.checks = []; S.filming = [];
  S.project.season = ""; S.project.notice = ""; S.coverage = S.coverage; if (S.route) { S.route.fixed = {}; }
  ui.sel = null; COV.memo = null; PLAN.dk = null; persist(); planShare(); go(S.route ? "plan" : "drives");
  toast("This year's project was saved to your Downloads. Next year's survey is ready with the same segments and IDs. Last year's ratings show as previous.", 6000);
}
// Change since the last survey, per street segment.
// A short season like "2026" reads well in a heading; a long label doesn't.
function chgLabel(season) { const t = String(season || "").trim(); if (!t) return "the last survey"; if (t.length <= 12) return t; const y = t.match(/\b(19|20)\d{2}\b/); return y ? `the ${y[0]} survey` : "the last survey"; }
function changeOf(s) { const a = s.prev?.final, b = s.r?.final; if (!a || !b || s.nr) return null; return b > a ? "Improved" : b < a ? "Declined" : "Unchanged"; }
function changeSummary(list = S.segments) {
  const withPrev = list.filter(s => s.prev?.final); if (!withPrev.length) return null;
  const c = { Improved: 0, Declined: 0, Unchanged: 0, miles: { Improved: 0, Declined: 0, Unchanged: 0 }, pending: 0, season: withPrev[0].prev.season };
  for (const s of withPrev) { const k = changeOf(s); if (!k) { c.pending++; continue; } c[k]++; c.miles[k] += +s.miles || 0; }
  c.rows = withPrev.filter(changeOf).map(s => ({ s, k: changeOf(s), from: s.prev.final, to: s.r.final })).sort((p, q) => (q.from - q.to) - (p.from - p.to));
  return c;
}

// Excel: the change table and the drive plan sheet.
function changeXL() { const c = changeSummary(); return c && { ...c, rows: c.rows.map(r => ({ code: r.s.code, road: r.s.road, limits: segLimits(r.s), from: r.from, to: r.to, k: r.k })) }; }
function planXL() {
  const N = planNumbers(); if (!N || !N.D) return null; const A = N.D.A, R = S.route;
  const nums = [...planNumRows(N).map(([k, v]) => [k, v, "0.00"]), ["Segments to rate", N.segs], ["Drive days", N.days], ["Estimated field hours", N.field, "0.0"],
    ...(N.rateHrs ? [["Rating hours", N.rateHrs, "0.0"]] : []), ...(N.price ? [["Price per mile", N.price, "$#,##0.00"], ["Estimated fee", N.fee, "$#,##0"]] : [])];
  return { note: `Assumes ${A.mph} mph while rating, ${A.turnMin} min per segment for turns and ${A.setupMin} min a day to set up. Road data: ${R.source}.`, numbers: nums,
    days: N.D.days.map(d => ({ n: d.n, miles: d.miles, hours: d.hours, count: d.order.length, streets: [...new Set(d.order.map(id => R.segs.find(x => x.id === id)?.road).filter(Boolean))].join(", ") })) };
}
