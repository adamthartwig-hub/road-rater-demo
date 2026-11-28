/* Road Rater: PDF report built in the browser (jsPDF and jspdf-autotable in vendor/, Lato embedded),
   and the client package zip (JSZip). Works offline once the app is cached. */
// Company named on the deliverables, from brands.js (the project's "Prepared by" choice).
const HMC = { get name() { return brandOf().name; }, get short() { return brandOf().short; } };
const LIBS = {};
function loadScriptOnce(src) {
  return LIBS[src] ||= new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = src; sc.onload = ok; sc.onerror = () => { delete LIBS[src]; no(new Error(src + " failed to load")); }; document.head.appendChild(sc); });
}
function bufB64(buf) { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
async function loadPDFLib() {
  await loadScriptOnce("vendor/jspdf.umd.min.js");
  await loadScriptOnce("vendor/jspdf.plugin.autotable.min.js");
  if (!LIBS.assets) LIBS.assets = Promise.all([...["Regular", "Bold", "Black"].map(w => fetch(`vendor/fonts/Lato-${w}.ttf`).then(r => { if (!r.ok) throw new Error("font"); return r.arrayBuffer(); }).then(bufB64)),
    fetch("logo.png").then(r => r.arrayBuffer()).then(b => "data:image/png;base64," + bufB64(b))]).catch(e => { delete LIBS.assets; throw e; });
  const [reg, bold, black, logo] = await LIBS.assets;
  pdfBrand(); const B = brandOf();
  return { jsPDF: window.jspdf.jsPDF, reg, bold, black, logo: B.logo.src === "logo.png" ? logo : await brandImg(B.logo.src), mark: B.mark.src === "logo.png" ? logo : await brandImg(B.mark.src), brand: B };
}
// The embedded font is a Latin subset. Anything outside it is folded to plain letters so nothing prints as a box.
const PDF_OK = /[\u0020-\u007E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u2264\u2265\u2212]/;
function pt(s) { return [...String(s ?? "").normalize("NFC")].map(c => PDF_OK.test(c) ? c : c === "\n" || c === "\t" ? " " : c.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\u0020-\u007E]/g, "")).join(""); }
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
let NAVY = hex("#0A2B50"), TEAL = hex("#4F9091"), HEAD = NAVY, ACC = TEAL, ONDARK = [185, 205, 222], SOFT = hex("#EEF5F5");
const INK = hex("#1B2733"), MUTED = hex("#56636F"), LINE = hex("#D7DEE5");
// Set the PDF colors for the project's brand. NAVY is the dark fill and title color, TEAL the rules and kicker text.
function pdfBrand() { const c = brandOf().pdf; NAVY = hex(c.dark); TEAL = hex(c.rule); HEAD = hex(c.head); ACC = hex(c.accent); ONDARK = hex(c.onDark); SOFT = hex(c.soft); }
const brandImgs = {};
function brandImg(src) { return brandImgs[src] ||= fetch(src).then(r => { if (!r.ok) throw new Error(src); return r.arrayBuffer(); }).then(b => "data:image/png;base64," + bufB64(b)).catch(e => { delete brandImgs[src]; throw e; }); }

async function reportPDFBlob() {
  const L = await loadPDFLib(), P = S.project;
  const doc = new L.jsPDF({ unit: "pt", format: "letter", orientation: "portrait", compress: true });
  doc.addFileToVFS("Lato-Regular.ttf", L.reg); doc.addFont("Lato-Regular.ttf", "Lato", "normal");
  doc.addFileToVFS("Lato-Bold.ttf", L.bold); doc.addFont("Lato-Bold.ttf", "Lato", "bold");
  doc.addFileToVFS("Lato-Black.ttf", L.black); doc.addFont("Lato-Black.ttf", "Lato", "black");
  doc.setProperties({ title: pt(`Road Condition Assessment: ${P.municipality}`), author: HMC.name, creator: "Road Rater" });
  const list = rated(), st = stats(list), m = st.m, pctOf = x => st.tw ? Math.round(x / st.tw * 100) : 0, nr = S.segments.filter(s => s.nr);
  const plan = m ? runPlan(true) : null, cov = covSummary(), muni = P.municipality || "Municipality";
  const W = () => doc.internal.pageSize.getWidth(), H = () => doc.internal.pageSize.getHeight(), MX = 50, TOP = 60, BOT = 62;
  const font = (style, size, color) => { doc.setFont("Lato", style); doc.setFontSize(size); doc.setTextColor(...(color || INK)); };
  let y = TOP;
  const need = h => { if (y + h > H() - BOT) { doc.addPage("letter", "portrait"); y = TOP; } };
  const para = (text, size = 10, color = INK, style = "normal", gap = 6) => {
    font(style, size, color); const lines = doc.splitTextToSize(pt(text), W() - MX * 2), lh = size * 1.38;
    lines.forEach(l => { need(lh); doc.text(l, MX, y + size); y += lh; }); y += gap;
  };
  const h2 = (text, newPage) => {
    if (newPage) { doc.addPage("letter", "portrait"); y = TOP; } else need(60);
    font("black", 16, NAVY); doc.text(pt(text), MX, y + 16); y += 24;
    doc.setDrawColor(...TEAL); doc.setLineWidth(2.2); doc.line(MX, y, MX + 64, y); y += 14;
  };
  const h3 = text => { need(44); font("bold", 11.5, NAVY); doc.text(pt(text), MX, y + 11); y += 18; };
  const table = (head, body, opt = {}) => {
    doc.autoTable({ startY: y, head: [head.map(pt)], body: body.map(r => r.map(c => (typeof c === "object" && c ? { ...c, content: pt(c.content) } : pt(c)))), margin: { left: MX, right: MX, top: TOP, bottom: BOT },
      styles: { font: "Lato", fontSize: 8.6, textColor: INK, cellPadding: { top: 3.6, bottom: 3.6, left: 4.5, right: 4.5 }, lineColor: LINE, lineWidth: { bottom: .5 }, valign: "top", overflow: "linebreak" },
      headStyles: { font: "Lato", fontStyle: "bold", fillColor: HEAD, textColor: 255, fontSize: 8, valign: "middle", lineWidth: 0 },
      alternateRowStyles: { fillColor: [247, 249, 250] }, rowPageBreak: "avoid", showHead: "everyPage", ...opt,
      didParseCell: d => { if (d.section === "head") { const h = opt.columnStyles?.[d.column.index]?.halign; if (h) d.cell.styles.halign = h; } if (opt.didParseCell) opt.didParseCell(d); } });
    y = doc.lastAutoTable.finalY + 16;
  };
  const ratingCell = r => ({ content: String(r), styles: { fillColor: hex(RATING_COLORS[r]), textColor: hex(RATING_TEXT(r) === "#fff" ? "#FFFFFF" : RATING_TEXT(r)), fontStyle: "bold", halign: "center" } });

  /* cover */
  const cw = W(), ch = H();
  const B = L.brand;
  doc.setFillColor(...NAVY); doc.rect(0, 0, cw, 10, "F"); doc.setFillColor(...ACC); doc.rect(0, 10, cw, 3, "F");
  if (B.wordmark) {
    // a full wordmark already has the name in it: show it at its own proportions with the tagline under it
    const lw = 236, lh = lw * B.logo.h / B.logo.w; doc.addImage(L.logo, "PNG", MX, 96, lw, lh);
    font("normal", 9.5, MUTED); doc.text(pt(B.tagline), MX, 96 + lh + 20);
  } else {
    doc.addImage(L.logo, "PNG", MX, 78, 81, 81 * B.logo.h / B.logo.w);
    font("bold", 9.5, TEAL); doc.setCharSpace(1.6); doc.text(pt(B.kicker), MX + 98, 118); doc.setCharSpace(0);
    font("normal", 9.5, MUTED); doc.text(pt(B.tagline), MX + 98, 134);
  }
  font("black", 36, NAVY); doc.text("Road Condition", MX, 280); doc.text("Assessment", MX, 322);
  doc.setDrawColor(...TEAL); doc.setLineWidth(3); doc.line(MX, 344, MX + 90, 344);
  font("bold", 21, INK); const mlines = doc.splitTextToSize(pt(muni), cw - MX * 2); mlines.forEach((l, i) => doc.text(l, MX, 380 + i * 26));
  let cy = 380 + mlines.length * 26 + 4;
  font("normal", 12, MUTED);
  [P.season || `Survey ${new Date().getFullYear()}`, `Prepared ${new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`].forEach(t => { doc.splitTextToSize(pt(t), cw - MX * 2).forEach(l => { doc.text(l, MX, cy); cy += 17; }); });
  if (P.notice) {
    cy += 16; font("bold", 10.5, INK); const nl = doc.splitTextToSize(pt(P.notice), cw - MX * 2 - 26);
    const bh = nl.length * 14 + 20; doc.setFillColor(...SOFT); doc.rect(MX, cy, cw - MX * 2, bh, "F"); doc.setFillColor(...TEAL); doc.rect(MX, cy, 4, bh, "F");
    nl.forEach((l, i) => doc.text(l, MX + 16, cy + 18 + i * 14)); cy += bh;
  }
  const by = ch - 170; doc.setFillColor(...NAVY); doc.rect(0, by, cw, 118, "F");
  if (B.pdf.stripe) { doc.setFillColor(...ACC); doc.rect(0, by, cw, 3, "F"); }
  font("normal", 10, ONDARK); doc.text("Prepared by", MX, by + 34);
  font("black", 16, [255, 255, 255]); doc.text(pt(B.name), MX, by + 56);
  let ry = by + 78;
  if (B.web) { font("normal", 10, ONDARK); doc.text(pt(B.web), MX, ry); ry += 16; }
  if (P.rater && P.rater !== B.name && P.rater !== B.short) { font("normal", 10, ONDARK); doc.text(pt(`Rated by ${P.rater}`), MX, ry); }

  /* summary */
  h2("Summary", true);
  para(`${list.length} of ${S.segments.length} segments rated${st.miles ? `, ${mi(st.miles)} miles` : ""}${nr.length ? `. ${nr.length} segment${nr.length === 1 ? "" : "s"} need${nr.length === 1 ? "s" : ""} new video before rating` : ""}. ${m ? "Shares are weighted by segment length." : "Shares count segments, because not every segment has a length."}`, 10.5, INK);
  if (P.credit) para(P.credit, 8.5, MUTED);
  const kpis = [[st.avg.toFixed(1), "Average rating", m ? "weighted by miles" : "across rated segments"], [`${pctOf(st.good)}%`, "Good (4 to 5)", unitTxt(st.good, m)], [`${pctOf(st.fair)}%`, "Fair (3)", unitTxt(st.fair, m)], [`${pctOf(st.poor)}%`, "Poor (1 to 2)", unitTxt(st.poor, m)]];
  if (m) kpis.push([money(st.need), "Cost to fix all now", "at planning prices"]);
  need(84); const gap = 10, kw = (W() - MX * 2 - gap * (kpis.length - 1)) / kpis.length;
  kpis.forEach(([v, l, sub], i) => {
    const x = MX + i * (kw + gap); doc.setFillColor(247, 249, 250); doc.setDrawColor(...LINE); doc.setLineWidth(.6); doc.roundedRect(x, y, kw, 70, 4, 4, "FD");
    doc.setFillColor(...TEAL); doc.rect(x, y + 4, 2.5, 62, "F");
    const vs = v.length > 8 ? 14 : 20; font("black", vs, i === 1 ? hex("#2E7D4F") : i === 3 ? hex("#B8432F") : NAVY); doc.text(pt(v), x + 11, y + 28);
    font("bold", 8.6, INK); doc.text(pt(l), x + 11, y + 46); font("normal", 7.8, MUTED); doc.text(pt(sub), x + 11, y + 59);
  });
  y += 92;

  h3(`${m ? "Miles" : "Segments"} by rating`);
  const byR = RATINGS.map(r => ({ r, v: list.filter(s => s.r.final === r).reduce((a, s) => a + w(s, m), 0) })), maxV = Math.max(...byR.map(b => b.v), 0.01);
  need(byR.length * 24 + 10); const bx0 = MX + 96, bmax = W() - MX * 2 - 96 - 110;
  byR.forEach((b, i) => {
    const yy = y + i * 24, bw = Math.max(b.v > 0 ? 2 : 0, b.v / maxV * bmax);
    font("bold", 9.5, INK); doc.text(`${b.r}  ${pt(T(b.r).cond)}`, MX, yy + 12);
    doc.setFillColor(240, 243, 246); doc.rect(bx0, yy + 2, bmax, 14, "F");
    if (bw) { doc.setFillColor(...hex(RATING_COLORS[b.r])); doc.rect(bx0, yy + 2, bw, 14, "F"); }
    font("bold", 9.5, INK); doc.text(`${pt(unitTxt(b.v, m))}`, bx0 + bw + 6, yy + 12.5);
    const lw = doc.getTextWidth(pt(unitTxt(b.v, m))); font("normal", 9.5, MUTED); doc.text(` \u00b7 ${pctOf(b.v)}%`, bx0 + bw + 6 + lw, yy + 12.5);
  });
  y += byR.length * 24 + 16;

  h3("CIP priority windows");
  const wins = windows().map(x => ({ ...x, segs: list.filter(s => s.r.final >= x.lo && s.r.final <= x.hi) }));
  table(["CIP priority window", "Rating", "Recommended treatment", "Segments", "% of rated", ...(st.miles ? ["Miles"] : [])],
    [...wins.map(x => [x.w, x.lo === x.hi ? String(x.lo) : `${x.lo} to ${x.hi}`, T(x.lo).t, String(x.segs.length), `${list.length ? Math.round(x.segs.length / list.length * 100) : 0}%`, ...(st.miles ? [mi(x.segs.reduce((a, s) => a + (+s.miles || 0), 0))] : [])]),
      ...(nr.length ? [["Not rated (new video needed)", "N/R", "Re-shoot video", String(nr.length), "", ...(st.miles ? [""] : [])]] : [])],
    { columnStyles: { 1: { halign: "center", cellWidth: 46 }, 3: { halign: "right", cellWidth: 56 }, 4: { halign: "right", cellWidth: 60 }, 5: { halign: "right", cellWidth: 50 } },
      didParseCell: d => { if (d.section === "body" && d.column.index === 0) d.cell.styles.fontStyle = "bold"; } });

  /* change since the last survey */
  const chg = typeof changeSummary === "function" ? changeSummary() : null;
  if (chg && chg.rows.length) {
    h2(`Change since ${chgLabel(chg.season)}`, true);
    const cm = chg.miles.Improved + chg.miles.Declined + chg.miles.Unchanged > 0, u = k => `${chg[k]} ${chg[k] === 1 ? "segment" : "segments"}${cm ? `, ${mi(chg.miles[k])} mi` : ""}`;
    para(`Compared street by street with the previous survey on the same segments: ${u("Improved")} improved, ${u("Declined")} declined and ${u("Unchanged")} unchanged.${chg.pending ? ` ${chg.pending} segments with a previous rating are not rated in this survey.` : ""}`, 10.5);
    table(["ID", "Street", "Limits", "Before", "Now", "Change"], chg.rows.map(r => [r.s.code, r.s.road, segLimits(r.s), ratingCell(r.from), ratingCell(r.to), r.k]),
      { columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 110, fontStyle: "bold" }, 3: { halign: "center", cellWidth: 44 }, 4: { halign: "center", cellWidth: 44 }, 5: { cellWidth: 66 } },
        didParseCell: d => { if (d.section === "body" && d.column.index === 5) { d.cell.styles.fontStyle = "bold"; d.cell.styles.textColor = d.cell.raw === "Improved" ? [43, 138, 62] : d.cell.raw === "Declined" ? [201, 42, 42] : MUTED; } } });
  }

  /* paving plan */
  if (plan) {
    h2(`Draft ${plan.length}-year paving plan`, true);
    para(`Annual budget ${money(S.plan.budget)}, with ${S.plan.preserveShare}% set aside for preservation on roads rated 3 to 4 and ${S.plan.escalation}% annual cost escalation. This is a first draft for the road crew, engineer and governing body to review. Total over ${plan.length} years: ${money(plan.reduce((a, y) => a + y.spend, 0))} on ${plan.reduce((a, y) => a + y.work.length, 0)} segments.`, 10);
    plan.forEach(yr => {
      h3(`${yr.year}: ${money(yr.spend)} of ${money(S.plan.budget)}`);
      if (!yr.work.length) { para("No work fits this year's budget.", 9.5, MUTED); return; }
      table(["Street", "Limits", "Rating", "Miles", "Treatment", "Est. cost"], yr.work.map(x => [x.x.s.road, segLimits(x.x.s), ratingCell(x.rating), mi(x.x.s.miles), x.t, money(x.cost)]),
        { columnStyles: { 0: { cellWidth: 100, fontStyle: "bold" }, 2: { halign: "center", cellWidth: 40 }, 3: { halign: "right", cellWidth: 42 }, 5: { halign: "right", cellWidth: 70 } } });
    });
  }

  /* coverage */
  if (cov) {
    h2("Survey coverage", !plan);
    para(covMethodText(cov), 10.5);
    if (cov.missed.length) table(["Street not driven", "Route", "Type", "Liquid Fuels", "Source", "Miles not driven", "Street miles"], covMissedRows(cov).map(r => [r[0], r[1], r[2], r[3], r[4], mi(r[5]), mi(r[6])]),
      { columnStyles: { 0: { fontStyle: "bold" }, 1: { cellWidth: 52 }, 2: { cellWidth: 40 }, 3: { cellWidth: 50, halign: "center" }, 4: { cellWidth: 74 }, 5: { halign: "right", cellWidth: 56 }, 6: { halign: "right", cellWidth: 48 } } });
    else para(`Every one of the ${cov.filterName} in the municipality has been driven.`, 10);
    if (cov.confirm) {
      h3("Roads to confirm");
      para(cov.confirm.length ? "These roads are in one source but not the other. A road counts as matched when about 70% or more of its length lies within about 22 m (70 ft) of the other source. Check them on the ground or with the road superintendent." : "PennDOT records and OpenStreetMap agree on every road in the municipality.", 9.5, MUTED);
      if (cov.confirm.length) table(["Road", "Route", "Type", "Why it is listed", "Miles"], covConfirmRows(cov).map(r => [r[0], r[1], r[2], r[3], mi(r[4])]),
        { columnStyles: { 0: { fontStyle: "bold", cellWidth: 120 }, 1: { cellWidth: 52 }, 2: { cellWidth: 40 }, 4: { halign: "right", cellWidth: 44 } } });
    }
    para(`${cov.attribution}. Fetched ${cov.fetched ? new Date(cov.fetched).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : ""}.`, 8.5, MUTED);
  }

  /* inventory, landscape */
  doc.addPage("letter", "landscape"); y = TOP;
  font("black", 16, NAVY); doc.text("Road inventory, worst to best", MX, y + 16); y += 24; doc.setDrawColor(...TEAL); doc.setLineWidth(2.2); doc.line(MX, y, MX + 64, y); y += 14;
  const addP = doc.addPage; doc.addPage = function (f, o) { return addP.call(this, f || "letter", o || "landscape"); };
  const inv = [...list].sort((a, b) => a.r.final - b.r.final || b.importance - a.importance || a.road.localeCompare(b.road));
  table(["ID", "Rating", "Street", "Segment / limits", "Observed distress", "Treatment", "CIP window", ...(m ? ["Miles", "Est. cost"] : []), "Notes"],
    [...inv.map(s => [s.code, ratingCell(s.r.final), s.road, segLimits(s), s.distress, T(s.r.final).t, T(s.r.final).window, ...(m ? [mi(s.miles), money(T(s.r.final).cost * s.miles)] : []), (s.r.reason ? `Changed from ${s.r.suggested}: ${s.r.reason}. ` : "") + s.notes]),
      ...nr.map(s => [s.code, { content: "N/R", styles: { halign: "center", fontStyle: "bold" } }, s.road, segLimits(s), s.distress, "Re-shoot video", "TBD", ...(m ? [s.miles ? mi(s.miles) : "", ""] : []), s.notes])],
    { styles: { font: "Lato", fontSize: 7.8, textColor: INK, cellPadding: { top: 3, bottom: 3, left: 4, right: 4 }, lineColor: LINE, lineWidth: { bottom: .5 }, valign: "top", overflow: "linebreak" },
      columnStyles: m ? { 0: { cellWidth: 38 }, 1: { cellWidth: 34, halign: "center" }, 2: { cellWidth: 78, fontStyle: "bold" }, 3: { cellWidth: 92 }, 4: { cellWidth: 108 }, 5: { cellWidth: 84 }, 6: { cellWidth: 68 }, 7: { cellWidth: 34, halign: "right" }, 8: { cellWidth: 50, halign: "right" } }
        : { 0: { cellWidth: 40 }, 1: { cellWidth: 36, halign: "center" }, 2: { cellWidth: 88, fontStyle: "bold" }, 3: { cellWidth: 100 }, 4: { cellWidth: 122 }, 5: { cellWidth: 96 }, 6: { cellWidth: 76 } } });
  doc.addPage = addP;

  /* photo log */
  const ph = S.segments.filter(s => s.photos?.length).sort((a, b) => (a.nr ? 99 : a.r?.final ?? 98) - (b.nr ? 99 : b.r?.final ?? 98));
  if (ph.length) {
    h2("Photo log", true); para("Still frames taken from the drive video. Each one is labeled with the video file and time.", 9.5, MUTED);
    const pw = (W() - MX * 2 - 24) / 3, phh = pw * 0.62;
    for (const s of ph) {
      need(20 + phh + 30); font("bold", 10, NAVY); doc.text(pt(`${s.code} ${s.road}, ${segLimits(s)} \u00b7 ${s.nr ? "N/R" : "Rating " + s.r.final}`), MX, y + 10); y += 18;
      s.photos.forEach((p, i) => {
        const col = i % 3; if (col === 0 && i) { y += phh + 30; need(phh + 30); }
        const x = MX + col * (pw + 12);
        try { doc.addImage(p.data, /png/.test(p.data.slice(0, 20)) ? "PNG" : "JPEG", x, y, pw, phh); } catch (e) { doc.setDrawColor(...LINE); doc.rect(x, y, pw, phh); }
        font("normal", 7.5, MUTED); doc.text(doc.splitTextToSize(pt(`${p.note ? p.note + " \u00b7 " : ""}${p.src} at ${fmtTime(p.t)}`), pw).slice(0, 2), x, y + phh + 10);
      });
      y += phh + 34;
    }
  }

  /* questions and method */
  h2(S.questions.length ? "Items needing clarification" : "Method", true);
  if (S.questions.length) {
    table(["#", "Topic", "Question or item"], S.questions.map((q, i) => [String(i + 1), q.topic, q.text]), { columnStyles: { 0: { cellWidth: 24, halign: "center" }, 1: { cellWidth: 120, fontStyle: "bold" } } });
    h2("Method");
  }
  para("Roads were rated on a 1 to 5 visual pavement condition scale. Rating criteria are adapted from published visual pavement rating guidance by the University of Wisconsin-Madison Transportation Information Center and the Michigan Transportation Asset Management Council.", 10);
  para("Ratings are windshield-survey estimates from video footage, not a formal field inspection. Glare, shadows and camera angle can hide distress. Ownership of state and county routes, bridges, culverts and railroad crossings should be confirmed before work is programmed." + (m ? " Costs are planning-level estimates per centerline mile and should be confirmed against current bid prices." : ""), 10);
  if (cov && cov.pd) para(`Survey coverage compares the drive GPS tracks with PennDOT's road records for the municipality: the Pennsylvania local roads layer for municipal roads, with township route numbers and Liquid Fuels status, and the RMS state roads for routes PennDOT maintains. PennDOT records with no owner and no township route number are treated as private and left out.${cov.osm ? " OpenStreetMap is used as a cross-check. A road counts as matched when about 70% or more of its length lies within about 22 m of the other source; the rest are listed under Roads to confirm." : ""} Confirm the list of streets not driven against the municipal road list.`);
  else if (cov) para("Survey coverage compares the drive GPS tracks with the public road network from OpenStreetMap. Unnamed service roads such as farm lanes, well pads and parking lots are left out. OpenStreetMap is maintained by volunteers, so a road can be missing, misnamed or classed as public when it is private. Check the list of streets not driven against the municipal road list.", 10);
  h3("Rating scale used");
  table(["Rating", "Condition", "What it looks like", "Recommended treatment", "CIP window"], RATINGS.map(r => [ratingCell(r), T(r).cond, T(r).desc, T(r).t, T(r).window]), { columnStyles: { 0: { cellWidth: 42 }, 1: { cellWidth: 64, fontStyle: "bold" } } });

  /* footer on every page */
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); const pw = W(), phh = H();
    doc.setDrawColor(...LINE); doc.setLineWidth(.6); doc.line(MX, phh - 44, pw - MX, phh - 44);
    font("bold", 7.8, INK); doc.text(doc.splitTextToSize(pt(`Road Condition Assessment \u00b7 ${muni}`), pw - MX * 2 - 80)[0], MX, phh - 31);
    font("normal", 7.5, MUTED); doc.text(pt(`Prepared by ${B.name}${B.web ? ` \u00b7 ${B.web}` : ""}`), MX, phh - 20);
    font("bold", 7.8, NAVY); doc.text(`Page ${i} of ${n}`, pw - MX, phh - 31, { align: "right" });
    if (P.notice && i > 1) { font("bold", 7.2, TEAL); doc.text(pt(P.notice), pw - MX, 34, { align: "right", maxWidth: pw - MX * 2 }); }
  }
  return doc.output("blob");
}
async function downloadReportPDF() {
  try { toast("Building the PDF report"); download(`${fileSafe(S.project.municipality)}_Road_Condition_Report.pdf`, await reportPDFBlob()); toast("PDF report downloaded"); return true; }
  catch (e) { console.error(e); toast("Couldn't build the PDF report"); return false; }
}

/* ---------- client package ---------- */
async function clientPackageBlob() {
  await loadScriptOnce("vendor/jszip.min.js");
  const base = fileSafe(S.project.municipality), z = new window.JSZip(), files = [], m = byMiles();
  const add = (name, data, what) => { z.file(name, data); files.push([name, what]); };
  add(`${base}_Road_Condition_Report.pdf`, await reportPDFBlob(), "The road condition report: summary, miles by rating, CIP priority windows, draft paving plan, survey coverage, road inventory and method.");
  add(`${base}_Road_Condition_Inventory.xlsx`, await excelBlob(), "The Excel road inventory, one row per segment, with the summary, open questions, video checklist and rating scale sheets.");
  add(`${base}_condition_ratings.csv`, ratingsCSV(), "Every segment and its rating as a plain spreadsheet file, for GIS or other software.");
  if (m && rated().length) add(`${base}_paving_plan.csv`, planCSV(), "The draft paving plan, one row per treatment by year, with escalated cost estimates.");
  add(`${base}_road_ratings.json`, JSON.stringify(S, null, 1), "The Road Rater project file. Open it in Road Rater to review or update the ratings.");
  const P = S.project, nl = "\r\n";
  const readme = [`Road Rating Package: ${P.municipality || "Municipality"}`, `Prepared by ${brandOf().name}`, ...(brandOf().web ? [brandOf().web] : []), `Created ${new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`, "",
    ...(P.notice ? [P.notice, ""] : []),
    "What is in this package", "", ...files.flatMap(([f, d]) => [f, "  " + d, ""]),
    "Videos", `  The drive videos are not in this package because of their size. They are kept separately. Ask ${brandOf().short} if you need a copy.`, "",
    "Notes", "  Ratings use a 1 to 5 visual pavement condition scale, where 5 is excellent and 1 is failed.", "  Costs are planning-level estimates and should be confirmed against current bid prices.",
    ...(S.coverage ? [`  Survey coverage: ${covAttr(S.coverage)}.`] : []), ""].join(nl);
  z.file("README.txt", readme);
  return z.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
}
async function downloadPackage() {
  try { toast("Building the client package", 8000); download(`${fileSafe(S.project.municipality)}_Road_Rating_Package.zip`, await clientPackageBlob()); toast("Client package downloaded"); return true; }
  catch (e) { console.error(e); toast("Couldn't build the client package"); return false; }
}
