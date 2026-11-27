/* Road Rater Capture: records the windshield video and a GPS track on the phone, and marks where each street
   starts and ends. Everything is kept in this browser (IndexedDB) until the user saves the files. */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fileSafe = s => (s || "Drive").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
const fmt = t => { t = Math.max(0, Math.floor(t)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); };
const r6 = n => Math.round(n * 1e6) / 1e6, r1 = n => Math.round(n * 10) / 10;
const FLAGS = ["Pothole", "Base failure", "Drainage problem", "Utility cut", "Bad patch", "Edge failure", "Limits unclear"];
const CHUNK_MS = 4000;

const C = { list: [], stream: null, rec: null, mime: "", ext: "webm", id: null, t0: 0, gps: [], segs: [], flags: [], assets: [], cur: null, watch: null, sim: null, wake: null, chunk: 0, timer: 0, last: null, practice: false, recording: false, flagPick: "" };

/* ---------- IndexedDB ---------- */
let dbp;
function db() {
  return dbp || (dbp = new Promise((res, rej) => {
    const q = self["indexed"+"DB"].open("rr-capture", 1);
    q.onupgradeneeded = () => { q.result.createObjectStore("drives", { keyPath: "id" }); q.result.createObjectStore("chunks"); };
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  }));
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(store, mode), s = t.objectStore(store); const out = fn(s); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); });
}
const putDrive = m => tx("drives", "readwrite", s => s.put(m));
const allDrives = () => tx("drives", "readonly", s => s.getAll());
const getDrive = id => tx("drives", "readonly", s => s.get(id));
const ckey = (id, i) => id + ":" + String(i).padStart(6, "0");
const putChunk = (id, i, b) => tx("chunks", "readwrite", s => s.put(b, ckey(id, i)));
const chunkRange = id => IDBKeyRange.bound(id + ":", id + ":\uffff");
const getChunks = id => tx("chunks", "readonly", s => s.getAll(chunkRange(id)));
async function delDrive(id) { await tx("chunks", "readwrite", s => s.delete(chunkRange(id))); await tx("drives", "readwrite", s => s.delete(id)); }

/* ---------- helpers ---------- */
function toast(m) { const t = $($("#scrDrive").classList.contains("on") ? "#toast" : "#wToast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 1800); }
function now() { return C.recording || C.walking ? (Date.now() - C.t0) / 1000 : 0; }
function dist(a, b) { const R = 6371000, k = Math.PI / 180, dLa = (b[1] - a[1]) * k, dLo = (b[2] - a[2]) * k; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * k) * Math.cos(b[1] * k) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
function trackMiles(gps, a = 0, b = Infinity) { let m = 0, p = null; for (const g of gps) { if (g[0] < a || g[0] > b) continue; if (p) m += dist(p, g); p = g; } return m / 1609.344; }
function pickMime() {
  if (!window.MediaRecorder) return null;
  const c = ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return c.find(m => MediaRecorder.isTypeSupported(m)) || "";
}
function download(name, blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
function names(m) { const d = new Date(m.started), p = n => String(n).padStart(2, "0"); const base = `${fileSafe(m.muni)}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; return { video: m.walk ? "" : `${base}.${m.ext}`, drive: `${base}.${m.walk ? "walk" : "drive"}.json` }; }
function driveFile(m) {
  if (m.walk) return { type: "road-rater-drive", v: 1, walk: true, video: "", municipality: m.muni, driver: m.driver, started: m.started, duration: r1(m.duration || 0), practice: !!m.practice, gps: m.gps, segments: [], flags: m.flags, assets: m.assets || [] };
  return { type: "road-rater-drive", v: 1, video: names(m).video, municipality: m.muni, driver: m.driver, started: m.started, duration: r1(m.duration || 0), practice: !!m.practice,
    gps: m.gps, segments: m.segs.map(s => ({ id: s.id || "", code: s.code || "", road: s.road, limits: s.limits || "", start: r1(s.start), end: s.end == null ? r1(m.duration || s.start) : r1(s.end) })), flags: m.flags, assets: m.assets || [] };
}

function tagCount(m) { const a = m.assets || [], sg = a.filter(x => x.type === "sign").length, il = a.length - sg, p = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`; return [p(sg, "sign"), p(il, "inlet"), p(m.flags.length, "road issue")].join(" · "); }
/* ---------- start screen ---------- */
function loadPrefs() { try { const p = JSON.parse(self["local"+"Storage"].getItem("rrcap") || "{}"); $("#cMun").value = p.muni || ""; $("#cDriver").value = p.driver || ""; if (p.qual) $("#cQual").value = p.qual; if (Array.isArray(p.list)) C.list = p.list; } catch {} listInfo(); }
function savePrefs() { self["local"+"Storage"].setItem("rrcap", JSON.stringify({ muni: $("#cMun").value.trim(), driver: $("#cDriver").value.trim(), qual: $("#cQual").value, list: C.list })); }
function listInfo() { $("#listInfo").textContent = C.list.length ? `${C.list.length} streets loaded. Pick them from the list as you drive.` : "No list loaded. You can still name each street as you drive."; }
$("#bList").onclick = () => $("#listIn").click();
$("#listIn").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    const segs = Array.isArray(d.segments) ? d.segments : [];
    C.list = segs.filter(s => s && s.road).map(s => ({ id: String(s.id || ""), code: String(s.code || ""), road: String(s.road), limits: String(s.limits || [s.from, s.to].filter(Boolean).join(" to ")), filmed: !!s.video }));
    if (d.project?.municipality && !$("#cMun").value) $("#cMun").value = d.project.municipality;
    listInfo(); savePrefs();
  } catch { $("#listInfo").textContent = "That file isn't a Road Rater project file."; }
};
$("#bPaste").onclick = () => { const b = $("#pasteBox"); b.hidden = !b.hidden; if (!b.hidden) { b.value = C.list.map(s => s.road + (s.limits ? ", " + s.limits : "")).join("\n"); b.focus(); } };
$("#pasteBox").onchange = e => { C.list = e.target.value.split(/\n/).map(l => l.trim()).filter(Boolean).map(l => { const i = l.indexOf(","); return { id: "", code: "", road: (i < 0 ? l : l.slice(0, i)).trim(), limits: i < 0 ? "" : l.slice(i + 1).trim() }; }); listInfo(); savePrefs(); };

function support() {
  const miss = [];
  if (!navigator.mediaDevices?.getUserMedia) miss.push("camera access");
  if (pickMime() === null) miss.push("video recording");
  if (!navigator.geolocation) miss.push("GPS");
  if (!window.isSecureContext) miss.push("a secure (https) page");
  $("#supportMsg").textContent = miss.length ? `This browser is missing ${miss.join(", ")}. Use Safari on iPhone or Chrome on Android.` : "";
  return !miss.length || (miss.length === 1 && miss[0] === "GPS");
}

async function renderDrives() {
  const list = (await allDrives()).sort((a, b) => b.started.localeCompare(a.started));
  const done = list.filter(m => m.status === "done"), broken = list.filter(m => m.status !== "done");
  $("#recoverBox").innerHTML = broken.length ? `<div class="warn"><b>${broken.length === 1 ? "A drive" : broken.length + " drives"} didn't finish saving.</b> The page closed while recording. Recover what was saved so far?<div class="row" style="margin-top:10px">${broken.map(m => `<button class="btn sm" data-recover="${m.id}">Recover ${esc(m.muni || "drive")} ${new Date(m.started).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</button>`).join("")}</div></div>` : "";
  let est = "";
  try { const e = await navigator.storage.estimate(); if (e.quota) est = `<div class="small muted" style="margin-top:10px">Storage used ${(e.usage / 1e9).toFixed(2)} GB of about ${(e.quota / 1e9).toFixed(1)} GB available to this page. Delete drives after you save them.</div>`; } catch {}
  $("#driveList").innerHTML = done.length ? done.map(m => {
    const n = names(m), mi = trackMiles(m.gps);
    if (m.walk) return `<div class="drive-item"><b>${esc(m.muni || "Walk")}: walk</b>${m.practice ? ` <span class="muted">(practice GPS)</span>` : ""}<div class="muted">${new Date(m.started).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · ${fmt(m.duration)} · ${tagCount(m)}</div>
      <div class="row"><button class="btn sec sm" data-view="${m.id}">View map</button><button class="btn sm" data-drv="${m.id}">Save walk file</button><button class="btn danger sm" data-del="${m.id}">Delete</button></div>
      <div class="small muted" style="margin-top:6px">${esc(n.drive)}</div></div>`;
    return `<div class="drive-item"><b>${esc(m.muni || "Drive")}</b>${m.practice ? ` <span class="muted">(practice GPS)</span>` : ""}<div class="muted">${new Date(m.started).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · ${fmt(m.duration)} · ${mi.toFixed(2)} mi · ${m.segs.length} street${m.segs.length === 1 ? "" : "s"} · ${tagCount(m)} · ${(m.size / 1e6).toFixed(0)} MB</div>
      ${m.segs.length ? `<div class="small" style="margin-top:4px">${m.segs.map(s => `${esc(s.road)} <span class="muted">${fmt(s.start)}</span>`).join(" · ")}</div>` : `<div class="small warn-t" style="margin-top:4px">No streets were marked. You can still match the video to streets in the rating app with each segment's video time.</div>`}
      <div class="row"><button class="btn sec sm" data-view="${m.id}">View map and streets</button></div>
      <div class="row"><button class="btn sm" data-both="${m.id}">Save video and street data</button><button class="btn sec sm" data-vid="${m.id}">Video only</button><button class="btn sec sm" data-drv="${m.id}">Data only</button><button class="btn danger sm" data-del="${m.id}">Delete</button></div>
      <div class="small muted" style="margin-top:6px">${esc(n.video)} and ${esc(n.drive)}</div></div>`;
  }).join("") + est : `<span>No drives yet.</span>${est}`;
  $$("[data-vid]").forEach(b => b.onclick = () => saveVideo(b.dataset.vid, b));
  $$("[data-both]").forEach(b => b.onclick = () => saveBoth(b.dataset.both, b));
  $$("[data-view]").forEach(b => b.onclick = () => viewDrive(b.dataset.view));
  $$("[data-drv]").forEach(b => b.onclick = async () => { const m = await getDrive(b.dataset.drv); download(names(m).drive, new Blob([JSON.stringify(driveFile(m))], { type: "application/json" })); });
  $$("[data-del]").forEach(b => b.onclick = async () => { if (!confirm("Delete this drive from the phone? Save the video and drive file first.")) return; await delDrive(b.dataset.del); renderDrives(); });
  $$("[data-recover]").forEach(b => b.onclick = async () => {
    const m = await getDrive(b.dataset.recover), ch = await getChunks(m.id);
    m.size = ch.reduce((a, c) => a + c.size, 0); m.duration = Math.max(m.gps.length ? m.gps[m.gps.length - 1][0] : 0, ch.length * CHUNK_MS / 1000);
    m.segs.forEach(s => { if (s.end == null) s.end = m.duration; }); m.status = "done"; await putDrive(m); renderDrives();
  });
}
// Video and the .drive.json street/GPS file together, so the data never gets left behind
async function saveBoth(id, btn) {
  const m = await getDrive(id), ch = await getChunks(id), n = names(m);
  const blob = new Blob(ch, { type: m.mime || "video/" + m.ext });
  const vid = new File([blob], n.video, { type: blob.type });
  const data = new File([JSON.stringify(driveFile(m))], n.drive, { type: "application/json" });
  if (navigator.canShare && /iPhone|iPad|Android/i.test(navigator.userAgent) && navigator.canShare({ files: [vid, data] })) {
    try { await navigator.share({ files: [vid, data], title: n.video }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  download(n.drive, data); setTimeout(() => download(n.video, blob), 600);
  if (btn) { btn.textContent = "Downloaded both files"; setTimeout(() => btn.textContent = "Save video and street data", 2500); }
}
/* ---------- drive viewer: map of the GPS track, streets and tags ---------- */
const VCOL = ["#1f6feb", "#d9480f", "#2b8a3e", "#ae3ec9", "#e67700", "#0c8599", "#c2255c", "#5c940d", "#364fc7", "#a61e4d"];
let VMAP = null;
async function viewDrive(id) {
  const m = await getDrive(id); if (!m) return;
  const gps = m.gps || [], segs = m.segs || [], assets = m.assets || [], flags = m.flags || [];
  $("#vTitle").textContent = `${m.muni || (m.walk ? "Walk" : "Drive")}${m.walk ? ": walk" : ""}`;
  $("#vSub").textContent = `${new Date(m.started).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · ${fmt(m.duration)} · ${trackMiles(gps).toFixed(2)} mi · ${gps.length} GPS points${m.practice ? " · practice GPS" : ""}`;
  $("#viewSheet").hidden = false; document.body.classList.add("viewing");
  $("#vMsg").innerHTML = gps.length ? "" : `<div class="warn"><b>No GPS was recorded on this drive</b>, so it can't be placed on a map. On iPhone, open Settings, Privacy and Security, Location Services, and make sure Location Services is on and Safari Websites is set to While Using the App. Then allow location when the capture page asks. The video and street times were still saved.</div>`;
  const at = t => { let best = null; for (const g of gps) { if (g[0] <= t) best = g; else break; } return best || gps[0]; };
  const coll = (a, b) => gps.filter(g => g[0] >= a && g[0] <= b).map(g => [g[1], g[2]]);
  $("#vList").innerHTML = m.walk ? "" : (segs.length ? `<h3>Streets on this drive</h3>${segs.map((x, i) => `<div class="vrow"><span class="vsw" style="background:${VCOL[i % VCOL.length]}"></span><div><b>${esc(x.road)}</b>${x.limits ? ` <span class="muted">${esc(x.limits)}</span>` : ""}<div class="small muted">Video ${fmt(x.start)} to ${fmt(x.end == null ? m.duration : x.end)} · ${trackMiles(gps, x.start, x.end == null ? Infinity : x.end).toFixed(2)} mi</div></div></div>`).join("")}`
    : `<div class="warn">No streets were marked on this drive. Next time, tap Starting street before recording and Next street at each intersection.</div>`)
    + (assets.length || flags.length ? `<h3>Tags</h3>${assets.map(a => `<div class="vrow small"><b>${esc(a.type === "sign" ? "Sign" : "Inlet")}</b>&nbsp;${esc(a.kind || "")}${a.cond ? ` · ${esc(a.cond)}` : ""}${a.road ? ` · ${esc(a.road)}` : ""}</div>`).join("")}${flags.map(f => `<div class="vrow small"><b>Note</b>&nbsp;${esc(f.note || "")}${f.t != null ? ` · ${fmt(f.t)}` : ""}</div>`).join("")}` : "");
  if (VMAP) { VMAP.remove(); VMAP = null; }
  if (!window.L || !gps.length) { $("#vMap").hidden = true; return; }
  $("#vMap").hidden = false;
  const map = VMAP = L.map("vMap", { zoomControl: true });
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map);
  const all = gps.map(g => [g[1], g[2]]), grp = [];
  grp.push(L.polyline(all, { color: "#6b7785", weight: 4, opacity: .6, dashArray: segs.length ? "6 6" : null }).addTo(map));
  segs.forEach((x, i) => { const line = coll(x.start, x.end == null ? Infinity : x.end); if (line.length > 1) grp.push(L.polyline(line, { color: VCOL[i % VCOL.length], weight: 7, opacity: .9 }).bindPopup(`<b>${esc(x.road)}</b><br>${esc(x.limits || "")}<br>Video ${fmt(x.start)}`).addTo(map)); });
  L.circleMarker(all[0], { radius: 7, color: "#fff", weight: 2, fillColor: "#2b8a3e", fillOpacity: 1 }).bindTooltip("Start").addTo(map);
  L.circleMarker(all[all.length - 1], { radius: 7, color: "#fff", weight: 2, fillColor: "#c92a2a", fillOpacity: 1 }).bindTooltip("End").addTo(map);
  assets.filter(a => a.lat != null).forEach(a => L.circleMarker([a.lat, a.lon], { radius: 6, color: "#fff", weight: 2, fillColor: a.type === "sign" ? "#0A2B50" : "#0c8599", fillOpacity: 1 }).bindPopup(`<b>${a.type === "sign" ? "Sign" : "Inlet"}</b> ${esc(a.kind || "")}`).addTo(map));
  flags.forEach(f => { const g = f.lat != null ? [f.lat, f.lon] : (f.t != null && at(f.t) ? [at(f.t)[1], at(f.t)[2]] : null); if (g) L.circleMarker(g, { radius: 6, color: "#fff", weight: 2, fillColor: "#f08c00", fillOpacity: 1 }).bindPopup(esc(f.note || "Road issue")).addTo(map); });
  setTimeout(() => { map.invalidateSize(); map.fitBounds(L.latLngBounds(all), { padding: [24, 24], maxZoom: 17 }); }, 60);
}
$("#bViewX").onclick = () => { $("#viewSheet").hidden = true; document.body.classList.remove("viewing"); if (VMAP) { VMAP.remove(); VMAP = null; } };
async function saveVideo(id, btn) {
  const m = await getDrive(id), ch = await getChunks(id), n = names(m);
  const blob = new Blob(ch, { type: m.mime || "video/" + m.ext });
  const file = new File([blob], n.video, { type: blob.type });
  if (navigator.canShare && /iPhone|iPad|Android/i.test(navigator.userAgent) && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: n.video }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  download(n.video, blob);
  if (btn) { btn.textContent = "Downloaded"; setTimeout(() => btn.textContent = "Save video", 2500); }
}

/* ---------- camera and recording ---------- */
$("#bOpenCam").onclick = async () => {
  if (!support()) return;
  savePrefs();
  const hi = $("#cQual").value === "1080";
  try {
    C.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: $("#cCam").value }, width: { ideal: hi ? 1920 : 1280 }, height: { ideal: hi ? 1080 : 720 }, frameRate: { ideal: 30 } } });
  } catch (e) {
    $("#supportMsg").textContent = e.name === "NotAllowedError" ? "Camera permission was blocked. Allow the camera for this site in your browser settings, then try again." : `The camera couldn't open (${e.name}).`;
    return;
  }
  $("#pv").srcObject = C.stream;
  C.practice = $("#cPractice").checked;
  $("#scrStart").classList.remove("on"); $("#scrDrive").classList.add("on");
  startGPS(); keepAwake();
  $("#gpsTxt").textContent = C.practice ? "Practice GPS ready" : "Waiting for GPS…";
};
function keepAwake() { if ("wakeLock" in navigator) navigator.wakeLock.request("screen").then(w => C.wake = w).catch(() => {}); }
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && (C.stream || C.walking)) keepAwake();
  if (document.visibilityState === "hidden" && C.recording) { C.flags.push({ t: r1(now()), lat: C.last?.[1] ?? null, lon: C.last?.[2] ?? null, note: "App left the screen, recording may have paused" }); }
});

$("#bRec").onclick = () => C.recording ? stopRec() : startRec();
function startRec() {
  const mime = pickMime(), hi = $("#cQual").value === "1080";
  try { C.rec = new MediaRecorder(C.stream, { mimeType: mime || undefined, videoBitsPerSecond: hi ? 5e6 : 2.5e6 }); }
  catch { C.rec = new MediaRecorder(C.stream); }
  C.mime = C.rec.mimeType || mime || "video/webm"; C.ext = /mp4/.test(C.mime) ? "mp4" : "webm";
  C.id = uid(); C.gps = []; C.segs = []; C.flags = []; C.assets = []; C.cur = null; C.chunk = 0;
  const meta = () => ({ id: C.id, status: "recording", mime: C.mime, ext: C.ext, muni: $("#cMun").value.trim(), driver: $("#cDriver").value.trim(), started: new Date(C.t0).toISOString(), practice: C.practice, gps: C.gps, segs: C.segs, flags: C.flags, assets: C.assets, size: 0, duration: now() });
  C.meta = meta;
  C.rec.ondataavailable = e => { if (e.data && e.data.size) { putChunk(C.id, C.chunk++, e.data); putDrive(meta()).catch(() => {}); } };
  C.rec.onstart = () => {
    C.t0 = Date.now(); C.recording = true; putDrive(meta());
    $("#recDot").classList.add("on"); $("#bRec").textContent = "Stop recording"; $("#bRec").classList.add("on");
    $("#bStreet").disabled = false; $("#bFlag").disabled = false; $("#bStop").textContent = "Stop drive";
    C.timer = setInterval(() => $("#recTime").textContent = fmt(now()), 500);
    if (C.pending) { const s = C.pending; C.pending = null; startStreet(s); toast(`Recording. Started ${s.road}`); }
    else { toast("Recording"); openSheet(); }
  };
  C.rec.onstop = finish;
  C.rec.start(CHUNK_MS);
}
function stopRec() { if (C.rec && C.rec.state !== "inactive") C.rec.stop(); }
async function finish() {
  const dur = now(); C.recording = false; clearInterval(C.timer);
  if (C.cur) { C.cur.end = r1(dur); C.cur = null; }
  await new Promise(r => setTimeout(r, 300));
  const m = C.meta(); m.duration = dur; m.status = "done";
  const ch = await getChunks(m.id); m.size = ch.reduce((a, c) => a + c.size, 0);
  await putDrive(m);
  $("#recDot").classList.remove("on"); $("#bRec").textContent = "Start recording"; $("#bRec").classList.remove("on");
  $("#bStreet").disabled = false; $("#bEnd").disabled = true; $("#bFlag").disabled = true; $("#bStop").textContent = "Close";
  $("#recTime").textContent = "Saved " + fmt(dur); streetBar();
  toast(m.segs.length ? `Drive saved: ${fmt(dur)}, ${m.segs.length} street${m.segs.length === 1 ? "" : "s"}` : `Drive saved: ${fmt(dur)}. No streets were marked.`, 3500);
}
$("#bStop").onclick = () => {
  if (C.recording) { if (confirm("Stop recording and save this drive?")) stopRec(); return; }
  closeCam();
};
function closeCam() {
  C.pending = null;
  stopGPS(); C.stream?.getTracks().forEach(t => t.stop()); C.stream = null; C.wake?.release?.(); C.wake = null;
  $("#scrDrive").classList.remove("on"); $("#scrStart").classList.add("on"); renderDrives(); window.scrollTo(0, 0);
}

/* ---------- GPS ---------- */
function onPos(lat, lon, acc, spd) {
  const t = now(), p = [r1(t), r6(lat), r6(lon), Math.round(acc || 0), spd == null || isNaN(spd) ? null : r1(spd)];
  if (spd == null && C.last && t > C.last[0]) p[4] = r1(dist(C.last, p) / (t - C.last[0]));
  C.last = p;
  if (C.recording || C.walking) { const prev = C.gps[C.gps.length - 1]; if (!prev || t - prev[0] >= 0.9) C.gps.push(p); }
  if (C.walking) { walkGps(p); if (C.avg) { if (p[3] <= 30) C.avg.s.push(p); drawAvg(); } return; }
  $("#spd").textContent = p[4] == null ? "–" : Math.round(p[4] * 2.237);
  $("#gpsTxt").textContent = `${C.practice ? "Practice GPS" : "GPS"} ±${p[3]} m${C.recording ? ` · ${C.gps.length} points · ${trackMiles(C.gps).toFixed(2)} mi` : ""}`;
}
function startGPS() {
  if (C.practice) {
    let lat = 40.7537, lon = -79.8178, hdg = 90, n = 0;
    const go = () => { C.sim = setInterval(() => { n++; if (n % 35 === 0) hdg = (hdg + (Math.random() < .5 ? 90 : -90) + 360) % 360; const walk = C.walking, v = walk ? (C.avg ? 0 : 1.3) : 8 + Math.random() * 3, k = Math.PI / 180; lat += v * Math.cos(hdg * k) / 111320; lon += v * Math.sin(hdg * k) / (111320 * Math.cos(lat * k));
      if (walk) { const j = 3 / 111320; onPos(lat + (Math.random() - .5) * j, lon + (Math.random() - .5) * j, 3 + Math.round(Math.random() * 5), v); } else onPos(lat, lon, 5, v); }, 1000); };
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition(p => { lat = p.coords.latitude; lon = p.coords.longitude; go(); }, go, { timeout: 4000, maximumAge: 600000 }); else go();
    return;
  }
  if (!navigator.geolocation) { $("#gpsTxt").textContent = "No GPS in this browser. Video only."; return; }
  C.watch = navigator.geolocation.watchPosition(p => onPos(p.coords.latitude, p.coords.longitude, p.coords.accuracy, p.coords.speed),
    e => { $("#gpsTxt").textContent = e.code === 1 ? "Location blocked. Allow it in settings, or video only." : "GPS signal lost, still recording"; },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function stopGPS() { if (C.watch != null) navigator.geolocation.clearWatch(C.watch); C.watch = null; clearInterval(C.sim); C.sim = null; C.last = null; }

/* ---------- streets and flags ---------- */
function streetBar() {
  const b = $("#streetBar");
  if (C.cur) b.innerHTML = `<div class="small">On since ${fmt(C.cur.start)}</div><b>${esc(C.cur.road)}</b>${C.cur.limits ? `<div class="lim">${esc(C.cur.limits)}</div>` : ""}`;
  else if (!C.recording && C.pending) b.innerHTML = `<div class="small">Starting street</div><b>${esc(C.pending.road)}</b>${C.pending.limits ? `<div class="lim">${esc(C.pending.limits)}</div>` : ""}<div class="small">Tap Start recording when you're at the start.</div>`;
  else b.innerHTML = `<span class="muted-l">${C.recording ? "Between streets. Tap Start street at the next one." : "Tap Starting street to name the first street, then Start recording."}</span>`;
  $("#bStreet").textContent = C.recording ? (C.cur ? "Next street" : "Start street") : (C.pending ? "Change street" : "Starting street");
  $("#bEnd").disabled = !C.cur || !C.recording;
}
function startStreet(s) {
  if (!C.recording) { C.pending = { id: s.id || "", code: s.code || "", road: s.road, limits: s.limits || "" }; closeSheet(); streetBar(); toast(`Starting street: ${s.road}`); return; }
  const t = r1(now());
  if (C.cur) C.cur.end = t;
  C.cur = { id: s.id || "", code: s.code || "", road: s.road, limits: s.limits || "", start: t, end: null };
  C.segs.push(C.cur);
  const li = C.list.find(x => x.road === s.road && x.limits === (s.limits || "")); if (li) li.filmed = true;
  closeSheet(); streetBar(); toast(`Started ${s.road}`);
}
$("#bStreet").onclick = openSheet;
$("#bEnd").onclick = () => { if (!C.cur) return; C.cur.end = r1(now()); toast(`Ended ${C.cur.road}`); C.cur = null; streetBar(); };
function openSheet() {
  $("#sheet").hidden = false; $("#sSearch").value = ""; $("#sRoad").value = ""; $("#sLim").value = ""; drawList();
  $("#sheetH").textContent = C.cur ? `Next street after ${C.cur.road}` : C.recording ? "Which street are you on?" : "Which street are you starting on?";
  $("#sheet").classList.toggle("nolist", !C.list.length);
  if (!C.list.length) setTimeout(() => $("#sRoad").focus(), 50);
}
function closeSheet() { $("#sheet").hidden = true; }
function drawList() {
  const q = $("#sSearch").value.toLowerCase();
  const items = C.list.map((s, i) => ({ s, i })).filter(({ s }) => `${s.code} ${s.road} ${s.limits}`.toLowerCase().includes(q));
  items.sort((a, b) => (a.s.filmed - b.s.filmed) || (a.i - b.i));
  $("#sList").innerHTML = C.list.length ? (items.map(({ s, i }) => `<button data-i="${i}" class="${s.filmed ? "done" : ""}"><b>${esc(s.road)}</b><span>${esc([s.code, s.limits].filter(Boolean).join(" · ") || "No limits listed")}</span></button>`).join("") || `<div class="empty">No matches. Type the street below.</div>`)
    : `<div class="empty">No street list loaded. Type the street below.</div>`;
  $$("#sList [data-i]").forEach(b => b.onclick = () => startStreet(C.list[+b.dataset.i]));
}
$("#sSearch").oninput = drawList;
$("#bSheetX").onclick = closeSheet;
$("#bSNew").onclick = () => { const road = $("#sRoad").value.trim(); if (!road) return $("#sRoad").focus(); const s = { road, limits: $("#sLim").value.trim() }; C.list.push({ ...s, id: "", code: "" }); savePrefs(); startStreet(s); };
// Tag: signs, stormwater inlets and road issues. The time and position are taken the moment Tag is tapped.
C.tag = { ty: "sign", kind: { sign: "", inlet: "", issue: "" }, cond: "", side: "Right" };
function chipRow(sel, items, cur, onPick) {
  $(sel).innerHTML = items.map(f => `<button data-v="${esc(f)}" class="${f === cur ? "on" : ""}">${esc(f)}</button>`).join("");
  $$(sel + " button").forEach(b => b.onclick = () => { onPick(b.dataset.v === cur ? "" : b.dataset.v); });
}
function drawTag() {
  const g = C.tag, def = ASSET_TYPES[g.ty];
  $$("#tagType button").forEach(b => b.classList.toggle("on", b.dataset.ty === g.ty));
  chipRow("#flagChips", def ? def.kinds : FLAGS, g.kind[g.ty], v => { g.kind[g.ty] = v; drawTag(); });
  $("#condWrap").hidden = !def; if (!C.walking) $("#walkExtra").hidden = true;
  if (def) { chipRow("#condChips", def.conds, g.cond, v => { g.cond = v; drawTag(); }); chipRow("#sideChips", ASSET_SIDES, g.side, v => { g.side = v; drawTag(); }); }
}
$$("#tagType button").forEach(b => b.onclick = () => { C.tag.ty = b.dataset.ty; C.tag.cond = ""; drawTag(); });
$("#bFlag").onclick = () => {
  C.flagAt = { t: r1(now()), lat: C.last?.[1] ?? null, lon: C.last?.[2] ?? null };
  C.tag.cond = ""; $("#flagNote").value = ""; $("#tagWhen").textContent = "at " + fmt(C.flagAt.t) + (C.flagAt.lat == null ? " · no GPS yet" : "");
  drawTag(); $("#flagSheet").hidden = false;
};
$("#bFlagSave").onclick = () => {
  const g = C.tag, note = $("#flagNote").value.trim(), road = C.walking ? $("#wStreet").value.trim() : C.cur?.road || "";
  if (C.walking) return saveWalkTag(g, note, road);
  if (g.ty === "issue") { const n = [g.kind.issue, note].filter(Boolean).join(": ") || "Flag"; C.flags.push({ ...C.flagAt, note: n, road }); toast("Road issue saved at " + fmt(C.flagAt.t)); }
  else { if (!g.kind[g.ty]) return toast("Pick the type first"); C.assets.push({ ...C.flagAt, type: g.ty, kind: g.kind[g.ty], cond: g.cond, side: g.side, note, road }); toast(`${g.kind[g.ty]} ${g.ty === "sign" ? "sign" : ""} tagged`.replace("  ", " ")); }
  $("#flagSheet").hidden = true;
};
$("#bFlagX").onclick = () => { $("#flagSheet").hidden = true; C.avg = null; };

/* ---------- walk mode: tag signs and inlets on foot, no video ---------- */
function gpsClass(acc) { return acc == null ? "" : acc <= 8 ? "good" : acc <= 15 ? "fair" : "poor"; }
$("#bWalk").onclick = () => {
  if (!navigator.geolocation && !$("#cPractice").checked) { $("#supportMsg").textContent = "This browser has no GPS, so walk mode can't place tags."; return; }
  savePrefs();
  C.practice = $("#cPractice").checked; C.walking = true; C.t0 = Date.now(); C.id = uid(); C.gps = []; C.segs = []; C.flags = []; C.assets = []; C.avg = null;
  C.meta = () => ({ id: C.id, walk: true, status: "walking", mime: "", ext: "", muni: $("#cMun").value.trim(), driver: $("#cDriver").value.trim(), started: new Date(C.t0).toISOString(), practice: C.practice, gps: C.gps, segs: [], flags: C.flags, assets: C.assets, size: 0, duration: now() });
  putDrive(C.meta());
  $("#wSub").textContent = [$("#cMun").value.trim(), C.practice ? "practice GPS" : ""].filter(Boolean).join(" · ") || "Hartwig Municipal Consulting";
  $("#wStreets").innerHTML = [...new Set(C.list.map(s => s.road))].map(r => `<option value="${esc(r)}">`).join("");
  $("#scrStart").classList.remove("on"); $("#scrWalk").classList.add("on"); window.scrollTo(0, 0);
  drawWalkList(); startGPS(); keepAwake();
};
function walkGps(p) {
  const c = gpsClass(p[3]); $("#wGps").className = "gpsbox " + c;
  $("#wGpsTxt").textContent = `${C.practice ? "Practice GPS" : "GPS"} ±${p[3]} m`;
  $("#wGpsHint").textContent = c === "good" ? "Good signal. Stand at the item and tap a button." : c === "fair" ? "Fair signal. Averaging will help; hold still a little longer." : "Weak signal. Move away from buildings and trees if you can.";
}
$$("[data-wtag]").forEach(b => b.onclick = () => {
  C.tag.ty = b.dataset.wtag; C.tag.cond = ""; C.photo = ""; $("#photoPv").hidden = true; $("#flagNote").value = "";
  C.flagAt = { t: r1(now()) }; C.avg = { s: C.last && C.last[3] <= 30 && now() - C.last[0] < 3 ? [C.last] : [], t0: Date.now() };
  $("#tagWhen").textContent = ""; $("#walkExtra").hidden = false; drawTag(); drawAvg(); $("#flagSheet").hidden = false;
});
function avgPos() {
  const s = C.avg?.s || []; if (!s.length) return null;
  let W = 0, la = 0, lo = 0; s.forEach(p => { const w = 1 / Math.max(1, p[3]) ** 2; W += w; la += p[1] * w; lo += p[2] * w; });
  const accs = s.map(p => p[3]).sort((a, b) => a - b), med = accs[Math.floor(accs.length / 2)];
  return { lat: r6(la / W), lon: r6(lo / W), acc: Math.max(1, Math.round(med)), n: s.length };
}
function drawAvg() {
  if (!C.avg || $("#flagSheet").hidden) return;
  const a = avgPos(), box = $("#avgBox");
  if (!a) { box.className = "avg poor"; $("#avgTxt").textContent = "Hold still while the GPS settles…"; return; }
  box.className = "avg " + (a.n < 3 ? "fair" : gpsClass(a.acc));
  $("#avgTxt").textContent = a.n < 3 ? `Hold still: ${a.n} of 3 readings, ±${a.acc} m` : `Position locked: ${a.n} readings averaged, ±${a.acc} m`;
}
$("#bPhoto").onclick = () => $("#photoIn").click();
$("#photoIn").onchange = e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => { const M = 1024, k = Math.min(1, M / Math.max(img.width, img.height)), cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); C.photo = cv.toDataURL("image/jpeg", 0.72); URL.revokeObjectURL(url); $("#photoPv").src = C.photo; $("#photoPv").hidden = false; $("#bPhoto").textContent = "Retake photo"; };
  img.onerror = () => { URL.revokeObjectURL(url); toast("That photo couldn't be read"); };
  img.src = url;
};
function saveWalkTag(g, note, road) {
  const a = avgPos() || (C.last ? { lat: C.last[1], lon: C.last[2], acc: C.last[3], n: 1 } : null);
  if (!a) return toast("No GPS yet. Wait a few seconds and try again.");
  const at = new Date().toISOString();
  if (g.ty === "issue") { C.flags.push({ t: r1(now()), lat: a.lat, lon: a.lon, note: [g.kind.issue, note].filter(Boolean).join(": ") || "Road issue", road }); toast("Road issue saved"); }
  else { if (!g.kind[g.ty]) return toast("Pick the type first"); C.assets.push({ t: r1(now()), lat: a.lat, lon: a.lon, acc: a.acc, n: a.n, type: g.ty, kind: g.kind[g.ty], cond: g.cond, side: g.side, note, road, at, photo: C.photo || "" }); toast(`${g.kind[g.ty]}${g.ty === "sign" ? " sign" : ""} tagged, ±${a.acc}\u00a0m`); }
  C.avg = null; C.photo = ""; $("#bPhoto").textContent = "Add photo"; $("#flagSheet").hidden = true;
  putDrive(C.meta()).catch(() => toast("Couldn't save to the phone. Storage may be full.")); drawWalkList();
}
function drawWalkList() {
  const items = [...C.assets.map((a, i) => ({ a, i, k: "a" })), ...C.flags.map((a, i) => ({ a, i, k: "f" }))].sort((x, y) => y.a.t - x.a.t);
  const sg = C.assets.filter(a => a.type === "sign").length, il = C.assets.length - sg;
  $("#wCount").textContent = items.length ? `${sg} sign${sg === 1 ? "" : "s"}, ${il} inlet${il === 1 ? "" : "s"}${C.flags.length ? `, ${C.flags.length} road issue${C.flags.length === 1 ? "" : "s"}` : ""}` : "No tags yet";
  $("#wList").innerHTML = items.length ? items.map(({ a, i, k }) => `<div class="witem">${a.photo ? `<img src="${a.photo}" alt="">` : ""}<div class="grow"><b>${esc(k === "f" ? a.note : a.kind + (a.type === "sign" ? " sign" : ""))}</b><div class="muted">${esc([a.cond, a.road, a.acc ? "±" + a.acc + " m" : ""].filter(Boolean).join(" · "))}</div></div><button class="btn danger sm" data-wdel="${k}${i}">Remove</button></div>`).join("") : "Stand right next to the sign or inlet, then tap the button.";
  $$("[data-wdel]").forEach(b => b.onclick = () => { if (!confirm("Remove this tag?")) return; const k = b.dataset.wdel[0], i = +b.dataset.wdel.slice(1); (k === "a" ? C.assets : C.flags).splice(i, 1); putDrive(C.meta()); drawWalkList(); });
}
$("#bWalkEnd").onclick = async () => {
  if (!confirm("Finish this walk and save it on the phone?")) return;
  const m = C.meta(); m.duration = now(); m.status = "done"; await putDrive(m);
  C.walking = false; C.avg = null; stopGPS(); C.wake?.release?.(); C.wake = null;
  $("#scrWalk").classList.remove("on"); $("#scrStart").classList.add("on"); await renderDrives(); window.scrollTo(0, 0);
  toast(`Walk saved: ${m.assets.length} tag${m.assets.length === 1 ? "" : "s"}. Tap Save walk file below.`);
};

window.addEventListener("beforeunload", e => { if (C.recording || C.walking) { e.preventDefault(); e.returnValue = ""; } });
navigator.storage?.persist?.().catch(() => {});
loadPrefs(); support(); renderDrives();

/* ---------- home screen install and offline ---------- */
// Service worker and update check live in update.js
(function installCard() {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (standalone || self["local"+"Storage"].getItem("rrInstallX") === "1") return;
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  if (!ios && !android) return;
  const card = $("#installCard"), how = $("#installHow");
  how.innerHTML = ios
    ? (/CriOS|FxiOS|EdgiOS/.test(ua) ? "On iPhone, open this page in <b>Safari</b>, tap the <b>Share</b> button, then <b>Add to Home Screen</b>." : "Tap the <b>Share</b> button at the bottom of Safari (the square with the arrow), scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.")
    : "Tap the browser menu (three dots) and choose <b>Add to Home screen</b> or <b>Install app</b>.";
  card.hidden = false;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); C.installEvt = e; $("#bInstall").hidden = false; how.textContent = "Tap the button to add it."; });
  $("#bInstall").onclick = async () => { if (!C.installEvt) return; C.installEvt.prompt(); const r = await C.installEvt.userChoice; if (r.outcome === "accepted") card.hidden = true; C.installEvt = null; };
  $("#bInstallX").onclick = () => { self["local"+"Storage"].setItem("rrInstallX", "1"); card.hidden = true; };
  window.addEventListener("appinstalled", () => { card.hidden = true; });
})();
if (location.hash === "#walk") setTimeout(() => $("#bWalk").click(), 300);
