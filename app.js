const EX = window.RR_EXAMPLE || { file: "example-sample.json", name: "Sample Borough" };
/* Road Rater: road condition rating tool. All data stays in the browser and in the project file. */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => "$" + Math.round(n).toLocaleString("en-US");
const mi = n => (Math.round(n * 100) / 100).toFixed(2);
const uid = () => Math.random().toString(36).slice(2, 9);
const today = () => new Date().toISOString().slice(0, 10);
const RATINGS = [5, 4, 3, 2, 1];
// Projects saved before the 1 to 5 scale have no scale flag. Their ratings convert with ceil(old / 2).
const SCALE = 5;
const half = v => (v == null || v === "" || !Number.isFinite(Number(v)) ? v : Math.min(5, Math.max(1, Math.ceil(Number(v) / 2))));
const CONVERTED_MSG = "Ratings converted from the 1 to " + (SCALE * 2) + " scale to 1 to 5";
// Old-scale defaults, kept only to tell which treatment entries the user had edited.
const OLD_DEFAULTS = {
  10: ["Excellent", "New construction; no distress", "None", "No action", 0, 10], 9: ["Excellent", "Recent overlay; like new", "None", "No action", 0, 9],
  8: ["Good", "Recent seal or new pavement; very few cracks", "Routine maintenance / crack seal", "Routine (annual)", 5000, 9], 7: ["Good", "First signs of aging; minor cracking", "Routine maintenance / crack seal", "Routine (annual)", 5000, 8],
  6: ["Fair", "Sound surface with weathering, some cracking", "Crack seal + surface treatment or thin overlay", "Later (2031-2033)", 60000, 8], 5: ["Fair", "Moderate cracking, raveling; structurally sound", "Crack seal + surface treatment or thin overlay", "Later (2031-2033)", 90000, 8],
  4: ["Fair-Poor", "Significant cracking, patching, first signs of structural distress", "Spot base repair + mill & overlay", "Middle (2029-2030)", 175000, 9], 3: ["Poor", "Severe cracking, alligator areas, patching", "Full base repair + mill & overlay", "Early (2027-2028)", 250000, 9],
  2: ["Failed", "Severe deterioration, potholes, base failure", "Reconstruction", "Immediate (2027)", 450000, 10], 1: ["Failed", "Total loss of pavement integrity", "Reconstruction", "Immediate (2027)", 600000, 10],
};
// Converts a raw project object in place. Returns true when it was on the old scale.
function migrateScale(d) {
  if (!d || typeof d !== "object" || Number(d.scale) === SCALE) return false;
  (Array.isArray(d.segments) ? d.segments : []).forEach(s => { if (s && s.r) { s.r.final = half(s.r.final); s.r.suggested = half(s.r.suggested); } });
  (Array.isArray(d.checks) ? d.checks : []).forEach(c => {
    const res = Array.isArray(c.results) ? c.results : [];
    res.forEach(x => { x.first = half(x.first); x.second = half(x.second); });
    const ok = res.filter(x => Number.isFinite(+x.first) && Number.isFinite(+x.second));
    if (ok.length) { c.exact = Math.round(ok.filter(x => +x.first === +x.second).length / ok.length * 100); c.within = Math.round(ok.filter(x => Math.abs(x.first - x.second) <= 1).length / ok.length * 100); }
  });
  const old = d.treatments && typeof d.treatments === "object" ? d.treatments : {}, nt = {};
  for (const k of RATINGS) {
    const o = old[k * 2] || {}, od = OLD_DEFAULTS[k * 2], D = DEFAULT_TREATMENTS[k], t = {};
    // Keep only what the user changed from the old defaults. Everything else takes the new defaults.
    ["cond", "desc", "t", "window", "cost", "after"].forEach((f, i) => { if (o[f] != null && o[f] !== "" && String(o[f]) !== String(od[i])) t[f] = f === "after" ? half(o[f]) : o[f]; });
    nt[k] = { ...D, ...t };
  }
  d.treatments = nt;
  if (d.plan && Number.isFinite(Number(d.plan.decay))) d.plan.decay = Number(d.plan.decay) / 2;
  d.scale = SCALE;
  return true;
}

function blank() {
  return {
    project: { municipality: "", rater: "", season: "", notes: "", county: "", state: "Pennsylvania" },
    scale: SCALE, treatments: JSON.parse(JSON.stringify(DEFAULT_TREATMENTS)),
    segments: [], questions: [], filming: [], drives: [], assets: [], coverage: null,
    plan: { budget: 400000, years: 5, escalation: 4, preserveShare: 30, decay: 0.25 },
    checks: [],
  };
}
let S = blank();
let dirty = false;
let ui = { tab: "setup", sel: null, filter: "", show: "all", videoURL: null, videoName: "", checkRun: null, sort: "rating" };

function persist() { dirty = true; renderMeta(); }

/* Autosave: keeps a working copy of the project in this browser so a closed tab, a refresh or a
   dead battery doesn't lose work. The project file (Save button) is still the real backup. */
const AUTO = { db: null, h: 0, at: 0 };
function autoDB() {
  if (AUTO.db) return AUTO.db;
  const idb = self["indexed" + "DB"];
  AUTO.db = new Promise((ok, no) => { if (!idb) return no(); const q = idb.open("road-rater-app", 1); q.onupgradeneeded = () => q.result.createObjectStore("draft"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  return AUTO.db;
}
function autoWrite() {
  clearTimeout(AUTO.h); AUTO.h = 0;
  const rec = { at: Date.now(), dirty, S: JSON.parse(JSON.stringify(S)) };
  return autoDB().then(db => new Promise((ok, no) => { const t = db.transaction("draft", "readwrite"); t.objectStore("draft").put(rec, "current"); t.oncomplete = () => { AUTO.at = rec.at; renderMeta(); ok(); }; t.onerror = () => no(t.error); }))
    .catch(() => {});
}
function autoRead() { return autoDB().then(db => new Promise(ok => { const q = db.transaction("draft").objectStore("draft").get("current"); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); })).catch(() => null); }
function autosave() { clearTimeout(AUTO.h); AUTO.h = setTimeout(autoWrite, 700); }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && AUTO.h) autoWrite(); });
window.addEventListener("pagehide", () => { if (AUTO.h) autoWrite(); });
const clock = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function saveFile() { download(`${fileSafe(S.project.municipality)}_road_ratings.json`, JSON.stringify(S, null, 1), "application/json"); dirty = false; autoWrite(); toast("Project file saved to your Downloads"); }
document.addEventListener("keydown", e => { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "s") { e.preventDefault(); saveFile(); } });
window.addEventListener("beforeunload", e => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
function toast(m, ms) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), ms || 2600); }
function download(name, data, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}
function fileSafe(s) { return (s || "Project").replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, ""); }
function rated() { return S.segments.filter(s => s.r && s.r.final && !s.nr); }
function chip(r) { return r ? `<span class="chip" style="background:${RATING_COLORS[r]};color:${RATING_TEXT(r)}">${r}</span>` : `<span class="chip none">–</span>`; }
function nrChip() { return `<span class="chip none" title="Not rated, re-shoot">N/R</span>`; }
function segChip(s) { return s.nr ? nrChip() : chip(s.r?.final); }
// Weight by miles only when every rated segment has a length. Otherwise count segments, like the Excel summary.
function byMiles(list = rated()) { return list.length > 0 && list.every(s => +s.miles > 0); }
function w(s, m) { return m ? +s.miles : 1; }
function unitTxt(n, m) { return m ? `${mi(n)} mi` : `${Math.round(n)} segment${Math.round(n) === 1 ? "" : "s"}`; }
// Optional project notice (e.g. sample data) and data credit, shown on Setup, Results, Map and the report.
function noticeHTML() { const p = S.project; return p.notice || p.credit ? `<div class="note notice" role="note">${p.notice ? `<b>${esc(p.notice)}</b>` : ""}${p.notice && p.credit ? "<br>" : ""}${p.credit ? `<span class="small">${esc(p.credit)}</span>` : ""}</div>` : ""; }
function segLimits(s) { return s.limits || [s.from, s.to].filter(Boolean).join(" to ") || "No limits entered"; }
function T(r) { return S.treatments[r] || DEFAULT_TREATMENTS[r]; }

/* ---------- Excel library, loaded only when needed ---------- */
let xlP = null;
function loadXL() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return xlP ||= new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "vendor/exceljs.min.js"; sc.onload = () => ok(window.ExcelJS); sc.onerror = () => { xlP = null; no(new Error("Excel library failed to load")); }; document.head.appendChild(sc); });
}
async function excelBlob(blankOnly) {
  const X = await loadXL();
  const src = blankOnly ? Object.assign(blank(), { project: { municipality: "", season: "", rater: "", notes: "" } }) : S;
  const wb = RRX.build(src, X, { blankRows: blankOnly ? 150 : 25, coverage: blankOnly ? null : covSummary() });
  return new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
async function exportExcel(blankOnly) {
  try {
    toast(blankOnly ? "Building the blank template" : "Building the Excel inventory");
    const name = blankOnly ? "Road_Condition_Inventory_Template.xlsx" : `${fileSafe(S.project.municipality)}_Road_Condition_Inventory.xlsx`;
    download(name, await excelBlob(blankOnly));
    toast(blankOnly ? "Blank template downloaded" : "Excel inventory downloaded");
  } catch (e) { console.error(e); toast("Couldn't build the Excel file"); }
}
async function importExcel(file) {
  try {
    const X = await loadXL();
    const d = await RRX.read(await file.arrayBuffer(), X);
    const fresh = blank();
    fresh.project = { ...fresh.project, ...d.project };
    fresh.segments = d.segments.map(s => ({ ...s, id: uid() }));
    fresh.questions = d.questions; fresh.filming = d.filming; fresh.assets = d.assets || [];
    for (const k of Object.keys(d.scale)) fresh.treatments[k] = { ...fresh.treatments[k], ...Object.fromEntries(Object.entries(d.scale[k]).filter(([, v]) => v)) };
    S = sanitize(fresh); ui.sel = null; persist(); renderAll();
    toast(d.converted ? `${S.segments.length} segments imported. ${CONVERTED_MSG}` : `${S.segments.length} segments imported from ${file.name}`, d.converted ? 5000 : 0);
  } catch (e) { console.error(e); toast(e.message && e.message.startsWith("No sheet") ? "That workbook doesn't have a Street and Rating sheet" : "Couldn't read that Excel file"); }
}

/* ---------- header ---------- */
function renderMeta() {
  const r = rated().length, n = S.segments.length;
  $("#projectMeta").innerHTML = S.project.municipality
    ? `<b>${esc(S.project.municipality)}</b>${S.project.season ? " · " + esc(S.project.season) : ""} · ${r} of ${n} segments rated`
    : `No project set up yet`;
  if (S.segments.length) $("#projectMeta").innerHTML += dirty
    ? ` · <span style="color:#f3c77a">${AUTO.at ? "Autosaved " + clock(AUTO.at) + ", not yet saved to a file" : "Unsaved changes"}</span>`
    : ` · Saved to file`;
  autosave();
}
$("#btnSave").onclick = saveFile;
$("#btnOpen").onclick = () => $("#fileOpen").click();
$("#fileOpen").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  if (/\.xlsx$/i.test(f.name)) { importExcel(f); e.target.value = ""; return; }
  f.text().then(t => { try { const d = JSON.parse(t); if (d.type === "road-rater-drive") { const r = importDrive(d); toast(r.walk ? `Walk file loaded: ${r.tags} new tag${r.tags === 1 ? "" : "s"}` : `Drive file loaded: ${r.linked} linked, ${r.added} added${r.tags ? `, ${r.tags} sign and inlet tags` : ""}`); renderAll(); return; } if (!d.segments) throw 0; const conv = migrateScale(d); S = sanitize(Object.assign(blank(), d)); ui.sel = null; dirty = conv; renderAll(); conv ? toast(CONVERTED_MSG, 5000) : toast("Project opened"); } catch { toast("That file isn't a Road Rater project"); } });
  e.target.value = "";
};
$$(".tabs button").forEach(b => b.onclick = () => go(b.dataset.tab));
function go(tab) {
  ui.tab = tab; if (VID.el && !VID.el.paused) VID.el.pause();
  $$(".tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  $$(".tab").forEach(s => s.classList.toggle("active", s.id === "tab-" + tab));
  render(tab); window.scrollTo(0, 0);
}
function sanitize(d) {
  const num = (v, lo, hi) => { v = Number(v); return Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null; };
  const str = v => (v == null ? "" : String(v));
  const tnum = v => { if (v == null || v === "") return null; v = Number(v); return Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null; };
  d.project = { municipality: str(d.project?.municipality), rater: str(d.project?.rater), season: str(d.project?.season), notes: str(d.project?.notes), notice: str(d.project?.notice), credit: str(d.project?.credit), county: str(d.project?.county), state: str(d.project?.state ?? "Pennsylvania") };
  d.segments = (Array.isArray(d.segments) ? d.segments : []).map(s => {
    const notes = [str(s.notes), str(s.r?.notes)].filter(Boolean).join(" ");
    return { id: str(s.id || uid()).replace(/[^a-z0-9]/gi, "") || uid(), code: str(s.code), road: str(s.road), limits: str(s.limits) || [str(s.from), str(s.to)].filter(Boolean).join(" to "),
      video: str(s.video), vtime: str(s.vtime), distress: str(s.distress), notes, nr: !!s.nr,
      cs: tnum(s.cs), ce: tnum(s.ce), photos: (Array.isArray(s.photos) ? s.photos : []).filter(p => p && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(p.data)).slice(0, 6).map(p => ({ t: tnum(p.t) ?? 0, data: p.data, note: str(p.note), src: str(p.src) })),
      miles: Math.max(0, Number(s.miles) || 0), importance: num(s.importance, 1, 3) || 1, cls: str(s.cls || "Local"),
      surface: ["asphalt", "concrete", "gravel"].includes(s.surface) ? s.surface : "asphalt",
      r: s.r ? { checks: s.r.checks && typeof s.r.checks === "object" ? Object.fromEntries(Object.entries(s.r.checks).filter(([, v]) => v === "typical" || v === "isolated")) : {},
        final: num(s.r.final, 1, 5), suggested: num(s.r.suggested, 1, 5), reason: str(s.r.reason), imported: !!s.r.imported, rater: str(s.r.rater), date: str(s.r.date),
        video: s.r.video == null || s.r.video === "" ? null : Math.max(0, Math.round(Number(s.r.video) || 0)) } : null };
  });
  d.treatments = d.treatments || {};
  for (const r of RATINGS) { const t = d.treatments[r] || {}, D = DEFAULT_TREATMENTS[r]; d.treatments[r] = { ...D, cond: str(t.cond || D.cond), desc: str(t.desc || D.desc), t: str(t.t || D.t), window: str(t.window || D.window), kind: D.kind, cost: Math.max(0, Number(t.cost ?? D.cost) || 0), after: num(t.after, 1, 5) || D.after }; }
  for (const k of Object.keys(d.treatments)) if (!RATINGS.includes(+k)) delete d.treatments[k];
  d.scale = SCALE;
  d.plan = { ...blank().plan, ...(d.plan || {}) }; for (const k of Object.keys(d.plan)) d.plan[k] = Number(d.plan[k]) || 0;
  d.questions = (Array.isArray(d.questions) ? d.questions : []).map(q => ({ topic: str(q.topic), text: str(q.text) }));
  d.filming = (Array.isArray(d.filming) ? d.filming : []).map(g => ({ name: str(g.name), items: (Array.isArray(g.items) ? g.items : []).map(i => ({ done: !!i.done, street: str(i.street), area: str(i.area), date: str(i.date), notes: str(i.notes) })) }));
  d.drives = (Array.isArray(d.drives) ? d.drives : []).map(sanitizeDrive);
  d.assets = (Array.isArray(d.assets) ? d.assets : []).map(sanitizeAsset);
  d.coverage = sanitizeCoverage(d.coverage);
  d.checks = (Array.isArray(d.checks) ? d.checks : []).map(c => ({ date: str(c.date), rater: str(c.rater), exact: Number(c.exact) || 0, within: Number(c.within) || 0, results: (c.results || []).map(x => ({ id: str(x.id), road: str(x.road), limits: str(x.limits), first: num(x.first, 1, 5), second: num(x.second, 1, 5) })) }));
  return d;
}
// Coverage cache: the boundary and public roads from OpenStreetMap, kept so the check works offline.
function sanitizeCoverage(c) {
  if (!c || typeof c !== "object") return null;
  const n = v => { v = Number(v); return Number.isFinite(v) ? v : null; }, str = v => (v == null ? "" : String(v));
  const pt = p => Array.isArray(p) && n(p[0]) != null && n(p[1]) != null && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 ? [n(p[0]), n(p[1])] : null;
  const ring = r => (Array.isArray(r) ? r.map(pt).filter(Boolean) : []);
  const boundary = (Array.isArray(c.boundary) ? c.boundary : []).map(poly => (Array.isArray(poly) ? poly.map(ring).filter(r => r.length >= 3) : [])).filter(p => p.length);
  const roads = (Array.isArray(c.roads) ? c.roads : []).map(w => ({ id: n(w.id) ?? 0, n: str(w.n), r: str(w.r), h: str(w.h), s: str(w.s), p: (Array.isArray(w.p) ? w.p : []).map(pt).filter(Boolean) })).filter(w => w.p.length > 1);
  if (!boundary.length || !roads.length) return null;
  return { v: 1, fetched: str(c.fetched), attribution: str(c.attribution) || "Road network \u00a9 OpenStreetMap contributors, ODbL", source: str(c.source),
    place: { name: str(c.place?.name), display: str(c.place?.display), osm: str(c.place?.osm), kind: str(c.place?.kind) }, boundary, roads, hideState: c.hideState !== false };
}
function renderAll() { renderMeta(); ["setup", "rate", "results", "plan", "field", "check", "rules"].forEach(render); if (ui.tab === "map") rMap(); if (ui.tab === "assets") rAssets(); }
function render(t) { ({ setup: rSetup, rate: rRate, results: rResults, plan: rPlan, map: rMap, assets: rAssets, field: rField, check: rCheck, rules: rRules })[t](); }
function nextCode() { const n = S.segments.map(s => parseInt(String(s.code).replace(/\D/g, ""), 10)).filter(Number.isFinite); return `R-${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, "0")}`; }

/* ---------- setup ---------- */
function rSetup() {
  const p = S.project, el = $("#tab-setup"), tot = S.segments.reduce((a, s) => a + (+s.miles || 0), 0);
  el.innerHTML = `
  <h2>Project setup</h2>
  ${noticeHTML()}
  <p class="lead">Each project follows the Hartwig road condition inventory format: one row per segment with the street, limits, source video, video time, condition rating, observed distress and notes. Start from the Excel template, import an inventory you already have, or open the ${esc(EX.name)} example to see a finished survey. Your work is autosaved in this browser as you go. Tap Save to keep a project file on your computer as the backup.</p>
  <div class="grid2">
    <div class="card">
      <h3>Project</h3>
      <label class="f">Municipality<input id="pMun" value="${esc(p.municipality)}" placeholder="e.g. Sample Borough"></label>
      <div class="grid2" style="gap:12px">
        <label class="f">Rater<input id="pRater" value="${esc(p.rater)}" placeholder="Your name"></label>
        <label class="f">Survey<input id="pSeason" value="${esc(p.season)}" placeholder="e.g. Video windshield survey, October 2026"></label>
      </div>
      <div class="grid2" style="gap:12px">
        <label class="f">County <span class="muted">(optional, helps the coverage check find the boundary)</span><input id="pCounty" value="${esc(p.county)}" placeholder="e.g. Butler"></label>
        <label class="f">State<input id="pState" value="${esc(p.state)}" placeholder="Pennsylvania"></label>
      </div>
      <label class="f">Notes<textarea id="pNotes" rows="2">${esc(p.notes)}</textarea></label>
    </div>
    <div class="card">
      <h3>Road inventory</h3>
      <p class="small muted" style="margin-top:0">The Excel template has the same sheets as the Hartwig road condition inventory: Road Inventory, Summary, Open Questions, Video Checklist and Rating Scale. Fill it in by hand or here, and move between the two at any time.</p>
      <div class="row">
        <button class="btn" id="bImportX">Import Excel inventory</button>
        <button class="btn sec" id="bTemplateX">Download blank Excel template</button>
        <button class="btn sec" id="bAdd">Add a row</button>
        <input type="file" id="xlsxIn" accept=".xlsx" hidden>
        <input type="file" id="csvIn" accept=".csv,text/csv" hidden>
      </div>
      <div class="row" style="margin-top:14px">
        <button class="btn sec sm" id="bSample">Open the ${esc(EX.name)} example</button>
        <button class="btn sm" id="bPhoneDrvS" hidden>Load drives from this device</button>
        <button class="btn sec sm" id="bImport">Import CSV</button>
        <button class="btn danger sm" id="bClear">Start a new project</button>
      </div>
    </div>
  </div>
  <div class="card" style="margin-top:18px">
    <div class="row"><h3 style="margin:0">Segments (${S.segments.length}${tot ? `, ${mi(tot)} miles` : ""})</h3><span class="spacer"></span><span class="small muted">Length is optional. Add it to get mileage totals, cost estimates and the budget plan.</span></div>
    <div class="tablewrap" style="margin-top:10px">${S.segments.length ? `
      <table class="edit"><thead><tr><th>ID</th><th>Street</th><th>Segment / limits</th><th>Source video</th><th>Video time</th><th class="num">Length (mi)</th><th>Surface</th><th title="1 = low traffic, 3 = main route">Priority</th><th>Rating</th><th></th></tr></thead><tbody>
      ${S.segments.map(s => `<tr data-id="${s.id}">
        <td style="width:78px"><input data-k="code" value="${esc(s.code)}"></td>
        <td style="min-width:140px"><input data-k="road" value="${esc(s.road)}"></td><td style="min-width:180px"><input data-k="limits" value="${esc(s.limits)}"></td>
        <td style="min-width:160px"><input data-k="video" value="${esc(s.video)}"></td><td style="width:100px"><input data-k="vtime" value="${esc(s.vtime)}"></td>
        <td style="width:84px"><input data-k="miles" type="number" step="0.01" min="0" value="${s.miles || ""}"></td>
        <td style="width:104px"><select data-k="surface">${["asphalt", "concrete", "gravel"].map(o => `<option ${s.surface === o ? "selected" : ""}>${o}</option>`).join("")}</select></td>
        <td style="width:70px"><select data-k="importance">${[1, 2, 3].map(o => `<option ${+s.importance === o ? "selected" : ""}>${o}</option>`).join("")}</select></td>
        <td>${segChip(s)}</td>
        <td><button class="btn danger sm" data-del="${s.id}" aria-label="Delete segment">Delete</button></td></tr>`).join("")}
      </tbody></table>` : `<div class="empty">No segments yet. Import an Excel inventory, add rows, or open the ${esc(EX.name)} example.</div>`}
    </div>
  </div>
  <div class="card" style="margin-top:18px">
    <h3>Rating scale, treatments and CIP windows</h3>
    <p class="small muted" style="margin-top:0">This is the Rating Scale sheet of the workbook. Set the CIP windows to match the plan years for this client. Costs are per centerline mile and are placeholders, so replace them with recent local bid prices before showing costs to a client. "After" is the rating a road returns to after treatment, which the budget plan uses.</p>
    <div class="tablewrap" style="max-height:none"><table class="edit"><thead><tr><th>Rating</th><th>Condition</th><th>Recommended treatment</th><th>CIP priority window</th><th class="num">Cost per mile</th><th class="num">After</th></tr></thead><tbody>
    ${RATINGS.map(r => { const t = T(r); return `<tr data-r="${r}"><td>${chip(r)}</td><td style="width:120px"><input data-t="cond" value="${esc(t.cond)}"></td><td><input data-t="t" value="${esc(t.t)}"></td><td style="width:180px"><input data-t="window" value="${esc(t.window)}"></td><td style="width:130px"><input data-t="cost" type="number" step="1000" min="0" value="${t.cost}"></td><td style="width:76px"><input data-t="after" type="number" min="1" max="5" value="${t.after}"></td></tr>`; }).join("")}
    </tbody></table></div>
  </div>`;
  const bind = (id, k) => $(id).oninput = e => { S.project[k] = e.target.value; persist(); };
  bind("#pMun", "municipality"); bind("#pRater", "rater"); bind("#pSeason", "season"); bind("#pNotes", "notes"); bind("#pCounty", "county"); bind("#pState", "state");
  $$("tr[data-id] [data-k]", el).forEach(i => i.onchange = e => {
    const s = S.segments.find(x => x.id === e.target.closest("tr").dataset.id), k = e.target.dataset.k;
    s[k] = k === "miles" ? Math.max(0, +e.target.value || 0) : k === "importance" ? +e.target.value : e.target.value;
    if (k === "vtime") { s.cs = null; s.ce = null; }
    if (k === "surface" && s.r) { s.r = null; toast("Surface changed, so the rating was cleared"); rSetup(); }
    persist();
  });
  $$("[data-del]", el).forEach(b => b.onclick = () => confirmBox("Delete this segment and its rating?", () => { S.segments = S.segments.filter(s => s.id !== b.dataset.del); persist(); rSetup(); }));
  $$("tr[data-r] [data-t]", el).forEach(i => i.onchange = e => { const r = e.target.closest("tr").dataset.r, k = e.target.dataset.t; S.treatments[r][k] = k === "cost" || k === "after" ? +e.target.value : e.target.value; persist(); });
  $("#bAdd").onclick = () => { S.segments.push({ id: uid(), code: nextCode(), road: "", limits: "", video: "", vtime: "", distress: "", notes: "", nr: false, miles: 0, surface: "asphalt", cls: "Local", importance: 1, r: null }); persist(); rSetup(); };
  $("#bTemplateX").onclick = () => exportExcel(true);
  $("#bImportX").onclick = () => { const go = () => $("#xlsxIn").click(); S.segments.length ? confirmBox("Importing an Excel inventory replaces the current project. Continue?", go) : go(); };
  $("#xlsxIn").onchange = e => { const f = e.target.files[0]; if (f) importExcel(f); e.target.value = ""; };
  $("#bImport").onclick = () => $("#csvIn").click();
  $("#csvIn").onchange = e => { const f = e.target.files[0]; if (f) f.text().then(importCSV); e.target.value = ""; };
  $("#bSample").onclick = () => confirmBox(`Open the ${EX.name} example? This replaces the current project.`, loadExample);
  phoneDrives().then(l => { const x = $("#bPhoneDrvS"); if (!x || !l.length) return; x.hidden = false; x.textContent = `Load ${l.length} drive${l.length === 1 ? "" : "s"} from this device`; x.onclick = () => loadPhoneDrives(); });
  $("#bClear").onclick = () => confirmBox("Start a new project? Save a project file first if you want to keep this one.", () => { S = blank(); ui.sel = null; persist(); renderAll(); });
}
async function loadExample() {
  try {
    const d = await (await fetch(EX.file)).json(), conv = migrateScale(d);
    S = sanitize(Object.assign(blank(), d)); ui.sel = null; dirty = false; renderAll(); toast(conv ? CONVERTED_MSG : `${EX.name} example opened`);
  } catch { toast("Couldn't load the example"); }
}
function parseCSV(t) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
function importCSV(text) {
  const rows = parseCSV(text); if (rows.length < 2) return toast("No rows found in that file");
  const h = rows[0].map(x => x.trim().toLowerCase()), ix = (...n) => h.findIndex(x => n.some(k => x.startsWith(k)));
  const c = { road: ix("street", "road"), lim: ix("segment", "limits"), from: ix("from"), to: ix("to"), miles: ix("length", "mile"), surface: ix("surf"), imp: ix("prior", "imp"), video: ix("source video", "video file"), vt: ix("video time"), rating: h.findIndex(x => x === "rating" || x.startsWith("rating ") || x === "final rating" || x === "condition rating") };
  if (c.road < 0) return toast("The CSV needs a Street column");
  // Any rating above 5 means the file is on the old 10-point scale, so the whole file converts.
  const rv = r => { const v = c.rating >= 0 ? parseInt((r[c.rating] || "").trim(), 10) : NaN; return Number.isFinite(v) && v >= 1 && v <= 10 ? v : null; };
  const old = rows.slice(1).some(r => rv(r) > 5);
  let n = 0;
  rows.slice(1).forEach(r => {
    const v = rv(r), fin = v == null ? null : old ? half(v) : v, nrv = c.rating >= 0 && /^n\/?r$/i.test((r[c.rating] || "").trim());
    const g = k => (c[k] >= 0 ? (r[c[k]] || "").trim() : ""), surf = (g("surface") || "asphalt").toLowerCase();
    S.segments.push({ id: uid(), code: nextCode(), road: g("road"), limits: g("lim") || [g("from"), g("to")].filter(Boolean).join(" to "), video: g("video"), vtime: g("vt"), distress: "", notes: "", nr: false,
      miles: parseFloat(g("miles")) || 0, surface: ["asphalt", "concrete", "gravel"].includes(surf) ? surf : "asphalt", cls: "Local", importance: Math.min(3, Math.max(1, parseInt(g("imp")) || 1)), nr: nrv, r: fin ? { checks: {}, final: fin, suggested: null, reason: "", imported: true, rater: "", date: "", video: null } : null });
    n++;
  });
  persist(); rSetup(); toast(old ? `${n} segments imported. ${CONVERTED_MSG}` : `${n} segments imported`, old ? 5000 : 0);
}
function confirmBox(msg, ok) {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="dialog"><p style="margin-top:0">${esc(msg)}</p><div class="row" style="justify-content:flex-end"><button class="btn sec" data-x>Cancel</button><button class="btn" data-ok>Continue</button></div></div>`;
  document.body.appendChild(bg);
  bg.querySelector("[data-x]").onclick = () => bg.remove();
  bg.querySelector("[data-ok]").onclick = () => { bg.remove(); ok(); };
}

/* ---------- rate ---------- */
function checklistHTML(surface, checks, prefix) {
  if (surface === "gravel") return `<div class="note">Gravel roads use the same 1 to 5 scale. The checklist covers asphalt and concrete, so rate gravel by hand and add notes.</div>`;
  return RATING_RULES[surface].map(g => `<div class="checkgroup"><h4>${g.cat}</h4>${g.items.map(i => {
    const v = checks[i.id] || "";
    return `<div class="ck ${v ? "on-" + v : ""}"><span class="ind" style="background:${RATING_COLORS[i.r]};color:${RATING_TEXT(i.r)}" title="Points to a ${i.r}">${i.r}</span><span>${esc(i.t)}</span>
      <span class="seg3" data-ck="${i.id}" data-p="${prefix}"><button class="${!v ? "on" : ""}" data-v="">No</button><button class="${v === "isolated" ? "on iso" : ""}" data-v="isolated">Isolated</button><button class="${v === "typical" ? "on" : ""}" data-v="typical">Typical</button></span></div>`;
  }).join("")}</div>`).join("");
}
function whyHTML(sug, s) {
  if (!sug) return s.r?.imported && s.r.final ? `<div class="why"><b>Rating imported from the inventory.</b> Mark the checklist to test it against the rating rules.</div>` : `<div class="why muted">Mark what you see in the video or on site. The suggested rating updates as you go.</div>`;
  const g = sug.governing.length ? `<b>Set by:</b><ul>${sug.governing.map(i => `<li>${esc(i.t)} (${i.r})</li>`).join("")}</ul>` : `<b>No typical distress marked</b>, so the starting point is 5.`;
  return `<div class="why">${g}${sug.note ? `<div style="margin-top:6px">${sug.note}</div>` : ""}${sug.structural ? `<div style="margin-top:6px"><span class="tag bad">Structural</span> Rated 2 or below, so the road needs more than surface treatment.</div>` : ""}</div>`;
}
function distressFromChecks(surface, checks) {
  if (surface === "gravel") return "";
  return RATING_RULES[surface].flatMap(g => g.items).filter(i => checks[i.id]).sort((a, b) => a.r - b.r).map(i => (checks[i.id] === "isolated" ? "isolated: " : "") + i.t.charAt(0).toLowerCase() + i.t.slice(1)).join("; ").replace(/^./, c => c.toUpperCase());
}
function rRate() {
  const el = $("#tab-rate");
  if (!S.segments.length) { el.innerHTML = `<h2>Rate roads</h2><div class="card empty">Add road segments in Setup first.<div style="margin-top:12px"><button class="btn" onclick="go('setup')">Go to Setup</button></div></div>`; return; }
  if (!ui.sel || !S.segments.find(s => s.id === ui.sel)) ui.sel = (S.segments.find(s => !s.r?.final && !s.nr) || S.segments[0]).id;
  const s = S.segments.find(x => x.id === ui.sel);
  if (!s.r) s.r = { checks: {}, final: null };
  const sug = s.surface === "gravel" ? null : suggestRating(s.surface, s.r.checks);
  const isDone = x => x.nr || x.r?.final;
  const shown = S.segments.filter(x => (ui.show === "all" || (ui.show === "todo" ? !isDone(x) : isDone(x))) && (`${x.code} ${x.road} ${x.limits} ${x.video}`.toLowerCase().includes(ui.filter.toLowerCase())));
  const finalVal = s.r.final ?? sug?.rating ?? "";
  const overridden = sug && finalVal && +finalVal !== sug.rating;
  const vf = videoFor(s);
  el.innerHTML = `
  <div class="rate-layout">
    <div class="card seglist">
      <div class="filters">
        <input id="segSearch" placeholder="Search street, ID or video" value="${esc(ui.filter)}">
        <div class="seg3" style="margin-top:8px;width:100%;display:flex">${[["all", "All"], ["todo", "To rate"], ["done", "Rated"]].map(([k, l]) => `<button style="flex:1" class="${ui.show === k ? "on" : ""}" data-show="${k}">${l}</button>`).join("")}</div>
        <div class="small muted" style="margin-top:6px">${rated().length} of ${S.segments.length} rated${S.segments.some(x => x.nr) ? `, ${S.segments.filter(x => x.nr).length} to re-shoot` : ""}</div>
      </div>
      ${shown.map(x => `<button class="seg ${x.id === s.id ? "sel" : ""}" data-sel="${x.id}">${segChip(x)}<span><div class="nm">${x.code ? `<span class="code">${esc(x.code)}</span> ` : ""}${esc(x.road || "(unnamed)")}</div><div class="lim">${esc(segLimits(x))}${x.miles ? ` · ${mi(x.miles)} mi` : ""}</div></span></button>`).join("") || `<div class="empty small">No matches</div>`}
    </div>
    <div>
      <div class="card">
        <div><div class="small muted" style="font-weight:700">${esc(s.code || "")}</div><h2 style="margin:0">${esc(s.road || "(unnamed)")}</h2><div class="muted">${esc(segLimits(s))}${s.miles ? ` · ${mi(s.miles)} mi` : ""} · ${esc(s.surface)}</div></div>
        ${s.video || s.vtime ? `<div class="vidref"><b>Source video</b> ${esc(s.video || "not listed")}${s.vtime ? ` · <b>Time</b> ${esc(s.vtime)}` : ""}</div>` : ""}
        <div class="video-box" style="margin-top:12px">
          ${libraryHTML(S.segments)}
          ${vf ? `<div id="vidSlot"></div>${playerControls(true)}`
            : VID.files.size ? `<div class="drop">${s.video ? `No loaded video matches <b>${esc(s.video)}</b>.` : "This segment has no source video listed."} Pick the file to use:
                <div style="margin-top:8px"><select class="sel" id="vPick"><option value="">Choose a loaded video</option>${[...VID.files.values()].map(f => `<option value="${esc(f.name)}">${esc(f.name)}</option>`).join("")}</select></div></div>`
            : `<div class="drop">Load the drive videos to watch each segment's clip while you rate. The app opens the right file from the Source Video name and jumps to the Video Time.</div>`}
          ${photosHTML(s)}
          ${miniMapHTML(s)}
        </div>
        <h3>What do you see on this segment?</h3>
        <p class="small muted" style="margin-top:-4px">Use <b>Typical</b> when a distress is common along the segment. Use <b>Isolated</b> for one or two spots. Rate the typical condition, not the worst spot.</p>
        <div id="cklist">${checklistHTML(s.surface, s.r.checks, "rate")}</div>
      </div>
    </div>
    <div class="card result">
      <h3>Rating</h3>
      ${s.nr ? `<div class="note" style="margin-bottom:12px"><b>Marked N/R.</b> The footage can't be rated, so this segment needs a re-shoot. It is left out of averages and the plan.</div>` : ""}
      ${(() => { const imp = !sug && s.r.imported && s.r.final, v = sug ? sug.rating : imp ? s.r.final : null;
        return `<div class="bigrating"><div class="num" style="${v ? `background:${RATING_COLORS[v]};color:${RATING_TEXT(v)}` : ""}">${v || "–"}</div>
        <div><div style="font-weight:900">${sug ? "Suggested rating" : imp ? "Imported rating" : "Not enough marked yet"}</div><div class="small muted">${v ? `${esc(T(v).cond)} · ${esc(T(v).t)}` : ""}</div></div></div>`; })()}
      ${s.surface === "gravel" ? "" : whyHTML(sug, s)}
      <label class="f">Final rating<select id="finalSel"><option value="">Select</option>${RATINGS.map(r => `<option ${+finalVal === r ? "selected" : ""}>${r}</option>`).join("")}</select></label>
      <div class="small muted" id="finalInfo" style="margin:-4px 0 10px">${finalVal ? `${esc(T(+finalVal).cond)} · ${esc(T(+finalVal).window)}` : ""}</div>
      <label class="f" id="reasonWrap" style="${overridden || s.surface === "gravel" ? "" : "display:none"}">${s.surface === "gravel" ? "Basis for the rating" : "Reason for changing the suggested rating (required)"}<textarea id="reason" rows="2">${esc(s.r.reason || "")}</textarea></label>
      <label class="f">Observed distress<textarea id="segDist" rows="2" placeholder="e.g. Alligator cracking, patches, worn surface">${esc(s.distress)}</textarea></label>
      ${s.surface !== "gravel" && Object.keys(s.r.checks).length ? `<button class="linkbtn" id="bFillDist">Fill from the checklist</button>` : ""}
      <label class="f">Notes / items needing clarification<textarea id="segNotes" rows="2" placeholder="Limits to confirm, ownership, utilities, structures">${esc(s.notes)}</textarea></label>
      <div class="row"><button class="btn teal" id="bSaveNext">Save and next</button><button class="btn sec" id="bSaveOnly">Save</button></div>
      <details class="keys"><summary class="small">Keyboard shortcuts</summary><table class="small">${KEYS_HELP.map(([k, d]) => `<tr><td class="nw"><kbd>${k}</kbd></td><td>${d}</td></tr>`).join("")}</table></details>
      <div class="row" style="margin-top:10px"><button class="btn ${s.nr ? "sec" : "danger"} sm" id="bNR">${s.nr ? "Clear N/R" : "Mark N/R (re-shoot)"}</button></div>
      ${s.r.final && !s.nr ? `<div class="small muted" style="margin-top:10px">${s.r.imported && !s.r.date ? `Imported as ${s.r.final}` : `Saved as ${s.r.final}${s.r.rater ? ` by ${esc(s.r.rater)}` : ""}${s.r.date ? ` on ${esc(s.r.date)}` : ""}`}</div>` : ""}
    </div>
  </div>`;
  $("#segSearch").oninput = e => { ui.filter = e.target.value; rRate(); const i = $("#segSearch"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
  $$("[data-show]", el).forEach(b => b.onclick = () => { ui.show = b.dataset.show; rRate(); });
  $$("[data-sel]", el).forEach(b => b.onclick = () => { ui.sel = b.dataset.sel; rRate(); });
  $$('[data-p="rate"] button', el).forEach(b => b.onclick = () => {
    const id = b.parentElement.dataset.ck, v = b.dataset.v;
    if (v) s.r.checks[id] = v; else delete s.r.checks[id];
    if (s.r.final && !s.r.reason) s.r.final = null; // re-derive unless deliberately overridden
    persist(); const y = window.scrollY; rRate(); window.scrollTo(0, y);
  });
  $("#finalSel").onchange = e => { const v = +e.target.value; $("#reasonWrap").style.display = (sug && v && v !== sug.rating) || s.surface === "gravel" ? "" : "none"; $("#finalInfo").textContent = v ? `${T(v).cond} · ${T(v).window}` : ""; };
  if ($("#bFillDist")) $("#bFillDist").onclick = () => { $("#segDist").value = distressFromChecks(s.surface, s.r.checks); };
  const save = next => {
    const v = +$("#finalSel").value, reason = $("#reason").value.trim();
    if (!v) return toast("Pick a final rating first");
    if (s.surface !== "gravel" && sug && v !== sug.rating && !reason) return toast("Add a reason for changing the suggested rating");
    if (s.surface === "gravel" && !reason) return toast("Add a short basis for the gravel rating");
    let dist = $("#segDist").value.trim(); if (!dist && sug) dist = distressFromChecks(s.surface, s.r.checks);
    Object.assign(s.r, { final: v, suggested: sug?.rating ?? null, reason: (sug && v !== sug.rating) || s.surface === "gravel" ? reason : "", rater: S.project.rater, date: today(), imported: s.r.imported && !sug });
    s.distress = dist; s.notes = $("#segNotes").value.trim(); s.nr = false;
    persist(); toast(`Saved ${s.road || "segment"} as ${v}`);
    if (next) { const i = S.segments.indexOf(s); const n = S.segments.slice(i + 1).find(x => !x.r?.final && !x.nr) || S.segments.find(x => !x.r?.final && !x.nr); if (n) ui.sel = n.id; }
    rRate();
  };
  $("#bSaveNext").onclick = () => save(true); $("#bSaveOnly").onclick = () => save(false);
  $("#bNR").onclick = () => { s.nr = !s.nr; s.distress = $("#segDist").value.trim(); s.notes = $("#segNotes").value.trim(); persist(); rRate(); toast(s.nr ? "Marked N/R for a re-shoot" : "N/R cleared"); };
  const keep = () => { const y = window.scrollY; rRate(); window.scrollTo(0, y); };
  bindLibrary(el, keep);
  if (vf) { mountPlayer($("#vidSlot"), s, "rate"); bindPlayer(el, s, keep); }
  if ($("#vPick")) $("#vPick").onchange = e => { if (!e.target.value) return; s.video = e.target.value; persist(); keep(); };
  bindPhotos(el, s, keep);
  if ($("#bTag")) $("#bTag").onclick = () => tagFromVideo(s);
  mountMiniMap(s); syncMiniDot();
}
function fmtTime(t) { t = Math.floor(t); const m = Math.floor(t / 60), s = t % 60; return `${m}:${String(s).padStart(2, "0")}`; }

/* ---------- results ---------- */
function windows() {
  const out = [];
  for (let r = 1; r <= SCALE; r++) { const wn = T(r).window, cur = out[out.length - 1]; if (cur && cur.w === wn) cur.hi = r; else out.push({ w: wn, lo: r, hi: r }); }
  return out;
}
function stats(list) {
  const m = byMiles(list), tw = list.reduce((a, s) => a + w(s, m), 0);
  const avg = tw ? list.reduce((a, s) => a + s.r.final * w(s, m), 0) / tw : 0;
  const band = k => list.filter(s => bandOf(s.r.final).key === k).reduce((a, s) => a + w(s, m), 0);
  const need = m ? list.reduce((a, s) => a + T(s.r.final).cost * s.miles, 0) : 0;
  return { m, tw, avg, good: band("good"), fair: band("fair"), poor: band("poor"), need, miles: list.reduce((a, s) => a + (+s.miles || 0), 0) };
}
function rResults() {
  const el = $("#tab-results"), list = rated();
  if (!list.length) { el.innerHTML = `<h2>Results</h2><div class="card empty">Rate at least one segment to see results.</div>`; return; }
  const st = stats(list), m = st.m, nr = S.segments.filter(s => s.nr).length, withNotes = S.segments.filter(s => s.notes && !/^break set at audio/i.test(s.notes)).length;
  const byR = RATINGS.map(r => ({ r, v: list.filter(s => s.r.final === r).reduce((a, s) => a + w(s, m), 0) }));
  const maxV = Math.max(...byR.map(b => b.v), 0.01), pct = x => st.tw ? Math.round(x / st.tw * 100) : 0;
  const wins = windows().map(x => ({ ...x, n: list.filter(s => s.r.final >= x.lo && s.r.final <= x.hi).length, miles: list.filter(s => s.r.final >= x.lo && s.r.final <= x.hi).reduce((a, s) => a + (+s.miles || 0), 0) }));
  const sorted = [...list].sort((a, b) => ui.sort === "rating" ? a.r.final - b.r.final || b.importance - a.importance : ui.sort === "road" ? a.road.localeCompare(b.road) : ui.sort === "id" ? String(a.code).localeCompare(String(b.code)) : T(b.r.final).cost * b.miles - T(a.r.final).cost * a.miles);
  const overrides = list.filter(s => s.r.reason && s.surface !== "gravel"), noCk = list.filter(s => s.surface !== "gravel" && !Object.keys(s.r.checks || {}).length).length;
  el.innerHTML = `
  <div class="row"><div><h2>Results${S.project.municipality ? ": " + esc(S.project.municipality) : ""}</h2><p class="lead" style="margin-bottom:14px">${list.length} of ${S.segments.length} segments rated${st.miles ? `, ${mi(st.miles)} miles` : ""}. ${m ? "Shares are weighted by length." : "Shares count segments, because not every segment has a length."}</p></div><span class="spacer"></span>
    <button class="btn sec" id="bCSV">Download CSV</button><button class="btn sec" id="bReport" title="The full report as a PDF, with a cover page">Download PDF report</button><button class="btn sec sm" id="bReportH" title="The same report as a web page">HTML version</button><button class="btn" id="bXLSX">Download Excel inventory</button><button class="btn teal" id="bPkg" title="One zip with the PDF report, Excel inventory, project file and CSVs, ready to send to the client">Download client package</button></div>
  ${noticeHTML()}
  <div class="kpis">
    <div class="card kpi"><div class="l">Average rating</div><div class="v">${st.avg.toFixed(1)}</div><div class="small muted">${m ? "weighted by miles" : "across rated segments"}</div></div>
    <div class="card kpi"><div class="l">Good (4 to 5)</div><div class="v" style="color:var(--good)">${pct(st.good)}%</div><div class="small muted">${unitTxt(st.good, m)}</div></div>
    <div class="card kpi"><div class="l">Poor (1 to 2)</div><div class="v" style="color:var(--poor)">${pct(st.poor)}%</div><div class="small muted">${unitTxt(st.poor, m)}</div></div>
    ${m ? `<div class="card kpi"><div class="l">Cost to fix everything now</div><div class="v">${money(st.need)}</div><div class="small muted">at the Setup prices</div></div>`
        : `<div class="card kpi"><div class="l">Open items</div><div class="v">${withNotes}</div><div class="small muted">segments with notes${nr ? `, ${nr} to re-shoot` : ""}</div></div>`}
  </div>
  <div class="grid2">
    <div class="card"><h3>CIP priority windows</h3>
      <table><thead><tr><th>Window</th><th>Rating</th><th class="num">Segments</th><th class="num">% of rated</th>${st.miles ? `<th class="num">Miles</th>` : ""}</tr></thead><tbody>
      ${wins.map(x => `<tr><td><span class="swatch" style="background:${RATING_COLORS[x.lo]}"></span><b>${esc(x.w)}</b></td><td>${x.lo === x.hi ? x.lo : `${x.lo} to ${x.hi}`}</td><td class="num">${x.n}</td><td class="num">${Math.round(x.n / list.length * 100)}%</td>${st.miles ? `<td class="num">${mi(x.miles)}</td>` : ""}</tr>`).join("")}
      ${nr ? `<tr><td><span class="swatch" style="background:#c5ced8"></span><b>Not rated (re-shoot)</b></td><td>N/R</td><td class="num">${nr}</td><td></td>${st.miles ? "<td></td>" : ""}</tr>` : ""}
      </tbody></table>
      <h3 style="margin-top:20px">Consistency flags</h3>
      <p class="small" style="margin:0">${overrides.length ? `${overrides.length} rating${overrides.length > 1 ? "s" : ""} changed from the suggested value, each with a reason recorded.` : "No ratings were changed from the suggested value."}
      ${noCk ? ` ${noCk} rating${noCk > 1 ? "s were" : " was"} entered or imported without the checklist.` : ""}
      ${S.checks.length ? ` Last consistency check: ${S.checks[S.checks.length - 1].within}% within one point.` : ` No consistency check run yet.`}</p>
    </div>
    <div class="card"><h3>${m ? "Miles" : "Segments"} by rating</h3><div class="bars">${byR.map(b => `<div class="bar">${chip(b.r)}<div class="track"><div class="fill" style="width:${b.v / maxV * 100}%;background:${RATING_COLORS[b.r]}"></div></div><div class="small"><b>${unitTxt(b.v, m)}</b> · ${pct(b.v)}%</div></div>`).join("")}</div></div>
  </div>
  <div class="card" style="margin-top:18px">
    <div class="row"><h3 style="margin:0">Road inventory</h3><span class="spacer"></span><span class="small muted">Sort</span>
      <select id="sortSel" class="sel">${[["rating", "Worst first"], ["id", "ID"], ["road", "Street"], ...(m ? [["cost", "Highest cost"]] : [])].map(([k, l]) => `<option value="${k}" ${ui.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>ID</th><th>Rating</th><th>Street</th><th>Segment / limits</th><th>Condition</th><th>Observed distress</th><th>Treatment</th><th>CIP window</th>${m ? `<th class="num">Miles</th><th class="num">Est. cost</th>` : ""}<th>Notes</th></tr></thead><tbody>
    ${sorted.map(s => `<tr><td class="small nw">${esc(s.code)}</td><td>${chip(s.r.final)}</td><td><b>${esc(s.road)}</b></td><td class="small">${esc(segLimits(s))}</td><td class="small">${esc(T(s.r.final).cond)}</td><td class="small">${esc(s.distress)}</td><td class="small">${esc(T(s.r.final).t)}</td><td class="small">${esc(T(s.r.final).window)}</td>${m ? `<td class="num">${mi(s.miles)}</td><td class="num">${money(T(s.r.final).cost * s.miles)}</td>` : ""}<td class="small">${s.r.reason ? `<span class="tag warn">Changed from ${s.r.suggested}</span> ${esc(s.r.reason)} ` : ""}${esc(s.notes)}</td></tr>`).join("")}
    </tbody></table></div>
  </div>`;
  $("#sortSel").onchange = e => { ui.sort = e.target.value; rResults(); };
  $("#bXLSX").onclick = () => exportExcel(false);
  $("#bCSV").onclick = () => { download(`${fileSafe(S.project.municipality)}_condition_ratings.csv`, ratingsCSV(), "text/csv"); toast("CSV downloaded"); };
  $("#bReport").onclick = downloadReportPDF;
  $("#bReportH").onclick = () => { download(`${fileSafe(S.project.municipality)}_Road_Condition_Report.html`, reportHTML(), "text/html"); toast("HTML report downloaded"); };
  $("#bPkg").onclick = downloadPackage;
}
function ratingsCSV() {
  const rows = [["ID", "Street", "Segment / Limits", "Source Video", "Video Time", "Rating", "Condition", "Observed Distress", "Recommended Treatment", "CIP Priority Window", "Notes", "Length (mi)", "Surface", "Suggested", "Override reason", "Rater", "Date"]];
  S.segments.forEach(s => { const f = s.nr ? null : s.r?.final; rows.push([s.code, s.road, segLimits(s), s.video, s.vtime, s.nr ? "N/R" : f ?? "", f ? T(f).cond : "", s.distress, f ? T(f).t : "", f ? T(f).window : "", s.notes, s.miles || "", s.surface, s.r?.suggested ?? "", s.r?.reason ?? "", s.r?.rater ?? "", s.r?.date ?? ""]); });
  return toCSV(rows);
}
function planCSV() {
  const plan = runPlan(true), rows = [["Year", "ID", "Street", "Segment / Limits", "Miles", "Rating at time of work", "Treatment", "Est cost (escalated)", "Category"]];
  plan.forEach(y => y.work.forEach(w => rows.push([y.year, w.x.s.code, w.x.s.road, segLimits(w.x.s), w.x.s.miles, w.rating, w.t, Math.round(w.cost), "Roads & Streets"])));
  return toCSV(rows);
}
function toCSV(rows) { return rows.map(r => r.map(v => { v = String(v ?? ""); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(",")).join("\n"); }

/* ---------- plan ---------- */
function runPlan(withWork = true) {
  const P = S.plan, segs = rated().filter(s => s.surface !== "gravel").map(s => ({ s, cur: s.r.final }));
  const years = [], first = new Date().getFullYear() + 1;
  for (let y = 0; y < P.years; y++) {
    const f = Math.pow(1 + P.escalation / 100, y), work = [];
    if (withWork) {
      let pres = P.budget * P.preserveShare / 100, rehab = P.budget - pres;
      const r = x => Math.max(1, Math.round(x.cur));
      const costOf = x => T(r(x)).cost * x.s.miles * f;
      const pc = segs.filter(x => r(x) >= 3 && r(x) <= 4).sort((a, b) => r(a) - r(b) || b.s.importance - a.s.importance);
      const rc = segs.filter(x => r(x) <= 2).sort((a, b) => b.s.importance - a.s.importance || r(a) - r(b));
      const fund = (list, pool) => { for (const x of list) { const c = costOf(x); if (c > 0 && c <= pool && !x.done) { pool -= c; x.done = true; work.push({ x, rating: r(x), cost: c, t: T(r(x)).t }); } } return pool; };
      rehab += fund(pc, pres); // leftover preservation money moves to rehab
      const left = fund(rc, rehab);
      fund(pc, left); // and leftover rehab money back to preservation
    }
    segs.forEach(x => { if (x.done) { x.cur = T(Math.max(1, Math.round(x.cur))).after; x.done = false; } else x.cur = Math.max(1, x.cur - P.decay); });
    const miles = segs.reduce((a, x) => a + x.s.miles, 0);
    years.push({ year: first + y, work, spend: work.reduce((a, w) => a + w.cost, 0), avg: miles ? segs.reduce((a, x) => a + x.cur * x.s.miles, 0) / miles : 0, poor: segs.filter(x => x.cur < 2.5).reduce((a, x) => a + x.s.miles, 0) });
  }
  return years;
}
function windowsHTML() {
  const list = rated();
  return windows().filter(x => list.some(s => s.r.final >= x.lo && s.r.final <= x.hi)).map(x => {
    const segs = list.filter(s => s.r.final >= x.lo && s.r.final <= x.hi).sort((a, b) => a.r.final - b.r.final || a.road.localeCompare(b.road));
    const ml = segs.reduce((a, s) => a + (+s.miles || 0), 0);
    return `<details class="card win" ${x.lo <= 2 ? "open" : ""}><summary><span class="swatch" style="background:${RATING_COLORS[x.lo]}"></span><b>${esc(x.w)}</b><span class="muted small">Rating ${x.lo === x.hi ? x.lo : `${x.lo} to ${x.hi}`} · ${segs.length} segment${segs.length > 1 ? "s" : ""}${ml ? ` · ${mi(ml)} mi` : ""} · ${esc(T(x.lo).t)}</span></summary>
      <div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>ID</th><th>Rating</th><th>Street</th><th>Segment / limits</th><th>Treatment</th><th>Notes</th></tr></thead><tbody>
      ${segs.map(s => `<tr><td class="small nw">${esc(s.code)}</td><td>${chip(s.r.final)}</td><td><b>${esc(s.road)}</b></td><td class="small">${esc(segLimits(s))}</td><td class="small">${esc(T(s.r.final).t)}</td><td class="small">${esc(s.notes)}</td></tr>`).join("")}</tbody></table></div></details>`;
  }).join("");
}
function rPlan() {
  const el = $("#tab-plan"), P = S.plan;
  if (!rated().length) { el.innerHTML = `<h2>Paving plan</h2><div class="card empty">Rate segments first. The plan is built from the ratings.</div>`; return; }
  const m = byMiles();
  let budget = "";
  if (!m) {
    const missing = rated().filter(s => !(+s.miles > 0)).length;
    budget = `<div class="card note" style="margin-top:18px"><b>Budget plan needs segment lengths.</b> ${missing} rated segment${missing > 1 ? "s don't" : " doesn't"} have a length yet. Add Length (mi) in Setup or in the Excel inventory, and a year-by-year plan built from your annual budget will show up here.</div>`;
  } else {
    const plan = runPlan(true), none = runPlan(false), st = stats(rated());
    budget = `
  <div class="row" style="margin-top:26px"><div><h2>Budget-based paving plan</h2><p class="lead">A first-draft schedule from the ratings and the budget. Part of each year's money goes to low-cost preservation on roads rated 3 to 4, so they don't slide into the 2s. The rest goes to rehabilitation on priority routes and the worst roads. Use it as a starting point for the road crew and engineer to review.</p></div><span class="spacer"></span><button class="btn sec" id="bPlanCSV">Download plan CSV</button></div>
  <div class="card"><div class="grid3" style="grid-template-columns:repeat(5,1fr)">
    <label class="f">Annual road budget<input type="number" step="10000" min="0" data-p="budget" value="${P.budget}"></label>
    <label class="f">Years<input type="number" min="1" max="10" data-p="years" value="${P.years}"></label>
    <label class="f">Cost escalation %/yr<input type="number" step="0.5" min="0" data-p="escalation" value="${P.escalation}"></label>
    <label class="f">Share to preservation %<input type="number" step="5" min="0" max="100" data-p="preserveShare" value="${P.preserveShare}"></label>
    <label class="f">Points lost per year if untreated<input type="number" step="0.05" min="0" max="1" data-p="decay" value="${P.decay}"></label>
  </div></div>
  <div class="grid2" style="margin-top:18px">
    <div class="card"><h3>Average rating over time</h3>
      <table><thead><tr><th>Year</th><th>With this plan</th><th>If nothing is done</th></tr></thead><tbody>
      <tr><td>Today</td><td colspan="2"><b>${st.avg.toFixed(1)}</b></td></tr>
      ${plan.map((y, i) => `<tr><td>${y.year}</td><td><div class="row" style="gap:6px"><div style="height:12px;width:${y.avg / 5 * 140}px;background:var(--teal);border-radius:3px"></div><b>${y.avg.toFixed(1)}</b></div></td><td><div class="row" style="gap:6px"><div style="height:12px;width:${none[i].avg / 5 * 140}px;background:#c5ced8;border-radius:3px"></div>${none[i].avg.toFixed(1)}</div></td></tr>`).join("")}
      </tbody></table></div>
    <div class="card"><h3>Totals</h3>
      <table><tbody>
      <tr><td>Planned spending, ${plan.length} years</td><td class="num"><b>${money(plan.reduce((a, y) => a + y.spend, 0))}</b></td></tr>
      <tr><td>Segments treated</td><td class="num"><b>${plan.reduce((a, y) => a + y.work.length, 0)}</b></td></tr>
      <tr><td>Poor miles at the end, with this plan</td><td class="num"><b>${mi(plan[plan.length - 1].poor)}</b></td></tr>
      <tr><td>Poor miles at the end, if nothing is done</td><td class="num"><b>${mi(none[none.length - 1].poor)}</b></td></tr>
      </tbody></table>
      <p class="small muted">"Points lost per year" is a rough assumption, so adjust it to fit local experience. Many agencies see roads drop about one rating point every four to six years.</p></div>
  </div>
  ${plan.map(y => `<div class="card" style="margin-top:18px"><div class="row"><h3 style="margin:0">${y.year}</h3><span class="spacer"></span><span class="small"><b>${money(y.spend)}</b> of ${money(P.budget)}</span></div>
    ${y.work.length ? `<div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>ID</th><th>Rating</th><th>Street</th><th>Limits</th><th class="num">Miles</th><th>Treatment</th><th class="num">Est. cost</th></tr></thead><tbody>
    ${y.work.map(w => `<tr><td class="small nw">${esc(w.x.s.code)}</td><td>${chip(w.rating)}</td><td><b>${esc(w.x.s.road)}</b></td><td class="small">${esc(segLimits(w.x.s))}</td><td class="num">${mi(w.x.s.miles)}</td><td class="small">${esc(w.t)}</td><td class="num">${money(w.cost)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="small muted">Nothing fits in this year's budget.</p>`}</div>`).join("")}`;
  }
  el.innerHTML = `<h2>Paving plan</h2>
  <p class="lead">Every rated segment falls into a CIP priority window based on its condition rating, the same way the Excel inventory assigns them. Set the windows in Setup to match the client's plan years.</p>
  <div class="stack">${windowsHTML()}</div>${budget}`;
  $$("[data-p]", el).forEach(i => i.onchange = e => { S.plan[e.target.dataset.p] = +e.target.value; persist(); rPlan(); });
  if ($("#bPlanCSV")) $("#bPlanCSV").onclick = () => { download(`${fileSafe(S.project.municipality)}_paving_plan.csv`, planCSV(), "text/csv"); toast("Plan CSV downloaded"); };
}

/* ---------- field notes: open questions and video checklist ---------- */
function rField() {
  const el = $("#tab-field"), Q = S.questions, F = S.filming;
  const all = F.flatMap(g => g.items), done = all.filter(i => i.done).length;
  el.innerHTML = `<h2>Field notes</h2>
  <p class="lead">The Open Questions and Video Checklist sheets of the inventory. Log what the municipality needs to confirm, and track which roads still need to be filmed.</p>
  <div class="card"><div class="row"><h3 style="margin:0">Open questions (${Q.length})</h3><span class="spacer"></span><button class="btn sec sm" id="bAddQ">Add a question</button></div>
    ${Q.length ? `<div class="tablewrap" style="margin-top:10px;max-height:none"><table class="edit"><thead><tr><th style="width:40px">#</th><th style="width:220px">Topic</th><th>Question / item</th><th style="width:80px"></th></tr></thead><tbody>
    ${Q.map((q, i) => `<tr data-q="${i}"><td class="num">${i + 1}</td><td><input data-qk="topic" value="${esc(q.topic)}"></td><td><textarea data-qk="text" rows="${Math.min(5, Math.max(1, Math.ceil(q.text.length / 120)))}">${esc(q.text)}</textarea></td><td><button class="btn danger sm" data-delq="${i}">Delete</button></td></tr>`).join("")}</tbody></table></div>`
    : `<p class="small muted">No open questions yet.</p>`}
  </div>
  <div class="card" style="margin-top:18px"><div class="row"><h3 style="margin:0">Video checklist</h3><span class="tag">${done} of ${all.length} roads filmed</span><span class="spacer"></span><button class="btn sec sm" id="bAddG">Add a group</button></div>
    <p class="small muted" style="margin:6px 0 0">Group roads by area or rotation year. Tick a road when it has been filmed.</p>
    ${F.map((g, gi) => `<details class="group" ${g.items.some(i => !i.done) ? "open" : ""}><summary><input class="gname" data-g="${gi}" value="${esc(g.name)}" aria-label="Group name"><span class="muted small">${g.items.filter(i => i.done).length} of ${g.items.length} filmed</span></summary>
      <div class="tablewrap" style="max-height:none;margin-top:8px"><table class="edit"><thead><tr><th style="width:60px">Done</th><th>Street</th><th>Area / rotation year</th><th style="width:130px">Date filmed</th><th>Notes</th><th style="width:80px"></th></tr></thead><tbody>
      ${g.items.map((it, ii) => `<tr data-g="${gi}" data-i="${ii}" class="${it.done ? "done" : ""}"><td style="text-align:center"><input type="checkbox" data-fk="done" ${it.done ? "checked" : ""} aria-label="Filmed"></td><td><input data-fk="street" value="${esc(it.street)}"></td><td><input data-fk="area" value="${esc(it.area)}"></td><td><input data-fk="date" value="${esc(it.date)}" placeholder="yyyy-mm-dd"></td><td><input data-fk="notes" value="${esc(it.notes)}"></td><td><button class="btn danger sm" data-delf="${gi}:${ii}">Delete</button></td></tr>`).join("")}
      </tbody></table></div>
      <div class="row" style="margin-top:8px"><button class="btn sec sm" data-addf="${gi}">Add a road</button><span class="spacer"></span><button class="linkbtn danger" data-delg="${gi}">Delete group</button></div></details>`).join("") || `<p class="small muted">No roads on the checklist yet.</p>`}
  </div>`;
  $("#bAddQ").onclick = () => { Q.push({ topic: "", text: "" }); persist(); rField(); };
  $$("[data-q] [data-qk]", el).forEach(i => i.onchange = e => { Q[+e.target.closest("tr").dataset.q][e.target.dataset.qk] = e.target.value; persist(); });
  $$("[data-delq]", el).forEach(b => b.onclick = () => { Q.splice(+b.dataset.delq, 1); persist(); rField(); });
  $("#bAddG").onclick = () => { F.push({ name: "New group", items: [{ done: false, street: "", area: "", date: "", notes: "" }] }); persist(); rField(); };
  $$(".gname", el).forEach(i => { i.onclick = e => e.preventDefault(); i.onkeydown = e => { if (e.key === " ") e.stopPropagation(); }; i.onchange = e => { F[+e.target.dataset.g].name = e.target.value; persist(); }; });
  $$("tr[data-g] [data-fk]", el).forEach(i => i.onchange = e => {
    const tr = e.target.closest("tr"), it = F[+tr.dataset.g].items[+tr.dataset.i], k = e.target.dataset.fk;
    it[k] = k === "done" ? e.target.checked : e.target.value;
    if (k === "done" && it.done && !it.date) it.date = today();
    persist(); if (k === "done") rField();
  });
  $$("[data-addf]", el).forEach(b => b.onclick = () => { F[+b.dataset.addf].items.push({ done: false, street: "", area: "", date: "", notes: "" }); persist(); rField(); });
  $$("[data-delf]", el).forEach(b => b.onclick = () => { const [g, i] = b.dataset.delf.split(":").map(Number); F[g].items.splice(i, 1); persist(); rField(); });
  $$("[data-delg]", el).forEach(b => b.onclick = () => confirmBox("Delete this group and its roads?", () => { F.splice(+b.dataset.delg, 1); persist(); rField(); }));
}

/* ---------- consistency check ---------- */
function rCheck() {
  const el = $("#tab-check"), list = rated().filter(s => s.surface !== "gravel"), run = ui.checkRun;
  if (run && run.i < run.ids.length) {
    const s = S.segments.find(x => x.id === run.ids[run.i]), sug = suggestRating(s.surface, run.checks), vt = s.r.video ?? RRX.rangeStart(s.vtime);
    const val = run.pick ?? sug?.rating ?? null, vf = videoFor(s);
    el.innerHTML = `<h2>Consistency check · ${run.i + 1} of ${run.ids.length}</h2><p class="lead">Re-rate this segment without looking at the earlier rating. The clip plays on a loop. Mark what you see, or pick the rating straight from the clip.</p>
    <div class="grid2" style="grid-template-columns:1fr 330px"><div class="card"><div class="small muted" style="font-weight:700">${esc(s.code)}</div><h3>${esc(s.road)}</h3><div class="muted" style="margin:-6px 0 12px">${esc(segLimits(s))}${s.video ? ` · ${esc(s.video)}` : ""}${s.vtime ? ` · ${esc(s.vtime)}` : vt != null ? ` · ${fmtTime(vt)}` : ""}</div>
    <div class="video-box">${libraryHTML(S.segments)}${vf ? `<div id="vidSlot"></div>${playerControls(false)}` : `<div class="drop">${VID.files.size ? "No loaded video matches this segment." : "Load the drive videos to watch this segment's clip."}</div>`}</div>
    ${checklistHTML(s.surface, run.checks, "chk")}</div>
    <div class="card result"><h3>Re-rating</h3><div class="bigrating"><div class="num" style="${val ? `background:${RATING_COLORS[val]};color:${RATING_TEXT(val)}` : ""}">${val || "–"}</div><div class="small muted">${run.pick ? "Picked by the second rater" : sug ? "Suggested from what you marked" : "Mark the checklist or pick a rating"}</div></div>
    <label class="f">Rating<select id="chkSel"><option value="">${sug ? `Use the suggestion (${sug.rating})` : "Select"}</option>${RATINGS.map(r => `<option ${run.pick === r ? "selected" : ""}>${r}</option>`).join("")}</select></label>
    <div class="row"><button class="btn teal" id="bNextChk" ${val ? "" : "disabled"}>Record and continue</button><button class="btn sec" id="bStopChk">Stop</button></div>
    <div class="small muted" style="margin-top:10px">Keys: Space play, , and . step a frame, 1 to 5 rate, Enter record.</div></div></div>`;
    const keepC = () => { const y = window.scrollY; rCheck(); window.scrollTo(0, y); };
    bindLibrary(el, keepC);
    if (vf) { mountPlayer($("#vidSlot"), s, "chk"); bindPlayer(el, s, keepC); }
    $("#chkSel").onchange = e => { run.pick = e.target.value ? +e.target.value : null; keepC(); };
    $$('[data-p="chk"] button', el).forEach(b => b.onclick = () => { const id = b.parentElement.dataset.ck; if (b.dataset.v) run.checks[id] = b.dataset.v; else delete run.checks[id]; keepC(); });
    $("#bNextChk").onclick = () => { if (!val) return; run.results.push({ id: s.id, road: s.road, limits: segLimits(s), first: s.r.final, second: val }); run.i++; run.checks = {}; run.pick = null; if (run.i >= run.ids.length) finishCheck(); rCheck(); };
    $("#bStopChk").onclick = () => { ui.checkRun = null; rCheck(); };
    return;
  }
  const last = S.checks[S.checks.length - 1];
  el.innerHTML = `<h2>Consistency check</h2>
  <p class="lead">A quick test that you, or a second rater, score roads the same way every time. The tool picks about 10% of the rated segments at random (at least 3). You re-rate them blind and it compares the scores. Most programs aim for at least 90% of re-ratings within one point.</p>
  <div class="card"><div class="row"><label class="f" style="margin:0;min-width:240px">Who is re-rating?<input id="chkRater" value="${esc(ui.checkRater ?? S.project.rater)}" placeholder="Second rater's name"></label><button class="btn" id="bStartChk" ${list.length >= 3 ? "" : "disabled"}>Start a check</button><span class="muted small">${list.length >= 3 ? `${Math.max(3, Math.ceil(list.length * 0.1))} segments will be picked from ${list.length} rated` : "Rate at least 3 paved segments first"}</span></div></div>
  ${last ? `<div class="card" style="margin-top:18px"><h3>Latest check · ${esc(last.date)}${last.rater ? " · " + esc(last.rater) : ""}</h3>
    <div class="kpis" style="grid-template-columns:repeat(3,1fr)"><div class="kpi"><div class="l">Exact match</div><div class="v">${last.exact}%</div></div><div class="kpi"><div class="l">Within one point</div><div class="v" style="color:${last.within >= 90 ? "var(--good)" : "var(--poor)"}">${last.within}%</div></div><div class="kpi"><div class="l">Segments checked</div><div class="v">${last.results.length}</div></div></div>
    <table><thead><tr><th>Street</th><th>Limits</th><th>First rating</th><th>Re-rating</th><th></th></tr></thead><tbody>
    ${last.results.map(r => `<tr><td><b>${esc(r.road)}</b></td><td class="small">${esc(r.limits)}</td><td>${chip(r.first)}</td><td>${chip(r.second)}</td><td>${Math.abs(r.first - r.second) > 1 ? `<span class="tag bad">Off by ${Math.abs(r.first - r.second)}, so review this segment</span>` : r.first === r.second ? `<span class="tag">Match</span>` : `<span class="tag warn">Within one</span>`}</td></tr>`).join("")}</tbody></table></div>` : ""}
  ${S.checks.length > 1 ? `<div class="card" style="margin-top:18px"><h3>History</h3><table><thead><tr><th>Date</th><th>Rater</th><th class="num">Checked</th><th class="num">Exact</th><th class="num">Within one</th></tr></thead><tbody>${S.checks.slice().reverse().map(c => `<tr><td>${esc(c.date)}</td><td>${esc(c.rater || "")}</td><td class="num">${c.results.length}</td><td class="num">${c.exact}%</td><td class="num">${c.within}%</td></tr>`).join("")}</tbody></table></div>` : ""}`;
  if ($("#bStartChk")) $("#bStartChk").onclick = () => {
    const vids = list.filter(x => videoFor(x)), pool = vids.length >= 3 ? vids : list;
    const n = Math.max(3, Math.ceil(pool.length * 0.1)), ids = pool.map(s => s.id).sort(() => Math.random() - 0.5).slice(0, n);
    ui.checkRater = $("#chkRater").value.trim(); ui.checkRun = { ids, i: 0, checks: {}, results: [], pick: null }; rCheck();
  };
}
function finishCheck() {
  const r = ui.checkRun.results, n = r.length;
  S.checks.push({ date: today(), rater: ui.checkRater || S.project.rater, results: r, exact: Math.round(r.filter(x => x.first === x.second).length / n * 100), within: Math.round(r.filter(x => Math.abs(x.first - x.second) <= 1).length / n * 100) });
  ui.checkRun = null; persist(); toast("Consistency check saved");
}

/* ---------- rules ---------- */
function rRules() {
  $("#tab-rules").innerHTML = `<h2>How ratings work</h2>
  <p class="lead">Roads are rated on a 1 to 5 visual pavement condition scale, where 5 is excellent and 1 is failed. This tool turns the published rating descriptions into a checklist so every segment is scored by the same rules.</p>
  <div class="grid2">
    <div class="card"><h3>The rules the tool applies</h3>
      <ol style="margin:0;padding-left:20px">
        <li style="margin-bottom:8px">Every distress on the checklist points to a rating, taken from the published description of that rating.</li>
        <li style="margin-bottom:8px">The <b>lowest rating among the distresses marked Typical</b> becomes the suggested rating. The scale rates the typical condition of a segment, not its worst spot.</li>
        <li style="margin-bottom:8px">Distresses marked <b>Isolated</b> can lower the rating by <b>one point at most</b>.</li>
        <li style="margin-bottom:8px">With no typical distress marked, the starting point is 5.</li>
        <li style="margin-bottom:8px">You can change the suggested rating, but you have to write down why. Those changes show up as flags in Results.</li>
        <li style="margin-bottom:8px">Footage that can't be rated is marked N/R and goes on the re-shoot list. It stays out of averages and the plan.</li>
        <li>Run the consistency check each season, and whenever a new rater starts.</li>
      </ol></div>
    <div class="card"><h3>Good field habits</h3>
      <ul style="margin:0;padding-left:20px">
        <li style="margin-bottom:8px">Film in spring or fall with dry pavement and the sun behind you. Wet pavement hides cracks, and glare and heavy shadow limit the review.</li>
        <li style="margin-bottom:8px">Call out each street name and cross street on the audio as you drive. That is how segment breaks get set later.</li>
        <li style="margin-bottom:8px">Keep segments short, and split a street wherever its condition changes.</li>
        <li style="margin-bottom:8px">Check the camera angle before each run. A camera aimed at the hood or roof means a re-shoot.</li>
        <li>Keep a pavement rating photo guide nearby. Its photos are the reference for borderline calls.</li>
      </ul>
      <p class="small muted">Sources: Rating criteria adapted from published visual pavement rating guidance by the University of Wisconsin-Madison Transportation Information Center and the Michigan Transportation Asset Management Council, and <a href="https://epg.modot.org/index.php/144.5_Pavement_Maintenance" target="_blank" rel="noopener">MoDOT treatment guidance</a>.</p></div>
  </div>
  <div class="card" style="margin-top:18px"><h3>Scale used in this project</h3><table><thead><tr><th style="width:70px">Rating</th><th>Condition</th><th>Visible distress</th><th>Recommended treatment</th><th>CIP priority window</th></tr></thead><tbody>
  ${RATINGS.map(r => `<tr><td>${chip(r)}</td><td>${esc(T(r).cond)}</td><td class="small">${esc(T(r).desc)}</td><td class="small">${esc(T(r).t)}</td><td class="small">${esc(T(r).window)}</td></tr>`).join("")}</tbody></table></div>
  ${["asphalt", "concrete"].map(sf => `<div class="card" style="margin-top:18px"><h3>${sf} checklist and the rating each distress points to</h3><table><thead><tr><th style="width:70px">Points to</th><th>Distress</th><th>Group</th></tr></thead><tbody>
  ${RATING_RULES[sf].flatMap(g => g.items.map(i => ({ ...i, g: g.cat }))).sort((a, b) => b.r - a.r).map(i => `<tr><td>${chip(i.r)}</td><td>${esc(i.t)}</td><td class="small muted">${i.g}</td></tr>`).join("")}</tbody></table></div>`).join("")}`;
}

/* ---------- report ---------- */
function reportHTML() {
  const list = rated(), st = stats(list), m = st.m, pct = x => st.tw ? Math.round(x / st.tw * 100) : 0;
  const c = r => `<span style="display:inline-block;min-width:24px;text-align:center;padding:2px 6px;border-radius:4px;color:${RATING_TEXT(r)};font-weight:900;background:${RATING_COLORS[r]}">${r}</span>`;
  const wins = windows().map(x => ({ ...x, segs: list.filter(s => s.r.final >= x.lo && s.r.final <= x.hi) })).filter(x => x.segs.length);
  const nr = S.segments.filter(s => s.nr);
  const plan = m ? runPlan(true) : null;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Road Condition Report: ${esc(S.project.municipality)}</title>
  <style>body{font-family:Lato,Arial,sans-serif;color:#1B2733;max-width:1000px;margin:30px auto;padding:0 24px;font-size:13px}h1{color:#1F3864;margin:0}h2{color:#1F3864;border-bottom:3px solid #4F9091;padding-bottom:4px;margin-top:30px}table{width:100%;border-collapse:collapse}th,td{padding:5px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{background:#1F3864;color:#fff;font-size:11px;text-transform:uppercase}.k{display:inline-block;margin-right:28px}.k b{font-size:24px;color:#1F3864;display:block}.num{text-align:right}@media print{body{margin:0}h2{break-after:avoid}}</style></head><body>
  <div style="color:#4F9091;font-weight:700;font-size:12px;letter-spacing:1px">HARTWIG MUNICIPAL CONSULTING</div>
  <h1>Road Condition Inventory and Ratings: ${esc(S.project.municipality || "Municipality")}</h1>
  <p>${esc(S.project.season)}${S.project.rater ? ` · Rated by ${esc(S.project.rater)}` : ""} · ${list.length} segments rated${st.miles ? `, ${mi(st.miles)} miles` : ""}${nr.length ? ` · ${nr.length} to re-shoot` : ""} · Prepared ${today()}</p>
  ${S.project.notice ? `<p style="border-left:4px solid #4F9091;background:#f7f9fa;padding:8px 12px"><b>${esc(S.project.notice)}</b>${S.project.credit ? `<br><span style="font-size:11px">${esc(S.project.credit)}</span>` : ""}</p>` : S.project.credit ? `<p style="font-size:11px">${esc(S.project.credit)}</p>` : ""}
  <div><span class="k"><b>${st.avg.toFixed(1)}</b>Average rating</span><span class="k"><b>${pct(st.good)}%</b>Good (4 to 5)</span><span class="k"><b>${pct(st.fair)}%</b>Fair (3)</span><span class="k"><b>${pct(st.poor)}%</b>Poor (1 to 2)</span>${m ? `<span class="k"><b>${money(st.need)}</b>Cost to fix all now</span>` : ""}</div>
  <p style="color:#555">${m ? "Shares are weighted by segment length." : "Shares count segments."}</p>
  <h2>Summary by CIP priority window</h2><table><tr><th>CIP priority window</th><th>Rating</th><th>Recommended treatment</th><th class="num">Segments</th><th class="num">% of rated</th>${st.miles ? `<th class="num">Miles</th>` : ""}</tr>
  ${wins.map(x => `<tr><td><b>${esc(x.w)}</b></td><td>${x.lo === x.hi ? x.lo : `${x.lo} to ${x.hi}`}</td><td>${esc(T(x.lo).t)}</td><td class="num">${x.segs.length}</td><td class="num">${Math.round(x.segs.length / list.length * 100)}%</td>${st.miles ? `<td class="num">${mi(x.segs.reduce((a, s) => a + (+s.miles || 0), 0))}</td>` : ""}</tr>`).join("")}</table>
  <h2>Road inventory, worst to best</h2><table><tr><th>ID</th><th>Rating</th><th>Street</th><th>Segment / limits</th><th>Observed distress</th><th>Treatment</th><th>CIP window</th>${m ? `<th class="num">Est. cost</th>` : ""}<th>Notes</th></tr>
  ${[...list].sort((a, b) => a.r.final - b.r.final).map(s => `<tr><td>${esc(s.code)}</td><td>${c(s.r.final)}</td><td>${esc(s.road)}</td><td>${esc(segLimits(s))}</td><td>${esc(s.distress)}</td><td>${esc(T(s.r.final).t)}</td><td>${esc(T(s.r.final).window)}</td>${m ? `<td class="num">${money(T(s.r.final).cost * s.miles)}</td>` : ""}<td>${esc(s.notes)}</td></tr>`).join("")}
  ${nr.map(s => `<tr><td>${esc(s.code)}</td><td>N/R</td><td>${esc(s.road)}</td><td>${esc(segLimits(s))}</td><td>${esc(s.distress)}</td><td>Re-shoot video</td><td>TBD</td>${m ? "<td></td>" : ""}<td>${esc(s.notes)}</td></tr>`).join("")}</table>
  ${(() => { const ph = S.segments.filter(s => s.photos?.length).sort((a, b) => (a.nr ? 99 : a.r?.final ?? 98) - (b.nr ? 99 : b.r?.final ?? 98)); return ph.length ? `<h2>Photo log</h2><p style="color:#555">Still frames taken from the drive video. Each one is labeled with the video file and time.</p>
  ${ph.map(s => `<div style="break-inside:avoid;margin:14px 0"><b>${esc(s.code)} ${esc(s.road)}</b>, ${esc(segLimits(s))} · ${s.nr ? "N/R" : c(s.r.final)}<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:6px">${s.photos.map(p => `<figure style="margin:0;width:300px"><img src="${p.data}" style="width:100%;border-radius:4px;display:block"><figcaption style="font-size:11px;color:#555">${esc(p.note || "")}${p.note ? " · " : ""}${esc(p.src)} at ${fmtTime(p.t)}</figcaption></figure>`).join("")}</div></div>`).join("")}` : ""; })()}
  ${S.questions.length ? `<h2>Items needing clarification</h2><table><tr><th>#</th><th>Topic</th><th>Question / item</th></tr>${S.questions.map((q, i) => `<tr><td>${i + 1}</td><td><b>${esc(q.topic)}</b></td><td>${esc(q.text)}</td></tr>`).join("")}</table>` : ""}
  ${(() => { const cv = covSummary(); return cv ? `<h2>Survey coverage</h2><p><b>${esc(cv.line)}.</b> A road counts as driven where it lies within about 50 ft of a drive GPS point. Public roads come from OpenStreetMap${cv.place ? ` for ${esc(cv.place)}` : ""}${cv.hideState ? `, with state routes left out (${covMi(cv.stateMiles)} mi)` : ""}.</p>
  ${cv.missed.length ? `<table><tr><th>Street not driven</th><th class="num">Miles not driven</th><th class="num">Street miles in the municipality</th></tr>${cv.missed.map(x => `<tr><td>${esc(x.name)}${x.state ? " (state route)" : ""}</td><td class="num">${mi(x.missed)}</td><td class="num">${mi(x.total)}</td></tr>`).join("")}</table>` : "<p>Every public road in the municipality has been driven.</p>"}
  <p style="font-size:11px;color:#555">${esc(cv.attribution)}.</p>` : ""; })()}
  ${plan ? `<h2>Draft ${plan.length}-year paving plan</h2><p>Annual budget ${money(S.plan.budget)}, ${S.plan.preserveShare}% set aside for preservation, ${S.plan.escalation}% annual cost escalation.</p>
  ${plan.map(y => `<h3>${y.year}: ${money(y.spend)}</h3><table><tr><th>Street</th><th>Limits</th><th class="num">Miles</th><th>Treatment</th><th class="num">Est. cost</th></tr>${y.work.map(w => `<tr><td>${esc(w.x.s.road)}</td><td>${esc(segLimits(w.x.s))}</td><td class="num">${mi(w.x.s.miles)}</td><td>${esc(w.t)}</td><td class="num">${money(w.cost)}</td></tr>`).join("") || `<tr><td colspan="5">No work fits this year's budget.</td></tr>`}</table>`).join("")}` : ""}
  <h2>Method</h2><p>Roads were rated on a 1 to 5 visual pavement condition scale. Rating criteria adapted from published visual pavement rating guidance by the University of Wisconsin-Madison Transportation Information Center and the Michigan Transportation Asset Management Council. Ratings are windshield-survey estimates from video footage, not a formal field inspection, and glare, shadows and camera angle can hide distress. Ownership of state and county routes, bridges, culverts and railroad crossings should be confirmed before work is programmed.${m ? " Costs are planning-level estimates per centerline mile and should be confirmed against current bid prices." : ""}</p>
  </body></html>`;
}

// Pick up where you left off
autoRead().then(d => {
  if (d && d.S && (d.S.segments?.length || d.S.project?.municipality)) {
    try { S = sanitize(Object.assign(blank(), d.S)); dirty = !!d.dirty; AUTO.at = d.at; ui.sel = null;
      toast(`Picked up where you left off: ${S.project.municipality || "your project"}, autosaved ${new Date(d.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`, 5000); } catch (e) { S = blank(); }
  }
  renderAll();
});

/* Home screen install and offline use */
// Service worker and update check live in update.js
