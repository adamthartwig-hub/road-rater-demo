// Adds a "Send feedback" email link when RR_FEEDBACK is set in config.js (the public demo sets it).
(function () {
  const to = window.RR_FEEDBACK;
  if (!to) return;
  const phone = /capture\.html/.test(location.pathname);
  const subject = "Road Rater demo feedback" + (phone ? " (phone capture)" : "");
  const body = "What I was trying to do:\n\nWhat happened:\n\nWhat would make it better:\n\n\n---\nPage: " + location.href + "\nDevice: " + navigator.userAgent;
  const href = "mailto:" + to + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  function add() {
    const desk = document.querySelector(".top-actions");
    if (desk) {
      const a = document.createElement("a");
      a.className = "btn ghost-light hide-sm"; a.href = href; a.textContent = "Send feedback"; a.id = "bFeedback";
      desk.insertBefore(a, desk.firstChild);
    }
    const cap = document.querySelector("#scrStart .cap-top .cap-link");
    if (cap) {
      const a = document.createElement("a");
      a.className = "cap-link"; a.href = href; a.textContent = "Feedback"; a.id = "bFeedback";
      cap.style.marginLeft = "0";
      cap.parentNode.insertBefore(a, cap);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add); else add();
})();
