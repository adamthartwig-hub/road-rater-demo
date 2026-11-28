/* Road Rater: who the deliverables are prepared by. The app itself stays Hartwig; only the reports, Excel and
   client package change. Each project picks one with project.brand. Missing or unknown means Hartwig.
   Colors: dark = big fills and titles, head = table header fill (white text), rule = heading underlines and
   kicker text on white, accent = thin stripes only, soft = light panel fill, onDark = small text on the dark fill.
   Other brands add themselves from brands/<name>.js. */
const BRANDS = {
  hmc: {
    id: "hmc", name: "Hartwig Municipal Consulting", short: "Hartwig Municipal Consulting", kicker: "HARTWIG MUNICIPAL CONSULTING",
    tagline: "Municipal management consulting", web: "",
    logo: { src: "logo.png", w: 352, h: 390 }, mark: { src: "logo.png", w: 352, h: 390 }, wordmark: false,
    pdf: { dark: "#0A2B50", head: "#0A2B50", rule: "#4F9091", accent: "#4F9091", soft: "#EEF5F5", onDark: "#B9CDDE" },
    web2: { dark: "#1F3864", head: "#1F3864", rule: "#4F9091", accent: "#4F9091", soft: "#f7f9fa" },
    xl: { dark: "FF1F3864", head: "FF1F3864", rule: "FF4F9091", group: "FFD9E1F2" }
  }
};
const BRAND_DEFAULT = "hmc";
function brandOf(p) { const id = (p || (typeof S !== "undefined" ? S.project : null) || {}).brand; return BRANDS[id] || BRANDS[BRAND_DEFAULT]; }
const brandChoices = () => Object.values(BRANDS);
