/* Road Rater: roadside asset types shared by the phone capture page and the rating app. */
const ASSET_TYPES = {
  sign: { label: "Sign", plural: "Signs", prefix: "S",
    kinds: ["Stop", "Yield", "Speed limit", "Street name", "Warning", "School", "No parking", "One way", "Do not enter", "Other regulatory", "Other"],
    conds: ["Good", "Faded", "Damaged", "Leaning", "Blocked by trees", "Missing"] },
  inlet: { label: "Stormwater inlet", plural: "Stormwater inlets", prefix: "I",
    kinds: ["Curb inlet", "Grate inlet", "Combination inlet", "Manhole", "Culvert end", "Outfall", "Other"],
    conds: ["Good", "Clogged or debris", "Broken grate", "Damaged box or top", "Sunken", "Missing grate"] },
};
const ASSET_GOOD = c => !c || c === "Good";
const ASSET_SIDES = ["Left", "Right", "Center"];
