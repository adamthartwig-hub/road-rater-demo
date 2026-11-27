/* Road Rater: coverage check. In Pennsylvania the road list comes from PennDOT records (penndot.js) and
   OpenStreetMap (Overpass) is the cross-check; elsewhere OpenStreetMap is the road list. The boundary comes
   from PennDOT in Pennsylvania, with Nominatim as the fallback. Every road within about 15 m (50 ft) of a
   drive GPS point counts as driven. Boundary and roads are kept in S.coverage so the check works offline. */
const COV = { busy: false, msg: null, matches: [], drawing: false, corner: null, memo: null, focus: null };
// The municipality's place on the map, found in step 1 so every map can zoom to it.
const AREA = { busy: false, msg: null, matches: [], tried: new Set() };
const COV_ATTR = "Road network \u00a9 OpenStreetMap contributors, ODbL";
const COV_NEAR = 15, COV_PIECE = 50, M_PER_MI = 1609.344;
const COV_HW = ["residential", "unclassified", "tertiary", "secondary", "primary", "living_street", "service"];
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

/* ---------- geometry ---------- */
function covProj(lat0) { const kx = Math.cos(lat0 * Math.PI / 180) * 111320, ky = 110540; return (lat, lon, lon0) => [(lon - lon0) * kx, (lat - lat0) * ky]; }
function llDist(a, b) { const k = Math.PI / 180, dLa = (b[0] - a[0]) * k, dLo = (b[1] - a[1]) * k, h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * k) * Math.cos(b[0] * k) * Math.sin(dLo / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); }
function inRing(p, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [y1, x1] = ring[i], [y2, x2] = ring[j]; if ((y1 > p[0]) !== (y2 > p[0]) && p[1] < x1 + (p[0] - y1) * (x2 - x1) / (y2 - y1)) c = !c; } return c; }
// boundary: list of polygons, each [outer, hole, hole...], rings as [lat, lon]
function inBoundary(p, bnd) { return bnd.some(poly => inRing(p, poly[0]) && !poly.slice(1).some(h => inRing(p, h))); }
function bndBox(bnd) { let s = 90, w = 180, n = -90, e = -180; bnd.forEach(poly => poly[0].forEach(([la, lo]) => { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); })); return { s, w, n, e }; }
function geoToBoundary(g) {
  const r6 = v => Math.round(v * 1e6) / 1e6, ring = r => r.map(([lo, la]) => [r6(la), r6(lo)]);
  if (!g) return null;
  if (g.type === "Polygon") return [g.coordinates.map(ring)];
  if (g.type === "MultiPolygon") return g.coordinates.map(p => p.map(ring));
  return null;
}
// Cut a way into pieces of about 50 m. Each piece keeps its own vertices and three sample points.
function wayPieces(pts) {
  const out = []; let len = 0; const cum = [0];
  for (let i = 1; i < pts.length; i++) { len += llDist(pts[i - 1], pts[i]); cum.push(len); }
  if (len < 1) return out;
  const n = Math.max(1, Math.round(len / COV_PIECE)), step = len / n;
  const at = d => { let i = 1; while (i < cum.length - 1 && cum[i] < d) i++; const f = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]; };
  for (let k = 0; k < n; k++) {
    const a = k * step, b = (k + 1) * step, line = [at(a)];
    for (let i = 1; i < pts.length - 1; i++) if (cum[i] > a && cum[i] < b) line.push(pts[i]);
    line.push(at(b));
    out.push({ line, m: step, samples: [at(a + step * .25), at(a + step * .5), at(a + step * .75)] });
  }
  return out;
}
// Grid index of the drive tracks, in local meters, so each test only looks at nearby track pieces.
function trackIndex(drives, lat0, lon0) {
  const P = covProj(lat0), C = 40, grid = new Map(), segs = [];
  drives.forEach(d => {
    const g = d.gps || [];
    for (let i = 0; i < g.length; i++) {
      const a = P(g[i][1], g[i][2], lon0), b = i + 1 < g.length ? P(g[i + 1][1], g[i + 1][2], lon0) : a;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) > 150; // a GPS jump, not a drive: keep the points only
      if (long) segs.push([a, a]), segs.push([b, b]); else segs.push([a, b]);
    }
  });
  segs.forEach((s, k) => {
    const x0 = Math.floor((Math.min(s[0][0], s[1][0]) - COV_NEAR) / C), x1 = Math.floor((Math.max(s[0][0], s[1][0]) + COV_NEAR) / C);
    const y0 = Math.floor((Math.min(s[0][1], s[1][1]) - COV_NEAR) / C), y1 = Math.floor((Math.max(s[0][1], s[1][1]) + COV_NEAR) / C);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const key = x + "," + y; let l = grid.get(key); if (!l) grid.set(key, l = []); l.push(k); }
  });
  const near = p => {
    const q = P(p[0], p[1], lon0), l = grid.get(Math.floor(q[0] / C) + "," + Math.floor(q[1] / C)); if (!l) return false;
    for (const k of l) { const [a, b] = segs[k], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; let t = L2 ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t)); if (Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]) <= COV_NEAR) return true; }
    return false;
  };
  return { near, n: segs.length };
}
// In Pennsylvania, numbered state routes (SR, PA, US, I) and numbered primary, secondary and tertiary roads are usually PennDOT's.
function isStateRoute(w) { const ref = String(w.r || ""); return /(^|;)\s*(SR|PA|US|I)[\s-]*\d/i.test(ref) || (["primary", "secondary", "tertiary"].includes(w.h) && !!ref && !/^\s*T[\s-]*\d+\s*$/i.test(ref)); }
// Service roads count only when named or tagged as an alley. Unnamed service roads are mostly farm lanes, well pads and lots.
function covCounts(w) { return w.h !== "service" || !!w.n || w.s === "alley"; }
function covStreetName(w) { return w.n || (w.r ? w.r : w.h === "service" ? "Unnamed alley" : "Unnamed road"); }

/* ---------- the coverage numbers ---------- */
// Which roads the numbers use: "local" (the municipality's own roads, the default), "state" or "all".
function covFilter(C) { C = C || S.coverage; return ["all", "local", "state"].includes(C?.filter) ? C.filter : C?.hideState === false ? "all" : "local"; }
const covUsesPD = C => !!(C?.pd && (C.pd.local?.length || C.pd.state?.length));
// The main road list. With PennDOT records: PennDOT local and state roads. Without: OpenStreetMap, with state routes guessed from the route numbers.
function covMainRoads(C) {
  if (covUsesPD(C)) return [...(C.pd.local || []).map(w => ({ id: w.id, name: w.n || (w.t ? `Township Route ${w.t.slice(2)}` : "Unnamed local road"), ref: w.t, lf: !!w.lf, cat: w.pv ? "private" : w.lf ? "local" : "nolf", src: "PennDOT", own: !!w.own, p: w.p })),
    ...(C.pd.state || []).map(w => ({ id: w.id, name: w.n || w.tr || w.sr || "State road", ref: w.sr, lf: null, cat: "state", src: "PennDOT", own: false, p: w.p }))];
  return (C.roads || []).filter(covCounts).map(w => ({ id: w.id, name: covStreetName(w), ref: w.r, lf: null, cat: isStateRoute(w) ? "state" : "local", src: "OpenStreetMap", own: false, p: w.p }));
}
const covShows = (f, cat) => f === "all" || f === cat;
// Grid index of road lines in local meters, used to compare PennDOT and OpenStreetMap.
function lineIndex(lines, P, lon0, R) {
  const C = 50, grid = new Map(), segs = [];
  lines.forEach(l => { for (let i = 1; i < l.length; i++) segs.push([P(l[i - 1][0], l[i - 1][1], lon0), P(l[i][0], l[i][1], lon0)]); });
  segs.forEach((s, k) => {
    const x0 = Math.floor((Math.min(s[0][0], s[1][0]) - R) / C), x1 = Math.floor((Math.max(s[0][0], s[1][0]) + R) / C);
    const y0 = Math.floor((Math.min(s[0][1], s[1][1]) - R) / C), y1 = Math.floor((Math.max(s[0][1], s[1][1]) + R) / C);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { const key = x + "," + y; let l = grid.get(key); if (!l) grid.set(key, l = []); l.push(k); }
  });
  return p => {
    const q = P(p[0], p[1], lon0), l = grid.get(Math.floor(q[0] / C) + "," + Math.floor(q[1] / C)); if (!l) return false;
    for (const k of l) { const [a, b] = segs[k], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; let t = L2 ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t)); if (Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]) <= R) return true; }
    return false;
  };
}
const COV_MATCH_M = 22, COV_MATCH_SHARE = 0.7, COV_MATCH_MIN = 100;
const COV_WHY = { osm: "On OpenStreetMap but not in PennDOT records (may be new, private or not accepted)", pd: "In PennDOT records but not on OpenStreetMap" };
// Roads to confirm: a road is matched when about 70% or more of its length lies within about 22 m of the other source.
function covConfirm(C, bnd, lat0, lon0) {
  if (!covUsesPD(C) || !C.roads?.length) return null;
  const key = C.fetched + "#" + C.roads.length;
  if (COV.cmemo && COV.cmemo.key === key && COV.cmemo.C === C) return COV.cmemo.res;
  const P = covProj(lat0), pdRoadsAll = covMainRoads(C);
  const osm = C.roads.filter(covCounts).map(w => ({ id: w.id, name: covStreetName(w), ref: w.r, cat: isStateRoute(w) ? "state" : "local", lf: null, own: false, p: w.p, named: !!(w.n || w.r) }));
  const nearPD = lineIndex(pdRoadsAll.map(w => w.p), P, lon0, COV_MATCH_M), nearOSM = lineIndex(osm.map(w => w.p), P, lon0, COV_MATCH_M);
  const groups = (list, near, side) => {
    const g = new Map();
    for (const w of list) {
      const k = side === "osm" ? (w.named ? `${w.name}|${w.cat}` : `#${w.id}`) : `${w.name}|${w.ref}|${w.cat}`;
      let x = g.get(k); if (!x) g.set(k, x = { name: w.name, ref: w.ref || "", cat: w.cat, lf: w.lf, m: 0, hit: 0, lines: [] });
      for (const p of wayPieces(w.p)) {
        if (!w.own && !inBoundary(p.samples[1], bnd)) continue;
        x.m += p.m; if (p.samples.filter(near).length >= 2) x.hit += p.m; else x.lines.push(p.line);
      }
    }
    return [...g.values()].filter(x => x.m >= COV_MATCH_MIN && x.hit / x.m < COV_MATCH_SHARE && x.m - x.hit >= COV_MATCH_MIN)
      .map(x => ({ name: x.name, ref: x.ref, cat: x.cat, lf: x.lf, miles: x.m / M_PER_MI, off: (x.m - x.hit) / M_PER_MI, src: side === "osm" ? "OpenStreetMap" : "PennDOT", why: COV_WHY[side], lines: x.lines }));
  };
  const res = [...groups(osm, nearPD, "osm"), ...groups(pdRoadsAll.filter(w => w.cat !== "private"), nearOSM, "pd")].sort((a, b) => b.off - a.off);
  COV.cmemo = { key, C, res };
  return res;
}
function covCompute() {
  const C = S.coverage; if (!C || !C.boundary?.length || !(C.roads?.length || covUsesPD(C))) return null;
  const f = covFilter(C), drives = S.drives || [];
  // roads the user added in the plan step (picked from the map data or drawn by hand) are expected too
  const added = (S.route?.segs || []).filter(x => x.on && (x.added || x.cat === "hand") && x.geo?.length > 1 && f !== "state" && !(f === "all" && x.cat === "state"));
  const key = [C.fetched, C.roads?.length, f, added.map(x => x.id).join(","), drives.map(d => d.video + ":" + d.gps.length).join("|")].join("#");
  if (COV.memo && COV.memo.key === key && COV.memo.C === C) return COV.memo.res;
  const bx = bndBox(C.boundary), lat0 = (bx.s + bx.n) / 2, lon0 = (bx.w + bx.e) / 2, idx = trackIndex(drives, lat0, lon0);
  const pieces = [], streets = new Map(), M = { local: 0, state: 0, private: 0, nolf: 0 }, D = { local: 0, state: 0, private: 0, nolf: 0 };
  let total = 0, driven = 0;
  for (const w of covMainRoads(C)) {
    for (const p of wayPieces(w.p)) {
      if (!w.own && !inBoundary(p.samples[1], C.boundary)) continue;
      const ok = p.samples.filter(idx.near).length >= 2, show = covShows(f, w.cat);
      M[w.cat] += p.m; if (ok) D[w.cat] += p.m;
      // private lanes and local roads that are not on the Liquid Fuels list are information only
      if (w.cat === "private" || w.cat === "nolf") continue;
      pieces.push({ line: p.line, ok, st: w.cat === "state", show, name: w.name, m: p.m, way: w.id });
      if (!show) continue;
      total += p.m; if (ok) driven += p.m;
      const k = `${w.name}|${w.ref}|${w.cat}`;
      let g = streets.get(k); if (!g) streets.set(k, g = { name: w.name, ref: w.ref || "", lf: w.lf, src: w.src, cat: w.cat, total: 0, missed: 0, lines: [] });
      g.total += p.m; if (!ok) { g.missed += p.m; g.lines.push(p.line); }
    }
  }
  for (const x of added) for (const p of wayPieces(x.geo)) {
    const ok = p.samples.filter(idx.near).length >= 2, cat = x.cat === "state" ? "state" : "local";
    pieces.push({ line: p.line, ok, st: cat === "state", show: true, name: x.road, m: p.m, way: x.id });
    total += p.m; if (ok) driven += p.m;
    const k = `${x.road}|${x.ref}|added`;
    let g = streets.get(k); if (!g) streets.set(k, g = { name: x.road, ref: x.ref || "", lf: x.lf, src: x.src || "Added by hand", cat, total: 0, missed: 0, lines: [] });
    g.total += p.m; if (!ok) { g.missed += p.m; g.lines.push(p.line); }
  }
  let osmM = 0;
  if (C.roads?.length) for (const w of C.roads) if (covCounts(w)) for (const p of wayPieces(w.p)) if (inBoundary(p.samples[1], C.boundary)) osmM += p.m;
  const missed = [...streets.values()].filter(g => g.missed >= 40).sort((a, b) => b.missed - a.missed)
    .map(g => ({ name: g.name, ref: g.ref, lf: g.lf, src: g.src, cat: g.cat, state: g.cat === "state", missed: g.missed / M_PER_MI, total: g.total / M_PER_MI, lines: g.lines }));
  const confirmAll = covConfirm(C, C.boundary, lat0, lon0), confirm = confirmAll ? confirmAll.filter(x => covShows(f, x.cat)) : null;
  const pd = covUsesPD(C);
  const res = { total: total / M_PER_MI, driven: driven / M_PER_MI, pct: total ? driven / total * 100 : 0, missed, pieces, filter: f, hideState: f === "local",
    localMiles: M.local / M_PER_MI, stateMiles: M.state / M_PER_MI, localDriven: D.local / M_PER_MI, stateDriven: D.state / M_PER_MI, osmMiles: osmM / M_PER_MI, privateMiles: M.private / M_PER_MI, nolfMiles: M.nolf / M_PER_MI, addedMiles: added.reduce((a, x) => a + (x.miles || 0), 0),
    main: pd ? "PennDOT" : "OpenStreetMap", pd, osm: !!C.roads?.length, pdErr: C.pdErr || "", osmErr: C.osmErr || "", confirm,
    place: C.place, fetched: C.fetched, attribution: covAttr(C), drivesUsed: drives.filter(d => d.gps.length).length };
  COV.memo = { key, C, res };
  return res;
}
function covAttr(C) { return covUsesPD(C) ? (C.roads?.length ? PD.attr : PD.attrOnly) : C?.attribution || COV_ATTR; }
const covMi = n => (Math.round(n * 10) / 10).toFixed(1);
const COV_FILTER_NAME = { local: "local roads", state: "state roads", all: "all roads" };
function covLine(res) { return `${covMi(res.driven)} of ${covMi(res.total)} miles driven (${Math.round(res.pct)}%)`; }
// One plain sentence on where the road list came from, including any fallback.
function covSourceNote(r) {
  if (r.pd && r.osm) return "Road list from PennDOT records, checked against OpenStreetMap.";
  if (r.pd) return `Road list from PennDOT records. ${r.osmErr ? "OpenStreetMap didn't answer, so there is no Roads to confirm list this time." : ""}`.trim();
  if (r.pdErr) return "PennDOT road records couldn't be reached, so this check uses OpenStreetMap only.";
  return "Road list from OpenStreetMap.";
}
// Plain summary for the report, Excel and the package: no geometry.
function covSummary() {
  const r = covCompute(); if (!r) return null;
  const strip = x => ({ name: x.name, ref: x.ref || "", lf: x.lf, src: x.src, cat: x.cat, state: x.cat === "state", missed: x.missed, total: x.total });
  return { line: covLine(r), total: r.total, driven: r.driven, pct: r.pct, notDriven: Math.max(0, r.total - r.driven), hideState: r.hideState, filter: r.filter, filterName: COV_FILTER_NAME[r.filter],
    localMiles: r.localMiles, stateMiles: r.stateMiles, osmMiles: r.osmMiles, privateMiles: r.privateMiles || 0, nolfMiles: r.nolfMiles || 0, addedMiles: r.addedMiles || 0, main: r.main, pd: r.pd, osm: r.osm, pdErr: r.pdErr, osmErr: r.osmErr, note: covSourceNote(r),
    place: r.place?.display || r.place?.name || "", fetched: r.fetched, attribution: r.attribution, missed: r.missed.map(strip),
    confirm: r.confirm ? r.confirm.map(x => ({ name: x.name, ref: x.ref, cat: x.cat, lf: x.lf, src: x.src, why: x.why, miles: x.miles, off: x.off })) : null };
}
// The route number and flags for one road, as short labels.
function covTags(x) { return [x.ref, x.cat === "state" ? "State" : x.src === "PennDOT" ? "Local" : "", x.lf === true ? "Liquid Fuels" : x.lf === false ? "Not Liquid Fuels" : ""].filter(Boolean); }

/* ---------- fetching ---------- */
function covPlaceName() { return String(S.project.municipality || "").replace(/\s*\([^)]*\)\s*/g, " ").trim(); }
function covQuery() {
  const p = S.project, cty = String(p.county || "").trim(), st = String(p.state || "Pennsylvania").trim() || "Pennsylvania";
  return [covPlaceName(), cty ? (/county$/i.test(cty) ? cty : cty + " County") : "", st].filter(Boolean).join(", ");
}
async function fetchTimeout(url, opts, ms) {
  const ac = new AbortController(), h = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ac.signal }); } finally { clearTimeout(h); }
}
async function nominatimSearch(q) {
  const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q, format: "jsonv2", polygon_geojson: "1", polygon_threshold: "0.00002", countrycodes: "us", limit: "6", "accept-language": "en" });
  const r = await fetchTimeout(url, { headers: { Accept: "application/json" } }, 20000);
  if (!r.ok) throw new Error("The boundary lookup answered with an error (" + r.status + ").");
  const list = await r.json();
  return (Array.isArray(list) ? list : []).map(x => ({ name: x.name || x.display_name, display: x.display_name, type: x.type, cat: x.category, osm: `${x.osm_type}/${x.osm_id}`, boundary: geoToBoundary(x.geojson) }));
}
// Boundary search. Nominatim often knows a place by its short name without "Borough" or "Township", so try both.
async function placeSearch(q) {
  let list = (await nominatimSearch(q)).filter(x => x.boundary);
  const q2 = q.replace(/\b(township|borough|city|town|village|twp|boro)\b\.?/gi, " ").replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim();
  if (!list.length && q2 !== q && q2.split(",")[0].trim()) list = (await nominatimSearch(q2)).filter(x => x.boundary);
  return list;
}
function bestMatch(list, name) {
  const core = nameCore(name);
  return list.find(x => x.cat === "boundary" && nameCore(x.name) === core) || list.find(x => nameCore(x.name).includes(core) || core.includes(nameCore(x.name)));
}
// Look up the municipality and keep its boundary in the project. loud: show messages. showAll: list the other matches.
async function areaFind(loud, showAll) {
  const name = covPlaceName(), q = covQuery();
  const done = () => { if (typeof areaRefreshMsg === "function") areaRefreshMsg(); rMap(); if (typeof renderStepper === "function") renderStepper(); };
  if (!name) { if (loud) { AREA.msg = { t: "err", text: "Type the name of the municipality first, for example Winfield Township." }; done(); } return; }
  if (AREA.busy) return;
  AREA.tried.add(q); AREA.busy = true; AREA.msg = null; AREA.matches = []; done();
  let list = [], pdList = [];
  // In Pennsylvania, try PennDOT's municipal boundaries first. Nominatim (OpenStreetMap) is the fallback.
  if (isPA()) { try { pdList = await pdMuniFind(name, undefined, showAll); } catch (e) { console.warn(e); } }
  if (pdList.length === 1 && !showAll) { AREA.busy = false; setArea(pdList[0], q, true); done(); return; }
  try { list = [...pdList, ...await placeSearch(q)]; }
  catch (e) { console.warn(e); if (pdList.length) list = pdList; else { AREA.busy = false; if (loud) AREA.msg = { t: "err", text: `Couldn't reach the map lookup for ${q}. Check the internet connection. You can keep going and find it later.` }; done(); return; } }
  AREA.busy = false;
  if (!list.length) { if (loud) AREA.msg = { t: "err", text: `No boundary was found for ${q}. Check the spelling, the county and the state. You can keep going without it.` }; done(); return; }
  const best = bestMatch(list, name);
  if (best) setArea(best, q, true);
  else if (loud) AREA.msg = { t: "info", text: `More than one place matched ${q}. Pick the right one below.` };
  if (showAll || !best) AREA.matches = list.slice(0, 5);
  done();
}
function setArea(x, q, quiet) {
  if (!x || !x.boundary) return;
  S.area = { name: x.name || "", display: x.display || x.name || "", osm: x.osm || "", type: x.type || "", q: q || covQuery(), fetched: new Date().toISOString(), boundary: x.boundary, pd: x.pd || null };
  if (S.coverage && S.coverage.place?.kind !== "box" && S.coverage.place?.osm && x.osm && S.coverage.place.osm !== x.osm) { S.coverage = null; COV.memo = null; }
  MAP.fitKey = null; persist();
  if (!quiet) { if (typeof areaRefreshMsg === "function") areaRefreshMsg(); rMap(); if (typeof renderStepper === "function") renderStepper(); }
}
function nameCore(s) { return String(s || "").toLowerCase().replace(/\b(township|borough|city|town|village|of|the|twp|boro)\b/g, "").replace(/[^a-z]/g, ""); }
async function overpassRoads(bx) {
  const hw = COV_HW.join("|");
  const q = `[out:json][timeout:90];way["highway"~"^(${hw})$"]["access"!~"^(private|no)$"]["service"!~"^(driveway|parking_aisle|parking|drive-through)$"]["area"!="yes"](${bx.s},${bx.w},${bx.n},${bx.e});out tags geom;nwr["amenity"="townhall"](${bx.s},${bx.w},${bx.n},${bx.e});out center tags;`;
  let last = null;
  for (const url of OVERPASS) {
    try {
      const r = await fetchTimeout(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(q) }, 95000);
      if (!r.ok) { last = new Error(`${new URL(url).host} answered ${r.status}`); continue; }
      const d = await r.json();
      if (!Array.isArray(d.elements)) { last = new Error(`${new URL(url).host} sent no road data`); continue; }
      return { elements: d.elements, host: new URL(url).host };
    } catch (e) { last = new Error(`${new URL(url).host} did not answer`); }
  }
  throw last || new Error("No road network service answered");
}
function compactRoads(elements, bnd) {
  const r6 = v => Math.round(v * 1e6) / 1e6;
  return elements.filter(e => e.type === "way" && Array.isArray(e.geometry) && e.geometry.length > 1 && COV_HW.includes(e.tags?.highway))
    .filter(e => !/^(private|no)$/.test(e.tags.access || "") && !/^(driveway|parking_aisle|parking|drive-through)$/.test(e.tags.service || ""))
    .map(e => ({ id: e.id, n: String(e.tags.name || ""), r: String(e.tags.ref || ""), h: e.tags.highway, s: String(e.tags.service || ""), p: e.geometry.map(g => [r6(g.lat), r6(g.lon)]) }))
    .filter(covCounts).filter(w => wayPieces(w.p).some(p => inBoundary(p.samples[1], bnd)));
}
// The municipal building, when OpenStreetMap has it inside the boundary. Used as the default start of the drive days.
function townHall(elements, place) {
  const core = nameCore(place.name);
  const list = elements.filter(e => e.tags?.amenity === "townhall").map(e => ({ lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, name: String(e.tags.name || "Municipal building") }))
    .filter(h => Number.isFinite(h.lat) && Number.isFinite(h.lon) && inBoundary([h.lat, h.lon], place.boundary));
  if (!list.length) return null;
  const h = list.find(x => core && nameCore(x.name).includes(core)) || list[0];
  return { lat: Math.round(h.lat * 1e6) / 1e6, lon: Math.round(h.lon * 1e6) / 1e6, name: h.name };
}
// Fallback when Overpass doesn't answer: ask Nominatim for a town hall inside the boundary.
async function townHallSearch(place) {
  try {
    const bx = bndBox(place.boundary);
    const url = "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q: "town hall", format: "jsonv2", viewbox: `${bx.w},${bx.n},${bx.e},${bx.s}`, bounded: "1", limit: "10", "accept-language": "en" });
    const r = await fetchTimeout(url, { headers: { Accept: "application/json" } }, 15000); if (!r.ok) return null;
    const list = await r.json();
    const els = (Array.isArray(list) ? list : []).filter(x => x.type === "townhall").map(x => ({ lat: +x.lat, lon: +x.lon, tags: { amenity: "townhall", name: x.name || "" } }));
    return townHall(els, place);
  } catch (e) { return null; }
}
async function covLoadRoads(place) {
  const pa = isPA();
  COV.busy = true; COV.msg = { t: "info", text: pa ? `Getting the road lists for ${place.name} from PennDOT and OpenStreetMap. This can take up to a minute.` : `Getting the public road network for ${place.name}. This can take up to a minute.` }; covRefreshPanel();
  try {
    // In Pennsylvania, PennDOT's municipal boundary is the official one. Use it when the name points to one municipality.
    if (pa && (place.kind || "boundary") === "boundary" && !place.pd && !place.pick) {
      try { const m = await pdMuniFind(); if (m.length) place = { ...m[0], kind: "boundary" }; } catch (e) { console.warn(e); }
    }
    const [pdR, osmR] = await Promise.allSettled([
      pa ? pdRoads(place.boundary, place.pd?.code).then(r => { if (!r.local.length && !r.state.length) throw new Error("PennDOT has no roads inside this boundary"); return r; }) : Promise.resolve(null),
      overpassRoads(bndBox(place.boundary)).then(({ elements, host }) => ({ roads: compactRoads(elements, place.boundary), host, hall: townHall(elements, place) })),
    ]);
    const pd = pdR.status === "fulfilled" ? pdR.value : null, osm = osmR.status === "fulfilled" && osmR.value.roads.length ? osmR.value : null;
    if (pdR.status === "rejected") console.warn(pdR.reason);
    if (osmR.status === "rejected") console.warn(osmR.reason);
    if (!pd && !osm) throw (osmR.status === "rejected" ? osmR.reason : new Error("No public roads were found inside that boundary"));
    const pdErr = pa && !pd ? String(pdR.reason?.message || "PennDOT did not answer") : "", osmErr = !osm ? String(osmR.reason?.message || "No OpenStreetMap roads") : "";
    const prev = S.coverage;
    S.coverage = { v: 2, fetched: new Date().toISOString(), attribution: pd ? (osm ? PD.attr : PD.attrOnly) : COV_ATTR,
      source: [pd ? `PennDOT local roads and RMS state roads${place.pd ? `, boundary from PennDOT (${place.pd.code})` : ""}` : "", osm ? `OpenStreetMap roads from ${osm.host}` : ""].filter(Boolean).join("; "),
      place: { name: place.name, display: place.display || place.name, osm: place.osm || "", kind: place.kind || "boundary", pd: place.pd?.code || "" }, boundary: place.boundary,
      roads: osm ? osm.roads : [], pd: pd ? { local: pd.local, state: pd.state, muni: place.pd?.code || "" } : null, pdErr, osmErr,
      filter: covFilter(prev), hall: osm?.hall || (osm ? null : await townHallSearch(place)) };
    COV.memo = null; COV.cmemo = null; MAP.vis = { ...(MAP.vis || {}), cov: true }; COV.fit = true;
    const inside = (S.drives || []).some(d => d.gps.some(g => inBoundary([g[1], g[2]], place.boundary)));
    COV.msg = (S.drives || []).some(d => d.gps.length) && !inside
      ? { t: "err", text: `None of the drive GPS falls inside ${place.display || place.name}. This may be the wrong place. Pick another match or draw a box around the area.`, offer: true }
      : null;
    if ((place.kind || "boundary") === "boundary" && (!S.area || S.area.osm !== place.osm)) S.area = { name: place.name || "", display: place.display || place.name || "", osm: place.osm || "", type: place.type || "", q: covQuery(), fetched: new Date().toISOString(), boundary: place.boundary, pd: place.pd || null };
    MAP.fitKey = null;
    persist();
    toast(pd && osm ? "Coverage checked with PennDOT records and OpenStreetMap" : pd ? "Coverage checked with PennDOT records. OpenStreetMap didn't answer." : pa ? "Coverage checked with OpenStreetMap only. PennDOT didn't answer." : `Coverage checked: ${osm.roads.length} road pieces from OpenStreetMap`, 4000);
  } catch (e) {
    console.warn(e);
    COV.msg = { t: "err", text: `Couldn't get the road network (${e.message}). The road data service may be busy. Try again in a few minutes.`, retry: place, offer: true };
  } finally { COV.busy = false; }
  rMap(); if (typeof renderStepper === "function") renderStepper();
}
async function covCheck(force) {
  if (S.coverage && !force) { MAP.vis = { ...(MAP.vis || {}), cov: true }; COV.fit = true; COV.msg = null; rMap(); return; }
  if (S.area && S.area.boundary?.length && !COV.pick) { await covLoadRoads({ ...S.area, kind: "boundary" }); return; }
  const name = covPlaceName();
  if (!name) { COV.msg = { t: "err", text: "Type the municipality name in step 1 first, or draw a box on the map.", offer: true }; rMap(); return; }
  const q = covQuery();
  COV.busy = true; COV.msg = { t: "info", text: `Looking up the boundary for ${q}.` }; COV.matches = []; covRefreshPanel();
  let list = [];
  try { list = await placeSearch(q); }
  catch (e) { console.warn(e); COV.busy = false; COV.msg = { t: "err", text: `Couldn't look up the boundary for ${q}. Check the internet connection, or draw a box around the area on the map.`, offer: true }; rMap(); return; }
  COV.busy = false;
  const withPoly = list.filter(x => x.boundary);
  COV.matches = withPoly.slice(0, 5);
  if (!withPoly.length) { COV.msg = { t: "err", text: `No boundary was found for ${q}. Check the municipality, county and state in step 1, or draw a box around the area on the map.`, offer: true }; rMap(); return; }
  const best = bestMatch(withPoly, name);
  if (!best) { COV.msg = { t: "err", text: `The boundary lookup didn't find ${name} by name. Pick the right place from the list below, or draw a box.`, offer: true }; rMap(); return; }
  await covLoadRoads({ ...best, kind: "boundary" });
}
function covUseBox(a, b) {
  const s = Math.min(a.lat, b.lat), n = Math.max(a.lat, b.lat), w = Math.min(a.lng, b.lng), e = Math.max(a.lng, b.lng), r6 = v => Math.round(v * 1e6) / 1e6;
  if (llDist([s, w], [n, e]) > 60000) { COV.msg = { t: "err", text: "That box is too big. Draw a box around just the municipality.", offer: true }; COV.drawing = false; COV.corner = null; rMap(); return; }
  COV.drawing = false; COV.corner = null;
  covLoadRoads({ name: "Area drawn on the map", display: "Area drawn on the map", kind: "box", boundary: [[[[r6(s), r6(w)], [r6(s), r6(e)], [r6(n), r6(e)], [r6(n), r6(w)], [r6(s), r6(w)]]]] });
}

/* ---------- map layer and side panel ---------- */
function covLayer(m) {
  const res = covCompute(), g = L.layerGroup(); if (!res) return { g, res: null, bounds: null };
  if (!m.getPane("coverage")) { m.createPane("coverage"); m.getPane("coverage").style.zIndex = 390; }
  const C = S.coverage, pane = "coverage";
  C.boundary.forEach(poly => L.polygon(poly, { pane, color: "#0A2B50", weight: 2, dashArray: "2 6", fill: true, fillColor: "#0A2B50", fillOpacity: .03, interactive: false }).addTo(g));
  // Merge runs of pieces on the same way with the same status, so the map stays light.
  const runs = []; let cur = null;
  for (const p of res.pieces) {
    if (!p.show) { cur = null; continue; }
    if (cur && cur.way === p.way && cur.ok === p.ok) cur.line.push(...p.line.slice(1)); else runs.push(cur = { way: p.way, ok: p.ok, name: p.name, line: p.line.slice() });
  }
  runs.filter(r => r.ok).forEach(r => L.polyline(r.line, { pane, color: "#7f97ad", weight: 2.5, opacity: .9 }).addTo(g));
  runs.filter(r => !r.ok).forEach(r => L.polyline(r.line, { pane, color: "#D7191C", weight: 5, opacity: .95, dashArray: "9 7", lineCap: "butt" }).addTo(g).bindTooltip(`${esc(r.name)}: not driven`, { sticky: true }));
  const bx = bndBox(C.boundary);
  return { g, res, bounds: L.latLngBounds([bx.s, bx.w], [bx.n, bx.e]) };
}
function covTagHTML(x) { return covTags(x).map(t => `<span class="rtag ${t === "Liquid Fuels" ? "lf" : t === "State" ? "st" : ""}">${esc(t)}</span>`).join(""); }
function covPanelHTML() {
  const res = covCompute(), C = S.coverage, m = COV.msg;
  const msg = m ? `<div class="note ${m.t === "err" ? "cov-err" : ""}" role="status" style="margin:8px 0">${esc(m.text)}${COV.busy ? ` <span class="spin" aria-hidden="true"></span>` : ""}
    ${m.retry ? `<div style="margin-top:6px"><button class="btn sm" id="covRetry">Try again</button></div>` : ""}</div>` : "";
  const picks = (m?.offer || COV.pick) && COV.matches.length ? `<div class="small" style="margin:6px 0 4px"><b>Matches from the boundary lookup</b></div><div class="cov-picks">${COV.matches.map((x, i) => `<button class="cov-pick" data-pick="${i}">${esc(x.display)}<span class="muted"> · ${esc(x.type)}</span></button>`).join("")}</div>` : "";
  const draw = m?.offer || COV.pick ? `<div class="row" style="margin-top:8px"><button class="btn sec sm" id="covDraw">${COV.drawing ? "Cancel drawing" : "Draw a box on the map"}</button></div>${COV.drawing ? `<p class="small">${COV.corner ? "Now click the opposite corner." : "Click one corner of the area, then the opposite corner."}</p>` : ""}` : "";
  const pa = isPA();
  if (!res) return `<h3>Coverage</h3><p class="small muted" style="margin:0">${pa ? "Check coverage gets the municipal boundary and the public road list from PennDOT records, checks it against OpenStreetMap, and shows which roads no drive has covered yet." : "Check coverage gets the municipal boundary and public roads from OpenStreetMap and shows which roads no drive has covered yet."}</p>${msg}${picks}${draw}`;
  const notDriven = Math.max(0, res.total - res.driven), fname = COV_FILTER_NAME[res.filter];
  const warn = res.pdErr && pa ? `<div class="note cov-warn" role="status"><b>PennDOT road records couldn't be reached</b>, so this check uses OpenStreetMap only. State and local roads are guessed from route numbers. Tap <b>Refresh</b> later to try PennDOT again.</div>`
    : res.pd && res.osmErr ? `<div class="note cov-warn" role="status"><b>OpenStreetMap didn't answer</b>, so the Roads to confirm list isn't available this time. Coverage uses PennDOT records. Tap <b>Refresh</b> later to try again.</div>` : "";
  const seg = [["local", "Local only", res.localMiles], ["all", "All", res.localMiles + res.stateMiles], ["state", "State only", res.stateMiles]];
  const conf = res.confirm, nConf = conf ? conf.length : 0, showAllC = COV.allConfirm, confShown = conf ? (showAllC ? conf : conf.slice(0, 8)) : [];
  return `<h3>Coverage</h3>
    <div class="cov-big">${covLine(res)}</div>
    <div class="small muted">${notDriven >= .05 ? `${covMi(notDriven)} miles of ${fname} not driven on ${res.missed.length} street${res.missed.length === 1 ? "" : "s"}.` : `Every one of the ${fname} has been driven.`} A road counts as driven within about 50 ft of a drive GPS point.</div>
    <div class="small cov-src">${esc(covSourceNote(res))}</div>
    ${warn}
    <div class="small" style="margin:12px 0 4px"><b>Which roads to count</b></div>
    <div class="seg3 cov-filter" role="group" aria-label="Which roads to count">${seg.map(([k, l, mi_]) => `<button type="button" class="${res.filter === k ? "on" : ""}" data-covf="${k}" aria-pressed="${res.filter === k}">${l}<span>${covMi(mi_)} mi</span></button>`).join("")}</div>
    <div class="small muted" style="margin-top:6px">${res.pd ? "Local roads are the municipality's own roads in PennDOT's local road records. State roads are the ones PennDOT maintains." : "In PA, roads with an SR or PA number, and numbered primary, secondary and tertiary roads, are usually PennDOT's."}</div>
    <div class="legend" style="margin-top:8px"><div><span class="sw covmiss"></span>Not driven</div><div><span class="sw covok"></span>Driven</div><div><span class="sw covbnd"></span>Boundary</div></div>
    ${msg}${picks}${draw}
    ${res.missed.length ? `<div class="small" style="margin:12px 0 4px"><b>Streets not driven</b> <span class="muted">· miles missed</span></div><div class="cov-list">${res.missed.map((x, i) => `<button class="cov-st" data-st="${i}"><span class="cs-n">${esc(x.name)}<span class="cs-t">${covTagHTML(x)}</span></span><b>${mi(x.missed)}</b></button>`).join("")}</div>` : ""}
    ${conf ? `<div class="cov-conf"><div class="small" style="margin:14px 0 2px"><b>Roads to confirm</b> <span class="muted">· ${nConf ? `${nConf} found` : "none"}</span></div>
      <div class="small muted" style="margin-bottom:6px">${nConf ? "These roads are in one source but not the other. Check them on the ground or with the road superintendent before relying on the numbers." : "PennDOT records and OpenStreetMap agree on every road in the municipality."}</div>
      ${nConf ? `<div class="cov-list">${confShown.map((x, i) => `<button class="cov-st cov-cf" data-cf="${i}"><span class="cs-n">${esc(x.name)}<span class="cs-t">${covTagHTML(x)}</span><span class="cs-why">${esc(x.why)}</span></span><b>${mi(x.off)}</b></button>`).join("")}</div>
      ${nConf > 8 ? `<button type="button" class="linkbtn" id="covAllConf">${showAllC ? "Show fewer" : `Show all ${nConf}`}</button>` : ""}` : ""}</div>` : ""}
    <div class="small muted" style="margin-top:10px">${esc(C.place?.display || C.place?.name || "")}. Fetched ${new Date(C.fetched).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}.</div>
    <div class="small muted">${esc(res.attribution)}</div>
    ${res.pd || res.osm ? `<div class="small muted">Miles inside the boundary: ${res.pd ? `PennDOT Liquid Fuels ${covMi(res.localMiles)}, PennDOT state ${covMi(res.stateMiles)}` : `local ${covMi(res.localMiles)}, state ${covMi(res.stateMiles)}`}${res.osm ? `, OpenStreetMap ${covMi(res.osmMiles)}` : ""}.${res.privateMiles >= 0.05 ? ` PennDOT also lists ${covMi(res.privateMiles)} mi of private or unowned roads, not counted.` : ""}${res.nolfMiles >= 0.05 ? ` Local roads not on the Liquid Fuels list (${covMi(res.nolfMiles)} mi) are not counted.` : ""}${res.addedMiles >= 0.01 ? ` Roads you added in the plan step (${covMi(res.addedMiles)} mi) are counted.` : ""}</div>` : ""}
    <div class="row" style="margin-top:8px"><button class="btn sec sm" id="covRefresh" ${COV.busy ? "disabled" : ""}>Refresh</button><button class="btn sec sm" id="covWrong">Wrong place?</button></div>`;
}
function covRefreshPanel() { const p = $("#covPanel"); if (p) { p.innerHTML = covPanelHTML(); covBindPanel(); } const b = $("#bCov"); if (b) { b.disabled = COV.busy; b.textContent = COV.busy ? "Checking..." : "Check coverage"; } const o = $("#bCovOver"); if (o && COV.busy) o.closest(".map-over").hidden = true; }
function covBindPanel() {
  const res = covCompute();
  $$("[data-covf]").forEach(b => b.onclick = () => { S.coverage.filter = b.dataset.covf; S.coverage.hideState = b.dataset.covf === "local"; COV.memo = null; persist(); rMap(); });
  const ac = $("#covAllConf"); if (ac) ac.onclick = () => { COV.allConfirm = !COV.allConfirm; covRefreshPanel(); };
  const hl = x => { if (!x || !MAP.map || !x.lines.length) return; MAP.map.fitBounds(L.latLngBounds(x.lines.flat()).pad(0.25), { maxZoom: 17 });
    if (COV.hl) COV.hl.remove(); COV.hl = L.layerGroup(x.lines.map(l => L.polyline(l, { pane: "coverage", color: "#FFD400", weight: 11, opacity: .55 }))).addTo(MAP.map);
    const mh = $("#bigMap"); if (mh && window.innerWidth < 900) mh.scrollIntoView({ block: "center", behavior: "smooth" }); };
  $$("[data-cf]").forEach(b => b.onclick = () => hl(res?.confirm?.[+b.dataset.cf]));
  const rf = $("#covRefresh"); if (rf) rf.onclick = () => covCheck(true);
  const rt = $("#covRetry"); if (rt) rt.onclick = () => covLoadRoads(COV.msg.retry);
  const wr = $("#covWrong"); if (wr) wr.onclick = async () => {
    COV.pick = true;
    if (!COV.matches.length && covPlaceName()) { try { COV.matches = (await placeSearch(covQuery())).slice(0, 5); } catch { COV.msg = { t: "err", text: "Couldn't reach the boundary lookup. You can still draw a box on the map.", offer: true }; } }
    if (!COV.matches.length && !COV.msg) COV.msg = { t: "err", text: "No other matches. Check the county and state in step 1, or draw a box on the map.", offer: true };
    covRefreshPanel();
  };
  const dr = $("#covDraw"); if (dr) dr.onclick = () => { COV.drawing = !COV.drawing; COV.corner = null; rMap(); };
  $$("[data-pick]").forEach(b => b.onclick = () => { const x = COV.matches[+b.dataset.pick]; COV.pick = false; covLoadRoads({ ...x, kind: "boundary", pick: true }); });
  $$("[data-st]").forEach(b => b.onclick = () => hl(res?.missed[+b.dataset.st]));
}
function covMountDraw(m) {
  if (!COV.drawing) return;
  m.getContainer().style.cursor = "crosshair";
  m.on("click", e => {
    if (!COV.corner) { COV.corner = e.latlng; L.circleMarker(e.latlng, { radius: 6, color: "#D7191C" }).addTo(m); covRefreshPanel(); return; }
    L.rectangle(L.latLngBounds(COV.corner, e.latlng), { color: "#D7191C", weight: 2, fillOpacity: .05 }).addTo(m);
    covUseBox(COV.corner, e.latlng);
  });
}

/* ---------- words and rows for the report, Excel and the HTML report ---------- */
function covMethodText(cv) {
  const place = cv.place || "the municipality";
  let t = `${cv.line}, counting ${cv.filterName}. A road counts as driven where it lies within about 50 ft of a drive GPS point. `;
  if (cv.pd) t += `The road list comes from PennDOT records for ${place}${cv.osm ? ", checked against OpenStreetMap" : ""}. Inside the boundary PennDOT lists ${covMi(cv.localMiles)} miles of local roads on the Liquid Fuels list and ${covMi(cv.stateMiles)} miles of state roads${cv.osm ? `, and OpenStreetMap shows ${covMi(cv.osmMiles)} miles of public roads` : ""}.${cv.privateMiles >= 0.05 ? ` PennDOT also lists ${covMi(cv.privateMiles)} miles of private or unowned roads with no township route number; these are not counted.` : ""}${cv.nolfMiles >= 0.05 ? ` Local roads not on the Liquid Fuels list (${covMi(cv.nolfMiles)} miles) are not counted.` : ""}${cv.addedMiles >= 0.01 ? ` Roads added in the plan step (${covMi(cv.addedMiles)} miles) are counted.` : ""}`;
  else t += `Public roads come from OpenStreetMap for ${place}${cv.filter === "local" ? `, with state routes left out (${covMi(cv.stateMiles)} mi)` : ""}.${cv.pdErr ? " PennDOT road records couldn't be reached when the check ran, so state and local roads are told apart by their route numbers." : ""}`;
  if (cv.pd && cv.osmErr) t += " OpenStreetMap didn't answer when the check ran, so there is no Roads to confirm list.";
  return t;
}
const covYesNo = v => (v === true ? "Yes" : v === false ? "No" : "");
const covKind = x => (x.cat === "state" ? "State" : "Local");
function covMissedRows(cv) { return cv.missed.map(x => [x.name, x.ref || "", covKind(x), covYesNo(x.lf), x.src || "", x.missed, x.total]); }
function covConfirmRows(cv) { return (cv.confirm || []).map(x => [x.name, x.ref || "", covKind(x), x.why, x.off]); }
