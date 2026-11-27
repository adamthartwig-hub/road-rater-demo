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
  return { id: str(d.id || uid()).replace(/[^a-z0-9]/gi, "") || uid(), video: str(d.video), municipality: str(d.municipality), driver: str(d.driver), started: str(d.started), duration: Math.max(0, n(d.duration) || 0), practice: !!d.practice,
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
    if (!s) { s = { id: uid(), code: nextCode(), road, limits: lim, video: "", vtime: "", distress: "", notes: "", nr: false, miles: 0, surface: "asphalt", cls: "Local", importance: 1, r: null, photos: [] }; S.segments.push(s); added++; } else linked++;
    s.video = d.video; s.cs = Math.round((+m.start || 0) * 10) / 10; s.ce = m.end != null ? Math.round(+m.end * 10) / 10 : null;
    s.vtime = `${fmtClipTime(s.cs)}-${s.ce != null ? fmtClipTime(s.ce) : "end"}`;
    const tr = segTrack(s); if (tr && !(+s.miles > 0)) s.miles = Math.round(gpsMiles(tr) * 100) / 100;
  }
  const tags = importDriveAssets(raw, d);
  persist();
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
  const common = { type: "road-rater-drive", v: 1, municipality: m.muni, driver: m.driver, started: m.started, duration: r(m.duration || 0), practice: !!m.practice, gps: m.gps || [], flags: m.flags || [], assets: m.assets || [] };
  if (m.walk) return { ...common, walk: true, video: "", segments: [] };
  return { ...common, video: `${base}.${m.ext}`, segments: (m.segs || []).map(x => ({ id: x.id || "", code: x.code || "", road: x.road, limits: x.limits || "", start: r(x.start), end: x.end == null ? r(m.duration || x.start) : r(x.end) })) };
}
async function loadPhoneDrives() {
  const list = await phoneDrives();
  if (!list.length) { toast("No drives saved on this device. Record one on the phone capture page first."); return 0; }
  const out = list.map(m => importDrive(phoneDriveFile(m)));
  const L2 = out.reduce((a, r) => a + r.linked, 0), A = out.reduce((a, r) => a + r.added, 0), G = out.reduce((a, r) => a + r.tags, 0), P = out.reduce((a, r) => a + r.points, 0);
  toast(`${out.length} drive${out.length === 1 ? "" : "s"} loaded from this device: ${L2 + A} street segment${L2 + A === 1 ? "" : "s"}${G ? `, ${G} tags` : ""}${P ? "" : ". No GPS was recorded, so nothing can go on the map"}`, 5000);
  renderAll(); return out.length;
}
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
function rMap() {
  const el = $("#tab-map");
  const withTrack = S.segments.filter(segTrack), drives = S.drives || [];
  const flags = drives.flatMap(d => d.flags.filter(f => f.lat != null).map(f => ({ ...f, video: d.video })));
  const assets = (S.assets || []).filter(a => a.lat != null);
  el.innerHTML = `
  <div class="row" style="align-items:flex-end"><div><h2 style="margin-bottom:4px">Road map</h2>
    <p class="lead" style="margin:0">Each segment is drawn from the GPS track recorded with its video, colored by condition rating. Record drives with the <a href="capture.html" target="_blank" rel="noopener">phone capture page</a>, then load the drive files here or with the videos.</p></div>
    <span class="spacer"></span><button class="btn sec" id="bPhoneDrv" hidden>Load drives from this device</button><button class="btn" id="bDrives">Load drive files</button><button class="btn teal" id="bCov" title="Find public roads in the municipality that no drive has covered yet">Check coverage</button><input type="file" id="drvIn" accept=".json,application/json" multiple hidden></div>
  <div class="map-wrap">
    <div id="bigMap" class="bigmap" role="region" aria-label="Map of rated road segments"></div>
    <div class="card map-side">
      ${noticeHTML()}
      <div id="covPanel">${covPanelHTML()}</div>
      <h3 style="margin-top:18px">On the map</h3>
      <div class="small">${withTrack.length} of ${S.segments.length} segments have GPS${drives.length ? ` from ${drives.length} drive${drives.length === 1 ? "" : "s"}` : ""}.${assets.length ? ` ${assets.filter(a => a.type === "sign").length} signs and ${assets.filter(a => a.type === "inlet").length} inlets with GPS.` : ""}${flags.length ? ` ${flags.length} road issue${flags.length === 1 ? "" : "s"}.` : ""}</div>
      <div class="legend">${[[5, "5 Excellent"], [4, "4 Good"], [3, "3 Fair"], [2, "2 Poor"], [1, "1 Failed"]].map(([r, l]) => `<div><span class="sw" style="background:${RATING_COLORS[r]}"></span>${l}</div>`).join("")}<div><span class="sw dash"></span>Not rated yet</div><div><span class="amk sign"></span>Sign</div><div><span class="amk inlet"></span>Stormwater inlet</div><div><span class="amk sign bad"></span>Red ring: needs attention</div><div><span class="sw flagdot"></span>Road issue from the drive</div></div>
      <p class="small muted" style="margin-top:10px">Use the layer box on the map to show or hide segments, signs, inlets and road issues.</p>
      ${drives.length ? `<h3 style="margin-top:16px">Drives</h3>${drives.map(d => `<div class="small drv"><b>${esc(d.video)}</b><br><span class="muted">${d.started ? new Date(d.started).toLocaleDateString() : ""} · ${fmtClipTime(d.duration)} · ${gpsMiles(d.gps).toFixed(2)} mi${d.practice ? " · practice GPS" : ""}</span></div>`).join("")}` : ""}
      ${S.segments.length && withTrack.length < S.segments.length ? `<p class="small muted" style="margin-top:14px">Segments without GPS stay off the map. They still count everywhere else.</p>` : ""}
    </div>
  </div>`;
  $("#bDrives").onclick = () => $("#drvIn").click();
  $("#bCov").onclick = () => covCheck(false); $("#bCov").disabled = COV.busy; covBindPanel();
  phoneDrives().then(l => { const b = $("#bPhoneDrv"); if (!b || !l.length) return; b.hidden = false; b.textContent = `Load ${l.length} drive${l.length === 1 ? "" : "s"} from this device`; b.onclick = () => loadPhoneDrives().then(() => { if (ui.tab === "map") rMap(); }); });
  $("#drvIn").onchange = async e => { const n = await readDriveFiles(e.target.files); e.target.value = ""; if (!n) toast("No drive files found. They end in .drive.json"); rMap(); };
  if (!window.L) { $("#bigMap").innerHTML = `<div class="empty">The map library didn't load.</div>`; return; }
  if (MAP.map) { MAP.map.remove(); MAP.map = null; }
  const m = MAP.map = L.map("bigMap", { scrollWheelZoom: true, zoomSnap: 0.25 }).setView([40.9, -77.8], 7);
  L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTR }).addTo(m);
  if (S.project.notice) { const nc = L.control({ position: "bottomleft" }); nc.onAdd = () => { const d = L.DomUtil.create("div", "map-notice"); d.textContent = S.project.notice; return d; }; nc.addTo(m); }
  const all = [], segL = L.layerGroup(), signL = L.layerGroup(), inletL = L.layerGroup(), flagL = L.layerGroup();
  MAP.vis = { seg: true, sign: true, inlet: true, flag: true, cov: true, ...(MAP.vis || {}) };
  const cov = covLayer(m), covL = cov.g;
  const groups = { seg: segL, sign: signL, inlet: inletL, flag: flagL, cov: covL };
  drives.forEach(d => { if (d.gps.length > 1) L.polyline(d.gps.map(g => [g[1], g[2]]), { color: "#0A2B50", weight: 2, opacity: .35 }).addTo(segL); });
  withTrack.forEach(s => {
    const ll = segTrack(s).map(g => [g[1], g[2]]); all.push(...ll);
    L.polyline(ll, { color: "#fff", weight: 11, opacity: .9 }).addTo(segL);
    const r = s.nr ? null : s.r?.final, t = r ? T(r) : null;
    L.polyline(ll, lineStyle(s)).addTo(segL).bindPopup(`<div class="pop"><div class="small muted">${esc(s.code)}</div><b>${esc(s.road)}</b><div class="small">${esc(segLimits(s))}${s.miles ? ` · ${mi(s.miles)} mi` : ""}</div>
      <div style="margin:6px 0">${s.nr ? nrChip() + " Re-shoot" : r ? `${chip(r)} ${esc(t.cond)} · ${esc(t.t)}<div class="small muted">${esc(t.window)}</div>` : "Not rated yet"}</div>
      <button class="btn sm" data-goseg="${s.id}">${r ? "Open segment" : "Rate this segment"}</button></div>`);
  });
  const amk = {};
  assets.forEach(a => { all.push([a.lat, a.lon]); amk[a.id] = L.marker([a.lat, a.lon], { icon: assetIcon(a), title: `${a.code} ${assetLabel(a)}` }).addTo(a.type === "sign" ? signL : inletL).bindPopup(assetPopup(a)); });
  flags.forEach(f => { all.push([f.lat, f.lon]); L.circleMarker([f.lat, f.lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#E8A33D", fillOpacity: 1 }).addTo(flagL).bindPopup(`<b>${esc(f.note)}</b><div class="small">${f.road ? esc(f.road) + " · " : ""}${esc(f.video)} at ${fmtClipTime(f.t)}</div>`); });
  if (!all.length) drives.forEach(d => d.gps.forEach(g => all.push([g[1], g[2]])));
  Object.entries(groups).forEach(([k, g]) => { if (MAP.vis[k]) g.addTo(m); });
  L.control.layers(null, { "Road segments": segL, "Signs": signL, "Stormwater inlets": inletL, "Road issues": flagL, ...(cov.res ? { "Coverage": covL } : {}) }, { collapsed: false, position: "topright" }).addTo(m);
  if (cov.res) m.attributionControl.addAttribution(esc(COV_ATTR));
  m.on("overlayadd overlayremove", e => { const k = Object.keys(groups).find(k => groups[k] === e.layer); if (k) MAP.vis[k] = e.type === "overlayadd"; });
  if (cov.bounds && (MAP.vis.cov || COV.fit)) m.fitBounds(cov.bounds.pad(0.03)); else if (all.length) m.fitBounds(L.latLngBounds(all).pad(0.08));
  COV.fit = false; COV.hl = null; covMountDraw(m);
  if (MAP.focus && amk[MAP.focus]) { const mk = amk[MAP.focus], a = assets.find(x => x.id === MAP.focus); (a.type === "sign" ? signL : inletL).addTo(m); MAP.vis[a.type] = true; m.setView(mk.getLatLng(), 18); setTimeout(() => mk.openPopup(), 120); }
  MAP.focus = null;
  m.on("popupopen", e => { const b = e.popup.getElement().querySelector("[data-goseg]"); if (b) b.onclick = () => { ui.sel = b.dataset.goseg; go("rate"); };
    const g = e.popup.getElement().querySelector("[data-goasset]"); if (g) g.onclick = () => { AST.focus = g.dataset.goasset; AST.type = "all"; AST.cond = "all"; AST.q = ""; go("assets"); }; });
  setTimeout(() => m.invalidateSize(), 50);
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
