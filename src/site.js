/* CPA360 public website — shared behaviour for every marketing page. Plain script, no imports, ~6 KB.
   KEEPS the platform's vital hooks from the old landing page:
     1. Sign-in e-mail links (password reset, invite, magic link, confirm) that land on the website are handed to
        app.html untouched — otherwise people could not reset passwords or accept invitations.
     2. "Sign in" becomes "Go to your workspace" when a platform session exists.
     3. Enquiries are saved in the Supabase `leads` table (Back office → Leads; CRM sync trigger).
     4. Old links to index.html#lp-faq (the app's Help icon, e-mails) still reach the FAQ. */
(function () {
  "use strict";
  var q = location.hash + location.search;
  if (/(^|[#&?])(access_token|type=(recovery|signup|magiclink|invite)|error_code|code)=/.test(q) && !/app\.html$/.test(location.pathname)) {
    location.replace("app.html" + location.search + location.hash);
    return;
  }
  if (/^#lp-faq/.test(location.hash) && !document.getElementById("faq")) { location.replace("resources.html#faq"); return; }

  var env = window.__CPA360_ENV || {};
  /* remember where a visitor came from (social posts carry utm tags) for the enquiry's "source" */
  try {
    var sp = new URLSearchParams(location.search);
    if (sp.get("utm_source")) sessionStorage.setItem("cpa360.utm", JSON.stringify({ s: sp.get("utm_source"), c: sp.get("utm_campaign") || "" }));
  } catch (e) {}
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  $$("[data-year]").forEach(function (e) { e.textContent = new Date().getFullYear(); });

  /* ---- signed in already? ---- */
  try {
    var ref = (env.SUPABASE_URL || "").replace(/^https:\/\//, "").split(".")[0];
    var raw = ref && localStorage.getItem("sb-" + ref + "-auth-token");
    if (raw && JSON.parse(raw).access_token) $$("[data-signin]").forEach(function (a) { a.textContent = "Go to your workspace"; });
  } catch (e) {}

  /* ---- mobile menu: full-height sheet, focus kept inside, Esc closes ---- */
  var btn = $("#menu-btn"), sheet = $("#menu-sheet");
  if (btn && sheet) {
    var close = function () { sheet.hidden = true; btn.setAttribute("aria-expanded", "false"); document.body.style.overflow = ""; btn.focus(); };
    btn.addEventListener("click", function () {
      sheet.hidden = false; btn.setAttribute("aria-expanded", "true"); document.body.style.overflow = "hidden";
      var f = sheet.querySelector("a,button"); if (f) f.focus();
    });
    $$("[data-close-menu]", sheet).forEach(function (b) { b.addEventListener("click", close); });
    sheet.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { close(); return; }
      if (e.key !== "Tab") return;
      var f = $$("a,button", sheet), first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  /* ---- FAQ accordion: one open at a time ---- */
  var faqBtns = $$(".faq button[aria-controls]");
  faqBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      var open = b.getAttribute("aria-expanded") === "true";
      faqBtns.forEach(function (o) { o.setAttribute("aria-expanded", "false"); document.getElementById(o.getAttribute("aria-controls")).hidden = true; });
      if (!open) { b.setAttribute("aria-expanded", "true"); document.getElementById(b.getAttribute("aria-controls")).hidden = false; }
    });
  });

  /* ---- toolkit filter chips ---- */
  var chips = $$(".chip[data-filter]");
  chips.forEach(function (c) {
    c.addEventListener("click", function () {
      chips.forEach(function (o) { o.setAttribute("aria-pressed", String(o === c)); });
      var f = c.getAttribute("data-filter");
      $$("[data-cat]").forEach(function (card) { card.hidden = f !== "All" && card.getAttribute("data-cat") !== f; });
    });
  });

  /* ---- contact / book-an-assessment form → leads ---- */
  var form = $("#contact-form");
  if (!form) return;
  var want = (/[?&#]i=([a-z_]+)/.exec(location.search + location.hash) || [])[1];
  if (want) { var r0 = form.querySelector('input[name="intent"][value="' + want + '"]'); if (r0) r0.checked = true; }

  var digits = function (s) { return String(s || "").replace(/\D/g, ""); };
  var rules = {
    contact_name: function (v) { return v.trim().length >= 2 ? "" : "Please type your full name."; },
    phone: function (v) { return digits(v).length >= 9 && digits(v).length <= 15 ? "" : "Please type a phone or WhatsApp number we can call, e.g. 082 123 4567."; },
    email: function (v) { return !v.trim() || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim()) ? "" : "That e-mail address doesn't look right. You can also leave it empty."; },
    cpa_name: function (v) { return !v.trim() || v.trim().length >= 2 ? "" : "Please type the full CPA name, or leave it empty."; },
    consent: function (v, el) { return el.checked ? "" : "Please tick the box so we may contact you."; },
  };
  var check = function (name) {
    var el = form.elements[name], msg = rules[name](el.value || "", el), out = document.getElementById("err-" + name);
    if (out) out.textContent = msg;
    if (msg) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid");
    return !msg;
  };
  Object.keys(rules).forEach(function (n) {
    var el = form.elements[n]; if (!el) return;
    el.addEventListener("blur", function () { if (el.value || el.type === "checkbox" || el.getAttribute("aria-invalid")) check(n); });
    el.addEventListener("change", function () { if (el.getAttribute("aria-invalid")) check(n); });
  });

  var status = $("#form-status");
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var bad = Object.keys(rules).filter(function (n) { return !check(n); });
    if (bad.length) { status.textContent = "Please fix the " + (bad.length === 1 ? "highlighted field" : bad.length + " highlighted fields") + "."; form.elements[bad[0]].focus(); return; }
    var v = function (n) { var x = (form.elements[n].value || "").trim(); return x || null; };
    var intent = (form.querySelector('input[name="intent"]:checked') || {}).value || "assessment";
    var payload = {
      intent: intent, source: (function () { try { var u = JSON.parse(sessionStorage.getItem("cpa360.utm") || "null"); if (u && u.s) return ("website · " + u.s + (u.c ? " / " + u.c : "")).replace(/[^\w ·\/.-]+/g, "").slice(0, 80); } catch (e) {} return "website"; })(), contact_name: v("contact_name"), phone: v("phone"), email: v("email"),
      role: v("role"), cpa_name: v("cpa_name"), province: v("province"), message: v("message"),
      challenges: [], hp: form.elements.website.value || "", consent_at: new Date().toISOString(),
    };
    var sendBtn = $("#send-btn"); sendBtn.disabled = true; sendBtn.textContent = "Sending…"; status.textContent = "";
    var ctrl = window.AbortController ? new AbortController() : null, timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 15000);
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) { fail(); return; }
    fetch(env.SUPABASE_URL + "/rest/v1/leads", {
      method: "POST", signal: ctrl ? ctrl.signal : undefined,
      headers: { "Content-Type": "application/json", apikey: env.SUPABASE_ANON_KEY, Authorization: "Bearer " + env.SUPABASE_ANON_KEY, Prefer: "return=minimal" },
      body: JSON.stringify(payload),
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error("HTTP " + res.status);
      var done = $("#form-done");
      $("#done-phone").textContent = payload.phone;
      form.hidden = true; done.hidden = false;
      var h = done.querySelector("h2"); h.focus();
    }).catch(function () { clearTimeout(timer); fail(); });
    function fail() {
      sendBtn.disabled = false; sendBtn.textContent = "Send my request";
      status.textContent = "Sorry, we couldn't send that just now. Please try again, or call 079 552 4163.";
    }
  });
})();
