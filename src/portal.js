/* CPA360 — member portal for beneficiaries (portal.html#o=<org id>[&k=<one-time WhatsApp sign-in key>]).
   Plain script, no libraries, works on any phone browser. A member signs in once with their SA ID number
   (or member number + surname) — or taps the one-time link the CPA's WhatsApp number sends when they
   reply PORTAL — and then sees:
     Home      their verification status, digital member card, family progress and what to do next
     News      notices the CPA publishes (Communication → Member portal)
     Meetings  upcoming general meetings (AGM / SGM / verification days) and dated notices
     Services  send documents, apply for / track permits, ask the office something, their requests
     Help      office details, the WhatsApp menu, sign out
   All data comes from the member-portal Edge Function; the session token (30 days, renewed on use) is kept
   on this phone only if the member ticks "keep me signed in".
   It is also an installable app (portal.webmanifest + portal-sw.js): opened from the home screen with no
   link, it reopens the member's CPA (or asks them to choose one), shows their last-seen details when there
   is no signal, and can show notifications (new notices, status changes, handled requests). */
(function () {
  "use strict";
  var env = window.__CPA360_ENV || {};
  var FN = (env.FUNCTIONS_URL || (env.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1") + "/member-portal";
  var root = document.getElementById("root"), tabsEl = document.getElementById("tabs"), hdr = document.getElementById("hdr-act");
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); };
  var hp = function (k) { var m = new RegExp("[#&]" + k + "=([^&]+)").exec(location.hash); return m ? decodeURIComponent(m[1]) : ""; };
  var LAST = "cpa360.portal.lastOrg";
  var org = hp("o"), loginKey = hp("k");
  var base = location.href.replace(/[#?].*$/, "");
  var siteBase = base.replace(/[^\/]*$/, "");
  var portalLink, KEY, SEEN, CACHE;
  var info = { cpa_name: "your CPA" }, D = null, tab = "home", memToken = "", offline = false;
  function setOrg(o) { org = o; portalLink = base + "#o=" + org; KEY = "cpa360.portal." + org; SEEN = "cpa360.portal.seen." + org; CACHE = "cpa360.portal.cache." + org; }
  var standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var installEvt = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); installEvt = e; if (D) show(tab); });
  window.addEventListener("appinstalled", function () { installEvt = null; standalone = true; if (D) show(tab); });
  if ("serviceWorker" in navigator) { try { navigator.serviceWorker.register("./portal-sw.js", { scope: "./portal" }).catch(function () {}); } catch (e) {} }

  /* ---- storage (may be blocked: private mode, cleared data) ---- */
  function store(kind) { try { return kind === "local" ? window.localStorage : window.sessionStorage; } catch (e) { return null; } }
  function getToken() {
    if (memToken) return memToken;
    for (var i = 0, k = ["local", "session"]; i < k.length; i++) { var s = store(k[i]); try { var v = s && s.getItem(KEY); if (v) return (memToken = v); } catch (e) {} }
    return "";
  }
  function setToken(t, keep) {
    memToken = t;
    var a = store(keep ? "local" : "session"), b = store(keep ? "session" : "local");
    try { if (a) a.setItem(KEY, t); } catch (e) {}
    try { if (b) b.removeItem(KEY); } catch (e) {}
  }
  function clearToken() { memToken = ""; ["local", "session"].forEach(function (k) { var s = store(k); try { if (s) { s.removeItem(KEY); s.removeItem(CACHE); } } catch (e) {} }); }
  function keptHere() { try { var s = store("local"); return !!(s && s.getItem(KEY)); } catch (e) { return false; } }
  function cacheSave(d) { if (!keptHere()) return; try { store("local").setItem(CACHE, JSON.stringify({ at: new Date().toISOString(), d: d })); } catch (e) {} }
  function cacheLoad() { try { var s = store("local"); var v = s && s.getItem(CACHE); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function seenGet() { try { var s = store("local"); return (s && s.getItem(SEEN)) || ""; } catch (e) { return ""; } }
  function seenSet(v) { try { var s = store("local"); if (s) s.setItem(SEEN, v); } catch (e) {} }

  function call(body) {
    body.org = org;
    return fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); });
  }
  function note(title, text) { tabsEl.hidden = true; hdr.innerHTML = ""; root.innerHTML = '<div class="card"><h1>' + esc(title) + '</h1><p class="muted">' + esc(text) + "</p></div>"; }
  var fmt = function (iso, opts) {
    if (!iso) return "";
    try { var d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + "T12:00:00") : new Date(iso); return d.toLocaleDateString("en-ZA", opts || { day: "numeric", month: "long", year: "numeric" }); } catch (e) { return String(iso); }
  };
  var waLink = function (num, text) { return "https://wa.me/" + (num || "") + "?text=" + encodeURIComponent(text); };

  if (!env.SUPABASE_URL && !env.FUNCTIONS_URL) { note("Not available", "This page isn't set up correctly. Please contact the CPA office."); return; }
  if (!/^[0-9a-f-]{36}$/i.test(org)) { try { org = (store("local") && store("local").getItem(LAST)) || ""; } catch (e) { org = ""; } }
  if (/^[0-9a-f-]{36}$/i.test(org)) { setOrg(org); start(); } else picker();

  /* ---- no CPA yet (the app opened from the home screen for the first time): choose one ---- */
  function picker(msgText) {
    tabsEl.hidden = true; hdr.innerHTML = "";
    root.innerHTML = '<div class="card"><h1>Welcome</h1><p class="muted">Choose your CPA to open your member portal.</p><div class="picker" id="pk"><p class="muted">Loading…</p></div>' +
      '<p class="muted small" style="margin-top:14px;">Not listed? Open the member portal link your CPA office sent you on WhatsApp — the app remembers it.</p>' +
      '<div class="msg err" role="status">' + esc(msgText || "") + "</div></div>";
    fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cpas" }) })
      .then(function (r) { return r.json(); }).then(function (j) {
        var list = (j && j.cpas) || [], pk = document.getElementById("pk");
        if (!list.length) { pk.innerHTML = '<p class="muted">No CPAs have opened their member portal yet.</p>'; return; }
        pk.innerHTML = list.map(function (c) { return '<button type="button" data-org="' + esc(c.id) + '">' + esc(c.name) + "</button>"; }).join("");
        Array.prototype.forEach.call(pk.querySelectorAll("[data-org]"), function (b) {
          b.onclick = function () { setOrg(b.dataset.org); try { history.replaceState(null, "", portalLink); } catch (e) {} start(); };
        });
      }).catch(function () { document.getElementById("pk").innerHTML = '<p class="muted">No connection — please check your internet and try again.</p>'; });
  }

  /* ---- start: info, then a WhatsApp sign-in key, a saved session, or the sign-in form ---- */
  function start() {
  call({ action: "info" }).then(function (res) {
    if (!res.ok) {
      try { if (store("local") && store("local").getItem(LAST) === org) store("local").removeItem(LAST); } catch (e) {}
      if (!hp("o")) { picker((res.j && res.j.error) || ""); return; }
      note("This link isn't valid", (res.j && res.j.error) || "Please ask the CPA office for the right link."); return;
    }
    try { var ls = store("local"); if (ls) ls.setItem(LAST, org); } catch (e) {}
    info = res.j;
    if (info.enabled === false) { note("Member portal", "The member portal is switched off for now. Please contact the " + info.cpa_name + " office."); return; }
    if (loginKey) {
      try { history.replaceState(null, "", portalLink); } catch (e) {}   // the key works once — don't leave it in the address bar
      root.innerHTML = '<div class="card"><p class="muted">Signing you in…</p></div>';
      call({ action: "redeem", key: loginKey }).then(function (r) {
        if (r.ok && r.j.token) { setToken(r.j.token, true); load(); }
        else signIn((r.j && r.j.error) || "This sign-in link didn't work.");
      }).catch(function () { signIn("No connection — please try again."); });
      return;
    }
    if (getToken()) load(); else signIn();
  }).catch(function () {
    var c = getToken() && cacheLoad();
    if (c) { showCached(c); return; }
    note("No connection", "Please check your internet connection and open the link again.");
  });
  }
  function showCached(c) {
    D = c.d; offline = true; info.cpa_name = D.cpa_name || info.cpa_name; tabsEl.hidden = false;
    hdr.innerHTML = '<button type="button" class="linkbtn" id="hdr-refresh">Retry</button>';
    document.getElementById("hdr-refresh").onclick = function () { load(true); };
    show(tab);
  }

  /* ---------------------------------------------------------------- sign in --- */
  function signIn(msgText) {
    tabsEl.hidden = true; hdr.innerHTML = "";
    var useRef = false;
    root.innerHTML =
      '<div class="card"><h1>Welcome to your member portal</h1>' +
      '<p class="muted">' + esc(info.cpa_name) + " — see your verification status, CPA news and meetings, and send requests to the office.</p>" +
      (info.welcome ? '<p class="body">' + esc(info.welcome) + "</p>" : "") +
      '<div class="seg" role="group" aria-label="How to sign in"><button type="button" id="t-id">ID number</button><button type="button" id="t-ref">Member number</button></div>' +
      '<div id="f-id"><label for="idn">ID number (13 digits)</label><input id="idn" type="tel" inputmode="numeric" maxlength="16" autocomplete="off" placeholder="e.g. 8001015009087"></div>' +
      '<div id="f-ref"><label for="ref">Member number</label><input id="ref" type="text" autocapitalize="characters" autocomplete="off" placeholder="e.g. MCPA-024-D1-1"></div>' +
      '<div id="f-sur"><label for="sur">Surname <span class="muted" id="sur-hint">(only if asked)</span></label><input id="sur" type="text" autocomplete="family-name" placeholder="As on the register"></div>' +
      '<label class="check"><input type="checkbox" id="keep" checked> Keep me signed in on this phone (untick on a shared phone)</label>' +
      '<div class="row"><button type="button" class="primary grow" id="go">Sign in</button></div>' +
      '<div class="msg' + (msgText ? " err" : "") + '" id="msg" role="status">' + esc(msgText || "") + "</div></div>" +
      (info.whatsapp ? '<div class="card"><h2>Use WhatsApp instead</h2><p class="muted">Send <b>PORTAL</b> from the cell number on your record and we\'ll reply with a one-time sign-in link — no ID number needed. Send <b>HI</b> for the full menu.</p>' +
        '<div class="row"><a class="btn wa grow" target="_blank" rel="noopener" href="' + esc(waLink(info.whatsapp, "PORTAL")) + '">Get my link on WhatsApp</a></div></div>' : "") +
      '<p class="muted small" style="text-align:center;">Only want to check if you are verified? <button type="button" class="linkbtn" data-go="family">Use the quick status check</button>.</p>';
    var $ = function (id) { return document.getElementById(id); };
    function mode(r) {
      useRef = r;
      $("t-id").setAttribute("aria-pressed", String(!r)); $("t-ref").setAttribute("aria-pressed", String(r));
      $("f-id").hidden = r; $("f-ref").hidden = !r; $("sur-hint").hidden = r;
    }
    $("t-id").onclick = function () { mode(false); $("idn").focus(); };
    $("t-ref").onclick = function () { mode(true); $("ref").focus(); };
    mode(false);
    function err(t) { var m = $("msg"); m.className = "msg err"; m.textContent = t; }
    function submit() {
      var m = $("msg"); m.className = "msg"; m.textContent = "";
      var sur = $("sur").value.trim(), body = { action: "login", surname: sur };
      if (useRef) {
        body.ref = $("ref").value.trim();
        if (!body.ref) return err("Please type your member number.");
        if (sur.length < 2) return err("Please type your surname.");
      } else {
        body.id_number = $("idn").value.replace(/\D/g, "");
        if (body.id_number.length !== 13) return err("An ID number has 13 digits — please check it.");
      }
      var b = $("go"); b.disabled = true; m.textContent = "Signing in…";
      call(body).then(function (res) {
        b.disabled = false;
        if (res.ok && res.j.token) { setToken(res.j.token, $("keep").checked); load(); return; }
        if (res.j && res.j.need_surname) { $("sur-hint").hidden = true; $("sur").focus(); }
        err((res.j && res.j.error) || "Something went wrong — please try again.");
      }).catch(function () { b.disabled = false; err("No connection — please try again."); });
    }
    $("go").onclick = submit;
    ["idn", "ref", "sur"].forEach(function (id) { $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); }); });
  }

  /* ------------------------------------------------------------- dashboard --- */
  function load(keepTab) {
    if (!D) root.innerHTML = '<div class="card"><p class="muted">Loading your details…</p></div>';
    call({ action: "me", token: getToken() }).then(function (res) {
      if (res.status === 401 || (res.j && res.j.signed_out)) { clearToken(); D = null; signIn((res.j && res.j.error) || ""); return; }
      if (!res.ok) { if (!D) note("Couldn't load", (res.j && res.j.error) || "Please try again in a minute."); return; }
      D = res.j; offline = false; info.cpa_name = D.cpa_name || info.cpa_name; cacheSave(D);
      tabsEl.hidden = false;
      hdr.innerHTML = '<button type="button" class="linkbtn" id="hdr-refresh">Refresh</button>';
      document.getElementById("hdr-refresh").onclick = function () { load(true); };
      var first = keepTab ? tab : viewFromHash();
      if (!keepTab) { try { history.replaceState({ pv: first, permit: curPermit }, "", portalLink + (first === "home" ? "" : "&t=" + first) + (first === "permit" ? "&pv=" + curPermit : "")); } catch (e) {} }
      show(first);
    }).catch(function () {
      if (D) { offline = true; show(tab); return; }
      var c = cacheLoad(); if (c) { showCached(c); return; }
      note("No connection", "Please check your internet connection and try again.");
    });
  }
  tabsEl.addEventListener("click", function (e) { var b = e.target.closest("[data-tab]"); if (b) go(b.dataset.tab); });

  /* ---- navigation: every tab and in-app screen is a history entry, so the phone's Back button (and the
     browser's) returns to the previous tab or screen. Nothing opens a new page or tab. ---- */
  var TABS = ["home", "news", "meetings", "services", "help"];
  var SUBS = { docs: "services", permits: "services", family: "services", permit: "services" };
  var curPermit = ((/[#&]pv=([0-9a-f]{24})/.exec(location.hash) || [])[1] || "");   // in-app screens → the tab they belong to
  var pushed = 0;                                                               // entries this visit added (so Back stays inside the portal)
  function viewFromHash() {
    var m = /[#&]t=([a-z]+)/.exec(location.hash), v = m && m[1];
    return v && (TABS.indexOf(v) >= 0 || SUBS[v]) ? v : "home";
  }
  function go(v, arg) {
    if (v === tab && !arg && D) { window.scrollTo(0, 0); return; }
    try { history.pushState({ pv: v, permit: curPermit }, "", portalLink + (v === "home" ? "" : "&t=" + v) + (v === "permit" ? "&pv=" + curPermit : "")); pushed++; } catch (e) {}
    if (!D) { if (v === "family") embedView("family"); else signIn(); return; }
    show(v, arg);
  }
  function back(fallback) {
    if (pushed > 0) { history.back(); return; }
    if (!D) { signIn(); return; }
    go(fallback || "home");
  }
  window.addEventListener("popstate", function (e) {
    if (pushed > 0) pushed--;
    var v = (e.state && e.state.pv) || viewFromHash();
    if (e.state && e.state.permit) curPermit = e.state.permit;
    if (!D) { if (v === "family") embedView("family"); else if (org) signIn(); return; }
    show(v);
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-go]");
    if (b && root.contains(b)) { e.preventDefault(); go(b.dataset.go); }
  });

  function newestNotice() { return (D.notices || []).reduce(function (a, n) { return n.created_at > a ? n.created_at : a; }, ""); }
  function show(t, arg) {
    if (TABS.indexOf(t) < 0 && !SUBS[t]) t = "home";
    if (SUBS[t] && !(t === "docs" ? D.links && D.links.intake : t === "permit" ? /^[0-9a-f]{24}$/.test(curPermit) : true)) t = SUBS[t];
    tab = t;
    var active = SUBS[t] || t;
    Array.prototype.forEach.call(tabsEl.querySelectorAll("[data-tab]"), function (b) { if (b.dataset.tab === active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    if (t === "news") seenSet(newestNotice());
    var nw = newestNotice();
    document.getElementById("news-dot").innerHTML = nw && nw > seenGet() ? '<span class="dot" aria-label="new"></span>' : "";
    if (SUBS[t]) embedView(t); else ({ home: home, news: news, meetings: meetingsView, services: services, help: help }[t] || home)(arg);
    if (offline) {
      var c = cacheLoad(), at = c && c.at ? new Date(c.at).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
      root.insertAdjacentHTML("afterbegin", '<div class="banner" role="status">You\'re offline — showing your details' + (at ? " from " + esc(at) : "") + ". Tap Retry when you have signal.</div>");
    }
    window.scrollTo(0, 0);
  }

  var LOOK = {
    Verified: ["s-good", "&#10003;", "Verified", "You are verified on the beneficiary register."],
    Pending: ["s-wait", "&#8987;", "Not yet verified", "You are on the register, but your details have not been verified yet."],
    Disputed: ["s-bad", "!", "Under review (disputed)", "There is a question about your record that the committee needs to resolve."],
    Rejected: ["s-bad", "&#10005;", "Not accepted", "Your record was not accepted onto the register."],
  };
  function steps(p) {
    var s = [], cpa = esc(D.cpa_name);
    if (p.verification === "Verified") {
      s.push("Your verification is complete — nothing more is needed.");
      if (!p.signature_on_file) s.push('Your membership card still needs your signature. <button type="button" class="linkbtn" data-req="signature">Ask for a signing link</button>.');
    } else if (p.verification === "Disputed" || p.verification === "Rejected") {
      s.push("Please contact the " + cpa + " office or your family representative to discuss your record.");
      s.push("Bring your ID and any documents that show your family link (birth or death certificates, affidavits).");
    } else {
      s.push("Bring your <b>ID document</b> (or birth certificate for children) to the next verification day, or give a copy to your family representative.");
      if (D.links && D.links.intake) s.push('Or <button type="button" class="linkbtn" data-go="docs">send a photo of your ID</button> from your phone.');
      if (!p.id_on_file) s.push("We don't have your ID number on file yet — please bring it so your record can be completed.");
    }
    if (!p.has_phone) s.push('We have no cell number for you. <button type="button" class="linkbtn" data-req="contact">Add your number</button> so we can keep you informed.');
    return s;
  }
  function intakeUrl() { return siteBase + "submit.html#c=" + encodeURIComponent(D.links.intake) + (D.profile.household_ref ? "&h=" + encodeURIComponent(D.profile.household_ref) : ""); }
  function wireReq() { Array.prototype.forEach.call(root.querySelectorAll("[data-req]"), function (b) { b.onclick = function () { go("services", b.dataset.req); }; }); }

  /* ---- in-app screens: the CPA's documents, permit and status pages, shown inside the portal (same page,
     portal header and tabs stay). src/embed.js in those pages hides their own header, reports their height
     and takes the details the portal already knows. ---- */
  var EMBED = {
    docs: { label: "Services", title: "Send documents", src: function () { return intakeUrl(); },
      prefill: function () { return D ? { nm: D.profile.name, nt: D.profile.ref ? "Member number " + D.profile.ref : "" } : {}; } },
    permits: { label: "Services", title: "Permits", src: function () { return siteBase + "apply.html#o=" + org; },
      prefill: function () { return D ? { name: D.profile.name, mref: D.profile.ref } : {}; } },
    permit: { label: "Services", title: "My permit", src: function () { return siteBase + "permit.html#v=" + curPermit; }, prefill: function () { return {}; } },
    family: { label: "Services", title: "Check a family member", src: function () { return siteBase + "status.html#o=" + org; }, prefill: function () { return {}; } },
  };
  var frame = null;
  function embedView(v) {
    var c = EMBED[v];
    tabsEl.hidden = !D;
    if (!D) { hdr.innerHTML = ""; }
    root.innerHTML = '<div class="subhead"><button type="button" class="backbtn" id="sv-back">&#8249; ' + esc(D ? c.label : "Sign in") + "</button></div>" +
      (offline ? '<div class="card"><h1>' + esc(c.title) + '</h1><p class="muted">This needs an internet connection. Please try again when you have signal.</p></div>'
        : '<div class="card embedcard"><iframe id="sv-frame" title="' + esc(c.title) + '" src="' + esc(c.src() + "&embed=1") + '"></iframe></div>');
    document.getElementById("sv-back").onclick = function () { back(SUBS[v]); };
    frame = document.getElementById("sv-frame");
    if (frame) frame.addEventListener("load", function () { sendPrefill(v); });
  }
  function sendPrefill(v) {
    if (!frame || !frame.contentWindow) return;
    var p = EMBED[v].prefill(), clean = {};
    Object.keys(p).forEach(function (k) { if (p[k]) clean[k] = p[k]; });
    try { frame.contentWindow.postMessage({ source: "cpa360-portal", prefill: clean }, location.origin); } catch (e) {}
  }
  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin || !e.data || e.data.source !== "cpa360-embed" || !frame || e.source !== frame.contentWindow) return;
    if (e.data.height) {
      var prev = parseInt(frame.style.height, 10) || 0, h = Math.max(240, Math.min(20000, +e.data.height || 0));
      frame.style.height = h + "px";
      if (prev && h < prev - 400) window.scrollTo(0, 0);            // the form finished (e.g. "sent") — show its top
    }
    if (e.data.ready && SUBS[tab]) sendPrefill(tab);
  });

  function home() {
    var p = D.profile, L = LOOK[p.verification] || LOOK.Pending;
    var hh = p.household, pct = hh && hh.total ? Math.round(hh.verified / hh.total * 100) : 0;
    var nextM = (D.meetings || [])[0], latest = (D.notices || []).slice(0, 2);
    root.innerHTML =
      '<div class="mcard" role="img" aria-label="Digital member card"><div class="k">' + esc(D.cpa_name) + " · Member</div>" +
      '<div class="n">' + esc(p.name) + '</div><div class="r">' + esc(p.ref || "Member number pending") + "</div>" +
      '<div class="f"><span>' + esc(p.household_ref ? "Family " + p.household_ref : "") + (p.household_role ? " · " + esc(p.household_role) : "") + '</span><span class="pill">' + (p.verification === "Verified" ? "&#10003; Verified" : esc(L[2])) + "</span></div></div>" +
      '<div class="card"><h1>Hello, ' + esc(p.first) + "</h1>" +
      '<div class="badge ' + L[0] + '"><div class="ico" aria-hidden="true">' + L[1] + "</div><div><b>" + L[2] + '</b><span class="muted">' + L[3] +
      (p.verification === "Verified" && p.verified_on ? " Verified on " + esc(fmt(p.verified_on)) + "." : "") + "</span></div></div>" +
      "<dl>" + (p.ref ? "<dt>Member number</dt><dd>" + esc(p.ref) + "</dd>" : "") +
      "<dt>Card signature</dt><dd>" + (p.signature_on_file ? "On file" : "Not yet") + "</dd>" +
      "<dt>Cell number</dt><dd>" + (p.phone_masked ? esc(p.phone_masked) : "Not on file") + "</dd>" +
      (p.documents_on_file ? "<dt>Documents</dt><dd>" + p.documents_on_file + " on file</dd>" : "") + "</dl>" +
      (hh && hh.total > 1 ? '<p class="muted" style="margin-top:14px;">Your family: <b>' + hh.verified + " of " + hh.total + "</b> members verified</p>" +
        '<div class="bar" role="img" aria-label="' + pct + '% of family verified"><i style="width:' + pct + '%"></i></div>' : "") +
      '<h3 style="margin-top:16px;">What to do next</h3><ul class="steps"><li>' + steps(p).join("</li><li>") + "</li></ul></div>" +
      (nextM ? '<div class="card"><h2>Next meeting</h2>' + meetingRow(nextM.title || nextM.kind, nextM.meeting_date, nextM.venue) + "</div>" : "") +
      (latest.length ? '<div class="card"><h2>Latest news</h2>' + latest.map(noticeRow).join("") +
        '<div class="row"><button type="button" class="grow" id="more-news">All news (' + D.notices.length + ")</button></div></div>" : "") +
      (D.office && D.office.whatsapp ? '<div class="card"><h2>Get updates on WhatsApp</h2><p class="muted">Save our number and send <b>HI</b> any time for your status, news, meetings and this portal.</p>' +
        '<div class="row"><a class="btn wa grow" target="_blank" rel="noopener" href="' + esc(waLink(D.office.whatsapp, "HI")) + '">Open WhatsApp</a></div></div>' : "") +
      appCards() +
      '<div class="row" style="margin-top:0;"><a class="btn wa grow" target="_blank" rel="noopener" href="' + esc(waLink("", "Members of " + D.cpa_name + ": check your status, news and meetings on the member portal — " + portalLink)) + '">Share the portal on WhatsApp</a></div>';
    var mn = document.getElementById("more-news"); if (mn) mn.onclick = function () { go("news"); };
    wireReq(); wireApp();
  }

  function noticeRow(n) {
    var body = String(n.body || "");
    return '<div class="item">' + (n.pinned ? '<span class="tag pin">&#128204; Pinned</span>' : "") + '<span class="tag">' + esc(n.category || "General") + "</span>" +
      '<h3 style="margin-top:4px;">' + esc(n.title) + "</h3>" +
      '<div class="when">' + esc(fmt(n.created_at)) + (n.event_date ? " · Date: <b>" + esc(fmt(n.event_date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })) + "</b>" : "") + "</div>" +
      (body ? '<div class="body">' + esc(body) + "</div>" : "") + "</div>";
  }
  function news() {
    var list = D.notices || [];
    root.innerHTML = '<div class="card"><h1>News &amp; notices</h1><p class="muted">From ' + esc(D.cpa_name) + ". New notices also come on WhatsApp if you are subscribed.</p>" +
      (list.length ? list.map(noticeRow).join("") : '<p class="muted">No notices yet. Check back soon.</p>') + "</div>";
  }

  function meetingRow(title, date, venue) {
    var d = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? new Date(date + "T12:00:00") : null;
    return '<div class="item date"><div class="d"><b>' + (d ? d.getDate() : "?") + "</b><span>" + (d ? d.toLocaleDateString("en-ZA", { month: "short" }) : "") + "</span></div>" +
      "<div><h3>" + esc(title) + '</h3><div class="when">' + esc(fmt(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })) + "</div>" + (venue ? '<div class="muted">&#128205; ' + esc(venue) + "</div>" : "") + "</div></div>";
  }
  function meetingsView() {
    var m = D.meetings || [], today = new Date().toISOString().slice(0, 10);
    var ev = (D.notices || []).filter(function (n) { return n.event_date && n.event_date >= today && !m.some(function (x) { return x.meeting_date === n.event_date; }); });
    var rows = m.map(function (x) { return { t: x.title || x.kind, d: x.meeting_date, v: x.venue }; }).concat(ev.map(function (n) { return { t: n.title, d: n.event_date, v: "" }; }))
      .sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    root.innerHTML = '<div class="card"><h1>Meetings &amp; events</h1><p class="muted">General meetings and verification days for members. Please bring your ID.</p>' +
      (rows.length ? rows.map(function (r) { return meetingRow(r.t, r.d, r.v); }).join("") : '<p class="muted">No upcoming meetings are on the calendar yet. Dates are posted here and on WhatsApp as soon as they are set.</p>') + "</div>";
  }

  /* --------------------------------------------------------------- services --- */
  function services(preKind) {
    var p = D.profile, kinds = D.request_kinds || {};
    var tiles = [];
    if (D.links && D.links.intake) tiles.push('<button type="button" class="tile" data-go="docs"><span class="i">&#128247;</span>Send documents<small>Photo of your ID, birth or death certificates</small></button>');
    tiles.push('<button type="button" class="tile" data-go="permits"><span class="i">&#128221;</span>Permits<small>Apply for a permit or track an application</small></button>');
    tiles.push('<button type="button" class="tile" data-go="family"><span class="i">&#128269;</span>Check a family member<small>Status of a parent or grandparent</small></button>');
    tiles.push('<button type="button" class="tile" id="tile-req"><span class="i">&#9993;</span>Ask the office<small>Questions, corrections, card, contact details</small></button>');
    var permits = D.permits || [], reqs = D.requests || [];
    root.innerHTML = '<div class="card"><h1>Services</h1><div class="tiles">' + tiles.join("") + "</div></div>" +
      (permits.length ? '<div class="card"><h2>My permits</h2>' + permits.map(function (x) {
        return '<div class="item"><div style="display:flex;justify-content:space-between;gap:8px;"><h3>' + esc(x.name) + '</h3><span class="status-pill">' + esc(x.stage || "") + "</span></div>" +
          '<div class="when">' + (x.ref ? esc(x.ref) + " · " : "") + (x.valid_to ? "Valid to " + esc(fmt(x.valid_to)) : x.submitted_at ? "Applied " + esc(fmt(x.submitted_at)) : "") +
          (x.fee ? " · Fee R" + esc(Number(x.fee).toFixed(2)) + (x.fee_status ? " (" + esc(x.fee_status) + ")" : "") : "") + "</div>" +
          (x.v ? '<div class="row" style="margin-top:8px;"><button type="button" class="primary grow" data-permit="' + esc(x.v) + '">View my permit</button></div>' : "") + "</div>";
      }).join("") + "</div>" : "") +
      '<div class="card" id="req-card"><h2>Ask the office</h2><p class="muted">Your message goes straight to the ' + esc(D.cpa_name) + ' office. They will reply by WhatsApp or phone.</p>' +
      '<label for="rq-kind">What is it about?</label><select id="rq-kind">' + Object.keys(kinds).map(function (k) { return '<option value="' + esc(k) + '"' + (k === preKind ? " selected" : "") + ">" + esc(kinds[k]) + "</option>"; }).join("") + "</select>" +
      '<label for="rq-text">Your message</label><textarea id="rq-text" maxlength="1500" placeholder="Write your question or what needs to change…"></textarea>' +
      '<label for="rq-phone">Number to reach you on <span class="muted">(optional)</span></label><input id="rq-phone" type="tel" inputmode="tel" maxlength="30" placeholder="' + esc(p.phone_masked ? "On file: " + p.phone_masked : "e.g. 072 123 4567") + '">' +
      '<div class="row"><button type="button" class="primary grow" id="rq-go">Send to the office</button></div><div class="msg" id="rq-msg" role="status"></div></div>' +
      (reqs.length ? '<div class="card"><h2>My requests</h2>' + reqs.map(function (r) {
        return '<div class="item"><div style="display:flex;justify-content:space-between;gap:8px;"><span class="when">' + esc(fmt(r.at)) + '</span><span class="status-pill">' + esc(r.status) + "</span></div>" +
          '<div class="body">' + esc(String(r.text).replace(/^\[Member portal\]\s*/, "")) + "</div></div>";
      }).join("") + "</div>" : "");
    var $ = function (id) { return document.getElementById(id); };
    Array.prototype.forEach.call(root.querySelectorAll("[data-permit]"), function (b) { b.onclick = function () { curPermit = b.dataset.permit; go("permit"); }; });
    $("tile-req").onclick = function () { $("req-card").scrollIntoView({ behavior: "smooth" }); $("rq-text").focus(); };
    var hint = { contact: "Type your new cell number (and address if it changed).", correction: "Which detail is wrong, and what should it be?", signature: "We'll send a link to sign your membership card on your phone.", verification: "Tell us what you need help with." };
    var paintHint = function () { $("rq-text").placeholder = hint[$("rq-kind").value] || "Write your question or what needs to change…"; };
    $("rq-kind").onchange = paintHint; paintHint();
    if (preKind) setTimeout(function () { $("req-card").scrollIntoView({ behavior: "smooth" }); }, 50);
    $("rq-go").onclick = function () {
      var m = $("rq-msg"), kind = $("rq-kind").value, text = $("rq-text").value.trim();
      m.className = "msg";
      if (text.length < 3 && kind !== "signature") { m.className = "msg err"; m.textContent = "Please write a few words about what you need."; return; }
      var b = $("rq-go"); b.disabled = true; m.textContent = "Sending…";
      call({ action: "request", token: getToken(), kind: kind, text: text, phone: $("rq-phone").value.trim() }).then(function (res) {
        b.disabled = false;
        if (res.status === 401) { clearToken(); D = null; signIn(res.j.error); return; }
        if (!res.ok) { m.className = "msg err"; m.textContent = (res.j && res.j.error) || "Couldn't send — please try again."; return; }
        D.requests = [{ text: (kinds[kind] || "") + (text ? "\n" + text : ""), at: new Date().toISOString(), status: "Received" }].concat(D.requests || []);
        services(); var mm = document.getElementById("rq-msg"); mm.className = "msg ok"; mm.textContent = "Sent. The office will get back to you."; document.getElementById("req-card").scrollIntoView();
      }).catch(function () { b.disabled = false; m.className = "msg err"; m.textContent = "No connection — please try again."; });
    };
  }

  /* ------------------------------------------------------------------- help --- */
  function help() {
    var o = D.office || {};
    var details = [o.phone && "<dt>Phone</dt><dd><a href=\"tel:" + esc(String(o.phone).replace(/[^\d+]/g, "")) + "\">" + esc(o.phone) + "</a></dd>",
      o.hours && "<dt>Hours</dt><dd>" + esc(o.hours) + "</dd>", o.address && "<dt>Address</dt><dd>" + esc(o.address) + "</dd>"].filter(Boolean);
    root.innerHTML =
      '<div class="card"><h1>Help &amp; contact</h1><p class="muted">' + esc(D.cpa_name) + " office</p>" +
      (details.length ? "<dl>" + details.join("") + "</dl>" : '<p class="muted">Use <b>Services → Ask the office</b> to send a message.</p>') +
      (o.whatsapp ? '<div class="row"><a class="btn wa grow" target="_blank" rel="noopener" href="' + esc(waLink(o.whatsapp, "HI")) + '">Chat on WhatsApp</a></div>' : "") + "</div>" +
      (o.whatsapp ? '<div class="card"><h2>The WhatsApp menu</h2><p class="muted">Send one of these words to our WhatsApp number for an instant answer:</p>' +
        '<dl><dt><b>HI</b></dt><dd>The menu</dd><dt><b>1</b> / STATUS</dt><dd>Your verification status</dd><dt><b>2</b> / NEWS</dt><dd>Latest notices</dd><dt><b>3</b> / MEETINGS</dt><dd>Upcoming meetings</dd><dt><b>4</b> / PORTAL</dt><dd>A sign-in link for this portal</dd><dt><b>5</b> / OFFICE</dt><dd>Office contact details</dd><dt><b>STOP</b></dt><dd>No more announcements</dd></dl>' +
        '<p class="muted small">It works from the cell number on your record. Anything else you type goes to the office.</p></div>' : "") +
      '<div class="card"><h2>Questions</h2>' +
      '<div class="item"><h3>Why am I not verified yet?</h3><p class="muted">The committee checks every member against ID documents and the family tree. Bring your ID (or birth certificate for children) to a verification day, or send a photo under Services.</p></div>' +
      '<div class="item"><h3>My details are wrong</h3><p class="muted">Use Services → Ask the office → "Correct my details". The office will check and update the register.</p></div>' +
      '<div class="item"><h3>Is my information safe?</h3><p class="muted">You only see your own record. Your ID number is used to find you and is not stored by this page. Sign out on a shared phone.</p></div>' +
      '<div class="item"><h3>Add this portal to my home screen</h3><p class="muted">In your browser menu choose "Add to Home screen". It opens like an app.</p></div></div>' +
      appCards(true) +
      '<div class="row"><a class="btn grow" target="_blank" rel="noopener" href="' + esc(waLink("", "Members of " + D.cpa_name + ": your member portal — " + portalLink)) + '">Share portal link</a>' +
      '<button type="button" class="grow" id="logout">Sign out</button></div>';
    wireApp();
    document.getElementById("logout").onclick = function () {
      var t = getToken(); clearToken(); D = null;
      pushSub().then(function (sub) {
        var ep = sub ? sub.endpoint : "";
        if (sub) sub.unsubscribe().catch(function () {});
        if (t) call({ action: "logout", token: t, endpoint: ep }).catch(function () {});
      });
      signIn();
    };
  }

  /* ------------------------------------------------------- app: install + notifications --- */
  var pushSupported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  function pushSub() {
    if (!pushSupported) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration("./portal").then(function (r) { return r ? r.pushManager.getSubscription() : null; }).catch(function () { return null; });
  }
  function keyBytes(b64) { var t = b64.replace(/-/g, "+").replace(/_/g, "/"); t += "===".slice((t.length + 3) % 4); return Uint8Array.from(atob(t), function (c) { return c.charCodeAt(0); }); }
  function appCards(always) {
    var out = "";
    if (!standalone && (installEvt || isIOS || always)) {
      out += '<div class="card"><div class="appcard"><img src="./assets/site/icons/android-chrome-192x192.png" alt=""><div><h2 style="margin:0;">Get the app</h2>' +
        '<p class="muted" style="margin:2px 0 0;">Open your portal from your home screen, even with weak signal.</p></div></div>' +
        (installEvt ? '<div class="row"><button type="button" class="primary grow" id="app-install">Install the app</button></div>'
          : isIOS ? '<p class="muted small" style="margin-top:10px;">On iPhone: tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>.</p>'
          : '<p class="muted small" style="margin-top:10px;">Open your browser menu (&#8942;) and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>') + "</div>";
    }
    if (pushSupported) {
      out += '<div class="card"><div class="switch"><div><h2 style="margin:0;">Notifications</h2><p class="muted" id="nt-state" style="margin:2px 0 0;">Checking…</p></div>' +
        '<button type="button" id="nt-btn" hidden>Turn on</button></div></div>';
    } else if (isIOS && !standalone) {
      out += '<div class="card"><h2>Notifications</h2><p class="muted">On iPhone, add this portal to your Home Screen first (see above), open it from there, then turn notifications on.</p></div>';
    }
    return out;
  }
  function wireApp() {
    var ib = document.getElementById("app-install");
    if (ib) ib.onclick = function () { if (!installEvt) return; installEvt.prompt(); installEvt.userChoice.then(function () { installEvt = null; show(tab); }); };
    var st = document.getElementById("nt-state"), btn = document.getElementById("nt-btn");
    if (!st || !btn) return;
    function paint(on) {
      if (Notification.permission === "denied") { st.textContent = "Blocked in your phone's settings for this site."; btn.hidden = true; return; }
      st.textContent = on ? "On — you'll be told about new notices and changes to your status." : "Get told about new notices, meetings and changes to your status.";
      btn.hidden = false; btn.textContent = on ? "Turn off" : "Turn on"; btn.className = on ? "" : "primary";
      btn.onclick = on ? off : turnOn;
    }
    function fail(t) { st.textContent = t; btn.disabled = false; }
    function turnOn() {
      if (offline) return fail("You're offline — try again when you have signal.");
      btn.disabled = true; st.textContent = "Turning on…";
      Notification.requestPermission().then(function (perm) {
        if (perm !== "granted") { btn.disabled = false; paint(false); return; }
        return Promise.all([navigator.serviceWorker.register("./portal-sw.js", { scope: "./portal" }).then(function () { return navigator.serviceWorker.getRegistration("./portal"); }),
          call({ action: "push_key" })]).then(function (r) {
          var reg = r[0], key = r[1].j && r[1].j.key;
          if (!reg || !key) throw new Error("not ready");
          return (reg.active ? Promise.resolve(reg) : navigator.serviceWorker.ready).then(function () {
            return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
          });
        }).then(function (sub) {
          return call({ action: "push_subscribe", token: getToken(), sub: sub.toJSON() }).then(function (res) {
            btn.disabled = false;
            if (!res.ok) { sub.unsubscribe().catch(function () {}); return fail((res.j && res.j.error) || "Couldn't turn on notifications."); }
            paint(true);
          });
        });
      }).catch(function () { fail("Couldn't turn on notifications on this phone. Please try again."); });
    }
    function off() {
      btn.disabled = true;
      pushSub().then(function (sub) {
        var ep = sub ? sub.endpoint : "";
        return (sub ? sub.unsubscribe() : Promise.resolve()).then(function () { return ep ? call({ action: "push_unsubscribe", token: getToken(), endpoint: ep }) : null; });
      }).catch(function () {}).then(function () { btn.disabled = false; paint(false); });
    }
    pushSub().then(function (sub) { paint(!!sub && Notification.permission === "granted"); });
  }
})();
