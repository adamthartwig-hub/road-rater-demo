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
    segments: [], questions: [], filming: [], drives: [], assets: [], coverage: null, area: null, route: null, steps: { reviewed: false, delivered: "" },
    plan: { budget: 400000, years: 5, escalation: 4, preserveShare: 30, decay: 0.25 },
    checks: [],
  };
}
let S = blank();
let dirty = false;
let ui = { tab: "welcome", sub: "summary", lastStep: "muni", sel: null, filter: "", show: "all", videoURL: null, videoName: "", checkRun: null, sort: "rating" };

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
  if (typeof projShare === "function") projShare();
  const rec = { at: Date.now(), dirty, tab: ui.tab, sub: ui.sub, S: JSON.parse(JSON.stringify(S)) };
  return autoDB().then(db => new Promise((ok, no) => { const t = db.transaction("draft", "readwrite"); t.objectStore("draft").put(rec, "current"); t.oncomplete = () => { AUTO.at = rec.at; renderMeta(); ok(); }; t.onerror = () => no(t.error); }))
    .catch(() => {});
}
function autoRead() { return autoDB().then(db => new Promise(ok => { const q = db.transaction("draft").objectStore("draft").get("current"); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); })).catch(() => null); }
function autosave() { clearTimeout(AUTO.h); AUTO.h = setTimeout(autoWrite, 700); }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && AUTO.h) autoWrite(); });
window.addEventListener("pagehide", () => { if (AUTO.h) autoWrite(); });
const clock = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function saveFile() { download(`${fileSafe(S.project.municipality)}_road_ratings.json`, JSON.stringify(S, null, 1), "application/json"); dirty = false; autoWrite(); toast("Project file saved to your Downloads"); if (ui.tab === "deliver" && typeof rDeliver === "function") rDeliver(); }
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
  const wb = RRX.build(src, X, { brand: brandOf(S.project), blankRows: blankOnly ? 150 : 25, coverage: blankOnly ? null : covSummary(), change: blankOnly ? null : changeXL(), plan: blankOnly ? null : planXL() });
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
    S = sanitize(fresh); ui.sel = null; MAP.fitKey = null; persist(); go(resumeStep());
    toast(d.converted ? `${S.segments.length} segments imported. ${CONVERTED_MSG}` : `${S.segments.length} segments imported from ${file.name}`, d.converted ? 5000 : 0);
  } catch (e) { console.error(e); toast(e.message && e.message.startsWith("No sheet") ? "That workbook doesn't have a Street and Rating sheet" : "Couldn't read that Excel file"); }
}

/* ---------- header, steps and navigation ---------- */
const STEPS = [
  { k: "muni", label: "Municipality" },
  { k: "plan", label: "Plan drives" },
  { k: "drives", label: "Add drives" },
  { k: "rate", label: "Rate streets" },
  { k: "coverage", label: "Check coverage" },
  { k: "review", label: "Review and plan" },
  { k: "deliver", label: "Deliver report" },
];
const TOOLS = [
  { k: "inventory", label: "Street list and Excel import", sub: "Already have a road inventory? Import it, or add streets by hand." },
  { k: "costs", label: "Costs and treatments", sub: "The rating scale, treatments, plan years and cost per mile." },
  { k: "assets", label: "Signs and inlets", sub: "Signs and stormwater inlets tagged on your drives." },
  { k: "field", label: "Field notes", sub: "Open questions and the video checklist." },
  { k: "check", label: "Consistency check", sub: "Re-rate a few streets to test that scoring stays the same." },
  { k: "rules", label: "How ratings work", sub: "The 1 to 5 scale and the rules behind each rating." },
];
// Old tab names, kept so links, tests and saved positions still land somewhere sensible.
const ALIAS = { setup: ["muni"], results: ["review", "summary"], paving: ["review", "plan"], map: ["review", "map"] };
const CHECK_SVG = `<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const plural = (n, w, p) => `${n} ${n === 1 ? w : p || w + "s"}`;
function hasProject() { return !!(S.project.municipality || S.segments.length || (S.drives || []).length); }
function stepIndex(k) { return STEPS.findIndex(s => s.k === k); }
function stepInfo(k) {
  const n = S.segments.length, r = rated().length, nr = S.segments.filter(s => s.nr).length, dv = (S.drives || []).length;
  if (k === "muni") return { done: !!S.project.municipality, detail: S.area ? "Found on the map" : S.project.municipality ? "Name entered" : "Not started" };
  if (k === "plan") { const R = S.route, on = R ? R.segs.filter(x => x.on) : []; return { done: on.length > 0, detail: R ? `${on.length} segments, ${mi(on.reduce((a, x) => a + x.miles, 0))} mi` : "Optional" }; }
  if (k === "drives") return { done: n > 0, detail: n ? `${dv ? plural(dv, "drive") + ", " : ""}${plural(n, "street")}` : "No drives yet" };
  if (k === "rate") return { done: n > 0 && r + nr >= n, partial: r > 0, detail: n ? `${r} of ${n} rated` : "Nothing to rate yet" };
  if (k === "coverage") { const c = covSummary(); return { done: !!c, detail: c ? `${Math.round(c.pct)}% driven` : "Optional" }; }
  if (k === "review") return { done: r > 0 && !!S.steps.reviewed, detail: r ? (S.steps.reviewed ? "Reviewed" : "Ready to review") : "Needs ratings" };
  return { done: !!S.steps.delivered, detail: S.steps.delivered ? "Report made" : "Not yet" };
}
// The first step that still needs work, for "Continue" and after opening a file.
function resumeStep() {
  if (!S.project.municipality) return "muni";
  if (!S.segments.length) return S.area && !S.route ? "plan" : "drives";
  if (!stepInfo("rate").done) return "rate";
  return S.steps.delivered ? "deliver" : "review";
}
function renderStepper() {
  const nav = $("#stepper"); if (!nav) return;
  if (ui.tab === "welcome") { nav.hidden = true; nav.innerHTML = ""; return; }
  nav.hidden = false;
  const cur = stepIndex(ui.tab), tool = TOOLS.find(t => t.k === ui.tab);
  nav.innerHTML = `<ol class="steps">${STEPS.map((s, i) => {
    const f = stepInfo(s.k), isCur = s.k === ui.tab, cls = [isCur ? "current" : "", f.done ? "done" : f.partial ? "partial" : "notyet"].join(" ");
    return `<li><button type="button" class="step ${cls}" data-go="${s.k}" ${isCur ? 'aria-current="step"' : ""}><span class="dot" aria-hidden="true">${f.done ? CHECK_SVG : i + 1}</span><span class="st-txt"><span class="st-l">${s.label}</span><span class="st-d">${esc(f.detail)}</span></span><span class="sr">${f.done ? ", done" : isCur ? ", current step" : ""}</span></button></li>`;
  }).join("")}</ol>
  <div class="steps-now">${cur >= 0 ? `<b>Step ${cur + 1} of ${STEPS.length}: ${STEPS[cur].label}</b> <span>${esc(stepInfo(STEPS[cur].k).detail)}</span>` : tool ? `<b>More tools: ${esc(tool.label)}</b>` : ""}</div>`;
}
function stepHead(k, title, todo) {
  const i = stepIndex(k);
  return `<div class="stephead"><div class="eyebrow">Step ${i + 1} of ${STEPS.length}</div><h2>${title}</h2>${todo ? `<p class="todo"><span class="todo-l">What to do now</span> ${todo}</p>` : ""}</div>`;
}
function stepFoot(k, nextLabel) {
  const i = stepIndex(k), prev = STEPS[i - 1], next = STEPS[i + 1];
  return `<div class="stepfoot">${prev ? `<button type="button" class="btn sec big" data-go="${prev.k}">Back</button>` : `<button type="button" class="btn sec big" data-go="welcome">Start screen</button>`}<span class="spacer"></span>
    ${next ? `<button type="button" class="btn teal big next" data-go="${next.k}">Next: ${nextLabel || next.label}<span aria-hidden="true" class="arr">&rsaquo;</span></button>` : `<button type="button" class="btn teal big next" id="bFinishSave">Save the project file</button>`}</div>`;
}
function toolHead(k, lead) {
  const t = TOOLS.find(x => x.k === k), back = STEPS.find(s => s.k === ui.lastStep) || STEPS[0];
  return `<div class="toolhead"><button type="button" class="btn sec" data-go="${back.k}"><span aria-hidden="true">&lsaquo;</span> Back to step ${stepIndex(back.k) + 1}: ${back.label}</button></div>
  <h2>${esc(t.label)}</h2>${lead ? `<p class="lead">${lead}</p>` : ""}`;
}
// An empty state that always says what to do and offers the button that does it.
function emptyCard(title, text, actions) {
  return `<div class="card empty-state"><div class="es-t">${title}</div><p>${text}</p><div class="row es-a">${(actions || []).map(([go, label, cls, id]) => `<button type="button" class="btn big ${cls || ""}" ${go ? `data-go="${go}"` : ""} ${id ? `id="${id}"` : ""}>${label}</button>`).join("")}</div></div>`;
}
function renderMeta() {
  const r = rated().length, n = S.segments.length, el = $("#projectMeta");
  if (!hasProject()) { el.innerHTML = ""; }
  else {
    const st = !dirty ? `<span class="save-pill ok" title="Everything is in your last saved project file">Saved to file</span>`
      : AUTO.at ? `<span class="save-pill warn" title="Your work is kept in this browser. Tap Save to keep a project file as a backup.">Autosaved ${clock(AUTO.at)} in this browser. Not saved to a file yet</span>`
      : `<span class="save-pill warn">Saving in this browser</span>`;
    el.innerHTML = `<span class="pm-name">${esc(S.project.municipality || "New project")}</span>${n ? `<span class="pm-count">${r} of ${n} rated</span>` : ""}${st}`;
  }
  renderStepper();
  autosave();
}
$("#btnSave").onclick = saveFile;
$("#btnOpen").onclick = () => $("#fileOpen").click();
$("#bHome").onclick = () => go("welcome");
$("#fileOpen").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  if (/\.xlsx$/i.test(f.name)) { importExcel(f); e.target.value = ""; return; }
  f.text().then(t => { try { const d = JSON.parse(t); if (d.type === "road-rater-drive") { const r = importDrive(d); toast(r.walk ? `Walk file loaded: ${r.tags} new tag${r.tags === 1 ? "" : "s"}` : `Drive file loaded: ${r.linked} linked, ${r.added} added${r.tags ? `, ${r.tags} sign and inlet tags` : ""}`); if (ui.tab === "welcome") go("drives"); else renderAll(); return; } if (!d.segments) throw 0; const conv = migrateScale(d); S = sanitize(Object.assign(blank(), d)); ui.sel = null; dirty = conv; MAP.fitKey = null; go(resumeStep()); conv ? toast(CONVERTED_MSG, 5000) : toast(`Project opened: ${S.project.municipality || f.name}`); projShare(); setTimeout(phoneAutoCheck, 400); } catch (err) { if (err) console.warn(err); toast("That file isn't a Road Rater project"); } });
  e.target.value = "";
};
// Anything with data-go="step" moves to that step or tool.
document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (!b || b.disabled) return; e.preventDefault(); go(b.dataset.go, b.dataset.sub); });
function go(tab, sub) {
  if (ALIAS[tab]) { sub = ALIAS[tab][1] || sub; tab = ALIAS[tab][0]; }
  if (!document.getElementById("tab-" + tab)) tab = hasProject() ? resumeStep() : "welcome";
  if (sub) ui.sub = sub;
  if (stepIndex(tab) >= 0) ui.lastStep = tab;
  ui.tab = tab; closeMore(); if (VID.el && !VID.el.paused) VID.el.pause();
  $$(".tab").forEach(s => s.classList.toggle("active", s.id === "tab-" + tab));
  document.body.dataset.tab = tab;
  if (tab === "review" && rated().length && !S.steps.reviewed) { S.steps.reviewed = true; persist(); }
  render(tab); renderStepper(); window.scrollTo(0, 0);
  if (hasProject()) autosave();
}
/* More tools menu */
function renderMore() {
  const fb = window.RR_FEEDBACK ? `<a class="more-i" role="menuitem" href="${esc((document.getElementById("bFeedback") || {}).href || "mailto:" + window.RR_FEEDBACK)}"><b>Send feedback</b><span>Tell us what worked and what didn't.</span></a>` : "";
  $("#moreMenu").innerHTML = `<div class="more-h">More tools</div>
    ${TOOLS.map(t => `<button type="button" role="menuitem" class="more-i ${ui.tab === t.k ? "on" : ""}" data-go="${t.k}"><b>${t.label}</b><span>${t.sub}</span></button>`).join("")}
    <div class="more-sep"></div>
    <button type="button" role="menuitem" class="more-i" data-act="open"><b>Open a saved project</b><span>A project file (.json), drive file or Excel inventory.</span></button>
    <a class="more-i" role="menuitem" href="capture.html" target="_blank" rel="noopener"><b>Record a road</b><span>Open the phone camera page with this project's street list.</span></a>
    <button type="button" role="menuitem" class="more-i" data-act="new"><b>Start a new municipality</b><span>Clears the current project from this browser.</span></button>
    <button type="button" role="menuitem" class="more-i" data-go="welcome"><b>Start screen</b><span>The welcome screen and how it works.</span></button>${fb}`;
  $$("[data-act]", $("#moreMenu")).forEach(b => b.onclick = () => { closeMore(); b.dataset.act === "open" ? $("#fileOpen").click() : newProject(); });
}
function closeMore() { const m = $("#moreMenu"); if (m && !m.hidden) { m.hidden = true; $("#btnMore").setAttribute("aria-expanded", "false"); } }
$("#btnMore").onclick = e => { e.stopPropagation(); const m = $("#moreMenu"); if (!m.hidden) return closeMore(); renderMore(); m.hidden = false; $("#btnMore").setAttribute("aria-expanded", "true"); const f = m.querySelector(".more-i"); if (f) f.focus(); };
document.addEventListener("click", e => { if (!e.target.closest("#moreMenu") && !e.target.closest("#btnMore")) closeMore(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeMore(); });
function newProject() {
  const start = () => { S = blank(); ui.sel = null; dirty = false; AUTO.at = 0; MAP.fitKey = null; COV.memo = null; COV.msg = null; COV.matches = []; AREA.msg = null; AREA.matches = []; go("muni"); persist(); dirty = false; renderMeta(); setTimeout(() => { const i = $("#pMun"); if (i) i.focus(); }, 60); };
  if (!hasProject()) return start();
  confirmBox(`Start a new municipality? ${S.project.municipality ? esc(S.project.municipality) : "The current project"} will be cleared from this browser.${dirty ? " It has changes that are not in a project file yet." : ""}`, start,
    { okText: "Start new", danger: true, alt: dirty ? ["Save a file first", () => { saveFile(); setTimeout(start, 400); }] : null, html: true });
}
function sanitize(d) {
  const num = (v, lo, hi) => { v = Number(v); return Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null; };
  const str = v => (v == null ? "" : String(v));
  const tnum = v => { if (v == null || v === "") return null; v = Number(v); return Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null; };
  d.project = { municipality: str(d.project?.municipality), rater: str(d.project?.rater), season: str(d.project?.season), notes: str(d.project?.notes), notice: str(d.project?.notice), credit: str(d.project?.credit), county: str(d.project?.county), state: str(d.project?.state ?? "Pennsylvania"), brand: /^[a-z]{2,8}$/.test(str(d.project?.brand)) ? str(d.project.brand) : BRAND_DEFAULT, ...(d.project?.pid ? { pid: str(d.project.pid).replace(/[^a-z0-9]/gi, "") } : {}) };
  // drives from the phone capture page on this device that were already brought in
  d.phoneIn = (Array.isArray(d.phoneIn) ? d.phoneIn : []).map(str).filter(Boolean).slice(-500);
  d.segments = (Array.isArray(d.segments) ? d.segments : []).map(s => {
    const notes = [str(s.notes), str(s.r?.notes)].filter(Boolean).join(" ");
    return { id: str(s.id || uid()).replace(/[^a-z0-9]/gi, "") || uid(), code: str(s.code), road: str(s.road), limits: str(s.limits) || [str(s.from), str(s.to)].filter(Boolean).join(" to "),
      video: str(s.video), vtime: str(s.vtime), distress: str(s.distress), notes, nr: !!s.nr,
      cs: tnum(s.cs), ce: tnum(s.ce), photos: (Array.isArray(s.photos) ? s.photos : []).filter(p => p && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(p.data)).slice(0, 6).map(p => ({ t: tnum(p.t) ?? 0, data: p.data, note: str(p.note), src: str(p.src) })),
      miles: Math.max(0, Number(s.miles) || 0), importance: num(s.importance, 1, 3) || 1, cls: str(s.cls || "Local"),
      surface: ["asphalt", "concrete", "gravel"].includes(s.surface) ? s.surface : "asphalt",
      r: s.r ? { checks: s.r.checks && typeof s.r.checks === "object" ? Object.fromEntries(Object.entries(s.r.checks).filter(([, v]) => v === "typical" || v === "isolated")) : {},
        final: num(s.r.final, 1, 5), suggested: num(s.r.suggested, 1, 5), reason: str(s.r.reason), imported: !!s.r.imported, rater: str(s.r.rater), date: str(s.r.date),
        video: s.r.video == null || s.r.video === "" ? null : Math.max(0, Math.round(Number(s.r.video) || 0)) } : null,
      // Planned segments (from the road data) and next year's survey
      ...(s.pid ? { pid: str(s.pid) } : {}), ...(s.ref ? { ref: str(s.ref) } : {}), ...(s.lf != null ? { lf: !!s.lf } : {}), ...(s.src ? { src: str(s.src) } : {}), ...(s.auto ? { auto: true } : {}),
      ...(s.prev && num(s.prev.final, 1, 5) ? { prev: { final: num(s.prev.final, 1, 5), season: str(s.prev.season), date: str(s.prev.date) } } : {}) };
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
  d.route = sanitizeRoute(d.route);
  d.area = sanitizeArea(d.area);
  // Projects saved before the start screen have no area. Use the coverage boundary when there is one.
  if (!d.area && d.coverage && d.coverage.place?.kind !== "box") d.area = sanitizeArea({ ...d.coverage.place, boundary: d.coverage.boundary, fetched: d.coverage.fetched });
  d.steps = { reviewed: !!d.steps?.reviewed, delivered: str(d.steps?.delivered) };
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
  const line = w => (Array.isArray(w?.p) ? w.p : []).map(pt).filter(Boolean);
  const roads = (Array.isArray(c.roads) ? c.roads : []).map(w => ({ id: n(w.id) ?? 0, n: str(w.n), r: str(w.r), h: str(w.h), s: str(w.s), p: line(w) })).filter(w => w.p.length > 1);
  // PennDOT records (version 2 files). Older files have only OpenStreetMap roads and still load as before.
  const pdIn = c.pd && typeof c.pd === "object" ? c.pd : null;
  const pd = pdIn ? { muni: str(pdIn.muni),
    local: (Array.isArray(pdIn.local) ? pdIn.local : []).map(w => ({ id: str(w.id), n: str(w.n), t: str(w.t), lf: !!w.lf, g: !!w.g, own: !!w.own, pv: !!w.pv, p: line(w) })).filter(w => w.p.length > 1),
    state: (Array.isArray(pdIn.state) ? pdIn.state : []).map(w => ({ id: str(w.id), n: str(w.n), sr: str(w.sr), tr: str(w.tr), p: line(w) })).filter(w => w.p.length > 1) } : null;
  const hasPD = !!(pd && (pd.local.length || pd.state.length));
  if (!boundary.length || (!roads.length && !hasPD)) return null;
  const filter = ["all", "local", "state"].includes(c.filter) ? c.filter : c.hideState === false ? "all" : "local";
  return { v: hasPD ? 2 : 1, fetched: str(c.fetched), attribution: str(c.attribution) || "Road network \u00a9 OpenStreetMap contributors, ODbL", source: str(c.source),
    place: { name: str(c.place?.name), display: str(c.place?.display), osm: str(c.place?.osm), kind: str(c.place?.kind), pd: str(c.place?.pd) }, boundary, roads,
    pd: hasPD ? pd : null, pdErr: str(c.pdErr), osmErr: str(c.osmErr), filter, hideState: filter === "local",
    hall: c.hall && n(c.hall.lat) != null && n(c.hall.lon) != null ? { lat: n(c.hall.lat), lon: n(c.hall.lon), name: str(c.hall.name) } : null };
}
// The drive plan: planned street segments with their map lines, the drive day settings and the start point.
function sanitizeRoute(r) {
  if (!r || typeof r !== "object" || !Array.isArray(r.segs)) return null;
  const n = v => { v = Number(v); return Number.isFinite(v) ? v : null; }, str = v => (v == null ? "" : String(v));
  const pt = p => Array.isArray(p) && n(p[0]) != null && n(p[1]) != null && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 ? [n(p[0]), n(p[1])] : null;
  const segs = r.segs.map(x => ({ id: str(x.id), road: str(x.road), ref: str(x.ref), cat: ["local", "state", "private", "osm", "nolf", "hand"].includes(x.cat) ? x.cat : "local", lf: x.lf == null ? null : !!x.lf, src: str(x.src),
    limits: str(x.limits), miles: Math.max(0, n(x.miles) || 0), geo: (Array.isArray(x.geo) ? x.geo : []).map(pt).filter(Boolean), key: str(x.key), on: !!x.on, ...(x.added || x.cat === "hand" ? { added: true } : {}) })).filter(x => x.id && x.geo.length > 1);
  if (!segs.length) return null;
  // Plans saved before the street list became the Liquid Fuels list: once, untick and hide the roads that are not on it.
  if (!(n(r.v) >= 2) && segs.some(x => x.src === "PennDOT")) segs.forEach(x => { if (x.cat === "local" && x.lf === false) x.cat = "nolf"; if (x.cat !== "local" && !x.added) x.on = false; });
  const a = {}; for (const k of ["mph", "factor", "turnMin", "setupMin", "hours"]) if (r.a && n(r.a[k]) != null && n(r.a[k]) >= 0) a[k] = n(r.a[k]);
  const fixed = {}; if (r.fixed && typeof r.fixed === "object") for (const [k, v] of Object.entries(r.fixed)) if (n(v) >= 1) fixed[str(k)] = Math.round(n(v));
  const st = r.start && pt([r.start.lat, r.start.lon]) ? { lat: n(r.start.lat), lon: n(r.start.lon), label: str(r.start.label) || "Start point", src: str(r.start.src) } : null;
  const opt = v => v === "" || v == null || !Number.isFinite(Number(v)) ? "" : Math.max(0, Number(v));
  return { v: 2, built: str(r.built), fetched: str(r.fetched), source: str(r.source).replace(/^Road data:\s*/i, ""), segs, start: st, mode: r.mode === "days" ? "days" : "auto", days: Math.max(1, Math.min(60, Math.round(n(r.days) || 3))), a, fixed, price: opt(r.price), rateHrs: opt(r.rateHrs) };
}
// The municipal boundary from the map lookup, kept so the map can zoom to it offline.
function sanitizeArea(a) {
  if (!a || typeof a !== "object") return null;
  const n = v => { v = Number(v); return Number.isFinite(v) ? v : null; }, str = v => (v == null ? "" : String(v));
  const pt = p => Array.isArray(p) && n(p[0]) != null && n(p[1]) != null && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 ? [n(p[0]), n(p[1])] : null;
  const ring = r => (Array.isArray(r) ? r.map(pt).filter(Boolean) : []);
  const boundary = (Array.isArray(a.boundary) ? a.boundary : []).map(poly => (Array.isArray(poly) ? poly.map(ring).filter(r => r.length >= 3) : [])).filter(p => p.length);
  if (!boundary.length) return null;
  const pd = a.pd && typeof a.pd === "object" && a.pd.code ? { code: str(a.pd.code), county: str(a.pd.county), cls: str(a.pd.cls) } : null;
  return { name: str(a.name), display: str(a.display), osm: str(a.osm), type: str(a.type), q: str(a.q), fetched: str(a.fetched), boundary, pd };
}
function renderAll() { renderMeta(); render(ui.tab); }
function render(t) { ({ welcome: rWelcome, muni: rMuni, plan: rRoute, drives: rDrives, rate: rRate, coverage: rCoverage, review: rReview, deliver: rDeliver, inventory: rInventory, costs: rCosts, assets: rAssets, field: rField, check: rCheck, rules: rRules })[t](); }
function nextCode() { const n = S.segments.map(s => parseInt(String(s.code).replace(/\D/g, ""), 10)).filter(Number.isFinite); return `R-${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, "0")}`; }

/* ---------- welcome ---------- */
const ICONS = {
  plus: `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>`,
  open: `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 014.5 6H9l2 2h8.5A1.5 1.5 0 0121 9.5v8a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 17.5z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/></svg>`,
  sample: `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M4 19l5-13 3 8 2-4 6 9z" stroke="currentColor" stroke-width="2" fill="none" stroke-linejoin="round"/></svg>`,
  go: `<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M9 5l7 7-7 7" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};
function rWelcome() {
  const el = $("#tab-welcome"), has = hasProject(), r = rated().length, n = S.segments.length, rs = resumeStep();
  el.innerHTML = `<div class="welcome">
    <h1>Rate your roads, one step at a time</h1>
    <p class="lead">Road Rater turns the videos you record from your vehicle into a road condition report and a draft paving plan. Choose how you want to start.</p>
    ${has ? `<button type="button" class="choice resume" data-go="${rs}"><span class="ch-ic">${ICONS.go}</span><span class="ch-b"><span class="ch-t">Continue ${esc(S.project.municipality || "your project")}</span><span class="ch-s">${n ? `${r} of ${n} streets rated. ` : ""}Pick up at step ${stepIndex(rs) + 1}: ${STEPS[stepIndex(rs)].label}.</span></span></button>` : ""}
    <div class="choices">
      <button type="button" class="choice" id="wNew"><span class="ch-ic">${ICONS.plus}</span><span class="ch-b"><span class="ch-t">Start a new municipality</span><span class="ch-s">Set up a borough, township or city, then add your drives.</span></span></button>
      <button type="button" class="choice" id="wOpen"><span class="ch-ic">${ICONS.open}</span><span class="ch-b"><span class="ch-t">Open a saved project</span><span class="ch-s">A project file you saved earlier (.json) or an Excel road inventory (.xlsx).</span></span></button>
      <button type="button" class="choice" id="wSample"><span class="ch-ic">${ICONS.sample}</span><span class="ch-b"><span class="ch-t">Try the sample</span><span class="ch-s">Look around a finished survey of ${esc(EX.name)}.</span></span></button>
    </div>
    <div id="wPhone"></div>
    <h2 class="how-h">How it works</h2>
    <ol class="how">
      <li><span class="how-n">1</span><span class="how-t">Pick the municipality</span><span class="how-s">Type its name and the app finds it on the map.</span></li>
      <li><span class="how-n">2</span><span class="how-t">Plan the drives</span><span class="how-s">Optional. The app lists the roads and groups them into drive days.</span></li>
      <li><span class="how-n">3</span><span class="how-t">Add your drives</span><span class="how-s">Film each street with the <a href="capture.html" target="_blank" rel="noopener">phone capture page</a>, then load the drives here.</span></li>
      <li><span class="how-n">4</span><span class="how-t">Rate each street</span><span class="how-s">Watch the video and mark what you see. The app suggests a rating from 1 to 5.</span></li>
      <li><span class="how-n">5</span><span class="how-t">Check coverage</span><span class="how-s">See which public roads nobody has driven yet.</span></li>
      <li><span class="how-n">6</span><span class="how-t">Review and plan</span><span class="how-s">See the results and a draft paving plan for your budget.</span></li>
      <li><span class="how-n">7</span><span class="how-t">Deliver the report</span><span class="how-s">Download the PDF report and the package for the governing body.</span></li>
    </ol>
    <p class="small muted wel-foot">Your work is saved in this browser as you go. Tap Save at the top to keep a project file as a backup.</p>
  </div>`;
  $("#wNew").onclick = newProject;
  $("#wOpen").onclick = () => $("#fileOpen").click();
  $("#wSample").onclick = () => has ? confirmBox(`Open the ${EX.name} sample? It replaces the project in this browser. Save a project file first if you want to keep yours.`, loadExample, { okText: "Open the sample" }) : loadExample();
  phoneDrives().then(l => { const x = $("#wPhone"); if (!x || !l.length) return; x.innerHTML = `<div class="note wel-note"><b>${plural(l.length, "drive")} recorded on this device ${l.length === 1 ? "is" : "are"} ready to load.</b> Start a new municipality or open your project, then load ${l.length === 1 ? "it" : "them"} in step 3.</div>`; });
}

/* ---------- step 1: municipality ---------- */
function rMuni() {
  const p = S.project, el = $("#tab-muni");
  el.innerHTML = `${stepHead("muni", "Which municipality are you rating?", "Type the name of the borough, township or city, then tap <b>Find on the map</b>.")}
  ${noticeHTML()}
  <div class="split">
    <div class="card">
      <label class="f big">Municipality name<input id="pMun" value="${esc(p.municipality)}" placeholder="e.g. Winfield Township" autocomplete="off" enterkeyhint="search"></label>
      <div class="grid2 tight">
        <label class="f">County <span class="opt">(optional, helps find the right place)</span><input id="pCounty" value="${esc(p.county)}" placeholder="e.g. Butler"></label>
        <label class="f">State<input id="pState" value="${esc(p.state)}" placeholder="Pennsylvania"></label>
      </div>
      ${brandChoices().length > 1 ? `<label class="f">Report prepared by <span class="opt">(the company named on the report, Excel and client package)</span><select id="pBrand">${brandChoices().map(b => `<option value="${b.id}" ${brandOf(p).id === b.id ? "selected" : ""}>${esc(b.short)}</option>`).join("")}</select></label>` : ""}
      <button type="button" class="btn big" id="bFind">${S.area ? "Find on the map again" : "Find on the map"}</button>
      <div id="areaMsg" aria-live="polite">${areaMsgHTML()}</div>
      <details class="more-fields" ${p.rater || p.season || p.notes ? "open" : ""}><summary>Optional details for the report</summary>
        <label class="f">Who is rating (your name or company)<input id="pRater" value="${esc(p.rater)}" placeholder="Your name"></label>
        <label class="f">Survey name<input id="pSeason" value="${esc(p.season)}" placeholder="e.g. Video windshield survey, October 2026"></label>
        <label class="f">Notes<textarea id="pNotes" rows="2">${esc(p.notes)}</textarea></label>
      </details>
    </div>
    <div class="map-host"></div>
  </div>
  ${stepFoot("muni")}`;
  const bind = (id, k) => $(id).oninput = e => { S.project[k] = e.target.value; persist(); if (k === "municipality" || k === "county" || k === "state") areaRefreshMsg(); };
  { const b = $("#pBrand"); if (b) b.onchange = () => { S.project.brand = b.value; persist(); toast(`Reports will say prepared by ${brandOf().short}`); }; }
  bind("#pMun", "municipality"); bind("#pRater", "rater"); bind("#pSeason", "season"); bind("#pNotes", "notes"); bind("#pCounty", "county"); bind("#pState", "state");
  $("#pMun").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); areaFind(true); } };
  $("#bFind").onclick = () => areaFind(true);
  areaBindMsg();
  mapView($(".map-host", el), "muni");
}
function areaMsgHTML() {
  const m = AREA.msg, q = covQuery(), stale = S.area && S.area.q && q && S.area.q !== q && !AREA.busy;
  let h = "";
  if (AREA.busy) h = `<div class="note" role="status">Looking up ${esc(q)} on the map <span class="spin" aria-hidden="true"></span></div>`;
  else if (m) h = `<div class="note ${m.t === "err" ? "cov-err" : ""}" role="status">${esc(m.text)}</div>`;
  else if (S.area) h = `<div class="note ok-note" role="status"><b>Found:</b> ${esc(S.area.display || S.area.name)}${stale ? `<div class="small" style="margin-top:4px">You changed the name. Tap Find on the map again to update the map.</div>` : ""}</div>`;
  else if (!S.project.municipality) h = `<p class="small muted">The map zooms to the municipality and draws its boundary. You can skip this and the map will fit your drives instead.</p>`;
  if (AREA.matches.length > 1 && !AREA.busy) h += `<div class="small" style="margin:10px 0 4px"><b>${S.area ? "Not the right place? Pick another:" : "Pick the right place:"}</b></div><div class="cov-picks">${AREA.matches.map((x, i) => `<button type="button" class="cov-pick ${S.area && S.area.osm === x.osm ? "on" : ""}" data-apick="${i}">${esc(x.display)}<span class="muted"> · ${esc(x.type)}</span></button>`).join("")}</div>`;
  else if (S.area && !AREA.busy) h += `<button type="button" class="linkbtn" id="bAreaWrong" style="margin-top:8px">Not the right place?</button>`;
  return h;
}
function areaRefreshMsg() { const x = $("#areaMsg"); if (x) { x.innerHTML = areaMsgHTML(); areaBindMsg(); } const b = $("#bFind"); if (b) { b.disabled = AREA.busy; b.textContent = S.area ? "Find on the map again" : "Find on the map"; } }
function areaBindMsg() {
  $$("[data-apick]").forEach(b => b.onclick = () => { setArea(AREA.matches[+b.dataset.apick], covQuery()); AREA.msg = null; areaRefreshMsg(); rMap(); });
  const w = $("#bAreaWrong"); if (w) w.onclick = () => areaFind(true, true);
}

/* ---------- step 3: drives ---------- */
// Record a road on this phone: the capture page gets this project's street list, and the drive fills in here when you come back.
function recordCard() {
  return `<div class="card rec-card"><h3>Record a road with this phone</h3><p class="small">Pick the road from your street list, film it, and come back here. The video, times, miles and tags fill in on that road by themselves.</p><a class="btn big" href="capture.html" target="_blank" rel="noopener">Record a road</a></div>`;
}
function rDrives() {
  const el = $("#tab-drives"), drives = S.drives || [], n = S.segments.length, vs = videoStats(S.segments);
  const vids = drives.filter(d => d.video && VID.files.has(normName(d.video))).length;
  el.innerHTML = `${stepHead("drives", "Add your drives", n ? "Add any other drives, or tap <b>Next</b> to start rating. Each street you named while driving is now on the list to rate." : "Load the drives you recorded with the phone capture page. Each street you named while driving becomes a street to rate.")}
  <div class="split drv-split">
    <div class="stack">
      ${recordCard()}
      <div class="card hl" id="devCard" hidden></div>
      <div class="card">
        <h3>Load drive files and videos</h3>
        <p class="small">Each drive saves two files on the phone: the <b>video</b> and a small <b>.drive.json</b> file with the GPS and street names. Copy both to this computer, then pick them here. You can pick a whole folder at once.</p>
        <div class="row"><button type="button" class="btn big" id="dFiles">Choose files</button><button type="button" class="btn sec big" id="dDir">Choose a folder</button></div>
        <input type="file" id="dIn" accept="video/*,.mov,.MOV,.mp4,.m4v,.webm,.json,application/json" multiple hidden><input type="file" id="dDirIn" webkitdirectory directory multiple hidden>
        <p class="small muted" style="margin-bottom:0">Videos play from this computer and are never uploaded. Pick them again each time you reopen the project.</p>
      </div>
      <details class="card fold" ${!n && !drives.length ? "open" : ""}><summary><h3>Haven't recorded yet?</h3></summary>
        <ol class="plain-steps">
          <li>On your phone, open the <a href="capture.html" target="_blank" rel="noopener">phone capture page</a>. Add it to the home screen when it asks.</li>
          <li>Tap <b>Open camera</b>, mount the phone on the windshield, tap <b>Which road?</b> and pick the road from your street list.</li>
          <li>Drive. At each cross street tap <b>End street</b> and name the next one.</li>
          <li>When you finish, the drive is saved on the phone. On the same phone or iPad, come back here: drives for this municipality fill in by themselves. Otherwise send the video and .drive.json file to this computer.</li>
        </ol>
        <a class="btn sec" href="capture.html" target="_blank" rel="noopener">Open the phone capture page</a>
      </details>
      <details class="card fold"><summary><h3>Already have a road inventory?</h3></summary>
        <p class="small">Bring in a street list you already have, or type the streets in yourself. You can still add drives and videos later.</p>
        <div class="row"><button type="button" class="btn sec" id="dImportX">Import an Excel inventory</button><button type="button" class="btn sec" id="dImportC">Import a CSV file</button><button type="button" class="btn sec" data-go="inventory">Type in streets</button></div>
        <input type="file" id="dXlsxIn" accept=".xlsx" hidden><input type="file" id="dCsvIn" accept=".csv,text/csv" hidden>
        <button type="button" class="linkbtn" id="dTemplate" style="margin:10px 0 0">Download a blank Excel template</button>
      </details>
    </div>
    <div class="stack">
      <div class="card">
        <h3>Loaded so far</h3>
        ${n || drives.length ? `<div class="statrow"><div><b>${drives.length}</b><span>${drives.length === 1 ? "drive" : "drives"}</span></div><div><b>${n}</b><span>${n === 1 ? "street to rate" : "streets to rate"}</span></div><div><b>${vs.loaded}</b><span>${vs.loaded === 1 ? "video on this computer" : "videos on this computer"}</span></div></div>
          ${drives.length ? `<div class="drvlist">${drives.map(d => `<div class="drv"><span class="drv-ok ${d.video && VID.files.has(normName(d.video)) ? "on" : ""}" title="${d.video && VID.files.has(normName(d.video)) ? "Video loaded" : "Video not loaded yet"}">${d.video && VID.files.has(normName(d.video)) ? CHECK_SVG : ""}</span><span><b>${esc(d.video || "Walk")}</b><br><span class="small muted">${d.started && !isNaN(new Date(d.started)) ? new Date(d.started).toLocaleDateString() + " · " : ""}${fmtClipTime(d.duration)} · ${gpsMiles(d.gps).toFixed(2)} mi${d.driver ? ` · ${esc(d.driver)}` : ""}${d.quality ? ` · ${esc(d.quality)}` : ""}${d.practice ? " · practice GPS" : ""}</span></span></div>`).join("")}</div>
          ${drives.length > vids ? `<p class="small muted" style="margin:8px 0 0">${plural(drives.length - vids, "drive")} without the video loaded. You can rate without it, but the video makes rating much easier.</p>` : ""}` : ""}
          <button type="button" class="linkbtn" data-go="inventory" style="margin:10px 0 0">See and edit the street list</button>`
        : `<p class="small muted" style="margin:0">Nothing loaded yet. Your drives show up here and on the map.</p>`}
      </div>
      ${S.route && drives.some(d => d.gps.length > 4) ? `<div class="card"><h3>Planned streets on the drives</h3>
        <p class="small">The app follows each drive's GPS along the planned streets and sets where each street starts and ends in the video. ${(() => { const a = S.segments.filter(x => x.auto).length; return a ? `<b>${plural(a, "street")}</b> ${a === 1 ? "was" : "were"} found this way and ${a === 1 ? "is" : "are"} marked <span class="rtag auto">Auto</span> until you confirm ${a === 1 ? "it" : "them"} while rating.` : "New drives are matched as you load them."; })()}</p>
        <button type="button" class="btn sec" id="dMatch">Match the drives to planned streets again</button></div>` : ""}
      <div class="map-host"></div>
    </div>
  </div>
  ${stepFoot("drives")}`;
  const pick = async e => { const files = [...e.target.files]; e.target.value = ""; await loadPickedFiles(files); };
  $("#dFiles").onclick = () => $("#dIn").click(); $("#dDir").onclick = () => $("#dDirIn").click();
  if ($("#dMatch")) $("#dMatch").onclick = () => { planMatchDrives(false); rDrives(); };
  $("#dIn").onchange = pick; $("#dDirIn").onchange = pick;
  $("#dImportX").onclick = () => { const g = () => $("#dXlsxIn").click(); S.segments.length ? confirmBox("Importing an Excel inventory replaces the current project. Continue?", g, { okText: "Import and replace", danger: true }) : g(); };
  $("#dXlsxIn").onchange = e => { const f = e.target.files[0]; if (f) importExcel(f); e.target.value = ""; };
  $("#dImportC").onclick = () => $("#dCsvIn").click();
  $("#dCsvIn").onchange = e => { const f = e.target.files[0]; if (f) f.text().then(importCSV); e.target.value = ""; };
  $("#dTemplate").onclick = () => exportExcel(true);
  phoneDrives().then(l => { const c = $("#devCard"); if (!c || !l.length) return; c.hidden = false;
    const seen = new Set(S.phoneIn || []), inn = l.filter(m => m.walk ? seen.has(m.id) : (S.drives || []).some(d => d.video && normName(d.video) === normName(phoneDriveFile(m).video))).length, other = l.length - inn;
    c.innerHTML = `<h3>Drives recorded on this device</h3><p class="small">${plural(l.length, "drive")} from the phone capture page ${l.length === 1 ? "is" : "are"} saved on this phone or iPad. ${other ? `${other === l.length ? "" : `${inn} already in this project. `}Drives for ${esc(S.project.municipality || "this municipality")} come in by themselves. Load the others here to add their streets, GPS and video.` : `${l.length === 1 ? "It is" : "All of them are"} already in this project.`}</p><button type="button" class="btn ${other ? "teal big" : "sec"}" id="bPhoneDrv">${other ? `Load ${plural(l.length, "drive")} from this device` : `Load ${l.length === 1 ? "it" : "them"} again`}</button>`;
    $("#bPhoneDrv").onclick = () => loadPhoneDrives(); });
  mapView($(".map-host", el), "drives");
}
async function loadPickedFiles(files) {
  const n = addVideos(files), d = await readDriveFiles(files);
  if (!d) toast(n ? `${plural(n, "video")} loaded` : "No videos or drive files found. Drive files end in .drive.json");
  else if (n) setTimeout(() => toast(`${plural(n, "video")} and ${plural(d, "drive file")} loaded`), 50);
  VID.key = null; MAP.fitKey = null; renderAll();
}

/* ---------- more tools: street list and import ---------- */
function rInventory() {
  const el = $("#tab-inventory"), tot = S.segments.reduce((a, s) => a + (+s.miles || 0), 0);
  el.innerHTML = `${toolHead("inventory", "Every street to rate is listed here. A street can be split into <b>segments</b>, each one stretch between two cross streets, so each part gets its own rating. Drives add streets for you. You can also import a road inventory you already have, or type streets in.")}
  <div class="card">
    <h3>Already have a road inventory?</h3>
    <p class="small muted" style="margin-top:0">The Excel template has the same sheets as the Hartwig road condition inventory: Road Inventory, Summary, Open Questions, Video Checklist and Rating Scale. Fill it in by hand or here, and move between the two at any time.</p>
    <div class="row">
      <button type="button" class="btn" id="bImportX">Import an Excel inventory</button>
      <button type="button" class="btn sec" id="bTemplateX">Download a blank Excel template</button>
      <button type="button" class="btn sec" id="bImport">Import a CSV file</button>
      <input type="file" id="xlsxIn" accept=".xlsx" hidden><input type="file" id="csvIn" accept=".csv,text/csv" hidden>
    </div>
  </div>
  <div class="card" style="margin-top:18px">
    <div class="row"><h3 style="margin:0">Streets (${S.segments.length}${tot ? `, ${mi(tot)} miles` : ""})</h3><span class="spacer"></span><button type="button" class="btn teal" id="bAdd">Add a street</button></div>
    <p class="small muted">Length is optional. Add it to get mileage totals, cost estimates and the budget plan. Priority: 1 is a low-traffic street, 3 is a main route.</p>
    <div class="tablewrap" style="margin-top:10px">${S.segments.length ? `
      <table class="edit"><thead><tr><th>ID</th><th>Street</th><th>Segment / limits</th><th>Source video</th><th>Video time</th><th class="num">Length (mi)</th><th>Surface</th><th title="1 = low traffic, 3 = main route">Priority</th><th>Rating</th><th></th></tr></thead><tbody>
      ${S.segments.map(s => `<tr data-id="${s.id}">
        <td style="width:84px"><input data-k="code" value="${esc(s.code)}" aria-label="ID"></td>
        <td style="min-width:150px"><input data-k="road" value="${esc(s.road)}" aria-label="Street"></td><td style="min-width:190px"><input data-k="limits" value="${esc(s.limits)}" aria-label="Segment or limits"></td>
        <td style="min-width:170px"><input data-k="video" value="${esc(s.video)}" aria-label="Source video"></td><td style="width:110px"><input data-k="vtime" value="${esc(s.vtime)}" aria-label="Video time"></td>
        <td style="width:92px"><input data-k="miles" type="number" step="0.01" min="0" value="${s.miles || ""}" aria-label="Length in miles"></td>
        <td style="width:118px"><select data-k="surface" aria-label="Surface">${["asphalt", "concrete", "gravel"].map(o => `<option ${s.surface === o ? "selected" : ""}>${o}</option>`).join("")}</select></td>
        <td style="width:80px"><select data-k="importance" aria-label="Priority">${[1, 2, 3].map(o => `<option ${+s.importance === o ? "selected" : ""}>${o}</option>`).join("")}</select></td>
        <td>${segChip(s)}</td>
        <td><button type="button" class="btn danger sm" data-del="${s.id}" aria-label="Delete ${esc(s.road || "street")}">Delete</button></td></tr>`).join("")}
      </tbody></table>` : `<div class="empty-in"><p>No streets yet. Load your drives in step 3, import an inventory above, or tap <b>Add a street</b>.</p><button type="button" class="btn big" data-go="drives">Go to step 3: Add drives</button></div>`}
    </div>
  </div>`;
  $$("tr[data-id] [data-k]:not([data-k=surface])", el).forEach(i => i.onchange = e => {
    const s = S.segments.find(x => x.id === e.target.closest("tr").dataset.id), k = e.target.dataset.k;
    s[k] = k === "miles" ? Math.max(0, +e.target.value || 0) : k === "importance" ? +e.target.value : e.target.value;
    if (k === "vtime") { s.cs = null; s.ce = null; }
    persist();
  });
  // Surface changes on a rated street ask first, since the rating is cleared.
  $$("tr[data-id] [data-k=surface]", el).forEach(sel => sel.onchange = e => {
    const s = S.segments.find(x => x.id === e.target.closest("tr").dataset.id), v = e.target.value;
    const apply = () => { s.surface = v; if (s.r) s.r = null; persist(); rInventory(); };
    if (s.r?.final) { e.target.value = s.surface; confirmBox("Changing the surface clears this street's rating, because the checklist is different. Continue?", apply, { okText: "Change and clear the rating", danger: true }); } else apply();
  });
  $$("[data-del]", el).forEach(b => b.onclick = () => confirmBox("Delete this street and its rating? This can't be undone.", () => { S.segments = S.segments.filter(s => s.id !== b.dataset.del); persist(); rInventory(); }, { okText: "Delete", danger: true }));
  $("#bAdd").onclick = () => { S.segments.push({ id: uid(), code: nextCode(), road: "", limits: "", video: "", vtime: "", distress: "", notes: "", nr: false, miles: 0, surface: "asphalt", cls: "Local", importance: 1, r: null }); persist(); rInventory(); const i = $$("tr[data-id] [data-k=road]", el).pop(); if (i) { i.focus(); i.scrollIntoView({ block: "center" }); } };
  $("#bTemplateX").onclick = () => exportExcel(true);
  $("#bImportX").onclick = () => { const g = () => $("#xlsxIn").click(); S.segments.length ? confirmBox("Importing an Excel inventory replaces the current project. Continue?", g, { okText: "Import and replace", danger: true }) : g(); };
  $("#xlsxIn").onchange = e => { const f = e.target.files[0]; if (f) importExcel(f); e.target.value = ""; };
  $("#bImport").onclick = () => $("#csvIn").click();
  $("#csvIn").onchange = e => { const f = e.target.files[0]; if (f) f.text().then(importCSV); e.target.value = ""; };
}

/* ---------- costs and treatments (more tools, and folded into the paving plan) ---------- */
function costsHTML() {
  return `<p class="small muted" style="margin-top:0">This is the Rating Scale sheet of the workbook. Each rating gets a treatment and a CIP (capital improvement plan) priority window. Set the windows to match the plan years for this municipality. Costs are per centerline mile and are placeholders, so replace them with recent local bid prices before showing costs to anyone. "After" is the rating a road returns to after treatment, which the budget plan uses.</p>
    <div class="tablewrap" style="max-height:none"><table class="edit"><thead><tr><th>Rating</th><th>Condition</th><th>Recommended treatment</th><th>CIP priority window</th><th class="num">Cost per mile</th><th class="num">After</th></tr></thead><tbody>
    ${RATINGS.map(r => { const t = T(r); return `<tr data-r="${r}"><td>${chip(r)}</td><td style="min-width:110px"><input data-t="cond" value="${esc(t.cond)}" aria-label="Condition for ${r}"></td><td style="min-width:200px"><input data-t="t" value="${esc(t.t)}" aria-label="Treatment for ${r}"></td><td style="min-width:170px"><input data-t="window" value="${esc(t.window)}" aria-label="Window for ${r}"></td><td style="min-width:120px"><input data-t="cost" type="number" step="1000" min="0" value="${t.cost}" aria-label="Cost per mile for ${r}"></td><td style="width:80px"><input data-t="after" type="number" min="1" max="5" value="${t.after}" aria-label="Rating after treatment for ${r}"></td></tr>`; }).join("")}
    </tbody></table></div>`;
}
function bindCosts(el, after) { $$("tr[data-r] [data-t]", el).forEach(i => i.onchange = e => { const r = e.target.closest("tr").dataset.r, k = e.target.dataset.t; S.treatments[r][k] = k === "cost" || k === "after" ? +e.target.value : e.target.value; persist(); if (after) after(); }); }
function rCosts() {
  const el = $("#tab-costs");
  el.innerHTML = `${toolHead("costs", "What each rating means for the work, the plan years and the cost. These feed the paving plan and the report.")}<div class="card">${costsHTML()}</div>`;
  bindCosts(el);
}

/* ---------- step 5: coverage ---------- */
function rCoverage() {
  const el = $("#tab-coverage"), gps = (S.drives || []).some(d => d.gps.length), res = covCompute();
  const todo = !gps ? "Coverage compares your drives with every public road in the municipality, so it needs drives with GPS. Load your drives first, or skip this step."
    : res ? "Red dashed roads have not been driven yet. Drive them, load the new drives in step 3, and they turn gray. Tap a street in the list to zoom to it."
    : isPA() ? "Tap <b>Check coverage</b>. The app gets the public road list for the municipality from PennDOT records, checks it against OpenStreetMap, and shows which roads no drive has covered."
    : "Tap <b>Check coverage</b>. The app gets the public roads in the municipality from OpenStreetMap and shows which ones no drive has covered.";
  el.innerHTML = `${stepHead("coverage", "Check that every road was driven", todo)}
  ${gps ? "" : emptyCard("No drives with GPS yet", "Load the drives you recorded with the phone capture page. Their GPS tracks are what the coverage check compares with the road map.", [["drives", "Go to step 3: Add drives"], ["review", "Skip this step", "sec"]])}
  <div class="map-host"></div>
  ${stepFoot("coverage")}`;
  mapView($(".map-host", el), "coverage");
}

/* ---------- step 6: review and plan ---------- */
function rReview() {
  const el = $("#tab-review"), r = rated().length, sub = ["summary", "plan", "map"].includes(ui.sub) ? ui.sub : "summary";
  const todo = !r ? "Rate at least one street in step 4 to see results here."
    : sub === "summary" ? "Look over the condition summary. Then open the <b>Paving plan</b> tab to set the yearly budget."
    : sub === "plan" ? "Set the yearly road budget below. The draft plan updates as you type."
    : "Tap any street on the map to see its rating or change it.";
  el.innerHTML = `${stepHead("review", "Review the results and plan the work", todo)}
  <div class="subnav" role="tablist">${[["summary", "Condition summary"], ["plan", "Paving plan"], ["map", "Map"]].map(([k, l]) => `<button type="button" role="tab" aria-selected="${sub === k}" class="${sub === k ? "on" : ""}" data-go="review" data-sub="${k}">${l}</button>`).join("")}</div>
  <div id="revBody"></div>
  ${stepFoot("review")}`;
  const body = $("#revBody");
  if (sub === "map") return mapView(body, "review");
  if (!r) { body.innerHTML = emptyCard("No ratings yet", S.segments.length ? `There ${S.segments.length === 1 ? "is 1 street" : `are ${S.segments.length} streets`} waiting to be rated.` : "Add your drives first, then rate each street.", [[S.segments.length ? "rate" : "drives", S.segments.length ? "Go to step 4: Rate streets" : "Go to step 3: Add drives"]]); return; }
  sub === "plan" ? rPlan() : rResults();
}

/* ---------- step 7: deliver ---------- */
function rDeliver() {
  const el = $("#tab-deliver"), n = S.segments.length, r = rated().length, nr = S.segments.filter(s => s.nr).length, cov = covSummary(), last = S.checks[S.checks.length - 1];
  const item = (ok, title, text, act) => `<li class="ck-i ${ok === true ? "ok" : ok === "opt" ? "opt" : "no"}"><span class="ck-d" aria-hidden="true">${ok === true ? CHECK_SVG : ok === "opt" ? "" : ""}</span><span class="ck-b"><b>${title}</b><span class="small">${text}</span></span>${act || ""}</li>`;
  el.innerHTML = `${stepHead("deliver", "Deliver the report", r ? "Check the list below, then download the PDF report or the full package to share with the governing body." : "Rate at least one street first. The report is built from the ratings.")}
  ${!r ? emptyCard("Nothing to report yet", "The report lists every rated street, the results and the paving plan.", [[n ? "rate" : "drives", n ? "Go to step 4: Rate streets" : "Go to step 3: Add drives"]]) : `
  <div class="split deliver-split">
    <div class="card">
      <h3>Before you send it</h3>
      <ul class="cklist">
        ${item(r + nr >= n, `${r} of ${n} streets rated`, r + nr >= n ? (nr ? `${plural(nr, "street")} marked N/R for a re-shoot.` : "Every street has a rating.") : `${plural(n - r - nr, "street")} still need${n - r - nr === 1 ? "s" : ""} a rating. You can still make the report now.`, r + nr >= n ? "" : `<button type="button" class="btn sec" data-go="rate">Rate them</button>`)}
        ${item(cov ? true : "opt", cov ? `Coverage: ${esc(cov.line)}` : "Coverage not checked", cov ? "The report includes the list of streets not driven." : "Optional. Shows which public roads nobody has driven.", cov ? "" : `<button type="button" class="btn sec" data-go="coverage">Check it</button>`)}
        ${item(last ? true : "opt", last ? `Consistency check: ${last.within}% within one point` : "No consistency check yet", last ? `Run ${esc(last.date)}.` : "Optional. Re-rate a few streets to test that scoring stays the same.", last ? "" : `<button type="button" class="btn sec" data-go="check">Run it</button>`)}
        ${item(!dirty, dirty ? "Project file not saved yet" : "Project file saved", dirty ? "Save a project file so you have a backup and can reopen it later." : "Your last changes are in the project file.", dirty ? `<button type="button" class="btn sec" id="dSave">Save now</button>` : "")}
      </ul>
    </div>
    <div class="stack">
      <div class="card dl-main">
        <h3>The report</h3>
        ${brandChoices().length > 1 ? `<label class="f">Prepared by<select id="dBrand">${brandChoices().map(b => `<option value="${b.id}" ${brandOf().id === b.id ? "selected" : ""}>${esc(b.short)}</option>`).join("")}</select></label>` : ""}
        <p class="small">A PDF with a cover page, the summary, miles by rating, the paving plan, coverage, the full road inventory and the method. Ready to print or email.</p>
        <button type="button" class="btn teal big wide" id="bReport">Download the PDF report</button>
        <h3 style="margin-top:20px">Everything in one file</h3>
        <p class="small">One zip with the PDF report, the Excel inventory, the CSV files and the project file. Good for sending to the municipality.</p>
        <button type="button" class="btn big wide" id="bPkg">Download the client package (.zip)</button>
      </div>
      <div class="card"><h3>Next year</h3>
        <p class="small">Start next year's survey from this project. The same street segments and IDs are kept, the ratings are cleared and this year's ratings are kept as the previous ones, so the report shows what improved or declined. A copy of this year's project is saved to your Downloads first.</p>
        <button type="button" class="btn sec" id="bNextYear">Start next year's survey from this project</button>
      </div>
      <details class="card fold"><summary><h3>Other formats</h3></summary>
        <div class="row" style="margin-top:6px">
          <button type="button" class="btn sec" id="bXLSX">Excel inventory</button>
          <button type="button" class="btn sec" id="bCSV">Ratings CSV</button>
          ${byMiles() ? `<button type="button" class="btn sec" id="bPlanCSV2">Paving plan CSV</button>` : ""}
          <button type="button" class="btn sec" id="bReportH">Report as a web page</button>
        </div>
      </details>
    </div>
  </div>`}
  ${stepFoot("deliver")}`;
  const mark = ok => { if (ok) { S.steps.delivered = today(); persist(); rDeliver(); } };
  { const b = $("#dBrand"); if (b) b.onchange = () => { S.project.brand = b.value; persist(); toast(`Reports will say prepared by ${brandOf().short}`); }; }
  if ($("#bReport")) {
    $("#bReport").onclick = async () => mark(await downloadReportPDF());
    $("#bPkg").onclick = async () => mark(await downloadPackage());
    $("#bXLSX").onclick = () => exportExcel(false);
    $("#bCSV").onclick = () => { download(`${fileSafe(S.project.municipality)}_condition_ratings.csv`, ratingsCSV(), "text/csv"); toast("CSV downloaded"); };
    if ($("#bPlanCSV2")) $("#bPlanCSV2").onclick = () => { download(`${fileSafe(S.project.municipality)}_paving_plan.csv`, planCSV(), "text/csv"); toast("Plan CSV downloaded"); };
    $("#bReportH").onclick = () => { download(`${fileSafe(S.project.municipality)}_Road_Condition_Report.html`, reportHTML(), "text/html"); toast("HTML report downloaded"); };
  }
  if ($("#dSave")) $("#dSave").onclick = saveFile;
  $("#bFinishSave").onclick = saveFile;
  if ($("#bNextYear")) $("#bNextYear").onclick = () => confirmBox("Start next year's survey? This year's project is saved to your Downloads first. Then the ratings, drives and photos are cleared, and this year's ratings are kept as the previous ones.", nextYearSurvey, { okText: "Start next year's survey" });
}
async function loadExample() {
  try {
    const d = await (await fetch(EX.file)).json(), conv = migrateScale(d);
    S = sanitize(Object.assign(blank(), d)); ui.sel = null; dirty = false; MAP.fitKey = null; AREA.msg = null; AREA.matches = []; ui.sub = "summary"; go("review"); toast(conv ? CONVERTED_MSG : `${EX.name} sample opened. Look around, nothing here is real work.`, 4000);
  } catch (e) { console.warn(e); toast("Couldn't load the sample"); }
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
  persist(); renderAll(); toast(old ? `${n} segments imported. ${CONVERTED_MSG}` : `${n} segments imported`, old ? 5000 : 0);
}
function confirmBox(msg, ok, o = {}) {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="cbMsg"><p id="cbMsg" style="margin-top:0">${o.html ? msg : esc(msg)}</p><div class="row modal-a"><button type="button" class="btn sec" data-x>Cancel</button>${o.alt ? `<button type="button" class="btn sec" data-alt>${esc(o.alt[0])}</button>` : ""}<button type="button" class="btn ${o.danger ? "danger-solid" : ""}" data-ok>${esc(o.okText || "Continue")}</button></div></div>`;
  document.body.appendChild(bg);
  const close = () => { bg.remove(); document.removeEventListener("keydown", key, true); };
  const key = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", key, true);
  bg.onclick = e => { if (e.target === bg) close(); };
  bg.querySelector("[data-x]").onclick = close;
  if (o.alt) bg.querySelector("[data-alt]").onclick = () => { close(); o.alt[1](); };
  bg.querySelector("[data-ok]").onclick = () => { close(); ok(); };
  bg.querySelector("[data-ok]").focus();
}

/* ---------- rate ---------- */
function checklistHTML(surface, checks, prefix) {
  if (surface === "gravel") return `<div class="note">Gravel roads use the same 1 to 5 scale. The checklist covers asphalt and concrete, so rate gravel by hand and add notes.</div>`;
  return RATING_RULES[surface].map(g => `<div class="checkgroup"><h4>${g.cat}</h4>${g.items.map(i => {
    const v = checks[i.id] || "";
    return `<div class="ck ${v ? "on-" + v : ""}"><span class="ind" style="background:${RATING_COLORS[i.r]};color:${RATING_TEXT(i.r)}" title="Points to a ${i.r}">${i.r}</span><span class="ck-t">${esc(i.t)}</span>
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
  if (!S.segments.length) { el.innerHTML = `${stepHead("rate", "Rate each street", "There is nothing to rate yet. Load your drives first. Each street you named while driving shows up here.")}${emptyCard("No streets to rate yet", "Streets come from the drives you recorded with the phone capture page. You can also import a road inventory or type the streets in.", [["drives", "Go to step 3: Add drives"], ["inventory", "Type in streets", "sec"]])}${stepFoot("rate")}`; return; }
  if (!ui.sel || !S.segments.find(s => s.id === ui.sel)) ui.sel = (S.segments.find(s => !s.r?.final && !s.nr) || S.segments[0]).id;
  const s = S.segments.find(x => x.id === ui.sel);
  if (!s.r) s.r = { checks: {}, final: null };
  const sug = s.surface === "gravel" ? null : suggestRating(s.surface, s.r.checks);
  const isDone = x => x.nr || x.r?.final;
  const shown = S.segments.filter(x => (ui.show === "all" || (ui.show === "todo" ? !isDone(x) : isDone(x))) && (`${x.code} ${x.road} ${x.limits} ${x.video}`.toLowerCase().includes(ui.filter.toLowerCase())));
  const finalVal = s.r.final ?? sug?.rating ?? "";
  const overridden = sug && finalVal && +finalVal !== sug.rating;
  const vf = videoFor(s);
  const nDone = rated().length + S.segments.filter(x => x.nr).length, allDone = nDone >= S.segments.length;
  el.innerHTML = `${stepHead("rate", "Rate each street", allDone ? "Every street has a rating. Check any of them again, or tap <b>Next</b> to check coverage." : `Pick a street on the list, ${vf ? "watch the clip" : "load the drive video"}, and mark what you see. The app suggests a rating. Tap <b>Save rating and go to next</b>.`)}
  <div class="rate-progress" aria-label="Rating progress"><div class="rp-bar"><div style="width:${Math.round(nDone / S.segments.length * 100)}%"></div></div><span><b>${rated().length} of ${S.segments.length}</b> streets rated${S.segments.some(x => x.nr) ? `, ${S.segments.filter(x => x.nr).length} to re-shoot` : ""}</span><a class="btn sec sm rec-link" href="capture.html" target="_blank" rel="noopener">Record a road</a></div>
  <div class="rate-layout">
    <div class="card seglist">
      <div class="filters">
        <input id="segSearch" aria-label="Search streets" placeholder="Search street, ID or video" value="${esc(ui.filter)}">
        <div class="seg3" style="margin-top:8px;width:100%;display:flex">${[["all", "All"], ["todo", "To rate"], ["done", "Rated"]].map(([k, l]) => `<button style="flex:1" class="${ui.show === k ? "on" : ""}" data-show="${k}">${l}</button>`).join("")}</div>
        <div class="small muted" style="margin-top:6px">${shown.length} shown. Each item is a stretch of a street, usually between two cross streets.</div>
      </div>
      ${shown.map(x => `<button class="seg ${x.id === s.id ? "sel" : ""}" data-sel="${x.id}">${segChip(x)}<span><div class="nm">${x.code ? `<span class="code">${esc(x.code)}</span> ` : ""}${esc(x.road || "(unnamed)")}${x.auto ? ` <span class="rtag auto">Auto</span>` : ""}</div><div class="lim">${esc(segLimits(x))}${x.miles ? ` · ${mi(x.miles)} mi` : ""}</div></span></button>`).join("") || `<div class="empty small">No matches</div>`}
    </div>
    <div>
      <div class="card">
        <div><div class="small muted" style="font-weight:700">${esc(s.code || "")}</div><h2 style="margin:0">${esc(s.road || "(unnamed)")}</h2><div class="muted">${esc(segLimits(s))}${s.miles ? ` · ${mi(s.miles)} mi` : ""} · ${esc(s.surface)}</div></div>
        ${s.prev?.final ? `<div class="small muted" style="margin-top:4px">Last survey: rated ${s.prev.final}${s.prev.season ? ` (${esc(s.prev.season)})` : ""}${changeOf(s) ? `. Now ${esc(changeOf(s).toLowerCase())}.` : ""}</div>` : ""}
        ${s.auto ? `<div class="note auto-note" role="note"><b>Street found automatically from the GPS.</b> Check that the video shows ${esc(s.road)}, then confirm. <button type="button" class="btn sec sm" id="bAutoOk">Looks right</button></div>` : ""}
        ${s.video || s.vtime ? `<div class="vidref"><b>Source video</b> ${esc(s.video || "not listed")}${s.vtime ? ` · <b>Time</b> ${esc(s.vtime)}` : ""}</div>` : ""}
        <div class="video-box" style="margin-top:12px">
          ${libraryHTML(S.segments)}
          ${vf ? `<div id="vidSlot"></div>${playerControls(true)}`
            : VID.files.size ? `<div class="drop">${s.video ? `No loaded video matches <b>${esc(s.video)}</b>.` : "This street has no source video listed."} Pick the file to use:
                <div style="margin-top:8px"><select class="sel" id="vPick"><option value="">Choose a loaded video</option>${[...VID.files.values()].map(f => `<option value="${esc(f.name)}">${esc(f.name)}</option>`).join("")}</select></div></div>`
            : `<div class="drop">Load the drive videos to watch each street's clip while you rate. Tap <b>Load videos</b> above and pick the video files. The app opens the right one and jumps to the right spot.</div>`}
          ${photosHTML(s)}
          ${miniMapHTML(s)}
        </div>
        <h3>What do you see on this street?</h3>
        <p class="small muted" style="margin-top:-4px">For each item, tap <b>No</b>, <b>Isolated</b> (one or two spots) or <b>Typical</b> (common along the street). Rate the typical condition, not the worst spot.</p>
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
      <div class="row"><button type="button" class="btn teal big" id="bSaveNext">Save rating and go to next</button><button type="button" class="btn sec" id="bSaveOnly">Save rating</button></div>
      <details class="keys"><summary class="small">Keyboard shortcuts</summary><table class="small">${KEYS_HELP.map(([k, d]) => `<tr><td class="nw"><kbd>${k}</kbd></td><td>${d}</td></tr>`).join("")}</table></details>
      <div class="row" style="margin-top:10px"><button class="btn ${s.nr ? "sec" : "danger"} sm" id="bNR">${s.nr ? "Clear N/R" : "Mark N/R (re-shoot)"}</button></div>
      ${s.r.final && !s.nr ? `<div class="small muted" style="margin-top:10px">${s.r.imported && !s.r.date ? `Imported as ${s.r.final}` : `Saved as ${s.r.final}${s.r.rater ? ` by ${esc(s.r.rater)}` : ""}${s.r.date ? ` on ${esc(s.r.date)}` : ""}`}</div>` : ""}
    </div>
  </div>
  ${stepFoot("rate")}
  <div class="rate-bar" id="rateBar" role="region" aria-label="Rating for this street">
    <button type="button" class="rb-r" id="rbJump" aria-label="Go to the rating panel"><span class="num" id="rbNum"></span><span class="rb-l"><b id="rbLab"></b><span id="rbSub"></span></span></button>
    <button type="button" class="btn teal" id="rbSave">Save and next street</button>
  </div>`;
  const rbSync = () => {
    const v = +$("#finalSel").value || null, n = $("#rbNum");
    n.textContent = v || "\u2013"; n.style.background = v ? RATING_COLORS[v] : ""; n.style.color = v ? RATING_TEXT(v) : "";
    $("#rbLab").textContent = !v ? "No rating yet" : sug && v !== sug.rating ? `Your rating (suggested ${sug.rating})` : sug ? "Suggested rating" : "Rating";
    $("#rbSub").textContent = v ? T(v).cond : "Mark the checklist above";
  };
  rbSync();
  $("#rbJump").onclick = () => $("#tab-rate .result").scrollIntoView({ block: "start", behavior: "smooth" });
  $("#segSearch").oninput = e => { ui.filter = e.target.value; rRate(); const i = $("#segSearch"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
  $$("[data-show]", el).forEach(b => b.onclick = () => { ui.show = b.dataset.show; rRate(); });
  $$("[data-sel]", el).forEach(b => b.onclick = () => { ui.sel = b.dataset.sel; rRate(); });
  $$('[data-p="rate"] button', el).forEach(b => b.onclick = () => {
    const id = b.parentElement.dataset.ck, v = b.dataset.v;
    if (v) s.r.checks[id] = v; else delete s.r.checks[id];
    if (s.r.final && !s.r.reason) s.r.final = null; // re-derive unless deliberately overridden
    persist(); const y = window.scrollY; rRate(); window.scrollTo(0, y);
  });
  $("#finalSel").onchange = e => { const v = +e.target.value; $("#reasonWrap").style.display = (sug && v && v !== sug.rating) || s.surface === "gravel" ? "" : "none"; $("#finalInfo").textContent = v ? `${T(v).cond} · ${T(v).window}` : ""; rbSync(); };
  if ($("#bFillDist")) $("#bFillDist").onclick = () => { $("#segDist").value = distressFromChecks(s.surface, s.r.checks); };
  const save = next => {
    const v = +$("#finalSel").value, reason = $("#reason").value.trim();
    const need = (sel, msg) => { const f = $(sel); if (f) { f.scrollIntoView({ block: "center", behavior: "smooth" }); setTimeout(() => f.focus({ preventScroll: true }), 300); } toast(msg); };
    if (!v) return need("#finalSel", "Pick a final rating first");
    if (s.surface !== "gravel" && sug && v !== sug.rating && !reason) return need("#reason", "Add a reason for changing the suggested rating");
    if (s.surface === "gravel" && !reason) return need("#reason", "Add a short basis for the gravel rating");
    let dist = $("#segDist").value.trim(); if (!dist && sug) dist = distressFromChecks(s.surface, s.r.checks);
    Object.assign(s.r, { final: v, suggested: sug?.rating ?? null, reason: (sug && v !== sug.rating) || s.surface === "gravel" ? reason : "", rater: S.project.rater, date: today(), imported: s.r.imported && !sug });
    s.distress = dist; s.notes = $("#segNotes").value.trim(); s.nr = false; delete s.auto;
    persist(); toast(`Saved ${s.road || "segment"} as ${v}`);
    if (next) { const i = S.segments.indexOf(s); const n = S.segments.slice(i + 1).find(x => !x.r?.final && !x.nr) || S.segments.find(x => !x.r?.final && !x.nr); if (n) ui.sel = n.id; else toast("Every street is rated. Tap Next: Check coverage at the bottom when you're ready.", 4500); }
    rRate(); if (next) { const c = $("#tab-rate .rate-layout"); if (c && window.innerWidth < 1100) c.scrollIntoView({ block: "start" }); }
  };
  $("#bSaveNext").onclick = () => save(true); $("#rbSave").onclick = () => save(true); $("#bSaveOnly").onclick = () => save(false);
  $("#bNR").onclick = () => { s.nr = !s.nr; s.distress = $("#segDist").value.trim(); s.notes = $("#segNotes").value.trim(); persist(); rRate(); toast(s.nr ? "Marked N/R for a re-shoot" : "N/R cleared"); };
  const keep = () => { const y = window.scrollY; rRate(); window.scrollTo(0, y); };
  bindLibrary(el, keep);
  if (vf) { mountPlayer($("#vidSlot"), s, "rate"); bindPlayer(el, s, keep); }
  if ($("#bAutoOk")) $("#bAutoOk").onclick = () => { delete s.auto; persist(); toast("Street confirmed"); keep(); };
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
// Year over year: how each street changed since the last survey.
function changeHTML() {
  const c = changeSummary(); if (!c) return "";
  const cls = { Improved: "chg-up", Declined: "chg-dn", Unchanged: "chg-eq" }, m = c.miles.Improved + c.miles.Declined + c.miles.Unchanged > 0;
  return `<div class="card chg-card"><h3>Change since ${esc(chgLabel(c.season))}</h3>
    <div class="statrow"><div><b class="chg-up">${c.Improved}</b><span>improved${m ? `, ${mi(c.miles.Improved)} mi` : ""}</span></div><div><b class="chg-dn">${c.Declined}</b><span>declined${m ? `, ${mi(c.miles.Declined)} mi` : ""}</span></div><div><b>${c.Unchanged}</b><span>unchanged${m ? `, ${mi(c.miles.Unchanged)} mi` : ""}</span></div></div>
    ${c.pending ? `<p class="small muted" style="margin:0 0 8px">${plural(c.pending, "street")} with a previous rating ${c.pending === 1 ? "is" : "are"} not rated yet this time.</p>` : ""}
    ${c.rows.length ? `<details class="fold-in"><summary>Street by street</summary><div class="tscroll"><table><thead><tr><th class="chg-lim">ID</th><th>Street</th><th class="chg-lim">Limits</th><th class="num">Before</th><th class="num">Now</th><th>Change</th></tr></thead><tbody>
      ${c.rows.map(r => `<tr><td class="small nw chg-lim">${esc(r.s.code)}</td><td><b>${esc(r.s.road)}</b><span class="chg-sub small muted">${esc(r.s.code)} · ${esc(segLimits(r.s))}</span></td><td class="small chg-lim">${esc(segLimits(r.s))}</td><td class="num">${r.from}</td><td class="num">${r.to}</td><td class="${cls[r.k]}">${r.k}</td></tr>`).join("")}
    </tbody></table></div></details>` : ""}</div>`;
}
function rResults() {
  const el = $("#revBody"), list = rated();
  if (!el || !list.length) return;
  const st = stats(list), m = st.m, nr = S.segments.filter(s => s.nr).length, withNotes = S.segments.filter(s => s.notes && !/^break set at audio/i.test(s.notes)).length;
  const byR = RATINGS.map(r => ({ r, v: list.filter(s => s.r.final === r).reduce((a, s) => a + w(s, m), 0) }));
  const maxV = Math.max(...byR.map(b => b.v), 0.01), pct = x => st.tw ? Math.round(x / st.tw * 100) : 0;
  const wins = windows().map(x => ({ ...x, n: list.filter(s => s.r.final >= x.lo && s.r.final <= x.hi).length, miles: list.filter(s => s.r.final >= x.lo && s.r.final <= x.hi).reduce((a, s) => a + (+s.miles || 0), 0) }));
  const sorted = [...list].sort((a, b) => ui.sort === "rating" ? a.r.final - b.r.final || b.importance - a.importance : ui.sort === "road" ? a.road.localeCompare(b.road) : ui.sort === "id" ? String(a.code).localeCompare(String(b.code)) : T(b.r.final).cost * b.miles - T(a.r.final).cost * a.miles);
  const overrides = list.filter(s => s.r.reason && s.surface !== "gravel"), noCk = list.filter(s => s.surface !== "gravel" && !Object.keys(s.r.checks || {}).length).length;
  el.innerHTML = `
  <div class="row"><div><h3 class="sec-h">Condition summary${S.project.municipality ? ": " + esc(S.project.municipality) : ""}</h3><p class="lead" style="margin-bottom:14px">${list.length} of ${S.segments.length} streets rated${st.miles ? `, ${mi(st.miles)} miles` : ""}. ${m ? "Shares are weighted by length." : "Shares count streets, because not every street has a length."}</p></div><span class="spacer"></span>
    <button type="button" class="btn sec" data-go="deliver">Download the report</button></div>
  ${noticeHTML()}
  <div class="kpis">
    <div class="card kpi"><div class="l">Average rating</div><div class="v">${st.avg.toFixed(1)}</div><div class="small muted">${m ? "weighted by miles" : "across rated segments"}</div></div>
    <div class="card kpi"><div class="l">Good (4 to 5)</div><div class="v" style="color:var(--good)">${pct(st.good)}%</div><div class="small muted">${unitTxt(st.good, m)}</div></div>
    <div class="card kpi"><div class="l">Poor (1 to 2)</div><div class="v" style="color:var(--poor)">${pct(st.poor)}%</div><div class="small muted">${unitTxt(st.poor, m)}</div></div>
    ${m ? `<div class="card kpi"><div class="l">Cost to fix everything now</div><div class="v">${money(st.need)}</div><div class="small muted">at the prices in Costs and treatments</div></div>`
        : `<div class="card kpi"><div class="l">Open items</div><div class="v">${withNotes}</div><div class="small muted">segments with notes${nr ? `, ${nr} to re-shoot` : ""}</div></div>`}
  </div>
  ${changeHTML()}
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
      <select id="sortSel" class="sel" aria-label="Sort the inventory">${[["rating", "Worst first"], ["id", "ID"], ["road", "Street"], ...(m ? [["cost", "Highest cost"]] : [])].map(([k, l]) => `<option value="${k}" ${ui.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>ID</th><th>Rating</th><th>Street</th><th>Segment / limits</th><th>Condition</th><th>Observed distress</th><th>Treatment</th><th>CIP window</th>${m ? `<th class="num">Miles</th><th class="num">Est. cost</th>` : ""}<th>Notes</th></tr></thead><tbody>
    ${sorted.map(s => `<tr><td class="small nw">${esc(s.code)}</td><td>${chip(s.r.final)}</td><td><b>${esc(s.road)}</b></td><td class="small">${esc(segLimits(s))}</td><td class="small">${esc(T(s.r.final).cond)}</td><td class="small">${esc(s.distress)}</td><td class="small">${esc(T(s.r.final).t)}</td><td class="small">${esc(T(s.r.final).window)}</td>${m ? `<td class="num">${mi(s.miles)}</td><td class="num">${money(T(s.r.final).cost * s.miles)}</td>` : ""}<td class="small">${s.r.reason ? `<span class="tag warn">Changed from ${s.r.suggested}</span> ${esc(s.r.reason)} ` : ""}${esc(s.notes)}</td></tr>`).join("")}
    </tbody></table></div>
  </div>`;
  $("#sortSel").onchange = e => { ui.sort = e.target.value; rResults(); };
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
  const el = $("#revBody"), P = S.plan;
  if (!el || !rated().length) return;
  const m = byMiles();
  let budget = "";
  if (!m) {
    const missing = rated().filter(s => !(+s.miles > 0)).length;
    budget = `<div class="card note" style="margin-top:18px"><b>Budget plan needs segment lengths.</b> ${missing} rated segment${missing > 1 ? "s don't" : " doesn't"} have a length yet. Add the length in miles in the street list or the Excel inventory, and a year-by-year plan built from your annual budget shows up here.<div style="margin-top:10px"><button type="button" class="btn" data-go="inventory">Add lengths in the street list</button></div></div>`;
  } else {
    const plan = runPlan(true), none = runPlan(false), st = stats(rated());
    budget = `
  <div class="row" style="margin-top:26px"><div><h3 class="sec-h">Budget-based paving plan</h3><p class="lead">A first-draft schedule from the ratings and the budget. Part of each year's money goes to low-cost preservation on roads rated 3 to 4, so they don't slide into the 2s. The rest goes to rehabilitation on priority routes and the worst roads. Use it as a starting point for the road crew and engineer to review.</p></div><span class="spacer"></span><button class="btn sec" id="bPlanCSV">Download plan CSV</button></div>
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
  el.innerHTML = `<h3 class="sec-h">Work by priority window</h3>
  <p class="lead">Every rated street falls into a CIP (capital improvement plan) priority window based on its rating, the same way the Excel inventory assigns them. Change the windows, treatments and costs under <b>Costs and treatments</b> at the bottom.</p>
  <div class="stack">${windowsHTML()}</div>${budget}
  <details class="card fold" id="costFold" style="margin-top:18px" ${ui.costsOpen ? "open" : ""}><summary><h3>Costs and treatments</h3><span class="small muted">The rating scale, treatment, plan years and cost per mile</span></summary>${costsHTML()}</details>`;
  $("#costFold").ontoggle = e => { ui.costsOpen = e.target.open; };
  bindCosts($("#costFold"), () => { const y = window.scrollY; rPlan(); window.scrollTo(0, y); });
  $$("[data-p]", el).forEach(i => i.onchange = e => { S.plan[e.target.dataset.p] = +e.target.value; persist(); const y = window.scrollY; rPlan(); window.scrollTo(0, y); });
  if ($("#bPlanCSV")) $("#bPlanCSV").onclick = () => { download(`${fileSafe(S.project.municipality)}_paving_plan.csv`, planCSV(), "text/csv"); toast("Plan CSV downloaded"); };
}

/* ---------- field notes: open questions and video checklist ---------- */
function rField() {
  const el = $("#tab-field"), Q = S.questions, F = S.filming;
  const all = F.flatMap(g => g.items), done = all.filter(i => i.done).length;
  el.innerHTML = `${toolHead("field")}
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
  $$("[data-delq]", el).forEach(b => b.onclick = () => confirmBox("Delete this question?", () => { Q.splice(+b.dataset.delq, 1); persist(); rField(); }, { okText: "Delete", danger: true }));
  $("#bAddG").onclick = () => { F.push({ name: "New group", items: [{ done: false, street: "", area: "", date: "", notes: "" }] }); persist(); rField(); };
  $$(".gname", el).forEach(i => { i.onclick = e => e.preventDefault(); i.onkeydown = e => { if (e.key === " ") e.stopPropagation(); }; i.onchange = e => { F[+e.target.dataset.g].name = e.target.value; persist(); }; });
  $$("tr[data-g] [data-fk]", el).forEach(i => i.onchange = e => {
    const tr = e.target.closest("tr"), it = F[+tr.dataset.g].items[+tr.dataset.i], k = e.target.dataset.fk;
    it[k] = k === "done" ? e.target.checked : e.target.value;
    if (k === "done" && it.done && !it.date) it.date = today();
    persist(); if (k === "done") rField();
  });
  $$("[data-addf]", el).forEach(b => b.onclick = () => { F[+b.dataset.addf].items.push({ done: false, street: "", area: "", date: "", notes: "" }); persist(); rField(); });
  $$("[data-delf]", el).forEach(b => b.onclick = () => confirmBox("Delete this road from the checklist?", () => { const [g, i] = b.dataset.delf.split(":").map(Number); F[g].items.splice(i, 1); persist(); rField(); }, { okText: "Delete", danger: true }));
  $$("[data-delg]", el).forEach(b => b.onclick = () => confirmBox("Delete this group and its roads?", () => { F.splice(+b.dataset.delg, 1); persist(); rField(); }, { okText: "Delete", danger: true }));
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
  el.innerHTML = `${toolHead("check")}
  <p class="lead">A quick test that you, or a second rater, score roads the same way every time. The tool picks about 10% of the rated segments at random (at least 3). You re-rate them blind and it compares the scores. Most programs aim for at least 90% of re-ratings within one point.</p>
  <div class="card"><div class="row"><label class="f" style="margin:0;min-width:240px">Who is re-rating?<input id="chkRater" value="${esc(ui.checkRater ?? S.project.rater)}" placeholder="Second rater's name"></label><button class="btn" id="bStartChk" ${list.length >= 3 ? "" : "disabled"}>Start a check</button><span class="muted small">${list.length >= 3 ? `${Math.max(3, Math.ceil(list.length * 0.1))} segments will be picked from ${list.length} rated` : "Rate at least 3 paved streets first"}</span>${list.length >= 3 ? "" : `<button type="button" class="btn sec" data-go="rate">Go to step 4: Rate streets</button>`}</div></div>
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
  $("#tab-rules").innerHTML = `${toolHead("rules")}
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
  const BR = brandOf(), K = BR.web2;
  const list = rated(), st = stats(list), m = st.m, pct = x => st.tw ? Math.round(x / st.tw * 100) : 0;
  const c = r => `<span style="display:inline-block;min-width:24px;text-align:center;padding:2px 6px;border-radius:4px;color:${RATING_TEXT(r)};font-weight:900;background:${RATING_COLORS[r]}">${r}</span>`;
  const wins = windows().map(x => ({ ...x, segs: list.filter(s => s.r.final >= x.lo && s.r.final <= x.hi) })).filter(x => x.segs.length);
  const nr = S.segments.filter(s => s.nr);
  const plan = m ? runPlan(true) : null;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Road Condition Report: ${esc(S.project.municipality)}</title>
  <style>body{font-family:Lato,Arial,sans-serif;color:#1B2733;max-width:1000px;margin:30px auto;padding:0 24px;font-size:13px}h1{color:${K.dark};margin:0}h2{color:${K.dark};border-bottom:3px solid ${K.rule};padding-bottom:4px;margin-top:30px}table{width:100%;border-collapse:collapse}th,td{padding:5px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}th{background:${K.head};color:#fff;font-size:11px;text-transform:uppercase}.k{display:inline-block;margin-right:28px}.k b{font-size:24px;color:${K.dark};display:block}.num{text-align:right}@media print{body{margin:0}h2{break-after:avoid}}</style></head><body>
  <div style="color:${K.rule};font-weight:700;font-size:12px;letter-spacing:1px">${esc(BR.kicker)}</div>
  <h1>Road Condition Inventory and Ratings: ${esc(S.project.municipality || "Municipality")}</h1>
  <p>${esc(S.project.season)}${S.project.rater ? ` · Rated by ${esc(S.project.rater)}` : ""} · ${list.length} segments rated${st.miles ? `, ${mi(st.miles)} miles` : ""}${nr.length ? ` · ${nr.length} to re-shoot` : ""} · Prepared ${today()}</p>
  ${S.project.notice ? `<p style="border-left:4px solid ${K.accent};background:${K.soft};padding:8px 12px"><b>${esc(S.project.notice)}</b>${S.project.credit ? `<br><span style="font-size:11px">${esc(S.project.credit)}</span>` : ""}</p>` : S.project.credit ? `<p style="font-size:11px">${esc(S.project.credit)}</p>` : ""}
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
  ${(() => { const cv = covSummary(); return cv ? `<h2>Survey coverage</h2><p>${esc(covMethodText(cv))}</p>
  ${cv.missed.length ? `<table><tr><th>Street not driven</th><th>Route</th><th>Type</th><th>Liquid Fuels</th><th>Source</th><th class="num">Miles not driven</th><th class="num">Street miles</th></tr>${covMissedRows(cv).map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td><td class="num">${mi(r[5])}</td><td class="num">${mi(r[6])}</td></tr>`).join("")}</table>` : `<p>Every one of the ${esc(cv.filterName)} in the municipality has been driven.</p>`}
  ${cv.confirm ? `<h3>Roads to confirm</h3>${cv.confirm.length ? `<p>These roads are in one source but not the other. Check them on the ground or with the road superintendent.</p><table><tr><th>Road</th><th>Route</th><th>Type</th><th>Why it is listed</th><th class="num">Miles</th></tr>${covConfirmRows(cv).map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td class="num">${mi(r[4])}</td></tr>`).join("")}</table>` : "<p>PennDOT records and OpenStreetMap agree on every road in the municipality.</p>"}` : ""}
  <p style="font-size:11px;color:#555">${esc(cv.attribution)}.</p>` : ""; })()}
  ${plan ? `<h2>Draft ${plan.length}-year paving plan</h2><p>Annual budget ${money(S.plan.budget)}, ${S.plan.preserveShare}% set aside for preservation, ${S.plan.escalation}% annual cost escalation.</p>
  ${plan.map(y => `<h3>${y.year}: ${money(y.spend)}</h3><table><tr><th>Street</th><th>Limits</th><th class="num">Miles</th><th>Treatment</th><th class="num">Est. cost</th></tr>${y.work.map(w => `<tr><td>${esc(w.x.s.road)}</td><td>${esc(segLimits(w.x.s))}</td><td class="num">${mi(w.x.s.miles)}</td><td>${esc(w.t)}</td><td class="num">${money(w.cost)}</td></tr>`).join("") || `<tr><td colspan="5">No work fits this year's budget.</td></tr>`}</table>`).join("")}` : ""}
  <h2>Method</h2><p>Roads were rated on a 1 to 5 visual pavement condition scale. Rating criteria adapted from published visual pavement rating guidance by the University of Wisconsin-Madison Transportation Information Center and the Michigan Transportation Asset Management Council. Ratings are windshield-survey estimates from video footage, not a formal field inspection, and glare, shadows and camera angle can hide distress. Ownership of state and county routes, bridges, culverts and railroad crossings should be confirmed before work is programmed.${m ? " Costs are planning-level estimates per centerline mile and should be confirmed against current bid prices." : ""}</p>
  </body></html>`;
}

// Pick up where you left off
autoRead().then(d => {
  let tab = "welcome";
  if (d && d.S && (d.S.segments?.length || d.S.project?.municipality)) {
    try { S = sanitize(Object.assign(blank(), d.S)); dirty = !!d.dirty; AUTO.at = d.at; ui.sel = null;
      tab = d.tab && d.tab !== "welcome" && document.getElementById("tab-" + d.tab) ? d.tab : resumeStep(); if (d.sub) ui.sub = d.sub;
      toast(`Picked up where you left off: ${S.project.municipality || "your project"}, autosaved ${new Date(d.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`, 5000); } catch (e) { S = blank(); tab = "welcome"; }
  }
  go(tab); renderMeta(); projShare(); setTimeout(phoneAutoCheck, 400);
});

/* Home screen install and offline use */
// Service worker and update check live in update.js
