/* Update check for the installed (Home Screen) app.
   Registers the service worker, checks for a new version on launch and whenever the app comes back
   to the screen, and shows an "Update available" bar with a Refresh button. Also adds a small
   "Check for updates" link so a stuck phone can force a fresh copy. */
(function () {
  const busy = () => {
    try { if (typeof C !== "undefined" && (C.recording || C.walking)) return "Finish the drive or walk before updating."; } catch (e) {}
    try { if (typeof dirty !== "undefined" && dirty) return "unsaved"; } catch (e) {}
    return "";
  };
  const css = document.createElement("style");
  css.textContent = `.rr-upd{position:fixed;left:12px;right:12px;bottom:16px;margin:0 auto;max-width:520px;box-sizing:border-box;z-index:9999;display:flex;align-items:center;gap:12px;background:#0A2B50;color:#fff;padding:10px 12px 10px 16px;border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.28);font:600 15px/1.3 system-ui,-apple-system,sans-serif;}
.rr-upd span{flex:1}
.rr-upd button{font:700 15px system-ui,-apple-system,sans-serif;border:0;border-radius:7px;padding:9px 14px;cursor:pointer;background:#fff;color:#0A2B50}
.rr-upd button.x{background:transparent;color:#fff;padding:9px 6px;font-weight:600}
.rr-chk{display:block;margin:24px auto 18px;background:none;border:0;color:#5b6b7c;font:500 13px system-ui,-apple-system,sans-serif;text-decoration:underline;cursor:pointer}`;
  document.head.appendChild(css);

  let bar = null;
  function hardRefresh() {
    const why = busy();
    if (why && why !== "unsaved") { alert(why); return; }
    if (why === "unsaved" && !confirm("You have unsaved changes. Save your project file first, or tap OK to refresh anyway.")) return;
    try { window.onbeforeunload = null; if (typeof dirty !== "undefined") dirty = false; } catch (e) {}
    const done = () => location.reload();
    Promise.resolve(self.caches ? caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))) : 0)
      .then(() => navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.update().catch(() => {})))) : 0)
      .then(done, done);
  }
  function showBar(text) {
    if (bar) return;
    bar = document.createElement("div"); bar.className = "rr-upd"; bar.setAttribute("role", "status");
    bar.innerHTML = `<span>${text}</span><button type="button">Refresh</button><button type="button" class="x" aria-label="Not now">Later</button>`;
    const [go, later] = bar.querySelectorAll("button");
    go.onclick = hardRefresh; later.onclick = () => { bar.remove(); bar = null; };
    document.body.appendChild(bar);
  }
  window.rrUpdate = hardRefresh;

  // Small "Check for updates" link at the bottom of the page
  const chk = document.createElement("button"); chk.type = "button"; chk.className = "rr-chk"; chk.textContent = "Check for updates";
  chk.onclick = () => {
    chk.textContent = "Checking...";
    const sw = navigator.serviceWorker;
    Promise.resolve(reg || (sw && sw.getRegistration())).then(r => {
      if (!r) { hardRefresh(); return; }
      reg = r;
      let found = false; const onF = () => { found = true; }; r.addEventListener("updatefound", onF);
      return r.update().then(() => {
        r.removeEventListener("updatefound", onF);
        if (found || r.installing || r.waiting) { chk.textContent = "Check for updates"; showBar("Update available."); }
        else { chk.textContent = "You have the latest version. Tap to refresh anyway."; chk.onclick = hardRefresh; }
      });
    }).catch(() => { chk.textContent = "Check for updates"; hardRefresh(); });
  };
  const addChk = () => document.body.appendChild(chk);
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", addChk) : addChk();

  let reg = null;
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js").then(r => {
    reg = r;
    const watch = w => { if (!w) return; w.addEventListener("statechange", () => { if ((w.state === "installed" || w.state === "activated") && hadController) showBar("New version available."); }); };
    if (r.installing && hadController) watch(r.installing);
    if (r.waiting && hadController) showBar("New version available.");
    r.addEventListener("updatefound", () => watch(r.installing));
    r.update().catch(() => {});
  }).catch(() => {});
  // Home Screen apps on iPhone resume instead of reloading, so check again when the app comes back
  let last = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && reg && Date.now() - last > 30000) { last = Date.now(); reg.update().catch(() => {}); }
  });
})();
