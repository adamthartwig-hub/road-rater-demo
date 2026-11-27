/* Road Rater: signs and stormwater inlets. Tags come from the phone capture page (drive files) or are added
   from the video on the Rate tab. Each tag keeps its GPS position, video time, condition and an optional photo. */
const AST = { type: "all", cond: "all", q: "", watch: null, focus: null };

function sanitizeAsset(a) {
  const n = v => { if (v == null || v === "") return null; v = Number(v); return Number.isFinite(v) ? v : null; }, str = v => (v == null ? "" : String(v));
  const type = ASSET_TYPES[a.type] ? a.type : "sign";
  const lat = n(a.lat), lon = n(a.lon);
  return { id: str(a.id || uid()).replace(/[^a-z0-9]/gi, "") || uid(), code: str(a.code), type, kind: str(a.kind), cond: str(a.cond), side: ASSET_SIDES.includes(a.side) ? a.side : "",
    lat: lat != null && Math.abs(lat) <= 90 ? Math.round(lat * 1e6) / 1e6 : null, lon: lon != null && Math.abs(lon) <= 180 ? Math.round(lon * 1e6) / 1e6 : null,
    road: str(a.road), video: str(a.video), t: n(a.t) != null ? Math.max(0, Math.round(n(a.t) * 10) / 10) : null, note: str(a.note), date: str(a.date), src: a.src === "walk" ? "walk" : "",
    acc: n(a.acc) != null && n(a.acc) > 0 ? Math.round(n(a.acc)) : null, n: n(a.n) != null && n(a.n) > 0 ? Math.round(n(a.n)) : null,
    photo: /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(a.photo || "") ? a.photo : "" };
}
function nextAssetCode(type) {
  const p = ASSET_TYPES[type].prefix, n = (S.assets || []).filter(a => a.type === type).map(a => parseInt(String(a.code).replace(/\D/g, ""), 10)).filter(Number.isFinite);
  return `${p}-${String((n.length ? Math.max(...n) : 0) + 1).padStart(3, "0")}`;
}
function addAsset(a) { S.assets = S.assets || []; const x = sanitizeAsset(a); x.code = x.code || nextAssetCode(x.type); x.date = x.date || today(); S.assets.push(x); return x; }
function importDriveAssets(raw, d) {
  let n = 0;
  for (const a of Array.isArray(raw.assets) ? raw.assets : []) {
    if (!ASSET_TYPES[a.type]) continue;
    if (raw.walk) {
      if ((S.assets || []).some(x => x.type === a.type && x.lat === Math.round(+a.lat * 1e6) / 1e6 && x.lon === Math.round(+a.lon * 1e6) / 1e6)) continue;
      addAsset({ ...a, video: "", t: null, src: "walk", date: (a.at || d.started || "").slice(0, 10) }); n++; continue;
    }
    if ((S.assets || []).some(x => normName(x.video) === normName(d.video) && x.type === a.type && Math.abs((x.t ?? -9) - (+a.t || 0)) < 0.2)) continue;
    addAsset({ ...a, video: d.video, date: (d.started || "").slice(0, 10) }); n++;
  }
  return n;
}
function assetLabel(a) { return `${a.kind || ASSET_TYPES[a.type].label}${a.type === "sign" && a.kind && !/sign/i.test(a.kind) ? " sign" : ""}`; }
function assetIcon(a) {
  const bad = !ASSET_GOOD(a.cond);
  return L.divIcon({ className: "", html: `<span class="amk ${a.type}${bad ? " bad" : ""}"></span>`, iconSize: [18, 18], iconAnchor: [9, 9], popupAnchor: [0, -8] });
}
function assetPopup(a) {
  return `<div class="pop"><div class="small muted">${esc(a.code)} · ${esc(ASSET_TYPES[a.type].label)}</div><b>${esc(assetLabel(a))}</b>
    <div class="small">${a.cond ? `<span class="${ASSET_GOOD(a.cond) ? "" : "badtxt"}">${esc(a.cond)}</span>` : "Condition not noted"}${a.side ? ` · ${esc(a.side)} side` : ""}${a.road ? ` · ${esc(a.road)}` : ""}</div>
    ${a.photo ? `<img src="${a.photo}" alt="" style="width:220px;border-radius:6px;margin-top:6px">` : ""}
    ${a.note ? `<div class="small" style="margin-top:4px">${esc(a.note)}</div>` : ""}
    ${a.video ? `<div class="small muted">${esc(a.video)} at ${fmtClipTime(a.t || 0)}</div>` : ""}${a.src === "walk" ? `<div class="small muted">Tagged on foot${a.acc ? `, GPS ±${a.acc} m` : ""}${a.n ? ` from ${a.n} readings` : ""}</div>` : ""}
    <button class="btn sm" data-goasset="${a.id}">Open in the list</button></div>`;
}

/* ---------- tag from the video on the Rate tab ---------- */
function tagFromVideo(s) {
  const v = VID.el; if (!v || !v.src) return toast("Load the video first");
  v.pause();
  const t = round1(v.currentTime), d = driveFor(s), p = d ? posAt(d, t) : null;
  let photo = "";
  try { if (v.videoWidth) { const W = Math.min(640, v.videoWidth), cv = document.createElement("canvas"); cv.width = W; cv.height = Math.round(v.videoHeight * W / v.videoWidth); cv.getContext("2d").drawImage(v, 0, 0, cv.width, cv.height); photo = cv.toDataURL("image/jpeg", 0.7); } } catch {}
  assetModal({ type: "sign", kind: "", cond: "", side: "Right", road: s.road, video: videoFor(s)?.name || s.video, t, lat: p ? p[1] : null, lon: p ? p[2] : null, photo }, a => {
    const x = addAsset(a); persist(); toast(`${x.code} ${assetLabel(x)} tagged at ${fmtClipTime(t)}${x.lat == null ? ". No GPS for this video, so it won't show on the map" : ""}`);
    const y = window.scrollY; rRate(); window.scrollTo(0, y);
  });
}
function assetModal(a, ok) {
  const bg = document.createElement("div"); bg.className = "modal-bg";
  const draw = () => {
    const def = ASSET_TYPES[a.type], chips = (k, list) => list.map(x => `<button type="button" class="chipb ${a[k] === x ? "on" : ""}" data-k="${k}" data-v="${esc(x)}">${esc(x)}</button>`).join("");
    bg.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" aria-label="Tag a sign or inlet">
      <div class="row"><h3 style="margin:0">Tag at ${fmtClipTime(a.t || 0)}</h3><span class="spacer"></span><span class="small muted">${a.lat != null ? `GPS ${a.lat.toFixed(5)}, ${a.lon.toFixed(5)}` : "No GPS for this video"}</span></div>
      ${a.photo ? `<img src="${a.photo}" alt="Frame being tagged" class="tagimg">` : ""}
      <div class="seg3" style="display:flex;margin:10px 0">${Object.entries(ASSET_TYPES).map(([k, d]) => `<button type="button" style="flex:1" class="${a.type === k ? "on" : ""}" data-ty="${k}">${d.label}</button>`).join("")}</div>
      <div class="small muted b">Type</div><div class="chipset">${chips("kind", def.kinds)}</div>
      <div class="small muted b">Condition</div><div class="chipset">${chips("cond", def.conds)}</div>
      <div class="small muted b">Side of the road</div><div class="chipset">${chips("side", ASSET_SIDES)}</div>
      <label class="f" style="margin-top:8px">Note<input id="aNote" value="${esc(a.note || "")}" placeholder="Optional"></label>
      <label class="small"><input type="checkbox" id="aPhoto" ${a.photo ? "checked" : ""} ${a.photo ? "" : "disabled"}> Keep this frame as the photo</label>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn sec" data-x>Cancel</button><button class="btn" data-ok>Save tag</button></div></div>`;
    $$("[data-ty]", bg).forEach(b => b.onclick = () => { a.note = $("#aNote", bg).value; a.type = b.dataset.ty; a.kind = ""; a.cond = ""; draw(); });
    $$("[data-k]", bg).forEach(b => b.onclick = () => { a.note = $("#aNote", bg).value; a[b.dataset.k] = a[b.dataset.k] === b.dataset.v ? "" : b.dataset.v; draw(); });
    $("[data-x]", bg).onclick = () => bg.remove();
    $("[data-ok]", bg).onclick = () => { if (!a.kind) return toast("Pick the type first"); a.note = $("#aNote", bg).value.trim(); if (!$("#aPhoto", bg).checked) a.photo = ""; bg.remove(); ok(a); };
  };
  draw(); document.body.appendChild(bg);
}

/* ---------- Signs and inlets tab ---------- */
function rAssets() {
  const el = $("#tab-assets"), A = S.assets || [];
  const shown = A.filter(a => (AST.type === "all" || a.type === AST.type) && (AST.cond === "all" || (AST.cond === "bad" ? !ASSET_GOOD(a.cond) : ASSET_GOOD(a.cond)))
    && `${a.code} ${a.kind} ${a.road} ${a.note} ${a.cond}`.toLowerCase().includes(AST.q.toLowerCase()));
  const cnt = (ty, bad) => A.filter(a => a.type === ty && (!bad || !ASSET_GOOD(a.cond))).length;
  const w = AST.watch && A.find(a => a.id === AST.watch);
  const wv = w && videoFor({ video: w.video });
  el.innerHTML = `${typeof toolHead === "function" ? toolHead("assets").replace(/<h2>[^<]*<\/h2>/, "") : ""}
  <div class="row" style="align-items:flex-end"><div><h2 style="margin-bottom:4px">Signs and stormwater inlets</h2>
    <p class="lead" style="margin:0">Tag them with the <b>Tag</b> button on the phone capture page while you drive, or with <b>Tag sign or inlet</b> under the video in step 3, Rate streets. Each one keeps its GPS position, video time and condition.</p></div>
    <span class="spacer"></span><div class="row"><button class="btn sec" id="aCSV">Download CSV</button><button class="btn sec" id="aGeo">Download GeoJSON for GIS</button></div></div>
  <div class="kpis" style="margin-top:14px">
    <div class="card kpi"><div class="v">${cnt("sign")}</div><div class="l">Signs</div></div>
    <div class="card kpi"><div class="v ${cnt("sign", 1) ? "badtxt" : ""}">${cnt("sign", 1)}</div><div class="l">Signs needing attention</div></div>
    <div class="card kpi"><div class="v">${cnt("inlet")}</div><div class="l">Stormwater inlets</div></div>
    <div class="card kpi"><div class="v ${cnt("inlet", 1) ? "badtxt" : ""}">${cnt("inlet", 1)}</div><div class="l">Inlets needing attention</div></div>
  </div>
  ${w ? `<div class="card" style="margin-top:16px"><div class="row"><h3 style="margin:0">${esc(w.code)} ${esc(assetLabel(w))}</h3><span class="small muted">${esc(w.video)} at ${fmtClipTime(w.t || 0)}</span><span class="spacer"></span><button class="btn sec sm" id="aWatchX">Close video</button></div>
    ${wv ? `<div class="video-box" style="margin-top:10px"><div id="aVidSlot"></div>${playerControls(false)}<div class="vctl"><button class="btn teal sm" id="aSnap">Use this frame as the photo</button></div></div>` : `<div class="drop" style="margin-top:10px">Load <b>${esc(w.video)}</b> to watch this spot. ${libraryHTML([])}</div>`}</div>` : ""}
  <div class="card" style="margin-top:16px">
    <div class="row">
      <div class="seg3" style="display:flex">${[["all", "All"], ["sign", "Signs"], ["inlet", "Inlets"]].map(([k, l]) => `<button class="${AST.type === k ? "on" : ""}" data-aty="${k}">${l}</button>`).join("")}</div>
      <div class="seg3" style="display:flex">${[["all", "Any condition"], ["bad", "Needs attention"], ["good", "Good"]].map(([k, l]) => `<button class="${AST.cond === k ? "on" : ""}" data-acond="${k}">${l}</button>`).join("")}</div>
      <input id="aSearch" class="sel" style="min-width:220px" placeholder="Search street, type or note" value="${esc(AST.q)}">
      <span class="spacer"></span><span class="small muted">${shown.length} of ${A.length}</span>
    </div>
    <div class="tablewrap" style="margin-top:12px">${A.length ? `<table class="edit assets"><thead><tr><th>ID</th><th>Photo</th><th>Type</th><th>Condition</th><th>Street</th><th>Side</th><th>Location</th><th>Video</th><th>Note</th><th></th></tr></thead><tbody>
      ${shown.map(a => { const def = ASSET_TYPES[a.type]; return `<tr data-aid="${a.id}" class="${AST.focus === a.id ? "focus" : ""}">
        <td class="nw"><b>${esc(a.code)}</b><div class="small muted">${a.type === "sign" ? "Sign" : "Inlet"}</div></td>
        <td>${a.photo ? `<img class="athumb" src="${a.photo}" alt="">` : `<span class="small muted">None</span>`}</td>
        <td><select data-ak="kind">${[...new Set([a.kind, ...def.kinds])].filter(Boolean).map(k => `<option ${a.kind === k ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></td>
        <td><select data-ak="cond" class="${ASSET_GOOD(a.cond) ? "" : "badsel"}"><option value="">Not noted</option>${[...new Set([...def.conds, a.cond])].filter(Boolean).map(k => `<option ${a.cond === k ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></td>
        <td style="min-width:130px"><input data-ak="road" value="${esc(a.road)}"></td>
        <td><select data-ak="side"><option value=""></option>${ASSET_SIDES.map(k => `<option ${a.side === k ? "selected" : ""}>${k}</option>`).join("")}</select></td>
        <td class="nw small">${a.lat != null ? `<button class="linkbtn" data-amap="${a.id}">Show on map</button><br><a href="https://www.google.com/maps?q=${a.lat},${a.lon}" target="_blank" rel="noopener">${a.lat.toFixed(5)}, ${a.lon.toFixed(5)}</a>${a.acc ? `<div class="muted">±${a.acc} m${a.src === "walk" ? " on foot" : ""}</div>` : ""}` : `<span class="muted">No GPS</span>`}</td>
        <td class="nw small">${a.video ? `<button class="linkbtn" data-awatch="${a.id}">Watch ${fmtClipTime(a.t || 0)}</button>` : `<span class="muted">${a.src === "walk" ? "Walk" : "None"}</span>`}</td>
        <td style="min-width:170px"><input data-ak="note" value="${esc(a.note)}"></td>
        <td><button class="btn danger sm" data-adel="${a.id}" aria-label="Delete ${esc(a.code)}">Delete</button></td></tr>`; }).join("") || `<tr><td colspan="10" class="empty">No tags match these filters.</td></tr>`}
      </tbody></table>` : `<div class="empty">No signs or inlets yet. Tag them while you drive with the phone capture page, or from the video in step 3, Rate streets.</div>`}</div>
  </div>`;
  const rr = () => { const y = window.scrollY; rAssets(); window.scrollTo(0, y); };
  $$("[data-aty]", el).forEach(b => b.onclick = () => { AST.type = b.dataset.aty; rr(); });
  $$("[data-acond]", el).forEach(b => b.onclick = () => { AST.cond = b.dataset.acond; rr(); });
  $("#aSearch").oninput = e => { AST.q = e.target.value; rr(); const i = $("#aSearch"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); };
  $$("tr[data-aid] [data-ak]", el).forEach(i => i.onchange = e => { const a = A.find(x => x.id === e.target.closest("tr").dataset.aid); a[e.target.dataset.ak] = e.target.value; persist(); if (e.target.dataset.ak === "cond") rr(); });
  $$("[data-adel]", el).forEach(b => b.onclick = () => confirmBox("Delete this tag?", () => { S.assets = A.filter(a => a.id !== b.dataset.adel); if (AST.watch === b.dataset.adel) AST.watch = null; persist(); rr(); }));
  $$("[data-amap]", el).forEach(b => b.onclick = () => { MAP.focus = b.dataset.amap; go("map"); });
  $$("[data-awatch]", el).forEach(b => b.onclick = () => { AST.watch = b.dataset.awatch; rAssets(); window.scrollTo(0, 0); });
  $("#aCSV").onclick = () => { if (!A.length) return toast("No tags to export yet"); download(`${fileSafe(S.project.municipality)}_signs_and_inlets.csv`, toCSV([["ID", "Category", "Type", "Condition", "Street", "Side", "Latitude", "Longitude", "GPS accuracy (m)", "Source video", "Video time", "Date", "Note"], ...A.map(a => [a.code, ASSET_TYPES[a.type].label, a.kind, a.cond, a.road, a.side, a.lat ?? "", a.lon ?? "", a.acc ?? "", a.video || (a.src === "walk" ? "Walk" : ""), a.t != null ? fmtClipTime(a.t) : "", a.date, a.note])]), "text/csv"); };
  $("#aGeo").onclick = () => { const g = A.filter(a => a.lat != null); if (!g.length) return toast("No tags with GPS to export yet"); download(`${fileSafe(S.project.municipality)}_signs_and_inlets.geojson`, JSON.stringify({ type: "FeatureCollection", features: g.map(a => ({ type: "Feature", geometry: { type: "Point", coordinates: [a.lon, a.lat] }, properties: { id: a.code, category: ASSET_TYPES[a.type].label, type: a.kind, condition: a.cond, street: a.road, side: a.side, gps_accuracy_m: a.acc, source: a.src === "walk" ? "walk" : a.video ? "video" : "", video: a.video, video_time: a.t != null ? fmtClipTime(a.t) : "", date: a.date, note: a.note } })) }, null, 1), "application/geo+json"); };
  if ($("#aWatchX")) $("#aWatchX").onclick = () => { AST.watch = null; if (VID.el) VID.el.pause(); rr(); };
  if (w && wv) {
    const pseudo = { id: "a" + w.id, video: w.video, cs: Math.max(0, (w.t || 0) - 4), ce: (w.t || 0) + 4 };
    mountPlayer($("#aVidSlot"), pseudo, "asset"); bindPlayer(el, null, rr);
    $("#aSnap").onclick = () => { const v = VID.el; if (!v?.videoWidth) return; const W = Math.min(640, v.videoWidth), cv = document.createElement("canvas"); cv.width = W; cv.height = Math.round(v.videoHeight * W / v.videoWidth); cv.getContext("2d").drawImage(v, 0, 0, cv.width, cv.height); try { w.photo = cv.toDataURL("image/jpeg", 0.7); persist(); toast("Photo saved to " + w.code); rr(); } catch { toast("This video can't be captured"); } };
  } else if (w) bindLibrary(el, rr);
  if (AST.focus) { const r = $(`tr[data-aid="${AST.focus}"]`, el); if (r) r.scrollIntoView({ block: "center" }); AST.focus = null; }
}
