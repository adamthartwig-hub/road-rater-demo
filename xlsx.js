/* Road Rater: Excel workbook in the Hartwig road condition inventory format.
   build(S, ExcelJS) -> workbook. read(buffer, ExcelJS) -> partial project. Works in the browser and in Node. */
(function (g) {
  // NAVY, HEAD, RULE and GROUP follow the project's brand (opts.brand from brands.js); Hartwig when none is given.
  let NAVY = "FF1F3864", HEAD = NAVY, RULE = "FF4F9091", GROUP = "FFD9E1F2";
  const GREY = "FF595959", LINE = "FFBFBFBF", BAND = "FFF2F2F2";
  const CF = [[5, 5, "FF00B050", "FF000000"], [4, 4, "FF92D050", "FF000000"], [3, 3, "FFFFE699", "FF000000"], [2, 2, "FFF4B183", "FF000000"], [1, 1, "FFC00000", "FFFFFFFF"]];
  const N = 5, S0 = 6, S1 = S0 + N - 1; // Rating Scale rows 6 to 10, one per rating
  const fillOf = r => { for (const [lo, hi, f] of CF) if (r >= lo && r <= hi) return f; return null; };
  const fontOf = r => { for (const [lo, hi, , c] of CF) if (r >= lo && r <= hi) return c; return "FF000000"; };
  const border = { top: { style: "thin", color: { argb: LINE } }, left: { style: "thin", color: { argb: LINE } }, bottom: { style: "thin", color: { argb: LINE } }, right: { style: "thin", color: { argb: LINE } } };
  const solid = argb => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
  const INV_COLS = [
    ["ID", 8, "center"], ["Street", 26, "left"], ["Segment / Limits", 30, "left"], ["Source Video", 34, "left"], ["Video Time", 13, "center"],
    ["Rating", 10, "center"], ["Condition", 12, "center"], ["Observed Distress", 42, "left"], ["Recommended Treatment", 34, "left"],
    ["CIP Priority Window", 20, "center"], ["Notes / Items Needing Clarification", 52, "left"], ["Length (mi)", 11, "center"], ["Surface", 11, "center"],
  ];
  const SCALE_SRC = [
    "Rating criteria adapted from published visual pavement rating guidance by the University of Wisconsin-Madison Transportation Information Center and the Michigan Transportation Asset Management Council.",
  ];
  const METHOD = [
    "Ratings are windshield-survey estimates from video footage, not a formal field inspection. Glare, shadows and camera angle can hide distress.",
    "Where a video covered several streets and the street breaks were not known, rows are labeled by video time range. Confirm breaks in the field.",
    "Ownership of state and county routes, bridges, culverts and railroad crossings should be confirmed before programming work.",
  ];

  function title(ws, cell, text, size) { const c = ws.getCell(cell); c.value = text; c.font = { name: "Calibri", size: size || 14, bold: true, color: { argb: NAVY } }; }
  function sub(ws, cell, text) { const c = ws.getCell(cell); c.value = text; c.font = { name: "Calibri", size: 10, color: { argb: GREY } }; }
  function header(ws, rowNo, startCol, labels) {
    const row = ws.getRow(rowNo);
    labels.forEach((l, i) => { const c = row.getCell(startCol + i); c.value = l; c.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } }; c.fill = solid(HEAD); c.border = border; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; });
    row.height = 31.5;
  }
  function body(c, align, banded, bold) { c.font = { name: "Calibri", size: 10, bold: !!bold }; c.border = border; c.alignment = { horizontal: align, vertical: "middle", wrapText: true }; if (banded) c.fill = solid(BAND); }
  function link(ws, cell, text, sheet, target) { const c = ws.getCell(cell); c.value = { text, hyperlink: `#'${sheet}'!${target || "A1"}` }; c.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF2F6F9F" }, underline: true }; c.alignment = { vertical: "middle" }; }
  function backLink(ws, cell) { const c = ws.getCell(cell); c.value = { text: "< Back to Start Here", hyperlink: "#'Start Here'!A1" }; c.font = { name: "Calibri", size: 10, color: { argb: "FF2F6F9F" }, underline: true }; }
  function setup(ws, landscape) { ws.views = [{ showGridLines: false }]; ws.pageSetup = { orientation: landscape ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } }; ws.getColumn(1).width = 3; }
  const rangeStart = t => { const m = String(t || "").match(/^(\d+):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };

  function build(S, ExcelJS, opts = {}) {
    const wb = new ExcelJS.Workbook();
    const BR = opts.brand || { name: "Hartwig Municipal Consulting", kicker: "HARTWIG MUNICIPAL CONSULTING", xl: { dark: "FF1F3864", head: "FF1F3864", rule: "FF4F9091", group: "FFD9E1F2" } };
    NAVY = BR.xl.dark; HEAD = BR.xl.head; RULE = BR.xl.rule; GROUP = BR.xl.group;
    wb.creator = BR.name; wb.company = BR.name; wb.calcProperties = { fullCalcOnLoad: true };
    const mun = S.project.municipality || "Municipality";
    const segs = [...S.segments].sort((a, b) => (a.nr ? 99 : a.r?.final ?? 98) - (b.nr ? 99 : b.r?.final ?? 98));
    const blankRows = opts.blankRows ?? 25;
    const first = 6, last = Math.max(first + segs.length + blankRows - 1, first + 99);
    const T = S.treatments;
    // build windows as contiguous rating ranges
    const wins = [];
    for (let r = 1; r <= N; r++) { const w = T[r].window; const cur = wins[wins.length - 1]; if (cur && cur.w === w) cur.hi = r; else wins.push({ w, lo: r, hi: r }); }

    /* Start Here */
    const st = wb.addWorksheet("Start Here", { properties: { tabColor: { argb: NAVY } } }); setup(st, false);
    st.getColumn(2).width = 28; st.getColumn(3).width = 70;
    sub(st, "B2", BR.kicker); st.getCell("B2").font = { name: "Calibri", size: 10, bold: true, color: { argb: RULE } };
    title(st, "B3", `${mun} - Road Condition Inventory and Ratings`, 16); st.getCell("B3").value = { formula: `IF(C6="","Municipality",C6)&" - Road Condition Inventory and Ratings"`, result: `${mun} - Road Condition Inventory and Ratings` };
    sub(st, "B4", "1 to 5 visual pavement condition scale. Built with the Road Rater tool.");
    [["Municipality", S.project.municipality], ["Survey", S.project.season], ["Rater", S.project.rater], ["Notes", S.project.notes]].forEach(([k, v], i) => {
      const a = st.getCell(`B${6 + i}`), b = st.getCell(`C${6 + i}`); a.value = k; b.value = v || ""; body(a, "left", true, true); body(b, "left"); a.font = { name: "Calibri", size: 10, bold: true, color: { argb: NAVY } };
    });
    title(st, "B11", "Go to a sheet", 12);
    [["Road Inventory", "B5", "One row per road segment: street, limits, video, condition rating, distress, treatment and CIP window."],
     ["Summary", "B2", "Live counts by CIP priority window and by condition rating."],
     ["Open Questions", "B2", "Items that need an answer from the municipality before the CIP is final."],
     ["Video Checklist", "B2", "Roads still to be filmed, grouped by area or rotation year. Mark Done = Yes when filmed."],
     ["Rating Scale", "B2", "What each rating means, the recommended treatment and the CIP priority window."]].forEach(([s, t, d], i) => {
      link(st, `B${12 + i}`, s, s, t); const c = st.getCell(`C${12 + i}`); c.value = d; c.font = { name: "Calibri", size: 10 }; c.alignment = { wrapText: true, vertical: "middle" }; st.getRow(12 + i).height = 30;
    });
    const photoSegs = segs.filter(s => s.photos && s.photos.length), assets = Array.isArray(S.assets) ? S.assets : [];
    const extra = [photoSegs.length ? ["Photos", "B2", "Still frames saved from the drive video, with the source file, time and caption."] : null,
      assets.length ? ["Signs and Inlets", "B2", "Signs and stormwater inlets tagged from the drive, with condition, GPS position and map links."] : null,
      opts.coverage ? ["Coverage", "B2", "How much of the public road network the drives covered, and the streets not driven yet."] : null].filter(Boolean);
    extra.forEach(([s, t, d], i) => { link(st, `B${17 + i}`, s, s, t); const c = st.getCell(`C${17 + i}`); c.value = d; c.font = { name: "Calibri", size: 10 }; c.alignment = { wrapText: true, vertical: "middle" }; st.getRow(17 + i).height = 30; });
    const hw = 18 + extra.length;
    title(st, `B${hw}`, "How to fill it in", 12);
    ["Add one row per segment on Road Inventory. A segment is usually one street between two intersections, or a video time range where breaks are unknown.",
     "Enter the Rating as a whole number from 1 to 5, or N/R if the footage can't be rated. Condition, treatment and CIP window fill in on their own.",
     "Describe what you saw in Observed Distress, and anything the municipality needs to confirm in Notes.",
     "Length (mi) and Surface are optional. Add lengths to get mileage totals and a budget-based paving plan in Road Rater.",
     "Log open items on Open Questions, and track remaining filming on Video Checklist.",
     "To keep working in Road Rater, open More tools, pick Street list and Excel import, tap Import Excel inventory and pick this file."].forEach((t, i) => {
      const n = st.getCell(`B${hw + 1 + i}`); n.value = `Step ${i + 1}`; n.font = { name: "Calibri", size: 10, bold: true, color: { argb: NAVY } }; n.alignment = { vertical: "top" };
      const c = st.getCell(`C${hw + 1 + i}`); c.value = t; c.font = { name: "Calibri", size: 10 }; c.alignment = { wrapText: true, vertical: "top" }; st.getRow(hw + 1 + i).height = 30;
    });

    /* Road Inventory */
    const ws = wb.addWorksheet("Road Inventory"); setup(ws, true);
    INV_COLS.forEach(([, w], i) => ws.getColumn(2 + i).width = w);
    title(ws, "B2", "", 16); ws.getCell("B2").value = { formula: `'Start Here'!B3`, result: `${mun} - Road Condition Inventory and Ratings` };
    sub(ws, "B3", [S.project.season, "Supports the capital improvement plan", "Sorted worst to best"].filter(Boolean).join(" | "));
    backLink(ws, "L3");
    header(ws, 5, 2, INV_COLS.map(c => c[0]));
    const scaleRef = col => `'Rating Scale'!$${col}$${S0}:$${col}$${S1}`;
    for (let r = first; r <= last; r++) {
      const s = segs[r - first], row = ws.getRow(r), band = (r - first) % 2 === 1;
      const v = s ? [s.code || `R-${String(r - first + 1).padStart(3, "0")}`, s.road, s.limits || [s.from, s.to].filter(Boolean).join(" to "), s.video, s.vtime || (s.r?.video != null ? `${Math.floor(s.r.video / 60)}:${String(s.r.video % 60).padStart(2, "0")}` : ""),
        s.nr ? "N/R" : s.r?.final ?? null, null, s.distress || "", null, null, s.notes || "", s.miles ? +s.miles : null, s.surface && s.surface !== "asphalt" ? s.surface : "Asphalt"] : [];
      INV_COLS.forEach(([, , al], i) => { const c = row.getCell(2 + i); if (s && v[i] != null && v[i] !== "") c.value = v[i]; body(c, al, band); });
      if (s && s.surface) row.getCell(14).value = s.surface[0].toUpperCase() + s.surface.slice(1);
      const G = `G${r}`;
      row.getCell(8).value = { formula: `IF(ISNUMBER(${G}),INDEX(${scaleRef("C")},MATCH(${G},${scaleRef("B")},0)),IF(${G}="N/R","Not rated",""))` };
      row.getCell(10).value = { formula: `IF(ISNUMBER(${G}),INDEX(${scaleRef("E")},MATCH(${G},${scaleRef("B")},0)),IF(${G}="N/R","Re-shoot video",""))` };
      row.getCell(11).value = { formula: `IF(ISNUMBER(${G}),INDEX(${scaleRef("F")},MATCH(${G},${scaleRef("B")},0)),IF(${G}="N/R","TBD",""))` };
      row.getCell(13).numFmt = "0.00";
      const lines = s ? Math.max(2, ...[[v[2], 30], [v[3], 34], [v[7], 42], [v[10], 52]].map(([t, wd]) => Math.ceil(String(t || "").length / (wd * 1.05)))) : 2;
      row.height = Math.min(75, lines * 14 + 2);
    }
    ws.views = [{ state: "frozen", xSplit: 3, ySplit: 5, showGridLines: false }];
    ws.autoFilter = { from: "B5", to: `N${last}` };
    ws.addConditionalFormatting({ ref: `G${first}:G${last}`, rules: CF.map(([lo, hi, f, fc], i) => ({ type: "cellIs", operator: "between", formulae: [lo, hi], priority: i + 1, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: f } }, font: { color: { argb: fc }, bold: true } } })) });
    for (let r = first; r <= last; r++) {
      ws.getCell(`G${r}`).dataValidation = { type: "list", allowBlank: true, formulae: ['"1,2,3,4,5,N/R"'], showErrorMessage: true, errorTitle: "Condition rating", error: "Enter a whole number from 1 to 5, or N/R." };
      ws.getCell(`N${r}`).dataValidation = { type: "list", allowBlank: true, formulae: ['"Asphalt,Concrete,Gravel"'] };
    }
    ws.pageSetup.printTitlesRow = "5:5";

    /* Summary */
    const sm = wb.addWorksheet("Summary"); setup(sm, true);
    [24, 14, 12, 12, 12].forEach((w, i) => sm.getColumn(2 + i).width = w);
    title(sm, "B2", "Inventory Summary"); sub(sm, "B3", "All counts are live formulas from the Road Inventory sheet."); backLink(sm, "F3");
    header(sm, 5, 2, ["CIP Priority Window", "Rating Range", "Segments", "% of Rated", "Miles"]); sm.getRow(5).height = 18;
    const G = `'Road Inventory'!$G$${first}:$G$${last}`, M = `'Road Inventory'!$M$${first}:$M$${last}`;
    const winsDesc = [...wins].sort((a, b) => a.lo - b.lo).filter(w => w.lo <= N);
    const totRow = 6 + winsDesc.length + 1;
    winsDesc.forEach((w, i) => {
      const r = 6 + i, row = sm.getRow(r);
      row.getCell(2).value = w.w; row.getCell(3).value = w.lo === w.hi ? String(w.lo) : `${w.lo}-${w.hi}`;
      row.getCell(4).value = { formula: `COUNTIFS(${G},">=${w.lo}",${G},"<=${w.hi}")` };
      row.getCell(5).value = { formula: `IF($D$${totRow}=0,0,D${r}/$D$${totRow})` }; row.getCell(5).numFmt = "0%";
      row.getCell(6).value = { formula: `SUMIFS(${M},${G},">=${w.lo}",${G},"<=${w.hi}")` }; row.getCell(6).numFmt = "0.00";
      [2, 3, 4, 5, 6].forEach(c => body(row.getCell(c), c === 2 ? "left" : "center"));
      const f = fillOf(w.lo); row.getCell(2).fill = solid(f); row.getCell(2).font = { name: "Calibri", size: 10, bold: true, color: { argb: fontOf(w.lo) } };
    });
    const nrRow = 6 + winsDesc.length;
    sm.getCell(`B${nrRow}`).value = "Not rated (re-shoot)"; sm.getCell(`C${nrRow}`).value = "N/R"; sm.getCell(`D${nrRow}`).value = { formula: `COUNTIF(${G},"N/R")` };
    [2, 3, 4, 5, 6].forEach(c => body(sm.getRow(nrRow).getCell(c), c === 2 ? "left" : "center"));
    sm.getCell(`B${totRow}`).value = "Total rated segments"; sm.getCell(`D${totRow}`).value = { formula: `SUM(D6:D${nrRow - 1})` };
    sm.getCell(`E${totRow}`).value = { formula: `SUM(E6:E${nrRow - 1})` }; sm.getCell(`E${totRow}`).numFmt = "0%";
    sm.getCell(`F${totRow}`).value = { formula: `SUM(F6:F${nrRow - 1})` }; sm.getCell(`F${totRow}`).numFmt = "0.00";
    sm.getCell(`B${totRow + 1}`).value = "Average rating (rated)"; sm.getCell(`D${totRow + 1}`).value = { formula: `IFERROR(AVERAGE(${G}),"")` }; sm.getCell(`D${totRow + 1}`).numFmt = "0.0";
    [totRow, totRow + 1].forEach(r => [2, 3, 4, 5, 6].forEach(c => body(sm.getRow(r).getCell(c), c === 2 ? "left" : "center", true, true)));
    const hr = totRow + 3;
    header(sm, hr, 2, ["Rating", "Condition", "Segments", "", "Miles"]); sm.getRow(hr).height = 18;
    for (let k = 1; k <= N; k++) {
      const r = hr + k, row = sm.getRow(r);
      row.getCell(2).value = k; row.getCell(3).value = { formula: `INDEX(${scaleRef("C")},MATCH(B${r},${scaleRef("B")},0))` };
      row.getCell(4).value = { formula: `COUNTIF(${G},B${r})` }; row.getCell(6).value = { formula: `SUMIFS(${M},${G},B${r})` }; row.getCell(6).numFmt = "0.00";
      [2, 3, 4, 5, 6].forEach(c => body(row.getCell(c), "center"));
      row.getCell(2).fill = solid(fillOf(k)); row.getCell(2).font = { name: "Calibri", size: 10, bold: true, color: { argb: fontOf(k) } };
    }
    const oq = hr + N + 2;
    sm.getCell(`B${oq}`).value = "Segments with notes"; sm.getCell(`D${oq}`).value = { formula: `COUNTIFS('Road Inventory'!$L$${first}:$L$${last},"<>",'Road Inventory'!$L$${first}:$L$${last},"<>None")` };
    [2, 3, 4, 5, 6].forEach(c => body(sm.getRow(oq).getCell(c), c === 2 ? "left" : "center", true, true));

    /* Open Questions */
    const qs = wb.addWorksheet("Open Questions"); setup(qs, true);
    qs.getColumn(2).width = 6; qs.getColumn(3).width = 26; qs.getColumn(4).width = 90;
    title(qs, "B2", "Items Needing Clarification"); backLink(qs, "D2"); qs.getCell("D2").alignment = { horizontal: "right" };
    header(qs, 4, 2, ["#", "Topic", "Question / Item"]); qs.getRow(4).height = 18;
    const Q = S.questions || [];
    for (let i = 0; i < Math.max(Q.length + 10, 15); i++) {
      const r = 5 + i, q = Q[i], row = qs.getRow(r);
      row.getCell(2).value = q ? i + 1 : null; row.getCell(3).value = q?.topic || null; row.getCell(4).value = q?.text || null;
      body(row.getCell(2), "center"); body(row.getCell(3), "left", false, true); body(row.getCell(4), "left");
      row.height = q ? Math.min(90, Math.max(30, Math.ceil((q.text || "").length / 110) * 15)) : 22;
    }

    /* Video Checklist */
    const vc = wb.addWorksheet("Video Checklist"); setup(vc, false);
    [8, 30, 40, 12, 46].forEach((w, i) => vc.getColumn(2 + i).width = w);
    title(vc, "B2", "Road Video Checklist - Roads Still To Be Filmed");
    sub(vc, "B3", "Mark Done = Yes when a road is filmed. Verify the list against the PennDOT map."); backLink(vc, "F3");
    header(vc, 6, 2, ["Done", "Street", "Area / Rotation Year", "Date Filmed", "Notes"]); vc.getRow(6).height = 18;
    let r = 7; const doneCells = [];
    const groups = (S.filming || []).length ? S.filming : [{ name: "Roads to film", items: [] }];
    groups.forEach(gr => {
      vc.mergeCells(`B${r}:F${r}`); const c = vc.getCell(`B${r}`); c.value = `${gr.name}  (${gr.items.length})`;
      c.font = { name: "Calibri", size: 11, bold: true, color: { argb: NAVY } }; c.fill = solid(GROUP); c.border = border; r++;
      const items = gr.items.length ? gr.items : Array.from({ length: 10 }, () => null);
      items.forEach(it => {
        const row = vc.getRow(r);
        [it ? (it.done ? "Yes" : "No") : "No", it?.street || null, it?.area || null, it?.date || null, it?.notes || null].forEach((v, i) => { const cc = row.getCell(2 + i); cc.value = v; body(cc, i === 0 || i === 3 ? "center" : "left"); });
        row.getCell(2).dataValidation = { type: "list", allowBlank: true, formulae: ['"Yes,No"'] };
        doneCells.push(r); r++;
      });
    });
    vc.getCell("B4").value = { formula: `COUNTIF(B7:B${r},"Yes")&" of "&COUNTIF(B7:B${r},"Yes")+COUNTIF(B7:B${r},"No")&" roads filmed"` };
    vc.getCell("B4").font = { name: "Calibri", size: 11, bold: true, color: { argb: NAVY } };
    vc.addConditionalFormatting({ ref: `B7:F${r}`, rules: [{ type: "expression", formulae: ['$B7="Yes"'], priority: 1, style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFC6EFCE" } }, font: { color: { argb: "FF006100" } } } }] });
    vc.views = [{ state: "frozen", ySplit: 6, showGridLines: false }];

    /* Rating Scale */
    const ps = wb.addWorksheet("Rating Scale"); setup(ps, true);
    [10, 14, 52, 44, 22].forEach((w, i) => ps.getColumn(2 + i).width = w);
    title(ps, "B2", ""); ps.getCell("B2").value = { formula: `"Condition Rating Scale - "&IF('Start Here'!C6="","Municipality",'Start Here'!C6)&" Road Inventory"`, result: `Condition Rating Scale - ${mun} Road Inventory` };
    sub(ps, "B3", "1 to 5 visual pavement condition scale; treatment and timing tied to the CIP."); backLink(ps, "F3");
    header(ps, 5, 2, ["Rating", "Condition", "Visible Distress", "Recommended Treatment", "CIP Priority Window"]); ps.getRow(5).height = 18;
    for (let k = N; k >= 1; k--) {
      const rr = S0 + (N - k), row = ps.getRow(rr), t = T[k];
      [k, t.cond, t.desc, t.t, t.window].forEach((v, i) => { const c = row.getCell(2 + i); c.value = v; body(c, i >= 2 && i <= 3 ? "left" : "center"); });
      row.getCell(2).fill = solid(fillOf(k)); row.getCell(2).font = { name: "Calibri", size: 10, bold: true, color: { argb: fontOf(k) } };
      row.height = 30;
    }
    const mn = S1 + 2, so = mn + METHOD.length + 2;
    ps.getCell(`B${mn}`).value = "Method notes"; ps.getCell(`B${mn}`).font = { name: "Calibri", size: 11, bold: true, color: { argb: NAVY } };
    METHOD.forEach((t, i) => { const c = ps.getCell(`B${mn + 1 + i}`); c.value = t; c.font = { name: "Calibri", size: 10 }; });
    ps.getCell(`B${so}`).value = "Sources"; ps.getCell(`B${so}`).font = { name: "Calibri", size: 11, bold: true, color: { argb: NAVY } };
    SCALE_SRC.forEach((t, i) => { const c = ps.getCell(`B${so + 1 + i}`); c.value = t; c.font = { name: "Calibri", size: 10 }; });

    /* Photos: still frames saved from the drive video */
    if (photoSegs.length) {
      const ph = wb.addWorksheet("Photos"); setup(ph, true);
      [8, 24, 30, 10, 26, 12, 34, 44].forEach((w, i) => ph.getColumn(2 + i).width = w);
      title(ph, "B2", `Photo Log - ${mun}`); sub(ph, "B3", "Still frames saved from the drive video while rating. The time is the position in the source video."); backLink(ph, "H3");
      header(ph, 5, 2, ["ID", "Street", "Segment / Limits", "Rating", "Source Video", "Video Time", "Caption", "Photo"]);
      let r = 6;
      for (const s of photoSegs) for (const p of s.photos) {
        const row = ph.getRow(r), f = s.nr ? null : s.r && s.r.final;
        [s.code, s.road, s.limits, s.nr ? "N/R" : f || "", p.src || s.video, `${Math.floor(p.t / 60)}:${String(Math.floor(p.t % 60)).padStart(2, "0")}`, p.note].forEach((v, i) => { const c = row.getCell(2 + i); c.value = v; body(c, [0, 3, 5].includes(i) ? "center" : "left"); });
        if (f) { row.getCell(5).fill = solid(fillOf(f)); row.getCell(5).font = { name: "Calibri", size: 10, bold: true, color: { argb: fontOf(f) } }; }
        body(row.getCell(9), "left"); row.height = 150;
        const m = /^data:image\/(jpeg|png);base64,(.*)$/.exec(p.data || "");
        if (m) { const id = wb.addImage({ base64: m[2], extension: m[1] }); ph.addImage(id, { tl: { col: 8.1, row: r - 1 + 0.08 }, ext: { width: 300, height: 188 }, editAs: "oneCell" }); }
        r++;
      }
      ph.views = [{ state: "frozen", ySplit: 5, showGridLines: false }];
    }
    /* Signs and Inlets: roadside assets tagged from the drive */
    if (assets.length) {
      const as = wb.addWorksheet("Signs and Inlets"); setup(as, true);
      const hasPh = assets.some(a => a.photo);
      [8, 16, 20, 18, 24, 8, 11, 11, 10, 12, 30, 10, 11, 36].concat(hasPh ? [30] : []).forEach((w, i) => as.getColumn(2 + i).width = w);
      title(as, "B2", `Signs and Stormwater Inlets - ${mun}`); sub(as, "B3", "Tagged from the drive video. Positions come from the phone GPS. Tags made on foot are usually within 3 to 5 meters in the open; tags made from the vehicle can be 5 to 15 meters off. Confirm in the field before work orders."); backLink(as, "O3");
      const sg = assets.filter(a => a.type === "sign"), il = assets.filter(a => a.type === "inlet"), bad = l => l.filter(a => a.cond && a.cond !== "Good").length;
      [["Signs", sg.length, bad(sg)], ["Stormwater inlets", il.length, bad(il)]].forEach(([k, n, b], i) => {
        const c1 = as.getCell(`B${5 + i}`), c2 = as.getCell(`D${5 + i}`), c3 = as.getCell(`E${5 + i}`);
        as.mergeCells(`B${5 + i}:C${5 + i}`); c1.value = k; body(c1, "left", true, true); c1.font = { name: "Calibri", size: 10, bold: true, color: { argb: NAVY } };
        c2.value = `${n} tagged`; body(c2, "center"); c3.value = `${b} need attention`; body(c3, "center"); if (b) c3.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFC00000" } };
      });
      header(as, 8, 2, ["ID", "Category", "Type", "Condition", "Street", "Side", "Latitude", "Longitude", "GPS ± (m)", "Map", "Source Video", "Video Time", "Date", "Note"].concat(hasPh ? ["Photo"] : []));
      const sorted = [...assets].sort((a, b) => a.type.localeCompare(b.type) || String(a.code).localeCompare(String(b.code)));
      sorted.forEach((a, k) => {
        const r = 9 + k, row = as.getRow(r), ban = k % 2 === 1;
        const vals = [a.code, a.type === "sign" ? "Sign" : "Stormwater inlet", a.kind, a.cond || "Not noted", a.road, a.side, a.lat ?? "", a.lon ?? "", a.acc ?? "", "", a.video || (a.src === "walk" ? "Walk (on foot)" : ""), a.t != null ? `${Math.floor(a.t / 60)}:${String(Math.floor(a.t % 60)).padStart(2, "0")}` : "", a.date, a.note];
        vals.forEach((v, i) => { const c = row.getCell(2 + i); c.value = v; body(c, [0, 5, 6, 7, 8, 9, 11, 12].includes(i) ? "center" : "left", ban); });
        if (a.lat != null) { const c = row.getCell(11); c.value = { text: "Open map", hyperlink: `https://www.google.com/maps?q=${a.lat},${a.lon}` }; c.font = { name: "Calibri", size: 10, color: { argb: "FF2F6F9F" }, underline: true }; }
        [8, 9].forEach(i => row.getCell(i).numFmt = "0.000000");
        if (a.cond && a.cond !== "Good") row.getCell(5).font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFC00000" } };
        if (hasPh) { body(row.getCell(16), "left", ban); if (a.photo) { row.height = 112; const m = /^data:image\/(jpeg|png);base64,(.*)$/.exec(a.photo); if (m) { const id = wb.addImage({ base64: m[2], extension: m[1] }); as.addImage(id, { tl: { col: 15.1, row: r - 1 + 0.08 }, ext: { width: 200, height: 125 }, editAs: "oneCell" }); } } }
      });
      as.autoFilter = { from: { row: 8, column: 2 }, to: { row: 8 + sorted.length, column: 15 } };
      as.views = [{ state: "frozen", ySplit: 8, showGridLines: false }];
    }
    /* Coverage: drive GPS compared with the public road list (PennDOT records in Pennsylvania, OpenStreetMap elsewhere) */
    if (opts.coverage) {
      const cv = opts.coverage, r1 = v => Math.round(v * 10) / 10, cs = wb.addWorksheet("Coverage"); setup(cs, false);
      [34, 14, 10, 13, 16, 16, 16].forEach((w, i) => cs.getColumn(2 + i).width = w);
      title(cs, "B2", `Survey Coverage - ${mun}`); sub(cs, "B3", "A road counts as driven where it lies within about 50 ft of a drive GPS point."); backLink(cs, "H3");
      const srcTxt = cv.pd ? `PennDOT records${cv.osm ? ", checked against OpenStreetMap" : ""}` : `OpenStreetMap${cv.pdErr ? " (PennDOT records couldn't be reached)" : ""}`;
      const miles = cv.pd ? `PennDOT local ${r1(cv.localMiles)} mi, PennDOT state ${r1(cv.stateMiles)} mi${cv.osm ? `, OpenStreetMap ${r1(cv.osmMiles)} mi` : ""}` : `Local ${r1(cv.localMiles)} mi, state ${r1(cv.stateMiles)} mi`;
      [["Road miles counted", r1(cv.total)], ["Miles driven", r1(cv.driven)], ["Miles not driven", r1(cv.notDriven)], ["Share driven", cv.total ? cv.driven / cv.total : 0],
       ["Roads counted", cv.filter === "all" ? "All roads, local and state" : cv.filter === "state" ? "State roads only" : "Local roads only"], ["Road list", srcTxt], ["Miles inside the boundary", miles], ["Boundary", cv.place], ["Data credit", `${cv.attribution}. Fetched ${String(cv.fetched || "").slice(0, 10)}.`]].forEach(([k, v], i) => {
        const a = cs.getCell(`B${5 + i}`), b = cs.getCell(`C${5 + i}`); a.value = k; b.value = v; body(a, "left", true, true); body(b, i < 4 ? "center" : "left");
        a.font = { name: "Calibri", size: 10, bold: true, color: { argb: NAVY } }; if (i < 3) b.numFmt = "0.0"; if (i === 3) b.numFmt = "0%"; if (i > 3) cs.mergeCells(`C${5 + i}:H${5 + i}`);
      });
      const h0 = 15;
      header(cs, h0, 2, ["Street not driven", "Route", "Type", "Liquid Fuels", "Source", "Miles not driven", "Street miles"]);
      const rows = covMissedRows(cv);
      rows.forEach((r, k) => { const row = cs.getRow(h0 + 1 + k); r.forEach((v, i) => { const c = row.getCell(2 + i); c.value = i >= 5 ? Math.round(v * 100) / 100 : v; body(c, i ? "center" : "left", k % 2 === 1); if (i >= 5) c.numFmt = "0.00"; }); });
      if (!rows.length) { const c = cs.getCell(`B${h0 + 1}`); c.value = "Every road counted has been driven."; body(c, "left"); }
      if (cv.confirm) {
        const c0 = h0 + 3 + Math.max(1, rows.length), t = cs.getCell(`B${c0}`); t.value = "Roads to confirm"; t.font = { name: "Calibri", size: 12, bold: true, color: { argb: NAVY } };
        const n = cs.getCell(`B${c0 + 1}`); n.value = cv.confirm.length ? "In one source but not the other. Matched means about 70% or more of the road lies within about 22 m of the other source." : "PennDOT records and OpenStreetMap agree on every road.";
        n.font = { name: "Calibri", size: 10, italic: false, color: { argb: "FF56636F" } };
        if (cv.confirm.length) {
          header(cs, c0 + 2, 2, ["Road", "Route", "Type", "Why it is listed", "", "", "Miles"]); cs.mergeCells(c0 + 2, 5, c0 + 2, 7);
          covConfirmRows(cv).forEach((r, k) => { const row = cs.getRow(c0 + 3 + k), vals = [r[0], r[1], r[2], r[3], "", "", Math.round(r[4] * 100) / 100];
            vals.forEach((v, i) => { const c = row.getCell(2 + i); c.value = v; body(c, i === 0 || i === 3 ? "left" : "center", k % 2 === 1); if (i === 6) c.numFmt = "0.00"; });
            cs.mergeCells(c0 + 3 + k, 5, c0 + 3 + k, 7); row.getCell(5).alignment = { wrapText: true, vertical: "middle" }; row.height = 28; });
        }
      }
      cs.views = [{ state: "frozen", ySplit: 15, showGridLines: false }];
    }
    /* Change: this survey compared with the previous one on the same segments */
    if (opts.change && opts.change.rows.length) {
      const c = opts.change, ch = wb.addWorksheet("Change"); setup(ch, false);
      [12, 30, 34, 10, 10, 14].forEach((w, i) => ch.getColumn(2 + i).width = w);
      title(ch, "B2", `Change Since ${c.season && /^\d{4}$/.test(c.season) ? c.season : "the Last Survey"} - ${mun}`); sub(ch, "B3", "Each segment's rating now compared with its rating in the previous survey."); backLink(ch, "G3");
      [["Improved", c.Improved, c.miles.Improved], ["Declined", c.Declined, c.miles.Declined], ["Unchanged", c.Unchanged, c.miles.Unchanged], ["Not rated yet this time", c.pending, null]].forEach(([k, n, m], i) => {
        const a = ch.getCell(`B${5 + i}`), b = ch.getCell(`C${5 + i}`), d = ch.getCell(`D${5 + i}`); a.value = k; b.value = n; d.value = m == null ? "" : Math.round(m * 100) / 100;
        body(a, "left", true, true); body(b, "center"); body(d, "center"); if (m != null) d.numFmt = "0.00 \"mi\""; a.font = { name: "Calibri", size: 10, bold: true, color: { argb: NAVY } }; });
      const h0 = 10; header(ch, h0, 2, ["ID", "Street", "Segment / Limits", "Before", "Now", "Change"]);
      c.rows.forEach((r, k) => { const row = ch.getRow(h0 + 1 + k); [r.code, r.road, r.limits, r.from, r.to, r.k].forEach((v, i) => { const cell = row.getCell(2 + i); cell.value = v; body(cell, i === 1 || i === 2 ? "left" : "center", k % 2 === 1, i === 5);
        if (i === 3 || i === 4) { cell.fill = solid(fillOf(v)); cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: fontOf(v) } }; }
        if (i === 5) cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: v === "Improved" ? "FF2B8A3E" : v === "Declined" ? "FFC92A2A" : GREY } }; }); });
      ch.views = [{ state: "frozen", ySplit: h0, showGridLines: false }];
    }
    /* Plan: proposal numbers and the drive days */
    if (opts.plan) {
      const P = opts.plan, pl = wb.addWorksheet("Drive Plan"); setup(pl, false);
      [40, 14, 14, 14, 50].forEach((w, i) => pl.getColumn(2 + i).width = w);
      title(pl, "B2", `Drive Plan - ${mun}`); sub(pl, "B3", P.note); backLink(pl, "F3");
      P.numbers.forEach(([k, v, fmt], i) => { const a = pl.getCell(`B${5 + i}`), b = pl.getCell(`C${5 + i}`); a.value = k; b.value = v; body(a, "left", true, true); body(b, "center"); if (fmt) b.numFmt = fmt; a.font = { name: "Calibri", size: 10, bold: true, color: { argb: NAVY } }; });
      const h0 = 6 + P.numbers.length; header(pl, h0, 2, ["Drive day", "Miles", "Est. hours", "Segments", "Streets"]);
      P.days.forEach((d, k) => { const row = pl.getRow(h0 + 1 + k); [`Day ${d.n}`, Math.round(d.miles * 100) / 100, Math.round(d.hours * 10) / 10, d.count, d.streets].forEach((v, i) => { const c = row.getCell(2 + i); c.value = v; body(c, i === 4 || i === 0 ? "left" : "center", k % 2 === 1, i === 0); if (i === 1) c.numFmt = "0.00"; if (i === 2) c.numFmt = "0.0"; }); });
    }
    return wb;
  }

  /* ---------- read ---------- */
  function txt(v) {
    if (v == null) return "";
    if (typeof v === "object") { if (v.richText) return v.richText.map(x => x.text).join(""); if ("result" in v) return txt(v.result); if (v.text) return String(v.text); if (v instanceof Date) return v.toISOString().slice(0, 10); return ""; }
    return String(v).trim();
  }
  function findHeader(ws, must) {
    for (let r = 1; r <= 15; r++) {
      const row = ws.getRow(r), map = {};
      row.eachCell((c, col) => { map[txt(c.value).toLowerCase()] = col; });
      if (must.every(m => Object.keys(map).some(k => k.startsWith(m)))) return { r, col: n => { const k = Object.keys(map).find(k => k.startsWith(n)); return k ? map[k] : null; } };
    }
    return null;
  }
  async function read(buf, ExcelJS) {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    const out = { project: {}, segments: [], questions: [], filming: [], scale: {}, assets: [] };
    const inv = wb.worksheets.map(ws => ({ ws, h: (findHeader(ws, ["street", "pas" + "er"]) || findHeader(ws, ["street", "rating"])) })).find(x => x.h);
    if (!inv) throw new Error("No sheet with Street and Rating columns was found.");
    const { ws, h } = inv;
    // Old 10-point workbooks: a rating header with the old scale name, a scale sheet with more than 5 rows, or any rating above 5.
    let old = false;
    const startWs = wb.getWorksheet("Start Here");
    if (startWs) { const info = {}; for (let r = 5; r <= 10; r++) info[txt(startWs.getCell(`B${r}`).value).toLowerCase()] = txt(startWs.getCell(`C${r}`).value);
      if (info.municipality) out.project.municipality = info.municipality; if (info.survey) out.project.season = info.survey; if (info.rater) out.project.rater = info.rater; if (info.notes) out.project.notes = info.notes; }
    const t2 = txt(ws.getCell("B2").value) || txt(ws.getCell("A1").value);
    const m = t2.match(/^(.*?)\s+-\s+Road Condition/i); if (m && !out.project.municipality && m[1].trim() !== "Municipality") out.project.municipality = m[1].trim();
    const t3 = txt(ws.getCell("B3").value); if (t3 && !out.project.season && !/^supports the/i.test(t3)) out.project.season = t3.split("|")[0].trim();
    const C = { id: h.col("id"), street: h.col("street"), lim: h.col("segment"), vid: h.col("source video"), vt: h.col("video time"), rating: h.col("rating") || h.col("pas" + "er"), dist: h.col("observed"), notes: h.col("notes"), len: h.col("length") || h.col("miles"), surf: h.col("surface") };
    if (C.rating && txt(ws.getRow(h.r).getCell(C.rating).value).toLowerCase().includes("pas" + "er")) old = true;
    for (let r = h.r + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r), g = k => C[k] ? txt(row.getCell(C[k]).value) : "";
      const road = g("street"); if (!road && !g("lim")) continue;
      const pr = g("rating"), num = parseInt(pr, 10), surfRaw = g("surf").toLowerCase();
      const seg = { code: g("id"), road: road.replace(/\s+$/, ""), limits: g("lim"), video: g("vid"), vtime: g("vt"), distress: g("dist"), notes: g("notes") === "None" ? "" : g("notes"),
        miles: parseFloat(g("len")) || 0, surface: ["asphalt", "concrete", "gravel"].includes(surfRaw) ? surfRaw : "asphalt", cls: "Local", importance: 1, nr: /^n\/?r$/i.test(pr), r: null };
      if (num > 5 && num <= 10) old = true;
      if (num >= 1 && num <= 10) seg.r = { checks: {}, final: num, suggested: null, reason: "", imported: true, rater: "", date: "", video: rangeStart(seg.vtime) };
      out.segments.push(seg);
    }
    const qws = wb.worksheets.map(w => ({ w, h: findHeader(w, ["topic", "question"]) })).find(x => x.h);
    if (qws) for (let r = qws.h.r + 1; r <= qws.w.rowCount; r++) {
      const row = qws.w.getRow(r), topic = txt(row.getCell(qws.h.col("topic")).value), text = txt(row.getCell(qws.h.col("question")).value);
      if (topic || text) out.questions.push({ topic, text });
    }
    const vws = wb.worksheets.map(w => ({ w, h: findHeader(w, ["done", "street"]) })).find(x => x.h);
    if (vws) {
      const cD = vws.h.col("done"), cS = vws.h.col("street"), cA = vws.h.col("area"), cT = vws.h.col("date"), cN = vws.h.col("notes");
      let cur = null;
      for (let r = vws.h.r + 1; r <= vws.w.rowCount; r++) {
        const row = vws.w.getRow(r), d = txt(row.getCell(cD).value), s = txt(row.getCell(cS).value);
        if (d && !/^(yes|no)$/i.test(d) && (!s || row.getCell(cS).isMerged)) { cur = { name: d.replace(/\s*\(\d+\)\s*$/, "").trim(), items: [] }; out.filming.push(cur); continue; }
        if (!s) continue;
        if (!cur) { cur = { name: "Roads to film", items: [] }; out.filming.push(cur); }
        cur.items.push({ done: /^yes$/i.test(d), street: s, area: cA ? txt(row.getCell(cA).value) : "", date: cT ? txt(row.getCell(cT).value) : "", notes: cN ? txt(row.getCell(cN).value) : "" });
      }
    }
    const sws = wb.worksheets.map(w => ({ w, h: (findHeader(w, ["pas" + "er", "condition", "visible", "recommended"]) || findHeader(w, ["rating", "condition", "visible", "recommended"])) })).find(x => x.h);
    let scaleRows = 0;
    if (sws) { const rc = sws.h.col("rating") || sws.h.col("pas" + "er"); if (rc && txt(sws.w.getRow(sws.h.r).getCell(rc).value).toLowerCase().includes("pas" + "er")) old = true; }
    if (sws) for (let r = sws.h.r + 1; r <= sws.h.r + 12; r++) {
      const row = sws.w.getRow(r), k = parseInt(txt(row.getCell(sws.h.col("rating") || sws.h.col("pas" + "er")).value), 10);
      if (k >= 1 && k <= 10) scaleRows++;
      if (k >= 1 && k <= 10) out.scale[k] = { cond: txt(row.getCell(sws.h.col("condition")).value), desc: txt(row.getCell(sws.h.col("visible")).value), t: txt(row.getCell(sws.h.col("recommended")).value), window: txt(row.getCell(sws.h.col("cip")).value) };
    }
    if (scaleRows > 5) old = true;
    if (old) {
      // Convert with ceil(old / 2). The old scale sheet text is replaced by the new defaults.
      out.segments.forEach(s => { if (s.r) s.r.final = Math.ceil(s.r.final / 2); });
      out.scale = {}; out.converted = true;
    } else for (const k of Object.keys(out.scale)) if (+k > 5) delete out.scale[k];
    const aws = wb.worksheets.map(w => ({ w, h: findHeader(w, ["category", "latitude"]) })).find(x => x.h);
    if (aws) for (let r = aws.h.r + 1; r <= aws.w.rowCount; r++) {
      const row = aws.w.getRow(r), g2 = n => { const c = aws.h.col(n); return c ? txt(row.getCell(c).value) : ""; };
      const cat = g2("category").toLowerCase(); if (!cat) continue;
      const tm = g2("video time").match(/^(\d+):(\d{2})/);
      out.assets.push({ code: g2("id"), type: /inlet|storm/.test(cat) ? "inlet" : "sign", kind: g2("type"), cond: g2("condition") === "Not noted" ? "" : g2("condition"), road: g2("street"), side: g2("side"),
        lat: parseFloat(g2("latitude")), lon: parseFloat(g2("longitude")), acc: parseFloat(g2("gps")) || null, src: /walk/i.test(g2("source video")) ? "walk" : "", video: /walk/i.test(g2("source video")) ? "" : g2("source video"), t: tm ? +tm[1] * 60 + +tm[2] : null, date: g2("date"), note: g2("note") });
    }
    return out;
  }
  g.RRX = { build, read, rangeStart };
})(typeof window !== "undefined" ? window : globalThis);
