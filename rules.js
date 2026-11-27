// Condition rating rules. Each indicator maps to the rating it points to.
// Rating criteria adapted from published visual pavement rating guidance by the University of Wisconsin-Madison Transportation Information Center and the Michigan Transportation Asset Management Council.
const RATING_RULES = {
  asphalt: [
    { cat: "Age and overall", items: [
      { id: "a_new", r: 5, t: "New construction or base improvement, less than 1 year old, no defects" },
      { id: "a_likenew", r: 5, t: "Like new, no defects, more than 1 year old (recent overlay)" },
    ]},
    { cat: "Cracking", items: [
      { id: "a_tc40", r: 4, t: "Transverse cracks more than 40 ft apart, hairline or sealed" },
      { id: "a_tc10", r: 4, t: "Transverse cracks 10 to 40 ft apart, open less than 1/4\"" },
      { id: "a_tclt10", r: 3, t: "Transverse cracks less than 10 ft apart, or open 1/4\" to 1/2\"" },
      { id: "a_blk6", r: 3, t: "Initial block cracking, large stable blocks (6 to 10 ft)" },
      { id: "a_open12", r: 3, t: "Cracks open more than 1/2\", or secondary cracking (crack raveling)" },
      { id: "a_blk1", r: 3, t: "Moderate block cracking (1 to 5 ft blocks)" },
      { id: "a_edge", r: 3, t: "First signs of longitudinal cracking at the edge" },
      { id: "a_wheel", r: 2, t: "Longitudinal cracking in the wheel paths" },
      { id: "a_blklt1", r: 2, t: "Severe block cracking (blocks under 1 ft)" },
      { id: "a_multi", r: 2, t: "Multiple longitudinal and transverse cracks with slight erosion" },
      { id: "a_allig25", r: 2, t: "Alligator cracking on less than 25% of the surface" },
      { id: "a_erosion", r: 2, t: "Longitudinal and transverse cracks with extensive erosion" },
      { id: "a_allig", r: 1, t: "Alligator cracking on more than 25% of the surface" },
      { id: "a_close", r: 1, t: "Closely spaced cracks with erosion" },
    ]},
    { cat: "Surface wear", items: [
      { id: "a_wear", r: 4, t: "First signs of wear, little or no raveling" },
      { id: "a_rav1", r: 3, t: "Slight raveling, or slight to moderate polishing or flushing" },
      { id: "a_rav2", r: 3, t: "Moderate raveling, or extensive flushing and polishing" },
      { id: "a_rav3", r: 2, t: "Severe surface raveling" },
    ]},
    { cat: "Rutting and distortion", items: [
      { id: "a_rut1", r: 2, t: "Rutting 1/2\" to 1\" deep" },
      { id: "a_rut2", r: 2, t: "Rutting 1\" to 2\" deep" },
      { id: "a_rut3", r: 1, t: "Severe rutting or distortion over 2\"" },
    ]},
    { cat: "Patches and potholes", items: [
      { id: "a_p1", r: 4, t: "Few patches, all in good condition" },
      { id: "a_p2", r: 3, t: "Patching or wedging in good condition" },
      { id: "a_p3", r: 2, t: "Patching in fair condition" },
      { id: "a_p4", r: 2, t: "Patches in fair to poor condition, occasional potholes" },
      { id: "a_p5", r: 1, t: "Extensive patches in poor condition, frequent potholes" },
      { id: "a_fail", r: 1, t: "Loss of surface integrity, extensive surface distress" },
    ]},
  ],
  concrete: [
    { cat: "Age and overall", items: [
      { id: "c_new", r: 5, t: "New construction or reconstruction, less than 1 year old, no defects" },
      { id: "c_likenew", r: 5, t: "Like new: slight wheel-path wear, slight map cracking, few pop-outs" },
    ]},
    { cat: "Joints", items: [
      { id: "c_seal", r: 4, t: "Joints in good condition, partial loss of joint sealant" },
      { id: "c_open", r: 4, t: "Some open joints" },
      { id: "c_j14", r: 3, t: "Transverse or longitudinal joints open 1/4\"" },
      { id: "c_fault14", r: 3, t: "First signs of joint or crack faulting (up to 1/4\") or spalling" },
      { id: "c_fault12", r: 2, t: "Joint or crack faulting up to 1/2\", severe joint spalling" },
      { id: "c_fault1", r: 2, t: "Severe faulting up to 1\", many joints open and severely spalled" },
      { id: "c_jfail", r: 1, t: "Joints failed" },
    ]},
    { cat: "Slab cracking", items: [
      { id: "c_meander", r: 4, t: "Isolated meander or manhole cracks, tight or well sealed" },
      { id: "c_trans", r: 4, t: "Isolated transverse cracks" },
      { id: "c_crack14", r: 3, t: "Meander and transverse cracks open 1/4\", several tight corner cracks" },
      { id: "c_corner", r: 3, t: "Multiple corner cracks" },
      { id: "c_multi", r: 2, t: "Multiple transverse or meander cracks, corner pieces missing" },
      { id: "c_dcrack", r: 2, t: "D-cracking evident" },
      { id: "c_slab", r: 1, t: "Extensive, severely spalled slab cracks" },
    ]},
    { cat: "Surface", items: [
      { id: "c_s1", r: 4, t: "Minor pop-outs, map cracking or slight scaling" },
      { id: "c_s2", r: 3, t: "Moderate scaling on less than 25% of the surface" },
      { id: "c_s3", r: 3, t: "Moderate to severe scaling or polishing on 25% to 50% of the surface" },
      { id: "c_s4", r: 2, t: "Severe scaling, polishing or spalling on more than 50% of the surface" },
    ]},
    { cat: "Patches, settlement and failure", items: [
      { id: "c_rep", r: 4, t: "Full-depth repairs in excellent condition, isolated settlement or heave" },
      { id: "c_blow", r: 2, t: "Pavement blowups" },
      { id: "c_patch", r: 2, t: "Extensive patching in fair to poor condition" },
      { id: "c_heave", r: 1, t: "Extensive failed patches, severe settlement and heaves" },
      { id: "c_fail", r: 1, t: "Restricted speeds, extensive potholes, total loss of integrity" },
    ]},
  ],
};

// Default scale, treatments and CIP windows (editable in Setup). Condition labels, treatments and
// windows follow the Hartwig road condition inventory format. Cost is per centerline mile.
const DEFAULT_TREATMENTS = {
  5: { cond: "Excellent", desc: "New or like-new pavement with no visible distress", t: "None", window: "No action", cost: 0, after: 5, kind: "none" },
  4: { cond: "Good", desc: "Recent seal or newer pavement showing first signs of aging, with few, minor cracks", t: "Crack seal and routine maintenance", window: "Routine (annual)", cost: 5000, after: 5, kind: "preserve" },
  3: { cond: "Fair", desc: "Weathered surface with moderate cracking or raveling, still structurally sound", t: "Seal coat or thin overlay", window: "Later (2031-2033)", cost: 75000, after: 5, kind: "preserve" },
  2: { cond: "Poor", desc: "Heavy cracking, alligator areas and patching, with signs of structural distress", t: "Structural overlay with base repair", window: "Early (2028-2030)", cost: 212500, after: 5, kind: "rehab" },
  1: { cond: "Failed", desc: "Severe deterioration with potholes and base failure, up to total loss of the pavement", t: "Reconstruction", window: "Immediate (2027)", cost: 525000, after: 5, kind: "rebuild" },
};

// Rule engine. checks: { id: "typical" | "isolated" }
// 1. The lowest rating among TYPICAL indicators sets the base rating.
// 2. ISOLATED indicators can pull the rating down at most one point.
// 3. With no typical distress marked, the starting point is 5.
function suggestRating(surface, checks) {
  const groups = RATING_RULES[surface];
  if (!groups) return null;
  const all = groups.flatMap(g => g.items);
  const typ = all.filter(i => checks[i.id] === "typical");
  const iso = all.filter(i => checks[i.id] === "isolated");
  if (!typ.length && !iso.length) return null;
  let base = typ.length ? Math.min(...typ.map(i => i.r)) : 5;
  let governing = typ.filter(i => i.r === base);
  if (!typ.length) governing = [];
  let rating = base, note = "";
  if (iso.length) {
    const isoMin = Math.min(...iso.map(i => i.r));
    if (isoMin < base) {
      rating = Math.max(isoMin, base - 1);
      note = "Isolated distress lowered the rating by one point.";
    }
  }
  return { rating, base, governing, isolated: iso, note, structural: rating <= 2 };
}

function bandOf(r) {
  if (r == null) return { name: "Unrated", key: "none" };
  if (r >= 4) return { name: "Good", key: "good" };
  if (r >= 3) return { name: "Fair", key: "fair" };
  return { name: "Poor", key: "poor" };
}
// Same colors as the Excel inventory's conditional formatting.
const RATING_COLORS = { 5: "#00B050", 4: "#92D050", 3: "#FFE699", 2: "#F4B183", 1: "#C00000" };
const RATING_TEXT = r => (r <= 1 ? "#fff" : "#1B2733");
