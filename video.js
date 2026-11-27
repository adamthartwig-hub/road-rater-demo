/* Road Rater: drive-video library, clip player, snapshots and keyboard shortcuts.
   Videos play from the user's computer through object URLs and are never uploaded. */
const VID = { files: new Map(), el: null, url: null, key: null, clip: null, loop: true, rate: 1, raf: 0 };
const VIDEO_EXT = /\.(mov|mp4|m4v|webm|mkv|avi)$/i;
const MAX_PHOTOS = 6;

function normName(n) { return String(n || "").toLowerCase().replace(VIDEO_EXT, "").replace(/[^a-z0-9]+/g, ""); }
function round1(t) { return Math.round(t * 10) / 10; }
function fmtClipTime(t) { t = Math.max(0, Math.floor(t)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; }

function addVideos(list) {
  let n = 0;
  for (const f of list) {
    if (!(f.type || "").startsWith("video/") && !VIDEO_EXT.test(f.name)) continue;
    const k = normName(f.name), old = VID.files.get(k);
    if (old) URL.revokeObjectURL(old.url);
    VID.files.set(k, { name: f.name, url: URL.createObjectURL(f) }); n++;
  }
  return n;
}
// Match a segment's Source Video to a loaded file: exact name first, then a close match.
function videoFor(s) {
  if (!VID.files.size) return null;
  const k = normName(s.video);
  if (k && VID.files.has(k)) return VID.files.get(k);
  if (k) { for (const [fk, f] of VID.files) if (fk.length > 5 && (fk.includes(k) || k.includes(fk))) return f; return null; }
  return VID.files.size === 1 ? [...VID.files.values()][0] : null;
}
function videoStats(segs) {
  const withName = segs.filter(s => s.video), matched = segs.filter(s => videoFor(s));
  return { loaded: VID.files.size, matched: matched.length, total: segs.length, named: withName.length };
}

// Clip for a segment. Marked times win; otherwise read the Video Time text ("0:31-0:58", "1:30-end", "Full").
function clipOf(s) {
  if (s.cs != null) return { start: s.cs, end: s.ce ?? null, marked: true };
  const v = String(s.vtime || "").trim();
  if (/^full$/i.test(v)) return { start: 0, end: null, marked: false };
  const m = v.match(/^(\d+):(\d{2})(?:\s*(?:-|–|to)\s*(?:(\d+):(\d{2})|end))?/i);
  if (m) return { start: +m[1] * 60 + +m[2], end: m[3] != null ? +m[3] * 60 + +m[4] : null, marked: false };
  if (s.r?.video != null) return { start: s.r.video, end: null, marked: false };
  return null;
}
function clipText(c, dur) {
  if (!c) return "Whole video (no clip marked)";
  const end = c.end ?? dur;
  return `Clip ${fmtClipTime(c.start)} to ${c.end != null ? fmtClipTime(c.end) : "end"}${end ? ` (${Math.max(0, Math.round(end - c.start))} s)` : ""}`;
}

function playerEl() {
  if (VID.el) return VID.el;
  const v = document.createElement("video");
  v.id = "vid"; v.controls = true; v.preload = "metadata"; v.playsInline = true;
  const tick = () => {
    const c = VID.clip;
    if (c && VID.loop && !v.paused) {
      const end = c.end ?? v.duration;
      if (end && v.currentTime >= end - 0.04) v.currentTime = c.start;
    }
    drawBar();
    VID.raf = v.paused ? 0 : requestAnimationFrame(tick);
  };
  v.addEventListener("play", () => { if (!VID.raf) VID.raf = requestAnimationFrame(tick); });
  v.addEventListener("timeupdate", () => { drawBar(); if (typeof syncMiniDot === "function") syncMiniDot(); });
  v.addEventListener("loadedmetadata", () => { if (v.duration === Infinity) { const back = v.currentTime; v.addEventListener("durationchange", function fix() { if (v.duration !== Infinity) { v.removeEventListener("durationchange", fix); v.currentTime = back; drawBar(); } }); v.currentTime = 1e7; } v.playbackRate = VID.rate; drawBar(); const t = $("#clipTxt"); if (t) t.textContent = clipText(VID.clip, v.duration); });
  VID.el = v; return v;
}
// Mount the shared player into a slot. Moving the element keeps playback going across re-renders.
function mountPlayer(slot, s, ctx) {
  const f = videoFor(s); if (!f || !slot) return false;
  const v = playerEl(), c = clipOf(s), key = ctx + ":" + s.id;
  VID.clip = c ? { start: c.start, end: c.end } : null;
  slot.appendChild(v);
  const seek = () => { v.currentTime = c ? c.start : 0; };
  if (VID.url !== f.url) { VID.url = f.url; VID.key = key; v.src = f.url; v.addEventListener("loadedmetadata", seek, { once: true }); }
  else if (VID.key !== key) { VID.key = key; if (v.readyState >= 1) seek(); else v.addEventListener("loadedmetadata", seek, { once: true }); }
  v.playbackRate = VID.rate;
  drawBar(); return true;
}
function drawBar() {
  const v = VID.el, bar = $("#clipBar"); if (!v || !bar || !v.duration) return;
  const d = v.duration, c = VID.clip, hl = $(".clipsel", bar), ph = $(".playhead", bar);
  if (c) { const e = c.end ?? d; hl.style.display = ""; hl.style.left = (c.start / d * 100) + "%"; hl.style.width = Math.max(0.5, (e - c.start) / d * 100) + "%"; } else hl.style.display = "none";
  ph.style.left = (v.currentTime / d * 100) + "%";
  const t = $("#vidClock"); if (t) t.textContent = `${fmtClipTime(v.currentTime)} / ${fmtClipTime(d)}`;
}
function playerControls(full) {
  return `<div class="clipbar" id="clipBar" title="Click to jump. The shaded band is this segment's clip."><div class="clipsel"></div><div class="playhead"></div></div>
  <div class="vctl">
    <button class="btn sec sm" data-vc="start" title="Back to the clip start (Home)">Clip start</button>
    <button class="btn sec sm" data-vc="-5" title="Back 5 seconds (Left arrow)">-5 s</button>
    <button class="btn sec sm" data-vc="-f" title="Back one frame (comma)">&lsaquo; Frame</button>
    <button class="btn sec sm" data-vc="play" title="Play or pause (Space)">Play / pause</button>
    <button class="btn sec sm" data-vc="+f" title="Forward one frame (period)">Frame &rsaquo;</button>
    <button class="btn sec sm" data-vc="+5" title="Forward 5 seconds (Right arrow)">+5 s</button>
    <select class="sel sm" id="vRate" title="Playback speed">${[0.25, 0.5, 1, 1.5, 2].map(r => `<option value="${r}" ${VID.rate === r ? "selected" : ""}>${r}x</option>`).join("")}</select>
    <label class="small nw"><input type="checkbox" id="vLoop" ${VID.loop ? "checked" : ""}> Loop clip</label>
    <span class="small muted nw" id="vidClock"></span>
  </div>
  ${full ? `<div class="vctl">
    <button class="btn sm" data-vc="mstart" title="Mark segment start ([)">Segment starts here</button>
    <button class="btn sm" data-vc="mend" title="Mark segment end (])">Segment ends here</button>
    <button class="btn teal sm" data-vc="snap" title="Save a still frame (P)">Save photo</button>
    <button class="btn sec sm" id="bTag" title="Tag a sign or stormwater inlet at this spot (T)">Tag sign or inlet</button>
    <span class="small muted" id="clipTxt"></span>
  </div>` : `<div class="small muted" id="clipTxt" style="margin-top:4px"></div>`}`;
}
function vcmd(cmd, s) {
  const v = VID.el; if (!v || !v.src) return;
  const c = VID.clip, fr = 1 / 30;
  if (cmd === "play") { if (v.paused) { const end = c ? (c.end ?? v.duration) : null; if (c && VID.loop && (v.currentTime < c.start - 0.5 || (end && v.currentTime >= end - 0.05))) v.currentTime = c.start; v.play(); } else v.pause(); }
  else if (cmd === "start") v.currentTime = c ? c.start : 0;
  else if (cmd === "-5" || cmd === "+5") v.currentTime = Math.max(0, Math.min(v.duration || 1e9, v.currentTime + (cmd === "-5" ? -5 : 5)));
  else if (cmd === "-f" || cmd === "+f") { v.pause(); v.currentTime = Math.max(0, v.currentTime + (cmd === "-f" ? -fr : fr)); }
  else if (s && cmd === "mstart") { s.cs = round1(v.currentTime); if (s.ce != null && s.ce <= s.cs) s.ce = null; syncVtime(s); persist(); toast(`Segment start set to ${fmtClipTime(s.cs)}`); return "rerender"; }
  else if (s && cmd === "mend") {
    const t = round1(v.currentTime); if (s.cs == null) { const k = clipOf(s); s.cs = k && k.start < t ? k.start : 0; }
    if (t <= s.cs) { toast("The end has to come after the start"); return; }
    s.ce = t; syncVtime(s); persist(); toast(`Segment end set to ${fmtClipTime(t)}`); return "rerender";
  }
  else if (s && cmd === "snap") return snapshot(s);
  drawBar();
}
function syncVtime(s) { s.vtime = `${fmtClipTime(s.cs)}-${s.ce != null ? fmtClipTime(s.ce) : "end"}`; if (s.r) s.r.video = Math.floor(s.cs); VID.clip = { start: s.cs, end: s.ce ?? null }; }
function snapshot(s) {
  const v = VID.el; if (!v || !v.videoWidth) { toast("Load the video and find the frame first"); return; }
  s.photos = s.photos || [];
  if (s.photos.length >= MAX_PHOTOS) { toast(`Up to ${MAX_PHOTOS} photos per segment. Remove one first.`); return; }
  const W = Math.min(960, v.videoWidth), H = Math.round(v.videoHeight * W / v.videoWidth), cv = document.createElement("canvas");
  cv.width = W; cv.height = H; cv.getContext("2d").drawImage(v, 0, 0, W, H);
  let data; try { data = cv.toDataURL("image/jpeg", 0.72); } catch (e) { toast("This video can't be captured"); return; }
  s.photos.push({ t: round1(v.currentTime), data, note: "", src: videoFor(s)?.name || s.video || "" });
  persist(); toast(`Photo saved at ${fmtClipTime(v.currentTime)}`); return "rerender";
}
function bindPlayer(root, s, rerender) {
  $$("[data-vc]", root).forEach(b => b.onclick = () => { if (vcmd(b.dataset.vc, s) === "rerender") rerender(); });
  const r = $("#vRate", root); if (r) r.onchange = e => { VID.rate = +e.target.value; if (VID.el) VID.el.playbackRate = VID.rate; };
  const l = $("#vLoop", root); if (l) l.onchange = e => { VID.loop = e.target.checked; };
  const bar = $("#clipBar", root); if (bar) bar.onclick = e => { const v = VID.el; if (!v?.duration) return; const rc = bar.getBoundingClientRect(); v.currentTime = (e.clientX - rc.left) / rc.width * v.duration; drawBar(); };
  const t = $("#clipTxt", root); if (t) t.textContent = clipText(VID.clip, VID.el?.duration);
}
function photosHTML(s) {
  if (!s.photos?.length) return "";
  return `<div class="photos">${s.photos.map((p, i) => `<figure class="ph"><img src="${p.data}" alt="Frame at ${fmtClipTime(p.t)}" data-ph-seek="${i}" title="Jump to ${fmtClipTime(p.t)}">
    <figcaption><span class="small muted">${fmtClipTime(p.t)}</span><input data-ph-note="${i}" value="${esc(p.note)}" placeholder="Caption, e.g. alligator cracking in wheel path"><button class="linkbtn danger" data-ph-del="${i}">Remove</button></figcaption></figure>`).join("")}</div>`;
}
function bindPhotos(root, s, rerender) {
  $$("[data-ph-note]", root).forEach(i => i.oninput = () => { s.photos[+i.dataset.phNote].note = i.value; persist(); });
  $$("[data-ph-del]", root).forEach(b => b.onclick = () => { s.photos.splice(+b.dataset.phDel, 1); persist(); rerender(); });
  $$("[data-ph-seek]", root).forEach(im => im.onclick = () => { const v = VID.el; if (v?.src) { v.pause(); v.currentTime = s.photos[+im.dataset.phSeek].t; } });
}
function libraryHTML(segs) {
  const st = videoStats(segs);
  return `<div class="vlib"><b>Drive videos</b> <span class="small muted">${st.loaded ? `${st.loaded} loaded · ${st.matched} of ${st.total} segments matched` : "None loaded yet. Pick the files or the whole folder, with any .drive.json files from the phone. They play here and are never uploaded."}</span>
    <span class="spacer"></span><button class="btn sec sm" id="bVids">Load videos</button><button class="btn sec sm" id="bVidDir">Load a folder</button>
    <input type="file" id="vidIn" accept="video/*,.mov,.MOV,.mp4,.m4v,.webm,.json" multiple hidden><input type="file" id="vidDirIn" webkitdirectory directory multiple hidden></div>`;
}
function bindLibrary(root, rerender) {
  const pick = async e => { const files = [...e.target.files]; e.target.value = ""; const n = addVideos(files), d = await readDriveFiles(files); if (!d) toast(n ? `${n} video${n === 1 ? "" : "s"} loaded` : "No video files found"); else if (n) setTimeout(() => toast(`${n} video${n === 1 ? "" : "s"} and ${d} drive file${d === 1 ? "" : "s"} loaded`), 50); VID.key = null; rerender(); };
  $("#bVids", root).onclick = () => $("#vidIn", root).click();
  $("#bVidDir", root).onclick = () => $("#vidDirIn", root).click();
  $("#vidIn", root).onchange = pick; $("#vidDirIn", root).onchange = pick;
}

// Keyboard shortcuts on the Rate and Consistency check tabs.
const KEYS_HELP = [["1 to 9, 0", "Set the rating (0 is 10)"], ["T", "Tag a sign or stormwater inlet"], ["Enter", "Save and go to the next segment"], ["Up / Down", "Previous or next segment"], ["Space", "Play or pause"], ["Left / Right", "Back or forward 5 seconds"], [", and .", "Step one frame"], ["Home", "Back to the clip start"], ["[ and ]", "Segment starts or ends here"], ["P", "Save a photo"], ["L", "Loop on or off"], ["N", "Mark or clear N/R"]];
document.addEventListener("keydown", e => {
  if (!["rate", "check"].includes(ui.tab) || e.ctrlKey || e.metaKey || e.altKey) return;
  const tg = e.target, tag = tg.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tg.isContentEditable || $(".modal-bg")) return;
  const k = e.key, rate = ui.tab === "rate", act = fn => { e.preventDefault(); e.stopPropagation(); fn(); };
  const click = id => { const b = $(id); if (b && !b.disabled) b.click(); };
  if (k === " ") return act(() => click('[data-vc="play"]'));
  if (k === "ArrowLeft") return act(() => click('[data-vc="-5"]'));
  if (k === "ArrowRight") return act(() => click('[data-vc="+5"]'));
  if (k === ",") return act(() => click('[data-vc="-f"]'));
  if (k === ".") return act(() => click('[data-vc="+f"]'));
  if (k === "Home") return act(() => click('[data-vc="start"]'));
  if (k === "l" || k === "L") return act(() => { const c = $("#vLoop"); if (c) { c.checked = !c.checked; c.dispatchEvent(new Event("change")); toast(c.checked ? "Loop on" : "Loop off"); } });
  if (/^[0-9]$/.test(k)) return act(() => { const sel = $(rate ? "#finalSel" : "#chkSel"); if (sel) { sel.value = k === "0" ? "10" : k; sel.dispatchEvent(new Event("change")); } });
  if (k === "Enter") return act(() => click(rate ? "#bSaveNext" : "#bNextChk"));
  if (!rate) return;
  if (k === "[") return act(() => click('[data-vc="mstart"]'));
  if (k === "]") return act(() => click('[data-vc="mend"]'));
  if (k === "p" || k === "P") return act(() => click('[data-vc="snap"]'));
  if (k === "t" || k === "T") return act(() => click("#bTag"));
  if (k === "n" || k === "N") return act(() => click("#bNR"));
  if (k === "ArrowDown" || k === "ArrowUp") return act(() => {
    const b = $$("[data-sel]"), i = b.findIndex(x => x.classList.contains("sel")), n = b[i + (k === "ArrowDown" ? 1 : -1)];
    if (n) { n.click(); const m = $(`[data-sel="${n.dataset.sel}"]`); if (m) m.scrollIntoView({ block: "nearest" }); }
  });
}, true);
