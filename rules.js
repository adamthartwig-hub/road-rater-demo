// Condition rating rules. Each indicator maps to the rating it points to.
// Rating criteria adapted from published visual pavement rating guidance by the University of Wisconsin-Madison Transportation Information Center and the Michigan Transportation Asset Management Council.
const RATING_RULES = {
  asphalt: [
    { cat: "Age and overall", items: [
      { id: "a_new", r: 10, t: "New construction or base improvement, less than 1 year old, no defects" },
      { id: "a_likenew", r: 9, t: "Like new, no defects, more than 1 year old (recent overlay)" },
    ]},
    { cat: "Cracking", items: [
      { id: "a_tc40", r: 8, t: "Transverse cracks more than 40 ft apart, hairline or sealed" },
      { id: "a_tc10", r: 7, t: "Transverse cracks 10 to 40 ft apart, open less than 1/4\"" },
      { id: "a_tclt10", r: 6, t: "Transverse cracks less than 10 ft apart, or open 1/4\" to 1/2\"" },
      { id: "a_blk6", r: 6, t: "Initial block cracking, large stable blocks (6 to 10 ft)" },
      { id: "a_open12", r: 5, t: "Cracks open more than 1/2\", or secondary cracking (crack raveling)" },
      { id: "a_blk1", r: 5, t: "Moderate block cracking (1 to 5 ft blocks)" },
      { id: "a_edge", r: 5, t: "First signs of longitudinal cracking at the edge" },
      { id: "a_wheel", r: 4, t: "Longitudinal cracking in the wheel paths" },
      { id: "a_blklt1", r: 4, t: "Severe block cracking (blocks under 1 ft)" },
      { id: "a_multi", r: 4, t: "Multiple longitudinal and transverse cracks with slight erosion" },
      { id: "a_allig25", r: 3, t: "Alligator cracking on less than 25% of the surface" },
      { id: "a_erosion", r: 3, t: "Longitudinal and transverse cracks with extensive erosion" },
      { id: "a_allig", r: 2, t: "Alligator cracking on more than 25% of the surface" },
      { id: "a_close", r: 2, t: "Closely spaced cracks with erosion" },
    ]},
    { cat: "Surface wear", items: [
      { id: "a_wear", r: 7, t: "First signs of wear, little or no raveling" },
      { id: "a_rav1", r: 6, t: "Slight raveling, or slight to moderate polishing or flushing" },
      { id: "a_rav2", r: 5, t: "Moderate raveling, or extensive flushing and polishing" },
      { id: "a_rav3", r: 4, t: "Severe surface raveling" },
    ]},
    { cat: "Rutting and distortion", items: [
      { id: "a_rut1", r: 4, t: "Rutting 1/2\" to 1\" deep" },
      { id: "a_rut2", r: 3, t: "Rutting 1\" to 2\" deep" },
      { id: "a_rut3", r: 2, t: "Severe rutting or distortion over 2\"" },
    ]},
    { cat: "Patches and potholes", items: [
      { id: "a_p1", r: 7, t: "Few patches, all in good condition" },
      { id: "a_p2", r: 5, t: "Patching or wedging in good condition" },
      { id: "a_p3", r: 4, t: "Patching in fair condition" },
      { id: "a_p4", r: 3, t: "Patches in fair to poor condition, occasional potholes" },
      { id: "a_p5", r: 2, t: "Extensive patches in poor condition, frequent potholes" },
      { id: "a_fail", r: 1, t: "Loss of surface integrity, extensive surface distress" },
    ]},
  ],
  concrete: [
    { cat: "Age and overall", items: [
      { id: "c_new", r: 10, t: "New construction or reconstruction, less than 1 year old, no defects" },
      { id: "c_likenew", r: 9, t: "Like new: slight wheel-path wear, slight map cracking, few pop-outs" },
    ]},
    { cat: "Joints", items: [
      { id: "c_seal", r: 8, t: "Joints in good condition, partial loss of joint sealant" },
      { id: "c_open", r: 7, t: "Some open joints" },
      { id: "c_j14", r: 6, t: "Transverse or longitudinal joints open 1/4\"" },
      { id: "c_fault14", r: 5, t: "First signs of joint or crack faulting (up to 1/4\") or spalling" },
      { id: "c_fault12", r: 4, t: "Joint or crack faulting up to 1/2\", severe joint spalling" },
      { id: "c_fault1", r: 3, t: "Severe faulting up to 1\", many joints open and severely spalled" },
      { id: "c_jfail", r: 2, t: "Joints failed" },
    ]},
    { cat: "Slab cracking", items: [
      { id: "c_meander", r: 8, t: "Isolated meander or manhole cracks, tight or well sealed" },
      { id: "c_trans", r: 7, t: "Isolated transverse cracks" },
      { id: "c_crack14", r: 6, t: "Meander and transverse cracks open 1/4\", several tight corner cracks" },
      { id: "c_corner", r: 5, t: "Multiple corner cracks" },
      { id: "c_multi", r: 4, t: "Multiple transverse or meander cracks, corner pieces missing" },
      { id: "c_dcrack", r: 3, t: "D-cracking evident" },
      { id: "c_slab", r: 2, t: "Extensive, severely spalled slab cracks" },
    ]},
    { cat: "Surface", items: [
      { id: "c_s1", r: 8, t: "Minor pop-outs, map cracking or slight scaling" },
      { id: "c_s2", r: 6, t: "Moderate scaling on less than 25% of the surface" },
      { id: "c_s3", r: 5, t: "Moderate to severe scaling or polishing on 25% to 50% of the surface" },
      { id: "c_s4", r: 4, t: "Severe scaling, polishing or spalling on more than 50% of the surface" },
    ]},
    { cat: "Patches, settlement and failure", items: [
      { id: "c_rep", r: 7, t: "Full-depth repairs in excellent condition, isolated settlement or heave" },
      { id: "c_blow", r: 4, t: "Pavement blowups" },
      { id: "c_patch", r: 3, t: "Extensive patching in fair to poor condition" },
      { id: "c_heave", r: 2, t: "Extensive failed patches, severe settlement and heaves" },
      { id: "c_fail", r: 1, t: "Restricted speeds, extensive potholes, total loss of integrity" },
    ]},
  ],
};

// Default scale, treatments and CIP windows (editable in Setup). Condition labels, treatments and
// windows follow the Hartwig road condition inventory format. Cost is per centerline mile.
const DEFAULT_TREATMENTS = {
  10: { cond: "Excellent", desc: "New construction; no distress", t: "None", window: "No action", cost: 0, after: 10, kind: "none" },
  9:  { cond: "Excellent", desc: "Recent overlay; like new", t: "None", window: "No action", cost: 0, after: 9, kind: "none" },
  8:  { cond: "Good", desc: "Recent seal or new pavement; very few cracks", t: "Routine maintenance / crack seal", window: "Routine (annual)", cost: 5000, after: 9, kind: "preserve" },
  7:  { cond: "Good", desc: "First signs of aging; minor cracking", t: "Routine maintenance / crack seal", window: "Routine (annual)", cost: 5000, after: 8, kind: "preserve" },
  6:  { cond: "Fair", desc: "Sound surface with weathering, some cracking", t: "Crack seal + surface treatment or thin overlay", window: "Later (2031-2033)", cost: 60000, after: 8, kind: "preserve" },
  5:  { cond: "Fair", desc: "Moderate cracking, raveling; structurally sound", t: "Crack seal + surface treatment or thin overlay", window: "Later (2031-2033)", cost: 90000, after: 8, kind: "preserve" },
  4:  { cond: "Fair-Poor", desc: "Significant cracking, patching, first signs of structural distress", t: "Spot base repair + mill & overlay", window: "Middle (2029-2030)", cost: 175000, after: 9, kind: "rehab" },
  3:  { cond: "Poor", desc: "Severe cracking, alligator areas, patching", t: "Full base repair + mill & overlay", window: "Early (2027-2028)", cost: 250000, after: 9, kind: "rehab" },
  2:  { cond: "Failed", desc: "Severe deterioration, potholes, base failure", t: "Reconstruction", window: "Immediate (2027)", cost: 450000, after: 10, kind: "rebuild" },
  1:  { cond: "Failed", desc: "Total loss of pavement integrity", t: "Reconstruction", window: "Immediate (2027)", cost: 600000, after: 10, kind: "rebuild" },
};

// Rule engine. checks: { id: "typical" | "isolated" }
// 1. The lowest rating among TYPICAL indicators sets the base rating.
// 2. ISOLATED indicators can pull the rating down at most one point.
// 3. A 10 is only possible when "new construction" is checked; otherwise the cap is 9.
function suggestRating(surface, checks) {
  const groups = RATING_RULES[surface];
  if (!groups) return null;
  const all = groups.flatMap(g => g.items);
  const typ = all.filter(i => checks[i.id] === "typical");
  const iso = all.filter(i => checks[i.id] === "isolated");
  if (!typ.length && !iso.length) return null;
  const newId = surface === "asphalt" ? "a_new" : "c_new";
  let base = typ.length ? Math.min(...typ.map(i => i.r)) : 9;
  let governing = typ.filter(i => i.r === base);
  if (!typ.length) governing = [];
  if (base === 10 && !(checks[newId] === "typical")) base = 9;
  let rating = base, note = "";
  if (iso.length) {
    const isoMin = Math.min(...iso.map(i => i.r));
    if (isoMin < base) {
      rating = Math.max(isoMin, base - 1);
      note = "Isolated distress lowered the rating by one point.";
    }
  }
  return { rating, base, governing, isolated: iso, note, structural: rating <= 4 };
}

function bandOf(r) {
  if (r == null) return { name: "Unrated", key: "none" };
  if (r >= 8) return { name: "Good", key: "good" };
  if (r >= 5) return { name: "Fair", key: "fair" };
  return { name: "Poor", key: "poor" };
}
// Same colors as the Excel inventory's conditional formatting.
const RATING_COLORS = { 10: "#00B050", 9: "#00B050", 8: "#92D050", 7: "#92D050", 6: "#FFE699", 5: "#FFE699", 4: "#F4B183", 3: "#FF7C80", 2: "#C00000", 1: "#C00000" };
const RATING_TEXT = r => (r <= 2 ? "#fff" : "#1B2733");
