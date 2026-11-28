/* Road Rater: drive files from the phone capture page, GPS tracks per segment, and the road map.
   Drive files hold the GPS track and the street marks. Video stays on the user's computer. */
const MAP = { map: null, mini: null, miniDot: null, miniSeg: null, layer: null };
const TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

function geoDist(a, b) { const R = 6371000, k = Math.PI / 180, dLa = (b[1] - a[1]) * k, dLo = (b[2] - a[2]) * k; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * k) * Math.cos(b[1] * k) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
function gpsMiles(pts) { let m = 0; for (let i = 1; i < pts.length; i++) m += geoDist(pts[i - 1], pts[i]); return m / 1609.344; }
function normRoad(s) { return String(s || "").toLowerCase().replace(/\b(street|st|avenue|ave|road|rd|drive|dr|lane|ln|boulevard|blvd|court|ct|place|pl|alley|aly)\b\.?/g, "").replace(/[^a-z0-9]+/g, ""); }

function sanitizeDrive(d) {
  const n = v => { v = Number(v); return Number.isFinite(v) ? v : null; }, str = v => (v == null ? "" : String(v));
  return { id: str(d.id || uid()).replace(/[^a-z0-9]/gi, "") || uid(), video: str(d.video), municipality: str(d.municipality), driver: str(d.driver), started: str(d.started), quality: str(d.quality), duration: Math.max(0, n(d.duration) || 0), practice: !!d.practice,
    gps: (Array.isArray(d.gps) ? d.gps : []).filter(g => Array.isArray(g) && n(g[0]) != null && Math.abs(n(g[1])) <= 90 && Math.abs(n(g[2])) <= 180).map(g => [n(g[0]), n(g[1]), n(g[2]), n(g[3]) ?? 0, n(g[4])]),
    flags: (Array.isArray(d.flags) ? d.flags : []).filter(f => f && n(f.t) != null).map(f => ({ t: n(f.t), lat: n(f.lat), lon: n(f.lon), note: str(f.note), road: str(f.road) })) };
}
function driveFor(s) { if (!S.drives?.length || !s.video) return null; const k = normName(s.video); return S.drives.find(d => normName(d.video) === k) || null; }
function segTrack(s) {
  const d = driveFor(s), c = clipOf(s); if (!d || !c) return null;
  const end = c.end ?? d.duration ?? Infinity;
  const pts = d.gps.filter(g => g[0] >= c.start - 0.5 && g[0] <= end + 0.5);
  return pts.length >= 2 ? pts : null;
}
function posAt(d, t) {
  const g = d.gps; if (!g.length) return null;
  let lo = 0, hi = g.length - 1; if (t <= g[0][0]) return g[0]; if (t >= g[hi][0]) return g[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (g[m][0] <= t) lo = m; else hi = m; }
  const a = g[lo], b = g[hi], f = (t - a[0]) / (b[0] - a[0] || 1);
  return [t, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

// Import a drive file: keep the track, then link each marked street to a segment (or add one).
function importDrive(raw) {
  const d = sanitizeDrive(raw);
  if (raw.walk) { if (!S.project.municipality && d.municipality) S.project.municipality = d.municipality; const tags = importDriveAssets(raw, d); persist(); return { linked: 0, added: 0, tags, flags: 0, points: d.gps.length, video: "", walk: true }; }
  S.drives = (S.drives || []).filter(x => normName(x.video) !== normName(d.video)); S.drives.push(d);
  if (!S.project.municipality && d.municipality) S.project.municipality = d.municipality;
  let linked = 0, added = 0;
  for (const m of Array.isArray(raw.segments) ? raw.segments : []) {
    const road = String(m.road || "").trim(); if (!road) continue;
    const lim = String(m.limits || "").trim();
    let s = (m.id && S.segments.find(x => x.id === m.id)) || (m.code && S.segments.find(x => x.code && x.code === m.code))
      || S.segments.find(x => normRoad(x.road) === normRoad(road) && lim && x.limits.toLowerCase() === lim.toLowerCase());
    if (!s) { const c = S.segments.filter(x => normRoad(x.road) === normRoad(road)); if (c.length === 1 && !lim) s = c[0]; else s = c.find(x => !x.video && !lim); }
    let fromPlan = false;
    if (!s && m.code && S.route) { const x = S.route.segs.find(z => z.id === m.code); if (x) { s = planSeg(x); S.segments.push(s); added++; fromPlan = true; } }
    if (!s) { s = { id: uid(), code: nextCode(), road, limits: lim, video: "", vtime: "", distress: "", notes: "", nr: false, miles: 0, surface: "asphalt", cls: "Local", importance: 1, r: null, photos: [] }; S.segments.push(s); added++; } else if (!fromPlan) linked++;
    s.video = d.video; s.cs = Math.round((+m.start || 0) * 10) / 10; s.ce = m.end != null ? Math.round(+m.end * 10) / 10 : null;
    s.vtime = `${fmtClipTime(s.cs)}-${s.ce != null ? fmtClipTime(s.ce) : "end"}`;
    if (m.auto) s.auto = true; else delete s.auto;
    const tr = segTrack(s); if (tr && !(+s.miles > 0)) s.miles = Math.round(gpsMiles(tr) * 100) / 100;
  }
  const tags = importDriveAssets(raw, d);
  // With a plan, the GPS also finds planned streets that weren't marked on the phone.
  if (S.route && d.gps.length > 4 && typeof planMatchDrives === "function") planMatchDrives(true);
  persist();
  if (typeof MAP !== "undefined") MAP.fitKey = null;
  return { linked, added, tags, flags: d.flags.length, points: d.gps.length, video: d.video };
}
/* Drives recorded with the capture page in this same browser or Home Screen app.
   They live in the capture page's on-device storage, so the rating app can read them directly. */
function capDB() {
  return new Promise((ok, no) => { const idb = self["indexed" + "DB"]; if (!idb) return no(); const q = idb.open("rr-capture", 1);
    q.onupgradeneeded = () => { q.result.createObjectStore("drives", { keyPath: "id" }); q.result.createObjectStore("chunks"); };
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
}
async function phoneDrives() {
  try { const d = await capDB(); return await new Promise(ok => { const q = d.transaction("drives").objectStore("drives").getAll(); q.onsuccess = () => ok((q.result || []).filter(m => m.status === "done")); q.onerror = () => ok([]); }); }
  catch (e) { return []; }
}
function phoneDriveFile(m) {
  const safe = x => (x || "Drive").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, ""), dt = new Date(m.started), p2 = n => String(n).padStart(2, "0");
  const base = `${safe(m.muni)}-${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}-${p2(dt.getHours())}${p2(dt.getMinutes())}`, r = x => Math.round(x * 10) / 10;
  const common = { type: "road-rater-drive", v: 1, municipality: m.muni, driver: m.driver, quality: m.qual ? m.qual + "p" : "", started: m.started, duration: r(m.duration || 0), practice: !!m.practice, gps: m.gps || [], flags: m.flags || [], assets: m.assets || [] };
  if (m.walk) return { ...common, walk: true, video: "", segments: [] };
  return { ...common, video: `${base}.${m.ext}`, segments: (m.segs || []).map(x => ({ id: x.id || "", code: x.code || "", road: x.road, limits: x.limits || "", start: r(x.start), end: x.end == null ? r(m.duration || x.start) : r(x.end), ...(x.auto ? { auto: true } : {}) })) };
}
async function loadPhoneDrives() {
  const list = await phoneDrives();
  if (!list.length) { toast("No drives saved on this device. Record one on the phone capture page first."); return 0; }
  const out = [];
  for (const m of list) { out.push(importDrive(phoneDriveFile(m))); if (!m.walk) await phoneAttachVideo(m); S.phoneIn = [...new Set([...(S.phoneIn || []), m.id])]; }
  VID.key = null;
  const L2 = out.reduce((a, r) => a + r.linked, 0), A = out.reduce((a, r) => a + r.added, 0), G = out.reduce((a, r) => a + r.tags, 0), P = out.reduce((a, r) => a + r.points, 0);
  toast(`${out.length} drive${out.length === 1 ? "" : "s"} loaded from this device: ${L2 + A} street segment${L2 + A === 1 ? "" : "s"}${G ? `, ${G} tags` : ""}${P ? "" : ". No GPS was recorded, so nothing can go on the map"}`, 5000);
  MAP.fitKey = null; renderAll(); return out.length;
}
/* ---------- the project and the phone capture page on the same device ----------
   The street list goes to the capture page through browser storage, and drives recorded there come back by themselves. */
const PROJ_KEY = "rrproj", PH = { busy: false, again: false, undo: null, t: 0 };
function projPid() { if (!S.project.pid) S.project.pid = uid(); return S.project.pid; }
function projShare() {
  try {
    const st = self["local" + "Storage"];
    if (!hasProject()) { st.removeItem(PROJ_KEY); return; }
    st.setItem(PROJ_KEY, JSON.stringify({ type: "road-rater-project", v: 1, pid: projPid(), municipality: S.project.municipality, brand: brandOf().id, made: new Date().toISOString(),
      segs: S.segments.map(s => ({ id: s.id, code: s.code, pid: s.pid || "", road: s.road, limits: s.limits, filmed: !!s.video, rated: !!(s.nr || s.r?.final) })) }));
  } catch (e) { console.warn("street list not shared", e); }
}
const normMuni = x => String(x || "").toLowerCase().replace(/\b(township|twp|borough|boro|city|town|village|of)\b/g, "").replace(/[^a-z0-9]/g, "");
// A drive belongs to this project when it was recorded with this project's street list, or in the same municipality.
function phoneMine(m) { if (m.pid && S.project.pid && m.pid === S.project.pid) return true; const a = normMuni(m.muni); return !!a && a === normMuni(S.project.municipality); }
async function phoneVideoFile(m) {
  try {
    const db = await capDB(), ch = await new Promise(ok => { const q = db.transaction("chunks").objectStore("chunks").getAll(IDBKeyRange.bound(m.id + ":", m.id + ":\uffff")); q.onsuccess = () => ok(q.result || []); q.onerror = () => ok([]); });
    if (!ch.length) return null; const type = m.mime || "video/" + m.ext;
    return new File([new Blob(ch, { type })], phoneDriveFile(m).video, { type });
  } catch (e) { return null; }
}
// The video stays on the device, so it is attached again each time the project opens here.
async function phoneAttachVideo(m) {
  const name = phoneDriveFile(m).video; if (VID.files.has(normName(name))) return false;
  const f = await phoneVideoFile(m); if (!f) return false; addVideos([f]); return true;
}
const plural2 = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
async function phoneAutoCheck() {
  if (PH.busy) { PH.again = true; return; }
  if (!hasProject()) return;
  PH.busy = true;
  try {
    const list = (await phoneDrives()).sort((a, b) => String(a.started).localeCompare(String(b.started)));
    if (!list.length) return;
    const has = m => !m.walk && (S.drives || []).some(d => normName(d.video) === normName(phoneDriveFile(m).video));
    let vids = 0;
    for (const m of list) if (has(m) && await phoneAttachVideo(m)) vids++;
    const seen = new Set(S.phoneIn || []), fresh = list.filter(m => !seen.has(m.id) && !has(m) && phoneMine(m));
    if (!fresh.length) { if (vids) { VID.key = null; renderAll(); } return; }
    const snap = JSON.stringify({ segments: S.segments, drives: S.drives, assets: S.assets, route: S.route, phoneIn: S.phoneIn || [] }), addedVids = [];
    const lines = []; let firstSeg = null;
    for (const m of fresh) {
      const f = phoneDriveFile(m), r = importDrive(f);
      if (!m.walk && await phoneAttachVideo(m)) addedVids.push(normName(f.video));
      const assets = m.assets || [], flags = m.flags || [];
      if (m.walk) { lines.push(`Walk: ${plural2(r.tags, "tag")}`); continue; }
      for (const x of f.segments) {
        const z = S.segments.find(q => normName(q.video) === normName(f.video) && Math.abs((+q.cs || 0) - x.start) < 0.2), tr = z && segTrack(z), miles = tr ? gpsMiles(tr) : 0; if (z && !firstSeg) firstSeg = z.id;
        const on = a => (a.road || "") === x.road, sg = assets.filter(a => on(a) && a.type === "sign").length, il = assets.filter(a => on(a) && a.type === "inlet").length, is = flags.filter(on).length;
        lines.push(`${x.road}: ${addedVids.includes(normName(f.video)) ? "video added" : "video times added"}${miles ? `, ${miles.toFixed(2)} mi` : ""}${sg ? `, ${plural2(sg, "sign")}` : ""}${il ? `, ${plural2(il, "inlet")}` : ""}${is ? `, ${plural2(is, "road issue")}` : ""}`);
      }
      if (!f.segments.length) lines.push(`A drive with no road picked: ${plural2(assets.length, "tag")}. Set the road for it on the Rate streets step.`);
    }
    S.phoneIn = [...new Set([...(S.phoneIn || []), ...fresh.map(m => m.id)])];
    PH.undo = { snap, vids: addedVids };
    persist(); VID.key = null; if (typeof MAP !== "undefined") MAP.fitKey = null; renderAll();
    phoneNote(lines, fresh.length, firstSeg);
  } finally { PH.busy = false; if (PH.again) { PH.again = false; setTimeout(phoneAutoCheck, 50); } }
}
function phoneNote(lines, n, segId) {
  let el = document.getElementById("impNote"); if (!el) { el = document.createElement("div"); el.id = "impNote"; el.className = "imp-note"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  const many = lines.length > 6;
  el.innerHTML = `<div class="imp-h"><b>${n === 1 ? "Your drive from this phone is in" : `${n} drives from this phone are in`}</b><button type="button" class="imp-x" data-x aria-label="Close">Close</button></div>
    <ul>${(many ? lines.slice(0, 5) : lines).map(l => `<li>${esc(l)}</li>`).join("")}${many ? `<li>and ${lines.length - 5} more roads</li>` : ""}</ul>
    <p class="small muted">Nothing was rated. The ratings are still yours to set.</p>
    <div class="row"><button type="button" class="btn sec sm" data-undo>Undo</button><button type="button" class="btn sm" data-rate>Rate these roads</button></div>`;
  el.hidden = false;
  el.querySelector("[data-x]").onclick = () => { el.hidden = true; };
  el.querySelector("[data-rate]").onclick = () => { el.hidden = true; if (segId && S.segments.some(x => x.id === segId)) ui.sel = segId; go("rate"); };
  el.querySelector("[data-undo]").onclick = () => { phoneUndo(); el.hidden = true; };
  clearTimeout(PH.t); PH.t = setTimeout(() => { el.hidden = true; }, 60000);
}
function phoneUndo() {
  const u = PH.undo; if (!u) return; PH.undo = null;
  const o = JSON.parse(u.snap); S.segments = o.segments; S.drives = o.drives; S.assets = o.assets; S.route = o.route;
  // the drive stays marked as seen, so it doesn't come straight back. The Load drives from this device button still brings it in.
  for (const k of u.vids) { const f = VID.files.get(k); if (f) { try { URL.revokeObjectURL(f.url); } catch (e) {} VID.files.delete(k); } }
  persist(); VID.key = null; if (typeof MAP !== "undefined") MAP.fitKey = null; renderAll();
  toast("Undone. To bring the drive back, use Load drives from this device on the Add drives step.", 5000);
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") phoneAutoCheck(); });
window.addEventListener("focus", () => phoneAutoCheck());
// Opening the capture page: share the street list first. On a phone, open it in the same tab; its Rating app link comes back here.
function captureSameTab() { return matchMedia("(max-width: 760px)").matches || matchMedia("(display-mode: standalone)").matches || !!navigator.standalone || /iPhone|iPad|Android/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1); }
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest('a[href^="capture.html"]'); if (!a) return;
  projShare();
  if (captureSameTab()) { e.preventDefault(); const go2 = () => { location.href = a.getAttribute("href"); }; (typeof autoWrite === "function" ? autoWrite() : Promise.resolve()).then(go2, go2); }
}, true);
async function readDriveFiles(files) {
  const out = [];
  for (const f of files) {
    if (!/\.json$/i.test(f.name)) continue;
    try { const d = JSON.parse(await f.text()); if (d.type === "road-rater-drive") out.push(importDrive(d)); } catch {}
  }
  if (out.length) {
    const L = out.reduce((a, r) => a + r.linked, 0), A = out.reduce((a, r) => a + r.added, 0);
    const G = out.reduce((a, r) => a + r.tags, 0);
    toast(`${out.length} file${out.length === 1 ? "" : "s"} loaded: ${L} segment${L === 1 ? "" : "s"} linked${A ? `, ${A} added` : ""}${G ? `, ${G} sign and inlet tag${G === 1 ? "" : "s"}` : ""}`);
  }
  return out.length;
}

/* ---------- map tab ---------- */
function lineStyle(s) {
  const r = s.nr ? null : s.r?.final;
  return r ? { color: RATING_COLORS[r], weight: 7, opacity: 1 } : { color: "#7d8a96", weight: 5, opacity: .9, dashArray: "6 8" };
}
// Plain-language legend, so nobody has to guess what a line means.
function legendHTML(mode, cov) {
  const it = [];
  if (mode !== "muni") it.push(`<div><span class="sw drv-sw"></span>Thin blue line: the route you drove</div>`);
  if (mode === "review" || mode === "drives") {
    it.push(...[[5, "Excellent"], [4, "Good"], [3, "Fair"], [2, "Poor"], [1, "Failed"]].map(([r, l]) => `<div><span class="sw" style="background:${RATING_COLORS[r]}"></span>Rated ${r}: ${l}</div>`));
    it.push(`<div><span class="sw dash"></span>Gray dashes: not rated yet</div>`);
  }
  if (cov) it.push(`<div><span class="sw covmiss"></span>Red dashes: not driven yet</div>`, `<div><span class="sw covok"></span>Gray line: driven</div>`);
  it.push(`<div><span class="sw covbnd"></span>Dotted outline: municipal boundary</div>`);
  return `<div class="legend plain">${it.join("")}</div>`;
}
function areaBoundary() { return S.area?.boundary?.length ? S.area.boundary : S.coverage?.place?.kind !== "box" && S.coverage?.boundary?.length ? S.coverage.boundary : null; }
/* One map, shown inside the steps. mode: muni | drives | coverage | review */
function mapView(host, mode) {
  if (!host) return;
  $$(".map-host, #revBody").forEach(h => { if (h !== host && h.querySelector(".bigmap")) h.innerHTML = ""; });
  MAP.host = host; MAP.mode = mode; MAP.amk = {}; host.dataset.mode = mode;
  const withTrack = S.segments.filter(segTrack), drives = S.drives || [], gpsDrives = drives.filter(d => d.gps.length > 1);
  const flags = drives.flatMap(d => d.flags.filter(f => f.lat != null).map(f => ({ ...f, video: d.video })));
  const assets = (S.assets || []).filter(a => a.lat != null);
  const showCov = mode === "coverage" && !!S.coverage;
  let side = "";
  if (mode === "coverage") side = `<div class="card map-side">${noticeHTML()}${S.coverage ? "" : `<button type="button" class="btn teal big wide" id="bCov" ${COV.busy ? "disabled" : ""}>Check coverage</button>`}<div id="covPanel">${covPanelHTML()}</div><details class="fold-plain" ${window.innerWidth > 700 ? "open" : ""}><summary>What the lines mean</summary>${legendHTML(mode, true)}</details></div>`;
  else if (mode === "review") side = `<div class="card map-side">${noticeHTML()}<h3>On the map</h3><p class="small">${withTrack.length} of ${plural(S.segments.length, "street")} ${withTrack.length === 1 ? "has" : "have"} GPS${gpsDrives.length ? ` from ${plural(gpsDrives.length, "drive")}` : ""}.${assets.length ? ` ${assets.filter(a => a.type === "sign").length} signs and ${assets.filter(a => a.type === "inlet").length} inlets.` : ""} Tap a street to see its rating.</p>${legendHTML(mode, false)}${S.segments.length && withTrack.length < S.segments.length ? `<p class="small muted" style="margin-top:12px">Streets without GPS stay off the map. They still count everywhere else.</p>` : ""}</div>`;
  const solo = mode === "muni" || mode === "drives";
  host.innerHTML = `<div class="map-wrap ${solo ? "solo" : ""}"><div class="map-main"><div id="bigMap" class="bigmap" role="region" aria-label="Map of the municipality and its streets"></div><div class="map-over" id="mapOver" hidden></div><button type="button" class="map-btn" id="bFitAll" hidden>Show whole area</button></div>${side}</div>${solo && mode === "drives" ? `<details class="fold-plain"><summary>What the lines mean</summary>${legendHTML(mode, false)}</details>` : ""}`;
  if (mode === "coverage") { const bc = $("#bCov", host); if (bc) bc.onclick = () => covCheck(false); covBindPanel(); }
  const over = (title, text, btn, cls) => { const o = $("#mapOver", host); o.hidden = false; o.innerHTML = `<div class="mo-card${cls ? " " + cls : ""}"${cls ? ' role="alert"' : ""}><div class="mo-t">${title}</div><p>${text}</p>${btn ? `<button type="button" class="btn big" ${btn[0] ? `data-go="${btn[0]}"` : ""} ${btn[2] ? `id="${btn[2]}"` : ""}>${btn[1]}</button>` : ""}</div>`; };
  if (!window.L) { $("#bigMap", host).innerHTML = `<div class="empty">The map didn't load. Check the internet connection, then reload the page.</div>`; return; }
  if (MAP.map) { try { MAP.map.stop(); MAP.map.off(); MAP.map.remove(); } catch (e) {} MAP.map = null; }
  const m = MAP.map = L.map($("#bigMap", host), { scrollWheelZoom: mode !== "muni" && mode !== "drives", zoomSnap: 0.25, tap: true });
  L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTR }).addTo(m);
  if (S.project.notice && mode === "review") { const nc = L.control({ position: "bottomleft" }); nc.onAdd = () => { const d = L.DomUtil.create("div", "map-notice"); d.textContent = S.project.notice; return d; }; nc.addTo(m); }
  const data = [], segL = L.layerGroup(), signL = L.layerGroup(), inletL = L.layerGroup(), flagL = L.layerGroup();
  MAP.vis = { seg: true, sign: true, inlet: true, flag: true, cov: true, ...(MAP.vis || {}) };
  // Boundary first, under everything else.
  const bnd = areaBoundary(); let areaBounds = null;
  if (bnd) { const bx = bndBox(bnd); areaBounds = L.latLngBounds([bx.s, bx.w], [bx.n, bx.e]);
    if (!showCov) bnd.forEach(poly => L.polygon(poly, { color: "#0A2B50", weight: 2.5, dashArray: "2 6", fill: true, fillColor: "#0A2B50", fillOpacity: mode === "muni" ? .06 : .03, interactive: false }).addTo(m)); }
  const cov = showCov ? covLayer(m) : { g: L.layerGroup(), res: null, bounds: null }, covL = cov.g;
  const groups = { seg: segL, sign: signL, inlet: inletL, flag: flagL, cov: covL };
  if (mode !== "muni") {
    gpsDrives.forEach(d => { const ll = d.gps.map(g => [g[1], g[2]]); data.push(...ll); L.polyline(ll, { color: "#1f5fa8", weight: 3, opacity: .55 }).addTo(segL); });
    if (mode !== "coverage") withTrack.forEach(s => {
      const ll = segTrack(s).map(g => [g[1], g[2]]); data.push(...ll);
      L.polyline(ll, { color: "#fff", weight: 11, opacity: .9 }).addTo(segL);
      const r = s.nr ? null : s.r?.final, t = r ? T(r) : null;
      L.polyline(ll, lineStyle(s)).addTo(segL).bindPopup(`<div class="pop"><div class="small muted">${esc(s.code)}</div><b>${esc(s.road)}</b><div class="small">${esc(segLimits(s))}${s.miles ? ` · ${mi(s.miles)} mi` : ""}</div>
        <div style="margin:6px 0">${s.nr ? nrChip() + " Needs a new video" : r ? `${chip(r)} ${esc(t.cond)} · ${esc(t.t)}<div class="small muted">${esc(t.window)}</div>` : "Not rated yet"}</div>
        <button type="button" class="btn" data-goseg="${s.id}">${r ? "Change the rating" : "Rate this street"}</button></div>`);
    });
    if (mode === "review") {
      assets.forEach(a => { data.push([a.lat, a.lon]); MAP.amk = MAP.amk || {}; MAP.amk[a.id] = L.marker([a.lat, a.lon], { icon: assetIcon(a), title: `${a.code} ${assetLabel(a)}` }).addTo(a.type === "sign" ? signL : inletL).bindPopup(assetPopup(a)); });
      flags.forEach(f => { data.push([f.lat, f.lon]); L.circleMarker([f.lat, f.lon], { radius: 9, color: "#fff", weight: 2, fillColor: "#E8A33D", fillOpacity: 1 }).addTo(flagL).bindPopup(`<b>${esc(f.note)}</b><div class="small">${f.road ? esc(f.road) + " · " : ""}${esc(f.video)} at ${fmtClipTime(f.t)}</div>`); });
    }
  }
  Object.entries(groups).forEach(([k, g]) => { if (MAP.vis[k] || k === "cov") g.addTo(m); });
  if (mode === "review" && (assets.length || flags.length)) {
    const ctl = L.control.layers(null, { "Streets": segL, ...(assets.some(a => a.type === "sign") ? { "Signs": signL } : {}), ...(assets.some(a => a.type === "inlet") ? { "Stormwater inlets": inletL } : {}), ...(flags.length ? { "Road issues": flagL } : {}) }, { collapsed: window.innerWidth < 900, position: "topright" }).addTo(m);
    m.on("overlayadd overlayremove", e => { const k = Object.keys(groups).find(k => groups[k] === e.layer); if (k) MAP.vis[k] = e.type === "overlayadd"; });
    ctl.getContainer().setAttribute("aria-label", "Show or hide things on the map");
  }
  if (cov.res) m.attributionControl.addAttribution(esc(cov.res.attribution || COV_ATTR));
  // Where to look: never the regional default when there is a place or data.
  let target = null;
  if (cov.bounds) target = cov.bounds.pad(0.03);
  else if (mode === "muni") target = areaBounds ? areaBounds.pad(0.04) : null;
  else { const b = data.length ? L.latLngBounds(data) : null; target = b && areaBounds ? b.extend(areaBounds) : b || areaBounds; if (target) target = target.pad(0.05); }
  const key = [mode, S.area?.osm || "", data.length, cov.res ? 1 : 0].join("|");
  if (MAP.fitKey === key && MAP.view) m.setView(MAP.view.c, MAP.view.z);
  else if (target) m.fitBounds(target, { maxZoom: 16 });
  else m.setView([40.9, -77.8], 7);
  MAP.fitKey = key;
  m.on("moveend", () => { MAP.view = { c: m.getCenter(), z: m.getZoom() }; });
  MAP.view = { c: m.getCenter(), z: m.getZoom() };
  if (target) { const fb = $("#bFitAll", host); fb.hidden = false; fb.onclick = () => m.fitBounds(target, { maxZoom: 16 }); }
  // What to do when the map has nothing to show yet.
  const hasName = !!covPlaceName();
  if (!target) {
    if (hasName && !S.area && !AREA.busy && !AREA.tried.has(covQuery())) setTimeout(() => areaFind(false), 0);
    if (AREA.busy) over("Finding the municipality", "The map will zoom in as soon as it's found.");
    else if (mode === "muni") over(hasName ? "Tap Find on the map" : "Type the municipality name", hasName ? "The map zooms to the municipality and draws its boundary." : "Type the name, then tap Find on the map. The map zooms to it and draws the boundary.");
    else over("Nothing on the map yet", hasName ? "The municipality wasn't found on the map yet. Check the name in step 1." : "Type the municipality name in step 1 and the map zooms to it.", ["muni", "Go to step 1: Municipality"]);
  } else if (mode === "drives" && !gpsDrives.length) over("No drives on the map yet", "Load the drive files from the phone capture page. Each drive shows up here as a blue line.");
  else if (mode === "coverage" && !S.coverage && gpsDrives.length && COV.msg?.t === "err") over("Coverage check didn't work", COV.msg.retry ? "The road data service didn't answer. It may be busy. Wait a minute, then tap Try again." : esc(COV.msg.text), [null, "Try again", "bCovOver"], "mo-err");
  else if (mode === "coverage" && !S.coverage && gpsDrives.length) over("Ready to check coverage", "The app compares your drives with every public road in the municipality and marks the ones you missed in red.", [null, "Check coverage", "bCovOver"]);
  else if (mode === "review" && !withTrack.length) over("No streets with GPS yet", "Streets show up here when they come from a drive with GPS. Ratings still count in the summary and the report.", ["drives", "Go to step 3: Add drives"]);
  const co = $("#bCovOver", host); if (co) co.onclick = () => { const r = COV.msg?.t === "err" && COV.msg.retry; if (r) covLoadRoads(r); else covCheck(false); };
  const mo = $("#mapOver", host); if (mo && !mo.hidden) { const close = document.createElement("button"); close.type = "button"; close.className = "mo-x"; close.setAttribute("aria-label", "Hide this message"); close.textContent = "Hide"; close.onclick = () => { mo.hidden = true; }; mo.firstElementChild.appendChild(close); }
  COV.fit = false; COV.hl = null; if (mode === "coverage") covMountDraw(m);
  if (MAP.focus && MAP.amk?.[MAP.focus]) { const mk = MAP.amk[MAP.focus], a = assets.find(x => x.id === MAP.focus); if (a) { (a.type === "sign" ? signL : inletL).addTo(m); MAP.vis[a.type] = true; m.setView(mk.getLatLng(), 18); setTimeout(() => mk.openPopup(), 120); } }
  MAP.focus = null;
  m.on("popupopen", e => { const b = e.popup.getElement().querySelector("[data-goseg]"); if (b) b.onclick = () => { ui.sel = b.dataset.goseg; go("rate"); };
    const g = e.popup.getElement().querySelector("[data-goasset]"); if (g) g.onclick = () => { AST.focus = g.dataset.goasset; AST.type = "all"; AST.cond = "all"; AST.q = ""; go("assets"); }; });
  setTimeout(() => { if (MAP.map === m) m.invalidateSize(); }, 60);
}
// Redraw the map in whichever step is showing it.
function rMap() {
  const h = MAP.host;
  if (h && h.isConnected && h.closest("section")?.classList.contains("active")) { if (MAP.mode === "coverage" && ui.tab === "coverage") { const y = window.scrollY; rCoverage(); window.scrollTo(0, y); } else mapView(h, MAP.mode); }
  else if (MAP.map && !(h && h.isConnected)) { try { MAP.map.stop(); MAP.map.off(); MAP.map.remove(); } catch (e) {} MAP.map = null; }
}

/* ---------- mini map on the Rate tab, synced to the video ---------- */
function miniMapHTML(s) { return segTrack(s) ? `<div class="minimap-wrap"><div id="miniMap" class="minimap" aria-label="Where this clip was filmed"></div><div class="small muted">GPS track for this clip. The dot follows the video.</div></div>` : ""; }
function mountMiniMap(s) {
  if (MAP.mini) { MAP.mini.remove(); MAP.mini = null; }
  const box = $("#miniMap"), tr = segTrack(s), d = driveFor(s); if (!box || !tr || !window.L) return;
  const m = MAP.mini = L.map(box, { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
  L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTR }).addTo(m);
  const ll = tr.map(g => [g[1], g[2]]);
  L.polyline(d.gps.map(g => [g[1], g[2]]), { color: "#0A2B50", weight: 2, opacity: .3 }).addTo(m);
  L.polyline(ll, { color: "#fff", weight: 9 }).addTo(m); L.polyline(ll, { ...lineStyle(s), weight: 5 }).addTo(m);
  (S.assets || []).filter(a => a.lat != null && normName(a.video) === normName(d.video)).forEach(a => L.marker([a.lat, a.lon], { icon: assetIcon(a), title: `${a.code} ${assetLabel(a)}` }).addTo(m));
  MAP.miniDot = L.circleMarker(ll[0], { radius: 7, color: "#fff", weight: 2, fillColor: "#0A2B50", fillOpacity: 1 }).addTo(m);
  m.fitBounds(L.latLngBounds(ll).pad(0.25)); setTimeout(() => m.invalidateSize(), 50);
  MAP.miniDrive = d;
}
function syncMiniDot() { if (!MAP.mini || !MAP.miniDot || !VID.el || !MAP.miniDrive) return; const p = posAt(MAP.miniDrive, VID.el.currentTime); if (p) MAP.miniDot.setLatLng([p[1], p[2]]); }
