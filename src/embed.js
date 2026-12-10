/* CPA360 — lets a public page (submit.html, apply.html, status.html) run inside the member portal as an
   in-app screen. Only active when the page is framed by a page of the same site AND its link carries
   "embed=1"; opened on its own, the page behaves exactly as before.
   Inside the portal it:
     · hides the page's own logo header and footer (the portal already shows its header and tabs),
     · tells the portal its height so the screen scrolls as one page (no box-in-a-box scrolling),
     · fills in details the portal already knows (name, cell number, member number) when the portal sends
       them — only into empty fields, so nothing a member typed is overwritten. */
(function () {
  "use strict";
  var framed = false;
  try { framed = window.parent !== window && window.parent.location.origin === location.origin; } catch (e) { framed = false; }
  if (!framed || !/[#&]embed=1\b/.test(location.hash)) return;
  var html = document.documentElement;
  html.classList.add("embed");
  var css = document.createElement("style");
  css.textContent =
    "html.embed body{background:transparent !important;}" +
    "html.embed .wrap{padding:0 !important;max-width:none !important;}" +
    "html.embed .wrap>header,html.embed .foot{display:none !important;}" +
    "html.embed #root.card,html.embed main.card{box-shadow:none !important;}";
  (document.head || html).appendChild(css);

  var last = 0;
  function report() {
    var h = Math.ceil(Math.max(document.body ? document.body.scrollHeight : 0, html.scrollHeight));
    if (Math.abs(h - last) < 2) return;
    last = h;
    window.parent.postMessage({ source: "cpa360-embed", height: h }, location.origin);
  }
  var prefill = {};
  function fill() {
    Object.keys(prefill).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && !el.value && !el.dataset.cpaFilled) {
        el.value = prefill[id]; el.dataset.cpaFilled = "1";
        el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
  }
  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin || !e.data || e.data.source !== "cpa360-portal") return;
    if (e.data.prefill && typeof e.data.prefill === "object") { prefill = e.data.prefill; fill(); }
  });
  function start() {
    report();
    if (window.ResizeObserver) new ResizeObserver(report).observe(document.body);
    new MutationObserver(function () { fill(); report(); }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("load", report);
    window.parent.postMessage({ source: "cpa360-embed", ready: true }, location.origin);
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
