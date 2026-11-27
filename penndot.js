/* Road Rater: PennDOT road records for Pennsylvania projects.
   Local roads come from PennDOT's Pennsylvania local roads layer (each with its township route number and
   Liquid Fuels flag), state roads from the RMS roadway segments layer, and the municipal boundary from
   PennDOT's municipal boundaries layer. All three are public ArcGIS map services that allow browser requests. */
const PD = {
  base: "https://gis.penndot.pa.gov/gis/rest/services/opendata",
  attr: "Road data: PennDOT (Pennsylvania local roads, Pennsylvania state roads, RMS) and OpenStreetMap contributors (ODbL)",
  attrOnly: "Road data: PennDOT (Pennsylvania local roads, Pennsylvania state roads, RMS)",
};
// The project is in Pennsylvania when the state field says so. An empty state field means Pennsylvania (the app default).
function isPA() { const s = String(S.project?.state || "").trim(); return !s || /^(pa|penn\.?|pennsylvania)$/i.test(s); }

const pdR6 = v => Math.round(v * 1e6) / 1e6;
async function pdQuery(svc, params, label) {
  const out = []; let off = 0;
  for (let page = 0; page < 25; page++) {
    const q = new URLSearchParams({ ...params, f: "json", outSR: "4326", returnGeometry: "true", resultOffset: String(off), resultRecordCount: "1000" });
    let r;
    try { r = await fetchTimeout(`${PD.base}/${svc}/MapServer/0/query?${q}`, {}, 40000); }
    catch (e) { throw new Error(`PennDOT ${label} did not answer`); }
    if (!r.ok) throw new Error(`PennDOT ${label} answered ${r.status}`);
    const d = await r.json();
    if (d.error) throw new Error(`PennDOT ${label}: ${d.error.message || "error"}`);
    const f = Array.isArray(d.features) ? d.features : [];
    out.push(...f);
    if (!d.exceededTransferLimit || !f.length) break;
    off += f.length;
  }
  return out;
}
const pdEnv = bx => ({ geometry: `${bx.w},${bx.s},${bx.e},${bx.n}`, geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects" });
const pdPaths = g => (g?.paths || []).map(p => p.map(([x, y]) => [pdR6(y), pdR6(x)])).filter(p => p.length > 1);

// Words PennDOT abbreviates in road types and state road names.
const PD_TYPES = { RD: "Road", ST: "Street", AV: "Avenue", AVE: "Avenue", DR: "Drive", LN: "Lane", LA: "Lane", CT: "Court", CIR: "Circle", CI: "Circle", BL: "Boulevard", BLVD: "Boulevard", PL: "Place", WY: "Way", TE: "Terrace", TER: "Terrace",
  PK: "Pike", HW: "Highway", AL: "Alley", TR: "Trail", TRL: "Trail", LP: "Loop", RN: "Run", RW: "Row", SQ: "Square", PY: "Parkway", PW: "Parkway", EX: "Extension", EXT: "Extension", HL: "Hill", PT: "Point", PZ: "Plaza", PLZ: "Plaza", EXP: "Expressway", TPKE: "Turnpike", TP: "Turnpike", BYP: "Bypass", BP: "Bypass", CS: "Crossing", MT: "Mount", N: "North", S: "South", E: "East", W: "West" };
function pdTitle(s) { return String(s || "").trim().toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\bMc([a-z])/g, (m, c) => "Mc" + c.toUpperCase()); }
function pdWord(w) { const u = w.toUpperCase(); return PD_TYPES[u] || pdTitle(w); }
function pdLocalName(a) {
  const n = pdTitle(a.LR_NAME), t = String(a.LR_TYPE || "").trim();
  if (!n) return "";
  if (!t || /^(township route|tn|tp|rt)$/i.test(t)) return n;
  return `${n} ${PD_TYPES[t.toUpperCase()] || pdTitle(t)}`;
}
function pdStateName(a) { return String(a.STREET_NAME || "").trim().split(/\s+/).filter(Boolean).map(pdWord).join(" "); }
// Township route number: PennDOT keeps it as digits (with an optional letter); show it the way road crews say it.
function pdTnum(v) { const s = String(v || "").trim().toUpperCase().replace(/^T[\s-]*/, ""); return /^\d+[A-Z]?$/.test(s) && !/^0+$/.test(s) ? `T-${s.replace(/^0+(?=\d)/, "")}` : ""; }
function pdSR(a) { const s = String(a.ST_RT_NO || "").trim().replace(/^0+(?=\d)/, ""); return s ? `SR ${s}` : ""; }

// Municipal boundary from PennDOT. Returns a place, or null when the name doesn't point to one municipality.
const PD_CLASS = { township: ["1TWP", "2TWP"], twp: ["1TWP", "2TWP"], borough: ["BORO"], boro: ["BORO"], city: ["CITY"], town: ["TOWN"] };
const PD_CLASS_NAME = { "1TWP": "Township", "2TWP": "Township", BORO: "Borough", CITY: "City", TOWN: "Town" };
function pdRings(g) {
  // ArcGIS polygons list outer rings clockwise and holes counterclockwise. Group them as [outer, hole...].
  const rings = (g?.rings || []).map(r => r.map(([x, y]) => [pdR6(y), pdR6(x)])).filter(r => r.length >= 4);
  const area = r => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[i][1] - r[j][1]) * (r[i][0] + r[j][0]); return a; };
  const outers = [], holes = [];
  rings.forEach(r => (area(r) > 0 ? outers : holes).push(r));
  if (!outers.length) return rings.map(r => [r]);
  const polys = outers.map(o => [o]);
  holes.forEach(h => { const p = polys.find(pp => inRing(h[0], pp[0])); if (p) p.push(h); });
  return polys;
}
async function pdMuniFind(name, county, wantAll) {
  const raw = String(name || covPlaceName()), cty = String(county ?? S.project.county ?? "").replace(/\s*county\s*$/i, "").trim();
  const word = (raw.match(/\b(township|twp|borough|boro|city|town)\b/i) || [])[1];
  const core = raw.replace(/\b(township|twp|borough|boro|city|town|of|the)\b\.?/gi, " ").replace(/\s{2,}/g, " ").trim().toUpperCase();
  if (!core) return [];
  const sq = s => s.replace(/'/g, "''");
  let where = `(MUNICIPAL_NAME = '${sq(core)}' OR MUNICIPAL_NAME = '${sq(core.slice(0, 20))}')`;
  if (cty) where += ` AND COUNTY_NAME = '${sq(cty.toUpperCase())}'`;
  const cls = word ? PD_CLASS[word.toLowerCase()] : null;
  if (cls) where += ` AND CLASS_OF_MUNIC IN (${cls.map(c => `'${c}'`).join(",")})`;
  const f = await pdQuery("municipalboundaries", { where, outFields: "MUNICIPAL_NAME,COUNTY_NAME,CLASS_OF_MUNIC,CTY_MUN_CODE", maxAllowableOffset: "0.00001" }, "municipal boundaries");
  const list = f.map(x => {
    const a = x.attributes || {}, kind = PD_CLASS_NAME[a.CLASS_OF_MUNIC] || "", nm = `${pdTitle(a.MUNICIPAL_NAME)}${kind ? " " + kind : ""}`;
    return { name: nm, display: `${nm}, ${pdTitle(a.COUNTY_NAME)} County, Pennsylvania`, type: "PennDOT municipal boundary", cat: "boundary", osm: `penndot/${a.CTY_MUN_CODE}`,
      pd: { code: String(a.CTY_MUN_CODE || ""), county: pdTitle(a.COUNTY_NAME), cls: String(a.CLASS_OF_MUNIC || "") }, src: "PennDOT", boundary: pdRings(x.geometry) };
  }).filter(x => x.boundary.length);
  return wantAll ? list : list.length === 1 ? list : [];
}

// Local and state roads inside the boundary. code: PennDOT's 5-digit municipal code, when known.
async function pdRoads(bnd, code) {
  const bx = bndBox(bnd), env = pdEnv(bx);
  const inside = p => wayPieces(p).some(x => inBoundary(x.samples[1], bnd));
  const [lf, sf] = await Promise.all([
    pdQuery("pennsylvanialocalroads", { ...env, where: "1=1", outFields: "OBJECTID,LR_NAME,LR_TYPE,RTE_TNUM,LIQUID_FUELS_IND,MUNICIPAL_CODE,ROAD_OWNER,GRAVEL_MILES,SEG_LNGTH_FEET", maxAllowableOffset: "0.000005" }, "local roads"),
    pdQuery("roadwaysegments", { ...env, where: "JURIS IN ('1','2') AND ST_RT_NO NOT LIKE '8%'", outFields: "OBJECTID,ST_RT_NO,STREET_NAME,SEG_NO,TRAF_RT_NO_PREFIX,TRAF_RT_NO,SIDE_IND", maxAllowableOffset: "0.000005" }, "state roads"),
  ]);
  const local = [], state = [];
  lf.forEach(x => { const a = x.attributes || {}, own = !!code && String(a.MUNICIPAL_CODE || "") === code;
    pdPaths(x.geometry).forEach((p, i) => { if (own || inside(p)) local.push({ id: `L${a.OBJECTID}${i ? "-" + i : ""}`, n: pdLocalName(a), t: pdTnum(a.RTE_TNUM), lf: String(a.LIQUID_FUELS_IND).toUpperCase() === "TRUE", g: +a.GRAVEL_MILES > 0, own, pv: !a.ROAD_OWNER && !a.RTE_TNUM, p }); }); });
  sf.forEach(x => { const a = x.attributes || {}, tr = String(a.TRAF_RT_NO || "").replace(/^0+/, ""), pre = String(a.TRAF_RT_NO_PREFIX || "").trim();
    pdPaths(x.geometry).forEach((p, i) => { if (inside(p)) state.push({ id: `S${a.OBJECTID}${i ? "-" + i : ""}`, n: pdStateName(a), sr: pdSR(a), tr: tr && pre ? `${pre} ${tr}` : "", p }); }); });
  return { local, state };
}
