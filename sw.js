/* Road Rater service worker: keeps the app working offline and lets it install to the home screen.
   Bump VERSION on every publish so phones pick up the new files. Regenerate with ./make-sw.sh */
const VERSION = "rr-20261128113415";
const SHELL = [
  "./",
  "app.js",
  "apple-touch-icon-precomposed.png",
  "apple-touch-icon.png",
  "assets.js",
  "brands.js",
  "brands/kafferlin-logo-dark.png",
  "brands/kafferlin-logo-light.png",
  "brands/kafferlin-mark.png",
  "brands/kafferlin.js",
  "capture.css",
  "capture.html",
  "capture.js",
  "capture.webmanifest",
  "config.js",
  "coverage.js",
  "example-winfield.json",
  "feedback.js",
  "gps.js",
  "icons/apple-touch-icon.png",
  "icons/cap-192.png",
  "icons/cap-512.png",
  "icons/cap-apple-touch-icon.png",
  "icons/cap-maskable-512.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "index.html",
  "logo.png",
  "manifest.webmanifest",
  "match.js",
  "penndot.js",
  "plan.js",
  "report.js",
  "rules.js",
  "share.png",
  "styles.css",
  "tags.js",
  "update.js",
  "vendor/exceljs.min.js",
  "vendor/fonts/Lato-Black.ttf",
  "vendor/fonts/Lato-Bold.ttf",
  "vendor/fonts/Lato-Regular.ttf",
  "vendor/jspdf.plugin.autotable.min.js",
  "vendor/jspdf.umd.min.js",
  "vendor/jszip.min.js",
  "vendor/leaflet/images/layers-2x.png",
  "vendor/leaflet/images/layers.png",
  "vendor/leaflet/images/marker-icon-2x.png",
  "vendor/leaflet/images/marker-icon.png",
  "vendor/leaflet/images/marker-shadow.png",
  "vendor/leaflet/leaflet.css",
  "vendor/leaflet/leaflet.js",
  "video.js",
  "xlsx.js",
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: "reload" })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // map tiles and fonts go straight to the network
  if (req.mode === "navigate") {
    // Pages: try the network first so updates show up, fall back to the saved copy when offline.
    e.respondWith(fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then(x => x.put(req, c)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match(url.pathname.endsWith("capture.html") ? "capture.html" : "./"))));
    return;
  }
  // Files: serve the saved copy right away and refresh it in the background.
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => {
    const net = fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then(x => x.put(req, c)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});
